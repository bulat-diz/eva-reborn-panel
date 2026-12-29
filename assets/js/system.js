/* EVA Control Center — раздел «Система»: сведения, модули, логи, резервные копии, обновления, остановка. */
(function () {
  'use strict';
  var NS = window.EVA = window.EVA || {};
  var ui = NS.ui;
  var api = NS.api;
  var el = ui.el;
  var icon = ui.icon;

  var MODULE_LABELS = {
    core: 'Ядро', eva: 'EVA', ai: 'Нейросеть', voice: 'Голос', memory: 'Память', radio: 'Радио',
    news: 'Новости', podcasts: 'Подкасты', music: 'Музыка', automation: 'Автоматизация', dashboard: 'Панель'
  };
  var MODULE_ORDER = ['core', 'ai', 'voice', 'memory', 'radio', 'news', 'podcasts', 'music', 'automation', 'dashboard'];

  function moduleEnabled(value, fallback) {
    if (typeof value === 'boolean') return value;
    if (value && typeof value === 'object' && typeof value.enabled === 'boolean') return value.enabled;
    return fallback === true;
  }

  function moduleVersionText(value) {
    if (typeof value === 'string' || typeof value === 'number') return String(value);
    if (value && typeof value === 'object') {
      if (value.version !== undefined) return String(value.version);
      if (value.installed && value.installed.version !== undefined) return String(value.installed.version);
      if (value.current && value.current.version !== undefined) return String(value.current.version);
    }
    return '';
  }

  function errorItemText(item) {
    if (typeof item === 'string' || typeof item === 'number') return String(item);
    if (item && typeof item === 'object') {
      var msg = item.message || item.error || item.detail;
      if (msg) return String(msg);
      try { return JSON.stringify(item); } catch (e) { return 'Ошибка'; }
    }
    return 'Ошибка';
  }

  function logsText(data) {
    if (data === null || data === undefined) return '';
    if (typeof data === 'string') return data;
    if (typeof data === 'number') return String(data);
    if (Array.isArray(data)) {
      return data.map(function (line) {
        if (typeof line === 'string' || typeof line === 'number') return String(line);
        if (line && typeof line === 'object') {
          try { return JSON.stringify(line); } catch (e) { return ''; }
        }
        return String(line);
      }).filter(function (line) { return line !== ''; }).join('\n');
    }
    if (typeof data === 'object') {
      var keys = ['lines', 'logs', 'entries', 'text'];
      for (var i = 0; i < keys.length; i++) {
        if (data[keys[i]] !== undefined) return logsText(data[keys[i]]);
      }
      try { return JSON.stringify(data, null, 2); } catch (e) { return ''; }
    }
    return String(data);
  }

  NS.sections.system = {
    title: 'Система',
    icon: 'sliders',
    mount: function (root, mountOptions) {
      var embedded = !!(mountOptions && mountOptions.embedded);
      var alive = true;
      var system = null;
      var modulesMap = null;
      var modulesFailed = false;
      var sysSeq = 0;
      var modSeq = 0;
      var logsSeq = 0;
      var updateSeq = 0;

      // ===== Сведения =====
      var infoBox = el('div');
      var errorsBox = el('div');
      var infoCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('info', 18), el('span', { text: 'Сведения о системе' }))
        ),
        infoBox,
        errorsBox
      );

      // ===== Модули =====
      var modulesBox = el('div', { class: 'module-list' });
      var modulesMsg = el('div', { class: 'alert', hidden: true });
      var modulesCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('grid', 18), el('span', { text: 'Модули' })),
          el('p', { class: 'card__sub', text: 'Включение и перезапуск модулей станции.' })
        ),
        modulesMsg,
        modulesBox,
        el('p', { class: 'field__hint', text: 'Ядро EVA и панель управления отключить нельзя. Остальные модули можно включать и выключать.' })
      );

      // ===== Логи =====
      var logsLines = el('select', { class: 'input select select--sm', attrs: { 'aria-label': 'Количество строк лога' } });
      [100, 200, 500].forEach(function (n) {
        logsLines.appendChild(el('option', { value: String(n), text: n + ' строк' }));
      });
      logsLines.value = '200';
      var logsBox = el('div', { class: 'logs-box' });
      var logsRefreshBtn = ui.button({ label: 'Обновить', icon: 'refresh', variant: 'soft', className: 'btn--sm' });
      var logsCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('list', 18), el('span', { text: 'Логи EVA' })),
          el('div', { class: 'form-inline' }, logsLines, logsRefreshBtn)
        ),
        el('p', { class: 'card__sub', text: 'Последние строки журнала. Панель отдаёт логи без секретов, содержимого памяти и полной истории переписки.' }),
        logsBox
      );

      // ===== Действия =====
      var actionMsg = el('div', { class: 'alert', hidden: true });
      var pairingBox = el('div', { class: 'pairing-box', hidden: true });
      var pairingCodeNode = el('code', { class: 'pairing-code' });
      pairingBox.appendChild(el('p', { class: 'field__label', text: 'Код сопряжения для нового устройства (одноразовый):' }));
      pairingBox.appendChild(pairingCodeNode);
      var aliceBtn = ui.button({ label: 'Вернуть Алису', icon: 'mic', variant: 'soft' });
      var stopBtn = ui.button({ label: 'Остановить EVA', icon: 'power', variant: 'danger' });
      var revokeBtn = ui.button({ label: 'Отозвать доступ', icon: 'shield', variant: 'danger' });
      var pairingBtn = ui.button({ label: 'Новый код сопряжения', icon: 'key', variant: 'soft' });
      var logoutBtn = ui.button({ label: 'Выйти из панели', icon: 'logout', variant: 'ghost' });
      var actionsCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('shield', 18), el('span', { text: 'Действия' }))
        ),
        actionMsg,
        el('div', { class: 'actions-grid' }, aliceBtn, stopBtn, revokeBtn, pairingBtn, logoutBtn),
        pairingBox,
        el('p', { class: 'field__hint', text: 'Остановка EVA не выключает станцию: Алиса и ytm-alice продолжат работать. Панель после остановки недоступна; запуск — перезагрузкой станции или командой S98zeva start.' })
      );

      // ===== Резервная копия =====
      var backupMsg = el('div', { class: 'alert', hidden: true });
      var downloadBackupBtn = ui.button({ label: 'Скачать настройки', icon: 'download', variant: 'soft' });
      var restoreInput = el('input', { type: 'file', accept: 'application/json,.json', hidden: true, attrs: { 'aria-hidden': 'true', tabindex: '-1' } });
      var restoreBtn = ui.button({ label: 'Восстановить из файла', icon: 'upload', variant: 'soft' });
      var backupCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('save', 18), el('span', { text: 'Резервная копия' }))
        ),
        el('p', { class: 'card__sub', text: 'Копия содержит настройки и данные панели без секретов (паролей и API-ключей). Восстановление заменит текущие настройки.' }),
        backupMsg,
        el('div', { class: 'form-actions' }, downloadBackupBtn, restoreBtn, restoreInput)
      );

      // ===== Обновления =====
      var updateMsg = el('div', { class: 'alert', hidden: true });
      var updateResult = el('div', { class: 'update-result' });
      var updateBtn = ui.button({ label: 'Проверить обновления', icon: 'refresh', variant: 'soft' });
      var updateCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('download', 18), el('span', { text: 'Обновления' }))
        ),
        el('p', { class: 'card__sub', text: 'Проверка идёт по публичному манифесту, настроенному на станции. Автоустановка не выполняется.' }),
        updateMsg,
        el('div', { class: 'form-actions' }, updateBtn),
        updateResult
      );

      // ===== Шапка =====
      var refreshBtn = ui.button({ label: 'Обновить', icon: 'refresh', variant: 'soft' });
      if (embedded) {
        root.appendChild(el('div', { class: 'tab-actions' }, refreshBtn));
      } else {
        root.appendChild(el('div', { class: 'view-head' },
          el('div', null,
            el('h1', { class: 'view-title', text: 'Система' }),
            el('p', { class: 'view-sub', text: 'Версия, модули, журналы и обслуживание панели.' })
          ),
          el('div', { class: 'view-actions' }, refreshBtn)
        ));
      }
      root.appendChild(el('div', { class: 'system-layout' },
        el('div', { class: 'system-main' }, infoCard, modulesCard, logsCard),
        el('div', { class: 'system-side' }, actionsCard, backupCard, updateCard)
      ));

      // ================= Сведения =================
      function renderSystem() {
        ui.clear(infoBox);
        ui.clear(errorsBox);
        if (!system) return;
        var dash = NS.store && NS.store.dashboard && typeof NS.store.dashboard === 'object' ? NS.store.dashboard : null;
        var auth = api.getAuth();
        var version = system.version !== undefined && system.version !== null ? String(system.version) : (dash && dash.version ? String(dash.version) : '—');
        var device = system.device_name ? String(system.device_name) : (dash && dash.device_name ? String(dash.device_name) : (auth.deviceName || '—'));
        var uptime = system.uptime_seconds !== undefined ? system.uptime_seconds : system.uptime;
        var uptimeText;
        if (typeof uptime === 'number' && isFinite(uptime)) uptimeText = ui.formatUptime(uptime);
        else if (typeof uptime === 'string' && uptime.trim()) uptimeText = uptime.trim();
        else uptimeText = '—';

        var rows = el('div', { class: 'kv-list' });
        function row(label, value) {
          rows.appendChild(el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: label }), el('span', { class: 'kv__v', text: value })));
        }
        row('Версия EVA', version);
        row('Устройство', device);
        row('Аптайм', uptimeText);
        if (typeof system.hostname === 'string' && system.hostname) row('Хост', system.hostname);
        if (typeof system.kernel === 'string' && system.kernel) row('Ядро', system.kernel);
        infoBox.appendChild(rows);

        var moduleInfo = system.module_versions && typeof system.module_versions === 'object'
          ? system.module_versions
          : (system.modules && typeof system.modules === 'object' ? system.modules : null);
        if (moduleInfo) {
          var versionRows = el('div', { class: 'kv-list' });
          var count = 0;
          Object.keys(moduleInfo).forEach(function (id) {
            var text = moduleVersionText(moduleInfo[id]);
            if (!text) return;
            count++;
            versionRows.appendChild(el('div', { class: 'kv' },
              el('span', { class: 'kv__k', text: MODULE_LABELS[id] || id }),
              el('span', { class: 'kv__v', text: text })
            ));
          });
          if (count) {
            infoBox.appendChild(el('details', { class: 'schedule__details' },
              el('summary', null, icon('chevron-down', 16), el('span', { text: 'Версии модулей' })),
              el('div', { class: 'schedule__details-body' }, versionRows)
            ));
          }
        }

        var errs = system.last_errors !== undefined ? system.last_errors : (system.errors !== undefined ? system.errors : null);
        if (Array.isArray(errs) && errs.length) {
          var list = el('ul', { class: 'source-errors__list' }, errs.map(function (e) { return el('li', { text: errorItemText(e) }); }));
          errorsBox.appendChild(el('div', { class: 'alert alert--warn source-errors' },
            icon('alert', 18),
            el('div', null, el('strong', { text: 'Последние ошибки' }), list)
          ));
        } else if (typeof errs === 'string' && errs.trim()) {
          errorsBox.appendChild(ui.notice(errs.trim(), 'warn'));
        } else if (errs && !Array.isArray(errs) && typeof errs === 'object' && Object.keys(errs).length) {
          errorsBox.appendChild(ui.notice('Есть данные об ошибках: ' + JSON.stringify(errs), 'warn'));
        } else {
          errorsBox.appendChild(el('p', { class: 'muted small', text: 'Ошибок не зарегистрировано.' }));
        }
      }

      async function loadSystem(showSkeleton) {
        var seq = ++sysSeq;
        if (showSkeleton) {
          ui.clear(infoBox);
          infoBox.appendChild(ui.loadingRow('Загружаем сведения…'));
          ui.clear(errorsBox);
        }
        try {
          var data = await api.get('/system');
          if (!alive || seq !== sysSeq) return;
          system = data && typeof data === 'object' ? data : {};
          renderSystem();
        } catch (err) {
          if (!alive || seq !== sysSeq) return;
          system = null;
          ui.clear(infoBox);
          infoBox.appendChild(ui.notice(err.message || 'Не удалось загрузить сведения о системе.', 'error'));
          var retry = ui.button({ label: 'Повторить', icon: 'refresh', variant: 'soft' });
          retry.addEventListener('click', function () { ui.withBusy(retry, function () { return loadSystem(true); }).catch(function () {}); });
          infoBox.appendChild(el('div', { class: 'form-actions' }, retry));
          ui.clear(errorsBox);
        }
      }

      // ================= Модули =================
      function renderModules() {
        ui.clear(modulesBox);
        ui.clear(modulesMsg);
        var dash = NS.store && NS.store.dashboard && typeof NS.store.dashboard === 'object' ? NS.store.dashboard : null;
        var dashModules = dash && dash.modules && typeof dash.modules === 'object' ? dash.modules : {};
        var known = modulesMap && typeof modulesMap === 'object' ? modulesMap : null;
        var ids = MODULE_ORDER.filter(function (id) {
          return (known && Object.prototype.hasOwnProperty.call(known, id)) || Object.prototype.hasOwnProperty.call(dashModules, id);
        });
        if (known) Object.keys(known).forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); });
        Object.keys(dashModules).forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); });

        if (modulesFailed) {
          modulesMsg.hidden = false;
          modulesMsg.className = 'alert alert--error';
          ui.clear(modulesMsg);
          modulesMsg.appendChild(icon('alert', 18));
          modulesMsg.appendChild(el('span', { text: 'Список модулей с панели не загрузился. Показаны только состояния из дашборда; переключатели недоступны.' }));
          var retry = ui.button({ label: 'Повторить', icon: 'refresh', variant: 'soft', className: 'btn--sm' });
          retry.addEventListener('click', function () { ui.withBusy(retry, function () { return loadModules(true); }).catch(function () {}); });
          modulesMsg.appendChild(el('div', { class: 'form-actions' }, retry));
        } else if (modulesMsg.hidden === false) {
          modulesMsg.hidden = true;
        }

        if (!ids.length) {
          modulesBox.appendChild(ui.emptyState('Панель не вернула список модулей.', 'grid'));
          return;
        }

        ids.forEach(function (id) {
          var label = MODULE_LABELS[id] || id;
          var raw = known && Object.prototype.hasOwnProperty.call(known, id) ? known[id] : undefined;
          var enabled = moduleEnabled(raw, dashModules[id] === true);
          var version = system
            ? moduleVersionText(system.module_versions && system.module_versions[id] !== undefined
              ? system.module_versions[id]
              : (system.modules && system.modules[id] !== undefined ? system.modules[id] : undefined))
            : '';

          var info = el('div', { class: 'module-row__info' },
            el('div', { class: 'module-row__name' },
              el('span', { class: 'status-dot ' + (enabled ? 'status-dot--on' : 'status-dot--off') }),
              el('strong', { text: label }),
              el('code', { class: 'code code--sm', text: id })
            ),
            version ? el('span', { class: 'module-row__version', text: 'Версия: ' + version }) : null
          );
          var controls = el('div', { class: 'module-row__controls' });

          var locked = id === 'core' || (id === 'dashboard' && enabled);
          var lockReason = id === 'core' ? 'Ядро EVA отключить нельзя' : (id === 'dashboard' ? 'Панель управления нельзя отключить' : '');
          if (known) {
            var sw = ui.switchControl({
              label: enabled ? 'Включён' : 'Выключен',
              checked: enabled,
              disabled: locked,
              title: locked ? lockReason : 'Включить или отключить модуль'
            });
            sw.input.disabled = locked;
            sw.input.setAttribute('aria-label', 'Модуль «' + label + '»' + (locked ? ': ' + lockReason : ''));
            sw.input.addEventListener('change', function () {
              var desired = sw.input.checked;
              sw.input.disabled = true;
              api.put('/modules/' + encodeURIComponent(id), { enabled: desired }).then(function () {
                if (!alive) return;
                modulesMap[id] = desired;
                ui.toast('Модуль «' + label + '» ' + (desired ? 'включён' : 'выключен') + '.', 'success');
                if (NS.app && typeof NS.app.retryNow === 'function') NS.app.retryNow();
                renderModules();
              }).catch(function (err) {
                if (!alive) return;
                sw.input.checked = !desired;
                sw.input.disabled = false;
                ui.showAlert(modulesMsg, err.message || 'Не удалось изменить состояние модуля.', 'error');
              });
            });
            controls.appendChild(sw.root);
          } else {
            controls.appendChild(el('span', { class: 'badge ' + (enabled ? 'badge--ok' : 'badge--neutral'), text: enabled ? 'Включён' : 'Выключен' }));
          }

          if (id !== 'core') {
            var restartBtn = ui.button({ label: 'Перезапустить', icon: 'restart', variant: 'ghost', className: 'btn--sm' });
            restartBtn.addEventListener('click', function () {
              ui.withBusy(restartBtn, async function () {
                var ok = await ui.confirmDialog({
                  title: 'Перезапустить модуль?',
                  message: 'Модуль «' + label + '» будет перезапущен и ненадолго станет недоступен.',
                  confirmText: 'Перезапустить',
                  danger: true
                });
                if (!ok) return;
                try {
                  await api.post('/system/modules/' + encodeURIComponent(id) + '/restart', {});
                  if (!alive) return;
                  ui.toast('Модуль «' + label + '» перезапущен.', 'success');
                  if (NS.app && typeof NS.app.retryNow === 'function') NS.app.retryNow();
                } catch (err) {
                  if (alive) ui.showAlert(modulesMsg, err.message || 'Не удалось перезапустить модуль.', 'error');
                }
              });
            });
            controls.appendChild(restartBtn);
          }

          modulesBox.appendChild(el('div', { class: 'module-row' }, info, controls));
        });
      }

      async function loadModules(showSkeleton) {
        var seq = ++modSeq;
        if (showSkeleton) {
          ui.clear(modulesBox);
          modulesBox.appendChild(ui.loadingRow('Загружаем модули…'));
        }
        try {
          var data = await api.get('/modules');
          if (!alive || seq !== modSeq) return;
          if (!data || typeof data !== 'object' || !data.modules || typeof data.modules !== 'object') {
            throw new Error('Панель не вернула список модулей.');
          }
          modulesMap = data.modules;
          modulesFailed = false;
          renderModules();
        } catch (err) {
          if (!alive || seq !== modSeq) return;
          modulesMap = null;
          modulesFailed = true;
          renderModules();
        }
      }

      // ================= Логи =================
      async function loadLogs(showSkeleton) {
        var seq = ++logsSeq;
        if (showSkeleton) {
          ui.clear(logsBox);
          logsBox.appendChild(ui.loadingRow('Загружаем логи…'));
        }
        try {
          var lines = Number(logsLines.value) || 200;
          var data = await api.get('/system/logs?lines=' + encodeURIComponent(String(lines)));
          if (!alive || seq !== logsSeq) return;
          var text = logsText(data);
          ui.clear(logsBox);
          logsBox.appendChild(el('pre', { class: 'logs', text: text || 'Логи пусты.' }));
        } catch (err) {
          if (!alive || seq !== logsSeq) return;
          ui.clear(logsBox);
          logsBox.appendChild(ui.notice(err.message || 'Не удалось загрузить логи.', 'error'));
          var retry = ui.button({ label: 'Повторить', icon: 'refresh', variant: 'soft' });
          retry.addEventListener('click', function () { ui.withBusy(retry, function () { return loadLogs(true); }).catch(function () {}); });
          logsBox.appendChild(el('div', { class: 'form-actions' }, retry));
        }
      }
      logsLines.addEventListener('change', function () { loadLogs(true); });
      logsRefreshBtn.addEventListener('click', function () {
        ui.withBusy(logsRefreshBtn, function () { return loadLogs(false); }).catch(function () {});
      });

      // ================= Действия =================
      aliceBtn.addEventListener('click', function () {
        ui.withBusy(aliceBtn, async function () {
          var ok = await ui.confirmDialog({
            title: 'Вернуть Алису?',
            message: 'Режим ассистента переключится на Алису: голосовые команды снова будет обрабатывать штатный ассистент станции.',
            confirmText: 'Переключить'
          });
          if (!ok) return;
          try {
            await api.put('/system/assistant-mode', { mode: 'alice' });
            if (!alive) return;
            ui.showAlert(actionMsg, 'Режим переключён на Алису.', 'success');
            if (NS.app && typeof NS.app.retryNow === 'function') NS.app.retryNow();
          } catch (err) {
            if (alive) ui.showAlert(actionMsg, err.message || 'Не удалось переключить режим.', 'error');
          }
        });
      });

      stopBtn.addEventListener('click', function () {
        ui.withBusy(stopBtn, async function () {
          var ok = await ui.confirmDialog({
            title: 'Остановить EVA?',
            message: 'EVA будет безопасно остановлена. Панель управления станет недоступна. Алиса и ytm-alice продолжат работать. Запустить EVA снова можно перезагрузкой станции или командой S98zeva start на ней.',
            confirmText: 'Остановить',
            danger: true
          });
          if (!ok) return;
          try {
            await api.post('/system/stop', {});
            if (!alive) return;
            ui.showAlert(actionMsg, 'EVA остановлена. Панель недоступна; Алиса и ytm-alice продолжат работать. Запустите EVA перезагрузкой станции или командой S98zeva start.', 'success');
            if (NS.app && typeof NS.app.onEvaStopped === 'function') NS.app.onEvaStopped();
          } catch (err) {
            if (!alive) return;
            ui.showAlert(actionMsg, (err && err.message) || 'Не удалось подтвердить остановку EVA.', 'error');
            if (err && err.code === 'network') {
              // Ответ мог не дойти, если панель уже остановилась — дашборд покажет реальное состояние.
              if (NS.app && typeof NS.app.retryNow === 'function') NS.app.retryNow();
            }
          }
        });
      });

      revokeBtn.addEventListener('click', function () {
        ui.withBusy(revokeBtn, async function () {
          var ok = await ui.confirmDialog({
            title: 'Отозвать доступ?',
            message: 'Все остальные сессии на других устройствах будут завершены. Текущая сессия останется активной.',
            confirmText: 'Отозвать',
            danger: true
          });
          if (!ok) return;
          try {
            await api.revoke();
            if (!alive) return;
            ui.showAlert(actionMsg, 'Доступ отозван: остальные сессии завершены.', 'success');
          } catch (err) {
            if (alive) ui.showAlert(actionMsg, err.message || 'Не удалось отозвать доступ.', 'error');
          }
        });
      });

      pairingBtn.addEventListener('click', function () {
        ui.withBusy(pairingBtn, async function () {
          ui.showAlert(actionMsg, '', 'info');
          try {
            var data = await api.pairingCode();
            if (!alive) return;
            var code = data && data.pairing_code !== undefined && data.pairing_code !== null ? String(data.pairing_code) : '';
            if (!code) {
              ui.showAlert(actionMsg, 'Панель не вернула код сопряжения.', 'warn');
              pairingBox.hidden = true;
              return;
            }
            pairingCodeNode.textContent = code;
            pairingBox.hidden = false;
            ui.showAlert(actionMsg, 'Новый код сопряжения создан. Покажите его на устройстве, которое подключаете.', 'success');
          } catch (err) {
            if (alive) {
              ui.showAlert(actionMsg, err.message || 'Не удалось создать код сопряжения.', 'error');
              pairingBox.hidden = true;
            }
          }
        });
      });

      logoutBtn.addEventListener('click', function () {
        ui.withBusy(logoutBtn, async function () {
          try {
            if (NS.app && typeof NS.app.logout === 'function') await NS.app.logout();
          } catch (err) {
            if (alive) ui.showAlert(actionMsg, err.message || 'Не удалось выйти из панели.', 'error');
          }
        });
      });

      // ================= Резервная копия =================
      downloadBackupBtn.addEventListener('click', function () {
        ui.withBusy(downloadBackupBtn, async function () {
          ui.showAlert(backupMsg, '', 'info');
          try {
            var data = await api.get('/system/backup');
            if (!alive) return;
            ui.downloadJson(data, 'eva-settings-backup-' + ui.fileStamp() + '.json');
            ui.showAlert(backupMsg, 'Резервная копия настроек скачана. Пароли и API-ключи в неё не входят.', 'success');
          } catch (err) {
            if (alive) ui.showAlert(backupMsg, err.message || 'Не удалось скачать резервную копию.', 'error');
          }
        });
      });

      restoreBtn.addEventListener('click', function () {
        restoreInput.value = '';
        restoreInput.click();
      });

      restoreInput.addEventListener('change', async function () {
        var file = restoreInput.files && restoreInput.files[0];
        if (!file) return;
        ui.withBusy(restoreBtn, async function () {
          var parsed;
          try {
            var text = await file.text();
            parsed = JSON.parse(text);
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
              throw new Error('Файл должен содержать JSON-объект настроек.');
            }
          } catch (err) {
            if (alive) ui.showAlert(backupMsg, 'Не удалось прочитать файл: ' + (err.message || 'некорректный JSON'), 'error');
            restoreInput.value = '';
            return;
          }
          var ok = await ui.confirmDialog({
            title: 'Восстановить настройки?',
            message: 'Текущие настройки будут заменены содержимым файла «' + file.name + '». Пароли и API-ключи из файла не восстанавливаются.',
            confirmText: 'Восстановить',
            danger: true
          });
          if (!ok) {
            restoreInput.value = '';
            return;
          }
          try {
            await api.post('/system/restore', parsed);
            if (!alive) return;
            ui.showAlert(backupMsg, 'Настройки восстановлены из файла.', 'success');
            ui.toast('Настройки восстановлены.', 'success');
            await Promise.all([loadSystem(false), loadModules(false)]);
            if (NS.app && typeof NS.app.retryNow === 'function') NS.app.retryNow();
          } catch (err) {
            if (alive) ui.showAlert(backupMsg, err.message || 'Не удалось восстановить настройки.', 'error');
          } finally {
            restoreInput.value = '';
          }
        });
      });

      // ================= Обновления =================
      function renderUpdate(data) {
        ui.clear(updateResult);
        data = data && typeof data === 'object' ? data : {};
        if (typeof data.error === 'string' && data.error.trim()) {
          updateResult.appendChild(ui.notice(data.error.trim(), 'error'));
          return;
        }
        if (data.configured === false) {
          updateResult.appendChild(ui.notice('Проверка обновлений не настроена на станции. Укажите публичный манифест в конфигурации EVA, чтобы включить её.', 'info'));
          return;
        }
        if (data.available === true) {
          var version = data.latest_version !== undefined ? data.latest_version
            : data.available_version !== undefined ? data.available_version
              : data.new_version !== undefined ? data.new_version
                : data.latest !== undefined ? data.latest
                  : data.version !== undefined ? data.version : '';
          updateResult.appendChild(el('div', { class: 'update-result__head' },
            el('span', { class: 'badge badge--ok', text: 'Доступно обновление' })
          ));
          if (version !== '') updateResult.appendChild(el('p', { class: 'update-result__version', text: 'Версия: ' + String(version) }));
          var notes = data.notes || data.changelog || data.description;
          if (typeof notes === 'string' && notes.trim()) {
            updateResult.appendChild(el('pre', { class: 'profile-pre', text: notes.trim() }));
          } else if (Array.isArray(notes)) {
            updateResult.appendChild(el('ul', { class: 'source-errors__list' }, notes.map(function (n) { return el('li', { text: typeof n === 'string' ? n : errorItemText(n) }); })));
          }
          var safeUrl = ui.safeExternalUrl(data.url || data.download_url || data.release_url);
          if (safeUrl) {
            updateResult.appendChild(el('div', { class: 'form-actions' }, ui.externalLink(safeUrl, 'Страница обновления', 'btn btn--ghost')));
          }
          updateResult.appendChild(el('p', { class: 'field__hint', text: 'Автоустановка не выполняется: обновление нужно установить на станции вручную.' }));
        } else {
          updateResult.appendChild(ui.notice('Обновлений нет: установлена актуальная версия.', 'success'));
          var currentVersion = data.current_version !== undefined ? data.current_version : data.current;
          if (currentVersion !== undefined) {
            updateResult.appendChild(el('p', { class: 'field__hint', text: 'Текущая версия: ' + String(currentVersion) }));
          }
        }
      }

      updateBtn.addEventListener('click', function () {
        ui.withBusy(updateBtn, async function () {
          var seq = ++updateSeq;
          ui.showAlert(updateMsg, 'Проверяем обновления…', 'info');
          ui.clear(updateResult);
          try {
            var data = await api.get('/system/update');
            if (!alive || seq !== updateSeq) return;
            ui.showAlert(updateMsg, '', 'info');
            renderUpdate(data);
          } catch (err) {
            if (!alive || seq !== updateSeq) return;
            ui.showAlert(updateMsg, err.message || 'Не удалось проверить обновления.', 'error');
          }
        });
      });

      // ================= Шапка =================
      refreshBtn.addEventListener('click', function () {
        ui.withBusy(refreshBtn, function () {
          return Promise.all([loadSystem(true), loadModules(true), loadLogs(true)]);
        }).catch(function () {});
      });

      loadSystem(true);
      loadModules(true);
      loadLogs(true);

      return function () {
        alive = false;
        sysSeq++;
        modSeq++;
        logsSeq++;
        updateSeq++;
      };
    }
  };
})();
