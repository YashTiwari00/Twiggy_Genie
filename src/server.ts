import { readFile } from 'node:fs/promises';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import {
  addToCart,
  cancelOrder,
  createUser,
  getSafeMenu,
  login,
  placeOrder,
  previewOrder,
  requestDishFilters,
  requestedAllergens,
  requestsVegetarian,
  removeFromCart,
  setCartQuantity,
  searchRestaurants,
  trackOrder,
  updateProfile,
  userByToken,
  viewCart,
  type AuthenticatedProfile,
} from './domain.js';
import { db } from './db.js';
import { createUserTools, executeUserTool } from './userTools.js';
import { newChatSessionId, runChatTurn } from './agent.js';
import { ProviderError } from './provider.js';

const app = Fastify({ logger: process.env.TWIGGY_NO_LISTEN !== '1' });
const port = Number(process.env.PORT ?? 3000);

const profileSchema = z.object({
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']),
  allergens: z.array(z.string()).default([]),
  city: z.string().trim().min(2),
  budget: z.number().positive().default(500),
  address: z.string().trim().optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  email: z.string().email().optional(),
  password: z.string().min(8).optional(),
});

const signupSchema = profileSchema.extend({
  email: z.string().email(),
  password: z.string().min(8),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const cartItemSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(1).max(20).default(1),
  max_total: z.number().positive().optional(),
  max_eta: z.number().positive().optional(),
  request_text: z.string().max(2000).optional(),
});

const orderSchema = z.object({
  confirmation_id: z.string().uuid(),
  extra_confirmed: z.boolean().default(false),
});

const chatSchema = z.object({
  session_id: z.string().uuid().optional(),
  message: z.string().trim().min(1).max(2000),
});

const restaurantQuerySchema = z.object({
  q: z.string().default(''),
  cuisine: z.string().optional(),
  veg: z.enum(['true', 'false']).optional().transform((value) => value === 'true'),
  max_price: z.coerce.number().positive().optional(),
  min_rating: z.coerce.number().min(0).max(5).optional(),
  max_eta: z.coerce.number().positive().optional(),
  request_text: z.string().max(2000).optional(),
});

function authenticatedUser(
  request: FastifyRequest,
  reply: FastifyReply,
): AuthenticatedProfile | null {
  const token = request.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!token) {
    reply.code(401).send({ error: 'Bearer token required.' });
    return null;
  }

  const user = userByToken(token);
  if (!user) {
    reply.code(401).send({ error: 'Invalid bearer token.' });
    return null;
  }
  return { ...user, allergens: JSON.parse(user.allergens) as string[] };
}

function sendError(reply: FastifyReply, error: unknown, status = 400) {
  return reply.code(status).send({
    error: error instanceof Error ? error.message : 'Unexpected error.',
  });
}

app.get('/', async (_request, reply) =>
  reply.type('text/html').send(await readFile('public/index.html', 'utf8')),
);

app.get('/app.js', async (_request, reply) =>
  reply
    .type('application/javascript')
    .send(await readFile('public/app.js', 'utf8')),
);

app.get('/styles.css', async (_request, reply) =>
  reply.type('text/css').send(await readFile('public/styles.css', 'utf8')),
);

app.get('/health', async () => ({ ok: true }));

app.post('/api/eval/token', async (request, reply) => {
  const parsed = profileSchema.safeParse(request.body);
  if (!parsed.success) return sendError(reply, parsed.error.flatten());
  const { token } = createUser(parsed.data);
  return { token };
});

app.post('/api/auth/signup', async (request, reply) => {
  const parsed = signupSchema.safeParse(request.body);
  if (!parsed.success) return sendError(reply, parsed.error.flatten());
  try {
    return createUser(parsed.data);
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes('UNIQUE constraint failed: users.email')) {
      throw error;
    }
    return reply.code(409).send({
      error: 'An account with this email already exists.',
    });
  }
});

