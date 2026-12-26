// SPDX-License-Identifier: GPL-3.0-only
const startsAt = () => new Date(2026, 11, 24);

// Civil dates, including all of January 8 in the owner's time zone.
export function letterSeason(now = new Date()) {
  const start = startsAt();
  const end = new Date(2027, 0, 9);
  return { active: now >= start && now < end, next: now < start ? start : now < end ? end : null };
}

// Local test gesture only in E6, before the real letter becomes available.
// Electron's physical key code works even when the keyboard layout isn't Latin.
export function isLetterPreviewShortcut(tag, input, now = new Date()) {
  return (
    tag === 'v1.5.0-experimental.6' &&
    input.type === 'keyDown' &&
    input.code === 'KeyY' &&
    input.control &&
    input.shift &&
    !input.alt &&
    !input.meta &&
    !input.isAutoRepeat &&
    !input.isComposing &&
    now < startsAt()
  );
}

// Keep the artwork and translations out of the startup path. Check on wake
// and at local midnight even if the same window stays open for weeks.
export function scheduleLetter({ onLayout, onActive, recipient, language, portrait }) {
  let timer,
    mail,
    loading,
    preview,
    disposed = false;
  const abort = new AbortController();
  const refresh = () => {
    if (disposed) return;
    clearTimeout(timer);
    const now = new Date();
    const { active, next } = letterSeason(now);
    if (active || !next) preview = undefined;
    if (mail && !preview && (!active || mail.preview)) {
      mail.dispose();
      mail = null;
      onLayout();
    }
    if (next) timer = setTimeout(refresh, Math.min(next - now, 3600000));
    if ((!active && !preview) || mail || loading) return;
    loading = import('./letter.mjs')
      .then(({ createLetter }) => {
        if (disposed || (!preview && !letterSeason().active)) return;
        mail = createLetter({
          onLayout,
          onActive,
          recipient: preview ?? recipient,
          language,
          portrait,
          preview: Boolean(preview),
        });
        onLayout();
      })
      .catch(() => {
        // An unavailable optional decoration must not interrupt desktop startup.
        if (disposed) return;
        clearTimeout(timer);
        timer = setTimeout(refresh, 60000);
      })
      .finally(() => {
        loading = null;
      });
  };
  window.addEventListener('focus', refresh, { signal: abort.signal });
  document.addEventListener('visibilitychange', refresh, { signal: abort.signal });
  refresh();
  return {
    get expanded() {
      return !!mail?.expanded;
    },
    preview(name) {
      if (disposed || new Date() >= startsAt()) return;
      preview = () => name;
      mail?.dispose();
      mail = null;
      refresh();
    },
    layout(visible, bounds) {
      return mail?.layout(visible, bounds);
    },
    dispose() {
      disposed = true;
      abort.abort();
      clearTimeout(timer);
      mail?.dispose();
    },
  };
}
