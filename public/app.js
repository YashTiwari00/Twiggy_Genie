const $ = (selector) => document.querySelector(selector);
const money = (value) => `₹${Number(value).toLocaleString('en-IN')}`;
const sessionKey = 'twiggy-auth-session';
let token = sessionStorage.getItem(sessionKey) || '';
let sessionId = sessionStorage.getItem('twiggy-chat-session') || '';
let lastOrderId = sessionStorage.getItem('twiggy-last-order') || '';
let profile = null;
let cart = null;
let directConfirmation = null;
let directSecondConfirmation = false;
let busy = false;
let trackingTimer = null;
let resultsVersion = 0;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function notice(message, isError = false) {
  const box = $('#notice');
  box.textContent = message;
  box.classList.toggle('error', isError);
  box.classList.toggle('hidden', !message);
}

function resetConversation() {
  resultsVersion += 1;
  sessionId = '';
  sessionStorage.removeItem('twiggy-chat-session');
  $('#messages').innerHTML = '<div class="bubble genie"><span class="bubble-mark">G</span><span>Hi! What are you craving? Tell me your budget or how soon you’d like it.</span></div>';
  $('#toolTrace').replaceChildren();
  $('#toolTrace').classList.add('hidden');
  $('#results').replaceChildren();
}

function clearSession(message = '') {
  document.body.dataset.auth = 'out';
  $('#city').value = 'Bengaluru';
  $('#diet').value = 'veg';
  $('#budget').value = '500';
  $('#allergens').value = '';
  $('#address').value = '';
  $('#email').value = '';
  $('#password').value = '';
  $('#orderMessage').textContent = '';
  token = '';
  profile = null;
  cart = null;
  lastOrderId = '';
  sessionStorage.removeItem(sessionKey);
  sessionStorage.removeItem('twiggy-last-order');
  resetConversation();
  invalidatePreview();
  clearInterval(trackingTimer);
  $('#tracking').classList.add('hidden');
  $('#signOut').classList.add('hidden');
  $('#savedProfile').classList.add('hidden');
  $('#editProfile').classList.add('hidden');
  $('#profileFields').classList.remove('hidden');
  $('#authFields').classList.remove('hidden');
  $('#authActions').classList.remove('hidden');
  $('#editActions').classList.add('hidden');
  $('#profileState').textContent = 'Set up profile';
  $('#profileState').classList.remove('ready');
  $('#chatMode').textContent = 'Sign in to begin';
  $('#chatMode').classList.remove('ready');
  renderCart({ items: [], total: 0, eta_minutes: 0, budget_limit: Number($('#budget').value) || 500 });
  if (message) notice(message, true);
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && !url.startsWith('/api/auth/')) {
      clearSession('Your session has expired. Sign in again.');
    }
    const error = new Error(typeof data.error === 'string' ? data.error : `Request failed (${response.status}).`);
    error.status = response.status;
    error.sessionId = data.session_id;
    error.retryAfterSeconds = data.retry_after_seconds;
    error.providerError = data.provider_error;
    throw error;
  }
  return data;
}

function profileForm() {
  const budget = Number($('#budget').value);
  $('#budget').setAttribute('aria-invalid', String(!Number.isFinite(budget) || budget <= 0));
  if (!Number.isFinite(budget) || budget <= 0) throw new Error('Enter a budget greater than zero.');
  return {
    city: $('#city').value,
    diet: $('#diet').value,
    allergens: $('#allergens').value.split(',').map((value) => value.trim()).filter(Boolean),
    budget,
    address: $('#address').value.trim() || undefined,
  };
}

function setProfileFields(saved) {
  $('#city').value = saved.city;
  $('#diet').value = saved.diet;
  $('#budget').value = saved.budget;
  $('#allergens').value = (saved.allergens || []).join(', ');
  $('#address').value = saved.address || '';
}

function showProfile(saved) {
  document.body.dataset.auth = 'in';
  profile = saved;
  setProfileFields(saved);
  const summary = $('#savedProfile');
  summary.replaceChildren();
  const dietLabels = { veg: 'Vegetarian', jain: 'Jain', eggetarian: 'Eggetarian', nonveg: 'No restriction' };
  [saved.city, dietLabels[saved.diet] || saved.diet, `Budget ${money(saved.budget)}`,
    ...(saved.allergens?.length ? [`Avoid ${saved.allergens.join(', ')}`] : []),
  ].forEach((value) => {
    const chip = document.createElement('span');
    chip.textContent = value;
    summary.append(chip);
  });
  summary.classList.remove('hidden');
  $('#profileFields').classList.add('hidden');
  $('#editProfile').classList.remove('hidden');
  $('#signOut').classList.remove('hidden');
  $('#profileState').textContent = 'Ready to order';
  $('#profileState').classList.add('ready');
  $('#chatMode').textContent = 'Genie ready';
  $('#chatMode').classList.add('ready');
  $('#authFields').classList.add('hidden');
  $('#authActions').classList.add('hidden');
  $('#editActions').classList.add('hidden');
  $('#budgetLimit').textContent = money(saved.budget);
}

