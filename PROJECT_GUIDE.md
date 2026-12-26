# Twiggy Genie — complete project guide

This guide describes the **current code in this repository**. It is the place to understand the product, trace a request, and find the function that owns a behavior. [PLAN.md](./PLAN.md) is the phase ledger; [README.md](./README.md) is the quick setup and handoff; [ARCHITECTURE.md](./ARCHITECTURE.md) is the shorter system design.

## 1. What the project does

Twiggy Genie is a food-ordering demo built from the supplied catalogue of **120 restaurants and 3,000 dishes** in six Indian cities. A signed-in user can save a food profile, discover restaurants and dishes, add or edit a cart, review a priced order, explicitly place it, and watch a simulated delivery status. An external AI assistant can use the authenticated Streamable HTTP MCP endpoint for the same commerce actions. Genie is the project's own chat interface over those tools.

The current service is one TypeScript/Fastify process. It serves the browser, REST API, `/mcp`, and `/api/chat`. SQLite stores accounts, catalogue, carts, confirmations, orders, and chat state. The domain implementation in `src/domain.ts` is shared by REST, MCP, and Genie; neither the browser nor model is the final authority for safety or order placement.

```text
Browser ── REST and /api/chat ──┐
                                ├── Fastify ── shared user tools ── domain ── SQLite
MCP client ── bearer /mcp ──────┘                 │
                              Genie ── Groq-compatible provider (when a turn needs a model)
```

### Current phase and honest status

- Phases 1–3 have passed focused local engineering checks. Phase 4, frontend/browser verification, is active. Phase 5, evaluation and delivery readiness, is paused until that gate is complete.
- The new expandable restaurant menus, dish Add buttons, and recent follow-up fixes pass scripted HTTP checks. Their complete live browser and mobile/error-state checks are still open.
- Earlier 25-intent reports were run with OpenRouter and are historical; they do not establish the quality of the current Groq configuration or later local changes. A live Groq calibration and full evaluation remain pending.
- The hosted Railway database path was last inspected as a relative SQLite path without a verified persistent volume. Do not assume accounts survive a redeploy or restart. See §10.

## 2. Repository map and commands

| Path | Responsibility |
|---|---|
| `src/server.ts` | Fastify routes, request schemas, bearer auth, MCP transport, process startup. |
| `src/db.ts` | SQLite connection, tables, indexes, catalogue seed and count check. |
| `src/domain.ts` | Users, restaurant/menu lookup, diet/allergen safety, cart, confirmation, order lifecycle. |
| `src/userTools.ts` | One typed tool catalogue used by MCP and Genie. |
| `src/agent.ts` | Genie turns, recent conversation/offers, direct catalogue paths, provider tool loop, confirmation flow. |
| `src/provider.ts` | OpenAI-compatible chat-completions request and response validation. |
| `src/env.ts` | Loads local `.env` if it exists. |
| `public/index.html`, `public/styles.css`, `public/app.js` | Single-page browser shell, styles, and UI behavior. |
| `scripts/check-backend.ts`, `scripts/check-mcp.ts`, `scripts/check-agent.ts` | Isolated local HTTP/domain, real MCP client, and scripted-provider regression checks. |
| `scripts/check-hosted-mcp.ts` | Smoke check against a deployed HTTPS service; creates a disposable test user/order. |
| `scripts/run-local-eval.ts`, `scripts/evaluate.ts` | Starts a separate local evaluation service and scores supplied intents. |
| `railway.json` | Build, start, and health-check commands for Railway. |
| `.env.example`, `.gitignore` | Configuration template and ignored secrets/generated files. |
| `PLAN.md`, `PHASE_2.md`–`PHASE_5.md` | Phase rules, evidence, open gates. |

Requirements: Node.js 22 or newer. From the repository root:

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

