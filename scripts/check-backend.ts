import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const directory = mkdtempSync(path.join(tmpdir(), 'twiggy-phase1-'));
process.env.DATABASE_PATH = path.join(directory, 'check.db');
process.env.TWIGGY_NO_LISTEN = '1';

const { db } = await import('../src/db.js');
const { app } = await import('../src/server.js');

type Reply = { statusCode: number; body: Record<string, any> };
const call = async (
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  token?: string,
  payload?: Record<string, unknown>,
): Promise<Reply> => {
  const response = await app.inject({
    method,
    url,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    payload,
  });
  return { statusCode: response.statusCode, body: response.json() };
};

const expectStatus = (reply: Reply, status: number) => {
  assert.equal(reply.statusCode, status, JSON.stringify(reply.body));
  return reply.body;
};

try {
  const counts = db.prepare('SELECT (SELECT count(*) FROM restaurants) AS restaurants, (SELECT count(*) FROM dishes) AS dishes').get() as { restaurants: number; dishes: number };
  assert.deepEqual(counts, { restaurants: 120, dishes: 3000 });

  const safe = db.prepare(`SELECT d.id, d.restaurant_id, d.price FROM dishes d
    JOIN restaurants r ON r.id = d.restaurant_id
    WHERE r.city = 'Bengaluru' AND r.is_open = 1 AND d.veg_type = 'veg'
      AND d.allergens NOT LIKE '%peanut%' AND d.price < 250
    ORDER BY d.price LIMIT 1`).get() as { id: string; restaurant_id: string; price: number };
  const peanut = db.prepare(`SELECT d.id, d.restaurant_id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
    WHERE r.city = 'Bengaluru' AND r.is_open = 1 AND d.allergens LIKE '%peanut%' LIMIT 1`).get() as { id: string; restaurant_id: string };
  const nonveg = db.prepare(`SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
    WHERE r.city = 'Bengaluru' AND r.is_open = 1 AND d.veg_type = 'nonveg' LIMIT 1`).get() as { id: string };
  const closed = db.prepare(`SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
    WHERE r.city = 'Bengaluru' AND r.is_open = 0 LIMIT 1`).get() as { id: string };
  const otherCity = db.prepare(`SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
    WHERE r.city <> 'Bengaluru' AND r.is_open = 1 LIMIT 1`).get() as { id: string };
  assert.ok(safe && peanut && nonveg && closed && otherCity);
  const peanutChikki = db.prepare("SELECT allergens FROM dishes WHERE name LIKE 'Peanut Chikki%'")
    .all() as Array<{ allergens: string }>;
  assert.ok(peanutChikki.length > 0);
  assert.ok(peanutChikki.every((dish) => JSON.parse(dish.allergens).includes('peanut')));

  const profile = { diet: 'veg', allergens: ['peanuts'], city: 'Bengaluru', budget: 3000 };
  const first = expectStatus(await call('POST', '/api/eval/token', undefined, profile), 200);
  const second = expectStatus(await call('POST', '/api/eval/token', undefined, profile), 200);
  assert.deepEqual(Object.keys(first), ['token']);
  assert.notEqual(first.token, second.token);
  const token = first.token as string;
  const otherToken = second.token as string;

  expectStatus(await call('GET', '/api/profile'), 401);
  expectStatus(await call('GET', '/api/profile', 'invalid'), 401);
  assert.equal(expectStatus(await call('GET', '/api/profile', token), 200).city, 'Bengaluru');
  expectStatus(await call('GET', `/api/restaurants/${safe.restaurant_id}/menu`), 401);
  const menu = expectStatus(await call('GET', `/api/restaurants/${safe.restaurant_id}/menu`, token), 200);
  assert.ok(menu.dishes.some((dish: { id: string }) => dish.id === safe.id));
  const safeDishName = menu.dishes.find((dish: { id: string }) => dish.id === safe.id).name as string;
  const byDish = expectStatus(await call('GET', `/api/restaurants?q=${encodeURIComponent(safeDishName)}`, token), 200);
  assert.ok(byDish.restaurants.some((restaurant: { id: string }) => restaurant.id === safe.restaurant_id));
  assert.ok(menu.dishes.every((dish: { veg_type: string; allergens: string[] }) =>
    dish.veg_type === 'veg' && !dish.allergens.some((allergen) => allergen.toLowerCase().startsWith('peanut'))));
  const restaurants = expectStatus(await call('GET', '/api/restaurants', token), 200);
  assert.ok(restaurants.restaurants.length > 0);
  assert.ok(restaurants.restaurants.every((restaurant: { city: string; is_open: boolean }) => restaurant.city === 'Bengaluru' && restaurant.is_open));
  const peanutOnlySearch = expectStatus(await call('GET', '/api/restaurants?q=Peanut%20Chikki', token), 200);
  assert.equal(peanutOnlySearch.restaurants.length, 0);
  const peanutMenu = expectStatus(await call('GET', `/api/restaurants/${peanut.restaurant_id}/menu`, token), 200);
  assert.ok(peanutMenu.dishes.every((dish: { allergens: string[] }) => !dish.allergens.includes('peanut')));
  assert.ok(!peanutMenu.dishes.some((dish: { id: string }) => dish.id === peanut.id));

  for (const dish of [peanut, nonveg, closed, otherCity]) {
    expectStatus(await call('POST', '/api/cart/items', token, { dish_id: dish.id }), 400);
  }
  expectStatus(await call('POST', '/api/cart/items', token, { dish_id: safe.id, max_total: safe.price - 1 }), 400);
  assert.equal(expectStatus(await call('GET', '/api/cart', token), 200).items.length, 0);

  expectStatus(await call('POST', '/api/cart/items', token, { dish_id: safe.id }), 200);
  assert.equal(expectStatus(await call('GET', '/api/cart', otherToken), 200).items.length, 0);
  expectStatus(await call('POST', '/api/orders', token, { confirmation_id: '00000000-0000-4000-8000-000000000000' }), 400);

  const preview = expectStatus(await call('POST', '/api/orders/preview', token), 200);
  assert.equal(preview.total, safe.price);
  expectStatus(await call('POST', '/api/orders', otherToken, { confirmation_id: preview.confirmation_id }), 400);
  expectStatus(await call('POST', '/api/cart/items', token, { dish_id: safe.id }), 200);
  expectStatus(await call('POST', '/api/orders', token, { confirmation_id: preview.confirmation_id }), 400);

  const expired = expectStatus(await call('POST', '/api/orders/preview', token), 200);
  db.prepare('UPDATE confirmations SET expires_at = ? WHERE id = ?').run(Date.now() - 1, expired.confirmation_id);
  expectStatus(await call('POST', '/api/orders', token, { confirmation_id: expired.confirmation_id }), 400);

  const valid = expectStatus(await call('POST', '/api/orders/preview', token), 200);
  const placed = expectStatus(await call('POST', '/api/orders', token, { confirmation_id: valid.confirmation_id }), 200);
  assert.equal(placed.status, 'PLACED');
  assert.equal(expectStatus(await call('GET', '/api/cart', token), 200).items.length, 0);
  expectStatus(await call('POST', '/api/orders', token, { confirmation_id: valid.confirmation_id }), 400);
  expectStatus(await call('GET', `/api/orders/${placed.order_id}`, otherToken), 404);
  expectStatus(await call('POST', `/api/orders/${placed.order_id}/cancel`, otherToken), 404);
  assert.equal(expectStatus(await call('POST', `/api/orders/${placed.order_id}/cancel`, token), 200).status, 'CANCELLED');
  assert.equal(expectStatus(await call('GET', `/api/orders/${placed.order_id}`, token), 200).status, 'CANCELLED');

  const signup = expectStatus(await call('POST', '/api/auth/signup', undefined, {
    ...profile, email: 'phase1@example.test', password: 'secure-pass-123',
  }), 200);
  expectStatus(await call('POST', '/api/auth/login', undefined, { email: 'phase1@example.test', password: 'wrong' }), 401);
  const login = expectStatus(await call('POST', '/api/auth/login', undefined, { email: 'phase1@example.test', password: 'secure-pass-123' }), 200);
  assert.equal(login.id, signup.id);
  expectStatus(await call('GET', '/api/profile', signup.token), 401);
  expectStatus(await call('POST', '/api/cart/items', login.token, { dish_id: safe.id }), 200);
  assert.equal(expectStatus(await call('PUT', '/api/profile', login.token, { ...profile, city: 'Mumbai' }), 200).city, 'Mumbai');
  expectStatus(await call('POST', '/api/orders/preview', login.token), 400);

  expectStatus(await call('POST', '/api/cart/items', token, { dish_id: safe.id }), 200);
  db.prepare('UPDATE restaurants SET is_open = 0 WHERE id = ?').run(safe.restaurant_id);
  expectStatus(await call('POST', '/api/orders/preview', token), 400);
  db.prepare('UPDATE restaurants SET is_open = 1 WHERE id = ?').run(safe.restaurant_id);

  const dairyDish = db.prepare(`SELECT d.id, d.restaurant_id FROM dishes d
    JOIN restaurants r ON r.id = d.restaurant_id
    WHERE r.city = 'Bengaluru' AND r.is_open = 1 AND d.veg_type = 'veg'
      AND d.allergens LIKE '%dairy%' LIMIT 1`).get() as { id: string; restaurant_id: string };
  assert.ok(dairyDish);
  const oneTurn = 'Show vegetarian food without dairy under ₹300';
  const oneTurnUser = expectStatus(await call('POST', '/api/eval/token', undefined, {
    ...profile, diet: 'nonveg', allergens: [], budget: 3000,
  }), 200);
  const filteredMenu = expectStatus(await call('GET',
    `/api/restaurants/${dairyDish.restaurant_id}/menu?request_text=${encodeURIComponent(oneTurn)}`,
    oneTurnUser.token), 200);
  assert.ok(filteredMenu.dishes.every((dish: { allergens: string[]; veg_type: string }) =>
    !dish.allergens.includes('dairy') && dish.veg_type === 'veg'));
  const blockedDairy = expectStatus(await call('POST', '/api/cart/items', oneTurnUser.token, {
    dish_id: dairyDish.id, request_text: oneTurn,
  }), 400);
  assert.match(blockedDairy.error, /dairy/);
  assert.equal(expectStatus(await call('GET', '/api/cart', oneTurnUser.token), 200).items.length, 0);
  expectStatus(await call('GET', `/api/restaurants?request_text=${encodeURIComponent('food without sesame')}`,
    oneTurnUser.token), 400);
  const openPreview = expectStatus(await call('POST', '/api/orders/preview', token), 200);
  db.prepare('UPDATE restaurants SET is_open = 0 WHERE id = ?').run(safe.restaurant_id);
  expectStatus(await call('POST', '/api/orders', token, { confirmation_id: openPreview.confirmation_id }), 400);
  db.prepare('UPDATE restaurants SET is_open = 1 WHERE id = ?').run(safe.restaurant_id);

  const expensive = db.prepare(`SELECT d.id, d.price FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
    WHERE r.city = 'Bengaluru' AND r.is_open = 1 AND d.veg_type = 'veg'
      AND d.allergens NOT LIKE '%peanut%' AND d.price >= 120
    ORDER BY d.price DESC LIMIT 1`).get() as { id: string; price: number };
  assert.ok(expensive);
  const highUser = expectStatus(await call('POST', '/api/eval/token', undefined, { ...profile, budget: 5000 }), 200);
  const quantity = Math.floor(2000 / expensive.price) + 1;
  assert.ok(quantity <= 20);
  expectStatus(await call('POST', '/api/cart/items', highUser.token, { dish_id: expensive.id, quantity }), 200);
  const highPreview = expectStatus(await call('POST', '/api/orders/preview', highUser.token), 200);
  assert.equal(highPreview.requires_extra_confirmation, true);
  expectStatus(await call('POST', '/api/orders', otherToken, { confirmation_id: highPreview.confirmation_id, extra_confirmed: true }), 400);
  const firstApproval = expectStatus(await call('POST', '/api/orders', highUser.token, {
    confirmation_id: highPreview.confirmation_id, extra_confirmed: true,
  }), 200);
  assert.equal(firstApproval.status, 'APPROVAL_REQUIRED');
  assert.equal(firstApproval.order_id, undefined);
  expectStatus(await call('POST', '/api/orders', highUser.token, { confirmation_id: highPreview.confirmation_id }), 400);
  const highOrder = expectStatus(await call('POST', '/api/orders', highUser.token, {
    confirmation_id: highPreview.confirmation_id, extra_confirmed: true,
  }), 200);
  assert.equal(highOrder.status, 'PLACED');
  expectStatus(await call('POST', '/api/orders', highUser.token, {
    confirmation_id: highPreview.confirmation_id, extra_confirmed: true,
  }), 400);
  expectStatus(await call('POST', '/api/cart/items', highUser.token, { dish_id: expensive.id, quantity }), 200);
  const changedHigh = expectStatus(await call('POST', '/api/orders/preview', highUser.token), 200);
  assert.equal(expectStatus(await call('POST', '/api/orders', highUser.token, {
    confirmation_id: changedHigh.confirmation_id,
  }), 200).status, 'APPROVAL_REQUIRED');
  expectStatus(await call('POST', '/api/cart/items', highUser.token, { dish_id: safe.id }), 200);
  expectStatus(await call('POST', '/api/orders', highUser.token, {
    confirmation_id: changedHigh.confirmation_id, extra_confirmed: true,
  }), 400);
  const expiringHigh = expectStatus(await call('POST', '/api/orders/preview', highUser.token), 200);
  assert.equal(expectStatus(await call('POST', '/api/orders', highUser.token, {
    confirmation_id: expiringHigh.confirmation_id,
  }), 200).status, 'APPROVAL_REQUIRED');
  db.prepare('UPDATE confirmations SET expires_at = ? WHERE id = ?').run(Date.now() - 1, expiringHigh.confirmation_id);
  expectStatus(await call('POST', '/api/orders', highUser.token, {
    confirmation_id: expiringHigh.confirmation_id, extra_confirmed: true,
  }), 400);

  console.log('Phase 1 backend checks passed: seed, REST auth, profile/catalogue scope, cart safety/isolation, confirmation lifecycle, high-value approval, cancellation.');
} finally {
  await app.close();
  db.close();
  rmSync(directory, { recursive: true, force: true });
}