function storeToken(value) {
  token = value;
  sessionStorage.setItem(sessionKey, value);
  resetConversation();
  lastOrderId = '';
  sessionStorage.removeItem('twiggy-last-order');
  invalidatePreview();
  notice('');
}

function appendInlineReply(parent, text) {
  const pattern = /\*\*([^*]+)\*\*/g;
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    parent.append(document.createTextNode(text.slice(cursor, match.index)));
    const strong = document.createElement('strong');
    strong.textContent = match[1];
    parent.append(strong);
    cursor = match.index + match[0].length;
  }
  parent.append(document.createTextNode(text.slice(cursor)));
}

function labelReplyItem(item) {
  const name = item.querySelector('.reply-item-title');
  if (!name) return;
  const details = [...item.querySelectorAll('.reply-meta > span')].map((detail) => detail.textContent);
  item.setAttribute('aria-label', [name.textContent, ...details].join(', '));
}

function renderGenieReply(text) {
  const content = document.createElement('div');
  content.className = 'reply-content';
  const normalized = String(text).replace(/\\\*/g, '*').replace(/\r\n?/g, '\n')
    .replace(/[ \t]+(?=\d{1,2}\.\s+(?:\*\*)?\S)/g, '\n')
    .replace(/[ \t]+(?=(?:Would you like|Which one|Which restaurant|Want to see|Should I)\b)/gi, '\n\n');
  let list = null;
  let listType = '';
  let latestOrderedItem = null;
  for (const rawLine of normalized.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const ordered = line.match(/^\d{1,2}\.\s+(.+)$/);
    const bullet = line.match(/^[-•*]\s+(.+)$/);
    if (bullet && latestOrderedItem && /^(?:Cuisine|Rating|ETA):/i.test(bullet[1])) {
      let meta = latestOrderedItem.querySelector('.reply-meta');
      if (!meta) {
        meta = document.createElement('span');
        meta.className = 'reply-meta';
        latestOrderedItem.append(meta);
      }
      const detail = document.createElement('span');
      detail.textContent = bullet[1];
      meta.append(detail);
      labelReplyItem(latestOrderedItem);
      continue;
    }
    if (ordered || bullet) {
      const type = ordered ? 'ol' : 'ul';
      if (!list || listType !== type) {
        list = document.createElement(type);
        list.className = 'reply-list';
        content.append(list);
        listType = type;
      }
      const item = document.createElement('li');
      const itemText = (ordered || bullet)[1];
      const parts = itemText.split(/\s+[—-]\s+/);
      if (parts.length > 1) {
        const name = document.createElement('strong');
        name.className = 'reply-item-title';
        name.textContent = parts[0].replace(/^\*\*|\*\*$/g, '');
        const meta = document.createElement('span');
        meta.className = 'reply-meta';
        for (const part of parts.slice(1)) {
          const detail = document.createElement('span');
          detail.textContent = part;
          meta.append(detail);
        }
        item.append(name, meta);
      } else {
        appendInlineReply(item, itemText);
        if (ordered) item.querySelector('strong')?.classList.add('reply-item-title');
      }
      labelReplyItem(item);
      list.append(item);
      latestOrderedItem = ordered ? item : null;
      continue;
    }
    list = null;
    listType = '';
    latestOrderedItem = null;
    const paragraph = document.createElement('p');
    appendInlineReply(paragraph, line);
    content.append(paragraph);
  }
  return content;
}

function addBubble(text, author = 'genie', formatted = false) {
  const bubble = document.createElement('div');
  bubble.className = `bubble ${author}${formatted ? ' formatted' : ''}`;
  if (author === 'genie') {
    const mark = document.createElement('span');
    mark.className = 'bubble-mark';
    mark.textContent = 'G';
    bubble.append(mark);
  }
  const content = formatted ? renderGenieReply(text) : document.createElement('span');
  if (!formatted) content.textContent = text;
  bubble.append(content);
  $('#messages').append(bubble);
  $('#messages').scrollTop = $('#messages').scrollHeight;
  return bubble;
}