app.post('/api/auth/login', async (request, reply) => {
  const parsed = loginSchema.safeParse(request.body);
  if (!parsed.success) return sendError(reply, parsed.error.flatten());
  const user = login(parsed.data.email, parsed.data.password);
  if (!user) return reply.code(401).send({ error: 'Email or password is incorrect.' });
  return user;
});

app.get('/api/profile', async (request, reply) => {
  const user = authenticatedUser(request, reply);
  return user ?? reply;
});

app.put('/api/profile', async (request, reply) => {
  const user = authenticatedUser(request, reply);
  if (!user) return reply;
  const parsed = profileSchema.safeParse(request.body);
  if (!parsed.success) return sendError(reply, parsed.error.flatten());
  return updateProfile(user, parsed.data);
});

app.get('/api/restaurants', async (request, reply) => {
  const user = authenticatedUser(request, reply);
  if (!user) return reply;
  const parsed = restaurantQuerySchema.safeParse(request.query);
  if (!parsed.success) return sendError(reply, parsed.error.flatten());
  try {
    const excluded_allergens = requestedAllergens(parsed.data.request_text ?? '');
    return { restaurants: searchRestaurants(user, parsed.data.q, {
      ...parsed.data, veg: parsed.data.veg || requestsVegetarian(parsed.data.request_text ?? ''), excluded_allergens,
    }) };
  } catch (error) { return sendError(reply, error); }
});

app.get<{ Params: { id: string } }>(
  '/api/restaurants/:id/menu',
  async (request, reply) => {
    const user = authenticatedUser(request, reply);
    if (!user) return reply;
    try {
      const parsed = z.object({ request_text: z.string().max(2000).optional() }).parse(request.query);
      const filters = requestDishFilters(parsed.request_text ?? '');
      const cart = viewCart(user);
      const budget = Math.min(user.budget, cart.budget_limit, filters.max_total ?? user.budget) - cart.total;
      return { dishes: getSafeMenu(user, request.params.id,
        filters.excluded_allergens, filters.veg_only, filters)
        .filter((dish) => dish.price <= budget &&
          (filters.max_eta === undefined || Math.max(cart.eta_minutes, dish.eta_minutes) <= filters.max_eta)) };
    } catch (error) {
      return sendError(reply, error, 404);
    }
  },
);

app.get('/api/cart', async (request, reply) => {
  const user = authenticatedUser(request, reply);
  return user ? viewCart(user) : reply;
});

app.post('/api/cart/items', async (request, reply) => {
  const user = authenticatedUser(request, reply);
  if (!user) return reply;
  const parsed = cartItemSchema.safeParse(request.body);
  if (!parsed.success) return sendError(reply, parsed.error.flatten());
  try {
    const filters = requestDishFilters(parsed.data.request_text ?? '');
    return addToCart(
      user,
      parsed.data.dish_id,
      parsed.data.quantity,
      parsed.data.max_total === undefined && filters.max_total === undefined ? undefined :
        Math.min(parsed.data.max_total ?? Number.POSITIVE_INFINITY, filters.max_total ?? Number.POSITIVE_INFINITY),
      parsed.data.max_eta === undefined && filters.max_eta === undefined ? undefined :
        Math.min(parsed.data.max_eta ?? Number.POSITIVE_INFINITY, filters.max_eta ?? Number.POSITIVE_INFINITY),
      filters.excluded_allergens,
      filters.veg_only,
      filters,
    );
  } catch (error) {
    return sendError(reply, error);
  }
});

app.delete<{ Params: { dishId: string } }>(
  '/api/cart/items/:dishId',
  async (request, reply) => {
    const user = authenticatedUser(request, reply);
    if (!user) return reply;
    return removeFromCart(user, request.params.dishId);
  },
);

app.put<{ Params: { dishId: string } }>(
  '/api/cart/items/:dishId',
  async (request, reply) => {
    const user = authenticatedUser(request, reply);
    if (!user) return reply;
    const parsed = z.object({ quantity: z.number().int().min(0).max(20) }).safeParse(request.body);
    if (!parsed.success) return sendError(reply, parsed.error.flatten());
    try {
      return setCartQuantity(user, request.params.dishId, parsed.data.quantity);
    } catch (error) {
      return sendError(reply, error);
    }
  },
);

