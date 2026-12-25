# Phase 2 — Twiggy MCP backend

## Goal

Expose the verified Phase 1 commerce flow to an external MCP client through authenticated Streamable HTTP at `/mcp`. Finish and prove this backend phase before starting Genie agent or frontend work.

## Starting point

- `/mcp` and a shared tool catalogue already exist in `src/server.ts` and `src/userTools.ts`. Treat them as a prototype until the exit gate passes.
- The required eight tools are registered: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, and `cancel_order`. `remove_from_cart` is an additional useful tool for cart edits.
- Phase 1 REST and domain checks pass with `npm run check:backend`; TypeScript passes with `npm run typecheck`.
- Known gap: MCP `get_menu` currently calls the raw menu reader, so it can expose dishes a user's diet or allergens exclude, and it does not reject a closed or out-of-city restaurant. Align it with the Phase 1 REST menu policy.
- CodeGraph MCP is a separate development tool. It is not the product `/mcp` endpoint.

## Work sequence

### 2.1 Lock the MCP contract

- [x] Compare each required tool name, description, input schema, output schema, and error shape with the problem statement.
- [x] Keep the required eight names stable. Retain `remove_from_cart` only if it does not obscure or alter the required contract.
- [x] Keep `user_id` out of tool arguments. Resolve the user only from the bearer token.
- [x] Make `get_menu` apply the same city, open-state, diet, and allergen rules as the REST menu route through shared domain code.
- [x] Verify structured tool results match declared schemas, including preview and order fields.

### 2.2 Harden transport and authentication

- [x] Check MCP initialize, tool listing, and tool calls over Streamable HTTP with a real SDK client.
- [x] Check missing, malformed, invalid, and another user's bearer tokens. Each request resolves its own user; tokens are not tool arguments.
- [x] Check the stateless transport behavior across successive requests and clean up server/transport resources per request.
- [x] Return useful tool errors without leaking tokens, password hashes, database details, or other users' data.

### 2.3 Run the complete MCP commerce path

- [x] Create two isolated users through `POST /api/eval/token`.
- [x] As user A: search, read a safe menu, add a dish, view cart, preview, place with its confirmation ID, track, and cancel while cancellation is allowed.
- [x] As user B: verify user A's cart, confirmation ID, and order cannot be accessed or used.
- [x] Verify unsafe dish, over-budget cart, closed or other-city restaurant, and missing confirmation are rejected through MCP.
- [x] Verify changed cart, expired confirmation, and replayed confirmation are rejected through MCP.
- [x] Verify a total above ₹2,000 requires `extra_confirmed: true` through MCP.

### 2.4 Document and close the phase

- [x] Add a copyable MCP client setup example to README with token creation and the `Authorization: Bearer <token>` header.
- [x] Run `npm run typecheck`, `npm run check:backend`, and the focused MCP client check once after fixes.
- [x] Record the exact commands, results, any limitation, and Phase 2 decision in `PLAN.md`.

## Exit gate

Phase 2 is complete only when an actual MCP client can list the required eight tools and perform a safe authenticated order flow over `/mcp`; auth, isolation, schema, confirmation, and safety rejection checks pass. Source inspection or direct calls to `executeUserTool` alone do not count as evidence.

## Scope rule

Work only on MCP transport, shared tool contract, and domain changes needed to make MCP follow Phase 1 policy. Leave the agent, browser UI, evaluation runner, and deployment for their later phases. No model API key is required for this phase.