function showTrace(trace) {
  const panel = $('#toolTrace');
  panel.replaceChildren();
  panel.classList.toggle('hidden', !trace.length);
  for (const event of trace) {
    const row = document.createElement('div');
    row.className = `trace-row${event.ok ? '' : ' failed'}`;
    const name = document.createElement('strong');
    name.textContent = event.tool.replaceAll('_', ' ');
    const summary = document.createElement('span');
    summary.textContent = event.summary;
    row.append(name, summary);
    panel.append(row);
  }
}

function invalidatePreview() {
  directConfirmation = null;
  directSecondConfirmation = false;
  $('#previewError').textContent = '';
  $('#previewError').classList.add('hidden');
  if ($('#modal').open) $('#modal').close();
}

function showPreviewError(message) {
  const error = $('#previewError');
  error.textContent = message;
  error.classList.remove('hidden');
  error.focus();
}

function renderCart(nextCart) {
  cart = nextCart;
  $('#cartCount').textContent = nextCart.items.reduce((sum, item) => sum + item.quantity, 0);
  $('#total').textContent = money(nextCart.total);
  $('#budgetLimit').textContent = money(nextCart.budget_limit ?? profile?.budget ?? 500);
  $('#eta').textContent = nextCart.items.length ? `Estimated delivery: ${nextCart.eta_minutes} minutes` : 'Delivery estimate appears here';
  $('#preview').disabled = !token || nextCart.items.length === 0;
  if (!nextCart.items.length) {
    $('#cartItems').innerHTML = '<div class="empty-cart"><p>Your cart is empty.</p><small>Ask Genie for ideas or explore a match.</small></div>';
    return;
  }
  $('#cartItems').innerHTML = nextCart.items.map((item) => `
    <div class="cart-item">
      <div class="cart-item-info"><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.restaurant_name)}<br>${money(item.price)} each</small></div>
      <div class="qty" aria-label="Quantity for ${escapeHtml(item.name)}">
        <button type="button" data-id="${escapeHtml(item.id)}" data-quantity="${item.quantity - 1}" aria-label="Remove one ${escapeHtml(item.name)}">−</button>
        <span>${item.quantity}</span>
        <button type="button" data-id="${escapeHtml(item.id)}" data-quantity="${item.quantity + 1}" aria-label="Add one ${escapeHtml(item.name)}" ${item.quantity >= 20 ? 'disabled' : ''}>+</button>
      </div>
    </div>`).join('');
}

async function loadCart() {
  if (!token) return;
  const result = await api('/api/cart');
  renderCart(result);
}

async function addListedDish(dish, limits, button) {
  button.disabled = true;
  const previous = button.textContent;
  button.textContent = 'Adding…';
  try {
    const updated = await api('/api/cart/items', {
      method: 'POST',
      body: JSON.stringify({
        dish_id: dish.id, quantity: 1,
        max_total: limits.budget || undefined,
        max_eta: limits.eta || undefined,
        request_text: limits.request_text || undefined,
      }),
    });
    invalidatePreview();
    renderCart(updated);
    notice(`${dish.name} added to your cart.`);
  } catch (error) {
    notice(error.message, true);
  } finally {
    button.disabled = false;
    button.textContent = previous;
  }
}

function dishResult(dish, limits) {
  const row = document.createElement('div');
  row.className = 'catalogue-dish';
  if (dish.position && limits.offer_set_id) {
    row.dataset.offerSetId = limits.offer_set_id;
    row.dataset.position = String(dish.position);
  }
  row.dataset.dishId = dish.dish_id || dish.id;
  row.dataset.restaurantId = dish.restaurant_id;
  const description = document.createElement('div');
  description.className = 'catalogue-dish-copy';
  const title = document.createElement('strong');
  title.textContent = dish.position ? `${dish.position}. ${dish.name}` : dish.name;
  const meta = document.createElement('span');
  meta.className = 'catalogue-meta';
  meta.textContent = [dish.restaurant_name, Number.isFinite(dish.eta_minutes) ? `About ${dish.eta_minutes} min` : ''].filter(Boolean).join(', ');
  description.append(title, meta);
  const price = document.createElement('strong');
  price.className = 'catalogue-price';
  price.textContent = money(dish.price);
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'add';
  add.textContent = 'Add';
  add.setAttribute('aria-label', `Add ${dish.name} from ${dish.restaurant_name} to cart`);
  add.addEventListener('click', () => addListedDish(dish, limits, add));
  row.append(description, price, add);
  return row;
}