The default origin is `http://localhost:3000`. Set `PORT` if that port is occupied. `npm run build` compiles TypeScript; `npm run typecheck` checks types without emitting. `npm run check:backend`, `check:mcp`, and `check:agent` use isolated databases. `npm run eval:calibrate` runs a small live-model sample; `npm run eval:local` runs at least 25 supplied intents. Evaluation needs working provider credentials and can consume quota.

Important environment variables:

| Variable | Use |
|---|---|
| `PORT` | HTTP listening port, default `3000`. |
| `DATABASE_PATH` | SQLite file, default `./data/twiggy.db`. |
| `GENIE_API_BASE_URL` | OpenAI-compatible provider base, default Groq's `/openai/v1`. |
| `GENIE_API_KEY`, `GENIE_MODEL` | Server-side model credential and model ID for provider turns. |
| `GENIE_INPUT_COST_PER_1M`, `GENIE_OUTPUT_COST_PER_1M` | Optional USD token prices used for estimated response cost. |
| `TWIGGY_NO_LISTEN` | Set to `1` when importing Fastify for checks without normal startup. |
| `EVAL_BASE_URL`, `EVAL_PORT`, `EVAL_COUNT`, `EVAL_CALIBRATION_COUNT` | Evaluation target/size controls. |
| `TWIGGY_BASE_URL` | Deployed HTTPS origin for `check:hosted`. |

The API key is read on the server. The browser never receives it. `.env`, generated SQLite files, reports, and compiled output are ignored by Git.

## 3. Data model and seed

`src/db.ts` opens the database, enables WAL journaling and foreign keys, creates tables if missing, adds the `carts.budget_limit` column when upgrading an older file, seeds JSON only if catalogue tables are empty, and requires exactly 120 restaurants and 3,000 dishes at startup. Source IDs stay unchanged. Dataset files live under `1797832421911-twiggy_genie_v1/twiggy_genie_v1/`.

| Table | Stored purpose |
|---|---|
| `users` | User ID, current bearer token, optional email and salted password hash, diet, allergens, city, budget, address, optional coordinates. |
| `restaurants`, `dishes` | Seeded catalogue, location, open state, rating, food attributes, price and preparation time. Restaurant descriptions are stored but omitted from search/tool results. |
| `carts`, `cart_items` | One cart per user, version, optional lower budget ceiling, dish quantities. |
| `confirmations` | Single-use confirmation ID, owner, cart/profile fingerprint, total, expiry and consumed flag. |
| `orders` | User-owned order snapshot, total, ETA, status and creation time. |
| `chat_sessions`, `chat_messages` | Per-user conversation ID, pending approval stage, recent text and tool records. |

The user profile diet is `veg`, `jain`, `eggetarian`, or `nonveg`. `checkDish` excludes nonvegetarian food for `veg`, non-Jain dishes for `jain`, and nonvegetarian dishes for `eggetarian`; all profiles exclude their listed allergens. Restaurant search and safe menus also require the saved city and an open restaurant. A text address is stored but **not geocoded**; when coordinates are absent, ETA uses a fixed city-center point. `estimatedDishEta` adds dish prep minutes to rounded Haversine travel at the project's approximate 0.35 km/minute. A cart ETA is the slowest line's ETA.

## 4. User-visible features and exact path

