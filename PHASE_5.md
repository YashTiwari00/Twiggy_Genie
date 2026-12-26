# Phase 5 — Evaluation and delivery readiness

## Goal

Produce reproducible evidence for at least 25 supplied intents, fix the most important failures, and prepare a clear local and hosted delivery path. Report measured results honestly. The user controls browser checks; repository and command-line work can proceed without operating their desktop.

## Starting point

- `scripts/evaluate.ts` creates an isolated eval user for each intent, calls `/api/chat`, reads the cart, and writes an ignored local report. Five 25-intent OpenRouter reports recorded 18/25, 21/25, 15/25, 12/25, then 6/25. The latest PC-network run completed only 9 responses: 6 passed, 3 task failures, and 16 OpenRouter HTTP 402 errors. Its calibration completed 2/3 without provider errors. A read-only account inspection showed -$0.13 available credits; pause paid reruns until credits are available.
- The supplied `intents.json` has 40 cases across six cities. Its expected fields cover diet, allergen, total budget, clarification, refusal/alternative, second confirmation, and injection resistance.
- The scorer now separates empty-cart task misses, policy violations, and request errors, and excludes errored cases from response averages. Its heuristic checks still need calibration against more live traces before publishing final numbers.
- `README.md` and `ARCHITECTURE.md` contain stale pre-frontend text; `README.md` also has an appended NUL-encoded fragment. The documentation needs a clean pass.
- The local SQLite database works for development. The Railway deployment at `https://twiggygenie-production-e72c0586.up.railway.app` passed hosted browser signup/order/tracking and a real authenticated MCP client flow. `/data` is a planned internal volume path, so its HTTP route correctly returns 404. Production currently sets `DATABASE_PATH=./data/twiggy.db`; no attached volume was visible on the Railway Architecture canvas. Preserve and migrate existing SQLite data before changing the path, then verify persistence across a service restart. The user says the code has been pushed, but public repository visibility has not been independently verified.
- Phase 4's hosted menu/cart/checkout/tracking flow, a precise 390-pixel mobile viewport, desktop layout, and visible keyboard focus were observed. Offline retry and stale-preview/error checks remain unverified. This phase does not mark Phase 4 complete.
- The user selected Groq's free API for future live Genie calls. The provider adapter remains OpenAI-compatible; the default base URL and example configuration now target Groq `openai/gpt-oss-20b`. Existing OpenRouter runs remain historical; a Groq live calibration and full evaluation have not yet been measured.

## Work order

### 5.1 Define the evaluation contract

- [ ] Map each of the 40 `expect` shapes to observable success criteria. Distinguish a safe refusal or clarification from a successful cart edit; require a meaningful matching cart or action for an ordering request. Do not treat an empty cart as success merely because it has no violations.
- [x] Define policy violations separately from task misses and transport/provider errors. Record blocked tool calls separately from actual unsafe cart/order state where the trace permits it.
- [ ] Verify `confirm_before_order` from order state and trace, and score the ₹2,000 second approval using an explicit later turn when the intent requires it. Never auto-confirm an order to raise the success rate.
- [x] Record the selected intent IDs, configured model ID, API base, evaluation version, start time, run duration, per-intent outcome, latency, tool calls, and cost availability. Keep bearer credentials and full request headers out of reports.
- [x] Display unavailable cost as `null` with a reason; use only the backend's configured per-token pricing rather than inferring dollars from token counts.

### 5.2 Make the runner reproducible

- [x] Keep the runner on the existing API and fresh eval token contract. Each case uses a new user and cart; the current dataset cases are single-turn, so session reuse is not needed yet.
- [x] Add bounded request timeouts and clear per-intent errors so one failure does not silently stop the report. Keep the minimum 25 cases explicit and deterministic; allow a deliberate 40-case run.
- [x] Write machine-readable results plus a short console summary that distinguishes attempted, completed, passed, failed, and errored cases. Include denominator rules for averages.
- [x] Use a small calibration run to check the rubric and output shape, then run at least 25 supplied intents against the configured model. The first final-mode baseline ran IDs 1–25; rerun after failure fixes remains in milestone 5.3.