function restaurantResult(restaurant, limits, version) {
  const details = document.createElement('details');
  details.className = 'catalogue-restaurant';
  const heading = document.createElement('summary');
  const copy = document.createElement('span');
  const name = document.createElement('strong');
  name.textContent = restaurant.name;
  const meta = document.createElement('span');
  meta.className = 'catalogue-meta';
  meta.textContent = [restaurant.cuisine,
    Number.isFinite(restaurant.rating) ? `${restaurant.rating.toFixed(1)} rating` : '',
    Number.isFinite(restaurant.eta_minutes) ? `From ${restaurant.eta_minutes} min` : '',
  ].filter(Boolean).join(', ');
  copy.append(name, meta);
  const affordance = document.createElement('span');
  affordance.className = 'catalogue-open';
  affordance.textContent = 'View menu';
  heading.append(copy, affordance);
  const menu = document.createElement('div');
  menu.className = 'catalogue-menu';
  details.append(heading, menu);
  details.addEventListener('toggle', async () => {
    affordance.textContent = details.open ? 'Close menu' : 'View menu';
    if (!details.open || details.dataset.loaded) return;
    menu.textContent = 'Loading menu…';
    try {
      const query = new URLSearchParams({ request_text: limits.request_text || '' });
      const response = await api(`/api/restaurants/${encodeURIComponent(restaurant.id)}/menu?${query}`);
      if (version !== resultsVersion || !details.isConnected) return;
      const dishes = response.dishes.filter((dish) =>
        (!limits.budget || dish.price <= limits.budget) &&
        (!limits.eta || dish.eta_minutes <= limits.eta));
      menu.replaceChildren();
      if (!dishes.length) {
        menu.textContent = 'No dishes match these limits. Try a different request.';
      } else {
        dishes.forEach((dish) => menu.append(dishResult(dish, limits)));
      }
      details.dataset.loaded = 'true';
    } catch (error) {
      if (version === resultsVersion) menu.textContent = `Menu unavailable: ${error.message}. Close and reopen to retry.`;
    }
  });
  return details;
}

function showCatalogueResults(catalogue) {
  const results = $('#results');
  resultsVersion += 1;
  const version = resultsVersion;
  results.replaceChildren();
  const isRestaurants = catalogue.kind === 'restaurants' && catalogue.restaurants.length;
  const items = isRestaurants ? catalogue.restaurants : catalogue.dishes;
  if (!items.length) return;
  const heading = document.createElement('div');
  heading.className = 'catalogue-heading';
  const title = document.createElement('strong');
  title.textContent = isRestaurants ? 'Open restaurants' : catalogue.kind === 'menu' ? 'From the menu' : 'Matching dishes';
  const count = document.createElement('span');
  count.textContent = `${items.length} ${isRestaurants ? 'places' : 'choices'}`;
  heading.append(title, count);
  results.append(heading);
  items.forEach((item) => results.append(isRestaurants
    ? restaurantResult(item, catalogue, version)
    : dishResult(item, catalogue)));
}

async function sendChat(message) {
  if (!token) { notice('Create an account or sign in to use your food profile.', true); return; }
  if (busy || !message.trim()) return;
  const requestToken = token;
  busy = true;
  $('#send').disabled = true;
  $('#prompt').disabled = true;
  $('#prompt').value = '';
  $('#results').replaceChildren();
  resultsVersion += 1;
  showTrace([]);
  notice('');
  addBubble(message, 'user');
  const thinking = document.createElement('div');
  thinking.className = 'thinking';
  thinking.textContent = 'Genie is thinking…';
  $('#messages').append(thinking);
  try {
    const reply = await api('/api/chat', { method: 'POST', body: JSON.stringify({ message, session_id: sessionId || undefined }) });
    if (token !== requestToken) return;
    sessionId = reply.session_id;
    sessionStorage.setItem('twiggy-chat-session', sessionId);
    showTrace(reply.tool_trace || []);
    if (reply.catalogue && (reply.catalogue.dishes?.length || reply.catalogue.restaurants?.length)) {
      const intro = reply.catalogue.kind === 'restaurants'
        ? reply.reply.split('\n')[0]
        : reply.reply.split('\n')[0];
      addBubble(intro, 'genie', true);
      showCatalogueResults(reply.catalogue);
    } else {
      addBubble(reply.reply, 'genie', true);
    }
    if (reply.order_id) await setTrackedOrder(reply.order_id);
    invalidatePreview();
    await loadCart();
    $('#chatMode').textContent = reply.fallback ? 'Catalogue mode' : 'Genie ready';
    $('#chatMode').classList.toggle('ready', !reply.fallback);
    notice('');
  } catch (error) {
    if (token !== requestToken) return;
    if (error.sessionId) {
      sessionId = error.sessionId;
      sessionStorage.setItem('twiggy-chat-session', sessionId);
    }
    const retry = error.retryAfterSeconds ? ` Try again after ${error.retryAfterSeconds} seconds.` : '';
    notice(`${error.message}${retry}`, true);
    if (token) {
      $('#prompt').value = message;
      addBubble('I could not complete that request. Your message is ready to retry.');
    }
  } finally {
    thinking.remove();
    busy = false;
    $('#send').disabled = false;
    $('#prompt').disabled = false;
    $('#prompt').focus();
  }
}