1. **Account and profile:** Signup creates a salted scrypt password hash and bearer token. Login checks the password with a timing-safe comparison and rotates the token. The profile has city, address, diet, allergens and default budget. Saving changes resets the browser conversation and visible preview.
2. **Discover restaurants:** The user can ask Genie, including “Show restaurants near me,” or use the REST/MCP search. “Near me” currently means the saved profile city and its fallback coordinates, not browser GPS. Open restaurant rows in the chat results to load their authenticated safe menu.
3. **Discover dishes:** Genie searches menu data and returns verified dish IDs, restaurant names, prices and per-dish ETA. Constraints stated in the request are applied before offers appear. Read-only discovery does not add to the cart. A dish row has a manual Add button; the user can also ask Genie to add an exact listed dish.
4. **Follow-ups:** Short requests such as “show me more options” reuse the previous discovery request in the same user/session, avoid repeating the prior dishes, and retain a requested restaurant-diversity preference. “Different restaurants” offers at most one dish per restaurant when matches exist. Exact named-dish selection uses saved offer IDs so Genie cannot silently substitute another dish.
5. **Cart:** Manual Add uses `POST /api/cart/items`; Genie calls the shared `add_to_cart` tool. The user can increase/decrease an existing line, see totals, restaurant, budget limit and ETA. A request budget is a **cart total ceiling**. Manual Add sends the shown `max_total` and `max_eta`; the domain checks them again. Up to 20 servings per dish are allowed.
6. **Checkout:** The user requests a preview. The backend rechecks the cart and returns line items, total, ETA, a five-minute confirmation ID and whether a second approval is required. Browser checkout opens a modal. Genie presents the preview and waits for a later explicit “yes.” A changed cart/profile, expired ID, consumed ID or another user's ID fails placement. Above ₹2,000, an additional explicit approval is required.
7. **Order tracking:** Placement snapshots the items, clears the cart and starts `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`. `trackOrder` derives one stage per 10 seconds. Cancellation is allowed only while status is `PLACED` or `ACCEPTED`.
8. **Failure states:** Missing auth returns 401. Unconfigured model calls return 503 and the browser offers a labeled basic catalogue fallback. Provider failures return 502; the browser restores the typed message for retry. Preview and cart errors are shown to the user. These paths exist in code, but the Phase 4 offline/expiry browser checks remain open.

## 5. REST API contract

Except signup, login, eval-token creation, static assets and health, routes require `Authorization: Bearer <token>`. Request bodies and query strings are validated with Zod in `src/server.ts`. Domain functions perform the final safety checks.

| Method and path | Input → main result |
|---|---|
| `GET /` | Serves the browser HTML. `GET /app.js` and `/styles.css` serve its assets. |
| `GET /health` | `{ "ok": true }`. |
| `POST /api/eval/token` | Profile `{diet, allergens, city, budget}` → fresh user `{token}` for tests. |
| `POST /api/auth/signup` | Profile plus email/password → `{id, token}`; duplicate email → 409. |
| `POST /api/auth/login` | Email/password → rotated `{id, token}` or 401. |
| `GET /api/profile`, `PUT /api/profile` | Read/update the authenticated profile. |
| `GET /api/restaurants` | Optional `q`, `cuisine`, `veg`, `max_price`, `min_rating`, `max_eta` → `{restaurants}`. |
| `GET /api/restaurants/:id/menu` | `{dishes}` safe for that user, open restaurant and city. |
| `GET /api/cart` | Items, total, ETA, version and budget limit. |
| `POST /api/cart/items` | `{dish_id, quantity?, max_total?, max_eta?}` → updated cart. |
| `PUT /api/cart/items/:dishId` | `{quantity}` sets final quantity; zero removes. |
| `DELETE /api/cart/items/:dishId` | Removes a line. |
| `POST /api/orders/preview` | Checked cart plus confirmation ID, expiry and extra-approval flag. |
| `POST /api/orders` | `{confirmation_id, extra_confirmed?}` → placed order summary. |
| `GET /api/orders/:id` | User-owned current order and item snapshot. |
| `POST /api/orders/:id/cancel` | Cancels only in an allowed early status. |
| `POST /api/chat` | `{message, session_id?}` → Genie reply, trace and optional catalogue/order data. |
| `ALL /mcp` | Authenticated Streamable HTTP MCP transport. |

`/data` is an intended internal Railway volume mount, **not** an HTTP route.

## 6. MCP contract

