# Twiggy Genie

AI assisted food ordering over a shared commerce API and authenticated MCP server.

## Current implementation

- SQLite seeded from the supplied 120 restaurants and 3,000 dishes.
- Eval-token creation at `POST /api/eval/token`.
- Account creation and login, plus profile diet, allergen, city, and budget capture.
- Authenticated REST endpoints for restaurant search, menus, carts, preview, orders, tracking, and cancellation.
- Streamable HTTP MCP endpoint at `/mcp` with all eight required tools.
- Server-side profile diet/allergen checks and a single-use, five-minute, cart-bound order confirmation.
- Simulated order progression, one stage every 10 seconds.
- Genie chat backend with per-user sessions, validated tool calls, exact cart quantities, code-controlled confirmation, and a visible tool trace.
- CodeGraph MCP is installed as a local development dependency and configured in `.mcp.json` for codebase context.

The browser now connects Genie chat to `/api/chat`, shows actual tool activity, and keeps a live cart, checkout preview, and order tracking panel. A user has confirmed the named restaurant menu and add-to-cart flow with OpenRouter. Precise mobile, keyboard, offline retry, and stale-preview browser checks remain open. A live 25-intent evaluation baseline is reported below.

## Run locally

Requirements: Node.js 22 or newer.

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

The service starts at `http://localhost:3000`. The SQLite file is created under `data/` on first run. Dataset files are expected at `1797832421911-twiggy_genie_v1/twiggy_genie_v1/`.

The backend agent endpoint is `POST /api/chat` with `{ "message": "...", "session_id": "optional UUID" }`. It uses an OpenAI-compatible tool-calling API. Set `GENIE_API_BASE_URL`, `GENIE_API_KEY`, and `GENIE_MODEL` in `.env` to enable it. Cost is returned when both per-million-token price variables are set. The chat backend and the MCP server use the same validated tool catalogue and domain methods.

`/api/chat` requires `Authorization: Bearer <token>`. A successful response contains `session_id`, `reply`, `tool_trace` entries (`tool`, `arguments`, `summary`, `ok`), `tool_calls`, `latency_ms`, `usage`, and `cost_usd` (or `null`). Reuse the returned session ID for follow-up edits and approvals. Missing credentials return HTTP 503; an unavailable or malformed provider response returns HTTP 502. Authentication and input errors return HTTP 401 and 400.

An ambiguous bare request such as “I'm hungry” asks a single question before any cart edit. A successful preview always reports items, quantities, total, and ETA. Reply `yes` in a later turn to place a normal order. Above ₹2,000, reply `yes` and then `confirm` in separate turns. Cart changes or expired previews invalidate approval. The additional `set_cart_quantity` tool sets the final count for phrases such as “make it two.”

Run `npm run check:agent` without a model key to exercise the real HTTP chat route against a local scripted OpenAI-compatible provider. This verifies the orchestration and code guardrails; it does not measure the quality of a real model. The chat endpoint currently returns JSON rather than streaming events.

After configuring a model key, run a small calibration from the project directory:

```powershell
npm run eval:calibrate
```

This starts a temporary local service and a separate `data/twiggy-eval.db` database, runs three supplied intents, then writes `reports/eval-calibration.json`. To calibrate one case, set `EVAL_CALIBRATION_COUNT=1` in the terminal before running it. The calibration is for rubric review and is not the final score.

For the required run of at least 25 intents, use `npm run eval:local`. Set `EVAL_COUNT=40` to run all 40. The final report is `reports/eval-latest.json`; raw reports are ignored by Git. The report separates passed, failed, and errored cases, records actual cart constraints and task misses, and states whether cost data is available. Model cost is `null` without configured input and output token prices.

An initial one-intent calibration attempt in the development environment reached `/api/chat` but received HTTP 502 from the provider. Two later user-run three-intent calibrations with OpenRouter each completed at 2 passes, 1 failure, 0 recorded constraint violations, and 0 request errors. Intent 1 first left the cart empty, then added a dish with a 40-minute ETA against a 30-minute request. An ETA bound was added before the final batch below; intent 1 passed in that batch. Calibration results are separate from the required 25-intent run.

### Live evaluation runs

The user ran `npm run eval:local` with OpenRouter `openai/gpt-4o-mini` on supplied intent IDs 1–25. The first evaluation version 2 baseline recorded **18/25 task passes (72%)**, 7 failures, 0 request errors, 0 recorded constraint violations, and 4 blocked tool calls. Mean tool calls were **2.8** and mean latency was **6,485.68 ms** across 25 completed responses. That report is preserved locally as `reports/eval-baseline-v2.json`.

After search and scorer changes, a second run passed **21/25 (84%)**, with 4 failures, 0 request errors, and 0 recorded constraint violations. It is preserved locally as `reports/eval-postfix-v2.json`.

The third user-run batch, after read-only discovery and exact dish selection, passed **15/25 (60%)**: 7 task failures, 3 provider response errors, and 0 recorded constraint violations. It ran the same IDs 1–25 with `openai/gpt-4o-mini`; 22 responses completed, averaging **2.68 tool calls** and **8,056.45 ms**. A deterministic routing fix followed this measurement. The report is preserved locally as `reports/eval-discovery-regression-v2.json`.

