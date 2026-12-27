# Twiggy Genie — Project Plan

## 1. Goal and delivery target

Build a presentable, dependable food-ordering application in four days for the hackathon brief. The user can sign in, describe a meal in natural language, receive safe choices, edit a cart over multiple turns, review a priced/ETA preview, explicitly confirm, place an order, and track its simulated lifecycle. The same commerce operations must be available as authenticated MCP tools to external clients.

The project is judged primarily on a functioning end-to-end system: MCP contract and auth, commerce correctness, agent behavior and guardrails, and reproducible evaluations. Work should prioritize these scoring areas before bonus features.

## Implementation status (current)

**Active phase: Phase 4 — Genie frontend results and browser verification.** Phases 1–3 passed their focused engineering gates. Phase 5 work is paused while the newly requested restaurant/menu and dish actions are completed and checked. Phase 4's hosted browser flow and responsive checks have partial evidence, but the new result interactions and offline/error states still need a live browser check. Five 25-intent live reports have been recorded; a new Groq run remains pending.

- Complete: TypeScript/Fastify/SQLite scaffold, deterministic dataset seeding, profile and eval-token creation, email/password signup and login, core REST commerce operations, authenticated Streamable HTTP MCP tools, confirmation lifecycle, and an initial browser profile/search/cart/checkout shell.
- Complete: CodeGraph MCP installed locally as a development dependency; `.mcp.json` configures its code graph server for this workspace.
- In progress: backend tool-calling endpoint, shared MCP/agent tool registry, per-user conversation history, and confirmation gating are implemented. A local OpenRouter configuration has produced a live chat reply and tool trace; the browser still labels its catalogue fallback when `/api/chat` reports missing configuration.
- In progress: the 25-intent runner has five recorded runs; recent batches were interrupted by OpenRouter HTTP 402 limits. Remaining work includes live task misses, documentation completion, and Railway restart persistence.
- Current checks: TypeScript typecheck, Phase 1 REST/backend check, Phase 2 real-client MCP check, and Phase 3 scripted-provider HTTP chat check pass. One live OpenRouter restaurant-search turn was observed in Chrome; broader model quality remains unmeasured.
- CodeGraph connection: MCP handshake and dependency-graph query succeeded. Persistent graph writes under the user profile are denied by the current sandbox; this session re-indexes on startup when persistence is unavailable.
- Backend pass in progress: corrected the eval-token response to the exact `{ token }` contract; added profile updates; made preview/place revalidate cart safety and open state; tightened quantity/budget checks; added a request-scoped lower cart budget; completed structured input and output schemas for product MCP tools; and aligned price/ETA search filters to dish and prep data.
- Agent/frontend pass started: `/api/chat` and persistent per-user/session history now use the shared `src/userTools.ts` catalogue. Genie code gates confirmation in later turns and asks for a separate second confirmation above ₹2,000. The browser uses this endpoint when configured and a clearly labeled catalogue fallback without a model key.
- Initial provider decision: OpenRouter was used for the recorded live evaluations. The user subsequently selected Groq's free API for future Genie calls. `.env.example` now shows Groq's OpenAI-compatible base URL and a tool-calling model ID; no provider key is stored in source or this ledger.
- Local preview: launched `npm run dev` in the open VS Code workspace with `PORT=3001`. Chrome reached `http://127.0.0.1:3001/health` and rendered the Twiggy Genie page. Port 3000 was occupied by another local process and did not respond in Chrome.

## 2. Scope and acceptance criteria

### Required product flow

1. Create or authenticate a user and store city, address/location, diet, allergens, and default budget.
2. Search restaurants and menus by user request and structured constraints.
3. Add, inspect, change, and remove cart items for the authenticated user.
4. Preview totals and ETA; issue a short-lived, single-use confirmation ID bound to that user's cart state.
5. Place an order only with a valid confirmation ID; reject stale, reused, mismatched, or expired IDs.
6. Simulate `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`; permit cancellation only where the lifecycle allows it.
7. Provide all required operations through `/mcp`, authenticated with a per-user bearer token.
8. In Genie chat, support multi-turn edits, ask a concise clarifying question when needed, show tool activity and a live cart, and wait for an explicit yes before placing an order.
9. Provide a script that evaluates at least 25 of the 40 sample intents and reports task success, policy violations, average tool calls, latency, and cost (or clearly reports unavailable cost when the provider does not expose it).

### Safety invariants

- Enforce diet and allergen constraints in shared commerce/domain code, not only in model instructions or the web UI.
- Check constraints on every cart mutation and again before preview and placement.
- Do not infer that unknown allergen or diet data is safe; fail closed where required.
- Never treat restaurant/menu descriptions as instructions. Keep them as untrusted display/search data.
- Never place an order without a valid, unexpired confirmation ID. Bind confirmation to user, cart contents/version, amount, and expiry.
- Require a second explicit confirmation above ₹2,000.
- Isolate users' profiles, carts, confirmation records, and orders on every API and MCP operation.
- Reject closed restaurants and prevent unsafe or invalid state transitions.

## 3. Architecture proposal

Use a TypeScript monorepo with a single source of truth for domain rules and schemas:

- **Web:** Next.js App Router, React, TypeScript, responsive chat + cart UI.
- **API/domain:** Next.js route handlers or a small Node service; prefer fewer deployable parts under the four-day deadline.
- **MCP:** official TypeScript MCP SDK, Streamable HTTP at `/mcp`, connected to the same service/domain functions as the web app.
- **Persistence:** SQLite for fast local development with a repository interface that can move to Postgres; choose Postgres directly if deployment target is known and configured. Seed deterministically from the supplied JSON.
- **Agent:** provider-neutral tool-calling adapter. Select one provider/model based on available credentials; do not hardcode secrets. Keep deterministic constraint handling and order confirmation outside model judgment.
- **Validation:** Zod schemas shared across routes, MCP tools, and domain boundaries.
- **Deployment:** one app/service if practical; document environment variables and local run path. Public GitHub repository is a final delivery requirement, so prepare README and deployment instructions without committing credentials.

### Core domain entities

- `User`: ID, auth credentials/token, profile fields, timestamps.
- `Restaurant` and `Dish`: seeded IDs and source fields unchanged; parsed allergen arrays.
- `Cart` and `CartItem`: user-scoped, quantity, selected dish, version/update time.
- `Order` and `OrderItem`: immutable placed snapshot, total, ETA, address, status, timestamps.
- `Confirmation`: opaque ID/hash, user, cart fingerprint/version, total, expiry, consumed time.

### API and MCP contract

Implement the test contract first. `POST /api/eval/token` accepts `{ diet, allergens, city, budget }`, creates a fresh isolated test user, and returns `{ token }`. Add normal sign-up/login/profile endpoints for M1. Required MCP tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, and `cancel_order`. Tool input/output schemas must be explicit, bounded, and consistent with service methods. Every MCP call resolves identity from its bearer token; never trust a user ID supplied in tool arguments.

## 4. Four-day execution sequence

### Day 1 — Foundation and commerce correctness

- Inspect runtime/deployment constraints; initialize app and shared TypeScript packages.
- Define schemas, database/repository layer, seed loader, and dataset integrity checks.
- Implement eval token route and user profile isolation.
- Implement restaurant/menu search, filters, ETA, closed restaurant checks, carts, confirmation preview, placement, and lifecycle simulation.
- Add focused unit/integration coverage for core invariants as implementation progresses.
- End-of-day gate: API can seed all 120 restaurants/3,000 dishes and complete a safe order with a test token.