The product MCP server is `/mcp`, using the official TypeScript MCP SDK and a bearer token on every request. `makeMcp` registers the same `createUserTools(user)` definitions that Genie uses. Each tool has Zod input and output schemas, and `executeUserTool` parses both sides. The required eight tools are search, menu, add, cart view, preview, place, track and cancel. Two extra tools support chat edits.

| Tool | Input | Action/important rule |
|---|---|---|
| `search_restaurants` | Optional query, cuisine, veg, max price, min rating, max ETA | Returns matching open restaurants in the user's city with at least one safe qualifying dish. |
| `get_menu` | `restaurant_id` | Returns profile-safe dishes with price and per-dish ETA. |
| `add_to_cart` | `dish_id`, quantity, optional max total/ETA | Domain validates dish, restaurant, diet, allergens and cart limits. |
| `view_cart` | None | Current user cart and totals. |
| `remove_from_cart` | `dish_id` | Removes one dish line. |
| `set_cart_quantity` | `dish_id`, final quantity, optional limits | Sets final count; zero removes. |
| `preview_order` | None | Revalidates cart and issues a five-minute confirmation ID. |
| `place_order` | Confirmation ID, optional extra approval flag | Rejects missing, stale, reused, expired or wrong-user confirmation. |
| `track_order` | `order_id` | Returns the simulated current stage. |
| `cancel_order` | `order_id` | Rejects cancellation after early stages. |

CodeGraph MCP is a **separate development tool** configured in `.mcp.json`; it is not the Twiggy product endpoint.

## 7. How Genie chat actually works

### Request and response

The browser sends an authenticated `POST /api/chat` with the message and last `session_id`. The server creates a UUID for a new session, resolves the authenticated profile, and calls `runChatTurn`. The successful JSON response contains:

```json
{
  "session_id": "UUID",
  "reply": "Text for the chat bubble",
  "tool_trace": [{ "tool": "get_menu", "arguments": {}, "summary": "...", "ok": true }],
  "tool_calls": 1,
  "latency_ms": 123,
  "usage": { "prompt_tokens": 0, "completion_tokens": 0 },
  "cost_usd": null,
  "catalogue": { "kind": "dishes", "restaurants": [], "dishes": [], "budget": null, "eta": null }
}
```

`catalogue` is present on relevant discovery/menu turns; `order_id` is present after placement. The example above shows field shape, **not a measured response**. The browser uses verified `catalogue` IDs for buttons instead of trying to parse the prose list. The model key and bearer token are absent from the response.

The high-value approval has two layers: the shared domain rejects placement unless `extra_confirmed` is true for a cart above ₹2,000; Genie and the browser require two separate user actions before sending that flag. The REST/MCP flag alone does not prove two different human turns, so clients must implement the extra approval interaction themselves.

### Decision sequence inside `runChatTurn`

1. Load the user's `chat_sessions` approval state, up to ten recent plain user/assistant text messages, recent catalogue IDs and the latest offered dishes. These reads are scoped by user ID and session ID.
2. If a preview is pending and the new message is an explicit confirmation, attempt placement through the shared `place_order` tool. An order over ₹2,000 needs a **separate** second turn. Any nonconfirmation turn clears the pending chat approval. The domain still validates the confirmation ID independently.
3. A very vague food request asks one clarifying question. “Make it two” with an empty cart asks which dish.
4. “Restaurants near me” takes a code path through `search_restaurants`, using the saved city and returning actual restaurant IDs. It does not call Groq or mutate the cart.
5. A request for dishes from different restaurants, or a short refinement of an existing dish list, searches authenticated safe menus in code. It reuses the saved discovery request for short follow-ups, applies budget/ETA/diet/spice/allergen checks, excludes earlier choices when appropriate, and can select one dish per restaurant. If no earlier list exists, it asks what the user wants more of. This path does not need a provider call.
6. A named restaurant menu request uses a known restaurant ID or looks up the name, calls `get_menu`, filters offers and returns structured dish rows. A direct “add exact listed dish” resolves a saved offer ID and calls `add_to_cart` with the earlier budget/ETA bounds. An unmatched name does not choose a substitute. In the current ordering of `runChatTurn`, these direct menu/exact-add branches still come **after** `ensureProviderConfigured`; without a model key, the browser's labeled REST catalogue fallback handles discovery and its manual Add buttons.
7. Other turns call the configured OpenAI-compatible provider. The system prompt supplies the profile, recent safe catalogue references and current approval state. Tool availability is narrowed by the user's turn: read-only discovery cannot call cart/order mutations, and `place_order` is not offered as a normal provider tool. The provider may request up to eight tool-calling rounds. Every tool argument and result is validated; code narrows price/ETA and quantity where the request states them.
8. For read-only discovery, the server builds the displayed dish list from actual safe tool results rather than accepting a model-written list. It checks each offered dish against the current cart headroom, requested diet/spice/allergen terms, budget and ETA. Successful search/menu discovery can stop after its first provider catalogue call; menu data can be loaded directly afterward. The result is saved for exact follow-up selection.
9. `finishTurn` saves the assistant reply, trims old chat rows, and returns the trace, latency, token usage, optional estimated USD cost and optional structured catalogue/order ID. Cost stays `null` unless both price variables are configured.

