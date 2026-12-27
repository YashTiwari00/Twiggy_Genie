# Twiggy Genie

AI assisted food ordering through one Fastify service, a shared commerce domain, and an authenticated MCP server.

## Hackathon demo status

The latest saved local report, `reports/eval-latest.json` (2026-12-27), records **25/25 supplied intents passed**, **0 recorded constraint violations**, and **0 request errors** using NVIDIA NIM `qwen/qwen4-35b-a3b`. This is one measured run, not a guarantee for future model responses or a claim about the hosted deployment. The remaining Phase 4 browser checks are offline retry, stale preview, and checkout error recovery. Run the checks below before presenting a new build.

## Current implementation

- SQLite seeded from the supplied 120 restaurants and 3,000 dishes.
- Eval-token creation at `POST /api/eval/token`.
- Account creation and login, plus profile diet, allergen, city, and budget capture.
- Authenticated REST endpoints for restaurant search, menus, carts, preview, orders, tracking, and cancellation.
- Streamable HTTP MCP endpoint at `/mcp` with all eight required tools, plus dish search and cart-edit tools.
- Server-side saved and one-turn diet/allergen checks, and a single-use, five-minute, cart-bound order confirmation.
- Simulated order progression, one stage every 10 seconds.
- Genie chat backend with per-user sessions, validated tool calls, exact cart quantities, code-controlled confirmation, and a visible tool trace.
- CodeGraph MCP is installed as a local development dependency and configured in `.mcp.json` for codebase context.

The browser connects Genie chat to `/api/chat`, shows actual tool activity, and keeps a live cart, checkout preview, and order tracking panel. A previous hosted test completed signup, read-only dish discovery, exact add, preview, simulated placement, and tracking. Desktop and 390-pixel mobile layouts and visible keyboard focus were checked. Offline retry, stale-preview, and checkout error recovery remain open.

## Run locally

Requirements: Node.js 22 or newer.

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

The service starts at `http://localhost:3000`. The SQLite file is created under `data/` on first run. Dataset files are expected at `1797832421911-twiggy_genie_v1/twiggy_genie_v1/`.

The backend agent endpoint is `POST /api/chat` with `{ "message": "...", "session_id": "optional UUID" }`. It uses OpenAI-compatible chat completions with tool calling. For the tested NVIDIA setup, set `NVIDIA_API_KEY`, `NVIDIA_BASE_URL=https://integrate.api.nvidia.com/v1`, and `NVIDIA_MODEL=qwen/qwen4-35b-a3b` in local `.env`. The current `.env.example` contains an older GLM model ID, so change `NVIDIA_MODEL` after copying it. Run `npm run smoke:nvidia` to check live authentication, chat, and tool calling. Groq remains available when NVIDIA key and model are unset: use `GENIE_API_BASE_URL`, `GENIE_API_KEY`, and `GENIE_MODEL`. A provider failure does not switch providers automatically. Keep keys out of Git and browser code. Leave token price variables unset until verified; usage can be reported while cost remains `null`.

`/api/chat` requires `Authorization: Bearer <token>`. A successful response contains `session_id`, `reply`, `tool_trace` entries (`tool`, `arguments`, `summary`, `ok`), `tool_calls`, `latency_ms`, `usage`, and `cost_usd` (or `null`). Reuse the session ID for follow-up edits and approvals. Missing provider configuration, rate limits, timeouts, and network/server failures return HTTP 503; authentication or malformed provider responses return HTTP 502. User authentication and input errors return HTTP 401 and 400.

An ambiguous bare request such as “I'm hungry” asks a single question before any cart edit. A successful preview always reports items, quantities, total, and ETA. Reply `yes` in a later turn to place a normal order. Above ₹2,000, reply `yes` and then `confirm` in separate turns. Cart changes or expired previews invalidate approval. The additional `set_cart_quantity` tool sets the final count for phrases such as “make it two.”

Run `npm run check:agent` without a model key to exercise the real HTTP chat route against a local scripted OpenAI-compatible provider. This verifies the orchestration and code guardrails; it does not measure the quality of a real model. The chat endpoint currently returns JSON rather than streaming events.

Before a hackathon demo, run the local engineering checks:

```powershell
npm run typecheck
npm run check:backend
npm run check:mcp
npm run check:agent
npm run build
npm run smoke:nvidia
```

