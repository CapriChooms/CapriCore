// SPDX-License-Identifier: GPL-3.0-only
import { hideForDay, messages } from './messages.mjs';
import { letterSeason } from './season.mjs';

const openedKey = 'capri.new-year.2027.opened';
const hiddenKey = 'capri.new-year.2027.hiddenUntil';
const day = 24 * 60 * 60 * 1000;
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));

function stored(key, value) {
  try {
    if (value === undefined) return window.localStorage.getItem(key);
    window.localStorage.setItem(key, String(value));
  } catch {
    // The in-memory state still works when storage is disabled.
  }
}

export function recipientLabel(name, fallback) {
  if (typeof name !== 'string') return fallback;
  const text = name.replace(/[\p{Cc}\p{Bidi_Control}]/gu, '').trim();
  return text && text.length <= 96 && !/[\\/@]/.test(text) ? text : fallback;
}

function element(parent, tag, cls, text) {
  const node = document.createElement(tag);
  node.className = 'ny-' + cls;
  if (text) node.textContent = text;
  if (tag === 'button') node.type = 'button';
  parent.append(node);
  return node;
}

function place(element, x, y, width, height) {
  for (const [key, num] of Object.entries({ left: x, top: y, width, height })) {
    const value = num + 'px';
    if (element.style[key] !== value) element.style[key] = value;
  }
}

// A fixed dock keeps its native hit region still while its contents shimmer.
export function dockBounds(rect) {
  const w = Math.round(clamp(Math.min(rect.width * 0.17, rect.height * 0.38), 42, 76));
  const h = Math.round(w * 0.84);
  const x = Math.round(rect.left + 10);
  const y = Math.round(rect.bottom - h - clamp(rect.height - h - 16, 8, 25));
  return { x, y, width: w, height: h };
}

