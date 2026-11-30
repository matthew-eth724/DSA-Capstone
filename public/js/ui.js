// Small DOM helpers.
//
// Two rules run through everything here:
//   1. Data goes in with textContent, never innerHTML. An event title is user
//      input; innerHTML would make it executable.
//   2. Prices are whole minor units. Formatting happens in exactly one place.

// el('p', { class: 'note' }, 'Hello', el('a', { href: '/x' }, 'link'))
// props: class, id, type, value, disabled, hidden, onclick, etc.
// Children may be nodes or strings. Strings become text nodes, never markup.
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);

  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;

    if (key === 'class' || key === 'className') {
      node.className = value;
    } else if (key === 'text') {
      node.textContent = value;
    } else if (key === 'dataset') {
      for (const [dataKey, dataValue] of Object.entries(value)) {
        node.dataset[dataKey] = dataValue;
      }
    } else if (key === 'style' && typeof value === 'object') {
      Object.assign(node.style, value);
    } else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key in node) {
      node[key] = value;
    } else {
      node.setAttribute(key, value);
    }
  }

  appendChildren(node, children);
  return node;
}

export function appendChildren(node, children) {
  for (const child of children.flat(Infinity)) {
    if (child === undefined || child === null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function clear(node) {
  node.replaceChildren();
  return node;
}

// 250000 -> "₦2,500". Whole units only: no decimals, because the money is whole.
// The kobo part is kept when it is non-zero, so 250050 does not quietly lose 50.
export function formatMoney(amountCents) {
  if (!Number.isInteger(amountCents)) {
    throw new TypeError(`formatMoney needs whole cents, got ${amountCents}`);
  }
  const sign = amountCents < 0 ? '-' : '';
  const absolute = Math.abs(amountCents);
  const major = Math.floor(absolute / 100);
  const minor = absolute % 100;
  const majorText = major.toLocaleString('en-NG');
  return minor === 0
    ? `${sign}₦${majorText}`
    : `${sign}₦${majorText}.${String(minor).padStart(2, '0')}`;
}

// "2026-12-05T17:00:00.000Z" -> "Sat 5 Dec 2026, 17:00"
export function formatDateTime(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return 'Date to be confirmed';
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

// Counts down a hold. Returns { stop, element } so a page can clean up.
// The remaining time is recomputed from the deadline each tick, so a paused tab
// that misses ticks still shows the right number rather than drifting.
export function startCountdown(deadlineMs, { onExpire, now = () => Date.now() } = {}) {
  const element = el('span', { class: 'countdown', role: 'timer', 'aria-live': 'polite' });

  function render() {
    const remaining = Math.max(0, deadlineMs - now());
    const totalSeconds = Math.ceil(remaining / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    element.textContent = `${minutes}:${String(seconds).padStart(2, '0')}`;
    element.classList.toggle('countdown--urgent', remaining <= 60_000);
    if (remaining <= 0) {
      element.textContent = 'Expired';
      onExpire?.();
      return false;
    }
    return true;
  }

  render();
  const timer = setInterval(() => {
    if (!render()) clearInterval(timer);
  }, 1000);

  return { element, stop: () => clearInterval(timer) };
}