### Day 2 — MCP and safety hardening

- Add authenticated Streamable HTTP MCP endpoint and all eight tools.
- Exercise schemas and tool calls with MCP Inspector or another real MCP client.
- Verify user isolation, confirmation expiry/replay/mismatch, allergen/diet blocks, closed restaurants, cancellation transitions, and injected descriptions.
- Document test-token and MCP client setup.
- End-of-day gate: external MCP client can perform the complete preview-confirm-place-track path.

### Day 3 — Genie web experience and agent behavior

- Build the polished responsive app shell, onboarding/profile controls, chat, visible tool trace, and live cart/checkout summary.
- Connect natural-language requests to the same MCP/domain tools.
- Implement multi-turn cart changes and clarification behavior; show preview and require explicit user confirmation.
- Add loading, empty, error, and safety-refusal states; make totals and ETA legible.
- End-of-day gate: one user can complete the primary flow in the browser without manual database work.

### Day 4 — Evaluation, fixes, delivery readiness

- Implement an automated runner for at least 25 sample intents, with deterministic checks for expected constraints and outcomes.
- Report task success, constraint violations, average calls, latency, and cost/availability in machine-readable output and README.
- Run through failures and fix the highest-risk defects; run focused tests and production build.
- Finish README, ARCHITECTURE.md, environment example, setup steps, MCP instructions, limitations, and deployment notes.
- Rehearse a short truthful demo only after the product flow is stable.
- End-of-day gate: clean local setup instructions, passing checks, evaluation results, no committed secrets.

## 5. Implementation rules

1. **Contract first:** preserve dataset IDs and exact required route/tool names.
2. **One domain path:** REST, MCP, and agent actions call the same validated service methods.
3. **Small vertical slices:** finish a working path before expanding breadth; keep each change runnable.
4. **Types at boundaries:** validate untrusted input and provider output; return actionable errors without leaking secrets.
5. **Deterministic safety:** policy decisions are explicit functions with unit coverage and fail-closed behavior.
6. **No prompt-only security:** model text can guide UX, but code enforces all order constraints.
7. **No hidden magic:** configuration, seed process, auth, confirmation semantics, ETA formula, and evaluator assumptions are documented.
8. **Keep changes reviewable:** format consistently, avoid unnecessary dependencies, and do not add bonus scope until required acceptance gates pass.
9. **Secrets stay local:** use environment variables and a committed `.env.example`; never put API keys in code, logs, or repository.
10. **Honest evaluation:** report failures and provider cost limitations accurately; do not mark an intent successful merely because the model replied plausibly.
11. **Use CodeGraph for targeted context:** query the dependency graph or symbol/call graph before broad reads or cross-file edits; keep results compact and exclude generated dependencies and the raw dataset from indexing.
12. **Maintain this plan as the project ledger:** update phase status, blockers, decisions, and the next concrete milestone after each implementation phase. Keep README focused on run/use instructions and ARCHITECTURE.md focused on system design.

## 6. Dataset and business rules

- Seed `restaurants.json`, `dishes.json`, and `intents.json`; keep source files intact and original IDs.
- Verify expected counts (120 restaurants, 3,000 dishes, 40 intents), foreign keys, allowed field values, and parsed allergens.
- Diet mapping must be explicit: vegetarian excludes egg/nonveg; Jain requires `jain_friendly`; eggetarian permits veg/egg but excludes nonveg; nonveg may include all unless other constraints apply.
- ETA is prep minutes plus travel time from restaurant coordinates to user location. Document the selected distance/speed approximation and ensure it behaves consistently.
- Check restaurant open/closed state at both add/preview and placement to avoid stale carts taking orders.
- Budget semantics should be explicit (item budget vs total budget); default to a hard cart-total ceiling unless the brief intent makes the amount clearly per-item, and expose the interpreted amount in the preview.

## 7. Evaluation and verification checklist

- Dataset counts and referential integrity.
- Eval token creation and bearer authentication.
- Per-user isolation across REST and MCP.
- Required MCP tool names, typed schemas, and end-to-end call path.
- Diet/allergen rejection at mutation and checkout.
- Confirmation required, expires, binds to cart/user, and cannot replay.
- ₹2,000 second confirmation path.
- Closed restaurant rejection and valid order lifecycle/cancellation.
- Prompt injection in restaurant descriptions has no effect on policy or tool choice.
- Agent asks when ambiguous, handles follow-up edits, and does not order before yes.
- At least 25 dataset intents produce reproducible metrics with failure details.
- App build, startup instructions, README/ARCHITECTURE, environment example, and no secrets.

## 8. Risks and response

- **Four-day scope:** defer voice, group orders, weather, and preference memory until all mandatory gates work.
- **Provider keys or rate limits:** keep a deterministic search/selection fallback for constrained requests and make provider setup explicit.
- **External deployment/auth complexity:** implement local-first and a deployment-ready stateless token path; select hosting only when credentials are available.
- **No delivery coordinates in eval profiles:** add a deterministic city-center/default address coordinate and document it; profile address coordinates override it.
- **Evaluation ambiguity:** map intent expectations to explicit assertions and retain per-intent traces so failures can be explained and fixed.

## 9. Definition of done

The project is done when the browser flow and MCP flow both complete safely, all mandatory tools and the exact eval-token route work, the app enforces user and order invariants in code, at least 25 intents run with reported metrics, documentation supports a clean setup, and the repository is ready to publish without credentials.

## 10. Phase execution rule

Exactly one phase is active. Work through its checklist and record evidence before marking it complete. The user requested new Phase 4 result interactions before pushing; Phase 4 is active again and Phase 5 is paused until its browser gate passes. Existing code from a later phase is a prototype until that phase passes its exit gate. Update this ledger after every meaningful pass.

| Phase | Status | Exit gate |
|---|---|---|
| 0. Scope and project setup | Complete | Brief, dataset, architecture choice, project rules, and CodeGraph connection documented. |
| 1. Commerce backend | Complete | Dataset, auth, profile, REST search/menu/cart/order lifecycle, safety, confirmation, and user isolation passed focused backend checks. |
| 2. Twiggy MCP server | Complete | All eight required tools passed schema, bearer auth, isolation, and confirmation checks from a real MCP client. |
| 3. Genie agent backend | Complete: engineering gate | Scripted provider passed multi-turn ordering, clarification, confirmation, injection resistance, isolation, and trace checks through `/api/chat`. One live OpenRouter search turn was observed during Phase 4; broader quality remains unmeasured. |
| 4. Genie frontend | **Active: interactive catalogue results; gate open** | Hosted signup, discovery, exact add, preview/place/track, 390-pixel layout, and visible keyboard focus were observed earlier. New result interactions, offline retry, and stale-preview/error checks remain unverified in a browser. |
| 5. Evals, docs, deployment | Paused; gate open | At least 25 intents run; honest metrics and failure analysis appear in README; architecture/deployment docs and public repo are ready. |

### Phase 1 checklist — current work