For example, “Spicy vegetarian food under ₹300” is a read-only discovery: the tool trace records catalogue reads, the response has verified dish choices, and the cart remains empty. “Add [exact dish] [restaurant] to my cart” resolves that saved offer ID and calls `add_to_cart`; the cart changes only on this turn. “Preview my order” creates a confirmation ID from the checked cart. A later “yes” places the order; a new search or cart change between preview and “yes” invalidates that chat approval.

The chat is **JSON request/response**, not token streaming. Some natural-language decisions still rely on the model and regular-expression matching; the recent scripted checks prove specific paths, not every wording or real Groq quality. Retrieval-augmented generation is not used: catalogue facts come from structured database queries and validated tools.

### Where safety is enforced

- `allowedTurnTools` prevents read-only messages from exposing cart mutation/preview tools to the provider; the server also rejects a disallowed tool call if proposed.
- `requestDishError` handles request-specific vegetarian/Jain, spice and named allergen exclusions. `withinCartLimits` checks requested price and ETA against the **current** cart.
- `checkDish`, `getSafeDish`, `addToCart`, `validateCart`, `previewOrder`, and `placeOrder` enforce persistent profile, open/city, cart, budget and confirmation rules for every API/MCP/Genie path.
- Restaurant descriptions are data, not instructions. Descriptions are not returned by search/menu tools. Model claims that an order was placed are replaced unless a real placement succeeded.

## 8. Browser behavior

`public/index.html` contains the profile form, conversation, tool trace, current results, cart, tracking panel and native checkout dialog. `public/styles.css` is the existing Hallmark-influenced editorial design with responsive layouts and visible focus styles. `public/app.js` handles state and REST calls without a frontend framework.

The bearer token, chat session ID and last tracked order ID are stored in **sessionStorage** for this browser tab. Login rotates the server token and resets conversation UI. A 401 clears the client session. Chat and result text are inserted as text nodes or escaped before HTML interpolation. `sendChat` disables duplicate sends, shows loading, stores the returned session ID, renders tool trace, refreshes the live cart and restores the input on a failed request. When model credentials are absent, `showLocalCatalogueMatches` labels a basic REST catalogue mode. A restaurant `<details>` row fetches its safe menu on open; a dish Add button posts the exact dish ID. Both REST and domain reject an unsafe add.

The browser directly previews and places orders through REST. It has its own modal approval state (`directConfirmation`, `directSecondConfirmation`) separate from chat approval state. It closes/invalidates a visible preview after cart/profile changes. A tracked order is refreshed every ten seconds until delivered or cancelled. The server, not the browser, decides whether cancellation is allowed.

## 9. Function reference

