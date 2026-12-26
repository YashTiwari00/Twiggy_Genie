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

The user reported the menu/cart path working and later confirmed the exact dish-selection fix. A later hosted browser check observed signup, read-only discovery, exact add, preview/place/track, desktop and 390 × 844 mobile layouts with no page overflow, and a visible Tab focus outline. Offline retry, stale preview, and checkout error recovery still need observations before the Phase 4 gate closes.

## Scope

Only frontend and narrowly required API integration changes belong here. Streaming is optional and should follow the working JSON chat flow. The 25-intent evaluator, deployment, and public repository are Phase 5.
