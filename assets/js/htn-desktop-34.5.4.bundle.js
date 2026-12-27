/* HTN Intranet Desktop PHP 34.5.4 — bundle local. */
(function(){
'use strict';
if(!window.HTNStartup)return;
window.HTNStartup.begin('gateway.js');
try {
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

;
} catch(error) {
window.HTNStartup.fail('gateway.js');
console.error('[HTN] Falha no componente:', 'gateway.js',error?.name||'Error');
return;
} finally {window.HTNStartup.end();}
window.HTNStartup.begin('native-http.js');
try {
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

;
} catch(error) {
window.HTNStartup.optionalFailure('native-http.js');
} finally {window.HTNStartup.end();}
window.HTNStartup.begin('config.js');
try {
/*
 * HTN Intranet Web 27.0
 * Configuração alinhada ao APK HTN Intranet antigo.
 */
window.HTN_CONFIG = Object.freeze({
  APP_NAME: 'HTN Intranet',
  APP_VERSION: '34.5.4',
  APK_VERSION: '34.5',
  ENVIRONMENT_DEFAULT: 'production',

  // O APK antigo trabalha com ambiente de serviço. Em produção normalmente é P;
  // em homologação, H. O cliente também respeita AMBIENTE vindo no token.
  SERVICE_ENVIRONMENTS: {
    production: 'P',
    homologation: 'H'
  },

  LOGIN: {
    production: {
      primary: 'http://apps2.htn.com.br:9500',
      failover: 'http://apps.htn.com.br:9500'
    },
    homologation: {
      primary: 'http://homolog.htn.com.br:8991',
      failover: ''
    },
    path: '/auth'
  },

  // Deixe vazio para usar HTN_API encontrado em Servicos/servicos no token.
  API_BASE_OVERRIDE: '',

  // Aplicações web externas adicionais (mantido por compatibilidade com a tela inicial).
  WEB_APPS: [],

  // WebViews/dashboards encontrados no bundle Hermes do APK antigo.
  // Eles agora abrem dentro do app novo, preservando a experiência de WebView.
  LEGACY_WEBVIEWS: [
    {
      id: 'painel-usuario-1',
      title: 'HTN CARD',
      subtitle: 'Dashboard original por código do usuário',
      icon: 'bi-person-lines-fill',
      url: 'http://dashboard.htn.com.br:3000/public/question/3385e716-2ff1-4d60-88fc-f696fbcf6795?cod_usuario={userId}',
      permissionAliases: ['TFRINDCARTAO','IndCartao','DASHBOARD_M','Dashboard']
    },
    {
      id: 'painel-diario-1',
      title: 'Painel Diário',
      subtitle: 'Dashboard legado filtrado pela data atual',
      icon: 'bi-calendar2-week',
      url: 'http://dashboard.htn.com.br:3000/public/dashboard/c729519e-bde0-47c7-b0c0-191ee820caa6?data_atual={today}',
      permissionAliases: ['TFRINDODONTOADESAO','IndOdontoAdesao','NDASH','NDASH_SP']
    },
    {
      id: 'painel-diario-2',
      title: 'HTN CARD • Ativação',
      subtitle: 'Consulta original filtrada pela data atual',
      icon: 'bi-activity',
      url: 'http://dashboard.htn.com.br:3000/public/question/b335f2bd-16b1-41cc-b9a2-e61b3c14ec7c?data_atual={today}',
      permissionAliases: ['TFRINDCARTAOATIVACAO','IndCartaoAtivacao','MDASH','MDASH_SP']
    },
    {
      id: 'painel-usuario-2',
      title: 'Painel do Usuário • Indicadores',
      subtitle: 'Consulta legada por código do usuário',
      icon: 'bi-speedometer2',
      url: 'http://dashboard.htn.com.br:3000/public/question/ae318798-fb76-4d76-8233-c27434ea31c9?cod_usuario={userId}',
      permissionAliases: ['TFRTOPVENDAS','IndTopVendas','TFRTOPVENDEDORES','IndTopVendedores']
    },
    {
      id: 'dashboard-interno',
      title: 'Dashboard Interno',
      subtitle: 'Painel da rede interna HTN',
      icon: 'bi-building',
      url: 'http://10.99.10.83:3000/public/dashboard/dd97d290-59a9-4607-b288-3950f2307129',
      permissionAliases: ['Dashboard','DASHBOARD_M']
    },
    {
      id: 'dashboard-legado-1',
      title: 'Dashboard Legado',
      subtitle: 'Painel público do HTN Intranet antigo',
      icon: 'bi-window-stack',
      url: 'http://dashboard.htn.com.br:3000/public/dashboard/593f6454-76ec-44e4-810a-4a63901fff17',
      permissionAliases: ['NDASH','MDASH','Dashboard']
    },
    {
      id: 'dashboard-periodo',
      title: 'Dashboard por Período',
      subtitle: 'Painel legado com data inicial',
      icon: 'bi-graph-up-arrow',
      url: 'http://dashboard.htn.com.br:3000/public/dashboard/8c5f0cc3-5131-4c84-bd89-50de64cd97cc?dt_inicial={monthStart}',
      permissionAliases: ['TFRVENDASCOMPARATIVO','TFRVENDASXMETAS','IndVendasMeta','Comparativo de Vendas']
    }
  ],

  // Mantido para compatibilidade com partes antigas do front novo.
  METABASE: [
    'http://dashboard.htn.com.br:3000/public/question/3385e716-2ff1-4d60-88fc-f696fbcf6795?cod_usuario=',
    'http://dashboard.htn.com.br:3000/public/dashboard/c729519e-bde0-47c7-b0c0-191ee820caa6?data_atual=',
    'http://dashboard.htn.com.br:3000/public/question/b335f2bd-16b1-41cc-b9a2-e61b3c14ec7c?data_atual=',
    'http://dashboard.htn.com.br:3000/public/question/ae318798-fb76-4d76-8233-c27434ea31c9?cod_usuario=',
    'http://10.99.10.83:3000/public/dashboard/dd97d290-59a9-4607-b288-3950f2307129',
    'http://dashboard.htn.com.br:3000/public/dashboard/593f6454-76ec-44e4-810a-4a63901fff17',
    'http://dashboard.htn.com.br:3000/public/dashboard/8c5f0cc3-5131-4c84-bd89-50de64cd97cc?dt_inicial='
  ],

  STORAGE_KEYS: {
    session: 'htn_web_session_v1',
    environment: 'htn_web_environment',
    theme: 'htn_web_theme',
    filial: 'htn_web_filial',
    apiOverride: 'htn_web_api_override',
    favorites: 'htn_web_favorites',
    access: 'htn_web_access_v1',
    accessLogs: 'htn_web_access_logs_v1'
  }
});

;
} catch(error) {
window.HTNStartup.fail('config.js');
console.error('[HTN] Falha no componente:', 'config.js',error?.name||'Error');
return;
} finally {window.HTNStartup.end();}
window.HTNStartup.begin('api.js');
try {
(() => {
  'use strict';

  const CONFIG = window.HTN_CONFIG;
  const localStorage = window.HTNStorage.local;
  const sessionStorage = window.HTNStorage.session;

  class HTNApiError extends Error {
    constructor(message, options = {}) {
      super(message);
      this.name = 'HTNApiError';
      Object.assign(this, options);
    }
  }

  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

  // Emite telemetria local das chamadas sem incluir corpo, senha, token ou cabeçalhos.
  // A tela Configurações > Logs das APIs consome estes eventos no próprio aparelho.
  function emitApiTrace(detail = {}) {
    try {
      window.dispatchEvent(new CustomEvent('htn:api-trace', { detail: {
        createdAt: new Date().toISOString(),
        application: 'HTN Intranet',
        ...detail
      }}));
    } catch (_) {}
  }

  function safeJsonParse(text) {
    try { return JSON.parse(text); } catch { return null; }
  }

  function decodeJwt(token) {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length < 2) return null;
    try {
      const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64.padEnd(base64.length + (4 - base64.length % 4) % 4, '=');
      const decoded = decodeURIComponent(
        atob(padded)
          .split('')
          .map(c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'))
          .join('')
      );
      return JSON.parse(decoded);
    } catch {
      return null;
    }
  }

  function looksLikeToken(value) {
    return typeof value === 'string' && value.length > 24 && (
      value.split('.').length === 3 || /^Bearer\s+/i.test(value)
    );
  }

  function normalizeToken(value) {
    if (typeof value !== 'string') return '';
    return value.replace(/^Bearer\s+/i, '').trim();
  }

  function findTokenDeep(value, depth = 0) {
    if (depth > 5 || value == null) return '';
    if (looksLikeToken(value)) return normalizeToken(value);
    if (Array.isArray(value)) {
      for (const item of value) {
        const found = findTokenDeep(item, depth + 1);
        if (found) return found;
      }
      return '';
    }
    if (typeof value !== 'object') return '';

    const preferred = [
      'token', 'access_token', 'accessToken', 'jwt', 'JWT', 'BearerToken',
      'bearerToken', 'authorization', 'Authorization'
    ];
    for (const key of preferred) {
      if (Object.prototype.hasOwnProperty.call(value, key)) {
        const found = findTokenDeep(value[key], depth + 1);
        if (found) return found;
      }
    }
    for (const item of Object.values(value)) {
      const found = findTokenDeep(item, depth + 1);
      if (found) return found;
    }
    return '';
  }

  function normalizeBaseUrl(url) {
    if (!url || typeof url !== 'string') return '';
    let value = url.trim().replace(/^['"]|['"]$/g, '');
    if (!/^https?:\/\//i.test(value)) return '';
    return value.replace(/\/+$/, '');
  }

  function findApiBaseDeep(value, depth = 0) {
    if (depth > 5 || value == null) return '';
    if (typeof value === 'string') return normalizeBaseUrl(value);
    if (Array.isArray(value)) {
      for (const item of value) {
        const found = findApiBaseDeep(item, depth + 1);
        if (found) return found;
      }
      return '';
    }
    if (typeof value !== 'object') return '';

    const preferred = [
      'HTN_API', 'htn_api', 'API', 'api', 'api_url', 'url_api', 'URL_API',
      'baseURL', 'baseUrl', 'base_url', 'url', 'URL'
    ];
    for (const key of preferred) {
      if (Object.prototype.hasOwnProperty.call(value, key)) {
        const direct = normalizeBaseUrl(value[key]);
        if (direct) return direct;
        const nested = findApiBaseDeep(value[key], depth + 1);
        if (nested) return nested;
      }
    }
    return '';
  }

  // O APK antigo possui as chaves Servicos, Servico, URL e AMBIENTE e
  // explicitamente trata erro de JSON.parse de Servicos. Na prática o campo
  // pode chegar como JSON serializado, array de serviços ou objeto agrupado.
  function parseMaybeJson(value, depth = 0) {
    if (depth > 3 || value == null) return value;
    if (typeof value !== 'string') return value;
    const text = value.trim();
    if (!text) return value;
    if (!/^[\[{]/.test(text)) return value;
    const parsed = safeJsonParse(text);
    if (parsed == null) return value;
    return typeof parsed === 'string' ? parseMaybeJson(parsed, depth + 1) : parsed;
  }

  function normalizeServicesCandidate(value) {
    let parsed = parseMaybeJson(value);
    if (parsed && typeof parsed === 'object') {
      // Alguns retornos encapsulam novamente em Servicos/servicos.
      const nested = parsed.Servicos ?? parsed.servicos;
      if (nested !== undefined && nested !== parsed) {
        const normalizedNested = normalizeServicesCandidate(nested);
        if (normalizedNested) return normalizedNested;
      }
      return parsed;
    }
    return null;
  }

  function findServices(payload = {}, response = {}) {
    const candidates = [
      payload?.Servicos, payload?.servicos,
      response?.Servicos, response?.servicos,
      response?.data?.Servicos, response?.data?.servicos,
      response?.payload?.Servicos, response?.payload?.servicos
    ];
    for (const candidate of candidates) {
      const normalized = normalizeServicesCandidate(candidate);
      if (normalized) return normalized;
    }
    return {};
  }

  function normalizeEnvironmentCode(value) {
    const env = String(value || '').trim().toUpperCase();
    if (!env) return '';
    if (['P','PRD','PROD','PRODUCAO','PRODUÇÃO','PRODUCTION'].includes(env)) return 'P';
    if (['H','HML','HOMOLOG','HOMOLOGACAO','HOMOLOGAÇÃO','HOMOLOGATION'].includes(env)) return 'H';
    return env;
  }

  function readEnvironment(payload = {}, response = {}, selectedEnvironment = '') {
    const raw = pick(payload, ['AMBIENTE','ambiente','environment','Environment'], '') ||
      pick(response, ['AMBIENTE','ambiente','environment','Environment'], '') ||
      pick(response?.data, ['AMBIENTE','ambiente','environment','Environment'], '');
    const value = normalizeEnvironmentCode(raw);
    if (value) return value;
    return normalizeEnvironmentCode(CONFIG.SERVICE_ENVIRONMENTS?.[selectedEnvironment] ||
      (selectedEnvironment === 'homologation' ? 'H' : 'P'));
  }

  function serviceRowUrl(row, name, environment = '') {
    if (!row || typeof row !== 'object') return '';
    const serviceName = String(pick(row, ['Servico','servico','SERVICO','service','Service','nome','Nome'], '')).trim();
    const rowEnv = normalizeEnvironmentCode(pick(row, ['AMBIENTE','ambiente','Environment','environment','env'], ''));
    if (!serviceName || serviceName.toUpperCase() !== String(name).toUpperCase()) return '';
    if (environment && rowEnv && rowEnv !== normalizeEnvironmentCode(environment)) return '';
    return normalizeBaseUrl(pick(row, ['URL','Url','url','URI','uri','Endereco','endereco','host'], ''));
  }

  function getServiceUrl(services, name, environment = '') {
    services = normalizeServicesCandidate(services) || services;
    if (!services || typeof services !== 'object') return '';

    // Formato do APK antigo: [{ Servico, URL, AMBIENTE }, ...].
    if (Array.isArray(services)) {
      const exact = services.find(row => serviceRowUrl(row, name, environment));
      if (exact) return serviceRowUrl(exact, name, environment);
      return '';
    }

    // Alguns backends serializam array como objeto com índices numéricos.
    const numericRows = Object.keys(services).every(k => /^\d+$/.test(k)) ? Object.values(services) : [];
    if (numericRows.length) {
      const fromRows = getServiceUrl(numericRows, name, environment);
      if (fromRows) return fromRows;
    }

    // Formatos modernos/alternativos: servicos.P.HTN_API ou HTN_API direto.
    const env = normalizeEnvironmentCode(environment);
    const groups = [
      env ? services?.[env] : null,
      ...(env === 'P' ? [services?.production, services?.producao] : env === 'H' ? [services?.homologation, services?.homologacao] : []),
      services
    ].filter(v => v && typeof v === 'object' && !Array.isArray(v));

    for (const group of groups) {
      const direct = normalizeBaseUrl(group?.[name]);
      if (direct) return direct;
      const lower = Object.entries(group).find(([key]) => key.toUpperCase() === String(name).toUpperCase());
      const lowerUrl = normalizeBaseUrl(lower?.[1]);
      if (lowerUrl) return lowerUrl;
      const rowUrl = serviceRowUrl(group, name, environment);
      if (rowUrl) return rowUrl;
    }
    return '';
  }

  function pick(obj, keys, fallback = '') {
    if (!obj || typeof obj !== 'object') return fallback;
    for (const key of keys) {
      const value = obj[key];
      if (value !== undefined && value !== null && String(value).trim() !== '') return value;
    }
    return fallback;
  }

  function normalizeUser(payload = {}, response = {}) {
    const sources = [payload, payload?.usuario, response?.usuario, response?.user, response?.data?.usuario, response?.data, response].filter(v=>v&&typeof v==='object');
    const get = keys => {
      for (const src of sources) {
        const value = pick(src, keys, undefined);
        if (value !== undefined && value !== null && String(value).trim() !== '') return value;
      }
      return '';
    };
    return {
      id: get(['userId','cod_usuario', 'codigoUsuario','codUsuario','usuario_cod','user_id','id']),
      name: get(['userName','usuario_nome','nome_usuario','nome','name','sub','username']),
      username: get(['htn_user', 'login', 'username', 'usuario', 'user']),
      filial: get(['filial','filial_cod','codFilial','cod_filial','userFilial']),
      filialName: get(['filial_nome', 'filial_fantasia', 'nome_filial']),
      weatherCity: get(['cidade_nome','nome_cidade','cidade_descr','municipio_nome','nome_municipio','filial_cidade','filial_municipio','cidade','municipio']),
      weatherCityCode: get(['cidade_cod','cidade_codigo','cod_cidade','codCidade','municipio_cod','filial_cidade_cod']),
      weatherIbge: get(['ibge','cidade_ibge','cod_ibge','codigo_ibge','municipio_ibge','filial_ibge']),
      department: get(['dep_cod','usu_departamento','departamento','department']),
      departmentName: get(['iss','departamento','department']),
      email: get(['email','mail']),
      role: get(['perfil', 'role', 'nivel', 'tipo_usuario']),
      photo: (()=>{const v=get(['foto_base64','usuario_foto','foto_usuario','userPhoto','user_photo','photo','foto','foto_url','avatar_url','picture']);return typeof v==='string'&&v.length<800000?v:'';})(),
      accessGroup: get(['grupo_acesso', 'grupoAcesso', 'grupoacesso', 'access_group', 'accessGroup', 'cod_grupo_acesso', 'grupo_acesso_cod'])
    };
  }

  // Keep the deadline active until the entire response body has been read.
  const responseBodies = new WeakMap();
  async function fetchWithTimeout(url, options = {}, timeoutMs = 20000) {
    const controller = new AbortController();
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new HTNApiError('Tempo esgotado ao conectar com a API.', { kind: 'timeout', url }));
        controller.abort();
      }, timeoutMs);
    });
    const read = async () => {
      const response = window.HTNGateway
        ? await window.HTNGateway.request(url, { ...options, signal: controller.signal }, timeoutMs)
        : await fetch(url, { ...options, signal: controller.signal });
      const text = [204, 205, 304].includes(Number(response.status)) ? '' : await response.text();
      const gatewayError = response.headers.get('X-HTN-Gateway-Error');
      if (gatewayError) {
        const data = safeJsonParse(text);
        throw new HTNApiError(data?.message || 'Não foi possível conectar pelo PHP.', {kind:gatewayError,status:response.status,url});
      }
      responseBodies.set(response, text);
      return response;
    };
    try {
      return await Promise.race([read(), deadline]);
    } catch (error) {
      if (error?.name === 'AbortError') {
        throw new HTNApiError('Tempo esgotado ao conectar com a API.', { kind: 'timeout', url, cause: error });
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async function parseResponse(response) {
    if ([204, 205, 304].includes(Number(response?.status))) return null;
    const text = responseBodies.has(response) ? responseBodies.get(response) : await response.text();
    responseBodies.delete(response);
    if (!text) return null;
    return safeJsonParse(text) ?? text;
  }

  function extractApiMessage(data, fallback = 'Erro na requisição.') {
    if (data && typeof data === 'object') {
      const m=data.Erro || data.Mensagem || data.message || data.msg || data.error || data.detail || data.Result?.message;
      return typeof m==='string' ? m : fallback;
    }
    return String(data || '').trim() || fallback;
  }

  class HTNApiClient {
    constructor() {
      this.session = null;
      this.environment = localStorage.getItem(CONFIG.STORAGE_KEYS.environment) || CONFIG.ENVIRONMENT_DEFAULT;
      this.apiBaseOverride = CONFIG.API_BASE_OVERRIDE || '';
      this.restoreSession();
    }

    restoreSession() {
      const raw = localStorage.getItem(CONFIG.STORAGE_KEYS.session) || sessionStorage.getItem(CONFIG.STORAGE_KEYS.session);
      if (!raw) return null;
      try {
        const parsed = JSON.parse(raw);
        if (!parsed?.token) return null;
        const payload = decodeJwt(parsed.token);
        if (payload?.exp && Date.now() >= Number(payload.exp) * 1000) {
          this.clearSession();
          return null;
        }
        const finalPayload = payload || parsed.payload || {};
        const services = findServices(finalPayload, parsed.rawResponse || parsed);
        const serviceEnvironment = parsed.serviceEnvironment || readEnvironment(finalPayload, parsed, parsed.environment || this.environment);
        const apiBase = this.apiBaseOverride || getServiceUrl(services, 'HTN_API', serviceEnvironment) || normalizeBaseUrl(parsed.apiBase);
        const apiFailover = getServiceUrl(services, 'HTN_API_FAILOVER', serviceEnvironment) || normalizeBaseUrl(parsed.apiFailover);
        this.session = { ...parsed, payload: finalPayload, user:{...parsed.user,...Object.fromEntries(Object.entries(normalizeUser(finalPayload, parsed)).filter(([,v])=>v!==null&&v!==undefined&&String(v).trim()!==''))}, services, serviceEnvironment, apiBase: apiBase || parsed.apiBase || '', apiFailover };
        return this.session;
      } catch {
        this.clearSession();
        return null;
      }
    }

    persistSession(session, remember = true) {
      const key = CONFIG.STORAGE_KEYS.session;
      const serializable = { ...session };
      delete serializable.rawResponse;
      if (remember) {
        localStorage.setItem(key, JSON.stringify(serializable));
        sessionStorage.removeItem(key);
      } else {
        sessionStorage.setItem(key, JSON.stringify(serializable));
        localStorage.removeItem(key);
      }
    }

    clearSession() {
      this.session = null;
      localStorage.removeItem(CONFIG.STORAGE_KEYS.session);
      sessionStorage.removeItem(CONFIG.STORAGE_KEYS.session);
    }

    setEnvironment(environment) {
      if (!CONFIG.LOGIN[environment]) return;
      this.environment = environment;
      localStorage.setItem(CONFIG.STORAGE_KEYS.environment, environment);
    }

    setApiBaseOverride(value) {
      this.apiBaseOverride = normalizeBaseUrl(value);
      if (this.apiBaseOverride) localStorage.setItem(CONFIG.STORAGE_KEYS.apiOverride, this.apiBaseOverride);
      else localStorage.removeItem(CONFIG.STORAGE_KEYS.apiOverride);
    }

    getLoginHosts() {
      return CONFIG.LOGIN[this.environment] || CONFIG.LOGIN.production;
    }

    get apiBase() {
      return this.apiBaseOverride || this.session?.apiBase || '';
    }

    get apiFailover() {
      return this.session?.apiFailover || '';
    }

    getService(name) {
      return getServiceUrl(
        this.session?.services || this.session?.payload?.Servicos || this.session?.payload?.servicos || {},
        name,
        this.session?.serviceEnvironment || readEnvironment(this.session?.payload || {}, {}, this.environment)
      );
    }

    // Vendas Zero in 29.0 uses the literal lower-case JWT claim
    // servicos, selects the environment group, and reads the two named
    // services from that group. Never try a different environment or a
    // host outside the services returned by the authenticated session.
    getLegacyIndicatorServiceInfo() {
      const payload = this.session?.payload || {};
      const env = this.session?.serviceEnvironment ||
        readEnvironment(payload, {}, this.environment);
      const group = parseMaybeJson(payload.servicos)?.[env];
      const exact = name => {
        const url = normalizeBaseUrl(group?.[name]);
        if (!url) return '';
        try {
          const parsed = new URL(url);
          return parsed.username || parsed.password || parsed.search || parsed.hash ? '' : url;
        } catch (_) { return ''; }
      };
      const primary = exact('HTN_API');
      if (primary) return {
        primary,
        failover: exact('HTN_API_FAILOVER'),
        environment: env,
        source: 'token.servicos.'+env
      };
      // Backwards-compatible sessions use the service normalized during
      // their current login, not a different account or arbitrary endpoint.
      return {
        primary: this.apiBase,
        failover: this.getService('HTN_API_FAILOVER') || this.apiFailover,
        environment: env,
        source: 'serviços da sessão'
      };
    }

    assertBrowserCanCall(baseUrl) {
      if (document.querySelector('meta[name="htn-gateway"]') && !window.HTNGateway) {
        throw new HTNApiError('A conexão PHP não foi inicializada. Recarregue a página.', {kind:'gateway-config'});
      }
      if (window.HTNGateway && location.protocol !== 'https:') {
        throw new HTNApiError('Abra a Intranet por HTTPS para entrar com segurança.', {kind:'gateway-https'});
      }
      if (!baseUrl) throw new HTNApiError('URL da API não definida.', { kind: 'config' });
      if (!window.HTNGateway && location.protocol === 'https:' && /^http:\/\//i.test(baseUrl)) {
        throw new HTNApiError(
          'O site está em HTTPS, mas a API do APK usa HTTP. O navegador pode bloquear a chamada por conteúdo misto.',
          { kind: 'mixed-content', url: baseUrl }
        );
      }
    }

    async login(username, password, { remember = true, environment = this.environment } = {}) {
      if (!String(password ?? '').trim()) return this.loginWithId(username, { remember, environment });
      this.setEnvironment(environment);
      const hosts = this.getLoginHosts();
      const attempts = [hosts.primary];
      if (hosts.failover && hosts.failover !== hosts.primary) attempts.push(hosts.failover);

      let lastError = null;
      for (let i = 0; i < attempts.length; i++) {
        const host = attempts[i];
        const url = `${host}${CONFIG.LOGIN.path}`;
        const traceStartedAt = performance.now();
        try {
          this.assertBrowserCanCall(host);
          const response = await fetchWithTimeout(url, {
            method: 'POST',
            headers: {
              'Accept': 'application/json, text/plain, */*',
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({ htn_user: String(username).trim(), htn_pass: String(password).trim() }),
            credentials: 'omit',
            cache: 'no-store'
          }, 18000);

          const body = await parseResponse(response);
          emitApiTrace({ source:'auth', authFlow:'credentials', username:String(username || ''), method:'POST', endpoint:'/auth', base:host, url, status:response.status, ok:response.ok, durationMs:Math.round(performance.now()-traceStartedAt), attempt:i+1, failover:i>0 });

          if (response.status === 401 || response.status === 403) {
            throw new HTNApiError('Usuário ou senha inválidos.', { status: response.status, kind: 'credentials', response: body, url });
          }

          if (!response.ok) {
            const message = typeof body === 'object' && body
              ? (body.message || body.msg || body.error || `Erro HTTP ${response.status}`)
              : (String(body || '').trim() || `Erro HTTP ${response.status}`);
            throw new HTNApiError(message, { status: response.status, kind: 'http', response: body, url });
          }

          const token = findTokenDeep(body);
          if (!token) {
            throw new HTNApiError('O login respondeu, mas nenhum token de autenticação foi encontrado.', { kind: 'token', response: body, url });
          }

          const payload = decodeJwt(token) || {};
          const services = findServices(payload, body || {});
          const serviceEnvironment = readEnvironment(payload, body || {}, environment);
          const serviceApi = getServiceUrl(services, 'HTN_API', serviceEnvironment);
          const serviceFailover = getServiceUrl(services, 'HTN_API_FAILOVER', serviceEnvironment);
          // Não use o host de login como API por padrão: no APK antigo login e HTN_API são serviços distintos.
          const apiBase = this.apiBaseOverride || serviceApi || '';
          const user = normalizeUser(payload, body || {});
          if (!user.username) user.username = username;
          if (!user.name) user.name = username;

          const session = {
            token,
            apiBase: normalizeBaseUrl(apiBase),
            apiFailover: normalizeBaseUrl(serviceFailover),
            services,
            serviceEnvironment,
            environment,
            loginHost: host,
            createdAt: Date.now(),
            payload,
            user
          };
          this.session = session;
          this.persistSession(session, remember);
          return { ...session, rawResponse: body };
        } catch (error) {
          lastError = this.normalizeNetworkError(error, url);
          if (!lastError?.status) emitApiTrace({ source:'auth', authFlow:'credentials', username:String(username || ''), method:'POST', endpoint:'/auth', base:host, url, status:0, ok:false, kind:lastError?.kind || 'network', durationMs:Math.round(performance.now()-traceStartedAt), attempt:i+1, failover:i>0 });
          const shouldFailover = i < attempts.length - 1 && (
            lastError.kind === 'network' || lastError.kind === 'timeout' ||
            lastError.kind === 'mixed-content' || (lastError.status && lastError.status >= 500)
          );
          if (!shouldFailover) throw lastError;
          await sleep(250);
        }
      }
      throw lastError || new HTNApiError('Falha ao realizar login.', { kind: 'unknown' });
    }


    async loginWithPhoto(username, foto, { remember = true, environment = this.environment } = {}) {
      this.setEnvironment(environment);
      const host = this.getLoginHosts().primary;
      const url = host + '/usuario_foto/auth';
      const response = await fetchWithTimeout(url, {
        method:'POST', headers:{'Accept':'application/json','Content-Type':'application/json'},
        body:JSON.stringify({usuario:String(username).trim(),foto_base64:foto}),credentials:'omit'
      },30000);
      const body=await parseResponse(response);
      if(!response.ok) throw new HTNApiError(extractApiMessage(body,'Biometria não reconhecida.'),{status:response.status,kind:'auth'});
      const token=findTokenDeep(body);
      if(!token) throw new HTNApiError('Nenhum token retornado.',{kind:'token'});
      const payload=decodeJwt(token)||{};
      const services=findServices(payload,body||{});
      const serviceEnvironment=readEnvironment(payload,body||{},environment);
      const user=normalizeUser(payload,body||{});
      if(!user.username)user.username=username;if(!user.name)user.name=username;
      const session={token,payload,services,serviceEnvironment,environment,createdAt:Date.now(),loginHost:host,
        user,apiBase:getServiceUrl(services,'HTN_API',serviceEnvironment),apiFailover:getServiceUrl(services,'HTN_API_FAILOVER',serviceEnvironment)};
      this.session=session;this.persistSession(session,remember);return session;
    }

    async loginWithId(htnId, { remember = true, environment = this.environment } = {}) {
      htnId = String(htnId ?? '').trim();
      if (!htnId || htnId.length > 16384 || /[\u0000-\u001f\u007f]/.test(htnId)) {
        throw new HTNApiError('Informe um token de acesso válido.', {kind:'credentials'});
      }
      this.setEnvironment(environment);
      const hosts = this.getLoginHosts();
      const attempts = [hosts.primary, hosts.failover].filter((v, i, a) => v && a.indexOf(v) === i);
      let lastError = null;
      for (let i = 0; i < attempts.length; i++) {
        const host = attempts[i];
        const url = `${host}${CONFIG.LOGIN.path}`;
        const traceStartedAt = performance.now();
        try {
          this.assertBrowserCanCall(host);
          const response = await fetchWithTimeout(url, {
            method: 'POST',
            headers: { 'Accept':'application/json, text/plain, */*', 'Content-Type':'application/json' },
            body: JSON.stringify({ htn_id: htnId }),
            credentials: 'omit',
            cache: 'no-store'
          }, 18000);
          const body = await parseResponse(response);
          emitApiTrace({ source:'auth', authFlow:'htn_id', userId:'', method:'POST', endpoint:'/auth', base:host, url, status:response.status, ok:response.ok, durationMs:Math.round(performance.now()-traceStartedAt), attempt:i+1, failover:i>0 });
          if (!response.ok) throw new HTNApiError(response.status === 401 || response.status === 403 || response.status === 400 ? 'Token de acesso inválido ou expirado.' : 'Não foi possível validar o acesso. Tente novamente.', {status:response.status, kind:'http', url});
          const token = findTokenDeep(body);
          if (!token) throw new HTNApiError('Token de acesso inválido ou expirado.', {kind:'token', url});
          const payload = decodeJwt(token);
          if (!payload || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token) || (payload.exp != null && (!Number.isFinite(Number(payload.exp)) || Date.now() >= Number(payload.exp) * 1000))) {
            throw new HTNApiError('A sessão retornada não está válida.', {kind:'token', url});
          }
          const services = findServices(payload, body || {});
          const serviceEnvironment = readEnvironment(payload, body || {}, environment);
          const apiBase = this.apiBaseOverride || getServiceUrl(services,'HTN_API', serviceEnvironment) || '';
          const apiFailover = getServiceUrl(services,'HTN_API_FAILOVER', serviceEnvironment);
          const user = normalizeUser(payload, body || {});
          if (!/^\d+$/.test(String(user.id ?? '')) || !apiBase) {
            throw new HTNApiError('O acesso não retornou uma conta válida.', {kind:'token', url});
          }
          // Never use or display the secret typed into the username field as a profile name.
          if (!user.username || user.username === htnId) user.username = String(user.id);
          if (!user.name || user.name === htnId) user.name = 'Usuário HTN';
          const session = { token, apiBase:normalizeBaseUrl(apiBase), apiFailover:normalizeBaseUrl(apiFailover), services, serviceEnvironment, environment, loginHost:host, createdAt:Date.now(), payload, user };
          this.session = session;
          this.persistSession(session, remember);
          return { ...session, rawResponse: body };
        } catch (error) {
          lastError = this.normalizeNetworkError(error, url);
          if (!lastError?.status) emitApiTrace({ source:'auth', authFlow:'htn_id', userId:'', method:'POST', endpoint:'/auth', base:host, url, status:0, ok:false, kind:lastError?.kind || 'network', durationMs:Math.round(performance.now()-traceStartedAt), attempt:i+1, failover:i>0 });
          const retry = i < attempts.length - 1 && (['network','timeout','mixed-content'].includes(lastError.kind) || (lastError.status && lastError.status >= 500));
          if (!retry) throw lastError;
          await sleep(250);
        }
      }
      throw lastError || new HTNApiError('Falha ao realizar login por HTN ID.', {kind:'unknown'});
    }

    normalizeNetworkError(error, url = '') {
      if (error instanceof HTNApiError) return error;
      const message = String(error?.message || error || 'Erro de rede');
      if (/failed to fetch|networkerror|load failed|network request failed/i.test(message)) {
        return new HTNApiError(
          'Não foi possível acessar a API. Verifique rede, CORS e se HTTP/HTTPS são compatíveis.',
          { kind: 'network', url, cause: error }
        );
      }
      return new HTNApiError(message, { kind: 'unknown', url, cause: error });
    }

    buildUrl(path, baseOverride = '') {
      if (/^https?:\/\//i.test(path)) return path;
      const base = baseOverride || this.apiBase;
      if (!base) throw new HTNApiError('A base HTN_API não foi encontrada em Servicos/servicos do token.', { kind: 'config' });
      return new URL(`${base.replace(/\/+$/, '')}/${String(path || '').replace(/^\/+/, '')}`).href;
    }

    async requestOnce(base, path, options = {}) {
      const url = this.buildUrl(path, base);
      this.assertBrowserCanCall(url);
      const method = String(options.method || 'GET').toUpperCase();
      const headers = new Headers(options.headers || {});
      if (!headers.has('Accept')) headers.set('Accept', 'application/json, text/plain, */*');
      headers.set('Authorization', `Bearer ${this.session.token}`);

      let body = options.body;
      if (body && !(body instanceof FormData) && typeof body !== 'string') {
        headers.set('Content-Type', 'application/json');
        body = JSON.stringify(body);
      }

      const response = await fetchWithTimeout(url, {
        method,
        headers,
        body: ['GET', 'HEAD'].includes(method) ? undefined : body,
        credentials: 'omit',
        cache: options.cache || 'no-store'
      }, options.timeout || 30000);

      // 204/205 are valid empty responses used by some HTN endpoints.
      // Convert them to an empty collection so list screens render an empty state.
      const emptyStatus = [204, 205, 304].includes(Number(response.status));
      const data = emptyStatus ? [] : await parseResponse(response);
      if (response.status === 401 || response.status === 403) {
        throw new HTNApiError('Token ausente, inválido ou sem permissão.', { status: response.status, kind: 'auth', response: data, url });
      }
      if (!response.ok && response.status !== 304) {
        throw new HTNApiError(extractApiMessage(data, `Erro HTTP ${response.status}`), { status: response.status, kind: 'http', response: data, url });
      }
      return { data, status: response.status, url, headers: response.headers };
    }

    async request(path, options = {}) {
      if (!this.session?.token) throw new HTNApiError('Usuário não autenticado.', { kind: 'auth' });

      const name = options.service || 'HTN_API';
      const legacy = options.legacyIndicator ? this.getLegacyIndicatorServiceInfo() : null;
      const primary = legacy && name==='HTN_API' ? legacy.primary
        : legacy && name==='HTN_API_FAILOVER' ? legacy.failover
        : name==='HTN_API' ? this.apiBase : name==='HTN_API_FAILOVER' ? (this.getService(name) || this.apiFailover) : this.getService(name);
      const failover = legacy && name==='HTN_API' ? legacy.failover
        : legacy && name==='HTN_API_FAILOVER' ? '' 
        : name==='HTN_API' ? this.apiFailover : this.getService(name+'_FAILOVER');
      const bases = [primary];
      if (failover && failover !== primary) bases.push(failover);
      if (!primary) throw new HTNApiError('Serviço '+name+' não retornado pelo login.',{kind:'config'});
      let lastError = null;

      for (let i = 0; i < bases.length; i++) {
        const traceStartedAt = performance.now();
        const method = String(options.method || 'GET').toUpperCase();
        const base = bases[i];
        let traceUrl = '';
        try {
          traceUrl = this.buildUrl(path, base);
          const result = await this.requestOnce(base, path, options);
          emitApiTrace({ source:'api', method, endpoint:String(path || ''), base, url:result?.url || traceUrl, status:result?.status || 200, ok:true, durationMs:Math.round(performance.now()-traceStartedAt), attempt:i+1, failover:i>0 });
          return result;
        } catch (error) {
          traceUrl = traceUrl || this.buildUrl(path, base);
          lastError = this.normalizeNetworkError(error, traceUrl);
          emitApiTrace({ source:'api', method, endpoint:String(path || ''), base, url:traceUrl, status:Number(lastError?.status || 0), ok:false, kind:lastError?.kind || 'unknown', durationMs:Math.round(performance.now()-traceStartedAt), attempt:i+1, failover:i>0 });
          const canFailover = ['GET','HEAD'].includes(method) && i < bases.length - 1 && (
            ['network','timeout','mixed-content'].includes(lastError.kind) ||
            (lastError.status && lastError.status >= 500)
          );
          if (!canFailover) throw lastError;
          await sleep(180);
        }
      }
      throw lastError || new HTNApiError('Erro na requisição.', { kind:'unknown' });
    }

    get(path, options = {}) { return this.request(path, { ...options, method: 'GET' }); }
    post(path, body, options = {}) { return this.request(path, { ...options, method: 'POST', body }); }
    put(path, body, options = {}) { return this.request(path, { ...options, method: 'PUT', body }); }
    patch(path, body, options = {}) { return this.request(path, { ...options, method: 'PATCH', body }); }
    delete(path, body, options = {}) { return this.request(path, { ...options, method: 'DELETE', body }); }

    async healthCheck() {
      const base = this.apiBase;
      if (!base || !this.session?.token) return { ok: false, reason: 'no-session' };
      try {
        const result = await this.get('/acesso_mobile?id=' + encodeURIComponent(this.session.user?.id || ''), { timeout: 8000 });
        return { ok: true, result };
      } catch (error) {
        return { ok: false, error };
      }
    }
  }

  window.HTNApiError = HTNApiError;
  window.HTNApiUtils = { decodeJwt, findTokenDeep, findApiBaseDeep, findServices, getServiceUrl, readEnvironment, normalizeEnvironmentCode, normalizeUser, normalizeBaseUrl, parseMaybeJson };
  window.HTNApi = new HTNApiClient();
})();

;
} catch(error) {
window.HTNStartup.fail('api.js');
console.error('[HTN] Falha no componente:', 'api.js',error?.name||'Error');
return;
} finally {window.HTNStartup.end();}
window.HTNStartup.begin('contracts.js');
try {
/* API contracts recovered from the original HTN 29.0 Hermes bundle.
 * Query values are encoded exactly once; SQL-shaped filters are fixed templates,
 * never arbitrary text passed to the server as a raw expression. */
((g)=>{
'use strict';
const enc=v=>encodeURIComponent(String(v??'')).replace(/'/g,'%27');
const val=(v,label='Campo')=>{v=String(v??'').trim();if(!v)throw Error(label+' obrigatório.');return v;};
const num=(v,label='Código')=>{v=val(v,label);if(!/^\d+$/.test(v))throw Error(label+' deve conter apenas números.');return v;};
const safe=(v,label='Filtro')=>{v=val(v,label);if(/[\u0000-\u001f'";&<>]/.test(v))throw Error(label+' contém caracteres inválidos.');return v;};
const optional=v=>String(v??'').trim();
const iso=v=>{v=val(v,'Data');if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||Number.isNaN(Date.parse(v)))throw Error('Data inválida.');return v;};
const br=v=>iso(v).split('-').reverse().join('/');
const today=()=>{const d=new Date();try{const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);const part=k=>parts.find(p=>p.type===k)?.value;if(part('year')&&part('month')&&part('day'))return part('year')+'-'+part('month').padStart(2,'0')+'-'+part('day').padStart(2,'0');}catch{}return new Date(d.getTime()-3*3600000).toISOString().slice(0,10);};
const now=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date()).replace(' ','T');
const range=(a,b)=>{a=iso(a);b=iso(b);if(a>b)throw Error('A data inicial deve ser anterior ou igual à final.');return [a,b];};
const branch=v=>num(v,'Filial');
const uid=v=>num(v,'Usuário');
const page=v=>num(v??0,'Página');
const q=(root,pairs)=>root+'?'+pairs.map(([k,v])=>v===undefined?encodeURI(k).replace(/#/g,'%23'):enc(k)+'='+enc(v)).join('&');
const raw=(s)=>enc(s);
const filialList=u=>q('/filial/regional',[['cod_usuario',uid(u)]]);
const regionalList=(r,f,u)=>q('/filial/regional',[['regional_cod',num(r,'Regional')],['filial_cod',branch(f)],['cod_usuario',uid(u)]]);
const parseBarcode=b=>{b=val(b,'Código de barras');if(!/^\d{7,14}$/.test(b))throw Error('Informe um código numérico HTN entre 7 e 14 dígitos.');return {marca:b.slice(0,4),produto:b.slice(4,b.length===9?8:7)};};
const product=(f,m,p)=>q('/produto',[['marca_cod',num(m,'Marca')],['produto_cod',num(p,'Produto')],['filial_cod',branch(f)]]);
// Consulta original 27.0: parâmetros de produto opcionais, filial da própria sessão para compatibilidade.
const catalogLegacy=(f,m='',p='')=>q('/produto',[['filial_cod',branch(f)],['marca_cod',optional(m)?num(m,'Marca'):''],...(optional(p)?[['produto_cod',num(p,'Produto')]]:[])]);
// Pesquisa do cadastro geral por marca/produto, sem restringir por filial.
const catalogGlobal=(m='',p='')=>q('/produto',[['marca_cod',optional(m)?num(m,'Marca'):''],['produto_cod',optional(p)?num(p,'Produto'):'']]);
const similar=(f,o={})=>{const filters=[['e.filial_cod',branch(f)]];for(const [k,v] of [['e.estoque_num::text',o.numero],['p.linha_cod',o.linha],['p.modelo_cod',o.modelo],['p.tipo_cod',o.tipo]])if(optional(v))filters.push([k,num(v,'Código / numeração')]);if(optional(o.cor))filters.push(['produto_cor',safe(o.cor,'Cor')]);if(filters.length===1)throw Error('Informe uma numeração ou outro filtro de produto.');return q('/produto_similar',filters).replace('e.estoque_num%3A%3Atext','e.estoque_num::text');};
const similoo=f=>q('/similoo',[['filial_cod',branch(f)]]);
const flash=(f,regional='99')=>{if(!['99','1','2','3'].includes(String(regional)))throw Error('Regional inválida.');return q('/indicadores_flash_vendas',[['filial_cod',branch(f)],['regional',regional]]);};
const topSeller=(group,f,u)=>{if(!['filial','regiao','vendedor'].includes(group))throw Error('Tipo de ranking inválido.');return q('/top_vendedores_'+group,[['filial',branch(f)],['cod_usuario',uid(u)]]);};
// Fluxo oficial de avisos do Intranet Web.
const noticePersonal=u=>q('/alertas',[['ta.usuario_codigo',uid(u)],['ta.alerta_tipo',"'S'"]]);
const noticeFeed=u=>q('/alertas/notificacoes',[['user_id',uid(u)]]);
const noticeContracts=u=>q('/alertas/contratos',[['user_id',uid(u)]]);
const noticeRead=id=>q('/alertas',[['alerta_id',num(id,'Alerta')]]);
const noticeRemember=(id,when)=>{if(!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(when))throw Error('Data de lembrete inválida.');return q('/alertas/lembrar',[['alerta_id',num(id,'Alerta')],['lembrar',when]]);};
const noticeHide=id=>q('/alertas/inativar',[['alerta_id',num(id,'Alerta')]]);
const productLines=()=>q('/linha',[['linha_email_pedido is not null',undefined]]);
// Mirrors both read-only indicator requests in the original 29.0 client.
// Keep the exact line value from the server (including spaces), validate all
// interpolated values, and never accept a user-supplied SQL predicate.
const indicators=(f,a,b,line,zero=false,cluster='',generation=today())=>{
 range(a,b);const lin=String(line??'');
 if(!lin.trim()||/[\u0000-\u001f'";&<>?#%]/.test(lin))throw Error('Linha inválida.');
 const date=br(generation),start=br(a),end=br(b);
 const route=zero?'/indicadores_vendas_zero':'/indicadores_vendas';
 const prefix=zero?'e.filial_cod='+branch(f)+'&e.qtd_vendas=0&':cluster?'':'t.filial_cod='+branch(f)+'&';
 const filter="e.ultima_entrada between '"+start+"' and '"+end+"'&pr.linha_descr='"+lin+"'&e.data_geracao='"+date+"'";
 if(cluster&&!zero&&!['KIDS+MULTIMARCA','ESPORTE','MULTIMARCA'].includes(cluster))throw Error('Selecione um cluster válido.');
 const tail=cluster&&!zero?'&pi.itens_legenda='+cluster:'';
 return route+'?'+encodeURI(prefix+filter+tail).replace(/'/g,'%27').replace(/\+/g,'%2B');
};

const diary=(f,a,b)=>{range(a,b);return q('/diarizacao',[['filial',branch(f)],['datai',br(a)],['dataf',br(b)]]);};
const nps=(f,a,b)=>{range(a,b);return q('/nps',[...(optional(f)?[['filial_cod',branch(f)]]:[]),['data_i',br(a)],['data_f',br(b)]]);};
// O resumo recebe datas brasileiras. A tela de respostas da v29 recebe o período em ISO.
const positivePage=p=>{const i=Number(page(p));if(!Number.isSafeInteger(i)||i<1)throw Error('Página inválida.');return i;};
const npsRows=(f,a,b,c='P',p=1)=>{
 range(a,b);
 if(!['P','N','D'].includes(c))throw Error('Classificação inválida.');
 return q('/nps_linhas',[['pagina',positivePage(p)],['data_envio_i',iso(a)+'T00:00:00.000Z'],['data_envio_f',iso(b)+'T23:59:59.999Z'],['filial_cod',branch(f)],['classificacao',c]]);
};
const pexAnalysis=(a,b,region='')=>{range(a,b);let p=[["r.resposta_data::date between '"+br(a)+"'::date and '"+br(b)+"'::date",undefined],['agrupa','true'],['pagina','0']];if(optional(region)){const r=safe(region,'Regional');p.push(["regiao like '"+r+"' or resposta_loja::text like '"+r+"'",undefined]);}return q('/pex_respostas_analise',p);};
const materials=(f,query='',p=0)=>{const s=optional(query);return q('/alm_material_new/GetOneMobile',[['filial_cod',branch(f)],['pagina',page(p)],...(!s?[]:/^\d+$/.test(s)?[['id',s]]:[['descricao',safe(s,'Descrição').toLocaleUpperCase('pt-BR')]])]);};
const movements=(f,u,history=false,query='',p=0)=>q('/alm_mov_new',[['user_cod',uid(u)],['filial_cod',branch(f)],['status',history?'C,F':'D,A,E,T,O'],['texto_filtro',optional(query).toLocaleUpperCase('pt-BR')],['pagina',page(p)]]);
const movementItems=(id,p=0)=>q('/alm_mov_itens_new',[['movimento_id',num(id,'Movimentação')],['pagina',page(p)]]);
const movementPayload=(f,u,id=0,status='D',data=now())=>({movimento_id:Number(num(id,'Movimentação')),filial_cod:Number(branch(f)),user_solicitante:Number(uid(u)),status,data_solicitacao:val(data,'Data da solicitação')});
const movementItem=(id,material,qty,count)=>{const qt=Number(num(qty,'Quantidade')),ct=Number(num(count,'Contagem'));if(qt<1)throw Error('Quantidade deve ser maior que zero.');return {movimento_id:Number(num(id,'Movimentação')),material_id:Number(num(material.material_id,'Material')),quantidade_solicitada:qt,valor_item:material.valor,quantidade_enviada:0,quantidade_recebida:0,material_nome:val(material.material_nome,'Material'),material_contagem:ct};};
const expenses=u=>q('/desp_viagem', [["usu_solicitante="+uid(u)+" and status IN ('1', '5')",undefined]]);
const expenseNew=(u,f)=>({usu_solicitante:Number(uid(u)),status:'1',data_solicitacao:now(),usu_unidade:Number(branch(f)),local_retirada:Number(branch(f))});
const expenseItems=id=>q('/desp_viagem_itens/sem_foto',[['id',num(id,'Despesa')]]);
const expenseDelete=id=>q('/desp_viagem/delete',[['id',num(id,'Despesa')]]);
const expenseItemDelete=(id,seq)=>q('/desp_viagem_itens/delete',[['id',num(id,'Despesa')],['seq',num(seq,'Item')]]);
const expenseSave=(row,u,f,obs,dep,send=false)=>({id:Number(num(row.id,'Despesa')),data_solicitacao:val(row.data_solicitacao,'Data'),usu_solicitante:Number(uid(u)),status:send?'6':'1',local_retirada:row.local_retirada??Number(branch(f)),usu_unidade:row.usu_unidade??Number(branch(f)),obs:optional(obs),usu_departamento:val(dep,'Departamento')});
const expenseItem=(id,plan,valor,desc,data,anexo='',seq=0)=>{let v=Number(String(valor).replace(',','.'));if(!Number.isFinite(v)||v<=0)throw Error('Valor inválido.');return {id:Number(num(id,'Despesa')),plano_contas:Number(num(plan,'Plano de contas')),valor:v,descricao:val(desc,'Descrição'),data:iso(data),anexo,tipo_anexo:anexo?'.JPG':'',seq:Number(num(seq,'Sequência'))};};
const finance=(u,a,b,department,id='',type='TODOS')=>{range(a,b);const dep=safe(department,'Departamento');return q('/fluxopagamentos',[['parcelas','false'],["data_vencimento::DATE>='"+iso(a)+"'",undefined],["data_vencimento::DATE<='"+iso(b)+"'",undefined],['user_id',uid(u)],['dep_nome',dep],...(optional(id)?[['id',num(id,'ID')]]:[]),...(type!=='TODOS'?[["tipo='"+safe(type,'Tipo')+"'",undefined]]:[])]);};
const financeDetails=id=>q('/fluxopagamentos',[['parcelas','true'],['id',num(id,'ID')]]);
const htnDoc=(f,d)=>q('/htndoc',[['ativo','true'],['"data"',"'"+br(d)+"'"],["status in ('D','V')",undefined],...(['98','99'].includes(branch(f))?[]:[['filial',branch(f)]])]);
const docStart=(f,id)=>q('/htndoc/cancelar',[['filial',branch(f)],['id',num(id,'Documento')]]);
const docItem=(f,id)=>q('/htndoc/item',[['filial',branch(f)],['id',num(id,'Documento')]]);
const docFinish=(u,id)=>q('/htndoc/finaliza',[['userid',uid(u)],['id',num(id,'Documento')]]);
const bipPromos=f=>q('/promocao_bip',[['filial',branch(f)]]);
const campaignCode=v=>{v=val(v,'Campanha');if(!/^[A-Za-z0-9_-]{1,32}$/.test(v))throw Error('Código de campanha inválido.');return v;};
// O código BIP identifica a operação escolhida, nunca o código de barras do item.
const bipList=(f,promo,p=1,tipo='P')=>{
 const code=campaignCode(promo),kind=String(tipo).trim().toUpperCase();
 if(!['P','B'].includes(kind))throw Error('Tipo de campanha desconhecido.');
 return q('/lista_promocao_bip',[['page',positivePage(p)],['pagesize',500],['filial_cod',branch(f)],['codigo_promocao',kind==='P'?code:9999],['codigo_bip',code],['descricao','']]);
};
const dashboard=(kind,ctx)=>{const {filial:f,user:u,data_i:a,data_f:b,data:d,regional:r,tipo:t}=ctx;let p,base,hide;const dash='http://dashboard.htn.com.br:3000/public/';
 switch(kind){
 case 'home':return dash+'dashboard/593f6454-76ec-44e4-810a-4a63901fff17';
 case 'card-approval':case 'card-activation':range(a,b);base=dash+'question/'+(kind==='card-approval'?'3385e716-2ff1-4d60-88fc-f696fbcf6795':'ae318798-fb76-4d76-8233-c27434ea31c9');p=[['cod_usuario',uid(u)],['p_datai',br(a)],['p_dataf',br(b)],['filial_cod',branch(f)]];hide='p_datai,cod_usuario,p_dataf,filial_cod';break;
 case 'card':range(a,b);base=dash+'dashboard/8c5f0cc3-5131-4c84-bd89-50de64cd97cc';p=[['dt_inicial',br(a)],['dt_final',br(b)],['filial',branch(f)],['codusuario',uid(u)]];hide='dt_inicial,dt_final,filial,codusuario';break;
 case 'odonto':range(a,b);base='http://10.99.10.83:3000/public/dashboard/dd97d290-59a9-4607-b288-3950f2307129';p=[['data_inicial',br(a)],['data_final',br(b)],['codusuario',uid(u)],['filial',branch(f)],['tipoid',t==='TODOS'?'%':safe(t,'Produto')]];hide='data_inicial,data_final,codusuario,filial,tipoid&titled=false';break;
 case 'hour':base=dash+'dashboard/c729519e-bde0-47c7-b0c0-191ee820caa6';p=[['data_atual',iso(d)],['filial_regional',r==='TODOS'?'%':branch(r||f)],['cod_usuario',uid(u)]];hide='data_atual,filial_regional,cod_usuario';break;
 case 'hour-analytic':base=dash+'question/b335f2bd-16b1-41cc-b9a2-e61b3c14ec7c';p=[['data_atual',iso(d)],['filial_cod',branch(f)],['cod_usuario',uid(u)]];hide='data_atual,filial_cod,cod_usuario&titled=false';break;
 default:throw Error('Painel não reconhecido.');}
 return q(base,p)+'#hide_parameters='+hide;
};
const obj={enc,val,num,safe,iso,br,range,today,now,q,branch,uid,parseBarcode,filialList,regionalList,product,catalogLegacy,catalogGlobal,similar,similoo,flash,topSeller,noticePersonal,noticeFeed,noticeContracts,noticeRead,noticeRemember,noticeHide,productLines,indicators,diary,nps,npsRows,pexAnalysis,materials,movements,movementItems,movementPayload,movementItem,expenses,expenseNew,expenseItems,expenseDelete,expenseItemDelete,expenseSave,expenseItem,finance,financeDetails,htnDoc,docStart,docItem,docFinish,bipPromos,bipList,dashboard};
g.HTNContracts=Object.freeze(obj);if(typeof module!=='undefined')module.exports=obj;
})(typeof window!=='undefined'?window:globalThis);

;
} catch(error) {
window.HTNStartup.fail('contracts.js');
console.error('[HTN] Falha no componente:', 'contracts.js',error?.name||'Error');
return;
} finally {window.HTNStartup.end();}
window.HTNStartup.begin('access.js');
try {
/* UI authorization based on the authenticated session and /acesso_mobile.
   The API remains responsible for authorizing every operation. */
(function(g){
'use strict';
const groups=['accessGroup','grupo_acesso','grupoAcesso','grupoacesso','access_group','cod_grupo_acesso','grupo_acesso_cod'];
const roles=['role','perfil','nivel','tipo_usuario','tipoUsuario','usu_perfil','usuario_perfil','access_level'];
const flags=['is_admin','admin','administrador','isAdmin'];
const normalized=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/[^a-z0-9]+/g,' ');
const group7=v=>{if(v&&typeof v==='object')return ['id','codigo','cod','grupo_acesso','value'].some(k=>group7(v[k]));return /^(?:grupo\s+)?0*7(?:\s*[-:–—]\s*[^0-9]+)?$/i.test(String(v??'').trim());};
const trueFlag=v=>v===true||v===1||['true','1','sim','s'].includes(normalized(v));
function isAdmin(session,permissionRows=[]){
 if(!session?.token)return false;
 const sources=[session.user,session.payload,...(Array.isArray(permissionRows)?permissionRows:[])].filter(x=>x&&typeof x==='object');
 return sources.some(s=>groups.some(k=>group7(s[k]))||roles.some(k=>['adm','admin','administrador','administrator','superuser','super admin','master','acesso total'].includes(normalized(s[k])))||flags.some(k=>trueFlag(s[k])));
}
function code(v){const s=String(v??'').trim();return /^\d{1,8}$/.test(s)?String(Number(s)):'';}
// Group identifier from the authenticated account (not the requested module,
// another user's ID, or a locally selected role).
const GROUP_LABELS=Object.freeze({'7':'Administrador','237':'Gestores','193':'Administrativo','195':'Estoque'});
function groupValue(value,depth=0){
 if(value==null||depth>2)return '';
 if(typeof value==='object'&&!Array.isArray(value)){
  for(const k of ['id','codigo','cod','grupo_acesso','value']){const v=groupValue(value[k],depth+1);if(v)return v;}return '';
 }
 const m=String(value).trim().match(/^(?:grupo\s+)?(\d{1,8})(?:\s*[-:–—]\s*[^0-9].*)?$/i);
 return m&&Number(m[1])>0?String(Number(m[1])):'';
}
function groupCode(session){
 if(!session?.token)return '';
 const p=session.payload||{},u=session.user||{};
 // The login-derived payload takes precedence over the display model.
 for(const src of [p,p.usuario,p.user,u]){
  if(!src||typeof src!=='object')continue;
  for(const k of groups){const v=groupValue(src[k]);if(v)return v;}
 }
 return '';
}
function groupLabel(session){const id=groupCode(session);return id?(GROUP_LABELS[id]?GROUP_LABELS[id]+' · '+id:id):'—';}
function groupCatalogEligible(session){return Object.prototype.hasOwnProperty.call(GROUP_LABELS,groupCode(session));}
function fixed(session){const {user={},payload={}}=session||{};return [user.filial,payload.filial,payload.filial_cod,payload.codFilial,payload.cod_filial,payload.userFilial,payload.usuario_filial,payload.usu_filial].map(code).find(Boolean)||'';}
function active(session,permissionRows,saved=''){return isAdmin(session,permissionRows)?code(saved)||fixed(session):fixed(session);}
function resolveBranch(session,permissionRows,value){return isAdmin(session,permissionRows)?code(value):fixed(session);}
function key(session){const id=String(session?.user?.id??session?.payload?.userId??'');return 'htn.admin.filial.v1:'+String(session?.environment||'production')+':'+id;}
const api={isAdmin,fixed,active,resolveBranch,code,key,groupCode,groupLabel,groupCatalogEligible};g.HTNAccessRules=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);

;
} catch(error) {
window.HTNStartup.fail('access.js');
console.error('[HTN] Falha no componente:', 'access.js',error?.name||'Error');
return;
} finally {window.HTNStartup.end();}
window.HTNStartup.begin('insights.js');
try {
/* HTN 29.4: typed display models. The original 29.0 uses value wrappers
   such as total_vendas.valor, valor_meta.valor, percentual.valor and
   percent_atingiu.percentual. Never manufacture missing financial values. */
(function(g){
'use strict';
const missing=v=>v===undefined||v===null||v==='';
const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
function scalar(v,depth=0){if(depth>4||missing(v))return null;if(typeof v!=='object')return v;if(Array.isArray(v))return null;for(const k of ['valor','value','texto','text','descricao','nome','label']){const x=scalar(v[k],depth+1);if(!missing(x))return x;}return null;}
function pick(row,...keys){for(const k of keys.flat()){const v=row?.[k];if(!missing(v))return v;}return null;}
function text(v){const s=scalar(v);return s===null?'':typeof s==='boolean'?(s?'Sim':'Não'):String(s).trim();}
function num(v){v=scalar(v);if(missing(v)||typeof v==='boolean')return null;if(typeof v==='number')return Number.isFinite(v)?v:null;const currency=/^\s*R\$/i.test(String(v));let s=String(v).trim().replace(/[\s\u00a0]/g,'').replace(/^R\$/i,'').replace(/%$/,'');if(!s||!/^[-+]?\d[\d.,]*$/.test(s))return null;if(s.includes(',')&&s.includes('.')){if(s.lastIndexOf(',')>s.lastIndexOf('.'))s=s.replace(/\./g,'').replace(',','.');else s=s.replace(/,/g,'');}else if(s.includes(',')){if((s.match(/,/g)||[]).length>1)return null;s=s.replace(',','.');}else if((s.match(/\./g)||[]).length>1||(currency&&/^[-+]?\d{1,3}(\.\d{3})+$/.test(s))){if(!/^[-+]?\d{1,3}(\.\d{3})+$/.test(s))return null;s=s.replace(/\./g,'');}const n=Number(s);return Number.isFinite(n)?n:null;}
function pct(v){if(v&&typeof v==='object'&&!Array.isArray(v)){const explicit=pick(v,'percentual','percent','perc','porcentagem');if(!missing(explicit))return num(explicit);}return num(v);}
const pt=(v,d=2)=>v===null||v===undefined?'—':new Intl.NumberFormat('pt-BR',{maximumFractionDigits:d}).format(v);
const brl=v=>v===null||v===undefined?'—':new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(v);
const ptext=v=>v===null||v===undefined?'—':pt(v,1)+'%';
function dateBr(v){v=text(v);if(!v)return '';const m=v.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}:\d{2}))?/);if(m)return m[3]+'/'+m[2]+'/'+m[1]+(m[4]&&m[4]!=='00:00'?' às '+m[4]:'');return v;}
function bool(v){v=scalar(v);if(typeof v==='boolean')return v;if(typeof v==='number'&&(v===0||v===1))return !!v;const s=norm(v);if(['s','sim','true','1','atingiu','batida','ok'].includes(s))return true;if(['n','nao','false','0','nao atingiu','pendente'].includes(s))return false;return null;}
const read=(r,keys)=>pick(r,keys);
const t=(r,...keys)=>{for(const k of keys){const v=text(r?.[k]);if(v!=='')return v;}return '';};
const n=(r,...keys)=>{for(const k of keys){const v=num(r?.[k]);if(v!==null)return v;}return null;};
const p=(r,...keys)=>{for(const k of keys){const v=pct(r?.[k]);if(v!==null)return v;}return null;};
const ratio=(a,b)=>a!==null&&b!==null&&b>0?a/b*100:null;
const combine=(...parts)=>parts.filter(Boolean).join(' · ');
const f=(label,value,format='text',icon='')=>({label,value:format==='money'?brl(value):format==='number'?pt(value):format==='percent'?ptext(value):format==='date'?dateBr(value):text(value)||'—',raw:value,format,icon});
const bar=(label,value,detail='',tone='')=>value===null?null:{label,value,detail,tone:tone||(value>=100?'good':'accent')};
const available=arr=>arr.filter(x=>x&&!(typeof x==='object'&&Object.prototype.hasOwnProperty.call(x,'raw')&&(missing(x.raw)||x.raw===null)));
const meta=(r)=>n(r,'valor_meta','meta_valor','meta','objetivo');
const actual=r=>n(r,'valor_realizado','total_vendas','valor_venda','valor_vendas','realizado','vendas','faturamento','valor_total');
const progress=r=>p(r,'percentual_realizado','percentual','percent','percent_atingiu','percentual_meta','percentual_atingimento')??ratio(actual(r),meta(r));
const branch=r=>t(r,'filial_cod','filial','cod_filial','usu_unidade','resposta_loja');
const branchName=r=>t(r,'filial_fantasia','filial_nome','nome_filial');
const statusText=r=>t(r,'status_descricao','status_descr','descricao_status','situacao','sol_status','status');
const goalState=(r,v)=>bool(pick(r,'atingiu_meta','meta_batida','meta_atingida'))??(v!==null?v>=100:null);
const projectionState=r=>bool(pick(r,'projeta_meta','meta_projetada'));
const model=(profile,r,index=0)=>{
 if(!r||typeof r!=='object')r={valor:r};
 let m={profile,title:'',subtitle:'',icon:'bi-card-list',metrics:[],details:[],bars:[],badge:null,amount:null,progress:null,filter:null,rank:null};
 const title=(...keys)=>t(r,...keys);
 const add=(l,keys,fmt='text')=>f(l,fmt==='money'||fmt==='number'?n(r,...keys):fmt==='percent'?p(r,...keys):read(r,keys),fmt);
 const addM=(l,keys,fmt='text')=>m.metrics.push(add(l,keys,fmt));
 const addD=(l,keys,fmt='text')=>m.details.push(add(l,keys,fmt));
 const tag=(label,tone='neutral')=>{if(label)m.badge={label,tone};};
 switch(profile){
 case 'seller':{
  const a=actual(r),b=meta(r),v=progress(r),hit=goalState(r,v),proj=projectionState(r),pr=p(r,'percent_projeta_meta','percentual_projetado','percentual_projecao');
  m.title=title('nome','vendedor_nome','nome_vendedor','vendedor')||'Vendedor';
  m.subtitle=combine(t(r,'cod_vendedor','vendedor_cod','codigo_vendedor','cod_vendas')&&'Cód. vendas: '+t(r,'cod_vendedor','vendedor_cod','codigo_vendedor','cod_vendas'),branch(r)&&'Filial '+branch(r),branchName(r));
  m.icon='bi-person-badge';m.rank=n(r,'ranking','posicao','rank')??index+1;m.amount=a;m.progress=v;m.filter=hit===null?'unknown':hit?'hit':'pending';m.goalHit=hit;m.goalProjection=proj;
  m.metrics.push(f('Total em vendas',a,'money'),f('Meta',b,'money'));
  addM('Quantidade de vendas',['qtd_vendas','quantidade_vendas'],'number');addM('Ticket médio',['ticket_medio','valor_ticket_medio'],'money');
  m.bars.push(bar('Atingimento da meta',v,v!==null&&hit!==null?(hit?'Meta batida':'Em andamento'):'',hit===true?'good':hit===false?'warning':''));
  if(pr!==null)m.bars.push(bar('Projeção da meta',pr,'','projected'));
  if(hit!==null){tag(hit?'Meta batida':'Meta pendente',hit?'good':'warning');m.badge.icon=hit?'bi-trophy-fill':'bi-clock-history';}
  if(proj!==null)m.projectionBadge={label:proj?'Projeta meta':'Não projeta meta',tone:proj?'projected':'neutral',icon:proj?'bi-graph-up-arrow':'bi-graph-down-arrow'};
  addM('Metas batidas', ['metas_batidas','total_metas_batidas'],'number');
  break;}
 case 'top-region':case 'top-branch':{
  const active=n(r,'vend_ativos','vendedores_ativos','total_vendedores'),hit=n(r,'atingiu_meta','total_metas_batidas','metas_batidas'),proj=n(r,'projeta_meta','vendedores_projetam_meta'),v=p(r,'percent_atingiu','percentual_atingiu','percentual_realizado')??ratio(hit,active),pr=p(r,'percent_projeta_meta','percentual_projecao')??ratio(proj,active);
  const regional=t(r,'regional','regional_cod','regiao');
  m.title=profile==='top-region'?(title('regional_nome','regiao_nome')||(regional?'Regional '+regional:'Regional')):(branchName(r)||(branch(r)?'Filial '+branch(r):'Filial'));
  m.subtitle=profile==='top-region'?t(r,'regional_descr','descricao'):combine(branchName(r)&&branch(r)?'Filial '+branch(r):'',t(r,'regional')&&'Regional '+t(r,'regional'));
  m.icon=profile==='top-region'?'bi-geo-alt':'bi-shop-window';m.progress=v;m.amount=actual(r);
  m.metrics.push(f('Vendedores ativos',active,'number'),f('Metas batidas',hit,'number'),f('Projetam meta',proj,'number'),f('Total em vendas',m.amount,'money'));
  m.bars.push(bar('Vendedores que bateram a meta',v,hit!==null&&active!==null?pt(hit)+' de '+pt(active):''),bar('Vendedores com projeção',pr,proj!==null&&active!==null?pt(proj)+' de '+pt(active):'','projected'));
  break;}
 case 'sales':case 'diary':{
  const a=actual(r),b=meta(r),v=progress(r),balance=n(r,'valor_saldo','saldo','saldo_meta');
  m.title=profile==='diary'?combine(dateBr(pick(r,'ref_data','data','dia')),title('dia_semana')):(branchName(r)||(branch(r)?'Filial '+branch(r):title('descricao','regional')));
  m.subtitle=profile==='diary'?(branch(r)?'Filial '+branch(r):''):combine(branchName(r)&&branch(r)?'Filial '+branch(r):'',title('regional','regiao')&&'Regional '+title('regional','regiao'));
  m.icon=profile==='diary'?'bi-calendar-check':'bi-graph-up-arrow';m.amount=a;m.progress=v;m.filter=v===null?'unknown':v>=100?'hit':'pending';
  m.metrics.push(f('Realizado',a,'money'),f('Meta',b,'money'),f('Saldo informado',balance,'money'));
  if(balance===null&&a!==null&&b!==null)m.metrics.push(f(a>=b?'Acima da meta':'Falta para a meta',Math.abs(b-a),'money'));
  m.bars.push(bar('Percentual realizado',v,v!==null&&v>=100?'Meta batida':''));
  if(v!==null)tag(v>=100?'Meta batida':'Em andamento',v>=100?'good':'warning');
  break;}
 case 'product':case 'similar':case 'top-product':case 'zero-product':case 'grade':case 'bip-item':{
  const code=title('produto_cod','cod_produto','codigo_bip','codigo','id'),brandCode=title('marca_cod'),stock=n(r,'qtd_estoque','estoque_qtde','estoque_qt','saldo_estoque','estoque_quantidade','quantidade_estoque','estoque'),sales=n(r,'qtd_vendas','quantidade_vendida','quantidade_vendas'),price=n(r,'preco_venda','valor_de','valor_venda','valor'),promo=n(r,'preco_promocional','vr_vista','preco_promocao');
  m.title=profile==='grade'?(branchName(r)||(branch(r)?'Filial '+branch(r):'Grade')):title('produto_descr','produto_descricao','descricao','nome','produto_nome')||'Produto';
  m.subtitle=combine(title('marca_descr','marca_nome','marca'),title('modelo_descr','modelo'),title('tipo_descr','linha_descr'));
  m.icon=profile==='grade'?'bi-grid-3x3-gap':'bi-box-seam';m.amount=profile==='top-product'||profile==='zero-product'?sales:price??promo;
  m.metrics.push(f('Estoque',stock,'number'),f('Vendas (un.)',sales,'number'),f('Preço de venda',price,'money'),f('Preço promocional',promo,'money'));
  addM('Dias sem venda',['qtd_dias'],'number');if(profile==='bip-item')addM('Quantidade',['quantidade'],'number');
  if(profile==='grade'){addM('Numeração',['estoque_num','numero','tamanho']);}
  if(code)m.details.push(f('Código do produto',code));if(brandCode)m.details.push(f('Código da marca',brandCode));
  addD('Código de barras',['produto_codbarravenda','codigo_bip','codigo_barras']);addD('Cor',['produto_cor','cor_descr','cor']);addD('Última entrada',['ultima_entrada','data_entrada'],'date');if(profile!=='grade'){addD('Filial',['filial_cod','filial']);addD('Numeração',['estoque_num','numero','tamanho']);}if(stock!==null)tag(stock>0?'Em estoque':'Sem saldo',stock>0?'good':'warning');if(profile==='zero-product'&&sales===0)tag('Sem vendas','warning');break;}
 case 'pex':{
  const score=p(r,'perc','percentual','pontuacao_percentual','percentual_realizado');
  m.title=title('pergunta_texto','filial_fantasia','descricao','resposta_loja','regiao')||'Avaliação PEX';m.subtitle=combine(branch(r)&&'Filial '+branch(r),dateBr(pick(r,'resposta_data','data')),title('regiao','regional'));m.icon='bi-clipboard-check';m.progress=score;
  addM('Pontuação',['pontuacao','item_resposta','resposta_pontuacao'],'number');addM('Peso',['pergunta_peso'],'number');m.bars.push(bar('Resultado da avaliação',score));addD('Considerações',['resposta_consideracoes','consideracoes','obs']);break;}
 case 'nps-summary':m.title=branchName(r)||(branch(r)?'Filial '+branch(r):title('classificacao','descricao'))||'Resultado NPS';m.icon='bi-emoji-smile';addM('Respondentes',['respondentesTotal','respondentes_total','total_respostas'],'number');addM('Promotores',['promotores'],'number');addM('Neutros',['neutros'],'number');addM('Detratores',['detratores'],'number');addM('NPS',['nps','nps_valor','resultado_nps'],'number');break;
 case 'nps-response':{
  const score=n(r,'nota','score','nps_nota');m.title=title('cliente_nome','cliente','nome')||'Resposta';m.subtitle=combine(title('vendedor_nome','vendedor')&&'Vendedor(a): '+title('vendedor_nome','vendedor'),branch(r)&&'Filial '+branch(r));m.icon='bi-chat-square-heart';m.amount=score;m.metrics.push(f('Nota',score,'number'));if(score!==null&&score>=0&&score<=10)tag(score>=9?'Promotor':score>=7?'Neutro':'Detrator',score>=9?'good':score>=7?'neutral':'warning');addD('Comentário',['comentario','observacao']);addD('Data de envio',['data_envio','data'],'date');addD('Código do cliente',['cliente_cod']);break;}
 case 'material':case 'material-item':case 'material-catalog':{
  const item=profile!=='material',req=n(r,'quantidade_solicitada'),sent=n(r,'quantidade_enviada'),received=n(r,'quantidade_recebida'),value=n(r,'valor_item','valor_total','valor');
  m.title=item?title('material_nome','descricao','material_id'):(title('dep_nome','departamento','descricao')||'Solicitação '+title('movimento_id','id'));
  m.subtitle=item?(title('material_id')?'Material '+title('material_id'):''):combine(title('movimento_id')&&'Nº '+title('movimento_id'),branch(r)&&'Filial '+branch(r));m.icon=item?'bi-box':'bi-boxes';m.amount=value;
  if(value!==null)m.metrics.push(f(item?'Valor do item':'Valor total',value,'money'));m.metrics.push(f('Solicitada',req,'number'),f('Enviada',sent,'number'),f('Recebida',received,'number'));if(n(r,'material_contagem')===-1)m.metrics.push(f('Contagem','Pendente'));else addM('Contagem',['material_contagem'],'number');
  if(item&&req!==null&&req>0&&received!==null)m.bars.push(bar('Quantidade recebida',ratio(received,req),pt(received)+' de '+pt(req)));
  if(!item){addD('Solicitante',['solicitante','user_solicitante']);addD('Aprovador',['aprovador','user_aprovador']);addD('Solicitado em',['data_solicitacao'],'date');}
  const st=statusText(r);if(st)tag(st==='D'?'Em digitação':st,st==='D'?'warning':'neutral');break;}
 case 'expense':case 'expense-item':{
  m.title=profile==='expense'?(title('obs','descricao')||'Despesa '+title('id','despesa_id')):(title('descricao','obs')||'Item '+title('seq'));
  m.subtitle=combine(title('id','despesa_id')&&'Nº '+title('id','despesa_id'),branch(r)&&'Unidade '+branch(r));m.icon='bi-receipt';m.amount=n(r,'valor_total','total','valor');m.metrics.push(f(profile==='expense'?'Valor total':'Valor do item',m.amount,'money'));addD('Data',['data_solicitacao','data'],'date');addD('Plano de contas',['plano_contas','planoconta_descr']);addD('Departamento',['usu_departamento','dep_nome']);addD('Sequência',['seq']);const st=statusText(r);if(st)tag(st==='1'?'Em digitação':st,'neutral');break;}
 case 'payment':case 'parcel':{
  const contract=title('contrato_id','id'),parcel=title('cp_parcela','parcela'),amount=n(r,'calc_valor_pagar','valor_total','cp_valor','valor');m.title=profile==='parcel'?'Parcela '+(parcel||'—'):(title('fornecedor','favorecido','descricao','dep_nome')||'Contrato '+contract);m.subtitle=combine(contract&&'Contrato '+contract,title('tipo'),title('dep_nome'));m.icon='bi-cash-stack';m.amount=amount;m.metrics.push(f(profile==='parcel'?'Valor a pagar':'Valor total',amount,'money'));if(profile==='parcel')addM('Valor da parcela',['cp_valor'],'money');addD('Vencimento',['cp_dt_vencimento','data_vencimento'],'date');const st=statusText(r);if(st)tag(st,'neutral');break;}
 case 'doc':{
  m.title=title('historico','obs','descricao','tipo_htn')||'Documento '+title('id_htn','id');m.subtitle=combine(title('id_htn','id')&&'Nº '+title('id_htn','id'),branch(r)&&'Filial '+branch(r));m.icon='bi-file-earmark-text';m.amount=n(r,'total','valor_total','valor');m.metrics.push(f('Valor total',m.amount,'money'));addD('Tipo',['tipo_htn','tipo']);addD('Data',['data','data_movimento'],'date');const st=statusText(r);if(st)tag(st,'neutral');break;}
 case 'campaign':{
  const code=title('codigo_promocao','codigo','promocao_id','id');m.title=title('descricao','promocao_descr','nome')||'Campanha '+code;m.subtitle=code?'Campanha '+code:'';m.icon='bi-tags';addD('Início',['data_inicio','data_inicial'],'date');addD('Validade',['data_final','data_fim'],'date');const typ=title('tipo');if(typ)tag(typ==='B'?'BIP':typ==='P'?'Promoção':typ);break;}
 case 'insurance':m.title=title('tipo_descr','descricao','nome')||'Produto financeiro';m.icon='bi-shield-check';addD('Código',['tipo_id','id','codigo']);addM('Valor',['valor','preco'],'money');addD('Descrição',['descricao']);break;
 default:return null;
 }
 m.title=m.title||'Registro '+(index+1);m.metrics=available(m.metrics);m.details=available(m.details);m.bars=m.bars.filter(Boolean);
 return m;
};
function sumAll(list,fn){let a=list.map(fn);return a.length&&a.every(v=>v!==null&&Number.isFinite(v))?a.reduce((x,y)=>x+y,0):null;}
function summary(profile,list){
 const models=list.map((r,i)=>model(profile,r,i));let out=[];
 if(['seller','sales','diary'].includes(profile)){
  const a=sumAll(list,actual),b=sumAll(list,meta);out.push(f(profile==='seller'?'Total em vendas':'Total realizado',a,'money'),f('Total de metas',b,'money'));
  if(profile==='seller'){const statuses=list.map(r=>goalState(r,progress(r))),projections=list.map(projectionState);if(statuses.length&&statuses.every(s=>s!==null))out.push(f('Vendedores com meta batida',statuses.filter(Boolean).length,'number','bi-trophy-fill'));if(projections.length&&projections.every(s=>s!==null))out.push(f('Vendedores que projetam meta',projections.filter(Boolean).length,'number','bi-graph-up-arrow'));}
  if(profile==='diary'){const bal=sumAll(list,r=>n(r,'valor_saldo','saldo','saldo_meta'));out.push(f('Saldo total informado',bal,'money'));}
  if(a!==null&&b!==null&&b>0)out.push(f('Atingimento geral',ratio(a,b),'percent'));
 }else if(['top-region','top-branch'].includes(profile)){
  const a=sumAll(list,r=>n(r,'vend_ativos','vendedores_ativos','total_vendedores')),b=sumAll(list,r=>n(r,'atingiu_meta','total_metas_batidas','metas_batidas')),c=sumAll(list,r=>n(r,'projeta_meta','vendedores_projetam_meta'));
  out.push(f('Vendedores ativos',a,'number'),f('Metas batidas',b,'number'),f('Projetam meta',c,'number'),f('Atingimento',ratio(b,a),'percent'));
 }else if(['top-product','zero-product'].includes(profile)){
  out.push(f('Unidades em estoque',sumAll(list,r=>n(r,'qtd_estoque','estoque_qtde','estoque_qt','estoque')),'number'),f('Unidades vendidas',sumAll(list,r=>n(r,'qtd_vendas','quantidade_vendida')),'number'));
 }else if(['expense','expense-item','parcel','doc'].includes(profile))out.push(f(profile==='parcel'?'Total a pagar':'Total dos registros',sumAll(models,m=>m?.amount??null),'money'));
 return available(out);
}
function nps(list){
 // Contabilizar os grupos internos uma só vez, inclusive quando o servidor omite grupos sem notas.
 let hasGroups=false;
 const expanded=list.flatMap(r=>{
  let sub=r?.nps_classificacao;
  if(typeof sub==='string'&&/^\s*[\[{]/.test(sub)){try{sub=JSON.parse(sub)}catch{}}
  const entries=Array.isArray(sub)?sub:sub?.listHelper;
  if(!Array.isArray(entries))return [r];
  hasGroups=true;
  return entries.filter(x=>x&&typeof x==='object');
 });
 if(hasGroups)list=expanded;

 let counts={P:null,N:null,D:null},total=null,reported=null;
 const direct=list.some(r=>['promotores','neutros','detratores','respondentesTotal','respondentes_total'].some(k=>!missing(r[k])));
 if(direct){
  counts={P:sumAll(list,r=>n(r,'promotores')),N:sumAll(list,r=>n(r,'neutros')),D:sumAll(list,r=>n(r,'detratores'))};
  total=sumAll(list,r=>n(r,'respondentesTotal','respondentes_total','total_respostas'));
 }else{
  let recognized=false;const c={P:0,N:0,D:0};
  for(const r of list){const cls=norm(t(r,'classificacao','nps_classificacao','tipo'));const score=n(r,'nota','score');let k=cls.startsWith('p')?'P':cls.startsWith('n')?'N':cls.startsWith('d')?'D':score!==null&&score>=0&&score<=10?(score>=9?'P':score>=7?'N':'D'):null;if(!k)continue;const qty=n(r,'total','quantidade','qtd','total_respostas')??(score!==null?1:null);if(qty===null)continue;c[k]+=qty;recognized=true;}
  if(recognized||(hasGroups&&!list.length))counts=c;
 }
 if(total===null&&Object.values(counts).every(x=>x!==null))total=counts.P+counts.N+counts.D;
 if(list.length===1)reported=n(list[0],'nps','nps_valor','resultado_nps','score_nps');
 const score=reported??(total!==null&&total>0&&counts.P!==null&&counts.D!==null?(counts.P-counts.D)/total*100:null);
 return {counts,total,score};
}
const api={model,summary,nps,scalar,num,pct,pt,brl,ptext,dateBr,pick,text,missing,sumAll};
g.HTNInsights=Object.freeze(api);if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);

;
} catch(error) {
window.HTNStartup.fail('insights.js');
console.error('[HTN] Falha no componente:', 'insights.js',error?.name||'Error');
return;
} finally {window.HTNStartup.end();}
window.HTNStartup.begin('consulta-data.js');
try {
(() => {
  'use strict';

  const $esc = value => String(value ?? '').replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
  const first = (obj, keys, fallback = '') => {
    if (!obj || typeof obj !== 'object') return fallback;
    for (const key of keys) {
      const v = obj[key];
      if (v !== undefined && v !== null && String(v).trim() !== '') return v;
    }
    return fallback;
  };
  const n = value => {
    const x = Number(String(value ?? '').replace(',', '.'));
    return Number.isFinite(x) ? x : null;
  };
  const money = value => {
    const x = n(value);
    if (x === null) return value == null || value === '' ? '—' : $esc(value);
    return x.toLocaleString('pt-BR', { style:'currency', currency:'BRL' });
  };
  const pct = value => {
    const x = n(value);
    if (x === null) return null;
    return Math.abs(x) <= 2 ? x * 100 : x;
  };
  const dateBR = value => {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return $esc(value);
    return d.toLocaleDateString('pt-BR');
  };
  const unwrap = data => {
    if (Array.isArray(data)) return data;
    if (!data || typeof data !== 'object') return [];
    // A API antiga usa com frequência wrappers no estilo { ownsObjects:true, listHelper:[...] }.
    for (const key of ['listHelper','data','rows','result','results','resultado','resultados','items','itens','records','registros','payload','content','list','lista','objects','collection']) {
      if (Array.isArray(data[key])) return data[key];
      if (data[key] && typeof data[key] === 'object') {
        const nested = unwrap(data[key]);
        if (nested.length) return nested;
      }
    }
    // Último fallback: encontra a maior lista aninhada sem transformar o wrapper inteiro em uma linha falsa.
    const arrays = Object.values(data).filter(Array.isArray).sort((a,b)=>b.length-a.length);
    if (arrays.length) return arrays[0];
    for (const value of Object.values(data)) {
      if (value && typeof value === 'object') {
        const nested = unwrap(value);
        if (nested.length) return nested;
      }
    }
    return [];
  };
  const rowsOrOne = data => {
    const rows = unwrap(data);
    if (rows.length) return rows;
    if (data && typeof data === 'object' && !Array.isArray(data)) return [data];
    return [];
  };
  const imageOf = row => first(row, [
    'produto_imagem','produto_foto','imagem','foto','url_imagem','imagem_url','foto_url','produto_caminhofoto','caminho_foto'
  ]);
  const absoluteImage = src => {
    const s = String(src || '').trim();
    if (!s) return '';
    if (/^(https?:|data:image|blob:)/i.test(s)) return s;
    return '';
  };
  const productCode = row => first(row, ['produto_cod','cod_produto','produto_codigo','codigo','id']);
  const barcode = row => first(row, ['produto_codbarravenda','codigo_barras','codbarra','ean','barcode']);
  const description = row => first(row, ['produto_descr','produto_descricao','descricao','desc_produto','descr','nome','produto_nome'],'Produto');
  const brand = row => first(row, ['marca_descr','marca_descricao','marca_nome','produto_marca','marca','grupo','departamento','marca_cod']);
  const model = row => first(row, ['modelo_descr','modelo_descricao','modelo','genero_descr','genero']);
  const line = row => first(row, ['linha_descr','linha_descricao','linha','categoria_descr','categoria']);
  const color = row => first(row, ['produto_cor','cor_descr','cor_descricao','cor']);
  const scalarFirst = (obj, keys, fallback = '') => {
    if (!obj || typeof obj !== 'object') return fallback;
    for (const key of keys) {
      const v = obj[key];
      if (v !== undefined && v !== null && typeof v !== 'object' && String(v).trim() !== '') return v;
    }
    return fallback;
  };
  const size = row => scalarFirst(row, ['estoque_num','produto_tamanho','tamanho','numero','numeracao','num','grade_num','grade']);
  const stock = row => scalarFirst(row, ['estoque_qtde','estoque_qt','qtd_estoque','produto_estoque_qt','estoque_quantidade','saldo','quantidade_estoque','saldo_estoque','qtd_disponivel','quantidade_disponivel','produto_qtd','quantidade','qtd']);

  const GRADE_CONTAINER_KEYS = ['estoque','estoques','estoque_grade','estoque_grades','grade','grades','numeracoes','numeracao','tamanhos','variacoes','estoque_numeracao','estoque_por_numeracao','saldo_grade'];
  const looksLikeSizeKey = key => /^\s*(?:n[ºo.]?\s*)?[a-z0-9][a-z0-9 .\/-]{0,10}\s*$/i.test(String(key || ''));
  const normalizeGradeItem = (item, parent = {}, keyHint = '') => {
    if (item === null || item === undefined) return [];
    if (typeof item !== 'object') {
      return keyHint && looksLikeSizeKey(keyHint) ? [{...parent, estoque_num:keyHint, estoque_qt:item}] : [];
    }
    if (Array.isArray(item)) return item.flatMap((v,i)=>normalizeGradeItem(v,parent,String(i)));

    const directSize = size(item);
    const directQty = stock(item);
    if (directSize !== '' || directQty !== '') return [{...parent, ...item, estoque_num:directSize || keyHint, estoque_qt:directQty}];

    const numArray = item.estoque_num;
    const qtyArray = item.estoque_qtde ?? item.estoque_qt;
    if (Array.isArray(numArray) && Array.isArray(qtyArray)) {
      return numArray.map((num,i)=>({...parent, estoque_num:num, estoque_qt:qtyArray[i] ?? 0}));
    }

    const entries = Object.entries(item);
    const mapped = entries.filter(([k,v]) => looksLikeSizeKey(k) && (typeof v !== 'object' || v === null));
    if (mapped.length && mapped.length >= Math.max(1, Math.floor(entries.length * .6))) {
      return mapped.map(([k,v])=>({...parent, estoque_num:k.replace(/^n[ºo.]?\s*/i,''), estoque_qt:v}));
    }

    const nested = [];
    for (const [k,v] of entries) {
      if (GRADE_CONTAINER_KEYS.includes(k) || Array.isArray(v) || (v && typeof v === 'object')) {
        nested.push(...normalizeGradeItem(v,parent,k));
      }
    }
    return nested;
  };

  const gradeRowsFromProducts = rows => {
    const out = [];
    for (const row of rows || []) {
      if (!row || typeof row !== 'object') continue;
      if (size(row) !== '' && stock(row) !== '') out.push(row);

      // TFRCONSULTAPRODUTO legacy response: estoque.listHelper[]
      if (row.estoque && Array.isArray(row.estoque.listHelper)) {
        row.estoque.listHelper.forEach(item => {
          if (!item || typeof item !== 'object') return;
          out.push({
            ...row,
            ...item,
            estoque: undefined,
            estoque_num: item.estoque_num,
            estoque_qtde: item.estoque_qtde ?? 0,
            produto_grade: item.produto_grade ?? row.produto_grade
          });
        });
      }

      if (Array.isArray(row.estoque_num) && (Array.isArray(row.estoque_qtde) || Array.isArray(row.estoque_qt))) {
        const qtyList = Array.isArray(row.estoque_qtde) ? row.estoque_qtde : row.estoque_qt;
        row.estoque_num.forEach((num,i)=>out.push({...row, estoque_num:num, estoque_qtde:qtyList[i] ?? 0, estoque:undefined}));
      }

      for (const key of GRADE_CONTAINER_KEYS) {
        const value = row[key];
        if (value && typeof value === 'object') {
          out.push(...normalizeGradeItem(value, {...row, estoque:undefined, estoques:undefined, grade:undefined, grades:undefined}, ''));
        }
      }
    }

    const unique = [];
    const seen = new Set();
    for (const row of out) {
      const num = String(size(row) ?? '').trim();
      const qty = n(stock(row));
      if (!num || qty === null) continue;
      const key = [productCode(row), filial(row), first(row,['produto_grade','grade_cod','grade_codigo']), color(row), num, qty].map(v=>String(v ?? '')).join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push({...row, estoque_num:num, estoque_qtde:qty});
    }
    return unique.sort((a,b)=>String(size(a)).localeCompare(String(size(b)),'pt-BR',{numeric:true,sensitivity:'base'}));
  };

  const productStockTotal = row => {
    const grades = gradeRowsFromProducts([row]);
    if (grades.length) return grades.reduce((sum,g)=>sum+(n(stock(g)) || 0),0);
    const direct = n(stock(row));
    return direct;
  };
  const price = row => first(row, ['listaitem_prvenda','preco_venda','produto_prvenda','produto_preco','preco','vl_produto','valor_venda','valor']);
  const promo = row => first(row, ['listaitem_prpromo','preco_promocional','preco_promo','produto_prpromo','valor_promocional']);
  const similarity = row => first(row, ['similaridade','score','percentual','porcentagem','proximidade']);
  const filial = row => first(row, ['filial_cod','cod_filial','filial_codigo','loja_cod','loja_codigo','filial','loja']);
  const filialName = row => first(row, ['filial_fantasia','filial_nome','filial_descr','filial_descricao','loja_nome','nome_filial','fantasia']);
  const rowsForFilial = (rows, activeFilial='') => {
    const wanted = String(activeFilial || '').trim();
    if (!wanted) return rows || [];
    const list = rows || [];
    const explicit = list.filter(row => String(filial(row) || '').trim() !== '');
    // Se a API identifica as filiais, nunca mistura estoque de outra loja.
    if (explicit.length) return list.filter(row => String(filial(row) || '').trim() === wanted);
    // Quando a rota /produto já veio filtrada por filial e não repete filial_cod em cada linha, preserva o retorno.
    return list;
  };


window.HTNConsultaData={gradeRowsFromProducts,rowsOrOne,productCode,barcode,description,brand,model,line,color,size,stock,price,promo,filial,filialName,rowsForFilial,productStockTotal};
})();

;
} catch(error) {
window.HTNStartup.optionalFailure('consulta-data.js');
} finally {window.HTNStartup.end();}
window.HTNStartup.begin('sales-hour.js');
try {
/* Daily sales models and public question data adapter, scoped to the same
   original HTN analytical report. No unrestricted query or bearer forwarding. */
(function(g){
'use strict';
const I=g.HTNInsights||(typeof require==='function'?require('./insights.js'):null);
const base='http://dashboard.htn.com.br:3000/api/public/card/b335f2bd-16b1-41cc-b9a2-e61b3c14ec7c';
const k=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const aliases={
 code:['cod_vendedor','vendedor_cod','codigo_vendedor','codigo_vendas','cod_vendas','cod_venda','vendedor_id','cód. vendedor','cod vendedor','código vendas','cód. vendas','codvend','codven','vendedor código','id_vendedor'],
 name:['vendedor_nome','nome_vendedor','nome_vend','vendedor','vendedor(a)','nome','colaborador','nome_colaborador','nome_funcionario','consultor'],
 branch:['filial_cod','cod_filial','codigo_filial','filial','loja_cod','cod_loja','loja'],
 date:['data_atual','data_venda','data_movimento','ref_data','data_referencia','dia','data','data_hora','datahora'],
 hour:['hora','hora_venda','horario','faixa_hora','hora_descr','hora_inicial','hr_venda','hora_inicio','horas','data_hora','datahora','faixa_horaria'],
 sales:['valor_total_vendas','total_vendas','valor_vendas','valor_venda','vlr_vendas','vlr_venda','valor_liquido','venda_liquida','total_liquido','valor_realizado','realizado','faturamento','total_vendido','valor_total','valor vendido','vlr_total','vendas_r$','vendas valor','vendas líquidas','valor das vendas','vendas (r$)','total em vendas','valor vendido r$','venda_valor','total (r$)','total de vendas'],
 items:['qtd_itens_vendidos','qtde_itens_vendidos','quantidade_itens_vendidos','itens_vendidos','itens vendidos','total_itens','qtd_itens','qtde_itens','quantidade_itens','itens','peças vendidas','pecas_vendidas','qtd_pecas','qtde_pecas','quantidade_peças','qtd_produtos','quantidade_produtos','qtde_vendida','quantidade_vendida','qtd_vendida','qtd_itens_venda','qt_venda','quantidade de itens vendidos','qtd de itens','qtd itens vendidos','itens venda','itens de venda','qtde_itens_venda'],
 exchanges:['qtd_trocas','qtde_trocas','quantidade_trocas','quantidade_de_trocas','total_trocas','trocas','qtd_troca','qtde_troca','quantidade_troca','trocas_realizadas','numero_trocas','qt_troca','nº trocas','quantidade de trocas','quantidade de trocas feitas','qtd de trocas','qtde de trocas'],
 transactions:['qtd_cupons','qtde_cupons','cupons','qtd_vendas','qtde_vendas','quantidade_vendas','num_vendas','nro_vendas','vendas realizadas','número de vendas','numero_vendas','total_cupons','qtd_atendimentos'],
 totalLabel:['tipo','descricao','label','grupo','nivel','linha','categoria','resumo','tipo_linha'],
 storeSales:['total_vendas_loja','total_vendas_filial','vendas_loja','vendas_filial','total_da_loja','total_filial','total_loja','valor_total_loja','total_geral_vendas','valor_vendas_loja'],
 storeItems:['total_itens_loja','total_itens_filial','itens_loja','itens_filial'],
 storeExchanges:['total_trocas_loja','total_trocas_filial','trocas_loja','trocas_filial'],
 storeTransactions:['total_cupons_loja','total_cupons_filial','qtd_vendas_loja']
};
const map=r=>new Map(Object.entries(r||{}).map(([a,b])=>[k(a),b]));
function read(m,names,converter=I.text){for(const alias of names){const v=converter(m.get(k(alias)));if(v!==null&&v!==undefined&&v!=='')return v;}return converter===I.num?null:'';}
function cleanDate(v){const s=String(v||'').trim();let m=s.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/);if(m)return m[1]+'-'+m[2]+'-'+m[3];m=s.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:$|\s)/);return m?m[3]+'-'+m[2]+'-'+m[1]:'';}
function hourOf(v){const s=String(v??'').trim();let m=s.match(/^(?:\d{4}-\d{2}-\d{2}[T ])?(\d{1,2})(?::\d{2}(?::\d{2})?|\s*h(?:oras?)?)?(?:\s*[-–].*|Z|[+-]\d{2}:\d{2})?$/i);return m&&Number(m[1])<24?Number(m[1]):null;}
function normalized(r){const m=map(r);const text=n=>read(m,aliases[n]),num=n=>read(m,aliases[n],I.num);let name=text('name'),code=text('code'),label=text('totalLabel');const total=/^(?:total(?:geral|daloja|dafilial|loja|filial)?|geral|todos|todas|somatotal)$/.test(k(name||label))||/^(?:totalgeral|totaldaloja|totaldafilial|totalfilial|totalloja)$/.test(k(label));if(total){name='';code='';}
return {code,name,branch:text('branch'),date:cleanDate(text('date')),hour:hourOf(text('hour')),sales:num('sales'),items:num('items'),exchanges:num('exchanges'),transactions:num('transactions'),storeSales:num('storeSales'),storeItems:num('storeItems'),storeExchanges:num('storeExchanges'),storeTransactions:num('storeTransactions'),total};}
function rowsFrom(result){if(result?.error||result?.status==='failed'||result?.status==='error')throw Error('Não foi possível consultar as vendas.');let r=result?.data??result;if(Array.isArray(r)){if(r.every(x=>x&&typeof x==='object'&&!Array.isArray(x)))return r;throw Error('Formato de vendas indisponível.');}
 if(r&&Array.isArray(r.rows)){const cols=r.cols||r.columns;return r.rows.map(row=>{if(row&&typeof row==='object'&&!Array.isArray(row))return row;if(!Array.isArray(row)||!Array.isArray(cols)||row.length!==cols.length)throw Error('Formato de vendas indisponível.');const out=Object.create(null);cols.forEach((c,i)=>{if(typeof c==='string')out[c]=row[i];else for(const name of [c?.name,c?.display_name])if(typeof name==='string'&&name)out[name]=row[i];});return out;});}
 if(r&&Array.isArray(r.listHelper))return r.listHelper;
 if(r&&r.Result)return rowsFrom(r.Result);
 throw Error('Formato de vendas indisponível.');}
const metrics=['sales','items','exchanges','transactions'];
const sum=(arr,key)=>arr.length&&arr.every(x=>typeof x[key]==='number'&&Number.isFinite(x[key]))?arr.reduce((n,x)=>n+x[key],0):null;
const unique=(arr,key)=>{const values=[...new Set(arr.map(x=>x[key]).filter(v=>v!==null))];return values.length===1?values[0]:null;};
function combine(arr){const totals=arr.filter(x=>x.hour===null),hourly=arr.filter(x=>x.hour!==null);let res={};for(const f of metrics){let explicit=unique(totals,f);if(totals.length===1)res[f]=totals[0][f]??sum(hourly,f);else if(totals.length&&!hourly.length)res[f]=sum(totals,f);else if(totals.length&&explicit!==null)res[f]=explicit;else res[f]=sum(hourly,f);}return res;}
function model(result,context,{requireScope=false}={}){
 const raw=rowsFrom(result),truncated=!!(result?.data?.rows_truncated||result?.rows_truncated||result?.data?.truncated||result?.truncated);
 const parsed=raw.map(normalized);
 let list=parsed.filter(r=>(!r.branch||!/^\d+$/.test(r.branch)||Number(r.branch)===Number(context.filial))&&(!r.date||r.date===context.data));
 if(requireScope){list=list.filter(r=>/^\d+$/.test(r.branch)&&Number(r.branch)===Number(context.filial)&&r.date===context.data);}
 const sellerRows=list.filter(x=>x.code||x.name),summaryRows=list.filter(x=>!x.code&&!x.name&&(x.total||x.hour!==null||raw.length===1));
 const namesToCodes=new Map();for(const x of sellerRows){if(x.code&&x.name){const name=k(x.name);if(!namesToCodes.has(name))namesToCodes.set(name,new Set());namesToCodes.get(name).add(x.code);}}
 const groups=new Map();for(const x of sellerRows){const codes=namesToCodes.get(k(x.name));const code=x.code||(codes?.size===1?[...codes][0]:'');const id=code?'c:'+code:'n:'+k(x.name);if(!groups.has(id))groups.set(id,{code,name:x.name,rows:[]});const obj=groups.get(id);if(!obj.name)obj.name=x.name;obj.rows.push(x);}
 const sellers=[...groups.values()].map(o=>({code:o.code,name:o.name,...combine(o.rows)})).sort((a,b)=>(b.sales??-Infinity)-(a.sales??-Infinity)||a.name.localeCompare(b.name,'pt-BR'));
 const hours=[];for(let h=0;h<24;h++){const explicit=summaryRows.filter(x=>x.hour===h),individual=sellerRows.filter(x=>x.hour===h),rows=explicit.length?explicit:individual;if(rows.length){const sales=sum(rows,'sales');hours.push({hour:h,sales,items:sum(rows,'items'),exchanges:sum(rows,'exchanges'),transactions:sum(rows,'transactions')});}}
 const total={};for(const f of metrics){const sk='store'+f[0].toUpperCase()+f.slice(1),store=unique(list,sk),explicit=summaryRows.find(x=>x.hour===null&&x[f]!==null);total[f]=store??explicit?.[f]??(!truncated?(sellers.length?sum(sellers,f):sum(hours,f)):null);}
 return {sellers,hours,total,truncated,rawCount:raw.length,recognized:list.some(r=>metrics.some(f=>r[f]!==null)||r.storeSales!==null),rejected:raw.length-list.length};
}
function parameters(meta,ctx){const required={data_atual:ctx.data,filial_cod:ctx.filial,cod_usuario:ctx.user},out=[];
 const declared=Array.isArray(meta?.parameters)?meta.parameters:[],tags=meta?.dataset_query?.native?.['template-tags']||meta?.dataset_query?.native?.template_tags||{};
 for(const [slug,value] of Object.entries(required)){
  const p=declared.find(x=>k(x?.slug||x?.name)===k(slug)||Array.isArray(x?.target)&&Array.isArray(x.target[1])&&k(x.target[1][1])===k(slug));
  const tag=tags[slug]||Object.values(tags).find(t=>k(t?.name)===k(slug));
  const id=p?.id||tag?.id,target=p?.target||(tag&&[tag.type==='dimension'?'dimension':'variable',['template-tag',slug]]);
  if(!id||!Array.isArray(target)||!target.length)throw Error('O painel não disponibilizou os filtros necessários.');
  const type=p?.type||tag?.['widget-type']||tag?.widget_type||(tag?.type==='date'?'date/single':tag?.type==='number'?'number':tag?.type==='text'?'category':'');
  if(!type)throw Error('O painel não disponibilizou os filtros necessários.');
  const v=slug!=='data_atual'&&/^number(?:\/|$)/.test(type)?Number(value):String(value);
  out.push({id:String(id),type,target,value:v});
 }
 return out;
}
async function getJson(url,{fetcher=g.fetch,signal}={}){
 const target=g.HTNGateway?g.HTNGateway.panel(url):url;
 if(!target)throw Error('Painel de vendas não disponibilizado por HTTPS.');
 const res=await fetcher(target,{method:'GET',headers:{Accept:'application/json'},credentials:'omit',cache:'no-store',redirect:'error',signal});
 if(!res.ok){const e=Error('Não foi possível consultar as vendas.');e.status=res.status;throw e;}
 if(res.url&&new URL(res.url).origin!==new URL(target).origin)throw Error('Endereço de vendas indisponível.');
 return JSON.parse(await res.text());
}
async function query(ctx,{fetcher=g.fetch,signal,valid=()=>true}={}){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(ctx.data)||!/^\d+$/.test(String(ctx.filial))||!/^\d+$/.test(String(ctx.user))||!valid())throw Error('Confira a filial e a data.');
 const meta=await getJson(base,{fetcher,signal});if(!valid())throw Error('Consulta encerrada.');
 const params=parameters(meta,ctx);const url=base+'/query?parameters='+encodeURIComponent(JSON.stringify(params));
 const result=await getJson(url,{fetcher,signal});if(!valid())throw Error('Consulta encerrada.');
 return model(result,ctx);
}
const obj={model,rowsFrom,parameters,query,cleanDate,hourOf};g.HTNSalesHour=obj;if(typeof module!=='undefined')module.exports=obj;
})(typeof window!=='undefined'?window:globalThis);

;
} catch(error) {
window.HTNStartup.optionalFailure('sales-hour.js');
} finally {window.HTNStartup.end();}
window.HTNStartup.begin('bip-reader.js');
try {
/*! @zxing/library 0.21.3, ZXing Authors, Apache-2.0. Bundled and minified for HTN. License: ../licenses/ZXing-Apache-2.0.txt */
(()=>{var $;(function(e){e[e.OTHER=0]="OTHER",e[e.PURE_BARCODE=1]="PURE_BARCODE",e[e.POSSIBLE_FORMATS=2]="POSSIBLE_FORMATS",e[e.TRY_HARDER=3]="TRY_HARDER",e[e.CHARACTER_SET=4]="CHARACTER_SET",e[e.ALLOWED_LENGTHS=5]="ALLOWED_LENGTHS",e[e.ASSUME_CODE_39_CHECK_DIGIT=6]="ASSUME_CODE_39_CHECK_DIGIT",e[e.ENABLE_CODE_39_EXTENDED_MODE=7]="ENABLE_CODE_39_EXTENDED_MODE",e[e.ASSUME_GS1=8]="ASSUME_GS1",e[e.RETURN_CODABAR_START_END=9]="RETURN_CODABAR_START_END",e[e.NEED_RESULT_POINT_CALLBACK=10]="NEED_RESULT_POINT_CALLBACK",e[e.ALLOWED_EAN_EXTENSIONS=11]="ALLOWED_EAN_EXTENSIONS"})($||($={}));var D=$;function bt(e,t){var r=Object.setPrototypeOf;r?r(e,t):e.__proto__=t}function Mt(e,t){t===void 0&&(t=e.constructor);var r=Error.captureStackTrace;r&&r(e,t)}var Bt=(function(){var e=function(r,n){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(o,i){o.__proto__=i}||function(o,i){for(var a in i)Object.prototype.hasOwnProperty.call(i,a)&&(o[a]=i[a])},e(r,n)};return function(t,r){if(typeof r!="function"&&r!==null)throw new TypeError("Class extends value "+String(r)+" is not a constructor or null");e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),lt=(function(e){Bt(t,e);function t(r,n){var o=this.constructor,i=e.call(this,r,n)||this;return Object.defineProperty(i,"name",{value:o.name,enumerable:!1,configurable:!0}),bt(i,o.prototype),Mt(i),i}return t})(Error);var kt=(function(){var e=function(t,r){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(n,o){n.__proto__=o}||function(n,o){for(var i in o)o.hasOwnProperty(i)&&(n[i]=o[i])},e(t,r)};return function(t,r){e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),Lt=(function(e){kt(t,e);function t(r){r===void 0&&(r=void 0);var n=e.call(this,r)||this;return n.message=r,n}return t.prototype.getKind=function(){var r=this.constructor;return r.kind},t.kind="Exception",t})(lt),b=Lt;var zt=(function(){var e=function(t,r){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(n,o){n.__proto__=o}||function(n,o){for(var i in o)o.hasOwnProperty(i)&&(n[i]=o[i])},e(t,r)};return function(t,r){e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),Gt=(function(e){zt(t,e);function t(){return e!==null&&e.apply(this,arguments)||this}return t.getFormatInstance=function(){return new t},t.kind="FormatException",t})(b),T=Gt;var jt=function(e){var t=typeof Symbol=="function"&&Symbol.iterator,r=t&&e[t],n=0;if(r)return r.call(e);if(e&&typeof e.length=="number")return{next:function(){return e&&n>=e.length&&(e=void 0),{value:e&&e[n++],done:!e}}};throw new TypeError(t?"Object is not iterable.":"Symbol.iterator is not defined.")},C;(function(e){e[e.Cp437=0]="Cp437",e[e.ISO8859_1=1]="ISO8859_1",e[e.ISO8859_2=2]="ISO8859_2",e[e.ISO8859_3=3]="ISO8859_3",e[e.ISO8859_4=4]="ISO8859_4",e[e.ISO8859_5=5]="ISO8859_5",e[e.ISO8859_6=6]="ISO8859_6",e[e.ISO8859_7=7]="ISO8859_7",e[e.ISO8859_8=8]="ISO8859_8",e[e.ISO8859_9=9]="ISO8859_9",e[e.ISO8859_10=10]="ISO8859_10",e[e.ISO8859_11=11]="ISO8859_11",e[e.ISO8859_13=12]="ISO8859_13",e[e.ISO8859_14=13]="ISO8859_14",e[e.ISO8859_15=14]="ISO8859_15",e[e.ISO8859_16=15]="ISO8859_16",e[e.SJIS=16]="SJIS",e[e.Cp1250=17]="Cp1250",e[e.Cp1251=18]="Cp1251",e[e.Cp1252=19]="Cp1252",e[e.Cp1256=20]="Cp1256",e[e.UnicodeBigUnmarked=21]="UnicodeBigUnmarked",e[e.UTF8=22]="UTF8",e[e.ASCII=23]="ASCII",e[e.Big5=24]="Big5",e[e.GB18030=25]="GB18030",e[e.EUC_KR=26]="EUC_KR"})(C||(C={}));var Wt=(function(){function e(t,r,n){for(var o,i,a=[],f=3;f<arguments.length;f++)a[f-3]=arguments[f];this.valueIdentifier=t,this.name=n,typeof r=="number"?this.values=Int32Array.from([r]):this.values=r,this.otherEncodingNames=a,e.VALUE_IDENTIFIER_TO_ECI.set(t,this),e.NAME_TO_ECI.set(n,this);for(var u=this.values,s=0,h=u.length;s!==h;s++){var c=u[s];e.VALUES_TO_ECI.set(c,this)}try{for(var p=jt(a),l=p.next();!l.done;l=p.next()){var v=l.value;e.NAME_TO_ECI.set(v,this)}}catch(d){o={error:d}}finally{try{l&&!l.done&&(i=p.return)&&i.call(p)}finally{if(o)throw o.error}}}return e.prototype.getValueIdentifier=function(){return this.valueIdentifier},e.prototype.getName=function(){return this.name},e.prototype.getValue=function(){return this.values[0]},e.getCharacterSetECIByValue=function(t){if(t<0||t>=900)throw new T("incorect value");var r=e.VALUES_TO_ECI.get(t);if(r===void 0)throw new T("incorect value");return r},e.getCharacterSetECIByName=function(t){var r=e.NAME_TO_ECI.get(t);if(r===void 0)throw new T("incorect value");return r},e.prototype.equals=function(t){if(!(t instanceof e))return!1;var r=t;return this.getName()===r.getName()},e.VALUE_IDENTIFIER_TO_ECI=new Map,e.VALUES_TO_ECI=new Map,e.NAME_TO_ECI=new Map,e.Cp437=new e(C.Cp437,Int32Array.from([0,2]),"Cp437"),e.ISO8859_1=new e(C.ISO8859_1,Int32Array.from([1,3]),"ISO-8859-1","ISO88591","ISO8859_1"),e.ISO8859_2=new e(C.ISO8859_2,4,"ISO-8859-2","ISO88592","ISO8859_2"),e.ISO8859_3=new e(C.ISO8859_3,5,"ISO-8859-3","ISO88593","ISO8859_3"),e.ISO8859_4=new e(C.ISO8859_4,6,"ISO-8859-4","ISO88594","ISO8859_4"),e.ISO8859_5=new e(C.ISO8859_5,7,"ISO-8859-5","ISO88595","ISO8859_5"),e.ISO8859_6=new e(C.ISO8859_6,8,"ISO-8859-6","ISO88596","ISO8859_6"),e.ISO8859_7=new e(C.ISO8859_7,9,"ISO-8859-7","ISO88597","ISO8859_7"),e.ISO8859_8=new e(C.ISO8859_8,10,"ISO-8859-8","ISO88598","ISO8859_8"),e.ISO8859_9=new e(C.ISO8859_9,11,"ISO-8859-9","ISO88599","ISO8859_9"),e.ISO8859_10=new e(C.ISO8859_10,12,"ISO-8859-10","ISO885910","ISO8859_10"),e.ISO8859_11=new e(C.ISO8859_11,13,"ISO-8859-11","ISO885911","ISO8859_11"),e.ISO8859_13=new e(C.ISO8859_13,15,"ISO-8859-13","ISO885913","ISO8859_13"),e.ISO8859_14=new e(C.ISO8859_14,16,"ISO-8859-14","ISO885914","ISO8859_14"),e.ISO8859_15=new e(C.ISO8859_15,17,"ISO-8859-15","ISO885915","ISO8859_15"),e.ISO8859_16=new e(C.ISO8859_16,18,"ISO-8859-16","ISO885916","ISO8859_16"),e.SJIS=new e(C.SJIS,20,"SJIS","Shift_JIS"),e.Cp1250=new e(C.Cp1250,21,"Cp1250","windows-1250"),e.Cp1251=new e(C.Cp1251,22,"Cp1251","windows-1251"),e.Cp1252=new e(C.Cp1252,23,"Cp1252","windows-1252"),e.Cp1256=new e(C.Cp1256,24,"Cp1256","windows-1256"),e.UnicodeBigUnmarked=new e(C.UnicodeBigUnmarked,25,"UnicodeBigUnmarked","UTF-16BE","UnicodeBig"),e.UTF8=new e(C.UTF8,26,"UTF8","UTF-8"),e.ASCII=new e(C.ASCII,Int32Array.from([27,170]),"ASCII","US-ASCII"),e.Big5=new e(C.Big5,28,"Big5"),e.GB18030=new e(C.GB18030,29,"GB18030","GB2312","EUC_CN","GBK"),e.EUC_KR=new e(C.EUC_KR,30,"EUC_KR","EUC-KR"),e})(),M=Wt;var Xt=(function(){var e=function(t,r){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(n,o){n.__proto__=o}||function(n,o){for(var i in o)o.hasOwnProperty(i)&&(n[i]=o[i])},e(t,r)};return function(t,r){e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),Ht=(function(e){Xt(t,e);function t(){return e!==null&&e.apply(this,arguments)||this}return t.kind="UnsupportedOperationException",t})(b),H=Ht;var Kt=(function(){function e(){}return e.decode=function(t,r){var n=this.encodingName(r);return this.customDecoder?this.customDecoder(t,n):typeof TextDecoder>"u"||this.shouldDecodeOnFallback(n)?this.decodeFallback(t,n):new TextDecoder(n).decode(t)},e.shouldDecodeOnFallback=function(t){return!e.isBrowser()&&t==="ISO-8859-1"},e.encode=function(t,r){var n=this.encodingName(r);return this.customEncoder?this.customEncoder(t,n):typeof TextEncoder>"u"?this.encodeFallback(t):new TextEncoder().encode(t)},e.isBrowser=function(){return typeof window<"u"&&{}.toString.call(window)==="[object Window]"},e.encodingName=function(t){return typeof t=="string"?t:t.getName()},e.encodingCharacterSet=function(t){return t instanceof M?t:M.getCharacterSetECIByName(t)},e.decodeFallback=function(t,r){var n=this.encodingCharacterSet(r);if(e.isDecodeFallbackSupported(n)){for(var o="",i=0,a=t.length;i<a;i++){var f=t[i].toString(16);f.length<2&&(f="0"+f),o+="%"+f}return decodeURIComponent(o)}if(n.equals(M.UnicodeBigUnmarked))return String.fromCharCode.apply(null,new Uint16Array(t.buffer));throw new H("Encoding "+this.encodingName(r)+" not supported by fallback.")},e.isDecodeFallbackSupported=function(t){return t.equals(M.UTF8)||t.equals(M.ISO8859_1)||t.equals(M.ASCII)},e.encodeFallback=function(t){for(var r=btoa(unescape(encodeURIComponent(t))),n=r.split(""),o=[],i=0;i<n.length;i++)o.push(n[i].charCodeAt(0));return new Uint8Array(o)},e})(),tt=Kt;var Yt=(function(){function e(){}return e.castAsNonUtf8Char=function(t,r){r===void 0&&(r=null);var n=r?r.getName():this.ISO88591;return tt.decode(new Uint8Array([t]),n)},e.guessEncoding=function(t,r){if(r!=null&&r.get(D.CHARACTER_SET)!==void 0)return r.get(D.CHARACTER_SET).toString();for(var n=t.length,o=!0,i=!0,a=!0,f=0,u=0,s=0,h=0,c=0,p=0,l=0,v=0,d=0,_=0,I=0,A=t.length>3&&t[0]===239&&t[1]===187&&t[2]===191,E=0;E<n&&(o||i||a);E++){var y=t[E]&255;a&&(f>0?(y&128)===0?a=!1:f--:(y&128)!==0&&((y&64)===0?a=!1:(f++,(y&32)===0?u++:(f++,(y&16)===0?s++:(f++,(y&8)===0?h++:a=!1))))),o&&(y>127&&y<160?o=!1:y>159&&(y<192||y===215||y===247)&&I++),i&&(c>0?y<64||y===127||y>252?i=!1:c--:y===128||y===160||y>239?i=!1:y>160&&y<224?(p++,v=0,l++,l>d&&(d=l)):y>127?(c++,l=0,v++,v>_&&(_=v)):(l=0,v=0))}return a&&f>0&&(a=!1),i&&c>0&&(i=!1),a&&(A||u+s+h>0)?e.UTF8:i&&(e.ASSUME_SHIFT_JIS||d>=3||_>=3)?e.SHIFT_JIS:o&&i?d===2&&p===2||I*10>=n?e.SHIFT_JIS:e.ISO88591:o?e.ISO88591:i?e.SHIFT_JIS:a?e.UTF8:e.PLATFORM_DEFAULT_ENCODING},e.format=function(t){for(var r=[],n=1;n<arguments.length;n++)r[n-1]=arguments[n];var o=-1;function i(f,u,s,h,c,p){if(f==="%%")return"%";if(r[++o]!==void 0){f=h?parseInt(h.substr(1)):void 0;var l=c?parseInt(c.substr(1)):void 0,v;switch(p){case"s":v=r[o];break;case"c":v=r[o][0];break;case"f":v=parseFloat(r[o]).toFixed(f);break;case"p":v=parseFloat(r[o]).toPrecision(f);break;case"e":v=parseFloat(r[o]).toExponential(f);break;case"x":v=parseInt(r[o]).toString(l||16);break;case"d":v=parseFloat(parseInt(r[o],l||10).toPrecision(f)).toFixed(0);break}v=typeof v=="object"?JSON.stringify(v):(+v).toString(l);for(var d=parseInt(s),_=s&&s[0]+""=="0"?"0":" ";v.length<d;)v=u!==void 0?v+_:_+v;return v}}var a=/%(-)?(0?[0-9]+)?([.][0-9]+)?([#][0-9]+)?([scfpexd%])/g;return t.replace(a,i)},e.getBytes=function(t,r){return tt.encode(t,r)},e.getCharCode=function(t,r){return r===void 0&&(r=0),t.charCodeAt(r)},e.getCharAt=function(t){return String.fromCharCode(t)},e.SHIFT_JIS=M.SJIS.getName(),e.GB2312="GB2312",e.ISO88591=M.ISO8859_1.getName(),e.EUC_JP="EUC_JP",e.UTF8=M.UTF8.getName(),e.PLATFORM_DEFAULT_ENCODING=e.UTF8,e.ASSUME_SHIFT_JIS=!1,e})(),pt=Yt;var Jt=(function(){function e(t){t===void 0&&(t=""),this.value=t}return e.prototype.enableDecoding=function(t){return this.encoding=t,this},e.prototype.append=function(t){return typeof t=="string"?this.value+=t.toString():this.encoding?this.value+=pt.castAsNonUtf8Char(t,this.encoding):this.value+=String.fromCharCode(t),this},e.prototype.appendChars=function(t,r,n){for(var o=r;r<r+n;o++)this.append(t[o]);return this},e.prototype.length=function(){return this.value.length},e.prototype.charAt=function(t){return this.value.charAt(t)},e.prototype.deleteCharAt=function(t){this.value=this.value.substr(0,t)+this.value.substring(t+1)},e.prototype.setCharAt=function(t,r){this.value=this.value.substr(0,t)+r+this.value.substr(t+1)},e.prototype.substring=function(t,r){return this.value.substring(t,r)},e.prototype.setLengthToZero=function(){this.value=""},e.prototype.toString=function(){return this.value},e.prototype.insert=function(t,r){this.value=this.value.substring(0,t)+r+this.value.substring(t)},e})(),z=Jt;var Zt=(function(){function e(t,r){this.width=t,this.height=r}return e.prototype.getWidth=function(){return this.width},e.prototype.getHeight=function(){return this.height},e.prototype.isCropSupported=function(){return!1},e.prototype.crop=function(t,r,n,o){throw new H("This luminance source does not support cropping.")},e.prototype.isRotateSupported=function(){return!1},e.prototype.rotateCounterClockwise=function(){throw new H("This luminance source does not support rotation by 90 degrees.")},e.prototype.rotateCounterClockwise45=function(){throw new H("This luminance source does not support rotation by 45 degrees.")},e.prototype.toString=function(){for(var t=new Uint8ClampedArray(this.width),r=new z,n=0;n<this.height;n++){for(var o=this.getRow(n,t),i=0;i<this.width;i++){var a=o[i]&255,f=void 0;a<64?f="#":a<128?f="+":a<192?f=".":f=" ",r.append(f)}r.append(`
`)}return r.toString()},e})(),V=Zt;var qt=(function(){var e=function(t,r){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(n,o){n.__proto__=o}||function(n,o){for(var i in o)o.hasOwnProperty(i)&&(n[i]=o[i])},e(t,r)};return function(t,r){e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),Vt=(function(e){qt(t,e);function t(r){var n=e.call(this,r.getWidth(),r.getHeight())||this;return n.delegate=r,n}return t.prototype.getRow=function(r,n){for(var o=this.delegate.getRow(r,n),i=this.getWidth(),a=0;a<i;a++)o[a]=255-(o[a]&255);return o},t.prototype.getMatrix=function(){for(var r=this.delegate.getMatrix(),n=this.getWidth()*this.getHeight(),o=new Uint8ClampedArray(n),i=0;i<n;i++)o[i]=255-(r[i]&255);return o},t.prototype.isCropSupported=function(){return this.delegate.isCropSupported()},t.prototype.crop=function(r,n,o,i){return new t(this.delegate.crop(r,n,o,i))},t.prototype.isRotateSupported=function(){return this.delegate.isRotateSupported()},t.prototype.invert=function(){return this.delegate},t.prototype.rotateCounterClockwise=function(){return new t(this.delegate.rotateCounterClockwise())},t.prototype.rotateCounterClockwise45=function(){return new t(this.delegate.rotateCounterClockwise45())},t})(V),vt=Vt;var Qt=(function(){function e(){}return e.arraycopy=function(t,r,n,o,i){for(;i--;)n[o++]=t[r++]},e.currentTimeMillis=function(){return Date.now()},e})(),P=Qt;var $t=(function(){var e=function(t,r){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(n,o){n.__proto__=o}||function(n,o){for(var i in o)o.hasOwnProperty(i)&&(n[i]=o[i])},e(t,r)};return function(t,r){e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),tr=(function(e){$t(t,e);function t(){return e!==null&&e.apply(this,arguments)||this}return t.kind="IllegalArgumentException",t})(b),R=tr;var rr=(function(){var e=function(t,r){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(n,o){n.__proto__=o}||function(n,o){for(var i in o)o.hasOwnProperty(i)&&(n[i]=o[i])},e(t,r)};return function(t,r){e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),er=(function(e){rr(t,e);function t(r,n,o,i,a,f,u){var s=e.call(this,n,o)||this;if(s.dataWidth=i,s.dataHeight=a,s.left=f,s.top=u,r.BYTES_PER_ELEMENT===4){for(var h=n*o,c=new Uint8ClampedArray(h),p=0;p<h;p++){var l=r[p],v=l>>16&255,d=l>>7&510,_=l&255;c[p]=(v+d+_)/4&255}s.luminances=c}else s.luminances=r;if(i===void 0&&(s.dataWidth=n),a===void 0&&(s.dataHeight=o),f===void 0&&(s.left=0),u===void 0&&(s.top=0),s.left+n>s.dataWidth||s.top+o>s.dataHeight)throw new R("Crop rectangle does not fit within image data.");return s}return t.prototype.getRow=function(r,n){if(r<0||r>=this.getHeight())throw new R("Requested row is outside the image: "+r);var o=this.getWidth();(n==null||n.length<o)&&(n=new Uint8ClampedArray(o));var i=(r+this.top)*this.dataWidth+this.left;return P.arraycopy(this.luminances,i,n,0,o),n},t.prototype.getMatrix=function(){var r=this.getWidth(),n=this.getHeight();if(r===this.dataWidth&&n===this.dataHeight)return this.luminances;var o=r*n,i=new Uint8ClampedArray(o),a=this.top*this.dataWidth+this.left;if(r===this.dataWidth)return P.arraycopy(this.luminances,a,i,0,o),i;for(var f=0;f<n;f++){var u=f*r;P.arraycopy(this.luminances,a,i,u,r),a+=this.dataWidth}return i},t.prototype.isCropSupported=function(){return!0},t.prototype.crop=function(r,n,o,i){return new t(this.luminances,o,i,this.dataWidth,this.dataHeight,this.left+r,this.top+n)},t.prototype.invert=function(){return new vt(this)},t})(V),dt=er;var nr=(function(){function e(t){this.source=t}return e.prototype.getLuminanceSource=function(){return this.source},e.prototype.getWidth=function(){return this.source.getWidth()},e.prototype.getHeight=function(){return this.source.getHeight()},e})(),_t=nr;var or=(function(){var e=function(t,r){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(n,o){n.__proto__=o}||function(n,o){for(var i in o)o.hasOwnProperty(i)&&(n[i]=o[i])},e(t,r)};return function(t,r){e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),ir=(function(e){or(t,e);function t(){return e!==null&&e.apply(this,arguments)||this}return t.kind="IndexOutOfBoundsException",t})(b),At=ir;var ar=(function(){var e=function(t,r){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(n,o){n.__proto__=o}||function(n,o){for(var i in o)o.hasOwnProperty(i)&&(n[i]=o[i])},e(t,r)};return function(t,r){e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),fr=(function(e){ar(t,e);function t(r,n){r===void 0&&(r=void 0),n===void 0&&(n=void 0);var o=e.call(this,n)||this;return o.index=r,o.message=n,o}return t.kind="ArrayIndexOutOfBoundsException",t})(At),rt=fr;var ur=function(e){var t=typeof Symbol=="function"&&Symbol.iterator,r=t&&e[t],n=0;if(r)return r.call(e);if(e&&typeof e.length=="number")return{next:function(){return e&&n>=e.length&&(e=void 0),{value:e&&e[n++],done:!e}}};throw new TypeError(t?"Object is not iterable.":"Symbol.iterator is not defined.")},sr=(function(){function e(){}return e.fill=function(t,r){for(var n=0,o=t.length;n<o;n++)t[n]=r},e.fillWithin=function(t,r,n,o){e.rangeCheck(t.length,r,n);for(var i=r;i<n;i++)t[i]=o},e.rangeCheck=function(t,r,n){if(r>n)throw new R("fromIndex("+r+") > toIndex("+n+")");if(r<0)throw new rt(r);if(n>t)throw new rt(n)},e.asList=function(){for(var t=[],r=0;r<arguments.length;r++)t[r]=arguments[r];return t},e.create=function(t,r,n){var o=Array.from({length:t});return o.map(function(i){return Array.from({length:r}).fill(n)})},e.createInt32Array=function(t,r,n){var o=Array.from({length:t});return o.map(function(i){return Int32Array.from({length:r}).fill(n)})},e.equals=function(t,r){if(!t||!r||!t.length||!r.length||t.length!==r.length)return!1;for(var n=0,o=t.length;n<o;n++)if(t[n]!==r[n])return!1;return!0},e.hashCode=function(t){var r,n;if(t===null)return 0;var o=1;try{for(var i=ur(t),a=i.next();!a.done;a=i.next()){var f=a.value;o=31*o+f}}catch(u){r={error:u}}finally{try{a&&!a.done&&(n=i.return)&&n.call(i)}finally{if(r)throw r.error}}return o},e.fillUint8Array=function(t,r){for(var n=0;n!==t.length;n++)t[n]=r},e.copyOf=function(t,r){return t.slice(0,r)},e.copyOfUint8Array=function(t,r){if(t.length<=r){var n=new Uint8Array(r);return n.set(t),n}return t.slice(0,r)},e.copyOfRange=function(t,r,n){var o=n-r,i=new Int32Array(o);return P.arraycopy(t,r,i,0,o),i},e.binarySearch=function(t,r,n){n===void 0&&(n=e.numberComparator);for(var o=0,i=t.length-1;o<=i;){var a=i+o>>1,f=n(r,t[a]);if(f>0)o=a+1;else if(f<0)i=a-1;else return a}return-o-1},e.numberComparator=function(t,r){return t-r},e})(),K=sr;var cr=(function(){function e(){}return e.numberOfTrailingZeros=function(t){var r;if(t===0)return 32;var n=31;return r=t<<16,r!==0&&(n-=16,t=r),r=t<<8,r!==0&&(n-=8,t=r),r=t<<4,r!==0&&(n-=4,t=r),r=t<<2,r!==0&&(n-=2,t=r),n-(t<<1>>>31)},e.numberOfLeadingZeros=function(t){if(t===0)return 32;var r=1;return t>>>16||(r+=16,t<<=16),t>>>24||(r+=8,t<<=8),t>>>28||(r+=4,t<<=4),t>>>30||(r+=2,t<<=2),r-=t>>>31,r},e.toHexString=function(t){return t.toString(16)},e.toBinaryString=function(t){return String(parseInt(String(t),2))},e.bitCount=function(t){return t=t-(t>>>1&1431655765),t=(t&858993459)+(t>>>2&858993459),t=t+(t>>>4)&252645135,t=t+(t>>>8),t=t+(t>>>16),t&63},e.truncDivision=function(t,r){return Math.trunc(t/r)},e.parseInt=function(t,r){return r===void 0&&(r=void 0),parseInt(t,r)},e.MIN_VALUE_32_BITS=-2147483648,e.MAX_VALUE=Number.MAX_SAFE_INTEGER,e})(),et=cr;var hr=(function(){function e(t,r){t===void 0?(this.size=0,this.bits=new Int32Array(1)):(this.size=t,r==null?this.bits=e.makeArray(t):this.bits=r)}return e.prototype.getSize=function(){return this.size},e.prototype.getSizeInBytes=function(){return Math.floor((this.size+7)/8)},e.prototype.ensureCapacity=function(t){if(t>this.bits.length*32){var r=e.makeArray(t);P.arraycopy(this.bits,0,r,0,this.bits.length),this.bits=r}},e.prototype.get=function(t){return(this.bits[Math.floor(t/32)]&1<<(t&31))!==0},e.prototype.set=function(t){this.bits[Math.floor(t/32)]|=1<<(t&31)},e.prototype.flip=function(t){this.bits[Math.floor(t/32)]^=1<<(t&31)},e.prototype.getNextSet=function(t){var r=this.size;if(t>=r)return r;var n=this.bits,o=Math.floor(t/32),i=n[o];i&=~((1<<(t&31))-1);for(var a=n.length;i===0;){if(++o===a)return r;i=n[o]}var f=o*32+et.numberOfTrailingZeros(i);return f>r?r:f},e.prototype.getNextUnset=function(t){var r=this.size;if(t>=r)return r;var n=this.bits,o=Math.floor(t/32),i=~n[o];i&=~((1<<(t&31))-1);for(var a=n.length;i===0;){if(++o===a)return r;i=~n[o]}var f=o*32+et.numberOfTrailingZeros(i);return f>r?r:f},e.prototype.setBulk=function(t,r){this.bits[Math.floor(t/32)]=r},e.prototype.setRange=function(t,r){if(r<t||t<0||r>this.size)throw new R;if(r!==t){r--;for(var n=Math.floor(t/32),o=Math.floor(r/32),i=this.bits,a=n;a<=o;a++){var f=a>n?0:t&31,u=a<o?31:r&31,s=(2<<u)-(1<<f);i[a]|=s}}},e.prototype.clear=function(){for(var t=this.bits.length,r=this.bits,n=0;n<t;n++)r[n]=0},e.prototype.isRange=function(t,r,n){if(r<t||t<0||r>this.size)throw new R;if(r===t)return!0;r--;for(var o=Math.floor(t/32),i=Math.floor(r/32),a=this.bits,f=o;f<=i;f++){var u=f>o?0:t&31,s=f<i?31:r&31,h=(2<<s)-(1<<u)&4294967295;if((a[f]&h)!==(n?h:0))return!1}return!0},e.prototype.appendBit=function(t){this.ensureCapacity(this.size+1),t&&(this.bits[Math.floor(this.size/32)]|=1<<(this.size&31)),this.size++},e.prototype.appendBits=function(t,r){if(r<0||r>32)throw new R("Num bits must be between 0 and 32");this.ensureCapacity(this.size+r);for(var n=r;n>0;n--)this.appendBit((t>>n-1&1)===1)},e.prototype.appendBitArray=function(t){var r=t.size;this.ensureCapacity(this.size+r);for(var n=0;n<r;n++)this.appendBit(t.get(n))},e.prototype.xor=function(t){if(this.size!==t.size)throw new R("Sizes don't match");for(var r=this.bits,n=0,o=r.length;n<o;n++)r[n]^=t.bits[n]},e.prototype.toBytes=function(t,r,n,o){for(var i=0;i<o;i++){for(var a=0,f=0;f<8;f++)this.get(t)&&(a|=1<<7-f),t++;r[n+i]=a}},e.prototype.getBitArray=function(){return this.bits},e.prototype.reverse=function(){for(var t=new Int32Array(this.bits.length),r=Math.floor((this.size-1)/32),n=r+1,o=this.bits,i=0;i<n;i++){var a=o[i];a=a>>1&1431655765|(a&1431655765)<<1,a=a>>2&858993459|(a&858993459)<<2,a=a>>4&252645135|(a&252645135)<<4,a=a>>8&16711935|(a&16711935)<<8,a=a>>16&65535|(a&65535)<<16,t[r-i]=a}if(this.size!==n*32){for(var f=n*32-this.size,u=t[0]>>>f,i=1;i<n;i++){var s=t[i];u|=s<<32-f,t[i-1]=u,u=s>>>f}t[n-1]=u}this.bits=t},e.makeArray=function(t){return new Int32Array(Math.floor((t+31)/32))},e.prototype.equals=function(t){if(!(t instanceof e))return!1;var r=t;return this.size===r.size&&K.equals(this.bits,r.bits)},e.prototype.hashCode=function(){return 31*this.size+K.hashCode(this.bits)},e.prototype.toString=function(){for(var t="",r=0,n=this.size;r<n;r++)(r&7)===0&&(t+=" "),t+=this.get(r)?"X":".";return t},e.prototype.clone=function(){return new e(this.size,this.bits.slice())},e.prototype.toArray=function(){for(var t=[],r=0,n=this.size;r<n;r++)t.push(this.get(r));return t},e})(),G=hr;var lr=(function(){function e(t,r,n,o){if(this.width=t,this.height=r,this.rowSize=n,this.bits=o,r==null&&(r=t),this.height=r,t<1||r<1)throw new R("Both dimensions must be greater than 0");n==null&&(n=Math.floor((t+31)/32)),this.rowSize=n,o==null&&(this.bits=new Int32Array(this.rowSize*this.height))}return e.parseFromBooleanArray=function(t){for(var r=t.length,n=t[0].length,o=new e(n,r),i=0;i<r;i++)for(var a=t[i],f=0;f<n;f++)a[f]&&o.set(f,i);return o},e.parseFromString=function(t,r,n){if(t===null)throw new R("stringRepresentation cannot be null");for(var o=new Array(t.length),i=0,a=0,f=-1,u=0,s=0;s<t.length;)if(t.charAt(s)===`
`||t.charAt(s)==="\r"){if(i>a){if(f===-1)f=i-a;else if(i-a!==f)throw new R("row lengths do not match");a=i,u++}s++}else if(t.substring(s,s+r.length)===r)s+=r.length,o[i]=!0,i++;else if(t.substring(s,s+n.length)===n)s+=n.length,o[i]=!1,i++;else throw new R("illegal character encountered: "+t.substring(s));if(i>a){if(f===-1)f=i-a;else if(i-a!==f)throw new R("row lengths do not match");u++}for(var h=new e(f,u),c=0;c<i;c++)o[c]&&h.set(Math.floor(c%f),Math.floor(c/f));return h},e.prototype.get=function(t,r){var n=r*this.rowSize+Math.floor(t/32);return(this.bits[n]>>>(t&31)&1)!==0},e.prototype.set=function(t,r){var n=r*this.rowSize+Math.floor(t/32);this.bits[n]|=1<<(t&31)&4294967295},e.prototype.unset=function(t,r){var n=r*this.rowSize+Math.floor(t/32);this.bits[n]&=~(1<<(t&31)&4294967295)},e.prototype.flip=function(t,r){var n=r*this.rowSize+Math.floor(t/32);this.bits[n]^=1<<(t&31)&4294967295},e.prototype.xor=function(t){if(this.width!==t.getWidth()||this.height!==t.getHeight()||this.rowSize!==t.getRowSize())throw new R("input matrix dimensions do not match");for(var r=new G(Math.floor(this.width/32)+1),n=this.rowSize,o=this.bits,i=0,a=this.height;i<a;i++)for(var f=i*n,u=t.getRow(i,r).getBitArray(),s=0;s<n;s++)o[f+s]^=u[s]},e.prototype.clear=function(){for(var t=this.bits,r=t.length,n=0;n<r;n++)t[n]=0},e.prototype.setRegion=function(t,r,n,o){if(r<0||t<0)throw new R("Left and top must be nonnegative");if(o<1||n<1)throw new R("Height and width must be at least 1");var i=t+n,a=r+o;if(a>this.height||i>this.width)throw new R("The region must fit inside the matrix");for(var f=this.rowSize,u=this.bits,s=r;s<a;s++)for(var h=s*f,c=t;c<i;c++)u[h+Math.floor(c/32)]|=1<<(c&31)&4294967295},e.prototype.getRow=function(t,r){r==null||r.getSize()<this.width?r=new G(this.width):r.clear();for(var n=this.rowSize,o=this.bits,i=t*n,a=0;a<n;a++)r.setBulk(a*32,o[i+a]);return r},e.prototype.setRow=function(t,r){P.arraycopy(r.getBitArray(),0,this.bits,t*this.rowSize,this.rowSize)},e.prototype.rotate180=function(){for(var t=this.getWidth(),r=this.getHeight(),n=new G(t),o=new G(t),i=0,a=Math.floor((r+1)/2);i<a;i++)n=this.getRow(i,n),o=this.getRow(r-1-i,o),n.reverse(),o.reverse(),this.setRow(i,o),this.setRow(r-1-i,n)},e.prototype.getEnclosingRectangle=function(){for(var t=this.width,r=this.height,n=this.rowSize,o=this.bits,i=t,a=r,f=-1,u=-1,s=0;s<r;s++)for(var h=0;h<n;h++){var c=o[s*n+h];if(c!==0){if(s<a&&(a=s),s>u&&(u=s),h*32<i){for(var p=0;(c<<31-p&4294967295)===0;)p++;h*32+p<i&&(i=h*32+p)}if(h*32+31>f){for(var p=31;!(c>>>p);)p--;h*32+p>f&&(f=h*32+p)}}}return f<i||u<a?null:Int32Array.from([i,a,f-i+1,u-a+1])},e.prototype.getTopLeftOnBit=function(){for(var t=this.rowSize,r=this.bits,n=0;n<r.length&&r[n]===0;)n++;if(n===r.length)return null;for(var o=n/t,i=n%t*32,a=r[n],f=0;(a<<31-f&4294967295)===0;)f++;return i+=f,Int32Array.from([i,o])},e.prototype.getBottomRightOnBit=function(){for(var t=this.rowSize,r=this.bits,n=r.length-1;n>=0&&r[n]===0;)n--;if(n<0)return null;for(var o=Math.floor(n/t),i=Math.floor(n%t)*32,a=r[n],f=31;!(a>>>f);)f--;return i+=f,Int32Array.from([i,o])},e.prototype.getWidth=function(){return this.width},e.prototype.getHeight=function(){return this.height},e.prototype.getRowSize=function(){return this.rowSize},e.prototype.equals=function(t){if(!(t instanceof e))return!1;var r=t;return this.width===r.width&&this.height===r.height&&this.rowSize===r.rowSize&&K.equals(this.bits,r.bits)},e.prototype.hashCode=function(){var t=this.width;return t=31*t+this.width,t=31*t+this.height,t=31*t+this.rowSize,t=31*t+K.hashCode(this.bits),t},e.prototype.toString=function(t,r,n){return t===void 0&&(t="X "),r===void 0&&(r="  "),n===void 0&&(n=`
`),this.buildToString(t,r,n)},e.prototype.buildToString=function(t,r,n){for(var o=new z,i=0,a=this.height;i<a;i++){for(var f=0,u=this.width;f<u;f++)o.append(this.get(f,i)?t:r);o.append(n)}return o.toString()},e.prototype.clone=function(){return new e(this.width,this.height,this.rowSize,this.bits.slice())},e})(),yt=lr;var pr=(function(){var e=function(t,r){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(n,o){n.__proto__=o}||function(n,o){for(var i in o)o.hasOwnProperty(i)&&(n[i]=o[i])},e(t,r)};return function(t,r){e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),vr=(function(e){pr(t,e);function t(){return e!==null&&e.apply(this,arguments)||this}return t.getNotFoundInstance=function(){return new t},t.kind="NotFoundException",t})(b),m=vr;var dr=(function(){var e=function(t,r){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(n,o){n.__proto__=o}||function(n,o){for(var i in o)o.hasOwnProperty(i)&&(n[i]=o[i])},e(t,r)};return function(t,r){e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),_r=(function(e){dr(t,e);function t(r){var n=e.call(this,r)||this;return n.luminances=t.EMPTY,n.buckets=new Int32Array(t.LUMINANCE_BUCKETS),n}return t.prototype.getBlackRow=function(r,n){var o=this.getLuminanceSource(),i=o.getWidth();n==null||n.getSize()<i?n=new G(i):n.clear(),this.initArrays(i);for(var a=o.getRow(r,this.luminances),f=this.buckets,u=0;u<i;u++)f[(a[u]&255)>>t.LUMINANCE_SHIFT]++;var s=t.estimateBlackPoint(f);if(i<3)for(var u=0;u<i;u++)(a[u]&255)<s&&n.set(u);else for(var h=a[0]&255,c=a[1]&255,u=1;u<i-1;u++){var p=a[u+1]&255;(c*4-h-p)/2<s&&n.set(u),h=c,c=p}return n},t.prototype.getBlackMatrix=function(){var r=this.getLuminanceSource(),n=r.getWidth(),o=r.getHeight(),i=new yt(n,o);this.initArrays(n);for(var a=this.buckets,f=1;f<5;f++)for(var u=Math.floor(o*f/5),s=r.getRow(u,this.luminances),h=Math.floor(n*4/5),c=Math.floor(n/5);c<h;c++){var p=s[c]&255;a[p>>t.LUMINANCE_SHIFT]++}for(var l=t.estimateBlackPoint(a),v=r.getMatrix(),f=0;f<o;f++)for(var d=f*n,c=0;c<n;c++){var p=v[d+c]&255;p<l&&i.set(c,f)}return i},t.prototype.createBinarizer=function(r){return new t(r)},t.prototype.initArrays=function(r){this.luminances.length<r&&(this.luminances=new Uint8ClampedArray(r));for(var n=this.buckets,o=0;o<t.LUMINANCE_BUCKETS;o++)n[o]=0},t.estimateBlackPoint=function(r){for(var n=r.length,o=0,i=0,a=0,f=0;f<n;f++)r[f]>a&&(i=f,a=r[f]),r[f]>o&&(o=r[f]);for(var u=0,s=0,f=0;f<n;f++){var h=f-i,c=r[f]*h*h;c>s&&(u=f,s=c)}if(i>u){var p=i;i=u,u=p}if(u-i<=n/16)throw new m;for(var l=u-1,v=-1,f=u-1;f>i;f--){var d=f-i,c=d*d*(u-f)*(o-r[f]);c>v&&(l=f,v=c)}return l<<t.LUMINANCE_SHIFT},t.LUMINANCE_BITS=5,t.LUMINANCE_SHIFT=8-t.LUMINANCE_BITS,t.LUMINANCE_BUCKETS=1<<t.LUMINANCE_BITS,t.EMPTY=Uint8ClampedArray.from([0]),t})(_t),mt=_r;var Ar=(function(){function e(t){if(this.binarizer=t,t===null)throw new R("Binarizer must be non-null.")}return e.prototype.getWidth=function(){return this.binarizer.getWidth()},e.prototype.getHeight=function(){return this.binarizer.getHeight()},e.prototype.getBlackRow=function(t,r){return this.binarizer.getBlackRow(t,r)},e.prototype.getBlackMatrix=function(){return(this.matrix===null||this.matrix===void 0)&&(this.matrix=this.binarizer.getBlackMatrix()),this.matrix},e.prototype.isCropSupported=function(){return this.binarizer.getLuminanceSource().isCropSupported()},e.prototype.crop=function(t,r,n,o){var i=this.binarizer.getLuminanceSource().crop(t,r,n,o);return new e(this.binarizer.createBinarizer(i))},e.prototype.isRotateSupported=function(){return this.binarizer.getLuminanceSource().isRotateSupported()},e.prototype.rotateCounterClockwise=function(){var t=this.binarizer.getLuminanceSource().rotateCounterClockwise();return new e(this.binarizer.createBinarizer(t))},e.prototype.rotateCounterClockwise45=function(){var t=this.binarizer.getLuminanceSource().rotateCounterClockwise45();return new e(this.binarizer.createBinarizer(t))},e.prototype.toString=function(){try{return this.getBlackMatrix().toString()}catch{return""}},e})(),Et=Ar;var nt;(function(e){e[e.AZTEC=0]="AZTEC",e[e.CODABAR=1]="CODABAR",e[e.CODE_39=2]="CODE_39",e[e.CODE_93=3]="CODE_93",e[e.CODE_128=4]="CODE_128",e[e.DATA_MATRIX=5]="DATA_MATRIX",e[e.EAN_8=6]="EAN_8",e[e.EAN_13=7]="EAN_13",e[e.ITF=8]="ITF",e[e.MAXICODE=9]="MAXICODE",e[e.PDF_417=10]="PDF_417",e[e.QR_CODE=11]="QR_CODE",e[e.RSS_14=12]="RSS_14",e[e.RSS_EXPANDED=13]="RSS_EXPANDED",e[e.UPC_A=14]="UPC_A",e[e.UPC_E=15]="UPC_E",e[e.UPC_EAN_EXTENSION=16]="UPC_EAN_EXTENSION"})(nt||(nt={}));var g=nt;var yr=(function(){function e(t,r,n,o,i,a){n===void 0&&(n=r==null?0:8*r.length),a===void 0&&(a=P.currentTimeMillis()),this.text=t,this.rawBytes=r,this.numBits=n,this.resultPoints=o,this.format=i,this.timestamp=a,this.text=t,this.rawBytes=r,n==null?this.numBits=r==null?0:8*r.length:this.numBits=n,this.resultPoints=o,this.format=i,this.resultMetadata=null,a==null?this.timestamp=P.currentTimeMillis():this.timestamp=a}return e.prototype.getText=function(){return this.text},e.prototype.getRawBytes=function(){return this.rawBytes},e.prototype.getNumBits=function(){return this.numBits},e.prototype.getResultPoints=function(){return this.resultPoints},e.prototype.getBarcodeFormat=function(){return this.format},e.prototype.getResultMetadata=function(){return this.resultMetadata},e.prototype.putMetadata=function(t,r){this.resultMetadata===null&&(this.resultMetadata=new Map),this.resultMetadata.set(t,r)},e.prototype.putAllMetadata=function(t){t!==null&&(this.resultMetadata===null?this.resultMetadata=t:this.resultMetadata=new Map(t))},e.prototype.addResultPoints=function(t){var r=this.resultPoints;if(r===null)this.resultPoints=t;else if(t!==null&&t.length>0){var n=new Array(r.length+t.length);P.arraycopy(r,0,n,0,r.length),P.arraycopy(t,0,n,r.length,t.length),this.resultPoints=n}},e.prototype.getTimestamp=function(){return this.timestamp},e.prototype.toString=function(){return this.text},e})(),F=yr;var ot;(function(e){e[e.OTHER=0]="OTHER",e[e.ORIENTATION=1]="ORIENTATION",e[e.BYTE_SEGMENTS=2]="BYTE_SEGMENTS",e[e.ERROR_CORRECTION_LEVEL=3]="ERROR_CORRECTION_LEVEL",e[e.ISSUE_NUMBER=4]="ISSUE_NUMBER",e[e.SUGGESTED_PRICE=5]="SUGGESTED_PRICE",e[e.POSSIBLE_COUNTRY=6]="POSSIBLE_COUNTRY",e[e.UPC_EAN_EXTENSION=7]="UPC_EAN_EXTENSION",e[e.PDF417_EXTRA_METADATA=8]="PDF417_EXTRA_METADATA",e[e.STRUCTURED_APPEND_SEQUENCE=9]="STRUCTURED_APPEND_SEQUENCE",e[e.STRUCTURED_APPEND_PARITY=10]="STRUCTURED_APPEND_PARITY"})(ot||(ot={}));var B=ot;var mr=(function(){function e(){}return e.round=function(t){return isNaN(t)?0:t<=Number.MIN_SAFE_INTEGER?Number.MIN_SAFE_INTEGER:t>=Number.MAX_SAFE_INTEGER?Number.MAX_SAFE_INTEGER:t+(t<0?-.5:.5)|0},e.distance=function(t,r,n,o){var i=t-n,a=r-o;return Math.sqrt(i*i+a*a)},e.sum=function(t){for(var r=0,n=0,o=t.length;n!==o;n++){var i=t[n];r+=i}return r},e})(),gt=mr;var Er=(function(){function e(){}return e.floatToIntBits=function(t){return t},e.MAX_VALUE=Number.MAX_SAFE_INTEGER,e})(),it=Er;var gr=(function(){function e(t,r){this.x=t,this.y=r}return e.prototype.getX=function(){return this.x},e.prototype.getY=function(){return this.y},e.prototype.equals=function(t){if(t instanceof e){var r=t;return this.x===r.x&&this.y===r.y}return!1},e.prototype.hashCode=function(){return 31*it.floatToIntBits(this.x)+it.floatToIntBits(this.y)},e.prototype.toString=function(){return"("+this.x+","+this.y+")"},e.orderBestPatterns=function(t){var r=this.distance(t[0],t[1]),n=this.distance(t[1],t[2]),o=this.distance(t[0],t[2]),i,a,f;if(n>=r&&n>=o?(a=t[0],i=t[1],f=t[2]):o>=n&&o>=r?(a=t[1],i=t[0],f=t[2]):(a=t[2],i=t[0],f=t[1]),this.crossProductZ(i,a,f)<0){var u=i;i=f,f=u}t[0]=i,t[1]=a,t[2]=f},e.distance=function(t,r){return gt.distance(t.x,t.y,r.x,r.y)},e.crossProductZ=function(t,r,n){var o=r.x,i=r.y;return(n.x-o)*(t.y-i)-(n.y-i)*(t.x-o)},e})(),w=gr;var Sr=(function(){function e(){}return e.prototype.decode=function(t,r){try{return this.doDecode(t,r)}catch{var n=r&&r.get(D.TRY_HARDER)===!0;if(n&&t.isRotateSupported()){var o=t.rotateCounterClockwise(),i=this.doDecode(o,r),a=i.getResultMetadata(),f=270;a!==null&&a.get(B.ORIENTATION)===!0&&(f=f+a.get(B.ORIENTATION)%360),i.putMetadata(B.ORIENTATION,f);var u=i.getResultPoints();if(u!==null)for(var s=o.getHeight(),h=0;h<u.length;h++)u[h]=new w(s-u[h].getY()-1,u[h].getX());return i}else throw new m}},e.prototype.reset=function(){},e.prototype.doDecode=function(t,r){var n=t.getWidth(),o=t.getHeight(),i=new G(n),a=r&&r.get(D.TRY_HARDER)===!0,f=Math.max(1,o>>(a?8:5)),u;a?u=o:u=15;for(var s=Math.trunc(o/2),h=0;h<u;h++){var c=Math.trunc((h+1)/2),p=(h&1)===0,l=s+f*(p?c:-c);if(l<0||l>=o)break;try{i=t.getBlackRow(l,i)}catch{continue}for(var v=function(A){if(A===1&&(i.reverse(),r&&r.get(D.NEED_RESULT_POINT_CALLBACK)===!0)){var E=new Map;r.forEach(function(N,S){return E.set(S,N)}),E.delete(D.NEED_RESULT_POINT_CALLBACK),r=E}try{var y=d.decodeRow(l,i,r);if(A===1){y.putMetadata(B.ORIENTATION,180);var O=y.getResultPoints();O!==null&&(O[0]=new w(n-O[0].getX()-1,O[0].getY()),O[1]=new w(n-O[1].getX()-1,O[1].getY()))}return{value:y}}catch{}},d=this,_=0;_<2;_++){var I=v(_);if(typeof I=="object")return I.value}}throw new m},e.recordPattern=function(t,r,n){for(var o=n.length,i=0;i<o;i++)n[i]=0;var a=t.getSize();if(r>=a)throw new m;for(var f=!t.get(r),u=0,s=r;s<a;){if(t.get(s)!==f)n[u]++;else{if(++u===o)break;n[u]=1,f=!f}s++}if(!(u===o||u===o-1&&s===a))throw new m},e.recordPatternInReverse=function(t,r,n){for(var o=n.length,i=t.get(r);r>0&&o>=0;)t.get(--r)!==i&&(o--,i=!i);if(o>=0)throw new m;e.recordPattern(t,r+1,n)},e.patternMatchVariance=function(t,r,n){for(var o=t.length,i=0,a=0,f=0;f<o;f++)i+=t[f],a+=r[f];if(i<a)return Number.POSITIVE_INFINITY;var u=i/a;n*=u;for(var s=0,h=0;h<o;h++){var c=t[h],p=r[h]*u,l=c>p?c-p:p-c;if(l>n)return Number.POSITIVE_INFINITY;s+=l}return s/i},e})(),U=Sr;var Cr=(function(){var e=function(t,r){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(n,o){n.__proto__=o}||function(n,o){for(var i in o)o.hasOwnProperty(i)&&(n[i]=o[i])},e(t,r)};return function(t,r){e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),Ir=(function(e){Cr(t,e);function t(){var r=e!==null&&e.apply(this,arguments)||this;return r.decodeRowStringBuffer="",r}return t.findStartGuardPattern=function(r){for(var n=!1,o,i=0,a=Int32Array.from([0,0,0]);!n;){a=Int32Array.from([0,0,0]),o=t.findGuardPattern(r,i,!1,this.START_END_PATTERN,a);var f=o[0];i=o[1];var u=f-(i-f);u>=0&&(n=r.isRange(u,f,!1))}return o},t.checkChecksum=function(r){return t.checkStandardUPCEANChecksum(r)},t.checkStandardUPCEANChecksum=function(r){var n=r.length;if(n===0)return!1;var o=parseInt(r.charAt(n-1),10);return t.getStandardUPCEANChecksum(r.substring(0,n-1))===o},t.getStandardUPCEANChecksum=function(r){for(var n=r.length,o=0,i=n-1;i>=0;i-=2){var a=r.charAt(i).charCodeAt(0)-48;if(a<0||a>9)throw new T;o+=a}o*=3;for(var i=n-2;i>=0;i-=2){var a=r.charAt(i).charCodeAt(0)-48;if(a<0||a>9)throw new T;o+=a}return(1e3-o)%10},t.decodeEnd=function(r,n){return t.findGuardPattern(r,n,!1,t.START_END_PATTERN,new Int32Array(t.START_END_PATTERN.length).fill(0))},t.findGuardPatternWithoutCounters=function(r,n,o,i){return this.findGuardPattern(r,n,o,i,new Int32Array(i.length))},t.findGuardPattern=function(r,n,o,i,a){var f=r.getSize();n=o?r.getNextUnset(n):r.getNextSet(n);for(var u=0,s=n,h=i.length,c=o,p=n;p<f;p++)if(r.get(p)!==c)a[u]++;else{if(u===h-1){if(U.patternMatchVariance(a,i,t.MAX_INDIVIDUAL_VARIANCE)<t.MAX_AVG_VARIANCE)return Int32Array.from([s,p]);s+=a[0]+a[1];for(var l=a.slice(2,a.length),v=0;v<u-1;v++)a[v]=l[v];a[u-1]=0,a[u]=0,u--}else u++;a[u]=1,c=!c}throw new m},t.decodeDigit=function(r,n,o,i){this.recordPattern(r,o,n);for(var a=this.MAX_AVG_VARIANCE,f=-1,u=i.length,s=0;s<u;s++){var h=i[s],c=U.patternMatchVariance(n,h,t.MAX_INDIVIDUAL_VARIANCE);c<a&&(a=c,f=s)}if(f>=0)return f;throw new m},t.MAX_AVG_VARIANCE=.48,t.MAX_INDIVIDUAL_VARIANCE=.7,t.START_END_PATTERN=Int32Array.from([1,1,1]),t.MIDDLE_PATTERN=Int32Array.from([1,1,1,1,1]),t.END_PATTERN=Int32Array.from([1,1,1,1,1,1]),t.L_PATTERNS=[Int32Array.from([3,2,1,1]),Int32Array.from([2,2,2,1]),Int32Array.from([2,1,2,2]),Int32Array.from([1,4,1,1]),Int32Array.from([1,1,3,2]),Int32Array.from([1,2,3,1]),Int32Array.from([1,1,1,4]),Int32Array.from([1,3,1,2]),Int32Array.from([1,2,1,3]),Int32Array.from([3,1,1,2])],t})(U),L=Ir;var Or=function(e){var t=typeof Symbol=="function"&&Symbol.iterator,r=t&&e[t],n=0;if(r)return r.call(e);if(e&&typeof e.length=="number")return{next:function(){return e&&n>=e.length&&(e=void 0),{value:e&&e[n++],done:!e}}};throw new TypeError(t?"Object is not iterable.":"Symbol.iterator is not defined.")},wr=(function(){function e(){this.CHECK_DIGIT_ENCODINGS=[24,20,18,17,12,6,3,10,9,5],this.decodeMiddleCounters=Int32Array.from([0,0,0,0]),this.decodeRowStringBuffer=""}return e.prototype.decodeRow=function(t,r,n){var o=this.decodeRowStringBuffer,i=this.decodeMiddle(r,n,o),a=o.toString(),f=e.parseExtensionString(a),u=[new w((n[0]+n[1])/2,t),new w(i,t)],s=new F(a,null,0,u,g.UPC_EAN_EXTENSION,new Date().getTime());return f!=null&&s.putAllMetadata(f),s},e.prototype.decodeMiddle=function(t,r,n){var o,i,a=this.decodeMiddleCounters;a[0]=0,a[1]=0,a[2]=0,a[3]=0;for(var f=t.getSize(),u=r[1],s=0,h=0;h<5&&u<f;h++){var c=L.decodeDigit(t,a,u,L.L_AND_G_PATTERNS);n+=String.fromCharCode(48+c%10);try{for(var p=(o=void 0,Or(a)),l=p.next();!l.done;l=p.next()){var v=l.value;u+=v}}catch(_){o={error:_}}finally{try{l&&!l.done&&(i=p.return)&&i.call(p)}finally{if(o)throw o.error}}c>=10&&(s|=1<<4-h),h!==4&&(u=t.getNextSet(u),u=t.getNextUnset(u))}if(n.length!==5)throw new m;var d=this.determineCheckDigit(s);if(e.extensionChecksum(n.toString())!==d)throw new m;return u},e.extensionChecksum=function(t){for(var r=t.length,n=0,o=r-2;o>=0;o-=2)n+=t.charAt(o).charCodeAt(0)-48;n*=3;for(var o=r-1;o>=0;o-=2)n+=t.charAt(o).charCodeAt(0)-48;return n*=3,n%10},e.prototype.determineCheckDigit=function(t){for(var r=0;r<10;r++)if(t===this.CHECK_DIGIT_ENCODINGS[r])return r;throw new m},e.parseExtensionString=function(t){if(t.length!==5)return null;var r=e.parseExtension5String(t);return r==null?null:new Map([[B.SUGGESTED_PRICE,r]])},e.parseExtension5String=function(t){var r;switch(t.charAt(0)){case"0":r="\xA3";break;case"5":r="$";break;case"9":switch(t){case"90000":return null;case"99991":return"0.00";case"99990":return"Used"}r="";break;default:r="";break}var n=parseInt(t.substring(1)),o=(n/100).toString(),i=n%100,a=i<10?"0"+i:i.toString();return r+o+"."+a},e})(),St=wr;var xr=function(e){var t=typeof Symbol=="function"&&Symbol.iterator,r=t&&e[t],n=0;if(r)return r.call(e);if(e&&typeof e.length=="number")return{next:function(){return e&&n>=e.length&&(e=void 0),{value:e&&e[n++],done:!e}}};throw new TypeError(t?"Object is not iterable.":"Symbol.iterator is not defined.")},Rr=(function(){function e(){this.decodeMiddleCounters=Int32Array.from([0,0,0,0]),this.decodeRowStringBuffer=""}return e.prototype.decodeRow=function(t,r,n){var o=this.decodeRowStringBuffer,i=this.decodeMiddle(r,n,o),a=o.toString(),f=e.parseExtensionString(a),u=[new w((n[0]+n[1])/2,t),new w(i,t)],s=new F(a,null,0,u,g.UPC_EAN_EXTENSION,new Date().getTime());return f!=null&&s.putAllMetadata(f),s},e.prototype.decodeMiddle=function(t,r,n){var o,i,a=this.decodeMiddleCounters;a[0]=0,a[1]=0,a[2]=0,a[3]=0;for(var f=t.getSize(),u=r[1],s=0,h=0;h<2&&u<f;h++){var c=L.decodeDigit(t,a,u,L.L_AND_G_PATTERNS);n+=String.fromCharCode(48+c%10);try{for(var p=(o=void 0,xr(a)),l=p.next();!l.done;l=p.next()){var v=l.value;u+=v}}catch(d){o={error:d}}finally{try{l&&!l.done&&(i=p.return)&&i.call(p)}finally{if(o)throw o.error}}c>=10&&(s|=1<<1-h),h!==1&&(u=t.getNextSet(u),u=t.getNextUnset(u))}if(n.length!==2)throw new m;if(parseInt(n.toString())%4!==s)throw new m;return u},e.parseExtensionString=function(t){return t.length!==2?null:new Map([[B.ISSUE_NUMBER,parseInt(t)]])},e})(),Ct=Rr;var Nr=(function(){function e(){}return e.decodeRow=function(t,r,n){var o=L.findGuardPattern(r,n,!1,this.EXTENSION_START_PATTERN,new Int32Array(this.EXTENSION_START_PATTERN.length).fill(0));try{var i=new St;return i.decodeRow(t,r,o)}catch{var a=new Ct;return a.decodeRow(t,r,o)}},e.EXTENSION_START_PATTERN=Int32Array.from([1,1,2]),e})(),It=Nr;var Tr=(function(){var e=function(t,r){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(n,o){n.__proto__=o}||function(n,o){for(var i in o)o.hasOwnProperty(i)&&(n[i]=o[i])},e(t,r)};return function(t,r){e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),Dr=(function(e){Tr(t,e);function t(){return e!==null&&e.apply(this,arguments)||this}return t.getChecksumInstance=function(){return new t},t.kind="ChecksumException",t})(b),Y=Dr;var Pr=(function(){var e=function(t,r){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(n,o){n.__proto__=o}||function(n,o){for(var i in o)o.hasOwnProperty(i)&&(n[i]=o[i])},e(t,r)};return function(t,r){e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),Ur=(function(e){Pr(t,e);function t(){var r=e.call(this)||this;r.decodeRowStringBuffer="",t.L_AND_G_PATTERNS=t.L_PATTERNS.map(function(f){return Int32Array.from(f)});for(var n=10;n<20;n++){for(var o=t.L_PATTERNS[n-10],i=new Int32Array(o.length),a=0;a<o.length;a++)i[a]=o[o.length-a-1];t.L_AND_G_PATTERNS[n]=i}return r}return t.prototype.decodeRow=function(r,n,o){var i=t.findStartGuardPattern(n),a=o==null?null:o.get(D.NEED_RESULT_POINT_CALLBACK);if(a!=null){var f=new w((i[0]+i[1])/2,r);a.foundPossibleResultPoint(f)}var u=this.decodeMiddle(n,i,this.decodeRowStringBuffer),s=u.rowOffset,h=u.resultString;if(a!=null){var c=new w(s,r);a.foundPossibleResultPoint(c)}var p=t.decodeEnd(n,s);if(a!=null){var l=new w((p[0]+p[1])/2,r);a.foundPossibleResultPoint(l)}var v=p[1],d=v+(v-p[0]);if(d>=n.getSize()||!n.isRange(v,d,!1))throw new m;var _=h.toString();if(_.length<8)throw new T;if(!t.checkChecksum(_))throw new Y;var I=(i[1]+i[0])/2,A=(p[1]+p[0])/2,E=this.getBarcodeFormat(),y=[new w(I,r),new w(A,r)],O=new F(_,null,0,y,E,new Date().getTime()),N=0;try{var S=It.decodeRow(r,n,p[1]);O.putMetadata(B.UPC_EAN_EXTENSION,S.getText()),O.putAllMetadata(S.getResultMetadata()),O.addResultPoints(S.getResultPoints()),N=S.getText().length}catch{}var W=o==null?null:o.get(D.ALLOWED_EAN_EXTENSIONS);if(W!=null){var j=!1;for(var k in W)if(N.toString()===k){j=!0;break}if(!j)throw new m}return E===g.EAN_13||g.UPC_A,O},t.checkChecksum=function(r){return t.checkStandardUPCEANChecksum(r)},t.checkStandardUPCEANChecksum=function(r){var n=r.length;if(n===0)return!1;var o=parseInt(r.charAt(n-1),10);return t.getStandardUPCEANChecksum(r.substring(0,n-1))===o},t.getStandardUPCEANChecksum=function(r){for(var n=r.length,o=0,i=n-1;i>=0;i-=2){var a=r.charAt(i).charCodeAt(0)-48;if(a<0||a>9)throw new T;o+=a}o*=3;for(var i=n-2;i>=0;i-=2){var a=r.charAt(i).charCodeAt(0)-48;if(a<0||a>9)throw new T;o+=a}return(1e3-o)%10},t.decodeEnd=function(r,n){return t.findGuardPattern(r,n,!1,t.START_END_PATTERN,new Int32Array(t.START_END_PATTERN.length).fill(0))},t})(L),x=Ur;var Fr=(function(){var e=function(t,r){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(n,o){n.__proto__=o}||function(n,o){for(var i in o)o.hasOwnProperty(i)&&(n[i]=o[i])},e(t,r)};return function(t,r){e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),Ot=function(e){var t=typeof Symbol=="function"&&Symbol.iterator,r=t&&e[t],n=0;if(r)return r.call(e);if(e&&typeof e.length=="number")return{next:function(){return e&&n>=e.length&&(e=void 0),{value:e&&e[n++],done:!e}}};throw new TypeError(t?"Object is not iterable.":"Symbol.iterator is not defined.")},br=(function(e){Fr(t,e);function t(){var r=e.call(this)||this;return r.decodeMiddleCounters=Int32Array.from([0,0,0,0]),r}return t.prototype.decodeMiddle=function(r,n,o){var i,a,f,u,s=this.decodeMiddleCounters;s[0]=0,s[1]=0,s[2]=0,s[3]=0;for(var h=r.getSize(),c=n[1],p=0,l=0;l<6&&c<h;l++){var v=x.decodeDigit(r,s,c,x.L_AND_G_PATTERNS);o+=String.fromCharCode(48+v%10);try{for(var d=(i=void 0,Ot(s)),_=d.next();!_.done;_=d.next()){var I=_.value;c+=I}}catch(O){i={error:O}}finally{try{_&&!_.done&&(a=d.return)&&a.call(d)}finally{if(i)throw i.error}}v>=10&&(p|=1<<5-l)}o=t.determineFirstDigit(o,p);var A=x.findGuardPattern(r,c,!0,x.MIDDLE_PATTERN,new Int32Array(x.MIDDLE_PATTERN.length).fill(0));c=A[1];for(var l=0;l<6&&c<h;l++){var v=x.decodeDigit(r,s,c,x.L_PATTERNS);o+=String.fromCharCode(48+v);try{for(var E=(f=void 0,Ot(s)),y=E.next();!y.done;y=E.next()){var I=y.value;c+=I}}catch(S){f={error:S}}finally{try{y&&!y.done&&(u=E.return)&&u.call(E)}finally{if(f)throw f.error}}}return{rowOffset:c,resultString:o}},t.prototype.getBarcodeFormat=function(){return g.EAN_13},t.determineFirstDigit=function(r,n){for(var o=0;o<10;o++)if(n===this.FIRST_DIGIT_ENCODINGS[o])return r=String.fromCharCode(48+o)+r,r;throw new m},t.FIRST_DIGIT_ENCODINGS=[0,11,13,14,19,25,28,21,22,26],t})(x),J=br;var Mr=(function(){var e=function(t,r){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(n,o){n.__proto__=o}||function(n,o){for(var i in o)o.hasOwnProperty(i)&&(n[i]=o[i])},e(t,r)};return function(t,r){e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),wt=function(e){var t=typeof Symbol=="function"&&Symbol.iterator,r=t&&e[t],n=0;if(r)return r.call(e);if(e&&typeof e.length=="number")return{next:function(){return e&&n>=e.length&&(e=void 0),{value:e&&e[n++],done:!e}}};throw new TypeError(t?"Object is not iterable.":"Symbol.iterator is not defined.")},Br=(function(e){Mr(t,e);function t(){var r=e.call(this)||this;return r.decodeMiddleCounters=Int32Array.from([0,0,0,0]),r}return t.prototype.decodeMiddle=function(r,n,o){var i,a,f,u,s=this.decodeMiddleCounters;s[0]=0,s[1]=0,s[2]=0,s[3]=0;for(var h=r.getSize(),c=n[1],p=0;p<4&&c<h;p++){var l=x.decodeDigit(r,s,c,x.L_PATTERNS);o+=String.fromCharCode(48+l);try{for(var v=(i=void 0,wt(s)),d=v.next();!d.done;d=v.next()){var _=d.value;c+=_}}catch(y){i={error:y}}finally{try{d&&!d.done&&(a=v.return)&&a.call(v)}finally{if(i)throw i.error}}}var I=x.findGuardPattern(r,c,!0,x.MIDDLE_PATTERN,new Int32Array(x.MIDDLE_PATTERN.length).fill(0));c=I[1];for(var p=0;p<4&&c<h;p++){var l=x.decodeDigit(r,s,c,x.L_PATTERNS);o+=String.fromCharCode(48+l);try{for(var A=(f=void 0,wt(s)),E=A.next();!E.done;E=A.next()){var _=E.value;c+=_}}catch(N){f={error:N}}finally{try{E&&!E.done&&(u=A.return)&&u.call(A)}finally{if(f)throw f.error}}}return{rowOffset:c,resultString:o}},t.prototype.getBarcodeFormat=function(){return g.EAN_8},t})(x),at=Br;var kr=(function(){var e=function(t,r){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(n,o){n.__proto__=o}||function(n,o){for(var i in o)o.hasOwnProperty(i)&&(n[i]=o[i])},e(t,r)};return function(t,r){e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),Lr=(function(e){kr(t,e);function t(){var r=e!==null&&e.apply(this,arguments)||this;return r.ean13Reader=new J,r}return t.prototype.getBarcodeFormat=function(){return g.UPC_A},t.prototype.decode=function(r,n){return this.maybeReturnResult(this.ean13Reader.decode(r))},t.prototype.decodeRow=function(r,n,o){return this.maybeReturnResult(this.ean13Reader.decodeRow(r,n,o))},t.prototype.decodeMiddle=function(r,n,o){return this.ean13Reader.decodeMiddle(r,n,o)},t.prototype.maybeReturnResult=function(r){var n=r.getText();if(n.charAt(0)==="0"){var o=new F(n.substring(1),null,null,r.getResultPoints(),g.UPC_A);return r.getResultMetadata()!=null&&o.putAllMetadata(r.getResultMetadata()),o}else throw new m},t.prototype.reset=function(){this.ean13Reader.reset()},t})(x),ft=Lr;var zr=(function(){var e=function(t,r){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(n,o){n.__proto__=o}||function(n,o){for(var i in o)o.hasOwnProperty(i)&&(n[i]=o[i])},e(t,r)};return function(t,r){e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),Gr=function(e){var t=typeof Symbol=="function"&&Symbol.iterator,r=t&&e[t],n=0;if(r)return r.call(e);if(e&&typeof e.length=="number")return{next:function(){return e&&n>=e.length&&(e=void 0),{value:e&&e[n++],done:!e}}};throw new TypeError(t?"Object is not iterable.":"Symbol.iterator is not defined.")},jr=(function(e){zr(t,e);function t(){var r=e.call(this)||this;return r.decodeMiddleCounters=new Int32Array(4),r}return t.prototype.decodeMiddle=function(r,n,o){var i,a,f=this.decodeMiddleCounters.map(function(_){return _});f[0]=0,f[1]=0,f[2]=0,f[3]=0;for(var u=r.getSize(),s=n[1],h=0,c=0;c<6&&s<u;c++){var p=t.decodeDigit(r,f,s,t.L_AND_G_PATTERNS);o+=String.fromCharCode(48+p%10);try{for(var l=(i=void 0,Gr(f)),v=l.next();!v.done;v=l.next()){var d=v.value;s+=d}}catch(_){i={error:_}}finally{try{v&&!v.done&&(a=l.return)&&a.call(l)}finally{if(i)throw i.error}}p>=10&&(h|=1<<5-c)}return t.determineNumSysAndCheckDigit(new z(o),h),s},t.prototype.decodeEnd=function(r,n){return t.findGuardPatternWithoutCounters(r,n,!0,t.MIDDLE_END_PATTERN)},t.prototype.checkChecksum=function(r){return x.checkChecksum(t.convertUPCEtoUPCA(r))},t.determineNumSysAndCheckDigit=function(r,n){for(var o=0;o<=1;o++)for(var i=0;i<10;i++)if(n===this.NUMSYS_AND_CHECK_DIGIT_PATTERNS[o][i]){r.insert(0,"0"+o),r.append("0"+i);return}throw m.getNotFoundInstance()},t.prototype.getBarcodeFormat=function(){return g.UPC_E},t.convertUPCEtoUPCA=function(r){var n=r.slice(1,7).split("").map(function(a){return a.charCodeAt(0)}),o=new z;o.append(r.charAt(0));var i=n[5];switch(i){case 0:case 1:case 2:o.appendChars(n,0,2),o.append(i),o.append("0000"),o.appendChars(n,2,3);break;case 3:o.appendChars(n,0,3),o.append("00000"),o.appendChars(n,3,2);break;case 4:o.appendChars(n,0,4),o.append("00000"),o.append(n[4]);break;default:o.appendChars(n,0,5),o.append("0000"),o.append(i);break}return r.length>=8&&o.append(r.charAt(7)),o.toString()},t.MIDDLE_END_PATTERN=Int32Array.from([1,1,1,1,1,1]),t.NUMSYS_AND_CHECK_DIGIT_PATTERNS=[Int32Array.from([56,52,50,49,44,38,35,42,41,37]),Int32Array.from([7,11,13,14,19,25,28,21,22,1])],t})(x),ut=jr;var Wr=(function(){var e=function(t,r){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(n,o){n.__proto__=o}||function(n,o){for(var i in o)o.hasOwnProperty(i)&&(n[i]=o[i])},e(t,r)};return function(t,r){e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),xt=function(e){var t=typeof Symbol=="function"&&Symbol.iterator,r=t&&e[t],n=0;if(r)return r.call(e);if(e&&typeof e.length=="number")return{next:function(){return e&&n>=e.length&&(e=void 0),{value:e&&e[n++],done:!e}}};throw new TypeError(t?"Object is not iterable.":"Symbol.iterator is not defined.")},Xr=(function(e){Wr(t,e);function t(r){var n=e.call(this)||this,o=r==null?null:r.get(D.POSSIBLE_FORMATS),i=[];return o!=null&&(o.indexOf(g.EAN_13)>-1&&i.push(new J),o.indexOf(g.UPC_A)>-1&&i.push(new ft),o.indexOf(g.EAN_8)>-1&&i.push(new at),o.indexOf(g.UPC_E)>-1&&i.push(new ut)),i.length===0&&(i.push(new J),i.push(new ft),i.push(new at),i.push(new ut)),n.readers=i,n}return t.prototype.decodeRow=function(r,n,o){var i,a;try{for(var f=xt(this.readers),u=f.next();!u.done;u=f.next()){var s=u.value;try{var h=s.decodeRow(r,n,o),c=h.getBarcodeFormat()===g.EAN_13&&h.getText().charAt(0)==="0",p=o==null?null:o.get(D.POSSIBLE_FORMATS),l=p==null||p.includes(g.UPC_A);if(c&&l){var v=h.getRawBytes(),d=new F(h.getText().substring(1),v,v?v.length:null,h.getResultPoints(),g.UPC_A);return d.putAllMetadata(h.getResultMetadata()),d}return h}catch{}}}catch(_){i={error:_}}finally{try{u&&!u.done&&(a=f.return)&&a.call(f)}finally{if(i)throw i.error}}throw new m},t.prototype.reset=function(){var r,n;try{for(var o=xt(this.readers),i=o.next();!i.done;i=o.next()){var a=i.value;a.reset()}}catch(f){r={error:f}}finally{try{i&&!i.done&&(n=o.return)&&n.call(o)}finally{if(r)throw r.error}}},t})(U),Rt=Xr;var Hr=(function(){var e=function(t,r){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(n,o){n.__proto__=o}||function(n,o){for(var i in o)o.hasOwnProperty(i)&&(n[i]=o[i])},e(t,r)};return function(t,r){e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),Kr=(function(e){Hr(t,e);function t(){return e!==null&&e.apply(this,arguments)||this}return t.findStartPattern=function(r){for(var n=r.getSize(),o=r.getNextSet(0),i=0,a=Int32Array.from([0,0,0,0,0,0]),f=o,u=!1,s=6,h=o;h<n;h++)if(r.get(h)!==u)a[i]++;else{if(i===s-1){for(var c=t.MAX_AVG_VARIANCE,p=-1,l=t.CODE_START_A;l<=t.CODE_START_C;l++){var v=U.patternMatchVariance(a,t.CODE_PATTERNS[l],t.MAX_INDIVIDUAL_VARIANCE);v<c&&(c=v,p=l)}if(p>=0&&r.isRange(Math.max(0,f-(h-f)/2),f,!1))return Int32Array.from([f,h,p]);f+=a[0]+a[1],a=a.slice(2,a.length),a[i-1]=0,a[i]=0,i--}else i++;a[i]=1,u=!u}throw new m},t.decodeCode=function(r,n,o){U.recordPattern(r,o,n);for(var i=t.MAX_AVG_VARIANCE,a=-1,f=0;f<t.CODE_PATTERNS.length;f++){var u=t.CODE_PATTERNS[f],s=this.patternMatchVariance(n,u,t.MAX_INDIVIDUAL_VARIANCE);s<i&&(i=s,a=f)}if(a>=0)return a;throw new m},t.prototype.decodeRow=function(r,n,o){var i=o&&o.get(D.ASSUME_GS1)===!0,a=t.findStartPattern(n),f=a[2],u=0,s=new Uint8Array(20);s[u++]=f;var h;switch(f){case t.CODE_START_A:h=t.CODE_CODE_A;break;case t.CODE_START_B:h=t.CODE_CODE_B;break;case t.CODE_START_C:h=t.CODE_CODE_C;break;default:throw new T}for(var c=!1,p=!1,l="",v=a[0],d=a[1],_=Int32Array.from([0,0,0,0,0,0]),I=0,A=0,E=f,y=0,O=!0,N=!1,S=!1;!c;){var W=p;switch(p=!1,I=A,A=t.decodeCode(n,_,d),s[u++]=A,A!==t.CODE_STOP&&(O=!0),A!==t.CODE_STOP&&(y++,E+=y*A),v=d,d+=_.reduce(function(Ut,Ft){return Ut+Ft},0),A){case t.CODE_START_A:case t.CODE_START_B:case t.CODE_START_C:throw new T}switch(h){case t.CODE_CODE_A:if(A<64)S===N?l+=String.fromCharCode(32+A):l+=String.fromCharCode(32+A+128),S=!1;else if(A<96)S===N?l+=String.fromCharCode(A-64):l+=String.fromCharCode(A+64),S=!1;else switch(A!==t.CODE_STOP&&(O=!1),A){case t.CODE_FNC_1:i&&(l.length===0?l+="]C1":l+="");break;case t.CODE_FNC_2:case t.CODE_FNC_3:break;case t.CODE_FNC_4_A:!N&&S?(N=!0,S=!1):N&&S?(N=!1,S=!1):S=!0;break;case t.CODE_SHIFT:p=!0,h=t.CODE_CODE_B;break;case t.CODE_CODE_B:h=t.CODE_CODE_B;break;case t.CODE_CODE_C:h=t.CODE_CODE_C;break;case t.CODE_STOP:c=!0;break}break;case t.CODE_CODE_B:if(A<96)S===N?l+=String.fromCharCode(32+A):l+=String.fromCharCode(32+A+128),S=!1;else switch(A!==t.CODE_STOP&&(O=!1),A){case t.CODE_FNC_1:i&&(l.length===0?l+="]C1":l+="");break;case t.CODE_FNC_2:case t.CODE_FNC_3:break;case t.CODE_FNC_4_B:!N&&S?(N=!0,S=!1):N&&S?(N=!1,S=!1):S=!0;break;case t.CODE_SHIFT:p=!0,h=t.CODE_CODE_A;break;case t.CODE_CODE_A:h=t.CODE_CODE_A;break;case t.CODE_CODE_C:h=t.CODE_CODE_C;break;case t.CODE_STOP:c=!0;break}break;case t.CODE_CODE_C:if(A<100)A<10&&(l+="0"),l+=A;else switch(A!==t.CODE_STOP&&(O=!1),A){case t.CODE_FNC_1:i&&(l.length===0?l+="]C1":l+="");break;case t.CODE_CODE_A:h=t.CODE_CODE_A;break;case t.CODE_CODE_B:h=t.CODE_CODE_B;break;case t.CODE_STOP:c=!0;break}break}W&&(h=h===t.CODE_CODE_A?t.CODE_CODE_B:t.CODE_CODE_A)}var j=d-v;if(d=n.getNextUnset(d),!n.isRange(d,Math.min(n.getSize(),d+(d-v)/2),!1))throw new m;if(E-=y*I,E%103!==I)throw new Y;var k=l.length;if(k===0)throw new m;k>0&&O&&(h===t.CODE_CODE_C?l=l.substring(0,k-2):l=l.substring(0,k-1));for(var Z=(a[1]+a[0])/2,Q=v+j/2,X=s.length,ht=new Uint8Array(X),q=0;q<X;q++)ht[q]=s[q];var Pt=[new w(Z,r),new w(Q,r)];return new F(l,ht,0,Pt,g.CODE_128,new Date().getTime())},t.CODE_PATTERNS=[Int32Array.from([2,1,2,2,2,2]),Int32Array.from([2,2,2,1,2,2]),Int32Array.from([2,2,2,2,2,1]),Int32Array.from([1,2,1,2,2,3]),Int32Array.from([1,2,1,3,2,2]),Int32Array.from([1,3,1,2,2,2]),Int32Array.from([1,2,2,2,1,3]),Int32Array.from([1,2,2,3,1,2]),Int32Array.from([1,3,2,2,1,2]),Int32Array.from([2,2,1,2,1,3]),Int32Array.from([2,2,1,3,1,2]),Int32Array.from([2,3,1,2,1,2]),Int32Array.from([1,1,2,2,3,2]),Int32Array.from([1,2,2,1,3,2]),Int32Array.from([1,2,2,2,3,1]),Int32Array.from([1,1,3,2,2,2]),Int32Array.from([1,2,3,1,2,2]),Int32Array.from([1,2,3,2,2,1]),Int32Array.from([2,2,3,2,1,1]),Int32Array.from([2,2,1,1,3,2]),Int32Array.from([2,2,1,2,3,1]),Int32Array.from([2,1,3,2,1,2]),Int32Array.from([2,2,3,1,1,2]),Int32Array.from([3,1,2,1,3,1]),Int32Array.from([3,1,1,2,2,2]),Int32Array.from([3,2,1,1,2,2]),Int32Array.from([3,2,1,2,2,1]),Int32Array.from([3,1,2,2,1,2]),Int32Array.from([3,2,2,1,1,2]),Int32Array.from([3,2,2,2,1,1]),Int32Array.from([2,1,2,1,2,3]),Int32Array.from([2,1,2,3,2,1]),Int32Array.from([2,3,2,1,2,1]),Int32Array.from([1,1,1,3,2,3]),Int32Array.from([1,3,1,1,2,3]),Int32Array.from([1,3,1,3,2,1]),Int32Array.from([1,1,2,3,1,3]),Int32Array.from([1,3,2,1,1,3]),Int32Array.from([1,3,2,3,1,1]),Int32Array.from([2,1,1,3,1,3]),Int32Array.from([2,3,1,1,1,3]),Int32Array.from([2,3,1,3,1,1]),Int32Array.from([1,1,2,1,3,3]),Int32Array.from([1,1,2,3,3,1]),Int32Array.from([1,3,2,1,3,1]),Int32Array.from([1,1,3,1,2,3]),Int32Array.from([1,1,3,3,2,1]),Int32Array.from([1,3,3,1,2,1]),Int32Array.from([3,1,3,1,2,1]),Int32Array.from([2,1,1,3,3,1]),Int32Array.from([2,3,1,1,3,1]),Int32Array.from([2,1,3,1,1,3]),Int32Array.from([2,1,3,3,1,1]),Int32Array.from([2,1,3,1,3,1]),Int32Array.from([3,1,1,1,2,3]),Int32Array.from([3,1,1,3,2,1]),Int32Array.from([3,3,1,1,2,1]),Int32Array.from([3,1,2,1,1,3]),Int32Array.from([3,1,2,3,1,1]),Int32Array.from([3,3,2,1,1,1]),Int32Array.from([3,1,4,1,1,1]),Int32Array.from([2,2,1,4,1,1]),Int32Array.from([4,3,1,1,1,1]),Int32Array.from([1,1,1,2,2,4]),Int32Array.from([1,1,1,4,2,2]),Int32Array.from([1,2,1,1,2,4]),Int32Array.from([1,2,1,4,2,1]),Int32Array.from([1,4,1,1,2,2]),Int32Array.from([1,4,1,2,2,1]),Int32Array.from([1,1,2,2,1,4]),Int32Array.from([1,1,2,4,1,2]),Int32Array.from([1,2,2,1,1,4]),Int32Array.from([1,2,2,4,1,1]),Int32Array.from([1,4,2,1,1,2]),Int32Array.from([1,4,2,2,1,1]),Int32Array.from([2,4,1,2,1,1]),Int32Array.from([2,2,1,1,1,4]),Int32Array.from([4,1,3,1,1,1]),Int32Array.from([2,4,1,1,1,2]),Int32Array.from([1,3,4,1,1,1]),Int32Array.from([1,1,1,2,4,2]),Int32Array.from([1,2,1,1,4,2]),Int32Array.from([1,2,1,2,4,1]),Int32Array.from([1,1,4,2,1,2]),Int32Array.from([1,2,4,1,1,2]),Int32Array.from([1,2,4,2,1,1]),Int32Array.from([4,1,1,2,1,2]),Int32Array.from([4,2,1,1,1,2]),Int32Array.from([4,2,1,2,1,1]),Int32Array.from([2,1,2,1,4,1]),Int32Array.from([2,1,4,1,2,1]),Int32Array.from([4,1,2,1,2,1]),Int32Array.from([1,1,1,1,4,3]),Int32Array.from([1,1,1,3,4,1]),Int32Array.from([1,3,1,1,4,1]),Int32Array.from([1,1,4,1,1,3]),Int32Array.from([1,1,4,3,1,1]),Int32Array.from([4,1,1,1,1,3]),Int32Array.from([4,1,1,3,1,1]),Int32Array.from([1,1,3,1,4,1]),Int32Array.from([1,1,4,1,3,1]),Int32Array.from([3,1,1,1,4,1]),Int32Array.from([4,1,1,1,3,1]),Int32Array.from([2,1,1,4,1,2]),Int32Array.from([2,1,1,2,1,4]),Int32Array.from([2,1,1,2,3,2]),Int32Array.from([2,3,3,1,1,1,2])],t.MAX_AVG_VARIANCE=.25,t.MAX_INDIVIDUAL_VARIANCE=.7,t.CODE_SHIFT=98,t.CODE_CODE_C=99,t.CODE_CODE_B=100,t.CODE_CODE_A=101,t.CODE_FNC_1=102,t.CODE_FNC_2=97,t.CODE_FNC_3=96,t.CODE_FNC_4_A=101,t.CODE_FNC_4_B=100,t.CODE_START_A=103,t.CODE_START_B=104,t.CODE_START_C=105,t.CODE_STOP=106,t})(U),Nt=Kr;var Yr=(function(){var e=function(t,r){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(n,o){n.__proto__=o}||function(n,o){for(var i in o)o.hasOwnProperty(i)&&(n[i]=o[i])},e(t,r)};return function(t,r){e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),st=function(e){var t=typeof Symbol=="function"&&Symbol.iterator,r=t&&e[t],n=0;if(r)return r.call(e);if(e&&typeof e.length=="number")return{next:function(){return e&&n>=e.length&&(e=void 0),{value:e&&e[n++],done:!e}}};throw new TypeError(t?"Object is not iterable.":"Symbol.iterator is not defined.")},Jr=(function(e){Yr(t,e);function t(r,n){r===void 0&&(r=!1),n===void 0&&(n=!1);var o=e.call(this)||this;return o.usingCheckDigit=r,o.extendedMode=n,o.decodeRowResult="",o.counters=new Int32Array(9),o}return t.prototype.decodeRow=function(r,n,o){var i,a,f,u,s=this.counters;s.fill(0),this.decodeRowResult="";var h=t.findAsteriskPattern(n,s),c=n.getNextSet(h[1]),p=n.getSize(),l,v;do{t.recordPattern(n,c,s);var d=t.toNarrowWidePattern(s);if(d<0)throw new m;l=t.patternToChar(d),this.decodeRowResult+=l,v=c;try{for(var _=(i=void 0,st(s)),I=_.next();!I.done;I=_.next()){var A=I.value;c+=A}}catch(X){i={error:X}}finally{try{I&&!I.done&&(a=_.return)&&a.call(_)}finally{if(i)throw i.error}}c=n.getNextSet(c)}while(l!=="*");this.decodeRowResult=this.decodeRowResult.substring(0,this.decodeRowResult.length-1);var E=0;try{for(var y=st(s),O=y.next();!O.done;O=y.next()){var A=O.value;E+=A}}catch(X){f={error:X}}finally{try{O&&!O.done&&(u=y.return)&&u.call(y)}finally{if(f)throw f.error}}var N=c-v-E;if(c!==p&&N*2<E)throw new m;if(this.usingCheckDigit){for(var S=this.decodeRowResult.length-1,W=0,j=0;j<S;j++)W+=t.ALPHABET_STRING.indexOf(this.decodeRowResult.charAt(j));if(this.decodeRowResult.charAt(S)!==t.ALPHABET_STRING.charAt(W%43))throw new Y;this.decodeRowResult=this.decodeRowResult.substring(0,S)}if(this.decodeRowResult.length===0)throw new m;var k;this.extendedMode?k=t.decodeExtended(this.decodeRowResult):k=this.decodeRowResult;var Z=(h[1]+h[0])/2,Q=v+E/2;return new F(k,null,0,[new w(Z,r),new w(Q,r)],g.CODE_39,new Date().getTime())},t.findAsteriskPattern=function(r,n){for(var o=r.getSize(),i=r.getNextSet(0),a=0,f=i,u=!1,s=n.length,h=i;h<o;h++)if(r.get(h)!==u)n[a]++;else{if(a===s-1){if(this.toNarrowWidePattern(n)===t.ASTERISK_ENCODING&&r.isRange(Math.max(0,f-Math.floor((h-f)/2)),f,!1))return[f,h];f+=n[0]+n[1],n.copyWithin(0,2,2+a-1),n[a-1]=0,n[a]=0,a--}else a++;n[a]=1,u=!u}throw new m},t.toNarrowWidePattern=function(r){var n,o,i=r.length,a=0,f;do{var u=2147483647;try{for(var s=(n=void 0,st(r)),h=s.next();!h.done;h=s.next()){var c=h.value;c<u&&c>a&&(u=c)}}catch(d){n={error:d}}finally{try{h&&!h.done&&(o=s.return)&&o.call(s)}finally{if(n)throw n.error}}a=u,f=0;for(var p=0,l=0,v=0;v<i;v++){var c=r[v];c>a&&(l|=1<<i-1-v,f++,p+=c)}if(f===3){for(var v=0;v<i&&f>0;v++){var c=r[v];if(c>a&&(f--,c*2>=p))return-1}return l}}while(f>3);return-1},t.patternToChar=function(r){for(var n=0;n<t.CHARACTER_ENCODINGS.length;n++)if(t.CHARACTER_ENCODINGS[n]===r)return t.ALPHABET_STRING.charAt(n);if(r===t.ASTERISK_ENCODING)return"*";throw new m},t.decodeExtended=function(r){for(var n=r.length,o="",i=0;i<n;i++){var a=r.charAt(i);if(a==="+"||a==="$"||a==="%"||a==="/"){var f=r.charAt(i+1),u="\0";switch(a){case"+":if(f>="A"&&f<="Z")u=String.fromCharCode(f.charCodeAt(0)+32);else throw new T;break;case"$":if(f>="A"&&f<="Z")u=String.fromCharCode(f.charCodeAt(0)-64);else throw new T;break;case"%":if(f>="A"&&f<="E")u=String.fromCharCode(f.charCodeAt(0)-38);else if(f>="F"&&f<="J")u=String.fromCharCode(f.charCodeAt(0)-11);else if(f>="K"&&f<="O")u=String.fromCharCode(f.charCodeAt(0)+16);else if(f>="P"&&f<="T")u=String.fromCharCode(f.charCodeAt(0)+43);else if(f==="U")u="\0";else if(f==="V")u="@";else if(f==="W")u="`";else if(f==="X"||f==="Y"||f==="Z")u="\x7F";else throw new T;break;case"/":if(f>="A"&&f<="O")u=String.fromCharCode(f.charCodeAt(0)-32);else if(f==="Z")u=":";else throw new T;break}o+=u,i++}else o+=a}return o},t.ALPHABET_STRING="0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%",t.CHARACTER_ENCODINGS=[52,289,97,352,49,304,112,37,292,100,265,73,328,25,280,88,13,268,76,28,259,67,322,19,274,82,7,262,70,22,385,193,448,145,400,208,133,388,196,168,162,138,42],t.ASTERISK_ENCODING=148,t})(U),Tt=Jr;var Zr=(function(){var e=function(t,r){return e=Object.setPrototypeOf||{__proto__:[]}instanceof Array&&function(n,o){n.__proto__=o}||function(n,o){for(var i in o)o.hasOwnProperty(i)&&(n[i]=o[i])},e(t,r)};return function(t,r){e(t,r);function n(){this.constructor=t}t.prototype=r===null?Object.create(r):(n.prototype=r.prototype,new n)}})(),qr=function(e){var t=typeof Symbol=="function"&&Symbol.iterator,r=t&&e[t],n=0;if(r)return r.call(e);if(e&&typeof e.length=="number")return{next:function(){return e&&n>=e.length&&(e=void 0),{value:e&&e[n++],done:!e}}};throw new TypeError(t?"Object is not iterable.":"Symbol.iterator is not defined.")},Vr=(function(e){Zr(t,e);function t(){var r=e!==null&&e.apply(this,arguments)||this;return r.narrowLineWidth=-1,r}return t.prototype.decodeRow=function(r,n,o){var i,a,f=this.decodeStart(n),u=this.decodeEnd(n),s=new z;t.decodeMiddle(n,f[1],u[0],s);var h=s.toString(),c=null;o!=null&&(c=o.get(D.ALLOWED_LENGTHS)),c==null&&(c=t.DEFAULT_ALLOWED_LENGTHS);var p=h.length,l=!1,v=0;try{for(var d=qr(c),_=d.next();!_.done;_=d.next()){var I=_.value;if(p===I){l=!0;break}I>v&&(v=I)}}catch(y){i={error:y}}finally{try{_&&!_.done&&(a=d.return)&&a.call(d)}finally{if(i)throw i.error}}if(!l&&p>v&&(l=!0),!l)throw new T;var A=[new w(f[1],r),new w(u[0],r)],E=new F(h,null,0,A,g.ITF,new Date().getTime());return E},t.decodeMiddle=function(r,n,o,i){var a=new Int32Array(10),f=new Int32Array(5),u=new Int32Array(5);for(a.fill(0),f.fill(0),u.fill(0);n<o;){U.recordPattern(r,n,a);for(var s=0;s<5;s++){var h=2*s;f[s]=a[h],u[s]=a[h+1]}var c=t.decodeDigit(f);i.append(c.toString()),c=this.decodeDigit(u),i.append(c.toString()),a.forEach(function(p){n+=p})}},t.prototype.decodeStart=function(r){var n=t.skipWhiteSpace(r),o=t.findGuardPattern(r,n,t.START_PATTERN);return this.narrowLineWidth=(o[1]-o[0])/4,this.validateQuietZone(r,o[0]),o},t.prototype.validateQuietZone=function(r,n){var o=this.narrowLineWidth*10;o=o<n?o:n;for(var i=n-1;o>0&&i>=0&&!r.get(i);i--)o--;if(o!==0)throw new m},t.skipWhiteSpace=function(r){var n=r.getSize(),o=r.getNextSet(0);if(o===n)throw new m;return o},t.prototype.decodeEnd=function(r){r.reverse();try{var n=t.skipWhiteSpace(r),o=void 0;try{o=t.findGuardPattern(r,n,t.END_PATTERN_REVERSED[0])}catch(a){a instanceof m&&(o=t.findGuardPattern(r,n,t.END_PATTERN_REVERSED[1]))}this.validateQuietZone(r,o[0]);var i=o[0];return o[0]=r.getSize()-o[1],o[1]=r.getSize()-i,o}finally{r.reverse()}},t.findGuardPattern=function(r,n,o){var i=o.length,a=new Int32Array(i),f=r.getSize(),u=!1,s=0,h=n;a.fill(0);for(var c=n;c<f;c++)if(r.get(c)!==u)a[s]++;else{if(s===i-1){if(U.patternMatchVariance(a,o,t.MAX_INDIVIDUAL_VARIANCE)<t.MAX_AVG_VARIANCE)return[h,c];h+=a[0]+a[1],P.arraycopy(a,2,a,0,s-1),a[s-1]=0,a[s]=0,s--}else s++;a[s]=1,u=!u}throw new m},t.decodeDigit=function(r){for(var n=t.MAX_AVG_VARIANCE,o=-1,i=t.PATTERNS.length,a=0;a<i;a++){var f=t.PATTERNS[a],u=U.patternMatchVariance(r,f,t.MAX_INDIVIDUAL_VARIANCE);u<n?(n=u,o=a):u===n&&(o=-1)}if(o>=0)return o%10;throw new m},t.PATTERNS=[Int32Array.from([1,1,2,2,1]),Int32Array.from([2,1,1,1,2]),Int32Array.from([1,2,1,1,2]),Int32Array.from([2,2,1,1,1]),Int32Array.from([1,1,2,1,2]),Int32Array.from([2,1,2,1,1]),Int32Array.from([1,2,2,1,1]),Int32Array.from([1,1,1,2,2]),Int32Array.from([2,1,1,2,1]),Int32Array.from([1,2,1,2,1]),Int32Array.from([1,1,3,3,1]),Int32Array.from([3,1,1,1,3]),Int32Array.from([1,3,1,1,3]),Int32Array.from([3,3,1,1,1]),Int32Array.from([1,1,3,1,3]),Int32Array.from([3,1,3,1,1]),Int32Array.from([1,3,3,1,1]),Int32Array.from([1,1,1,3,3]),Int32Array.from([3,1,1,3,1]),Int32Array.from([1,3,1,3,1])],t.MAX_AVG_VARIANCE=.38,t.MAX_INDIVIDUAL_VARIANCE=.5,t.DEFAULT_ALLOWED_LENGTHS=[6,8,10,12,14],t.START_PATTERN=Int32Array.from([1,1,1,1]),t.END_PATTERN_REVERSED=[Int32Array.from([1,1,2]),Int32Array.from([1,1,3])],t})(U),Dt=Vr;var ct;window.HTNBipReader=function(e,t){let r=e.videoWidth||e.width,n=e.videoHeight||e.height;if(!r||!n)return"";let o=Math.max(1,Math.floor(n*.46)),i=Math.min(1280,r),a=Math.max(1,Math.round(o*i/r));t.width=i,t.height=a;let f=t.getContext("2d",{willReadFrequently:!0});f.drawImage(e,0,Math.floor((n-o)/2),r,o,0,0,i,a);let{data:u}=f.getImageData(0,0,i,a),s=new Uint8ClampedArray(i*a);for(let c=0,p=0;p<s.length;p++,c+=4)s[p]=u[c]+u[c+1]*2+u[c+2]>>2;ct||(ct=[new Nt,new Rt,new Tt,new Dt]);let h=new Et(new mt(new dt(s,i,a)));for(let c of ct)try{let p=c.decode(h),l=String((p==null?void 0:p.getText())||"").trim();if(/^\d{3,32}$/.test(l))return l}catch{}return""};})();

;
} catch(error) {
window.HTNStartup.optionalFailure('bip-reader.js');
} finally {window.HTNStartup.end();}
window.HTNStartup.begin('cadastros33.js');
try {
/* HTN Intranet 34.3 — native catalog and authorized portal entry points.
 * No authentication data, permission overrides or privileged administrative writes here.
 */
(function(g){
'use strict';
const specs=[
 {id:'cad-odc',title:'Ordens de coleta (ODC)',group:'Cadastros e operações',icon:'bi-truck',slugs:['odc','odc_facil'],aliases:['odc','odcfacil','ordemdecoleta','ordensdecoletaodc','ordemcoleta','tfrordemdecoleta','tfrodc','tfrodcfacil'],description:'Acompanhe solicitações, aprovações e coletas.',tabs:[{title:'Solicitações',path:'/odc/grid',branch:'odc_origem',odcDirection:true,fields:[['odc_id','ODC'],['status_desc','Situação'],['odc_origem','Origem'],['odc_destino','Destino'],['odc_volume','Volumes'],['odc_data_solicitacao','Solicitação'],['departamento','Departamento'],['odc_data_prev_coleta','Previsão de coleta']],page:0}]},
 {id:'cad-etiquetas',title:'Etiquetas',group:'Cadastros e operações',icon:'bi-upc',slugs:['etiqueta','etiquetas'],aliases:['etiqueta','etiquetas','emissaoetiquetas','emissaodeetiquetas','geradordeetiquetas','impressaoetiquetas','impressaodeetiquetas','tfretiqueta','tfretiquetas'],description:'Prepare etiquetas de produtos ou vendedores.',kind:'labels'},
 {id:'cad-bip',title:'BIP — Campanhas',group:'Cadastros e operações',icon:'bi-tags',slugs:['bip'],aliases:['bip','cadastrobip','cadastrodebip','campanhasbip','campanhasdobip','bipcampanhas','tfrcadastrobip'],description:'Acompanhe os cadastros de campanhas do BIP.',tabs:[{title:'Campanhas',path:'/tb_bip',branch:'bip_filial_cod',fields:[['bip_descricao','Campanha'],['bip_id','Código'],['bip_filial_cod','Filial'],['bip_vigencia_inicial','Início'],['bip_vigencia_final','Fim'],['bip_ativo','Ativa']],page:0}]},
 {id:'cad-piramide',title:'Pirâmide de vendas',group:'Cadastros e operações',icon:'bi-bar-chart-steps',slugs:['piramide','piramidevendas'],aliases:['piramide','piramidevendas','piramidedevendas','tfrpiramidevendas'],description:'Consulte os vendedores do mês de referência.',tabs:[{title:'Vendedores',path:'/PiramideVendasVendedor',branch:'filial',month:'mes_referencia',fields:[['vendedor_nome','Vendedor'],['filial','Filial'],['mes_referencia','Referência']],page:-1,localPage:true}]},
 {id:'cad-avaliacao',title:'Avaliação UA',group:'Cadastros e operações',icon:'bi-clipboard-check',slugs:['avaliacoes_ua'],aliases:['avaliacoesua','avaliacaoua','avaliacaodesetoresua','tfravaliacoesua'],description:'Veja as avaliações disponíveis por setor.',kind:'survey'},
 {id:'cad-robocontas',title:'Robocontas',group:'Infraestrutura e TI',icon:'bi-robot',slugs:['robocontas'],aliases:['robocontas','tfrrobocontas'],description:'Monitoramento de rotinas do Robocontas.',kind:'robot'},
 {id:'cad-scripts',title:'Reinicialização de scripts',group:'Infraestrutura e TI',icon:'bi-terminal',slugs:['reinicializa_script'],aliases:['reinicializascript','reinicializascripts','ajustati','reinicializacaodescripts','tfrreinicializascript'],description:'Consulte a disponibilidade das rotinas da sua filial.',tabs:[{title:'Rotinas',path:'/reinicializa_script',branch:'filial_cod',page:0,fields:[['nome_script','Rotina'],['script_id','Código'],['filial_cod','Filial'],['ativo','Ativa']]}]},
 {id:'cad-acessos',title:'Gerenciamento de acessos',group:'Infraestrutura e TI',icon:'bi-shield-lock',slugs:['gerenciamento_acessos'],aliases:['gerenciamentoacessos','gerenciamentodeacessos','gerenciamentoacesso','gerenciamentodeacesso','gestaoacessos','gestaodeacessos','senhasdoscolaboradores','gerenciamentodesenhas','tfrgerenciamentoacessos'],description:'Consulte a situação dos colaboradores da sua filial.',tabs:[{title:'Colaboradores',path:'/gestao_acessos',branch:'filial_cod',page:0,fields:[['funcionario_nome','Colaborador'],['funcionario_matricula','Matrícula'],['filial_cod','Filial'],['setor','Setor'],['status_use','Situação USE'],['obs','Observação']]}]},
 {id:'cad-integracao',title:'Integração de usuários USE e Wise',group:'Infraestrutura e TI',icon:'bi-person-check',slugs:['integracao_usuarios_infra'],aliases:['integracaousuariosinfra','integracaodeusuarios','integracaousuarios','integracaousuariosuseewise','integracaodeusuariosuseewise','integracaousuariosuse','integracaousewise','tfrintegracaousuariosinfra'],description:'Consulte a integração entre Intranet, USE e Wise.',infra:true,tabs:[
 {title:'Integração USE',path:'/integracao_usuarios/controle',branch:'filial_cod',page:0,params:{limite:'50'},fields:[['funcionario_nome','Colaborador'],['matricula','Matrícula'],['filial_cod','Filial'],['status','Status'],['acao','Ação'],['tentativas','Tentativas'],['data_ultima_tentativa','Última tentativa']]},
 {title:'De-para de cargos',path:'/tb_integra_user_mapa_cargo',page:0,fields:[['descricao_cargo','Cargo'],['cod_wise','Código Wise'],['nivel_cargo_wise','Nível Wise'],['grupo_acesso_intranet','Grupo Intranet'],['usar_na_integracao','Ativo'],['regra_login_use','Regra USE']]},
 {title:'Contas padrão USE',path:'/tb_integra_user_mapa_use_padrao',branch:'filial_cod',page:0,fields:[['filial_cod','Filial'],['regra_login_use','Tipo'],['codigo_use','Código USE'],['loja_use','Loja USE'],['usar_na_integracao','Ativa']]},
 {title:'Contas padrão Intranet',path:'/integra_user_conta_padrao_intranet',branch:'filial_cod',page:0,fields:[['filial_cod','Filial'],['situacao','Situação'],['conta_ativa','Ativa'],['cargos_wise','Cargo Wise']]},
 {title:'Automação',path:'/integracao_usuarios_param',single:true,fields:[['automatico_ativo','Execução automática'],['limite_por_execucao','Limite por execução'],['permitir_inativar_conta_padrao','Liberação automática de conta'],['enviar_email_resumo','Resumo por e-mail'],['data_corte_funcionario','Último corte']]}
 ]}
];
// Keep the original five integration subpages, but make them discoverable as
// three separate native screens. A grant for the original integration module
// covers its own subpages; it never grants another department's module.
const integration=specs.find(s=>s.id==='cad-integracao');
const integrationTabs=integration.tabs;
integration.tabs=[integrationTabs[0]];
specs.push(
 {id:'cad-cargos',title:'Mapeamento de cargos',group:'Infraestrutura e TI',icon:'bi-diagram-3',slugs:['mapeamento_cargos','mapa_cargo'],aliases:['mapeamentodecargos','mapeamentocargos','mapacargo','deparacargos'],description:'Consulte o de-para de cargos entre Wise, Intranet e USE.',infra:true,parent:'cad-integracao',tabs:[integrationTabs[1]]},
 {id:'cad-contas',title:'Contas padrão e automação',group:'Infraestrutura e TI',icon:'bi-toggles',slugs:['contas_padrao','contas_padrao_automacao'],aliases:['contaspadraoeautomacao','contaspadraoautomacao','contaspadrao'],description:'Consulte as contas padrão e o estado da automação de usuários.',infra:true,parent:'cad-integracao',tabs:integrationTabs.slice(2)}
);
const groups=[{id:'cad-group-op',name:'Cadastros e operações',icon:'bi-clipboard-check'},{id:'cad-group-ti',name:'Infraestrutura e TI',icon:'bi-hdd-network'}];
function expand(matches){
 const ids=new Set(matches.map(s=>s.id));
 const output=specs.filter(s=>ids.has(s.id)||s.parent&&ids.has(s.parent));
 return output;
}
const normal=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
function allowedInfra(session){
 if(!session?.token)return false;
 const u=session.user||{},p=session.payload||{};
 const grp=Number(g.HTNAccessRules?.groupCode(session)||u.accessGroup||p.grupo_acesso),
  branch=Number(g.HTNAccessRules?.fixed(session)||u.filial||p.filial||p.filial_cod);
 return [6,7].includes(grp)&&[98,99].includes(branch);
}
function rowDenied(row){const deny=v=>v===false||v===0||['0','false','n','nao','negado','inativo'].includes(normal(v));return ['telas_ativo','telas_acesso','permitido','autorizado','liberado'].some(k=>row?.[k]!=null&&deny(row[k]));}
function isRemoved(row,allowedPanel){
 const removed=new Set(['influencer','influenciador','influenciadores','tfrinfluencer','tfrinfluenciadores','relatorioinfluencer','relatoriodeinfluenciadores','influencerrelatorio','premiogestores','premiacaogestores','premiacaodegestores','premiacoesgestores','tfrpremiogestores','tfrpremiacaogestores']);
 const exact=value=>{const k=normal(value);return removed.has(k)||k.endsWith('m')&&removed.has(k.slice(0,-1));};
 if([row?.telas_nome,row?.telas_descricao,row?.telas_link].some(exact))return true;
 const link=String(row?.telas_link||'');
 try{
  let u=/^https?:\/\//i.test(link)?allowedPanel(link):new URL(link,'https://local-permission.invalid/');
  for(let i=0;i<2&&/^\/AppContainer(?:React|Intranet)\/?$/i.test(u.pathname);i++){
   const target=u.searchParams.get('target');if(!target)return false;u=/^https?:\/\//i.test(target)?allowedPanel(target):new URL(target,u.origin);
  }
  if(!/^\/AppCadastrosReact(?:\/|$)/i.test(u.pathname))return false;
  const hash=u.hash.replace(/^#/,'');const query=new URLSearchParams(hash.includes('?')?hash.split('?').slice(1).join('?'):'');
  const slug=(u.searchParams.get('tela')||query.get('tela')||u.pathname.replace(/^\/AppCadastrosReact\/?/i,'')||hash.split('?')[0]).replace(/^\/|\/$/g,'');
  return /^(?:influencer(?:\/relatorio)?|relatorio|premiogestores)$/i.test(slug)||exact(slug);
 }catch{return false;}
}
function matches(row,allowedPanel,matchGrant=(r,d)=>[r.telas_nome,r.telas_link,r.telas_descricao].map(normal).some(k=>d.aliases.some(a=>k===a||k===a+'m'))){
 const link=String(row?.telas_link??'').trim();
 if(rowDenied(row)||isRemoved(row,allowedPanel))return [];
 const matchName=(names)=>specs.filter(s=>{
  if(!s.aliases.length)return false;
  // Recognize exact screen labels and conventional TFR/TFR...M names, just
  // as the other Intranet modules do. Never infer a grant from a substring.
  const aliases=new Set([...s.aliases,normal(s.title)]);
  for(const a of [...aliases])if(a&&!a.startsWith('tfr'))aliases.add('tfr'+a);
  return names.some(name=>matchGrant({telas_nome:name},{...s,aliases:[...aliases].filter(Boolean)}));
 });
 const names=[row?.telas_nome,row?.telas_descricao].map(normal);
 // The permission name is authoritative even when a portal link has an
 // unrecognized legacy wrapper or an empty destination.
 const named=expand(matchName(names));
 if(named.length)return named;
 const isAbsolute=/^https?:\/\//i.test(link);
 const isRelative=/^\/?App(?:CadastrosReact|ContainerReact|ContainerIntranet)(?:\/|\?|#|$)/i.test(link);
 if(isAbsolute||isRelative){
   try {
     let u=isAbsolute?allowedPanel(link):new URL(link,'https://local-permission.invalid/');
     const get=(p,key)=>{for(const [k,v] of p)if(k.toLowerCase()===key.toLowerCase())return v;return '';};
     // Resolve an explicitly granted portal-wrapper target, not arbitrary hosts.
     for(let depth=0;depth<2&&/^\/AppContainer(?:React|Intranet)\/?$/i.test(u.pathname);depth++){
       const target=get(u.searchParams,'target');if(!target)return [];
       u=/^https?:\/\//i.test(target)?allowedPanel(target):new URL(target,u.origin);
       if(u.origin!=='https://local-permission.invalid'&&/^https?:\/\//i.test(u.href))u=allowedPanel(u.href);
     }
     if(!/^\/AppCadastrosReact(?:\/|$)/i.test(u.pathname))return [];
     const hash=u.hash.replace(/^#/,'');const hashQuery=hash.includes('?')?new URLSearchParams(hash.slice(hash.indexOf('?')+1)):new URLSearchParams();
     const sub=u.pathname.replace(/^\/AppCadastrosReact\/?/i,'').replace(/^\/|\/$/g,'').toLowerCase();
     const tela=String(get(u.searchParams,'tela')||get(hashQuery,'tela')||'').trim().toLowerCase();
     const slug=tela||sub||hash.split('?')[0].replace(/^\/|\/$/g,'').toLowerCase();
     if(slug){
       const exact=specs.filter(s=>s.slugs.includes(slug));
       if(exact.length)return expand(exact);
       const n=normal(slug);
       // These names are only accepted inside a granted AppCadastrosReact URL.
       if(['bipliquida','tfrbipliquida'].includes(n))return expand(specs.filter(s=>s.id==='cad-bip'));
       const mapped=matchName([n]);if(mapped.length)return expand(mapped);
       return [];
     }
     return expand(matchName(names));
   }catch{return []}
 }
 return expand(matchName([...names,normal(link)]));
}
function odcLevel(data){
 if(typeof data==='string'){try{data=JSON.parse(data)}catch{return 0;}}
 if(!data||typeof data!=='object'||Array.isArray(data)||data.Erro||data.erro||data.error||data.sucesso===false||data.success===false||data.autorizado===false||data.permitido===false)return 0;
 if(data.data&&typeof data.data==='object')return odcLevel(data.data);
 const n=Number(data.nivel);return Number.isInteger(n)&&n>0&&n<100?n:0;
}
function urlFor(tab,query,page){
 const p=new URLSearchParams(tab.params||{});
 if(!tab.single&&tab.page!==undefined)p.set('pagina',String(tab.localPage?tab.page:page));
 if(tab.branch&&query.branch)p.set(tab.odcDirection&&query.direction==='destino'?'odc_destino':tab.branch,query.branch);
 if(tab.month&&query.month)p.set(tab.month,query.month+'-01');
 if(query.status==='active'||query.status==='inactive')p.set('ativo',query.status==='active'?'true':'false');
 if(tab.path==='/reinicializa_script'&&query.scriptName)p.set('nome_script',query.scriptName);
 if(tab.path==='/gestao_acessos'||tab.path==='/integracao_usuarios/controle'){
  if(query.employeeName)p.set('funcionario_nome',query.employeeName);
  if(query.registration)p.set(tab.path==='/gestao_acessos'?'funcionario_matricula':'matricula',query.registration);
 }
 if(tab.period){ p.set('premiogestor_mes',String(Number(query.month.slice(5))));p.set('premiogestor_ano',query.month.slice(0,4));}
 return tab.path+(p.toString()?'?'+p.toString():'');
}
function decode(data,depth=0){
 if(depth>5)return [];
 if(Array.isArray(data))return data.filter(x=>x&&typeof x==='object'&&!Array.isArray(x));
 if(typeof data==='string'){try{return decode(JSON.parse(data),depth+1)}catch{throw Error('O servidor retornou um formato não reconhecido.');}}
 if(!data||typeof data!=='object')return [];
 if(data.Erro||data.erro||data.error||data.sucesso===false||data.success===false)throw Error('O servidor não confirmou a consulta.');
 for(const k of ['rows','data','dados','listHelper','Result','result','items','registros'])if(data[k]!=null)return decode(data[k],depth+1);
 return [data];
}
// Code 128 pattern table from the bundled ZXing (Apache-2.0) decoder.
const CODE128=["212222","222122","222221","121223","121322","131222","122213","122312","132212","221213","221312","231212","112232","122132","122231","113222","123122","123221","223211","221132","221231","213212","223112","312131","311222","321122","321221","312212","322112","322211","212123","212321","232121","111323","131123","131321","112313","132113","132311","211313","231113","231311","112133","112331","132131","113123","113321","133121","313121","211331","231131","213113","213311","213131","311123","311321","331121","312113","312311","332111","314111","221411","431111","111224","111422","121124","121421","141122","141221","112214","112412","122114","122411","142112","142211","241211","221114","413111","241112","134111","111242","121142","121241","114212","124112","124211","411212","421112","421211","212141","214121","412121","111143","111341","131141","114113","114311","411113","411311","113141","114131","311141","411131","211412","211214","211232","2331112"];
function barcode128(code){
 const str=String(code);if(!/^\d{1,9}$/.test(str))throw Error('Código numérico inválido.');
 const values=[104,...str.split('').map(c=>c.charCodeAt(0)-32)];
 let check=values[0];for(let i=1;i<values.length;i++)check+=i*values[i];
 values.push(check%103,106);let x=10,rects='';
 for(const value of values){let black=true;for(const w of CODE128[value]){const n=Number(w);if(black)rects+='<rect x="'+x+'" y="0" width="'+n+'" height="35" fill="#000"/>';x+=n;black=!black;}}
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+(x+10)+' 35" role="img" aria-label="Código de barras Code 128" shape-rendering="crispEdges"><rect width="'+(x+10)+'" height="35" fill="#fff"/>'+rects+'</svg>';
}
function scriptActive(v){return v===true||v===1||['1','true','s','sim','ativo'].includes(normal(v));}
function display(v){
 if(v===null||v===undefined||v==='')return '—';
 if(typeof v==='boolean')return v?'Sim':'Não';
 if(typeof v==='object')return '—';
 const s=String(v);
 if(/^1899-12-30/.test(s))return '—';
 if(/^\d{4}-\d{2}-\d{2}/.test(s))return s.slice(8,10)+'/'+s.slice(5,7)+'/'+s.slice(0,4)+(s.length>=16?' '+s.slice(11,16):'');
 return s.slice(0,500);
}
function render(ctx,spec){
 const {A,E,screen,loading,empty,alertBox,go,state,root,branch:initialBranch,authorizedOpen}=ctx;
 let scopeBranch=String(initialBranch?.()||'');
 const branch=()=>scopeBranch;
 const scopedCtx={...ctx,branch};
 const openAction=(title)=>ctx.actionModal?ctx.actionModal(title):null;
 const closeAction=()=>ctx.closeActionModal?.();
 const confirmAction=async(title,message,verb)=>ctx.confirmModal?ctx.confirmModal(title,message,verb):!!g.confirm?.(message);
 const admin=()=>!!ctx.isAdmin?.();
 const scriptAdmin=()=>admin()&&[98,99].includes(Number(g.HTNAccessRules?.fixed(A.session)||A.session?.user?.filial||A.session?.payload?.filial));
 const readOnlyAccess=!!state.grants.get(spec.id)?.readOnlyAccess;
 const accountBranch=()=>String(g.HTNAccessRules?.fixed(A.session)||A.session?.user?.filial||A.session?.payload?.filial||'');
 const resolveBranch=value=>readOnlyAccess?accountBranch():ctx.resolveBranch?String(ctx.resolveBranch(value)||''):String(initialBranch?.()||'');
 const session=A.session;
 const valid=()=>A.session===session&&!!session?.token&&state.grants.has(spec.id)&&!state.grants.get(spec.id)?.portalOnly&&(!state.grants.get(spec.id)?.localOnly||spec.kind==='labels'&&g.HTNAccessRules?.groupCode(session)==='7')&&(!spec.infra||allowedInfra(session));
 const visible=()=>valid()&&root.isConnected;
 
 const authorized=valid();
 if(!authorized){screen('Módulo indisponível','','bi-shield-lock',empty('Sua conta não possui permissão para este módulo.'));return;}
 const official=authorized&&ctx.hasOfficial?'<button type="button" data-cad-portal class="btn secondary full"><i class="bi bi-box-arrow-up-right"></i> '+(spec.id==='cad-scripts'?'Gerenciar scripts no módulo oficial':spec.id==='cad-acessos'?'Gerenciar acessos no módulo oficial':'Abrir módulo oficial')+'</button>':'';
 const heading='<div class="cad-toolbar"><button type="button" class="btn secondary cad-back" data-route="modules"><i class="bi bi-arrow-left"></i> Módulos</button>'+official+'</div>';
 const by=q=>root.querySelector(q);
 // Tabs rebuild the form after opening; preserve the same authorization guard.
 function secureControls(){
  if(valid())return;
  root.querySelectorAll('.cad-form input,.cad-form select,.cad-form textarea,.cad-form button,[data-cad-new],[data-cad-portal],#cad-load').forEach(x=>{x.disabled=true;});
 }
 function bindOfficial(){const b=by('[data-cad-portal]');if(b)b.onclick=()=>{if(valid())authorizedOpen();};secureControls();}

 if(spec.kind==='robot'){
  screen(spec.title,'','bi-robot',heading+'<div class="panel cad-message"><i class="bi bi-robot"></i><h3>Monitoramento de rotinas</h3><p>'+E(ctx.hasOfficial?'Abra o painel oficial para consultar as rotinas.':'O servidor não informou um painel web do Robocontas. Não há uma consulta de monitoramento definida no script original.')+'</p></div>');
  bindOfficial();return;
 }
 if(spec.kind==='labels'){
  const models={auto:'Autosserviço',vitrine:'Vitrine',preco:'Preço',vendedor:'Etiqueta vendedor'};
  screen(spec.title,'Gerador local de etiquetas',spec.icon,heading+'<button type="button" id="cad-label-add" class="btn primary full"><i class="bi bi-plus-circle"></i> Adicionar etiqueta</button><section class="panel"><h3>Etiquetas geradas</h3><div id="cad-labels"></div><button class="btn secondary full" type="button" id="cad-label-export" disabled><i class="bi bi-download"></i> Exportar folha de etiquetas</button><p class="note">Código de barras Code 128 gerado localmente. A impressão depende do suporte do Android.</p></section>');
  bindOfficial();const host=by('#cad-labels'),list=[],exportButton=by('#cad-label-export');
  const price=v=>v===''?'':'R$ '+Number(v).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
  const preview=r=>'<div class="cad-label-sheet"><strong>'+E(models[r.model])+'</strong>'+barcode128(r.code)+'<b>'+E(r.code)+'</b>'+(r.model==='preco'?'<span class="cad-price-label">'+(r.from!==''?'De '+E(price(r.from))+' · ':'')+'Por '+E(price(r.to))+'</span>':'')+'</div>';
  function draw(){
   host.innerHTML=list.length?list.map((r,i)=>'<article class="cad-label cad-label-real"><div>'+preview(r)+'<small>'+E(r.qty)+' unidade(s)</small></div><div><button type="button" class="icon-btn" aria-label="Editar etiqueta" data-label-edit="'+i+'"><i class="bi bi-pencil"></i></button><button type="button" class="icon-btn" aria-label="Excluir etiqueta" data-cad-remove="'+i+'"><i class="bi bi-trash"></i></button></div></article>').join(''):empty('Nenhuma etiqueta gerada.');
   exportButton.disabled=!list.length;
   host.querySelectorAll('[data-label-edit]').forEach(b=>b.onclick=()=>editLabel(Number(b.dataset.labelEdit)));
   host.querySelectorAll('[data-cad-remove]').forEach(b=>b.onclick=async()=>{const r=list[Number(b.dataset.cadRemove)];if(!valid()||!r)return;if(await confirmAction('Excluir etiqueta','Remover a etiqueta '+r.code+' da folha?','Excluir')&&valid()){const i=list.indexOf(r);if(i>=0)list.splice(i,1);draw();}});
  }
  function editLabel(index=-1){
   if(!valid())return;
   const old=index>=0?list[index]:null,r=old||{code:'',model:'auto',qty:'1',from:'',to:''};
   const panel=openAction(old?'Editar etiqueta':'Adicionar etiqueta');if(!panel)return;
   panel.innerHTML='<form class="cad-form"><div class="fields"><label class="field wide">Código<input name="code" inputmode="numeric" pattern="[0-9]{1,9}" maxlength="9" value="'+E(r.code)+'" required></label><label class="field wide">Modelo<select name="model">'+Object.entries(models).map(([v,t])=>'<option value="'+v+'" '+(r.model===v?'selected':'')+'>'+E(t)+'</option>').join('')+'</select></label><label class="field wide">Quantidade<input name="qty" type="number" min="1" max="100" value="'+E(r.qty)+'" required></label><label class="field" data-label-price>Preço de<input name="from" type="number" step=".01" min="0" value="'+E(r.from)+'"></label><label class="field" data-label-price>Preço por<input name="to" type="number" step=".01" min="0" value="'+E(r.to)+'"></label></div><div class="form-actions"><button type="button" class="btn secondary" data-label-cancel>Cancelar</button><button type="submit" class="btn primary">Salvar etiqueta</button></div></form>';
   const f=panel.querySelector('form'),code=f.elements.code,model=f.elements.model;
   function sync(reset=false){const text=String(code.value||'');code.setCustomValidity('');if(reset&&text){if(text.length<8)model.value='vendedor';else if(model.value==='vendedor')model.value='auto';}panel.querySelectorAll('[data-label-price]').forEach(n=>n.hidden=model.value!=='preco');f.elements.to.required=model.value==='preco';}
   code.oninput=()=>sync(true);model.onchange=()=>sync();sync();
   panel.querySelector('[data-label-cancel]').onclick=closeAction;
   f.onsubmit=e=>{e.preventDefault();if(!valid()||!panel.isConnected||!f.reportValidity())return;const d=new FormData(f),codeValue=String(d.get('code')),m=String(d.get('model')),qty=Number(d.get('qty'));if(!/^\d{1,9}$/.test(codeValue)||!models[m]||!Number.isInteger(qty)||qty<1||qty>100||((m==='vendedor')!==(codeValue.length<8))){code.setCustomValidity('Confira o código e o modelo.');f.reportValidity();return;}const from=m==='preco'?String(d.get('from')||''):'',to=m==='preco'?String(d.get('to')||''):'';if(m==='preco'&&(!to||Number(to)<0||!Number.isFinite(Number(to))))return;const entry={code:codeValue,model:m,qty,from,to};if(old){const i=list.indexOf(old);if(i<0)return;list[i]=entry;}else list.push(entry);closeAction();draw();};
  }
  by('#cad-label-add').onclick=()=>editLabel();
  exportButton.onclick=()=>{
   if(!valid()||!list.length)return;
   const total=list.reduce((n,r)=>n+Number(r.qty),0);if(total>300){ctx.notify('Exporte até 300 etiquetas por folha.');return;}
   const html='<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Etiquetas HTN</title><style>body{font:14px Arial;margin:15mm}.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:5mm}.label{border:1px solid #aaa;padding:5mm;text-align:center;break-inside:avoid}.label svg{width:100%;height:20mm}.label strong,.label b{display:block}</style><div class="grid">'+list.flatMap(r=>Array.from({length:r.qty},()=>'<div class="label">'+preview(r)+'</div>')).join('')+'</div></html>';
   const blob=new Blob([html],{type:'text/html;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='HTN-Etiquetas.html';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
  };
  draw();return;
 }
 if(spec.kind==='survey'){
  screen(spec.title,spec.description,spec.icon,heading+'<div class="panel"><button type="button" class="btn primary full" id="cad-load"><i class="bi bi-arrow-clockwise"></i> Consultar avaliações</button></div><div id="cad-results"></div>');
  bindOfficial();const node=by('#cad-results'),b=by('#cad-load');let seq=0;
  let questions=[];
  function buildForm(data){
    questions=[];
    const cards=data.map(r=>{
      let q=r.perguntas;if(typeof q==='string'){try{q=JSON.parse(q)}catch{q=[]}}
      if(!Array.isArray(q)||!Number.isInteger(Number(r.setorId))||Number(r.setorId)<=0)return '';
      return '<section class="panel"><h3>'+E(r.setorNome||'Setor')+'</h3>'+q.slice().sort((a,b)=>Number(a.ordem||0)-Number(b.ordem||0)).map(item=>{
        const id=Number(item.id),setor=Number(r.setorId),type=String(item.tipo),required=item.obrigatoria===true||item.obrigatoria===1||item.obrigatoria==='true';
        if(!Number.isInteger(id)||id<=0||!['JOINHA','NOTA','TEXTO'].includes(type))return '<p class="cad-question">Pergunta disponível no módulo oficial.</p>';
        const name='q'+questions.length;questions.push({id,setor,type,required,name});
        const req=required?' required':'';
        let input=type==='TEXTO'?'<textarea name="'+name+'" rows="3"'+req+' placeholder="Digite sua resposta"></textarea>':type==='NOTA'?'<select name="'+name+'"'+req+'><option value="">Selecione uma nota</option>'+Array.from({length:10},(_,i)=>'<option value="'+(i+1)+'">'+(i+1)+'</option>').join('')+'</select>':'<select name="'+name+'"'+req+'><option value="">Selecione a avaliação</option><option value="positivo">Positiva</option><option value="negativo">Negativa</option></select>';
        return '<label class="cad-question">'+E(item.enunciado||'Pergunta')+(required?' *':'')+input+'</label>';
      }).join('')+'</section>';
    }).join('');
    if(!questions.length){node.innerHTML=empty('Nenhuma avaliação disponível neste formato.');return;}
    node.innerHTML='<form id="cad-survey">'+cards+'<div class="panel cad-form"><label class="check"><input type="checkbox" required> Confirmo que revisei minhas respostas.</label><button type="submit" class="btn primary full">Enviar avaliações</button><p id="cad-survey-status" role="status"></p></div></form>';
    const form=by('#cad-survey'),send=form.querySelector('button[type=submit]'),msg=by('#cad-survey-status');
    form.onsubmit=async e=>{
      e.preventDefault();if(!valid()||state.route!==spec.id||root.classList.contains('htn-inactive')||send.disabled||!form.reportValidity())return;
      const values=new FormData(form),body=questions.filter(q=>String(values.get(q.name)||'').trim()).map(q=>({pergunta_id:q.id,departamento_id:q.setor,resposta_texto:q.type==='NOTA'?Number(values.get(q.name)):String(values.get(q.name)).trim()}));
      if(!body.length){msg.textContent='Preencha pelo menos uma resposta.';return;}
      send.disabled=true;b.disabled=true;msg.textContent='Enviando…';let confirmed=false;
      try{const res=await A.post('/tb_avaliacao_ua/respostas_avaliacao',body,{timeout:25000});if(![200,201].includes(res.status)||res.data?.Erro||res.data?.erro||res.data?.sucesso===false)throw Error('O servidor não confirmou o envio.');confirmed=true;if(visible())node.innerHTML='<div class="panel cad-message"><i class="bi bi-check-circle"></i><h3>Avaliações enviadas</h3><p>Envio confirmado pelo servidor.</p></div>';}catch(err){if(visible())msg.textContent='Não foi possível confirmar o envio. Consulte novamente antes de repetir.';}finally{b.disabled=false;if(!confirmed)send.disabled=false;}
    };
  }
  const load=async()=>{if(!valid()||b.disabled)return;const n=++seq;b.disabled=true;node.innerHTML=loading('Consultando avaliações…');try{const res=await A.get('/tb_avaliacao_ua/perguntas_setor',{timeout:20000});if(!visible()||n!==seq)return;const d=res.data;if(d?.sucesso===false){node.innerHTML=empty(String(d.mensagem||'Nenhuma avaliação pendente.'));return;}const data=decode(d);if(data.length)buildForm(data);else node.innerHTML=empty('Nenhuma avaliação pendente.');}catch(e){if(visible()&&n===seq)node.innerHTML=alertBox(e);}finally{b.disabled=false;}};
  b.onclick=load;state.refresh=load;return;
 }
 const tabs=spec.tabs||[];let ti=0,serial=0,raw=[],localOffset=0;const live=g.HTNCadastrosLive;
 screen(spec.title,spec.description,spec.icon,heading+(authorized&&live?.canCreate(spec)?'<button class="btn primary full cad-new-record" type="button" data-cad-new><i class="bi bi-plus-circle"></i> '+(spec.id==='cad-odc'?'Nova ODC':spec.id==='cad-piramide'?'Adicionar vendedor':spec.id==='cad-bip'?'Nova campanha':'Novo cadastro')+'</button>':'')+(tabs.length>1?'<div class="tabs cad-tabs">'+tabs.map((t,i)=>'<button type="button" data-cad-tab="'+i+'" class="'+(i===0?'active':'')+'">'+E(t.title)+'</button>').join('')+'</div>':'')+'<div id="cad-filter"></div><div id="cad-results" aria-live="polite"></div>');
 bindOfficial();const filter=by('#cad-filter'),result=by('#cad-results');let pager=0,requested=false,last=null;
 const newBtn=by('[data-cad-new]');if(newBtn&&live)newBtn.onclick=()=>{if(!valid())return;const f=filter.querySelector('form'),input=f?.querySelector('[name=branch]');if(input){const next=resolveBranch(input.value);if(!/^\d{1,8}$/.test(next)){ctx.notify('Informe uma filial válida.');return;}scopeBranch=next;}if(valid()){const host=openAction('Novo cadastro');if(host)live.open(scopedCtx,spec,host,null,()=>{if(visible())load(true);});}};
 function drawRows(tab,list){
  const hits=list.filter(r=>!last?.search||tab.fields.some(([k])=>normal(display(r[k])).includes(normal(last.search))));
  const shown=tab.localPage?hits.slice(localOffset,localOffset+50):hits.slice(0,200);
  const detailKind=spec.id==='cad-odc'?'odc':spec.id==='cad-bip'?'bip':'';
  const pyramidDelete=r=>{
   const date=String(r.mes_referencia||'').split('T')[0],parts=date.split('/'),ref=parts.length===3?parts[2]+'-'+parts[1].padStart(2,'0'):date.slice(0,7);
   return spec.id==='cad-piramide'&&/^\d{1,12}$/.test(String(r.id||''))&&Number(r.id)>0&&Number(r.filial)===Number(branch())&&ref===ctx.today().slice(0,7);
  };
  const scriptRow=r=>spec.id==='cad-scripts'&&/^\d{1,12}$/.test(String(r.script_id||''))&&Number(r.script_id)>0&&Number(r.filial_cod)===Number(branch());
  const canRenameScript=r=>scriptAdmin()&&scriptRow(r)&&typeof r.script==='string'&&r.script.length>0&&typeof r.maquina_destino==='string'&&r.maquina_destino.length>0&&typeof r.credencial_tipo==='string'&&r.credencial_tipo.length>0;
  const detailId=r=>detailKind==='odc'?r.odc_id:r.bip_id;
  const canDetail=r=>!!detailKind&&/^\d{1,16}$/.test(String(detailId(r)||''));
  result.innerHTML='<div class="results-bar"><strong>'+E(hits.length)+' registro(s)'+(last?.search?' nesta página':'')+'</strong><small>'+(tab.single?'Configuração':tab.localPage?'Consulta local':'Página '+(pager-(tab.page||0)+1))+'</small></div>'+
   (shown.length?'<div class="records">'+shown.map((r,index)=>'<article class="record cad-record"><div class="record-top"><strong>'+E(tab.single?tab.title:display(r[tab.fields[0][0]]))+'</strong></div><div class="record-grid">'+tab.fields.filter(([k])=>tab.single||k!==tab.fields[0][0]).filter(([k])=>r[k]!=null).map(([k,label])=>'<div class="kv"><small>'+E(label)+'</small><b>'+E(display(r[k]))+'</b></div>').join('')+'</div>'+(authorized&&live?.canEdit(spec,r,branch(),ctx.today())?'<button type="button" class="btn secondary full cad-detail-button" data-cad-edit="'+index+'"><i class="bi bi-pencil-square"></i> Editar</button>':'')+(scriptRow(r)?'<div class="form-actions">'+(scriptActive(r.ativo)?'<button type="button" class="btn primary" data-cad-run="'+index+'"><i class="bi bi-play-fill"></i> Executar</button>':'')+(canRenameScript(r)?'<button type="button" class="btn secondary" data-script-edit="'+index+'"><i class="bi bi-pencil"></i> Editar</button>':'')+(scriptAdmin()?'<button type="button" class="btn secondary" data-cad-toggle="'+index+'">'+(scriptActive(r.ativo)?'Inativar':'Ativar')+'</button>':'')+'</div><p role="status" data-cad-script-feedback="'+index+'"></p>':'')+(pyramidDelete(r)?'<button type="button" class="btn secondary full" data-pyramid-delete="'+index+'"><i class="bi bi-trash"></i> Excluir vendedor</button>':'')+(spec.id==='cad-acessos'?'<button type="button" class="btn secondary full" data-cad-access-details="'+index+'"><i class="bi bi-person-vcard"></i> Detalhes</button>':'')+(canDetail(r)?'<button type="button" class="btn secondary full cad-detail-button" data-cad-detail="'+index+'"><i class="bi bi-list-ul"></i> '+(detailKind==='bip'?'Ver produtos da campanha':'Ver detalhes da ODC')+'</button><div data-cad-detail-result="'+index+'"></div>':'')+'</article>').join('')+'</div>':empty(last?.search?'Nenhum resultado para a busca nesta página.':'Nenhum registro encontrado.'))+
   (!tab.single?'<div class="cad-pages"><button type="button" data-cad-prev class="btn secondary" '+(tab.localPage?localOffset===0:pager===tab.page?'disabled':'')+'>Anterior</button><button type="button" data-cad-next class="btn secondary" '+((tab.localPage?localOffset+50>=hits.length:raw.length===0)?'disabled':'')+'>Próxima</button></div>':'');
  result.querySelectorAll('[data-script-edit]').forEach(b=>b.onclick=()=>{
   const r=shown[Number(b.dataset.scriptEdit)];if(!valid()||!r||!canRenameScript(r))return;
   const panel=openAction('Editar rotina');if(!panel)return;
   panel.innerHTML='<form class="cad-form"><div class="fields"><label class="field wide">Nome da rotina<input name="name" value="'+E(r.nome_script||'')+'" maxlength="150" required></label><label class="field">Filial<input value="'+E(r.filial_cod)+'" readonly></label></div><p class="note">O comando, destino e credenciais permanecem inalterados. Para editar a configuração de execução, utilize o módulo oficial.</p><div class="form-actions"><button type="button" class="btn secondary" data-cad-cancel>Cancelar</button><button type="submit" class="btn primary">Salvar</button></div><p role="status"></p></form>';
   const f=panel.querySelector('form'),save=f.querySelector('button[type=submit]'),msg=f.querySelector('[role=status]');panel.querySelector('[data-cad-cancel]').onclick=closeAction;
   const original={script_id:Number(r.script_id),filial_cod:Number(r.filial_cod),maquina_destino:r.maquina_destino,credencial_tipo:r.credencial_tipo,script:r.script,ativo:scriptActive(r.ativo)};
   f.onsubmit=async e=>{e.preventDefault();if(!valid()||!panel.isConnected||!canRenameScript(r)||save.disabled||!f.reportValidity()||state.route!==spec.id)return;const name=String(new FormData(f).get('name')||'').trim();if(!name||name.length>150)return;save.disabled=true;
    try{const res=await A.post('/reinicializa_script',{...original,nome_script:name},{timeout:25000});if(!live?.confirmed(res))throw Error('Operação não confirmada.');if(valid()&&panel.isConnected){closeAction();ctx.notify('Nome da rotina atualizado.');await load(false);}}catch(e){if(panel.isConnected)msg.textContent='Não foi possível confirmar a alteração.';}finally{save.disabled=false;}
   };
  });
  result.querySelectorAll('[data-cad-run],[data-cad-toggle]').forEach(button=>button.onclick=async()=>{
   const toggle=button.dataset.cadToggle!=null,idx=Number(toggle?button.dataset.cadToggle:button.dataset.cadRun),r=shown[idx];
   const feedback=result.querySelector('[data-cad-script-feedback="'+idx+'"]');
   if(!valid()||state.route!==spec.id||button.disabled||!r||!scriptRow(r)|| (toggle?!scriptAdmin():!scriptActive(r.ativo)))return;
   const name=String(r.nome_script||'Rotina').slice(0,120),verb=toggle?(scriptActive(r.ativo)?'Inativar':'Ativar'):'Executar';
   if(!await confirmAction(verb+' rotina',verb+' "'+name+'" na filial '+branch()+'? Esta operação afeta o ambiente da loja.',verb))return;
   if(!valid()||state.route!==spec.id||!scriptRow(r)||(toggle?!scriptAdmin():!scriptActive(r.ativo)))return;
   button.disabled=true;const rowButtons=result.querySelectorAll('[data-cad-run="'+idx+'"],[data-cad-toggle="'+idx+'"]');rowButtons.forEach(b=>b.disabled=true);
   try{
    const id=String(r.script_id),res=toggle?await A.patch('/reinicializa_script/'+id+'/ativo',{ativo:!scriptActive(r.ativo)},{timeout:25000}):await A.post('/reinicializa_script/'+id+'/executar',{},{timeout:25000});
    if(!live?.confirmed(res))throw Error('O servidor não confirmou a operação.');
    if(visible()&&feedback){feedback.textContent=toggle?'Status atualizado.':'Rotina enviada para execução.';if(toggle){await load(false);}}
   }catch(e){if(visible()&&feedback)feedback.textContent='Não foi possível confirmar a operação. Confira o status antes de tentar novamente.';}
   finally{rowButtons.forEach(b=>b.disabled=false);button.disabled=false;}
  });
  result.querySelectorAll('[data-pyramid-delete]').forEach(b=>b.onclick=async()=>{
   const r=shown[Number(b.dataset.pyramidDelete)];if(!valid()||!r||!pyramidDelete(r)||b.disabled)return;
   if(!await confirmAction('Excluir vendedor','Remover "'+String(r.vendedor_nome||'vendedor').slice(0,100)+'" da Pirâmide de Vendas do mês atual?','Excluir')||!valid()||!pyramidDelete(r)||state.route!==spec.id)return;
   b.disabled=true;try{const resp=await A.delete('/PiramideVendasVendedor/'+Number(r.id),undefined,{timeout:25000});if(!live?.confirmed(resp))throw Error('Exclusão não confirmada.');if(visible()){ctx.notify('Vendedor removido.');await load(true);}}catch(e){if(visible())ctx.notify('Não foi possível confirmar a exclusão.');}finally{b.disabled=false;}
  });
  result.querySelectorAll('[data-cad-access-details]').forEach(b=>b.onclick=()=>{
   const r=shown[Number(b.dataset.cadAccessDetails)];if(!valid()||!r)return;const panel=openAction('Detalhes do acesso');if(!panel)return;
   panel.innerHTML='<div class="record-grid">'+tab.fields.filter(([k])=>r[k]!=null).map(([k,l])=>'<div class="kv"><small>'+E(l)+'</small><b>'+E(display(r[k]))+'</b></div>').join('')+'</div>'+(ctx.hasOfficial?'<button type="button" class="btn primary full" data-access-portal>Gerenciar no módulo oficial</button>':'')+'<button type="button" class="btn secondary full" data-access-close>Fechar</button>';
   panel.querySelector('[data-access-close]').onclick=closeAction;const portal=panel.querySelector('[data-access-portal]');if(portal)portal.onclick=()=>{if(valid()){closeAction();authorizedOpen();}};
  });
  result.querySelectorAll('[data-cad-edit]').forEach(button=>button.onclick=()=>{const r=shown[Number(button.dataset.cadEdit)];if(valid()&&r&&live?.canEdit(spec,r,branch(),ctx.today())){const host=openAction('Editar registro');if(host)live.open(scopedCtx,spec,host,r,()=>{if(visible())load(true);});}});
  result.querySelectorAll('[data-cad-detail]').forEach(button=>button.onclick=async()=>{
   const index=Number(button.dataset.cadDetail),r=shown[index],host=result.querySelector('[data-cad-detail-result="'+index+'"]');
   if(!valid()||!r||!canDetail(r)||button.disabled||!host)return;
   if(host.dataset.expanded==='true'){host.textContent='';host.dataset.expanded='false';return;}
   button.disabled=true;host.innerHTML=loading('Carregando detalhes…');
   const id=String(detailId(r));const path=detailKind==='odc'?'/odc?odc_id='+encodeURIComponent(id):'/tb_bip_itens?bip_id='+encodeURIComponent(id);
   try{
    const res=await A.get(path,{timeout:20000});if(!visible()||!host.isConnected)return;
    const list=decode(res.data),fields=detailKind==='odc'?[['odc_id','ODC'],['status_desc','Situação'],['odc_origem','Origem'],['odc_destino','Destino'],['odc_volume','Volumes'],['odc_data_solicitacao','Solicitação'],['odc_data_prev_coleta','Previsão'],['odc_obs','Observações']]:[['marca_cod','Marca'],['produto_cod','Produto']];
    host.innerHTML=list.length?'<div class="cad-detail-list">'+list.slice(0,100).map(item=>'<div class="cad-detail-row">'+fields.filter(([k])=>item[k]!=null).map(([k,l])=>'<div class="kv"><small>'+E(l)+'</small><b>'+E(display(item[k]))+'</b></div>').join('')+'</div>').join('')+'</div>':empty('Nenhum detalhe encontrado.');
    host.dataset.expanded='true';
    if(detailKind==='bip'&&Number(r.bip_filial_cod)===Number(branch())){
     const canManage=()=>valid()&&state.route===spec.id&&host.isConnected&&Number(r.bip_filial_cod)===Number(branch());
     const add=document.createElement('button');add.type='button';add.className='btn primary full';add.textContent='Adicionar produto';host.append(add);
     add.onclick=()=>{
      if(!canManage())return;const panel=openAction('Adicionar produto à campanha');if(!panel)return;
      panel.innerHTML='<form class="cad-form"><div class="fields"><label class="field">Marca<input name="marca" inputmode="numeric" pattern="[0-9]{1,9}" required></label><label class="field">Produto<input name="produto" inputmode="numeric" pattern="[0-9]{1,9}" required></label></div><div class="form-actions"><button type="button" class="btn secondary" data-cad-cancel>Cancelar</button><button type="submit" class="btn primary">Adicionar</button></div><p role="status"></p></form>';
      const form=panel.querySelector('form');panel.querySelector('[data-cad-cancel]').onclick=closeAction;
      form.onsubmit=async ev=>{ev.preventDefault();const b=form.querySelector('button[type=submit]'),msg=form.querySelector('p');if(!canManage()||!panel.isConnected||b.disabled||!form.reportValidity())return;const d=new FormData(form),marca=Number(d.get('marca')),produto=Number(d.get('produto'));if(!Number.isSafeInteger(marca)||!Number.isSafeInteger(produto)||marca<=0||produto<=0)return;if(list.some(x=>Number(x.marca_cod)===marca&&Number(x.produto_cod)===produto)){msg.textContent='Produto já vinculado à campanha.';return;}b.disabled=true;try{const resp=await A.post('/tb_bip_itens',{bip_id:Number(id),marca_cod:marca,produto_cod:produto},{timeout:25000});if(!live?.confirmed(resp))throw Error('Envio não confirmado.');if(canManage()&&panel.isConnected){closeAction();ctx.notify('Produto incluído.');host.dataset.expanded='false';await button.onclick();}}catch(e){if(panel.isConnected)msg.textContent='Não foi possível confirmar o cadastro do item.';}finally{b.disabled=false;}};
     };
     for(const item of list.slice(0,100)){
      const marca=Number(item.marca_cod),produto=Number(item.produto_cod);
      if(!Number.isSafeInteger(marca)||!Number.isSafeInteger(produto)||marca<=0||produto<=0)continue;
      const del=document.createElement('button');del.type='button';del.className='btn secondary full';del.textContent='Excluir '+marca+' / '+produto;host.append(del);
      del.onclick=async()=>{if(!canManage()||del.disabled)return;if(!await confirmAction('Excluir produto','Remover o produto '+marca+' / '+produto+' desta campanha?','Excluir')||!canManage())return;del.disabled=true;try{const resp=await A.delete('/tb_bip_itens/'+Number(id)+'/'+marca+'/'+produto,undefined,{timeout:25000});if(!live?.confirmed(resp))throw Error('Exclusão não confirmada.');if(canManage()){ctx.notify('Produto excluído.');host.dataset.expanded='false';await button.onclick();}}catch(e){if(canManage())ctx.notify('Não foi possível confirmar a exclusão.');}finally{del.disabled=false;}};
     }
    }
   }catch(e){if(visible()&&host.isConnected)host.innerHTML=alertBox(e);}finally{button.disabled=false;}
  });
  const prev=by('[data-cad-prev]'),next=by('[data-cad-next]');
  if(prev){prev.disabled=tab.localPage?localOffset===0:pager===tab.page;prev.onclick=()=>{if(tab.localPage){localOffset=Math.max(0,localOffset-50);drawRows(tab,raw)}else{pager--;load(false)}};}
  if(next)next.onclick=()=>{if(tab.localPage){localOffset+=50;drawRows(tab,raw)}else{pager++;load(false)}};
 }
 function setup(){
  const tab=tabs[ti];serial++;raw=[];localOffset=0;requested=false;last=null;pager=tab.page??0;
  filter.innerHTML='<form class="panel cad-form"><div class="fields">'+(tab.branch?(readOnlyAccess?'<label class="field branch-field locked">Filial<input name="branch" value="'+E(accountBranch())+'" readonly required></label>':ctx.branchField?ctx.branchField('branch'):'<label class="field">Filial<input name="branch" value="'+E(branch())+'" readonly required></label>'):'')+(spec.id==='cad-scripts'?'<label class="field">Status<select name="status" '+(!admin()?'disabled':'')+'><option value="active">Ativos</option>'+(admin()?'<option value="all">Todos</option><option value="inactive">Inativos</option>':'')+'</select></label>':'')+((spec.id==='cad-acessos'||spec.id==='cad-integracao')?'<label class="field">Matrícula<input name="registration" inputmode="numeric" pattern="[0-9]{1,12}" maxlength="12"></label><label class="field wide">Nome do colaborador<input name="employeeName" maxlength="100"></label>':'')+(spec.id==='cad-scripts'?'<label class="field wide">Nome do script<input name="scriptName" maxlength="100"></label>':'')+(tab.odcDirection?'<label class="field">Tipo de ordem<select name="direction"><option value="origem">Enviadas pela filial</option><option value="destino">Destinadas à filial</option></select></label>':'')+((tab.period||tab.month)?'<label class="field">Mês de referência<input name="month" type="month" value="'+E(ctx.today().slice(0,7))+'" required></label>':'')+(!tab.single?'<label class="field wide">Buscar nos resultados<input name="search" type="search" placeholder="Nome, código ou situação"></label>':'')+'</div><button class="btn primary full" type="submit"><i class="bi bi-search"></i> Consultar</button></form>';
  result.innerHTML=empty(authorized?'Selecione Consultar para carregar os dados da sua conta.':'A consulta fica disponível quando sua conta recebe acesso a este módulo.');
  secureControls();
  const f=filter.querySelector('form');f.onsubmit=e=>{e.preventDefault();load(true);};
  state.refresh=()=>load(true);
 }
 async function load(reset){
  if(!valid())return;
  const tab=tabs[ti],f=filter.querySelector('form'),b=f.querySelector('button[type=submit]');
  if(!f.reportValidity()||b.disabled)return;
  if(reset){const data=new FormData(f);const chosen=tab.branch?resolveBranch(data.get('branch')):'';if(tab.branch)scopeBranch=chosen;last={branch:chosen,registration:String(data.get('registration')||'').trim(),employeeName:String(data.get('employeeName')||'').trim().slice(0,100),scriptName:String(data.get('scriptName')||'').trim().slice(0,100),status:spec.id==='cad-scripts'?(admin()?String(data.get('status')||'active'):'active'):'',month:String(data.get('month')||''),search:String(data.get('search')||''),direction:String(data.get('direction')||'origem')};if(tab.branch&&!/^\d{1,8}$/.test(last.branch)){result.innerHTML=empty('Sua filial não foi identificada na sessão.');return;}if(last.registration&&!/^\d{1,12}$/.test(last.registration))return;if((tab.month||tab.period)&&!/^\d{4}-\d{2}$/.test(last.month))return;pager=tab.page??0;localOffset=0;}
  if(!last)return;
  const n=++serial;b.disabled=true;result.innerHTML=loading('Consultando '+tab.title.toLowerCase()+'…');
  try{
   const res=await A.get(urlFor(tab,last,pager),{service:tab.service||'HTN_API',timeout:25000});
   if(!visible()||n!==serial)return;
   raw=decode(res.data);
   if(spec.id==='cad-scripts'){
    raw=raw.filter(r=>Number(r.filial_cod)===Number(last.branch));
    if(last.status==='active'||last.status==='inactive')raw=raw.filter(r=>scriptActive(r.ativo)===(last.status==='active'));
   }
   if(['cad-acessos','cad-integracao','cad-contas'].includes(spec.id)&&tab.branch)raw=raw.filter(r=>(!readOnlyAccess&&r[tab.branch]==null)||Number(r[tab.branch])===Number(last.branch));if(tab.odcDirection)raw=raw.filter(r=>Number(r[last.direction==='destino'?'odc_destino':'odc_origem'])===Number(last.branch));if(spec.id==='cad-bip')raw=raw.filter(r=>Number(r.bip_filial_cod)===Number(last.branch));requested=true;drawRows(tab,raw);
  }catch(e){if(visible()&&n===serial)result.innerHTML=alertBox(e);}finally{b.disabled=false;}
 }
 root.querySelectorAll('[data-cad-tab]').forEach(b=>b.onclick=()=>{ti=Number(b.dataset.cadTab);root.querySelectorAll('[data-cad-tab]').forEach(t=>t.classList.toggle('active',t===b));setup();});
 setup();
}
g.HTNCadastros={specs,groups,matches,isRemoved,allowedInfra,rowDenied,odcLevel,barcode128,render,urlFor,decode,display};
if(typeof module!=='undefined')module.exports=g.HTNCadastros;
})(typeof window!=='undefined'?window:globalThis);

;
} catch(error) {
window.HTNStartup.optionalFailure('cadastros33.js');
} finally {window.HTNStartup.end();}
window.HTNStartup.begin('cadastros-live332.js');
try {
/* Real operation forms for the authorized HTN native catalog.
   API paths and payloads from the supplied AppCadastrosReact bundle.
   The authenticated client sends each write once; the server decides access.
 */
(function(g){
'use strict';
const types=new Set(['cad-odc','cad-bip','cad-piramide']);
const positive=v=>/^\d{1,16}$/.test(String(v??''))&&Number(v)>0&&Number.isSafeInteger(Number(v));
const confirmed=r=>[200,201,204].includes(Number(r?.status))&&!r?.data?.Erro&&!r?.data?.erro&&!r?.data?.error&&r?.data?.sucesso!==false&&r?.data?.success!==false&&(!r?.data?.erros||!Array.isArray(r.data.erros)||r.data.erros.length===0);
const dateSerial=s=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(s))throw Error('Selecione uma data válida.');const t=Date.parse(s+'T00:00:00Z');if(!Number.isFinite(t))throw Error('Data inválida.');return Math.round((t-Date.UTC(1899,11,30))/86400000);};
const dateValue=x=>{if(/^\d{4}-\d{2}-\d{2}/.test(String(x??'')))return String(x).slice(0,10);if(/^\d{1,6}$/.test(String(x??''))&&Number(x)>0)return new Date(Date.UTC(1899,11,30)+Number(x)*86400000).toISOString().slice(0,10);return '';};
const readJpg=f=>new Promise((resolve,reject)=>{if(f?.type!=='image/jpeg'||f.size>4*1024*1024){reject(Error('Envie fotos JPG de até 4 MB.'));return;}const reader=new FileReader();reader.onerror=()=>reject(Error('Não foi possível ler uma foto.'));reader.onload=()=>resolve({base64:String(reader.result).split(',')[1],ext:'.jpg'});reader.readAsDataURL(f);});
function canCreate(spec){return types.has(spec.id);}
function canEdit(spec,row,branch,today){
 if(spec.id==='cad-bip')return positive(row?.bip_id)&&Number(row.bip_filial_cod)===Number(branch);
 return false;
}
function open(ctx,spec,host,row=null,onSaved=()=>{}){
 const {A,E,branch,today,userId,state}=ctx;
 const session=A.session,initialBranch=String(branch()),current=()=>A.session===session&&!!session?.token&&state.route===spec.id&&state.grants.has(spec.id)&&host.isConnected&&String(branch())===initialBranch;
 if(!current()||(!row&&!canCreate(spec))||(row&&!canEdit(spec,row,initialBranch,today())))return;
 const edit=!!row,title=edit?'Editar registro':'Novo cadastro';
 const field=(name,label,type='text',v='',extra='')=>'<label class="field">'+E(label)+'<input name="'+E(name)+'" type="'+E(type)+'" value="'+E(v??'')+'" '+extra+'></label>';
 const area=(name,label,v='')=>'<label class="field wide">'+E(label)+'<textarea name="'+E(name)+'" maxlength="1000" rows="3">'+E(v??'')+'</textarea></label>';
 const statusBox='<p class="cad-live-feedback" data-live-feedback role="status"></p>';
 let fields='',path='',service='HTN_API',saveBody,prepare=null;
 if(!positive(initialBranch)){host.innerHTML='<div class="error">Filial da conta não identificada.</div>';return;}
 if(spec.id==='cad-odc'){
  path='/odc';
  fields='<label class="field wide">Departamento<select name="dep" required disabled><option value="">Consultando departamentos…</option></select></label>'+field('origem','Filial de origem','number',initialBranch,'readonly required')+field('destino','Filial de destino','number','','min="1" step="1" required')+field('volume','Volumes','number','1','min="1" max="99999" step="1" required')+area('obs','Observações')+'<label class="field wide">Fotos da ODC (JPG)<input name="photos" type="file" accept="image/jpeg" multiple required><small>Até 4 MB por foto.</small></label>';
  prepare=async f=>{const select=f.elements.dep;const res=await A.get('/odc/departamentos',{timeout:18000});if(!current())return;const list=g.HTNCadastros.decode(res.data).filter(r=>positive(r.dep_cod));select.innerHTML='<option value="">Selecione o departamento</option>'+list.map(r=>'<option value="'+Number(r.dep_cod)+'">'+E(r.dep_nome||'Departamento '+r.dep_cod)+'</option>').join('');select.disabled=false;if(!list.length)throw Error('Nenhum departamento autorizado retornado.');};
  saveBody=async(f,d)=>{if(!positive(userId())||!positive(d.get('dep'))||!positive(d.get('destino'))||!positive(d.get('volume')))throw Error('Revise departamento, destino e volume.');if(Number(d.get('destino'))===Number(initialBranch))throw Error('Origem e destino devem ser diferentes.');const files=[...f.elements.photos.files];if(!files.length||files.length>5)throw Error('Anexe de 1 a 5 fotos JPG.');const photos=await Promise.all(files.map(readJpg));return {odc_status:96,status_desc:'Aguardando Aprovação',odc_dep_cod:Number(d.get('dep')),odc_origem:Number(initialBranch),odc_destino:Number(d.get('destino')),odc_obs:String(d.get('obs')||'').trim(),odc_volume:Number(d.get('volume')),odc_fotos:{ownsObjects:true,listHelper:photos},odc_user_sol:Number(userId())};};
 }else if(spec.id==='cad-bip'){
  path='/tb_bip';fields=field('descricao','Descrição da campanha','text',row?.bip_descricao||'','required maxlength="150"')+field('filial','Filial','number',initialBranch,'readonly required')+field('inicio','Início da vigência','date',dateValue(row?.bip_vigencia_inicial)||today(),'required')+field('fim','Fim da vigência','date',dateValue(row?.bip_vigencia_final)||today(),'required')+'<label class="check field wide"><input name="ativo" type="checkbox" '+(!row||row.bip_ativo===true||row.bip_ativo===1||row.bip_ativo==='true'?'checked':'')+'> Campanha ativa</label>';
  saveBody=(f,d)=>{if(d.get('fim')<d.get('inicio'))throw Error('O fim da vigência não pode ser anterior ao início.');const descricao=String(d.get('descricao')||'').trim();if(!descricao)throw Error('Informe a descrição.');return {bip_id:row?Number(row.bip_id):0,bip_descricao:descricao,bip_filial_cod:Number(initialBranch),bip_vigencia_inicial:dateSerial(String(d.get('inicio'))),bip_vigencia_final:dateSerial(String(d.get('fim'))),bip_ativo:d.has('ativo')};};
 }else if(spec.id==='cad-piramide'){
  path='/PiramideVendasVendedor';let candidates=[];
  fields=field('filial','Filial','number',initialBranch,'readonly required')+field('referencia','Mês vigente','month',today().slice(0,7),'readonly required')+'<label class="field wide">Colaborador disponível<select name="seller" required disabled><option value="">Consultando colaboradores…</option></select></label>';
  prepare=async f=>{const select=f.elements.seller,params=new URLSearchParams({pagina:'0',mes_referencia:today().slice(0,7)+'-01',filial_cod:initialBranch});const res=await A.get('/PiramideVendasVendedor/Funcionarios?'+params,{timeout:20000});if(!current())return;candidates=g.HTNCadastros.decode(res.data).filter(r=>String(r.funcionario_nome||'').trim()&&/^\d{11}$/.test(String(r.funcionario_cpf??'').replace(/\D/g,''))&&(!r.filial_cod||Number(r.filial_cod)===Number(initialBranch)));select.innerHTML='<option value="">Selecione um colaborador</option>'+candidates.map((r,i)=>'<option value="'+i+'">'+E(r.funcionario_nome)+'</option>').join('');select.disabled=false;if(!candidates.length)throw Error('Nenhum colaborador disponível nesta página.');};
  saveBody=(f,d)=>{const raw=String(d.get('seller')??''),r=raw!==''?candidates[Number(raw)]:null;if(!r)throw Error('Selecione um colaborador disponível.');return {mes_referencia:today().slice(0,7)+'-01',filial:Number(initialBranch),vendedor_cpf:String(r.funcionario_cpf).replace(/\D/g,''),vendedor_nome:String(r.funcionario_nome).trim().toUpperCase()};};
 }
 if(!path||!saveBody)return;
 host.innerHTML='<section class="panel cad-live-panel"><div class="cad-live-heading"><h3>'+E(title)+'</h3><button type="button" class="icon-btn" data-live-close aria-label="Fechar formulário"><i class="bi bi-x-lg"></i></button></div><form class="cad-form"><div class="fields">'+fields+'</div><label class="check"><input type="checkbox" name="confirm" required> Confirmo os dados deste cadastro.</label><button type="submit" class="btn primary full"><i class="bi bi-check2-circle"></i> Salvar no sistema</button>'+statusBox+'</form></section>';
 const f=host.querySelector('form'),b=f.querySelector('[type=submit]'),feedback=host.querySelector('[data-live-feedback]'),close=host.querySelector('[data-live-close]');
 let pending=false;
 close.onclick=()=>{if(!pending){if(ctx.closeActionModal)ctx.closeActionModal();else host.innerHTML='';}};
 const notice=(text,kind='')=>{feedback.textContent=text;feedback.dataset.kind=kind;};
 if(prepare){b.disabled=true;notice('Carregando dados autorizados…');prepare(f).then(()=>{if(current()){notice('');b.disabled=false;}}).catch(e=>{if(current())notice(e?.status===403?'Acesso negado pelo servidor.':String(e.message||'Erro na consulta.'),'error');});}
 f.onsubmit=async ev=>{ev.preventDefault();if(!current()||pending||b.disabled||!f.reportValidity())return;pending=true;b.disabled=true;close.disabled=true;notice('Enviando para o servidor…');let ok=false;try{const body=await saveBody(f,new FormData(f));if(!current())return;const response=await A.post(path,body,{service,timeout:35000});if(!confirmed(response))throw Error('O servidor não confirmou a operação.');ok=true;if(current()){f.querySelectorAll('input,select,textarea').forEach(x=>x.disabled=true);notice('Cadastro confirmado pelo servidor.','success');if(ctx.closeActionModal){ctx.closeActionModal();ctx.notify?.('Registro salvo com sucesso.');}onSaved();}}
 catch(e){if(current())notice(e?.status===401||e?.status===403?'O servidor recusou o acesso.':e?.kind==='timeout'||e?.kind==='network'?'Não foi possível confirmar o envio. Consulte os registros antes de tentar novamente.':String(e.message||'Operação não confirmada.').slice(0,160),'error');}finally{pending=false;close.disabled=false;if(!ok)b.disabled=false;}};
 host.scrollIntoView({block:'start',behavior:'smooth'});
}
g.HTNCadastrosLive={canCreate,canEdit,open,dateSerial,dateValue,confirmed};
if(typeof module!=='undefined')module.exports=g.HTNCadastrosLive;
})(typeof window!=='undefined'?window:globalThis);

;
} catch(error) {
window.HTNStartup.optionalFailure('cadastros-live332.js');
} finally {window.HTNStartup.end();}
window.HTNStartup.begin('rebuild.js');
try {
(()=>{
'use strict';
const localStorage=window.HTNStorage.local;
const A=window.HTNApi,C=window.HTNContracts,config=window.HTN_CONFIG,AR=window.HTNAccessRules,I=window.HTNInsights;
const $$=(q,r=document)=>[...r.querySelectorAll(q)].filter(el=>r!==document||!el.closest('.htn-inactive')), $=(q,r=document)=>r===document?$$(q,r)[0]||null:r.querySelector(q);
const E=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const key=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const pick=(o,keys,alt='')=>{for(const k of keys){if(o&&o[k]!=null&&String(o[k]).trim()!=='')return o[k];}return alt;};
const user=()=>A.session?.user||{},userId=()=>C.uid(user().id),filial=()=>C.branch(AR.fixed(A.session));
function isAdmin(){return AR.isAdmin(A.session,state.accessRows);}
function fixedBranch(){return AR.fixed(A.session);}
function activeBranch(){return AR.active(A.session,state.accessRows,localStorage.getItem(AR.key(A.session)));}
function selectedBranch(value,remember=true){
 const result=AR.resolveBranch(A.session,state.accessRows,value);
 if(!result)throw Error('Informe uma filial numérica válida.');
 if(isAdmin()&&remember)localStorage.setItem(AR.key(A.session),result);
 return result;
}
const numValue=v=>typeof v==='number'?v:Number(String(v??'').replace(/\s/g,'').replace(',','.'))||0;
const money=v=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(numValue(v));
const today=C.today, month=()=>today().slice(0,7)+'-01';
function minusDays(n){const d=new Date(today()+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-n);return d.toISOString().slice(0,10);}
const state={route:'home',generation:0,grants:new Map(),unknown:[],branches:[],accessRows:[],desktopAccessRows:[],desktopAccessStatus:null,refresh:null,cleanup:null,logs:[],toastTimer:null,notices:[],loaded:false,busy:false};
let content=$('#content');
const pageAnchor=document.createComment('active screen');content.before(pageAnchor);
const pages=new Map();let activePage=null,pageSeq=0,pageSession=null;
const LIMIT=500;
function rows(data,depth=0){if(depth>6||data==null)return [];if(Array.isArray(data))return data.filter(v=>v!=null);if(typeof data==='string'){try{return rows(JSON.parse(data),depth+1)}catch{return []}}if(typeof data!=='object')return [];for(const k of ['listHelper','data','Data','Result','result','rows','items','itens','lista','dados','Dados','resultados','records','collection','payload','content'])if(data[k]!=null){const x=rows(data[k],depth+1);if(x.length||Array.isArray(data[k]))return x;}if(data.Erro||data.error||data.message||data.Mensagem)return [];return Object.keys(data).length?[data]:[];}
function unwrap(data){if(data&&typeof data==='object'&&!Array.isArray(data)){for(const k of ['data','Result','result','listHelper'])if(data[k]!=null){const x=data[k];if(Array.isArray(x))return x[0]||{};if(typeof x==='object')return x;}}return Array.isArray(data)?data[0]||{}:data||{};}
function noticeText(v){
 const raw=String(v??'').replace(/<\s*(script|style|noscript|iframe|object)\b[^>]*>[\s\S]*?<\/\s*\1\s*>/gi,'').replace(/<\s*br\s*\/?\s*>/gi,'\n').replace(/<\/\s*(p|div|li|h[1-6]|tr)\s*>/gi,'\n').replace(/<[^>]+>/g,'').replace(/&#(x[0-9a-f]+|\d+);/gi,(_,s)=>{try{const code=s[0].toLowerCase()==='x'?parseInt(s.slice(1),16):Number(s);return code>0&&code<=0x10ffff?String.fromCodePoint(code):''}catch{return ''}}).replace(/&(nbsp|amp|lt|gt|quot|apos|aacute|eacute|iacute|oacute|uacute|atilde|otilde|ccedil|acirc|ecirc|ocirc|agrave);/gi,(_,x)=>({nbsp:' ',amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",aacute:'á',eacute:'é',iacute:'í',oacute:'ó',uacute:'ú',atilde:'ã',otilde:'õ',ccedil:'ç',acirc:'â',ecirc:'ê',ocirc:'ô',agrave:'à'})[x.toLowerCase()]||'').replace(/[\r\t]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim();
 return raw;
}
function parseNoticeValue(v){let x=v;for(let i=0;i<4&&typeof x==='string';i++){const t=x.trim().replace(/^\uFEFF/,'');if(!/^[\[{""]/.test(t))break;try{x=JSON.parse(t)}catch{break}}return x;}
function emptyNoticeMessage(t){return /^(?:ok|sucesso|success|true|false|null|\[\]|\{\}|nenhum(?:a)?\s+(?:alerta|not[ií]cia|notificaç[aã]o|comunicado|registro)(?:\s+(?:encontrad[oa]|dispon[ií]vel))?[.!]?|sem\s+(?:alertas|not[ií]cias|notificaç[õo]es|comunicados|registros)[.!]?|no\s+(?:data|records|results)[.!]?|(?:created|accepted|updated|record created|successfully created|created successfully|request completed|registro criado|criado com sucesso|atualizado com sucesso|registrado com sucesso|operaç[aã]o realizada com sucesso)[.!]?)$/i.test(t.trim());}
// Contratos de notificação do cliente Web fornecido. Usa a mesma sessão HTN das demais telas.
const NOTICE_POLL=600000;
const NOTICE_EMPTY='1899-12-30T00:00:00.000Z';
const noticeDateEmpty=v=>!String(v??'').trim()||/^(?:1899-12-30|0000-00-00)(?:$|[T ])/i.test(String(v).trim())||/^null$/i.test(String(v).trim());
function noticeWhen(v){
 const s=String(v??'').trim();
 if(noticeDateEmpty(s))return '';
 const match=s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}:\d{2}))?/);
 if(!match)return '';
 if(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)){
  const d=new Date(s.replace(' ','T'));
  if(Number.isFinite(d.getTime()))return new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'}).format(d);
 }
 return match[3]+'/'+match[2]+'/'+match[1]+(match[4]?' às '+match[4]:'');
}
function noticeLocal(date=new Date()){
 return new Intl.DateTimeFormat('sv-SE',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZone:'America/Sao_Paulo'}).format(date);
}
function noticeKey(n){return n.id?'id:'+n.id:'text:'+n.type+'|'+n.date+'|'+n.message;}
function noticeUnread(n){return n.type==='S'&&(n.due||noticeDateEmpty(n.viewed));}
function noticeOwn(row,uid,personal){
 const owner=I.text(pick(row,['usuario_codigo','ta.usuario_codigo','user_id','usuario_cod','alerta_usuario_cod','cod_usuario']));
 if(!owner)return true;
 if(!personal&&owner==='0')return true;
 return /^\d+$/.test(owner)&&owner.replace(/^0+(?=\d)/,'')===uid.replace(/^0+(?=\d)/,'');
}
function normalizeOfficialNotices(data,uid,source){
 const raw=parseNoticeValue(data);
 if(emptyNoticeMessage(typeof raw==='string'?raw:''))return [];
 const list=htnCollection(raw,['alertas','notificacoes','avisos','notifications','results','registros','rows']);
 const out=new Map();
 for(const item of list){
  const r=normalizedKeys(item);
  if(!r||typeof r!=='object')continue;
  const kind=I.text(r.alerta_tipo).toUpperCase()||(source==='personal'?'S':'');
  const msg=noticeText(I.text(pick(r,['alerta_msg','alerta_mensagem','alerta_texto','mensagem'])));
  const id=I.text(r.alerta_id);
  if(!msg||!kind||!noticeOwn(r,uid,source==='personal'||kind==='S'))continue;
  if(source==='personal'&&kind!=='S')continue;
  const remind=I.text(r.alerta_lembrar),viewed=I.text(r.alerta_visualizacao);
  if(kind==='S'&&!/^\d{1,18}$/.test(id))continue;
  // Avisos gerais são exibidos separadamente. Só notificações pessoais têm ações de escrita.
  if(r.alerta_ativo===false||r.alerta_ativo===0||/^(?:false|0|n|nao|não|inativo)$/i.test(String(r.alerta_ativo??'')))continue;
  const n={id:/^\d{1,18}$/.test(id)?id:'',type:kind,message:msg.slice(0,24000),date:I.text(r.alerta_envio),viewed,remind,due:source==='feed'&&kind==='S'&&!noticeDateEmpty(remind)};
  out.set(noticeKey(n),n);
 }
 if(list.length&&!out.size&&list.some(x=>!Object.keys(x||{}).some(k=>/^alerta_/i.test(k))))throw Error('Formato de notificações não reconhecido.');
 return [...out.values()];
}
function noticeFailure(data){
 const raw=parseNoticeValue(data);
 if(!raw||Array.isArray(raw)||typeof raw!=='object')return false;
 const r=normalizedKeys(raw);
 return !!(r.erro||r.error||r.success===false||r.sucesso===false||r.ok===false||Number(r.status)>=400);
}
function noticeDiag(path,status,rowsCount){
 const item={rota:String(path).split('?')[0],status:Number(status)||0,registros:rowsCount};
 state.noticeDiagnostics=[...(state.noticeDiagnostics||[]),item].slice(-12);
}
// Avisos de lote de preço: o script web entrega avisos como texto via /alertas/notificacoes.
// Não há contrato de consulta de lotes ou alteração de preço no script fornecido.
function isPriceNotice(n){
 const t=String(n.message||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ');
 return /\blotes?\b[^.!?;\n]{0,90}\b(?:precos?|precificacao|remarcacao)\b/.test(t)||
 /\b(?:precos?|precificacao|remarcacao)\b[^.!?;\n]{0,90}\blotes?\b/.test(t)||
 /\b(?:alteracao|alteracoes|atualizacao|reajuste|mudanca|troca|remarcacao)\s+(?:de|do|dos|no|nos|em)\s+precos?\b/.test(t);
}
function priceNotices(m){return noticeAlive(m)?m.list.filter(isPriceNotice):[];}
function priceStatus(m){
 const count=priceNotices(m).length;
 if(!noticeAlive(m))return {title:'Consultar avisos',kind:'idle',count:0};
 if(m.busy)return {title:'Consultando avisos…',kind:'idle',count};
 if(m.errors.feed||m.errors.personal||m.errors.contracts)return {title:count?'Avisos anteriores · atualização incompleta':'Consulta incompleta',kind:'error',count};
 if(!m.loaded)return {title:'Consultar avisos',kind:'idle',count:0};
 return {title:count?(count===1?'1 aviso de preço':count+' avisos de preço'):'Nenhum aviso de preço',kind:count?'found':'empty',count};
}
function updatePriceShortcut(){
 const p=priceStatus(state.noticeModel);
 const label=$('#price-shortcut-status');
 if(label){label.textContent=p.title;label.dataset.kind=p.kind;}
 const tile=$('#price-shortcut');
 if(tile)tile.dataset.kind=p.kind;
 const dot=$('#price-nav-badge');
 if(dot){dot.hidden=p.kind!=='found';dot.textContent=p.count;}
}
function openPriceNotices(){
 const m=noticeSession();if(!m)return;
 drawer(false);openNoticeCenter(m,'price');
 refreshNotices({manual:true,quiet:true});
}
function priceSearchMarkup(m,list,button){
 const p=priceStatus(m);
 const subtitle=m.busy?'Verificando os avisos da sua conta…':p.kind==='error'?'Algumas consultas falharam. Os avisos abaixo podem estar desatualizados.':m.loaded?'Avisos enviados para a conta conectada.':'Consultando os avisos da conta…';
 const time=m.last&&!m.busy?noticeWhen(new Date(m.last).toISOString()):'';
 return '<section class="price-status '+p.kind+'"><span class="price-status-icon"><i class="bi '+(p.kind==='found'?'bi-tag-fill':p.kind==='error'?'bi-exclamation-circle':'bi-tags')+'"></i></span><div><strong>'+E(p.title)+'</strong><small>'+E(subtitle)+'</small>'+(time?'<small>Última consulta: '+E(time)+'</small>':'')+'</div></section>'+
 '<p class="price-note">Confira o texto do aviso para saber se há um lote para alterar. A ausência de avisos não confirma a ausência de lotes pendentes.</p>'+
 (!m.loaded?loading('Consultando avisos de preço…'):!list.length?empty(p.kind==='error'?'Não foi possível confirmar os avisos. Tente atualizar.':'Nenhum aviso relacionado a lote ou alteração de preço recebido.'):list.slice(0,m.limit).map((item,i)=>'<button type="button" class="nt-item" data-nt-row="'+i+'">'+noticeCard(item)+'</button>').join(''))+
 (list.length>m.limit?button('nt-more','Mostrar mais','bi-chevron-down','secondary',false):'');
}

function noticeSession(){
 if(!A.session?.token)return null;
 if(state.noticeSession!==A.session){
  clearTimeout(state.noticeTimer);
  state.noticeSession=A.session;
  state.noticeModel={session:A.session,personal:[],feed:[],list:[],announced:new Set(),errors:{},loaded:false,last:0,contractsAt:0,busy:false,writing:false,view:'list',filter:'all',selected:'',limit:40,feedback:null};
  state.remoteNotices=[];state.noticeDiagnostics=[];state.noticeBusy=false;updateNoticeBadge();
 }
 return state.noticeModel;
}
function noticeAlive(m){return !!m&&m===state.noticeModel&&m.session===A.session;}
function noticeOpen(m){return noticeAlive(m)&&!$('#modal').hidden&&!!$('#notice-center');}
function combineOfficialNotices(m){
 const items=new Map();
 for(const n of m.personal)items.set(noticeKey(n),{...n});
 for(const n of m.feed){
  const k=noticeKey(n),prior=items.get(k);
  if(n.type==='S'){
   if(n.due)items.set(k,prior?{...prior,due:true,remind:n.remind||prior.remind,message:n.message||prior.message}:n);
   // O feed também pode incluir novas notificações pessoais que a lista ainda não recebeu.
   else if(!prior&&noticeDateEmpty(n.viewed))items.set(k,n);
  }else if(!prior||prior.type!=='S')items.set(k,n);
 }
 m.list=[...items.values()].sort((a,b)=>Number(b.due)-Number(a.due)||Number(noticeUnread(b))-Number(noticeUnread(a))||b.date.localeCompare(a.date)||b.id.localeCompare(a.id,undefined,{numeric:true}));
 state.remoteNotices=m.list;
 updateNoticeBadge();
}
function updateNoticeBadge(){
 const badge=$('#notice-count'),m=state.noticeModel;
 const count=noticeAlive(m)?m.list.filter(noticeUnread).length:0;
 badge.textContent=String(count);badge.hidden=!count;updatePriceShortcut();
}
async function refreshNotices({manual=false,quiet=false}={}){
 const m=noticeSession();if(!m||m.busy||m.writing)return;
 const elapsed=Date.now()-m.last;
 if(!manual&&m.loaded&&elapsed<NOTICE_POLL){scheduleNoticeRefresh(m,NOTICE_POLL-elapsed);return;}
 const uid=C.uid(m.session.user.id);
 clearTimeout(state.noticeTimer);m.busy=true;state.noticeBusy=true;updatePriceShortcut();
 if(noticeOpen(m))renderNoticeCenter(m);
 async function read(path,name){
  try{
   const res=await A.get(path,{timeout:18000,headers:{Accept:'application/json','Content-Type':'application/json'}});
   if(!noticeAlive(m))return;
   if(![200,204,205].includes(res.status)||noticeFailure(res.data))throw Object.assign(Error('Resposta inválida na consulta.'),{status:res.status});
   const list=normalizeOfficialNotices(res.data,uid,name);
   m[name]=list;delete m.errors[name];noticeDiag(path,res.status,list.length);
  }catch(e){if(noticeAlive(m)){m.errors[name]=e;noticeDiag(path,e.status,undefined);}}
 }
 try{
  if(!m.contractsAt||Date.now()-m.contractsAt>=NOTICE_POLL){
   const path=C.noticeContracts(uid);
   try{
    const r=await A.get(path,{timeout:12000,headers:{'Content-Type':'application/json'}});
    if(!noticeAlive(m))return;
    if(noticeFailure(r.data))throw Error('Não foi possível atualizar os avisos de contratos.');
    m.contractsAt=Date.now();delete m.errors.contracts;noticeDiag(path,r.status,undefined);
   }catch(e){if(noticeAlive(m)){m.errors.contracts=e;noticeDiag(path,e.status,undefined);}}
  }
  if(!noticeAlive(m))return;
  await Promise.all([read(C.noticePersonal(uid),'personal'),read(C.noticeFeed(uid),'feed')]);
  if(!noticeAlive(m))return;
  m.loaded=true;m.last=Date.now();
  combineOfficialNotices(m);
 }finally{
  if(noticeAlive(m)){
   m.busy=false;state.noticeBusy=false;updatePriceShortcut();
   scheduleNoticeRefresh(m);
   if(noticeOpen(m))renderNoticeCenter(m);
   else if(!quiet)maybeShowGeneral(m);
  }
 }
}
function scheduleNoticeRefresh(m,delay=NOTICE_POLL){
 clearTimeout(state.noticeTimer);
 if(noticeAlive(m))state.noticeTimer=setTimeout(()=>{if(noticeAlive(m)&&document.visibilityState!=='hidden')refreshNotices().catch(()=>{});},Math.max(1000,delay));
}
function maybeShowGeneral(m){
 if(!noticeAlive(m)||document.visibilityState==='hidden'||!$('#modal').hidden||state.route!=='home'||state.embedded||$('#drawer').classList.contains('open'))return;
 const general=m.list.filter(n=>n.type!=='S');
 if(general.some(n=>!m.announced.has(noticeKey(n)))){
  general.forEach(n=>m.announced.add(noticeKey(n)));
  openNoticeCenter(m,'general');
 }
}
function selectNotice(m,n){
 if(!noticeOpen(m))return;
 m.view='detail';m.selected=noticeKey(n);m.feedback=null;
 renderNoticeCenter(m);
}
function noticeWritePath(action,n,when){
 if(action==='read')return C.noticeRead(n.id);
 if(action==='remember')return C.noticeRemember(n.id,when);
 if(action==='hide')return C.noticeHide(n.id);
 throw Error('Ação desconhecida.');
}
async function writeNotice(m,n,action,when){
 if(!noticeOpen(m)||m.priceMode||m.writing||m.busy||n.type!=='S'||!m.list.some(x=>noticeKey(x)===noticeKey(n)&&x.type==='S'))return false;
 if(action==='read'&&!noticeUnread(n))return true;
 const path=noticeWritePath(action,n,when);
 m.writing=true;m.feedback=null;renderNoticeCenter(m);
 // Igual ao cliente original: operação POST, identificador do alerta na URL, sem payload.
 // O parâmetro de tempo evita reaproveitamento de resposta HTTP.
 const stamp='_t'+Math.random().toString(36).slice(2,10).padEnd(8,'0');
 try{
  const r=await A.post(path+'&'+stamp+'='+Date.now(),'',{headers:{'Content-Type':'application/json'},timeout:22000});
  if(!noticeAlive(m))return false;
  noticeDiag(path,r.status,undefined);
  if(![200,201,204].includes(r.status)||noticeFailure(r.data))throw Error('A operação não foi confirmada.');
  const k=noticeKey(n);
  const apply=list=>action==='hide'?list.filter(x=>noticeKey(x)!==k):list.map(x=>noticeKey(x)!==k?x:action==='read'?{...x,viewed:noticeLocal(),due:false,remind:NOTICE_EMPTY}:{...x,remind:when,due:false});
  m.personal=apply(m.personal);m.feed=apply(m.feed);
  // A cópia do alerta deve continuar disponível se vier somente do feed.
  if(action!=='hide'&&!m.personal.some(x=>noticeKey(x)===k))m.personal.push(apply([n])[0]);
  combineOfficialNotices(m);
  if(action==='hide'){m.view='list';m.selected='';}
  if(action==='remember')m.view='detail';
  m.feedback={ok:true,text:action==='read'?'Leitura confirmada pelo servidor.':action==='remember'?'Lembrete salvo.':'Notificação ocultada.'};
  return true;
 }catch(e){
  if(noticeAlive(m)){noticeDiag(path,e.status,undefined);m.feedback={ok:false,text:'Não foi possível confirmar a alteração. '+friendly(e)};}
  return false;
 }finally{if(noticeAlive(m)){m.writing=false;if(noticeOpen(m))renderNoticeCenter(m);}}
}
function noticeLabel(n){return n.type!=='S'?'Aviso geral':n.due?'Lembrete':noticeUnread(n)?'Não lida':'Lida';}
function noticeCard(n){const when=noticeWhen(n.date),remind=noticeWhen(n.remind);return '<article class="nt-card '+(noticeUnread(n)?'unread':'')+'"><div class="nt-icon"><i class="bi '+(n.due?'bi-alarm':n.type==='S'?'bi-chat-square-text':'bi-megaphone')+'"></i></div><div class="nt-copy"><div class="nt-time"><b>'+E(noticeLabel(n))+'</b>'+(when?'<span>'+E(when)+'</span>':'')+'</div><p>'+E(n.message)+'</p>'+(remind?'<small class="nt-remind"><i class="bi bi-clock"></i> Lembrete em '+E(remind)+'</small>':'')+'</div><i class="bi bi-chevron-right nt-chevron"></i></article>';}
function noticeFilter(m){return m.priceMode?priceNotices(m):m.filter==='unread'?m.list.filter(noticeUnread):m.filter==='general'?m.list.filter(n=>n.type!=='S'):m.list;}
function openNoticeCenter(m,filter='all'){
 if(!noticeAlive(m))return;
 m.view='list';m.filter=filter;m.priceMode=filter==='price';m.selected='';m.limit=40;m.feedback=null;
 const box=modal(m.priceMode?'Lotes de preço':'Notificações','<div id="notice-center"><div id="nt-head"></div><div id="nt-feedback" role="status" hidden></div><div id="nt-body"></div></div>');
 $('#modal').classList.add('notice-centered','official-notices');
 const outer=$('.modal-card',$('#modal'));outer.setAttribute('role','dialog');outer.setAttribute('aria-modal','true');outer.setAttribute('aria-labelledby','modal-title');
 const marker='notice.'+Date.now()+'.'+Math.random();let pushed=false;
 const back=()=>{if(noticeOpen(m)&&history.state?.htnNotice!==marker){pushed=false;closeModal();}};
 const keyboard=e=>{if(e.key==='Escape'&&noticeOpen(m)){e.preventDefault();closeModal();}};
 try{history.pushState({htnNotice:marker},'');pushed=true;window.addEventListener('popstate',back);}catch{}
 document.addEventListener('keydown',keyboard);
 state.modalCleanup=()=>{
  $('#modal').classList.remove('official-notices');outer.removeAttribute('role');outer.removeAttribute('aria-modal');outer.removeAttribute('aria-labelledby');
  window.removeEventListener('popstate',back);document.removeEventListener('keydown',keyboard);
  if(pushed&&history.state?.htnNotice===marker){try{history.back();}catch{}}
  m.feedback=null;
 };
 renderNoticeCenter(m);
}
function renderNoticeCenter(m){
 if(!noticeOpen(m))return;
 const root=$('#notice-center'),head=$('#nt-head'),body=$('#nt-body'),feedback=$('#nt-feedback'),busy=m.busy||m.writing;
 const header=(s,extra='')=>head.innerHTML='<div class="nt-heading">'+s+extra+'</div>';
 const button=(id,label,icon,cls='secondary',disabled=busy)=>'<button class="btn '+cls+' small" id="'+id+'" type="button" '+(disabled?'disabled':'')+'><i class="bi '+icon+'"></i> '+E(label)+'</button>';
 feedback.hidden=!m.feedback;feedback.className=m.feedback?'nt-feedback '+(m.feedback.ok?'success':'failure'):'';
 feedback.textContent=m.feedback?.text||'';
 const bind=(selector,fn)=>{const el=$(selector,root);if(el)el.onclick=fn;};
 const n=m.list.find(x=>noticeKey(x)===m.selected);
 if(m.view==='remind'&&n){
  header(button('nt-listback','Voltar','bi-arrow-left','secondary',busy)+'<span>Agendar lembrete</span>');
  const initial=noticeLocal(new Date(Date.now()+3600000)).replace(' ','T').slice(0,16);
  body.innerHTML='<div class="nt-message">'+E(n.message)+'</div><form id="nt-reminder-form"><label class="field">Data e hora<input type="datetime-local" id="nt-when" required min="'+E(noticeLocal().replace(' ','T').slice(0,16))+'" value="'+E(m.reminderValue||initial)+'"></label><p class="note">Horário de Brasília.</p><button class="btn primary full" type="submit" '+(busy?'disabled':'')+'>Salvar lembrete</button></form>';
  bind('#nt-listback',()=>{m.view='detail';m.feedback=null;renderNoticeCenter(m);});
  $('#nt-when',root).oninput=e=>m.reminderValue=e.target.value;
  $('#nt-reminder-form',root).onsubmit=e=>{
   e.preventDefault();if(busy)return;
   const value=$('#nt-when',root).value;const when=value.replace('T',' ')+':00';
   if(!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:00$/.test(when)||when<=noticeLocal()){
    m.feedback={ok:false,text:'Escolha uma data e hora futuras.'};renderNoticeCenter(m);return;
   }
   writeNotice(m,n,'remember',when);
  };
  return;
 }
 if(m.view==='detail'&&n){
  const list=noticeFilter(m),idx=list.findIndex(x=>noticeKey(x)===m.selected),available=idx<0?[n]:list,pos=idx<0?0:idx;
  header(button('nt-listback','Voltar','bi-arrow-left','secondary',false)+'<span>'+E(pos+1)+' de '+E(available.length)+'</span>');
  body.innerHTML='<div class="nt-detail">'+noticeCard(n)+'</div>'+
   (n.type==='S'&&!m.priceMode?'<div class="nt-actions">'+(noticeUnread(n)?button('nt-read','Marcar como lida','bi-check2','primary'):button('nt-read','Lida','bi-check2-all','secondary',true))+
    button('nt-remember','Lembrar depois','bi-clock-history')+button('nt-hide','Não mostrar mais','bi-bell-slash')+'</div>':'')+
   (available.length>1?'<div class="nt-nav">'+button('nt-prev','Anterior','bi-chevron-left','secondary',busy)+button('nt-next','Próxima','bi-chevron-right','secondary',busy)+'</div>':'');
  bind('#nt-listback',()=>{m.view='list';m.feedback=null;renderNoticeCenter(m);});
  bind('#nt-read',()=>writeNotice(m,n,'read'));
  bind('#nt-remember',()=>{m.view='remind';m.feedback=null;m.reminderValue='';renderNoticeCenter(m);});
  bind('#nt-hide',()=>{if(confirm('Não visualizar mais esta notificação?'))writeNotice(m,n,'hide');});
  bind('#nt-prev',()=>selectNotice(m,available[(pos-1+available.length)%available.length]));
  bind('#nt-next',async()=>{const next=available[(pos+1)%available.length];if(!m.priceMode&&n.type==='S'&&noticeUnread(n)&&!await writeNotice(m,n,'read'))return;if(noticeOpen(m))selectNotice(m,next);});
  return;
 }
 m.view='list';
 const list=noticeFilter(m),shown=list.slice(0,m.limit),count=m.list.filter(noticeUnread).length,hasError=Object.keys(m.errors).length>0;
 if(m.priceMode){
  header('<span class="price-section-label"><i class="bi bi-bell"></i> Avisos de preço</span>',button('nt-refresh','Atualizar','bi-arrow-clockwise','secondary',busy));
  body.innerHTML=priceSearchMarkup(m,list,button);
  $$('[data-nt-row]',root).forEach(b=>b.onclick=()=>selectNotice(m,shown[Number(b.dataset.ntRow)]));
  bind('#nt-more',()=>{m.limit+=40;renderNoticeCenter(m);});
  bind('#nt-refresh',()=>refreshNotices({manual:true,quiet:true}));
  return;
 }
 header('<div class="nt-counter"><strong>'+E(count)+'</strong><span>'+ (count===1?'não lida':'não lidas')+'</span></div><div class="nt-meta">'+(m.busy?'Atualizando…':m.loaded?'Atualização automática':'Carregando…')+'</div>',button('nt-refresh','Atualizar','bi-arrow-clockwise','secondary',busy));
 head.insertAdjacentHTML('beforeend','<div class="nt-tabs">'+[['all','Todas'],['unread','Não lidas'],['general','Avisos']].map(([id,label])=>'<button type="button" data-nt-filter="'+id+'" class="'+(m.filter===id?'active':'')+'">'+label+'</button>').join('')+'</div>');
 body.innerHTML=(hasError?'<div class="nt-warning"><i class="bi bi-exclamation-triangle"></i><span>'+E(m.errors.personal||m.errors.feed?'Não foi possível atualizar todos os avisos. Os resultados disponíveis foram preservados.':'A atualização de contratos está temporariamente indisponível.')+'</span></div>':'')+
  (!m.loaded?loading('Consultando notificações…'):shown.length?shown.map((item,i)=>'<button type="button" class="nt-item" data-nt-row="'+i+'">'+noticeCard(item)+'</button>').join(''):empty(m.filter==='unread'?'Nenhuma notificação pendente.':'Nenhum aviso disponível.'))+
  (shown.length<list.length?button('nt-more','Mostrar mais','bi-chevron-down','secondary',false):'')+
  (m.filter!=='general'&&count?button('nt-mark-all','Marcar todas como lidas','bi-check2-all','secondary',busy):'');
 $$('[data-nt-filter]',root).forEach(b=>b.onclick=()=>{m.filter=b.dataset.ntFilter;m.limit=40;m.feedback=null;renderNoticeCenter(m);});
 $$('[data-nt-row]',root).forEach(b=>b.onclick=()=>selectNotice(m,shown[Number(b.dataset.ntRow)]));
 bind('#nt-more',()=>{m.limit+=40;renderNoticeCenter(m);});
 bind('#nt-refresh',()=>{m.feedback=null;refreshNotices({manual:true,quiet:true});});
 // Mantém a ação existente de leitura em lote com confirmação explícita.
 bind('#nt-mark-all',async()=>{
  if(busy||!confirm('Marcar as '+count+' notificações pessoais como lidas no servidor?'))return;
  for(const item of m.list.filter(noticeUnread)){
   if(!noticeOpen(m)||!await writeNotice(m,item,'read'))break;
  }
 });
}
function notices(){
 const m=noticeSession();if(!m)return;
 openNoticeCenter(m);refreshNotices({quiet:true});
}
$('#notice-btn').onclick=notices;
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&A.session)refreshNotices();});

// Atalhos do portal Web, com a mesma sessão e regras de visibilidade do servidor.
function headerModal(title,markup){
 if(!A.session)return null;
 closeModal();
 const box=modal(title,'<div class="hub-root">'+markup+'</div>');
 const shell=$('#modal');shell.classList.add('notice-centered','header-hub');
 const session=A.session;let alive=true;
 const marker='hub.'+Date.now()+'.'+Math.random();let pushed=false;
 const back=()=>{if(alive&&history.state?.htnHub!==marker){pushed=false;closeModal();}};
 const keydown=e=>{if(e.key==='Escape'&&alive){e.preventDefault();closeModal();}};
 try{history.pushState({htnHub:marker},'');pushed=true;window.addEventListener('popstate',back);}catch{}
 document.addEventListener('keydown',keydown);
 const ctx={box,session,valid:()=>alive&&A.session===session&&!shell.hidden&&box.contains($('.hub-root',box)),cleanup:null};
 state.modalCleanup=()=>{alive=false;ctx.cleanup?.();shell.classList.remove('header-hub');window.removeEventListener('popstate',back);document.removeEventListener('keydown',keydown);if(pushed&&history.state?.htnHub===marker){try{history.back()}catch{}}};
 return ctx;
}
function hubSearch(placeholder){return '<div class="hub-search"><i class="bi bi-search"></i><input id="hub-search" type="search" autocomplete="off" placeholder="'+E(placeholder)+'" aria-label="'+E(placeholder)+'"></div>';}
function hubButton(id,label,icon){return '<button type="button" id="'+id+'" class="btn secondary small"><i class="bi '+icon+'"></i> '+E(label)+'</button>';}
function hubResults(ctx){return $('#hub-results',ctx.box);}
function hubError(e){return alertBox(e,'Não foi possível consultar');}
function publicFlag(v){return v===undefined||v===null||v===''?null:/^(?:true|1|sim|s|y)$/i.test(String(v));}
function validPortalUrl(v){try{const u=new URL(String(v).trim());return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password&&u.hostname?u:null;}catch{return null;}}
function openPortalLink(url){const u=validPortalUrl(url);if(!u)return;if(window.HTNAndroid?.openExternal)window.HTNAndroid.openExternal(u.href);else window.open(u.href,'_blank','noopener,noreferrer');}
async function copyRamal(value,ctx){
 const text=String(value||'');
 try{if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(text);else{const f=document.createElement('textarea');f.value=text;f.style.position='fixed';f.style.opacity='0';ctx.box.appendChild(f);f.select();const copied=document.execCommand('copy');f.remove();if(!copied)throw Error('Selecione o número.');}toast('Ramal copiado.');}
 catch{toast('Selecione e copie o número do ramal.');}
}
// O portal original autoriza edição exclusivamente aos grupos de acesso 6 e 7.
function directoryCanManage(session){
 if(!session?.token||A.session!==session)return false;
 const u=session.user||{},p=session.payload||{};
 const values=[u.accessGroup,u.grupo_acesso,u.grupoAcesso,p.grupo_acesso,p.grupoAcesso,p.accessGroup,p.usuario?.grupo_acesso];
 return values.some(v=>/^[67]$/.test(String(v??'').trim()));
}
function directoryRecordId(v){const s=String(v??'').trim();return /^\d{1,15}$/.test(s)&&Number(s)>0?Number(s):null;}
function directoryFlag(v){if(v===true||v===1||/^(?:true|1|sim|s|y)$/i.test(String(v??'')))return true;if(v===false||v===0||/^(?:false|0|nao|não|n)$/i.test(String(v??'')))return false;return null;}
function openDirectory(kind){
 const links=kind==='links',title=links?'Links úteis':'Ramais',ctx=headerModal(title,hubSearch(links?'Buscar link':'Nome, setor ou ramal')+'<div class="hub-toolbar directory-toolbar"><span id="hub-count" role="status"></span><div class="directory-tools">'+hubButton('hub-reload','Atualizar','bi-arrow-clockwise')+(directoryCanManage(A.session)?hubButton('hub-add',links?'Novo link':'Novo ramal','bi-plus-lg'):'')+'</div></div><div id="directory-feedback" role="status" hidden></div><div id="hub-results" class="hub-list"></div>');
 if(!ctx)return;
 const input=$('#hub-search',ctx.box),reload=$('#hub-reload',ctx.box),add=$('#hub-add',ctx.box),counter=$('#hub-count',ctx.box),host=hubResults(ctx),feedback=$('#directory-feedback',ctx.box);
 let data=[],seq=0,busy=false,writing=false,error=null,loaded=false,draft=null,message=null;
 const publicOnly=!['98','99'].includes(AR.fixed(ctx.session));
 const canManage=()=>ctx.valid()&&directoryCanManage(ctx.session);
 const route=links?'/portal_link':'/ramal',idKey=links?'link_id':'ramal_id';
 function displayMessage(){feedback.hidden=!message;feedback.className=message?'directory-feedback '+(message.ok?'success':'failure'):'';feedback.textContent=message?.text||'';}
 function controls(){
  const locked=busy||writing||!!draft;
  reload.disabled=locked;if(add)add.disabled=locked||!canManage();
  input.disabled=!!draft;displayMessage();
 }
 function render(){
  if(!ctx.valid())return;
  controls();
  counter.textContent=writing?'Salvando…':busy?'Consultando…':draft?(draft.id?'Editar cadastro':'Novo cadastro'):error?'Consulta indisponível':loaded?data.length+' '+(links?'link(s)':'ramal(is)'):'';
  if(draft){renderEditor();return;}
  if(error){host.innerHTML=hubError(error);return;}
  if(busy){host.innerHTML=loading(links?'Carregando links…':'Carregando ramais…');return;}
  const q=key(input.value),list=data.filter(r=>!q||key(r.name+' '+r.group+' '+r.value).includes(q));
  host.innerHTML=list.map((r,i)=>'<article class="hub-card directory-record"><span class="hub-icon"><i class="bi '+(links?'bi-link-45deg':'bi-telephone')+'"></i></span><div class="hub-card-copy"><strong>'+E(r.name)+'</strong><small>'+E(r.group)+'</small>'+(links?'':'<b class="ramal-number">'+E(r.value)+'</b>')+
   (!links&&canManage()&&r.public!==null?'<small>'+E(r.public?'Público':'Interno')+'</small>':'')+'</div><div class="directory-record-actions"><button class="icon-btn hub-action" type="button" data-hub-row="'+i+'" aria-label="'+(links?'Abrir link':'Copiar ramal')+'" title="'+(links?'Abrir link':'Copiar ramal')+'"><i class="bi '+(links?'bi-box-arrow-up-right':'bi-clipboard')+'"></i></button>'+
   (canManage()&&r.id&&(links||r.public!==null&&r.active!==null)?'<button class="icon-btn hub-action" type="button" data-dir-edit="'+i+'" aria-label="Editar '+E(r.name)+'" title="Editar"><i class="bi bi-pencil"></i></button><button class="icon-btn hub-action dir-delete" type="button" data-dir-delete="'+i+'" aria-label="Excluir '+E(r.name)+'" title="Excluir"><i class="bi bi-trash"></i></button>':'')+'</div></article>').join('')||empty(links?'Nenhum link encontrado.':'Nenhum ramal encontrado.');
  $$('[data-hub-row]',host).forEach(b=>b.onclick=()=>{const r=list[Number(b.dataset.hubRow)];if(!r||!ctx.valid())return;if(links)openPortalLink(r.value);else copyRamal(r.value,ctx);});
  $$('[data-dir-edit]',host).forEach(b=>b.onclick=()=>{const r=list[Number(b.dataset.dirEdit)];if(r&&canManage()&&!busy&&!writing){message=null;draft={...r};render();}});
  $$('[data-dir-delete]',host).forEach(b=>b.onclick=()=>remove(list[Number(b.dataset.dirDelete)]));
 }
 function renderEditor(){
  if(!canManage()){draft=null;render();return;}
  const r=draft;
  const check=(n,label,v)=>'<label class="directory-check"><input type="checkbox" name="'+n+'" '+(v?'checked':'')+'><span>'+E(label)+'</span></label>';
  host.innerHTML='<form class="directory-editor" id="directory-editor"><label class="field">'+(links?'Nome do link':'Nome')+'<input name="name" required maxlength="160" value="'+E(r.name)+'" autocomplete="off"></label>'+
   (links?'<label class="field">Endereço (URL)<input name="value" required type="url" maxlength="2048" autocomplete="off" value="'+E(r.value)+'" placeholder="https://"></label>':'<label class="field">Setor<input name="group" required maxlength="120" value="'+E(r.group)+'"></label><label class="field">Ramal<input name="value" required maxlength="40" inputmode="tel" value="'+E(r.value)+'"></label><div class="directory-flags">'+check('active','Ativo',r.active)+check('public','Público',r.public)+'</div><p class="note">Apenas ramais públicos são exibidos para unidades de negócio.</p>')+
   '<div class="directory-form-actions"><button type="button" id="directory-cancel" class="btn secondary">Cancelar</button><button type="submit" class="btn primary"><i class="bi bi-check2"></i> Salvar</button></div></form>';
  const f=$('#directory-editor',host);
  $$('input,button',f).forEach(el=>el.disabled=writing);
  function readDraft(){r.name=f.elements.name.value;r.value=f.elements.value.value;if(!links){r.group=f.elements.group.value;r.active=f.elements.active.checked;r.public=f.elements.public.checked;}}
  f.oninput=readDraft;f.onchange=readDraft;
  $('#directory-cancel',host).onclick=()=>{if(!writing){draft=null;message=null;render();}};
  f.onsubmit=async ev=>{
   ev.preventDefault();if(!canManage()||writing||busy||!f.reportValidity())return;
   readDraft();r.name=r.name.trim();r.value=r.value.trim();r.group=String(r.group||'').trim();
   if(!r.name||!r.value||(!links&&!r.group)){message={ok:false,text:'Preencha todos os campos.'};displayMessage();return;}
   if(links&&!validPortalUrl(r.value)){message={ok:false,text:'Informe um link HTTP ou HTTPS válido.'};displayMessage();return;}
   // Preserve the original upsert contracts; don't invent identifiers.
   const payload=links?{link_id:r.id||null,link_name:r.name,link_url:r.value}:{...(r.id?{ramal_id:r.id}:{}),ramal_nome:r.name,ramal_setor:r.group,ramal_ramal:r.value,ramal_ativo:!!r.active,ramal_publico:!!r.public};
   writing=true;message=null;render();
   try{
    const res=await A.post(route,payload,{timeout:22000});
    if(!ctx.valid())return;
    if(!(links?[201]:[200,201]).includes(res.status)||res.data===false||noticeFailure(res.data))throw Error('O servidor não confirmou o salvamento.');
    draft=null;message={ok:true,text:links?'Link salvo.':'Ramal salvo.'};input.value='';
   }catch(e){if(ctx.valid())message={ok:false,text:'Não foi possível confirmar o salvamento. Confira o cadastro antes de tentar novamente. '+friendly(e)};}
   finally{if(ctx.valid()){writing=false;if(!draft)await load(true);else render();}}
  };
 }
 async function remove(r){
  if(!r?.id||!canManage()||writing||busy||draft)return;
  if(!confirm('Excluir '+(links?'o link ':'o ramal ')+r.name+' do cadastro corporativo?'))return;
  if(!canManage())return;writing=true;message=null;
  reload.disabled=true;if(add)add.disabled=true;$$('button',host).forEach(b=>b.disabled=true);counter.textContent='Excluindo…';
  try{
   const res=await A.delete(C.q(route,[[idKey,r.id]]),undefined,{timeout:22000});
   if(!ctx.valid())return;
   if(![200,204].includes(res.status)||res.data===false||noticeFailure(res.data))throw Error('O servidor não confirmou a exclusão.');
   message={ok:true,text:links?'Link excluído.':'Ramal excluído.'};
  }catch(e){if(ctx.valid())message={ok:false,text:'Não foi possível confirmar a exclusão. '+friendly(e)};}
  finally{if(ctx.valid()){writing=false;await load(true);}}
 }
 async function load(keepMessage=false){
  if(!ctx.valid()||writing||draft)return;
  const id=++seq;busy=true;error=null;if(!keepMessage)message=null;render();
  try{
   const path=links?route:C.q(route,[['ramal_ativo','true'],...(publicOnly?[['ramal_publico','true']]:[])]);
   const res=await A.get(path,{timeout:18000});if(!ctx.valid()||seq!==id)return;
   if(![200,204,205].includes(res.status)||noticeFailure(res.data))throw Error('Resposta inválida do serviço.');
   const list=htnCollection(res.data,links?['links']:['ramais']),seen=new Set();
   data=list.map(normalizedKeys).filter(r=>r&&typeof r==='object').map(r=>{
    const id=directoryRecordId(r[idKey]);
    if(links){const url=validPortalUrl(r.link_url),name=I.text(r.link_name);return url&&name?{id,name,group:url.hostname,value:I.text(r.link_url)}:null;}
    const active=directoryFlag(r.ramal_ativo),pub=directoryFlag(r.ramal_publico);
    if(active===false||(publicOnly&&pub===false))return null;
    const name=I.text(r.ramal_nome),value=I.text(r.ramal_ramal),group=I.text(r.ramal_setor);
    return name&&value?{id,name,value,group,active,public:pub}:null;
   }).filter(r=>{if(!r)return false;const k=r.id?'id:'+r.id:'text:'+r.name+'|'+r.value;if(seen.has(k))return false;seen.add(k);return true;}).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR',{sensitivity:'base'}));
   loaded=true;
  }catch(e){if(ctx.valid()&&seq===id){error=e;data=[];}}
  finally{if(ctx.valid()&&seq===id){busy=false;render();}}
 }
 input.oninput=render;reload.onclick=()=>load();if(add)add.onclick=()=>{if(!canManage()||busy||writing||draft)return;message=null;draft={id:null,name:'',value:'',group:'',active:true,public:false};render();};load();
}

// Cidades previstas pelo portal original, consultadas sob demanda para reduzir tráfego.
const WEATHER_CITIES=[{"id":3501608,"name":"Americana","codes":["1844"]},{"id":3503208,"name":"Araraquara","codes":["1858"]},{"id":3504107,"name":"Atibaia","codes":["1869"]},{"id":3506003,"name":"Bauru","codes":["3552"]},{"id":3507506,"name":"Botucatu","codes":["1901"]},{"id":3507605,"name":"Bragança Paulista","codes":["1903"]},{"id":3509502,"name":"Campinas","codes":["1920"]},{"id":3301702,"name":"Duque de Caxias","codes":["1207"]},{"id":3520509,"name":"Indaiatuba","codes":["3551"]},{"id":4208203,"name":"Itajaí","codes":["3555"]},{"id":3523909,"name":"Itu","codes":["2047"]},{"id":3524402,"name":"Jacareí","codes":["3557"]},{"id":3136702,"name":"Juiz de Fora","codes":["591"]},{"id":3525904,"name":"Jundiaí","codes":["2064"]},{"id":4113700,"name":"Londrina","codes":["1099"]},{"id":3529005,"name":"Marília","codes":["2088"]},{"id":3530607,"name":"Mogi das Cruzes","codes":["2103"]},{"id":3303500,"name":"Nova Iguaçu","codes":["1264","3553"]},{"id":3538708,"name":"Piracicaba","codes":["2162"]},{"id":3152105,"name":"Pouso Alegre","codes":["624"]},{"id":3151800,"name":"Poços de Caldas","codes":["622"]},{"id":3543402,"name":"Ribeirão Preto","codes":["2197","3554"]},{"id":3543907,"name":"Rio Claro","codes":["2199"]},{"id":3547809,"name":"Santo André","codes":["3550"]},{"id":3551702,"name":"Sertãozinho","codes":["2258"]},{"id":3552502,"name":"Suzano","codes":["2265"]},{"id":3549805,"name":"São José do Rio Preto","codes":["2240"]},{"id":3549904,"name":"São José dos Campos","codes":["3556"]},{"id":3554102,"name":"Taubaté","codes":["3558"]},{"id":3170701,"name":"Varginha","codes":["650"]}];
// Resolve a cidade da filial vinculada à sessão, não a filial de consulta de um administrador.
const weatherText=v=>typeof v==='string'?v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim():'';
function weatherCityByName(value,allowContains=false){
 const n=weatherText(value);if(!n)return null;
 const exact=WEATHER_CITIES.find(c=>weatherText(c.name)===n);if(exact)return exact;
 if(!allowContains)return null;
 // O nome fantasia pode incluir o número da loja e a marca. Exija nome completo
 // e resultado inequívoco; não use correspondência por uma parte curta do nome.
 const text=' '+n+' ',hits=WEATHER_CITIES.filter(c=>text.includes(' '+weatherText(c.name)+' '));
 return hits.length===1?hits[0]:null;
}
function weatherCityFromRow(raw,{allowBranchName=true}={}){
 const row=normalizedKeys(raw);if(!row||typeof row!=='object')return null;
 const cityObjects=[row.cidade,row.municipio].filter(v=>v&&typeof v==='object').map(normalizedKeys);
 const nested=[...cityObjects,...[row.filial,row.loja,row.endereco].filter(v=>v&&typeof v==='object').map(normalizedKeys)];
 for(const r of cityObjects){
  const c=WEATHER_CITIES.find(c=>c.codes.includes(String(pick(r,['cidade_cod','codigo','cod','id'])))||String(c.id)===String(pick(r,['ibge','codigo_ibge'])));
  if(c)return c;
  const byName=weatherCityByName(pick(r,['cidade_nome','municipio_nome','nome','descricao']),true);if(byName)return byName;
 }
 const objects=[row,...nested];
 for(const r of objects){
  const ibge=String(pick(r,['weatheribge','ibge','cidade_ibge','cod_ibge','codigo_ibge','municipio_ibge','filial_ibge','cidade_codigo_ibge','municipio_codigo_ibge','codibge'])).trim();
  const c=WEATHER_CITIES.find(c=>ibge===String(c.id));if(c)return c;
  const code=String(pick(r,['weathercitycode','cidade_cod','cidade_codigo','cod_cidade','codcidade','municipio_cod','municipio_codigo','filial_cidade_cod','filial_cidade_codigo','cod_municipio'])).trim();
  const byCode=WEATHER_CITIES.find(c=>c.codes.includes(code)||String(c.id)===code);if(byCode)return byCode;
 }
 for(const r of objects){
  const name=pick(r,['weathercity','cidade_nome','nome_cidade','cidade_descr','cidade_descricao','municipio_nome','nome_municipio','filial_cidade','filial_municipio','cidade','municipio']);
  const c=weatherCityByName(name,true);if(c)return c;
 }
 if(allowBranchName){
  const name=pick(row,['filialname','filial_fantasia','filial_nome','filial_descr','filial_descricao','loja_nome','nome_filial','fantasia']);
  const c=weatherCityByName(name,true);if(c)return c;
 }
 return null;
}
function weatherBranchId(raw){const r=normalizedKeys(raw);return AR.code(pick(r,['filial_cod','filial','codigo_filial','cod_filial','codfilial','codigo','loja_cod']));}
function weatherMatchingBranch(rows,branch){for(const r of rows){if(weatherBranchId(r)===branch){const c=weatherCityFromRow(r);if(c)return c;}}return null;}
async function resolveAccountWeather(session,valid){
 if(!session?.token||!valid())return null;
 const branch=AR.fixed(session),u=session.user||{},p=session.payload||{};
 // First use server-provided city fields from this authenticated user's profile.
 for(const raw of [u,p,p.usuario,p.user,p.filial,p.loja]){
  const city=weatherCityFromRow(raw);if(city)return {city,branch};
 }
 if(!branch)return null;
 const cached=weatherMatchingBranch(state.branches||[],branch);if(cached)return {city:cached,branch};
 try{
  // Same per-user branch list already used for access and store selection.
  const res=await A.get(C.filialList(C.uid(u.id)),{timeout:10000});
  if(!valid())return null;
  if(res.status===200){
   const list=htnCollection(res.data,['filiais','lojas','registros']);
   const city=weatherMatchingBranch(list,branch);
   if(city)return {city,branch};
  }
 }catch{}
 if(!valid())return null;
 try{
  // The v29 uses this endpoint for branch metadata. Query precisely the account's branch.
  const res=await A.get(C.q('/filial',[['f.filial_cod',branch]]),{timeout:10000});
  if(!valid())return null;
  if(res.status!==200)return null;
  const list=htnCollection(res.data,['filiais','lojas','registros']);
  const city=weatherMatchingBranch(list,branch)||
   (list.length===1&&!weatherBranchId(list[0])?weatherCityFromRow(list[0]):null);
  return city?{city,branch}:null;
 }catch{return null;}
}

function openWeather(){
 const ctx=headerModal('Previsão do tempo','<div id="weather-picker" class="weather-picker">'+hubSearch('Pesquisar cidade')+'<div id="weather-cities" class="weather-cities"></div></div><div class="hub-toolbar weather-toolbar"><span id="weather-selected" role="status">Selecione uma cidade</span><div class="weather-buttons">'+hubButton('weather-change','Trocar','bi-search')+hubButton('hub-reload','Atualizar','bi-arrow-clockwise')+'</div>'+'</div><div id="hub-results" class="hub-list weather-results">'+empty('Escolha uma cidade para ver a previsão de hoje.')+'</div><small class="hub-source">Fonte: Instituto Nacional de Meteorologia (INMET)</small>');
 if(!ctx)return;
 const selector=$('#weather-cities',ctx.box),input=$('#hub-search',ctx.box),label=$('#weather-selected',ctx.box),reload=$('#hub-reload',ctx.box),host=hubResults(ctx),picker=$('#weather-picker',ctx.box),change=$('#weather-change',ctx.box);
 let chosen=null,seq=0,ctrl=null,busy=false,accountCity=null,accountBranch='';
 const iconFor=s=>/chuva|pancad|precipit|garoa|trovoad/i.test(s)?'bi-cloud-rain':/nubl|encob/i.test(s)?'bi-cloud':'bi-cloud-sun';
 function choices(){const q=key(input.value);const list=WEATHER_CITIES.filter(x=>!q||key(x.name).includes(q));selector.innerHTML=list.map(c=>'<button type="button" class="weather-city '+(chosen?.id===c.id?'active':'')+'" data-city="'+c.id+'">'+E(c.name)+'</button>').join('')||'<span class="note">Nenhuma cidade encontrada.</span>';$$('[data-city]',selector).forEach(b=>b.onclick=()=>load(WEATHER_CITIES.find(c=>String(c.id)===b.dataset.city)));}
 async function load(city){
  if(!city||!ctx.valid())return;chosen=city;picker.hidden=true;change.hidden=false;const n=++seq;ctrl?.abort();ctrl=new AbortController();const request=ctrl;const timeout=setTimeout(()=>request.abort(),18000);
  busy=true;label.textContent=city.name+(accountCity?.id===city.id&&accountBranch?' · Filial '+accountBranch:'');reload.disabled=true;choices();host.innerHTML=loading('Consultando previsão…');
  try{
   // Nunca encaminha a sessão ou cabeçalhos HTN para o INMET.
   const res=await fetch('https://apiprevmet3.inmet.gov.br/previsao/'+city.id,{method:'GET',headers:{Accept:'application/json'},credentials:'omit',signal:request.signal});if(!res.ok)throw Error('HTTP '+res.status);
   const json=await res.json();if(!ctx.valid()||seq!==n)return;
   const todayKey=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date());
   const day=json?.[String(city.id)]?.[todayKey];if(!day){host.innerHTML=empty('Sem previsão disponível para hoje.');return;}
   const parts=[['manha','Manhã'],['tarde','Tarde'],['noite','Noite']].map(([k,name])=>({name,v:day[k]})).filter(x=>x.v&&typeof x.v==='object');
   const cityName=I.text(parts[0]?.v?.entidade)||city.name,uf=I.text(parts[0]?.v?.uf);
   const temperature=v=>v!==null&&v!==undefined&&String(v).trim()!==''&&Number.isFinite(Number(v))?E(v)+' °C':'—';
   host.innerHTML='<div class="weather-summary"><small>'+E(todayKey)+'</small><h3>'+E(cityName)+(uf?' / '+E(uf):'')+'</h3></div>'+parts.map(({name,v})=>'<article class="hub-card weather-period"><span class="hub-icon"><i class="bi '+iconFor(I.text(v.resumo))+'"></i></span><div class="hub-card-copy"><strong>'+E(name)+'</strong><small>'+E(I.text(v.resumo)||'Resumo indisponível')+'</small><div class="weather-temps"><span><small>Mínima</small><b>'+temperature(v.temp_min)+'</b></span><span><small>Máxima</small><b>'+temperature(v.temp_max)+'</b></span></div></div></article>').join('');
   if(!parts.length)host.innerHTML=empty('Sem previsão disponível para hoje.');
  }catch(e){if(ctx.valid()&&seq===n)host.innerHTML=hubError(e);}
  finally{clearTimeout(timeout);if(ctx.valid()&&seq===n){busy=false;reload.disabled=false;}}
 }
 input.oninput=choices;change.hidden=true;change.onclick=()=>{picker.hidden=!picker.hidden;if(!picker.hidden){input.value='';choices();input.focus();}};reload.disabled=true;reload.onclick=()=>{if(!busy&&chosen)load(chosen);};choices();
 ctx.cleanup=()=>{seq++;ctrl?.abort();};
 // Identifica a cidade da conta assim que o modal é aberto.
 label.textContent='Identificando cidade da conta…';
 host.innerHTML=loading('Consultando a filial da conta…');
 resolveAccountWeather(ctx.session,ctx.valid).then(result=>{
  if(!ctx.valid())return;
  if(result){accountCity=result.city;accountBranch=result.branch||'';if(!chosen&&!input.value.trim())load(result.city);}
  if(!chosen&&(!result||input.value.trim())){
   label.textContent=result?'Selecione uma cidade':'Selecione sua cidade';
   host.innerHTML=empty(result?'Escolha uma cidade para consultar.':'Não foi possível identificar a cidade da filial. Selecione uma cidade para consultar.');
  }
 }).catch(()=>{if(ctx.valid()&&!chosen){label.textContent='Selecione sua cidade';host.innerHTML=empty('Não foi possível identificar a cidade da filial. Selecione uma cidade para consultar.');}});
}
// Each authorized module has its own live view and event handlers. Only the foreground
// view can affect the shared header, modal, branch selector or navigation.
function taskIdentity(d){return JSON.stringify([d?.row?.telas_id??'',d?.row?.telas_nome??'',d?.row?.telas_link??'',d?.title??'',d?.source??'',isAdmin(),fixedBranch()]);}
function newPage(route){
 const root=document.createElement('div');root.className='content';root.id='content';
 pageAnchor.after(root);
 return {route,root,generation:++pageSeq,session:A.session,identity:taskIdentity(state.grants.get(route)),refresh:null,cleanup:null,embedded:null,materialContext:null,waiters:[],disposed:false};
}
function pageAllowed(p){return !!p&&!p.disposed&&p.session===A.session&&state.grants.has(p.route)&&taskIdentity(state.grants.get(p.route))===p.identity;}
function destroyPage(p){
 if(!p||p.disposed)return;
 p.disposed=true;p.waiters.length=0;cancelOpening(p.root);
 if(p.embedded){clearTimeout(p.embedded.timer);p.embedded.observer?.disconnect();panelCommand('drop',{id:p.embedded.id});}
 try{p.cleanup?.();}catch{}
 p.root.remove();if(pages.get(p.route)===p)pages.delete(p.route);
}
function resetPages(){
 const hadSession=!!pageSession||!!activePage||pages.size>0;
 if(activePage){activePage.embedded=state.embedded;activePage.cleanup=state.cleanup;destroyPage(activePage);}
 for(const p of pages.values())destroyPage(p);
 pages.clear();if(hadSession)panelCommand('clear');activePage=null;pageSession=null;state.embedded=null;state.cleanup=null;state.refresh=null;
 state.generation=++pageSeq;
 content?.remove();content=document.createElement('div');content.id='content';content.className='content';pageAnchor.after(content);
}
function pausePage(){
 if(!activePage)return;
 const p=activePage;cancelOpening(p.root);p.title=$('#page-title').textContent;p.refresh=state.refresh;p.cleanup=state.cleanup;p.embedded=state.embedded;p.materialContext=state.materialContext;p.scroll=content.scrollTop;
 if(p.embedded){clearTimeout(p.embedded.timer);p.embedded.observer?.disconnect();p.embedded.observer=null;panelCommand('park',{id:p.embedded.id});}
 state.embedded=null;state.cleanup=null;state.refresh=null;state.materialContext=null;
 content.removeAttribute('id');content.classList.add('htn-inactive');content.hidden=true;
 // Android panels live in a separate WebView, not inside this DOM. In a browser,
 // leave the iframe in place to avoid destroying and reloading its browsing context.
 if(!content.querySelector('iframe'))content.remove();
 activePage=null;
 if(pageAllowed(p))pages.set(p.route,p);else destroyPage(p);
}
function activatePage(p){
 activePage=p;content=p.root;if(!content.isConnected)pageAnchor.after(content);content.id='content';content.hidden=false;content.classList.remove('htn-inactive');
 state.generation=p.generation;state.route=p.route;state.refresh=p.refresh;state.cleanup=p.cleanup;state.embedded=p.embedded;state.materialContext=p.materialContext;
 $('#page-title').textContent=p.title||'Início';content.scrollTop=p.scroll||0;
 if(p.embedded)attachPanel(p.embedded,true);
 for(const wake of p.waiters.splice(0))wake();
}
// Deliver responses to the owning view on its next activation, not to an unrelated
// foreground screen. Never repeat a request, especially a write.
async function pageResponse(request){
 const p=activePage,own=p&&state.grants.has(p.route)&&$('#modal').hidden;
 let result,error,failed=false;
 try{result=await request;}catch(e){error=e;failed=true;}
 if(own){
  while(activePage!==p||!pageAllowed(p)){
   if(p.disposed||A.session!==p.session)return new Promise(()=>{});
   await new Promise(resolve=>p.waiters.push(resolve));
  }
 }
 if(failed)throw error;return result;
}
function prunePages(){
 for(const p of [...pages.values()])if(!pageAllowed(p)&&p!==activePage)destroyPage(p);
 if(activePage&&activePage.identity!==taskIdentity(state.grants.get(activePage.route))&&state.grants.has(activePage.route))go(activePage.route,{fresh:true});
 else if(activePage&&pages.has(activePage.route)&&!state.grants.has(activePage.route))go('home');
}

function bindHeaderTools(){
 $('#header-ramais').onclick=()=>openDirectory('ramais');
 $('#header-links').onclick=()=>openDirectory('links');
 $('#header-weather').onclick=openWeather;
}

function friendly(e){if(/^gateway-/.test(e?.kind||''))return String(e.message||'Falha de conexão pelo PHP.').slice(0,200);if(e?.kind==='mixed-content')return 'A conexão HTTPS não é compatível com o serviço HTTP da HTN. Solicite à TI o acesso seguro ao serviço.';if(e?.kind==='timeout')return 'O serviço demorou para responder. Tente novamente.';const t=String(e?.message||e||'');const status=Number(e?.status||t.match(/\b(?:HTTP\s*)?(400|401|403|404|500|502|503|504)\b/i)?.[1]||0);if(status===401||status===403||/token|autenticado|sessão expirada/i.test(t))return 'Confira seu acesso ou entre novamente.';if(status===400)return 'Confira as informações e tente novamente.';if(status>=500)return 'Serviço temporariamente indisponível. Tente novamente.';if(/network|timeout|fetch|unknownhost|unable to resolve|connection|conexão|rede/i.test(t))return 'Verifique a conexão e tente novamente.';if(status||/\b(api|http|webview|iframe|endpoint|json|query|sql|stack|exception|request|response|debug|servidor|rota|servicos|config)\b|https?:|\{.*\}/i.test(t))return 'Não foi possível concluir. Tente novamente.';return t.slice(0,180)||'Não foi possível concluir. Tente novamente.';}
function toast(msg){const t=$('#toast');t.textContent=friendly(msg);t.classList.add('visible');clearTimeout(state.toastTimer);state.toastTimer=setTimeout(()=>t.classList.remove('visible'),3200);}
const themeKey='htn.theme.preference.v2',accentKey='htn.theme.accent.v2';
let themeChoice=localStorage.getItem(themeKey)||localStorage.getItem('htn.theme.rebuild')||'dark';
const sysTheme=typeof matchMedia==='function'?matchMedia('(prefers-color-scheme: dark)'):null;
function theme(value){if(!['dark','light','oled','auto'].includes(value))value='dark';themeChoice=value;const resolved=value==='auto'?(sysTheme?.matches?'dark':'light'):value==='oled'?'dark':value;document.documentElement.dataset.theme=resolved;document.documentElement.dataset.mode=value;document.documentElement.dataset.appAccent=localStorage.getItem(accentKey)||'lime';localStorage.setItem(themeKey,value);localStorage.setItem('htn.theme.rebuild',resolved);$('meta[name=theme-color]').content=value==='oled'?'#000000':resolved==='dark'?'#080a0e':'#f3f5f8';$$('.theme-btn').forEach(b=>b.innerHTML='<i class="bi bi-'+(resolved==='dark'?'sun':'moon-stars')+'"></i>');}
theme(themeChoice);sysTheme?.addEventListener?.('change',()=>{if(themeChoice==='auto')theme('auto')});
$$('.theme-btn').forEach(b=>b.addEventListener('click',()=>theme(document.documentElement.dataset.theme==='dark'?'light':'dark')));
function alertBox(e,heading='Não foi possível carregar'){return '<div class="error"><i class="bi bi-exclamation-circle"></i><strong>'+E(heading)+'</strong><p>'+E(friendly(e))+'</p></div>';}
const empty=(msg='Nenhum registro encontrado.')=>'<div class="empty"><i class="bi bi-inbox"></i><strong>'+E(msg)+'</strong></div>';
const skeletonCard=()=>'<div class="htn-skeleton-card"><div class="htn-skeleton-heading"><span class="htn-sk htn-sk-avatar"></span><div><span class="htn-sk htn-sk-line long"></span><span class="htn-sk htn-sk-line short"></span></div></div><div class="htn-skeleton-values"><span class="htn-sk htn-sk-tile"></span><span class="htn-sk htn-sk-tile"></span></div><span class="htn-sk htn-sk-line full"></span></div>';
const loading=(msg='Carregando…',kind='cards')=>{
 if(kind==='home')return '<div class="loading htn-home-loading" role="status"><div class="htn-home-placeholder" aria-hidden="true"><span class="htn-sk htn-sk-home-dot"></span><div><span class="htn-sk htn-sk-line long"></span><span class="htn-sk htn-sk-line short"></span></div></div><span>'+E(msg)+'</span></div>';
 if(kind==='image')return '<div class="loading htn-loading htn-loading-image" role="status"><span class="htn-sk htn-sk-image" aria-hidden="true"></span><span class="htn-loading-label">'+E(msg)+'</span></div>';
 const summary=kind==='ranking'?'<div class="htn-sk-summary" aria-hidden="true"><span class="htn-sk htn-sk-line"></span><div class="htn-skeleton-values"><span class="htn-sk htn-sk-tile"></span><span class="htn-sk htn-sk-tile"></span></div></div>':'';
 return '<div class="loading htn-loading'+(kind==='ranking'?' htn-loading-ranking':'')+'" role="status"><span class="htn-loading-label">'+E(msg)+'</span>'+summary+'<div class="htn-skeleton-grid" aria-hidden="true">'+skeletonCard()+skeletonCard()+skeletonCard()+'</div></div>';
};
// A short skeleton transition for locally rendered screens and dialogs. Real
// network loaders take precedence, and live DOM nodes are never replaced.
const openingRuns=new WeakMap();
function cancelOpening(root){
 if(!root)return;
 const run=openingRuns.get(root);
 if(run){cancelAnimationFrame(run.frame);clearTimeout(run.timer);run.layer?.remove();openingRuns.delete(root);}
 root.classList.remove('htn-entering');
}
function openingSkeleton(root,kind){
 cancelOpening(root);
 if(!root)return;
 const run={frame:0,timer:0,layer:null};
 openingRuns.set(root,run);
 run.frame=requestAnimationFrame(()=>{
  if(openingRuns.get(root)!==run||!root.isConnected||root.closest('[hidden]')||root.querySelector('.htn-loading,.htn-home-loading,.error')||root.classList.contains('panel-in-menu')){cancelOpening(root);return;}
  const layer=document.createElement('div');run.layer=layer;
  layer.className='htn-entry-layer htn-entry-'+kind;layer.setAttribute('role','status');
  layer.setAttribute('aria-label','Carregando…');
  const number=kind==='page'?3:Math.max(1,Math.min(4,Math.floor(root.getBoundingClientRect().height/145)));
  layer.innerHTML='<div class="htn-entry-grid" aria-hidden="true">'+Array.from({length:number},skeletonCard).join('')+'</div>';
  const head=kind==='page'?root.querySelector('.screen-head'):null;
  if(head)layer.style.setProperty('--entry-top',Math.max(0,head.getBoundingClientRect().bottom-root.getBoundingClientRect().top+12)+'px');
  root.appendChild(layer);root.classList.add('htn-entering');
  run.timer=setTimeout(()=>{if(openingRuns.get(root)===run)cancelOpening(root);},matchMedia('(prefers-reduced-motion: reduce)').matches?80:220);
 });
}
function screen(title,desc,icon,html){const first=content.dataset.htnScreen!==title;cancelOpening(content);$('#page-title').textContent=title;content.innerHTML='<div class="screen-head"><span class="screen-icon"><i class="bi '+icon+'"></i></span><div><h2>'+E(title)+'</h2>'+(desc?'<p>'+E(desc)+'</p>':'')+'</div></div>'+html;content.scrollTop=0;content.dataset.htnScreen=title;if(first)openingSkeleton(content,'page');}
function modal(title,html){panelVisible(false);const shell=$('#modal'),body=$('#modal-body');cancelOpening(body);shell.classList.remove('notice-centered','photo-centered','logout-centered');$('#modal-title').textContent=title;body.innerHTML=html;shell.hidden=false;body.scrollTop=0;openingSkeleton(body,'modal');return body;}
function cadActionModal(title){
 if(!$('#modal').hidden)closeModal();
 const body=modal(title,'<div class="cad-action-host"></div>');
 return body.querySelector('.cad-action-host');
}
function cadConfirmModal(title,message,verb='Confirmar'){
 if(!$('#modal').hidden)closeModal();
 return new Promise(resolve=>{
  let finished=false;
  const body=modal(title,'<p class="note">'+E(message)+'</p><div class="form-actions"><button type="button" class="btn secondary" data-cad-cancel>Cancelar</button><button type="button" class="btn primary" data-cad-confirm>'+E(verb)+'</button></div>');
  const done=value=>{if(finished)return;finished=true;resolve(value);};
  state.modalCleanup=()=>done(false);
  body.querySelector('[data-cad-cancel]').onclick=()=>closeModal();
  body.querySelector('[data-cad-confirm]').onclick=()=>{done(true);closeModal();};
 });
}
function photoModal(title,html){const box=modal(title,html);$('#modal').classList.add('photo-centered');return box;}
function closeModal(){cancelOpening($('#modal-body'));$('#modal').classList.remove('notice-centered','photo-centered','logout-centered');if(state.modalCleanup)state.modalCleanup();state.modalCleanup=null;$('#modal').hidden=true;$('#modal-body').innerHTML='';if(!$('#drawer').classList.contains?.('open'))panelVisible(true);}
$('#modal-close').onclick=closeModal;$('#modal').addEventListener('click',e=>{if(e.target===$('#modal'))closeModal();});
function drawer(open){$('#drawer').classList.toggle('open',open);$('#scrim').hidden=!open;panelVisible(!open&&$('#modal').hidden);}
$('#drawer-open').onclick=()=>drawer(true);$('#drawer-close').onclick=()=>drawer(false);$('#scrim').onclick=()=>drawer(false);
function opts(values,selected){return values.map(x=>typeof x==='object'?x:{value:x,label:x}).map(x=>'<option value="'+E(x.value)+'"'+(String(x.value)===String(selected)?' selected':'')+'>'+E(x.label)+'</option>').join('');}
function field(name,label,{value='',type='text',required=true,placeholder='',options,wide=false,min,step,readonly=false,accept,capture}={}){
 let h='name="'+E(name)+'" '+(required?'required ':'')+(readonly?'readonly ':'')+(min!==undefined?'min="'+E(min)+'" ':'')+(step!==undefined?'step="'+E(step)+'" ':'')+'placeholder="'+E(placeholder)+'"';
 let ctrl=options?'<select '+h+'>'+opts(options,value)+'</select>':type==='textarea'?'<textarea '+h+'>'+E(value)+'</textarea>':'<input '+h+' type="'+E(type)+'" '+(type==='file'?'accept="'+E(accept||'image/*')+'" '+(capture?'capture="'+E(capture)+'"':''):'value="'+E(value)+'"')+'>';
 return '<label class="field '+(wide?'wide':'')+'">'+E(label)+ctrl+'</label>';
}
function branchField(name='filial',label='Filial'){
 const fixed=fixedBranch(),current=activeBranch(),admin=isAdmin();
 if(!admin)return '<label class="field branch-field locked">'+E(label)+'<div class="branch-control"><i class="bi bi-lock-fill"></i><input name="'+E(name)+'" value="'+E(fixed)+'" readonly aria-readonly="true" placeholder="Filial da conta"></div><small>Definida pela sua conta</small></label>';
 const allowed=[...new Map(state.branches.map(r=>{const code=AR.code(pick(r,['filial_cod','filial','codigo','cod_filial']));const name=pick(r,['filial_fantasia','descricao','filial_nome','nome']);return [code,{code,name}]}).filter(([c])=>c)).values()];
 return '<label class="field branch-field admin">'+E(label)+' <span class="admin-inline"><i class="bi bi-shield-check"></i> Admin</span><div class="branch-control"><i class="bi bi-shop-window"></i><input name="'+E(name)+'" type="text" value="'+E(current)+'" inputmode="numeric" pattern="[0-9]{1,8}" maxlength="8" required list="allowed-branches" placeholder="Código da filial"></div><datalist id="allowed-branches">'+allowed.map(r=>'<option value="'+E(r.code)+'" label="'+E(r.name)+'"></option>').join('')+'</datalist><small>Digite o código ou selecione uma filial.</small></label>';
}
const dates=(a=month(),b=today())=>field('data_i','Data inicial',{type:'date',value:a})+field('data_f','Data final',{type:'date',value:b});
const form=(fields,button='Consultar',extra='')=>'<form class="panel query-form"><div class="fields">'+fields+'</div><div class="form-actions"><button class="btn primary" type="submit"><i class="bi bi-search"></i> '+E(button)+'</button>'+extra+'</div></form><div id="result"></div>';
const fd=f=>{const p=Object.fromEntries(new FormData(f).entries());if(Object.prototype.hasOwnProperty.call(p,'filial'))p.filial=selectedBranch(p.filial);return p;};
function current(n){return n===state.generation&&!!A.session;}
async function action(b,fn){if(b?.disabled)return;if(b)b.disabled=true;try{return await fn()}catch(e){toast(e);throw e}finally{if(b)b.disabled=false}}
function routeForm(run,{auto=false}={}){const f=$('.query-form',content),host=$('#result',content),gen=state.generation;let req=0;const runIt=async()=>{if(!f.reportValidity())return;const r=++req;const b=$('button[type=submit]',f);b.disabled=true;host.innerHTML=loading(state.route==='top-sellers'?'Consultando ranking…':'Carregando…',state.route==='top-sellers'?'ranking':'cards');try{await run(fd(f),host,()=>current(gen)&&r===req)}catch(e){if(current(gen)&&r===req)host.innerHTML=alertBox(e)}finally{if(r===req)b.disabled=false}};f.addEventListener('submit',e=>{e.preventDefault();runIt()});state.refresh=runIt;if(auto)runIt();return f;}
function cleanValue(k,v){
 const scalar=I.scalar(v);if(scalar===null)return Array.isArray(v)?v.length+' registro(s)':'—';
 if(typeof scalar==='boolean')return scalar?'Sim':'Não';
 if(/(^|_)(data|vencimento|entrada|ref_data)(_|$)/i.test(k))return I.dateBr(scalar);
 if(/percent|porcentagem|^perc$|^percent$/i.test(k)){const p=I.pct(v);return p!==null?I.ptext(p):String(scalar);}
 if(/valor|pre[cç]o|vlr|vr_vista|total_vendas|^meta$/i.test(k)){const n=I.num(v);if(n!==null)return I.brl(n);}
 return String(scalar).slice(0,600);
}
const names={cod_vendedor:'Cód. vendas',vendedor_nome:'Vendedor(a)',total_vendas:'Total em vendas',atingiu_meta:'Atingiu meta',projeta_meta:'Projeção da meta',percentual_realizado:'Percentual realizado',percent_atingiu:'Percentual que atingiu',percent_projeta_meta:'Percentual projetado',vend_ativos:'Vendedores ativos',ref_data:'Data de referência',valor_meta:'Valor da meta',valor_saldo:'Saldo',valor_realizado:'Valor realizado',qtd_estoque:'Estoque',estoque_qtde:'Estoque',qtd_vendas:'Vendas (un.)',produto_descr:'Produto',marca_descr:'Marca',modelo_descr:'Modelo',tipo_descr:'Tipo',produto_cod:'Código do produto',marca_cod:'Código da marca',filial_cod:'Filial',filial_fantasia:'Filial',respondentesTotal:'Respondentes',pergunta_texto:'Pergunta',status_descricao:'Status',movimento_id:'Nº da solicitação',cliente_nome:'Cliente',cliente_cod:'Cód. cliente',cp_parcela:'Parcela',cp_dt_vencimento:'Vencimento',calc_valor_pagar:'Valor a pagar',tipo_htn:'Tipo',dep_nome:'Departamento',data_final:'Validade',codigo_promocao:'Código da campanha',id_htn:'Documento'};
function label(k){return names[k]||k.replace(/_/g,' ').replace(/\b\w/g,s=>s.toUpperCase());}
const skipKey=k=>/token|senha|password|authorization|base64|imagem|anexo|foto|hash|cliente_telefone|telefone|cpf|cnpj|celular|email/i.test(k)||/^(?:ownsobjects|listhelper|statuscode|httpstatus|apiurl|endpoint|debug|trace|stacktrace|response|request|sql|json|payload|metadata|internalid|server|version|rowcount)$/i.test(String(k).replace(/[^a-z0-9]/gi,''));
function kv(k,v){return '<div class="kv"><small>'+E(label(k))+'</small><b>'+E(cleanValue(k,v))+'</b></div>';}
const routeProfile=()=>({product:'product',similar:'similar',similoo:'similar',sales:'sales','top-products':'top-product',zero:'zero-product',diary:'diary','pex-analysis':'pex',materials:'material',expenses:'expense',payments:'payment',doc:'doc',bip:'campaign','financial-products':'insurance'})[state.route];
function statTile(item,cls='insight-value'){return '<div class="'+cls+'"><small>'+(item.icon?'<i class="bi '+E(item.icon)+'" aria-hidden="true"></i> ':'')+E(item.label)+'</small><strong>'+E(item.value)+'</strong></div>';}
function barHtml(b){const width=Math.max(0,Math.min(100,b.value));const tone=['good','warning','projected','accent'].includes(b.tone)?b.tone:'accent';return '<div class="insight-progress '+tone+'"><div><span>'+E(b.label)+'</span><strong>'+E(I.ptext(b.value))+'</strong></div><div class="progress-track" role="progressbar" aria-label="'+E(b.label)+'" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+width+'" aria-valuetext="'+E(I.ptext(b.value))+'"><div class="progress-fill" style="width:'+width+'%"></div></div>'+(b.detail?'<small>'+E(b.detail)+'</small>':'')+'</div>';}
function detailsPairs(r){return Object.entries(r).filter(([k,v])=>!skipKey(k)&&I.scalar(v)!==null&&v!=='');}
function record(r,i,options={}){
 if(options.card)return options.card(r,i,options);
 if(typeof r!=='object'||r===null)r={valor:r};
 const {titleKeys=[],fields=[],actions=[],tagKey=''}=options;
 const profile=options.profile||routeProfile();
 const m=options.model||I.model(profile,r,i);
 const pairs=detailsPairs(r),preferred=fields.map(k=>[k,r[k]]).filter(([,v])=>I.scalar(v)!==null&&v!=='');
 const btns=actions.map(a=>'<button type="button" class="btn small '+(a.danger?'danger':'secondary')+'" data-record-action="'+E(a.id)+'" data-index="'+i+'"><i class="bi '+E(a.icon||'bi-chevron-right')+'"></i> '+E(a.title)+'</button>').join('');
 // If the API returns an unfamiliar shape, keep its scalar data available rather than showing invented values.
 if(!m){
  const title=I.text(pick(r,[...titleKeys,'descricao','nome','produto_descr','material_nome','filial_fantasia','historico','id'],'Registro '+(i+1)));
  const main=preferred.length?preferred:pairs.slice(0,6),rest=pairs.filter(([k])=>!main.some(([x])=>x===k));
  return '<article class="record insight-card"><div class="insight-head"><span class="insight-icon"><i class="bi bi-card-list"></i></span><div class="insight-title"><strong>'+E(title)+'</strong></div>'+(tagKey&&r[tagKey]!=null?'<span class="tag">'+E(I.text(r[tagKey]))+'</span>':'')+'</div><div class="record-grid">'+main.map(([k,v])=>kv(k,v)).join('')+'</div>'+(rest.length?'<details><summary>Mais informações</summary><div class="record-grid">'+rest.map(([k,v])=>kv(k,v)).join('')+'</div></details>':'')+(btns?'<div class="record-actions">'+btns+'</div>':'')+'</article>';
 }
 const seen=new Set([...m.metrics,...m.details].map(x=>x.value));seen.add(m.title);
 const rest=pairs.filter(([k,v])=>!(profile==='seller'&&['atingiu_meta','meta_batida','meta_atingida','projeta_meta','meta_projetada'].includes(k))&&!seen.has(cleanValue(k,v))).slice(0,40);
 const hasInfo=m.metrics.length||m.details.length||m.bars.length;
 const rank=m.rank!==null?'<span class="rank-medal '+(m.rank===1?'gold':m.rank===2?'silver':m.rank===3?'bronze':'')+'">#'+E(m.rank)+'</span>':'';
 const badgeHtml=b=>b?'<span class="insight-badge '+E(b.tone)+'"><i class="bi '+E(b.icon||(b.tone==='good'?'bi-check-circle-fill':b.tone==='warning'?'bi-clock-history':'bi-info-circle'))+'" aria-hidden="true"></i> '+E(b.label)+'</span>':'';
 const badge=badgeHtml(m.badge)+badgeHtml(m.projectionBadge);
 const goalClass=profile==='seller'&&m.goalHit===true?' seller-goal-hit':'';
 return '<article class="record insight-card '+E(profile||'')+goalClass+'"><div class="insight-head">'+(profile==='material-item'?materialPicture(i):rank||'<span class="insight-icon"><i class="bi '+E(m.icon)+'"></i></span>')+'<div class="insight-title"><strong>'+E(m.title)+'</strong>'+(m.subtitle?'<small>'+E(m.subtitle)+'</small>':'')+'</div></div>'+(badge?'<div class="insight-badges">'+badge+'</div>':'')+(m.metrics.length?'<div class="insight-metrics">'+m.metrics.map(x=>statTile(x)).join('')+'</div>':'')+(m.bars.length?'<div class="insight-bars">'+m.bars.map(barHtml).join('')+'</div>':'')+(m.details.length?'<div class="insight-details">'+m.details.map(x=>'<div><small>'+E(x.label)+'</small><b>'+E(x.value)+'</b></div>').join('')+'</div>':'')+(!hasInfo&&pairs.length?'<div class="record-grid">'+(preferred.length?preferred:pairs.slice(0,6)).map(([k,v])=>kv(k,v)).join('')+'</div>':'')+(rest.length&&hasInfo?'<details class="insight-extra"><summary>Mais informações <i class="bi bi-chevron-down"></i></summary><div class="record-grid">'+rest.map(([k,v])=>kv(k,v)).join('')+'</div></details>':'')+(btns?'<div class="record-actions">'+btns+'</div>':'')+'</article>';
}
function records(host,list,options={}){
 list=Array.isArray(list)?list:rows(list);if(!list.length){host.innerHTML=empty(options.empty);return}
 const profile=options.profile||routeProfile(),models=list.map((r,i)=>I.model(profile,r,i)),summary=I.summary(profile,list);
 const searchKey=v=>String(v??'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
 const data=list.map((row,i)=>({row,index:i,model:models[i],hay:searchKey([models[i]?.title,models[i]?.subtitle,...(models[i]?.metrics||[]).map(x=>x.value),...detailsPairs(row||{}).map(([,v])=>I.text(v))].join(' '))}));
 const canAmount=models.some(m=>m?.amount!==null&&m?.amount!==undefined),canPct=models.some(m=>m?.progress!==null&&m?.progress!==undefined),canProjection=profile==='seller'&&models.some(m=>m?.goalProjection!=null),canFilter=canProjection||models.some(m=>m?.filter==='hit'||m?.filter==='pending');
 const pageSize=30;let page=0,query='',sort='original',filter='all';
 const sortLabel=['seller','sales','diary','payment','parcel','doc','expense','expense-item'].includes(profile)?'Maior valor':profile==='top-product'||profile==='zero-product'?'Mais vendidos':'Maior valor / quantidade';
 host.innerHTML=(summary.length?'<section class="insight-summary"><header><i class="bi bi-bar-chart-line"></i><h3>Resumo dos registros carregados</h3></header><div class="insight-summary-grid">'+summary.map(x=>statTile(x,'insight-summary-metric')).join('')+'</div></section>':'')+'<section class="result-controls"><div class="results-bar"><strong data-result-count>'+list.length+' registro(s)</strong><span class="result-live"><i class="bi bi-database-check"></i> Consulta</span></div>'+(list.length>1?'<div class="result-filters"><label class="result-search"><i class="bi bi-search"></i><input data-result-search placeholder="Buscar nos resultados" aria-label="Buscar nos resultados"></label><label class="result-sort"><span>Ordenar</span><select data-result-sort><option value="original">Ordem da consulta</option><option value="name">Nome / descrição</option>'+(canAmount?'<option value="amount">'+E(sortLabel)+'</option>':'')+(canPct?'<option value="progress">Maior atingimento</option>':'')+'</select></label>'+(canFilter?'<label class="result-sort"><span>Metas</span><select data-result-filter><option value="all">Todas</option><option value="hit">Batidas</option><option value="pending">Em andamento</option>'+(canProjection?'<option value="projected">Projetam meta</option><option value="not-projected">Não projetam meta</option>':'')+'</select></label>':'')+'</div>':'')+'</section><div class="records insight-records" data-result-list></div><div class="result-pagination" data-result-pages></div>';
 const listHost=$('[data-result-list]',host),pages=$('[data-result-pages]',host),count=$('[data-result-count]',host);
 const render=()=>{
  let visible=data.filter(x=>(!query||x.hay.includes(query))&&(filter==='all'||(filter==='projected'?x.model?.goalProjection===true:filter==='not-projected'?x.model?.goalProjection===false:x.model?.filter===filter)));
  if(sort==='name')visible.sort((a,b)=>String(a.model?.title||I.text(pick(a.row,options.titleKeys||[]))||'').localeCompare(String(b.model?.title||I.text(pick(b.row,options.titleKeys||[]))||''),'pt-BR',{numeric:true}));
  if(sort==='amount'||sort==='progress')visible.sort((a,b)=>(b.model?.[sort]??-Infinity)-(a.model?.[sort]??-Infinity)||a.index-b.index);
  const maxPage=Math.max(0,Math.ceil(visible.length/pageSize)-1);page=Math.max(0,Math.min(page,maxPage));
  const shown=visible.slice(page*pageSize,(page+1)*pageSize);count.textContent=visible.length===list.length?list.length+' registro(s)':visible.length+' de '+list.length+' registro(s)';
  listHost.innerHTML=shown.length?shown.map(x=>record(x.row,x.index,{...options,profile,model:x.model})).join(''):empty('Nenhum registro corresponde aos filtros.');
  pages.innerHTML=maxPage>0?'<button type="button" class="btn secondary small" data-result-prev '+(page===0?'disabled':'')+'><i class="bi bi-chevron-left"></i> Anterior</button><span>Página '+(page+1)+' de '+(maxPage+1)+'</span><button type="button" class="btn secondary small" data-result-next '+(page===maxPage?'disabled':'')+'>Próxima <i class="bi bi-chevron-right"></i></button>':'';
  if(options.afterRender)options.afterRender(listHost);
  const prev=$('[data-result-prev]',pages),next=$('[data-result-next]',pages);if(prev)prev.onclick=()=>{page--;render();listHost.scrollIntoView({block:'start',behavior:'smooth'})};if(next)next.onclick=()=>{page++;render();listHost.scrollIntoView({block:'start',behavior:'smooth'})};
  $$('[data-record-action]',listHost).forEach(b=>b.addEventListener('click',()=>{const act=options.actions?.find(a=>a.id===b.dataset.recordAction);if(act)Promise.resolve(act.click(list[Number(b.dataset.index)],b)).catch(e=>toast(e.message));}));
 };
 const inp=$('[data-result-search]',host),sorter=$('[data-result-sort]',host),filt=$('[data-result-filter]',host);
 if(inp)inp.oninput=()=>{query=searchKey(inp.value.trim());page=0;render()};if(sorter)sorter.onchange=()=>{sort=sorter.value;page=0;render()};if(filt)filt.onchange=()=>{filter=filt.value;page=0;render()};render();
}
async function apiGet(path,options={}){return (await pageResponse(A.get(path,options))).data;}
async function apiPost(path,body,options={}){return (await pageResponse(A.post(path,body,options))).data;}
function showQuery(title,desc,icon,fields,build,settings={}){screen(title,desc,icon,form(fields,settings.button||'Consultar'));routeForm(async(p,host,valid)=>{const result=await apiGet(build(p),settings.service?{service:settings.service}:{});if(valid())records(host,rows(result),settings.records||{});},{auto:!!settings.auto});}
function toBase64(file){return new Promise((res,rej)=>{if(!(file instanceof File)||!file.size){rej(Error('Selecione uma imagem.'));return}if(file.size>15*1024*1024){rej(Error('Imagem muito grande. Limite de 15 MB.'));return}const reader=new FileReader();reader.onerror=()=>rej(Error('Falha ao ler imagem.'));reader.onload=()=>{const image=new Image();image.onload=()=>{const ratio=Math.min(1,1280/Math.max(image.width,image.height));const canvas=document.createElement('canvas');canvas.width=Math.round(image.width*ratio);canvas.height=Math.round(image.height*ratio);canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);res(canvas.toDataURL('image/jpeg',.86).split(',')[1]);};image.onerror=()=>rej(Error('Formato de imagem não reconhecido.'));image.src=reader.result;};reader.readAsDataURL(file);});}
function cameraCapture(title,callback){const m=modal(title,'<div class="camera-box"><video id="cam-view" playsinline autoplay muted hidden></video><button id="start-cam" class="btn secondary"><i class="bi bi-camera"></i> Abrir câmera</button><button id="take-photo" class="btn primary" hidden>Capturar imagem</button>'+field('file','Ou escolher imagem',{type:'file',accept:'image/*',capture:'environment',required:false,wide:true})+'<button class="btn primary" id="choose-photo">Usar imagem selecionada</button><div id="camera-error"></div></div>');let stream=null;state.modalCleanup=()=>stream?.getTracks().forEach(t=>t.stop());$('#start-cam',m).onclick=async()=>{try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});const video=$('#cam-view',m);video.srcObject=stream;video.hidden=false;$('#take-photo',m).hidden=false;}catch(e){$('#camera-error',m).innerHTML=alertBox(e,'Câmera indisponível');}};$('#take-photo',m).onclick=()=>{const v=$('#cam-view',m);if(!v.videoWidth)return;const canvas=document.createElement('canvas'),r=Math.min(1,1280/Math.max(v.videoWidth,v.videoHeight));canvas.width=v.videoWidth*r;canvas.height=v.videoHeight*r;canvas.getContext('2d').drawImage(v,0,0,canvas.width,canvas.height);const b=canvas.toDataURL('image/jpeg',.85).split(',')[1];closeModal();callback(b)};$('#choose-photo',m).onclick=async()=>{try{const b=await toBase64($('input[name=file]',m).files[0]);closeModal();callback(b)}catch(e){$('#camera-error',m).innerHTML=alertBox(e)}};}
function scanInto(input){if(!('BarcodeDetector' in window)){toast('Leitura automática indisponível. Digite o código ou use um coletor.');input.focus();return}const m=modal('Ler código de barras','<video id="scan-video" autoplay playsinline muted style="width:100%;border-radius:12px"></video><p>Posicione o código dentro da imagem.</p><div id="scan-error"></div>');let stream,timer,stopped=false;state.modalCleanup=()=>{stopped=true;clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop())};(async()=>{try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});if(stopped){stream.getTracks().forEach(t=>t.stop());return}const v=$('#scan-video',m);v.srcObject=stream;const detector=new BarcodeDetector();const tick=async()=>{if(stopped)return;try{const codes=await detector.detect(v);if(codes.length){input.value=codes[0].rawValue;input.dataset.scanned='1';closeModal();input.dispatchEvent(new Event('input',{bubbles:true}));return}}catch{}timer=setTimeout(tick,240)};tick()}catch(e){$('#scan-error',m).innerHTML=alertBox(e,'Câmera indisponível')}})();}
// Fotos da consulta e dos indicadores. Toda a fila pertence à tela e à sessão que a abriu.
function productPhotoSource(data,depth=0){
 if(!data||depth>5)return '';
 if(typeof data==='string'){
  const raw=data.trim();
  if(/^["[{]/.test(raw)){try{return productPhotoSource(JSON.parse(raw),depth+1);}catch{}}
  return materialImageSource(raw);
 }
 if(Array.isArray(data)){
  if(data.length===1)return productPhotoSource(data[0],depth+1);
  return data.every(x=>typeof x==='string')?materialImageSource(data):'';
 }
 if(typeof data!=='object')return '';
 const obj=normalizedKeys(data);
 for(const k of ['fotobase64','fotobas64','foto_base64','produto_foto','produto_foto_base64','produto_imagem','base64','foto','imagem','imagem_base64','url_imagem','foto_url','listhelper','data','result','dados','value','valor']){
  if(obj[k]){
   const src=productPhotoSource(obj[k],depth+1);
   if(src)return src;
  }
 }
 return '';
}
function shoePictures(){
 const gen=state.generation,session=A.session,cache=new Map(),requests=new Map(),watches=new Map();
 let active=true,running=0,bytes=0,queue=[];
 const alive=()=>active&&current(gen)&&A.session===session;
 const visible=btn=>alive()&&btn.isConnected&&content.contains(btn);
 const observer=typeof IntersectionObserver!=='undefined'?new IntersectionObserver(entries=>{
  for(const entry of entries){
   if(!entry.isIntersecting)continue;
   const btn=entry.target,job=watches.get(btn);
   observer.unobserve(btn);watches.delete(btn);
   if(job&&visible(btn))enqueue(job);
  }
 },{root:content,rootMargin:'400px 0px'}):null;
 function clean(){
  for(const btn of watches.keys())if(!visible(btn)){observer?.unobserve(btn);watches.delete(btn);}
  queue=queue.filter(job=>visible(job.btn));
 }
 async function loadPath(path){
  if(cache.has(path))return cache.get(path);
  if(requests.has(path))return requests.get(path);
  const task=(async()=>{
   const data=await apiGet(C.q('/produto_foto',[['produto_caminhofoto',path]]),{timeout:18000});
   const src=productPhotoSource(data);
   if(alive()&&src&&src.length<=3000000){
    while(cache.size&&(bytes+src.length>8000000||cache.size>=20)){
     const first=cache.keys().next().value;bytes-=cache.get(first).length;cache.delete(first);
    }
    cache.set(path,src);bytes+=src.length;
   }
   return src;
  })();
  requests.set(path,task);
  try{return await task;}finally{requests.delete(path);}
 }
 async function resolve(job){
  const {btn,row,branch}=job;
  const photoPath=r=>I.text(pick(r,['produto_caminhofoto','produto_caminho_foto','caminho_foto','caminhofoto']));
  const embedded=r=>productPhotoSource(r);
  const direct=embedded(row);
  if(direct)return direct;
  let path=photoPath(row);
  if(!path&&branch&&state.grants.has('product')){
   const brand=I.text(row.marca_cod),prod=I.text(row.produto_cod);
   if(/^\d+$/.test(brand)&&/^\d+$/.test(prod)){
    const data=await apiGet(C.product(branch,brand,prod),{timeout:15000});
    if(!visible(btn))return '';
    const exact=htnCollection(data,['produto','produtos']).find(item=>{
     const same=(a,b)=>/^\d+$/.test(I.text(a))&&I.text(a).replace(/^0+/,'')===b.replace(/^0+/,'');
     const store=AR.code(window.HTNConsultaData.filial(item));
     return same(item.marca_cod,brand)&&same(item.produto_cod,prod)&&(!store||store===branch);
    });
    if(exact){
     const src=embedded(exact);if(src)return src;
     path=photoPath(exact);
     if(path)row.produto_caminhofoto=path;
    }
   }
  }
  return path?loadPath(path):'';
 }
 function missing(job,retry){
  const {btn}=job;if(!visible(btn))return;
  btn.classList.remove('ready','waiting');
  const label=retry?'Tentar de novo':'Sem foto';
  btn.innerHTML='<i class="bi '+(retry?'bi-arrow-clockwise':'bi-image')+'"></i><small>'+label+'</small>';
  btn.disabled=!retry;
  btn.setAttribute('aria-label',retry?'Tentar carregar a foto novamente':'Foto indisponível');
  btn.onclick=retry?()=>enqueue(job):null;
 }
 async function run(job){
  const {btn,row}=job;
  const src=await resolve(job);
  if(!visible(btn))return;
  if(!src){missing(job,false);return;}
  const alt=[I.text(row.marca_descr),I.text(row.modelo_descr),I.text(row.produto_descr)].filter(Boolean).join(' · ')||'Foto do produto';
  const img=new Image();img.alt=alt;img.decoding='async';
  await new Promise((ok,fail)=>{img.onload=ok;img.onerror=fail;img.src=src;});
  if(!visible(btn))return;
  btn.replaceChildren(img);
  const zoom=document.createElement('span');zoom.className='shoe-expand';zoom.innerHTML='<i class="bi bi-arrows-angle-expand"></i>';btn.append(zoom);
  if(job.offer)btn.append(job.offer);
  btn.classList.remove('waiting');btn.classList.add('ready');btn.disabled=false;
  btn.setAttribute('aria-label','Ampliar foto de '+alt);
  btn.onclick=()=>{
   if(!visible(btn))return;
   const box=photoModal('Foto do produto','<figure class="shoe-zoom"></figure>');
   const cap=document.createElement('figcaption');cap.textContent=alt;
   $('figure',box).append(img.cloneNode(),cap);
  };
 }
 function pump(){
  while(running<3&&queue.length&&alive()){
   const job=queue.shift();if(!visible(job.btn))continue;
   running++;
   run(job).catch(()=>missing(job,true)).finally(()=>{running--;pump();});
  }
 }
 function enqueue(job){
  job.btn.disabled=true;job.btn.onclick=null;job.btn.classList.add('waiting');
  job.btn.innerHTML='<span class="htn-sk htn-sk-photo-thumb" aria-hidden="true"></span>';
  job.btn.setAttribute('aria-label','Carregando foto do produto');
  queue.push(job);pump();
 }
 function mount(node,list,branch=''){
  clean();
  const all=$$('[data-photo]',node);
  all.forEach((btn,i)=>{
   const row=list[Number(btn.dataset.photo)];
   if(!row)return;
   const job={btn,row,branch,offer:$('.consulta-offer',btn)};
   if(!observer||i<2)enqueue(job);
   else {watches.set(btn,job);observer.observe(btn);}
  });
 }
 return {mount,clean,dispose(){active=false;observer?.disconnect();queue=[];watches.clear();cache.clear();requests.clear();}};
}

let catalogSelection=null;
function productScreen(){
 const D=window.HTNConsultaData,gen=state.generation,pk='htn.consulta.options.v1';
 let pref={auto:true,proximity:true,similar:false,vibrate:true,sound:true,compact:false,economy:false,remember:true,accent:'lime'};try{pref={...pref,...JSON.parse(localStorage.getItem(pk)||'{}')}}catch{}
 let timer,req=0,relatedReq=0,last=null,cursor=0,nearby=[],nearBusy=false;
 screen('Consulta por código','','bi-upc-scan','<div class="consulta-original"><div class="consulta-status"><span class="consulta-status-dot"></span><span id="consulta-status-text">Filial '+E(activeBranch()||'—')+'</span><button type="button" id="consulta-settings" class="icon-btn" aria-label="Ajustes da consulta"><i class="bi bi-gear"></i></button></div><form class="panel query-form consulta-query"><div class="consulta-heading"><h3>Localizar produto</h3><span class="consulta-query-kicker">Busca rápida</span></div><div class="consulta-fields lookup-fields">'+branchField()+'<div class="field lookup-code"><label for="lookup-code">Marca + código</label><div class="consulta-input"><input name="codigo" id="lookup-code" inputmode="numeric" enterkeyhint="search" autocomplete="off" placeholder="1234 567" maxlength="24" required><button type="button" id="consulta-clear" hidden class="icon-btn" aria-label="Limpar código"><i class="bi bi-x-lg"></i></button><button type="button" id="scan-product" class="icon-btn" aria-label="Ler código de barras"><i class="bi bi-camera"></i></button></div></div></div><div class="lookup-options"><div id="consulta-auto-hint" class="consulta-hint"></div><label class="consulta-mode"><input type="checkbox" id="consulta-barcode"> Código de barras</label></div><button class="btn primary full consulta-submit" type="submit"><i class="bi bi-search"></i> Consultar produto</button></form><div id="result" aria-live="polite"><div class="consulta-empty"><i class="bi bi-upc-scan"></i><strong>Pronto para consultar</strong><span>Digite a marca e o código ou use a câmera.</span></div></div></div>');
 const f=$('.consulta-query'),host=$('#result'),inp=$('input[name=codigo]',f),checker=$('#consulta-barcode');
 if(state.grants.has('catalog')){const nav=document.createElement('button');nav.type='button';nav.className='btn secondary full catalog-switch';nav.dataset.route='catalog';nav.innerHTML='<i class="bi bi-grid-3x3-gap"></i> Consulta Produto 2025 <i class="bi bi-chevron-right"></i>';f.before(nav);}
 inp.inputMode='numeric'; inp.autocomplete='off';const root=$('.consulta-original');function applyPref(){root.dataset.accent=pref.accent;root.classList.toggle('consulta-compact',!!pref.compact);root.classList.toggle('consulta-economy',!!pref.economy);$('#consulta-auto-hint').innerHTML='<i class="bi bi-lightning-charge"></i> '+(pref.auto?'Busca automática':'Busca manual');}applyPref();function beep(ok=true){if(pref.vibrate)navigator.vibrate?.(ok?22:[30,40,30]);if(!pref.sound)return;try{const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;const c=new AC(),o=c.createOscillator(),g=c.createGain();o.frequency.value=ok?690:190;g.gain.value=.025;o.connect(g);g.connect(c.destination);o.start();o.stop(c.currentTime+.10);setTimeout(()=>c.close(),200);}catch{}}
 function parse(){const x=inp.value.trim();if(checker.checked)return C.parseBarcode(x);const parts=x.split(/[^0-9]+/).filter(Boolean);if(parts.length===2&&/^\d+$/.test(parts.join('')))return {marca:parts[0],produto:parts[1]};if(!/^\d{5,14}$/.test(x))throw Error('Informe a marca e o código do produto.');return {marca:x.slice(0,4),produto:x.slice(4)};}
 const pictures=shoePictures();
 const code=r=>AR.code(I.text(D.filial(r))),qty=r=>I.num(D.stock(r)),sz=r=>I.text(D.size(r));
 function products(raw){
  const list=htnCollection(raw,['produtos','registros','results','produto']);
  return list.map(footwearRow);
 }
 function sizesFrom(list){
  // O retorno da v29 associa o saldo da grade à filial de cada item.
  const out=[],fallback=[];
  for(const row of list){
   const stock=normalizedKeys(row.estoque),items=stock?.listhelper??(Array.isArray(stock)?stock:null);
   if(!Array.isArray(items)){fallback.push(row);continue;}
   for(const raw of items){
    if(!raw||typeof raw!=='object')continue;
    const item=normalizedKeys(raw);
    const n=I.text(pick(item,['estoque_num','numero','numeracao','tamanho','produto_tamanho','grade_num','num']));
    const q=I.num(pick(item,['estoque_qtde','estoque_qt','qtd_estoque','estoque_quantidade','quantidade','qtd','saldo']));
    if(!n||q===null)continue;
    out.push({...item,filial_cod:code(item)||code(row),filial_fantasia:D.filialName(item)||D.filialName(row),estoque_num:n,estoque_qtde:q});
   }
  }
  return out.concat(D.gradeRowsFromProducts(fallback));
 }
 function grade(list,b){
  const all=sizesFrom(list),explicit=all.some(r=>code(r));
  return all.filter(r=>(!explicit||code(r)===b)&&sz(r)&&qty(r)!==null&&qty(r)>=0);
 }
 function gradeHtml(list){
  const sizes=new Map();
  for(const x of list)sizes.set(sz(x),(sizes.get(sz(x))||0)+qty(x));
  if(!sizes.size)return empty('A consulta não retornou a grade de numerações.');
  return '<div class="consulta-grade" role="list">'+[...sizes.entries()].sort((a,b)=>a[0].localeCompare(b[0],'pt-BR',{numeric:true})).map(([n,q])=>
   '<div role="listitem" data-size="'+E(n)+'" class="'+(q===0?'out-of-stock':'')+'"><small>Nº '+E(n)+'</small><strong>'+E(I.pt(q,0))+' <span>un.</span></strong></div>').join('')+'</div>';
 }
 function productSummary(r,v,branch,stock,total){
  const sale=I.num(D.promo(r)),price=I.num(D.price(r));
  const brand=r.marca_descr||I.text(D.brand(r)),model=r.modelo_descr;
  const name=r.produto_descr||model||'Produto '+v.produto;
  const tags=[model&&model!==name?model:'',I.text(D.color(r)),I.text(D.line(r))].filter(Boolean);
  const productCode=(r.marca_cod||v.marca)+' · '+(r.produto_cod||v.produto);
  const count=new Set(stock.map(sz)).size;
  return '<div class="lookup-found" id="lookup-found">'+
   '<div class="lookup-top"><span><i class="bi bi-shop"></i> Filial '+E(branch)+'</span><button type="button" id="lookup-again"><i class="bi bi-arrow-up"></i> Nova consulta</button></div>'+
   '<div class="lookup-body"><article class="panel consulta-product lookup-product">'+
   '<button type="button" data-photo="0" class="consulta-photo lookup-photo" disabled aria-label="Foto do produto">'+(sale>0?'<span class="consulta-offer">OFERTA</span>':'')+'</button>'+
   '<div class="lookup-meta"><div class="lookup-row"><span>'+E(brand||'Produto')+'</span><small aria-label="Marca e código">'+E(productCode)+'</small></div>'+
   '<h3>'+E(name)+'</h3>'+(tags.length?'<p>'+E([...new Set(tags)].join(' · '))+'</p>':'')+
   '<div class="lookup-cost">'+(sale>0&&price!==null?'<del>'+E(I.brl(price))+'</del>':'')+
   (sale>0||price!==null?'<strong>'+E(I.brl(sale>0?sale:price))+'</strong>':'<small>Preço não informado</small>')+
   (D.barcode(r)?'<small><i class="bi bi-upc"></i> '+E(I.text(D.barcode(r)))+'</small>':'')+'</div></div></article>'+
   '<section class="panel consulta-stock lookup-stock"><div class="consulta-heading"><div><h3>Grade por numeração</h3><small>Filial '+E(branch)+(count?' · '+count+(count===1?' tamanho':' tamanhos'):'')+'</small></div>'+
   '<span class="lookup-total"><small>Estoque</small><strong class="consulta-total">'+(total===null?'—':E(I.pt(total,0))+' un.')+'</strong></span></div>'+
   gradeHtml(stock)+'</section></div></div>';
 }
 function showProduct(id){
  const target=$('#lookup-found',host);
  const behavior=pref.economy||window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';
  if(f.contains(document.activeElement))document.activeElement.blur();
  requestAnimationFrame(()=>{
   if(!target?.isConnected||!current(gen)||id!==req||!$('#modal').hidden)return;
   const top=content.scrollTop+target.getBoundingClientRect().top-content.getBoundingClientRect().top-7;
   content.scrollTo({top:Math.max(0,top),behavior});
  });
  $('#lookup-again',host).onclick=()=>{
   content.scrollTo({top:0,behavior});
   inp.focus({preventScroll:true});inp.select();
  };
 }
 function item(r,i){const p=D.price(r),promo=D.promo(r),col=D.color(r),model=D.model(r),line=D.line(r);return '<article class="panel consulta-product apk-product-card"><button type="button" data-photo="'+i+'" class="consulta-photo apk-product-media" aria-label="Ver foto do produto"><i class="bi bi-image"></i><small>Foto do produto</small>'+(promo!==''&&I.num(promo)>0?'<span class="consulta-offer">OFERTA</span>':'')+'</button><div class="consulta-product-body"><small class="consulta-kicker">'+E(D.brand(r)||'Produto')+'</small><h3>'+E(D.description(r))+'</h3><div class="consulta-tags">'+[D.productCode(r)?['bi-box',D.productCode(r)]:null,col?['bi-palette',col]:null,model?['bi-tag',model]:null,line?['bi-tag',line]:null,D.barcode(r)?['bi-upc',D.barcode(r)]:null].filter(Boolean).map(([ic,v])=>'<span><i class="bi '+ic+'"></i>'+E(v)+'</span>').join('')+'</div><div class="consulta-price">'+(promo!==''&&I.num(promo)>0?'<del>'+E(I.brl(I.num(p)))+'</del><strong>'+E(I.brl(I.num(promo)))+'</strong>':p!==''&&I.num(p)!==null?'<strong>'+E(I.brl(I.num(p)))+'</strong>':'<span>Preço não informado</span>')+'</div></div></article>';}
 function bindPhotos(node,list){pictures.mount(node,list);}
 function allowedStores(){return [...new Map(state.branches.map(r=>[AR.code(pick(r,['filial_cod','filial','codigo','cod_filial'])),pick(r,['filial_fantasia','filial_nome','descricao','nome'])]).filter(([c])=>c)).entries()];}
 function nearDisplay(){if(!last||!current(gen))return;const node=$('#consulta-near-results');if(!node)return;const shops=new Map();for(const row of nearby){const b=code(row);if(!b||b===last.branch||qty(row)<=0||!sz(row))continue;if(!shops.has(b))shops.set(b,[]);shops.get(b).push(row);}node.innerHTML=[...shops.entries()].sort((a,b)=>Number(a[0])-Number(b[0])).map(([br,list])=>'<article class="panel consulta-store"><div class="consulta-heading"><div><h3>'+E(allowedStores().find(([b])=>b===br)?.[1]||D.filialName(list[0])||'Filial '+br)+'</h3><small>Filial '+E(br)+'</small></div><strong class="consulta-total">'+E(list.reduce((a,r)=>a+qty(r),0))+' un.</strong></div>'+gradeHtml(list)+'</article>').join('')||(nearBusy?loading('Consultando lojas…'):empty('Nenhum saldo em outras lojas encontrado.'));const btn=$('#consulta-near');if(btn){btn.disabled=nearBusy;btn.hidden=cursor>=allowedStores().filter(([b])=>b!==last.branch).length&&cursor>0;btn.innerHTML='<i class="bi bi-geo-alt"></i> '+(nearBusy?'Consultando…':cursor?'Consultar mais lojas':'Consultar outras lojas');}}
 async function proximity(){if(!last||nearBusy)return;const ref=last,id=++relatedReq;nearBusy=true;const allowed=allowedStores(),stores=allowed.filter(([b])=>b!==ref.branch&&!ref.seen.has(b));const subset=stores.slice(0,12);const existing=sizesFrom(ref.list).filter(r=>code(r)&&code(r)!==ref.branch&&(isAdmin()||allowed.some(([b])=>b===code(r)))&&qty(r)>0);if(!cursor)nearby=existing;nearDisplay();for(let i=0;i<subset.length;i+=3){await Promise.all(subset.slice(i,i+3).map(async([b,name])=>{try{const data=await apiGet(C.product(b,ref.code.marca,ref.code.produto));if(!current(gen)||last!==ref||id!==relatedReq)return;const list=products(data);if(!nearby.some(x=>code(x)===b))nearby.push(...grade(list,b).map(r=>({...r,filial_cod:b,filial_fantasia:name})));}catch{}finally{ref.seen.add(b);}}));if(!current(gen)||last!==ref||id!==relatedReq)return;}cursor+=subset.length;nearBusy=false;nearDisplay();if(!subset.length){const b=$('#consulta-near');if(b)b.hidden=true;}}
 async function similar(){if(!last)return;const ref=last,node=$('#consulta-similar-results'),r=ref.list[0]||{},filter={linha:pick(r,['linha_cod','produto_linha_cod']),modelo:pick(r,['modelo_cod','produto_modelo_cod']),tipo:pick(r,['tipo_cod','produto_tipo_cod']),cor:pick(r,['produto_cor','cor_descr'])};if(!state.grants.has('similar')){node.innerHTML=empty('Este módulo não está disponível para sua conta.');return;}if(!Object.values(filter).some(Boolean)){node.innerHTML='<button class="btn secondary full" data-route="similar">Consultar por numeração e modelo</button>';return;}node.innerHTML=loading();try{const list=readFootwear(await apiGet(C.similar(ref.branch,filter),{timeout:45000})).filter(r=>String(D.productCode(r))!==String(ref.code.produto)||String(pick(r,['marca_cod']))!==String(ref.code.marca));if(!current(gen)||last!==ref)return;const shown=list.slice(0,40);node.innerHTML=shown.length?shown.map(item).join(''):empty('Nenhum produto similar encontrado.');bindPhotos(node,shown);}catch(e){if(current(gen)&&last===ref)node.innerHTML=alertBox(e);}}
 async function run(){clearTimeout(timer);if(!f.reportValidity())return;const id=++req;relatedReq++;nearBusy=false;last=null;cursor=0;nearby=[];applyPref();const b=$('button[type=submit]',f);b.disabled=true;host.innerHTML=loading('Consultando produto…');pictures.clean();try{const branch=selectedBranch($('input[name=filial]',f).value,pref.remember),v=parse(),data=await apiGet(C.product(branch,v.marca,v.produto));if(!current(gen)||id!==req)return;const list=products(data);if(!list.length){host.innerHTML=empty('Produto não encontrado.');$('#consulta-status-text').textContent='Filial '+branch;return;}
 const stock=grade(list,branch),same=list.some(x=>code(x))?list.filter(x=>code(x)===branch):list,r=same[0]||list[0];
 const total=stock.length?stock.reduce((a,x)=>a+qty(x),0):same.length&&(code(r)===branch||!sizesFrom(list).some(x=>code(x)))?(I.num(r.qtd_estoque)??qty(r)):null;
 last={branch,code:v,list,seen:new Set()};
 host.innerHTML=productSummary(r,v,branch,stock,total)+'<section class="consulta-related original-related"><div class="consulta-heading"><div><span class="consulta-kicker"><i class="bi bi-geo-alt"></i> PROXIMIDADES</span><h3>Estoque em outras lojas</h3></div><button type="button" id="consulta-near" class="btn secondary small"><i class="bi bi-arrow-clockwise"></i> Consultar</button></div><div class="consulta-context"><i class="bi bi-shop-window"></i><div><small>Produto consultado</small><strong>'+E(v.marca+' '+v.produto)+' · '+E(D.description(r))+'</strong><span>Filial '+E(branch)+'</span></div></div><div id="consulta-near-results"></div></section>'+(state.grants.has('similar')?'<button class="consulta-similar-link" type="button" id="consulta-similar"><i class="bi bi-boxes"></i><span><strong>Produtos similares</strong><small>Ver alternativas e fotos</small></span><i class="bi bi-chevron-right"></i></button><section id="consulta-similar-panel" class="consulta-related original-related" hidden><div class="consulta-heading"><button class="icon-btn" id="consulta-similar-back" type="button" aria-label="Voltar"><i class="bi bi-arrow-left"></i></button><h3>Produtos similares</h3><button class="icon-btn" id="consulta-similar-refresh" type="button" aria-label="Atualizar"><i class="bi bi-arrow-clockwise"></i></button></div><div id="consulta-similar-results"></div></section>':'');bindPhotos(host,[r]);showProduct(id);$('#consulta-near').onclick=proximity;if($('#consulta-similar')){$('#consulta-similar').onclick=()=>{$('#consulta-similar-panel').hidden=false;similar();$('#consulta-similar-panel').scrollIntoView({behavior:pref.economy?'auto':'smooth',block:'start'});};$('#consulta-similar-refresh').onclick=similar;$('#consulta-similar-back').onclick=()=>{$('#consulta-similar-panel').hidden=true;$('#consulta-similar').scrollIntoView({block:'center'});};}beep(true);$('#consulta-status-text').textContent='Filial '+branch+' · Consulta concluída';if(pref.proximity)proximity();if(pref.similar&&$('#consulta-similar'))similar();}catch(e){if(current(gen)&&id===req){host.innerHTML=alertBox(e);beep(false);$('#consulta-status-text').textContent='Não foi possível consultar';}}finally{if(id===req)b.disabled=false;}}
 f.onsubmit=e=>{e.preventDefault();run()};function auto(){clearTimeout(timer);if(pref.auto&&inp.value.replace(/\D/g,'').length>=7){$('#consulta-auto-hint').innerHTML='<i class="bi bi-lightning-charge"></i> Consultando automaticamente…';timer=setTimeout(()=>{if(current(gen)){applyPref();run();}},850);}}function changed(){
   req++;relatedReq++;last=null;nearBusy=false;clearTimeout(timer);
   $('button[type=submit]',f).disabled=false;$('#consulta-clear').hidden=!inp.value;applyPref();
   if($('.lookup-found',host)||$('.loading',host)){
    host.innerHTML=empty('Consulte para ver a grade desta unidade.');pictures.clean();
   }
   $('#consulta-status-text').textContent='Filial '+($('[name=filial]',f).value||'—');
  }
  inp.oninput=()=>{if(inp.dataset.scanned){checker.checked=true;delete inp.dataset.scanned;}changed();auto();};
  checker.onchange=()=>{changed();auto();};
  $('input[name=filial]',f).oninput=changed;
  $('#scan-product').onclick=()=>scanInto(inp);
  $('#consulta-clear').onclick=()=>{inp.value='';changed();host.innerHTML=empty('Informe a marca e o código do produto.');inp.focus();};
 $('#consulta-settings').onclick=()=>{const m=modal('Ajustes da consulta','<div class="settings-group-label">Cor de destaque</div><div class="theme-colors">'+[['lime','HTN','#b7e51f'],['cyan','Azul','#22d3ee'],['violet','Violeta','#a78bfa'],['orange','Laranja','#fb923c']].map(([k,title,c])=>'<button class="accent-choice '+(pref.accent===k?'selected':'')+'" data-col="'+k+'" style="--swatch:'+c+'"><span></span>'+title+'</button>').join('')+'</div><div class="consulta-options">'+[['auto','Pesquisa automática','Consulta ao terminar de digitar'],['proximity','Proximidades automáticas','Carregar outras lojas com saldo'],['remember','Lembrar última filial','Manter a filial das consultas'],['similar','Pré-carregar similares','Buscar alternativas em segundo plano'],['compact','Modo compacto','Espaçamento reduzido'],['economy','Modo econômico','Menos efeitos visuais'],['sound','Sons de retorno','Aviso ao concluir a consulta'],['vibrate','Vibração','Retorno tátil']].filter(([k])=>k!=='remember'||isAdmin()).map(([k,title,desc])=>'<label class="setting-switch"><span><strong>'+title+'</strong><small>'+desc+'</small></span><input type="checkbox" data-pref="'+k+'" '+(pref[k]?'checked':'')+'><i></i></label>').join('')+'</div><button class="btn secondary full" id="consulta-reset">Restaurar configurações</button>');const save=()=>{localStorage.setItem(pk,JSON.stringify(pref));applyPref();};$$('[data-pref]',m).forEach(e=>e.onchange=()=>{pref[e.dataset.pref]=e.checked;save()});$$('[data-col]',m).forEach(e=>e.onclick=()=>{pref.accent=e.dataset.col;save();$$('[data-col]',m).forEach(b=>b.classList.toggle('selected',b===e))});$('#consulta-reset',m).onclick=()=>{localStorage.removeItem(pk);closeModal();go('product');};};
 state.refresh=()=>{if(inp.value.trim())run();};state.cleanup=()=>{clearTimeout(timer);req++;relatedReq++;pictures.dispose();};
 const selection=catalogSelection;catalogSelection=null;
 if(selection&&selection.session===A.session){$('input[name=filial]',f).value=selection.branch;inp.value=selection.marca+' '+selection.produto;checker.checked=false;changed();run();}
}
// Original web application delivered by HTN on /acesso_mobile. No guessed catalogue API.
function catalogWebScore(d){
 if(!d?.id?.startsWith('web-'))return 0;
 const vals=[d.row?.telas_nome,d.row?.telas_descricao].map(key);
 if(vals.some(v=>/financeir|similar|similoo|bipliquida|estoquefilial|proximidade/.test(v)))return 0;
 let score=0;
 for(const v of vals){
  if(/consulta(?:de)?produtos?/.test(v)&&/2025/.test(v))score=Math.max(score,120);
  else if(/consulta(?:de)?produtos?/.test(v)&&/desktop|web/.test(v))score=Math.max(score,100);
  else if(/^(?:tfr|app)?consulta(?:de)?produtos?m?$/.test(v))score=Math.max(score,80);
 }
 try{
  const u=allowedPanel(String(d.row?.telas_link||'')),path=key(u.pathname);
  if(path==='appproduto'||path==='appprodutoproduto'||/consultaprodutos?2025/.test(path))score=Math.max(score,115);
  else if(/consulta(?:de)?produtos?/.test(path)&&!/similar|financeir|estoque|proximidade/.test(path))score=Math.max(score,70);
 }catch{return 0;}
 return score;
}
function findCatalogWeb(grants){return [...grants.values()].map(d=>({d,score:catalogWebScore(d)})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score)[0]?.d||null;}
function originalCatalogWebScreen(){
 const session=A.session,gen=state.generation,desktop=findCatalogWeb(state.grants),title='Consulta Produto 2025';
 const fallback=()=>{
  const product=state.grants.has('product');
  screen(title,'','bi-grid-3x3-gap','<div class="panel">'+empty('A tela original de consulta não foi disponibilizada para esta conta.')+'<button class="btn primary full" id="catalog-reload-access" type="button"><i class="bi bi-arrow-clockwise"></i> Atualizar acesso</button>'+(product?'<button class="btn secondary full" data-route="product" type="button" style="margin-top:8px"><i class="bi bi-upc-scan"></i> Consulta por código</button>':'')+'</div>');
  const reload=async()=>{const b=$('#catalog-reload-access');if(!b||b.disabled)return;b.disabled=true;try{await getGrants();if(A.session===session&&current(gen)&&state.grants.has('catalog'))go('catalog',{fresh:true});}catch(e){if(current(gen))toast(e);}finally{if(b.isConnected)b.disabled=false;}};
  $('#catalog-reload-access').onclick=reload;state.refresh=reload;
 };
 if(!desktop){fallback();return;}
 try{
  const url=authorizedPanelUrl(String(desktop.row.telas_link).trim());
  openExternal(url,title,()=>{const prev=pages.get('catalog');go(state.grants.has('product')?'product':'modules');destroyPage(prev);});
  const back=$('#web-panel-back');if(back&&state.grants.has('product'))back.innerHTML='<i class="bi bi-upc-scan"></i> Consulta por código';
 }catch(e){
  screen(title,'','bi-grid-3x3-gap',alertBox(e)+'<button id="catalog-retry" class="btn primary full" type="button">Tentar novamente</button>');
  $('#catalog-retry').onclick=()=>go('catalog',{fresh:true});
  state.refresh=()=>go('catalog',{fresh:true});
 }
}

// Flatten nested catalogue groups without traversing stock/size collections.
function catalogMasterRows(input,brandHint=''){
 const wrappers=['indicadores_vendas','indicadores_vendas_zero','vendas','produtos_vendidos','produtos_sem_venda','produtos_similares','produto_similar','similares','produtos','produto','products','lista_produtos','listaprodutos','catalogo','registros','resultados','results','listhelper','list_helper','rows','items','itens','records','dados','lista','collection','payload','content','result','data'];
 const inheritedKeys=['marca_cod','marca_descr','categoria_cod','categoria_descr','categoria_nome','linha_cod','linha_descr','tipo_cod','tipo_descr'];
 const aliases={marca_cod:['marcacod','codmarca','marcacodigo','codigo_marca'],marca_descr:['marcadescr','marcanome','marcadescricao','nome_marca'],produto_cod:['produtocod','codproduto','produtocodigo','codigo_produto'],produto_descr:['produtodescr','produtodescricao','descricaoproduto','nome_produto'],modelo_descr:['modelodescr','modelonome','modelodescricao'],categoria_descr:['categoriadescr','categorianome','categoriadescricao'],categoria_cod:['categoriacod','codcategoria'],linha_descr:['linhadescr','linhadescricao','linhanome'],linha_cod:['linhacod','codlinha'],tipo_descr:['tipodescr','tipodescricao'],tipo_cod:['tipocod','codtipo'],modelo_cod:['modelocod','codmodelo'],qtd_estoque:['qtdestoque','quantidadeestoque','estoqueqtde'],qtd_vendas:['qtdvendas','quantidadevendas','qtdevendas'],produto_cor:['produtocor','cordescr'],produto_caminhofoto:['produtocaminhofoto','caminhofoto']};
 const out=[];
 function visit(value,parent,depth){
  if(depth>14)throw Error('A resposta contém grupos aninhados demais.');
  if(value==null||value===''||emptyCollectionMessage(value))return;
  if(typeof value==='string'){
   try{visit(JSON.parse(value),parent,depth+1);return;}catch(e){if(/^\s*[\[{"]/.test(value))throw e;return;}
  }
  if(Array.isArray(value)){for(const item of value)visit(item,parent,depth+1);return;}
  if(typeof value!=='object')return;
  const obj=normalizedKeys(value);
  for(const [field,names] of Object.entries(aliases))if(!I.text(obj[field]))for(const name of names){if(I.text(obj[name])){obj[field]=obj[name];break;}}
  if(obj.error||obj.erro||obj.success===false||obj.ok===false||Number(obj.status)>=400)throw Object.assign(Error('O serviço recusou a consulta.'),{status:Number(obj.status)||undefined});
  const context={...parent};for(const k of inheritedKeys)if(I.text(obj[k]))context[k]=obj[k];
  const nested=wrappers.filter(k=>{const v=obj[k];return !Array.isArray(v)||v.length>0 ? v!==null&&(typeof v==='object'||typeof v==='string'&&/^\s*[\[{"]/.test(v)):false;});
  const exact=I.text(pick(obj,['produto_cod','cod_produto','codigo_produto','produto_codigo']));
  const explicit=I.text(pick(obj,['produto_descr','produto_descricao','produto_nome','desc_produto']));
  const generic=I.text(pick(obj,['codigo','id']))&&I.text(pick(obj,['descricao','nome','modelo_descr','modelo']));
  if(exact||(explicit&&!nested.length)||(generic&&!nested.length)){out.push({...context,...obj,marca_cod:I.text(obj.marca_cod)||context.marca_cod||''});return;}
  if(nested.length){for(const k of nested)visit(obj[k],context,depth+1);}
 }
 visit(input,brandHint?{marca_cod:brandHint}:{},0);
 // An empty legitimate collection is normal; a non-list message is not a product.
 return out;
}
// The legacy line endpoint is independent of a product search, so its options
// must not be rebuilt solely from the products returned for the selected brand.
function productLineOptions(raw,sort=true){
 const byName=new Map(),wrappers=['linhas','linha','listhelper','list_helper','registros','results','result','data','dados','items','itens','rows','lista','payload','content'];
 function visit(value,depth=0){
  if(depth>12||value==null||value===''||emptyCollectionMessage(value))return;
  if(typeof value==='string'){try{visit(JSON.parse(value),depth+1);}catch{}return;}
  if(Array.isArray(value)){value.forEach(v=>visit(v,depth+1));return;}
  if(typeof value!=='object')return;
  const item=normalizedKeys(value);
  if(item.error||item.erro||item.success===false||item.ok===false||Number(item.status)>=400)throw Object.assign(Error('Não foi possível carregar as linhas.'),{status:Number(item.status)||undefined});
  const rawName=pick(item,['linha_descr','linha_descricao','linhadescr','linhadescricao','linha_nome','descricao','nome']);
  const scalar=I.scalar(rawName),exactValue=typeof scalar==='string'?scalar:I.text(rawName),name=exactValue.trim();
  const code=I.text(pick(item,['linha_cod','cod_linha','linhacod','codigo']));
  if(name&&!byName.has(exactValue))byName.set(exactValue,{name,code,value:exactValue});
  for(const k of wrappers)if(item[k]&&typeof item[k]!=='number')visit(item[k],depth+1);
 }
 visit(raw);
 const list=[...byName.values()];return sort?list.sort((a,b)=>a.name.localeCompare(b.name,'pt-BR',{sensitivity:'base',numeric:true})):list;
}
function readFootwear(raw){
 return catalogMasterRows(raw).map(footwearRow).filter(r=>r.produto_cod||r.produto_descr);
}
// Sales indicators are result rows, not product master records. The 29.0
// client renders produto_descr, modelo_descr, marca_descr, qtd_estoque,
// qtd_vendas, etc. even when the product code is absent.
function readSalesIndicators(raw){
 const out=[],seen=new Set(),wrappers=['data','result','results','dados','lista','listhelper','list_helper','rows','records','registros','produtos','items','itens','vendas','indicadores_vendas','indicadores_vendas_zero','indicadores','produtos_vendidos','produtos_sem_venda','retorno','response','payload','content','value','recordset','recordsets','dataset','table','tabela'];
 const aliases={
  marca_cod:['marca_cod','marcacod','cod_marca','codigo_marca'],marca_descr:['marca_descr','marcadescr','marca_descricao','marca_nome','marca'],
  produto_cod:['produto_cod','produtocod','codproduto','cod_produto','codigo_produto','produto_codigo'],produto_descr:['produto_descr','produtodescr','descricao_produto','produto_descricao','produto_nome','desc_produto','descricao'],
  modelo_descr:['modelo_descr','modelodescr','modelo_descricao','modelo_nome','modelo','referencia'],tipo_descr:['tipo_descr','tipodescr','tipo_descricao'],linha_descr:['linha_descr','linhadescr','linha_descricao'],
  qtd_estoque:['qtd_estoque','qtdestoque','estoque_qtde','estoque_qt','quantidade_estoque','saldo_estoque','estoque'],qtd_vendas:['qtd_vendas','qtdvendas','quantidade_vendas','quantidade_vendida','qtde_vendas','vendas'],
  produto_caminhofoto:['produto_caminhofoto','produtocaminhofoto','produto_caminho_foto','caminho_foto'],produto_cor:['produto_cor','produtocor','cor_descr'],
  ultima_entrada:['ultima_entrada','ultimaentrada','data_entrada'],qtd_dias:['qtd_dias','qtddias'],filial_cod:['filial_cod','filialcod','cod_filial']
 };
 let ignored=0,emptySignal=false;
 function visit(value,depth=0){
  if(depth>16)throw Error('A resposta contém grupos aninhados demais.');
  if(value==null||value===''){emptySignal=true;return;}
  if(typeof value==='string'){
   const str=value.trim();if(!str||emptyCollectionMessage(str)||/^(?:sem dados|sem registros|sem produtos|nenhum produto(?: encontrado)?|no data)[.!\s]*$/i.test(str)){emptySignal=true;return;}
   if(/^[\[{""]/.test(str)){let data;try{data=JSON.parse(str);}catch{throw Error('O serviço retornou JSON inválido.');}visit(data,depth+1);return;}
   ignored++;return;
  }
  if(Array.isArray(value)){if(!value.length)emptySignal=true;for(const item of value)visit(item,depth+1);return;}
  if(typeof value!=='object'){ignored++;return;}
  if(seen.has(value))return;seen.add(value);
  const r=normalizedKeys(value);
  if(r.error||r.erro||r.success===false||r.ok===false||Number(r.status)>=400)throw Object.assign(Error('O serviço recusou a consulta.'),{status:Number(r.status)||undefined});
  // Some DataSnap/Delphi responses qualify SQL column names with their table aliases.
  for(const [k,v] of Object.entries(r)){const simple=k.split('.').at(-1);if(simple!==k&&!Object.hasOwnProperty.call(r,simple))r[simple]=v;}
  for(const [k,keys] of Object.entries(aliases))if(I.scalar(r[k])===null||I.text(r[k])==='')for(const alias of keys){if(I.scalar(r[alias])!==null&&I.text(r[alias])!==''){r[k]=r[alias];break;}}
  const hasProduct=!!I.text(r.produto_cod)||!!I.text(r.produto_descr)||!!I.text(r.modelo_descr)&&(!!I.text(r.marca_descr)||I.num(r.qtd_estoque)!==null||I.num(r.qtd_vendas)!==null);
  if(hasProduct){out.push(footwearRow(r));return;}
  const nested=wrappers.filter(k=>r[k]!==undefined&&(r[k]===null||typeof r[k]==='object'||typeof r[k]==='string'));
  if(nested.length){nested.forEach(k=>visit(r[k],depth+1));return;}
  if(emptyCollectionMessage(r.message||r.mensagem||r.msg)){emptySignal=true;return;}
  if(!Object.keys(r).length){emptySignal=true;return;}
  ignored++;
 }
 visit(raw);
 if(!out.length&&ignored)throw Error('A resposta trouxe dados em um formato diferente do esperado.');
 return {rows:out,ignored,empty:!out.length&&emptySignal};
}
function productQueryError(e,heading='Não foi possível consultar'){
 const status=Number(e?.status)||0;
 return alertBox(e,heading)+(status?'<p class="catalog-tip">Código do serviço: '+E(status)+'</p>':'');
}
function catalogPageInfo(raw,requested=null){
 const keys=['pagination','paginacao','meta','metadata','paging','pageinfo','page_info','data','result','payload'];
 const found=[];
 function scan(x,depth=0){if(depth>6||x==null)return;if(typeof x==='string'){try{scan(JSON.parse(x),depth+1)}catch{}return;}if(Array.isArray(x)){if(x.length===1)scan(x[0],depth+1);return;}if(typeof x!=='object')return;const o=normalizedKeys(x);found.push(o);for(const k of keys)if(o[k]&&typeof o[k]!=='number')scan(o[k],depth+1);}
 scan(raw);
 const integer=x=>{if(x===null||x===undefined||String(x).trim()==='')return null;const n=Number(x);return Number.isSafeInteger(n)&&n>=0?n:null;};
 const read=names=>{for(const o of found)for(const k of names){const n=integer(o[k]);if(n!==null)return {n,k};}return null;};
 const cur=read(['page','pagina','current_page','currentpage','pagina_atual','paginaatual','page_number','pagenumber']);
 const totalPages=read(['total_pages','totalpages','total_paginas','totalpaginas','last_page','lastpage','page_count','pagecount','quantidade_paginas']);
 const pageSize=read(['page_size','pagesize','per_page','perpage','tamanho_pagina','tamanhopagina']);
 const total=read(['total_records','totalrecords','total_registros','totalregistros','total_items','totalitems','total_count','totalcount','total']);
 const nextNumber=read(['next_page','nextpage','proxima_pagina','proximapagina']);
 let pages=totalPages?.n||((pageSize?.n&&total?.n)?Math.ceil(total.n/pageSize.n):null)||requested?.pages||null;
 const explicitEnd=found.some(o=>['has_more','hasmore','has_next','hasnext','tem_mais','temmais'].some(k=>[false,0,'false','0'].includes(o[k])));
 const explicitMore=found.some(o=>['has_more','hasmore','has_next','hasnext','tem_mais','temmais'].some(k=>[true,1,'true','1'].includes(o[k])));
 if(!pages&&!explicitMore&&!nextNumber&&!explicitEnd)return null;
 const param=requested?.param||(cur?.k==='pagina'||/^pagina/.test(cur?.k||'')||(!cur&&/pagina/.test(totalPages?.k||''))?'pagina':'page');
 const current=cur?.n??requested?.number??1,zeroBased=requested?.zeroBased??current===0;
 const last=pages?(zeroBased?pages-1:pages):null;
 const next=nextNumber?.n>current?nextNumber.n:current+1;
 return {param,number:current,zeroBased,pages,total:total?.n??requested?.total??null,next:!explicitEnd&&(last!==null?next<=last:explicitMore||nextNumber?.n>current)?next:null};
}
// Consulta 2025: contratos recuperados do bundle original /appproduto.
// Somente nomes de campo e expressões fixas; valores são validados antes de montar filtros.
function catalog2025Path(branch,filters,page,byImage=false){
 const checked=(v,label)=>{v=String(v??'').trim();if(v.length>150||/[\u0000-\u001f\u007f'"\\;<>%_]/.test(v))throw Error(label+' contém caracteres inválidos.');return v;};
 const filtersSql=[];
 const m=checked(filters.marca,'Marca'),p=checked(filters.codigo,'Produto'),model=checked(filters.modelo,'Modelo');
 if(m)filtersSql.push("(pr.marca_cod::text = '"+m+"' OR pr.marca_descr ILIKE '%"+m+"%')");
 if(p)filtersSql.push("(pr.produto_cod::text = '"+p+"' OR pr.produto_descr ILIKE '%"+p+"%')");
 if(model)filtersSql.push("(pr.modelo_cod::text = '"+model+"' OR pr.modelo_descr ILIKE '%"+model+"%')");
 for(const [name,column,label] of [['cores','pr.cores::text','Cores'],['atributos','pr.atributos::text','Atributos'],['produto_gtin','g.gtin::text','GTIN']]){
  const v=checked(filters[name],label);if(v){if(name==='produto_gtin'&&!/^\d{1,14}$/.test(v))throw Error('GTIN deve conter apenas números.');filtersSql.push("("+column+" ILIKE '%"+v+"%')");}
 }
 let barcode=checked(filters.produto_codbarravenda,'Código de barras');
 if(barcode){if(!/^\d{1,32}$/.test(barcode))throw Error('Código de barras deve conter apenas números.');if(barcode.length===9)barcode=barcode.slice(0,7);else if(barcode.length>9)barcode=barcode.slice(0,8);filtersSql.push("(pr.produto_codbarravenda::text ILIKE '"+barcode+"')");}
 const pairs=byImage?[]:[['pagina',C.num(String(page),'Página')]];pairs.push(['filial_cod',C.branch(branch)]);
 if(filtersSql.length)pairs.push(['filtros_url',' AND '+filtersSql.join(' AND ')]);
 return C.q(byImage?'/similoo':'/similoo/filtros',pairs);
}
function catalogScreen(){
 const gen=state.generation,session=A.session,pictures=shoePictures(),productAccess=state.grants.has('product'),root=content;
 screen('Consulta Produto 2025','Pesquise por descrição, código ou similaridade de imagem.','bi-grid-3x3-gap',
 (productAccess?'<button class="btn secondary full catalog-switch" data-route="product" type="button"><i class="bi bi-upc-scan"></i> Consulta por código <i class="bi bi-chevron-right"></i></button>':'')+
 '<button class="btn secondary full catalog-toggle-filters" type="button" id="catalog-toggle-filters" aria-expanded="true" aria-controls="catalog-filter-panel"><i class="bi bi-sliders"></i><span>Ocultar filtros</span><i class="bi bi-chevron-up catalog-toggle-chevron" aria-hidden="true"></i></button>'+
 '<div class="catalog-filter-collapse" id="catalog-filter-panel"><div class="catalog-filter-inner"><form class="panel query-form catalog-query catalog-global" id="catalog-form">'+branchField()+
 '<div class="catalog-search-fields"><label class="field">Marca (código ou nome)<input name="marca" type="search" placeholder="Ex.: Nike" maxlength="100"></label>'+
 '<label class="field">Produto (código ou descrição)<input name="codigo" type="search" placeholder="Ex.: Tênis" maxlength="150"></label>'+
 '<label class="field">Modelo (código ou nome)<input name="modelo" type="search" placeholder="Ex.: Air Max" maxlength="150"></label></div>'+
 '<details class="catalog-advanced"><summary><i class="bi bi-sliders"></i> Mais filtros</summary><div class="catalog-filter-row">'+
 '<label class="field">Código de barras<input name="produto_codbarravenda" inputmode="numeric" maxlength="32"></label><label class="field">GTIN<input name="produto_gtin" inputmode="numeric" maxlength="14"></label>'+
 '<label class="field">Cores<input name="cores" maxlength="100"></label><label class="field">Atributos<input name="atributos" maxlength="150"></label></div></details>'+
 '<div class="form-actions"><button class="btn primary" type="submit"><i class="bi bi-search"></i> Buscar por filtros</button><button class="btn secondary" id="catalog-clear" type="button" aria-label="Limpar filtros"><i class="bi bi-x-circle"></i> Limpar</button></div>'+
 '<button type="button" class="btn secondary full" id="catalog-image"><i class="bi bi-camera"></i> Buscar por imagem</button></form></div></div>'+
 '<div id="catalog-count" class="catalog-count" role="status"></div><div id="result" aria-live="polite"></div>');
 const f=$('#catalog-form',root),host=$('#result',root),count=$('#catalog-count',root),submit=$('button[type=submit]',f),imageBtn=$('#catalog-image',f),filterPanel=$('#catalog-filter-panel',root),filterToggle=$('#catalog-toggle-filters',root);
 let serial=0,disposed=false,busy=false,hasMore=false,query=null,nextPage=0,items=[],keys=new Map(),seenPages=new Set(),imageMode=false,filtersCollapsed=false;
 function setFiltersCollapsed(value){
  filtersCollapsed=Boolean(value);
  if(filtersCollapsed&&filterPanel.contains(document.activeElement))filterToggle.focus({preventScroll:true});
  filterPanel.inert=filtersCollapsed;filterPanel.classList.toggle('is-collapsed',filtersCollapsed);
  if(filtersCollapsed)filterPanel.setAttribute('aria-hidden','true');else filterPanel.removeAttribute('aria-hidden');
  filterToggle.setAttribute('aria-expanded',String(!filtersCollapsed));
  $('span',filterToggle).textContent=filtersCollapsed?'Mostrar filtros':'Ocultar filtros';
  const chevron=$('.catalog-toggle-chevron',filterToggle);chevron.classList.toggle('bi-chevron-down',filtersCollapsed);chevron.classList.toggle('bi-chevron-up',!filtersCollapsed);
 }
 filterToggle.onclick=()=>setFiltersCollapsed(!filtersCollapsed);
 const alive=id=>!disposed&&current(gen)&&A.session===session&&state.grants.has('catalog')&&id===serial;
 const str=I.text;
 const identity=r=>[str(r.marca_cod)||str(r.marca_descr),str(r.produto_cod)||str(r.produto_descr)].join('|');
 function colorList(r){const raw=r.cores;let decoded=raw;try{if(typeof raw==='string')decoded=JSON.parse(raw);}catch{}const colors=Array.isArray(decoded)?decoded.map(v=>str(v?.descricao??v?.cor_descr??v)):[];return [...new Set([str(r.cor_descr),str(r.produto_cor),...colors].filter(Boolean))];}
 function parse(raw){return catalogMasterRows(raw).map(footwearRow).filter(r=>r.produto_cod||r.produto_descr);}
 function append(raw){
  const batch=parse(raw),fingerprint=JSON.stringify(batch.map(identity).sort());
  if(batch.length&&seenPages.has(fingerprint))return {count:batch.length,repeated:true};
  seenPages.add(fingerprint);
  for(const r of batch){
   const id=identity(r),colors=colorList(r),prev=keys.get(id);
   if(prev){prev.catalogColors=[...new Set([...prev.catalogColors,...colors])];for(const k of Object.keys(r))if(!prev[k]&&r[k])prev[k]=r[k];}
   else {r.catalogColors=colors;keys.set(id,r);items.push(r);}
  }
  return {count:batch.length,repeated:false};
 }
 function details(r){
  const attr=(raw)=>{try{const a=typeof raw==='string'?JSON.parse(raw):raw;return Array.isArray(a)?a:[];}catch{return [];}};
  const date=v=>{const match=String(v??'').match(/^(\d{4})-(\d{2})-(\d{2})/);return match&&match[1]!=='1899'?match[3]+'/'+match[2]+'/'+match[1]:'';};
  const rows=[['Descrição',r.produto_descr],['Marca',r.marca_descr],['Código',r.marca_cod+' - '+r.produto_cod],['Código de barras',r.produto_codbarravenda],['Cor',r.catalogColors.join(', ')],['Linha',r.linha_descr],['Gênero',r.tipo_descr],['Modelo',r.modelo_descr],['Numeração',[r.produto_numerode,r.produto_numeroate].filter(v=>str(v)).join(' até ')],['Entrada inicial',date(r.produto_dtprimeiraentrada)],['Última entrada',date(r.produto_dtultentrada)],['NCM',r.produto_clasfisc],['Categorias',[r.cat_1,r.cat_2,r.cat_3,r.cat_4,r.cat_5,r.cat_6].map(str).filter(Boolean).join(' · ')],...attr(r.atributos).map(a=>[str(a.atributo),str(a.valor)])];
  const price=I.num(r.preco);
  if(price!==null&&price>0)rows.push(['Preço',I.brl(price)]);
  return '<div class="catalog-details">'+rows.filter(([a,b])=>str(a)&&str(b)).map(([a,b])=>'<div><small>'+E(a)+'</small><strong>'+E(b)+'</strong></div>').join('')+'</div>';
 }
 function card(r,i){
  const price=I.num(r.preco),codes=/^\d+$/.test(r.marca_cod)&&/^\d+$/.test(r.produto_cod);
  const description=r.produto_descr||r.modelo_descr||'Produto '+r.produto_cod;
  return '<article class="panel catalog-card catalog-reveal-card"><div class="catalog-summary"><div class="catalog-card-core"><button class="shoe-thumb catalog-thumb" type="button" data-photo="'+i+'" disabled aria-label="Foto do produto"><i class="bi bi-image"></i></button><div class="catalog-meta"><span class="catalog-brand">'+E(r.marca_descr||r.marca_cod||'Produto')+'</span><h3 title="'+E(description)+'">'+E(description)+'</h3><small>'+E(r.marca_cod+' - '+r.produto_cod)+'</small>'+
  (r.modelo_descr?'<small>Modelo: '+E(r.modelo_descr)+'</small>':'')+(r.linha_descr?'<span class="catalog-category-tag">'+E(r.linha_descr)+'</span>':'')+
  (r.catalogColors.length?'<small class="catalog-color-summary">Cor: '+E(r.catalogColors.join(', '))+'</small>':'')+(price!==null&&price>0?'<div class="catalog-price"><strong>'+E(I.brl(price))+'</strong></div>':'')+'</div></div>'+
  '<div class="catalog-card-footer"><button class="btn secondary small" type="button" data-catalog-details="'+i+'" aria-expanded="false" aria-controls="catalog-reveal-'+i+'"><i class="bi bi-chevron-down"></i> Detalhes</button>'+(productAccess&&codes?'<button class="btn secondary small" type="button" data-catalog-open="'+i+'">Consultar estoque <i class="bi bi-chevron-right"></i></button>':'')+'</div></div>'+
  '<section class="catalog-reveal" id="catalog-reveal-'+i+'" aria-label="Detalhes do produto" aria-hidden="true" inert><header class="catalog-reveal-header"><strong>Detalhes do produto</strong><button class="catalog-reveal-close" type="button" aria-label="Recolher detalhes"><i class="bi bi-x-lg"></i></button></header><div class="catalog-reveal-scroll" tabindex="0"></div></section></article>';
 }
 function bind(){
  pictures.mount(host,items,query?.branch||'');
  $$('[data-catalog-details]',host).forEach(b=>{
   const card=b.closest('.catalog-reveal-card'),summary=$('.catalog-summary',card),core=$('.catalog-card-core',card),panel=$('.catalog-reveal',card),body=$('.catalog-reveal-scroll',card),close=$('.catalog-reveal-close',card);
   const open=()=>{
    if(card.classList.contains('is-revealed'))return;
    const r=items[Number(b.dataset.catalogDetails)];if(!r)return;
    body.innerHTML=details(r);body.scrollTop=0;
    panel.inert=false;panel.removeAttribute('aria-hidden');card.classList.add('is-revealed');b.setAttribute('aria-expanded','true');
    close.focus({preventScroll:true});summary.inert=true;
   };
   const hide=()=>{
    if(!card.classList.contains('is-revealed'))return;
    summary.inert=false;b.setAttribute('aria-expanded','false');b.focus({preventScroll:true});
    card.classList.remove('is-revealed');panel.inert=true;panel.setAttribute('aria-hidden','true');
   };
   b.onclick=open;close.onclick=hide;
   core.addEventListener('click',e=>{if(!e.target.closest('button'))open();});
   panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();hide();}});
  });
  $$('[data-catalog-open]',host).forEach(b=>b.onclick=()=>{const r=items[Number(b.dataset.catalogOpen)];if(!r||!state.grants.has('product'))return;catalogSelection={session,branch:query.branch,marca:r.marca_cod,produto:r.produto_cod};go('product',{fresh:true});});
 }
 function render(){
  if(!alive(serial))return;
  count.innerHTML='<span>'+E(items.length)+' produto(s) encontrado(s)</span><small>'+E((imageMode?'Similaridade por imagem':'Pesquisa por filtros')+' · Filial '+query.branch)+'</small>';
  host.innerHTML=items.length?'<div class="catalog-grid">'+items.map(card).join('')+'</div>':empty('Nenhum produto encontrado.');
  if(hasMore)host.insertAdjacentHTML('beforeend','<button type="button" class="btn secondary full catalog-more" id="catalog-more"><i class="bi bi-chevron-down"></i> Carregar mais produtos</button>');
  bind();const more=$('#catalog-more',host);if(more)more.onclick=()=>request(true);
 }
 function readQuery(){if(!f.reportValidity())throw Error('Confira os filtros.');const data=Object.fromEntries(new FormData(f));return {branch:selectedBranch(data.filial),filters:data};}
 async function request(more=false,photo=null){
  if(busy||disposed)return;
  let next;try{next=more?query:readQuery();catalog2025Path(next.branch,next.filters,more?nextPage:0,!!photo);}catch(e){if(alive(serial)){if(!more)setFiltersCollapsed(false);host.innerHTML=alertBox(e);count.textContent='';}return;}
  const id=++serial;busy=true;submit.disabled=true;imageBtn.disabled=true;
  if(!more){setFiltersCollapsed(true);query=next;nextPage=0;items=[];keys.clear();seenPages.clear();imageMode=!!photo;hasMore=false;count.textContent='';host.innerHTML=loading(photo?'Buscando produtos similares…':'Pesquisando produtos…','cards');pictures.clean();}
  else {const b=$('#catalog-more',host);if(b){b.disabled=true;b.textContent='Carregando…';}}
  try{
   const path=catalog2025Path(query.branch,query.filters,nextPage,imageMode);
   const data=imageMode?await apiPost(path,{foto_base64:photo},{timeout:60000}):await apiGet(path,{timeout:45000});
   if(!alive(id))return;
   const result=append(data),info=catalogPageInfo(data,{number:nextPage,zeroBased:true,param:'pagina'});
   hasMore=!imageMode&&result.count>0&&!result.repeated&&(info?info.next!==null:true);
   nextPage=info?.next??nextPage+1;render();
   if(result.repeated)count.innerHTML+='<small>O serviço repetiu a página; carregamento encerrado.</small>';
  }catch(e){if(alive(id)){if(more&&items.length){hasMore=true;render();count.innerHTML+='<small>Não foi possível carregar mais produtos. Tente novamente.</small>';}else {setFiltersCollapsed(false);host.innerHTML=productQueryError(e);}}}
  finally{if(id===serial){busy=false;submit.disabled=false;imageBtn.disabled=false;}}
 }
 f.onsubmit=e=>{e.preventDefault();request();};
 $('#catalog-clear',f).onclick=()=>{serial++;busy=false;submit.disabled=false;imageBtn.disabled=false;f.reset();items=[];keys.clear();query=null;count.textContent='';host.innerHTML=empty('Use os filtros ou selecione uma imagem para pesquisar.');pictures.clean();};
 imageBtn.onclick=()=>cameraCapture('Buscar por imagem',foto=>{if(alive(serial))request(false,foto);});
 state.refresh=()=>{if(query&&!imageMode)request();};
 state.cleanup=()=>{disposed=true;serial++;pictures.dispose();};
 host.innerHTML=empty('Use os filtros ou selecione uma imagem para pesquisar.');
}

function productGrade(list,r){const brand=pick(r,['marca_cod']),prod=pick(r,['produto_cod']);let relevant=list.filter(x=>(!brand||String(x.marca_cod)===String(brand))&&(!prod||String(x.produto_cod)===String(prod)));const m=modal('Grade e estoque','<div id="grade-list"></div>');records($('#grade-list',m),relevant,{profile:'grade',titleKeys:['filial_fantasia','filial_cod','produto_descr'],fields:['filial_cod','filial_fantasia','estoque_num','estoque_qtde','qtd_estoque','estoque']});}
async function productPhoto(r){const path=pick(r,['produto_caminhofoto','produto_caminho_foto','caminho_foto']);if(!path){toast('Foto indisponível.');return}const session=A.session,box=photoModal('Foto do produto','<div class="photo-preview" id="product-preview-legacy">'+loading('Carregando foto…','image')+'</div>'),m=$('#product-preview-legacy',box);const alive=()=>A.session===session&&m.isConnected&&!$('#modal').hidden;try{const data=await apiGet(C.q('/produto_foto',[['produto_caminhofoto',path]]));if(!alive())return;const o=unwrap(data);const src=typeof data==='string'?data:pick(o,['foto_base64','base64','imagem','foto','produto_foto']);if(!src||!/^([A-Za-z0-9+/=\r\n]+|data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=\r\n]+)$/.test(src))throw Error('Foto indisponível.');m.innerHTML='<img style="width:100%;object-fit:contain;background:#fff;border-radius:12px" alt="Foto do produto" src="'+E(src.startsWith('data:')?src:'data:image/jpeg;base64,'+src)+'">';}catch(e){if(alive())m.innerHTML=alertBox(e)}}
function similarScreen(){
 const session=A.session,gen=state.generation,pictures=shoePictures();
 screen('Produtos similares','Consulte um produto de referência ou informe os filtros.','bi-boxes',form(branchField()+
 '<label class="field wide">Marca e código do produto<div class="branch-control"><input id="similar-ref" type="search" inputmode="numeric" placeholder="Ex.: 4986 0123" autocomplete="off"><button class="icon-btn" id="similar-scan" type="button" aria-label="Ler código de barras"><i class="bi bi-upc-scan"></i></button></div></label>'+
 '<div class="wide"><button id="similar-reference" type="button" class="btn secondary full"><i class="bi bi-search"></i> Buscar produto de referência</button><div id="similar-ref-status" role="status"></div></div>'+
 field('numero','Numeração',{required:false,placeholder:'Ex.: 38'})+field('linha','Código da linha',{required:false})+field('modelo','Código do modelo',{required:false})+field('tipo','Código do tipo',{required:false})+field('cor','Cor',{required:false,wide:true}),'Consultar similares'));
 const f=$('.query-form',content),ref=$('#similar-ref',f),refStatus=$('#similar-ref-status',f),refButton=$('#similar-reference',f);
 let disposed=false,reference=null,seq=0;
 const alive=()=>!disposed&&A.session===session&&current(gen)&&f.isConnected;
 $('#similar-scan',f).onclick=()=>scanInto(ref);
 async function referenceLookup(){
  if(refButton.disabled)return;
  const value=ref.value.trim(),id=++seq;
  if(!value){refStatus.innerHTML=empty('Informe a marca e o código do produto.');return;}
  let code;
  try{const parts=value.split(/[^0-9]+/).filter(Boolean);code=parts.length===2?{marca:C.num(parts[0],'Marca'),produto:C.num(parts[1],'Produto')}:C.parseBarcode(value);if(!code.marca||!code.produto)throw Error('Informe marca e produto.');}
  catch(e){refStatus.innerHTML=alertBox(e);return;}
  refButton.disabled=true;refStatus.innerHTML=loading('Buscando referência…');
  try{
   const branch=selectedBranch(f.elements.filial.value,false),data=await apiGet(C.product(branch,code.marca,code.produto),{timeout:30000});
   if(!alive()||seq!==id)return;
   const r=readFootwear(data)[0];if(!r)throw Error('Produto de referência não encontrado.');
   reference={...code,branch};
   for(const [k,keys] of Object.entries({linha:['linha_cod','produto_linha_cod'],modelo:['modelo_cod','produto_modelo_cod'],tipo:['tipo_cod','produto_tipo_cod'],cor:['produto_cor','cor_descr']})){f.elements[k].value=I.text(pick(r,keys));}
   refStatus.innerHTML='<p class="note">'+E([r.marca_descr,r.produto_descr||r.modelo_descr].filter(Boolean).join(' · ')||value)+'</p>';
  }catch(e){if(alive()&&seq===id)refStatus.innerHTML=productQueryError(e,'Não foi possível carregar a referência');}
  finally{if(alive()&&seq===id)refButton.disabled=false;}
 }
 refButton.onclick=referenceLookup;
 ref.oninput=()=>{reference=null;seq++;refButton.disabled=false;refStatus.textContent='';};
 routeForm(async(p,host,valid)=>{
  pictures.clean();
  if(![p.numero,p.linha,p.modelo,p.tipo,p.cor].some(x=>String(x||'').trim())){host.innerHTML=empty('Informe pelo menos um filtro ou busque um produto de referência.');return;}
  let data;try{data=await apiGet(C.similar(p.filial,p),{timeout:45000});}catch(e){if(alive()&&valid())host.innerHTML=productQueryError(e,'Não foi possível consultar produtos similares');return;}
  if(!alive()||!valid())return;
  const same=(a,b)=>String(a||'').replace(/^0+(?=\d)/,'')===String(b||'').replace(/^0+(?=\d)/,'');
  const unique=new Map();
  for(const r of readFootwear(data)){
   if(reference&&reference.branch===p.filial&&same(r.marca_cod,reference.marca)&&same(r.produto_cod,reference.produto))continue;
   const k=r.produto_cod?String(r.marca_cod)+'|'+String(r.produto_cod):String(r.produto_descr);
   if(!unique.has(k))unique.set(k,r);
  }
  const list=[...unique.values()];
  records(host,list,{profile:'similar',card:footwearCard,empty:'Nenhum produto similar encontrado.',afterRender:node=>{node.classList.add('shoe-grid');pictures.mount(node,list,p.filial);}});
 });
 state.cleanup=()=>{disposed=true;seq++;pictures.dispose();};
}
function similooScreen(){screen('Similoo','Localize produtos relacionados usando uma foto.','bi-camera','<div class="panel"><div class="fields">'+branchField()+'</div><div class="form-actions"><button class="btn primary" id="sim-photo"><i class="bi bi-camera"></i> Selecionar foto</button></div></div><div id="result"></div>');$('#sim-photo').onclick=()=>cameraCapture('Buscar por imagem',async foto=>{const host=$('#result'),gen=state.generation;host.innerHTML=loading();try{const f=selectedBranch($('[name=filial]').value);const data=await apiPost(C.similoo(f),{foto_base64:foto});if(current(gen))records(host,rows(data),{profile:'similar',titleKeys:['produto_descr','descricao'],actions:[{id:'foto',title:'Foto',click:productPhoto}]})}catch(e){if(current(gen))host.innerHTML=alertBox(e)}});}
function salesScreen(){showQuery('Vendas x Metas','Indicadores por filial ou regional.','bi-bar-chart-line',branchField()+(isAdmin()?field('regional','Regional',{value:'99',options:[{value:'99',label:'Filial selecionada ou geral'},{value:'1',label:'Regional 1'},{value:'2',label:'Regional 2'},{value:'3',label:'Regional 3'}]}):'<input type="hidden" name="regional" value="99">'),p=>C.flash(p.regional==='99'?p.filial:99,p.regional),{records:{profile:'sales',titleKeys:['filial_fantasia','filial','descricao'],fields:['filial_cod','meta','vendas','percentual','valor_venda','valor_meta']}});}
function footwearRow(raw){
 const r=normalizedKeys(raw);
 const label=(...fields)=>{for(const k of fields){const v=I.text(r[k]);if(v)return v;}return '';};
 const number=(...fields)=>{for(const k of fields){const v=I.num(r[k]);if(v!=null)return v;}return null;};
 return {...r,
  marca_descr:label('marca_descr','marca_descricao','marca_nome','nome_marca','produto_marca','marca'),
  modelo_descr:label('modelo_descr','modelo_descricao','modelo_nome','produto_modelo','modelo','referencia'),
  produto_descr:label('produto_descr','produto_descricao','descricao','produto_nome','nome','desc_produto'),
  produto_cod:label('produto_cod','cod_produto','codigo_produto','produto_codigo','codigo'),
  marca_cod:label('marca_cod','cod_marca','codigo_marca'),
  qtd_estoque:number('qtd_estoque','estoque_qtde','estoque_qt','saldo_estoque','estoque_quantidade','quantidade_estoque','qtd_disponivel','estoque'),
  qtd_vendas:number('qtd_vendas','quantidade_vendida','quantidade_vendas','qtde_vendas','vendas_qtde','qtd_vendida','vendas')
 };
}
function footwearCard(row,index,options){
 const r=row,code=r.produto_cod||'—',brand=r.marca_descr||'Marca não informada';
 const model=r.modelo_descr||r.produto_descr||'Não informado';
 const desc=r.produto_descr&&r.produto_descr!==model?r.produto_descr:'';
 const days=I.num(r.qtd_dias);
 const alt=[r.marca_descr,r.modelo_descr,r.produto_descr].filter(Boolean).join(' · ');
 const fields=[
  ['Linha',I.text(r.linha_descr)],['Tipo',I.text(r.tipo_descr)],['Cor',I.text(r.produto_cor||r.cor_descr)],
  ['Código de barras',I.text(r.produto_codbarravenda||r.codigo_barras)],['Filial',I.text(r.filial_cod||r.filial)],
  ['Última entrada',I.dateBr(r.ultima_entrada||r.data_entrada)],['Dias desde a entrada',days===null?'':I.pt(days,0)],
  ['Preço de venda',I.brl(I.num(pick(r,['preco_venda','listaitem_prvenda','valor_venda','valor_de'])))],
  ['Preço promocional',I.brl(I.num(pick(r,['preco_promocional','listaitem_prpromocao','vr_vista'])))]
 ].filter(([,v])=>v&&v!=='—');
 const info=fields.length?'<details class="shoe-extras"><summary>Mais informações <i class="bi bi-chevron-down"></i></summary><dl>'+fields.map(([k,v])=>'<div><dt>'+E(k)+'</dt><dd>'+E(v)+'</dd></div>').join('')+'</dl></details>':'';
 return '<article class="shoe-card '+E(options.profile)+'">'+
  '<div class="shoe-head"><button class="shoe-thumb" type="button" aria-label="'+E(alt||'Foto do produto')+'" disabled data-photo="'+index+'"><i class="bi bi-image"></i></button>'+
  '<div class="shoe-info"><strong class="shoe-brand">'+E(brand)+'</strong><span class="shoe-model"><small>Modelo</small> '+E(model)+'</span>'+
  (desc?'<span class="shoe-detail">'+E(desc)+'</span>':'')+
  '<div class="shoe-codes"><span>Cód. do produto <b>'+E(code)+'</b></span>'+(r.marca_cod?'<span>Marca <b>'+E(r.marca_cod)+'</b></span>':'')+'</div></div></div>'+
  '<div class="shoe-figures"><div><i class="bi bi-box-seam"></i><span>Estoque</span><strong>'+E(I.pt(r.qtd_estoque,0))+'</strong></div>'+
  '<div><i class="bi bi-bag-check"></i><span>Vendas</span><strong>'+E(I.pt(r.qtd_vendas,0))+'</strong></div></div>'+info+'</article>';
}
// A line list is helpful, but must never block a read-only sales consultation.
let salesLineCache=null;
const legacyIndicatorHeaders=Object.freeze({Accept:'application/json','Content-Type':'application/json'});
function salesProducts(zero){
 const gen=state.generation,session=A.session,pictures=shoePictures();
 const title=zero?'Vendas Zero':'Mais Vendidos';
 // Resolve both the list of lines and the indicator against the same legacy
 // service group. Other screens (including Mais Vendidos) keep their existing route.
 const legacyInfo=()=>zero?A.getLegacyIndicatorServiceInfo():null;
 const indicatorOptions={headers:legacyIndicatorHeaders,...(zero?{legacyIndicator:true}:{})};
 const lineField='<div class="field wide sales-line"><label for="shoes-line">Linha</label><div id="shoes-choice"><input id="shoes-line" name="linha" autocomplete="off" placeholder="Digite a linha" maxlength="100"></div><div id="shoes-line-alert" role="status"></div><div class="sales-line-actions"><button id="shoes-toggle" type="button" class="btn secondary small" hidden></button><button id="shoes-retry" type="button" class="btn secondary small"><i class="bi bi-arrow-clockwise"></i> Atualizar linhas</button></div></div>';
 const cluster=zero||!isAdmin()?'':field('cluster','Cluster (opcional)',{required:false,wide:true,options:[{value:'',label:'Somente a filial'},'KIDS+MULTIMARCA','ESPORTE','MULTIMARCA']});
 screen(title,'Selecione a linha e o período de entrada.','bi-bar-chart',form(branchField()+lineField+field('periodo','Período de entrada',{value:'90',wide:true,options:[{value:'90',label:'Últimos 90 dias'},{value:'60',label:'Últimos 60 dias'},{value:'30',label:'Últimos 30 dias'},{value:'month',label:'Mês atual'},{value:'previous',label:'Mês anterior'},{value:'custom',label:'Personalizado'}]})+dates(minusDays(90),today())+field('data_geracao','Data da base de indicadores',{type:'date',value:today(),wide:true})+cluster,'Pesquisar'));
 const f=$('.query-form',content),root=content,host=$('#result',root),picker=$('#shoes-choice',f),hint=$('#shoes-line-alert',f),submit=$('[type="submit"]',f),retry=$('#shoes-retry',f),toggle=$('#shoes-toggle',f);
 f.classList.add('shoe-filters');f.noValidate=true;
 const period=f.elements.periodo,di=f.elements.data_i,df=f.elements.data_f,base=f.elements.data_geracao;base.max=today();
 const selectPeriod=()=>{
  if(period.value==='custom')return;
  if(period.value==='month'){di.value=month();df.value=today();}
  else if(period.value==='previous'){const last=new Date(month()+'T12:00:00Z');last.setUTCDate(0);df.value=last.toISOString().slice(0,10);di.value=df.value.slice(0,7)+'-01';}
  else{di.value=minusDays(Number(period.value));df.value=today();}
 };
 period.onchange=selectPeriod;di.onchange=df.onchange=()=>{period.value='custom';};
 const alive=()=>!disposed&&current(gen)&&A.session===session&&f.isConnected;
 const livePage=()=>!disposed&&A.session===session;
 let seq=0,request=0,disposed=false,queryBusy=false,loadingLines=false,manual=false,names=[];
 const input=()=>$('#shoes-line',picker);
 const lineValue=()=>String(input()?.value||'');
 function renderLine(value,asManual){
  manual=asManual||!names.length;
  if(manual)picker.innerHTML='<input id="shoes-line" name="linha" autocomplete="off" placeholder="Digite a descrição da linha" maxlength="100" value="'+E(value)+'">';
  else{
   const selected=names.includes(value)?value:names.find(n=>key(n)===key(value))||(!value?names[0]:'');
   picker.innerHTML='<select id="shoes-line" name="linha"><option value="">Selecione a linha</option>'+opts(names.map(v=>({value:v,label:v.trim()})),selected)+'</select>';
   input().value=selected;
  }
  toggle.hidden=!names.length;
  toggle.textContent=manual?'Selecionar da lista':'Digitar linha';
 }
 toggle.onclick=()=>{renderLine(lineValue(),!manual);if(manual)input().focus();};
 function applyLines(list){
  const prev=lineValue();
  names=list;
  // Never discard a manually typed line as a background response arrives.
  const editing=input()?.tagName==='INPUT'&&document.activeElement===input();
  if(editing){manual=true;toggle.hidden=!names.length;toggle.textContent='Selecionar da lista';}
  else renderLine(prev,!!prev&&!names.some(n=>key(n)===key(prev)));
  hint.textContent='';
 }
 async function load(force=false){
  if(!livePage()||loadingLines)return;
  const lineService=legacyInfo()?.primary||A.apiBase;
  if(!force&&salesLineCache?.session===session&&salesLineCache.base===lineService&&Date.now()-salesLineCache.time<10*60000&&salesLineCache.names.length){
   applyLines(salesLineCache.names);return;
  }
  const id=++seq;loadingLines=true;retry.disabled=true;
  hint.textContent='Buscando linhas… Você pode pesquisar digitando a linha.';
  try{
   // The response belongs to this component, including while another screen is open.
   // It updates only its own controls and is ignored after logout or disposal.
   const raw=(await A.get(C.productLines(),{timeout:15000,...indicatorOptions})).data;
   if(!livePage()||seq!==id)return;
   const list=productLineOptions(raw,false).map(x=>x.value);
   if(!list.length)throw Error('Nenhuma linha cadastrada.');
   salesLineCache={session,base:lineService,time:Date.now(),names:list};
   applyLines(list);
  }catch(e){
   if(!livePage()||seq!==id)return;
   hint.textContent=names.length?'Não foi possível atualizar as linhas. A lista anterior continua disponível.':'Lista indisponível. Digite a descrição exata da linha para pesquisar.';
   if(!names.length)renderLine(lineValue(),true);
  }finally{if(livePage()&&seq===id){loadingLines=false;retry.disabled=false;}}
 }
 retry.onclick=()=>load(true);
 async function run(){
  if(!alive()||queryBusy)return;
  const line=lineValue();
  if(!line.trim()){host.innerHTML=alertBox('Selecione ou digite a linha.','Informe a linha');input()?.focus();return;}
  let p,path;
  try{
   if(!di.value||!df.value||!base.value)throw Error('Informe as datas inicial, final e da base.');
   if(base.value>today())throw Error('A data da base não pode ser futura.');
   p=fd(f);p.linha=line;
   path=C.indicators(p.filial,p.data_i,p.data_f,p.linha,zero,isAdmin()?p.cluster:'',p.data_geracao);
  }catch(e){host.innerHTML=productQueryError(e,'Confira os filtros');return;}
  const id=++request;queryBusy=true;submit.disabled=true;
  submit.innerHTML='<i class="bi bi-hourglass-split"></i> Pesquisando…';
  host.innerHTML=loading('Pesquisando produtos…','cards');pictures.clean();
  let attempts=[],requestedBase=p.data_geracao;
  // Only use a service explicitly supplied by the current authenticated login.
  const legacy=legacyInfo();
  const primaryBase=legacy?.primary||A.apiBase;
  const backup=legacy?.failover||'';
  const distinctBackup=!!backup&&backup.replace(/\/+$/,'')!==primaryBase.replace(/\/+$/,'');
  // Only report the request address, never authorization, cookies, JWT or headers
  // other than the non-sensitive Date response header.
  const safeBase=url=>{try{const u=new URL(url);return u.origin+u.pathname;}catch{return 'não informado';}};
  const safeRequest=url=>{try{const u=new URL(url);return u.origin+u.pathname+u.search;}catch{return 'não informado';}};
  function evidence(response,base,mode){
   return {base,mode,status:response.status,count:null,url:safeRequest(response.url),date:response.headers?.get?.('Date')||''};
  }
  const queryLabel=zero?'HTN_API':'';
  function zeroReport(){
   return ['Vendas Zero — diagnóstico 34.3','Filial: '+p.filial,'Linha: '+p.linha,'Entrada: '+p.data_i+' a '+p.data_f,'Base: '+requestedBase,'Ambiente: '+(legacy?.environment||'não informado'),'Origem da configuração: '+(legacy?.source||'não informado'),'Servidor principal: '+safeBase(primaryBase),'Servidor alternativo: '+(distinctBackup?safeBase(backup):'não disponibilizado pelo login'),'Consulta: '+decodeURI(path),...attempts.flatMap(x=>[x.mode+' | '+x.base+' | HTTP '+x.status+' | '+(x.count==null?'sem lista reconhecida':x.count+' registro(s)'),...(x.url?['URL enviada: '+x.url]:[]),...(x.date?['Data HTTP: '+x.date]:[])])].join('\n');
  }
  function addDiagnostic(){
   if(!zero||$('#zero-copy-diagnostics',host))return;
   host.insertAdjacentHTML('beforeend','<button id="zero-copy-diagnostics" type="button" class="btn secondary full"><i class="bi bi-copy"></i> Copiar diagnóstico</button>');
   $('#zero-copy-diagnostics',host).onclick=async()=>{const report=zeroReport();try{await navigator.clipboard.writeText(report);toast('Diagnóstico copiado.');}catch{if(!$('#zero-diagnostics-text',host))host.insertAdjacentHTML('beforeend','<textarea id="zero-diagnostics-text" readonly rows="10" class="api-response-box">'+E(report)+'</textarea>');$('#zero-diagnostics-text',host).select();}};
  }
  function details(){
   const summary=attempts.map(x=>'Base '+C.br(x.base)+(zero&&x.mode?' ('+x.mode+')':'')+' · HTTP '+x.status+' · '+(x.count==null?'formato não reconhecido':x.count+' registro(s)')).join(' | ');
   return '<p class="catalog-tip">'+E('Filial '+p.filial+' · '+p.linha.trim()+' · '+C.br(p.data_i)+' a '+C.br(p.data_f))+'</p>'+(summary?'<p class="catalog-tip">'+E(summary)+'</p>':'');
  }
  try{
   let response=await pageResponse(A.get(path,{timeout:45000,...indicatorOptions}));
   if(!alive()||id!==request)return;
   let actualBase=requestedBase;const primary=evidence(response,actualBase,queryLabel);attempts.push(primary);
   function validateZero(result){
    if(!zero)return result;
    const expected=AR.code(p.filial);
    if(result.rows.some(r=>{
     const branch=AR.code(r.filial_cod||r.filial);
     return (branch&&expected&&branch!==expected)||(r.qtd_vendas!==null&&r.qtd_vendas!==undefined&&r.qtd_vendas!==0);
    }))throw Error('O serviço retornou registros incompatíveis com a filial ou com vendas zero.');
    return result;
   }
   let parsed=validateZero(readSalesIndicators(response.data));primary.count=parsed.rows.length;
   // The decoded query is identical to 29.0. A valid empty response can
   // indicate that the currently selected service has a different snapshot.
   // Only the authenticated token's explicitly configured failover is eligible.
   let compatibleMode='';
   if(zero&&!parsed.rows.length&&distinctBackup){
    const backupUrl=A.buildUrl(path,backup);
    // A.get may already have used failover following a network/5xx failure.
    if(response.url!==backupUrl){
     host.innerHTML=loading('Verificando o servidor alternativo autorizado…','cards');
     try{
      const alternate=await pageResponse(A.get(path,{service:'HTN_API_FAILOVER',timeout:45000,...indicatorOptions}));
      if(!alive()||id!==request)return;
      const entry=evidence(alternate,requestedBase,'HTN_API_FAILOVER');attempts.push(entry);
      const result=validateZero(readSalesIndicators(alternate.data));
      entry.count=result.rows.length;
      if(result.rows.length){parsed=result;compatibleMode='Servidor alternativo';}
     }catch(e){
      if(!alive()||id!==request)return;
      if(!attempts.some(x=>x.mode==='HTN_API_FAILOVER'))attempts.push({base:requestedBase,mode:'HTN_API_FAILOVER',status:Number(e?.status)||'indisponível',count:null});
      host.innerHTML=productQueryError(e,'Não foi possível consultar o servidor alternativo')+details();addDiagnostic();return;
     }
    }else primary.mode='HTN_API_FAILOVER (contingência)';
   }
   // In the early hours the server may not yet have generated today's snapshot.
   // Query only the immediately previous snapshot, with identical authorized
   // branch, category and entry period, and label that date in the results.
   if(!zero&&!parsed.rows.length&&requestedBase===today()){
    const previous=minusDays(1);
    host.innerHTML=loading('Sem registros na base de hoje. Verificando a base anterior…','cards');
    const priorPath=C.indicators(p.filial,p.data_i,p.data_f,p.linha,zero,isAdmin()?p.cluster:'',previous);
    try{
     const prior=await pageResponse(A.get(priorPath,{timeout:45000,headers:legacyIndicatorHeaders}));
     if(!alive()||id!==request)return;
     const older={base:previous,mode:zero?'Original 29.0':'',status:prior.status,count:null};attempts.push(older);
     const old=readSalesIndicators(prior.data);older.count=old.rows.length;
     if(old.rows.length){parsed=old;actualBase=previous;}
    }catch(e){
     if(!alive()||id!==request)return;
     // Preserve the original valid empty response and disclose the fallback problem.
     host.innerHTML=empty('A base solicitada não retornou produtos.')+details()+productQueryError(e,'Não foi possível verificar a base anterior.');
     return;
    }
   }
   const list=parsed.rows;
   if(!list.length){
    host.innerHTML=empty('Nenhum produto foi retornado para os filtros selecionados.')+details();
    if(zero){
     if(!distinctBackup)host.insertAdjacentHTML('beforeend','<p class="catalog-tip">O login não disponibilizou um servidor alternativo diferente do principal.</p>');
     addDiagnostic();
    }
    return;
   }
   records(host,list,{profile:zero?'zero-product':'top-product',card:footwearCard,empty:'Nenhum produto encontrado.',
    afterRender:node=>{node.classList.add('shoe-grid');pictures.mount(node,list,p.cluster?'':p.filial);}});
   const label=(actualBase!==requestedBase?'Base anterior disponível — '+C.br(actualBase):'Base de indicadores: '+C.br(actualBase))+(zero&&compatibleMode?' · '+compatibleMode:'');
   host.insertAdjacentHTML('afterbegin','<div class="sales-snapshot"><i class="bi bi-calendar-check"></i> '+E(label)+'</div>');
  }catch(e){if(alive()&&id===request){host.innerHTML=productQueryError(e,'Não foi possível consultar '+title)+details();addDiagnostic();}}
  finally{
   if(livePage()&&id===request){queryBusy=false;submit.disabled=false;submit.innerHTML='<i class="bi bi-search"></i> Pesquisar';}
  }
 }
 f.onsubmit=e=>{e.preventDefault();run();};
 state.refresh=()=>{if(lineValue().trim())run();else load(true);};
 state.cleanup=()=>{disposed=true;seq++;request++;pictures.dispose();};
 // Ensure both date fields are ready even on Android WebViews lacking Swedish locale data.
 selectPeriod();load();
}

function topScreen(){
 screen('Top Vendedores','Ranking e desempenho das metas.','bi-trophy',form(branchField()+field('grupo','Ranking',{value:'vendedor',options:[{value:'vendedor',label:'Vendedores'},{value:'filial',label:'Filiais'},{value:'regiao',label:'Regionais'}]}),'Consultar ranking',state.grants.has('hour-analytic')?'<button type="button" id="top-daily-sales" class="btn secondary"><i class="bi bi-clock-history"></i> Vendas do dia</button>':''));
 const shortcut=$('#top-daily-sales');if(shortcut)shortcut.onclick=()=>go('hour-analytic');
 const f=routeForm(async(p,host,valid)=>{
  const list=rows(await apiGet(C.topSeller(p.grupo,p.filial,userId())));if(!valid())return;
  const profile=p.grupo==='vendedor'?'seller':p.grupo==='filial'?'top-branch':'top-region';
  const actions=profile==='top-branch'?[{id:'view-sellers',title:'Ver vendedores',icon:'bi-people',click:r=>{
   const code=AR.code(pick(r,['filial_cod','filial','codigo']));if(!code){toast('Filial não identificada.');return;}
   if(!isAdmin()&&code!==fixedBranch()){toast('Selecione a filial autorizada pela sua conta.');return;}
   $('input[name=filial]',f).value=code;$('select[name=grupo]',f).value='vendedor';state.refresh?.();
  }}]:[];
  records(host,list,{profile,actions});
 });
}
function diaryScreen(){showQuery('Diarização','Acompanhe metas e desempenho no período.','bi-calendar-check',branchField()+dates(minusDays(1),today()),p=>C.diary(p.filial,p.data_i,p.data_f),{records:{profile:'diary',titleKeys:['ref_data','data','dia','dia_semana','descricao','filial_fantasia'],fields:['data','meta','valor_meta','realizado','valor_realizado','percentual']}});}
// As consultas de NPS e Liquida aceitam coleções simples e listas Delphi.
function htnRows(data,keys=[]){
 for(let depth=0;depth<8;depth++){
  if(data==null||data==='')return [];
  if(typeof data==='string'){
   const raw=data.trim();
   if(!raw||/^(sem dados|nenhum registro( encontrado)?)\.?$/i.test(raw))return [];
   try{data=JSON.parse(raw);continue;}catch{throw Error('A consulta não retornou uma lista válida. Tente novamente.');}
  }
  if(Array.isArray(data)){
   if(data.length===1&&data[0]&&typeof data[0]==='object'&&(Array.isArray(data[0])||Array.isArray(data[0].listHelper))){data=data[0];continue;}
   return data.filter(x=>x&&typeof x==='object');
  }
  if(typeof data!=='object')throw Error('Resposta inesperada do serviço.');
  writeResult(data);
  const wrap=[...keys,'listHelper','result','Result','rows','items','itens','lista','dados','Dados','resultados','records','collection','payload','content','data','Data'].find(k=>{
   const v=data[k];return v!=null&&(typeof v==='object'||(typeof v==='string'&&/^\s*[\[{]/.test(v)));
  });
  if(wrap){data=data[wrap];continue;}
  if(!Object.keys(data).length||data.listHelper===null||data.result===null||data.data===null&&Object.keys(data).length===1)return [];
  if(data.message&&!data.comentario&&!data.cliente_nome&&!data.codigo)throw Error('O serviço não retornou a lista solicitada.');
  return [data];
 }
 throw Error('Não foi possível interpretar a lista recebida.');
}
function npsScreen(){
 const groups=[['P','Promotores','bi-emoji-smile','good'],['N','Neutros','bi-emoji-neutral','neutral'],['D','Detratores','bi-emoji-frown','warning']];
 const session=A.session;
 screen('NPS','Consulte as notas e os comentários por período.','bi-emoji-smile',form(branchField()+dates(),'Consultar NPS'));
 routeForm(async(p,host,valid)=>{
  const list=htnRows(await apiGet(C.nps(p.filial,p.data_i,p.data_f)),['resumo','resumo_nps']);
  const active=()=>valid()&&session===A.session&&host.isConnected;
  if(!active())return;
  const out=I.nps(list),total=out.total,score=out.score;
  const counts=Object.values(out.counts),known=counts.every(x=>x!==null&&x>=0),sum=known?counts.reduce((a,b)=>a+b,0):0;
  const dist=sum>0?'<div class="nps-distribution" aria-label="Distribuição das respostas">'+groups.map(([k,l,i,t])=>'<span class="'+t+'" style="width:'+(100*out.counts[k]/sum)+'%"></span>').join('')+'</div>':'';
  const metric=(label,v)=>'<div><small>'+E(label)+'</small><strong>'+E(v)+'</strong></div>';
  const aggregate=k=>list.length&&list.every(r=>I.num(r[k])!==null)?list.reduce((s,r)=>s+I.num(r[k]),0):null;
  const served=aggregate('compraram_total'),sent=aggregate('enviados');
  const rate=list.length===1?I.pct(list[0].porcentagem_enviados):null;
  const extras=[served!==null?metric('Atendidos',I.pt(served,0)):'',sent!==null?metric('Envios',I.pt(sent,0)):'',rate!==null?metric('Taxa de envio',I.ptext(rate)):served>0&&sent!==null?metric('Taxa de envio',I.ptext(100*sent/served)):''].join('');
  host.innerHTML='<section class="nps-hero"><div><small>Filial '+E(p.filial)+' · '+E(C.br(p.data_i))+' a '+E(C.br(p.data_f))+'</small><strong class="nps-score">NPS '+(score===null?'—':E(I.pt(score,1)))+'</strong><p>'+(total===null?'Total indisponível':E(I.pt(total,0))+(total===1?' respondente':' respondentes'))+'</p></div><span class="nps-icon"><i class="bi bi-speedometer2"></i></span>'+dist+'</section>'+
   (extras?'<div class="nps-volume">'+extras+'</div>':'')+
   '<div class="nps-group-grid" role="group" aria-label="Filtrar respostas">'+groups.map(([k,l,i,t])=>'<button type="button" class="nps-group '+t+'" data-cls="'+k+'" aria-pressed="false"><i class="bi '+i+'"></i><span>'+l+'</span><strong>'+E(I.pt(out.counts[k],0))+'</strong><small>'+(sum?E(I.ptext(100*out.counts[k]/sum))+' · ':'')+'Ver respostas</small></button>').join('')+'</div><div id="nps-details"></div>';
  const details=$('#nps-details',host),buttons=$$('[data-cls]',host);
  let serial=0;
  const select=group=>{
   const [cls,title,icon,tone]=group,seq=++serial;
   const live=()=>active()&&seq===serial&&details.isConnected;
   const expected=out.counts[cls];
   let page=1,amount=0,pending=false,previous='';
   buttons.forEach(b=>{const on=b.dataset.cls===cls;b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on));});
   details.innerHTML='<div class="nps-response-heading"><h3>'+title+'</h3><span id="nps-count" role="status"></span></div><div id="nps-page"></div><div id="nps-actions"></div>';
   const cards=$('#nps-page',details),actions=$('#nps-actions',details),count=$('#nps-count',details);
   const more=(label,err='')=>{
    actions.innerHTML=err+'<button class="btn secondary full" type="button" id="nps-next">'+E(label)+'</button>';
    $('#nps-next',actions).onclick=load;
   };
   async function load(){
    if(pending||!live())return;
    pending=true;
    actions.innerHTML=loading('Buscando respostas…');
    try{
     const data=htnRows(await apiGet(C.npsRows(p.filial,p.data_i,p.data_f,cls,page)),['nps_linhas','respostas','linhas']);
     if(!live())return;
     const fingerprint=JSON.stringify(data);
     if(!data.length||fingerprint===previous){
      actions.innerHTML=amount?'<p class="nps-end">Fim das respostas.</p>':empty('Nenhuma resposta nesta classificação e período.');
      if(expected>amount)more('Tentar novamente','<p class="nps-end">O serviço retornou menos respostas que o resumo.</p>');
      count.textContent=amount+' '+(amount===1?'resposta':'respostas');
      return;
     }
     const html=data.map(r=>{
      const text=(...keys)=>I.text(I.pick(r,...keys));
      const name=text('cliente_nome','cliente','nome')||'Cliente',seller=text('vendedor_nome','vendedor'),date=I.dateBr(I.pick(r,'data_envio','data_resposta','data')),branch=text('filial_cod','filial')||p.filial;
      const n=I.num(I.pick(r,'nota','nps_nota','score')),note=text('comentario','observacao','resposta','comentario_cliente','nps_comentario');
      const aux=[seller&&'Vendedor(a) '+seller,'Filial '+branch,date].filter(Boolean).join(' · ');
      return '<article class="nps-answer '+tone+'"><div class="nps-person"><div><strong>'+E(name)+'</strong><small>'+E(aux)+'</small></div><div class="nps-note"><small>Nota</small><b>'+E(I.pt(n,1))+'</b></div></div>'+
       (note?'<blockquote><i class="bi bi-chat-left-quote"></i><p>'+E(note)+'</p></blockquote>':'<p class="nps-no-note">O cliente deixou apenas a nota.</p>')+'</article>';
     }).join('');
     cards.insertAdjacentHTML('beforeend',html);
     previous=fingerprint;amount+=data.length;page++;
     count.textContent=expected>=amount?amount+' de '+expected:amount+(amount===1?' resposta':' respostas');
     if(expected==null||amount<expected||expected===0)more('Carregar mais respostas');
     else actions.innerHTML='';
    }catch(e){if(live())more('Tentar novamente',alertBox(e,'Não foi possível consultar as respostas'));}
    finally{pending=false;}
   }
   return load();
  };
  buttons.forEach((b,i)=>b.onclick=()=>select(groups[i]));
  if(host.getBoundingClientRect().top>content.getBoundingClientRect().top+32)host.scrollIntoView({block:'start'});
  if(total===0&&known&&!sum){details.innerHTML=empty('Sem respostas neste período.');return;}
  select(groups.find(([k])=>out.counts[k]>0)||groups[0]);
 });
}

function dailySalesScreen(){
 const H=window.HTNSalesHour;
 screen('Vendas por Hora','','bi-clock-history',form(branchField()+field('data','Data das vendas',{type:'date',value:today()}),'Consultar vendas'));
 const route=state.route,session=A.session,gen=state.generation,permitted=()=>A.session===session&&!!session?.token&&state.grants.has('hour-analytic')&&current(gen);
 const format=(v,money=false)=>v===null||v===undefined?'—':money?I.brl(v):I.pt(v,0);
 const tile=(label,value,icon='')=>'<div class="hour-stat"><span>'+(icon?'<i class="bi '+icon+'"></i> ':'')+E(label)+'</span><strong>'+E(value)+'</strong></div>';
 const panelUrl=p=>C.dashboard('hour-analytic',{filial:p.filial,data:p.data,user:userId()});
 function originalButton(host,p){const b=$('#hour-original',host);if(b)b.onclick=()=>{if(permitted())openExternal(panelUrl(p),'Vendas Hora · Analítico',()=>go(route));};}
 function originalMarkup(){return '<button type="button" id="hour-original" class="btn secondary full"><i class="bi bi-table"></i> Abrir painel analítico original</button>';}
 function render(host,result,p,source){
  const {sellers,hours,total,truncated}=result,known=total.sales!==null,sortable=sellers.some(r=>r.sales!==null);
  const branchName=pick(state.branches.find(r=>AR.code(pick(r,['filial_cod','filial','codigo','cod_filial']))===p.filial),['filial_fantasia','filial_nome','nome','descricao']);
  const subtitle=(branchName?branchName+' · ':'')+'Filial '+p.filial+' · '+C.br(p.data);
  host.innerHTML='<section class="hour-dashboard"><div class="hour-overview"><div class="hour-overview-head"><span class="hour-summary-icon"><i class="bi bi-shop-window"></i></span><div><span>Resultado da loja</span><strong>'+E(subtitle)+'</strong></div></div><small>Total em vendas</small><div class="hour-total">'+E(format(total.sales,true))+'</div><div class="hour-summary-grid">'+tile('Itens vendidos',format(total.items),'bi-box-seam')+tile('Trocas realizadas',format(total.exchanges),'bi-arrow-left-right')+tile('Vendedores',sellers.length&&!truncated?I.pt(sellers.length,0):'—','bi-people')+(total.transactions!==null?tile('Vendas realizadas',format(total.transactions),'bi-receipt'):'')+'</div></div>'+
  (truncated?'<div class="notice-feedback"><i class="bi bi-exclamation-circle"></i> O resultado está incompleto. Consulte o painel original para conferir todos os registros.</div>':'')+
  (!result.recognized&&result.rawCount?'<div class="notice-feedback"><i class="bi bi-info-circle"></i> Os indicadores detalhados não estão disponíveis para esta consulta.</div>':'')+
  (hours.length?'<section class="panel hour-bars"><div class="hour-section-title"><h3>Vendas por horário</h3><span>'+hours.length+' faixa'+(hours.length===1?'':'s')+'</span></div>'+hours.map(h=>{const max=Math.max(0,...hours.map(x=>x.sales??0));const w=h.sales!==null&&max>0?Math.max(0,Math.min(100,h.sales/max*100)):0;return '<div class="hour-bar-row"><span>'+String(h.hour).padStart(2,'0')+'h</span><div class="hour-bar-track"><div style="width:'+w+'%"></div></div><strong>'+E(format(h.sales,true))+'</strong></div>';}).join('')+'</section>':'')+
  '<section class="hour-vendors"><div class="hour-section-title"><h3>Vendedores</h3><span>'+E(sellers.length)+' '+(sellers.length===1?'vendedor':'vendedores')+'</span></div>'+(sellers.length?'<div class="hour-filter"><label class="field"><span>Buscar vendedor</span><input id="hour-search" type="search" placeholder="Nome ou código" autocomplete="off"></label><label class="field"><span>Ordenar por</span><select id="hour-sort"><option value="sales">Total em vendas</option><option value="items">Itens vendidos</option><option value="exchanges">Trocas</option><option value="name">Nome</option></select></label></div><div id="hour-vendor-list" class="hour-vendor-list"></div>':empty(result.rawCount?'O detalhamento por vendedor não está disponível neste período.':'Nenhum registro encontrado para esta data.'))+'</section>'+originalMarkup()+'</section>';
  originalButton(host,p);
  if(!sellers.length)return;
  const search=$('#hour-search',host),sort=$('#hour-sort',host),listHost=$('#hour-vendor-list',host);
  const renderList=()=>{const q=key(search.value),by=sort.value,ranked=[...sellers].sort((a,b)=>by==='name'?a.name.localeCompare(b.name,'pt-BR'):((b[by]??-Infinity)-(a[by]??-Infinity)||a.name.localeCompare(b.name,'pt-BR')));
   const matches=ranked.filter(r=>!q||key(r.name+' '+r.code).includes(q));listHost.innerHTML=matches.map(r=>{const name=r.name||'Vendedor '+(r.code||'não identificado'),initials=name.split(/\s+/).filter(Boolean).slice(0,2).map(x=>x[0]).join('').toUpperCase(),share=known&&total.sales>0&&r.sales!==null?r.sales/total.sales*100:null;
    return '<article class="panel hour-vendor"><div class="hour-vendor-head"><span class="hour-vendor-avatar">'+E(initials)+'</span><div><strong>'+E(name)+'</strong><small>Cód. de vendas: '+E(r.code||'Não informado')+'</small></div><div class="hour-vendor-total"><small>Total vendido</small><strong>'+E(format(r.sales,true))+'</strong></div></div><div class="hour-vendor-grid">'+tile('Itens vendidos',format(r.items),'bi-box-seam')+tile('Trocas realizadas',format(r.exchanges),'bi-arrow-left-right')+(r.transactions!==null?tile('Vendas realizadas',format(r.transactions),'bi-receipt'):'')+'</div>'+(share!==null?barHtml({label:'Participação nas vendas da loja',value:share,tone:'accent'}):'')+'</article>';}).join('')||empty('Nenhum vendedor encontrado.');};
  search.oninput=renderList;sort.onchange=renderList;renderList();
 }
 routeForm(async(p,host,valid)=>{
  if(!permitted()||!valid())return;const data=C.iso(p.data),branch=selectedBranch(p.filial,false),ctx={filial:branch,data,user:userId()};p={...p,filial:branch,data};
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);let result=null,error;
  const allowed=()=>permitted()&&valid();
  try{result=await H.query(ctx,{signal:controller.signal,valid:allowed});}catch(e){error=e;}finally{clearTimeout(timer);}
  if(!allowed())return;
  // The authenticated flash service is today's snapshot only. Use it solely
  // where individual rows explicitly confirm both the requested date and branch.
  if((!result||!result.recognized||!result.sellers.length)&&data===today()&&![401,403].includes(Number(error?.status))){
   try{const flash=await apiGet(C.flash(branch,'99'),{timeout:15000});if(!allowed())return;const fallback=H.model(flash,ctx,{requireScope:true});if(fallback.recognized&&fallback.sellers.length)result=fallback;}catch{}
  }
  if(!allowed())return;
  if(result){render(host,result,p);return;}
  host.innerHTML=alertBox(error||Error('Não foi possível consultar as vendas.'))+originalMarkup();originalButton(host,p);
 },{auto:true});
}

function dashboardScreen(kind,title){
 let fields=branchField();if(['hour','hour-analytic'].includes(kind))fields+=field('data','Data',{type:'date',value:today()});else if(kind!=='home')fields+=dates();if(kind==='hour'&&isAdmin())fields+=field('regional','Abrangência',{value:'FILIAL',options:[{value:'FILIAL',label:'Filial selecionada'},{value:'TODOS',label:'Todas autorizadas'}]});if(kind==='odonto')fields+=field('tipo','Produto',{value:'TODOS',placeholder:'TODOS ou código do produto'});
 screen(title,'','bi-graph-up',form(fields,'Abrir painel',kind==='hour'&&state.grants.has('hour-analytic')?'<button type="button" id="hour-daily-sales" class="btn secondary"><i class="bi bi-people"></i> Ver vendedores</button>':''));
 const daily=$('#hour-daily-sales');if(daily)daily.onclick=()=>go('hour-analytic');
 routeForm(async(p,host,valid)=>{const url=C.dashboard(kind,{...p,regional:kind==='hour'?(isAdmin()&&p.regional==='TODOS'?'TODOS':p.filial):p.regional,user:userId()});if(!valid())return;host.innerHTML='<div class="panel"><button class="btn primary full" id="dash-open">Abrir painel <i class="bi bi-chevron-right"></i></button>'+(kind==='card-approval'?'<button class="btn secondary full" style="margin-top:10px" id="dash-activate">Ver ativação</button>':'')+'</div>';$('#dash-open',host).onclick=()=>openExternal(url);if(kind==='card-approval')$('#dash-activate',host).onclick=()=>openExternal(C.dashboard('card-activation',{...p,user:userId()}),'HTN Card · Ativação',()=>go(state.route));if(kind!=='card-approval')openExternal(url,title,()=>go(state.route));});
}
function panelCommand(mode,more={}){if(!window.HTNAndroid)return;const q=new URLSearchParams({mode,...more});location.href='htn.com.br://panel?'+q.toString();}
function panelBounds(){const slot=$('#web-panel-slot',content);if(!slot)return null;const r=slot.getBoundingClientRect(),d=window.devicePixelRatio||1;return {x:Math.max(0,Math.round(r.left*d)),y:Math.max(0,Math.round(r.top*d)),w:Math.max(1,Math.round(r.width*d)),h:Math.max(1,Math.round(r.height*d))};}
function panelLayout(mode='resize'){const bound=panelBounds(),ctx=state.embedded;if(ctx&&bound){if(mode==='open'||mode==='resume')panelCommand(mode,{...bound,id:ctx.id,url:ctx.url});else panelCommand('resize',{...bound,id:ctx.id});}}
function closeEmbedded(){if(!state.embedded)return;const ctx=state.embedded;clearTimeout(ctx.timer);ctx.observer?.disconnect();state.embedded=null;if(activePage)activePage.embedded=null;content.classList.remove('panel-in-menu');panelCommand('drop',{id:ctx.id});}
function panelVisible(visible){if(state.embedded&&window.HTNAndroid)panelCommand(visible?'show':'hide',{id:state.embedded.id});}
function attachPanel(ctx,resume=false){
 if(!window.HTNAndroid)return;
 const slot=$('#web-panel-slot',content);if(!slot)return;
 const launch=()=>{if(state.embedded!==ctx)return;panelLayout(resume?'resume':'open');if(!$('#modal').hidden||$('#drawer').classList.contains('open'))panelVisible(false);};
 requestAnimationFrame(()=>requestAnimationFrame(launch));
 if(typeof ResizeObserver!=='undefined'){ctx.observer=new ResizeObserver(()=>{clearTimeout(ctx.timer);ctx.timer=setTimeout(()=>{if(state.embedded===ctx)panelLayout()},130)});ctx.observer.observe(slot);}
}
function openExternal(url,title='',back=null){
 const u=allowedPanel(url);const name=title||$('#page-title').textContent||'Painel';
 if(state.embedded)closeEmbedded();
 const route=state.route,previous=back||(()=>go(route,{fresh:true}));
 const panelUrl=window.HTNGateway?window.HTNGateway.panel(u.href):u.href;
 if(!panelUrl){
  screen(name,'','bi-window','<div class="panel"><strong>Painel indisponível por HTTPS</strong><p>Este painel legado precisa de uma origem HTTPS autorizada pela TI.</p><div class="form-actions"><button id="panel-secure-back" class="btn secondary">Voltar</button></div></div>');
  $('#panel-secure-back').onclick=previous;return;
 }
 screen(name,'','bi-window','<div class="embedded-tools"><button type="button" id="web-panel-back" class="btn secondary small"><i class="bi bi-arrow-left"></i> Voltar</button><button type="button" id="web-panel-reload" class="btn secondary small"><i class="bi bi-arrow-clockwise"></i> Atualizar</button></div><div id="web-panel-slot" class="web-panel-slot">'+loading('Carregando painel…')+'</div>');
 content.classList.add('panel-in-menu');const ctx={id:'p'+state.generation+'-'+(++panelSeq),url:panelUrl,title:name,back:previous,observer:null,timer:null};state.embedded=ctx;activePage.embedded=ctx;const slot=$('#web-panel-slot',content);
 if(window.HTNAndroid)attachPanel(ctx);
 else{const frame=document.createElement('iframe');frame.src=panelUrl;frame.title=name;frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms allow-downloads');frame.referrerPolicy='no-referrer';frame.addEventListener('load',()=>{slot.querySelector('.htn-loading')?.remove();},{once:true});slot.appendChild(frame);}
 $('#web-panel-back').onclick=()=>{closeEmbedded();previous()};$('#web-panel-reload').onclick=()=>{if(window.HTNAndroid)panelCommand('reload',{id:ctx.id});else{const frame=$('iframe',slot);if(frame)frame.src=panelUrl;}};state.refresh=()=>$('#web-panel-reload')?.click();
}
let panelSeq=0;
window.__htnPanelClosed=()=>{if(state.embedded){const back=state.embedded.back;closeEmbedded();back();}};
window.addEventListener('resize',()=>{if(state.embedded){const ctx=state.embedded;clearTimeout(ctx.timer);ctx.timer=setTimeout(()=>{if(state.embedded===ctx)panelLayout()},160);}});


function pexAnalysisScreen(){showQuery('PEX · Análise','Avaliações por período e regional.','bi-clipboard-data',dates()+field('regional','Regional ou loja (opcional)',{required:false,wide:true}),p=>C.pexAnalysis(p.data_i,p.data_f,p.regional),{records:{profile:'pex',titleKeys:['pergunta_texto','resposta_loja','filial_fantasia','regiao','descricao'],fields:['resposta_data','resposta_loja','regiao','percentual','pontuacao']}});}
function pexChecklist(){
 screen('PEX · Checklist','Registre a avaliação.','bi-clipboard-check',form(branchField(),'Carregar checklist'));
 routeForm(async(p,host,valid)=>{const qs=rows(await apiGet('/pex_perguntas'));if(!valid())return;if(!qs.length){host.innerHTML=empty();return}host.innerHTML='<form id="pex-form"><div class="panel checklist-progress"><div><strong>Progresso da avaliação</strong><span id="pex-completion-label">0 de '+qs.length+'</span></div><div class="progress-track"><div class="progress-fill" id="pex-completion-bar" style="width:0%"></div></div></div><div class="records">'+qs.map((q,i)=>'<article class="record"><strong>'+E(pick(q,['pergunta_texto','pergunta','descricao'],'Pergunta '+(i+1)))+'</strong><p class="note">Peso: '+E(pick(q,['pergunta_peso'],'—'))+'</p>'+field('p'+i,'Resposta',{options:[{value:'',label:'Selecione'},{value:'sim',label:'Sim'},{value:'nao',label:'Não'}],value:''})+'</article>').join('')+'</div><div class="panel" style="margin-top:12px">'+field('obs','Considerações',{type:'textarea',required:false,wide:true})+'<div class="form-actions"><button type="submit" class="btn primary">Enviar avaliação</button></div></div></form><div id="pex-status"></div>';const f=$('#pex-form',host);f.addEventListener('change',()=>{const answered=$$('select',f).filter(x=>x.value).length;$('#pex-completion-label',host).textContent=answered+' de '+qs.length;$('#pex-completion-bar',host).style.width=(answered/qs.length*100)+'%';});f.onsubmit=async ev=>{ev.preventDefault();if(!f.reportValidity()||!confirm('Enviar a avaliação PEX para a filial '+p.filial+'?'))return;const b=$('button[type=submit]',f);b.disabled=true;const params=fd(f);try{const created=unwrap(await apiPost('/pex_respostas',{resposta_id:0,resposta_loja:Number(C.branch(p.filial)),resposta_data:C.now(),resposta_usuario:Number(userId()),resposta_consideracoes:params.obs||''}));const id=C.num(created.resposta_id,'ID da avaliação');for(let i=0;i<qs.length;i++){const q=qs[i];await apiPost('/pex_respostas_item',{resposta_id:Number(id),pergunta_id:Number(C.num(q.pergunta_id,'Pergunta')),item_resposta:params['p'+i]==='sim'?numValue(q.pergunta_peso):0});}$('#pex-status',host).innerHTML='<div class="panel success">Avaliação enviada.</div>';f.hidden=true;}catch(e){$('#pex-status',host).innerHTML=alertBox(e,'Não foi possível concluir o envio');toast('Confira no sistema antes de tentar novamente.')}finally{b.disabled=false}};});
}
function writeResult(data){if(data===false||data?.success===false||data?.ok===false||data?.erro||data?.error||data?.Erro||Number(data?.status)>=400)throw Error(String(data?.mensagem||data?.message||'Não foi possível concluir a operação.'));return data;}
// Algumas respostas Delphi vêm como texto JSON, outras como coleções com listHelper.
function normalizedKeys(row){
 if(!row||Array.isArray(row)||typeof row!=='object')return row;
 const out={...row};
 for(const k of Object.keys(row)){
  const field=k.trim().toLowerCase();
  if(field!==k&&!Object.hasOwnProperty.call(out,field)&&field!=='__proto__')out[field]=row[k];
 }
 return out;
}
function emptyCollectionMessage(v){
 return typeof v==='string'&&/^(?:sem (?:dados|registros|resultados)|nenhum(?:a)? (?:dado|item|registro|produto|resultado|informação|operação)(?: encontrad[oa])?|fim da (?:lista|consulta)|no data|null)[.!\s]*$/iu.test(v.trim());
}
function htnCollection(input,extra=[]){
 const wrappers=[...extra,'listhelper','rows','itens','items','records','dados','resultados','lista','collection','payload','content','result','data'];
 let val=input;
 for(let i=0;i<10;i++){
  if(val==null||val===''||emptyCollectionMessage(val))return [];
  if(typeof val==='string'){
   try{val=JSON.parse(val.trim());continue;}catch{throw Error('O serviço devolveu uma lista ilegível.');}
  }
  if(Array.isArray(val)){
   if(val.length===1&&(Array.isArray(val[0])||typeof val[0]==='string'&&/^\s*[\[{]/.test(val[0]))){val=val[0];continue;}
   if(val.length===1&&val[0]&&typeof val[0]==='object'){
    const r=normalizedKeys(val[0]);
    if(wrappers.some(k=>Array.isArray(r[k])||r[k]?.listHelper)){val=r;continue;}
   }
   return val.map(r=>{
    if(typeof r==='string'&&/^\s*\{/.test(r)){try{r=JSON.parse(r);}catch{}}
    return normalizedKeys(r);
   }).filter(r=>r&&typeof r==='object'&&!Array.isArray(r));
  }
  if(typeof val!=='object')throw Error('O serviço devolveu uma lista inesperada.');
  const obj=normalizedKeys(val);
  if(!Object.keys(obj).length)return [];
  if(obj.error||obj.erro||obj.success===false||obj.ok===false||Number(obj.status)>=400)throw Error('O serviço recusou a consulta.');
  const prop=wrappers.find(k=>Object.hasOwnProperty.call(obj,k)&&
    (obj[k]===null||typeof obj[k]==='object'||typeof obj[k]==='string'&&(/^\s*[\[{]/.test(obj[k])||emptyCollectionMessage(obj[k]))));
  if(prop){val=obj[prop];continue;}
  if(emptyCollectionMessage(obj.message||obj.mensagem||obj.msg))return [];
  return [obj];
 }
 throw Error('A resposta tem listas aninhadas demais.');
}
function materialImageSource(value,level=0){
 if(!value||level>4)return '';
 if(Array.isArray(value)){
  if(value.length===1)return materialImageSource(value[0],level+1);
  if(value.length&&value.length<=10000&&value.every(p=>typeof p==='string'))return materialImageSource(value.join(''),level+1);
  return '';
 }
 if(typeof value==='object')return materialImageSource(pick(value,['foto_base64','base64','data','valor','value','listHelper']),level+1);
 if(typeof value!=='string')return '';
 let s=value.trim();
 if(/^https:\/\//i.test(s))return imageSource(s);
 if(s.length>16000000)return '';
 if(/^["[{]/.test(s)){try{return materialImageSource(JSON.parse(s),level+1);}catch{}}
 s=s.replace(/^data:image\/(?:jpe?g|png|webp|gif)\s*;\s*base64\s*,/i,'')
    .replace(/\\[rn]|\s/g,'').replace(/\\\//g,'/').replace(/-/g,'+').replace(/_/g,'/');
 const kind=s.startsWith('/9j/')?'jpeg':s.startsWith('iVBORw0')?'png':s.startsWith('UklGR')?'webp':s.startsWith('R0lGOD')?'gif':'';
 if(!kind||s.length<16||s.length%4===1||!/^[a-zA-Z0-9+/]+={0,2}$/.test(s))return '';
 return 'data:image/'+kind+';base64,'+s.padEnd(s.length+(4-s.length%4)%4,'=');
}
function materialPhoto(row){
 for(const prop of ['foto_base64','fotoBase64','fotobase64','material_foto','foto','imagem','imagem_base64']){
  const src=materialImageSource(row?.[prop]);
  if(src)return src;
 }
 return '';
}
function materialPicture(index){
 return '<button class="mat-photo" type="button" data-mat-photo="'+index+'" aria-label="Carregando foto" disabled><i class="bi bi-box-seam"></i></button>';
}
function mountMaterialPhotos(root,materials,branch,allowLookup=true){
 const generation=state.generation,session=A.session;
 const active=()=>A.session===session&&current(generation)&&root.isConnected&&state.route==='materials';
 const queue=[];
 let running=0;
 async function process(){
  while(running<2&&queue.length&&active()){
   const entry=queue.shift();
   if(!entry.btn.isConnected)continue;
   running++;
   try{
    const data=await apiGet(C.materials(branch,String(entry.id),0));
    if(!active()||!entry.btn.isConnected)continue;
    const exact=htnCollection(data,['materiais','material']).map(normalizedMaterial).find(m=>String(m.material_id)===String(entry.id));
    const photo=materialPhoto(exact);
    if(photo){entry.row.foto_base64=photo;entry.show(photo,false);}
    else entry.missing();
   }catch{if(active()&&entry.btn.isConnected)entry.missing(true);}
   finally{running--;}
  }
 }
 const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(items=>{
  for(const entry of items){
   if(!entry.isIntersecting)continue;
   observer.unobserve(entry.target);
   entry.target.requestPhoto?.();
  }
 },{root:content,rootMargin:'640px 0px'}):null;
 const oldCleanup=root.stopPhotos;
 if(oldCleanup)oldCleanup();
 root.stopPhotos=()=>{observer?.disconnect();queue.length=0;};
 for(const btn of $$('[data-mat-photo]',root)){
  const row=materials[Number(btn.dataset.matPhoto)];
  if(!row)continue;
  const id=row.material_id,name=I.text(row.material_nome)||'Material '+id;
  function missing(retry=false){
   btn.classList.remove('ready','busy');btn.disabled=!retry;
   btn.innerHTML='<i class="bi '+(retry?'bi-arrow-clockwise':'bi-image')+'"></i><small>'+(retry?'Recarregar':'Sem foto')+'</small>';
   btn.setAttribute('aria-label',retry?'Recarregar foto de '+name:'Sem foto de '+name);
   btn.onclick=retry?request:null;
  }
  function request(){
   if(!active()||!btn.isConnected)return;
   if(!allowLookup||!/^\d+$/.test(String(id))){missing();return;}
   btn.disabled=true;btn.classList.add('busy');btn.innerHTML='<span class="htn-sk htn-sk-photo-thumb" aria-hidden="true"></span>';
   queue.push({btn,id,row,show,missing});process();
  }
  function show(src,fallback=true){
   const img=new Image();img.alt=name;img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer';
   img.onload=()=>{
    if(!active()||!btn.isConnected)return;
    btn.disabled=false;btn.classList.add('ready');btn.classList.remove('busy');
    btn.setAttribute('aria-label','Ampliar foto de '+name);
    btn.onclick=()=>{
     if(!active())return;
     const body=photoModal('Foto do material','<div class="mat-zoom"><img alt=""><strong>'+E(name)+'</strong><small>Material '+E(id)+'</small></div>');
     const pic=$('img',body);pic.alt=name;pic.referrerPolicy='no-referrer';pic.src=src;
    };
   };
   img.onerror=()=>{if(active()&&btn.isConnected){if(fallback&&allowLookup)request();else missing();}};
   btn.replaceChildren(img);img.src=src;
  }
  const src=materialPhoto(row);
  if(src)show(src);
  else if(!allowLookup)missing();
  else if(observer&&materials.length>6){btn.requestPhoto=request;observer.observe(btn);}
  else request();
 }
}

function materialId(x){return pick(x,['movimento_id','id_movimento','id']);}
function materialStatus(x){const raw=String(pick(x,['status','movimento_status','status_codigo','status_descricao','status_descr'])).trim();return raw.toUpperCase();}
function materialEditable(row){return ['D','EM DIGITACAO','EM DIGITAÇÃO','DIGITACAO','DIGITAÇÃO'].includes(materialStatus(row));}
function materialStatusLabel(row){return pick(row,['status_descricao','status_descr'],null)||({D:'Em digitação',A:'Enviada',C:'Cancelada',F:'Finalizada'})[materialStatus(row)]||pick(row,['status'],'Situação não informada');}
function workflowBack(title,sub){return '<div class="workflow-nav"><button class="btn secondary small" type="button" id="workflow-back"><i class="bi bi-arrow-left"></i> Voltar</button><div><strong>'+E(title)+'</strong>'+(sub?'<small>'+E(sub)+'</small>':'')+'</div></div>';}
function materialScreen(){
 const ctx=state.materialContext||{history:false,pesquisa:''};state.materialContext=ctx;const gen=state.generation,session=A.session;
 screen('Almoxarifado','','bi-box-seam','<div class="workflow-tabs"><button data-material-tab="pending" class="'+(!ctx.history?'active':'')+'"><i class="bi bi-inbox"></i> Pendentes</button><button data-material-tab="history" class="'+(ctx.history?'active':'')+'"><i class="bi bi-clock-history"></i> Histórico</button></div><form id="materials-filter" class="panel"><div class="fields">'+branchField()+field('pesquisa','Pesquisar solicitação',{required:false,wide:true,value:ctx.pesquisa,placeholder:'Número ou descrição'})+'</div><div class="form-actions"><button class="btn primary" type="submit"><i class="bi bi-search"></i> Consultar</button><button class="btn secondary" type="button" id="material-new" '+(ctx.history?'hidden':'')+'><i class="bi bi-plus-circle"></i> Nova solicitação</button></div></form><div id="material-list"></div>');
 const f=$('#materials-filter'),host=$('#material-list');let list=[],page=0,more=true,busy=false,seq=0;
 const alive=()=>A.session===session&&current(gen)&&host.isConnected;
 const render=()=>{if(!alive())return;host.innerHTML='<div class="workflow-section"><h3>'+E(ctx.history?'Histórico de solicitações':'Solicitações pendentes')+'</h3><span>'+E(list.length)+' carregadas</span></div><div id="material-cards"></div>'+(more?'<button type="button" class="btn secondary full" id="material-more"><i class="bi bi-arrow-down"></i> Carregar mais</button>':'');records($('#material-cards'),list,{profile:'material',titleKeys:['dep_nome','descricao','movimento_id'],fields:['movimento_id','filial_cod','status','data_solicitacao','valor_total'],actions:[{id:'detail',title:'Abrir solicitação',click:r=>materialDetail(r,ctx.filial,ctx.history)}]});const b=$('#material-more');if(b)b.onclick=()=>load(false);};
 async function load(reset=true){if(busy&&!reset)return;const id=++seq;busy=true;if(reset){list=[];page=0;more=true;host.innerHTML=loading();}try{const p=fd(f);ctx.filial=p.filial;ctx.pesquisa=p.pesquisa||'';const result=htnCollection(await apiGet(C.movements(ctx.filial,userId(),ctx.history,ctx.pesquisa,page)),['movimentos','solicitacoes']);if(!alive()||id!==seq)return;const keys=new Set(list.map(x=>String(materialId(x))));const added=result.filter(x=>!keys.has(String(materialId(x)))&&materialId(x));list.push(...added);more=result.length>0&&added.length>0;page++;render();}catch(e){if(alive()&&id===seq)host.innerHTML=alertBox(e);}finally{if(id===seq)busy=false;}}
 f.onsubmit=e=>{e.preventDefault();load(true)};$$('[data-material-tab]',content).forEach(b=>b.onclick=()=>{ctx.history=b.dataset.materialTab==='history';$$('[data-material-tab]',content).forEach(x=>x.classList.toggle('active',x===b));$('#material-new').hidden=ctx.history;load(true);});
 $('#material-new').onclick=async()=>{const button=$('#material-new');if(button.disabled||ctx.history||!f.reportValidity()||!confirm('Criar uma nova solicitação de materiais?'))return;button.disabled=true;try{const p=fd(f),r=unwrap(writeResult(await apiPost('/alm_mov_new',C.movementPayload(p.filial,userId(),0,'D'))));if(!alive())return;if(!materialId(r)){toast('Solicitação processada. Confira a lista antes de criar outra.');load(true);return;}materialDetail({...r,status:r.status||'D'},p.filial,false);}catch(e){toast(e);}finally{button.disabled=false;}};
 state.refresh=()=>load(true);load(true);
}
async function materialDetail(row,f,history){
 const id=materialId(row);if(!id){toast('Solicitação não identificada.');return;}const branch=selectedBranch(f,false),session=A.session,gen=state.generation,editable=!history&&materialEditable(row);let list=[],page=0,more=true,busy=false,mutating=false;
 screen('Itens da solicitação','','bi-box-seam',workflowBack('Solicitação #'+id,'Filial '+branch)+'<section class="panel workflow-hero"><div><span class="workflow-label">Situação</span><h3>'+E(materialStatusLabel(row))+'</h3><small>'+E(pick(row,['dep_nome','data_solicitacao'],'Solicitação de materiais'))+'</small></div><span class="workflow-icon"><i class="bi bi-clipboard-check"></i></span></section><div class="workflow-metrics"><div><small>Itens carregados</small><strong id="mat-total-items">—</strong></div><div><small>Total dos itens carregados</small><strong id="mat-total-price">—</strong></div></div>'+(editable?'<button class="btn primary full" id="add-material"><i class="bi bi-plus-circle"></i> Adicionar item</button>':'')+'<div id="mat-list"></div>'+(editable?'<div class="workflow-actions"><button id="send-material" class="btn primary full" disabled><i class="bi bi-send"></i> Finalizar solicitação</button><button id="delete-material" class="btn danger full"><i class="bi bi-trash"></i> Excluir solicitação</button></div>':''));
 const host=$('#mat-list'),alive=()=>A.session===session&&current(gen)&&host.isConnected;$('#workflow-back').onclick=materialScreen;
 function draw(){if(!alive())return;$('#mat-total-items').textContent=String(list.length);const known=list.map(r=>{const v=I.num(pick(r,['valor_item','valor'],null)),q=I.num(pick(r,['quantidade_solicitada'],null));return v!==null&&q!==null?v*q:null;});$('#mat-total-price').textContent=known.length&&known.every(x=>x!==null)?I.brl(known.reduce((a,b)=>a+b,0)):'—';host.innerHTML='<div id="mat-item-cards"></div>'+(more?'<button type="button" class="btn secondary full" id="mat-more">Carregar mais itens</button>':'');records($('#mat-item-cards'),list,{profile:'material-item',titleKeys:['material_nome','descricao'],fields:['material_id','quantidade_solicitada','quantidade_enviada','valor_item','material_contagem'],afterRender:node=>mountMaterialPhotos(node,list,branch),actions:editable?[{id:'edit',title:'Editar item',icon:'bi-pencil',click:async r=>{if(alive()&&!mutating)materialQuantity(row,id,branch,r,true);}},{id:'del',title:'Excluir item',danger:true,click:async r=>{if(mutating||!alive()||!confirm('Excluir este item da solicitação?'))return;mutating=true;try{writeResult((await A.delete(C.q('/alm_mov_itens_new/delete',[['id_movimento',C.num(id)],['id_material',C.num(r.material_id)]]))).data);await load(true);if(alive())toast('Item excluído.')}catch(e){if(alive())toast(e)}finally{mutating=false;if(alive())draw();}}}]:[]});const b=$('#mat-more');if(b)b.onclick=()=>load(false);
  const missing=list.filter(r=>r.material_contagem===-1).length;
  const send=$('#send-material');
  if(send){
   send.disabled=!list.length||mutating||!!missing;
   if(missing)host.insertAdjacentHTML('afterbegin','<p class="mat-warning">Há itens sem contagem. Toque em “Editar item” e informe a contagem antes de finalizar.</p>');
  }}
 async function load(reset=true){if(busy)return;busy=true;if(reset){list=[];page=0;more=true;host.innerHTML=loading();}try{const result=htnCollection(await apiGet(C.movementItems(id,page)),['materiais','movimento_itens','alm_mov_itens_new']).map(normalizedMaterial);if(!alive())return;const keys=new Set(list.map(x=>String(pick(x,['material_id','id','material_nome']))));const added=result.filter(x=>!keys.has(String(pick(x,['material_id','id','material_nome']))));list.push(...added);more=added.length>0;page++;draw();}catch(e){if(alive())host.innerHTML=alertBox(e);}finally{busy=false;}}
 if(editable){$('#add-material').onclick=()=>{if(!mutating)materialPicker(row,id,branch)};$('#delete-material').onclick=async()=>{if(mutating||!alive()||!confirm('Excluir a solicitação '+id+'?'))return;mutating=true;const b=$('#delete-material');b.disabled=true;try{writeResult((await A.delete(C.q('/alm_mov_new/delete',[['id',C.num(id)]]))).data);if(alive()){toast('Solicitação excluída.');materialScreen();}}catch(e){toast(e)}finally{mutating=false;b.disabled=false;}};
 $('#send-material').onclick=async()=>{if(mutating||busy||!list.length||!alive()||list.some(r=>r.material_contagem===-1)||!confirm('Finalizar e enviar a solicitação '+id+'?'))return;mutating=true;const b=$('#send-material');b.disabled=true;try{const resp=await A.post('/alm_mov_new',C.movementPayload(branch,userId(),id,'A',row.data_solicitacao||C.now()));writeResult(resp.data);if(![200,201].includes(resp.status))throw Error('O envio não foi confirmado. Confira a solicitação.');if(alive()){toast('Solicitação enviada.');materialScreen();}}catch(e){toast(e)}finally{mutating=false;b.disabled=false;}};}
 state.refresh=()=>load(true);load(true);
}
function normalizedMaterial(input){
 const r=normalizedKeys(input);
 const id=I.text(pick(r,['material_id','id_material','id','codigo']));
 const name=I.text(pick(r,['material_nome','nome_material','descricao','nome']));
 const value=pick(r,['valor','material_valor','valor_item','preco'],null);
 const count=I.num(pick(r,['material_contagem','contagem'],null));
 return {...r,material_id:id,material_nome:name,valor:value,material_contagem:count};
}
function materialPicker(row,id,f,previous=null){
 const session=A.session,gen=state.generation;
 let page=previous?.page??0,q=previous?.q||'',items=previous?.items||[],last=false,seq=0;
 screen('Adicionar material','','bi-box-seam',workflowBack('Selecionar material','Solicitação #'+id+' · Filial '+f)+
  '<form id="mat-search" class="panel"><div class="fields">'+field('q','Código ou nome do item',{wide:true,required:false,value:q,placeholder:'Pesquisar material'})+'</div><button type="submit" class="btn primary full" style="margin-top:12px"><i class="bi bi-search"></i> Pesquisar</button></form><div id="mat-search-results"></div>');
 const host=$('#mat-search-results'),formEl=$('#mat-search'),alive=()=>A.session===session&&current(gen)&&host.isConnected;
 $('#workflow-back').onclick=()=>materialDetail(row,f,false);
 const render=()=>{
  if(!alive())return;
  host.innerHTML='<div class="workflow-section"><h3>Materiais disponíveis</h3><span>Página '+(page+1)+'</span></div><div class="material-catalog-grid">'+items.map((r,i)=>{
   const price=I.num(r.valor);
   return '<article class="mat-catalog">'+materialPicture(i)+'<button type="button" class="mat-choice" data-mat-i="'+i+'"><span><small>Cód. '+E(r.material_id)+'</small><strong>'+E(r.material_nome)+'</strong><b>'+E(price===null?'Valor não informado':I.brl(price))+'</b></span><i class="bi bi-chevron-right"></i></button></article>';
  }).join('')+'</div>'+(!items.length?empty('Nenhum material encontrado.'):'')+
  '<div class="mat-nav"><button type="button" class="btn secondary" id="mat-prev" '+(!page?'disabled':'')+'><i class="bi bi-chevron-left"></i> Anterior</button><button type="button" class="btn secondary" id="mat-search-more" '+(!items.length||last?'disabled':'')+'>Próxima <i class="bi bi-chevron-right"></i></button></div><div id="mat-info" role="status"></div>';
  $$('[data-mat-i]',host).forEach(b=>b.onclick=()=>materialQuantity(row,id,f,items[Number(b.dataset.matI)],false,{page,q,items}));
  $('#mat-prev').onclick=()=>load(Math.max(0,page-1),q);
  $('#mat-search-more').onclick=()=>load(page+1,q);
  mountMaterialPhotos(host,items,f,false);
 };
 async function load(target,query,reset=false){
  const token=++seq;
  if(reset){page=0;q=query;items=[];last=false;}
  if(!items.length)host.innerHTML=loading('Buscando materiais…');
  else{
   $$('.mat-nav button',host).forEach(b=>b.disabled=true);
   $('#mat-info',host).innerHTML=loading();
  }
  try{
   const resp=await apiGet(C.materials(f,query,target));
   if(!alive()||seq!==token)return;
   const batch=htnCollection(resp,['materiais','material']).map(normalizedMaterial).filter(r=>r.material_id&&r.material_nome);
   const same=target>page&&items.length===batch.length&&items.every((r,i)=>r.material_id===batch[i].material_id);
   if(target>page&&(!batch.length||same)){
    last=true;render();$('#mat-info',host).textContent='Fim dos resultados.';return;
   }
   page=target;q=query;items=batch;last=false;render();
  }catch(e){
   if(!alive()||seq!==token)return;
   if(items.length){render();$('#mat-info',host).innerHTML=alertBox(e);}
   else host.innerHTML=alertBox(e);
  }
 }
 const search=()=>load(0,$('[name=q]',formEl).value.trim(),true);
 formEl.onsubmit=e=>{e.preventDefault();search();};
 state.refresh=()=>load(page,q);
 if(items.length)render();else search();
}
function materialQuantity(row,id,f,material,editing=false,previous=null){
 const session=A.session,gen=state.generation,price=I.num(editing?pick(material,['valor_item','valor'],null):material.valor);
 const count=I.num(material.material_contagem),qty=I.num(material.quantidade_solicitada);
 const title=editing?'Editar item':'Adicionar item';
 screen(title,'','bi-box-seam',workflowBack('Solicitação #'+id,'Filial '+f)+
  '<section class="mat-focus">'+materialPicture(0)+'<div class="mat-focus-text"><small>Material '+E(material.material_id)+'</small><h3>'+E(material.material_nome)+'</h3><strong>'+E(price===null?'Valor não informado':I.brl(price))+'</strong></div></section>'+
  '<form id="mat-quantity" class="panel"><div class="fields">'+field('qty','Quantidade solicitada',{type:'number',step:1,min:1,value:editing&&qty>0?qty:1})+field('count','Contagem',{type:'number',step:1,min:0,value:count!==null&&count>=0?count:'',placeholder:'Informe a contagem'})+'</div>'+
  '<div id="mat-subtotal" class="mat-subtotal"></div><button class="btn primary full" type="submit"><i class="bi bi-'+(editing?'check2':'plus-circle')+'"></i> '+(editing?'Salvar alterações':'Adicionar item')+'</button></form>');
 const fm=$('#mat-quantity'),active=()=>A.session===session&&current(gen)&&fm.isConnected;
 const back=()=>editing?materialDetail(row,f,false):materialPicker(row,id,f,previous);
 $('#workflow-back').onclick=back;
 mountMaterialPhotos($('.mat-focus'),[material],f,true);
 const amount=$('[name=qty]',fm);
 function total(){
  $('#mat-subtotal').textContent=price!==null&&Number.isSafeInteger(amount.valueAsNumber)&&amount.valueAsNumber>0?'Subtotal de '+I.brl(price*amount.valueAsNumber):'';
 }
 amount.oninput=total;total();
 let saving=false;
 fm.onsubmit=async e=>{
  e.preventDefault();
  if(saving||!active()||!fm.reportValidity()||!materialEditable(row))return;
  if(price===null){toast('Valor do material não disponível. Atualize o item.');return;}
  if(!confirm(editing?'Salvar a quantidade e a contagem deste item?':'Adicionar '+amount.value+' unidade(s) deste material à solicitação?'))return;
  saving=true;const submit=$('button[type=submit]',fm),backBtn=$('#workflow-back');
  submit.disabled=backBtn.disabled=true;
  try{
   const p=fd(fm);
   const body=C.movementItem(id,{...material,valor:price},p.qty,p.count);
   const result=await pageResponse(A.post('/alm_mov_itens_new',body));
   writeResult(result.data);
   if(![200,201].includes(result.status))throw Error('A gravação do item não foi confirmada. Confira a solicitação.');
   if(active()){toast(editing?'Item atualizado.':'Item adicionado.');materialDetail(row,f,false);}
  }catch(err){if(active())toast(err);}
  finally{saving=false;submit.disabled=backBtn.disabled=false;}
 };
 state.refresh=()=>{if(!saving)back();};
}

function expenseScreen(){screen('Despesas de Viagem','Crie e acompanhe suas despesas.','bi-briefcase','<div class="panel"><button id="expense-new" class="btn primary full"><i class="bi bi-plus-circle"></i> Nova despesa</button></div><div id="result"></div>');const host=$('#result'),gen=state.generation;const load=async()=>{host.innerHTML=loading();try{const list=rows(await apiGet(C.expenses(userId())));if(current(gen))records(host,list,{profile:'expense',titleKeys:['obs','descricao','id'],fields:['id','status','data_solicitacao','usu_unidade','valor_total'],actions:[{id:'edit',title:'Abrir despesa',click:expenseDetail}]})}catch(e){if(current(gen))host.innerHTML=alertBox(e)}};state.refresh=load;load();$('#expense-new').onclick=async()=>{if(!confirm('Criar uma nova despesa em digitação?'))return;try{const r=unwrap(await apiPost('/desp_viagem',C.expenseNew(userId(),filial())));expenseDetail(r)}catch(e){toast(e.message)}};}
async function expenseDetail(r){const id=pick(r,['id','despesa_id']);if(!id){toast('A despesa não retornou ID.');return}const m=modal('Despesa #'+id,'<form id="expense-form">'+field('obs','Descrição / observação',{type:'textarea',value:pick(r,['obs','descricao']),required:false,wide:true})+field('dep','Código do departamento',{value:pick(r,['usu_departamento'],user().department),wide:true})+'<div class="form-actions"><button type="submit" class="btn secondary">Salvar</button><button id="expense-send" type="button" class="btn primary">Enviar</button></div></form><div id="expense-items">'+loading()+'</div><div class="form-actions"><button id="expense-add" class="btn secondary">Adicionar item</button><button id="expense-cancel" class="btn danger">Cancelar despesa</button></div>');
 const load=async()=>{try{records($('#expense-items',m),rows(await apiGet(C.expenseItems(id))),{profile:'expense-item',titleKeys:['descricao'],fields:['seq','plano_contas','valor','data'],actions:[{id:'remove',title:'Excluir item',danger:true,click:async item=>{if(confirm('Excluir item?')){await A.delete(C.expenseItemDelete(id,item.seq));load()}}}]});}catch(e){$('#expense-items',m).innerHTML=alertBox(e)}};load();const save=async send=>{const form=$('#expense-form',m);if(!form.reportValidity()||send&&!confirm('Enviar esta despesa para aprovação?'))return;const p=fd(form);try{await apiPost('/desp_viagem',C.expenseSave({...r,id,data_solicitacao:r.data_solicitacao||C.now()},userId(),filial(),p.obs,p.dep,send));toast(send?'Despesa enviada.':'Despesa salva.');if(send){closeModal();state.refresh?.()}}catch(e){toast(e.message)}};$('#expense-form',m).onsubmit=e=>{e.preventDefault();save(false)};$('#expense-send',m).onclick=()=>save(true);$('#expense-add',m).onclick=()=>expenseItemForm(r,id);$('#expense-cancel',m).onclick=async()=>{if(!confirm('Cancelar despesa '+id+'?'))return;try{await A.delete(C.expenseDelete(id));closeModal();state.refresh?.()}catch(e){toast(e.message)}};}
async function expenseItemForm(row,id){const m=modal('Adicionar item',loading());try{const plans=rows(await apiGet(C.q('/plano_contabil',[['planoconta_id in (316,335,318,314)',undefined]])));const list=plans.map(p=>({value:pick(p,['planoconta_id','id']),label:pick(p,['planoconta_descr','descricao','nome'],'Conta '+pick(p,['planoconta_id','id']))})).filter(p=>p.value!=='');if(!list.length)throw Error('Nenhuma conta contábil retornada.');m.innerHTML='<form id="expense-item-form"><div class="fields">'+field('plan','Plano de contas',{options:list,wide:true})+field('valor','Valor',{type:'number',min:.01,step:.01})+field('data','Data',{type:'date',value:today()})+field('desc','Descrição',{wide:true})+field('photo','Foto do comprovante',{type:'file',required:false,capture:'environment',wide:true})+'</div><div class="form-actions"><button class="btn primary">Salvar item</button><button type="button" class="btn secondary" id="expense-back">Voltar</button></div></form>';$('#expense-back',m).onclick=()=>expenseDetail(row);$('#expense-item-form',m).onsubmit=async e=>{e.preventDefault();const p=fd(e.target);try{const image=p.photo?.size?await toBase64(p.photo):'';await apiPost('/desp_viagem_itens',C.expenseItem(id,p.plan,p.valor,p.desc,p.data,image));toast('Item salvo.');expenseDetail(row)}catch(err){toast(err.message)}};}catch(e){m.innerHTML=alertBox(e)+'<button class="btn secondary" id="expense-back">Voltar</button>';$('#expense-back',m).onclick=()=>expenseDetail(row)}}
function flowScreen(){
 screen('Fluxo de Pagamentos','Consulte contratos e parcelas por vencimento.','bi-cash-stack',form(dates(today(),today())+field('dep','Departamento',{value:user().departmentName||'',wide:true})+field('id','ID do contrato',{required:false})+field('tipo','Tipo',{value:'TODOS'})));
 const f=routeForm(async(p,host,valid)=>{const list=rows(await apiGet(C.finance(userId(),p.data_i,p.data_f,p.dep,p.id,p.tipo)));if(valid())records(host,list,{profile:'payment',titleKeys:['fornecedor','favorecido','descricao','contrato_id','id'],fields:['contrato_id','id','dep_nome','tipo','data_vencimento','valor_total','status'],actions:[{id:'parc',title:'Parcelas',click:r=>paymentDetails(r)}]});});
 const gen=state.generation;apiGet(C.q('/departamento_usuario',[['id',userId()]])).then(data=>{if(!current(gen))return;const list=rows(data).map(r=>({value:pick(r,['dep_nome','departamento','nome','descricao']),label:pick(r,['dep_nome','departamento','nome','descricao'])})).filter(x=>x.value);if(list.length){const el=$('[name=dep]',f),select=document.createElement('select');select.name='dep';select.required=true;select.innerHTML=opts(list,list[0].value);el.replaceWith(select);}}).catch(()=>{});
}
async function paymentDetails(r){const id=pick(r,['contrato_id','id','fluxo_id']);if(!id){toast('Contrato sem ID.');return}const m=modal('Parcelas do contrato '+id,loading());try{const list=rows(await apiGet(C.financeDetails(id)));m.innerHTML='<div id="parcel-list"></div>';records($('#parcel-list',m),list,{profile:'parcel',titleKeys:['descricao','cp_parcela','contrato_id'],fields:['cp_parcela','cp_dt_vencimento','cp_valor','calc_valor_pagar','sol_status','tipo'],actions:[{id:'approve',title:'Aprovar parcela',click:async item=>{const fields=['id_status','tipo','valor_total','contrato_id','cp_parcela','sol_status','cp_dt_vencimento','cp_valor','calc_valor_pagar'];const merged={...r,...item};if(fields.some(k=>merged[k]===undefined||merged[k]===null)){toast('Faltam informações para aprovar esta parcela.');return}if(!confirm('Aprovar a parcela '+merged.cp_parcela+' do contrato '+merged.contrato_id+'?'))return;const body=Object.fromEntries(fields.map(k=>[k,merged[k]]));try{await apiPost('/fluxopagamentos/aprova_parcela',body);toast('Parcela aprovada.');paymentDetails(r)}catch(e){toast(e.message)}}}]});}catch(e){m.innerHTML=alertBox(e)}}
function docScreen(){screen('HTNDoc','Movimentos por data e envio de comprovantes.','bi-file-earmark-text',form(branchField()+field('data','Data do movimento',{type:'date',value:today()})));routeForm(async(p,host,valid)=>{const list=rows(await apiGet(C.htnDoc(p.filial,p.data)));if(valid())records(host,list,{profile:'doc',titleKeys:['historico','descricao','id_htn','filial'],fields:['id_htn','filial','data','status','valor'],actions:[{id:'photo',title:'Comprovantes',icon:'bi-camera',click:r=>docPhotos(r,p.filial)}]});});}
function docPhotos(r,f){const id=pick(r,['id_htn','id']);f=pick(r,['filial','filial_cod'],f);if(!id){toast('Documento sem ID.');return}let photos=[];const m=modal('Comprovantes #'+id,'<p class="note">Selecione as fotos do movimento. O envio será confirmado antes de substituir os anexos anteriores.</p><div id="doc-images" class="image-list"></div><button id="doc-add" class="btn secondary"><i class="bi bi-camera"></i> Adicionar foto</button><button id="doc-send" class="btn primary">Enviar comprovantes</button>');const draw=()=>{$('#doc-images',m).innerHTML=photos.map((p,i)=>'<div><img alt="Foto '+(i+1)+'" src="data:image/jpeg;base64,'+E(p)+'"><button class="btn small secondary" data-remove="'+i+'">Remover</button></div>').join('');$$('[data-remove]',m).forEach(b=>b.onclick=()=>{photos.splice(Number(b.dataset.remove),1);draw()})};$('#doc-add',m).onclick=()=>{const input=document.createElement('input');input.type='file';input.accept='image/*';input.setAttribute('capture','environment');input.onchange=async()=>{try{photos.push(await toBase64(input.files[0]));draw()}catch(e){toast(e.message)}};input.click()};$('#doc-send',m).onclick=async()=>{if(!photos.length){toast('Selecione ao menos uma foto.');return}if(!confirm('Enviar '+photos.length+' foto(s) e substituir anexos anteriores deste movimento?'))return;const b=$('#doc-send',m);b.disabled=true;try{await apiPost(C.docStart(f,id),{});for(let i=0;i<photos.length;i++)await apiPost(C.docItem(f,id),{id:Number(C.num(id)),file:photos[i],ordem:i+1});await apiPost(C.docFinish(userId(),id),{});toast('Comprovantes enviados.');closeModal();state.refresh?.()}catch(e){toast('Envio não concluído: '+e.message)}finally{b.disabled=false}};}
// A nova base e seus blocos são gravados numa única transação.
// Uma leitura nunca mistura produtos de duas atualizações diferentes.
function bipDatabase(key,value){
 const reading=value===undefined;
 return new Promise((resolve,reject)=>{
  let open,db,tx,finished=false;
  const timeout=setTimeout(()=>{try{tx?.abort();}catch{}end(Error('Tempo esgotado no armazenamento local.'));},16000);
  function end(err,result){
   if(finished)return;
   finished=true;clearTimeout(timeout);db?.close();
   if(err)reject(err);else resolve(result??[]);
  }
  try{
   if(!window.indexedDB)throw Error('Armazenamento indisponível.');
   open=indexedDB.open('HTN-BIP-29',1);
  }catch(e){end(e);return;}
  open.onupgradeneeded=()=>open.result.createObjectStore('records');
  open.onerror=()=>end(open.error);
  open.onblocked=()=>end(Error('Banco local em uso.'));
  open.onsuccess=()=>{
   db=open.result;
   if(finished){db.close();return;}
   db.onversionchange=()=>db.close();
   try{
    tx=db.transaction('records',reading?'readonly':'readwrite');
    const store=tx.objectStore('records'),first=store.get(key);
    let result,issue;
    const blockKey=n=>key+'.part.'+n;
    tx.onabort=()=>end(issue||tx.error||Error('Falha ao salvar a base.'));
    tx.oncomplete=()=>end(issue,result);
    first.onsuccess=()=>{
     try{
      const previous=first.result,oldParts=previous?.segmented===true?previous.parts:0;
      if(reading){
       if(!oldParts){result=previous;return;}
       if(!Number.isInteger(oldParts)||oldParts>10000)throw Error('Índice local inválido.');
       result={when:previous.when,items:[]};
       for(let i=0;i<oldParts;i++){
        const get=store.get(blockKey(i));
        get.onsuccess=()=>{
         if(!Array.isArray(get.result))issue=Error('Faltam produtos na base local.');
         else for(const p of get.result)result.items.push(p);
         if(i===oldParts-1&&result.items.length!==previous.count)issue=Error('Base local incompleta.');
        };
       }
       return;
      }
      let parts=0;
      if(key.endsWith('.cache')&&Array.isArray(value?.items)){
       for(let start=0;start<value.items.length;start+=500)
        store.put(value.items.slice(start,start+500),blockKey(parts++));
       if(parts)store.put({segmented:true,parts,count:value.items.length,when:value.when},key);
       else store.put(value,key);
      }else store.put(value,key);
      for(let i=parts;i<oldParts;i++)store.delete(blockKey(i));
     }catch(e){issue=e;try{tx.abort();}catch{end(e);}}
    };
   }catch(e){end(e);}
  };
 });
}
async function bipStore(key,value){
 // Manter uma alternativa para WebViews sem IndexedDB.
 const local='htn.local.'+key;
 let saved=null;
 try{saved=localStorage.getItem(local);}catch{}
 if(value===undefined&&saved!==null)return JSON.parse(saved);
 try{
  const result=await bipDatabase(key,value);
  if(value!==undefined&&saved!==null)localStorage.removeItem(local);
  return result;
 }catch(e){
  if(value===undefined){
   try{return JSON.parse(localStorage.getItem(key)||'[]');}catch{throw e;}
  }
  localStorage.setItem(local,JSON.stringify(value));
 }
}

function campaignType(row){
 const type=I.text(pick(row,['tipo','tipo_campanha'])).toUpperCase();
 return type==='P'||type.startsWith('PROMO')?'P':'B';
}
const campaignId=r=>I.text(pick(r,campaignType(r)==='B'?['codigo','codigo_bip','id','codigo_promocao','promocao_id','seq']:['codigo','codigo_promocao','id','promocao_id','seq']));
const campaignTitle=r=>I.text(pick(r,['descricao','promocao_descr','nome']))||'Campanha '+campaignId(r);
const campaignUntil=r=>I.dateBr(pick(r,['data_final','data_fim','validade']));
const campaignTag=r=>campaignType(r)==='P'?'PROMO':'BIP';
function bipProduct(r,kind){
 const code=I.text(pick(r,['produto_codbarravenda','produto_codbarra_venda','produto_codigo_barras','produto_codbarra','produto_codbarras','produtocodbarravenda','codigo_barras','codigo_barra','cod_barras','codbarra','bip'])).replace(/\s/g,'');
 if(!/^\d{3,32}$/.test(code))return null;
 const name=I.text(pick(r,['produto_descr','produto_descricao','descricao','nome']))||'Produto '+code;
 const offer=I.num(pick(r,['listaitem_prpromocao','listaitem_prpromo','vr_vista','preco_promocional','valor_por','valor_vista'],null));
 const regular=I.num(pick(r,['listaitem_prvenda','valor_de','preco_venda','preco_anterior'],null));
 return {code,name,offer,regular,kind:r.tipo?campaignType(r):kind};
}
function bipMailPayload(items,email,uid=userId()){
 const byPrice=new Map();
 for(const item of items){
  const {regular,offer,quantidade}=item;
  if(![regular,offer].every(v=>Number.isFinite(v)&&v>=0)||!Number.isSafeInteger(quantidade)||quantidade<1)
   throw Error('Confira os preços e as quantidades das etiquetas antes de enviar.');
  const code=JSON.stringify([regular,offer]);
  if(!byPrice.has(code))byPrice.set(code,{vr_vista:offer,valor_de:regular,quantidade:0});
  byPrice.get(code).quantidade+=quantidade;
 }
 const listHelper=Array.from(byPrice.values());
 if(!listHelper.length)throw Error('Nenhuma etiqueta coletada.');
 return {listaEtiqueta:{listaEtiqueta:{ownsObjects:true,listHelper}},mail:{mail_id:0,data:C.now(),mail_assunto:'HTN MOBILE - Etiquetas Bip Liquida',mail_para:String(email).trim(),mail_origem:'1',enviado:false,id_user:Number(C.uid(uid)),mail_anexo_arquivo:true,mail_pronto:true,mail_apagar_anexo:true}};
}
function bipKey(branch,part){
 return accountKey(['bip306',A.session.environment||'production',branch,part].join('.'));
}
const bipWrites=new Map();
async function bipRead(key){
 if(bipWrites.has(key))await bipWrites.get(key).catch(()=>{});
 return bipStore(key);
}
function bipWrite(key,data){
 const previous=bipWrites.get(key)||Promise.resolve();
 const op=previous.catch(()=>{}).then(()=>bipStore(key,data));
 bipWrites.set(key,op);
 const done=()=>{if(bipWrites.get(key)===op)bipWrites.delete(key);};
 op.then(done,done);
 return op;
}
function bipScreen(reopen=false){
 screen('Bip Liquida','Consulte as campanhas da filial para começar.','bi-tags','<form id="bip-filter" class="panel"><div class="fields">'+branchField()+'</div><button type="submit" class="btn primary full" aria-haspopup="dialog" style="margin-top:12px"><i class="bi bi-search"></i> Consultar campanhas</button></form>');
 const f=$('#bip-filter'),open=$('button[type=submit]',f),gen=state.generation,session=A.session;
 let seq=0;
 async function load(){
  if(!current(gen)||!f.isConnected||!f.reportValidity())return;
  let branch;
  try{branch=fd(f).filial;}catch(e){toast(e);return;}
  const key=bipKey(branch,'campaigns'),token=++seq;
  const m=modal('Selecionar campanha','<div id="bip-results" aria-live="polite"></div>');
  const shell=$('#modal'),card=$('.modal-card',shell),host=$('#bip-results',m);
  const active=()=>current(gen)&&A.session===session&&token===seq&&host.isConnected&&!shell.hidden;
  shell.classList.add('campaign-picker');
  card.setAttribute('role','dialog');card.setAttribute('aria-modal','true');card.setAttribute('aria-labelledby','modal-title');
  m.scrollTop=0;
  open.disabled=true;
  function onKey(e){
   if(!active())return;
   if(e.key==='Escape'){e.preventDefault();closeModal();return;}
   if(e.key!=='Tab')return;
   const focusable=$$('button:not([disabled]),input',card).filter(n=>n.getClientRects().length);
   const first=focusable[0],end=focusable[focusable.length-1];
   if(e.shiftKey&&first===document.activeElement){e.preventDefault();end?.focus();}
   else if(!e.shiftKey&&end===document.activeElement){e.preventDefault();first?.focus();}
  }
  // O botão Voltar do WebView navega no histórico da página.
  let pushed=false;
  const marker='campanha.'+Date.now()+'.'+token;
  function onBack(){
   if(!active()||history.state?.htnCampaign===marker)return;
   pushed=false;closeModal();
  }
  try{
   history.pushState({htnCampaign:marker},'');
   pushed=true;window.addEventListener('popstate',onBack);
  }catch{}
  document.addEventListener('keydown',onKey);
  state.modalCleanup=()=>{
   window.removeEventListener('popstate',onBack);
   if(pushed&&history.state?.htnCampaign===marker){try{history.back();}catch{}}
   seq++;document.removeEventListener('keydown',onKey);
   shell.classList.remove('campaign-picker');
   for(const name of ['role','aria-modal','aria-labelledby'])card.removeAttribute(name);
   open.disabled=false;
   if(f.isConnected)open.focus({preventScroll:true});
  };
  $('#modal-close').focus({preventScroll:true});
  host.innerHTML=loading('Consultando a filial '+branch+'…');
  try{
   let list,offline=false;
   try{
    const data=await apiGet(C.bipPromos(branch),{timeout:14000});
    if(!active())return;
    list=htnCollection(data,['promocoes','campanhas','promocao_bip']).filter(r=>campaignId(r));
    list.sort((a,b)=>campaignId(b).localeCompare(campaignId(a),'pt-BR',{numeric:true}));
    bipWrite(key,list.map(r=>({tipo:campaignType(r),codigo:campaignId(r),descricao:campaignTitle(r),data_final:pick(r,['data_final','data_fim','validade'])}))).catch(()=>{});
   }catch(err){
    if(!active())return;
    if(!['network','timeout'].includes(err.kind)&&!(err.status>=500))throw err;
    list=await bipRead(key);
    if(!Array.isArray(list)||!list.length)throw err;
    offline=true;
   }
   if(!active())return;
   host.innerHTML='<div class="campaign-summary"><span><i class="bi bi-shop"></i> Filial '+E(branch)+'</span><small>'+list.length+(list.length===1?' campanha':' campanhas')+'</small></div>'+
    (offline?'<p class="note">Sem conexão. Confira a validade das campanhas salvas antes de coletar.</p>':'')+
    (list.length>4?'<label class="campaign-search"><i class="bi bi-search"></i><input type="search" id="bip-filter-text" aria-label="Filtrar campanhas" placeholder="Nome ou código" autocomplete="off"></label>':'')+
    '<div class="bip-campaigns">'+list.map((r,i)=>{
     const end=campaignUntil(r);
     return '<button type="button" class="bip-campaign-card" data-bip-campaign="'+i+'"><span class="bip-campaign-icon"><i class="bi bi-tags"></i></span><span><small><b class="bip-tag kind-'+campaignType(r)+'">'+campaignTag(r)+'</b> '+E(campaignId(r))+'</small><strong>'+E(campaignTitle(r))+'</strong>'+(end?'<small>Até '+E(end)+'</small>':'')+'</span><i class="bi bi-chevron-right"></i></button>';
    }).join('')+'</div>'+(list.length?'<p class="note" id="campaign-empty" hidden>Nenhuma campanha com esse nome ou código.</p>':empty('Nenhuma campanha disponível nesta filial.'));
   const buttons=$$('[data-bip-campaign]',host),filter=$('#bip-filter-text',host);
   if(filter)filter.oninput=()=>{
    const needle=filter.value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    let hits=0;
    buttons.forEach((btn,i)=>{
     const row=list[i],text=[campaignTag(row),campaignTitle(row),campaignId(row)].join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
     btn.hidden=!text.includes(needle);if(!btn.hidden)hits++;
    });
    $('#campaign-empty',host).hidden=!!hits;
   };
   buttons.forEach((btn,i)=>btn.onclick=()=>{
    if(!active())return;
    try{
     if(fd(f).filial!==branch){closeModal();load();return;}
     closeModal();
     bipCampaign(branch,list[i],offline).catch(toast);
    }catch(e){toast(e);}
   });
  }catch(e){
   if(!active())return;
   host.innerHTML=alertBox(e,'Não foi possível consultar as campanhas')+'<button type="button" class="btn secondary full" id="retry-campaigns">Tentar de novo</button>';
   $('#retry-campaigns',host).onclick=()=>{closeModal();load();};
  }
 }
 f.onsubmit=e=>{e.preventDefault();if(!open.disabled)load();};
 state.refresh=()=>{if($('#modal').hidden)load();};
 if(reopen===true)load();
}
const bipSending=new Map();
async function bipCampaign(f,r,offline=false){
 const promo=campaignId(r),kind=campaignType(r),branch=selectedBranch(f,false),session=A.session,gen=state.generation;
 C.bipList(branch,promo,1,kind);
 const key=bipKey(branch,kind+'.'+promo),cacheKey=key+'.cache',draftKey=key+'.draft';
 let cache=[],index=new Map(),items=[],syncing=false,sending=false,ready=false;
 const end=campaignUntil(r);
 screen('Bip Liquida','','bi-tags',workflowBack(campaignTitle(r),campaignTag(r)+' '+promo+' · Filial '+branch+(end?' · Até '+end:''))+`
  <div class="workflow-metrics"><div><small>Produtos na base</small><strong id="bip-base-count">—</strong></div><div><small>Etiquetas coletadas</small><strong id="bip-qty-count">—</strong></div></div>
  <section class="panel bip-operation">
   <div class="bip-sync"><span class="note" role="status" id="bip-progress">Abrindo a base…</span><button type="button" class="btn secondary small" id="bip-update" disabled><i class="bi bi-arrow-repeat"></i> Atualizar base</button></div>
   <div id="bip-sync-skeleton" aria-hidden="true"><span class="htn-sk htn-sk-line full"></span><span class="htn-sk htn-sk-line short"></span></div>
   <button type="button" class="btn small secondary full" id="bip-stop" hidden>Cancelar atualização</button>
   <div id="bip-sync-result" role="status" hidden></div>
   <details id="bip-report" hidden><summary>Detalhes da atualização</summary><p id="bip-report-text"></p></details>
   <label class="bip-switch"><input type="checkbox" id="bip-collect" checked>Registrar etiquetas para e-mail</label>
   <form id="bip-code-form">
    <label class="field" for="bip-code">Código de barras</label>
    <div class="bip-input"><input id="bip-code" type="text" inputmode="numeric" maxlength="32" autocomplete="off" enterkeyhint="go" placeholder="Bipe ou digite o código" required disabled>
    <button type="button" class="icon-btn" id="bip-scan" aria-label="Ler código com a câmera" disabled><i class="bi bi-camera"></i></button></div>
    <button class="btn primary full" id="bip-add" type="submit" disabled><i class="bi bi-upc-scan"></i> Coletar etiqueta</button>
   </form>
   <div id="bip-feedback" role="status" aria-live="polite"></div>
   <details class="bip-by-name"><summary>Buscar por descrição</summary>
    <form id="bip-find" class="workflow-search"><input id="bip-description" placeholder="Nome do produto" aria-label="Nome do produto" autocomplete="off" required><button class="btn secondary small" type="submit" disabled><i class="bi bi-search"></i> Buscar</button></form><div id="bip-find-results"></div>
   </details>
  </section>
  <div class="workflow-section"><h3>Itens coletados</h3><button id="bip-clear" type="button" class="btn secondary small" disabled><i class="bi bi-trash"></i> Limpar</button></div>
  <p class="note" id="bip-storage" role="status" hidden></p><div id="bip-collected"></div>
  <section class="panel bip-delivery"><form id="bip-send-form">${field('mail','E-mail para as etiquetas',{value:user().email||'',type:'email',wide:true})}<button id="bip-mail" type="submit" class="btn primary full" disabled><i class="bi bi-envelope"></i> Enviar etiquetas</button></form><div role="status" id="bip-sent"></div></section>`);
 const host=$('#bip-collected'),alive=()=>A.session===session&&current(gen)&&host.isConnected;
 const progress=$('#bip-progress'),inp=$('#bip-code'),check=$('#bip-collect'),feedback=$('#bip-feedback'),found=$('#bip-find-results'),sent=$('#bip-sent'),storage=$('#bip-storage');
 const count=()=>items.reduce((n,x)=>n+x.quantidade,0);
 const busy=()=>!ready||syncing||sending;
 const canRead=()=>!busy()&&cache.length>0;
 const displayPrice=x=>'<div class="bip-label-price">'+(x.regular==null?'':'<del>'+E(I.brl(x.regular))+'</del>')+'<strong>'+E(x.offer==null?'Preço promocional indisponível':I.brl(x.offer))+'</strong></div>';
 $('#workflow-back').onclick=()=>{if(!sending)bipScreen(true);};
 const toggle=()=>{
  if(!alive())return;
  $('#bip-sync-skeleton').hidden=ready&&!syncing;$('#bip-update').disabled=busy();$('#workflow-back').disabled=sending;
  for(const ctrl of [inp,$('#bip-scan'),$('#bip-add'),$('#bip-find button'),$('#bip-description')])ctrl.disabled=!canRead();
  $('#bip-mail').disabled=$('#bip-clear').disabled=busy()||!items.length;
  $$('button',host).forEach(b=>{b.disabled=busy()||b.hasAttribute('data-bip-dec')&&items[Number(b.dataset.bipDec)].quantidade<=1;});
  check.disabled=busy();$('#bip-add').innerHTML='<i class="bi bi-upc-scan"></i> '+(check.checked?'Coletar etiqueta':'Consultar preço');
 };
 function draw(){
  if(!alive())return;
  $('#bip-base-count').textContent=I.pt(cache.length,0);$('#bip-qty-count').textContent=I.pt(count(),0);
  host.innerHTML=items.length?items.map((x,i)=>'<article class="bip-label-card"><div class="bip-label-main"><span class="workflow-label">'+E(x.code)+'</span><strong>'+E(x.name)+'</strong>'+displayPrice(x)+'</div><div class="bip-stepper"><button type="button" data-bip-dec="'+i+'" aria-label="Diminuir quantidade"><i class="bi bi-dash"></i></button><strong>'+x.quantidade+'</strong><button type="button" data-bip-inc="'+i+'" aria-label="Aumentar quantidade"><i class="bi bi-plus"></i></button><button type="button" data-bip-del="'+i+'" aria-label="Excluir item" class="bip-delete"><i class="bi bi-trash"></i></button></div></article>').join(''):'<p class="bip-none">Nenhuma etiqueta coletada.</p>';
  toggle();
 }
 function warnStore(msg){if(alive()){storage.textContent=msg;storage.hidden=false;}}
 function save(){
  const data=items.map(x=>({...x}));
  return bipWrite(draftKey,data).catch(()=>warnStore('O aparelho não salvou o rascunho. Mantenha a tela aberta até o envio.'));
 }
 host.onclick=e=>{
  const b=e.target.closest('button');if(!b||busy())return;
  const i=Number(b.dataset.bipInc??b.dataset.bipDec??b.dataset.bipDel),x=items[i];if(!x)return;
  if(b.hasAttribute('data-bip-del'))items.splice(i,1);
  else x.quantidade=Math.max(1,x.quantidade+(b.hasAttribute('data-bip-inc')?1:-1));
  save();draw();feedback.innerHTML='';
 };
 check.onchange=()=>{feedback.innerHTML='';toggle();};
 function setCache(data){
  cache=data.items;index=new Map(cache.map(item=>[item.code,item]));
  progress.textContent=cache.length?'Atualizada em '+I.dateBr(data.when)+(offline?' · Base local':''):'Nenhum produto nesta campanha.';
  found.innerHTML='';feedback.innerHTML='';
 }
 let seq=0;
 const details=$('#bip-report'),log=$('#bip-report-text'),feedbackLine=$('#bip-sync-result'),cancel=$('#bip-stop');
 const report=(summary,lines,problem=false)=>{
  if(!alive())return;
  feedbackLine.hidden=false;feedbackLine.textContent=summary;feedbackLine.classList.toggle('issue',problem);
  details.hidden=false;log.textContent=['Filial '+branch+' · '+campaignTag(r)+' '+promo,...lines].join('\n');
 };
 async function sync(){
  if(busy()||!alive())return;
  const serial=++seq,active=()=>alive()&&serial===seq;
  syncing=true;toggle();cancel.hidden=false;cancel.disabled=false;
  feedbackLine.hidden=details.hidden=true;details.open=false;
  const fresh=new Map(),seenPages=new Set();
  let page=1,read=0,ignored=0,duplicates=0,attempt=0,lastStatus=null,loadedPages=0,expected=null,confirmedEmpty=false;
  function summary(){
   return ['Página solicitada '+page+' · HTTP '+(lastStatus??'sem resposta'),
    ...(confirmedEmpty?['Primeira página vazia na primeira consulta.']:[]),'Páginas com dados '+loadedPages,'Linhas recebidas '+read,
    'Produtos únicos '+fresh.size,'Sem código '+ignored+' · Repetidos '+duplicates];
  }
  const label=()=>{
   if(!active())return;
   progress.textContent='Página '+page+(expected?' de '+expected:'')+' · '+I.pt(fresh.size,0)+' produtos'+(attempt>1?' · Tentativa '+attempt:'');
  };
  cancel.onclick=()=>{
   if(!active())return;
   seq++;syncing=false;cancel.hidden=true;toggle();
   progress.textContent=cache.length?'Base anterior mantida.':'Atualização cancelada.';
   report('Atualização cancelada. Nenhum produto foi substituído.',summary());
  };
  try{
   for(;;){
    if(!active())return;
    let response;
    lastStatus=null;
    for(attempt=1;attempt<=2;attempt++){
     label();
     try{
      const path=C.bipList(branch,promo,page,kind);
      response=await pageResponse(A.get(path,{timeout:42000,headers:{'Cache-Control':'no-cache','Pragma':'no-cache'}}));
      break;
     }catch(e){
      if(!active())return;
      lastStatus=e.status||null;
      const noData=emptyCollectionMessage(e.response)||emptyCollectionMessage(e.response?.Result||e.response?.message||e.response?.Mensagem);
      if([400,404].includes(e.status)&&noData){response={data:[],status:e.status};break;}
      if(attempt===2||(!['network','timeout'].includes(e.kind)&&![408,500,502,503,504].includes(e.status)))throw e;
      await pageResponse(new Promise(resolve=>setTimeout(resolve,600)));
      if(!active())return;
     }
    }
    if(!active())return;
    lastStatus=response.status;
    if(response.status===304)throw Error('O serviço não forneceu uma cópia atual da base.');
    const raw=response.data;
    if(raw&&typeof raw==='object'&&!Array.isArray(raw)){
     const meta=normalizedKeys(raw);
     const pages=Number(pick(meta,['total_paginas','totalpages','total_pages','totalpaginas'],0));
     if(Number.isSafeInteger(pages)&&pages>0)expected=pages;
    }
    const data=htnCollection(raw,['lista_promocao_bip','listapromocaobip','promocao_bip','produtos','products','lista_produtos']);
    if(!data.length){
     if(page===1&&!confirmedEmpty&&lastStatus>=200&&lastStatus<300){
      confirmedEmpty=true;
      progress.textContent='Primeira página vazia. Consultando a campanha novamente…';
      await new Promise(resolve=>setTimeout(resolve,700));
      continue;
     }
     if(expected&&page<=expected)throw Error('Faltaram páginas na resposta da campanha.');
     break;
    }
    const batch=data.map(row=>bipProduct(row,kind)).filter(Boolean);
    const pageKey=batch.length?'barcode:'+JSON.stringify(batch.map(row=>row.code)):
     'empty:'+JSON.stringify(data.map(row=>[row.marca_cod,row.produto_cod,row.produto_descr]));
    if(!batch.length){
     if(!data.some(row=>'produto_codbarravenda' in row||'produto_descr' in row||'produto_cod' in row)){
      if(data.length===1&&emptyCollectionMessage(data[0].result||data[0].message||data[0].mensagem))break;
      throw Error('O formato dos produtos não foi reconhecido.');
     }
    }
    if(seenPages.has(pageKey)){
     if(expected&&page<=expected)throw Error('A mesma página foi retornada duas vezes.');
     if(!fresh.size)throw Error('O serviço repetiu uma página sem produtos válidos.');
     throw Error('O serviço repetiu a página de produtos. A lista pode estar incompleta.');
    }
    seenPages.add(pageKey);
    read+=data.length;ignored+=data.length-batch.length;loadedPages++;
    for(const item of batch){
     const old=fresh.get(item.code);
     if(old)duplicates++;
     if(!old||((old.regular==null||old.offer==null)&&item.regular!=null&&item.offer!=null))fresh.set(item.code,item);
    }
    if(expected&&page>=expected)break;
    if(page>=2000)throw Error('A lista não apresentou um final. Confira o número de páginas.');
    page++;
    await new Promise(resolve=>setTimeout(resolve,0));
   }
   if(!active())return;
   if(!fresh.size)throw Error(ignored?'Os produtos recebidos não tinham códigos de barras válidos.':'A API não enviou produtos para a filial '+branch+' na campanha '+campaignTag(r)+' '+promo+'. Confira a campanha selecionada.');
   const snapshot={items:Array.from(fresh.values()),when:C.now()};
   cancel.hidden=true;progress.textContent='Salvando '+I.pt(fresh.size,0)+' produtos…';
   let stored=true;
   try{await bipWrite(cacheKey,snapshot);}catch{stored=false;}
   if(!active())return;
   offline=false;setCache(snapshot);
   const text=I.pt(fresh.size,0)+(fresh.size===1?' produto':' produtos');
   report((stored?'Base atualizada. ':'Base em memória. ')+text+'.'+(ignored?' '+ignored+' sem código.':'')+(!stored?' Verifique o espaço livre.':''),summary(),!stored);
   if(!stored)progress.textContent='Disponível apenas nesta sessão.';
   if(items.length)warnStore('Os itens já coletados mantêm os preços da leitura original. Confira antes de enviar.');
  }catch(err){
   if(!active())return;
   const reason=err.status||err.kind?friendly(err):err.message||'Falha ao processar a base.';
   progress.textContent=cache.length?'Base anterior mantida.':'Base não atualizada.';
   report('Página '+page+(lastStatus>=400?' · HTTP '+lastStatus:'')+' — '+reason,summary(),true);
   if(!cache.length)details.open=true;
  }finally{if(active()){syncing=false;cancel.hidden=true;draw();}}
 }
 $('#bip-update').onclick=sync;state.refresh=sync;
 function showResult(x){
  if(!canRead()||!alive())return;
  const valid=[x.offer,x.regular].every(v=>Number.isFinite(v)&&v>=0);
  const add=check.checked&&valid;
  if(add){
   const old=items.find(item=>item.code===x.code&&item.regular===x.regular&&item.offer===x.offer);
   if(old)old.quantidade+=1;else items.unshift({...x,quantidade:1});
   sent.textContent='';save();draw();
  }
  const caption=add?'Etiqueta coletada':check.checked?'Preços incompletos. Etiqueta não registrada.':'Somente consulta';
  feedback.innerHTML='<div class="bip-receipt kind-'+x.kind+'"><small><i class="bi bi-'+(add?'check-circle':'info-circle')+'"></i> '+caption+'</small><strong>'+E(x.name)+'</strong><small>'+E(x.code)+'</small><div class="bip-prices"><span>Venda <b>'+E(I.brl(x.regular))+'</b></span><span>Promoção <b>'+E(I.brl(x.offer))+'</b></span></div></div>';
  bipTone(valid||!check.checked);
 }
 function lookup(raw,scanned=false){
  if(!canRead()||!alive())return;
  const code=String(raw||'').trim();
  inp.value='';
  const shortened=code.length>=5?code.slice(0,-2):'';
  const valid=/^\d{3,32}$/.test(code);
  // A etiqueta HTN inclui dois dígitos finais. Também aceitamos o código da base sem o sufixo.
  const match=valid&&((scanned&&index.get(shortened))||index.get(code)||index.get(shortened));
  if(!match){
   feedback.innerHTML='<div class="bip-miss"><i class="bi bi-exclamation-circle"></i> '+(valid?'O código '+E(code)+' não faz parte desta campanha.':'Digite um código numérico válido.')+'</div>';
   bipTone(false);
  }else showResult(match);
  if(!scanned)inp.focus({preventScroll:true});
  feedback.scrollIntoView({block:'nearest'});
 }
 $('#bip-code-form').onsubmit=e=>{e.preventDefault();lookup(inp.value);};
 $('#bip-scan').onclick=()=>{if(canRead())bipCamera(code=>lookup(code,true));};
 $('#bip-find').onsubmit=e=>{
  e.preventDefault();if(!canRead())return;
  const term=keyText($('#bip-description').value);if(!term){found.innerHTML='';return;}
  const results=cache.filter(x=>keyText(x.name).includes(term)||x.code.includes(term)).slice(0,41);
  found.innerHTML=results.length?results.slice(0,40).map((x,i)=>'<button type="button" class="bip-search-result" data-bip-search="'+i+'"><span><strong>'+E(x.name)+'</strong><small>'+E(x.code)+' · '+E(I.brl(x.offer))+'</small></span><i class="bi bi-'+(check.checked?'plus-circle':'search')+'"></i></button>').join('')+(results.length>40?'<p class="note">Mostrando os primeiros 40. Refine a busca.</p>':''):empty('Nenhum produto com essa descrição.');
  $$('[data-bip-search]',found).forEach(b=>b.onclick=()=>{
   if(!canRead())return;
   showResult(results[Number(b.dataset.bipSearch)]);found.innerHTML='';$('.bip-by-name').open=false;
   feedback.scrollIntoView({block:'nearest'});
  });
 };
 function keyText(s){return String(s).trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');}
 $('#bip-clear').onclick=()=>{
  if(!busy()&&items.length&&confirm('Limpar todas as etiquetas coletadas nesta campanha?')){
   items=[];save();draw();feedback.innerHTML='';
  }
 };
 $('#bip-send-form').onsubmit=async e=>{
  e.preventDefault();
  if(busy()||!items.length||!alive()||bipSending.has(draftKey))return;
  const email=$('[name=mail]',e.target).value.trim();
  if(!email||!e.target.reportValidity())return;
  let payload;
  try{payload=bipMailPayload(items,email);}catch(error){toast(error);return;}
  if(!confirm('Enviar '+count()+' etiqueta(s) para '+email+'?'))return;
  sending=true;toggle();sent.textContent='Enviando etiquetas…';
  const task=(async()=>{
   const response=await pageResponse(A.post('/etiqueta/liquida_mail',payload));
   writeResult(response.data);
   if(response.status!==201)throw Error('O servidor não confirmou o envio. Confira o e-mail antes de tentar novamente.');
   items=[];
   try{await bipWrite(draftKey,[]);}catch{warnStore('O envio foi confirmado, mas o rascunho local não foi apagado. Não reenvie estas etiquetas.');}
   if(alive()){feedback.innerHTML='';sent.textContent='Envio de etiquetas confirmado.';toast('Etiquetas enviadas.');}
  })();
  bipSending.set(draftKey,task);
  try{await task;}catch(error){if(alive())sent.textContent=friendly(error)+' A coleta foi mantida.';}
  finally{bipSending.delete(draftKey);sending=false;if(alive())draw();}
 };
 try{
  if(bipSending.has(draftKey))await bipSending.get(draftKey).catch(()=>{});
  const [snapshot,draft]=await Promise.all([bipRead(cacheKey),bipRead(draftKey)]);
  if(!alive())return;
  if(Array.isArray(snapshot?.items)&&snapshot.items.length)setCache(snapshot);
  if(Array.isArray(draft))items=draft.filter(x=>x?.code&&Number.isSafeInteger(x.quantidade)&&x.quantidade>0);
 }catch{warnStore('Não foi possível abrir os dados salvos neste aparelho.');}
 if(!alive())return;
 ready=true;draw();
 if(!cache.length){
  if(offline)progress.textContent='Sem produtos salvos. Conecte-se e atualize a base.';
  else await sync();
 }
}
let bipAudio;
function bipTone(ok){
 try{
  const Ctx=window.AudioContext||window.webkitAudioContext;
  if(!Ctx)return;
  const a=bipAudio||(bipAudio=new Ctx());
  if(a.state==='suspended')a.resume().catch(()=>{});
  const o=a.createOscillator(),g=a.createGain(),t=a.currentTime;
  o.frequency.value=ok?900:240;o.type=ok?'sine':'triangle';g.gain.setValueAtTime(.075,t);
  g.gain.exponentialRampToValueAtTime(.0001,t+(ok ? 0.13 : 0.27));o.connect(g);g.connect(a.destination);o.start(t);o.stop(t+.28);
 }catch{}
}
function bipCamera(receive){
 if(!navigator.mediaDevices?.getUserMedia){toast('Câmera indisponível. Use o campo de código de barras.');return;}
 const body=modal('Ler etiqueta','<div class="bip-camera"><video autoplay playsinline muted></video><span></span></div><p class="note" id="bip-camera-tip">Alinhe o código de barras na horizontal.</p>');
 const video=$('video',body),tip=$('#bip-camera-tip',body),canvas=document.createElement('canvas');
 let stream,timer,ended=false;
 const hide=()=>{if(document.hidden&&!ended)closeModal();};
 const finish=()=>{ended=true;clearTimeout(timer);document.removeEventListener('visibilitychange',hide);stream?.getTracks().forEach(t=>t.stop());video.srcObject=null;};
 state.modalCleanup=finish;
 document.addEventListener('visibilitychange',hide);
 (async()=>{
  try{
   stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false});
   if(ended||!body.contains(video)){finish();return;}
   video.srcObject=stream;await video.play();
   let detector;
   try{if(window.BarcodeDetector)detector=new BarcodeDetector();}catch{}
   let tickCount=0;
   const tick=async()=>{
    if(ended||!body.contains(video)){finish();return;}
    let value;
    if(video.readyState>=2){
     try{
      if(detector){const found=await detector.detect(video);value=found.map(x=>x.rawValue).find(x=>/^\d{3,32}$/.test(x));}
     }catch{detector=null;}
     if(ended||!body.contains(video)){finish();return;}
     if(!value&&(!detector||tickCount%3===0)){
      try{value=window.HTNBipReader(video,canvas);}catch{}
     }
     if(value&&/^\d{3,32}$/.test(value)){closeModal();receive(value);return;}
    }
    if(++tickCount===25)tip.textContent='Aproxime a câmera e deixe todo o código visível. Você também pode digitar o código.';
    timer=setTimeout(tick,200);
   };
   tick();
  }catch{if(!ended){finish();tip.textContent='Não foi possível abrir a câmera. Confira a permissão do aplicativo ou digite o código.';}}
 })();
}

function financeProductsScreen(){showQuery('Produtos financeiros','Produtos de seguro disponíveis.','bi-shield-check','<div class="field wide"><p class="note">Consulte os produtos disponíveis.</p></div>',()=>'/seguro_tipo?ativo=true',{service:'HTN_API_FRONTCAP',auto:true,records:{profile:'insurance',titleKeys:['tipo_descr','descricao','nome']}});}
const definitions=[
 ['product','Produtos','Consulta por código','bi-upc-scan',['tfrbipproduto','tfrconsultaproduto','bipproduto','consultaproduto'],productScreen],
 ['similar','Produtos','Produtos similares','bi-boxes',['tfrbipproduto','tfrbipprodutosimilar','bipproduto','produtosimilar'],similarScreen],
 ['similoo','Produtos','Similoo','bi-camera',['tfrbipproduto','tfrbipprodutosimilar','bipproduto','similoo'],similooScreen],
 ['bip','Produtos','Bip Liquida','bi-tags',['tfrbipliquida','bipliquida'],bipScreen],
 ['financial-products','Produtos','Produtos financeiros','bi-shield-check',['tfrindodontoadesao','indodontoadesao'],financeProductsScreen],
 ['sales','Indicadores','Vendas x Metas','bi-bar-chart-line',['tfrvendasxmetas','indvendasmeta','indflashvendas'],salesScreen],
 ['hour','Indicadores','Vendas por Hora','bi-clock-history',['tfrvendascomparativo','indvendashora','tfrvendashora'],()=>dashboardScreen('hour','Vendas por Hora')],
 ['hour-analytic','Indicadores','Vendas por Hora · Vendedores','bi-clock-history',['tfrvendashorasanalitico','tfrvendasanalitico','indvendashoraanalitico'],dailySalesScreen],
 ['top-products','Indicadores','Mais Vendidos','bi-bar-chart-steps',['tfrtopvendas','indtopvendas'],()=>salesProducts(false)],
 ['zero','Indicadores','Vendas Zero','bi-graph-down',['tfrvendaszero','indvendaszero'],()=>salesProducts(true)],
 ['top-sellers','Indicadores','Top Vendedores','bi-trophy',['tfrtopvendedores','indtopvendedores'],topScreen],
 ['diary','Indicadores','Diarização','bi-calendar-check',['tfrdiarizacao','inddiarizacao'],diaryScreen],
 ['nps','Experiência','NPS','bi-emoji-smile',['tfrnps','indnps'],npsScreen],
 ['pex-check','Operação','PEX · Checklist','bi-clipboard-check',['tfrcheckpex','indpexchecklist'],pexChecklist],
 ['pex-analysis','Operação','PEX · Análise','bi-clipboard-data',['tfrpexanalise','indpex'],pexAnalysisScreen],
 ['materials','Operação','Solicitação de Materiais','bi-box-seam',['tfrsolicitacaomateriais','solicitacaomateriais','almoxarifado','tfralmoxarifado'],materialScreen],
 ['expenses','Financeiro','Despesas de Viagem','bi-briefcase',['tfrdespesaviagem','despesaviagem'],expenseScreen],
 ['payments','Financeiro','Fluxo de Pagamentos','bi-cash-stack',['tfrfluxoaprovacao','fluxoaprovacao'],flowScreen],
 ['card','Financeiro','HTN Card','bi-credit-card',['tfrindcartao','indcartao'],()=>dashboardScreen('card','HTN Card')],
 ['card-activation','Financeiro','HTN Card · Ativação','bi-credit-card-2-front',['tfrindcartaoativacao','indcartaoativacao'],()=>dashboardScreen('card-approval','HTN Card · Aprovação e Ativação')],
 ['odonto','Financeiro','Adesão Odonto','bi-heart-pulse',['tfrindodontoadesao','indodontoadesao'],()=>dashboardScreen('odonto','Adesão Odonto')],
 ['doc','Documentos','HTNDoc','bi-file-earmark-text',['htndoc','htndocm'],docScreen],
 ['dashboard','Indicadores','Dashboard','bi-speedometer2',['dashboardm','dashboard','ndash','ndashsp','mdash','mdashsp'],()=>dashboardScreen('home','Dashboard')]
].map(([id,group,title,icon,aliases,render])=>({id,group,title,icon,aliases,render}));
function allowedRows(data){const list=rows(data);return list.filter(x=>x&&typeof x==='object'&&(x.telas_nome||x.telas_link||x.telas_descricao));}
function keyMatches(k,a){return k===a || k===a+'m';}
function isGrant(row,def){const ks=[row.telas_nome,row.telas_link,row.telas_descricao].map(key);return ks.some(k=>def.aliases.some(a=>keyMatches(k,a)));}
// Recognized corporate destinations only. Never attach HTN session data to Power BI.
const appHosts=new Set(['ua-appweb','ua-appweb02','ua-homolog01','apps.htn.com.br','apps2.htn.com.br','hospedagem.humanitarian.com.br','10.99.10.41']);
function allowedPanel(link){
 const u=new URL(link);
 if(!['http:','https:'].includes(u.protocol)||u.username||u.password||!(appHosts.has(u.hostname)||u.hostname==='htn.com.br'||u.hostname.endsWith('.htn.com.br')||/^10\./.test(u.hostname)||/^192\.168\./.test(u.hostname)||(u.protocol==='https:'&&u.hostname==='app.powerbi.com')))throw Error('Endereço indisponível.');
 return u;
}
const dashboardIds={
 '593f6454-76ec-44e4-810a-4a63901fff17':'home',
 '3385e716-2ff1-4d60-88fc-f696fbcf6795':'card-approval',
 'ae318798-fb76-4d76-8233-c27434ea31c9':'card-activation',
 '8c5f0cc3-5131-4c84-bd89-50de64cd97cc':'card',
 'dd97d290-59a9-4607-b288-3950f2307129':'odonto',
 'c729519e-bde0-47c7-b0c0-191ee820caa6':'hour',
 'b335f2bd-16b1-41cc-b9a2-e61b3c14ec7c':'hour-analytic'
};
function dashboardKind(u){return dashboardIds[u.pathname.split('/').filter(Boolean).at(-1)]||null;}
function authorizedPanelUrl(link){
 const u=allowedPanel(link),kind=dashboardKind(u),uid=userId(),branch=fixedBranch(),isBI=['app.powerbi.com','dashboard.htn.com.br'].includes(u.hostname)||/metabase|powerbi|\/public\/(?:dashboard|question)\//i.test(u.href);
 // Known Metabase filter names come from the version 29 dashboard contracts.
 // Keep the server path/UUID and any other server filters, but use this login's identity.
 if(kind&&kind!=='home'){
  const expected=new URL(C.dashboard(kind,{user:uid,filial:branch,regional:branch,data:today(),data_i:month(),data_f:today(),tipo:'TODOS'}));
  for(const [k,v] of expected.searchParams){if(/^(?:cod_usuario|codusuario|filial|filial_cod|filial_regional)$/.test(k)||!u.searchParams.get(k))u.searchParams.set(k,v);}
  if(!u.hash)u.hash=expected.hash;
 }
 if(u.hostname!=='app.powerbi.com'){
  for(const k of ['cod_usuario','codusuario','userId'])if(u.searchParams.has(k))u.searchParams.set(k,uid);
  for(const k of ['filial','filial_cod','filial_regional'])if(u.searchParams.has(k))u.searchParams.set(k,branch);
 }
 // Remove any previously embedded session token; only the current login can supply it.
 u.searchParams.delete('htn');
 if(isBI||!(appHosts.has(u.hostname)||u.hostname==='htn.com.br'||u.hostname.endsWith('.htn.com.br')))return u.href;
 const htn=A.session?.payload?.htn;
 if(typeof htn!=='string'&&typeof htn!=='number'||!String(htn).trim())throw Error('Entre novamente para abrir esta aplicação.');
 u.searchParams.set('htn',String(htn));u.searchParams.set('_',String(Date.now()));
 if(['ua-appweb','ua-appweb02'].includes(u.hostname)&&!/^\/AppContainer(?:React|Intranet)(?:\/|$)/i.test(u.pathname)){
  const wrapper=new URL('/AppContainerReact/',u.origin);wrapper.searchParams.set('target',u.href);wrapper.searchParams.set('_',String(Date.now()));return wrapper.href;
 }
 return u.href;
}
function webKey(row,link){const raw=JSON.stringify([row.telas_id??'',row.telas_nome??'',link]);let h=2166136261;for(const ch of raw){h=Math.imul(h^ch.charCodeAt(0),16777619);}return 'web-'+(h>>>0).toString(36);}
function addWeb(grants,row,source){
 const link=String(row.telas_link||'').trim();let u;try{u=allowedPanel(link);}catch{return false;}
 const id=webKey(row,link),title=row.telas_descricao||row.telas_nome||'Aplicação';
 if([...grants.values()].some(d=>d.row?.telas_link===row.telas_link)&&grants.has(id))return true;
 let unique=id;while(grants.has(unique))unique+='x';
 grants.set(unique,{id:unique,source,group:row.telas_grupo||'Painéis web',title,icon:'bi-window',row,render:()=>{
  try{openExternal(authorizedPanelUrl(link),title,()=>{const r=state.route;go('modules');destroyPage(pages.get(r));});}
  catch(e){screen(title,'','bi-window',alertBox(e)+'<button id="open-web" class="btn primary full">Tentar novamente</button>');$('#open-web').onclick=()=>go(unique,{fresh:true});}
 }});
 return true;
}
function cadCatalog(){return window.HTNCadastros?.specs||[];}
function cadSpec(id){return cadCatalog().find(s=>s.id===id);}
function cadAccessDiagnostic(){
 const session=A.session;if(!session?.token)return;
 const label=v=>String(v??'').replace(/https?:\/\/\S+/gi,'[endereço omitido]').replace(/[\r\n]/g,' ').slice(0,100);
 const rows=[...state.accessRows.map(row=>({row,origin:'Mobile'})),...(state.desktopAccessRows||[]).map(row=>({row,origin:'Desktop'}))].filter(({row:r})=>r&&typeof r==='object'&&(r.telas_nome||r.telas_descricao||r.telas_link)).slice(0,400);
 const entries=[...new Set(rows.map(({row:r,origin})=>{const id=String(r.telas_id??'').trim();return [origin,/^\d{1,16}$/.test(id)?'ID '+id:'',label(r.telas_nome),label(r.telas_descricao),window.HTNCadastros?.rowDenied(r)?'Não autorizado':''].filter(Boolean).join(' — ');} ))].filter(Boolean);
 const authorized=cadCatalog().filter(s=>state.grants.has(s.id)).map(s=>s.title+' · '+({mobile:'Mobile',desktop:'Desktop',local:'Ferramenta local', 'desktop-access':'Desktop · Cadastro de senhas'}[state.grants.get(s.id).source]||'Servidor'));
 const restricted=[...new Set([...state.accessRows,...(state.desktopAccessRows||[])].flatMap(r=>window.HTNCadastros?.matches(r,allowedPanel,isGrant)||[]).filter(s=>s.infra&&!window.HTNCadastros.allowedInfra(session)).map(s=>s.title))];
 const m=modal('Permissões da conta', '<section class="panel"><h3>Verificação de acessos</h3><div class="record-grid"><div class="kv"><small>Filial da conta</small><b>'+E(fixedBranch()||'—')+'</b></div><div class="kv"><small>Grupo de acesso</small><b>'+E(AR.groupLabel(A.session))+'</b></div><div class="kv"><small>Telas retornadas</small><b>'+entries.length+'</b></div><div class="kv"><small>Novos módulos encontrados</small><b>'+authorized.length+'</b></div></div><p class="note" style="margin-top:11px">Mobile: '+state.accessRows.filter(r=>r&&(r.telas_nome||r.telas_descricao||r.telas_link)).length+' tela(s). Desktop: '+E(state.desktopAccessStatus==='ok'?(state.desktopAccessRows||[]).length+' tela(s)':state.desktopAccessStatus==='error'?'consulta indisponível':'não consultado')+'. A lista não inclui senhas, tokens nem endereços.</p></section><section class="panel"><h3>Novos módulos reconhecidos</h3>'+ (authorized.length?'<div class="cad-diag-list">'+authorized.map(x=>'<p><i class="bi bi-check-circle"></i> '+E(x)+'</p>').join('')+'</div>':empty('Nenhum módulo novo foi confirmado na lista de permissões.'))+'</section>'+(restricted.length?'<section class="panel"><h3>Escopo da integração</h3><p class="note">O sistema original limita estes módulos aos grupos 6/7 nas filiais 98/99: '+E(restricted.join(', '))+'</p></section>':'')+'<section class="panel"><h3>Telas retornadas pelo servidor</h3><textarea readonly rows="9" id="cad-diag-text">'+E(entries.join('\n')||'Nenhuma tela retornada.')+'</textarea><button class="btn secondary full" id="cad-diag-copy" type="button"><i class="bi bi-copy"></i> Copiar lista</button></section>');
 const b=$('#cad-diag-copy',m);b.onclick=async()=>{const field=$('#cad-diag-text',m);try{await navigator.clipboard.writeText(field.value);toast('Lista copiada.');}catch{field.focus();field.select();try{if(document.execCommand('copy'))toast('Lista copiada.');}catch{}}};
}
function registerCadGrant(grants,spec,row,session,source='mobile',hasOfficial=false){
 const link=String(row?.telas_link||'').trim();
 if(spec.infra&&!window.HTNCadastros.allowedInfra(session))return;
 if(grants.has(spec.id)&&(grants.get(spec.id).hasOfficial||!hasOfficial))return;
 grants.set(spec.id,{...spec,row,source,hasOfficial,render:()=>{
  if(spec.kind==='robot'&&hasOfficial&&state.grants.has(spec.id)&&A.session===session){
   try{openExternal(authorizedPanelUrl(link),spec.title,()=>go('modules'));return;}catch(err){toast(err);}
  }
  renderCadModule(spec,hasOfficial,()=>{
  if(!state.grants.has(spec.id)||A.session!==session)return;
  if(spec.infra&&!window.HTNCadastros.allowedInfra(session))return;
  if(!hasOfficial)return;
  try{openExternal(authorizedPanelUrl(link),spec.title,()=>go(spec.id,{fresh:true}));}catch(err){toast(err);}
 });}});
}
function renderCadModule(spec,hasOfficial=false,authorizedOpen=()=>{}){
 if(!A.session?.token||!state.grants.has(spec.id))return;
 window.HTNCadastros.render({A,E,screen,loading,empty,alertBox,go,state,root:content,branch:activeBranch,branchField,resolveBranch:selectedBranch,isAdmin,actionModal:cadActionModal,closeActionModal:closeModal,confirmModal:cadConfirmModal,today,userId,hasOfficial,authorizedOpen,refreshAccess:getGrants,notify:toast,accessDiagnostic:cadAccessDiagnostic},spec);
}
function deniedCadIdsFor(data){
 return new Set(allowedRows(data).filter(r=>window.HTNCadastros?.rowDenied(r)).flatMap(r=>{
  const copy={...r};for(const field of ['telas_ativo','telas_acesso','permitido','autorizado','liberado'])delete copy[field];
  return (window.HTNCadastros?.matches(copy,allowedPanel,isGrant)||[]).map(spec=>spec.id);
 }));
}
function registerCadRow(grants,r,session,source,deniedCadIds){
 if(window.HTNCadastros?.isRemoved(r,allowedPanel))return true;
 const link=String(r.telas_link||'').trim();
 const cadastroMatches=window.HTNCadastros?.matches(r,allowedPanel,isGrant)||[];
 if(!cadastroMatches.length)return false;
 // A desktop grant authorizes only a recognized new module. It does not
 // replace a mobile grant, change account roles, or override a denial.
 let official=false,linkMatches=[];
 if(/^https?:\/\//i.test(link)){
  try{
   allowedPanel(link);official=true;
   linkMatches=window.HTNCadastros.matches({telas_link:link},allowedPanel,isGrant);
  }catch{}
 }
 for(const spec of cadastroMatches){
  if(deniedCadIds.has(spec.id)||(source==='desktop'&&grants.has(spec.id)))continue;
  registerCadGrant(grants,spec,r,session,source,official&&(!linkMatches.length||linkMatches.some(d=>d.id===spec.id)));
 }
 return true;
}
// Etiquetas is a standalone barcode generator. This local tool does not
// call server operations or change the authenticated HTN permissions.
function registerLocalLabels(grants,session){
 if(!session?.token||AR.groupCode(session)!=='7'||grants.has('cad-etiquetas'))return;
 const spec=cadSpec('cad-etiquetas');if(!spec)return;
 grants.set(spec.id,{...spec,source:'local',localOnly:true,render:()=>{
  if(A.session!==session||AR.groupCode(A.session)!=='7'||state.grants.get(spec.id)?.source!=='local')return;
  renderCadModule(spec,false);
 }});
}
// TFRSENHAS is the server-returned desktop credential-management permission.
// Fallback offers an authenticated, branch-scoped collaborator lookup, not
// password retrieval or changes. The API retains final authorization.
function registerPasswordPortal(grants,session,desktopRows,blocked){
 if(!session?.token||grants.has('cad-acessos')||blocked.has('cad-acessos'))return;
 const exact=r=>key(r?.telas_nome)==='tfrsenhas';
 if(desktopRows.some(r=>exact(r)&&window.HTNCadastros.rowDenied(r)))return;
 const candidates=desktopRows.filter(r=>exact(r)&&!window.HTNCadastros.rowDenied(r));
 if(!candidates.length)return;
 let row=candidates[0],link='';
 for(const r of candidates){
  const raw=String(r.telas_link||'').trim();if(!/^https?:\/\//i.test(raw))continue;
  try{
   allowedPanel(raw);
   const matches=window.HTNCadastros.matches({telas_link:raw},allowedPanel,isGrant);
   if(matches.length&&!matches.some(spec=>spec.id==='cad-acessos'))continue;
   if(window.HTNCadastros.isRemoved({telas_link:raw},allowedPanel))continue;
   row=r;link=raw;break;
  }catch{}
 }
 const spec=cadSpec('cad-acessos');if(!spec)return;
 const authorized=()=>A.session===session&&state.grants.get(spec.id)?.source==='desktop-access';
 grants.set(spec.id,{...spec,row,source:'desktop-access',readOnlyAccess:true,hasOfficial:!!link,render:()=>{
  if(!authorized())return;
  renderCadModule(spec,!!link,()=>{if(!authorized()||!link)return;try{openExternal(authorizedPanelUrl(link),'Cadastro de senhas',()=>go(spec.id,{fresh:true}));}catch(e){toast(e);}});
 }});
}
let grantSeq=0;
async function getGrants(){
 const session=A.session,seq=++grantSeq,uid=userId();
 const grants=new Map(),unknown=[],accessRows=[],desktopAccessRows=[];
 let failure=null,desktopAccessStatus=null;
 try{
  const results=await Promise.allSettled([
   A.get(C.q('/acesso_mobile',[['id',uid]]),{timeout:8000}),
   A.get(C.q('/acesso_desktop',[['id',uid]]),{timeout:6000})
  ]);
  if(A.session!==session||seq!==grantSeq)return;
  if(results[0].status!=='fulfilled')throw results[0].reason;
  const response=results[0].value.data;
  accessRows.push(...rows(response));if(response&&typeof response==='object'&&!Array.isArray(response))accessRows.push(response);
  const deniedCadIds=deniedCadIdsFor(response);
  let localLabelsBlocked=deniedCadIds.has('cad-etiquetas');
  for(const r of allowedRows(response)){
   if(window.HTNCadastros?.rowDenied(r))continue;
   const link=String(r.telas_link||'').trim();
   if(registerCadRow(grants,r,session,'mobile',deniedCadIds)){
    for(const d of definitions.filter(d=>isGrant(r,d)))if(!grants.has(d.id))grants.set(d.id,{...d,row:r,source:'mobile'});
    continue;
   }
   if(/^https?:\/\//i.test(link)&&addWeb(grants,r,'mobile'))continue;
   const matched=definitions.filter(d=>isGrant(r,d));
   if(!matched.length)unknown.push(r);
   for(const d of matched)if(!grants.has(d.id))grants.set(d.id,{...d,row:r,source:'mobile'});
  }
  // Desktop permissions are supplied by the same authenticated account;
  // only the new native screens use this supplemental permission source.
  // Keep desktop rows separate from the records used to determine admin roles.
  desktopAccessStatus='error';
  if(results[1].status==='fulfilled'){
   let desktop=results[1].value.data;
   if(typeof desktop==='string'){try{desktop=JSON.parse(desktop)}catch{desktop=null;}}
   if(desktop&&typeof desktop==='object'&&!(desktop.erro||desktop.Erro||desktop.error||desktop.sucesso===false||desktop.success===false)){
    desktopAccessStatus='ok';
    desktopAccessRows.push(...allowedRows(desktop));
    const deniedDesktop=new Set([...deniedCadIds,...deniedCadIdsFor(desktop)]);
    localLabelsBlocked=localLabelsBlocked||deniedDesktop.has('cad-etiquetas');
    for(const r of desktopAccessRows){
     if(window.HTNCadastros?.rowDenied(r))continue;
     registerCadRow(grants,r,session,'desktop',deniedDesktop);
    }
    registerPasswordPortal(grants,session,desktopAccessRows,deniedDesktop);
   }
  }
  if(!localLabelsBlocked)registerLocalLabels(grants,session);
 }catch(e){failure=e;}
 if(A.session!==session||seq!==grantSeq)return;
 const webCatalog=findCatalogWeb(grants),productGrant=grants.get('product');
 if(webCatalog||productGrant){const source=productGrant||webCatalog;if(webCatalog)webCatalog.menuHidden=true;grants.set('catalog',{id:'catalog',group:'Produtos',title:'Consulta Produto 2025',icon:'bi-grid-3x3-gap',row:source.row,source:source.source,render:catalogScreen});}
 state.grants=grants;state.unknown=unknown;state.accessRows=accessRows;state.desktopAccessRows=desktopAccessRows;state.desktopAccessStatus=desktopAccessStatus;state.loaded=!failure;if(!failure)state.accessIssue=null;prunePages();updateIdentity();renderNav();
 if(failure)throw failure;
 // Branch metadata must never block the initial shell or access results.
 A.get(C.filialList(uid),{timeout:6000}).then(result=>{
  if(A.session!==session||seq!==grantSeq)return;
  state.branches=rows(result.data);updateIdentity();renderNav();
 }).catch(()=>{});
}

function renderNav(){
 const query=key($('#menu-search').value),groups=new Map();
 for(const d of state.grants.values()){if(d.menuHidden)continue;if(query&&!key(d.group+' '+d.title).includes(query))continue;if(!groups.has(d.group))groups.set(d.group,[]);groups.get(d.group).push(d)}
 const navBtn=d=>'<button class="nav-btn '+(state.route===d.id?'active':'')+'" data-route="'+E(d.id)+'" title="'+E(d.title)+'"'+(state.route===d.id?' aria-current="page"':'')+'><i class="bi '+d.icon+'"></i><span>'+E(d.title)+'</span>'+'</button>';
 $('#nav').innerHTML=navBtn({id:'home',title:'Início',icon:'bi-house'})+navBtn({id:'modules',title:'Módulos',icon:'bi-grid-3x3-gap'})+'<button class="nav-btn price-nav" id="price-nav" title="Lotes de preço" data-price-alerts><i class="bi bi-tags"></i><span>Lotes de preço</span><span id="price-nav-badge" hidden></span></button>'+[...groups].map(([g,items])=>'<div class="nav-group">'+E(g)+'</div>'+items.map(navBtn).join('')).join('')+(state.unknown.length?'<div class="nav-group">Outras telas autorizadas</div>'+state.unknown.map((r,i)=>navBtn({id:'unknown-'+i,title:r.telas_descricao||r.telas_nome,icon:'bi-window'})).join(''):'');
 const settingsButton=$('.drawer-bottom [data-route="settings"]');if(settingsButton){settingsButton.classList.toggle('active',state.route==='settings');settingsButton.title='Configurações';if(state.route==='settings')settingsButton.setAttribute('aria-current','page');else settingsButton.removeAttribute('aria-current');}
 $$('.bottom button[data-route]').forEach(b=>b.classList.toggle('active',(b.dataset.route===state.route||(state.route==='catalog'&&b.dataset.route==='product'))));updatePriceShortcut();
}
$('#menu-search').oninput=renderNav;
function moduleTile(d){return '<button class="tile" data-route="'+E(d.id)+'"><span class="tile-icon"><i class="bi '+E(d.icon)+'"></i></span><div class="tile-info"><strong>'+E(d.title)+'</strong><small>'+E(d.group||'Módulo corporativo')+'</small></div><i class="bi bi-chevron-right tile-arrow"></i></button>';}
function moduleList(query=''){
 const groups=new Map(),q=key(query);
 for(const d of state.grants.values()){if(d.menuHidden)continue;if(q&&!key(d.group+' '+d.title).includes(q))continue;if(!groups.has(d.group))groups.set(d.group,[]);groups.get(d.group).push(d);}
 const other=state.unknown.map((r,i)=>({id:'unknown-'+i,group:'Outras telas',title:r.telas_descricao||r.telas_nome,icon:'bi-window'})).filter(d=>!q||key(d.title).includes(q));
 if(other.length)groups.set('Outras telas',other);
 return ([...groups].map(([g,list])=>'<div class="section-title"><h2>'+E(g)+'</h2><small>'+list.length+' módulo(s)</small></div><div class="tile-grid">'+list.map(moduleTile).join('')+'</div>').join(''))||empty(q?'Nenhum módulo corresponde à pesquisa.':'Nenhuma tela disponível para esta conta.');
}
function accessStatusMarkup(){
 if(state.loaded)return '';
 if(!state.accessIssue)return loading('Carregando…','home');
 return '<section class="access-status-card" role="status"><i class="bi bi-cloud-arrow-down"></i><strong>Não foi possível carregar os módulos</strong><p>'+E(friendly(state.accessIssue))+'</p><button class="btn secondary full" data-retry-access type="button"><i class="bi bi-arrow-clockwise"></i> Atualizar acessos</button></section>';
}
function bindAccessRetry(root=content){const b=$('[data-retry-access]',root);if(b)b.onclick=()=>state.refresh?.();}
function transientAccessError(error){const status=Number(error?.status||0);return error?.kind!=='mixed-content'&&error?.kind!=='config'&&(!status||status===408||status===429||status>=500||['network','timeout'].includes(error?.kind));}
async function syncInitialAccess(session,{retry=false}={}){
 state.accessIssue=null;
 try{await getGrants();return;}
 catch(error){
  if(A.session!==session)return;
  if(retry&&transientAccessError(error)){
   await new Promise(resolve=>setTimeout(resolve,700));
   if(A.session!==session)return;
   try{await getGrants();return;}catch(next){error=next;}
  }
  if(A.session!==session)return;
  state.accessIssue=error;
  if(error?.kind==='gateway-session'&&A.session===session){A.clearSession();showLogin();$('#login-error').textContent='Sua sessão expirou. Entre novamente.';}
  throw error;
 }
}
function homeMetric(icon,title,value){return '<div class="home-metric"><span class="metric-icon"><i class="bi '+icon+'"></i></span><small>'+E(title)+'</small><strong>'+E(value||'—')+'</strong></div>';}
function desktopHomeShortcuts(){
 const shortcuts=[['product','Consulta de produtos','bi-upc-scan'],['diary','Diarização','bi-calendar-check'],['sales','Vendas','bi-graph-up-arrow']].filter(([id])=>state.grants.has(id));
 shortcuts.push(['modules','Todos os módulos','bi-grid-3x3-gap']);
 return '<div class="desktop-shortcuts" aria-label="Atalhos">'+shortcuts.map(([id,label,icon])=>'<button class="desktop-shortcut" type="button" data-route="'+E(id)+'"><span class="desktop-shortcut-icon"><i class="bi '+E(icon)+'"></i></span><span>'+E(label)+'</span><i class="bi bi-chevron-right"></i></button>').join('')+'</div>';
}
function home(){
 $('#page-title').textContent='Início';
 const wp=wallpaper();content.innerHTML=desktopHomeShortcuts()+'<section class="home-wallpaper '+(wp.kind==='plain'?'wallpaper-plain':'')+'" aria-label="Papel de parede">'+(wp.kind==='plain'?'':('<img src="'+E(wp.src)+'" style="object-fit:'+(wp.fit==='cover'?'cover':'contain')+'" alt="Papel de parede">'))+'</section><button type="button" class="price-shortcut" data-price-alerts id="price-shortcut"><span class="price-shortcut-icon"><i class="bi bi-tags"></i></span><span class="price-shortcut-copy"><strong>Lotes de preço</strong><small id="price-shortcut-status">Consultar avisos</small></span><i class="bi bi-chevron-right price-shortcut-arrow"></i></button><div id="home-status">'+accessStatusMarkup()+'</div>';
 updatePriceShortcut();
 state.refresh=async()=>{const session=A.session,h=$('#home-status');if(h)h.innerHTML=loading('Carregando…','home');try{await syncInitialAccess(session);if(A.session!==session)return;if(state.route==='home')home();refreshNotices({manual:true,quiet:true}).catch(()=>{});}catch(e){if(A.session===session&&state.route==='home'&&h?.isConnected){h.innerHTML=accessStatusMarkup();bindAccessRetry(h);}}};bindAccessRetry();
}
function modules(){
 screen('Módulos','Consulte as ferramentas disponíveis para sua conta.','bi-grid-3x3-gap','<div class="module-search"><i class="bi bi-search"></i><input id="module-filter" placeholder="Buscar módulo..." aria-label="Buscar módulo"></div><div id="module-results">'+(moduleList()+(state.loaded?'':accessStatusMarkup()))+'</div>');
 $('#module-filter').oninput=e=>{$('#module-results').innerHTML=moduleList(e.target.value)+(state.loaded?'':accessStatusMarkup());};
 state.refresh=async()=>{const session=A.session,h=$('#module-results');if(h)h.innerHTML=loading('Carregando permissões…');try{await syncInitialAccess(session);if(A.session===session&&state.route==='modules')modules()}catch(e){if(A.session===session&&h?.isConnected){h.innerHTML=accessStatusMarkup();bindAccessRetry(h);}}};bindAccessRetry();
}
function accountKey(suffix){return 'htn.29.6.'+String(user().id||user().username||'user').replace(/[^a-zA-Z0-9_.-]/g,'_')+'.'+suffix;}
function wallpaper(){try{const w=JSON.parse(localStorage.getItem(accountKey('wallpaper'))||'{}');if(w.kind==='plain')return {kind:'plain',fit:'contain'};if(w.kind==='original')return {kind:'original',src:'assets/img/jogamos-juntos.png',fit:w.fit==='cover'?'cover':'contain'};if(w.kind==='custom'&&/^data:image\/(jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(w.src||''))return {kind:'custom',src:w.src,fit:w.fit==='contain'?'contain':'cover'};}catch{}return{kind:'original',src:'assets/img/jogamos-juntos.png',fit:'contain'};}
function settingsRow(id,icon,title,desc='',extra=''){return '<button type="button" class="settings-item" id="'+id+'"><span class="settings-symbol"><i class="bi '+icon+'"></i></span><span class="settings-copy"><strong>'+E(title)+'</strong>'+(desc?'<small>'+E(desc)+'</small>':'')+'</span>'+extra+'<i class="bi bi-chevron-right settings-arrow"></i></button>';}
function imageSource(v){if(typeof v!=='string')return '';const s=v.trim();if(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=\r\n]+$/.test(s)&&s.length<3500000)return s;if(s.length>100&&s.length<3500000&&/^[A-Za-z0-9+/=\r\n]+$/.test(s)&&/^(\/9j\/|iVBORw0KGgo|UklGR)/.test(s))return 'data:image/'+(s.startsWith('iVBORw0')?'png':s.startsWith('UklGR')?'webp':'jpeg')+';base64,'+s.replace(/\s/g,'');try{const u=new URL(s);if(u.protocol==='https:'&&(u.hostname==='htn.com.br'||u.hostname.endsWith('.htn.com.br'))&&!u.username&&!u.password)return u.href;}catch{}return '';}
function findPhoto(o){if(!o||typeof o!=='object')return '';for(const k of ['photo','foto_base64','usuario_foto','foto_usuario','user_photo','userPhoto','foto','photoURL','foto_url','url_foto','avatar','avatar_url','picture','imagem_base64','imagem']){const src=imageSource(o[k]);if(src)return src;}return '';}
function avatarMarkup(cls='avatar'){const src=state.profilePhoto||findPhoto(user());return '<span class="'+cls+' htn-account-avatar" data-account-avatar>'+ (src?'<img src="'+E(src)+'" alt="Foto do usuário">':E(initials(user().name||user().username)))+'</span>';}
function renderAvatars(){const src=state.profilePhoto||findPhoto(user());for(const node of [$('#initials'),$('#header-avatar'),...$$('[data-account-avatar]')].filter(Boolean)){node.innerHTML=src?'<img src="'+E(src)+'" alt="Foto do usuário">':E(initials(user().name||user().username));const img=$('img',node);if(img)img.onerror=()=>{node.textContent=initials(user().name||user().username);};}}
async function loadProfilePhoto(force=false){const session=A.session;if(!session)return;const u=user(),direct=findPhoto(u)||findPhoto(session.payload)||findPhoto(session.payload?.usuario);if(direct&&!force){state.profilePhoto=direct;renderAvatars();return;}if(!force&&state.profilePhoto)return;try{const id=userId();const service=A.getService?.('HTN_API_LOGIN');if(!service)return;const data=await apiGet(C.q('/usuario_foto',[['id',id]]),{service:'HTN_API_LOGIN',timeout:10000});if(A.session!==session)return;const list=rows(data);const match=list.find(r=>String(pick(r,['userId','usuario_cod','cod_usuario','usuario_id','user_id','codUsuario']))===String(id)||String(pick(r,['login','usuario','username','htn_user'])).toLowerCase()===String(u.username||'').toLowerCase()&&!!u.username);const found=findPhoto(match);if(found){state.profilePhoto=found;renderAvatars();}}catch{}}
function profileModal(){const u=user();const m=modal('Meu perfil','<div class="profile-modal-hero"><button id="profile-photo-open" type="button" aria-label="Ampliar foto do perfil">'+avatarMarkup('avatar profile-modal-avatar')+'</button>'+'<h2>'+E(u.name||u.username||'Usuário HTN')+'</h2><p>'+E(u.username||'')+'</p><span class="profile-role"><i class="bi bi-person-badge"></i>'+E(isAdmin()?'Administrador':'Colaborador')+'</span></div><div class="profile-details">'+kv('Código do usuário',u.id)+kv('Filial vinculada',fixedBranch())+kv('Filial de consulta',activeBranch())+kv('Nome da filial',u.filialName||state.branches.find(r=>AR.code(pick(r,['filial_cod','filial']))===fixedBranch())?.filial_fantasia)+kv('Departamento',u.departmentName||u.department)+kv('E-mail',u.email)+kv('Grupo de acesso',AR.groupLabel(A.session))+kv('Perfil',isAdmin()?'Administrador':'Usuário')+'</div><button class="btn secondary full" id="profile-photo-refresh"><i class="bi bi-arrow-clockwise"></i> Atualizar foto do perfil</button><button class="btn secondary full" id="profile-photo-register"><i class="bi bi-camera"></i> Cadastrar foto de acesso</button><button class="btn secondary full" id="profile-logout" type="button"><i class="bi bi-box-arrow-right"></i> Sair da conta</button>');renderAvatars();$('#profile-logout',m).onclick=logout;$('#profile-photo-open',m).onclick=()=>{const src=state.profilePhoto||findPhoto(user());if(!src){toast('Foto do perfil indisponível.');return;}const box=photoModal('Foto do perfil','<figure class="photo-preview"><img alt="Foto do perfil" src="'+E(src)+'"></figure><button type="button" class="btn secondary full" id="photo-back"><i class="bi bi-arrow-left"></i> Voltar ao perfil</button>');$('#photo-back',box).onclick=profileModal;};$('#profile-photo-refresh',m).onclick=async()=>{const btn=$('#profile-photo-refresh',m);btn.disabled=true;await loadProfilePhoto(true);if(btn.isConnected){btn.disabled=false;toast(state.profilePhoto?'Foto atualizada.':'Foto da conta não disponível.');}};$('#profile-photo-register',m).onclick=()=>{if(!confirm('Cadastrar uma foto para autenticação da sua conta na HTN?'))return;cameraCapture('Cadastrar foto de acesso',async foto=>{const session=A.session;try{await apiPost('/usuario_foto',{foto_base64:foto},{service:'HTN_API_LOGIN'});if(A.session===session){state.profilePhoto='data:image/jpeg;base64,'+foto;renderAvatars();toast('Foto cadastrada.');profileModal();}}catch(e){toast(e);}});};}
function themeModal(){const choices=[['light','Claro','bi-sun'],['dark','Escuro','bi-moon-stars'],['oled','OLED','bi-circle-fill'],['auto','Sistema','bi-phone']];const m=modal('Tema do aplicativo','<div class="theme-choice-grid">'+choices.map(([k,title,ic])=>'<button type="button" data-mode="'+k+'" class="theme-choice '+(themeChoice===k?'selected':'')+'"><span class="theme-sample theme-'+k+'"><i class="bi '+ic+'"></i><span></span><span></span></span><strong>'+title+'</strong></button>').join('')+'</div><h3 class="settings-group-label">Cor de destaque</h3><div class="theme-colors">'+[['lime','HTN','#b7e51f'],['cyan','Azul','#22d3ee'],['violet','Violeta','#a78bfa'],['orange','Laranja','#fb923c']].map(([k,title,c])=>'<button class="accent-choice '+((localStorage.getItem(accentKey)||'lime')===k?'selected':'')+'" data-accent-choice="'+k+'" style="--swatch:'+c+'"><span></span>'+title+'</button>').join('')+'</div>');$$('[data-mode]',m).forEach(b=>b.onclick=()=>{theme(b.dataset.mode);$$('[data-mode]',m).forEach(x=>x.classList.toggle('selected',x===b));if(state.route==='settings')settings();});$$('[data-accent-choice]',m).forEach(b=>b.onclick=()=>{localStorage.setItem(accentKey,b.dataset.accentChoice);theme(themeChoice);$$('[data-accent-choice]',m).forEach(x=>x.classList.toggle('selected',x===b));});}
function wallpaperModal(){let current=wallpaper();const m=modal('Papel de parede','<div id="wallpaper-preview" class="wallpaper-preview"></div><div class="wallpaper-choices"><button class="btn secondary" id="wp-original"><i class="bi bi-image"></i> Original</button><button class="btn secondary" id="wp-plain"><i class="bi bi-circle-fill"></i> Sem imagem</button></div><label class="field">Escolher imagem<input id="wp-file" type="file" accept="image/*"></label><label class="field">Ajuste da imagem<select id="wp-fit"><option value="cover">Preencher</option><option value="contain">Imagem inteira</option></select></label><button id="wp-save" class="btn primary full"><i class="bi bi-check2"></i> Aplicar papel de parede</button>');const preview=()=>{const h=$('#wallpaper-preview',m);h.innerHTML=current.kind==='plain'?'':('<img src="'+E(current.src)+'" alt="Prévia do papel de parede" style="object-fit:'+(current.fit==='cover'?'cover':'contain')+'">');$('#wp-fit',m).value=current.fit||'contain';};preview();$('#wp-original',m).onclick=()=>{current={kind:'original',src:'assets/img/jogamos-juntos.png',fit:'contain'};preview()};$('#wp-plain',m).onclick=()=>{current={kind:'plain',fit:'contain'};preview()};$('#wp-fit',m).onchange=e=>{current.fit=e.target.value;preview()};$('#wp-file',m).onchange=async e=>{const file=e.target.files?.[0];if(!file)return;try{const encoded=await toBase64(file);if(!m.isConnected)return;current={kind:'custom',src:'data:image/jpeg;base64,'+encoded,fit:'cover'};preview()}catch(err){toast(err)}};$('#wp-save',m).onclick=()=>{try{localStorage.setItem(accountKey('wallpaper'),JSON.stringify(current));closeModal();toast('Papel de parede atualizado.');if(state.route==='home')home();else if(state.route==='settings')settings();}catch{toast('Não foi possível salvar a imagem. Escolha uma menor.');}};}
function safeJson(x,depth=0){if(depth>7)return '…';if(Array.isArray(x))return x.slice(0,100).map(v=>safeJson(v,depth+1));if(!x||typeof x!=='object')return typeof x==='string'?x.slice(0,1200):x;const out={};for(const [k,v] of Object.entries(x)){if(/token|senha|password|authorization|secret|base64|foto|imagem|cpf|cnpj|telefone|email|celular|cookie|chave/i.test(k))continue;out[k]=safeJson(v,depth+1);}return out;}
// Catalog: 62 entries as displayed by the 27.6 API explorer, plus the
// product query omitted from its list and the two current notification routes.
const apiEndpointCatalog=[["flash-vendas","Indicadores","Flash de Vendas","GET","/indicadores_flash_vendas"],["vendas-metas","Indicadores","Vendas x Metas","GET","/indicadores_vendas?t.filial_cod="],["piramide-vendas","Indicadores","Pirâmide de Vendas","GET","/indicadores_vendas?t.filial_cod="],["vendas-zero","Indicadores","Vendas Zero","GET","/indicadores_vendas_zero?e.filial_cod="],["vendas-hora","Indicadores","Vendas por Hora","GET","/indicadores_flash_vendas"],["vendas-hora-analitico","Indicadores","Vendas Hora • Analítico","GET","/indicadores_flash_vendas"],["mais-vendidos","Vendas","Mais Vendidos","GET","/indicadores_vendas"],["top-vendedores-filial","Vendas","Top Vendedores • Filial","GET","/top_vendedores_filial?filial="],["top-vendedores-regiao","Vendas","Top Vendedores • Região","GET","/top_vendedores_regiao?filial="],["top-vendedores-vendedor","Vendas","Top Vendedores • Vendedor","GET","/top_vendedores_vendedor?filial="],["nps","Experiência","NPS","GET","/nps?filial_cod="],["nps-data","Experiência","NPS por Data","GET","/nps?data_i="],["nps-linhas","Experiência","Respostas NPS","GET","/nps_linhas?pagina="],["diarizacao","Operação","Diarização","GET","/diarizacao?filial="],["pex-param","Operação","PEX • Parâmetro","GET","/pex_param?param_descr=PARAM_PORCENTAGEM_PEX"],["pex-perguntas","Operação","PEX • Checklist","GET","/pex_perguntas"],["pex-respostas","Operação","PEX • Respostas","GET","/pex_respostas"],["pex-analise","Operação","PEX • Análise","GET","/pex_respostas_analise?r.resposta_data::date between ..."],["bip-liquida","Produtos","BIP Líquida","GET","/promocao_bip?filial=  •  /lista_promocao_bip?page="],["bip-lista","Produtos","Lista de Promoções BIP","GET","/lista_promocao_bip?page="],["produto-similar","Produtos","Produtos Similares","GET","/produto_similar?e.filial_cod="],["similoo","Produtos","Similoo • Catálogo","GET","/similoo?filial_cod="],["similoo-imagem","Produtos","Similoo • Buscar por imagem","POST","/similoo?filial_cod="],["produto","Produtos","Consulta Produto","GET","/produto?marca_cod=...&produto_cod=...&filial_cod=..."],["estoque-filial","Produtos","Estoque por Filial","GET","/produto?marca_cod=...&filial_cod=..."],["filial","Cadastros","Filial","GET","/filial?f.filial_cod="],["regional-usuario","Cadastros","Regionais do Usuário","GET","/filial/regional?cod_usuario="],["regional-filial","Cadastros","Filiais da Regional","GET","/filial/regional?regional_cod="],["departamento","Cadastros","Departamento do Usuário","GET","/departamento_usuario?id="],["acesso-mobile","Cadastros","Acessos Mobile","GET","/acesso_mobile?id="],["solicitacoes","Solicitações","Solicitação de Materiais","GET","/alm_mov_new?user_cod="],["solicitacao-itens","Solicitações","Itens da Solicitação","GET","/alm_mov_itens_new?movimento_id="],["material-filial","Solicitações","Materiais da Filial","GET","/alm_material_new/GetOneMobile?filial_cod="],["despesas","Financeiro","Despesas de Viagem","GET","/desp_viagem?usu_solicitante="],["despesa-itens","Financeiro","Itens de Despesa","GET","/desp_viagem_itens"],["fluxo-pagamentos","Financeiro","Fluxo de Pagamentos","GET","/fluxopagamentos?parcelas=true&id="],["htndoc","Documentos","HTNDoc","GET","/htndoc?ativo=true"],["htndoc-itens","Documentos","Itens HTNDoc","GET","/htndoc/item?filial="],["linhas","Cadastros","Linhas de Pedido","GET","/linha?linha_email_pedido is not null"],["seguro-tipos","Cadastros","Tipos de Seguro","GET","/seguro_tipo?ativo=true"],["plano-contabil","Financeiro","Plano Contábil","GET","/plano_contabil?planoconta_id in (316,335,318,314)"],["produto-foto","Produtos","Foto do Produto","GET","/produto_foto?produto_caminhofoto="],["pex-respostas-item","Operação","PEX • Itens de Resposta","GET","/pex_respostas_item"],["despesa-sem-foto","Financeiro","Despesa sem Foto","GET","/desp_viagem_itens/sem_foto?id="],["fluxo-vencimentos","Financeiro","Fluxo • Vencimentos","GET","/fluxopagamentos?parcelas=false&data_vencimento::DATE>='"],["htndoc-finaliza","Documentos","HTNDoc • Finalizar","GET","/htndoc/finaliza?userid="],["htndoc-cancelar","Documentos","HTNDoc • Cancelar","GET","/htndoc/cancelar?filial="],["etiqueta-liquida","Produtos","Etiqueta • Líquida Mail","POST","/etiqueta/liquida_mail"],["indicadores-vendas-periodo","Indicadores","Indicadores • Período / Última Entrada","GET","/indicadores_vendas?e.ultima_entrada between '"],["htndoc-data","Documentos","HTNDoc • Por Data","GET","/htndoc?ativo=true&\"data\"='"],["usuario-foto","Cadastros","Foto do Usuário","GET","/usuario_foto"],["usuario-foto-auth","Cadastros","Foto do Usuário • Auth","GET","/usuario_foto/auth"],["fluxo-pagamentos-raiz","Financeiro","Fluxo de Pagamentos • Base","GET","/fluxopagamentos/"],["solicitacao-criar","Almoxarifado","Solicitação • Criar","POST","/alm_mov_new"],["solicitacao-excluir","Almoxarifado","Solicitação • Excluir","DELETE","/alm_mov_new/delete?id="],["solicitacao-item-criar","Almoxarifado","Solicitação • Adicionar Item","POST","/alm_mov_itens_new"],["solicitacao-item-excluir","Almoxarifado","Solicitação • Excluir Item","DELETE","/alm_mov_itens_new/delete?id_movimento="],["despesa-criar","Financeiro","Despesa de Viagem • Criar","POST","/desp_viagem"],["despesa-excluir","Financeiro","Despesa de Viagem • Excluir","DELETE","/desp_viagem/delete?id="],["despesa-item-criar","Financeiro","Despesa • Adicionar Item","POST","/desp_viagem_itens"],["despesa-item-excluir","Financeiro","Despesa • Excluir Item","DELETE","/desp_viagem_itens/delete?id="],["pex-respostas-enviar","Operação","PEX • Enviar Resposta","POST","/pex_respostas"],["pex-respostas-item-enviar","Operação","PEX • Enviar Item","POST","/pex_respostas_item"],["alertas","Comunicados","Notificações pessoais","GET","/alertas"],["alertas-notificacoes","Comunicados","Avisos e lembretes","GET","/alertas/notificacoes"]].map(([id,category,title,method,endpoint])=>({id,category,title,method,endpoint}));
const endpointWriteReference=d=>d.method!=='GET'||['htndoc-finaliza','htndoc-cancelar','usuario-foto-auth'].includes(d.id);
function apiTemplate(d){
 const f=activeBranch()||fixedBranch(),uid=userId(),a=month(),b=today(),v=encodeURIComponent;
 const base=d.endpoint.split('  •  ')[0];
 switch(d.id){
 case 'acesso-mobile':return C.q('/acesso_mobile',[['id',uid]]);
 case 'regional-usuario':return C.filialList(uid);
 case 'regional-filial':return '/filial/regional?regional_cod={regional}&filial_cod='+v(f)+'&cod_usuario='+v(uid);
 case 'departamento':return '/departamento_usuario?id='+v(uid);
 case 'solicitacoes':return C.movements(f,uid);
 case 'despesas':return C.expenses(uid);
 case 'flash-vendas':case 'vendas-hora':case 'vendas-hora-analitico':return C.flash(f);
 case 'mais-vendidos':case 'vendas-metas':case 'piramide-vendas':return '/indicadores_vendas?t.filial_cod='+v(f);
 case 'vendas-zero':return '/indicadores_vendas_zero?e.filial_cod='+v(f)+'&e.qtd_vendas=0';
 case 'top-vendedores-filial':case 'top-vendedores-regiao':case 'top-vendedores-vendedor':return C.topSeller(d.id.split('-').pop(),f,uid);
 case 'nps':case 'nps-data':return C.nps(f,a,b);
 case 'nps-linhas':return C.npsRows(f,a,b,'P',1);
 case 'diarizacao':return C.diary(f,a,b);
 case 'pex-analise':return C.pexAnalysis(a,b,'');
 case 'bip-liquida':return C.bipPromos(f);
 case 'bip-lista':return '/lista_promocao_bip?page=1&pagesize=500&filial_cod='+v(f)+'&codigo_promocao={codigo_promocao}&codigo_bip={codigo_bip}&descricao=';
 case 'produto':case 'estoque-filial':return '/produto?marca_cod={marca}&produto_cod={produto}&filial_cod='+v(f);
 case 'produto-similar':return '/produto_similar?e.filial_cod='+v(f)+'&p.linha_cod={linha}';
 case 'similoo':return '/similoo?filial_cod='+v(f)+'&pagina=0';
 case 'fluxo-pagamentos':return '/fluxopagamentos?parcelas=true&id={id}';
 case 'fluxo-vencimentos':return '/fluxopagamentos?parcelas=false&data_vencimento::DATE%3E%3D%27'+v(a)+'%27';
 case 'indicadores-vendas-periodo':return C.q('/indicadores_vendas',[['t.filial_cod',f],["e.ultima_entrada between '"+C.br(a)+"' and '"+C.br(b)+"'",undefined]]);
 case 'htndoc-data':return C.htnDoc(f,b);
 case 'htndoc-itens':return '/htndoc/item?filial='+v(f)+'&id={id}';
 case 'usuario-foto':return '/usuario_foto?id='+v(uid);
 case 'alertas':return C.noticePersonal(uid);
 case 'alertas-notificacoes':return C.noticeFeed(uid);
 default: return base.replace(/(?:filial_cod|(?:[a-z]\.)?filial_cod|filial)=$/,m=>m+v(f)).replace(/(?:userid|user_cod|usu_solicitante)=$/,m=>m+v(uid)).replace(/=$/, '={valor}');
 }
}
// Only relative routes on HTN_API. Do not forward bearer credentials to
// typed hosts, or execute known write/authentication operations in the explorer.
function validateApiPath(raw){
 const text=String(raw||'').trim();
 if(!text||text.length>2500||/[\u0000-\u001f\u007f#\\]/.test(text))throw Error('Informe um endpoint relativo válido.');
 const q=text.indexOf('?'),path=q<0?text:text.slice(0,q),query=q<0?'':text.slice(q+1);
 if(!/^\/[a-z0-9_/-]+$/i.test(path)||path.includes('//'))throw Error('Use apenas um caminho relativo à API HTN, como /filial.');
 const clean=path.toLowerCase().replace(/\/+$/,'');
 if(/^\/acesso(?:_|\/|$)/.test(clean)&&clean!=='/acesso_mobile')throw Error('Somente acessos mobile são permitidos.');
 if(/(?:^|\/)(?:delete|excluir|remove|remover|cancelar|finaliza|finalizar|inativar|lembrar|auth|login|logout|senha|reset|liquida_mail)(?:\/|$)/i.test(clean))throw Error('Operação de alteração ou autenticação. Use a tela correspondente.');
 if(/[{}]/.test(query)||/\.\.\./.test(query))throw Error('Substitua os parâmetros entre chaves pelos valores da consulta.');
 let params;try{params=new URLSearchParams(query);}catch{throw Error('Parâmetros inválidos.');}
 for(const k of params.keys())if(/^(?:_?method|http.method.override|authorization|token|access_token|password|senha)$/i.test(k))throw Error('Parâmetros de autenticação ou alteração não são aceitos.');
 if(clean==='/acesso_mobile'){
  const ids=params.getAll('id');
  if(ids.length!==1||ids[0]!==userId()||[...params.keys()].some(k=>k!=='id'))throw Error('Informe somente o ID da conta autenticada.');
  return C.q('/acesso_mobile',[['id',userId()]]);
 }
 return text;
}
function apiExplorer(){
 if(!isAdmin()){toast('Disponível apenas para administradores.');return;}
 const ctx=headerModal('Consulta de API','<div class="api-explorer-layout"><section class="api-test-pane"><form id="api-explorer-form"><label class="field">Endpoint<input id="api-endpoint-input" name="path" type="text" placeholder="/acesso_mobile?id=..." autocomplete="off" autocapitalize="none" spellcheck="false" required maxlength="2500"></label><div class="api-request-info"><span id="api-method" class="api-method">GET</span><span id="api-selected-name">Consulta manual</span></div><div id="api-reference-note" class="note" hidden>Este endpoint altera dados ou autenticação. Disponível como referência; utilize a tela correspondente para executar.</div><div class="api-test-actions"><button type="submit" id="api-execute" class="btn primary"><i class="bi bi-play-fill"></i> Executar</button><button type="button" id="api-clear" class="btn secondary"><i class="bi bi-eraser"></i> Limpar</button></div></form><div class="api-response-head"><strong>Resposta</strong><small id="api-status" role="status">Aguardando consulta</small></div><div id="api-explorer-output" class="api-explorer-output">'+empty('Execute uma consulta para visualizar o retorno.')+'</div></section><section class="api-catalog-pane"><div class="api-catalog-head"><strong>Catálogo de endpoints</strong><small id="api-count"></small></div><label class="hub-search api-search"><i class="bi bi-search"></i><input id="api-catalog-search" type="search" placeholder="Buscar endpoint ou módulo..." aria-label="Buscar endpoint ou módulo" autocomplete="off"></label><div id="api-catalog-list" class="api-catalog-list" role="list"></div></section></div><p class="note api-explorer-note">A sessão e as permissões da conta são usadas nas consultas GET. Operações de gravação são exibidas como referência.</p>');
 if(!ctx)return;
 const shell=$('#modal');shell.classList.add('api-explorer-modal');
 const $m=q=>$(q,ctx.box),f=$m('#api-explorer-form'),input=$m('#api-endpoint-input'),list=$m('#api-catalog-list'),search=$m('#api-catalog-search'),count=$m('#api-count'),status=$m('#api-status'),output=$m('#api-explorer-output'),execute=$m('#api-execute'),method=$m('#api-method'),selectedName=$m('#api-selected-name'),note=$m('#api-reference-note');
 let selected=null,seq=0,running=false;
 const valid=()=>ctx.valid()&&isAdmin();
 function render(){
  const q=key(search.value),matches=apiEndpointCatalog.filter(d=>!q||key(d.title+' '+d.category+' '+d.endpoint+' '+d.method).includes(q));
  count.textContent=matches.length+' de '+apiEndpointCatalog.length;
  list.innerHTML=matches.map(d=>'<button type="button" role="listitem" data-api-id="'+E(d.id)+'" class="api-endpoint-item '+(selected===d?'selected':'')+'" aria-pressed="'+(selected===d)+'"><span class="api-endpoint-copy"><strong>'+E(d.title)+'</strong><small>'+E(d.category)+'</small><code>'+E(d.endpoint)+'</code></span><span class="api-method '+(endpointWriteReference(d)?'write':'')+'">'+E(d.method)+'</span></button>').join('')||empty('Nenhum endpoint encontrado.');
 }
 function refreshSelection(){
  const blocked=selected&&endpointWriteReference(selected);
  method.textContent=selected?.method||'GET';method.classList.toggle('write',!!blocked);selectedName.textContent=selected?.title||'Consulta manual';note.hidden=!blocked;execute.disabled=running||!!blocked;render();
 }
 function clearResponse(){status.textContent='Aguardando consulta';output.innerHTML=empty('Execute uma consulta para visualizar o retorno.');}
 function reset(){seq++;running=false;selected=null;input.value='';clearResponse();refreshSelection();input.focus();}
 list.onclick=e=>{
  const button=e.target.closest('[data-api-id]');if(!button||!valid())return;
  const d=apiEndpointCatalog.find(x=>x.id===button.dataset.apiId);if(!d)return;
  seq++;running=false;selected=d;try{input.value=apiTemplate(d);}catch{input.value=d.endpoint.split('  •  ')[0];}
  clearResponse();refreshSelection();
 };
 search.oninput=render;
 input.oninput=()=>{if(selected||running){seq++;running=false;selected=null;clearResponse();refreshSelection();}};
 $m('#api-clear').onclick=reset;
 f.onsubmit=async e=>{
  e.preventDefault();if(!valid()||running||!f.reportValidity())return;
  if(selected&&endpointWriteReference(selected))return;
  let path;try{path=validateApiPath(input.value);}catch(error){status.textContent='Consulta não executada';output.innerHTML=alertBox(error,'Confira o endpoint');return;}
  const ticket=++seq,started=performance.now();running=true;execute.disabled=true;status.textContent='Consultando…';output.innerHTML=loading();
  try{
   const res=await A.get(path,{timeout:15000});if(!valid()||ticket!==seq)return;
   const ms=Math.round(performance.now()-started);status.textContent='HTTP '+res.status+' · '+ms+' ms';
   // Preserve the existing privacy filter and render data only as escaped text.
   const clean=safeJson(res.data),json=JSON.stringify(clean,null,2)??'null';
   output.innerHTML='<pre class="api-response-box">'+E(json.slice(0,90000))+'</pre>'+(json.length>90000?'<p class="note">Prévia limitada a 90.000 caracteres.</p>':'');
  }catch(error){
   if(!valid()||ticket!==seq)return;
   status.textContent=(error.status?'HTTP '+error.status:'Falha na consulta')+' · '+Math.round(performance.now()-started)+' ms';
   output.innerHTML=alertBox(error);
  }finally{if(valid()&&ticket===seq){running=false;execute.disabled=!!(selected&&endpointWriteReference(selected));}}
 };
 ctx.cleanup=()=>{seq++;shell.classList.remove('api-explorer-modal');};
 input.value=C.q('/acesso_mobile',[['id',userId()]]);render();
}

function connectionModal(){const m=modal('Conexão','<button class="btn primary full" id="connection-test"><i class="bi bi-arrow-repeat"></i> Testar conexão</button><div id="connection-state"></div>'+(isAdmin()?'<details class="service-detail"><summary>Consultas recentes</summary><div id="connection-history"></div></details><button type="button" class="btn secondary full" id="copy-notice-diagnostics"><i class="bi bi-copy"></i> Copiar estado dos comunicados</button>':''));const render=()=>{const el=$('#connection-history',m);if(el)el.innerHTML=state.logs.length?'<div class="api-log-list">'+state.logs.slice(0,24).map(x=>'<div><span><strong>'+E(x.method)+'</strong> '+E(x.path)+'</span><small>'+E(x.status||'Rede')+' · '+E(x.duration)+' ms</small></div>').join('')+'</div>':empty('Nenhuma consulta realizada.');};render();const copyNotice=$('#copy-notice-diagnostics',m);if(copyNotice)copyNotice.onclick=async()=>{if(!isAdmin())return;const report=JSON.stringify({versao:'34.3',consultas:state.noticeDiagnostics||[],total:(state.remoteNotices||[]).length});try{await navigator.clipboard.writeText(report);toast('Estado copiado.')}catch{const el=$('#connection-history',m);if(el)el.innerHTML='<textarea readonly rows="5" class="api-response-box">'+E(report)+'</textarea>'}};$('#connection-test',m).onclick=async()=>{const el=$('#connection-state',m);el.innerHTML=loading();try{const x=await A.healthCheck();el.innerHTML=x.ok?'<div class="connection-ok"><i class="bi bi-check-circle"></i> Conexão disponível</div>':alertBox(x.error)}catch(e){el.innerHTML=alertBox(e)}render();};}
const DIRECTORY_LOGIN_KEYS=['htn_user','username','login','usuario_login','user_login','usuario','usu_login','user','userName'];
const DIRECTORY_ID_KEYS=['userId','usuario_cod','cod_usuario','usuario_id','user_id','codUsuario','codigoUsuario','usu_cod','codigo_usuario','id_usuario','id'];
function lookupValue(o,keys){if(!o||typeof o!=='object')return '';const m=new Map(Object.entries(o).map(([k,v])=>[key(k),v]));for(const k of keys){const v=m.get(key(k));if((typeof v==='string'||typeof v==='number')&&String(v).trim())return String(v).trim();}return '';}
function directoryUser(row){
 if(!row||typeof row!=='object'||Array.isArray(row))return null;
 const nested=[row.usuario,row.user,row.userData,row.conta].find(x=>x&&typeof x==='object'&&!Array.isArray(x));
 const account=nested?{...row,...nested}:row;
 const id=lookupValue(account,DIRECTORY_ID_KEYS),login=lookupValue(account,DIRECTORY_LOGIN_KEYS);
 if(!/^\d{1,16}$/.test(id))return null;
 return {id,login,name:lookupValue(account,['usuario_nome','nome_usuario','nome_completo','nome','name','nome_colaborador','sub']),filial:lookupValue(account,['filial_cod','codFilial','userFilial','cod_filial','filial','usuario_filial']),filialName:lookupValue(account,['filial_fantasia','filial_nome','nome_filial']),department:lookupValue(account,['dep_nome','departamento','department','nome_departamento','departamento_nome','dep_cod']),group:lookupValue(account,['grupo_acesso','accessGroup','grupoAcesso','access_group','cod_grupo_acesso'])};
}
function directoryQuery(input){
 const value=String(input??'').trim();
 if(!/^[A-Za-z0-9_.@-]{1,64}$/.test(value))throw Error('Informe um usuário ou código válido.');
 return {value,byId:/^\d{1,16}$/.test(value),path:C.q('/usuario_foto',[[/^\d{1,16}$/.test(value)?'id':'usuario',value]])};
}
function directoryMatches(data,q){
 // Never present an unfiltered list or a result whose returned identity cannot be confirmed.
 const result=rows(data);if(result.length>25)throw Error('Não foi possível confirmar a consulta. Informe o código do usuário.');
 const matches=result.map(directoryUser).filter(Boolean).filter(r=>q.byId?r.id===q.value:r.login.toLowerCase()===q.value.toLowerCase());
 const unique=[...new Map(matches.map(r=>[r.id,r])).values()];
 if(unique.length>1)throw Error('Mais de um usuário encontrado. Informe o código exato.');
 return unique[0]||null;
}
function currentDirectoryUser(session,q){
 const u=session.user||{},id=String(u.id||''),login=String(u.username||'');
 if(!(q.byId?q.value===id:login&&login.toLowerCase()===q.value.toLowerCase()))return null;
 return {id,login,name:String(u.name||''),filial:String(AR.fixed(session)||''),filialName:String(u.filialName||''),department:String(u.departmentName||u.department||''),group:String(u.accessGroup||'')};
}
async function queryDirectory(input,{session=A.session,withDepartment=true}={}){
 if(!session||session!==A.session||!isAdmin())throw Error('Consulta disponível apenas para administradores.');
 const q=directoryQuery(input),own=currentDirectoryUser(session,q);
 if(own)return own;
 const service=A.getService?.('HTN_API_LOGIN')?'HTN_API_LOGIN':'HTN_API';
 // This is an authenticated read of a single account via the resource present in 27.6.
 // The username filter is tentative; exact returned username/ID confirmation is mandatory.
 let data;
 try{data=await apiGet(q.path,{service,timeout:15000});}
 catch(e){if(Number(e?.status)===404)return null;throw e;}
 if(A.session!==session||!isAdmin())throw Error('Consulta indisponível.');
 const found=directoryMatches(data,q);if(!found)return null;
 if(withDepartment&&!found.department){
  try{const deps=rows(await apiGet(C.q('/departamento_usuario',[['id',C.uid(found.id)]]),{timeout:10000}));if(A.session===session&&isAdmin()&&deps.length<=25){const names=[...new Set(deps.map(r=>lookupValue(r,['dep_nome','nome_departamento','departamento','descricao','nome'])).filter(Boolean))];found.department=names.join(' · ').slice(0,220);}}
  catch(e){if(A.session!==session||!isAdmin())throw Error('Consulta indisponível.');}
 }
 if(A.session!==session||!isAdmin())throw Error('Consulta indisponível.');
 return found;
}
function directoryCard(r){
 const initial=initials(r.name||r.login||'HTN'),fields=[['Código do usuário',r.id],['Usuário',r.login],['Filial',r.filial],['Nome da filial',r.filialName],['Departamento',r.department],['Grupo de acesso',r.group]].filter(x=>x[1]);
 return '<section class="directory-card"><div class="directory-hero"><span class="avatar directory-avatar">'+E(initial)+'</span><div><small>Dados cadastrais</small><strong>'+E(r.name||r.login||'Usuário HTN')+'</strong>'+(r.login?'<span>'+E(r.login)+'</span>':'')+'</div></div><div class="directory-grid">'+fields.map(([label,val])=>'<div><small>'+E(label)+'</small><strong>'+E(val)+'</strong></div>').join('')+'</div><button type="button" id="directory-copy-id" class="btn secondary full"><i class="bi bi-copy"></i> Copiar código</button></section>';
}
function userDirectoryModal(){
 if(!isAdmin()){toast('Consulta disponível apenas para administradores.');return;}
 const session=A.session,m=modal('Consulta de usuários','<form id="directory-form" class="directory-form"><label class="field">Usuário ou código<div class="input-icon"><i class="bi bi-person-search"></i><input id="directory-user" name="user" type="text" placeholder="Ex.: loja34" autocomplete="off" autocapitalize="none" spellcheck="false" required maxlength="64"></div></label><button type="submit" id="directory-submit" class="btn primary full"><i class="bi bi-search"></i> Consultar usuário</button></form><div id="directory-result"></div>');
 const f=$('#directory-form',m),host=$('#directory-result',m),input=$('#directory-user',m),btn=$('#directory-submit',m);let seq=0;
 const alive=()=>A.session===session&&isAdmin()&&host.isConnected&&!$('#modal').hidden&&$('#modal-title').textContent==='Consulta de usuários';
 f.onsubmit=async e=>{e.preventDefault();if(!alive()||btn.disabled||!f.reportValidity())return;const query=input.value,run=++seq;btn.disabled=true;host.innerHTML=loading();try{const r=await queryDirectory(query,{session});if(!alive()||run!==seq)return;if(!r){host.innerHTML=empty('Usuário não localizado. Confira o login ou informe o código.');return;}host.innerHTML=directoryCard(r);const copy=$('#directory-copy-id',host);copy.onclick=async()=>{if(!alive())return;try{await navigator.clipboard.writeText(r.id);toast('Código copiado.')}catch{toast('Código do usuário: '+r.id);}};}catch(e){if(alive()&&run===seq)host.innerHTML=alertBox(e,'Não foi possível consultar o usuário');}finally{if(run===seq&&alive())btn.disabled=false;}};
}

function settings(){const u=user(),themeTitle={dark:'Escuro',light:'Claro',oled:'OLED',auto:'Sistema'}[themeChoice]||'Escuro',wp=wallpaper();
 screen('Ajustes','','bi-gear','<div class="settings-page"><button id="settings-profile" class="settings-profile-card" type="button">'+avatarMarkup('avatar settings-profile-avatar')+'<span class="settings-profile-copy"><strong>'+E(u.name||u.username||'Usuário HTN')+'</strong><small>'+E(isAdmin()?'Administrador':'Colaborador')+' · Filial '+E(fixedBranch()||'—')+'</small><span>Meu perfil</span></span><i class="bi bi-chevron-right"></i></button><div class="settings-group-label">Personalização</div><section class="settings-list">'+settingsRow('settings-theme','bi-palette','Tema do aplicativo',themeTitle)+settingsRow('settings-wallpaper','bi-image','Papel de parede',wp.kind==='custom'?'Personalizado':wp.kind==='plain'?'Sem imagem':'Jogamos Juntos')+'</section><div class="settings-group-label">Aplicativo</div><section class="settings-list">'+settingsRow('settings-notices','bi-bell','Notícias e comunicados','')+settingsRow('settings-connection','bi-wifi','Conexão','Verificar disponibilidade')+settingsRow('settings-grants','bi-grid','Atualizar acessos','Atualizar módulos da conta')+settingsRow('settings-permissions','bi-shield-check','Permissões da conta','Consultar acessos retornados')+(isAdmin()?settingsRow('settings-directory','bi-person-search','Consulta de usuários','')+settingsRow('settings-explorer','bi-search','Consulta de API','Catálogo e teste de endpoints'):'')+'</section>'+(isAdmin()?'<div class="settings-group-label">Administração</div><section class="panel admin-panel"><div class="panel-title"><span class="metric-icon"><i class="bi bi-shield-check"></i></span><div><h3>Filial de consulta</h3><p>Defina a filial padrão.</p></div></div><form id="admin-settings-form"><div class="fields">'+branchField()+'</div><div class="form-actions"><button class="btn primary" type="submit">Salvar filial</button><button class="btn secondary" id="reset-branch" type="button">Minha filial</button></div></form></section>':'')+'<div class="settings-group-label">Sobre</div><section class="settings-list">'+settingsRow('settings-about','bi-info-circle','HTN Intranet','Versão 34.5.4 PHP')+settingsRow('settings-logout','bi-box-arrow-right','Sair da conta')+'</section><div class="settings-footer"><img src="assets/img/humanitarian-mark.png" alt="Humanitarian"><span>HTN Intranet · 34.5.4 PHP</span></div></div>');
 renderAvatars();$('#settings-profile').onclick=profileModal;$('#settings-theme').onclick=themeModal;$('#settings-wallpaper').onclick=wallpaperModal;$('#settings-notices').onclick=notices;$('#settings-connection').onclick=connectionModal;$('#settings-permissions').onclick=cadAccessDiagnostic;$('#settings-grants').onclick=async()=>{try{await getGrants();if(state.route==='settings')settings();toast('Acessos atualizados.')}catch(e){toast(e)}};if($('#settings-directory'))$('#settings-directory').onclick=userDirectoryModal;if($('#settings-explorer'))$('#settings-explorer').onclick=apiExplorer;$('#settings-logout').onclick=logout;$('#settings-about').onclick=()=>modal('Sobre o aplicativo','<div class="about-card"><img src="assets/img/app-icon-original.png" alt="HTN"><h2>HTN Intranet</h2><p>Versão 34.5.4 PHP</p></div>');if(isAdmin()){const f=$('#admin-settings-form');if(f){f.onsubmit=e=>{e.preventDefault();try{const v=fd(f).filial;toast('Filial de consulta: '+v);settings()}catch(err){toast(err)}};$('#reset-branch').onclick=()=>{localStorage.removeItem(AR.key(A.session));settings();toast('Filial da conta restaurada.');};}}state.refresh=settings;
}

function updateIdentity(){
 const admin=isAdmin(),u=user();
 $('#drawer-detail').textContent=(admin?'Administrador · ':'')+'Filial '+(fixedBranch()||'—');
 $('#profile-label').textContent=String(u.name||u.username||'Perfil').split(' ')[0];renderAvatars();
 $('#drawer-status').classList.toggle('online',state.loaded);
 $('#drawer-status').title=state.loaded?'Conectado':'Conectando';
}
function initials(s){return String(s||'HTN').split(/\s+/).filter(Boolean).slice(0,2).map(x=>x[0]).join('').toUpperCase();}
function go(route,{fromMenu=false,fresh=false}={}){
 if(!A.session)return;
 if(pageSession!==A.session){resetPages();pageSession=A.session;}
 if(activePage&&activePage.route===route&&fromMenu&&!fresh){closeModal();drawer(false);return;}
 closeModal();
 // An internal return to the same route (e.g. the panel's Back button) is an explicit reset.
 if(activePage?.route===route){activePage.cleanup=state.cleanup;activePage.embedded=state.embedded;destroyPage(activePage);activePage=null;state.embedded=null;state.cleanup=null;state.refresh=null;}
 else pausePage();
 if(!activePage&&content?.isConnected&&!content.classList.contains('htn-inactive'))content.remove();
 let p=pages.get(route);
 if(p&&(!pageAllowed(p)||fresh)){destroyPage(p);p=null;}
 if(p){activatePage(p);drawer(false);renderNav();if(!p.embedded&&p.root.scrollTop===0)openingSkeleton(p.root,'page');return;}
 p=newPage(route);activatePage(p);drawer(false);renderNav();
 const d=state.grants.get(route);if(d)pages.set(route,p);
 content.classList.toggle('wallpaper-content',route==='home');
 if(route==='home')home();else if(route==='modules')modules();else if(route==='settings')settings();
 else if(d){try{d.render()}catch(e){screen(d.title,'','bi-exclamation-circle',alertBox(e));}}
 else if(route.startsWith('unknown-')&&state.unknown[Number(route.slice(8))]){const r=state.unknown[Number(route.slice(8))];screen(r.telas_descricao||r.telas_nome,'','bi-window',empty('Esta funcionalidade não está disponível.'));}
 else screen('Módulo indisponível','','bi-shield-lock',empty('Sua conta não possui permissão para este módulo.'));
}

document.addEventListener('click',e=>{if(e.target.closest?.('[data-price-alerts]')){e.preventDefault();openPriceNotices();return;}const b=e.target.closest?.('[data-route]');if(b){e.preventDefault();const route=b.dataset.route;go(route,{fromMenu:true})}});
bindHeaderTools();
function showLogin(){
 grantSeq++;catalogSelection=null;salesLineCache=null;resetPages();state.materialContext=null;clearTimeout(state.noticeTimer);clearTimeout(state.toastTimer);
 state.profilePhoto='';state.remoteNotices=[];state.noticeSession=null;state.noticeModel=null;state.noticeBusy=false;state.noticeDiagnostics=[];
 drawer(false);closeModal();$('#toast').classList.remove('visible');$('#boot').hidden=true;$('#app').hidden=true;$('#login').hidden=false;$('#login-error').innerHTML='';$('#login-pass').value='';
 $('#login-pass').type='password';$('#toggle-pass').innerHTML='<i class="bi bi-eye"></i>';
 state.grants.clear();state.branches=[];state.unknown=[];state.accessRows=[];state.desktopAccessRows=[];state.desktopAccessStatus=null;state.logs=[];state.notices=[];state.accessIssue=null;updateNoticeBadge();state.loaded=false;state.generation++;
}
async function showApp(){
 const session=A.session;if(!session?.token){showLogin();return;}
 if(pageSession!==session){resetPages();pageSession=session;}
 const u=user();state.accessIssue=null;$('#login-error').innerHTML='';$('#boot').hidden=true;$('#login').hidden=true;$('#app').hidden=false;
 $('#initials').textContent=initials(u.name||u.username);$('#drawer-name').textContent=u.name||u.username||'Usuário HTN';updateIdentity();go('home');
 loadProfilePhoto().catch(()=>{});refreshNotices().catch(()=>{});
 try{
  await syncInitialAccess(session);
  if(A.session!==session)return;
  if(state.route==='home')home();else if(state.route==='modules')modules();else if(state.route==='settings')settings();
 }catch(e){
  if(A.session!==session)return;
  if(state.route==='home')home();else if(state.route==='modules')modules();
 }
}
function logout(){
 if(!A.session?.token)return;
 const session=A.session,u=user();drawer(false);if(!$('#modal').hidden)closeModal();
 const m=modal('Sair da conta','<div class="logout-confirm"><div class="logout-symbol"><i class="bi bi-box-arrow-right"></i></div><h3>Deseja sair do HTN Intranet?</h3><p>Você precisará entrar novamente para acessar suas ferramentas.</p><div class="logout-user">'+avatarMarkup('avatar')+'<div><strong>'+E(u.name||u.username||'Usuário HTN')+'</strong><small>Conta conectada</small></div></div><div class="logout-actions"><button class="btn secondary" id="logout-cancel" type="button">Cancelar</button><button class="btn danger" id="logout-confirm" type="button"><i class="bi bi-box-arrow-right"></i> Sair da conta</button></div></div>');
 $('#modal').classList.add('logout-centered');$('#logout-cancel',m).onclick=closeModal;
 $('#logout-confirm',m).onclick=()=>{if(A.session!==session){closeModal();return;}window.HTNGateway?.logout(A.session?.token||'');A.clearSession();showLogin();};
}
$('#logout').onclick=logout;$('#profile-open').onclick=profileModal;
$('#toggle-pass').onclick=()=>{const i=$('#login-pass');i.type=i.type==='password'?'text':'password';$('#toggle-pass').innerHTML='<i class="bi bi-'+(i.type==='password'?'eye':'eye-slash')+'"></i>'};
$('#login-form').onsubmit=async e=>{
 e.preventDefault();if(state.busy)return;state.busy=true;
 const f=e.target,b=$('button[type=submit]',f),p=fd(f),tokenMode=!String(p.pass||'').trim();b.disabled=true;
 $('#login-error').innerHTML='<div class="login-progress" role="status"><span class="login-progress-dot"></span> Entrando…</div>';b.innerHTML='<i class="bi bi-box-arrow-in-right"></i> Entrando…';
 try{
  const opts={remember:!!p.remember,environment:'production'};
  if(tokenMode){await A.loginWithId(p.user,opts);$('#login-user').value='';}else await A.login(p.user,p.pass,opts);
 }catch(error){
  $('#login-error').innerHTML=alertBox(error,tokenMode?'Falha no acesso por token':'Falha no login');
  if(tokenMode)$('#login-user').value='';state.busy=false;b.disabled=false;b.innerHTML='<i class="bi bi-box-arrow-in-right"></i> Entrar';return;
 }
 $('#login-error').innerHTML='';$('#login-pass').value='';
 // Authentication already succeeded. Loading notifications/modules is a separate step.
 try{await showApp();}catch(error){if(A.session?.token){state.accessIssue=error;$('#login').hidden=true;$('#app').hidden=false;if(state.route==='home')home();}else showLogin();}
 finally{if(tokenMode)$('#login-user').value='';state.busy=false;b.disabled=false;b.innerHTML='<i class="bi bi-box-arrow-in-right"></i> Entrar';}
};
window.addEventListener('htn:api-trace',e=>{const d=e.detail||{};state.logs.unshift({method:d.method||'GET',path:String(d.endpoint||'').split('?')[0].slice(0,100),status:Number(d.status||0),duration:Number(d.durationMs||0)});state.logs=state.logs.slice(0,80);});
window.addEventListener('unhandledrejection',e=>{toast(e.reason?.message||'Falha inesperada.');});
// Never wait for network services before exposing the login or authenticated shell.
try {
 if(!A||!C||!AR||!I||!window.HTNGateway)throw new Error('Dependências indisponíveis');
 if(A.session?.token){
  window.HTNStartup.ready();
  showApp().catch(error=>{
   state.accessIssue=error;
   if(A.session?.token){
    try{go('home',{fresh:true});}catch{showLogin();}
   }else showLogin();
  });
 }else {showLogin();window.HTNStartup.ready();}
}catch(error){
 window.HTNStartup.fail();
 console.error('[HTN] Falha na inicialização:',error?.name||'Error');
}
})();

;
} catch(error) {
window.HTNStartup.fail('rebuild.js');
console.error('[HTN] Falha no componente:', 'rebuild.js',error?.name||'Error');
return;
} finally {window.HTNStartup.end();}
window.HTNStartup.begin('desktop.js');
try {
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

;
} catch(error) {
window.HTNStartup.optionalFailure('desktop.js');
} finally {window.HTNStartup.end();}
})();
