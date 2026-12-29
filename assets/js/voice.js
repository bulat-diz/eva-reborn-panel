/* EVA Control Center — раздел «Голос»: встроенный голос Алисы, прослушивание, громкость и доступные настройки. */
(function () {
  'use strict';
  var NS = window.EVA = window.EVA || {};
  var ui = NS.ui;
  var api = NS.api;
  var el = ui.el;
  var icon = ui.icon;

  var VOICE_STATES = {
    idle: 'Ожидание', listening: 'Слушает', thinking: 'Думает', speaking: 'Говорит', error: 'Ошибка'
  };
  var MODE_LABELS = { alice: 'Алиса', eva: 'Ева' };

  function field(labelText, control, hint) {
    return el('label', { class: 'field' },
      el('span', { class: 'field__label', text: labelText }),
      control,
      hint ? el('span', { class: 'field__hint', text: hint }) : null
    );
  }

  NS.sections.voice = {
    title: 'Голос',
    icon: 'mic',
    mount: function (root, mountOptions) {
      var embedded = !!(mountOptions && mountOptions.embedded);
      var alive = true;
      var engineSeq = 0;
      var settingsSeq = 0;
      var settings = null;
      var engines = [];

      var moduleAlert = el('div', { class: 'alert', hidden: true });

      // ===== Текущий голос =====
      var engineValue = el('span', { class: 'kv__v', text: '—' });
      var voiceValue = el('span', { class: 'kv__v', text: '—' });
      var modeValue = el('span', { class: 'kv__v', text: '—' });
      var stateValue = el('span', { class: 'kv__v', text: '—' });
      var infoCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('mic', 18), el('span', { text: 'Голос Алисы' }))
        ),
        el('div', { class: 'kv-list' },
          el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Голосовой движок' }), engineValue),
          el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Голос' }), voiceValue),
          el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Режим' }), modeValue),
          el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Состояние' }), stateValue)
        ),
        el('p', { class: 'field__hint', text: 'На станции доступен встроенный голос Алисы. Переключение режима «Алиса / Ева» — на Главной.' })
      );

      // ===== Прослушивание =====
      var phraseInput = el('input', {
        class: 'input',
        type: 'text',
        autocomplete: 'off',
        value: 'Привет! Я Ева. Проверка голоса прошла.',
        attrs: { 'aria-label': 'Фраза для прослушивания' }
      });
      var previewBtn = ui.button({ label: 'Прослушать', icon: 'play', variant: 'primary', type: 'submit' });
      var previewMsg = el('div', { class: 'alert', hidden: true });
      var previewForm = el('form', { class: 'form-stack', novalidate: true },
        field('Фраза для проверки', phraseInput, 'Звук воспроизведётся на станции.'),
        el('div', { class: 'form-actions' }, previewBtn),
        previewMsg
      );
      var previewCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('volume', 18), el('span', { text: 'Проверка голоса' }))
        ),
        previewForm
      );

      // ===== Громкость =====
      var volumeOut = el('output', { class: 'range__value', text: '—' });
      var volumeSlider = el('input', {
        class: 'range', type: 'range', min: '0', max: '1', step: '0.05', value: '0.8',
        disabled: true, attrs: { 'aria-label': 'Громкость голоса' }
      });
      var volumeMsg = el('div', { class: 'alert', hidden: true });
      var volumeCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('volume', 18), el('span', { text: 'Громкость' }))
        ),
        el('label', { class: 'field' },
          el('span', { class: 'field__label' }, el('span', { text: 'Общая громкость' }), volumeOut),
          volumeSlider
        ),
        el('p', { class: 'field__hint', text: 'Одна громкость для голоса, радио, музыки и подкастов.' }),
        volumeMsg
      );

      // ===== Настройки =====
      var nightSwitch = ui.switchControl({ label: 'Ночной режим', checked: false });
      var shortSwitch = ui.switchControl({ label: 'Короткие ответы', checked: false });
      var behaviorMsg = el('div', { class: 'alert', hidden: true });
      var saveBtn = ui.button({ label: 'Сохранить', icon: 'save', variant: 'primary' });
      var behaviorCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('sliders', 18), el('span', { text: 'Доступные настройки' }))
        ),
        el('div', { class: 'form-stack' },
          nightSwitch.root,
          shortSwitch.root,
          behaviorMsg,
          el('div', { class: 'form-actions' }, saveBtn)
        )
      );

      // ===== Шапка =====
      var refreshBtn = ui.button({ label: 'Обновить', icon: 'refresh', variant: 'soft' });
      refreshBtn.addEventListener('click', function () {
        ui.withBusy(refreshBtn, function () {
          return Promise.all([loadEngines(true), loadSettings(true)]);
        }).catch(function () {});
      });
      if (embedded) {
        root.appendChild(el('div', { class: 'tab-actions' }, refreshBtn));
      } else {
        root.appendChild(el('div', { class: 'view-head' },
          el('div', null,
            el('h1', { class: 'view-title', text: 'Голос' }),
            el('p', { class: 'view-sub', text: 'Встроенный голос Алисы, прослушивание и громкость.' })
          ),
          el('div', { class: 'view-actions' }, refreshBtn)
        ));
      }
      root.appendChild(moduleAlert);
      root.appendChild(el('div', { class: 'voice-v2-grid' }, infoCard, previewCard));
      root.appendChild(el('div', { class: 'voice-v2-grid' }, volumeCard, behaviorCard));

      function dashboard() {
        return NS.store && NS.store.dashboard && typeof NS.store.dashboard === 'object' ? NS.store.dashboard : null;
      }

      function voiceDisabled() {
        var dash = dashboard();
        var modules = dash && dash.modules && typeof dash.modules === 'object' ? dash.modules : null;
        return !!(modules && modules.voice === false);
      }

      function refreshAvailability() {
        var offline = !(NS.store && NS.store.online);
        var disabled = voiceDisabled() || offline;
        if (!previewBtn.getAttribute('aria-busy')) previewBtn.disabled = disabled;
        if (!saveBtn.getAttribute('aria-busy')) saveBtn.disabled = disabled;
        if (!refreshBtn.getAttribute('aria-busy')) refreshBtn.disabled = false;
        if (voiceDisabled()) {
          ui.showAlert(moduleAlert, 'Модуль «Голос» отключён в разделе «Настройки → Дополнительно».', 'warn');
        } else {
          moduleAlert.hidden = true;
        }
        if (settings && settings.voice) {
          volumeSlider.disabled = disabled;
          nightSwitch.input.disabled = disabled;
          shortSwitch.input.disabled = disabled;
        }
        var mode = dashboard() && dashboard().assistant_mode ? String(dashboard().assistant_mode) : '';
        modeValue.textContent = mode ? (MODE_LABELS[mode] || mode) : '—';
        var state = dashboard() && dashboard().voice_state ? String(dashboard().voice_state) : '';
        stateValue.textContent = state ? (VOICE_STATES[state] || state) : '—';
      }

      function currentEngine() {
        if (!engines.length) return null;
        var active = settings && settings.voice && settings.voice.engine ? String(settings.voice.engine) : '';
        if (active) {
          for (var i = 0; i < engines.length; i++) {
            if (engines[i] && String(engines[i].id) === active) return engines[i];
          }
        }
        return engines[0];
      }

      function renderVoiceInfo() {
        var engine = currentEngine();
        var engineName = engine && engine.name ? String(engine.name) : 'Встроенный голос Алисы';
        var voiceName = 'Алиса';
        if (engine && Array.isArray(engine.voices) && engine.voices.length) {
          var names = engine.voices.map(function (voice) {
            if (voice && typeof voice === 'object') return voice.name ? String(voice.name) : (voice.id ? String(voice.id) : '');
            return String(voice);
          }).filter(Boolean);
          if (names.length) voiceName = names.join(', ');
        }
        engineValue.textContent = engineName;
        voiceValue.textContent = voiceName;
      }

      function renderSettings() {
        var voice = settings && settings.voice && typeof settings.voice === 'object' ? settings.voice : null;
        if (!voice) {
          volumeSlider.disabled = true;
          volumeOut.textContent = '—';
          nightSwitch.input.disabled = true;
          shortSwitch.input.disabled = true;
          return;
        }
        var volume = Number(voice.volume);
        if (isFinite(volume)) {
          volumeSlider.value = String(ui.clamp(volume, 0, 1));
          volumeOut.textContent = ui.formatVolume(volume);
          volumeSlider.disabled = false;
        } else {
          volumeSlider.disabled = true;
          volumeOut.textContent = '—';
        }
        nightSwitch.input.checked = voice.night === true;
        shortSwitch.input.checked = voice.response_short === true;
        nightSwitch.input.disabled = false;
        shortSwitch.input.disabled = false;
        renderVoiceInfo();
        refreshAvailability();
      }

      async function loadEngines(showSkeleton) {
        var seq = ++engineSeq;
        if (showSkeleton) {
          engineValue.textContent = 'Загрузка…';
          voiceValue.textContent = '…';
        }
        try {
          var data = await api.get('/voice/engines');
          if (!alive || seq !== engineSeq) return;
          engines = ui.asList(data, ['engines']).filter(function (item) { return item && typeof item === 'object'; });
          renderVoiceInfo();
        } catch (err) {
          if (!alive || seq !== engineSeq) return;
          engines = [];
          engineValue.textContent = 'Встроенный голос Алисы';
          voiceValue.textContent = 'Алиса';
        }
      }

      async function loadSettings(showSkeleton) {
        var seq = ++settingsSeq;
        if (showSkeleton) {
          volumeSlider.disabled = true;
          volumeOut.textContent = '…';
        }
        try {
          var data = await api.get('/settings');
          if (!alive || seq !== settingsSeq) return;
          settings = data && typeof data === 'object' ? data : null;
          renderSettings();
        } catch (err) {
          if (!alive || seq !== settingsSeq) return;
          settings = null;
          renderSettings();
          ui.showAlert(behaviorMsg, (err && err.message) || 'Не удалось загрузить настройки голоса.', 'error');
        }
      }

      // ===== Прослушивание =====
      previewForm.addEventListener('submit', function (event) {
        event.preventDefault();
        var text = phraseInput.value.trim();
        if (!text) {
          ui.showAlert(previewMsg, 'Введите фразу для прослушивания.', 'warn');
          phraseInput.focus();
          return;
        }
        ui.withBusy(previewBtn, async function () {
          ui.showAlert(previewMsg, 'Отправляем фразу на озвучивание…', 'info');
          try {
            var data = await api.post('/voice/preview', { text: text });
            if (!alive) return;
            if (data && data.ok === false) {
              ui.showAlert(previewMsg, data.error || 'Панель не смогла озвучить фразу.', 'error');
              return;
            }
            ui.showAlert(previewMsg, 'Фраза отправлена на озвучивание.', 'success');
          } catch (err) {
            if (alive) ui.showAlert(previewMsg, (err && err.message) || 'Не удалось озвучить фразу.', 'error');
          }
        });
      });

      // ===== Громкость =====
      volumeSlider.addEventListener('input', function () {
        volumeOut.textContent = ui.formatVolume(Number(volumeSlider.value));
      });
      volumeSlider.addEventListener('change', function () {
        var volume = Number(volumeSlider.value);
        if (!isFinite(volume)) return;
        ui.showAlert(volumeMsg, '', 'info');
        api.put('/settings', { voice: { volume: volume } }).then(function () {
          if (!alive) return;
          if (settings && settings.voice) settings.voice.volume = volume;
          ui.showAlert(volumeMsg, 'Громкость сохранена.', 'success');
          if (NS.app && typeof NS.app.retryNow === 'function') NS.app.retryNow();
        }).catch(function (err) {
          if (!alive) return;
          ui.showAlert(volumeMsg, (err && err.message) || 'Не удалось изменить громкость.', 'error');
          if (settings && settings.voice) volumeSlider.value = String(settings.voice.volume);
        });
      });

      // ===== Поведение =====
      saveBtn.addEventListener('click', function () {
        ui.withBusy(saveBtn, async function () {
          try {
            await api.put('/settings', {
              voice: { night: nightSwitch.input.checked, response_short: shortSwitch.input.checked }
            });
            if (!alive) return;
            if (settings && settings.voice) {
              settings.voice.night = nightSwitch.input.checked;
              settings.voice.response_short = shortSwitch.input.checked;
            }
            ui.toast('Настройки голоса сохранены.', 'success');
          } catch (err) {
            if (alive) ui.showAlert(behaviorMsg, (err && err.message) || 'Не удалось сохранить настройки голоса.', 'error');
          }
        });
      });

      var off = NS.on('eva:dashboard', function () {
        if (!alive) return;
        refreshAvailability();
        renderVoiceInfo();
      });

      refreshAvailability();
      loadEngines(true);
      loadSettings(true);

      return function () {
        alive = false;
        engineSeq++;
        settingsSeq++;
        off();
      };
    }
  };
})();
