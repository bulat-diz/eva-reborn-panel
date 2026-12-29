/* EVA Control Center — раздел «Личность»: профили, черты, промпт и инструкции. */
(function () {
  'use strict';
  var NS = window.EVA = window.EVA || {};
  var ui = NS.ui;
  var api = NS.api;
  var el = ui.el;
  var icon = ui.icon;

  var TRAITS = [
    ['naturalness', 'Естественность'],
    ['intelligence', 'Интеллект'],
    ['dark_humor', 'Тёмный юмор'],
    ['sarcasm', 'Сарказм'],
    ['calmness', 'Спокойствие'],
    ['emotionality', 'Эмоциональность'],
    ['boldness', 'Смелость'],
    ['care', 'Забота'],
    ['playfulness', 'Игривость'],
    ['initiative', 'Инициатива'],
    ['formality', 'Формальность']
  ];
  var LENGTH_LABELS = { 1: 'Кратко', 2: 'Средне', 3: 'Подробно' };

  function traitValue(traits, key) {
    if (!traits || typeof traits !== 'object') return null;
    var v = Number(traits[key]);
    return isFinite(v) ? ui.clamp(v, 0, 1) : null;
  }

  function lengthLabel(value) {
    var n = Number(value);
    if (n === 1 || n === 2 || n === 3) return LENGTH_LABELS[n] + ' (' + n + ')';
    return value === null || value === undefined || value === '' ? '—' : String(value);
  }

  NS.sections.personality = {
    title: 'Личность',
    icon: 'user',
    mount: function (root, mountOptions) {
      var embedded = !!(mountOptions && mountOptions.embedded);
      var alive = true;
      var profiles = [];
      var activeId = '';
      var loadSeq = 0;
      var editing = null; // {mode:'create'|'edit', id: string|null, source: object|null}

      var editorBox = el('section', { class: 'card profile-editor', hidden: true });
      var profilesBox = el('div', { class: 'profile-list' });

      var newBtn = ui.button({ label: 'Создать профиль', icon: 'plus', variant: 'primary' });
      newBtn.addEventListener('click', function () { openEditor('create', null); });
      var refreshBtn = ui.button({ label: 'Обновить', icon: 'refresh', variant: 'soft' });
      refreshBtn.addEventListener('click', function () {
        ui.withBusy(refreshBtn, function () { return loadProfiles(true); }).catch(function () {});
      });

      if (embedded) {
        root.appendChild(el('div', { class: 'tab-actions' }, newBtn, refreshBtn));
      } else {
        root.appendChild(el('div', { class: 'view-head' },
          el('div', null,
            el('h1', { class: 'view-title', text: 'Личность' }),
            el('p', { class: 'view-sub', text: 'Профили EVA: характер, промпт и инструкции.' })
          ),
          el('div', { class: 'view-actions' }, newBtn, refreshBtn)
        ));
      }
      root.appendChild(editorBox);
      root.appendChild(profilesBox);

      function closeEditor() {
        editing = null;
        ui.clear(editorBox);
        editorBox.hidden = true;
      }

      function openEditor(mode, source) {
        editing = {
          mode: mode,
          id: mode === 'edit' && source ? String(source.id) : null,
          source: source || null
        };
        renderEditor();
        if (editorBox.scrollIntoView) {
          try { editorBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { editorBox.scrollIntoView(); }
        }
        var firstInput = editorBox.querySelector('input, textarea');
        if (firstInput) firstInput.focus();
      }

      function renderEditor() {
        if (!editing) return;
        var source = editing.source || {};
        var isEdit = editing.mode === 'edit';
        var lengthValue = isEdit ? Number(source.response_length) : 2;
        if (lengthValue !== 1 && lengthValue !== 2 && lengthValue !== 3) lengthValue = 2;

        ui.clear(editorBox);
        editorBox.hidden = false;

        var nameInput = el('input', {
          class: 'input',
          type: 'text',
          autocomplete: 'off',
          placeholder: 'Например, «Тёплый собеседник»',
          value: isEdit ? (source.name ? String(source.name) : '') : ''
        });
        var descInput = el('input', {
          class: 'input',
          type: 'text',
          autocomplete: 'off',
          placeholder: 'Коротко опишите характер',
          value: source.description ? String(source.description) : ''
        });
        var lengthSelect = el('select', { class: 'input select' },
          el('option', { value: '1', text: 'Кратко (1)' }),
          el('option', { value: '2', text: 'Средне (2)' }),
          el('option', { value: '3', text: 'Подробно (3)' })
        );
        lengthSelect.value = String(lengthValue);
        var promptInput = el('textarea', { class: 'input textarea', rows: '5', placeholder: 'Системный промпт профиля', value: source.prompt ? String(source.prompt) : '' });
        var instructionsInput = el('textarea', { class: 'input textarea', rows: '3', placeholder: 'Дополнительные инструкции', value: source.instructions ? String(source.instructions) : '' });

        var traitInputs = {};
        var traitGrid = el('div', { class: 'trait-grid' });
        TRAITS.forEach(function (pair) {
          var key = pair[0];
          var label = pair[1];
          var current = traitValue(source.traits, key);
          if (current === null) current = 0.5;
          var out = el('output', { class: 'range__value' });
          var input = el('input', {
            class: 'range',
            type: 'range',
            min: '0',
            max: '1',
            step: '0.05',
            value: String(current),
            attrs: { 'aria-label': label }
          });
          function sync() { out.textContent = Math.round(Number(input.value) * 100) + '%'; }
          input.addEventListener('input', sync);
          sync();
          traitInputs[key] = input;
          traitGrid.appendChild(el('label', { class: 'field trait-field' },
            el('span', { class: 'field__label' }, el('span', { text: label }), out),
            input
          ));
        });

        var msg = el('div', { class: 'alert', hidden: true });
        var saveBtn = ui.button({ label: isEdit ? 'Сохранить изменения' : 'Создать профиль', icon: isEdit ? 'save' : 'plus', variant: 'primary', type: 'submit' });
        var cancelBtn = ui.button({ label: 'Отмена', variant: 'ghost' });
        cancelBtn.addEventListener('click', closeEditor);

        var form = el('form', { class: 'form-stack', novalidate: true },
          el('div', { class: 'field-row' },
            el('label', { class: 'field' }, el('span', { class: 'field__label', text: 'Название' }), nameInput),
            el('label', { class: 'field' }, el('span', { class: 'field__label', text: 'Длина ответа' }), lengthSelect)
          ),
          el('label', { class: 'field' }, el('span', { class: 'field__label', text: 'Описание' }), descInput),
          el('div', { class: 'field' },
            el('span', { class: 'field__label', text: 'Черты характера' }),
            traitGrid
          ),
          el('label', { class: 'field' }, el('span', { class: 'field__label', text: 'Промпт' }), promptInput),
          el('label', { class: 'field' }, el('span', { class: 'field__label', text: 'Инструкции' }), instructionsInput),
          msg,
          el('div', { class: 'form-actions' }, saveBtn, cancelBtn)
        );
        editorBox.appendChild(el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('edit', 18), el('span', { text: isEdit ? 'Редактирование профиля' : 'Новый профиль' }))
        ));
        editorBox.appendChild(form);

        form.addEventListener('submit', function (event) {
          event.preventDefault();
          ui.withBusy(saveBtn, async function () {
            var name = nameInput.value.trim();
            if (!name) {
              ui.showAlert(msg, 'Укажите название профиля.', 'error');
              nameInput.focus();
              return;
            }
            if (isEdit && !promptInput.value.trim()) {
              ui.showAlert(msg, 'Промпт профиля не может быть пустым.', 'error');
              promptInput.focus();
              return;
            }
            var traits = {};
            TRAITS.forEach(function (pair) {
              traits[pair[0]] = Number(traitInputs[pair[0]].value);
            });
            var body = {
              name: name,
              description: descInput.value.trim(),
              prompt: promptInput.value,
              instructions: instructionsInput.value,
              response_length: Number(lengthSelect.value),
              traits: traits
            };
            try {
              if (isEdit && editing && editing.id) {
                await api.put('/personalities/' + encodeURIComponent(editing.id), body);
              } else {
                await api.post('/personalities', body);
              }
              if (!alive) return;
              ui.toast(isEdit ? 'Профиль сохранён.' : 'Профиль создан.', 'success');
              closeEditor();
              await loadProfiles(false);
            } catch (err) {
              if (alive) ui.showAlert(msg, err.message || 'Не удалось сохранить профиль.', 'error');
            }
          });
        });
      }

      function traitStrip(profile) {
        var box = el('div', { class: 'trait-strip' });
        TRAITS.forEach(function (pair) {
          var value = traitValue(profile.traits, pair[0]);
          box.appendChild(el('span', { class: 'trait-chip' },
            el('span', { class: 'trait-chip__name', text: pair[1] }),
            el('span', { class: 'trait-chip__value', text: value === null ? '—' : Math.round(value * 100) + '%' })
          ));
        });
        return box;
      }

      function profileCard(profile) {
        var id = String(profile.id);
        var isActive = String(activeId) === id;
        var builtIn = profile.built_in === true;
        var badges = [];
        if (isActive) badges.push(el('span', { class: 'badge badge--accent', text: 'Активен' }));
        badges.push(el('span', { class: 'badge ' + (builtIn ? 'badge--neutral' : 'badge--ok'), text: builtIn ? 'Встроенный' : 'Пользовательский' }));

        var card = el('article', { class: 'profile-card' + (isActive ? ' is-active' : '') });
        card.appendChild(el('div', { class: 'profile-card__head' },
          el('div', { class: 'profile-card__title' },
            el('h2', { class: 'profile-card__name', text: profile.name ? String(profile.name) : 'Без названия' }),
            el('div', { class: 'badge-row' }, badges)
          )
        ));
        if (profile.description) card.appendChild(el('p', { class: 'profile-card__desc', text: String(profile.description) }));

        var details = el('details', { class: 'profile-details' },
          el('summary', null, icon('chevron-down', 16), el('span', { text: 'Промпт, инструкции и черты' })),
          el('div', { class: 'profile-details__body' },
            el('div', { class: 'profile-kv' }, el('span', { class: 'label', text: 'Длина ответа' }), el('span', { text: lengthLabel(profile.response_length) })),
            el('div', { class: 'profile-kv' }, el('span', { class: 'label', text: 'Промпт' }), el('pre', { class: 'profile-pre', text: profile.prompt ? String(profile.prompt) : '—' })),
            el('div', { class: 'profile-kv' }, el('span', { class: 'label', text: 'Инструкции' }), el('pre', { class: 'profile-pre', text: profile.instructions ? String(profile.instructions) : '—' })),
            traitStrip(profile)
          )
        );
        card.appendChild(details);

        var actions = el('div', { class: 'profile-card__actions' });
        if (!isActive) {
          var activateBtn = ui.button({ label: 'Активировать', icon: 'check', variant: 'primary' });
          activateBtn.addEventListener('click', function () {
            ui.withBusy(activateBtn, async function () {
              try {
                await api.post('/personalities/' + encodeURIComponent(id) + '/activate', {});
                if (!alive) return;
                ui.toast('Профиль активирован.', 'success');
                await loadProfiles(false);
              } catch (err) {
                if (alive) ui.toast(err.message || 'Не удалось активировать профиль.', 'error');
              }
            });
          });
          actions.appendChild(activateBtn);
        }
        var editBtn = ui.button({ label: 'Редактировать', icon: 'edit', variant: 'soft' });
        editBtn.addEventListener('click', function () { openEditor('edit', profile); });
        actions.appendChild(editBtn);

        var copyBtn = ui.button({ label: 'Создать копию', icon: 'plus', variant: 'ghost' });
        copyBtn.addEventListener('click', function () {
          var copy = Object.assign({}, profile, { name: 'Копия: ' + (profile.name ? String(profile.name) : '') });
          openEditor('create', copy);
        });
        actions.appendChild(copyBtn);

        if (!builtIn) {
          var deleteBtn = ui.button({ label: 'Удалить', icon: 'trash', variant: 'danger' });
          deleteBtn.addEventListener('click', function () {
            ui.withBusy(deleteBtn, async function () {
              var ok = await ui.confirmDialog({
                title: 'Удалить профиль?',
                message: 'Профиль «' + (profile.name ? String(profile.name) : 'Без названия') + '» будет удалён без возможности восстановления.',
                confirmText: 'Удалить',
                danger: true
              });
              if (!ok) return;
              try {
                await api.del('/personalities/' + encodeURIComponent(id));
                if (!alive) return;
                ui.toast('Профиль удалён.', 'success');
                if (editing && editing.id === id) closeEditor();
                await loadProfiles(false);
              } catch (err) {
                if (alive) ui.toast(err.message || 'Не удалось удалить профиль.', 'error');
              }
            });
          });
          actions.appendChild(deleteBtn);
        }
        card.appendChild(actions);
        return card;
      }

      function renderProfiles() {
        ui.clear(profilesBox);
        if (!profiles.length) {
          profilesBox.appendChild(ui.emptyState('Профили не найдены. Создайте первый профиль.', 'user'));
          return;
        }
        profiles.forEach(function (p) {
          if (p && typeof p === 'object') profilesBox.appendChild(profileCard(p));
        });
      }

      async function loadProfiles(showSkeleton) {
        var seq = ++loadSeq;
        if (showSkeleton) {
          ui.clear(profilesBox);
          profilesBox.appendChild(ui.loadingRow('Загружаем профили…'));
        }
        try {
          var data = await api.get('/personalities');
          if (!alive || seq !== loadSeq) return;
          profiles = ui.asList(data, ['profiles']).filter(function (p) { return p && typeof p === 'object'; });
          activeId = data && data.active !== undefined && data.active !== null ? String(data.active) : '';
          renderProfiles();
        } catch (err) {
          if (!alive || seq !== loadSeq) return;
          ui.clear(profilesBox);
          profilesBox.appendChild(ui.notice(err.message || 'Не удалось загрузить профили.', 'error'));
          var retry = ui.button({ label: 'Повторить', icon: 'refresh', variant: 'soft' });
          retry.addEventListener('click', function () { ui.withBusy(retry, function () { return loadProfiles(true); }).catch(function () {}); });
          profilesBox.appendChild(el('div', { class: 'form-actions' }, retry));
        }
      }

      loadProfiles(true);

      return function () {
        alive = false;
        loadSeq++;
      };
    }
  };
})();
