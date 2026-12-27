/* Inicialização resiliente para o navegador desktop; nenhuma autorização local. */
(() => {
  'use strict';
  const storage = name => {
    const fallback = new Map();
    const native = () => { try { return window[name]; } catch { return null; } };
    return {
      getItem(key) {
        key = String(key);
        if (fallback.has(key)) return fallback.get(key);
        try { return native()?.getItem(key) ?? null; } catch { return null; }
      },
      setItem(key, value) {
        key = String(key); value = String(value);
        try { const s = native(); if (!s) throw new Error(); s.setItem(key, value); fallback.delete(key); }
        catch { fallback.set(key, value); }
      },
      removeItem(key) {
        key = String(key);
        try { const s = native(); if (!s) throw new Error(); s.removeItem(key); fallback.delete(key); }
        catch { fallback.set(key, null); }
      }
    };
  };
  window.HTNStorage = { local: storage('localStorage'), session: storage('sessionStorage') };
  let ready = false;
  let firstError = '';
  let initializingModule = '';
  const byId = id => document.getElementById(id);
  const assetUrl = name => new URL('assets/js/' + name, location.href);
  const coreAssets = new Set([
    assetUrl('startup-34.5.3.js').pathname,
    assetUrl('htn-desktop-34.5.3.bundle.js').pathname
  ]);
  // Cloudflare Insights, browser extensions, images and other external
  // resources are not startup dependencies.
  function localCoreAsset(src) {
    if (!src) return null;
    try {
      const u = new URL(src, location.href);
      return u.origin === new URL(location.href).origin && coreAssets.has(u.pathname) ? u : null;
    } catch { return null; }
  }
  function showFailure() {
    if (ready) return;
    byId('boot').hidden = true;
    byId('app').hidden = true;
    byId('login').hidden = false;
    const host = byId('login-error');
    host.replaceChildren();
    const message = document.createElement('p');
    message.textContent = 'Não foi possível iniciar a Intranet. Confira os arquivos da versão 34.5.3 e recarregue a página.';
    host.append(message);
    const detail = document.createElement('small');
    detail.textContent = firstError
      ? 'Componente: ' + firstError
      : 'A inicialização não terminou. Verifique se o arquivo principal foi carregado.';
    host.append(detail);
    const link = document.createElement('a');
    const retryUrl = new URL(location.href);
    retryUrl.searchParams.set('v', '34.5.3');
    retryUrl.searchParams.set('retry', String(Date.now()));
    link.href = retryUrl.href;
    link.textContent = 'Recarregar página';
    host.append(link);
  }
  const warning = setTimeout(showFailure, 10000);
  window.addEventListener('error', event => {
    if (ready) return;
    const src = event.target?.tagName === 'SCRIPT' ? event.target.src : event.filename;
    const asset = localCoreAsset(src);
    if (!asset) return;
    if (!firstError) firstError = initializingModule || asset.pathname.split('/').pop();
    showFailure();
  }, true);
  window.HTNStartup = {
    begin(name) { initializingModule = name; },
    end() { initializingModule = ''; },
    ready() {
      ready = true;
      clearTimeout(warning);
      byId('boot').hidden = true;
      document.querySelectorAll('[data-startup-control]').forEach(el => { el.disabled = false; });
      byId('login-error').replaceChildren();
    },
    fail(name) {
      if (!firstError) firstError = name || initializingModule || 'Inicialização';
      showFailure();
    },
    optionalFailure(name) { console.warn('[HTN] Recurso adicional indisponível:', name); }
  };
})();
