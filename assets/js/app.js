/* EVA Control Center — оболочка приложения: подключение, вход, навигация, опрос дашборда. */
(function () {
  'use strict';
  var NS = window.EVA = window.EVA || {};
  var ui = NS.ui;
  var api = NS.api;
  var el = ui.el;
  var icon = ui.icon;

  var ORDER = ['home', 'eva', 'music', 'news', 'settings'];
  var MOBILE_IDS = ['home', 'eva', 'music', 'news', 'settings'];
  var OLD_ROUTES = {
    ai: { id: 'eva', tab: 'intellect' },
    personality: { id: 'eva', tab: 'character' },
    voice: { id: 'eva', tab: 'voice' },
    memory: { id: 'eva', tab: 'memory' },
    radio: { id: 'music', tab: 'radio' },
    podcasts: { id: 'music', tab: 'podcasts' },
    ytmusic: { id: 'music', tab: 'ytmusic' },
    automation: { id: 'settings', tab: 'automation' },
    system: { id: 'settings', tab: 'advanced' }
  };

  var store = NS.store = NS.store || {
    dashboard: null,
    online: false,
    pending: false,
    lastUpdate: 0,
    error: '',
    section: 'home'
  };

  var dom = {};
  var initialized = false;
  var shellBuilt = false;
  var currentId = null;
  var currentCleanup = null;
  var polling = false;
  var pollPaused = false;
  var pollInFlight = false;
  var pollTimer = null;
  var pollFailures = 0;
  var currentPollPromise = null;
  var loggingOut = false;

  function byId(id) { return document.getElementById(id); }

  function cacheDom() {
    [
      'boot-screen', 'boot-text', 'connection-screen', 'conn-title', 'conn-subtitle', 'conn-alert',
      'conn-form', 'conn-base', 'conn-check', 'conn-local', 'conn-local-base', 'conn-status',
      'conn-retry', 'conn-open-local', 'conn-mode-note', 'conn-switch-mode', 'auth-screen',
      'auth-title', 'auth-subtitle', 'auth-alert', 'login-form', 'login-passcode', 'login-submit',
      'setup-form', 'setup-pairing', 'setup-passcode', 'setup-device', 'setup-submit',
      'auth-open-local', 'auth-back', 'shell', 'side-brand', 'side-conn-dot', 'side-conn-text',
      'sidebar-nav', 'side-device', 'side-version', 'sidebar-logout',
      'page-title', 'page-sub', 'conn-pill', 'conn-pill-dot', 'conn-pill-text', 'btn-theme',
      'btn-theme-icon', 'btn-settings', 'btn-settings-icon', 'offline-banner', 'offline-retry',
      'view', 'bottom-nav'
    ].forEach(function (id) {
      dom[id.replace(/-([a-z])/g, function (m, ch) { return ch.toUpperCase(); })] = byId(id);
    });
  }

  function sectionIds() {
    return ORDER.filter(function (id) { return !!NS.sections[id]; });
  }

  function sectionMeta(id) {
    return NS.sections[id] || { title: id, icon: 'info' };
  }

  // ================= Экраны =================
  function showScreen(name) {
    var screens = { boot: dom.bootScreen, connection: dom.connectionScreen, auth: dom.authScreen, shell: dom.shell };
    Object.keys(screens).forEach(function (key) {
      if (screens[key]) screens[key].hidden = key !== name;
    });
    document.documentElement.classList.remove('no-scroll');
    if (name !== 'shell') {
      if (NS.settings && typeof NS.settings.close === 'function') NS.settings.close();
    }
  }

  function setBootText(text) {
    if (dom.bootText) dom.bootText.textContent = text;
  }

  // ================= Подключение =================
  function isCrossOriginBase() {
    var base = api.getBase();
    if (!base) return false;
    try { return new URL(base).origin !== location.origin; } catch (e) { return true; }
  }

  function startConnectionFlow() {
    showScreen('boot');
    setBootText('Проверка подключения…');
    if (!api.getBase()) {
      showConnection({});
      return;
    }
    if (api.isMixedContent()) {
      showConnection({});
      return;
    }
    checkConnection(false);
  }

  async function checkConnection(fromConnection) {
    if (!fromConnection) setBootText('Проверка подключения…');
    try {
      await api.checkHealth();
      if (!fromConnection) setBootText('Проверка сессии…');
      var status = await api.authStatus();
      showAuthOrApp(status);
    } catch (err) {
      showConnection({
        error: (err && err.message) || 'Не удалось подключиться к панели EVA.',
        kind: err && (err.code === 'cors' || err.code === 'mixed_content') ? 'warn' : 'error'
      });
    }
  }

  function showConnection(opts) {
    opts = opts || {};
    showScreen('connection');
    var mode = api.getMode();
    var base = api.getBase();
    var saved = api.getSavedRemoteBase();
    var address = base || saved;
    var mixed = api.isMixedContent();
    var errorText = opts.error || '';

    dom.connSubtitle.textContent = mode === 'local'
      ? 'Панель открыта с локального адреса. Проверяем соединение с API EVA.'
      : 'Укажите адрес панели EVA в домашней сети. В браузере сохраняется только адрес — без кодов доступа и ключей.';
    dom.connForm.hidden = mode !== 'remote';
    dom.connLocal.hidden = mode !== 'local';
    dom.connLocalBase.textContent = mode === 'local' ? (location.origin || api.getOrigin()) : '';
    if (mode === 'remote') dom.connBase.value = saved || '';
    dom.connRetry.hidden = mode !== 'local';

    var canSwitch = api.isLocalPage();
    dom.connSwitchMode.hidden = !canSwitch;
    dom.connSwitchMode.textContent = mode === 'local' ? 'Настроить удалённый адрес' : 'Использовать локальную панель';

    if (mode === 'remote') {
      dom.connOpenLocal.hidden = false;
      if (address) {
        dom.connOpenLocal.href = address;
        dom.connOpenLocal.classList.remove('is-disabled');
        dom.connOpenLocal.removeAttribute('aria-disabled');
        dom.connOpenLocal.removeAttribute('tabindex');
        dom.connOpenLocal.removeAttribute('title');
      } else {
        dom.connOpenLocal.removeAttribute('href');
        dom.connOpenLocal.classList.add('is-disabled');
        dom.connOpenLocal.setAttribute('aria-disabled', 'true');
        dom.connOpenLocal.setAttribute('tabindex', '-1');
        dom.connOpenLocal.title = 'Сначала укажите адрес панели';
      }
    } else {
      dom.connOpenLocal.hidden = true;
    }

    var note = '';
    if (mixed) {
      note = 'Страница открыта по HTTPS, а панель — по HTTP. Браузер блокирует такие запросы (mixed content), и обойти эту защиту нельзя. Откройте локальную панель по её адресу.';
    } else if (api.isFileProtocol()) {
      note = 'Файл открыт через file://. Браузер может блокировать запросы к локальной сети (CORS или политика file://). Для управления откройте локальную панель по её адресу.';
    } else if (mode === 'remote' && !address) {
      note = 'Сначала укажите адрес панели в поле выше — после этого здесь появится ссылка «Открыть локальную панель».';
    } else if (mode === 'remote') {
      note = 'Если панель не открывается по этому адресу в браузере, откройте локальную панель напрямую.';
    }
    dom.connModeNote.hidden = !note;
    dom.connModeNote.textContent = note;

    if (mixed) {
      ui.showAlert(dom.connAlert, 'Браузер блокирует запросы со страницы HTTPS к панели по HTTP (mixed content). Это ограничение браузера, обойти его нельзя.', 'warn');
    } else if (errorText) {
      ui.showAlert(dom.connAlert, errorText, opts.kind || 'error');
    } else {
      ui.showAlert(dom.connAlert, '', 'info');
    }

    if (opts.status) dom.connStatus.textContent = opts.status;
    else if (mode === 'remote' && !address && !mixed && !errorText) {
      dom.connStatus.textContent = 'Укажите адрес панели и нажмите «Проверить подключение».';
    } else dom.connStatus.textContent = '';
  }

  // ================= Вход =================
  function showAuthOrApp(status) {
    if (status && status.authenticated === true) {
      // Session cookie is already valid (for example after a page reload).
      // Run the same cross-origin check and enter the app. Calling an
      // undefined onAuthSuccess() here broke the local panel with a valid
      // session ("onAuthSuccess is not defined").
      afterAuthSuccess().catch(function (err) {
        showAuth(status, (err && err.message) || 'Не удалось открыть панель.');
      });
    } else {
      showAuth(status || api.getAuth());
    }
  }

  function remoteWarningText() {
    return 'Удалённый режим: вход с другого адреса может не сохраниться из-за CORS или SameSite-куки. Для управления откройте локальную панель по её адресу.';
  }

  function showAuth(status, notice, noticeKind) {
    stopPolling();
    resetView();
    store.dashboard = null;
    store.online = false;
    store.pending = false;
    store.error = '';
    showScreen('auth');

    status = status || {};
    var needsSetup = status.needs_setup === true;
    var device = status.device_name ? String(status.device_name) : (api.getAuth().deviceName || '');
    dom.authTitle.textContent = needsSetup ? 'Первичная настройка' : 'Вход в панель';
    if (needsSetup) {
      dom.authSubtitle.textContent = (device ? 'Станция: ' + device + '. ' : '') + 'Введите код сопряжения с экрана станции, придумайте код доступа и назовите устройство.';
    } else {
      dom.authSubtitle.textContent = (device ? 'Устройство: ' + device + '. ' : '') + 'Введите код доступа к панели.';
    }

    dom.loginForm.hidden = needsSetup;
    dom.setupForm.hidden = !needsSetup;
    dom.loginPasscode.value = '';
    dom.setupPasscode.value = '';
    if (needsSetup) {
      dom.setupPairing.value = '';
      dom.setupDevice.value = device || '';
    }

    var base = api.getBase();
    var canOpen = api.getMode() === 'remote' && /^https?:\/\//i.test(base || '');
    dom.authOpenLocal.hidden = !canOpen;
    if (canOpen) dom.authOpenLocal.href = base;
    else dom.authOpenLocal.removeAttribute('href');

    if (notice) {
      ui.showAlert(dom.authAlert, notice, noticeKind || 'warn');
    } else if (api.getMode() === 'remote') {
      ui.showAlert(dom.authAlert, remoteWarningText(), 'info');
    } else {
      ui.showAlert(dom.authAlert, '', 'info');
    }

    window.setTimeout(function () {
      var target = needsSetup ? dom.setupPairing : dom.loginPasscode;
      if (target && !dom.authScreen.hidden) target.focus();
    }, 0);
  }

  function resetView() {
    if (currentCleanup) {
      try { currentCleanup(); } catch (e) { /* раздел не должен ломать выход */ }
      currentCleanup = null;
    }
    currentId = null;
    if (dom.view) ui.clear(dom.view);
  }

  async function verifyCrossOriginSession() {
    // На чужом origin сессионная кука может не сохраниться. Проверяем это до входа в приложение.
    try {
      var status = await api.authStatus();
      if (status && status.authenticated === true) return true;
      return false;
    } catch (e) {
      return false;
    }
  }

  async function afterAuthSuccess() {
    if (isCrossOriginBase()) {
      var ok = await verifyCrossOriginSession();
      if (!ok) {
        api.clearAuth();
        showAuth({
          paired: true,
          authenticated: false,
          needs_setup: false,
          device_name: api.getAuth().deviceName
        }, 'Браузер не сохранил сессию панели: запросы с другого адреса блокируются (CORS или SameSite-куки). Для управления откройте локальную панель по её адресу.');
        return;
      }
    }
    enterApp();
  }

  async function handleLogin(event) {
    event.preventDefault();
    var passcode = dom.loginPasscode.value;
    if (!passcode) {
      ui.showAlert(dom.authAlert, 'Введите код доступа.', 'error');
      dom.loginPasscode.focus();
      return;
    }
    ui.withBusy(dom.loginSubmit, async function () {
      ui.showAlert(dom.authAlert, 'Проверяем код доступа…', 'info');
      try {
        await api.login(passcode);
        dom.loginPasscode.value = '';
        await afterAuthSuccess();
      } catch (err) {
        dom.loginPasscode.value = '';
        ui.showAlert(dom.authAlert, err.message || 'Не удалось войти в панель.', 'error');
        dom.loginPasscode.focus();
      }
    });
  }

  async function handleSetup(event) {
    event.preventDefault();
    var pairing = dom.setupPairing.value.trim();
    var passcode = dom.setupPasscode.value;
    var device = dom.setupDevice.value.trim();
    if (!pairing) {
      ui.showAlert(dom.authAlert, 'Введите код сопряжения с экрана станции.', 'error');
      dom.setupPairing.focus();
      return;
    }
    if (!passcode) {
      ui.showAlert(dom.authAlert, 'Придумайте код доступа.', 'error');
      dom.setupPasscode.focus();
      return;
    }
    if (!device) {
      ui.showAlert(dom.authAlert, 'Укажите имя устройства.', 'error');
      dom.setupDevice.focus();
      return;
    }
    ui.withBusy(dom.setupSubmit, async function () {
      ui.showAlert(dom.authAlert, 'Настраиваем панель…', 'info');
      try {
        await api.setup({ pairing_code: pairing, passcode: passcode, device_name: device });
        dom.setupPasscode.value = '';
        await afterAuthSuccess();
      } catch (err) {
        dom.setupPasscode.value = '';
        ui.showAlert(dom.authAlert, err.message || 'Не удалось завершить настройку.', 'error');
      }
    });
  }

  // ================= Оболочка =================
  function updateThemeButton() {
    if (!dom.btnThemeIcon || !NS.theme) return;
    var dark = NS.theme.resolved() === 'dark';
    ui.clear(dom.btnThemeIcon);
    dom.btnThemeIcon.appendChild(icon(dark ? 'sun' : 'moon', 18));
    dom.btnTheme.setAttribute('aria-label', dark ? 'Включить светлую тему' : 'Включить тёмную тему');
    dom.btnTheme.title = dark ? 'Светлая тема' : 'Тёмная тема';
  }

  function navButton(section, extraClass) {
    var meta = sectionMeta(section);
    var btn = el('button', {
      type: 'button',
      class: 'nav-item' + (extraClass ? ' ' + extraClass : ''),
      dataset: { section: section },
      attrs: { title: meta.title }
    }, el('span', { class: 'nav-item__icon' }, icon(meta.icon || 'info', 20)), el('span', { class: 'nav-item__label', text: meta.title }));
    btn.addEventListener('click', function () { go(section); });
    return btn;
  }

  function buildShell() {
    if (shellBuilt) return;
    shellBuilt = true;

    if (dom.btnSettingsIcon) { ui.clear(dom.btnSettingsIcon); dom.btnSettingsIcon.appendChild(icon('sliders', 18)); }
    updateThemeButton();

    var sideLogout = dom.sidebarLogout;
    if (sideLogout) {
      ui.clear(sideLogout);
      sideLogout.appendChild(icon('logout', 18));
      sideLogout.appendChild(el('span', { text: 'Выйти' }));
    }

    ui.clear(dom.sidebarNav);
    ui.clear(dom.bottomNav);
    sectionIds().forEach(function (id) {
      dom.sidebarNav.appendChild(navButton(id, 'nav-item--side'));
    });

    MOBILE_IDS.forEach(function (id) {
      if (!NS.sections[id]) return;
      dom.bottomNav.appendChild(navButton(id, 'bottom-nav__item'));
    });
  }

  function setActiveNav(id) {
    Array.prototype.forEach.call(document.querySelectorAll('[data-section]'), function (btn) {
      var active = btn.getAttribute('data-section') === id;
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
  }

  function updateChrome() {
    if (!dom.connPillText) return;
    var pending = store.pending === true;
    var online = store.online === true;
    var connText = pending ? 'Проверка…' : online ? 'Онлайн' : 'Нет связи';
    dom.connPillText.textContent = connText;
    dom.connPill.className = 'pill conn-pill ' + (pending ? 'pill--neutral' : online ? 'pill--ok' : 'pill--bad');
    if (dom.sideConnText) dom.sideConnText.textContent = pending ? 'Проверка…' : online ? 'Соединение установлено' : 'Нет связи';
    if (dom.sideConnDot) dom.sideConnDot.className = 'status-dot ' + (pending ? '' : online ? 'status-dot--on' : 'status-dot--off');

    var auth = api.getAuth();
    var device = store.dashboard && store.dashboard.device_name ? String(store.dashboard.device_name) : (auth.deviceName || 'EVA');
    var version = store.dashboard && store.dashboard.version ? String(store.dashboard.version) : '';
    if (dom.sideDevice) dom.sideDevice.textContent = device;
    if (dom.sideVersion) dom.sideVersion.textContent = version ? 'v' + version.replace(/^v/i, '') : '';
    if (dom.pageSub) dom.pageSub.textContent = 'EVA REBORN' + (device && device !== 'EVA' ? ' · ' + device : ' · Control Center');

    var showBanner = auth.authenticated === true && !pending && !online;
    if (dom.offlineBanner) dom.offlineBanner.hidden = !showBanner;
  }

  // ================= Навигация =================
  function parseRoute() {
    var hash = location.hash || '';
    if (hash.indexOf('#/') !== 0) return { id: '', tab: '' };
    var raw = hash.slice(2);
    var queryIndex = raw.indexOf('?');
    var query = queryIndex >= 0 ? raw.slice(queryIndex + 1) : '';
    var path = queryIndex >= 0 ? raw.slice(0, queryIndex) : raw;
    var parts = path.split('/').filter(Boolean);
    var id = parts[0] || '';
    var tab = parts[1] || '';
    if (query) {
      try {
        var params = new URLSearchParams(query);
        var queryTab = params.get('tab');
        if (queryTab) tab = queryTab;
      } catch (e) { /* ignore */ }
    }
    try {
      id = decodeURIComponent(id);
      tab = decodeURIComponent(tab);
    } catch (e) { /* ignore */ }
    return { id: id, tab: tab };
  }

  /** Разобрать адрес и перенаправить старые разделы на новые вкладки. */
  function normalizeRoute() {
    var route = parseRoute();
    var old = OLD_ROUTES[route.id];
    if (old) {
      var target = '#/' + old.id + (old.tab ? '?tab=' + encodeURIComponent(old.tab) : '');
      try { history.replaceState(null, '', target); } catch (e) { /* ignore */ }
      route = { id: old.id, tab: old.tab || '' };
    }
    if (ORDER.indexOf(route.id) < 0 || !NS.sections[route.id]) return { id: '', tab: '' };
    return route;
  }

  function go(id, tab) {
    if (ORDER.indexOf(id) < 0 || !NS.sections[id]) id = 'home';
    var target = '#/' + id + (tab ? '?tab=' + encodeURIComponent(tab) : '');
    if (location.hash === target) {
      if (dom.shell && !dom.shell.hidden) {
        if (tab && NS.sections[id].setTab) {
          try { NS.sections[id].setTab(tab); } catch (e) { renderSection(id, tab); }
        } else renderSection(id, tab);
      }
      return;
    }
    location.hash = target;
  }

  function renderSection(id, tab) {
    if (ORDER.indexOf(id) < 0 || !NS.sections[id]) id = 'home';
    var route = parseRoute();
    var requestedTab = typeof tab === 'string' ? tab : (route.id === id ? route.tab : '');
    if (currentId === id && dom.view && dom.view.firstChild) {
      if (requestedTab && NS.sections[id].setTab) {
        try { NS.sections[id].setTab(requestedTab); } catch (e) { /* ignore */ }
      }
      return;
    }
    if (currentCleanup) {
      try { currentCleanup(); } catch (e) { /* ignore */ }
      currentCleanup = null;
    }
    currentId = id;
    store.section = id;
    if (!dom.view) return;
    ui.clear(dom.view);
    var meta = sectionMeta(id);
    if (dom.pageTitle) dom.pageTitle.textContent = meta.title || id;
    document.title = (meta.title || 'EVA Control Center') + ' — EVA Control Center';
    setActiveNav(id);
    try {
      var cleanup = NS.sections[id].mount(dom.view, { navigate: go, tab: requestedTab });
      if (typeof cleanup === 'function') currentCleanup = cleanup;
    } catch (err) {
      dom.view.appendChild(ui.notice('Не удалось открыть раздел: ' + ((err && err.message) || 'неизвестная ошибка'), 'error'));
    }
    try { window.scrollTo(0, 0); } catch (e) { /* ignore */ }
  }

  function onHashChange() {
    if (!dom.shell || dom.shell.hidden) return;
    if (!api.getAuth().authenticated) return;
    var route = normalizeRoute();
    if (!route.id) {
      try { history.replaceState(null, '', '#/home'); } catch (e) { /* ignore */ }
      route = { id: 'home', tab: '' };
    }
    renderSection(route.id, route.tab);
  }

  // ================= Опрос дашборда =================
  function emitDashboard() {
    NS.emit('eva:dashboard', {
      dashboard: store.dashboard,
      online: store.online,
      pending: store.pending,
      error: store.error || ''
    });
    updateChrome();
  }

  function schedulePoll(delay) {
    if (!polling || pollPaused) return;
    if (document.hidden) return;
    if (pollTimer) window.clearTimeout(pollTimer);
    pollTimer = window.setTimeout(function () {
      pollTimer = null;
      pollNow();
    }, delay);
  }

  function pollNow() {
    if (!polling || pollPaused) return Promise.resolve();
    if (pollInFlight && currentPollPromise) return currentPollPromise;
    pollInFlight = true;
    if (pollTimer) {
      window.clearTimeout(pollTimer);
      pollTimer = null;
    }
    var promise = (async function () {
      try {
        var data = await api.get('/dashboard');
        if (!polling) return;
        pollFailures = 0;
        store.dashboard = data && typeof data === 'object' ? data : null;
        store.online = !!store.dashboard;
        store.pending = false;
        store.error = store.dashboard ? '' : 'Панель вернула пустой ответ дашборда.';
        store.lastUpdate = Date.now();
        emitDashboard();
        schedulePoll(2500);
      } catch (err) {
        if (!polling) return;
        if (err && err.code === 'http_401') return;
        pollFailures++;
        store.dashboard = null;
        store.online = false;
        store.pending = false;
        store.error = (err && err.message) || 'Нет соединения с панелью EVA.';
        store.lastUpdate = Date.now();
        emitDashboard();
        var delay = Math.min(15000, 2500 * Math.pow(2, Math.min(pollFailures, 3)));
        schedulePoll(delay);
      } finally {
        pollInFlight = false;
        currentPollPromise = null;
      }
    })();
    currentPollPromise = promise;
    return promise;
  }

  function startPolling() {
    if (polling) {
      pollPaused = false;
      return;
    }
    polling = true;
    pollPaused = false;
    pollFailures = 0;
    store.pending = true;
    store.online = false;
    store.dashboard = null;
    store.error = '';
    emitDashboard();
    pollNow();
  }

  function stopPolling() {
    polling = false;
    pollPaused = false;
    if (pollTimer) {
      window.clearTimeout(pollTimer);
      pollTimer = null;
    }
  }

  function retryNow() {
    if (!polling) {
      if (api.getAuth().authenticated) {
        startPolling();
        return currentPollPromise || Promise.resolve();
      }
      return Promise.resolve();
    }
    pollPaused = false;
    if (pollInFlight) {
      var wait = currentPollPromise || Promise.resolve();
      return wait.then(function () { return polling ? retryNow() : undefined; });
    }
    if (pollTimer) {
      window.clearTimeout(pollTimer);
      pollTimer = null;
    }
    return pollNow();
  }

  function onEvaStopped() {
    pollPaused = true;
    if (pollTimer) {
      window.clearTimeout(pollTimer);
      pollTimer = null;
    }
    store.dashboard = null;
    store.online = false;
    store.pending = false;
    store.error = 'EVA остановлена. Запустите её перезагрузкой станции или командой S98zeva start, затем нажмите «Повторить».';
    store.lastUpdate = Date.now();
    emitDashboard();
  }

  function enterApp() {
    resetView();
    if (dom.authAlert) ui.showAlert(dom.authAlert, '', 'info');
    showScreen('shell');
    buildShell();
    updateChrome();
    startPolling();
    var route = normalizeRoute();
    if (!route.id) {
      try { history.replaceState(null, '', '#/home'); } catch (e) { /* ignore */ }
      route = { id: 'home', tab: '' };
    }
    renderSection(route.id, route.tab);
  }

  async function logout() {
    if (loggingOut) throw new Error('Выход уже выполняется.');
    loggingOut = true;
    try {
      try {
        await api.logout();
      } catch (err) {
        if (!(err && err.code === 'http_401')) throw err;
      }
      stopPolling();
      store.dashboard = null;
      store.online = false;
      store.pending = false;
      store.error = '';
      if (NS.settings && typeof NS.settings.close === 'function') NS.settings.close();
      showAuth({
        paired: true,
        authenticated: false,
        needs_setup: false,
        device_name: api.getAuth().deviceName
      }, 'Вы вышли из панели. Введите код доступа, чтобы войти снова.', 'info');
      ui.toast('Вы вышли из панели.', 'success');
    } finally {
      loggingOut = false;
    }
  }

  function onUnauthorized(event) {
    if (loggingOut) return;
    if (dom.authScreen && !dom.authScreen.hidden) return;
    var message = event && event.detail && event.detail.message ? event.detail.message : 'Сессия истекла. Войдите снова.';
    stopPolling();
    store.dashboard = null;
    store.online = false;
    store.pending = false;
    store.error = '';
    if (NS.settings && typeof NS.settings.close === 'function') NS.settings.close();
    showAuth({
      paired: api.getAuth().paired,
      authenticated: false,
      needs_setup: false,
      device_name: api.getAuth().deviceName
    }, message);
    ui.toast('Сессия истекла. Войдите снова.', 'warn');
  }

  // ================= Обработчики =================
  function bindConnection() {
    dom.connForm.addEventListener('submit', function (event) {
      event.preventDefault();
      ui.withBusy(dom.connCheck, async function () {
        try {
          api.setRemoteBase(dom.connBase.value);
        } catch (err) {
          ui.showAlert(dom.connAlert, err.message || 'Некорректный адрес панели.', 'error');
          dom.connBase.focus();
          return;
        }
        if (api.isMixedContent()) {
          showConnection({});
          return;
        }
        dom.connStatus.textContent = 'Проверка подключения…';
        await checkConnection(true);
      });
    });
    dom.connRetry.addEventListener('click', function () {
      ui.withBusy(dom.connRetry, function () {
        dom.connStatus.textContent = 'Проверка подключения…';
        return checkConnection(true);
      }).catch(function (err) {
        showConnection({ error: (err && err.message) || 'Ошибка подключения.', kind: 'error' });
      });
    });
    dom.connOpenLocal.addEventListener('click', function (event) {
      if (!dom.connOpenLocal.getAttribute('href')) event.preventDefault();
    });
    dom.connSwitchMode.addEventListener('click', function () {
      var mode = api.getMode();
      try {
        api.setMode(mode === 'local' ? 'remote' : 'local');
        startConnectionFlow();
      } catch (err) {
        ui.showAlert(dom.connAlert, err.message || 'Не удалось сменить режим подключения.', 'error');
      }
    });
    dom.authBack.addEventListener('click', function () { showConnection({}); });
  }

  function bindAuth() {
    dom.loginForm.addEventListener('submit', handleLogin);
    dom.setupForm.addEventListener('submit', handleSetup);
  }

  function bindStatic() {
    dom.btnTheme.addEventListener('click', function () {
      if (NS.theme) NS.theme.toggle();
    });
    dom.btnSettings.addEventListener('click', function () {
      if (NS.settings && typeof NS.settings.open === 'function') NS.settings.open();
    });
    dom.sideBrand.addEventListener('click', function () { go('home'); });
    dom.sidebarLogout.addEventListener('click', function () {
      ui.withBusy(dom.sidebarLogout, function () {
        return logout().catch(function (err) {
          ui.toast((err && err.message) || 'Не удалось выйти из панели.', 'error');
        });
      });
    });
    dom.offlineRetry.addEventListener('click', function () {
      ui.withBusy(dom.offlineRetry, function () {
        return retryNow().catch(function () {
          if (store.error) ui.toast(store.error, 'error');
        });
      });
    });
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('eva:unauthorized', onUnauthorized);
    window.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (pollTimer) {
          window.clearTimeout(pollTimer);
          pollTimer = null;
        }
      } else if (polling && !pollPaused && api.getAuth().authenticated) {
        if (pollTimer) {
          window.clearTimeout(pollTimer);
          pollTimer = null;
        }
        pollNow();
      }
    });
    window.addEventListener('online', function () {
      if (polling && !pollPaused && api.getAuth().authenticated) retryNow();
    });
  }

  function registerServiceWorker() {
    if (window.EVA_STANDALONE) return;
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    window.addEventListener('load', function () {
      try {
        navigator.serviceWorker.register('sw.js').catch(function () {
          /* офлайн-кеш не критичен для работы панели */
        });
      } catch (e) { /* ignore */ }
    });
  }

  function init() {
    if (initialized) return;
    initialized = true;
    cacheDom();
    if (NS.settings && typeof NS.settings.init === 'function') NS.settings.init();
    if (NS.theme && typeof NS.theme.onChange === 'function') NS.theme.onChange(updateThemeButton);
    bindConnection();
    bindAuth();
    bindStatic();
    updateThemeButton();
    registerServiceWorker();
    startConnectionFlow();
  }

  NS.app = {
    navigate: go,
    retryNow: retryNow,
    refreshDashboard: retryNow,
    logout: logout,
    onEvaStopped: onEvaStopped,
    pausePolling: onEvaStopped,
    resumePolling: retryNow,
    getStore: function () { return store; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
