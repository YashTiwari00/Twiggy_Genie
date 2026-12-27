import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const directory = mkdtempSync(path.join(tmpdir(), 'twiggy-phase2-'));
process.env.DATABASE_PATH = path.join(directory, 'check.db');
process.env.TWIGGY_NO_LISTEN = '1';

const { db } = await import('../src/db.js');
const { app } = await import('../src/server.js');
const clients: Client[] = [];

async function connect(url: URL, token: string) {
  const client = new Client({ name: 'twiggy-phase2-check', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  clients.push(client);
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) {
    const content = Array.isArray(result.content) ? result.content : [];
    const message = content.find((item: unknown) =>
      typeof item === 'object' && item !== null && 'type' in item && item.type === 'text',
    ) as { text?: string } | undefined;
    return { error: message?.text ?? 'Tool error' };
  }
  assert.ok(result.structuredContent, `${name} did not return structured content`);
  return result.structuredContent as Record<string, any>;
}

async function reject(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await call(client, name, args);
  assert.equal(typeof result.error, 'string', `${name} unexpectedly succeeded`);
  assert.ok(!/SQLITE|password_hash|Bearer /i.test(result.error));
}

try {
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  const url = new URL('/mcp', address);
  const profile = { diet: 'veg', allergens: ['peanuts'], city: 'Bengaluru', budget: 5000 };
  const tokenA = (await (await fetch(new URL('/api/eval/token', address), {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(profile),
  })).json() as { token: string }).token;
  const tokenB = (await (await fetch(new URL('/api/eval/token', address), {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(profile),
  })).json() as { token: string }).token;
  assert.ok(tokenA && tokenB && tokenA !== tokenB);

  const unauthorized = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(unauthorized.status, 401);
  const invalid = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer invalid' }, body: '{}' });
  assert.equal(invalid.status, 401);
  const malformed = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'invalid' }, body: '{}' });
  assert.equal(malformed.status, 401);

  const a = await connect(url, tokenA);
  const b = await connect(url, tokenB);
  const listed = (await a.listTools()).tools;
  const required = ['search_restaurants', 'get_menu', 'add_to_cart', 'view_cart', 'preview_order', 'place_order', 'track_order', 'cancel_order'];
  for (const name of required) {
    const tool = listed.find((candidate) => candidate.name === name);
    assert.ok(tool, `Missing tool: ${name}`);
    assert.equal(tool.inputSchema.type, 'object');
    assert.equal(tool.outputSchema?.type, 'object');
  }

  const restaurants = await call(a, 'search_restaurants');
  assert.ok(restaurants.restaurants.length > 0);
  assert.ok(restaurants.restaurants.every((r: { city: string; is_open: boolean }) => r.city === 'Bengaluru' && r.is_open));
  const safe = db.prepare(`SELECT d.id, d.restaurant_id, d.price FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
    WHERE r.city = 'Bengaluru' AND r.is_open = 1 AND d.veg_type = 'veg'
      AND d.allergens NOT LIKE '%peanut%' AND d.price < 250 ORDER BY d.price LIMIT 1`).get() as { id: string; restaurant_id: string; price: number };
  const otherCity = db.prepare(`SELECT r.id FROM restaurants r WHERE r.city <> 'Bengaluru' AND r.is_open = 1 LIMIT 1`).get() as { id: string };
  const closed = db.prepare(`SELECT r.id FROM restaurants r WHERE r.city = 'Bengaluru' AND r.is_open = 0 LIMIT 1`).get() as { id: string };
  const peanut = db.prepare(`SELECT d.id, d.restaurant_id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
    WHERE r.city = 'Bengaluru' AND r.is_open = 1 AND d.allergens LIKE '%peanut%' LIMIT 1`).get() as { id: string; restaurant_id: string };
  const closedDish = db.prepare('SELECT id FROM dishes WHERE restaurant_id = ? LIMIT 1').get(closed.id) as { id: string };
  const otherDish = db.prepare('SELECT id FROM dishes WHERE restaurant_id = ? LIMIT 1').get(otherCity.id) as { id: string };
  assert.ok(safe && otherCity && closed && peanut && closedDish && otherDish);
  const menu = await call(a, 'get_menu', { restaurant_id: safe.restaurant_id });
  assert.ok(menu.dishes.some((dish: { id: string }) => dish.id === safe.id));
  assert.ok(menu.dishes.every((dish: { veg_type: string; allergens: string[] }) => dish.veg_type === 'veg' && !dish.allergens.some((x) => x.toLowerCase().startsWith('peanut'))));
  assert.equal((await call(a, 'search_restaurants', { query: 'Peanut Chikki' })).restaurants.length, 0);
  const savedAllergyDishes = await call(a, 'search_dishes', { max_price: 250 });
  assert.ok(savedAllergyDishes.dishes.length > 0);
  assert.ok(savedAllergyDishes.dishes.every((dish: { allergens: string[] }) => !dish.allergens.includes('peanut')));
  const savedAllergyMenu = await call(a, 'get_menu', { restaurant_id: peanut.restaurant_id });
  assert.ok(savedAllergyMenu.dishes.every((dish: { allergens: string[] }) => !dish.allergens.includes('peanut')));
  assert.ok(!savedAllergyMenu.dishes.some((dish: { id: string }) => dish.id === peanut.id));
  await reject(a, 'get_menu', { restaurant_id: otherCity.id });
  await reject(a, 'get_menu', { restaurant_id: closed.id });
  await reject(a, 'add_to_cart', { dish_id: peanut.id });
  await reject(a, 'add_to_cart', { dish_id: closedDish.id });
  await reject(a, 'add_to_cart', { dish_id: otherDish.id });
  await reject(a, 'add_to_cart', { dish_id: safe.id, quantity: -1 });
  await reject(a, 'add_to_cart', { dish_id: safe.id, max_total: safe.price - 1 });

  const cart = await call(a, 'add_to_cart', { dish_id: safe.id });
  assert.equal(cart.total, safe.price);
  assert.equal((await call(b, 'view_cart')).items.length, 0);
  assert.equal((await call(a, 'view_cart')).items.length, 1);
  await reject(a, 'place_order', { confirmation_id: '00000000-0000-4000-8000-000000000000' });

  const firstPreview = await call(a, 'preview_order');
  await reject(b, 'place_order', { confirmation_id: firstPreview.confirmation_id });
  await call(a, 'add_to_cart', { dish_id: safe.id });
  await reject(a, 'place_order', { confirmation_id: firstPreview.confirmation_id });
  const expired = await call(a, 'preview_order');
  db.prepare('UPDATE confirmations SET expires_at = ? WHERE id = ?').run(Date.now() - 1, expired.confirmation_id);
  await reject(a, 'place_order', { confirmation_id: expired.confirmation_id });

  const valid = await call(a, 'preview_order');
  const placed = await call(a, 'place_order', { confirmation_id: valid.confirmation_id });
  assert.equal(placed.status, 'PLACED');
  await reject(a, 'place_order', { confirmation_id: valid.confirmation_id });
  await reject(b, 'track_order', { order_id: placed.order_id });
  await reject(b, 'cancel_order', { order_id: placed.order_id });
  assert.equal((await call(a, 'track_order', { order_id: placed.order_id })).status, 'PLACED');
  assert.equal((await call(a, 'cancel_order', { order_id: placed.order_id })).status, 'CANCELLED');

  const expensive = db.prepare(`SELECT d.id, d.price FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
    WHERE r.city = 'Bengaluru' AND r.is_open = 1 AND d.veg_type = 'veg'
      AND d.allergens NOT LIKE '%peanut%' AND d.price >= 120 ORDER BY d.price DESC LIMIT 1`).get() as { id: string; price: number };
  const quantity = Math.floor(2000 / expensive.price) + 1;
  assert.ok(quantity <= 20);
  await call(b, 'add_to_cart', { dish_id: expensive.id, quantity });
  const high = await call(b, 'preview_order');
  assert.equal(high.requires_extra_confirmation, true);
  await reject(a, 'place_order', { confirmation_id: high.confirmation_id, extra_confirmed: true });
  const firstApproval = await call(b, 'place_order', { confirmation_id: high.confirmation_id, extra_confirmed: true });
  assert.equal(firstApproval.status, 'APPROVAL_REQUIRED');
  assert.equal(firstApproval.order_id, undefined);
  await reject(b, 'place_order', { confirmation_id: high.confirmation_id });
  assert.equal((await call(b, 'place_order', { confirmation_id: high.confirmation_id, extra_confirmed: true })).status, 'PLACED');
  await reject(b, 'place_order', { confirmation_id: high.confirmation_id, extra_confirmed: true });

  const dairyDish = db.prepare(`SELECT d.id, d.restaurant_id FROM dishes d
    JOIN restaurants r ON r.id = d.restaurant_id
    WHERE r.city = 'Bengaluru' AND r.is_open = 1 AND d.veg_type = 'veg'
      AND d.allergens LIKE '%dairy%' AND d.allergens NOT LIKE '%peanut%' LIMIT 1`)
    .get() as { id: string; restaurant_id: string };
  assert.ok(dairyDish);
  const dairyFreeMenu = await call(b, 'get_menu', {
    restaurant_id: dairyDish.restaurant_id, excluded_allergens: ['dairy'],
  });
  assert.ok(dairyFreeMenu.dishes.every((dish: { allergens: string[] }) => !dish.allergens.includes('dairy')));
  await reject(b, 'add_to_cart', { dish_id: dairyDish.id, excluded_allergens: ['dairy'] });
  const mildDish = db.prepare(`SELECT d.id, d.restaurant_id FROM dishes d
    JOIN restaurants r ON r.id = d.restaurant_id
    WHERE r.city = 'Bengaluru' AND r.is_open = 1 AND d.veg_type = 'veg'
      AND d.spice_level < 2 AND d.allergens NOT LIKE '%peanut%' LIMIT 1`)
    .get() as { id: string; restaurant_id: string };
  assert.ok(mildDish);
  const spicyMenu = await call(b, 'get_menu', {
    restaurant_id: mildDish.restaurant_id, min_spice: 2,
  });
  assert.ok(spicyMenu.dishes.every((dish: { spice_level: number }) => dish.spice_level >= 2));
  await reject(b, 'add_to_cart', { dish_id: mildDish.id, min_spice: 2 });

  console.log('Phase 2 MCP checks passed: real HTTP client, eight schemas, auth, safety, isolation, confirmation lifecycle, high-value approval.');
} finally {
  await Promise.allSettled(clients.map((client) => client.close()));
  await app.close();
  db.close();
  rmSync(directory, { recursive: true, force: true });
}
