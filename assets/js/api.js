/* EVA Control Center — клиент API v1: режимы подключения, сессия, CSRF, ошибки. */
(function () {
  'use strict';
  var NS = window.EVA = window.EVA || {};
  var PREFIX = '/api/v1';
  var BASE_KEY = 'eva.base.v1';
  var MODE_KEY = 'eva.mode.v1';
  var TIMEOUT = 10000;

  class ApiError extends Error {
    constructor(message, code, status, data) {
      super(message);
      this.name = 'ApiError';
      this.code = code || 'error';
      this.status = status || 0;
      this.data = data || null;
    }
  }

  var state = {
    mode: 'local',
    base: '',
    authenticated: false,
    needsSetup: false,
    paired: false,
    csrf: '',
    deviceName: '',
    initialized: false
  };

  function storageGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  function storageSet(key, value) {
    try { localStorage.setItem(key, value); return true; } catch (e) { return false; }
  }

  function isLocalHostname(hostname) {
    var h = String(hostname || '').toLowerCase();
    if (h.charAt(0) === '[' && h.charAt(h.length - 1) === ']') h = h.slice(1, -1);
    if (!h) return false;
    if (h === 'localhost' || h === '::1') return true;
    if (h.length > 10 && h.slice(-10) === '.localhost') return true;
    if (h.length > 6 && h.slice(-6) === '.local') return true;
    if (h === 'home.arpa' || (h.length > 10 && h.slice(-10) === '.home.arpa')) return true;
    if (/^127\./.test(h)) return true;
    if (/^10\./.test(h)) return true;
    if (/^192\.168\./.test(h)) return true;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
    if (/^169\.254\./.test(h)) return true;
    if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h)) return true;
    if (/^f[cd][0-9a-f]{2}:/.test(h)) return true;
    if (/^fe80:/.test(h)) return true;
    return false;
  }

  function detectMode() {
    var proto = location.protocol;
    if (proto !== 'http:' && proto !== 'https:') return 'remote';
    return isLocalHostname(location.hostname) ? 'local' : 'remote';
  }

  /** Привести адрес панели к виду http(s)://host[:port][/path] без хвостового слэша. */
  function normalizeBase(raw) {
    if (typeof raw !== 'string') throw new ApiError('Введите адрес панели.', 'invalid_base');
    var value = raw.trim();
    if (!value) throw new ApiError('Введите адрес панели.', 'invalid_base');
    if (!/^https?:\/\//i.test(value)) value = 'http://' + value;
    var url;
    try { url = new URL(value); } catch (e) { throw new ApiError('Некорректный адрес панели. Пример: http://<адрес-спикера>:8787', 'invalid_base'); }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new ApiError('Адрес панели должен начинаться с http:// или https://.', 'invalid_base');
    if (url.username || url.password) throw new ApiError('Адрес панели не должен содержать логин или пароль.', 'invalid_base');
    if (url.search || url.hash) throw new ApiError('Адрес панели не должен содержать параметры запроса или якорь.', 'invalid_base');
    if (!url.hostname) throw new ApiError('В адресе панели не указан хост.', 'invalid_base');
    var path = url.pathname.replace(/\/+$/, '');
    return url.origin + path;
  }

  function init() {
    var storedMode = storageGet(MODE_KEY);
    var mode = storedMode === 'local' || storedMode === 'remote' ? storedMode : detectMode();
    if (mode === 'local' && location.protocol !== 'http:' && location.protocol !== 'https:') mode = 'remote';
    state.mode = mode;
    if (mode === 'local') {
      state.base = location.origin;
    } else {
      var saved = storageGet(BASE_KEY);
      state.base = '';
      if (saved) {
        try { state.base = normalizeBase(saved); } catch (e) { state.base = ''; }
      }
    }
    state.initialized = true;
  }

  function ensureInit() { if (!state.initialized) init(); }

  function getMode() { ensureInit(); return state.mode; }

  function getBase() { ensureInit(); return state.base; }

  function getOrigin() { return location.origin; }

  function getSavedRemoteBase() {
    var saved = storageGet(BASE_KEY);
    if (!saved) return '';
    try { return normalizeBase(saved); } catch (e) { return ''; }
  }

  function setMode(mode) {
    if (mode !== 'local' && mode !== 'remote') throw new ApiError('Неизвестный режим подключения.', 'invalid_mode');
    if (mode === 'local' && location.protocol !== 'http:' && location.protocol !== 'https:') {
      throw new ApiError('Локальная панель доступна только по http(s).', 'invalid_mode');
    }
    storageSet(MODE_KEY, mode);
    state.mode = mode;
    if (mode === 'local') state.base = location.origin;
    else state.base = getSavedRemoteBase();
    return state.base;
  }

  function setRemoteBase(input) {
    var normalized = normalizeBase(input);
    storageSet(BASE_KEY, normalized);
    if (state.mode === 'remote') state.base = normalized;
    return normalized;
  }

  function isMixedContent() {
    ensureInit();
    return location.protocol === 'https:' && state.mode === 'remote' && /^http:\/\//i.test(state.base || '');
  }

  function isFileProtocol() { return location.protocol === 'file:'; }

  /** Страница открыта с локального/приватного адреса по http(s) — можно использовать её origin как панель. */
  function isLocalPage() {
    return (location.protocol === 'http:' || location.protocol === 'https:') && isLocalHostname(location.hostname);
  }

  function defaultStatusMessage(status) {
    var map = {
      400: 'Панель отклонила запрос: некорректные данные.',
      401: 'Требуется вход в панель.',
      403: 'Доступ запрещён. Возможно, сессия устарела.',
      404: 'Запрошенный ресурс API не найден.',
      405: 'Метод не поддерживается панелью.',
      409: 'Действие конфликтует с текущим состоянием панели.',
      413: 'Слишком большой запрос.',
      422: 'Панель не приняла данные: проверьте значения полей.',
      429: 'Слишком много запросов. Попробуйте позже.',
      500: 'Внутренняя ошибка панели.',
      502: 'Панель временно недоступна (ошибка шлюза).',
      503: 'Сервис панели временно недоступен.',
      504: 'Панель не ответила вовремя.'
    };
    return map[status] || 'Панель вернула ошибку (код ' + status + ').';
  }

  function applyAuth(data) {
    if (!data || typeof data !== 'object') return;
    state.paired = !!data.paired;
    state.authenticated = !!data.authenticated;
    state.needsSetup = !!data.needs_setup;
    if (typeof data.device_name === 'string' && data.device_name) state.deviceName = data.device_name;
    state.csrf = typeof data.csrf === 'string' ? data.csrf : '';
  }

  function applySession(data) {
    state.authenticated = true;
    state.needsSetup = false;
    state.paired = true;
    state.csrf = typeof data.csrf === 'string' ? data.csrf : '';
    if (typeof data.device_name === 'string' && data.device_name) state.deviceName = data.device_name;
  }

  function clearAuth() {
    state.authenticated = false;
    state.csrf = '';
    state.needsSetup = false;
  }

  function emitUnauthorized(message) {
    state.authenticated = false;
    state.csrf = '';
    if (typeof NS.emit === 'function') NS.emit('eva:unauthorized', { message: message || 'Сессия истекла. Войдите снова.' });
  }

  /**
   * Некоторые операции панели законно выполняются дольше 10 секунд
   * (AI-фолбэк, обновление RSS, внешний поиск, запуск сценария и т. п.).
   * Дашборд и обычные запросы остаются на 10 секундах.
   */
  function timeoutForPath(path, method) {
    var p = String(path || '').split('?')[0];
    var m = String(method || 'GET').toUpperCase();
    if (p === '/ai/chat' || p === '/ai/test') return 90000;
    if (p === '/ai/models' || p === '/ai/provider') return 45000;
    if (p === '/news' || p === '/news/brief' || p === '/news/speak' || p === '/news/refresh') return 90000;
    if (p === '/news/sources' && m !== 'GET' && m !== 'DELETE') return 45000;
    if (p === '/radio/search') return 60000;
    if (p === '/radio/catalog' || p === '/radio/tags' || p === '/radio/countries' || p === '/radio/check') return 30000;
    if (p === '/radio/play' || p === '/radio/next' || p === '/radio/previous') return 40000;
    if (p === '/radio/favorites' && m === 'POST') return 30000;
    if (/^\/radio\/favorites\/[^/]+$/.test(p)) return 15000;
    if (p === '/podcasts/search') return 60000;
    if (p === '/podcasts/subscriptions' && m === 'POST') return 45000;
    if (/^\/podcasts\/subscriptions\/[^/]+\/refresh$/.test(p)) return 45000;
    if (p === '/podcasts/episodes' || p === '/podcasts/play') return 45000;
    if (p === '/music/search') return 60000;
    if (p === '/music/play') return 85000;
    if (p === '/music/state') return 12000;
    if (p === '/music/pause' || p === '/music/resume' || p === '/music/stop' || p === '/music/next' || p === '/music/previous') return 30000;
    if (p === '/automation/schedules' && (m === 'POST' || m === 'PUT' || m === 'PATCH')) return 30000;
    if (/^\/automation\/schedules\/[^/]+\/run$/.test(p)) return 120000;
    if (/^\/automation\/schedules\/[^/]+$/.test(p) && (m === 'PUT' || m === 'PATCH' || m === 'DELETE')) return 15000;
    if (p === '/system/backup' || p === '/system/restore') return 60000;
    if (p === '/system/update') return 30000;
    if (p === '/system/stop') return 15000;
    if (/^\/system\/modules\/[^/]+\/restart$/.test(p)) return 30000;
    return TIMEOUT;
  }

  function networkMessage() {
    if (location.protocol === 'file:') {
      return 'Браузер заблокировал запрос из локального файла к панели (политика file:// или CORS). Укажите адрес и откройте локальную панель.';
    }
    if (state.mode === 'remote') {
      return 'Не удалось подключиться к панели. Проверьте адрес и доступность по сети; браузер также мог заблокировать ответ (CORS).';
    }
    return 'Нет соединения с панелью EVA.';
  }

  /**
   * Базовый JSON-запрос.
   * options: {method, body, mutation, handle401, timeout, retryCsrf}
   */
  async function fetchJson(path, options) {
    ensureInit();
    var opts = options || {};
    var method = opts.method || 'GET';
    var mutation = !!opts.mutation;
    var handle401 = opts.handle401 !== false;
    var timeout = opts.timeout || timeoutForPath(path, method);
    var base = state.base;

    if (!base) throw new ApiError('Адрес панели не указан.', 'no_base');
    if (isMixedContent()) {
      throw new ApiError('Браузер блокирует запрос: страница открыта по HTTPS, а панель — по HTTP (mixed content). Откройте локальную панель по её адресу.', 'mixed_content');
    }
    if (mutation && !state.csrf) {
      throw new ApiError('Нет CSRF-токена сессии. Войдите в панель заново.', 'no_csrf');
    }

    var url = base + PREFIX + path;
    var headers = { 'Accept': 'application/json' };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (mutation) headers['X-CSRF-Token'] = state.csrf;

    var controller = new AbortController();
    var timedOut = false;
    var timer = window.setTimeout(function () { timedOut = true; controller.abort(); }, timeout);
    var response;
    try {
      response = await fetch(url, {
        method: method,
        headers: headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'follow',
        signal: controller.signal
      });
    } catch (err) {
      window.clearTimeout(timer);
      if (timedOut) throw new ApiError('Превышено время ожидания ответа панели.', 'timeout');
      if (isMixedContent()) throw new ApiError('Браузер блокирует запрос: страница открыта по HTTPS, а панель — по HTTP (mixed content).', 'mixed_content');
      throw new ApiError(networkMessage(), 'network');
    }
    window.clearTimeout(timer);

    var raw = '';
    try { raw = await response.text(); } catch (e) { raw = ''; }
    var data = null;
    if (raw) {
      try {
        data = JSON.parse(raw);
      } catch (e) {
        data = { text: raw };
      }
    }

    if (!response.ok) {
      var serverMessage = data && typeof data === 'object' && typeof data.error === 'string' && data.error.trim() ? data.error.trim() : '';
      var message = serverMessage || defaultStatusMessage(response.status);

      // Токен CSRF мог обновиться (например, после перезапуска модуля) — один повтор.
      if (response.status === 403 && mutation && opts.retryCsrf !== false) {
        try {
          var fresh = await authStatus({ silent: true });
          if (fresh && fresh.authenticated && fresh.csrf && fresh.csrf !== state.csrf) {
            applyAuth(fresh);
            return fetchJson(path, Object.assign({}, opts, { retryCsrf: false }));
          }
        } catch (e) { /* ниже вернём исходную ошибку */ }
      }

      var error = new ApiError(message, 'http_' + response.status, response.status, data);
      if (response.status === 401 && handle401) emitUnauthorized(message);
      throw error;
    }

    return data;
  }

  async function checkHealth() {
    ensureInit();
    if (!state.base) throw new ApiError('Адрес панели не указан.', 'no_base');
    if (isMixedContent()) {
      throw new ApiError('Браузер блокирует запрос: страница открыта по HTTPS, а панель — по HTTP (mixed content). Откройте локальную панель по её адресу.', 'mixed_content');
    }
    var data;
    try {
      data = await fetchJson('/health', { handle401: false, timeout: 8000 });
    } catch (err) {
      if (err.code === 'network' && state.mode === 'remote' && location.protocol !== 'file:') {
        var reachable = await probeWithoutCors(state.base + PREFIX + '/health');
        if (reachable) {
          throw new ApiError('Панель ответила, но браузер заблокировал ответ из-за CORS. Откройте локальную панель по её адресу.', 'cors');
        }
      }
      if (err.status) {
        throw new ApiError('По этому адресу не найден API EVA Control Center (код ' + err.status + ').', 'bad_health', err.status, err.data);
      }
      throw err;
    }
    if (!data || typeof data !== 'object' || data.ok !== true) {
      throw new ApiError('По этому адресу не найден API EVA Control Center.', 'bad_health');
    }
    return data;
  }

  /** Проверка доступности без чтения ответа: помогает отличить CORS от недоступности. */
  async function probeWithoutCors(url) {
    var controller = new AbortController();
    var timer = window.setTimeout(function () { controller.abort(); }, 4000);
    try {
      await fetch(url, { mode: 'no-cors', credentials: 'omit', cache: 'no-store', signal: controller.signal });
      window.clearTimeout(timer);
      return true;
    } catch (e) {
      window.clearTimeout(timer);
      return false;
    }
  }

  async function authStatus(options) {
    var data = await fetchJson('/auth/status', { handle401: false, timeout: 8000 });
    if (!data || typeof data !== 'object') throw new ApiError('Панель вернула неожиданный ответ авторизации.', 'bad_auth');
    if (options && options.silent) return data;
    applyAuth(data);
    return data;
  }

  async function login(passcode) {
    if (typeof passcode !== 'string' || !passcode) throw new ApiError('Введите код доступа.', 'invalid_input');
    var data = await fetchJson('/auth/login', { method: 'POST', body: { passcode: passcode }, handle401: false, timeout: 12000 });
    if (!data || data.authenticated !== true || typeof data.csrf !== 'string' || !data.csrf) {
      throw new ApiError('Панель не подтвердила вход. Проверьте код доступа.', 'auth');
    }
    applySession(data);
    return data;
  }

  async function setup(payload) {
    var body = {
      pairing_code: payload && payload.pairing_code ? String(payload.pairing_code).trim() : '',
      passcode: payload && payload.passcode ? String(payload.passcode) : '',
      device_name: payload && payload.device_name ? String(payload.device_name).trim() : ''
    };
    if (!body.pairing_code) throw new ApiError('Введите код сопряжения.', 'invalid_input');
    if (!body.passcode) throw new ApiError('Придумайте код доступа.', 'invalid_input');
    if (!body.device_name) throw new ApiError('Укажите имя устройства.', 'invalid_input');
    var data = await fetchJson('/auth/setup', { method: 'POST', body: body, handle401: false, timeout: 12000 });
    if (!data || data.authenticated !== true || typeof data.csrf !== 'string' || !data.csrf) {
      throw new ApiError('Панель не завершила настройку. Проверьте код сопряжения и попробуйте снова.', 'auth');
    }
    applySession(data);
    return data;
  }

  async function logout() {
    await fetchJson('/auth/logout', { method: 'POST', body: {}, mutation: true, handle401: true, timeout: 8000 });
    clearAuth();
  }

  async function revoke() {
    var data = await fetchJson('/auth/revoke', { method: 'POST', body: {}, mutation: true, timeout: 8000 });
    try { await authStatus(); } catch (e) { /* сессия могла обновиться на сервере — не критично */ }
    return data;
  }

  async function pairingCode() {
    return fetchJson('/auth/pairing-code', { method: 'POST', body: {}, mutation: true, timeout: 8000 });
  }

  function getAuth() {
    return {
      mode: state.mode,
      base: state.base,
      authenticated: state.authenticated,
      needsSetup: state.needsSetup,
      paired: state.paired,
      deviceName: state.deviceName
    };
  }

  // Инициализация при загрузке скрипта.
  init();

  NS.ApiError = ApiError;
  NS.api = {
    init: init,
    get: function (path) { return fetchJson(path, { method: 'GET' }); },
    post: function (path, body) { return fetchJson(path, { method: 'POST', body: body === undefined ? {} : body, mutation: true }); },
    put: function (path, body) { return fetchJson(path, { method: 'PUT', body: body === undefined ? {} : body, mutation: true }); },
    del: function (path) { return fetchJson(path, { method: 'DELETE', mutation: true }); },
    request: fetchJson,
    checkHealth: checkHealth,
    authStatus: authStatus,
    login: login,
    setup: setup,
    logout: logout,
    revoke: revoke,
    pairingCode: pairingCode,
    getAuth: getAuth,
    getMode: getMode,
    getBase: getBase,
    getOrigin: getOrigin,
    getSavedRemoteBase: getSavedRemoteBase,
    setMode: setMode,
    setRemoteBase: setRemoteBase,
    normalizeBase: normalizeBase,
    isMixedContent: isMixedContent,
    isFileProtocol: isFileProtocol,
    isLocalPage: isLocalPage,
    applyAuth: applyAuth,
    clearAuth: clearAuth
  };
})();