async function refreshOrder() {
  if (!token || !lastOrderId) return;
  try {
    const order = await api(`/api/orders/${encodeURIComponent(lastOrderId)}`);
    $('#tracking').classList.remove('hidden');
    $('#trackingId').textContent = `Order ${order.id}`;
    $('#trackingStatus').textContent = order.status.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
    $('#trackingEta').textContent = `${order.eta_minutes} minute estimate`;
    $('#orderMessage').textContent = order.status === 'CANCELLED' ? 'Order cancelled.' : order.status === 'DELIVERED' ? 'Order delivered.' : '';
    $('#cancelOrder').classList.toggle('hidden', !['PLACED', 'ACCEPTED'].includes(order.status));
    if (['DELIVERED', 'CANCELLED'].includes(order.status)) clearInterval(trackingTimer);
  } catch (error) {
    if (error.status === 404) {
      lastOrderId = '';
      sessionStorage.removeItem('twiggy-last-order');
      $('#tracking').classList.add('hidden');
    } else notice(error.message, true);
  }
}

async function setTrackedOrder(id) {
  lastOrderId = id;
  sessionStorage.setItem('twiggy-last-order', id);
  await refreshOrder();
  clearInterval(trackingTimer);
  trackingTimer = setInterval(refreshOrder, 10000);
}

function openPreview(preview) {
  directConfirmation = preview;
  directSecondConfirmation = false;
  $('#previewError').textContent = '';
  $('#previewError').classList.add('hidden');
  $('#previewBody').innerHTML = preview.items.map((item) => `<div class="preview-line"><span>${escapeHtml(item.name)} × ${item.quantity}</span><strong>${money(item.line_total)}</strong></div>`).join('');
  $('#previewBody').insertAdjacentHTML('beforeend', `<div class="preview-line preview-total"><span>Total, about ${preview.eta_minutes} minutes</span><strong>${money(preview.total)}</strong></div>`);
  if (preview.requires_extra_confirmation) {
    const warning = document.createElement('p');
    warning.className = 'preview-warning';
    warning.textContent = 'This order exceeds ₹2,000. You will confirm twice before it is placed.';
    $('#previewBody').append(warning);
  }
  $('#confirm').textContent = 'Yes, place my order';
  $('#modal').showModal();
  $('#closeModal').focus();
}

$('#start').addEventListener('click', async () => {
  try {
    const email = $('#email').value.trim();
    const password = $('#password').value;
    if (!$('#email').checkValidity() || !email) throw new Error('Enter a valid email address.');
    if (password.length < 8) throw new Error('Use a password with at least 8 characters.');
    const details = profileForm();
    const account = await api('/api/auth/signup', { method: 'POST', body: JSON.stringify({ ...details, email, password }) });
    storeToken(account.token);
    showProfile(details);
    await loadCart();
    notice('Account created. Your food profile is ready.');
  } catch (error) { notice(error.message, true); }
});

$('#login').addEventListener('click', async () => {
  try {
    const email = $('#email').value.trim();
    const password = $('#password').value;
    if (!email || !password) throw new Error('Enter your email and password.');
    const account = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    storeToken(account.token);
    const saved = await api('/api/profile');
    showProfile(saved);
    await loadCart();
    notice('Welcome back.');
  } catch (error) { notice(error.message, true); }
});

