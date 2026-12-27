(() => {
  'use strict';

  if (!window.HTNAndroid || typeof window.HTNAndroid.request !== 'function') return;

  window.HTN_NATIVE = true;
  document.documentElement.classList.add('htn-native-app');

  const browserFetch = window.fetch.bind(window);
  const pending = new Map();
  let sequence = 0;

  function makeId() {
    sequence += 1;
    return `htn-${Date.now()}-${sequence}`;
  }

  function headersObject(inputHeaders) {
    const result = {};
    if (!inputHeaders) return result;
    try {
      const headers = new Headers(inputHeaders);
      headers.forEach((value, key) => { result[key] = value; });
    } catch (_) {
      if (typeof inputHeaders === 'object') {
        Object.entries(inputHeaders).forEach(([key, value]) => { result[key] = String(value); });
      }
    }
    return result;
  }

  function bodyToString(body) {
    if (body == null) return '';
    if (typeof body === 'string') return body;
    if (body instanceof URLSearchParams) return body.toString();
    if (body instanceof Blob || body instanceof ArrayBuffer || ArrayBuffer.isView(body) || body instanceof FormData) return null;
    return String(body);
  }

  window.__HTN_NATIVE_HTTP_RESOLVE = (id, payload) => {
    const task = pending.get(id);
    if (!task) return;
    pending.delete(id);
    clearTimeout(task.timer);
    if (task.abortCleanup) task.abortCleanup();

    if (!payload || payload.error) {
      const message = payload?.error || 'Falha de rede nativa';
      // O shell novo possui uma allowlist nativa mais restrita que o React Native antigo.
      // Se o host vier de Servicos do token e a camada nativa recusar, tentamos o fetch
      // do próprio WebView como compatibilidade (útil para hosts internos liberados por CORS).
      if (/host.+n.o permitido|host.+nao permitido/i.test(String(message)) && typeof task.fallback === 'function') {
        task.fallback().then(task.resolve, task.reject);
        return;
      }
      task.reject(new TypeError(message));
      return;
    }

    try {
      const rawStatus = Number(payload.status);
      const status = Number.isFinite(rawStatus) && rawStatus >= 200 && rawStatus <= 599 ? rawStatus : 200;
      // Fetch/Response forbids a body for null-body statuses. Even an empty string
      // throws "Response with null body status cannot have body" on Android WebView.
      const nullBodyStatus = status === 204 || status === 205 || status === 304;
      const response = new Response(nullBodyStatus ? null : (payload.body ?? ''), {
        status,
        statusText: payload.statusText || '',
        headers: payload.headers || {}
      });
      Object.defineProperty(response, 'url', { value: payload.url || task.url });
      task.resolve(response);
    } catch (error) {
      task.reject(error);
    }
  };

  window.fetch = function nativeAwareFetch(input, init = {}) {
    const sourceRequest = typeof Request !== 'undefined' && input instanceof Request ? input : null;
    const url = sourceRequest ? sourceRequest.url : String(input);

    // Arquivos locais continuam usando o WebView normalmente.
    if (!/^https?:\/\//i.test(url)) return browserFetch(input, init);

    const method = String(init.method || sourceRequest?.method || 'GET').toUpperCase();
    const headers = headersObject(init.headers || sourceRequest?.headers);
    const body = bodyToString(init.body);

    // Upload binário/multipart continua no fetch do WebView. As APIs do app atual usam JSON/texto.
    if (body === null) return browserFetch(input, init);

    return new Promise((resolve, reject) => {
      const id = makeId();
      const signal = init.signal || sourceRequest?.signal;

      if (signal?.aborted) {
        reject(new DOMException('The operation was aborted.', 'AbortError'));
        return;
      }

      const timer = setTimeout(() => {
        if (!pending.has(id)) return;
        pending.delete(id);
        reject(new DOMException('The operation timed out.', 'AbortError'));
      }, 45000);

      let abortCleanup = null;
      if (signal) {
        const onAbort = () => {
          if (!pending.has(id)) return;
          pending.delete(id);
          clearTimeout(timer);
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        };
        signal.addEventListener('abort', onAbort, { once: true });
        abortCleanup = () => signal.removeEventListener('abort', onAbort);
      }

      pending.set(id, { resolve, reject, timer, abortCleanup, url, fallback: () => browserFetch(input, init) });

      try {
        window.HTNAndroid.request(id, method, url, JSON.stringify(headers), body || '');
      } catch (error) {
        pending.delete(id);
        clearTimeout(timer);
        if (abortCleanup) abortCleanup();
        reject(error);
      }
    });
  };

  try {
    window.HTN_NATIVE_INFO = JSON.parse(window.HTNAndroid.appInfo());
  } catch (_) {
    window.HTN_NATIVE_INFO = { native: true, platform: 'android' };
  }
})();
