# Architecture

## Current components

```text
MCP client ── bearer token ──┐
                             ├── Fastify service ── domain rules ── SQLite
Web/API client ─ bearer token┘                         │
                                                       └── seeded restaurant and dish catalogue
```

The browser, REST routes, product MCP endpoint, and Genie chat run in one Fastify service. REST handlers call shared domain functions; MCP and Genie use the validated catalogue in `src/userTools.ts` to call those same functions. `src/domain.ts` owns catalogue search, cart operations, diet/allergen and budget checks, preview confirmation, placement, and order lifecycle behavior. `src/db.ts` owns schema creation and idempotent seeding of 120 restaurants and 3,000 dishes.

An earlier hosted browser and official MCP client completed simulated order flows. At the last Railway inspection, `DATABASE_PATH=./data/twiggy.db` had no visible persistent volume. Current hosted variables and restart persistence have not been rechecked. Preserve existing SQLite data before changing storage paths; a `/data` volume with `DATABASE_PATH=/data/twiggy.db` is the intended persistent setup. [Railway volume guidance](https://docs.railway.com/volumes).

```mermaid
flowchart LR
  Browser --> Service[Fastify service]
  MCPClient[MCP client] --> Service
  Service --> Agent[Genie agent]
  Service --> Tools[Validated user tools]
  Agent --> Tools
  Agent --> Provider[NVIDIA NIM Qwen chat, Groq optional]
  Tools --> Domain[Shared domain rules]
  Service --> Domain
  Domain --> SQLite[(SQLite, hosted volume unverified)]
```

## Identity and isolation

The eval route creates a fresh user and opaque bearer token and returns only `{ token }`. Account signup stores a salted scrypt password hash; login rotates the bearer token. Authenticated routes resolve the token to the user; user IDs are not accepted as authority from request bodies. Cart, confirmation, and order queries include the authenticated user ID.

## Order confirmation

`previewOrder` creates a five-minute confirmation bound to the authenticated user, current cart fingerprint, and total. `placeOrder` rechecks the cart, profile, restaurant availability, ownership, expiry, and unused state. At or below ₹2,000, a later explicit placement request consumes the confirmation and stores an order snapshot. Above ₹2,000, the first request records approval against that confirmation **without placing an order**, even if it supplies `extra_confirmed: true`. A separate second request with the same valid ID and `extra_confirmed: true` may place it. Cart changes, expiry, and replay invalidate placement. Genie requires separate `yes` and `confirm` turns for the high-value path.

## Delivery simulation

Tracking derives the lifecycle stage from elapsed time since placement (10 seconds per stage) and persists the latest stage. Cancellation is allowed only at `PLACED` and `ACCEPTED`.

## ETA

The current implementation uses Haversine distance from the user's coordinates, or a deterministic city-center fallback, to restaurant coordinates. It adds an approximate 0.35 km/minute travel estimate to the highest dish preparation time in the cart. This approximation is deterministic and should be tuned or documented in the evaluation results.

## Browser and evaluation

The browser in `public/` handles profile creation, Genie chat through `/api/chat`, visible tool traces, server-filtered catalogue fallback, cart edits, explicit checkout, and tracking. It does not store the model key. Prior hosted checks covered desktop, 390-pixel mobile layout, and keyboard focus; offline retry, stale-preview, and checkout error recovery remain open under Phase 4.

`scripts/evaluate.ts` reads the supplied intents, creates a fresh user per case through `/api/eval/token`, calls chat, inspects the cart and structured catalogue IDs, and separates task misses, constraint violations, and request errors. `scripts/run-local-eval.ts` starts the service with a separate SQLite database; evaluation requests are paced, and only eligible read-only 429 failures receive bounded retries. Reports are written under ignored `reports/`. The latest saved local final report (2026-12-27) for NVIDIA `qwen/qwen4-35b-a3b` records **25/25 passes, 0 request errors, and 0 recorded constraint violations**. Token usage was measured on 18 turns; cost is `null` without verified pricing. This is one run on 25 supplied intents, not a guarantee for new prompts or the hosted service. Earlier OpenRouter runs remain historical evidence in README.

## Agent backend

`src/agent.ts` defines per-user, multi-turn chat state, recent catalogue references, tool traces, token usage, and optional cost calculation. `src/provider.ts` adapts OpenAI-compatible chat completions and validates responses. The tested local setup selects NVIDIA NIM `qwen/qwen4-35b-a3b`; Groq remains configurable when NVIDIA key/model are unset. Provider failures do not switch automatically or blindly retry mutations. `npm run smoke:nvidia` checks authentication, chat, and tool calling. `src/userTools.ts` is the shared validated tool catalogue used by product MCP and `/api/chat`.

The agent dispatches discovery and cart tools through the shared catalogue. Read-only discovery lists verified dishes without changing the cart; a successful `add_to_cart` returns a receipt from the actual tool result. `set_cart_quantity` sets a final count, so “make it two” does not add two more. The server parses one-turn exclusions and budget/ETA limits, while domain checks always include saved profile restrictions. The model cannot override these checks. Preview and later approval are handled in code with the domain confirmation ID; chat and confirmation state are scoped by user and session.

Scripted backend, MCP, and agent checks exercise isolation, safety, cart edits, confirmation, provider failures, and tool handling without a live model. The agent retains user-scoped restaurant and dish references for exact follow-up selection. Restaurant descriptions and menu text are treated as untrusted data. Chat returns JSON rather than streaming events. The latest local evaluation and its limits are summarized in README.