$('#signOut').addEventListener('click', () => { clearSession(); notice('Signed out of this browser.'); });
$('#editProfile').addEventListener('click', () => {
  $('#profileFields').classList.remove('hidden');
  $('#editProfile').classList.add('hidden');
  $('#editActions').classList.remove('hidden');
  $('#city').focus();
});
$('#cancelEdit').addEventListener('click', () => {
  if (profile) setProfileFields(profile);
  $('#profileFields').classList.add('hidden');
  $('#editProfile').classList.remove('hidden');
  $('#editActions').classList.add('hidden');
});
$('#saveProfile').addEventListener('click', async () => {
  try {
    const updated = await api('/api/profile', { method: 'PUT', body: JSON.stringify(profileForm()) });
    showProfile(updated);
    resetConversation();
    invalidatePreview();
    await loadCart();
    notice('Preferences saved. Review your cart before ordering.');
  } catch (error) { notice(error.message, true); }
});

$('#chatForm').addEventListener('submit', (event) => { event.preventDefault(); sendChat($('#prompt').value.trim()); });
$('#suggestions').addEventListener('click', (event) => {
  const button = event.target.closest('[data-prompt]');
  if (button) sendChat(button.dataset.prompt);
});
$('#cartItems').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-quantity]');
  if (!button || button.disabled) return;
  button.disabled = true;
  try {
    const updated = await api(`/api/cart/items/${encodeURIComponent(button.dataset.id)}`, {
      method: 'PUT', body: JSON.stringify({ quantity: Number(button.dataset.quantity) }),
    });
    invalidatePreview();
    renderCart(updated);
    notice('');
  } catch (error) { notice(error.message, true); button.disabled = false; }
});
$('#preview').addEventListener('click', async () => {
  $('#preview').disabled = true;
  try {
    const preview = await api('/api/orders/preview', { method: 'POST', body: '{}' });
    openPreview(preview);
    notice('');
  } catch (error) { notice(error.message, true); }
  finally { $('#preview').disabled = !cart?.items.length; }
});
$('#closeModal').addEventListener('click', () => $('#modal').close());
$('#modal').addEventListener('click', (event) => { if (event.target === $('#modal')) $('#modal').close(); });
$('#modal').addEventListener('close', () => {
  directConfirmation = null;
  directSecondConfirmation = false;
  $('#confirm').textContent = 'Yes, place my order';
});
$('#confirm').addEventListener('click', async () => {
  if (!directConfirmation) return;
  if (directConfirmation.requires_extra_confirmation && !directSecondConfirmation) {
    $('#confirm').disabled = true;
    try {
      const approval = await api('/api/orders', {
        method: 'POST',
        body: JSON.stringify({ confirmation_id: directConfirmation.confirmation_id }),
      });
      if (approval.status !== 'APPROVAL_REQUIRED') throw new Error('Could not record the first approval.');
      directSecondConfirmation = true;
      $('#confirm').textContent = `Confirm order for ${money(directConfirmation.total)}`;
    } catch (error) {
      if (/confirmation is invalid|expired|no longer matches your cart/i.test(error.message)) {
        invalidatePreview();
        notice(error.message, true);
      } else showPreviewError(error.message);
    } finally { $('#confirm').disabled = false; }
    return;
  }
  $('#confirm').disabled = true;
  try {
    const order = await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ confirmation_id: directConfirmation.confirmation_id, extra_confirmed: directSecondConfirmation }),
    });
    invalidatePreview();
    $('#orderMessage').textContent = `Order ${order.order_id.slice(0, 8)} placed.`;
    await loadCart();
    await setTrackedOrder(order.order_id);
    addBubble(`Order ${order.order_id.slice(0, 8)} placed. Track its status on the right.`);
  } catch (error) {
    if (!token) return;
    if (!$('#modal').open || /confirmation is invalid|expired|no longer matches your cart/i.test(error.message)) {
      invalidatePreview();
      notice(error.message, true);
    } else {
      showPreviewError(error.message);
    }
  }
  finally { $('#confirm').disabled = false; }
});
$('#refreshOrder').addEventListener('click', refreshOrder);
$('#cancelOrder').addEventListener('click', async () => {
  if (!lastOrderId || !confirm('Cancel this order?')) return;
  try {
    await api(`/api/orders/${encodeURIComponent(lastOrderId)}/cancel`, { method: 'POST', body: '{}' });
    await refreshOrder();
    notice('Order cancelled.');
  } catch (error) { notice(error.message, true); }
});

if (token) {
  api('/api/profile').then(async (saved) => {
    showProfile(saved);
    await loadCart();
    if (lastOrderId) await setTrackedOrder(lastOrderId);
  }).catch((error) => notice(error.message, true));
} else {
  renderCart({ items: [], total: 0, eta_minutes: 0, budget_limit: 500 });
}
