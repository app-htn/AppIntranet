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