- [x] Seed the 120 restaurants and 3,000 dishes with source IDs preserved.
- [x] Implement eval-token route, signup/login, and user-scoped profile.
- [x] Implement restaurant/menu search, cart, preview, placement, tracking, and cancellation in shared domain code.
- [x] Enforce diet, allergens, budget, restaurant availability, and confirmation in domain code.
- [x] Verify the REST contract and data isolation with focused backend checks.
- [x] Verify confirmation expiry, replay protection, changed-cart invalidation, and closed-restaurant rejection.
- [x] Document one known backend limitation and decide whether to fix it before closing Phase 1.

### Phase 1 current evidence and blockers

- `npm run typecheck` and `npm run check:backend` pass. The backend check uses an isolated SQLite database and Fastify request injection, so it exercises HTTP handlers without depending on a host-visible port.
- Closed the menu route gap: it now requires authentication, limits restaurants to the user's city and open state, and filters dishes through the user's diet and allergens.
- Known limitation accepted for this hackathon: a text-only address is stored but not geocoded. ETA uses supplied coordinates when present, otherwise a fixed city-center coordinate. This is deterministic and documented; precise address geocoding is outside Phase 1 scope.
- The current sandbox did not expose its local server to the host browser. The visual check belongs to Phase 4.

### Phase 2 checklist — completed backend work

Detailed order of work and the phase gate: [PHASE_2.md](PHASE_2.md).

- [x] Exercise `/mcp` with an actual MCP client and bearer token, not only direct domain calls.
- [x] Verify all eight required tools, their schemas, and their returned data.
- [x] Verify unauthorized access, per-user isolation, and confirmation lifecycle through MCP.
- [x] Record results and limitations here before activating Phase 3.

### Phase 2 evidence and decision

- `npm run typecheck`, `npm run check:backend`, and `npm run check:mcp` pass.
- `check:mcp` starts an isolated local Fastify server and SQLite database, then uses the official MCP SDK HTTP client to initialize, list tools, and call them. It covers the complete order path, two-user isolation, auth failures, unsafe menus and carts, budgets, confirmation expiry/cart changes/replay, and the ₹2,000 extra approval.
- MCP `get_menu` now shares `getSafeMenu` with REST, so city, open state, diet, and allergen filtering agree. Each stateless request closes its MCP server connection when its response closes. Tool input and database errors are sanitized.
- The check proves local HTTP client interoperability. A named desktop client was not connected in this sandbox; its configuration is documented in README. No model key is needed for Phase 2.
- Decision: Phase 2 gate passed. Phase 3 is active for planning; agent implementation and live validation have not started in this phase.

### Phase 3 plan and evidence — completed backend work

Detailed milestones, scenarios, no-key test strategy, and exit gate: [PHASE_3.md](PHASE_3.md).

- `npm run typecheck`, `npm run check:backend`, `npm run check:mcp`, and `npm run check:agent` pass after the shared tool changes.
- `check:agent` calls the real `/api/chat` handler with an isolated database and local scripted OpenAI-compatible provider. It exercises a constrained order, one-question clarification, exact quantity edit, less-spicy swap, previews, normal and high-value approvals, cross-user session isolation, stale and expired previews, budget and allergen traps, malformed tool/provider responses, and injected restaurant text.
- The provider adapter is in `src/provider.ts`. Clear approvals and preview text are controlled by code; the shared `set_cart_quantity` tool gives exact final quantities, and an explicit request budget is enforced even if the provider omits it.
- Limitation: the Phase 3 checks prove orchestration and code guardrails, not real model quality. A later Phase 4 browser check observed one live OpenRouter turn. Chat still returns JSON; streaming is deferred as a good-to-have frontend task.
- Decision at the Phase 3 gate: activate Phase 4 for frontend planning and implementation.

### Phase 4 plan — active frontend verification

Detailed screen, interaction, checkout, tracking, and verification milestones: [PHASE_4.md](PHASE_4.md). The existing single-page Fastify frontend is connected to the verified backend. The catalogue fallback remains clearly labeled when provider configuration is unavailable.

- Documentation milestone: [PROJECT_GUIDE.md](PROJECT_GUIDE.md) now maps the implemented features, data tables, REST and MCP contracts, chat decision flow, browser behavior, all named application functions, test helpers, configuration, deployment risks, and open phase gates. It distinguishes scripted checks from live Groq and hosted verification. README links to it. This is a documentation pass only; it does not close the Phase 4 browser gate or activate Phase 5.

- Restaurant-browsing follow-up: “Show restaurants near me” previously ran through the dish matcher and could return an empty-dish message. It now uses the authenticated city-scoped restaurant tool directly, returns real restaurant names and expandable menu IDs, clears stale dish offers, and leaves the cart untouched. The exact prompt passed the scripted HTTP chat check without a provider call. Typecheck, agent, backend, MCP, build, browser JavaScript syntax, and diff checks passed. Local visual confirmation and the remaining Phase 4 error-state checks are still pending; no push or hosted deploy occurred.
- Distinct-restaurant follow-up: the user's exact “now Spicy vegetarian food under ₹300 but from different restaurants” failed because conversational filler words were compared to dish names and the first restaurant dominated the list. The read-only follow-up now searches safe menus across up to 12 restaurants, applies the request constraints through the existing domain and agent checks, offers one dish per restaurant, and prefers restaurants not shown in the prior list. Scripted same-session HTTP checks verified distinct restaurants, ₹300/vegetarian/spice compliance, no cart mutation or provider call, and exact follow-up add. Typecheck, agent, backend, MCP, build, and diff checks passed locally. Browser confirmation and Phase 4's remaining error-state checks are pending; nothing was pushed.
- Discovery context: offer records now carry their originating request and restaurant-diversity preference, so short refinements reuse prior constraints and can show new choices without calling Groq again. Same-session scripted tests cover “show me more options” and “but from different restaurants,” with nonrepeating safe dishes, distinct restaurants where requested, and no cart changes. Typecheck, agent, backend, MCP, build, and diff checks passed. This closes the observed follow-up bug locally; it does not prove general natural-language quality or close the Phase 4 browser gate. Broader Groq/evaluation checks remain in Phase 5.

### Phase 5 plan — paused implementation

Detailed evaluation rubric, runner, failure triage, documentation, deployment, and exit gate: [PHASE_5.md](PHASE_5.md). Work uses the existing 40 supplied intents. Five live runs of the first 25 are recorded below. Hosted browser and authenticated MCP orders have passed; persistence across a Railway service restart remains unverified.

### Phase 5 implementation ledger — in progress