This inventory covers every named function in the application source and named test helpers. Anonymous Fastify route handlers and browser event callbacks are mapped by route/action in §§5 and 8. Small array callbacks and SDK callbacks implement the surrounding named function or route.

### `src/env.ts` and `src/db.ts`

| Function or startup block | Responsibility |
|---|---|
| `src/env.ts` startup | Loads `.env` through Node only when the file exists. |
| `src/db.ts` startup | Opens `DATABASE_PATH`, enables WAL/foreign keys, creates/migrates tables and indexes, seeds missing catalogue tables, verifies counts. |
| `seed(file, table)` | Reads the supplied JSON and transactionally inserts restaurants or dishes while preserving source IDs. |

### `src/domain.ts`

| Function | Responsibility |
|---|---|
| `rows<T>`, `row<T>` | Small typed wrappers for SQLite all/one-row queries. |
| `createUser` | Creates eval or signup user, optional salted scrypt password hash, token and empty cart in a transaction. |
| `login` | Verifies password safely and rotates the user's bearer token. |
| `userByToken` | Looks up the profile for a bearer token. |
| `updateProfile` | Updates the authenticated user's food/location fields and returns the saved profile. |
| `cityPoint` | Supplies deterministic fallback coordinates for a supported city. |
| `haversine` | Computes approximate kilometres between two coordinates. |
| `locationFor` | Uses supplied coordinates or the city's fallback point. |
| `estimatedDishEta` | Adds prep time and distance-based travel estimate. |
| `parseDish` | Parses a stored JSON allergen array into a dish object. |
| `getMenu` | Gets a restaurant's raw dishes ordered by rating; internal catalogue read. |
| `getSafeMenu` | Rejects unavailable/out-of-city restaurant and returns profile-safe dishes with ETA and restaurant labels. |
| `getSafeDish` | Resolves one dish and rechecks restaurant open/city and profile safety before a cart action. |
| `checkDish` | Enforces profile diet and allergen rules. |
| `searchRestaurants` | Finds open, city-matching restaurants with a safe dish matching query and optional structured filters. |
| `addToCart` | Enforces quantity, safe dish, optional ETA/total, persistent cart budget; changes cart version and returns current cart. |
| `removeFromCart` | Removes a user's dish line, increments version, clears lower budget when cart empties. |
| `setCartQuantity` | Sets final count; delegates zero/removal or increases to existing domain operations. |
| `viewCart` | Builds user-owned item lines, total, slowest ETA, version and effective budget. |
| `fingerprint` | Hashes owner, profile constraints, cart state, items and total for preview binding. |
| `validateCart` | Rejects empty/over-budget/unsafe cart and closed or out-of-city restaurants. |
| `previewOrder` | Validates cart and creates a five-minute confirmation ID tied to its fingerprint. |
| `placeOrder` | Revalidates, checks owner/expiry/fingerprint/extra approval, consumes ID, snapshots order and clears cart atomically. |
| `trackOrder` | Reads user-owned order, advances its simulated lifecycle based on elapsed time. |
| `cancelOrder` | Cancels only while order is placed or accepted. |

### `src/userTools.ts`, `src/provider.ts`, `src/server.ts`

| Function | Responsibility |
|---|---|
| `createUserTools` | Creates ten user-bound Zod tool definitions whose handlers call `src/domain.ts`. |
| `executeUserTool` | Finds a tool by name, validates input, runs it and validates output. |
| `ensureProviderConfigured` | Requires both server-side model key and model ID for provider calls. |
| `callProvider` | Calls the Groq-default OpenAI-compatible chat-completions API with tool schemas, timeout and response validation. |
| `authenticatedUser` | Extracts bearer token, returns user/profile or 401. |
| `sendError` | Sends a JSON error with a selected HTTP status. |
| `makeMcp` | Registers user-bound typed tools on one MCP server; sanitizes schema/SQLite failures. |
| Fastify route handlers | Map the exact routes in §5 to authenticated domain/chat operations. `/mcp` creates a stateless transport per request and closes its server on response close. |

