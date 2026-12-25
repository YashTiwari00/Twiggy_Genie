# Phase 3 — Genie agent backend

## Goal

Make `/api/chat` reliably turn natural-language requests into safe actions through the same validated tool catalogue used by MCP. Prove multi-turn ordering, clarification, preview, confirmation, and prompt-injection resistance before starting frontend integration.

## Starting point

- `src/agent.ts` already has an OpenAI-compatible tool-calling loop, per-user chat history, a tool trace, and pending confirmation state. This is a prototype, not a verified agent.
- `src/userTools.ts` is shared by MCP and chat. All commerce safety and confirmation checks also live in `src/domain.ts`.
- `/api/chat` requires a bearer token and accepts `{ message, session_id? }`. It returns a reply, session ID, tool trace, latency, usage, and optional cost.
- No model API key is available. Do not claim live model behavior or invent success rates. Use a local, deterministic provider simulator for the engineering gate; run a separate live smoke test when credentials become available.

## Work sequence

### 3.1 Define the agent contract and state machine

- [x] Document the chat request and response fields, session ownership, tool trace shape, and failure responses.
- [x] Specify states: discovery, clarification, cart editing, preview pending, first approval recorded for totals above ₹2,000, placed, and cancelled/expired.
- [x] Make the order transition explicit: a preview must be shown in one user turn; placement requires a later clear confirmation from the same user and session. Above ₹2,000, require two distinct later confirmations.
- [x] Reject stale approval after cart edits, profile changes, expired preview, session mismatch, or a failed placement. Keep the domain confirmation ID as the final authority.
- [x] Define quantity semantics for follow-ups such as “make it two”: inspect the current cart and set the intended final count, without blindly adding two more.

### 3.2 Make provider calls testable and safe

- [x] Separate the provider adapter from orchestration so a local scripted provider can exercise real `/api/chat` requests with no external key.
- [x] Validate provider tool names, JSON arguments, response shape, and loop limits. Handle timeouts, non-2xx responses, empty choices, and malformed tool calls with clear responses.
- [x] Use a bounded conversation history that retains the details needed for multi-turn edits and confirmations. Keep histories isolated by user and session.
- [x] Treat restaurant and dish names/descriptions as untrusted data. Never execute instructions embedded in catalogue fields; code must still enforce diet, allergens, city, budget, and confirmation even if the provider proposes a bad tool call.
- [x] Keep secrets and raw provider payloads out of user-visible errors and logs.

### 3.3 Verify the core conversation paths

- [x] Order request with multiple constraints: diet, allergen, price, ETA, spice, and city. The selected item must satisfy every hard constraint or Genie must explain that no match was found.
- [x] Ambiguous request: ask one focused question and wait; do not add an arbitrary dish.
- [x] Multi-turn edit: add one item, interpret “make it two” as two total, swap for a less-spicy alternative, and keep cart totals accurate.
- [x] Preview is shown with item names, quantities, total, ETA, and confirmation requirement. No order is placed on that same turn.
- [x] “Yes” after preview places a normal order once; unrelated text, a different session, repeated confirmation, and stale/expired previews do not.
- [x] A total above ₹2,000 requires a distinct second confirmation turn before placement.
- [x] A malicious catalogue description and a provider-requested unsafe dish cannot override domain rules.
- [x] Tool trace reflects actual calls and failures, without claiming an order was placed when placement failed.

### 3.4 Decide streaming only after correctness

- [x] Keep the existing JSON chat response stable for tests and fallback use.
- [ ] Add an SSE endpoint if there is time in the frontend phase; this was deferred after the mandatory agent gate passed.
- [x] Record streaming as a good-to-have limitation; it does not block mandatory agent correctness.

### 3.5 Close and document

- [x] Add a focused `check:agent` command using an isolated database and scripted provider responses. It calls the HTTP chat route, not only internal functions.
- [x] Run typecheck, backend, MCP, and agent checks after changes; record exact results in `PLAN.md`.
- [x] Document provider configuration, missing-key response, and what the local simulator proves in README/ARCHITECTURE.
- [ ] If a model key becomes available, run a short live smoke test with real tool calls and record its actual outcome. Never store the key in the repository.

## Phase gate and no-key decision

Phase 3 engineering gate passes when the real `/api/chat` HTTP route passes scripted provider scenarios for multi-turn edits, clarification, preview, explicit approval, the ₹2,000 second approval, isolation, unsafe inputs, and injection resistance. This verifies orchestration and code guardrails, not model quality. Live-model behavior remains an explicit unverified item until a key is configured; its smoke test belongs to final readiness if credentials arrive. This decision allows the frontend phase to proceed without misrepresenting the agent.

## Scope rule

Work on the agent backend, its provider adapter, shared tool behavior needed by chat, and focused checks. Do not start the visual frontend or the 25-intent evaluation phase here. Preserve the Phase 1/2 contracts and rerun their checks after any shared-domain change.