app.post('/api/orders/preview', async (request, reply) => {
  const user = authenticatedUser(request, reply);
  if (!user) return reply;
  try {
    return previewOrder(user);
  } catch (error) {
    return sendError(reply, error);
  }
});

app.post('/api/orders', async (request, reply) => {
  const user = authenticatedUser(request, reply);
  if (!user) return reply;
  const parsed = orderSchema.safeParse(request.body);
  if (!parsed.success) return sendError(reply, parsed.error.flatten());
  try {
    return placeOrder(
      user,
      parsed.data.confirmation_id,
      parsed.data.extra_confirmed,
    );
  } catch (error) {
    return sendError(reply, error);
  }
});

app.get<{ Params: { id: string } }>(
  '/api/orders/:id',
  async (request, reply) => {
    const user = authenticatedUser(request, reply);
    if (!user) return reply;
    try {
      return trackOrder(user, request.params.id);
    } catch (error) {
      return sendError(reply, error, 404);
    }
  },
);

app.post<{ Params: { id: string } }>(
  '/api/orders/:id/cancel',
  async (request, reply) => {
    const user = authenticatedUser(request, reply);
    if (!user) return reply;
    try {
      return cancelOrder(user, request.params.id);
    } catch (error) {
      return sendError(reply, error, error instanceof Error && error.message === 'Order not found.' ? 404 : 400);
    }
  },
);

app.post('/api/chat', async (request, reply) => {
  const user = authenticatedUser(request, reply);
  if (!user) return reply;
  const parsed = chatSchema.safeParse(request.body);
  if (!parsed.success) return sendError(reply, parsed.error.flatten());
  const sessionId = parsed.data.session_id ?? newChatSessionId();

  try {
    return await runChatTurn(
      user,
      sessionId,
      parsed.data.message,
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Genie could not complete the request.';
    const status = message.startsWith('Genie needs') ||
      (error instanceof ProviderError && ['rate_limit', 'unavailable', 'timeout', 'network'].includes(error.kind))
      ? 503 : 502;
    return reply.code(status).send({
      error: message, session_id: sessionId,
      ...(error instanceof ProviderError ? {
        provider_error: error.kind,
        ...(error.retryAfterSeconds ? { retry_after_seconds: error.retryAfterSeconds } : {}),
      } : {}),
    });
  }
});

function makeMcp(user: AuthenticatedProfile) {
  const server = new McpServer({ name: 'twiggy-genie', version: '0.1.0' });
  const tools = createUserTools(user);
  for (const tool of tools) {
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: tool.inputSchema,
        outputSchema: tool.outputSchema,
      },
      async (args) => {
        try {
          const data = executeUserTool(tools, tool.name, args);
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(data) }],
            structuredContent: data as Record<string, unknown>,
          };
        } catch (error) {
          const message =
            error instanceof z.ZodError ||
            (error instanceof Error && /SQLITE|constraint failed|database is/i.test(error.message))
              ? 'Invalid tool input or unavailable data.'
              : error instanceof Error
                ? error.message
                : 'Unexpected error.';
          return {
            isError: true,
            content: [
              {
                type: 'text' as const,
                text: message,
              },
            ],
          };
        }
      },
    );
  }

  return server;
}

app.all('/mcp', async (request, reply) => {
  const user = authenticatedUser(request, reply);
  if (!user) return reply;

  const server = makeMcp(user);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  await server.connect(transport);
  reply.raw.once('close', () => {
    void server.close().catch((error: unknown) => app.log.error(error));
  });
  await transport.handleRequest(request.raw, reply.raw, request.body);
  reply.hijack();
});

export { app };

if (process.env.TWIGGY_NO_LISTEN !== '1') {
  await app.listen({ port, host: '0.0.0.0' });
  app.log.info(`Twiggy Genie API listening on ${port}`);
}
