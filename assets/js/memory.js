/* EVA Control Center — раздел «Память»: факты, приватность, экспорт и импорт. */
(function () {
  'use strict';
  var NS = window.EVA = window.EVA || {};
  var ui = NS.ui;
  var api = NS.api;
  var el = ui.el;
  var icon = ui.icon;

  var CATEGORY_DATALIST_ID = 'eva-memory-categories';
  var SOURCE_LABELS = { user: 'пользователь', voice: 'голос', import: 'импорт', assistant: 'ассистент', system: 'система', panel: 'панель' };

  function field(labelText, control, hint) {
    return el('label', { class: 'field' },
      el('span', { class: 'field__label', text: labelText }),
      control,
      hint ? el('span', { class: 'field__hint', text: hint }) : null
    );
  }

  NS.sections.memory = {
    title: 'Память',
    icon: 'database',
    mount: function (root, mountOptions) {
      var embedded = !!(mountOptions && mountOptions.embedded);
      var alive = true;
      var memory = null;
      var loadSeq = 0;

      var actionMsg = el('div', { class: 'alert', hidden: true });
      var moduleAlert = el('div', { class: 'alert', hidden: true });
      var settingsBox = el('div', { class: 'card__body' });
      var addBox = el('div');
      var factsBox = el('div', { class: 'facts-list' });
      var actions = {};

      var importInput = el('input', { type: 'file', accept: 'application/json,.json', hidden: true, attrs: { 'aria-hidden': 'true', tabindex: '-1' } });
      var exportBtn = ui.button({ label: 'Экспорт', icon: 'download', variant: 'soft' });
      var importBtn = ui.button({ label: 'Импорт', icon: 'upload', variant: 'soft' });
      var clearBtn = ui.button({ label: 'Очистить всё', icon: 'trash', variant: 'danger' });
      var refreshBtn = ui.button({ label: 'Обновить', icon: 'refresh', variant: 'soft' });
      actions.export = exportBtn;
      actions.import = importBtn;
      actions.clear = clearBtn;

      if (embedded) {
        root.appendChild(el('div', { class: 'tab-actions' }, refreshBtn, exportBtn, importBtn, clearBtn));
      } else {
        root.appendChild(el('div', { class: 'view-head' },
          el('div', null,
            el('h1', { class: 'view-title', text: 'Память' }),
            el('p', { class: 'view-sub', text: 'Факты, которые EVA помнит о вас и ваших предпочтениях.' })
          ),
          el('div', { class: 'view-actions' }, refreshBtn, exportBtn, importBtn, clearBtn)
        ));
      }
      root.appendChild(moduleAlert);
      root.appendChild(actionMsg);
      root.appendChild(importInput);

      var settingsCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('shield', 18), el('span', { text: 'Настройки памяти' }))
        ),
        settingsBox
      );
      var addCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('plus', 18), el('span', { text: 'Добавить факт' }))
        ),
        addBox
      );
      var factsCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('list', 18), el('span', { text: 'Факты' })),
          el('span', { class: 'badge badge--neutral', text: 'Только для вас' })
        ),
        el('p', { class: 'card__sub', text: 'Панель отклоняет похожие на пароли, банковские данные и API-ключи строки.' }),
        factsBox
      );

      root.appendChild(el('div', { class: 'memory-layout' },
        el('div', { class: 'memory-main' }, addCard, factsCard),
        el('div', { class: 'memory-side' }, settingsCard)
      ));

      refreshBtn.addEventListener('click', function () {
        ui.withBusy(refreshBtn, function () { return loadMemory(true); }).catch(function () {});
      });

      exportBtn.addEventListener('click', function () {
        ui.withBusy(exportBtn, async function () {
          ui.showAlert(actionMsg, '', 'info');
          try {
            var data = await api.get('/memory/export');
            if (!alive) return;
            ui.downloadJson(data, 'eva-memory-' + ui.fileStamp() + '.json');
            ui.showAlert(actionMsg, 'Экспорт готов: файл JSON загружен в браузер.', 'success');
          } catch (err) {
            if (alive) ui.showAlert(actionMsg, err.message || 'Не удалось экспортировать память.', 'error');
          }
        });
      });

      importBtn.addEventListener('click', function () {
        importInput.value = '';
        importInput.click();
      });

      importInput.addEventListener('change', async function () {
        var file = importInput.files && importInput.files[0];
        if (!file) return;
        ui.withBusy(importBtn, async function () {
          var parsed = null;
          try {
            var text = await file.text();
            parsed = JSON.parse(text);
            if (!parsed || (typeof parsed !== 'object' && !Array.isArray(parsed))) {
              throw new Error('Файл должен содержать JSON-объект или массив.');
            }
          } catch (err) {
            if (alive) ui.showAlert(actionMsg, 'Не удалось прочитать JSON: ' + (err.message || 'некорректный файл'), 'error');
            importInput.value = '';
            return;
          }
          var ok = await ui.confirmDialog({
            title: 'Импортировать память?',
            message: 'Факты из файла «' + file.name + '» будут импортированы. Текущие данные могут измениться.',
            confirmText: 'Импортировать'
          });
          if (!ok) {
            importInput.value = '';
            return;
          }
          try {
            await api.post('/memory/import', parsed);
            if (!alive) return;
            ui.showAlert(actionMsg, 'Импорт завершён.', 'success');
            await loadMemory(false);
          } catch (err) {
            if (alive) ui.showAlert(actionMsg, err.message || 'Не удалось импортировать память.', 'error');
          } finally {
            importInput.value = '';
          }
        });
      });

      clearBtn.addEventListener('click', function () {
        ui.withBusy(clearBtn, async function () {
          var ok = await ui.confirmDialog({
            title: 'Очистить всю память?',
            message: 'Все сохранённые факты будут удалены без возможности восстановления. Сначала можно сделать экспорт.',
            confirmText: 'Очистить',
            danger: true
          });
          if (!ok) return;
          try {
            await api.post('/memory/clear', {});
            if (!alive) return;
            ui.showAlert(actionMsg, 'Память очищена.', 'success');
            await loadMemory(false);
          } catch (err) {
            if (alive) ui.showAlert(actionMsg, err.message || 'Не удалось очистить память.', 'error');
          }
        });
      });

      function categories() {
        var set = {};
        if (memory && Array.isArray(memory.facts)) {
          memory.facts.forEach(function (f) {
            if (f && typeof f.category === 'string' && f.category.trim()) set[f.category.trim()] = true;
          });
        }
        return Object.keys(set).sort();
      }

      function categoryDatalist() {
        var list = el('datalist', { attrs: { id: CATEGORY_DATALIST_ID } });
        categories().forEach(function (c) { list.appendChild(el('option', { value: c })); });
        return list;
      }

      function renderSettings() {
        ui.clear(settingsBox);
        settingsBox.appendChild(categoryDatalist());
        if (!memory) {
          settingsBox.appendChild(ui.notice('Настройки памяти недоступны.', 'warn'));
          return;
        }
        var enabledSwitch = ui.switchControl({ label: 'Хранить факты памяти', checked: memory.enabled !== false });
        var privateSwitch = ui.switchControl({ label: 'Приватный режим', checked: memory.private === true, title: 'Приватный режим памяти' });
        var retention = el('input', {
          class: 'input',
          type: 'number',
          min: '1',
          max: '36500',
          step: '1',
          value: typeof memory.retention_days === 'number' ? String(memory.retention_days) : ''
        });
        var msg = el('div', { class: 'alert', hidden: true });
        var saveBtn = ui.button({ label: 'Сохранить', icon: 'save', variant: 'primary' });
        saveBtn.addEventListener('click', function () {
          ui.withBusy(saveBtn, async function () {
            var days = Number(retention.value);
            if (!isFinite(days) || days < 1 || Math.floor(days) !== days) {
              ui.showAlert(msg, 'Срок хранения должен быть целым числом больше нуля.', 'error');
              return;
            }
            try {
              await api.put('/memory/settings', {
                enabled: enabledSwitch.input.checked,
                private: privateSwitch.input.checked,
                retention_days: days
              });
              if (!alive) return;
              ui.toast('Настройки памяти сохранены.', 'success');
              await loadMemory(false);
            } catch (err) {
              if (alive) ui.showAlert(msg, err.message || 'Не удалось сохранить настройки памяти.', 'error');
            }
          });
        });
        settingsBox.appendChild(el('div', { class: 'form-stack' },
          enabledSwitch.root,
          privateSwitch.root,
          field('Срок хранения, дней', retention, '0 — не допускается. Укажите срок в днях.'),
          msg,
          el('div', { class: 'form-actions' }, saveBtn)
        ));
      }

      function renderAdd() {
        ui.clear(addBox);
        var textArea = el('textarea', {
          class: 'input textarea',
          rows: '3',
          placeholder: 'Например: «Предпочитаю краткие ответы без лишних деталей»',
          attrs: { 'aria-label': 'Текст факта' }
        });
        var categoryInput = el('input', {
          class: 'input',
          type: 'text',
          autocomplete: 'off',
          list: CATEGORY_DATALIST_ID,
          placeholder: 'Категория (необязательно)'
        });
        var msg = el('div', { class: 'alert', hidden: true });
        var addBtn = ui.button({ label: 'Добавить факт', icon: 'plus', variant: 'primary', type: 'submit' });
        var form = el('form', { class: 'form-stack', novalidate: true },
          field('Текст факта', textArea),
          field('Категория', categoryInput),
          msg,
          el('div', { class: 'form-actions' }, addBtn)
        );
        form.addEventListener('submit', function (event) {
          event.preventDefault();
          ui.withBusy(addBtn, async function () {
            var text = textArea.value.trim();
            if (!text) {
              ui.showAlert(msg, 'Введите текст факта.', 'error');
              textArea.focus();
              return;
            }
            var body = { text: text };
            var cat = categoryInput.value.trim();
            if (cat) body.category = cat;
            try {
              await api.post('/memory/facts', body);
              if (!alive) return;
              ui.toast('Факт добавлен.', 'success');
              await loadMemory(false);
            } catch (err) {
              if (alive) ui.showAlert(msg, err.message || 'Не удалось добавить факт.', 'error');
            }
          });
        });
        addBox.appendChild(form);
      }

      function factCard(fact) {
        var id = fact.id === undefined || fact.id === null ? '' : String(fact.id);
        var text = fact.text ? String(fact.text) : '';
        var category = fact.category ? String(fact.category) : '';

        var view = el('div', { class: 'fact__view' },
          el('p', { class: 'fact__text', text: text || '—' }),
          el('div', { class: 'fact__meta' },
            category ? el('span', { class: 'badge badge--accent', text: category }) : null,
            fact.source ? el('span', { class: 'fact__source', text: 'Источник: ' + (SOURCE_LABELS[fact.source] || String(fact.source)) }) : null,
            fact.created_at ? el('span', { class: 'fact__date', text: 'Создан: ' + ui.formatDateTime(fact.created_at) }) : null,
            fact.updated_at && fact.updated_at !== fact.created_at ? el('span', { class: 'fact__date', text: 'Изменён: ' + ui.formatDateTime(fact.updated_at) }) : null
          )
        );

        var editText = el('textarea', { class: 'input textarea', rows: '3', value: text, attrs: { 'aria-label': 'Текст факта' } });
        var editCategory = el('input', { class: 'input', type: 'text', autocomplete: 'off', list: CATEGORY_DATALIST_ID, value: category, placeholder: 'Категория (необязательно)' });
        var editMsg = el('div', { class: 'alert', hidden: true });
        var saveBtn = ui.button({ label: 'Сохранить', icon: 'save', variant: 'primary', type: 'submit' });
        var cancelBtn = ui.button({ label: 'Отмена', variant: 'ghost' });
        var editForm = el('form', { class: 'form-stack fact__edit', novalidate: true, hidden: true },
          field('Текст факта', editText),
          field('Категория', editCategory, 'Если оставить поле пустым, категория не изменится.'),
          editMsg,
          el('div', { class: 'form-actions' }, saveBtn, cancelBtn)
        );
        var editBtn = ui.button({ label: 'Изменить', icon: 'edit', variant: 'soft' });
        var deleteBtn = ui.button({ label: 'Удалить', icon: 'trash', variant: 'danger' });

        editBtn.addEventListener('click', function () {
          view.hidden = true;
          editForm.hidden = false;
          editMsg.hidden = true;
          editText.focus();
        });
        cancelBtn.addEventListener('click', function () {
          editForm.hidden = true;
          view.hidden = false;
          editText.value = text;
          editCategory.value = category;
        });
        editForm.addEventListener('submit', function (event) {
          event.preventDefault();
          ui.withBusy(saveBtn, async function () {
            var newText = editText.value.trim();
            if (!newText) {
              ui.showAlert(editMsg, 'Введите текст факта.', 'error');
              editText.focus();
              return;
            }
            var body = { text: newText };
            var cat = editCategory.value.trim();
            if (cat) body.category = cat;
            try {
              await api.put('/memory/facts/' + encodeURIComponent(id), body);
              if (!alive) return;
              ui.toast('Факт сохранён.', 'success');
              await loadMemory(false);
            } catch (err) {
              if (alive) ui.showAlert(editMsg, err.message || 'Не удалось сохранить факт.', 'error');
            }
          });
        });
        deleteBtn.addEventListener('click', function () {
          ui.withBusy(deleteBtn, async function () {
            var ok = await ui.confirmDialog({
              title: 'Удалить факт?',
              message: 'Факт «' + text.slice(0, 120) + (text.length > 120 ? '…' : '') + '» будет удалён.',
              confirmText: 'Удалить',
              danger: true
            });
            if (!ok) return;
            try {
              await api.del('/memory/facts/' + encodeURIComponent(id));
              if (!alive) return;
              ui.toast('Факт удалён.', 'success');
              await loadMemory(false);
            } catch (err) {
              if (alive) ui.toast(err.message || 'Не удалось удалить факт.', 'error');
            }
          });
        });

        var card = el('article', { class: 'fact' }, view, editForm,
          el('div', { class: 'fact__actions' }, editBtn, deleteBtn)
        );
        return card;
      }

      function renderFacts() {
        ui.clear(factsBox);
        if (!memory) {
          factsBox.appendChild(ui.notice('Память недоступна.', 'warn'));
          return;
        }
        var facts = Array.isArray(memory.facts) ? memory.facts : [];
        if (!facts.length) {
          factsBox.appendChild(ui.emptyState('Фактов пока нет. Добавьте первый факт — EVA будет учитывать его в ответах.', 'database'));
          return;
        }
        var badges = el('div', { class: 'badge-row fact-flags' });
        badges.appendChild(el('span', { class: 'badge ' + (memory.enabled === false ? 'badge--warn' : 'badge--ok'), text: memory.enabled === false ? 'Память отключена' : 'Память включена' }));
        badges.appendChild(el('span', { class: 'badge ' + (memory.private ? 'badge--warn' : 'badge--neutral'), text: memory.private ? 'Приватный режим' : 'Обычный режим' }));
        factsBox.appendChild(badges);
        facts.forEach(function (fact) {
          if (fact && typeof fact === 'object') factsBox.appendChild(factCard(fact));
        });
      }

      async function loadMemory(showSkeleton) {
        var seq = ++loadSeq;
        if (showSkeleton) {
          ui.clear(factsBox);
          factsBox.appendChild(ui.loadingRow('Загружаем память…'));
          ui.clear(settingsBox);
          settingsBox.appendChild(ui.loadingRow('Загружаем настройки…'));
          ui.clear(addBox);
          addBox.appendChild(ui.loadingRow('Подготовка формы…'));
        }
        try {
          var data = await api.get('/memory');
          if (!alive || seq !== loadSeq) return;
          memory = data && typeof data === 'object' ? data : { facts: [] };
          if (!Array.isArray(memory.facts)) memory.facts = [];
          renderSettings();
          renderAdd();
          renderFacts();
        } catch (err) {
          if (!alive || seq !== loadSeq) return;
          ui.clear(factsBox);
          factsBox.appendChild(ui.notice(err.message || 'Не удалось загрузить память.', 'error'));
          var retry = ui.button({ label: 'Повторить', icon: 'refresh', variant: 'soft' });
          retry.addEventListener('click', function () { ui.withBusy(retry, function () { return loadMemory(true); }).catch(function () {}); });
          factsBox.appendChild(el('div', { class: 'form-actions' }, retry));
          ui.clear(settingsBox);
          settingsBox.appendChild(ui.notice('Настройки памяти недоступны.', 'warn'));
          ui.clear(addBox);
          addBox.appendChild(ui.notice('Добавление фактов недоступно, пока память не загрузилась.', 'warn'));
        }
      }

      function updateModuleAlert() {
        var dash = NS.store && NS.store.dashboard;
        var modules = dash && dash.modules && typeof dash.modules === 'object' ? dash.modules : null;
        if (modules && modules.memory === false) {
          ui.showAlert(moduleAlert, 'Модуль «Память» отключён в разделе «Настройки → Дополнительно». Операции с памятью могут быть недоступны.', 'warn');
        } else {
          moduleAlert.hidden = true;
        }
      }
      var off = NS.on('eva:dashboard', updateModuleAlert);

      updateModuleAlert();
      loadMemory(true);

      return function () {
        alive = false;
        loadSeq++;
        off();
      };
    }
  };
})();