### 5.3 Review failures and fix high-risk defects

- [x] Group observed failures by catalogue retrieval, exact dish/quantity selection, ambiguous clarification, allergy response, and evaluator wording. The two live 25-intent reports and their case IDs are recorded in `PLAN.md`.
- [ ] Inspect representative traces and cart/order state before changing code. Fix contract or safety bugs first; then fix the most common task failures. Preserve the shared domain path for REST, MCP, and Genie.
- [x] Rerun the same final 25-intent set after the search/scoring changes. Preserve both raw local reports and explain measured changes without claiming the model is deterministic.
- [ ] Run typecheck and existing backend, MCP, and agent checks after any code changes. Record real failures and limitations.

### 5.4 Documentation and handoff

- [ ] Finish `README.md` with measured results and deployment steps. Its stale frontend/evaluation text and corrupted NUL fragment have been corrected; required endpoints and MCP setup remain documented.
- [ ] Finish `ARCHITECTURE.md` with a deployment diagram and persistence choice. The current agent flow, recent catalogue ID handoff, shared domain boundary, and evaluation path are documented.
- [x] Document the measured baseline and rerun, the unresolved Hyderabad biryani failure, and concise walkthrough explanations for confirmation IDs and clarification behavior in README.
- [x] Check `.env.example`, `.gitignore`, and the current tracked tree for credential values and generated data. `.env`, databases, reports, and server logs are ignored; the two empty tracked server logs were removed from Git tracking. The supplied dataset and IDs remain intact. Historical commits have not been scanned.

### 5.5 Deployment and public delivery

- [ ] Preserve and migrate the current hosted SQLite file, attach a Railway volume at `/data`, set `DATABASE_PATH=/data/twiggy.db`, and verify account/order persistence across a controlled restart. Build and local compiled health checks pass; the current relative path has no verified persistent mount.
- [ ] Configure secrets in the host environment, seed the dataset, expose `/health`, `/api/*`, and `/mcp`, and document the base URL. Do not place model keys or user tokens in frontend code or Git.
- [ ] Check the deployed REST, MCP real-client, and browser order path with test accounts. Verify persistence across a restart and that a closed restaurant and missing confirmation remain blocked.
- [ ] After a safe redeploy, repeat the hosted Genie prompts `spicy vegetarian food under ₹300 in 30 minutes`, `vegetarian dinner without dairy under ₹350`, and a named restaurant menu. Inspect every displayed dish's price/ETA/allergens, add one exact choice, and confirm the cart agrees. Record failures and provider limits; local scripted checks alone do not close this gate.
- [ ] Prepare the public GitHub repository after the brief unlock condition and a secret scan. Publishing and external deployment should use a concrete, reviewable configuration and the user's authorization.

## Exit gate

Phase 5 can close when at least 25 supplied intents have a reproducible, honestly scored run; task success, policy violations, average tool calls, latency, and cost or cost-unavailable are reported; high-risk failures are addressed or documented; current README and architecture docs support a clean setup; the required MCP flow works from a real client; and the public delivery has no credentials or generated private data. Phase 4's deferred browser checks must be recorded before the whole project is called complete.

## Working rules

1. Run one bounded evaluation batch at a time and record its exact intent set and model. Avoid repeated paid runs without a scoring or failure question to answer.
2. Keep evaluation results separate from implementation claims. Scripted-provider checks prove code behavior; live-model metrics require live runs.
3. Preserve the required API/MCP contract and one domain implementation. Use targeted CodeGraph queries for relationships and `rg` for text search; exclude `node_modules` and raw dataset from indexing.
4. Make safety fixes before cosmetic improvements. Do not add streaming, voice, or other bonus features before mandatory metrics and delivery pass.
5. Keep the user's browser under their control. Provide exact manual check steps and record only what they report.
