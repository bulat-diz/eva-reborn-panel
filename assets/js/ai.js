/* EVA Control Center — раздел «Нейросеть»: провайдеры, модели, ключи, проверка, чат. */
(function () {
  'use strict';
  var NS = window.EVA = window.EVA || {};
  var ui = NS.ui;
  var api = NS.api;
  var el = ui.el;
  var icon = ui.icon;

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
      if (id === '' || id === null || id === undefined) return;
      id = String(id);
      if (seen[id]) return;
      seen[id] = true;
      out.push({ id: id, name: name });
    });
    return out;
  }

  function mergeModels(primary, secondary) {
    return normalizeModels((Array.isArray(primary) ? primary : []).concat(Array.isArray(secondary) ? secondary : []));
  }

  NS.sections.ai = {
    title: 'Нейросеть',
    icon: 'sparkles',
    mount: function (root, mountOptions) {
      var embedded = !!(mountOptions && mountOptions.embedded);
      var alive = true;
      var providers = [];
      var settingsAi = null;
      var settingsUnavailable = false;
      var selectedId = null;
      var dynamicModels = {};
      var loadSeq = 0;

      // --- Статус ---
      var statusProvider = el('span', { class: 'kv__v', text: '—' });
      var statusModel = el('span', { class: 'kv__v', text: '—' });
      var statusReady = el('span', { class: 'kv__v', text: '—' });
      var statusLatency = el('span', { class: 'kv__v', text: '—' });
      var statusError = el('div', { class: 'alert', hidden: true });
      var moduleAlert = el('div', { class: 'alert', hidden: true });
      var statusCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' }, el('h2', { class: 'card__title' }, icon('sparkles', 18), el('span', { text: 'Текущая конфигурация' }))),
        moduleAlert,
        el('div', { class: 'kv-list' },
          el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Провайдер' }), statusProvider),
          el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Модель' }), statusModel),
          el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Готовность' }), statusReady),
          el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Последняя задержка' }), statusLatency)
        ),
        statusError
      );

      // --- Провайдеры и редактор ---
      var providersBox = el('div', { class: 'provider-list' });
      var providersCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('list', 18), el('span', { text: 'Провайдеры' })),
          el('p', { class: 'card__sub', text: 'Ключи хранятся только на панели EVA.' })
        ),
        providersBox
      );
      var editorCard = el('section', { class: 'card ai-editor' });
      var aiLayout = el('div', { class: 'ai-layout' }, providersCard, editorCard);

      // --- Тест-чат ---
      var chatLog = el('div', { class: 'chat-log', attrs: { role: 'log', 'aria-live': 'polite' } });
      var chatInput = el('textarea', {
        class: 'input textarea',
        rows: '3',
        placeholder: 'Например: «Кратко объясни, что ты умеешь»',
        spellcheck: true,
        attrs: { 'aria-label': 'Сообщение для EVA' }
      });
      var chatForm = el('form', { class: 'form-stack', novalidate: true });
      var chatSend = ui.button({ label: 'Отправить', icon: 'send', variant: 'primary', type: 'submit' });
      chatForm.appendChild(chatInput);
      chatForm.appendChild(el('div', { class: 'form-actions' }, chatSend,
        el('span', { class: 'field__hint', text: 'Ctrl+Enter — отправить. История чата не сохраняется в браузере.' })
      ));
      var chatCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' }, el('h2', { class: 'card__title' }, icon('send', 18), el('span', { text: 'Тест-чат' }))),
        el('p', { class: 'card__sub', text: 'Проверьте ответ модели. Каждое сообщение отправляется отдельно; полная история не передаётся.' }),
        chatLog,
        chatForm
      );

      // --- Верх страницы ---
      var refreshBtn = ui.button({ label: 'Обновить', icon: 'refresh', variant: 'soft' });
      refreshBtn.addEventListener('click', function () {
        ui.withBusy(refreshBtn, function () { return loadAll(true); }).catch(function () {});
      });
      if (embedded) {
        root.appendChild(el('div', { class: 'tab-actions' }, refreshBtn));
      } else {
        root.appendChild(el('div', { class: 'view-head' },
          el('div', null,
            el('h1', { class: 'view-title', text: 'Нейросеть' }),
            el('p', { class: 'view-sub', text: 'Провайдеры, модели, ключи и проверка ответов EVA.' })
          ),
          el('div', { class: 'view-actions' }, refreshBtn)
        ));
      }
      root.appendChild(statusCard);
      root.appendChild(aiLayout);
      root.appendChild(chatCard);

      function dashboardAi() {
        var dash = NS.store && NS.store.dashboard;
        return dash && dash.ai && typeof dash.ai === 'object' ? dash.ai : null;
      }

      function currentProviderId() {
        if (settingsAi && settingsAi.provider) return String(settingsAi.provider);
        var ai = dashboardAi();
        return ai && ai.provider ? String(ai.provider) : '';
      }

      function currentModelId() {
        if (settingsAi && settingsAi.model) return String(settingsAi.model);
        var ai = dashboardAi();
        return ai && ai.model ? String(ai.model) : '';
      }

      function updateStatus() {
        var ai = dashboardAi();
        var provider = currentProviderId();
        var model = currentModelId();
        statusProvider.textContent = provider || '—';
        statusModel.textContent = model || '—';
        var ready = ai && typeof ai.ready === 'boolean' ? (ai.ready ? 'Готова' : 'Не готова') : '—';
        if (ai && ai.needs_key === true) ready += ' · нужен ключ';
        statusReady.textContent = ready;
        statusLatency.textContent = ai && typeof ai.last_latency_ms === 'number' && isFinite(ai.last_latency_ms)
          ? Math.round(ai.last_latency_ms) + ' мс' : '—';
        if (ai && typeof ai.error === 'string' && ai.error.trim()) ui.showAlert(statusError, ai.error.trim(), 'warn');
        else statusError.hidden = true;

        var dash = NS.store && NS.store.dashboard;
        var modules = dash && dash.modules && typeof dash.modules === 'object' ? dash.modules : null;
        if (modules && modules.ai === false) {
          ui.showAlert(moduleAlert, 'Модуль «Нейросеть» отключён в разделе «Настройки → Дополнительно».', 'warn');
        } else if (settingsUnavailable && !dash) {
          ui.showAlert(moduleAlert, 'Настройки AI сейчас недоступны: не удалось прочитать /settings.', 'warn');
        } else {
          moduleAlert.hidden = true;
        }
      }

      function providerBadges(p, isCurrent) {
        var badges = [];
        if (isCurrent) badges.push(el('span', { class: 'badge badge--accent', text: 'Активный' }));
        if (typeof p.configured === 'boolean') {
          badges.push(el('span', { class: 'badge ' + (p.configured ? 'badge--ok' : 'badge--neutral'), text: p.configured ? 'Настроен' : 'Не настроен' }));
        }
        if (p.needs_key) {
          if (p.key_set) badges.push(el('span', { class: 'badge badge--ok', text: 'Ключ сохранён' }));
          else badges.push(el('span', { class: 'badge badge--warn', text: 'Нужен ключ' }));
        }
        if (p.paid === true) {
          badges.push(el('span', {
            class: 'badge ' + (p.paid_enabled ? 'badge--ok' : 'badge--warn'),
            text: p.paid_enabled ? 'Платный доступ включён' : 'Платный доступ выключен'
          }));
        }
        if (p.needs_account) {
          if (p.account_set) badges.push(el('span', { class: 'badge badge--ok', text: 'Аккаунт указан' }));
          else badges.push(el('span', { class: 'badge badge--warn', text: 'Нужен account id' }));
        }
        return badges;
      }

      function providerCard(p) {
        var id = String(p.id);
        var isCurrent = currentProviderId() === id;
        var isSelected = selectedId === id;
        var models = mergeModels(dynamicModels[id], p.models);
        var badges = providerBadges(p, isCurrent);
        var body = el('div', { class: 'provider-card__body' });
        var head = el('div', { class: 'provider-card__head' },
          el('div', { class: 'provider-card__name' }, el('strong', { text: p.name ? String(p.name) : id }), el('code', { class: 'code code--sm', text: id })),
          el('div', { class: 'badge-row' }, badges)
        );
        body.appendChild(head);
        if (typeof p.note === 'string' && p.note.trim()) {
          body.appendChild(el('p', { class: 'provider-card__note', text: p.note.trim() }));
        }
        body.appendChild(el('p', { class: 'provider-card__meta', text: models.length ? 'Моделей в списке: ' + models.length : 'Список моделей пуст — модель можно указать вручную.' }));
        var btn = ui.button({ label: 'Настроить', icon: 'sliders', variant: 'soft' });
        btn.addEventListener('click', function () {
          selectedId = id;
          renderProviders();
          renderEditor();
          if (editorCard.scrollIntoView) {
            try { editorCard.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { editorCard.scrollIntoView(); }
          }
        });
        body.appendChild(el('div', { class: 'provider-card__actions' }, btn));
        return el('div', { class: 'provider-card' + (isSelected ? ' is-selected' : '') + (isCurrent ? ' is-current' : '') }, body);
      }

      function renderProviders() {
        ui.clear(providersBox);
        if (!providers.length) {
          providersBox.appendChild(ui.emptyState('Панель не вернула список провайдеров.', 'sparkles'));
          return;
        }
        providers.forEach(function (p) { providersBox.appendChild(providerCard(p)); });
      }

      function modelLabel(m) {
        return m.name && m.name !== m.id ? m.name + ' (' + m.id + ')' : m.id;
      }

      function renderEditor() {
        ui.clear(editorCard);
        var p = null;
        providers.forEach(function (item) { if (String(item.id) === selectedId) p = item; });
        if (!p) {
          editorCard.appendChild(ui.emptyState('Выберите провайдера, чтобы настроить модель и ключ.', 'sliders'));
          return;
        }
        var id = String(p.id);
        if (!p.id) p.id = id;
        var isCurrent = currentProviderId() === id;
        var models = mergeModels(dynamicModels[id], p.models);
        var preferred = isCurrent ? currentModelId() : '';
        if (preferred && !models.some(function (m) { return m.id === preferred; })) {
          models.push({ id: preferred, name: 'Текущая модель' });
        }

        var resultBox = el('div', { class: 'alert', hidden: true });
        editorCard.appendChild(el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('sliders', 18), el('span', { text: 'Настройка: ' + (p.name ? String(p.name) : id) })),
          el('div', { class: 'badge-row' }, providerBadges(p, isCurrent))
        ));

        var form = el('div', { class: 'form-stack' });

        // Модель
        var modelSelect = el('select', { class: 'input select', attrs: { 'aria-label': 'Модель' } });
        function fillModelOptions(list, keep) {
          ui.clear(modelSelect);
          modelSelect.disabled = false;
          if (!list.length) {
            modelSelect.appendChild(el('option', { value: '', text: 'Список моделей не предоставлен' }));
            modelSelect.disabled = true;
            return;
          }
          list.forEach(function (m) {
            modelSelect.appendChild(el('option', { value: m.id, text: modelLabel(m) }));
          });
          var exists = list.some(function (m) { return m.id === keep; });
          modelSelect.value = exists ? keep : list[0].id;
        }
        fillModelOptions(models, preferred || (models[0] ? models[0].id : ''));
        var modelField = field('Модель', modelSelect, models.length ? null : 'Список пуст: укажите ID модели вручную ниже.');
        form.appendChild(modelField);

        var loadModelsBtn = ui.button({ label: 'Загрузить модели', icon: 'refresh', variant: 'ghost' });
        loadModelsBtn.addEventListener('click', function () {
          ui.withBusy(loadModelsBtn, async function () {
            try {
              var data = await api.get('/ai/models?provider=' + encodeURIComponent(id));
              if (!alive) return;
              var list = normalizeModels(ui.asList(data, ['models']));
              if (!list.length) {
                ui.showAlert(resultBox, 'Панель не вернула список моделей для этого провайдера.', 'warn');
                return;
              }
              dynamicModels[id] = list;
              var keep = modelSelect.value;
              fillModelOptions(list, keep);
              ui.showAlert(resultBox, 'Список моделей обновлён: ' + list.length + '.', 'success');
              renderProviders();
            } catch (err) {
              if (alive) ui.showAlert(resultBox, err.message || 'Не удалось загрузить модели.', 'error');
            }
          });
        });
        form.appendChild(el('div', { class: 'form-inline' }, loadModelsBtn));

        var manualModel = el('input', {
          class: 'input',
          type: 'text',
          autocomplete: 'off',
          spellcheck: false,
          placeholder: 'ID модели вручную (необязательно)'
        });
        form.appendChild(field('Своя модель', manualModel, 'Если заполнено, используется это значение вместо списка. Для Cloudflare можно указать вручную.'));

        // Ключ. Для DeepSeek поле ввода не создаётся: ключ вводится только через USB-консоль.
        var keyInput = null;
        if (p.needs_key && id !== 'deepseek') {
          keyInput = el('input', {
            class: 'input',
            type: 'password',
            autocomplete: 'off',
            autocapitalize: 'off',
            spellcheck: false,
            placeholder: p.key_set ? 'Ключ сохранён. Оставьте поле пустым, чтобы не менять.' : 'Введите API-ключ'
          });
          form.appendChild(field('API-ключ', keyInput, 'Ключ передаётся только на панель EVA. Он не хранится в браузере и не попадает в адрес запроса.'));
        }
        if (id === 'deepseek') {
          form.appendChild(ui.notice('Ключ DeepSeek вводится только через USB-консоль станции (eva secret set-deepseek). В веб-панели ключ не вводится и не хранится. Платный доступ включается переключателем в разделе «Ева → Интеллект».', 'info'));
        }

        // Account ID
        var accountInput = null;
        if (p.needs_account || p.account_set || id === 'cloudflare') {
          accountInput = el('input', {
            class: 'input',
            type: 'text',
            autocomplete: 'off',
            autocapitalize: 'off',
            spellcheck: false,
            placeholder: p.account_set ? 'Account ID сохранён. Оставьте пустым, чтобы не менять.' : 'Account ID (например, для Cloudflare)'
          });
          form.appendChild(field('Account ID', accountInput, 'Нужен некоторым провайдерам (например, Cloudflare Workers AI).'));
        }

        var saveBtn = ui.button({ label: 'Сохранить', icon: 'save', variant: 'primary' });
        var testBtn = ui.button({ label: 'Проверить', icon: 'bolt', variant: 'soft' });
        if (id === 'deepseek' && !(p.key_set && p.paid_enabled)) {
          saveBtn.disabled = true;
          testBtn.disabled = true;
          var blockTitle = !p.key_set
            ? 'Сначала задайте ключ DeepSeek через USB-консоль'
            : 'Сначала включите платный доступ DeepSeek в разделе «Ева → Интеллект»';
          saveBtn.title = blockTitle;
          testBtn.title = blockTitle;
        }
        form.appendChild(el('div', { class: 'form-actions' }, saveBtn, testBtn));
        form.appendChild(resultBox);
        editorCard.appendChild(form);

        function readForm() {
          var model = manualModel.value.trim() || modelSelect.value || '';
          if (!model) throw new Error('Укажите модель: выберите из списка или введите ID вручную.');
          return {
            provider: id,
            model: model,
            apiKey: keyInput ? keyInput.value.trim() : '',
            accountId: accountInput ? accountInput.value.trim() : ''
          };
        }

        saveBtn.addEventListener('click', function () {
          ui.withBusy(saveBtn, async function () {
            var formData;
            try { formData = readForm(); } catch (err) { ui.showAlert(resultBox, err.message, 'error'); return; }
            var body = { provider: id, model: formData.model, save: true };
            if (formData.apiKey) body.api_key = formData.apiKey;
            if (formData.accountId) body.account_id = formData.accountId;
            try {
              await api.put('/ai/provider', body);
              if (!alive) return;
              if (keyInput) keyInput.value = '';
              if (accountInput) accountInput.value = '';
              ui.toast('Провайдер сохранён.', 'success');
              await loadAll(false);
            } catch (err) {
              if (alive) ui.showAlert(resultBox, err.message || 'Не удалось сохранить провайдера.', 'error');
            }
          });
        });

        testBtn.addEventListener('click', function () {
          ui.withBusy(testBtn, async function () {
            var formData;
            try { formData = readForm(); } catch (err) { ui.showAlert(resultBox, err.message, 'error'); return; }
            var body = { provider: id, model: formData.model };
            if (formData.apiKey) body.api_key = formData.apiKey;
            if (formData.accountId) body.account_id = formData.accountId;
            ui.showAlert(resultBox, 'Проверяем провайдера…', 'info');
            try {
              var data = await api.post('/ai/test', body);
              if (!alive) return;
              showTestResult(resultBox, data);
            } catch (err) {
              if (alive) ui.showAlert(resultBox, err.message || 'Проверка не удалась.', 'error');
            }
          });
        });
      }

      function showTestResult(container, data) {
        data = data && typeof data === 'object' ? data : {};
        ui.clear(container);
        container.hidden = false;
        var ok = data.ok === true;
        container.className = 'alert alert--' + (ok ? 'success' : 'error');
        container.appendChild(icon(ok ? 'check' : 'alert', 18));
        var wrap = el('div', { class: 'test-result' });
        wrap.appendChild(el('strong', { text: ok ? 'Проверка пройдена' : 'Проверка не удалась' }));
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
        container.appendChild(wrap);
      }

      function appendChat(kind, label, text) {
        if (!chatLog.querySelector('.chat-msg')) {
          ui.clear(chatLog);
        }
        var msg = el('div', { class: 'chat-msg chat-msg--' + kind },
          el('span', { class: 'chat-msg__label', text: label }),
          el('p', { class: 'chat-msg__text', text: text })
        );
        chatLog.appendChild(msg);
        chatLog.scrollTop = chatLog.scrollHeight;
      }

      chatForm.addEventListener('submit', function (event) {
        event.preventDefault();
        var message = chatInput.value.trim();
        if (!message) {
          ui.toast('Введите сообщение.', 'warn');
          chatInput.focus();
          return;
        }
        ui.withBusy(chatSend, async function () {
          appendChat('user', 'Вы', message);
          var pending = el('div', { class: 'chat-msg chat-msg--assistant chat-msg--pending' },
            el('span', { class: 'chat-msg__label', text: 'EVA' }),
            el('p', { class: 'chat-msg__text', text: 'Думает…' })
          );
          chatLog.appendChild(pending);
          chatLog.scrollTop = chatLog.scrollHeight;
          try {
            var data = await api.post('/ai/chat', { message: message });
            if (!alive) return;
            if (pending.parentNode) pending.parentNode.removeChild(pending);
            var reply = data && typeof data.reply === 'string' && data.reply.trim() ? data.reply.trim() : 'Панель не вернула текст ответа.';
            var meta = [];
            if (data && data.provider) meta.push(data.provider);
            if (data && data.model) meta.push(data.model);
            if (data && typeof data.latency_ms === 'number' && isFinite(data.latency_ms)) meta.push(Math.round(data.latency_ms) + ' мс');
            var msg = el('div', { class: 'chat-msg chat-msg--assistant' },
              el('span', { class: 'chat-msg__label', text: 'EVA' }),
              el('p', { class: 'chat-msg__text', text: reply }),
              meta.length ? el('p', { class: 'chat-msg__meta', text: meta.join(' · ') }) : null
            );
            chatLog.appendChild(msg);
            chatLog.scrollTop = chatLog.scrollHeight;
            chatInput.value = '';
            updateStatus();
          } catch (err) {
            if (!alive) return;
            if (pending.parentNode) pending.parentNode.removeChild(pending);
            appendChat('error', 'Ошибка', err.message || 'Не удалось получить ответ.');
          }
        });
      });
      chatInput.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          if (chatForm.requestSubmit) chatForm.requestSubmit();
          else chatSend.click();
        }
      });

      function renderChatPlaceholder() {
        ui.clear(chatLog);
        chatLog.appendChild(ui.emptyState('Здесь появятся ответы EVA. Сообщения не сохраняются в браузере.', 'send'));
      }

      async function loadAll(showSkeleton) {
        var seq = ++loadSeq;
        if (showSkeleton) {
          ui.clear(providersBox);
          providersBox.appendChild(ui.loadingRow('Загружаем провайдеров…'));
          ui.clear(editorCard);
          editorCard.appendChild(ui.loadingRow('Загружаем настройки…'));
        }
        var providersData;
        try {
          providersData = await api.get('/ai/providers');
        } catch (err) {
          if (!alive || seq !== loadSeq) return;
          ui.clear(providersBox);
          providersBox.appendChild(ui.notice(err.message || 'Не удалось загрузить провайдеров.', 'error'));
          var retry = ui.button({ label: 'Повторить', icon: 'refresh', variant: 'soft' });
          retry.addEventListener('click', function () { ui.withBusy(retry, function () { return loadAll(true); }).catch(function () {}); });
          providersBox.appendChild(el('div', { class: 'form-actions' }, retry));
          ui.clear(editorCard);
          editorCard.appendChild(ui.emptyState('Редактор недоступен, пока не загрузился список провайдеров.', 'sliders'));
          updateStatus();
          return;
        }
        var settingsData = null;
        settingsUnavailable = false;
        try {
          settingsData = await api.get('/settings');
        } catch (err) {
          settingsUnavailable = true;
        }
        if (!alive || seq !== loadSeq) return;
        providers = ui.asList(providersData, ['providers']).filter(function (p) { return p && typeof p === 'object' && p.id !== undefined && p.id !== null; });
        if (settingsData && settingsData.ai && typeof settingsData.ai === 'object') settingsAi = settingsData.ai;
        if (!providers.length) {
          ui.clear(providersBox);
          providersBox.appendChild(ui.emptyState('Панель не вернула ни одного провайдера.', 'sparkles'));
          ui.clear(editorCard);
          editorCard.appendChild(ui.emptyState('Настройка недоступна.', 'sliders'));
          updateStatus();
          return;
        }
        if (!selectedId || !providers.some(function (p) { return String(p.id) === selectedId; })) {
          var cur = currentProviderId();
          selectedId = providers.some(function (p) { return String(p.id) === cur; }) ? cur : String(providers[0].id);
        }
        renderProviders();
        renderEditor();
        updateStatus();
      }

      var off = NS.on('eva:dashboard', function () {
        if (!alive) return;
        updateStatus();
      });

      renderChatPlaceholder();
      updateStatus();
      loadAll(true);

      return function () {
        alive = false;
        loadSeq++;
        off();
      };
    }
  };
})();