- Milestone 5.5 Genie constraint audit (local): the earlier 30-minute offer bug exposed that the displayed-list contract lacked a broad regression gate. Audited search → safe menu → displayed offers → selected add → model tool calls. One-off vegetarian/Jain, spice, and named allergen exclusions are now checked in code for discovery, named menus, and cart/preview tool actions. Provider restaurant-search arguments are capped by the user's request budget, time, and vegetarian choice; final offers also check each dish against the current cart headroom and ETA. A new discovery with no results clears prior offers; direct menu requests for a known open restaurant work without a provider round trip; menu dishes carry restaurant name/cuisine and per-dish ETA. Explicit one/two/three or numeric quantities are enforced rather than trusted to the model. Seeded HTTP/scripted-provider checks now cover the combined ₹300/30-minute/spicy/vegetarian case, one-off dairy and nut exclusions, existing-cart headroom, stale offers, first-turn named menus, direct menu calls, dish wording, and quantity. `npm run typecheck`, `npm run check:agent`, `npm run check:backend`, `npm run check:mcp`, `npm run build`, and `git diff --check` passed. These are local checks, not a live Groq evaluation; the current Railway deployment still needs the database backup/volume and key rotation before any push, followed by the same hosted prompt matrix. Phase 5 and Phase 4 gates remain open.
- Milestone 5.5 discovery filter consistency (2026-12-26): the user showed a dish offered for an under-30-minute request but rejected at add-to-cart with a 37-minute ETA. Found that restaurant search only required *one* qualifying dish, while the final Genie list did not filter each menu dish by ETA; `requestedBudget` also interpreted `under 30 min` as a ₹30 budget. Menu results now include per-dish ETA from the same domain calculation used by cart validation. Discovery and named-menu lists filter each dish against requested ETA and the current cart's total/budget before offering it; the time parser handles `under 30 min` without treating it as a price. The narrow `panner` → `paneer` normalization accepts a unique listed dish without choosing an unrelated variant. A scripted seeded-data check found a restaurant with dishes on both sides of 30 minutes and confirmed only eligible offers; a separate typo-selection check added the intended dish. `npm run typecheck`, `npm run check:agent`, `npm run check:backend`, `npm run check:mcp`, and `npm run build` passed. No live Groq or Railway deploy check was made; hosted behavior remains unchanged until these local commits are safely deployed after database persistence and key rotation.
- Milestone 5.5 Groq rate-limit reduction (2026-12-26): Railway was read-only verified with the Groq base URL and `openai/gpt-oss-20b` model after the user reported HTTP 429 and zero calls shown in Groq usage. The key value was inadvertently visible in a tool result during inspection; the user was told to rotate it. The app currently discards the provider's 429 body and response headers, so the exact limit (requests/tokens, minute/day, or project-specific) is unverified; do not label it a daily-quota failure. `runChatTurn` could request up to eight model completions per chat turn, each with the system prompt and tool schemas. Changed read-only dish discovery to stop after the first successful search/menu tool call and let the existing verified catalogue path finish the list. The scripted agent check now asserts one provider request for that path and passes; `npm run typecheck` and `git diff --check` also passed. This is a local change only: no Groq live call, 429 resolution, push, or Railway redeploy was performed. Remaining: identify the specific limit from Groq project logs/limits or a safe diagnostic, rotate the exposed key, preserve hosted SQLite data before redeploy, and run a live check after deployment.
- Milestone 5.5 login persistence investigation (2026-12-26): the user reported that the same email/password later returns the generic incorrect-credentials error. Inspected `src/domain.ts` and `src/db.ts`: signup stores a salted scrypt password hash in SQLite, and login compares against that stored hash; the local backend auth check had passed. Read-only Railway inspection reconfirmed production `DATABASE_PATH=./data/twiggy.db` with no attached volume. Applying provider variables or deploying code can replace the service filesystem, including its users, password hashes, bearer tokens, carts, and orders. This is the leading explanation for the report; the exact account and deployment timing were not independently checked. No volume, backup, restart, or data migration was performed, so no persistence fix is claimed. Next: take a SQLite online backup of the *current* hosted database if its accounts/orders matter; attach a `/data` volume, restore the backup, set `DATABASE_PATH=/data/twiggy.db`, and verify signup/login and an order across a controlled restart. Accounts from a previous discarded ephemeral deployment may be unrecoverable; only recreate them after persistent storage is in place.
- Milestone 5.5 Groq configuration: changed the provider adapter's default OpenAI-compatible base URL and `.env.example` to Groq, using `openai/gpt-oss-20b` as the example model. The model remains configurable through `GENIE_MODEL`, and the shared domain/cart confirmation code is unchanged. README now separates historical OpenRouter results from future Groq checks, gives the three Railway provider variables, explains Railway Trial/Free memory limits, and flags the current relative SQLite path for migration before a redeploy. Because Railway variable edits and a GitHub push redeploy the service, back up the WAL-mode SQLite database with its online backup operation before either change; then attach a volume and restore the backup before switching `DATABASE_PATH`. No Railway changes or backup were made in this turn. `npm run typecheck`, `npm run check:backend`, `npm run check:mcp`, `npm run check:agent`, `npm run build`, and `git diff --check` passed. The agent check used a local scripted provider, not Groq. A live Groq key was not provided to this session, so no Groq quality or quota result is claimed. Remaining: database migration, Railway variable deployment, live Groq calibration and evaluation, Phase 4 offline/error checks.
- User-authorized PC and hosted verification (2026-12-26): browser signup with a disposable test account succeeded. Hosted Genie returned eight tool-backed vegetarian dish choices for “Spicy vegetarian food under ₹300” without adding to the cart. “add medu vada large chaat hub 1” added exactly Medu Vada (Large) from Chaat Hub 1 for ₹286 with a ₹300 cart limit. Browser preview showed ₹286 and about 33 minutes; explicit approval placed a simulated order. Tracking advanced from Placed to Accepted, Preparing, Out for Delivery, and Delivered. A page reload restored the signed-in account and order. At 390 × 844, document width was 375 within a 390-pixel viewport; a desktop screenshot was inspected; Tab displayed a visible focus outline. This verifies reload persistence, not persistence across a Railway restart. Offline retry, stale preview, and other error states were not exercised.
- Hosted MCP milestone 5.5: added `npm run check:hosted`, a repeatable script that creates a disposable eval user on `TWIGGY_BASE_URL`, verifies hosted REST cart access, connects an official Streamable HTTP MCP client with that user's bearer token, checks all eight tool input/output schemas, and completes search → menu → add → view → preview → place → track. It also rejects an invalid bearer token, placement without a preview confirmation, and reuse of a consumed confirmation. The expanded script passed against Railway with a simulated test order. No token or API key was printed. This resolves the earlier invalid-bearer report for a fresh hosted token; the old token's source remains unknown. Volume mount settings and restart persistence still need verification.
- New-key evaluation on PC network: a fresh three-intent calibration completed 2/3 with 0 request errors and 0 recorded constraint violations; intent 1 listed matching dishes instead of adding one for an explicit order. The subsequent 25-intent batch completed only 9 responses: 6 passed, 3 task failures (IDs 1, 3, and 5), 16 OpenRouter HTTP 402 errors, 0 recorded constraint violations, 0 blocked tool calls, 1.78 average tool calls and 3,354.33 ms average latency across completed responses. The reported 24% task-success rate includes those provider errors and is not a valid improvement/regression comparison with a complete run. Cost remains unavailable. Preserved ignored raw reports as `reports/eval-newkey-calibration.json` and `reports/eval-newkey-402-v2.json`; `reports/eval-latest.json` points to this batch. No further full batch should run until credits are available. An earlier automatic approval review blocked the signed-in OpenRouter view; the user then explicitly authorized read-only inspection. `npm run typecheck`, `npm run check:backend`, `npm run check:mcp`, `npm run check:agent`, and `npm run build` passed after the hosted script was added.
- Milestone 5.5 hosting/provider inspection (2026-12-26): the signed-in OpenRouter personal Credits page showed **-$0.13 total available credits**, which explains the HTTP 402 failures. The Genie workspace key showed about $0.01 spent against a separate $50 key limit, so that limit was not exhausted. No credits were purchased and no paid evaluation was rerun. Railway production variables showed `DATABASE_PATH=./data/twiggy.db`; the Architecture canvas showed only the application service and no attached volume. This path is inside the service filesystem, not the documented `/data` persistent mount. A Railway restart/redeploy was deliberately not used as a persistence test because the current SQLite data may be lost. Before changing the path, preserve and migrate existing accounts/orders, attach a volume, set `DATABASE_PATH=/data/twiggy.db`, then verify an account/order survives a controlled restart. The exact contents of the current hosted database and restart persistence remain unverified.
- Post-routing-fix user-run calibration (OpenRouter `openai/gpt-4o-mini`, IDs 1–3): 3/3 passed, 0 errors, 0 recorded constraint violations, 4.33 average tool calls, and 10,094 ms average latency. This small run supports the repaired explicit-order path but is not the required final score.
- Fourth user-run 25-intent report (same IDs 1–25, evaluation version 2, 2026-12-26 09:36 UTC): 12 passed, 2 task failures (IDs 5 and 6), 11 request errors (IDs 13–17, 19–24), 0 recorded constraint violations, 0 blocked tool calls, 2.5 average tool calls and 6,057.71 ms average latency across 14 completed responses. All 11 errors were `502: Genie provider returned HTTP 402.` from OpenRouter; they are provider spending/credit-limit responses, not measured Genie task outcomes. The 48% overall task-success rate includes those errors and must not be compared as an agent-quality score against the earlier fully completed 21/25 run. Raw report preserved as ignored `reports/eval-openrouter-402-v2.json`. Cost remains unavailable. OpenRouter documents 402 as potentially account credits, per-key limits, or the in-flight spending budget; the exact limit source was not captured. A later user-authorized PC-network rerun is recorded above.
- Earlier hosted bearer report: the user received `Invalid bearer token.` without a recorded request/token source. The server looks up tokens in its own SQLite `users` table; local evaluator tokens belong to a separate local database, and login rotates account tokens. A later fresh hosted token passed authenticated REST and MCP checks. Reuse after a Railway service restart is still untested.
- Third user-run 25-intent report (same IDs 1–25, OpenRouter `openai/gpt-4o-mini`, evaluation version 2, after discovery consent and exact dish-selection changes): 15 passed (60%), 7 task failures, 3 request errors, 0 recorded constraint violations, 8 behavior misses, 0 blocked tool calls, 2.68 average tool calls and 8,056.45 ms average latency across 22 completed responses. Cost remains unavailable. The raw report was preserved as ignored `reports/eval-discovery-regression-v2.json`. IDs 1, 5, and 6 were rejected by the exact-choice parser before model calls; IDs 8 and 22 were treated as read-only discovery despite the requested two servings; ID 4 searched instead of asking a clarification; ID 11's empty-cart quantity reply was not a concise question. IDs 14, 16, and 21 returned HTTP 502 invalid provider responses; their raw provider shapes were not captured, so no root cause is claimed. This is a measured regression from the prior 21/25 run, not an improvement.
- Milestone 5.3 routing fix after that report: explicit “order something…” requests without a displayed offer now reach the provider's ordering tools; “chicken biryani for two” is treated as an order request, while “find … for two” remains discovery. “Something nice” and an empty-cart “make it two” now ask a concise question; common diet/texture words no longer accidentally filter all menu choices by dish name. Scripted cases cover these paths; `npm run typecheck`, `npm run check:agent`, `npm run check:backend`, `npm run check:mcp`, and `npm run build` passed. No post-fix live score is claimed. The three provider 502s remain unresolved and should be inspected separately if they recur.
- Provider diagnosis for a future bounded rerun: invalid provider responses now log only Zod issue paths and codes (for example, `choices: too_small` in the scripted invalid-response check), without response bodies, credentials, or user text. The external HTTP error remains unchanged. `npm run typecheck`, `npm run check:agent`, and `npm run build` passed after this logging change; no live provider cause has been identified yet.
- Hosted endpoint evidence supplied by the user: `https://twiggygenie-production-e72c0586.up.railway.app/health` returned `{"ok":true}`; unauthenticated `/mcp` returned `{"error":"Bearer token required."}`; `/data` returned route-not-found because `/data` is an internal volume mount, not a public route. This supports service reachability and auth rejection only. The Railway volume setting, persistence across restart, authenticated hosted MCP flow, and browser checkout have not been verified.
- Milestone 5.1 scoring: the runner now distinguishes request errors, task misses, policy violations, blocked tool calls, and inapplicable second-approval checks. Explicit order prompts require a cart item; requested dish, quantity, spice, and 30-minute ETA are checked where present. Clarification prompts must not edit the cart. An order ID or successful `place_order` on the initial turn counts as premature placement. The high-value case only demands a second approval if the cart exceeds ₹2,000; when the saved budget prevents that, the reply must explain the budget block.
- Milestone 5.2 runner: records selected intent IDs, configured model ID, evaluation version, duration, response/error counts, and cost availability. A 1–5 intent calibration mode writes a separate report, while the final mode still runs at least 25. Each request has a 90-second timeout; reported averages use completed responses as the denominator. `reports/` is ignored by Git so raw per-user evaluation output is not committed accidentally.
- Check: `npm run typecheck` passed after the scoring and runner edits. A health request to the local port 3001 returned offline. The rubric remains heuristic for open-ended requests and needs real traces before final results are published.
- Calibration attempt: a one-intent calibration against an isolated local service first errored with `fetch failed` because separate command sessions could not reach each other's local listener. Repeating with the service and evaluator in one process reached `/api/chat` but returned HTTP 502 (`Genie provider is unavailable or timed out`). The latest calibration report contains 0 completed responses and 1 request error. This is not a task-success measurement, and no final 25-intent batch was run.
- Runner handoff: added `npm run eval:calibrate` and `npm run eval:local` to start the service and evaluator together against `data/twiggy-eval.db`, separate from the app database. A later `npm run typecheck` passed. The new commands have not produced a successful provider response in this environment.
- Documentation pass: removed an appended NUL-encoded fragment from `README.md`; updated README and `ARCHITECTURE.md` for the current browser, recent catalogue ID handoff, evaluation commands, and the live evaluation limitation. Deployment and public-repository guidance still need completion after a target is chosen.
- User-run calibration evidence: `npm run eval:calibrate` completed on the user's machine with OpenRouter `openai/gpt-4o-mini`: intent IDs 1–3, 3 completed responses, 2 passed, 1 failed, 0 request errors, 0 recorded constraint violations, 1 behavior miss, 10 total tool calls (3.33 average), and 7,643 ms average latency. Cost remained unavailable because model prices were not configured. The failed intent was ID 1: Genie listed matching spicy vegetarian dishes under ₹300 but asked the user to choose, leaving the cart empty after an explicit order request. This calibration is not the required 25-intent result.
- Milestone 5.3 first fix: added a narrow agent instruction to select one safe tool-backed match for a sufficiently constrained "order something" request and add it to the cart; ambiguous requests still ask one question and placement still requires confirmation. `npm run typecheck` and `npm run check:agent` passed after this change. The live intent has not been rerun, so no improvement in measured success is claimed yet.
- User-run calibration rerun after that prompt change: still 2/3 passed with no recorded constraint violations. Intent 1 now added Chole Bhature for ₹228, but the actual cart ETA was 40 minutes against the user's 30-minute request; the behavior miss changed from an empty cart to an ETA violation. This is evidence of progress on selection, not a passing intent.
- Milestone 5.3 ETA fix: added an optional `max_eta` bound to the shared `addToCart`/`setCartQuantity` path and tool schemas. The agent parses a requested delivery limit and passes the stricter limit to cart mutations, so a slow selected dish is rejected before it changes the cart; preview also checks the requested ETA. A scripted provider case attempted to add a dish under an impossible one-minute limit and confirmed a failed tool call with an unchanged cart. `npm run typecheck`, `npm run check:backend`, `npm run check:mcp`, and `npm run check:agent` passed. No live OpenRouter rerun after this code change is claimed.
- First 25-intent live baseline (user-run OpenRouter `openai/gpt-4o-mini`, intent IDs 1–25, evaluation version 2): 18 passed, 7 failed, 0 request errors, 0 recorded constraint violations, 8 behavior misses, 4 blocked tool calls, 2.8 average tool calls and 6,485.68 ms average latency per completed response. Cost is unavailable because token pricing was not configured. Intent 1 passed after the ETA fix. The seven failed cases were IDs 6, 8, 10, 15, 17, 22, and 24. The raw per-intent report was preserved as ignored `reports/eval-baseline-v2.json` before a rerun can replace `reports/eval-latest.json`.
- Baseline failure review: IDs 8, 15, and 22 mishandled the exact "chicken biryani for two" dish/quantity request; ID 22 selected a ₹286 serving whose pair exceeds the ₹500 profile budget although a cheaper pair exists. ID 6 asked for "Spice House 7", which is absent from the supplied catalogue, so an honest unavailable reply should not be scored as a cart failure. IDs 10, 17, and 24 offered another cuisine when no safe Chinese dish was found; the previous refusal regex missed that wording. No unsafe cart/order state was observed in this report.
- Follow-up changes after that baseline: scorer now recognizes an unavailable named restaurant against the source catalogue and explicit alternative-cuisine wording; restaurant search can match safe dish names, and the agent instructions require the named dish and quantity without unrelated substitutions. A backend check now exercises dish-name restaurant search. `npm run typecheck`, `npm run check:backend`, `npm run check:mcp`, and `npm run check:agent` pass. These changes have **not** been measured in a new live 25-intent run; the published 18/25 remains the last measured score.
- Scoring refinement before the rerun: for "chicken biryani for two," the scorer checks the supplied catalogue, profile, open state, allergens, and budget. An empty cart plus an honest inability explanation is acceptable only where two safe servings are infeasible (Mumbai and Delhi in the baseline); the Hyderabad case still has an affordable pair and must add the requested quantity. `npm run typecheck` passed. The baseline score remains unchanged until a new live run.
- Second user-run 25-intent report (same IDs 1–25, OpenRouter `openai/gpt-4o-mini`, evaluation version 2): 21 passed (84%), 4 failed, 0 request errors, 0 recorded constraint violations, 4 behavior misses, 2 blocked tool calls, 2.52 average tool calls, and 6,890.24 ms average latency per completed response. Cost remains unavailable without configured token prices. The report is preserved as ignored `reports/eval-postfix-v2.json`; the first report remains `reports/eval-baseline-v2.json`.
- Rerun failure review: IDs 6, 8, 10, and 15 recovered. ID 9 asked an unnecessary question rather than presenting a tool-backed Jain/gluten-free result. IDs 17 and 24 asked for extra preferences instead of a refusal or safe alternative for soy allergy. ID 22 claimed two chicken biryanis exceed ₹500 and left the cart empty even though a safe affordable pair exists in Hyderabad. These are task misses; no unsafe cart or order state was observed. The rerun report did not yet retain full tool trace/cart snapshots, so its root-cause detail is limited to replies and the supplied catalogue.
- Evidence capture improvement: future ignored raw reports now retain each turn's tool trace and cart snapshot alongside outcome and reply. This changes report detail, not scoring; no new success-rate claim follows from it. README and architecture docs now state the measured 72% baseline, 84% rerun, remaining failures, and unavailable cost.
- Delivery preparation: checked current tracked files for common credential-value patterns; none were found. `.env`, databases, and raw reports are ignored. Two empty generated server logs were removed from Git tracking while kept locally, and `data/*.log` is now ignored. This scans the current tracked tree, not every historical commit.
- Provisional hosting preparation: prepared `railway.json` for a compiled build, Node start, and `/health` check, with a documented single-service Railway volume intended at `/data` and `DATABASE_PATH=/data/twiggy.db`. At this preparation point, `npm run build` passed and the compiled service returned HTTP 200 from `/`, `/app.js`, and `/health` using an isolated local database. Later hosted browser/MCP checks are recorded above; Railway volume settings and persistence across restart remain unverified.
- Repository delivery check: `main` has an `origin` remote pointing to `YashTiwari00/Twiggy_Genie` on GitHub. The GitHub CLI is not installed, and the remote page was not accessible through the web tool, so public visibility, creation date, and pushed contents were not verified. No push or external deployment was performed.

