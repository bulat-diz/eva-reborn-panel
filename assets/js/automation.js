/* EVA Control Center — раздел «Автоматизация»: расписания, тихие часы и праздничный режим. */
(function () {
  'use strict';
  var NS = window.EVA = window.EVA || {};
  var ui = NS.ui;
  var api = NS.api;
  var el = ui.el;
  var icon = ui.icon;

  // Дни недели: 0 = воскресенье, 1 = понедельник, ... 6 = суббота (как в контракте API).
  var DAYS = [
    { value: 1, label: 'Пн', full: 'Понедельник' },
    { value: 2, label: 'Вт', full: 'Вторник' },
    { value: 3, label: 'Ср', full: 'Среда' },
    { value: 4, label: 'Чт', full: 'Четверг' },
    { value: 5, label: 'Пт', full: 'Пятница' },
    { value: 6, label: 'Сб', full: 'Суббота' },
    { value: 0, label: 'Вс', full: 'Воскресенье' }
  ];
  var DAY_ALIASES = {
    sun: 0, sunday: 0, 'вс': 0, mon: 1, monday: 1, 'пн': 1, tue: 2, tues: 2, tuesday: 2, 'вт': 2,
    wed: 3, wednesday: 3, 'ср': 3, thu: 4, thur: 4, thurs: 4, thursday: 4, 'чт': 4, fri: 5, friday: 5, 'пт': 5,
    sat: 6, saturday: 6, 'сб': 6
  };
  var ACTIONS = [
    ['morning', 'Утренний сценарий'],
    ['evening', 'Вечерний сценарий'],
    ['news', 'Новости'],
    ['radio', 'Радио'],
    ['podcast', 'Подкаст'],
    ['music', 'Музыка'],
    ['volume', 'Громкость'],
    ['night_mode', 'Ночной режим'],
    ['voice_mode', 'Режим голоса']
  ];
  var ACTION_LABELS = {};
  ACTIONS.forEach(function (pair) { ACTION_LABELS[pair[0]] = pair[1]; });
  var PAYLOAD_HINTS = {
    morning: 'Дополнительные параметры обычно не нужны: {}.',
    evening: 'Дополнительные параметры обычно не нужны: {}.',
    news: 'Например: {"category": "tech"} или {}.',
    radio: 'Например: {"query": "Radio Record"}, {"station_id": "..."} или {"url": "http://..."}.',
    podcast: 'Например: {"subscription_id": "..."}. Выпуск можно не указывать.',
    music: 'Например: {"query": "название трека"}.',
    volume: 'Например: {"volume": 0.35}. Значение от 0 до 1.',
    night_mode: 'Например: {"enabled": true} или {}.',
    voice_mode: 'Например: {"mode": "eva"} или {"mode": "alice"}.'
  };
  var PAYLOAD_TEMPLATES = {
    morning: {},
    evening: {},
    news: {},
    radio: {},
    podcast: {},
    music: {},
    volume: { volume: 0.35 },
    night_mode: { enabled: true },
    voice_mode: { mode: 'eva' }
  };

  function field(labelText, control, hint) {
    return el('label', { class: 'field' },
      el('span', { class: 'field__label', text: labelText }),
      control,
      hint ? el('span', { class: 'field__hint', text: hint }) : null
    );
  }

  function normalizeDays(days) {
    var out = [];
    if (!Array.isArray(days)) return out;
    days.forEach(function (raw) {
      var n = null;
      if (typeof raw === 'number' && raw >= 0 && raw <= 6 && Math.floor(raw) === raw) n = raw;
      else if (typeof raw === 'string') {
        var key = raw.trim().toLowerCase();
        if (/^[0-6]$/.test(key)) n = Number(key);
        else if (Object.prototype.hasOwnProperty.call(DAY_ALIASES, key)) n = DAY_ALIASES[key];
      }
      if (n !== null && out.indexOf(n) < 0) out.push(n);
    });
    return out;
  }

  function daysText(days) {
    var list = normalizeDays(days).sort(function (a, b) { return a - b; });
    var labels = [];
    DAYS.forEach(function (d) { if (list.indexOf(d.value) >= 0) labels.push(d.label); });
    return labels;
  }

  function actionLabel(action) {
    return ACTION_LABELS[action] || (action ? String(action) : 'Действие');
  }

  function templateText(action) {
    var tpl = Object.prototype.hasOwnProperty.call(PAYLOAD_TEMPLATES, action) ? PAYLOAD_TEMPLATES[action] : {};
    return JSON.stringify(tpl, null, 2);
  }

  NS.sections.automation = {
    title: 'Автоматизация',
    icon: 'clock',
    mount: function (root, mountOptions) {
      var embedded = !!(mountOptions && mountOptions.embedded);
      var alive = true;
      var schedules = [];
      var settings = null;
      var schedSeq = 0;
      var setSeq = 0;
      var editing = null;

      var moduleAlert = el('div', { class: 'alert', hidden: true });
      var editorBox = el('section', { class: 'card schedule-editor', hidden: true });
      var schedulesBox = el('div', { class: 'schedule-list' });
      var schedCount = el('span', { class: 'badge badge--neutral', text: '0' });

      var newBtn = ui.button({ label: 'Новое расписание', icon: 'plus', variant: 'primary' });
      var refreshBtn = ui.button({ label: 'Обновить', icon: 'refresh', variant: 'soft' });

      // ===== Тихие часы =====
      var quietBody = el('div');
      var quietCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('moon', 18), el('span', { text: 'Тихие часы' }))
        ),
        el('p', { class: 'card__sub', text: 'Настройка станции: тихие часы и праздничный режим.' }),
        quietBody
      );
      var infoCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('info', 18), el('span', { text: 'Подсказка' }))
        ),
        el('div', { class: 'kv-list' },
          el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Часовой пояс' }), el('span', { class: 'kv__v', text: 'Asia/Yekaterinburg' })),
          el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Новые расписания' }), el('span', { class: 'kv__v', text: 'выключены по умолчанию' }))
        ),
        el('p', { class: 'card__sub', text: 'Параметры действия payload — JSON-объект. В «выполнить сейчас» расписание запускается немедленно; это может изменить громкость, воспроизведение или режим.' })
      );

      var schedulesCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('list', 18), el('span', { text: 'Расписания' })),
          schedCount
        ),
        schedulesBox
      );

      // ===== Шапка =====
      if (embedded) {
        root.appendChild(el('div', { class: 'tab-actions' }, newBtn, refreshBtn));
      } else {
        root.appendChild(el('div', { class: 'view-head' },
          el('div', null,
            el('h1', { class: 'view-title', text: 'Автоматизация' }),
            el('p', { class: 'view-sub', text: 'Расписания действий EVA и тихие часы станции.' })
          ),
          el('div', { class: 'view-actions' }, newBtn, refreshBtn)
        ));
      }
      root.appendChild(moduleAlert);
      root.appendChild(editorBox);
      root.appendChild(el('div', { class: 'automation-layout' },
        el('div', { class: 'automation-main' }, schedulesCard),
        el('div', { class: 'automation-side' }, quietCard, infoCard)
      ));

      newBtn.addEventListener('click', function () { openEditor('create', null); });
      refreshBtn.addEventListener('click', function () {
        ui.withBusy(refreshBtn, function () {
          return Promise.all([loadSchedules(true), loadSettings(true)]);
        }).catch(function () {});
      });

      function closeEditor() {
        editing = null;
        ui.clear(editorBox);
        editorBox.hidden = true;
      }

      function openEditor(mode, source) {
        editing = { mode: mode, id: mode === 'edit' && source ? String(source.id) : null, source: source || null };
        renderEditor();
        if (editorBox.scrollIntoView) {
          try { editorBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { editorBox.scrollIntoView(); }
        }
        var firstInput = editorBox.querySelector('input, textarea, select');
        if (firstInput) firstInput.focus();
      }

      function renderEditor() {
        if (!editing) return;
        var source = editing.source || {};
        var isEdit = editing.mode === 'edit';
        var action = source.action && ACTION_LABELS[source.action] ? source.action : 'morning';
        var selectedDays = normalizeDays(source.days);

        ui.clear(editorBox);
        editorBox.hidden = false;

        var nameInput = el('input', {
          class: 'input', type: 'text', autocomplete: 'off', placeholder: 'Например, «Утренняя сводка»',
          value: source.name ? String(source.name) : ''
        });
        var timeInput = el('input', {
          class: 'input', type: 'time', value: source.time ? String(source.time) : '08:00'
        });
        var actionSelect = el('select', { class: 'input select' });
        ACTIONS.forEach(function (pair) { actionSelect.appendChild(el('option', { value: pair[0], text: pair[1] })); });
        actionSelect.value = action;

        var dayChecks = [];
        var daysBox = el('div', { class: 'day-row day-row--edit' });
        DAYS.forEach(function (day) {
          var cb = el('input', { type: 'checkbox', value: String(day.value), checked: selectedDays.indexOf(day.value) >= 0 });
          dayChecks.push(cb);
          daysBox.appendChild(el('label', { class: 'check', title: day.full }, cb, el('span', { text: day.label })));
        });
        function setDays(values) {
          dayChecks.forEach(function (cb) { cb.checked = values.indexOf(Number(cb.value)) >= 0; });
        }
        function preset(values) { setDays(values); }
        function selectedDayValues() {
          return dayChecks.filter(function (cb) { return cb.checked; }).map(function (cb) { return Number(cb.value); }).sort(function (a, b) { return a - b; });
        }

        var presets = el('div', { class: 'btn-row' },
          presetBtn('Будни', [1, 2, 3, 4, 5]),
          presetBtn('Выходные', [6, 0]),
          presetBtn('Каждый день', [0, 1, 2, 3, 4, 5, 6]),
          presetBtn('Сбросить', [])
        );

        var actionHint = el('p', { class: 'field__hint', text: PAYLOAD_HINTS[action] || 'payload — JSON-объект с параметрами действия.' });
        var payloadInput = el('textarea', {
          class: 'input textarea code-input', rows: '4', spellcheck: false,
          value: source.payload && typeof source.payload === 'object' ? JSON.stringify(source.payload, null, 2) : (typeof source.payload === 'string' ? source.payload : '{}')
        });
        var payloadTouched = false;
        payloadInput.addEventListener('input', function () { payloadTouched = true; });
        actionSelect.addEventListener('change', function () {
          var next = actionSelect.value;
          actionHint.textContent = PAYLOAD_HINTS[next] || 'payload — JSON-объект с параметрами действия.';
          if (!payloadTouched) {
            payloadInput.value = templateText(next);
          }
        });

        var enabledSwitch = ui.switchControl({ label: 'Расписание включено', checked: isEdit ? source.enabled === true : false });
        var msg = el('div', { class: 'alert', hidden: true });
        var saveBtn = ui.button({ label: isEdit ? 'Сохранить изменения' : 'Создать расписание', icon: isEdit ? 'save' : 'plus', variant: 'primary', type: 'submit' });
        var cancelBtn = ui.button({ label: 'Отмена', variant: 'ghost' });
        cancelBtn.addEventListener('click', closeEditor);

        var form = el('form', { class: 'form-stack', novalidate: true },
          el('div', { class: 'field-row' },
            field('Название', nameInput),
            el('label', { class: 'field' }, el('span', { class: 'field__label', text: 'Время (Asia/Yekaterinburg)' }), timeInput)
          ),
          el('div', { class: 'field' },
            el('span', { class: 'field__label', text: 'Дни недели' }),
            daysBox,
            presets
          ),
          el('div', { class: 'field-row' },
            field('Действие', actionSelect),
            el('label', { class: 'field' }, el('span', { class: 'field__label', text: 'Параметры (payload, JSON)' }), payloadInput, actionHint)
          ),
          enabledSwitch.root,
          msg,
          el('div', { class: 'form-actions' }, saveBtn, cancelBtn)
        );
        editorBox.appendChild(el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('edit', 18), el('span', { text: isEdit ? 'Редактирование расписания' : 'Новое расписание' }))
        ));
        editorBox.appendChild(form);

        function presetBtn(label, values) {
          var btn = ui.button({ label: label, variant: 'ghost', className: 'btn--sm', type: 'button' });
          btn.addEventListener('click', function () { preset(values); });
          return btn;
        }

        form.addEventListener('submit', function (event) {
          event.preventDefault();
          ui.withBusy(saveBtn, async function () {
            var name = nameInput.value.trim();
            var time = timeInput.value;
            if (!name) {
              ui.showAlert(msg, 'Укажите название расписания.', 'error');
              nameInput.focus();
              return;
            }
            if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
              ui.showAlert(msg, 'Укажите время в формате ЧЧ:ММ.', 'error');
              timeInput.focus();
              return;
            }
            var days = selectedDayValues();
            if (!days.length) {
              ui.showAlert(msg, 'Выберите хотя бы один день недели.', 'error');
              return;
            }
            var payload;
            try {
              payload = payloadInput.value.trim() ? JSON.parse(payloadInput.value) : {};
            } catch (err) {
              ui.showAlert(msg, 'payload должен быть корректным JSON. Проверьте синтаксис.', 'error');
              payloadInput.focus();
              return;
            }
            if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
              ui.showAlert(msg, 'payload должен быть JSON-объектом, например {"volume": 0.35}.', 'error');
              payloadInput.focus();
              return;
            }
            var body = {
              name: name,
              time: time,
              days: days,
              action: actionSelect.value,
              payload: payload,
              enabled: enabledSwitch.input.checked
            };
            try {
              if (isEdit && editing && editing.id) {
                await api.put('/automation/schedules/' + encodeURIComponent(editing.id), body);
              } else {
                await api.post('/automation/schedules', body);
              }
              if (!alive) return;
              ui.toast(isEdit ? 'Расписание сохранено.' : 'Расписание создано.', 'success');
              closeEditor();
              await loadSchedules(false);
            } catch (err) {
              if (alive) ui.showAlert(msg, err.message || 'Не удалось сохранить расписание.', 'error');
            }
          });
        });
      }

      function scheduleCard(item) {
        var id = item.id === undefined || item.id === null ? '' : String(item.id);
        var name = item.name ? String(item.name) : 'Без названия';
        var enabled = item.enabled === true;
        var dayLabels = daysText(item.days);
        var badges = el('div', { class: 'badge-row' },
          el('span', { class: 'badge ' + (enabled ? 'badge--ok' : 'badge--neutral'), text: enabled ? 'Включено' : 'Выключено' })
        );
        var daysRow = el('div', { class: 'day-row' });
        if (dayLabels.length) dayLabels.forEach(function (label) { daysRow.appendChild(el('span', { class: 'day-chip', text: label })); });
        else daysRow.appendChild(el('span', { class: 'muted small', text: 'Дни не заданы' }));

        var card = el('article', { class: 'schedule' + (enabled ? ' is-enabled' : '') });
        var meta = el('div', { class: 'schedule__meta' },
          el('span', { class: 'schedule__time', text: item.time ? String(item.time) : '—' }),
          el('span', { class: 'schedule__action' }, icon('bolt', 14), el('span', { text: actionLabel(item.action) }))
        );
        card.appendChild(el('div', { class: 'schedule__main' },
          el('div', { class: 'schedule__title-row' },
            el('h3', { class: 'schedule__name', text: name }),
            badges
          ),
          meta,
          daysRow
        ));
        if (typeof item.last_error === 'string' && item.last_error.trim()) {
          card.appendChild(ui.notice('Последняя ошибка: ' + item.last_error.trim(), 'warn'));
        }

        var payloadKeys = item.payload && typeof item.payload === 'object' ? Object.keys(item.payload).length : 0;
        if (payloadKeys || item.last_run) {
          var payloadText;
          try {
            payloadText = item.payload && typeof item.payload === 'object' ? JSON.stringify(item.payload, null, 2) : String(item.payload === undefined ? '{}' : item.payload);
          } catch (e) {
            payloadText = '{}';
          }
          card.appendChild(el('details', { class: 'schedule__details' },
            el('summary', null, icon('chevron-down', 16), el('span', { text: 'Параметры и история' })),
            el('div', { class: 'schedule__details-body' },
              el('pre', { class: 'profile-pre', text: payloadText }),
              item.last_run ? el('p', { class: 'muted small', text: 'Последний запуск: ' + ui.formatDateTime(item.last_run) }) : null
            )
          ));
        }

        var toggleBtn = ui.button({ label: enabled ? 'Выключить' : 'Включить', icon: enabled ? 'pause' : 'play', variant: enabled ? 'ghost' : 'primary' });
        toggleBtn.addEventListener('click', function () {
          ui.withBusy(toggleBtn, async function () {
            var body = {
              name: item.name,
              time: item.time,
              days: Array.isArray(item.days) ? item.days : [],
              action: item.action,
              payload: item.payload && typeof item.payload === 'object' ? item.payload : {},
              enabled: !enabled
            };
            try {
              await api.put('/automation/schedules/' + encodeURIComponent(id), body);
              if (!alive) return;
              ui.toast(!enabled ? 'Расписание включено.' : 'Расписание выключено.', 'success');
              await loadSchedules(false);
            } catch (err) {
              if (alive) ui.toast(err.message || 'Не удалось изменить расписание.', 'error');
            }
          });
        });
        var runBtn = ui.button({ label: 'Выполнить сейчас', icon: 'bolt', variant: 'soft' });
        runBtn.addEventListener('click', function () {
          ui.withBusy(runBtn, async function () {
            var ok = await ui.confirmDialog({
              title: 'Выполнить расписание сейчас?',
              message: 'Действие «' + actionLabel(item.action) + '» для «' + name + '» будет выполнено немедленно. Это может изменить громкость, воспроизведение или режим.',
              confirmText: 'Выполнить'
            });
            if (!ok) return;
            try {
              var data = await api.post('/automation/schedules/' + encodeURIComponent(id) + '/run', {});
              if (!alive) return;
              var resultMsg = data && typeof data === 'object' && typeof data.message === 'string' && data.message.trim()
                ? data.message.trim() : 'Расписание выполнено.';
              ui.toast(resultMsg, 'success');
              if (NS.app && typeof NS.app.retryNow === 'function') NS.app.retryNow();
              await loadSchedules(false);
            } catch (err) {
              if (alive) ui.toast(err.message || 'Не удалось выполнить расписание.', 'error');
            }
          });
        });
        var editBtn = ui.button({ label: 'Изменить', icon: 'edit', variant: 'ghost' });
        editBtn.addEventListener('click', function () { openEditor('edit', item); });
        var deleteBtn = ui.button({ label: 'Удалить', icon: 'trash', variant: 'danger' });
        deleteBtn.addEventListener('click', function () {
          ui.withBusy(deleteBtn, async function () {
            var ok = await ui.confirmDialog({
              title: 'Удалить расписание?',
              message: 'Расписание «' + name + '» будет удалено.',
              confirmText: 'Удалить',
              danger: true
            });
            if (!ok) return;
            try {
              await api.del('/automation/schedules/' + encodeURIComponent(id));
              if (!alive) return;
              ui.toast('Расписание удалено.', 'success');
              if (editing && editing.id === id) closeEditor();
              await loadSchedules(false);
            } catch (err) {
              if (alive) ui.toast(err.message || 'Не удалось удалить расписание.', 'error');
            }
          });
        });

        card.appendChild(el('div', { class: 'schedule__actions' }, toggleBtn, runBtn, editBtn, deleteBtn));
        return card;
      }

      function renderSchedules() {
        ui.clear(schedulesBox);
        schedCount.textContent = String(schedules.length);
        if (!schedules.length) {
          schedulesBox.appendChild(ui.emptyState('Расписаний пока нет. Создайте первое — по умолчанию оно выключено.', 'clock'));
          return;
        }
        schedules.forEach(function (item) {
          if (item && typeof item === 'object') schedulesBox.appendChild(scheduleCard(item));
        });
      }

      async function loadSchedules(showSkeleton) {
        var seq = ++schedSeq;
        if (showSkeleton) {
          ui.clear(schedulesBox);
          schedulesBox.appendChild(ui.loadingRow('Загружаем расписания…'));
        }
        try {
          var data = await api.get('/automation/schedules');
          if (!alive || seq !== schedSeq) return;
          schedules = ui.asList(data, ['schedules']).filter(function (item) { return item && typeof item === 'object'; });
          renderSchedules();
        } catch (err) {
          if (!alive || seq !== schedSeq) return;
          schedCount.textContent = '—';
          ui.clear(schedulesBox);
          schedulesBox.appendChild(ui.notice(err.message || 'Не удалось загрузить расписания.', 'error'));
          var retry = ui.button({ label: 'Повторить', icon: 'refresh', variant: 'soft' });
          retry.addEventListener('click', function () { ui.withBusy(retry, function () { return loadSchedules(true); }).catch(function () {}); });
          schedulesBox.appendChild(el('div', { class: 'form-actions' }, retry));
        }
      }

      function renderSettings() {
        ui.clear(quietBody);
        if (!settings || typeof settings !== 'object') {
          quietBody.appendChild(ui.notice('Настройки тихих часов недоступны.', 'warn'));
          return;
        }
        var qh = settings.quiet_hours && typeof settings.quiet_hours === 'object' ? settings.quiet_hours : null;
        var holidayPresent = typeof settings.holiday_mode === 'boolean';
        if (!qh && !holidayPresent) {
          quietBody.appendChild(ui.notice('Панель не сообщила настройки тихих часов. Возможно, они не поддерживаются этой версией API.', 'warn'));
          return;
        }
        var rows = el('div', { class: 'form-stack' });
        var refs = { enabled: null, start: null, end: null, cap: null, holiday: null };

        if (qh) {
          if (typeof qh.enabled === 'boolean') {
            refs.enabled = ui.switchControl({ label: 'Включить тихие часы', checked: qh.enabled });
            rows.appendChild(refs.enabled.root);
          }
          var times = el('div', { class: 'field-row' });
          if (typeof qh.start === 'string') {
            refs.start = el('input', { class: 'input', type: 'time', value: qh.start });
            times.appendChild(field('Начало', refs.start));
          }
          if (typeof qh.end === 'string') {
            refs.end = el('input', { class: 'input', type: 'time', value: qh.end });
            times.appendChild(field('Окончание', refs.end));
          }
          if (times.children.length) rows.appendChild(times);
          if (typeof qh.volume_cap === 'number' && isFinite(qh.volume_cap)) {
            var capOut = el('output', { class: 'range__value', text: ui.formatVolume(qh.volume_cap) });
            refs.cap = el('input', { class: 'range', type: 'range', min: '0', max: '1', step: '0.05', value: String(ui.clamp(qh.volume_cap, 0, 1)), attrs: { 'aria-label': 'Предел громкости в тихие часы' } });
            refs.cap.addEventListener('input', function () { capOut.textContent = ui.formatVolume(Number(refs.cap.value)); });
            rows.appendChild(el('label', { class: 'field' },
              el('span', { class: 'field__label' }, el('span', { text: 'Предел громкости' }), capOut),
              refs.cap,
              el('span', { class: 'field__hint', text: 'Громкость в тихие часы не поднимается выше этого значения.' })
            ));
          }
        }
        if (holidayPresent) {
          refs.holiday = ui.switchControl({ label: 'Праздничный режим', checked: settings.holiday_mode });
          rows.appendChild(refs.holiday.root);
        }
        var msg = el('div', { class: 'alert', hidden: true });
        var saveBtn = ui.button({ label: 'Сохранить', icon: 'save', variant: 'primary' });
        saveBtn.addEventListener('click', function () {
          ui.withBusy(saveBtn, async function () {
            var body = {};
            if (qh) {
              var out = {};
              if (refs.enabled) out.enabled = refs.enabled.input.checked;
              if (refs.start && refs.start.value) out.start = refs.start.value;
              if (refs.end && refs.end.value) out.end = refs.end.value;
              if (refs.cap) {
                var cap = Number(refs.cap.value);
                if (!isFinite(cap)) {
                  ui.showAlert(msg, 'Укажите корректный предел громкости.', 'error');
                  return;
                }
                out.volume_cap = cap;
              }
              if (Object.keys(out).length) body.quiet_hours = out;
            }
            if (holidayPresent && refs.holiday) body.holiday_mode = refs.holiday.input.checked;
            if (!Object.keys(body).length) {
              ui.showAlert(msg, 'Нечего сохранять: панель не вернула полей тихих часов.', 'warn');
              return;
            }
            try {
              await api.put('/settings', body);
              if (!alive) return;
              ui.toast('Тихие часы сохранены.', 'success');
              await loadSettings(false);
            } catch (err) {
              if (alive) ui.showAlert(msg, err.message || 'Не удалось сохранить тихие часы.', 'error');
            }
          });
        });
        rows.appendChild(msg);
        rows.appendChild(el('div', { class: 'form-actions' }, saveBtn));
        quietBody.appendChild(rows);
      }

      async function loadSettings(showSkeleton) {
        var seq = ++setSeq;
        if (showSkeleton) {
          ui.clear(quietBody);
          quietBody.appendChild(ui.loadingRow('Загружаем настройки…'));
        }
        try {
          var data = await api.get('/settings');
          if (!alive || seq !== setSeq) return;
          settings = data && typeof data === 'object' ? data : null;
          renderSettings();
        } catch (err) {
          if (!alive || seq !== setSeq) return;
          settings = null;
          ui.clear(quietBody);
          quietBody.appendChild(ui.notice(err.message || 'Не удалось загрузить тихие часы.', 'error'));
          var retry = ui.button({ label: 'Повторить', icon: 'refresh', variant: 'soft' });
          retry.addEventListener('click', function () { ui.withBusy(retry, function () { return loadSettings(true); }).catch(function () {}); });
          quietBody.appendChild(el('div', { class: 'form-actions' }, retry));
        }
      }

      function updateModuleAlert() {
        var dash = NS.store && NS.store.dashboard;
        var modules = dash && dash.modules && typeof dash.modules === 'object' ? dash.modules : null;
        if (modules && modules.automation === false) {
          ui.showAlert(moduleAlert, 'Модуль «Автоматизация» отключён в разделе «Настройки → Дополнительно». Команды могут быть недоступны.', 'warn');
        } else {
          moduleAlert.hidden = true;
        }
      }
      var off = NS.on('eva:dashboard', updateModuleAlert);

      updateModuleAlert();
      loadSchedules(true);
      loadSettings(true);

      return function () {
        alive = false;
        schedSeq++;
        setSeq++;
        off();
      };
    }
  };
})();
