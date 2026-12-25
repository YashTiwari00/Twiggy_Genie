# Twiggy Genie — Project Plan

## 1. Goal and delivery target

Build a presentable, dependable food-ordering application in four days for the hackathon brief. The user can sign in, describe a meal in natural language, receive safe choices, edit a cart over multiple turns, review a priced/ETA preview, explicitly confirm, place an order, and track its simulated lifecycle. The same commerce operations must be available as authenticated MCP tools to external clients.

The project is judged primarily on a functioning end-to-end system: MCP contract and auth, commerce correctness, agent behavior and guardrails, and reproducible evaluations. Work should prioritize these scoring areas before bonus features.

## Implementation status (current)

**Active phase: Phase 4 — Genie frontend implementation and verification.** Phases 1–3 passed their focused engineering gates. The frontend remains active until its own browser and accessibility gate passes; the evaluator remains a Phase 5 prototype.

- Complete: TypeScript/Fastify/SQLite scaffold, deterministic dataset seeding, profile and eval-token creation, email/password signup and login, core REST commerce operations, authenticated Streamable HTTP MCP tools, confirmation lifecycle, and an initial browser profile/search/cart/checkout shell.
- Complete: CodeGraph MCP installed locally as a development dependency; `.mcp.json` configures its code graph server for this workspace.
- In progress: backend tool-calling endpoint, shared MCP/agent tool registry, per-user conversation history, and confirmation gating are implemented. A provider key/model must be configured before live chat can run; the browser labels its catalogue fallback when `/api/chat` reports missing configuration.
- In progress: 25-intent evaluation runner is implemented; it has not been run because no model key is configured. Full hardening/deployment pass remains.
- Current checks: TypeScript typecheck, Phase 1 REST/backend check, Phase 2 real-client MCP check, and Phase 3 scripted-provider HTTP chat check pass. Live model behavior remains unverified because no key is configured.
- CodeGraph connection: MCP handshake and dependency-graph query succeeded. Persistent graph writes under the user profile are denied by the current sandbox; this session re-indexes on startup when persistence is unavailable.
- Backend pass in progress: corrected the eval-token response to the exact `{ token }` contract; added profile updates; made preview/place revalidate cart safety and open state; tightened quantity/budget checks; added a request-scoped lower cart budget; completed structured input and output schemas for product MCP tools; and aligned price/ETA search filters to dish and prep data.
- Agent/frontend pass started: `/api/chat` and persistent per-user/session history now use the shared `src/userTools.ts` catalogue. Genie code gates confirmation in later turns and asks for a separate second confirmation above ₹2,000. The browser uses this endpoint when configured and a clearly labeled catalogue fallback without a model key.
- User decision: no model API key is available yet. Keep provider configuration in `.env`; do not put credentials in source or claim model-backed results until configured.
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

Exactly one phase is active. Work through its checklist, record evidence, and only then mark it complete and activate the next phase. Existing code from a later phase is a prototype until that phase passes its exit gate. Update this ledger after every meaningful implementation pass.

| Phase | Status | Exit gate |
|---|---|---|
| 0. Scope and project setup | Complete | Brief, dataset, architecture choice, project rules, and CodeGraph connection documented. |
| 1. Commerce backend | Complete | Dataset, auth, profile, REST search/menu/cart/order lifecycle, safety, confirmation, and user isolation passed focused backend checks. |
| 2. Twiggy MCP server | Complete | All eight required tools passed schema, bearer auth, isolation, and confirmation checks from a real MCP client. |
| 3. Genie agent backend | Complete: engineering gate | Scripted provider passed multi-turn ordering, clarification, confirmation, injection resistance, isolation, and trace checks through `/api/chat`. Live-model quality remains unverified without a key. |
| 4. Genie frontend | **Active; plan recorded** | Responsive UI connects to verified backend flow; chat, trace, cart, preview, and tracking are visually and functionally checked. |
| 5. Evals, docs, deployment | Queued; runner prototype exists | At least 25 intents run; honest metrics and failure analysis appear in README; architecture/deployment docs and public repo are ready. |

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
- Limitation: this proves orchestration and code guardrails, not real model quality. No model key is available. Chat still returns JSON; streaming is deferred as a good-to-have frontend task.
- Decision at the Phase 3 gate: activate Phase 4 for frontend planning and implementation.

### Phase 4 plan — active frontend work

Detailed screen, interaction, checkout, tracking, and verification milestones: [PHASE_4.md](PHASE_4.md). The existing single-page Fastify frontend will be improved and connected to the verified backend. Live model quality remains unverified without a provider key; the catalogue fallback must be clearly labeled.

### Phase 4 verification ledger — in progress

- Milestone 4.5 local launch: ran `npm run dev` from the open VS Code workspace on port 3001. Chrome displayed `{"ok":true}` from `/health` and rendered the signed-out profile, Genie, and cart sections. A desktop screenshot showed the layout and empty cart state.
- Backend regression: `npm run check:backend` passed in a separate VS Code terminal, including seed, REST auth, profile/catalogue scope, cart safety/isolation, confirmation lifecycle, high-value approval, and cancellation checks.
- Hallmark redesign: replaced the generic green card layout with an editorial cream, brown, and vermilion app screen. The conversation now leads, with profile and cart in a compact rail. Existing field IDs, actions, and API wiring were preserved in `public/index.html`, `public/styles.css`, and `public/app.js`.
- Browser flow: created a local test account, received clearly labeled no-key catalogue matches, added a dish, reviewed and placed a simulated order, saw tracking, and cancelled it. Then edited budget/allergens/address, changed cart quantity from one to two, signed out, signed in, and confirmed the saved cart returned. A follow-up sign-out check confirmed that private fields and stale order text clear.
- Visual checks: inspected desktop signed-out and signed-in screens in Chrome; checked the one-column layout at an approximately 384 CSS-pixel viewport using browser zoom, then restored the prior 90% zoom. The catalogue result state was tightened to keep the message control reachable.
- Additional browser checks: a signed-out starter prompt produced a readable sign-in error, Tab showed a visible focus outline on the password field, and a ₹2,401 preview required an additional explicit click. The first click changed the action label without placing an order; closing and reopening reset it. The local test cart was emptied and the browser was left signed out.
- Checks after the redesign: `node --check public/app.js`, `npm run typecheck`, `npm run check:backend`, `npm run check:mcp`, and `npm run check:agent` passed. Hallmark `sloplint --genre editorial --scope app --render --kept` reported 0 FAIL, 0 REFLEX, 0 WARN. Its automated render tier could not run because `puppeteer-core` is not installed; Chrome screenshots were reviewed manually.
- Limitation: port 3000 was already occupied and timed out in Chrome. The VS Code server on port 3001 is the verified preview address for this session.
- Remaining before the Phase 4 gate: complete a broader keyboard/contrast and long-content/error-state review, inspect a precise mobile device viewport, and display a real tool trace when a model key is available. The zoom-based phone-width check is a layout check, not a device test. No live-model behavior is claimed without a provider key.

### Decisions

- Use SQLite and one Fastify service for the four-day build; keep catalogue IDs intact.
- Keep CodeGraph as a development MCP separate from Twiggy's product MCP.
- No model key is available. The OpenAI-compatible provider adapter is implemented and tested with a local scripted provider; live model quality remains unverified. The current browser fallback is labeled as basic catalogue matching until Phase 4 integrates `/api/chat`.
