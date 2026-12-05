// #459: one colour-theme preference for every page. Loaded in <head>, without defer, so the choice
// is on <html> before the first paint and a dark visitor never sees a flash of light.
// System (nothing stored, no data-theme: the stylesheet follows prefers-color-scheme) → Light → Dark.
(() => {
  // #468: Remove the old admin credential on the first visit to any page after upgrading.
  try { localStorage.removeItem('opentutor-admin-password'); } catch { /* storage blocked */ }
  const KEY = 'theme', root = document.documentElement, ORDER = ['system', 'light', 'dark'];
  const LABEL = { system: 'Theme: System', light: 'Theme: Light', dark: 'Theme: Dark' };
  // #545: a symbol on the button; the label stays its accessible name and tooltip.
  const ICON = { system: '◐', light: '☀', dark: '☾' };
  const read = () => {
    try {
      // opentutor-theme is the admin page's old key (#323).
      const saved = localStorage.getItem(KEY) ?? localStorage.getItem('opentutor-theme');
      return saved === 'light' || saved === 'dark' ? saved : 'system';
    } catch { return 'system'; } // blocked storage: follow the device
  };
  const show = (mode) => {
    if (mode === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', mode);
    const button = document.querySelector('#theme-toggle');
    if (button) {
      button.textContent = ICON[mode];
      button.setAttribute('aria-label', LABEL[mode]);
      button.setAttribute('title', `${LABEL[mode]}. Click for ${LABEL[ORDER[(ORDER.indexOf(mode) + 1) % ORDER.length]].slice(7)}.`);
    }
  };
  let mode = read();
  show(mode);
  const bind = () => {
    const button = document.querySelector('#theme-toggle');
    if (!button) return;
    show(mode);
    button.addEventListener('click', () => {
      mode = ORDER[(ORDER.indexOf(mode) + 1) % ORDER.length];
      show(mode);
      try {
        if (mode === 'system') { localStorage.removeItem(KEY); localStorage.removeItem('opentutor-theme'); }
        else localStorage.setItem(KEY, mode);
      } catch { /* the choice lasts this page */ }
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
  // Another tab changed it.
  window.addEventListener?.('storage', (event) => {
    if (event.key === KEY || event.key === null) { mode = read(); show(mode); }
  });
})();
