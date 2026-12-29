/* EVA Control Center — раздел «Ева» v2: интеллект, характер, голос и память. */
(function () {
  'use strict';
  var NS = window.EVA = window.EVA || {};
  var ui = NS.ui;
  var api = NS.api;
  var el = ui.el;
  var icon = ui.icon;

  var PROVIDER_NAMES = {
    deepseek: 'DeepSeek (официальный, платный)',
    pollinations: 'Pollinations (без ключа)',
    openrouter: 'OpenRouter Free',
    groq: 'Groq',
    gemini: 'Google Gemini API',
    cloudflare: 'Cloudflare Workers AI',
    aihorde: 'AI Horde (анонимно)'
  };
  var DEFAULT_MODELS = {
    deepseek: 'deepseek-flash',
    pollinations: 'openai-fast',
    openrouter: 'openrouter/free',
    aihorde: 'auto'
  };
  var DEEPSEEK_HELP = 'Ключ DeepSeek вводится только владельцем через USB: EVA-Setup-DeepSeek.ps1 на Windows или /data/eva/bin/eva-set-deepseek-key.sh на станции. В веб-панели ключ не вводится и не хранится.';

  function writeHash(tabId) {
    var target = '#/eva?tab=' + encodeURIComponent(tabId);
    try { history.replaceState(null, '', target); } catch (e) { /* ignore */ }
  }

  function field(labelText, control, hint) {
    return el('label', { class: 'field' },
      el('span', { class: 'field__label', text: labelText }),
      control,
      hint ? el('span', { class: 'field__hint', text: hint }) : null
    );
  }

  function normalizeModels(items) {
    var seen = {};
    var out = [];
    (Array.isArray(items) ? items : []).forEach(function (item) {
      var id = '';
      var name = '';
      if (typeof item === 'string') id = item;
      else if (item && typeof item === 'object') {
        id = item.id !== undefined && item.id !== null ? item.id : (item.model !== undefined ? item.model : item.name);
        name = item.name ? String(item.name) : '';
      }
      if (id === null || id === undefined || id === '') return;
      id = String(id);
      if (seen[id]) return;
      seen[id] = true;
      out.push({ id: id, name: name });
    });
    return out;
  }

  function modelLabel(model) {
    return model.name && model.name !== model.id ? model.name + ' (' + model.id + ')' : model.id;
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

  function numberInput(value, min, max, step) {
    return el('input', {
      class: 'input', type: 'number', min: String(min), max: String(max), step: String(step || 1),
      value: value === null || value === undefined ? '' : String(value)
    });
  }

  function readNumber(input, label) {
    var value = Number(input.value);
    if (!isFinite(value)) throw new Error('Поле «' + label + '» должно быть числом.');
    return value;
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

  // ================= Интеллект =================
  function intellectTab(panel) {
    var alive = true;
    var summarySeq = 0;
    var providerSeq = 0;
    var testSeq = 0;
    var settingsData = null;
    var metricsData = null;
    var budgetData = null;
    var providers = [];
    var providersLoaded = false;
    var switchOpen = false;
    var advancedPanel = null;

    // --- Сводка ---
    var providerValue = el('span', { class: 'kv__v', text: 'Загрузка…' });
    var modelValue = el('span', { class: 'kv__v', text: '…' });
    var statusValue = el('span', { class: 'kv__v', text: '…' });
    var speedValue = el('span', { class: 'kv__v', text: '…' });
    var todayValue = el('span', { class: 'kv__v', text: '…' });
    var monthValue = el('span', { class: 'kv__v', text: '…' });
    var lastAnswerValue = el('span', { class: 'kv__v', text: '…' });
    var deepseekValue = el('span', { class: 'kv__v', text: '…' });
    var testMsg = el('div', { class: 'alert', hidden: true });
    var deepseekMsg = el('div', { class: 'alert', hidden: true });
    var testBtn = ui.button({ label: 'Проверить', icon: 'bolt', variant: 'soft' });
    var deepseekBtn = ui.button({ label: 'Подключить DeepSeek', icon: 'sparkles', variant: 'soft' });
    var switchBtn = ui.button({ label: 'Сменить нейросеть', icon: 'sliders', variant: 'primary' });
    var refreshBtn = ui.button({ variant: 'ghost', className: 'btn--icon', icon: 'refresh', ariaLabel: 'Обновить данные нейросети' });
    var summaryCard = el('section', { class: 'card' },
      el('div', { class: 'card__head' },
        el('h2', { class: 'card__title' }, icon('sparkles', 18), el('span', { text: 'Текущая нейросеть' })),
        refreshBtn
      ),
      el('div', { class: 'kv-list' },
        el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Провайдер' }), providerValue),
        el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Модель' }), modelValue),
        el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Статус' }), statusValue),
        el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'DeepSeek' }), deepseekValue),
        el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Последний ответ' }), lastAnswerValue),
        el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Средняя скорость ответа' }), speedValue),
        el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Сегодня' }), todayValue),
        el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'За месяц' }), monthValue)
      ),
      testMsg,
      deepseekMsg,
      el('div', { class: 'form-actions' }, switchBtn, testBtn, deepseekBtn)
    );

    // --- Выбор нейросети ---
    var switchMsg = el('div', { class: 'alert', hidden: true });
    var switchBody = el('div', { class: 'provider-list' });
    var hideSwitchBtn = ui.button({ variant: 'ghost', className: 'btn--icon', icon: 'x', ariaLabel: 'Скрыть список нейросетей' });
    var advancedBtn = ui.button({ label: 'Ключи провайдеров и тест-чат', icon: 'key', variant: 'soft' });
    var switchPanel = el('section', {
      class: 'card provider-switch', id: 'eva-provider-switch', hidden: true,
      attrs: { 'aria-label': 'Выбор нейросети' }
    },
      el('div', { class: 'card__head' },
        el('h2', { class: 'card__title' }, icon('list', 18), el('span', { text: 'Доступные нейросети' })),
        hideSwitchBtn
      ),
      el('p', { class: 'card__sub', text: 'Выберите провайдера и модель. Для DeepSeek нужен ключ с USB-консоли и явно включённый платный доступ.' }),
      switchMsg,
      switchBody,
      el('div', { class: 'form-actions' }, advancedBtn)
    );

    // --- Дополнительные настройки ---
    var extrasBody = el('div', { class: 'disclosure__body' });
    var extras = el('details', { class: 'disclosure' },
      el('summary', null, icon('chevron-down', 16), el('span', { text: 'Дополнительные настройки' })),
      extrasBody
    );

    panel.appendChild(summaryCard);
    panel.appendChild(switchPanel);
    panel.appendChild(extras);

    function dashboard() {
      return NS.store && NS.store.dashboard && typeof NS.store.dashboard === 'object' ? NS.store.dashboard : null;
    }

    function currentAi() {
      return settingsData && settingsData.ai && typeof settingsData.ai === 'object' ? settingsData.ai : null;
    }

    function currentDeepseek() {
      return settingsData && settingsData.deepseek && typeof settingsData.deepseek === 'object' ? settingsData.deepseek : null;
    }

    function currentProvider() {
      var ai = currentAi();
      if (ai && ai.provider) return String(ai.provider);
      var dash = dashboard();
      return dash && dash.ai && dash.ai.provider ? String(dash.ai.provider) : '';
    }

    function currentModel() {
      var ai = currentAi();
      if (ai && ai.model) return String(ai.model);
      var dash = dashboard();
      return dash && dash.ai && dash.ai.model ? String(dash.ai.model) : '';
    }

    function providerName(id) {
      if (!id) return '—';
      for (var i = 0; i < providers.length; i++) {
        if (providers[i] && String(providers[i].id) === id && providers[i].name) return String(providers[i].name);
      }
      return PROVIDER_NAMES[id] || id;
    }

    function formatMs(value) {
      var n = Number(value);
      if (!isFinite(n) || n <= 0) return '—';
      return Math.round(n).toLocaleString('ru-RU') + ' мс';
    }

    function testBlockReason() {
      if (NS.store && NS.store.online === false) return 'Нет связи с панелью.';
      var dash = dashboard();
      var modules = dash && dash.modules && typeof dash.modules === 'object' ? dash.modules : null;
      if (modules && modules.ai === false) return 'Модуль «Нейросеть» отключён.';
      var provider = currentProvider();
      var model = currentModel();
      if (!provider || !model) return 'Не выбраны провайдер или модель.';
      if (provider === 'deepseek') {
        var ds = currentDeepseek();
        if (!ds || ds.key_set !== true) return 'Ключ DeepSeek не задан — только USB-консоль.';
        if (ds.paid_enabled !== true) return 'Платный доступ DeepSeek выключен.';
      }
      var dashAi = dash && dash.ai && typeof dash.ai === 'object' ? dash.ai : null;
      if (dashAi && dashAi.needs_key === true) return 'Для текущего провайдера не задан ключ.';
      return '';
    }

    function deepseekState() {
      var ds = currentDeepseek();
      if (!ds) return { code: 'unknown', label: '—' };
      if (ds.key_set !== true) return { code: 'nokey', label: 'Ключ отсутствует' };
      if (ds.paid_enabled !== true) return { code: 'off', label: 'Ключ установлен · платный режим выключен' };
      if (budgetData && (budgetData.unavailable === true || budgetData.error)) {
        return { code: 'error', label: 'Ошибка подключения' };
      }
      var dash = dashboard();
      var dashAi = dash && dash.ai && typeof dash.ai === 'object' ? dash.ai : null;
      var lastErr = metricsData && metricsData.last_error ? String(metricsData.last_error) : (dashAi && dashAi.error ? String(dashAi.error) : '');
      var lastProvider = (metricsData && metricsData.last_provider) || (dashAi && dashAi.last_provider) || '';
      var active = currentProvider() === 'deepseek';
      if (active && lastErr && (lastProvider === 'deepseek' || lastErr.toLowerCase().indexOf('deepseek') >= 0)) {
        return { code: 'error', label: 'Ошибка подключения' };
      }
      if (budgetData && budgetData.blocked === true) return { code: 'limit', label: 'Лимит исчерпан' };
      if (active) return { code: 'active', label: 'DeepSeek активен' };
      return { code: 'ready', label: 'Ключ установлен · DeepSeek не выбран' };
    }

    function renderSummary() {
      var provider = currentProvider();
      providerValue.textContent = providerName(provider);
      modelValue.textContent = currentModel() || '—';
      var status = '—';
      var dash = dashboard();
      var dashAi = dash && dash.ai && typeof dash.ai === 'object' ? dash.ai : null;
      if (provider === 'deepseek') {
        var ds = currentDeepseek();
        if (!ds) status = '—';
        else if (ds.key_set !== true) status = 'Нужен ключ (USB-консоль)';
        else if (ds.paid_enabled !== true) status = 'Платный доступ выключен';
        else status = dashAi && typeof dashAi.ready === 'boolean' ? (dashAi.ready ? 'Готова' : 'Не готова') : 'Настроена';
      } else if (dashAi && typeof dashAi.ready === 'boolean') {
        status = dashAi.ready ? 'Готова' : 'Не готова';
        if (dashAi.needs_key === true) status += ' · нужен ключ';
      } else if (provider) {
        status = '—';
      }
      statusValue.textContent = status;

      speedValue.textContent = metricsData && typeof metricsData.voice_ai_avg_ms === 'number'
        ? formatMs(metricsData.voice_ai_avg_ms) : '—';
      if (budgetData && typeof budgetData.monthly_used_usd === 'number') {
        var used = Number(budgetData.monthly_used_usd);
        var limit = Number(budgetData.monthly_limit_usd);
        todayValue.textContent = (typeof budgetData.day_requests === 'number' ? String(budgetData.day_requests) : '—') +
          ' запросов · ' + ui.formatUsd(Number(budgetData.daily_used_usd) || 0);
        monthValue.textContent = (isFinite(limit) && limit > 0
          ? ui.formatUsd(used) + ' из ' + ui.formatUsd(limit)
          : ui.formatUsd(used)) + ' · остаток ' + ui.formatUsd(Number(budgetData.monthly_remaining_usd) || 0);
      } else {
        todayValue.textContent = '—';
        monthValue.textContent = '—';
      }
      var lastAt = (metricsData && metricsData.last_at) || (dashAi && dashAi.last_at);
      lastAnswerValue.textContent = lastAt ? ui.formatDateTime(lastAt) : 'Ещё не было';
      deepseekValue.textContent = deepseekState().label;

      var reason = testBlockReason();
      if (!testBtn.getAttribute('aria-busy')) testBtn.disabled = !!reason;
      if (reason) testBtn.title = reason;
      else testBtn.removeAttribute('title');

      switchBtn.setAttribute('aria-expanded', switchOpen ? 'true' : 'false');
    }

    function setSummaryLoading() {
      providerValue.textContent = 'Загрузка…';
      modelValue.textContent = '…';
      statusValue.textContent = '…';
      speedValue.textContent = '…';
      todayValue.textContent = '…';
      monthValue.textContent = '…';
      lastAnswerValue.textContent = '…';
      deepseekValue.textContent = '…';
      testBtn.disabled = true;
    }

    async function loadSummary(showSkeleton) {
      var seq = ++summarySeq;
      if (showSkeleton) setSummaryLoading();
      var results = await Promise.all([
        api.get('/settings').then(function (data) { return { ok: true, data: data }; }, function (error) { return { ok: false, error: error }; }),
        api.get('/ai/metrics').then(function (data) { return { ok: true, data: data }; }, function (error) { return { ok: false, error: error }; }),
        api.get('/ai/budget').then(function (data) { return { ok: true, data: data }; }, function (error) { return { ok: false, error: error }; })
      ]);
      if (!alive || seq !== summarySeq) return;
      settingsData = results[0].ok && results[0].data && typeof results[0].data === 'object' ? results[0].data : null;
      metricsData = results[1].ok && results[1].data && typeof results[1].data === 'object' ? results[1].data : null;
      budgetData = results[2].ok && results[2].data && typeof results[2].data === 'object' ? results[2].data : null;
      renderSummary();
      renderExtras();
    }

    // ===== Дополнительные параметры =====
    function renderExtras() {
      ui.clear(extrasBody);
      if (!settingsData) {
        extrasBody.appendChild(ui.notice('Настройки нейросети недоступны.', 'warn'));
        return;
      }
      var ai = currentAi();
      var ds = currentDeepseek();
      if (!ai) {
        extrasBody.appendChild(ui.notice('Панель не вернула параметры нейросети.', 'warn'));
        return;
      }
      var provider = currentProvider();
      var deep = provider === 'deepseek';
      var contextInput = numberInput(ai.context_messages, 0, 50, 1);
      var systemExtra = el('textarea', {
        class: 'input textarea', rows: '3', spellcheck: false,
        value: typeof ai.system_extra === 'string' ? ai.system_extra : ''
      });
      var fields = [];
      fields.push(field('Сообщений в контексте', contextInput, 'Сколько последних сообщений учитывать в диалоге.'));
      fields.push(field('Дополнительный системный промпт', systemExtra, 'Добавляется к системной инструкции EVA.'));
      var tempField = null;
      var maxTokensInput = null;
      var thinking = null;
      if (deep) {
        tempField = rangeField('Температура DeepSeek', Number(ds && ds.temperature) || 0, 0, 2, 0.05, function (v) { return v.toFixed(2); });
        maxTokensInput = numberInput(ds && ds.max_tokens, 1, 4096, 1);
        thinking = ui.switchControl({ label: 'Отключить размышления (thinking)', checked: !(ds && ds.thinking_disabled === false) });
      } else {
        tempField = rangeField('Температура', Number(ai.temperature) || 0, 0, 2, 0.05, function (v) { return v.toFixed(2); });
        maxTokensInput = numberInput(ai.max_tokens, 1, 32768, 1);
      }
      fields.push(tempField.node);
      fields.push(field(deep ? 'Максимум токенов DeepSeek' : 'Максимум токенов', maxTokensInput));
      if (thinking) fields.push(thinking.root);
      var msg = el('div', { class: 'alert', hidden: true });
      var saveBtn = ui.button({ label: 'Сохранить настройки', icon: 'save', variant: 'primary' });
      saveBtn.addEventListener('click', function () {
        ui.withBusy(saveBtn, async function () {
          try {
            var contextMessages = Math.round(readNumber(contextInput, 'Сообщений в контексте'));
            if (contextMessages < 0 || contextMessages > 50) throw new Error('Сообщений в контексте должно быть от 0 до 50.');
            var tokens = Math.round(readNumber(maxTokensInput, 'Максимум токенов'));
            var temperature = Number(tempField.input.value);
            var aiBody = { context_messages: contextMessages, system_extra: systemExtra.value };
            var body = { ai: aiBody };
            if (deep) {
              if (tokens < 1 || tokens > 4096) throw new Error('Максимум токенов DeepSeek должен быть от 1 до 4096.');
              body.deepseek = {
                temperature: temperature,
                max_tokens: tokens,
                thinking_disabled: thinking.input.checked
              };
            } else {
              if (tokens < 1 || tokens > 32768) throw new Error('Максимум токенов должен быть от 1 до 32768.');
              aiBody.temperature = temperature;
              aiBody.max_tokens = tokens;
            }
            await api.put('/settings', body);
            if (!alive) return;
            ui.toast('Настройки нейросети сохранены.', 'success');
            await loadSummary(false);
          } catch (err) {
            if (alive) ui.showAlert(msg, (err && err.message) || 'Не удалось сохранить настройки.', 'error');
          }
        });
      });
      fields.forEach(function (node) { extrasBody.appendChild(node); });
      extrasBody.appendChild(msg);
      extrasBody.appendChild(el('div', { class: 'form-actions' }, saveBtn));
    }

    // ===== Список нейросетей =====
    function providerCard(p) {
      var id = p && p.id !== undefined && p.id !== null ? String(p.id) : '';
      if (!id) return null;
      var isCurrent = id === currentProvider();
      var badgeRow = el('div', { class: 'badge-row' });
      if (isCurrent) badgeRow.appendChild(el('span', { class: 'badge badge--accent', text: 'Активный' }));
      if (typeof p.configured === 'boolean') {
        badgeRow.appendChild(el('span', { class: 'badge ' + (p.configured ? 'badge--ok' : 'badge--neutral'), text: p.configured ? 'Настроен' : 'Не настроен' }));
      }
      if (p.needs_key) {
        var keyBadge = id === 'deepseek'
          ? (p.key_set ? 'Ключ задан' : 'Ключ не задан')
          : (p.key_set ? 'Ключ сохранён' : 'Нужен ключ');
        badgeRow.appendChild(el('span', { class: 'badge ' + (p.key_set ? 'badge--ok' : 'badge--warn'), text: keyBadge }));
      }
      if (p.paid === true) {
        badgeRow.appendChild(el('span', { class: 'badge ' + (p.paid_enabled ? 'badge--ok' : 'badge--warn'), text: p.paid_enabled ? 'Платный доступ включён' : 'Платный доступ выключен' }));
      }

      var models = normalizeModels(p.models);
      var select = el('select', { class: 'input select', attrs: { 'aria-label': 'Модель ' + (p.name || id) } });
      var manualModel = null;
      if (models.length) {
        models.forEach(function (model) { select.appendChild(el('option', { value: model.id, text: modelLabel(model) })); });
        var preferred = isCurrent ? currentModel() : '';
        if (preferred && !models.some(function (model) { return model.id === preferred; })) {
          select.appendChild(el('option', { value: preferred, text: preferred }));
        }
        if (preferred) select.value = preferred;
      } else {
        select.appendChild(el('option', { value: '', text: 'Список моделей не задан' }));
        manualModel = el('input', {
          class: 'input', type: 'text', autocomplete: 'off', spellcheck: false,
          placeholder: 'ID модели', value: DEFAULT_MODELS[id] || ''
        });
      }

      var cardBody = el('div', { class: 'provider-card__body' });
      cardBody.appendChild(el('div', { class: 'provider-card__head' },
        el('div', { class: 'provider-card__name' },
          el('strong', { text: p.name ? String(p.name) : id }),
          el('code', { class: 'code code--sm', text: id })
        ),
        badgeRow
      ));
      if (typeof p.note === 'string' && p.note.trim()) {
        cardBody.appendChild(el('p', { class: 'provider-card__note', text: p.note.trim() }));
      }

      if (id === 'deepseek') {
        var paidSwitch = ui.switchControl({
          label: 'Разрешить платные запросы DeepSeek',
          checked: p.paid_enabled === true,
          disabled: p.key_set !== true
        });
        paidSwitch.input.addEventListener('change', function () {
          var next = paidSwitch.input.checked;
          if (next && p.key_set !== true) {
            paidSwitch.input.checked = false;
            ui.toast('Сначала задайте ключ DeepSeek через USB-консоль.', 'error');
            return;
          }
          paidSwitch.input.disabled = true;
          api.put('/settings', { deepseek: { paid_enabled: next } }).then(async function () {
            if (!alive) return;
            ui.toast(next ? 'Платный доступ DeepSeek включён.' : 'Платный доступ DeepSeek выключен.', 'success');
            await loadSummary(false);
            await loadProviders(false);
          }).catch(function (err) {
            if (!alive) return;
            paidSwitch.input.disabled = false;
            paidSwitch.input.checked = p.paid_enabled === true;
            ui.showAlert(switchMsg, (err && err.message) || 'Не удалось изменить платный доступ DeepSeek.', 'error');
          });
        });
        cardBody.appendChild(el('div', { class: 'inset' },
          paidSwitch.root,
          el('p', { class: 'field__hint', text: DEEPSEEK_HELP }),
          el('p', { class: 'field__hint', text: 'Пока переключатель выключен, DeepSeek нельзя выбрать или проверить.' })
        ));
      } else if (p.needs_key && !p.key_set) {
        cardBody.appendChild(el('p', { class: 'field__hint', text: 'Ключ не задан. Настройте его в расширенном окне — кнопка ниже.' }));
      }

      cardBody.appendChild(field('Модель', select));
      if (manualModel) cardBody.appendChild(field('ID модели вручную', manualModel));

      var configured = true;
      var reason = '';
      if (id === 'deepseek') {
        if (p.key_set !== true) { configured = false; reason = 'Сначала задайте ключ DeepSeek через USB-консоль.'; }
        else if (p.paid_enabled !== true) { configured = false; reason = 'Включите платный доступ DeepSeek переключателем выше.'; }
      } else if (p.needs_key && p.key_set !== true) {
        configured = false;
        reason = 'Сначала задайте ключ провайдера в расширенном окне.';
      } else if (p.needs_account && p.account_set !== true) {
        configured = false;
        reason = 'Сначала укажите Account ID в расширенном окне.';
      }

      var chooseBtn = ui.button({ label: 'Выбрать', icon: 'check', variant: isCurrent ? 'soft' : 'primary' });
      if (!configured) {
        chooseBtn.disabled = true;
        chooseBtn.title = reason;
      }
      chooseBtn.addEventListener('click', function () {
        var model = manualModel ? manualModel.value.trim() : select.value;
        if (!model) {
          ui.showAlert(switchMsg, 'Выберите или укажите модель.', 'warn');
          return;
        }
        ui.withBusy(chooseBtn, async function () {
          ui.showAlert(switchMsg, '', 'info');
          try {
            var body = { provider: id, model: model };
            await api.put('/ai/provider', body);
            if (!alive) return;
            ui.toast('Нейросеть переключена: ' + providerName(id) + '.', 'success');
            await loadSummary(false);
            await loadProviders(false);
            if (NS.app && typeof NS.app.retryNow === 'function') {
              try { await NS.app.retryNow(); } catch (e) { /* обновится следующим опросом */ }
            }
          } catch (err) {
            if (alive) ui.showAlert(switchMsg, (err && err.message) || 'Не удалось переключить нейросеть.', 'error');
          }
        });
      });

      var actions = el('div', { class: 'provider-card__actions' }, chooseBtn);
      if (p.needs_key && id !== 'deepseek') {
        var keyBtn = ui.button({ label: 'Настроить ключ', icon: 'key', variant: 'soft' });
        keyBtn.addEventListener('click', openAdvanced);
        actions.appendChild(keyBtn);
      }
      cardBody.appendChild(actions);
      return el('div', { class: 'provider-card' + (isCurrent ? ' is-current' : '') }, cardBody);
    }

    function renderProviders() {
      ui.clear(switchBody);
      if (!providers.length) {
        switchBody.appendChild(ui.emptyState('Панель не вернула список нейросетей.', 'sparkles'));
        return;
      }
      providers.forEach(function (provider) {
        var card = providerCard(provider);
        if (card) switchBody.appendChild(card);
      });
    }

    async function loadProviders(showSkeleton) {
      var seq = ++providerSeq;
      if (showSkeleton) {
        ui.clear(switchBody);
        switchBody.appendChild(ui.loadingRow('Загружаем список нейросетей…'));
      }
      try {
        var data = await api.get('/ai/providers');
        if (!alive || seq !== providerSeq) return;
        providers = ui.asList(data, ['providers']).filter(function (provider) { return provider && typeof provider === 'object' && provider.id !== undefined && provider.id !== null; });
        providersLoaded = true;
        renderProviders();
        renderSummary();
      } catch (err) {
        if (!alive || seq !== providerSeq) return;
        providersLoaded = false;
        ui.clear(switchBody);
        switchBody.appendChild(ui.notice((err && err.message) || 'Не удалось загрузить список нейросетей.', 'error'));
        var retry = ui.button({ label: 'Повторить', icon: 'refresh', variant: 'soft' });
        retry.addEventListener('click', function () { ui.withBusy(retry, function () { return loadProviders(true); }).catch(function () {}); });
        switchBody.appendChild(el('div', { class: 'form-actions' }, retry));
      }
    }

    function openAdvanced() {
      advancedPanel = ui.openPanel({
        title: 'Ключи провайдеров и тест-чат',
        eyebrow: 'Ева → Интеллект',
        subtitle: 'Полная настройка нейросети. Ключ DeepSeek здесь не вводится — только через USB-консоль.',
        build: function (body) {
          var module = NS.sections.ai;
          if (!module || typeof module.mount !== 'function') {
            body.appendChild(ui.notice('Модуль настройки нейросети недоступен.', 'error'));
            return null;
          }
          var cleanup = module.mount(body, { embedded: true });
          return function () { if (typeof cleanup === 'function') cleanup(); };
        },
        onClose: function () {
          advancedPanel = null;
          if (!alive) return;
          loadSummary(false);
          if (providersLoaded) loadProviders(false);
        }
      });
    }

    // ===== Действия =====
    function renderTestResult(data) {
      data = data && typeof data === 'object' ? data : {};
      var ok = data.ok === true;
      ui.clear(testMsg);
      testMsg.hidden = false;
      testMsg.className = 'alert alert--' + (ok ? 'success' : 'error');
      testMsg.appendChild(icon(ok ? 'check' : 'alert', 18));
      var wrap = el('div', { class: 'test-result' });
      wrap.appendChild(el('strong', { text: ok ? 'Нейросеть ответила' : 'Проверка не удалась' }));
      if (typeof data.reply === 'string' && data.reply.trim()) {
        wrap.appendChild(el('p', { class: 'test-result__reply', text: data.reply.trim() }));
      }
      if (typeof data.error === 'string' && data.error.trim()) {
        wrap.appendChild(el('p', { class: 'test-result__error', text: data.error.trim() }));
      }
      var meta = [];
      if (data.provider) meta.push('Провайдер: ' + data.provider);
      if (data.model) meta.push('Модель: ' + data.model);
      if (typeof data.latency_ms === 'number' && isFinite(data.latency_ms)) meta.push('Задержка: ' + Math.round(data.latency_ms) + ' мс');
      var quota = data.quota_note || data.note;
      if (typeof quota === 'string' && quota.trim()) meta.push(quota.trim());
      if (meta.length) wrap.appendChild(el('p', { class: 'test-result__meta', text: meta.join(' · ') }));
      testMsg.appendChild(wrap);
    }

    deepseekBtn.addEventListener('click', function () {
      var ds = currentDeepseek();
      var state = deepseekState();
      if (!ds || state.code === 'unknown') {
        ui.showAlert(deepseekMsg, 'Настройки DeepSeek недоступны. Обновите данные.', 'warn');
        return;
      }
      if (state.code === 'nokey') {
        ui.showAlert(deepseekMsg, 'Ключ отсутствует. Введите отдельный ключ владельца через USB: EVA-Setup-DeepSeek.ps1 или /data/eva/bin/eva-set-deepseek-key.sh. В веб-панели ключ не вводится.', 'warn');
        return;
      }
      if (budgetData && budgetData.unavailable === true) {
        ui.showAlert(deepseekMsg, 'Бюджет DeepSeek недоступен: ' + (budgetData.error || 'ошибка хранилища') + '. Платные запросы заблокированы. Восстановите бюджет в «Настройки → Бюджет».', 'error');
        return;
      }
      if (budgetData && budgetData.blocked === true) {
        ui.showAlert(deepseekMsg, 'Лимит DeepSeek исчерпан. Увеличьте лимит в «Настройки → Бюджет» или дождитесь нового периода.', 'warn');
        return;
      }
      if (state.code === 'active') {
        ui.showAlert(deepseekMsg, 'DeepSeek активен. Запросы идут через официальный платный API и учитываются в бюджете.', 'info');
        return;
      }
      if (state.code === 'error') {
        ui.showAlert(deepseekMsg, 'Ошибка подключения DeepSeek. Проверьте ключ и последний ответ на вкладке «Проверить»; подробности — в «Бюджет».', 'error');
        return;
      }
      if (ds.paid_enabled !== true) {
        if (!window.confirm('Включить платные запросы DeepSeek? После включения общие разговоры и явно запрошенные AI-сводки будут расходовать локальный бюджет.')) return;
      }
      ui.withBusy(deepseekBtn, async function () {
        try {
          if (ds.paid_enabled !== true) {
            await api.put('/settings', { deepseek: { paid_enabled: true } });
          }
          if (currentProvider() !== 'deepseek') {
            await api.put('/ai/provider', { provider: 'deepseek', model: ds.model || 'deepseek-flash' });
          }
          if (!alive) return;
          ui.showAlert(deepseekMsg, 'DeepSeek подключён. Платный доступ включён; запросы учитываются в бюджете. Тестовый запрос не отправлялся.', 'success');
          await loadSummary(true);
          if (providersLoaded) loadProviders(false);
        } catch (err) {
          if (!alive) return;
          ui.showAlert(deepseekMsg, (err && err.message) || 'Не удалось подключить DeepSeek.', 'error');
        }
      });
    });

    testBtn.addEventListener('click', function () {
      var reason = testBlockReason();
      if (reason) {
        ui.showAlert(testMsg, reason, 'warn');
        return;
      }
      var provider = currentProvider();
      var model = currentModel();
      var seq = ++testSeq;
      ui.withBusy(testBtn, async function () {
        ui.showAlert(testMsg, 'Проверяем нейросеть…', 'info');
        try {
          var data = await api.post('/ai/test', { provider: provider, model: model });
          if (!alive || seq !== testSeq) return;
          renderTestResult(data);
        } catch (err) {
          if (!alive || seq !== testSeq) return;
          ui.showAlert(testMsg, (err && err.message) || 'Проверка не удалась.', 'error');
        }
      });
    });

    switchBtn.addEventListener('click', function () {
      switchOpen = !switchOpen;
      switchPanel.hidden = !switchOpen;
      switchBtn.setAttribute('aria-expanded', switchOpen ? 'true' : 'false');
      if (switchOpen && !providersLoaded) loadProviders(true);
    });
    hideSwitchBtn.addEventListener('click', function () {
      switchOpen = false;
      switchPanel.hidden = true;
      switchBtn.setAttribute('aria-expanded', 'false');
    });
    refreshBtn.addEventListener('click', function () {
      ui.withBusy(refreshBtn, function () { return loadSummary(true); }).catch(function () {});
    });
    advancedBtn.addEventListener('click', openAdvanced);

    var off = NS.on('eva:dashboard', function () {
      if (alive) renderSummary();
    });

    loadSummary(true);

    return function () {
      alive = false;
      summarySeq++;
      providerSeq++;
      testSeq++;
      off();
      if (advancedPanel && typeof advancedPanel.close === 'function') {
        try { advancedPanel.close(); } catch (e) { /* ignore */ }
      }
    };
  }

  // ================= Раздел «Ева» =================
  NS.sections.eva = {
    title: 'Ева',
    icon: 'sparkles',
    mount: function (root, opts) {
      root.appendChild(el('div', { class: 'view-head' },
        el('div', null,
          el('h1', { class: 'view-title', text: 'Ева' }),
          el('p', { class: 'view-sub', text: 'Интеллект, характер, голос и память в одном месте.' })
        )
      ));

      var tabs = ui.tabs({
        label: 'Разделы Евы',
        initial: opts && opts.tab ? opts.tab : 'intellect',
        keepMounted: true,
        onChange: function (tabId) { writeHash(tabId); },
        tabs: [
          { id: 'intellect', label: 'Интеллект', icon: 'sparkles', render: intellectTab },
          { id: 'character', label: 'Характер', icon: 'user', render: embedModule('personality') },
          { id: 'voice', label: 'Голос', icon: 'mic', render: embedModule('voice') },
          { id: 'memory', label: 'Память', icon: 'database', render: embedModule('memory') }
        ]
      });
      root.appendChild(tabs.root);

      NS.sections.eva.setTab = function (tabId) { tabs.activate(tabId, { silent: true }); };

      return function () {
        delete NS.sections.eva.setTab;
        tabs.destroy();
      };
    }
  };
})();
