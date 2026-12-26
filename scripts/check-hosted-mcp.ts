import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const configuredBase = process.env.TWIGGY_BASE_URL;
if (!configuredBase) throw new Error('Set TWIGGY_BASE_URL to the deployed app origin.');
const base = new URL(configuredBase);
if (base.protocol !== 'https:') throw new Error('TWIGGY_BASE_URL must use HTTPS.');

async function jsonRequest(path: string, init?: RequestInit) {
  const response = await fetch(new URL(path, base), {
    ...init,
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}.`);
  return response.json() as Promise<Record<string, any>>;
}

async function toolCall(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) throw new Error(`${name} was rejected by the hosted MCP server.`);
  assert.ok(result.structuredContent, `${name} returned no structured content`);
  return result.structuredContent as Record<string, any>;
}

async function expectToolRejection(client: Client, name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });
  assert.equal(result.isError, true, `${name} unexpectedly succeeded`);
}

const health = await jsonRequest('/health');
assert.equal(health.ok, true);
const invalidToken = await fetch(new URL('/api/cart', base), {
  headers: { Authorization: 'Bearer invalid-hosted-smoke-token' },
  signal: AbortSignal.timeout(20_000),
});
assert.equal(invalidToken.status, 401);
const profile = { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 };
const created = await jsonRequest('/api/eval/token', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(profile),
});
assert.equal(typeof created.token, 'string');
const headers = { Authorization: `Bearer ${created.token}` };
const restCart = await jsonRequest('/api/cart', { headers });
assert.equal(restCart.items.length, 0);

const client = new Client({ name: 'twiggy-hosted-smoke', version: '1.0.0' });
try {
  const transport = new StreamableHTTPClientTransport(new URL('/mcp', base), {
    requestInit: { headers },
  });
  await client.connect(transport);
  const listed = (await client.listTools()).tools;
  const required = ['search_restaurants', 'get_menu', 'add_to_cart', 'view_cart',
    'preview_order', 'place_order', 'track_order', 'cancel_order'];
  for (const name of required) {
    const tool = listed.find((candidate) => candidate.name === name);
    assert.ok(tool, `Missing ${name}`);
    assert.equal(tool.inputSchema.type, 'object');
    assert.equal(tool.outputSchema?.type, 'object');
  }

  const search = await toolCall(client, 'search_restaurants', { veg: true, max_price: 500 });
  assert.ok(search.restaurants.length > 0, 'No safe open restaurants found');
  let selected: { id: string; name: string; price: number } | undefined;
  for (const restaurant of search.restaurants.slice(0, 10)) {
    const menu = await toolCall(client, 'get_menu', { restaurant_id: restaurant.id });
    selected = menu.dishes.find((dish: { price: number }) => dish.price <= 500);
    if (selected) break;
  }
  assert.ok(selected, 'No safe affordable dish found');
  const cart = await toolCall(client, 'add_to_cart', { dish_id: selected.id, quantity: 1 });
  assert.equal(cart.items.length, 1);
  assert.equal(cart.items[0].id, selected.id);
  const viewed = await toolCall(client, 'view_cart');
  assert.equal(viewed.items[0].id, selected.id);
  await expectToolRejection(client, 'place_order', {
    confirmation_id: '00000000-0000-4000-8000-000000000000',
  });
  const preview = await toolCall(client, 'preview_order');
  assert.equal(preview.total, selected.price);
  const placed = await toolCall(client, 'place_order', { confirmation_id: preview.confirmation_id });
  assert.equal(placed.status, 'PLACED');
  await expectToolRejection(client, 'place_order', { confirmation_id: preview.confirmation_id });
  const tracked = await toolCall(client, 'track_order', { order_id: placed.order_id });
  assert.equal(tracked.order_id ?? tracked.id, placed.order_id);
  console.log(`Hosted REST and MCP smoke passed: eight schemas, invalid token, cart, confirmation rejection/replay, placement, tracking. Test order ${placed.order_id}.`);
} finally {
  await client.close();
}