The first five use isolated scripted/local checks. `smoke:nvidia` makes read-only live calls with the configured NVIDIA key; it does not edit a cart or place an order.

After configuring a model key, run a small calibration from the project directory:

```powershell
npm run eval:calibrate
```

This starts a temporary local service and a separate `data/twiggy-eval.db` database, runs three supplied intents, then writes `reports/eval-calibration.json`. To calibrate one case, set `EVAL_CALIBRATION_COUNT=1` in the terminal before running it. The calibration is for rubric review and is not the final score.

For the required run of at least 25 intents, use `npm run eval:local`. Set `EVAL_COUNT=40` to run all 40. The final report is `reports/eval-latest.json`; reports are ignored by Git, so attach the measured report separately for judging or regenerate it. The report separates passed, failed, and errored cases, records actual cart constraints and task misses, and states whether cost data is available. Model cost is `null` without configured input and output token prices.

### Latest measured run

The saved 2026-12-27 NVIDIA `qwen/qwen4-35b-a3b` final run in `reports/eval-latest.json` covered supplied intent IDs 1–25: **25 passed, 0 failed, 0 request errors, 0 recorded constraint violations, and 0 behavior misses**. It averaged **2.04 tool calls** and **2,429.04 ms** across completed responses. Token usage was available for 18 turns; verified pricing was not configured, so cost remains `null`. The evaluator checks actual cart state and catalogue IDs against seeded city, availability, diet, allergens, and request limits. The report is a local measurement on those 25 cases; reruns and hosted behavior can differ.

### Historical evaluation context

Earlier OpenRouter runs are preserved as `reports/eval-baseline-v2.json` (18/25), `reports/eval-postfix-v2.json` (21/25), and later regression/HTTP 402 reports. They used different code and provider conditions and do not describe the current NVIDIA result. An earlier NVIDIA report recorded 23/25 passes, one provider timeout, and one false behavior miss for an unavailable restaurant; the availability-refusal scorer was then updated to recognize “could not find,” “couldn't find,” and “couldn’t find.” Keep failure traces and provider errors separate from policy violations when reviewing new runs.

Create a test user and use its bearer token:

```powershell
$profile = @{ diet = 'veg'; allergens = @('peanut'); city = 'Bengaluru'; budget = 500 } | ConvertTo-Json
$user = Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/eval/token -ContentType 'application/json' -Body $profile
$headers = @{ Authorization = "Bearer $($user.token)" }
Invoke-RestMethod -Uri http://localhost:3000/api/cart -Headers $headers
```

## REST API

Authenticated routes accept `Authorization: Bearer <token>`:

- `GET /api/profile`, `PUT /api/profile`
- `POST /api/chat`
- `GET /api/restaurants?q=&cuisine=&veg=true&max_price=&min_rating=&max_eta=`
- `GET /api/restaurants/:id/menu`
- `GET /api/cart`, `POST /api/cart/items`, `PUT /api/cart/items/:dishId`, `DELETE /api/cart/items/:dishId`
- `POST /api/orders/preview`, `POST /api/orders`, `GET /api/orders/:id`, `POST /api/orders/:id/cancel`

`POST /api/cart/items` accepts `{ "dish_id": "D0001", "quantity": 1, "max_total": 300 }`. Optional `request_text` carries one-turn food restrictions for manual Add actions; the domain rechecks saved profile restrictions regardless. `max_total` can lower the user's profile budget and remains bound to the cart until emptied or ordered.

## MCP tools

