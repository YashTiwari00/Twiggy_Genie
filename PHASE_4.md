# Phase 4 — Genie frontend

## Goal

Turn the existing browser shell into a clear, responsive food-ordering experience backed by the verified REST and Genie chat routes. A user should see what Genie did, understand the cart and total, approve deliberately, and track the resulting order.

## Work order

### 4.1 Screen and state design

- [x] Keep the current single-page Fastify-served HTML/CSS/JavaScript workflow; avoid a framework migration during the four-day build.
- [x] Make the primary screen a chat workspace with profile access, a persistent cart on desktop, and a mobile cart section.
- [ ] Show distinct signed-out, signed-in, loading, empty-cart, provider-unavailable, and order-status states.
- [x] Treat all catalogue and chat text as display data; escape it before inserting HTML.

### 4.2 Account and profile

- [x] Support signup, login, saved profile loading, profile editing, and sign-out.
- [x] Reset conversation and pending checkout UI when the authenticated account changes.
- [x] Keep diet, allergens, city, budget, and address visible and editable without dominating the chat screen.

### 4.3 Genie and catalogue flow

- [x] Connect chat to `/api/chat`, persist its returned session ID for the signed-in user, render replies and actual tool trace, and refresh the cart after turns.
- [x] Show useful starter prompts and a clear loading state. Disable duplicate sends while a turn is running.
- [x] When no model key is configured, clearly label the basic catalogue fallback. Let users add safe menu results through REST without pretending they were model-generated.
- [ ] Verify structured dish rows and expandable restaurant menus in a live browser, including manual Add and a rejected over-budget or over-time click.
- [ ] Keep tool errors and network errors readable and recoverable.

### 4.4 Cart, checkout, and tracking

- [x] Show items, restaurant, quantity controls, subtotal, budget ceiling, and ETA in the live cart.
- [x] Use the backend preview for an itemized confirmation dialog. Show the additional approval step above ₹2,000.
- [ ] Invalidate the visible direct preview after cart/profile edits. Show server errors if a preview expires or changes.
- [x] After placement, show order ID, status, ETA, and tracking refresh; permit cancellation only while the backend allows it.

### 4.5 Verification and close

- [ ] Check desktop and mobile layouts, keyboard and focus behavior, contrast, loading/error/empty states, and long content.
- [x] Exercise signup/login, profile edits, catalogue fallback, cart quantity edits, preview/place, second confirmation, tracking, and cancellation through the browser where possible.
- [x] Run typecheck and Phase 1–3 regression checks after frontend changes. Record precise evidence and limits in `PLAN.md`.

## Exit gate

The page must work as a complete signed-in ordering flow without manual database work. It must make the absence of a model key obvious, render actual tool trace when chat is configured, keep the cart in sync, require explicit checkout approval, and display order tracking. Desktop and mobile layout checks are required before marking Phase 4 complete.

## Manual browser check for this pass

The user will control the browser. Keep Phase 4 open until the observations below are reported; do not infer a pass from code checks alone.

1. Open the local app, sign in with an empty cart, and send “Spicy vegetarian food under ₹300”. Confirm Genie lists actual dishes with restaurant names and prices, the tool trace shows catalogue/menu reads, and the cart stays empty. Then send “Add <exact dish name> to my cart” and confirm the cart changes only on that turn.
2. In Chrome DevTools, choose a 390 × 844 mobile viewport. Check the chat, composer, profile, cart, and order sections for horizontal scrolling, clipped controls, and unreadable text. Repeat at desktop width.
3. With DevTools Network set to Offline, submit a message. Confirm an error appears and the same text returns to the composer. Set Network back to Online and send it again.
4. Use Tab and Shift+Tab through the page, including the order dialog. Confirm the focus outline stays visible. Open a cart preview, close it with Escape, and reopen it; a previous extra confirmation must not carry over.
5. Change a cart quantity or profile preference, then open a new preview. Confirm its items and total reflect the current cart. An expired confirmation should close the dialog and ask for another preview.
6. After a restaurant search, request the menu of one restaurant by name. The menu should list actual dishes and show a successful `get menu` trace. Send "Add <exact dish name> to my cart"; the cart should show that dish and an `add to cart` trace. For a discovery list, also try shorthand such as "add medu vada large chaat hub 1" and confirm only that exact dish is added within the prior budget. An unmatched name must leave the cart unchanged.
7. Send “Show restaurants near me”; open a restaurant row and add one item from its menu. Then send “Spicy vegetarian food under ₹300” and use Add on a displayed dish. Verify the cart names and totals match exactly, then try the same flow at a 390 × 844 viewport.