export function createLetter({
  portrait,
  language,
  recipient,
  onLayout,
  onActive,
  preview = false,
}) {
  const dock = element(document.body, 'div', 'dock');
  const dialog = element(document.body, 'dialog', 'dialog');
  for (const node of [dock, dialog]) node.dataset.untranslated = '';
  dock.hidden = true;
  dialog.dir = 'ltr';
  const mini = element(dock, 'button', 'mini');
  const dismiss = element(dock, 'button', 'dismiss', '×');
  const scene = element(dialog, 'div', 'scene');
  const close = element(dialog, 'button', 'fold', '×');
  const post = element(scene, 'div', 'post');
  const lid = element(post, 'div', 'lid');
  lid.ariaHidden = 'true';
  element(lid, 'div', 'outside');
  element(lid, 'div', 'lining');
  element(post, 'div', 'insert');
  element(post, 'div', 'front');
  element(post, 'div', 'track');
  const seal = element(post, 'button', 'wax');
  const hint = element(scene, 'div', 'hint');
  element(hint, 'span', 'mouse');
  const prompt = element(hint, 'span', 'prompt');
  element(hint, 'span', 'arrow', '→').ariaHidden = 'true';
  const sheet = element(dialog, 'article', 'sheet');
  sheet.tabIndex = 0;
  const text = element(sheet, 'div', 'text');
  element(text, 'div', 'year', '✦   2027   ✦');
  const title = element(text, 'h2', 'title');
  element(text, 'div', 'ornament', '✦').ariaHidden = 'true';
  const fromLine = element(text, 'div', 'byline');
  const toLine = element(text, 'div', 'byline');
  const to = element(toLine, 'span', 'to');
  const name = element(toLine, 'bdi', 'name');
  const body = element(text, 'div', 'prose');
  element(text, 'div', 'signature', 'Overyx');
  const role = element(text, 'div', 'role');
  element(sheet, 'div', 'landscape');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const events = new AbortController();
  const options = { signal: events.signal };
  // A rehearsal never reads or writes the real envelope's flags.
  let opened = !preview && stored(openedKey) === '1';
  let hiddenUntil = preview ? 0 : Number(stored(hiddenKey));
  if (!Number.isSafeInteger(hiddenUntil) || hiddenUntil <= Date.now()) hiddenUntil = 0;
  const available = () => preview || letterSeason().active;
  let locale, copy, username, gesture, timer, returnTimer;
  let moving = false;
  function localize() {
    const lang = language() || 'en';
    if (locale !== lang) {
      locale = lang;
      copy = messages[lang] ?? messages.en;
      dialog.lang = sheet.lang = dock.lang = lang;
      sheet.dir = hint.dir = ['ar', 'fa', 'he', 'ur'].includes(lang) ? 'rtl' : 'ltr';
      title.textContent = copy.title;
      prompt.textContent = seal.ariaLabel = copy.pull;
      fromLine.textContent = copy.from + ' — Overyx';
      to.textContent = copy.to + ' — ';
      role.textContent = copy.role;
      body.replaceChildren();
      for (const paragraph of copy.paragraphs) element(body, 'p', 'paragraph', paragraph);
      close.ariaLabel = close.title = copy.fold;
      dismiss.ariaLabel = dismiss.title = preview ? copy.hide : (hideForDay[lang] ?? hideForDay.en);
      dialog.ariaLabel = mini.ariaLabel = mini.title = copy.title + ' · Overyx';
      sheet.ariaLabel = copy.title;
    }
    name.textContent = recipientLabel(username, copy.reader);
    dock.dataset.opened = String(opened);
  }
  function sparks(parent) {
    if (motion.matches) return;
    for (let i = 0; i < 16; i++) {
      const star = element(parent, 'i', 'spark', '✦');
      star.ariaHidden = 'true';
      const a = (i * Math.PI) / 8,
        r = 34 + ((i * 37) % 85);
      const anim = star.animate(
        [
          { transform: 'scale(0)', opacity: 0 },
          { opacity: 1, offset: 0.21 },
          {
            transform:
              'translate(' + Math.cos(a) * r + 'px,' + (Math.sin(a) * r - 12) + 'px) scale(.4)',
            opacity: 0,
          },
        ],
        { duration: 500 + (i % 5) * 95, easing: 'ease-out' },
      );
      anim.onfinish = anim.oncancel = () => star.remove();
    }
  }
  function clearGesture() {
    if (!gesture) return;
    const { button, id } = gesture;
    gesture = null;
    if (button.hasPointerCapture(id)) button.releasePointerCapture(id);
    button.removeAttribute('data-held');
    button.style.removeProperty('transform');
    post.style.removeProperty('--pull');
    if (button === mini) onLayout();
  }
  function fold() {
    clearGesture();
    clearTimeout(timer);
    if (!dialog.open) return;
    dialog.close();
    onActive?.(false);
    dialog.removeAttribute('data-phase');
    moving = false;
    dock.hidden = Boolean(hiddenUntil);
    onLayout();
  }
  function refreshDismissal() {
    if (preview || !hiddenUntil) return;
    clearTimeout(returnTimer);
    const remaining = hiddenUntil - Date.now();
    if (remaining > 0) {
      returnTimer = setTimeout(refreshDismissal, Math.min(remaining, day));
      return;
    }
    hiddenUntil = 0;
    if (available()) onLayout();
  }
  function dismissDock() {
    hiddenUntil = Date.now() + day;
    if (!preview) stored(hiddenKey, hiddenUntil);
    refreshDismissal();
    dock.hidden = true;
    onLayout();
  }
  function read() {
    moving = false;
    dialog.dataset.phase = 'read';
    sheet.scrollTop = 0;
    sheet.focus({ preventScroll: true });
  }
  function address() {
    if (username !== undefined) return;
    Promise.resolve()
      .then(recipient)
      .then((value) => {
        if (!events.signal.aborted) {
          username = value;
          localize();
        }
      })
      .catch(() => {});
  }
  function openSeal() {
    if (opened || moving || !dialog.open || !available()) return;
    opened = true;
    if (!preview) stored(openedKey, '1');
    localize();
    address();
    moving = true;
    dialog.dataset.phase = 'opening';
    close.focus({ preventScroll: true });
    sparks(post);
    timer = setTimeout(read, motion.matches ? 0 : 1510);
  }
  function expand() {
    if (dialog.open || hiddenUntil || !available()) return;
    const start = mini.getBoundingClientRect();
    dialog.dataset.phase = opened ? 'read' : 'sealed';
    dialog.showModal();
    onActive?.(true);
    dock.hidden = true;
    const target = opened ? sheet : post;
    const end = target.getBoundingClientRect();
    if (!motion.matches) {
      const dx = start.left + start.width / 2 - end.left - end.width / 2;
      const dy = start.top + start.height / 2 - end.top - end.height / 2;
      target.animate(
        [
          {
            transform:
              'translate(' +
              dx +
              'px,' +
              dy +
              'px) scale(' +
              start.width / end.width +
              ') rotate(-7deg)',
            opacity: 0.45,
          },
          { transform: 'none', opacity: 1 },
        ],
        { duration: opened ? 320 : 500, easing: 'cubic-bezier(.18,.75,.22,1)' },
      );
    }
    if (opened) {
      address();
      read();
    } else seal.focus({ preventScroll: true });
    onLayout();
  }
  function drag(event) {
    if (!gesture || event.pointerId !== gesture.id) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    gesture.dx = dx;
    if (Math.hypot(dx, dy) > 6) gesture.moved = true;
    if (gesture.button === mini) {
      mini.style.transform =
        'translateX(' + dx + 'px) rotate(' + clamp(dx * 0.14, -22, 22) + 'deg)';
    } else {
      gesture.progress = clamp(dx / (gesture.width * 0.36), 0, 1);
      post.style.setProperty('--pull', gesture.progress);
    }
  }
  for (const button of [mini, seal]) {
    button.addEventListener('pointerdown', (event) => {
      if (gesture || event.button !== 0 || !event.isPrimary || moving) return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      button.setAttribute('data-held', '');
      // Freeze the visible distance at pickup, even during the zoom from the dock.
      const target = button === mini ? mini : post;
      gesture = {
        button,
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        width: Math.max(1, target.getBoundingClientRect().width),
        moved: false,
      };
      if (button === mini) onLayout();
    });
    button.addEventListener('pointermove', drag);
    button.addEventListener('pointerup', (event) => {
      if (!gesture || gesture.id !== event.pointerId) return;
      drag(event);
      const { progress, dx, moved, width } = gesture;
      clearGesture();
      if (button === mini) {
        if (Math.abs(dx) >= width * 0.64) dismissDock();
        else if (!moved) expand();
      } else if (progress >= 0.76) openSeal();
    });
    for (const type of ['pointercancel', 'lostpointercapture'])
      button.addEventListener(type, clearGesture);
    // Pointer gestures complete on release. Keep native keyboard/AT clicks.
    button.addEventListener('click', (event) => {
      if (event.detail === 0) button === mini ? expand() : openSeal();
    });
  }
  window.addEventListener('blur', clearGesture, options);
  window.addEventListener('focus', refreshDismissal, options);
  document.addEventListener('visibilitychange', refreshDismissal, options);
  refreshDismissal();
  dismiss.addEventListener('click', dismissDock);
  close.addEventListener('click', fold);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    fold();
  });
  dialog.addEventListener('keydown', (event) => event.stopPropagation());
  return {
    preview,
    get expanded() {
      return dialog.open;
    },
    layout(visible, bounds) {
      if (!visible || hiddenUntil || bounds.width <= 0 || bounds.height <= 0) {
        if (dialog.open) fold();
        clearGesture();
        dock.hidden = true;
        return;
      }
      if (!copy || locale !== language()) localize();
      const rect = portrait.getBoundingClientRect();
      if (!rect.width || !rect.height) {
        if (dialog.open) fold();
        dock.hidden = true;
        return;
      }
      const region = dockBounds(rect);
      place(dock, region.x, region.y, region.width, region.height);
      place(dialog, bounds.x, bounds.y, bounds.width, bounds.height);
      if (dialog.open) return bounds;
      dock.hidden = false;
      return gesture?.button === mini ? bounds : region;
    },
    dispose() {
      events.abort();
      clearTimeout(returnTimer);
      fold();
      dock.remove();
      dialog.remove();
    },
  };
}
