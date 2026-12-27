/* Desktop-only view preferences. No changes to authentication or service requests. */
(() => {
  'use strict';
  const localStorage = window.HTNStorage.local;
  const app = document.getElementById('app');
  const toggle = document.getElementById('desktop-menu-toggle');
  const search = document.getElementById('menu-search');
  if (!app || !toggle) return;
  const media = matchMedia('(min-width: 900px)');
  const key = 'htn.desktop.sidebar.collapsed';
  let collapsed = false;
  try { collapsed = localStorage.getItem(key) === '1'; } catch {}
  function sync() {
    const active = media.matches && collapsed;
    app.classList.toggle('desktop-collapsed', active);
    toggle.setAttribute('aria-expanded', String(!active));
    toggle.setAttribute('aria-label', active ? 'Expandir menu' : 'Recolher menu');
    toggle.title = active ? 'Expandir menu' : 'Recolher menu';
    if (active && search?.value) {
      search.value = '';
      search.dispatchEvent(new Event('input', {bubbles: true}));
    }
  }
  toggle.addEventListener('click', () => {
    if (!media.matches) return;
    collapsed = !collapsed;
    try { localStorage.setItem(key, collapsed ? '1' : '0'); } catch {}
    sync();
  });
  media.addEventListener('change', sync);
  sync();
})();