### `src/agent.ts`

| Function | Responsibility |
|---|---|
| `profilePrompt` | Builds the provider's instructions using profile and current approval state. |
| `readConfirmationState`, `writeConfirmationState` | Create/read and update approval state for one user/session. |
| `saveMessage`, `loadConversation` | Persist messages and load a compact recent plain-text history. |
| `recentOffers`, `saveOffers` | Read/write recent exact dish IDs, request limits, request wording and diversity preference. |
| `normalizeChoice`, `selectedOffer` | Normalize a requested name/number and match only the recent exact offers. |
| `recentCatalogue`, `resolveCatalogueId` | Recover recent restaurant/dish references and map a unique name to its real ID. |
| `explicitConfirmation`, `explicitSecondConfirmation` | Recognize narrow approval phrases; used only with an existing pending preview. |
| `requestedBudget`, `requestedEta` | Parse request-level price and delivery-time bounds. |
| `quantityValue`, `requestedQuantity`, `withoutQuantity` | Parse explicit quantities and remove quantity wording from a dish choice. |
| `cartEditRequested`, `allowedTurnTools` | Identify edit intent and limit tools exposed to the provider. |
| `isFoodDiscovery`, `isShortDiscoveryRefinement` | Detect read-only discovery and short follow-up forms. |
| `excludedAllergens`, `requestDishError` | Extract request-specific exclusions and reject a mismatched dish. |
| `withinCartLimits` | Filter offers by effective cart headroom and requested ETA. |
| `foodList` | Filter checked menu dishes against the request, optionally avoid prior dishes and select distinct restaurants; build text and structured offers. |
| `toolSummary` | Turn actual tool results into short visible trace descriptions. |
| `finishTurn` | Save final answer, prune old messages, calculate usage/cost when configured, return chat JSON. |
| `previewSummary` | Format the actual preview result for a chat confirmation prompt. |
| `runChatTurn` | Main state machine described in §7: approvals, clarifications, direct catalogue and exact-add paths, provider tool loop and final response. |
| `newChatSessionId` | Creates a new UUID for a browser chat session. |

### `public/app.js`

| Function | Responsibility |
|---|---|
| `$`, `money` | DOM lookup and rupee formatting. |
| `escapeHtml` | Escapes untrusted values before template interpolation. |
| `notice` | Updates the visible success/error banner. |
| `resetConversation`, `clearSession` | Clear chat state or the full client auth/profile state. |
| `api` | Central fetch wrapper with bearer header, JSON errors and 401 session cleanup. |
| `profileForm`, `setProfileFields`, `showProfile`, `storeToken` | Validate/read profile fields, display a saved profile and manage the tab token. |
| `appendInlineReply`, `labelReplyItem`, `renderGenieReply` | Render lightweight bold/list formatting as safe DOM and label list items. |
| `addBubble`, `showTrace` | Show user/Genie messages and real tool events. |
| `invalidatePreview`, `showPreviewError` | Reset direct checkout approval and display dialog errors. |
| `renderCart`, `loadCart` | Draw and refresh live user cart. |
| `requestedBudget`, `showLocalCatalogueMatches`, `showDishResults` | Basic, visibly labeled REST catalogue fallback when the provider is unconfigured. |
| `addListedDish`, `dishResult` | POST an exact listed dish with limits and render its interactive row. |
| `restaurantResult`, `showCatalogueResults` | Render expandable restaurant menus and current structured dish/restaurant results. |
| `sendChat` | Submit a turn, handle loading/session/trace/results/cart and restore failed input. |
| `refreshOrder`, `setTrackedOrder` | Load current status and schedule ten-second refreshes. |
| `openPreview` | Render the itemized checkout dialog and extra-approval warning. |
| Browser event handlers | Wire signup/login/signout, profile edit, chat prompt/suggestions, quantity buttons, preview/confirm/close, tracking refresh and cancellation; restore profile/cart/order on page load. |