The user reported the menu/cart path working and later confirmed the exact dish-selection fix. A later hosted browser check observed signup, read-only discovery, exact add, preview/place/track, desktop and 390 × 844 mobile layouts with no page overflow, and a visible Tab focus outline. Offline retry, stale preview, and checkout error recovery still need observations before the Phase 4 gate closes.

New result interaction pass: chat discovery now returns structured IDs and verified offers alongside its existing text. The browser renders dish rows with price, ETA, and manual Add; restaurant discovery renders expandable rows that load the authenticated safe menu and offer manual Add. Direct named-menu replies use the same dish rows. REST manual Add accepts `max_eta` as well as `max_total`, so a click cannot bypass the displayed time limit. The local scripted check covers a restaurant search with an expandable menu response, structured dish IDs, filtered direct-menu choices, and REST rejection of an over-time manual add. `npm run typecheck`, `npm run check:agent`, `npm run check:backend`, `npm run check:mcp`, `npm run build`, `node --check public/app.js`, and CSS Hallmark lint passed (one existing prose-measure warning; no visual render available). The new interactions and phone layout still need a live browser check; the phase remains open.

Follow-up restaurant prompt fix: the user reported that “Show restaurants near me” still returned “no matching dish.” The prompt was entering the dish discovery path, where “restaurants” and “near” were treated as dish keywords. This exact restaurant-browsing intent now calls the authenticated city-scoped `search_restaurants` tool directly, returns a numbered list of real restaurant names, and supplies the structured restaurant IDs for expandable menus. It does not need a provider call or change the cart, and it clears prior offered dish choices. The scripted HTTP check asserts the exact prompt, actual names, no model request, a successful authenticated menu fetch, and an unchanged cart. `npm run check:agent`, `npm run check:backend`, `npm run check:mcp`, `npm run typecheck`, `npm run build`, `node --check public/app.js`, and `git diff --check` passed locally. A fresh local browser retry is still needed; Phase 4 remains open.

Different-restaurant follow-up fix: after a successful “Spicy vegetarian food under ₹300” list, “now Spicy vegetarian food under ₹300 but from different restaurants” returned no dishes because filler words were treated as dish-name keywords and the first menu's dishes dominated the eight choices. This phrase now searches the authenticated catalogue directly, checks safe menus across up to 12 eligible restaurants, applies the existing diet/spice/budget/ETA checks, and selects at most one dish per restaurant while preferring restaurants absent from the prior offer. A single matching restaurant is reported honestly. The scripted HTTP check uses the same session and exact prompt, verifies distinct restaurant IDs, price/veg/spice limits, no provider call or cart mutation, then adds an exact offered dish by name and restaurant. `npm run check:agent`, `npm run typecheck`, `npm run check:backend`, `npm run check:mcp`, `npm run build`, and `git diff --check` passed. This is local evidence; a browser retry is still pending and Phase 4 remains open.

Discovery-context pass: stored offers now retain the request text and whether the user asked for different restaurants. Short, explicit refinements such as “show me more options” and “but from different restaurants” reuse that request in the same user session, preserve budget/ETA/diet/spice exclusions through the existing filters, and avoid repeating previously offered dishes. If there is no prior dish list, Genie asks what the user wants more of rather than guessing. Scripted same-session checks cover both refinements, distinct restaurant IDs, nonrepeating dishes, unchanged cart, and no additional provider call. Typecheck, agent, backend, MCP, build, and diff checks passed. The wider natural-language space and live Groq behavior remain unmeasured; Phase 4 browser checks and Phase 5 evaluation are still open.

Documentation milestone: `PROJECT_GUIDE.md` provides a source-checked feature and function inventory, including the chat's direct and model-assisted paths, shared safety boundary, frontend interactions, scripts, environment variables, and open verification. README links to it. No application code changed in this documentation pass; browser checks remain open.

Jain dairy-free discovery fix: the reported “Find Jain food without dairy” prompt could enter model-led discovery, where a literal restaurant query for the whole phrase returned no restaurants and stopped the search. This read-only constrained request now checks authenticated safe menus directly across eligible restaurants and builds offers from verified Jain-friendly, dairy-free dishes. The exact-prompt scripted HTTP check used a profile without a saved Jain or dairy restriction, found actual matching dishes, confirmed no provider call or cart mutation, and checked each offered dish's data. `npm run check:agent`, `npm run typecheck`, `npm run check:backend`, `npm run check:mcp`, and `npm run build` passed. The user-visible browser retry remains open.

## Scope

Only frontend and narrowly required API integration changes belong here. Streaming is optional and should follow the working JSON chat flow. The 25-intent evaluator, deployment, and public repository are Phase 5.
