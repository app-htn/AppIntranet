/* Browser → same-origin PHP → approved HTN service. Never overrides global fetch. */
(() => {
  'use strict';
  const endpoint = document.querySelector('meta[name="htn-gateway"]')?.content;
  const csrf = document.querySelector('meta[name="htn-csrf"]')?.content || '';
  if (!endpoint || !csrf) return;
  const gateway = new URL(endpoint, location.href);
  if (gateway.origin !== location.origin) return;
  let panelOrigins = {};
  try { panelOrigins = JSON.parse(document.querySelector('meta[name="htn-panels"]')?.content || '{}'); } catch {}
  const send = (message, signal, keepalive = false) => location.protocol !== 'https:'
    ? Promise.reject(new TypeError('Abra a Intranet por HTTPS.'))
    : fetch(gateway.href, {
    method:'POST', credentials:'same-origin', cache:'no-store', signal, keepalive,
    headers:{'Content-Type':'application/json','X-HTN-CSRF':csrf},
    body:JSON.stringify(message)
  });
  window.HTNGateway = {
    request(url, options = {}, timeout = 20000) {
      const headers = Object.fromEntries(new Headers(options.headers || {}).entries());
      const body = options.body ?? null;
      if (body !== null && typeof body !== 'string') return Promise.reject(new TypeError('Formato de envio não suportado pelo PHP.'));
      return send({url, method: options.method || 'GET', headers, body, timeout: Math.max(1,Math.ceil(timeout/1000))}, options.signal);
    },
    logout(token) { return send({action:'logout',token},undefined,true).catch(()=>{}); },
    panel(url) {
      const u = new URL(url);
      if (u.protocol === 'https:') return u.origin === location.origin ? null : u.href;
      const mapped = panelOrigins[u.origin];
      if (!mapped) return null;
      try {
        const secure = new URL(mapped);
        if (secure.origin === location.origin || secure.protocol !== 'https:' || secure.username || secure.password || secure.pathname !== '/' || secure.search || secure.hash) return null;
        return secure.origin + u.pathname + u.search + u.hash;
      } catch { return null; }
    }
  };
})();