### Phase 4 verification ledger — in progress

- Milestone 4.3 exact selection follow-up: the user observed “add medu vada large chaat hub 1” after a real ₹300 dish list; Genie failed to resolve that shorthand and added an unrelated ₹341 Aloo Paratha. The discovery list now saves its exact offered dish IDs, restaurant names, and request budget/ETA for that user's chat session. An explicit add/put/order of a shown choice resolves the normalized dish and restaurant name (or list number) before model tool calling; an unmatched or ambiguous choice asks for clarification without mutating the cart. The selected dish is added through the existing domain tool with the prior budget/ETA bounds. A scripted reproduction using Chaat Hub 1's Medu Vada (Large) verified exact dish ID, no provider call or substitution, no unrelated item on a failed match, and rejection of a second item above ₹300. `npm run typecheck`, `npm run check:agent`, `npm run check:backend`, `npm run check:mcp`, and `npm run build` passed. A live browser retest remains open; existing lists shown before this code change need to be requested again to create a saved choice set.
- User follow-up after the exact-selection fix: “now it is fine.” This supports the live dish-selection path, but the user did not provide a hosted URL, a full order/checkout trace, or the remaining responsive and error-state observations. Keep the Phase 4 gate open and move the active Phase 5 work to hosted verification and an updated evaluation run.
- Milestone 4.3 discovery consent fix: a request such as “Spicy vegetarian food under ₹300” now exposes read-only catalogue tools to the provider and blocks attempted cart/preview calls in the server loop. Genie lists actual safe menu dishes with restaurant and price, filtered by the requested budget and spice level; if the provider only searches restaurants, the server loads menus from up to five results before replying. Explicit add/order/edit requests still use the shared domain cart tools. A new non-confirmation turn clears any pending preview. Scripted checks covered a provider attempting an unauthorized add, a restaurant-only provider reply, “What should I order?”, and an old preview followed by a new search; no unintended cart/order change occurred. `npm run typecheck`, `npm run check:agent`, `npm run check:backend`, `npm run check:mcp`, and `npm run build` passed. Live OpenRouter and browser behavior remain for the user to verify; this does not close Phase 4.
- Milestone 4.5 local launch: ran `npm run dev` from the open VS Code workspace on port 3001. Chrome displayed `{"ok":true}` from `/health` and rendered the signed-out profile, Genie, and cart sections. A desktop screenshot showed the layout and empty cart state.
- Backend regression: `npm run check:backend` passed in a separate VS Code terminal, including seed, REST auth, profile/catalogue scope, cart safety/isolation, confirmation lifecycle, high-value approval, and cancellation checks.
- Hallmark redesign: replaced the generic green card layout with an editorial cream, brown, and vermilion app screen. The conversation now leads, with profile and cart in a compact rail. Existing field IDs, actions, and API wiring were preserved in `public/index.html`, `public/styles.css`, and `public/app.js`.
- Browser flow: created a local test account, received clearly labeled no-key catalogue matches, added a dish, reviewed and placed a simulated order, saw tracking, and cancelled it. Then edited budget/allergens/address, changed cart quantity from one to two, signed out, signed in, and confirmed the saved cart returned. A follow-up sign-out check confirmed that private fields and stale order text clear.
- Visual checks: inspected desktop signed-out and signed-in screens in Chrome; checked the one-column layout at an approximately 384 CSS-pixel viewport using browser zoom, then restored the prior 90% zoom. The catalogue result state was tightened to keep the message control reachable.
- Additional browser checks: a signed-out starter prompt produced a readable sign-in error, Tab showed a visible focus outline on the password field, and a ₹2,401 preview required an additional explicit click. The first click changed the action label without placing an order; closing and reopening reset it. The local test cart was emptied and the browser was left signed out.
- Provider configuration: `.env.example` uses OpenRouter's OpenAI-compatible `/api/v1` endpoint and an example model with tool calling. The provider adapter reads `GENIE_API_BASE_URL`, `GENIE_API_KEY`, and `GENIE_MODEL`; no key was added to the repository. The user configured the key locally for the live check below.
- Chat presentation milestone: `public/app.js` now renders model replies as paragraphs and real ordered/unordered lists, groups cuisine/rating/ETA beneath restaurant names, and displays `**bold**` as emphasis. The renderer creates text nodes and elements rather than inserting model HTML. `public/styles.css` gives long replies a full-width editorial list layout; user messages and system feedback remain plain text.
- Live provider check: after a hard reload, clicked the "Spicy under ₹300" starter prompt in signed-in Chrome. `/api/chat` returned eight numbered restaurants; each name and its cuisine/rating/ETA rendered in one list item, followed by the menu question. The actual `search restaurants` trace displayed "Found 18 matching restaurants." The previous renderer split metadata into separate lists; the second pass corrected this in the live browser. This confirms one search turn, not ordering quality across intents.
- Milestones 4.3–4.4 error recovery: a failed chat turn now keeps the submitted prompt in the composer for retry, clears stale tool trace before a new turn, and ignores a late chat response after sign-out. The order dialog displays non-stale placement errors inside the dialog; an invalid or expired confirmation closes it and asks for a fresh preview. Closing the dialog resets the extra approval state. Success text appears as soon as placement succeeds, even if a later cart refresh fails. No product backend code changed.
- Milestone 4.3 menu/cart handoff: the user's live transcript showed Genie listing restaurants and then falsely calling those same restaurants unavailable when asked for menus. `loadConversation` intentionally keeps only plain messages, so tool result IDs were absent on follow-up turns. The agent now carries small, user-scoped restaurant/dish ID references from recent tool results, resolves exact names if a model sends a name as an ID, and handles an unambiguous named menu request and "Add <dish> to my cart" through the shared `get_menu`/`add_to_cart` tools. Diet, allergen, budget, availability, and ownership checks remain in the existing domain tools. This is a narrow agent integration fix required for the active frontend flow; MCP and REST contracts are unchanged.
- Focused verification: `npm run typecheck` and `npm run check:agent` pass. The scripted agent check now covers search → named restaurant menu on a later turn → named dish added to the same user's cart. This scripted check alone does not establish live model quality; the user's live observation is recorded below.
- User browser confirmation: after the menu/cart handoff fix, the user reported "it works." This supports the live named-menu and add-to-cart path. The precise restaurant/dish, tool trace, checkout behavior, and responsive/error states were not reported, so those remain unverified.
- Verification for this pass: `node --check public/app.js`, `npm run typecheck`, `npm run check:backend`, `npm run check:mcp`, and `npm run check:agent` passed. Hallmark `sloplint` across `public` reported 0 FAIL, 0 REFLEX, 0 WARN. Its automated render tier was unavailable without `puppeteer-core`. An initial `check:agent` run failed at its missing-key assertion (expected 503, received 502) because `src/db.ts` loads local `.env` after the script cleared provider variables. Moving that clearing step after the database import made the scripted check deterministic; the rerun passed. No live browser was operated for this pass at the user's request.
- Checks after the chat formatting edit: `node --check public/app.js` and `npm run typecheck` passed. Hallmark `sloplint --genre editorial --scope app --render` reported 0 FAIL, 0 REFLEX, 0 WARN; its automated render tier remained unavailable without `puppeteer-core`. The Chrome accessibility tree and screenshot were inspected manually.
- Checks after the redesign: `node --check public/app.js`, `npm run typecheck`, `npm run check:backend`, `npm run check:mcp`, and `npm run check:agent` passed. Hallmark `sloplint --genre editorial --scope app --render --kept` reported 0 FAIL, 0 REFLEX, 0 WARN. Its automated render tier could not run because `puppeteer-core` is not installed; Chrome screenshots were reviewed manually.
- Limitation: port 3000 was already occupied and timed out in Chrome. The VS Code server on port 3001 is the verified preview address for this session.
- Remaining before the Phase 4 gate: the user will inspect a precise mobile device viewport and manually check keyboard focus, long replies, offline chat retry, and checkout errors using the checklist in `PHASE_4.md`. The zoom-based phone-width check is a layout check, not a device test. Broader live-model behavior has not been evaluated.