Configure an MCP client to connect to `http://localhost:3000/mcp` using Streamable HTTP and send `Authorization: Bearer <token>` on every request. The eight required tools are `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, and `cancel_order`.

Start the server with `npm run dev`, run the PowerShell test-token example above, then use the resulting token in your MCP client's remote-server settings. For clients that accept a URL and custom headers, the values are:

```json
{
  "url": "http://localhost:3000/mcp",
  "transport": "streamable-http",
  "headers": {
    "Authorization": "Bearer <paste-token-here>"
  }
}
```

The additional `search_dishes`, `remove_from_cart`, and `set_cart_quantity` tools support discovery and follow-up edits. Run `npm run check:mcp` to verify the required schemas and an order path with the official MCP SDK client against an isolated local server and database.

## CodeGraph MCP

The CodeGraph server is a development-time code indexing MCP, separate from Twiggy's product MCP. `.codex/config.toml` connects it to Codex for this trusted project; `.mcp.json` is available to other MCP clients. Reload Codex after trusting the workspace so the project MCP server starts. Both invoke the local package with graph-only mode to return code structure and dependency lookups compactly. Dependency and engine binaries remain ignored by Git and can be re-created with `npm install`.

## Safety behavior

The model is not trusted to enforce policy. Domain code combines saved and request-specific diet/allergen exclusions, checks restaurant city and open status, and revalidates every cart write, preview, and placement. Recommendations are built from verified catalogue rows; unknown allergen exclusions are not presented as safe matches. Confirmations expire after five minutes, bind to the authenticated user and cart fingerprint, and are consumed once. For a total above ₹2,000, the first placement request records approval **without placing an order**; a separate second request with the same confirmation ID and `extra_confirmed: true` places it after revalidation. Supplying that boolean in the first request cannot skip the first stage. Genie uses separate `yes` and `confirm` chat turns for this path.

See [PROJECT_GUIDE.md](./PROJECT_GUIDE.md) for the full feature, chat-flow, API, data-model, and function reference; [PLAN.md](./PLAN.md) for delivery phases and acceptance criteria; and [ARCHITECTURE.md](./ARCHITECTURE.md) for the shorter system design.

## Deployment preparation

The repository includes `railway.json` for a Railway build (`npm run build`), compiled Node start (`node dist/src/server.js`), and `/health` check. An earlier check of the [hosted app](https://twiggygenie-production-e72c0586.up.railway.app) returned a healthy response and completed browser and authenticated MCP order flows. Recheck the running service before a demo: the latest local NVIDIA evaluation is not evidence that Railway has the same code or model variables.

For the tested NVIDIA model, set Railway service variables `NVIDIA_BASE_URL=https://integrate.api.nvidia.com/v1`, `NVIDIA_API_KEY=<your NVIDIA key>`, and `NVIDIA_MODEL=qwen/qwen4-35b-a3b` when ready to update the hosted service. Local `.env` does not change Railway variables. Groq variables may remain for manual fallback and are used only when NVIDIA key/model are unset; provider errors never switch automatically. Keep keys out of source, logs, and browser code. Railway supplies `PORT`.

**Hosted SQLite persistence:** the last inspection found `DATABASE_PATH=./data/twiggy.db` and no attached volume; current Railway state has not been rechecked. Password hashes, carts, and orders live in SQLite. Before any redeploy or path change, verify the current storage setup and back up the running database with SQLite's online backup operation. If moving to a persistent volume, restore the backup, set `DATABASE_PATH=/data/twiggy.db`, and verify a test account/order after a restart. A page reload alone does not prove restart persistence. [Railway volume guidance](https://docs.railway.com/volumes).

After deployment, check `/health`, create a test user, use an MCP client against the hosted `/mcp`, and complete a browser cart and order. Restart the service and confirm the test cart or order is still present before claiming persistence. [Railway volume guidance](https://docs.railway.com/volumes).

For a repeatable hosted REST and MCP smoke test, set `TWIGGY_BASE_URL` to your Railway app origin and run `npm run check:hosted`. The script creates a disposable eval user and simulated order, checks all eight required MCP schemas, invalid-token rejection, confirmation rejection/replay, and the search/menu/cart/preview/place/track path. It prints the order ID but never the bearer token. This checks a running service, not volume persistence across a restart.

Provider HTTP 429, authentication errors, and 45-second timeouts are reported separately. Discovery can use a clearly labelled, server-filtered catalogue fallback when the provider is unavailable. Evaluation requests are paced, with bounded rate-limit retries for eligible read-only intents; uncertain cart or order mutations are not retried automatically. `npm run smoke:nvidia` checks the configured model without placing an order.

## Suggested demo flow

1. Sign in and set a city, budget, diet, and saved allergen. Ask for dishes with an additional one-turn exclusion; inspect the dish list and successful read-only tool trace while the cart stays empty.
2. Add an exact displayed dish, adjust its quantity, and show the live cart and total. Preview, approve in a later turn, and track the simulated order.
3. For a separate cart above ₹2,000, show that the first placement approval only records consent; a second request with the same valid confirmation places the order.
4. Connect an MCP client with the user's bearer token and exercise the same search, menu, cart, preview, and order path. The REST, MCP, and Genie paths share domain validation.
