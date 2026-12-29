/* EVA Control Center — раздел «Настройки» v2: общие, автоматизация, вид, приватность, бюджет, дополнительно. */
(function () {
  'use strict';
  var NS = window.EVA = window.EVA || {};
  var ui = NS.ui;
  var api = NS.api;
  var el = ui.el;
  var icon = ui.icon;

  var MODE_LABELS = { alice: 'Алиса', eva: 'Ева' };
  var THEME_NAMES = { auto: 'Авто', dark: 'Тёмная', light: 'Светлая' };
  var THEME_ICONS = { auto: 'monitor', dark: 'moon', light: 'sun' };

  function writeHash(tabId) {
    var target = '#/settings?tab=' + encodeURIComponent(tabId);
    try { history.replaceState(null, '', target); } catch (e) { /* ignore */ }
  }

  function makeCard(title, iconName, hint) {
    var body = el('div', { class: 'form-stack' });
    var msg = el('div', { class: 'alert', hidden: true });
    var root = el('section', { class: 'card' },
      el('div', { class: 'card__head' },
        el('h2', { class: 'card__title' }, icon(iconName || 'info', 18), el('span', { text: title }))
      ),
      hint ? el('p', { class: 'card__sub', text: hint }) : null,
      body,
      msg
    );
    return { root: root, body: body, msg: msg };
  }

  function kv(label, value) {
    var valueNode = el('span', { class: 'kv__v' });
    if (value instanceof Node) valueNode.appendChild(value);
    else valueNode.textContent = value === null || value === undefined || value === '' ? '—' : String(value);
    return el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: label }), valueNode);
  }

  function field(labelText, control, hint) {
    return el('label', { class: 'field' },
      el('span', { class: 'field__label', text: labelText }),
      control,
      hint ? el('span', { class: 'field__hint', text: hint }) : null
    );
  }

  function textInput(value, attrs) {
    return el('input', Object.assign({
      class: 'input', type: 'text', autocomplete: 'off', spellcheck: false,
      value: value === null || value === undefined ? '' : String(value)
    }, attrs || {}));
  }

  function numberInput(value, min, max, step, attrs) {
    return el('input', Object.assign({
      class: 'input', type: 'number', min: String(min), max: String(max), step: String(step || 1),
      value: value === null || value === undefined ? '' : String(value)
    }, attrs || {}));
  }

  function rangeField(labelText, value, min, max, step, format) {
    var out = el('output', { class: 'range__value' });
    var input = el('input', {
      class: 'range', type: 'range', min: String(min), max: String(max), step: String(step), value: String(value)
    });
    function sync() { out.textContent = format(Number(input.value)); }
    input.addEventListener('input', sync);
    sync();
    return {
      node: el('label', { class: 'field' },
        el('span', { class: 'field__label' }, el('span', { text: labelText }), out),
        input
      ),
      input: input
    };
  }

  function readNumber(input, label) {
    var value = Number(input.value);
    if (!isFinite(value)) throw new Error('Поле «' + label + '» должно быть числом.');
    return value;
  }

  function formatCount(value) {
    var n = Number(value);
    if (!isFinite(n)) return '—';
    return n.toLocaleString('ru-RU');
  }

  function embedModule(moduleName) {
    return function (panel) {
      var module = NS.sections[moduleName];
      if (!module || typeof module.mount !== 'function') {
        panel.appendChild(ui.notice('Модуль недоступен.', 'error'));
        return null;
      }
      return module.mount(panel, { embedded: true });
    };
  }

  // ================= Общие =================
  function generalTab(panel) {
    var alive = true;
    var settings = null;
    var modeBusy = false;
    var loadSeq = 0;

    var aliceBtn = el('button', { type: 'button', class: 'segmented__btn', attrs: { 'aria-pressed': 'false' } }, icon('mic', 18), el('span', { text: 'Алиса' }));
    var evaBtn = el('button', { type: 'button', class: 'segmented__btn', attrs: { 'aria-pressed': 'false' } }, icon('sparkles', 18), el('span', { text: 'Ева' }));
    var modeGroup = el('div', { class: 'segmented', attrs: { role: 'group', 'aria-label': 'Режим голосового ассистента' } }, aliceBtn, evaBtn);
    var modeNote = el('p', { class: 'field__hint', text: '—' });

    var modeCard = makeCard('Ассистент', 'sparkles', 'Режим голосового ассистента. Переключатель также есть на Главной.');
    modeCard.body.appendChild(el('div', { class: 'form-inline' }, modeGroup));
    modeCard.body.appendChild(modeNote);

    var connMode = el('span', { class: 'kv__v', text: '—' });
    var connBase = el('span', { class: 'kv__v', text: '—' });
    var connDevice = el('span', { class: 'kv__v', text: '—' });
    var connVersion = el('span', { class: 'kv__v', text: '—' });
    var connCard = makeCard('Подключение', 'globe', 'Адрес и режим панели. Коды доступа и ключи в браузере не сохраняются.');
    connCard.body.appendChild(el('div', { class: 'kv-list' },
      kv('Режим', connMode),
      kv('Адрес панели', connBase),
      kv('Устройство', connDevice),
      kv('Версия', connVersion)
    ));
    var openSettingsBtn = ui.button({ label: 'Настройки подключения', icon: 'sliders', variant: 'soft' });
    openSettingsBtn.addEventListener('click', function () {
      if (NS.settings && typeof NS.settings.open === 'function') NS.settings.open();
    });
    connCard.body.appendChild(el('div', { class: 'form-actions' }, openSettingsBtn));

    panel.appendChild(modeCard.root);
    panel.appendChild(connCard.root);

    function dashboard() {
      return NS.store && NS.store.dashboard && typeof NS.store.dashboard === 'object' ? NS.store.dashboard : null;
    }

    function currentMode() {
      var dash = dashboard();
      if (dash && dash.assistant_mode) return String(dash.assistant_mode);
      if (settings && settings.assistant_mode) return String(settings.assistant_mode);
      return '';
    }

    function modeDisabled() {
      var dash = dashboard();
      var modules = dash && dash.modules && typeof dash.modules === 'object' ? dash.modules : null;
      return !(NS.store && NS.store.online) || !!(modules && modules.voice === false);
    }

    function refreshModeUI() {
      var mode = currentMode();
      var offline = !(NS.store && NS.store.online);
      [[aliceBtn, 'alice'], [evaBtn, 'eva']].forEach(function (pair) {
        var active = pair[1] === mode;
        pair[0].classList.toggle('is-active', active);
        pair[0].setAttribute('aria-pressed', active ? 'true' : 'false');
        pair[0].disabled = modeDisabled() || modeBusy;
      });
      var dash = dashboard();
      var modules = dash && dash.modules && typeof dash.modules === 'object' ? dash.modules : null;
      if (modules && modules.voice === false) modeNote.textContent = 'Модуль «Голос» отключён.';
      else if (offline) modeNote.textContent = 'Нет связи с панелью.';
      else if (modeBusy) modeNote.textContent = 'Переключаем…';
      else modeNote.textContent = mode ? 'Сейчас: ' + (MODE_LABELS[mode] || mode) : 'Нет данных о режиме.';
    }

    function refreshConnection() {
      connMode.textContent = api.getMode() === 'local' ? 'Локальная панель' : 'Удалённая панель';
      var base = api.getBase() || api.getSavedRemoteBase();
      connBase.textContent = base || '—';
      var dash = dashboard();
      var auth = api.getAuth();
      connDevice.textContent = dash && dash.device_name ? String(dash.device_name) : (auth.deviceName || '—');
      connVersion.textContent = dash && dash.version ? 'v' + String(dash.version).replace(/^v/i, '') : '—';
    }

    async function switchMode(target) {
      if (modeBusy || target === currentMode()) return;
      if (!(NS.store && NS.store.online)) {
        ui.toast('Нет связи с панелью EVA.', 'error');
        return;
      }
      modeBusy = true;
      refreshModeUI();
      try {
        await api.put('/voice/mode', { mode: target });
        if (!alive) return;
        if (settings) settings.assistant_mode = target;
        ui.toast('Режим переключён: ' + (target === 'eva' ? 'Ева' : 'Алиса') + '.', 'success');
        if (NS.app && typeof NS.app.retryNow === 'function') {
          try { await NS.app.retryNow(); } catch (e) { /* обновится следующим опросом */ }
        }
      } catch (err) {
        if (alive) ui.toast((err && err.message) || 'Не удалось переключить режим.', 'error');
      } finally {
        modeBusy = false;
        if (alive) refreshModeUI();
      }
    }
    aliceBtn.addEventListener('click', function () { switchMode('alice'); });
    evaBtn.addEventListener('click', function () { switchMode('eva'); });

    async function load() {
      var seq = ++loadSeq;
      try {
        var data = await api.get('/settings');
        if (!alive || seq !== loadSeq) return;
        settings = data && typeof data === 'object' ? data : null;
        refreshModeUI();
      } catch (err) {
        if (!alive || seq !== loadSeq) return;
        settings = null;
        refreshModeUI();
      }
    }

    var off = NS.on('eva:dashboard', function () {
      if (!alive) return;
      refreshModeUI();
      refreshConnection();
    });

    refreshModeUI();
    refreshConnection();
    load();

    return function () {
      alive = false;
      loadSeq++;
      off();
    };
  }

  // ================= Внешний вид =================
  function appearanceTab(panel) {
    var card = makeCard('Оформление', 'sun', 'Тема сохраняется только в этом браузере. Переключатель темы также есть в верхней панели.');
    var buttons = {};
    var group = el('div', { class: 'segmented', attrs: { role: 'group', 'aria-label': 'Тема оформления' } });
    NS.theme.modes.forEach(function (mode) {
      var btn = el('button', { type: 'button', class: 'segmented__btn' }, icon(THEME_ICONS[mode], 18), el('span', { text: THEME_NAMES[mode] }));
      btn.addEventListener('click', function () {
        NS.theme.set(mode);
        apply();
      });
      buttons[mode] = btn;
      group.appendChild(btn);
    });
    card.body.appendChild(el('div', { class: 'form-inline' }, group));
    card.body.appendChild(el('p', { class: 'field__hint', text: '«Авто» следует настройке светлой или тёмной темы устройства.' }));
    panel.appendChild(card.root);

    function apply() {
      var current = NS.theme.get();
      Object.keys(buttons).forEach(function (mode) {
        var active = mode === current;
        buttons[mode].classList.toggle('is-active', active);
        buttons[mode].setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    }

    var off = NS.theme.onChange(apply);
    apply();
    return function () { if (typeof off === 'function') off(); };
  }

  // ================= Конфиденциальность =================
  function privacyTab(panel) {
    var alive = true;
    var settings = null;
    var loadSeq = 0;

    var memoryCard = makeCard('Память', 'database', 'Факты, которые EVA помнит о вас. Приватный режим ограничивает использование памяти в диалогах.');
    var memoryBody = el('div', { class: 'form-stack' });
    memoryCard.root.insertBefore(memoryBody, memoryCard.msg);

    var fallbackCard = makeCard('Резервные нейросети', 'shield', 'Разрешение использовать резервного провайдера, если основной не ответил. Без разрешения резерв не используется.');
    var fallbackBody = el('div', { class: 'form-stack' });
    fallbackCard.root.insertBefore(fallbackBody, fallbackCard.msg);

    panel.appendChild(memoryCard.root);
    panel.appendChild(fallbackCard.root);

    function render() {
      ui.clear(memoryBody);
      ui.clear(fallbackBody);
      if (!settings) {
        memoryBody.appendChild(ui.notice('Настройки недоступны.', 'warn'));
        fallbackBody.appendChild(ui.notice('Настройки недоступны.', 'warn'));
        return;
      }
      var memory = settings.memory && typeof settings.memory === 'object' ? settings.memory : null;
      if (!memory) {
        memoryBody.appendChild(ui.notice('Панель не вернула настройки памяти.', 'warn'));
      } else {
        var enabled = ui.switchControl({ label: 'Хранить факты памяти', checked: memory.enabled !== false });
        var priv = ui.switchControl({ label: 'Приватный режим памяти', checked: memory.private === true });
        var retention = numberInput(memory.retention_days, 1, 36500, 1);
        var saveMemory = ui.button({ label: 'Сохранить', icon: 'save', variant: 'primary' });
        saveMemory.addEventListener('click', function () {
          ui.withBusy(saveMemory, async function () {
            var days = Number(retention.value);
            if (!isFinite(days) || days < 1 || Math.floor(days) !== days) {
              ui.showAlert(memoryCard.msg, 'Срок хранения должен быть целым числом больше нуля.', 'error');
              return;
            }
            try {
              await api.put('/memory/settings', {
                enabled: enabled.input.checked,
                private: priv.input.checked,
                retention_days: days
              });
              if (!alive) return;
              memory.enabled = enabled.input.checked;
              memory.private = priv.input.checked;
              memory.retention_days = days;
              ui.toast('Настройки памяти сохранены.', 'success');
              ui.showAlert(memoryCard.msg, '', 'info');
            } catch (err) {
              if (alive) ui.showAlert(memoryCard.msg, (err && err.message) || 'Не удалось сохранить настройки памяти.', 'error');
            }
          });
        });
        memoryBody.appendChild(enabled.root);
        memoryBody.appendChild(priv.root);
        memoryBody.appendChild(field('Срок хранения, дней', retention, 'Факты старше указанного срока не хранятся.'));
        memoryBody.appendChild(el('div', { class: 'form-actions' }, saveMemory));
      }

      var ai = settings.ai && typeof settings.ai === 'object' ? settings.ai : null;
      if (!ai) {
        fallbackBody.appendChild(ui.notice('Панель не вернула настройки нейросети.', 'warn'));
      } else {
        var allow = ui.switchControl({ label: 'Разрешить резервные нейросети при сбое', checked: ai.allow_fallback === true });
        var saveFallback = ui.button({ label: 'Сохранить', icon: 'save', variant: 'primary' });
        saveFallback.addEventListener('click', function () {
          ui.withBusy(saveFallback, async function () {
            try {
              await api.put('/settings', { ai: { allow_fallback: allow.input.checked } });
              if (!alive) return;
              ai.allow_fallback = allow.input.checked;
              ui.toast('Разрешение на резервные нейросети сохранено.', 'success');
              ui.showAlert(fallbackCard.msg, '', 'info');
            } catch (err) {
              if (alive) ui.showAlert(fallbackCard.msg, (err && err.message) || 'Не удалось сохранить настройку.', 'error');
            }
          });
        });
        fallbackBody.appendChild(allow.root);
        if (Array.isArray(ai.fallback)) {
          fallbackBody.appendChild(el('div', { class: 'kv-list' },
            kv('Резервные провайдеры', ai.fallback.length ? ai.fallback.join(', ') : 'список пуст')
          ));
        }
        fallbackBody.appendChild(el('p', { class: 'field__hint', text: 'Список резервных провайдеров настраивается в разделе «Дополнительно».' }));
        fallbackBody.appendChild(el('div', { class: 'form-actions' }, saveFallback));
      }
    }

    async function load() {
      var seq = ++loadSeq;
      try {
        var data = await api.get('/settings');
        if (!alive || seq !== loadSeq) return;
        settings = data && typeof data === 'object' ? data : null;
        render();
      } catch (err) {
        if (!alive || seq !== loadSeq) return;
        settings = null;
        render();
      }
    }

    load();
    return function () { alive = false; loadSeq++; };
  }

  // ================= Бюджет =================
  function budgetTab(panel) {
    var alive = true;
    var status = null;
    var loadSeq = 0;
    var content = el('div', { class: 'budget-content' });
    var refreshBtn = ui.button({ label: 'Обновить', icon: 'refresh', variant: 'soft' });
    var card = el('section', { class: 'card' },
      el('div', { class: 'card__head' },
        el('h2', { class: 'card__title' }, icon('wallet', 18), el('span', { text: 'Бюджет DeepSeek' })),
        refreshBtn
      ),
      el('p', { class: 'card__sub', text: 'Оценка расходов по токенам DeepSeek. При 80% появляется предупреждение, при 100% платные запросы останавливаются.' }),
      content
    );
    panel.appendChild(card);

    function barBlock(title, limit, used, remaining, percent, requests, currency) {
      var p = Number(percent);
      if (!isFinite(p)) p = 0;
      var safe = ui.clamp(p, 0, 100);
      var fill = el('span', { class: 'progress__fill' + (p >= 100 ? ' is-bad' : p >= 80 ? ' is-warn' : '') });
      fill.style.width = safe + '%';
      var bar = el('div', {
        class: 'progress',
        attrs: { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(safe)) }
      }, fill);
      return el('div', { class: 'budget-period' },
        el('div', { class: 'budget-period__head' },
          el('h3', { class: 'budget-period__title', text: title }),
          el('span', { class: 'badge ' + (p >= 100 ? 'badge--bad' : p >= 80 ? 'badge--warn' : 'badge--neutral'), text: Math.round(p) + '%' })
        ),
        bar,
        el('div', { class: 'kv-list' },
          kv('Лимит', ui.formatUsd(limit)),
          kv('Израсходовано (оценка)', ui.formatUsd(used)),
          kv('Осталось', ui.formatUsd(remaining)),
          kv('Запросов', formatCount(requests))
        ),
        currency ? el('p', { class: 'field__hint', text: 'Валюта: ' + currency }) : null
      );
    }

    function render() {
      ui.clear(content);
      if (!status) {
        content.appendChild(ui.notice('Данные бюджета недоступны.', 'warn'));
        return;
      }
      var currency = status.currency || 'USD';
      var dayPct = Number(status.daily_percent);
      var monthPct = Number(status.monthly_percent);
      var warning = status.warning === true || dayPct >= 80 || monthPct >= 80;
      var blocked = status.blocked === true || dayPct >= 100 || monthPct >= 100;

      if (status.unavailable === true) {
        var budgetReason = String(status.error || 'ошибка хранилища');
        var blockedNote = /заблокирован/i.test(budgetReason) ? '' : ' Платные запросы заблокированы.';
        content.appendChild(ui.notice('Бюджет DeepSeek недоступен: ' + budgetReason + '.' + blockedNote + ' Повреждённый файл не перезаписывается автоматически.', 'error'));
        if (status.recoverable === true) {
          var recoverBtn = ui.button({ label: 'Восстановить из резервной копии', icon: 'refresh', variant: 'soft' });
          recoverBtn.addEventListener('click', function () {
            ui.withBusy(recoverBtn, async function () {
              try {
                await api.post('/ai/budget/recover', {});
                if (!alive) return;
                ui.toast('Бюджет восстановлен из резервной копии.', 'success');
                await load(false);
              } catch (err) {
                if (alive) ui.toast((err && err.message) || 'Не удалось восстановить бюджет.', 'error');
              }
            });
          });
          content.appendChild(el('div', { class: 'form-actions' }, recoverBtn));
        }
      } else if (status.warning_message) {
        content.appendChild(ui.notice(String(status.warning_message), 'warn'));
      }

      if (blocked) {
        content.appendChild(ui.notice('Достигнут дневной или месячный лимит: платные запросы DeepSeek остановлены.', 'error'));
      } else if (warning) {
        content.appendChild(ui.notice('Израсходовано не менее 80% лимита. При 100% платные запросы DeepSeek остановятся.', 'warn'));
      } else if (status.paid_enabled === false) {
        content.appendChild(ui.notice('Платные запросы DeepSeek сейчас выключены — расходы не растут.', 'info'));
      } else if (status.key_set === false) {
        content.appendChild(ui.notice('Ключ DeepSeek не задан (вводится только через USB-консоль).', 'info'));
      }

      content.appendChild(el('div', { class: 'budget-grid' },
        barBlock('День', status.daily_limit_usd, status.daily_used_usd, status.daily_remaining_usd, dayPct, status.day_requests, currency),
        barBlock('Месяц', status.monthly_limit_usd, status.monthly_used_usd, status.monthly_remaining_usd, monthPct, status.month_requests, currency)
      ));

      content.appendChild(el('div', { class: 'kv-list' },
        kv('Запросы (день / месяц)', formatCount(status.day_requests) + ' / ' + formatCount(status.month_requests)),
        kv('Токены входа (день / месяц)', formatCount(status.day_input_tokens) + ' / ' + formatCount(status.month_input_tokens)),
        kv('Токены выхода (день / месяц)', formatCount(status.day_output_tokens) + ' / ' + formatCount(status.month_output_tokens)),
        kv('Кэш: попадания (день / месяц)', formatCount(status.day_cache_hit_tokens) + ' / ' + formatCount(status.month_cache_hit_tokens)),
        kv('Кэш: промахи (день / месяц)', formatCount(status.day_cache_miss_tokens) + ' / ' + formatCount(status.month_cache_miss_tokens)),
        kv('Оценка расходов (день / месяц)', ui.formatUsd(status.daily_used_usd) + ' / ' + ui.formatUsd(status.monthly_used_usd)),
        kv('В обработке (pending)', ui.formatUsd(status.pending_usd)),
        kv('Платный DeepSeek', status.paid_enabled === true ? 'включён' : 'выключен'),
        kv('Ключ DeepSeek', status.key_set === true ? 'задан' : 'не задан')
      ));

      var dailyLimit = numberInput(status.daily_limit_usd, 0, 1000, 0.01);
      var monthlyLimit = numberInput(status.monthly_limit_usd, 0, 1000, 0.01);
      var saveBtn = ui.button({ label: 'Сохранить лимиты', icon: 'save', variant: 'primary' });
      saveBtn.addEventListener('click', function () {
        ui.withBusy(saveBtn, async function () {
          try {
            var daily = readNumber(dailyLimit, 'Дневной лимит');
            var monthly = readNumber(monthlyLimit, 'Месячный лимит');
            if (daily < 0 || daily > 1000) throw new Error('Дневной лимит должен быть от 0 до 1000 USD.');
            if (monthly < 0 || monthly > 1000) throw new Error('Месячный лимит должен быть от 0 до 1000 USD.');
            await api.put('/settings', { budget: { daily_limit_usd: daily, monthly_limit_usd: monthly } });
            if (!alive) return;
            ui.toast('Лимиты бюджета сохранены.', 'success');
            await load(false);
          } catch (err) {
            if (alive) ui.toast((err && err.message) || 'Не удалось сохранить лимиты.', 'error');
          }
        });
      });
      content.appendChild(el('div', { class: 'form-stack budget-limits' },
        el('div', { class: 'field-row' },
          field('Дневной лимит, USD', dailyLimit),
          field('Месячный лимит, USD', monthlyLimit)
        ),
        el('p', { class: 'field__hint', text: '0 — платные запросы блокируются. Лимиты действуют для официального DeepSeek.' }),
        el('div', { class: 'form-actions' }, saveBtn)
      ));
    }

    async function load(showSkeleton) {
      var seq = ++loadSeq;
      if (showSkeleton) {
        ui.clear(content);
        content.appendChild(ui.loadingRow('Загружаем бюджет…'));
      }
      try {
        var data = await api.get('/ai/budget');
        if (!alive || seq !== loadSeq) return;
        status = data && typeof data === 'object' ? data : null;
        render();
      } catch (err) {
        if (!alive || seq !== loadSeq) return;
        status = null;
        ui.clear(content);
        content.appendChild(ui.notice((err && err.message) || 'Не удалось загрузить бюджет.', 'error'));
        var retry = ui.button({ label: 'Повторить', icon: 'refresh', variant: 'soft' });
        retry.addEventListener('click', function () { ui.withBusy(retry, function () { return load(true); }).catch(function () {}); });
        content.appendChild(el('div', { class: 'form-actions' }, retry));
      }
    }

    refreshBtn.addEventListener('click', function () {
      ui.withBusy(refreshBtn, function () { return load(true); }).catch(function () {});
    });
    load(true);

    return function () { alive = false; loadSeq++; };
  }

  // ================= Дополнительно =================
  function advancedTab(panel) {
    var alive = true;
    var settings = null;
    var loadSeq = 0;

    // ===== Система =====
    var systemHost = el('div', { class: 'embed-stack' });
    var systemCleanup = null;
    if (NS.sections.system && typeof NS.sections.system.mount === 'function') {
      systemCleanup = NS.sections.system.mount(systemHost, { embedded: true });
    } else {
      systemHost.appendChild(ui.notice('Модуль системы недоступен.', 'error'));
    }

    // ===== Диагностика =====
    var diagBody = el('div', { class: 'kv-list' });
    var diagCard = el('section', { class: 'card' },
      el('div', { class: 'card__head' },
        el('h2', { class: 'card__title' }, icon('cpu', 18), el('span', { text: 'Диагностика станции' }))
      ),
      diagBody
    );

    // ===== Технические параметры =====
    var techBox = el('div', { class: 'tech-grid' });

    panel.appendChild(systemHost);
    panel.appendChild(diagCard);
    panel.appendChild(techBox);

    function dashboard() {
      return NS.store && NS.store.dashboard && typeof NS.store.dashboard === 'object' ? NS.store.dashboard : null;
    }

    function renderDiagnostics() {
      ui.clear(diagBody);
      var dash = dashboard();
      var sys = dash && dash.system && typeof dash.system === 'object' ? dash.system : null;
      diagBody.appendChild(kv('Процессор', sys ? ui.formatPercent(sys.cpu_percent) : '—'));
      diagBody.appendChild(kv('Оперативная память', sys ? ui.formatPercent(sys.ram_percent) : '—'));
      if (sys && Number(sys.ram_total_kb) > 0) {
        diagBody.appendChild(kv('Свободно памяти', ui.formatGbFromKb(sys.ram_available_kb) + ' из ' + ui.formatGbFromKb(sys.ram_total_kb)));
      }
      diagBody.appendChild(kv('Диск', sys ? ui.formatPercent(sys.disk_percent) : '—'));
      if (sys && Number(sys.disk_total_kb) > 0) {
        diagBody.appendChild(kv('Свободно на диске', ui.formatGbFromKb(sys.disk_available_kb) + ' из ' + ui.formatGbFromKb(sys.disk_total_kb)));
      }
      var temp = sys ? sys.temperature_c : null;
      var tempNumber = temp === null || temp === undefined || temp === '' ? NaN : Number(temp);
      diagBody.appendChild(kv('Температура', isFinite(tempNumber) ? tempNumber.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' °C' : '—'));
      diagBody.appendChild(kv('Интернет', sys && typeof sys.internet === 'boolean' ? (sys.internet ? 'есть' : 'нет') : '—'));
      diagBody.appendChild(kv('Аптайм', sys ? ui.formatUptime(sys.uptime_seconds) : '—'));
      diagBody.appendChild(kv('Хост', sys && sys.hostname ? String(sys.hostname) : '—'));
      diagBody.appendChild(kv('Ядро', sys && sys.kernel ? String(sys.kernel) : '—'));
      diagBody.appendChild(kv('API панели', '/api/v1'));
      diagBody.appendChild(kv('Режим подключения', api.getMode() === 'local' ? 'локальная панель' : 'удалённая панель'));
    }

    function buildSettingsCard(title, iconName, hint) {
      return makeCard(title, iconName, hint);
    }

    function renderTech() {
      ui.clear(techBox);
      if (!settings) {
        techBox.appendChild(ui.notice('Технические параметры недоступны.', 'warn'));
        return;
      }
      var ai = settings.ai && typeof settings.ai === 'object' ? settings.ai : null;
      var ds = settings.deepseek && typeof settings.deepseek === 'object' ? settings.deepseek : null;
      var network = settings.network && typeof settings.network === 'object' ? settings.network : null;
      var music = settings.music && typeof settings.music === 'object' ? settings.music : null;
      var radio = settings.radio && typeof settings.radio === 'object' ? settings.radio : null;

      // --- Нейросеть ---
      if (ai) {
        var aiCard = buildSettingsCard('Нейросеть: технические параметры', 'sparkles', 'Температура, лимит токенов, контекст, системный промпт и список резервных провайдеров.');
        var aiTemp = rangeField('Температура', Number(ai.temperature) || 0, 0, 2, 0.05, function (v) { return v.toFixed(2); });
        var aiMaxTokens = numberInput(ai.max_tokens, 1, 32768, 1);
        var aiContext = numberInput(ai.context_messages, 0, 50, 1);
        var aiExtra = el('textarea', {
          class: 'input textarea', rows: '3', spellcheck: false,
          value: typeof ai.system_extra === 'string' ? ai.system_extra : ''
        });
        var aiFallback = textInput(Array.isArray(ai.fallback) ? ai.fallback.join(', ') : '', { placeholder: 'ids через запятую' });
        var aiMaxChars = numberInput(ai.system_prompt_max_chars, 400, 10000, 1);
        var aiSave = ui.button({ label: 'Сохранить', icon: 'save', variant: 'primary' });
        aiSave.addEventListener('click', function () {
          ui.withBusy(aiSave, async function () {
            try {
              var temperature = Number(aiTemp.input.value);
              var maxTokens = Math.round(readNumber(aiMaxTokens, 'Максимум токенов'));
              var context = Math.round(readNumber(aiContext, 'Сообщений в контексте'));
              var maxChars = Math.round(readNumber(aiMaxChars, 'Лимит системного промпта'));
              if (maxTokens < 1 || maxTokens > 32768) throw new Error('Максимум токенов должен быть от 1 до 32768.');
              if (context < 0 || context > 50) throw new Error('Сообщений в контексте должно быть от 0 до 50.');
              if (maxChars < 400 || maxChars > 10000) throw new Error('Лимит системного промпта должен быть от 400 до 10000 символов.');
              var fallback = aiFallback.value.split(',').map(function (part) { return part.trim(); }).filter(Boolean);
              await api.put('/settings', {
                ai: {
                  temperature: temperature,
                  max_tokens: maxTokens,
                  context_messages: context,
                  system_extra: aiExtra.value,
                  fallback: fallback,
                  system_prompt_max_chars: maxChars
                }
              });
              if (!alive) return;
              ui.toast('Технические параметры нейросети сохранены.', 'success');
              ai.temperature = temperature;
              ai.max_tokens = maxTokens;
              ai.context_messages = context;
              ai.system_extra = aiExtra.value;
              ai.fallback = fallback;
              ai.system_prompt_max_chars = maxChars;
              ui.showAlert(aiCard.msg, '', 'info');
            } catch (err) {
              if (alive) ui.showAlert(aiCard.msg, (err && err.message) || 'Не удалось сохранить параметры нейросети.', 'error');
            }
          });
        });
        aiCard.body.appendChild(aiTemp.node);
        aiCard.body.appendChild(field('Максимум токенов', aiMaxTokens));
        aiCard.body.appendChild(field('Сообщений в контексте', aiContext));
        aiCard.body.appendChild(field('Дополнительный системный промпт', aiExtra));
        aiCard.body.appendChild(field('Резервные провайдеры', aiFallback, 'Идентификаторы через запятую, в порядке резервирования.'));
        aiCard.body.appendChild(field('Лимит системного промпта, символов', aiMaxChars));
        aiCard.body.appendChild(el('div', { class: 'form-actions' }, aiSave));
        techBox.appendChild(aiCard.root);
      }

      // --- DeepSeek ---
      if (ds) {
        var dsCard = buildSettingsCard('DeepSeek: технические параметры', 'shield', 'Ключ DeepSeek вводится только через USB-консоль и в панели не хранится.');
        var dsModel = el('select', { class: 'input select', attrs: { 'aria-label': 'Модель DeepSeek' } },
          el('option', { value: 'deepseek-flash', text: 'DeepSeek V4.1 Flash (deepseek-flash)' }),
          el('option', { value: 'deepseek-v4-pro', text: 'DeepSeek V4 Pro (deepseek-v4-pro)' })
        );
        dsModel.value = ds.model === 'deepseek-v4-pro' ? 'deepseek-v4-pro' : 'deepseek-flash';
        var dsTemp = rangeField('Температура DeepSeek', Number(ds.temperature) || 0, 0, 2, 0.05, function (v) { return v.toFixed(2); });
        var dsMaxTokens = numberInput(ds.max_tokens, 1, 4096, 1);
        var dsThinking = ui.switchControl({ label: 'Отключить размышления (thinking)', checked: ds.thinking_disabled !== false });
        var dsSave = ui.button({ label: 'Сохранить', icon: 'save', variant: 'primary' });
        dsSave.addEventListener('click', function () {
          ui.withBusy(dsSave, async function () {
            try {
              var tokens = Math.round(readNumber(dsMaxTokens, 'Максимум токенов DeepSeek'));
              if (tokens < 1 || tokens > 4096) throw new Error('Максимум токенов DeepSeek должен быть от 1 до 4096.');
              var body = {
                deepseek: {
                  model: dsModel.value,
                  temperature: Number(dsTemp.input.value),
                  max_tokens: tokens,
                  thinking_disabled: dsThinking.input.checked
                }
              };
              await api.put('/settings', body);
              if (!alive) return;
              ui.toast('Технические параметры DeepSeek сохранены.', 'success');
              ds.model = dsModel.value;
              ds.temperature = Number(dsTemp.input.value);
              ds.max_tokens = tokens;
              ds.thinking_disabled = dsThinking.input.checked;
              ui.showAlert(dsCard.msg, '', 'info');
            } catch (err) {
              if (alive) ui.showAlert(dsCard.msg, (err && err.message) || 'Не удалось сохранить параметры DeepSeek.', 'error');
            }
          });
        });
        dsCard.body.appendChild(field('Модель', dsModel));
        dsCard.body.appendChild(dsTemp.node);
        dsCard.body.appendChild(field('Максимум токенов', dsMaxTokens));
        dsCard.body.appendChild(dsThinking.root);
        dsCard.body.appendChild(el('div', { class: 'kv-list' },
          kv('Платный доступ', ds.paid_enabled === true ? 'включён' : 'выключен'),
          kv('Ключ', ds.key_set === true ? 'задан' : 'не задан'),
          kv('Base URL', ds.base_url ? String(ds.base_url) : '—'),
          kv('Endpoint', ds.endpoint ? String(ds.endpoint) : '—'),
          kv('Stream', ds.stream === true ? 'включён' : 'выключен')
        ));
        dsCard.body.appendChild(el('div', { class: 'form-actions' }, dsSave));
        techBox.appendChild(dsCard.root);
      }

      // --- Сеть ---
      if (network) {
        var netCard = buildSettingsCard('Сеть', 'wifi', 'Влияет на доступ станции к интернету. Меняйте, только если понимаете последствия.');
        var vpn = ui.switchControl({ label: 'Использовать VPN', checked: network.use_vpn === true });
        var proxy = textInput(network.proxy || '', { placeholder: 'http://<адрес-прокси>:<порт>', inputmode: 'url' });
        var netSave = ui.button({ label: 'Сохранить', icon: 'save', variant: 'primary' });
        netSave.addEventListener('click', function () {
          ui.withBusy(netSave, async function () {
            try {
              await api.put('/settings', { network: { use_vpn: vpn.input.checked, proxy: proxy.value.trim() } });
              if (!alive) return;
              network.use_vpn = vpn.input.checked;
              network.proxy = proxy.value.trim();
              ui.toast('Сеть сохранена.', 'success');
              ui.showAlert(netCard.msg, '', 'info');
            } catch (err) {
              if (alive) ui.showAlert(netCard.msg, (err && err.message) || 'Не удалось сохранить настройки сети.', 'error');
            }
          });
        });
        netCard.body.appendChild(vpn.root);
        netCard.body.appendChild(field('Прокси', proxy, 'Оставьте поле пустым, если прокси не используется.'));
        netCard.body.appendChild(el('div', { class: 'form-actions' }, netSave));
        techBox.appendChild(netCard.root);
      }

      // --- Музыка ---
      if (music) {
        var musicCard = buildSettingsCard('Музыка', 'music', 'Адрес локального моста ytm-alice.');
        var ytmUrl = textInput(music.ytm_url || '', { placeholder: 'http://<адрес-моста>:<порт>', inputmode: 'url' });
        var musicSave = ui.button({ label: 'Сохранить', icon: 'save', variant: 'primary' });
        musicSave.addEventListener('click', function () {
          ui.withBusy(musicSave, async function () {
            try {
              await api.put('/settings', { music: { ytm_url: ytmUrl.value.trim() } });
              if (!alive) return;
              music.ytm_url = ytmUrl.value.trim();
              ui.toast('Адрес ytm-alice сохранён.', 'success');
              ui.showAlert(musicCard.msg, '', 'info');
            } catch (err) {
              if (alive) ui.showAlert(musicCard.msg, (err && err.message) || 'Не удалось сохранить адрес моста.', 'error');
            }
          });
        });
        musicCard.body.appendChild(field('Адрес ytm-alice', ytmUrl));
        musicCard.body.appendChild(el('div', { class: 'form-actions' }, musicSave));
        techBox.appendChild(musicCard.root);
      }

      // --- Радио ---
      if (radio) {
        var radioCard = buildSettingsCard('Радио', 'radio', 'Ограничения и значения по умолчанию для радиомодуля.');
        var bitrate = numberInput(radio.max_bitrate, 16, 1024, 1);
        var sleep = numberInput(radio.sleep_timer_min, 0, 1440, 1);
        var radioSave = ui.button({ label: 'Сохранить', icon: 'save', variant: 'primary' });
        radioSave.addEventListener('click', function () {
          ui.withBusy(radioSave, async function () {
            try {
              var bitrateValue = Math.round(readNumber(bitrate, 'Максимальный битрейт'));
              var sleepValue = Math.round(readNumber(sleep, 'Таймер сна'));
              if (bitrateValue < 16 || bitrateValue > 1024) throw new Error('Битрейт должен быть от 16 до 1024 кбит/с.');
              if (sleepValue < 0 || sleepValue > 1440) throw new Error('Таймер сна должен быть от 0 до 1440 минут.');
              await api.put('/settings', { radio: { max_bitrate: bitrateValue, sleep_timer_min: sleepValue } });
              if (!alive) return;
              radio.max_bitrate = bitrateValue;
              radio.sleep_timer_min = sleepValue;
              ui.toast('Настройки радио сохранены.', 'success');
              ui.showAlert(radioCard.msg, '', 'info');
            } catch (err) {
              if (alive) ui.showAlert(radioCard.msg, (err && err.message) || 'Не удалось сохранить настройки радио.', 'error');
            }
          });
        });
        radioCard.body.appendChild(field('Максимальный битрейт, кбит/с', bitrate));
        radioCard.body.appendChild(field('Таймер сна по умолчанию, мин', sleep, '0 — без таймера.'));
        radioCard.body.appendChild(el('div', { class: 'form-actions' }, radioSave));
        techBox.appendChild(radioCard.root);
      }

      if (!techBox.children.length) {
        techBox.appendChild(ui.notice('Панель не вернула технических параметров.', 'warn'));
      }
    }

    async function load() {
      var seq = ++loadSeq;
      try {
        var data = await api.get('/settings');
        if (!alive || seq !== loadSeq) return;
        settings = data && typeof data === 'object' ? data : null;
        renderTech();
      } catch (err) {
        if (!alive || seq !== loadSeq) return;
        settings = null;
        renderTech();
      }
    }

    var off = NS.on('eva:dashboard', function () { if (alive) renderDiagnostics(); });
    renderDiagnostics();
    load();

    return function () {
      alive = false;
      loadSeq++;
      off();
      if (typeof systemCleanup === 'function') {
        try { systemCleanup(); } catch (e) { /* ignore */ }
      }
    };
  }

  // ================= Раздел «Настройки» =================
  NS.sections.settings = {
    title: 'Настройки',
    icon: 'sliders',
    mount: function (root, opts) {
      root.appendChild(el('div', { class: 'view-head' },
        el('div', null,
          el('h1', { class: 'view-title', text: 'Настройки' }),
          el('p', { class: 'view-sub', text: 'Общие, автоматизация, оформление, приватность, бюджет и технические параметры.' })
        )
      ));

      var tabs = ui.tabs({
        label: 'Разделы настроек',
        initial: opts && opts.tab ? opts.tab : 'general',
        keepMounted: true,
        onChange: function (tabId) { writeHash(tabId); },
        tabs: [
          { id: 'general', label: 'Общие', icon: 'sliders', render: generalTab },
          { id: 'automation', label: 'Автоматизация', icon: 'clock', render: embedModule('automation') },
          { id: 'appearance', label: 'Внешний вид', icon: 'sun', render: appearanceTab },
          { id: 'privacy', label: 'Конфиденциальность', icon: 'shield', render: privacyTab },
          { id: 'budget', label: 'Бюджет', icon: 'wallet', render: budgetTab },
          { id: 'advanced', label: 'Дополнительно', icon: 'cpu', render: advancedTab }
        ]
      });
      root.appendChild(tabs.root);

      NS.sections.settings.setTab = function (tabId) { tabs.activate(tabId, { silent: true }); };

      return function () {
        delete NS.sections.settings.setTab;
        tabs.destroy();
      };
    }
  };
})();
