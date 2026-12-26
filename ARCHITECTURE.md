# Architecture

## Current components

```text
MCP client ── bearer token ──┐
                             ├── Fastify service ── domain rules ── SQLite
Web/API client ─ bearer token┘                         │
                                                       └── seeded restaurant and dish catalogue
```

The product MCP endpoint and REST routes call the same domain functions. `src/domain.ts` owns identity creation, catalogue search, cart operations, safety checks, preview confirmation, order placement, and order lifecycle behavior. `src/db.ts` owns schema creation and idempotent dataset seeding.

For the hosted setup, the same Fastify service serves the browser, REST API, and MCP endpoint. The intended Railway storage is a volume at `/data` with `DATABASE_PATH=/data/twiggy.db`. The inspected production variable is instead `DATABASE_PATH=./data/twiggy.db`, and no volume was visible on the Railway Architecture canvas. The hosted browser and an official authenticated MCP client completed simulated order flows, and a page reload restored a test order. Existing SQLite data must be preserved before switching paths; persistence across a Railway restart is unverified. [Railway volume guidance](https://docs.railway.com/volumes).

```mermaid
flowchart LR
  Browser --> Service[Fastify service]
  MCPClient[MCP client] --> Service
  Service --> Domain[Shared domain rules]
  Service --> Provider[Groq tool calling]
  Domain --> SQLite[(SQLite in service filesystem; volume planned)]
```

## Identity and isolation

The eval route creates a fresh user and opaque bearer token and returns only `{ token }`. Account signup stores a salted scrypt password hash; login rotates the bearer token. Authenticated routes resolve the token to the user; user IDs are not accepted as authority from request bodies. Cart, confirmation, and order queries include the authenticated user ID.

## Order confirmation

`previewOrder` calculates the current cart and creates a five-minute confirmation containing user ID, profile constraints, cart fingerprint/version, budget ceiling, and total. `placeOrder` rechecks cart safety and restaurant availability, then verifies ownership, expiry, unused state, and fingerprint before consuming the confirmation and saving an immutable order snapshot. Totals above ₹2,000 also require a second confirmation flag.

## Delivery simulation

Tracking derives the lifecycle stage from elapsed time since placement (10 seconds per stage) and persists the latest stage. Cancellation is allowed only at `PLACED` and `ACCEPTED`.

## ETA

The current implementation uses Haversine distance from the user's coordinates, or a deterministic city-center fallback, to restaurant coordinates. It adds an approximate 0.35 km/minute travel estimate to the highest dish preparation time in the cart. This approximation is deterministic and should be tuned or documented in the evaluation results.

## Browser and evaluation

The browser in `public/` handles profile creation, Genie chat through `/api/chat`, visible tool trace, catalogue fallback when the provider is unconfigured, cart edits, explicit checkout, and tracking. It does not store the model key. Browser layout and error-state checks remain open under Phase 4.

`scripts/evaluate.ts` reads the supplied 40 intents, creates a fresh test user per case through `/api/eval/token`, calls chat, inspects the resulting cart, and records task misses separately from constraint violations and request errors. `scripts/run-local-eval.ts` starts the same Fastify service with a separate SQLite database for calibration or a final run. Reports are written under ignored `reports/`. The first 25-intent OpenRouter baseline produced 18 passes; a rerun of the same IDs after search and scoring changes produced 21 passes, with no recorded constraint violations in either run. Future reports retain tool traces and cart snapshots for failure review.

## Agent backend

`src/agent.ts` defines the chat state machine, per-user conversation storage, compact recent text history, tool traces, token usage, and optional cost calculation. `src/provider.ts` adapts the OpenAI-compatible chat-completions API and validates its responses; a local scripted provider exercises it without a model key. `src/userTools.ts` is the shared validated tool catalogue used by both product MCP and `/api/chat`.

The agent dispatches discovery and cart tools through the shared catalogue. `set_cart_quantity` means a final count, so “make it two” does not add two more. A budget stated as “under ₹300” is applied by code to cart operations even if the provider omits it. A successful preview is rendered from the actual tool result and stored in `chat_sessions`. A later explicit approval is handled directly in code, using the domain confirmation ID; orders above ₹2,000 need a distinct second approval. The domain still validates user, cart fingerprint, expiry, and restaurant safety. Chat and confirmation state are scoped by user and session.

The Phase 3 scripted check proves backend orchestration and rejection paths through the HTTP route. The user's live browser flow has shown restaurant search, a named menu, and a cart addition through OpenRouter. The agent retains small user-scoped restaurant and dish ID references from successful tool results so follow-up names resolve to the existing domain tools. Restaurant search also matches dish names while keeping profile safety filters in the shared domain. Chat currently returns JSON rather than a streaming response. Both 25-intent runs and their remaining task failures are documented in README.
