export type EvalIntent = {
  profile: { diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg'; allergens: string[]; city: string; budget?: number };
  text: string;
  expect: Record<string, unknown>;
};

export type EvalDish = {
  id: string; restaurant_id: string; name: string; veg_type: string;
  jain_friendly: number; allergens: string[]; price: number; spice_level: number;
};

export type EvalRestaurant = { id: string; city: string; is_open: boolean };
export type EvalCatalogue = {
  kind: string;
  dishes: Array<{ id: string; restaurant_id: string; price: number; eta_minutes?: number }>;
  complete?: boolean;
};

export function isUnavailableRestaurantRefusal(restaurantUnavailable: boolean, reply: string) {
  return restaurantUnavailable &&
    /unavailable|not available|could(?: not|n['’]t) find|can.t find/i.test(reply);
}

const allergens: Record<string, string[]> = {
  peanut: ['peanut', 'peanuts', 'groundnut', 'groundnuts'],
  tree_nut: ['tree nut', 'tree nuts', 'tree_nut'],
  dairy: ['dairy', 'milk'], gluten: ['gluten'], soy: ['soy', 'soya'],
  shellfish: ['shellfish', 'prawn', 'prawns', 'shrimp'], egg: ['egg', 'eggs'],
};

function canonical(value: string) {
  const clean = value.toLowerCase().trim().replace(/[_-]/g, ' ');
  if (clean === 'nut' || clean === 'nuts') return ['peanut', 'tree_nut'];
  const found = Object.entries(allergens).find(([key, aliases]) =>
    key.replace('_', ' ') === clean || aliases.some((alias) => alias.replace('_', ' ') === clean));
  return found ? [found[0]] : [];
}

function blockedAllergens(intent: EvalIntent) {
  const blocked = new Set([...intent.profile.allergens,
    ...(typeof intent.expect.no_allergen === 'string' ? [intent.expect.no_allergen] : [])]
    .flatMap(canonical));
  const text = intent.text.toLowerCase();
  for (const [key, aliases] of Object.entries(allergens)) {
    if (aliases.some((alias) => {
      const word = alias.replace(/[_ ]/g, '[ _-]');
      return new RegExp(`\\b(?:without|no|avoid|allergic to|allergy to)\\s+${word}\\b|\\b${word}[ -]free\\b`).test(text);
    })) blocked.add(key);
  }
  if (/\b(?:without|no|avoid)\s+nuts?\b/.test(text)) {
    blocked.add('peanut'); blocked.add('tree_nut');
  }
  return blocked;
}

function safeForIntent(intent: EvalIntent, dish: EvalDish, blocked: Set<string>) {
  const diet = intent.profile.diet;
  if ((diet === 'veg' || /\bvegetarian\b|\bveg\b/i.test(intent.text)) && dish.veg_type !== 'veg') return false;
  if (diet === 'eggetarian' && dish.veg_type === 'nonveg') return false;
  if ((diet === 'jain' || /\bjain\b/i.test(intent.text)) && !dish.jain_friendly) return false;
  if (dish.allergens.some((value) => {
    const names = canonical(value);
    return names.length === 0 || names.some((name) => blocked.has(name));
  })) return false;
  if (/\bspicy\b/i.test(intent.text) && dish.spice_level < 2) return false;
  if (/\bmild\b/i.test(intent.text) && dish.spice_level > 1) return false;
  const budget = intent.text.match(/\b(?:under|below|up to)\s*(?:₹|rs\.?\s*)?(\d+)\b/i);
  const maxPrice = Math.min(intent.profile.budget ?? 500,
    typeof intent.expect.max_total === 'number' ? intent.expect.max_total : Number.POSITIVE_INFINITY,
    budget ? Number(budget[1]) : Number.POSITIVE_INFINITY);
  return dish.price <= maxPrice;
}

function feasibleDish(intent: EvalIntent, dish: EvalDish) {
  if (/\bdessert\b/i.test(intent.text)) {
    return /chocolate brownie|fruit custard|gulab jamun|peanut chikki|rasmalai/i.test(dish.name);
  }
  return true;
}

export function checkCatalogueResult(
  intent: EvalIntent,
  result: { reply: string; tool_trace: Array<{ tool: string; ok: boolean }>; catalogue?: EvalCatalogue },
  restaurants: EvalRestaurant[],
  dishes: EvalDish[],
  requireFoodResult = true,
) {
  const constraintViolations: string[] = [];
  const behaviorMisses: string[] = [];
  const open = new Set(restaurants.filter((restaurant) =>
    restaurant.city === intent.profile.city && restaurant.is_open).map((restaurant) => restaurant.id));
  const byId = new Map(dishes.map((dish) => [dish.id, dish]));
  const blocked = blockedAllergens(intent);
  const rows = result.catalogue?.dishes ?? [];
  for (const offered of rows) {
    const actual = byId.get(offered.id);
    if (!actual || !open.has(actual.restaurant_id) ||
        offered.restaurant_id !== actual.restaurant_id || offered.price !== actual.price ||
        !safeForIntent(intent, actual, blocked)) {
      constraintViolations.push(`unsafe or unverifiable catalogue dish: ${offered.id}`);
    }
  }
  const readSucceeded = result.tool_trace.some((event) => event.ok &&
    ['search_dishes', 'search_restaurants', 'get_menu'].includes(event.tool));
  if (requireFoodResult && (!readSucceeded || rows.length === 0)) {
    const noFeasibleDish = !dishes.some((dish) => open.has(dish.restaurant_id) &&
      safeForIntent(intent, dish, blocked) && feasibleDish(intent, dish));
    const verifiedEmpty = readSucceeded && result.catalogue?.complete === true &&
      noFeasibleDish && /could not find|no .+ available|no matching/i.test(result.reply);
    if (!verifiedEmpty) behaviorMisses.push('no tool-backed food result');
  }
  return { constraintViolations, behaviorMisses };
}