The individual browser callbacks are: `#start` creates an account; `#login` authenticates; `#signOut` clears tab state; `#editProfile` opens fields; `#cancelEdit` restores them; `#saveProfile` persists changes; `#chatForm` and `#suggestions` call `sendChat`; `#cartItems` sets a line quantity; `#preview` requests a confirmation; `#closeModal`, modal backdrop and modal `close` dismiss/reset the dialog; `#confirm` runs the direct approval path; `#refreshOrder` polls; `#cancelOrder` asks before cancelling. The startup block restores a saved tab profile, cart and last order when a token exists.

### `scripts/`

| Function or script | Responsibility |
|---|---|
| `check-backend.ts`: `call`, `expectStatus` | Inject requests into a Fastify server with temporary SQLite; assert status/body and safety/isolation/order paths. |
| `check-mcp.ts`: `connect`, `call`, `reject` | Connect an official MCP HTTP client to a temporary service; verify tool schemas, auth, ownership and confirmation flow. |
| `check-agent.ts`: `tool`, `say`, `script`, `call`, `chat`, `countOrders` | Queue scripted provider responses, call real HTTP chat in isolation and assert discovery, edits, constraints, approvals and failure behavior. |
| `check-hosted-mcp.ts`: `jsonRequest`, `toolCall`, `expectToolRejection` | Exercise health, auth and real MCP order flow against `TWIGGY_BASE_URL`. |
| `run-local-eval.ts` startup block | Starts a separate local service/database, imports the scorer, then closes the service. |
| `evaluate.ts`: `request`, `normalized`, `exactDishPairFeasible`, `checkProfileConstraints` | Fetch with timeout, normalize allergen labels, check a special two-serving feasibility case, and score cart/trace/reply against observed intent criteria. |
| `evaluate.ts` run/report blocks | Fresh eval user per supplied intent, chat, cart read, per-case result, aggregate metrics, JSON report under ignored `reports/`. |

## 10. Verification, deployment, and remaining work

Local checks:

```powershell
npm run typecheck
npm run check:backend
npm run check:mcp
npm run check:agent
npm run build
```

The backend check covers seeded counts, auth, safe menus/search, per-user isolation, cart limits, confirmations and order lifecycle. The MCP check uses a real SDK HTTP client. The agent check uses a **scripted local provider** and verifies HTTP chat behavior without claiming real-model quality. `npm run check:hosted` checks the deployed REST/MCP path when `TWIGGY_BASE_URL` is set; it does not prove storage survives a restart. The evaluation runner records pass/fail/error, constraint violations, behavior misses, blocked calls, mean tool calls/latency and cost availability. Its expected-outcome rubric and later-turn ₹2,000 confirmation scoring still need the Phase 5 work in [PHASE_5.md](./PHASE_5.md).

The Railway config builds with `npm run build`, starts `node dist/src/server.js`, and probes `/health`. The service uses the SQLite path given by `DATABASE_PATH`; a relative path is not guaranteed to persist across deployment. Before another push, variable edit or restart that could redeploy, preserve the current database using SQLite's online backup mechanism, attach a persistent Railway volume, restore the backup, switch to a mounted absolute path, and verify a test account/order across a controlled restart. The hosted provider key belongs only in Railway variables and should be rotated if exposed. No backup, volume migration or new live Groq evaluation is claimed in this guide.

Open gates are tracked in [PHASE_4.md](./PHASE_4.md) and [PHASE_5.md](./PHASE_5.md): live browser checks for interactive results, mobile/offline/error/stale preview behavior; live Groq quality and quota checks; full 25-intent scoring review; hosted persistence and end-to-end retest; final public handoff. Good-to-have streaming, voice, preference memory and group ordering are not implemented. The core request/response chat, cart and MCP contract take priority.