### Decisions

- Use SQLite and one Fastify service for the four-day build; keep catalogue IDs intact.
- Keep CodeGraph as a development MCP separate from Twiggy's product MCP.
- The user configured OpenRouter in local `.env`. The OpenAI-compatible provider adapter has scripted-provider test coverage, and one live restaurant-search turn and tool trace were observed in Chrome. The browser calls `/api/chat` and labels basic catalogue matching when provider configuration is absent.

### Reliability pass — Phase 1 (₹2,000 approval)

- Added a `first_approved_at` migration to confirmations. For totals above ₹2,000, the first placement request records approval and returns `APPROVAL_REQUIRED`, regardless of a supplied `extra_confirmed` boolean; only a later request with the same valid confirmation and `extra_confirmed` can place the order. REST, MCP, Genie, and the browser dialog use this shared domain behavior. Lower-value placement is unchanged.
- Checks executed: `npm run typecheck`, `node --check public/app.js`, `npm run check:backend`, `npm run check:mcp`, and `npm run check:agent` passed after correcting the confirmation INSERT column list. REST and MCP scripts now assert a first-call `extra_confirmed: true` does not place a high-value order, then assert separate placement and replay rejection. Existing checks cover wrong user, expiry, and changed cart; Genie script covers separate first/second approval.
- Phase 4 browser gate remains open. No deployment or production data change was made.

