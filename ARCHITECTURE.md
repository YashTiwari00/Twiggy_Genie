# Architecture

## Current components

```text
MCP client ── bearer token ──┐
                             ├── Fastify service ── domain rules ── SQLite
Web/API client ─ bearer token┘                         │
                                                       └── seeded restaurant and dish catalogue
```

The product MCP endpoint and REST routes call the same domain functions. `src/domain.ts` owns identity creation, catalogue search, cart operations, safety checks, preview confirmation, order placement, and order lifecycle behavior. `src/db.ts` owns schema creation and idempotent dataset seeding.

## Identity and isolation

The eval route creates a fresh user and opaque bearer token and returns only `{ token }`. Account signup stores a salted scrypt password hash; login rotates the bearer token. Authenticated routes resolve the token to the user; user IDs are not accepted as authority from request bodies. Cart, confirmation, and order queries include the authenticated user ID.

## Order confirmation

`previewOrder` calculates the current cart and creates a five-minute confirmation containing user ID, profile constraints, cart fingerprint/version, budget ceiling, and total. `placeOrder` rechecks cart safety and restaurant availability, then verifies ownership, expiry, unused state, and fingerprint before consuming the confirmation and saving an immutable order snapshot. Totals above ₹2,000 also require a second confirmation flag.

## Delivery simulation

Tracking derives the lifecycle stage from elapsed time since placement (10 seconds per stage) and persists the latest stage. Cancellation is allowed only at `PLACED` and `ACCEPTED`.

## ETA

The current implementation uses Haversine distance from the user's coordinates, or a deterministic city-center fallback, to restaurant coordinates. It adds an approximate 0.35 km/minute travel estimate to the highest dish preparation time in the cart. This approximation is deterministic and should be tuned or documented in the evaluation results.

## Planned components

The first browser shell is in `public/`; it handles profile creation, menu discovery, cart edits, and explicit checkout. The browser chat is still a lightweight local catalogue filter. The next frontend slice will connect chat to `/api/chat`, show the returned tool trace, and keep the cart preview visible. An evaluation runner will map the supplied 40 intents to explicit assertions and report failures and timing.

## Agent backend

`src/agent.ts` defines the chat state machine, per-user conversation storage, compact recent text history, tool traces, token usage, and optional cost calculation. `src/provider.ts` adapts the OpenAI-compatible chat-completions API and validates its responses; a local scripted provider exercises it without a model key. `src/userTools.ts` is the shared validated tool catalogue used by both product MCP and `/api/chat`.

The agent dispatches discovery and cart tools through the shared catalogue. `set_cart_quantity` means a final count, so “make it two” does not add two more. A budget stated as “under ₹300” is applied by code to cart operations even if the provider omits it. A successful preview is rendered from the actual tool result and stored in `chat_sessions`. A later explicit approval is handled directly in code, using the domain confirmation ID; orders above ₹2,000 need a distinct second approval. The domain still validates user, cart fingerprint, expiry, and restaurant safety. Chat and confirmation state are scoped by user and session.

The Phase 3 scripted check proves backend orchestration and rejection paths through the HTTP route. A live model call and streaming response have not been verified. The browser still needs to switch from its local catalogue filter to this endpoint.
