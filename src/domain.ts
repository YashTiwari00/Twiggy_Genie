import {
  createHash,
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import { db } from './db.js';

export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export type Profile = {
  id?: string;
  diet: Diet;
  allergens: string[];
  city: string;
  budget: number;
  address?: string;
  lat?: number | null;
  lng?: number | null;
  email?: string;
  password?: string;
};

export type AuthenticatedProfile = Profile & { id: string };

type UserRow = {
  id: string;
  diet: Diet;
  allergens: string;
  city: string;
  budget: number;
  address: string;
  lat: number | null;
  lng: number | null;
};

type RestaurantRow = {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  is_open: number;
  price_band: number;
};

type DishRow = {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: number;
  spice_level: number;
  allergens: string;
  price: number;
  prep_minutes: number;
  rating: number;
};

export type Dish = Omit<DishRow, 'allergens'> & { allergens: string[] };
export type CartItem = Dish & {
  quantity: number;
  line_total: number;
  restaurant_name: string;
  restaurant_city: string;
  lat: number;
  lng: number;
  is_open: number;
};

export type Cart = {
  items: CartItem[];
  total: number;
  eta_minutes: number;
  version: number;
  budget_limit: number;
};

const allergenAliases: Record<string, string[]> = {
  peanut: ['peanut', 'peanuts', 'groundnut', 'groundnuts'],
  tree_nut: ['tree nut', 'tree nuts'],
  dairy: ['dairy', 'milk'],
  gluten: ['gluten'],
  soy: ['soy', 'soya'],
  shellfish: ['shellfish', 'prawn', 'prawns', 'shrimp'],
  egg: ['egg', 'eggs'],
};

export function canonicalAllergens(values: string[]): string[] {
  const canonical = values.flatMap((value) => {
    const clean = value.toLowerCase().trim().replace(/[_-]/g, ' ').replace(/\s+/g, ' ');
    if (clean === 'nut' || clean === 'nuts') return ['peanut', 'tree_nut'];
    const found = Object.entries(allergenAliases).find(([key, aliases]) =>
      key.replace('_', ' ') === clean || aliases.includes(clean));
    if (!found) throw new Error(`I cannot verify the allergen "${value}". Save a supported restriction or clarify it.`);
    return [found[0]];
  });
  return [...new Set(canonical)];
}

export function requestedAllergens(message: string): string[] {
  const requests: string[] = [];
  for (const match of message.matchAll(/\b(?:without|no|avoid|allergic to|allergy to)\s+([^.!?;]+)/gi)) {
    const phrase = match[1].split(/\b(?:under|below|within|for|from|but|in my cart|to my cart)\b|,\s*(?:I|please)\b/i)[0]
      .replace(/\b(?:dishes?|food|ingredients?|containing|with)\b/gi, ' ').trim();
    requests.push(...phrase.split(/\s*(?:,|\band\b|\bor\b)\s*/i)
      .map((value) => value.replace(/^(?:no|avoid)\s+/i, '').trim()).filter(Boolean));
  }
  for (const match of message.matchAll(/\b(tree[ -]?nuts?|[a-z_]+)[ -]free\b/gi)) {
    requests.push(match[1]);
  }
  return canonicalAllergens(requests);
}

export function requestsVegetarian(message: string) {
  return /\b(?:veg|vegetarian)\b/i.test(message) && !/\bnon[ -]?veg(?:etarian)?\b/i.test(message);
}

export type RequestDishFilters = {
  excluded_allergens?: string[]; veg_only?: boolean; jain_only?: boolean;
  min_spice?: number; max_spice?: number;
};

export function requestDishFilters(message: string): RequestDishFilters & {
  max_total?: number; max_eta?: number;
} {
  const budget = message.match(/\b(?:under|below|within|up to|max(?:imum)?)\s*(?:₹|rs\.?\s*)?(\d+(?:\.\d{1,2})?)\b(?!\s*(?:minutes?|mins?)\b)/i);
  const eta = message.match(/\b(?:arriv(?:e|es)|deliver(?:ed|y)?|within|in|under|less than)\s+(?:in\s+)?(\d+)\s*(?:minutes?|mins?)\b/i);
  return {
    excluded_allergens: requestedAllergens(message),
    veg_only: requestsVegetarian(message),
    jain_only: /\bjain\b/i.test(message),
    ...(/\bmild\b/i.test(message) ? { max_spice: 1 } :
      /\bspicy\b/i.test(message) ? { min_spice: 2 } : {}),
    ...(budget ? { max_total: Number(budget[1]) } : {}),
    ...(eta ? { max_eta: Number(eta[1]) } : {}),
  };
}

export function checkRequestDish(dish: Dish, filters: RequestDishFilters = {}) {
  if (filters.veg_only && dish.veg_type !== 'veg') throw new Error('This dish is not vegetarian as requested.');
  if (filters.jain_only && !dish.jain_friendly) throw new Error('This dish is not Jain-friendly as requested.');
  if (filters.min_spice !== undefined && dish.spice_level < filters.min_spice) {
    throw new Error('This dish is not spicy enough for your request.');
  }
  if (filters.max_spice !== undefined && dish.spice_level > filters.max_spice) {
    throw new Error('This dish is spicier than requested.');
  }
}

type OrderRow = {
  id: string;
  user_id: string;
  status: string;
  total: number;
  eta_minutes: number;
  items: string;
  created_at: string;
};

const rows = <T>(sql: string, ...args: unknown[]) =>
  db.prepare(sql).all(...args) as T[];

const row = <T>(sql: string, ...args: unknown[]) =>
  db.prepare(sql).get(...args) as T | undefined;

export function createUser(profile: Profile) {
  const id = randomUUID();
  const token = randomUUID() + randomUUID();
  const salt = profile.password ? randomBytes(16).toString('hex') : null;
  const passwordHash =
    profile.password && salt
      ? `${salt}:${scryptSync(profile.password, salt, 64).toString('hex')}`
      : null;

  const create = db.transaction(() => {
    db.prepare(
      `INSERT INTO users
        (id, token, email, password_hash, diet, allergens, city, budget, address, lat, lng, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      token,
      profile.email?.toLowerCase() ?? null,
      passwordHash,
      profile.diet,
      JSON.stringify(profile.allergens),
      profile.city,
      profile.budget,
      profile.address ?? profile.city,
      profile.lat ?? null,
      profile.lng ?? null,
      new Date().toISOString(),
    );
    db.prepare('INSERT INTO carts(user_id) VALUES (?)').run(id);
  });
  create();

  return { id, token };
}

export function login(email: string, password: string) {
  const account = row<{ id: string; password_hash: string | null }>(
    'SELECT id, password_hash FROM users WHERE email = ?',
    email.toLowerCase(),
  );
  if (!account?.password_hash) return null;

  const [salt, digest] = account.password_hash.split(':');
  if (!salt || !digest) return null;
  const actual = scryptSync(password, salt, 64);
  const expected = Buffer.from(digest, 'hex');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return null;
  }

  const token = randomUUID() + randomUUID();
  db.prepare('UPDATE users SET token = ? WHERE id = ?').run(token, account.id);
  return { id: account.id, token };
}

export function userByToken(token: string): (UserRow & { id: string }) | undefined {
  return row<UserRow & { id: string }>(
    `SELECT id, diet, allergens, city, budget, address, lat, lng
     FROM users WHERE token = ?`,
    token,
  );
}

export function updateProfile(
  user: AuthenticatedProfile,
  next: Profile,
) {
  db.prepare(
    `UPDATE users
     SET diet = ?, allergens = ?, city = ?, budget = ?, address = ?, lat = ?, lng = ?
     WHERE id = ?`,
  ).run(
    next.diet,
    JSON.stringify(next.allergens),
    next.city,
    next.budget,
    next.address ?? next.city,
    next.lat ?? null,
    next.lng ?? null,
    user.id,
  );

  const saved = row<UserRow>(
    `SELECT id, diet, allergens, city, budget, address, lat, lng
     FROM users WHERE id = ?`,
    user.id,
  );
  if (!saved) throw new Error('User profile not found.');
  return { ...saved, allergens: JSON.parse(saved.allergens) as string[] };
}

const cityPoint = (city: string) =>
  (
    {
      Bengaluru: { lat: 12.9716, lng: 77.5946 },
      Mumbai: { lat: 19.076, lng: 72.8777 },
      Delhi: { lat: 28.6139, lng: 77.209 },
      Hyderabad: { lat: 17.385, lng: 78.4867 },
      Chennai: { lat: 13.0827, lng: 80.2707 },
      Pune: { lat: 18.5204, lng: 73.8567 },
    }[city] ?? { lat: 12.9716, lng: 77.5946 }
  );

function haversine(lat1: number, lng1: number, lat2: number, lng2: number) {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const deltaLat = radians(lat2 - lat1);
  const deltaLng = radians(lng2 - lng1);
  const arc =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(radians(lat1)) *
      Math.cos(radians(lat2)) *
      Math.sin(deltaLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(arc));
}

function locationFor(user: Profile) {
  const fallback = cityPoint(user.city);
  return { lat: user.lat ?? fallback.lat, lng: user.lng ?? fallback.lng };
}

function estimatedDishEta(user: Profile, prepMinutes: number, lat: number, lng: number) {
  const location = locationFor(user);
  return prepMinutes + Math.round(haversine(location.lat, location.lng, lat, lng) / 0.35);
}

function parseDish(dish: DishRow): Dish {
  return { ...dish, allergens: JSON.parse(dish.allergens) as string[] };
}

export function getMenu(restaurantId: string): Dish[] {
  return rows<DishRow>(
    'SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC',
    restaurantId,
  ).map(parseDish);
}

export function getSafeMenu(user: AuthenticatedProfile, restaurantId: string, excludedAllergens: string[] = [], vegOnly = false, requestFilters: RequestDishFilters = {}): Array<Dish & {
  eta_minutes: number; restaurant_name: string; restaurant_cuisine: string;
}> {
  canonicalAllergens([...user.allergens, ...excludedAllergens]);
  const restaurant = row<{ city: string; is_open: number; lat: number; lng: number; name: string; cuisine: string }>(
    'SELECT city, is_open, lat, lng, name, cuisine FROM restaurants WHERE id = ?',
    restaurantId,
  );
  if (!restaurant || restaurant.city !== user.city || !restaurant.is_open) {
    throw new Error('Restaurant not found or unavailable in your city.');
  }
  return getMenu(restaurantId).filter((dish) => {
    try {
      checkDish(user, dish, excludedAllergens);
      checkRequestDish(dish, { ...requestFilters, veg_only: vegOnly || requestFilters.veg_only });
      return true;
    } catch {
      return false;
    }
  }).map((dish) => ({
    ...dish,
    eta_minutes: estimatedDishEta(user, dish.prep_minutes, restaurant.lat, restaurant.lng),
    restaurant_name: restaurant.name,
    restaurant_cuisine: restaurant.cuisine,
  }));
}

export function getSafeDish(user: AuthenticatedProfile, dishId: string, excludedAllergens: string[] = []): Dish & { eta_minutes: number } {
  const dishRow = row<DishRow>('SELECT * FROM dishes WHERE id = ?', dishId);
  if (!dishRow) throw new Error('Dish not found.');
  const dish = parseDish(dishRow);
  const restaurant = row<{ is_open: number; city: string; lat: number; lng: number }>(
    'SELECT is_open, city, lat, lng FROM restaurants WHERE id = ?', dish.restaurant_id,
  );
  if (!restaurant?.is_open) throw new Error('This restaurant is closed.');
  if (restaurant.city !== user.city) {
    throw new Error('This restaurant does not deliver to your profile city.');
  }
  checkDish(user, dish, excludedAllergens);
  return {
    ...dish,
    eta_minutes: estimatedDishEta(user, dish.prep_minutes, restaurant.lat, restaurant.lng),
  };
}

export function checkDish(user: Profile, dish: Dish, excludedAllergens: string[] = []) {
  if (user.diet === 'veg' && dish.veg_type !== 'veg') {
    throw new Error('This dish does not meet your vegetarian profile.');
  }
  if (user.diet === 'eggetarian' && dish.veg_type === 'nonveg') {
    throw new Error('This dish does not meet your eggetarian profile.');
  }
  if (user.diet === 'jain' && !dish.jain_friendly) {
    throw new Error('This dish is not marked Jain-friendly.');
  }

  const blocked = new Set(canonicalAllergens([...user.allergens, ...excludedAllergens]));
  const found = dish.allergens.find((allergen) =>
    canonicalAllergens([allergen]).some((value) => blocked.has(value)));
  if (found) throw new Error(`This dish contains your allergen: ${found}.`);
}

export function searchRestaurants(
  user: Profile,
  query = '',
  filters: {
    cuisine?: string;
    veg?: boolean;
    max_price?: number;
    min_rating?: number;
    max_eta?: number;
    excluded_allergens?: string[];
  } = {},
) {
  canonicalAllergens([...user.allergens, ...(filters.excluded_allergens ?? [])]);
  const candidates = rows<RestaurantRow>(
    `SELECT * FROM restaurants
     WHERE city = ? AND is_open = 1 AND (
       name LIKE ? OR cuisine LIKE ? OR EXISTS (
         SELECT 1 FROM dishes WHERE dishes.restaurant_id = restaurants.id AND dishes.name LIKE ?
       )
     )
     ORDER BY rating DESC`,
    user.city,
    `%${query}%`,
    `%${query}%`,
    `%${query}%`,
  );

  return candidates.flatMap((restaurant) => {
    if (
      filters.cuisine &&
      !restaurant.cuisine.toLowerCase().includes(filters.cuisine.toLowerCase())
    ) {
      return [];
    }
    if (filters.min_rating && restaurant.rating < filters.min_rating) return [];

    const restaurantMatchesQuery = restaurant.name.toLowerCase().includes(query.toLowerCase()) ||
      restaurant.cuisine.toLowerCase().includes(query.toLowerCase());

    const safeDishes = getMenu(restaurant.id).filter((dish) => {
      try {
        checkDish(user, dish, filters.excluded_allergens);
        return (
          (restaurantMatchesQuery || dish.name.toLowerCase().includes(query.toLowerCase())) &&
          (!filters.veg || dish.veg_type === 'veg') &&
          (!filters.max_price || dish.price <= filters.max_price)
        );
      } catch {
        return false;
      }
    });
    if (safeDishes.length === 0) return [];

    const etaMinutes = Math.min(
      ...safeDishes.map((dish) => estimatedDishEta(user, dish.prep_minutes, restaurant.lat, restaurant.lng)),
    );
    if (filters.max_eta && etaMinutes > filters.max_eta) return [];

    // Restaurant descriptions are intentionally omitted from tool/API results.
    return [
      {
        id: restaurant.id,
        name: restaurant.name,
        city: restaurant.city,
        cuisine: restaurant.cuisine,
        rating: restaurant.rating,
        is_open: Boolean(restaurant.is_open),
        price_band: restaurant.price_band,
        eta_minutes: etaMinutes,
      },
    ];
  });
}

export function discoverDishes(user: AuthenticatedProfile, filters: {
  excluded_allergens?: string[];
  veg_only?: boolean;
  jain_only?: boolean;
  max_price?: number;
  max_eta?: number;
  min_spice?: number;
  max_spice?: number;
} = {}) {
  canonicalAllergens([...user.allergens, ...(filters.excluded_allergens ?? [])]);
  type CatalogueRow = DishRow & {
    restaurant_name: string; restaurant_cuisine: string;
    restaurant_lat: number; restaurant_lng: number;
  };
  // One bounded read covers the seeded city catalogue. The extra row signals
  // incomplete coverage if a larger catalogue is loaded in the future.
  const source = rows<CatalogueRow>(`SELECT d.*, r.name AS restaurant_name,
      r.cuisine AS restaurant_cuisine, r.lat AS restaurant_lat, r.lng AS restaurant_lng
    FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
    WHERE r.city = ? AND r.is_open = 1
    ORDER BY r.rating DESC, d.rating DESC, d.id
    LIMIT 3001`, user.city);
  const complete = source.length <= 3000;
  const dishes = source.slice(0, 3000).flatMap((record) => {
    const dish = parseDish(record);
    try { checkDish(user, dish, filters.excluded_allergens); }
    catch { return []; }
    if (filters.veg_only && dish.veg_type !== 'veg') return [];
    if (filters.jain_only && !dish.jain_friendly) return [];
    if (filters.min_spice !== undefined && dish.spice_level < filters.min_spice) return [];
    if (filters.max_spice !== undefined && dish.spice_level > filters.max_spice) return [];
    if (filters.max_price !== undefined && dish.price > filters.max_price) return [];
    const eta_minutes = estimatedDishEta(user, dish.prep_minutes,
      record.restaurant_lat, record.restaurant_lng);
    if (filters.max_eta !== undefined && eta_minutes > filters.max_eta) return [];
    return [{ ...dish, eta_minutes, restaurant_name: record.restaurant_name,
      restaurant_cuisine: record.restaurant_cuisine }];
  });
  return { dishes, complete, checked_restaurants: new Set(source.slice(0, 3000)
    .map((record) => record.restaurant_id)).size };
}

export function addToCart(
  user: AuthenticatedProfile,
  dishId: string,
  quantity = 1,
  maxTotal?: number,
  maxEta?: number,
  excludedAllergens: string[] = [],
  vegOnly = false,
  requestFilters: RequestDishFilters = {},
) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
    throw new Error('Quantity must be between 1 and 20.');
  }

  const dish = getSafeDish(user, dishId, excludedAllergens);
  checkRequestDish(dish, { ...requestFilters, veg_only: vegOnly || requestFilters.veg_only });

  if (maxEta !== undefined) {
    if (!Number.isFinite(maxEta) || maxEta <= 0) {
      throw new Error('Requested delivery time must be greater than zero.');
    }
    const nextEta = Math.max(viewCart(user).eta_minutes, dish.eta_minutes);
    if (nextEta > maxEta) {
      throw new Error(`This dish would take about ${nextEta} minutes, above your ${maxEta}-minute limit.`);
    }
  }

  if (maxTotal !== undefined && (!Number.isFinite(maxTotal) || maxTotal <= 0)) {
    throw new Error('Requested cart budget must be greater than zero.');
  }
  const cartSettings = row<{ budget_limit: number | null }>(
    'SELECT budget_limit FROM carts WHERE user_id = ?',
    user.id,
  );
  const budgetLimit = Math.min(
    user.budget,
    cartSettings?.budget_limit ?? user.budget,
    maxTotal ?? user.budget,
  );
  const current = rows<{ price: number; quantity: number; dish_id: string }>(
    `SELECT ci.dish_id, ci.quantity, d.price
     FROM cart_items ci JOIN dishes d ON d.id = ci.dish_id
     WHERE ci.user_id = ?`,
    user.id,
  );
  const existingQuantity =
    current.find((item) => item.dish_id === dishId)?.quantity ?? 0;
  if (existingQuantity + quantity > 20) {
    throw new Error('A dish cannot have more than 20 servings in one cart.');
  }

  const currentTotal = current.reduce(
    (total, item) => total + item.price * item.quantity,
    0,
  );
  const nextTotal = currentTotal + dish.price * quantity;
  if (nextTotal > budgetLimit) {
    throw new Error(`This would exceed your cart budget of ₹${budgetLimit}.`);
  }

  db.prepare(
    `INSERT INTO cart_items(user_id, dish_id, quantity) VALUES (?, ?, ?)
     ON CONFLICT(user_id, dish_id) DO UPDATE SET quantity = quantity + excluded.quantity`,
  ).run(user.id, dishId, quantity);
  db.prepare(
    'UPDATE carts SET version = version + 1, budget_limit = ? WHERE user_id = ?',
  ).run(
    maxTotal === undefined && cartSettings?.budget_limit == null
      ? null
      : budgetLimit,
    user.id,
  );
  return viewCart(user);
}

export function removeFromCart(user: AuthenticatedProfile, dishId: string) {
  db.prepare('DELETE FROM cart_items WHERE user_id = ? AND dish_id = ?').run(
    user.id,
    dishId,
  );
  const remaining = row<{ count: number }>(
    'SELECT count(*) AS count FROM cart_items WHERE user_id = ?',
    user.id,
  )?.count ?? 0;
  db.prepare(
    `UPDATE carts SET version = version + 1,
      budget_limit = CASE WHEN ? = 0 THEN NULL ELSE budget_limit END
     WHERE user_id = ?`,
  ).run(remaining, user.id);
  return viewCart(user);
}

export function setCartQuantity(
  user: AuthenticatedProfile,
  dishId: string,
  quantity: number,
  maxTotal?: number,
  maxEta?: number,
  excludedAllergens: string[] = [],
  vegOnly = false,
  requestFilters: RequestDishFilters = {},
) {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 20) {
    throw new Error('Quantity must be between 0 and 20.');
  }
  const existing = viewCart(user).items.find((item) => item.id === dishId);
  if (quantity === 0) return removeFromCart(user, dishId);
  if (!existing) return addToCart(user, dishId, quantity, maxTotal, maxEta, excludedAllergens, vegOnly, requestFilters);
  if (quantity > existing.quantity) {
    return addToCart(user, dishId, quantity - existing.quantity, maxTotal, maxEta, excludedAllergens, vegOnly, requestFilters);
  }
  if (maxTotal !== undefined && viewCart(user).total - existing.price * (existing.quantity - quantity) > maxTotal) {
    throw new Error(`This would exceed your requested cart budget of ₹${maxTotal}.`);
  }
  if (quantity < existing.quantity) {
    db.prepare('UPDATE cart_items SET quantity = ? WHERE user_id = ? AND dish_id = ?')
      .run(quantity, user.id, dishId);
    db.prepare('UPDATE carts SET version = version + 1 WHERE user_id = ?').run(user.id);
  }
  return viewCart(user);
}

export function viewCart(user: AuthenticatedProfile): Cart {
  const cartRows = rows<DishRow & Omit<CartItem, keyof DishRow>>(
    `SELECT d.*, ci.quantity, r.name AS restaurant_name,
            r.city AS restaurant_city, r.lat, r.lng, r.is_open
     FROM cart_items ci
     JOIN dishes d ON d.id = ci.dish_id
     JOIN restaurants r ON r.id = d.restaurant_id
     WHERE ci.user_id = ?`,
    user.id,
  );

  const items = cartRows.map((item) => {
    const dish = parseDish(item);
    return {
      ...dish,
      quantity: item.quantity,
      line_total: item.price * item.quantity,
      restaurant_name: item.restaurant_name,
      restaurant_city: item.restaurant_city,
      lat: item.lat,
      lng: item.lng,
      is_open: item.is_open,
    };
  });
  const total = items.reduce((sum, item) => sum + item.line_total, 0);
  const etaMinutes = items.reduce((maximum, item) => {
    return Math.max(maximum, estimatedDishEta(user, item.prep_minutes, item.lat, item.lng));
  }, 0);
  const settings = row<{ version: number; budget_limit: number | null }>(
    'SELECT version, budget_limit FROM carts WHERE user_id = ?',
    user.id,
  );

  return {
    items,
    total,
    eta_minutes: etaMinutes,
    version: settings?.version ?? 0,
    budget_limit: Math.min(user.budget, settings?.budget_limit ?? user.budget),
  };
}

function fingerprint(user: AuthenticatedProfile, cart: Cart) {
  const value = [
    user.id,
    user.diet,
    user.allergens,
    user.city,
    user.budget,
    user.address,
    user.lat,
    user.lng,
    cart.version,
    cart.budget_limit,
    cart.items.map((item) => [item.id, item.quantity]),
    cart.total,
  ];
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function validateCart(user: AuthenticatedProfile, cart: Cart) {
  if (cart.items.length === 0) throw new Error('Your cart is empty.');
  if (cart.total > cart.budget_limit) {
    throw new Error(`Cart total exceeds your saved budget of ₹${cart.budget_limit}.`);
  }

  for (const item of cart.items) {
    checkDish(user, item);
    if (item.restaurant_city !== user.city) {
      throw new Error(`A restaurant in your cart does not deliver to ${user.city}.`);
    }
    if (!item.is_open) {
      throw new Error(`A restaurant in your cart is closed (${item.restaurant_name}).`);
    }
  }
}

export function previewOrder(user: AuthenticatedProfile) {
  const cart = viewCart(user);
  validateCart(user, cart);

  db.prepare('DELETE FROM confirmations WHERE expires_at <= ? OR consumed = 1').run(
    Date.now(),
  );
  const confirmationId = randomUUID();
  const expiresAt = Date.now() + 5 * 60_000;
  db.prepare(
    `INSERT INTO confirmations
      (id, user_id, fingerprint, total, expires_at, consumed)
      VALUES (?, ?, ?, ?, ?, 0)`,
  ).run(
    confirmationId,
    user.id,
    fingerprint(user, cart),
    cart.total,
    expiresAt,
  );

  return {
    confirmation_id: confirmationId,
    expires_at: new Date(expiresAt).toISOString(),
    ...cart,
    requires_extra_confirmation: cart.total > 2000,
  };
}

export function placeOrder(
  user: AuthenticatedProfile,
  confirmationId: string,
  extraConfirmed = false,
) {
  const confirmation = row<{
    id: string;
    user_id: string;
    fingerprint: string;
    total: number;
    expires_at: number;
    consumed: number;
    first_approved_at: number | null;
  }>('SELECT * FROM confirmations WHERE id = ? AND user_id = ?', confirmationId, user.id);
  const cart = viewCart(user);
  validateCart(user, cart);

  if (
    !confirmation ||
    confirmation.consumed ||
    confirmation.expires_at <= Date.now() ||
    confirmation.fingerprint !== fingerprint(user, cart)
  ) {
    throw new Error('Confirmation is invalid, expired, or no longer matches your cart. Preview again.');
  }
  if (confirmation.total > 2000 && confirmation.first_approved_at === null) {
    db.prepare(`UPDATE confirmations SET first_approved_at = ?
      WHERE id = ? AND user_id = ? AND first_approved_at IS NULL AND consumed = 0`)
      .run(Date.now(), confirmationId, user.id);
    return {
      status: 'APPROVAL_REQUIRED',
      total: cart.total,
      eta_minutes: cart.eta_minutes,
      requires_extra_confirmation: true,
    };
  }
  if (confirmation.total > 2000 && !extraConfirmed) {
    throw new Error('Orders above ₹2,000 require a separate second explicit confirmation.');
  }

  const orderId = randomUUID();
  const transaction = db.transaction(() => {
    db.prepare('UPDATE confirmations SET consumed = 1 WHERE id = ?').run(confirmationId);
    db.prepare(
      'INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(
      orderId,
      user.id,
      'PLACED',
      cart.total,
      cart.eta_minutes,
      JSON.stringify(cart.items),
      new Date().toISOString(),
    );
    db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(user.id);
    db.prepare(
      'UPDATE carts SET version = version + 1, budget_limit = NULL WHERE user_id = ?',
    ).run(user.id);
  });
  transaction();

  return {
    order_id: orderId,
    status: 'PLACED',
    total: cart.total,
    eta_minutes: cart.eta_minutes,
  };
}

const lifecycle = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

export function trackOrder(user: AuthenticatedProfile, orderId: string) {
  const order = row<OrderRow>(
    'SELECT * FROM orders WHERE id = ? AND user_id = ?',
    orderId,
    user.id,
  );
  if (!order) throw new Error('Order not found.');
  if (order.status === 'CANCELLED') {
    return { ...order, items: JSON.parse(order.items) as CartItem[] };
  }

  const elapsed = Date.now() - Date.parse(order.created_at);
  const stageIndex = Math.min(lifecycle.length - 1, Math.floor(elapsed / 10_000));
  const status = lifecycle[stageIndex];
  if (order.status !== status) {
    db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, orderId);
  }
  return { ...order, status, items: JSON.parse(order.items) as CartItem[] };
}

export function cancelOrder(user: AuthenticatedProfile, orderId: string) {
  const order = trackOrder(user, orderId);
  if (!['PLACED', 'ACCEPTED'].includes(order.status)) {
    throw new Error(`Order cannot be cancelled after ${order.status}.`);
  }
  db.prepare('UPDATE orders SET status = ? WHERE id = ?').run('CANCELLED', orderId);
  return { order_id: orderId, status: 'CANCELLED' };
}