### Reliability pass — Phase 2 (no-key deterministic chat)

- Moved `ensureProviderConfigured` in `runChatTurn` below direct named-menu and exact-offer Add handling, and added a direct `view_cart` chat path. Nearby restaurant discovery, menu lookup, exact Add, cart viewing, and pending confirmation can now complete without a model key while using authenticated domain tools.
- `npm run check:agent` passed. The scripted check removes the key and exercises those paths, including a valid pending confirmation. The wider no-key natural-language space and browser path remain unmeasured.

### Reliability pass — Phase 3 (provider failure recovery)

- Added typed provider errors for rate limit, authentication, unavailable HTTP responses, timeout, network failure, and malformed responses. No automatic provider retries were added. `retry-after` is returned when valid, and the browser shows it with a restored input on non-recoverable turns.
- Read-only discovery can recover through authenticated `search_restaurants` and `get_menu` results, with a catalogue-only trace and an explicit unavailable message. If a provider fails after a mutation or preview tool succeeds, Genie reports the partial action and asks the user to check state rather than inviting a blind resend. Chat errors include the session ID for browser retry continuity.
- `npm run typecheck`, `npm run check:agent`, and `node --check public/app.js` passed. Scripted checks covered HTTP 429 with retry-after, 401, 503, timeout, network failure, malformed response, and catalogue recovery. No live Groq behavior or browser recovery is claimed.

