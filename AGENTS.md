# Project working rules

Read `PLAN.md` before changing code. The phase ledger in that file is the source of truth.

1. Work on one phase at a time. Phases 1–3 passed their engineering gates; the current active phase is **Phase 4: Genie frontend**. Follow `PHASE_4.md`. Code for later phases already exists as an early prototype; leave it alone until its phase becomes active, except for a fix required to close the current phase.
2. Close a phase only after its exit checklist is satisfied with evidence. A successful typecheck alone does not close a phase.
3. Before editing, state the specific phase and milestone. After editing, update the phase ledger with what changed, what was checked, what remains, and any blocker.
4. Keep one domain implementation for REST, MCP, and Genie. Enforce diet, allergens, budget, restaurant availability, user ownership, and order confirmation in code.
5. Use CodeGraph for targeted code relationships when available. Keep queries small and exclude `node_modules` and the raw dataset from indexing. Use `rg` for direct text searches.
6. Keep changes scoped and readable. Prefer typed boundaries, clear errors, and small modules. Do not add bonus features before mandatory requirements pass their phase gates.
7. Never invent evaluation results. Record failures and limitations honestly. Keep API keys out of source, logs, and Git.
8. The user is building alone with a four-day deadline. Prioritize the required contract and a repeatable end-to-end flow over decorative features.

User instructions in the conversation take precedence over this file.
