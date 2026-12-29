/* EVA Control Center — панель настроек (подключение, тема, параметры /settings). */
(function () {
  'use strict';
  var NS = window.EVA = window.EVA || {};
  var ui = NS.ui;
  var api = NS.api;
  var el = ui.el;
  var icon = ui.icon;

  var initialized = false;
  var isOpen = false;
  var lastFocus = null;
  var reqId = 0;
  var overlay = null;
  var drawer = null;
  var body = null;
  var dataRoot = null;
  var conn = null;
  var themeButtons = {};
  var closeBtn = null;

  function open() {
    if (!initialized) init();
    if (isOpen) return;
    isOpen = true;
    lastFocus = document.activeElement;
    overlay.hidden = false;
    drawer.hidden = false;
    document.documentElement.classList.add('no-scroll');
    var app = document.getElementById('app');
    if (app) app.inert = true;
    refreshConnection();
    loadSettings();
    updateThemeButtons();
    window.setTimeout(function () { if (closeBtn) closeBtn.focus(); }, 0);
  }

  function close() {
    if (!initialized || !isOpen) return;
    isOpen = false;
    overlay.hidden = true;
    drawer.hidden = true;
    document.documentElement.classList.remove('no-scroll');
    var app = document.getElementById('app');
    if (app) app.inert = false;
    reqId++;
    if (lastFocus && typeof lastFocus.focus === 'function' && lastFocus.isConnected) {
      try { lastFocus.focus(); } catch (e) { /* ignore */ }
    }
    lastFocus = null;
  }

  function closeIcon() {
    return el('span', { class: 'drawer__close-inner' }, icon('x', 20));
  }

  function buildConnectionCard() {
    var modeNote = el('p', { class: 'set-conn__mode', text: '' });
    var baseCode = el('code', { class: 'code' });
    var alert = el('div', { class: 'alert', hidden: true });
    var input = el('input', {
      id: 'set-remote-base',
      class: 'input',
      type: 'url',
      inputmode: 'url',
      autocomplete: 'off',
      autocapitalize: 'off',
      spellcheck: false,
      placeholder: 'http://<адрес-спикера>:8787'
    });
    var form = el('form', { class: 'form-stack', novalidate: true, hidden: true },
      el('label', { class: 'field', for: 'set-remote-base' },
        el('span', { class: 'field__label', text: 'Адрес удалённой панели' }),
        input,
        el('span', { class: 'field__hint', text: 'Сохраняется в браузере только адрес. После смены адреса потребуется войти заново.' })
      ),
      el('div', { class: 'form-actions' },
        ui.button({ label: 'Сохранить адрес и перезагрузить', icon: 'save', variant: 'primary', type: 'submit' })
      )
    );
    var openLink = el('a', { class: 'btn btn--ghost', target: '_blank', rel: 'noopener noreferrer', hidden: true }, icon('external', 18), el('span', { text: 'Открыть локальную панель' }));
    var switchBtn = el('button', { class: 'link-btn', type: 'button', hidden: true });
    var root = el('section', { class: 'set-card' },
      el('h3', { class: 'set-card__title', text: 'Подключение' }),
      modeNote,
      el('p', { class: 'set-card__hint' }, 'Адрес панели: ', baseCode),
      alert,
      form,
      el('div', { class: 'set-card__actions' }, openLink, switchBtn)
    );

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      try {
        var normalized = api.setRemoteBase(input.value);
        input.value = normalized;
        ui.showAlert(alert, 'Адрес сохранён. Перезагружаем панель…', 'success');
        window.setTimeout(function () { window.location.reload(); }, 500);
      } catch (err) {
        ui.showAlert(alert, err.message || 'Не удалось сохранить адрес.', 'error');
      }
    });

    switchBtn.addEventListener('click', async function () {
      var toRemote = api.getMode() === 'local';
      var ok = await ui.confirmDialog({
        title: 'Сменить режим подключения?',
        message: toRemote
          ? 'Панель перейдёт на удалённый адрес. Потребуется указать адрес и войти заново.'
          : 'Панель будет использовать адрес этой страницы. Потребуется войти заново.',
        confirmText: 'Продолжить'
      });
      if (!ok) return;
      try {
        api.setMode(toRemote ? 'remote' : 'local');
        window.location.reload();
      } catch (err) {
        ui.toast(err.message || 'Не удалось сменить режим.', 'error');
      }
    });

    return { root: root, modeNote: modeNote, baseCode: baseCode, alert: alert, input: input, form: form, openLink: openLink, switchBtn: switchBtn };
  }

  function refreshConnection() {
    if (!conn) return;
    var mode = api.getMode();
    var base = api.getBase();
    var auth = api.getAuth();
    conn.modeNote.textContent = mode === 'local' ? 'Режим: локальная панель' : 'Режим: удалённая панель';
    conn.baseCode.textContent = base || auth.base || '—';
    conn.input.value = api.getSavedRemoteBase();
    conn.form.hidden = mode !== 'remote';
    var canOpen = /^https?:\/\//i.test(base || '');
    conn.openLink.hidden = !canOpen;
    if (canOpen) conn.openLink.href = base;
    else conn.openLink.removeAttribute('href');

    var warning = '';
    if (api.isMixedContent()) {
      warning = 'Страница открыта по HTTPS, а панель — по HTTP. Браузер блокирует такие запросы (mixed content). Откройте локальную панель по её адресу.';
    } else if (api.isFileProtocol()) {
      warning = 'Файл открыт через file://. Браузер может блокировать запросы к локальной сети (CORS/политика file://). Для управления откройте локальную панель по её адресу.';
    }
    ui.showAlert(conn.alert, warning, 'warn');

    var showSwitch = false;
    var switchRemote = false;
    if (api.isLocalPage()) {
      showSwitch = true;
      switchRemote = mode === 'local';
    }
    conn.switchBtn.hidden = !showSwitch;
    conn.switchBtn.textContent = switchRemote ? 'Настроить удалённый адрес' : 'Использовать локальную панель';
  }

  function applyThemeButtons() {
    var current = NS.theme.get();
    Object.keys(themeButtons).forEach(function (key) {
      var active = key === current;
      themeButtons[key].classList.toggle('is-active', active);
      themeButtons[key].setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function updateThemeButtons() { applyThemeButtons(); }

  function buildAppearanceCard() {
    var names = { auto: 'Авто', dark: 'Тёмная', light: 'Светлая' };
    var icons = { auto: 'monitor', dark: 'moon', light: 'sun' };
    var group = el('div', { class: 'segmented', attrs: { role: 'group', 'aria-label': 'Тема оформления' } });
    NS.theme.modes.forEach(function (mode) {
      var btn = el('button', { type: 'button', class: 'segmented__btn' }, icon(icons[mode], 18), el('span', { text: names[mode] }));
      btn.addEventListener('click', function () {
        NS.theme.set(mode);
        applyThemeButtons();
      });
      themeButtons[mode] = btn;
      group.appendChild(btn);
    });
    return el('section', { class: 'set-card' },
      el('h3', { class: 'set-card__title', text: 'Оформление' }),
      el('p', { class: 'set-card__hint', text: 'Тема сохраняется только в этом браузере.' }),
      group
    );
  }

  function field(labelText, control, hint) {
    return el('label', { class: 'field' },
      el('span', { class: 'field__label', text: labelText }),
      control,
      hint ? el('span', { class: 'field__hint', text: hint }) : null
    );
  }

  function numberInput(value, attrs) {
    return el('input', Object.assign({ class: 'input', type: 'number', step: '1', value: value === undefined || value === null ? '' : String(value) }, attrs || {}));
  }

  function textInput(value, attrs) {
    return el('input', Object.assign({ class: 'input', type: 'text', autocomplete: 'off', spellcheck: false, value: value === undefined || value === null ? '' : String(value) }, attrs || {}));
  }

  function textArea(value, rows) {
    return el('textarea', { class: 'input textarea', rows: String(rows || 3), spellcheck: false, value: value === undefined || value === null ? '' : String(value) });
  }

  function rangeRow(labelText, value, min, max, step, format, hint) {
    var out = el('output', { class: 'range__value' });
    var input = el('input', { class: 'range', type: 'range', min: String(min), max: String(max), step: String(step), value: String(value) });
    function sync() { out.textContent = format(Number(input.value)); }
    input.addEventListener('input', sync);
    sync();
    var label = el('label', { class: 'field' },
      el('span', { class: 'field__label' }, el('span', { text: labelText }), out),
      input,
      hint ? el('span', { class: 'field__hint', text: hint }) : null
    );
    return { node: label, input: input };
  }

  function card(title, hint) {
    var msg = el('div', { class: 'alert', hidden: true });
    var rows = el('div', { class: 'set-card__rows' });
    var saveBtn = ui.button({ label: 'Сохранить', icon: 'save', variant: 'primary' });
    var root = el('section', { class: 'set-card' },
      el('h3', { class: 'set-card__title', text: title }),
      hint ? el('p', { class: 'set-card__hint', text: hint }) : null,
      rows,
      msg,
      el('div', { class: 'set-card__actions' }, saveBtn)
    );
    return { root: root, rows: rows, msg: msg, saveBtn: saveBtn };
  }

  function saveHandler(c, buildBody) {
    c.saveBtn.addEventListener('click', function () {
      ui.withBusy(c.saveBtn, async function () {
        try {
          var body = buildBody();
          await api.put('/settings', body);
          ui.toast('Настройки сохранены.', 'success');
          await loadSettings();
        } catch (err) {
          ui.showAlert(c.msg, err.message || 'Не удалось сохранить настройки.', 'error');
        }
      });
    });
  }

  function requireNumber(value, label) {
    var n = Number(value);
    if (!isFinite(n)) throw new Error('Поле «' + label + '» должно быть числом.');
    return n;
  }

  function buildAiCard(src) {
    var c = card('Нейросеть', 'Параметры генерации. Выбор провайдера, модели и ключей — в разделе «Ева → Интеллект».');
    var has = { temperature: false, max_tokens: false, context_messages: false, system_extra: false, fallback: false };
    var temp = null, maxTokens = null, context = null, extra = null, fallback = null;

    if (Number.isFinite(Number(src.temperature))) {
      has.temperature = true;
      temp = rangeRow('Температура', Number(src.temperature), 0, 2, 0.05, function (v) { return v.toFixed(2); });
      c.rows.appendChild(temp.node);
    }
    if (Number.isFinite(Number(src.max_tokens))) {
      has.max_tokens = true;
      maxTokens = numberInput(src.max_tokens, { min: '1', max: '32768' });
      c.rows.appendChild(field('Максимум токенов', maxTokens));
    }
    if (Number.isFinite(Number(src.context_messages))) {
      has.context_messages = true;
      context = numberInput(src.context_messages, { min: '0', max: '50' });
      c.rows.appendChild(field('Сообщений в контексте', context));
    }
    if (typeof src.system_extra === 'string') {
      has.system_extra = true;
      extra = textArea(src.system_extra, 3);
      c.rows.appendChild(field('Дополнительный системный промпт', extra));
    }
    if (Array.isArray(src.fallback)) {
      has.fallback = true;
      fallback = textInput(src.fallback.join(', '), { placeholder: 'через запятую' });
      c.rows.appendChild(field('Резервные провайдеры', fallback, 'Идентификаторы через запятую, в порядке резервирования.'));
    }
    if (!c.rows.children.length) return null;
    saveHandler(c, function () {
      var ai = {};
      if (has.temperature) ai.temperature = requireNumber(temp.input.value, 'Температура');
      if (has.max_tokens) ai.max_tokens = Math.round(requireNumber(maxTokens.value, 'Максимум токенов'));
      if (has.context_messages) ai.context_messages = Math.round(requireNumber(context.value, 'Сообщений в контексте'));
      if (has.system_extra) ai.system_extra = extra.value;
      if (has.fallback) {
        ai.fallback = fallback.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
      }
      return { ai: ai };
    });
    return c.root;
  }

  function buildVoiceCard(src) {
    var c = card('Голос', 'Громкость, ночной режим и поведение ответов.');
    var has = { volume: false, night: false, response_short: false };
    var volume = null, night = null, short = null, resume = null;

    if (Number.isFinite(Number(src.volume))) {
      has.volume = true;
      volume = rangeRow('Громкость голоса', Number(src.volume), 0, 1, 0.05, function (v) { return Math.round(v * 100) + '%'; });
      c.rows.appendChild(volume.node);
    }
    if (typeof src.night === 'boolean') {
      has.night = true;
      night = ui.switchControl({ label: 'Ночной режим', checked: src.night });
      c.rows.appendChild(night.root);
    }
    if (typeof src.response_short === 'boolean') {
      has.response_short = true;
      short = ui.switchControl({ label: 'Короткие ответы', checked: src.response_short });
      c.rows.appendChild(short.root);
    }
    if (typeof src.auto_resume === 'boolean') {
      // В EVA 1.0.0 настройка только хранится: автовозобновления радио/музыки после TTS нет.
      resume = ui.switchControl({
        label: 'Автовозобновление воспроизведения',
        checked: src.auto_resume,
        disabled: true,
        title: 'Не поддерживается в EVA 1.0.0'
      });
      resume.input.disabled = true;
      c.rows.appendChild(resume.root);
      c.rows.appendChild(el('p', { class: 'field__hint', text: 'Не поддерживается в EVA 1.0.0: значение хранится на панели, но EVA не возобновляет радио и музыку после озвучивания.' }));
    }
    if (!c.rows.children.length) return null;
    saveHandler(c, function () {
      var voice = {};
      if (has.volume) voice.volume = requireNumber(volume.input.value, 'Громкость голоса');
      if (has.night) voice.night = night.input.checked;
      if (has.response_short) voice.response_short = short.input.checked;
      return { voice: voice };
    });
    return c.root;
  }

  function buildQuietCard(settings) {
    var qh = settings.quiet_hours && typeof settings.quiet_hours === 'object' ? settings.quiet_hours : null;
    var holidayPresent = typeof settings.holiday_mode === 'boolean';
    if (!qh && !holidayPresent) return null;
    var c = card('Тихие часы', 'В тихие часы станция ограничивает громкость; праздничный режим учитывается станцией.');
    var has = { enabled: false, start: false, end: false, volume_cap: false, holiday_mode: false };
    var enabled = null, start = null, end = null, cap = null, holiday = null;

    if (qh && typeof qh.enabled === 'boolean') {
      has.enabled = true;
      enabled = ui.switchControl({ label: 'Включить тихие часы', checked: qh.enabled });
      c.rows.appendChild(enabled.root);
    }
    if (qh && typeof qh.start === 'string') {
      has.start = true;
      start = el('input', { class: 'input', type: 'time', value: qh.start });
      c.rows.appendChild(field('Начало', start));
    }
    if (qh && typeof qh.end === 'string') {
      has.end = true;
      end = el('input', { class: 'input', type: 'time', value: qh.end });
      c.rows.appendChild(field('Окончание', end));
    }
    if (qh && Number.isFinite(Number(qh.volume_cap))) {
      has.volume_cap = true;
      cap = rangeRow('Предел громкости', Number(qh.volume_cap), 0, 1, 0.05, function (v) { return Math.round(v * 100) + '%'; });
      c.rows.appendChild(cap.node);
    }
    if (holidayPresent) {
      has.holiday_mode = true;
      holiday = ui.switchControl({ label: 'Праздничный режим', checked: settings.holiday_mode });
      c.rows.appendChild(holiday.root);
    }
    if (!c.rows.children.length) return null;
    saveHandler(c, function () {
      var body = {};
      if (has.enabled || has.start || has.end || has.volume_cap) {
        var out = {};
        if (has.enabled) out.enabled = enabled.input.checked;
        if (has.start) out.start = start.value;
        if (has.end) out.end = end.value;
        if (has.volume_cap) out.volume_cap = requireNumber(cap.input.value, 'Предел громкости');
        body.quiet_hours = out;
      }
      if (has.holiday_mode) body.holiday_mode = holiday.input.checked;
      return body;
    });
    return c.root;
  }

  function buildRadioCard(src) {
    var c = card('Радио', 'Ограничения и значения по умолчанию для радиомодуля.');
    var has = { max_bitrate: false, sleep_timer_min: false };
    var bitrate = null, sleep = null;
    if (Number.isFinite(Number(src.max_bitrate))) {
      has.max_bitrate = true;
      bitrate = numberInput(src.max_bitrate, { min: '16', max: '1024' });
      c.rows.appendChild(field('Максимальный битрейт, кбит/с', bitrate));
    }
    if (Number.isFinite(Number(src.sleep_timer_min))) {
      has.sleep_timer_min = true;
      sleep = numberInput(src.sleep_timer_min, { min: '0', max: '1440' });
      c.rows.appendChild(field('Таймер сна по умолчанию, мин', sleep, '0 — без таймера.'));
    }
    if (!c.rows.children.length) return null;
    saveHandler(c, function () {
      var radio = {};
      if (has.max_bitrate) radio.max_bitrate = Math.round(requireNumber(bitrate.value, 'Максимальный битрейт'));
      if (has.sleep_timer_min) radio.sleep_timer_min = Math.round(requireNumber(sleep.value, 'Таймер сна'));
      return { radio: radio };
    });
    return c.root;
  }

  function buildNetworkCard(src) {
    var c = card('Сеть', 'Влияет на доступ станции к интернету. Меняйте, только если понимаете последствия.');
    var has = { use_vpn: false, proxy: false };
    var vpn = null, proxy = null;
    if (typeof src.use_vpn === 'boolean') {
      has.use_vpn = true;
      vpn = ui.switchControl({ label: 'Использовать VPN', checked: src.use_vpn });
      c.rows.appendChild(vpn.root);
    }
    if (typeof src.proxy === 'string') {
      has.proxy = true;
      proxy = textInput(src.proxy, { placeholder: 'http://<адрес-прокси>:<порт>', autocomplete: 'off' });
      c.rows.appendChild(field('Прокси', proxy, 'Оставьте поле пустым, если прокси не используется.'));
    }
    if (!c.rows.children.length) return null;
    saveHandler(c, function () {
      var network = {};
      if (has.use_vpn) network.use_vpn = vpn.input.checked;
      if (has.proxy) network.proxy = proxy.value.trim();
      return { network: network };
    });
    return c.root;
  }

  function buildMusicCard(src) {
    var c = card('Музыка', 'Адрес локального моста ytm-alice.');
    if (typeof src.ytm_url !== 'string') return null;
    var url = textInput(src.ytm_url, { placeholder: 'http://<адрес-моста>:<порт>', inputmode: 'url' });
    c.rows.appendChild(field('Адрес ytm-alice', url));
    saveHandler(c, function () {
      return { music: { ytm_url: url.value.trim() } };
    });
    return c.root;
  }

  function renderSettings(settings) {
    ui.clear(dataRoot);
    if (!settings || typeof settings !== 'object') {
      dataRoot.appendChild(ui.notice('Панель не вернула настройки.', 'error'));
      return;
    }
    var cards = [];
    if (settings.ai && typeof settings.ai === 'object') { var a = buildAiCard(settings.ai); if (a) cards.push(a); }
    if (settings.voice && typeof settings.voice === 'object') { var v = buildVoiceCard(settings.voice); if (v) cards.push(v); }
    var q = buildQuietCard(settings); if (q) cards.push(q);
    if (settings.radio && typeof settings.radio === 'object') { var r = buildRadioCard(settings.radio); if (r) cards.push(r); }
    if (settings.music && typeof settings.music === 'object') { var m = buildMusicCard(settings.music); if (m) cards.push(m); }
    if (settings.network && typeof settings.network === 'object') { var n = buildNetworkCard(settings.network); if (n) cards.push(n); }
    if (!cards.length) {
      cards.push(ui.notice('Панель не вернула редактируемых настроек. Доступные разделы: «Ева», «Музыка», «Новости», «Настройки».', 'info'));
    }
    cards.forEach(function (node) { dataRoot.appendChild(node); });
  }

  async function loadSettings() {
    if (!initialized) return;
    var my = ++reqId;
    var scrollHost = body;
    var scrollTop = body ? body.scrollTop : 0;
    ui.clear(dataRoot);
    dataRoot.appendChild(ui.loadingRow('Загрузка настроек…'));
    try {
      var data = await api.get('/settings');
      if (my !== reqId) return;
      renderSettings(data);
      if (scrollHost) scrollHost.scrollTop = scrollTop;
    } catch (err) {
      if (my !== reqId) return;
      ui.clear(dataRoot);
      var box = el('div', { class: 'set-error' },
        ui.notice(err && err.message ? err.message : 'Не удалось загрузить настройки.', 'error')
      );
      var retry = ui.button({ label: 'Повторить', icon: 'refresh', variant: 'soft' });
      retry.addEventListener('click', function () { loadSettings(); });
      box.appendChild(el('div', { class: 'set-card__actions' }, retry));
      dataRoot.appendChild(box);
    }
  }

  function focusables() {
    if (!drawer) return [];
    var selector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    return Array.prototype.filter.call(drawer.querySelectorAll(selector), function (node) {
      return node.getClientRects().length > 0;
    });
  }

  function onKeydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    var list = focusables();
    if (!list.length) {
      event.preventDefault();
      return;
    }
    var first = list[0];
    var last = list[list.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function init() {
    if (initialized) return;
    overlay = el('div', { id: 'settings-overlay', class: 'drawer-overlay', hidden: true });
    drawer = el('aside', {
      id: 'settings-drawer',
      class: 'drawer',
      hidden: true,
      attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Настройки' }
    });

    closeBtn = ui.button({ variant: 'ghost', className: 'btn--icon', icon: 'x', ariaLabel: 'Закрыть настройки', onClick: close });
    closeBtn.classList.add('drawer__close');

    var head = el('div', { class: 'drawer__head' },
      el('div', null,
        el('p', { class: 'brand-eyebrow', text: 'EVA Control Center' }),
        el('h2', { class: 'drawer__title', text: 'Настройки' })
      ),
      closeBtn
    );

    body = el('div', { class: 'drawer__body' });
    conn = buildConnectionCard();
    dataRoot = el('div', { class: 'settings-data' });

    var logoutBtn = ui.button({ label: 'Выйти из панели', icon: 'logout', variant: 'ghost' });
    logoutBtn.addEventListener('click', function () {
      ui.withBusy(logoutBtn, async function () {
        try {
          if (NS.app && typeof NS.app.logout === 'function') await NS.app.logout();
        } catch (err) {
          ui.toast((err && err.message) || 'Не удалось выйти из панели.', 'error');
        }
      });
    });

    body.appendChild(conn.root);
    body.appendChild(buildAppearanceCard());
    body.appendChild(el('h2', { class: 'drawer__subtitle', text: 'Параметры панели' }));
    body.appendChild(dataRoot);
    body.appendChild(el('div', { class: 'drawer__foot' }, logoutBtn));
    drawer.appendChild(head);
    drawer.appendChild(body);

    document.body.appendChild(overlay);
    document.body.appendChild(drawer);

    overlay.addEventListener('click', close);
    drawer.addEventListener('keydown', onKeydown);
    NS.theme.onChange(function () { if (isOpen) applyThemeButtons(); });

    initialized = true;
    updateThemeButtons();
  }

  NS.settings = {
    init: init,
    open: open,
    close: close,
    isOpen: function () { return isOpen; },
    refreshConnection: function () { if (initialized) refreshConnection(); }
  };
})();