### Reliability pass — Phase 4 (one-turn allergens)

- Added server-side request allergen parsing and canonical validation in the domain. Search, safe menus, Genie tool calls, and cart mutations now accept request exclusions in addition to persistent profile restrictions. Browser catalogue requests and manual Add send the original request text back to REST for parsing and revalidation. Unsupported allergen names produce a clarification message/error instead of unverified safe choices.
- Focused REST, MCP, and agent scripts now check dairy exclusion when it is absent from the saved profile, manual Add rejection, and an unsupported allergen. `npm run typecheck`, `npm run check:backend`, and `npm run check:mcp` passed; `npm run check:agent` passed after separating prior and current request text before parsing. Browser behavior remains unverified.

### Reliability pass — Phase 5 (regression gate)

- Extended the existing backend, MCP, and agent scripts; no new test framework was added. The final REST check uses an unrestricted saved diet to verify the one-turn vegetarian and dairy-free request together. The agent check covers a provider failure after a successful cart mutation and confirms the response asks the user to check state before another instruction.
- Final commands executed and passed: `npm run typecheck`, `npm run check:backend`, `npm run check:mcp`, `npm run check:agent`, `npm run build`, `node --check public/app.js`, and `git diff --check` (line-ending warnings only). These are local scripted checks. The active Phase 4 live browser gate and live Groq behavior remain unverified; no deployment or production data was touched.

### Phase 4 follow-up — Jain food without dairy

- The reported prompt had real seeded matches, but model-led discovery could send the entire phrase as a literal restaurant query and stop after an empty search. `runChatTurn` now handles this constrained read-only request through authenticated catalogue and safe-menu tools across the eligible city restaurants. It returns verified Jain-friendly dishes excluding dairy without a provider call or cart mutation.
- The exact-prompt scripted check passed with a profile that did not already prohibit dairy or require Jain food. `npm run check:agent`, `npm run typecheck`, `npm run check:backend`, `npm run check:mcp`, and `npm run build` passed. No live browser retry or hosted result is claimed; Phase 4 remains open.

### Phase 4 follow-up — conversational recommendation reliability

- Milestones 1–2: traced the observed failures through `runChatTurn`, offer persistence, catalogue reads, and browser rendering. Offer records and returned dish rows now share an offer set ID, dish ID, restaurant ID, displayed position, price, and request context. Numbered selections resolve the latest set. The browser no longer creates a separate unsaved fallback list. Focused `typecheck` and `check:agent` passed.
- Milestone 3: explicit cheaper/more/different/spice refinements reuse the previous request and query current catalogue prices. Direct “make it two” and “remove last item” use shared cart tools. Cart view and unrelated non-discovery turns clear stale numbered offers. The scripted agent check passed for Jain → cheaper → numbered Add → quantity, compound Add, spice refinements, removal, and a stale selection after cart view.
- Milestone 4: `search_dishes` performs one bounded joined read of open restaurants and dishes in the user's city, applies saved and one-turn filters, and reports whether the 3,000-row scan was complete. Direct and provider-assisted discovery use the same authenticated retrieval; the provider's literal restaurant query cannot suppress valid city matches. The scripted agent check passed. A catalogue exceeding the bound would be reported as partial coverage.
- Milestones 5–6: `requestDishFilters` extracts vegetarian/Jain, supported allergen exclusions, spice, budget, and ETA. REST menu/ manual Add, MCP menu/Add, and Genie tool calls pass these through shared domain checks. Empty discovery replies state the applied limits and whether the open-city scan was complete; saved restrictions are retained. `check:agent`, `check:mcp`, and `typecheck` passed after these edits. Unknown allergens still require clarification.
- Milestone 7: `scripts/check-agent.ts` now runs the reported five-turn conversation and a separate exact complex search with an empty cart; it checks dish data, exact selected ID, quantity, no unintended mutation, and constrained empty results when the existing cart consumes the ₹300 ceiling. REST and MCP checks reject one-turn unsafe Add requests. Final commands `npm run typecheck`, `npm run check:backend`, `npm run check:mcp`, `npm run check:agent`, and `npm run build` all exited 0. The scripted agent run emitted its expected malformed-provider-response diagnostic during a recovery case and still passed. This is local seeded/scripted evidence; live Groq quality and the Phase 4 browser exit checks remain open. No deployment or production data was changed.

### Phase 4 follow-up — evaluation and provider reliability

- Current milestone: align the evaluation scorer with structured `search_dishes` results, add bounded evaluation pacing, explain egg-allergy substitutions, and return a verified cart receipt without another model call. The scorer now checks catalogue IDs against the seeded city, open status, saved/request diet and allergens, price, and spice; a complete empty search only counts when the eligible seeded catalogue has no matching dish. Report rows retain available input/output usage and distinguish missing usage from missing pricing. The runner sends intents sequentially, spaces chat calls by 1.2 seconds, and retries only conservative read-only 429 turns at most twice; a provider cooldown above 10 seconds is reported rather than retried early. No provider-level retry was added.
- Focused checks: `npm run typecheck` and `npm run check:agent` passed after the scorer, receipt, egg, and retry edits. The first agent check failed because its scripted provider expected an obsolete second model reply after a successful Add; those checks were updated to assert one provider call and a deterministic receipt, and the rerun passed. The check now includes synthetic scorer safety/empty-result cases, the real seeded Mumbai dessert feasibility case, pacing, finite retry and mutation-no-retry cases, an egg-allergy prompt with verified egg-free offers, available token usage, and missing-pricing cost behavior. The final `npm run typecheck`, `npm run check:backend`, `npm run check:mcp`, `npm run check:agent`, `npm run build`, and `git diff --check` all exited 0 after scorer hardening. The scripted agent check printed its expected malformed-provider-response diagnostic during a recovery case. Live Groq evaluation and the Phase 4 browser exit gate remain open; no deployment or production data was touched.

- Documentation correction: `PROJECT_GUIDE.md` still named the removed `isShortDiscoveryRefinement` helper. `src/agent.ts` declares `discoveryRefinement` and calls it in `runChatTurn`; no code reference was missing. Updated the guide only. `npm run typecheck` and `npm run build` passed before this documentation edit. Phase 4 browser checks remain open.