A post-fix 3-intent calibration passed **3/3** with no request errors or recorded constraint violations. The next full batch recorded **12/25 passes (48%)**, 2 task failures, and **11 OpenRouter HTTP 402 errors**; only 14 responses completed. It averaged **2.5 tool calls** and **6,057.71 ms** across those completed responses. The 11 provider errors make this an incomplete agent-quality comparison with the earlier 21/25 run. Its raw report is `reports/eval-latest.json`, preserved locally as `reports/eval-openrouter-402-v2.json`. Cost remains `null` because token pricing is not configured and some responses errored. OpenRouter [documents 402](https://openrouter.ai/docs/api_reference/limits) as a possible account credit, key-limit, or in-flight budget rejection; the exact source was not captured. Raw reports are ignored by Git.

Failure example: the baseline Hyderabad **“chicken biryani for two”** case selected a ₹286 serving and could not add a second under the ₹500 budget, although a cheaper pair existed. Restaurant search now matches dish names, and the agent is instructed to keep the requested dish and quantity. The rerun still failed this case: Genie claimed both options cost ₹572 for two and left the cart empty. That is an unresolved task failure, not a safety violation.

The 84% run also missed one Jain/gluten-free request and two soy-allergy requests. The 60% run exposed routing regressions on explicit ordering, quantity follow-ups, and vague requests; those routing cases passed focused checks after a code fix, and the following 3-intent calibration passed. The latest 402-limited run still missed IDs 5 and 6 before the provider errors began. The scorer checks catalogue feasibility before accepting an unavailable or over-budget explanation. Model outputs vary between runs, so neither score guarantees future behavior. Recent reports retain tool traces and cart snapshots for failure review.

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
- `GET /api/cart`, `POST /api/cart/items`, `DELETE /api/cart/items/:dishId`
- `POST /api/orders/preview`, `POST /api/orders`, `GET /api/orders/:id`, `POST /api/orders/:id/cancel`

`POST /api/cart/items` accepts `{ "dish_id": "D0001", "quantity": 1, "max_total": 300 }`. `max_total` is an optional per-cart request ceiling; it can lower the user's profile budget and remains bound to the cart until emptied or ordered.

## MCP tools

Configure an MCP client to connect to `http://localhost:3000/mcp` using Streamable HTTP and send `Authorization: Bearer <token>` on every request. The tool set is `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, and `cancel_order`.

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

The additional `remove_from_cart` and `set_cart_quantity` tools support follow-up cart edits. Run `npm run check:mcp` to verify the required tool schemas and a full order path with the official MCP SDK client against an isolated local server and database.

## CodeGraph MCP

The CodeGraph server is a development-time code indexing MCP, separate from Twiggy's product MCP. `.codex/config.toml` connects it to Codex for this trusted project; `.mcp.json` is available to other MCP clients. Reload Codex after trusting the workspace so the project MCP server starts. Both invoke the local package with graph-only mode to return code structure and dependency lookups compactly. Dependency and engine binaries remain ignored by Git and can be re-created with `npm install`.

## Safety behavior

The model is not trusted to enforce policy. Cart writes and checkout validate diet, allergens, restaurant availability, and confirmation state in domain code. Confirmations expire after five minutes, bind to a user's current cart version and contents, and are consumed once. Carts over ₹2,000 require `extra_confirmed: true` when placing the order.

See [PLAN.md](./PLAN.md) for delivery phases and acceptance criteria and [ARCHITECTURE.md](./ARCHITECTURE.md) for the current system design.

## Deployment preparation

The repository includes `railway.json` for a Railway build (`npm run build`), compiled Node start (`node dist/src/server.js`), and `/health` check. The user reports a Railway deployment at `https://twiggygenie-production-e72c0586.up.railway.app`: `/health` returns `{"ok":true}`, and unauthenticated `/mcp` returns `Bearer token required.` This proves the service is reachable and MCP authentication is enforced, but does not yet verify authenticated MCP calls, volume persistence, or a hosted order flow. `/data` is a filesystem mount path and is not an HTTP route.

For a single-service Railway deployment, connect the public repository after the brief's unlock condition, attach one persistent volume at `/data`, and set `DATABASE_PATH=/data/twiggy.db`. Set `GENIE_API_BASE_URL`, `GENIE_API_KEY`, and `GENIE_MODEL` as service variables; leave the model key out of Git. Railway provides `PORT`, which the service reads. The database schema and dataset seed run at service startup, when the volume is mounted. [Railway volume setup](https://docs.railway.com/volumes), [health checks](https://docs.railway.com/deployments/healthchecks).

After deployment, check `/health`, create a test user, use an MCP client against the hosted `/mcp`, and complete a browser cart and order. Restart the service and confirm the test cart or order is still present before claiming persistence. A volume supports one service instance and can cause a brief gap during redeploys; keep this hackathon setup to one instance. [Railway volume limits](https://docs.railway.com/volumes/reference).

## Walkthrough notes

- **Why confirmation lives in code:** the preview issues a short-lived ID tied to the authenticated user, current cart, total, and profile constraints. Placement rechecks that state and consumes the ID. Model text alone cannot authorize an order.
- **When Genie asks:** a bare request such as “I'm hungry” lacks a usable food choice, so Genie asks one question. A food discovery request such as “spicy vegetarian under ₹300” lists choices without editing the cart. An explicit “order something spicy under ₹300 in 30 minutes” may choose a safe matching dish, then waits for checkout approval.
- **One measured failure:** in the 25-intent rerun, the Hyderabad “chicken biryani for two” case failed because Genie said both options exceeded ₹500, although the supplied catalogue contains a cheaper pair. The case remains a task miss; no post-rerun improvement is claimed.
