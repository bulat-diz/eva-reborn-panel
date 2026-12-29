/* EVA Control Center — главный экран v2: сфера состояния, режим, громкость, плеер и избранное. */
(function () {
  'use strict';
  var NS = window.EVA = window.EVA || {};
  var ui = NS.ui;
  var api = NS.api;
  var el = ui.el;
  var icon = ui.icon;
  var player = NS.player;

  var STATE_INFO = {
    idle: { label: 'Ожидание', hint: 'EVA готова к команде.' },
    listening: { label: 'Слушает', hint: 'Микрофон активен: EVA слушает.' },
    thinking: { label: 'Думает', hint: 'EVA обрабатывает запрос.' },
    speaking: { label: 'Говорит', hint: 'EVA озвучивает ответ.' },
    music: { label: 'Воспроизводит музыку', hint: 'Сейчас играет музыка.' },
    offline: { label: 'Нет соединения', hint: 'Панель EVA недоступна. Данные не обновляются.' },
    error: { label: 'Ошибка', hint: 'Голосовой движок сообщил об ошибке.' },
    pending: { label: 'Подключение…', hint: 'Запрашиваем данные панели.' }
  };

  var MODE_LABELS = { alice: 'Алиса', eva: 'Ева' };

  function deriveState(online, dashboard) {
    if (!online || !dashboard || typeof dashboard !== 'object') return 'offline';
    var voice = dashboard.voice_state;
    if (voice === 'listening' || voice === 'thinking' || voice === 'speaking' || voice === 'error') return voice;
    var audio = dashboard.audio;
    if (audio && audio.kind === 'music' && audio.playing) return 'music';
    return 'idle';
  }

  function stationName(station) {
    if (!station) return '';
    if (typeof station === 'string') return station;
    if (typeof station === 'object') return station.name ? String(station.name) : (station.title ? String(station.title) : '');
    return '';
  }

  function stationMeta(station) {
    var parts = [];
    if (!station || typeof station !== 'object') return '';
    if (station.country) parts.push(String(station.country));
    if (Array.isArray(station.tags)) {
      var tags = station.tags.map(function (tag) { return String(tag); }).filter(Boolean);
      if (tags.length) parts.push(tags.slice(0, 3).join(', '));
    } else if (typeof station.tags === 'string' && station.tags.trim()) {
      parts.push(station.tags.trim());
    }
    return parts.join(' · ');
  }

  NS.sections.home = {
    title: 'Главная',
    icon: 'home',
    mount: function (root, opts) {
      var alive = true;
      var navigate = opts && typeof opts.navigate === 'function' ? opts.navigate : function () {};
      var modeBusy = false;
      var favSeq = 0;
      var favorites = [];
      var lastVolume = null;

      // ===== Сфера и состояние =====
      var orb = el('div', {
        class: 'orb',
        attrs: { role: 'img', 'aria-label': 'Состояние ассистента EVA: подключение' }
      },
        el('span', { class: 'orb__halo', attrs: { 'aria-hidden': 'true' } }),
        el('span', { class: 'orb__ring orb__ring--a', attrs: { 'aria-hidden': 'true' } }),
        el('span', { class: 'orb__ring orb__ring--b', attrs: { 'aria-hidden': 'true' } }),
        el('span', { class: 'orb__ring orb__ring--c', attrs: { 'aria-hidden': 'true' } }),
        el('span', { class: 'orb__core', attrs: { 'aria-hidden': 'true' } }),
        el('span', { class: 'orb__sheen', attrs: { 'aria-hidden': 'true' } }),
        el('span', { class: 'orb__bars', attrs: { 'aria-hidden': 'true' } }, el('i'), el('i'), el('i'), el('i'), el('i'))
      );
      var connBadgeText = el('span', { text: 'Проверка…' });
      var connBadge = el('span', { class: 'pill pill--neutral' }, el('span', { class: 'status-dot' }), connBadgeText);
      var stateLabel = el('h2', { class: 'state-label', attrs: { id: 'state-label', role: 'status', 'aria-live': 'polite' }, text: 'Подключение…' });
      var stateHint = el('p', { class: 'state-hint', text: 'Запрашиваем данные панели.' });

      // ===== Режим =====
      var aliceBtn = el('button', { type: 'button', class: 'segmented__btn', attrs: { 'aria-pressed': 'false' } }, icon('mic', 18), el('span', { text: 'Алиса' }));
      var evaBtn = el('button', { type: 'button', class: 'segmented__btn', attrs: { 'aria-pressed': 'false' } }, icon('sparkles', 18), el('span', { text: 'Ева' }));
      var modeGroup = el('div', { class: 'segmented', attrs: { role: 'group', 'aria-label': 'Режим голосового ассистента' } }, aliceBtn, evaBtn);
      var modeNote = el('span', { class: 'hero-control-note', text: '—' });

      // ===== Громкость =====
      var volumeOut = el('output', { class: 'range__value', text: '—' });
      var volumeSlider = el('input', {
        class: 'range home-volume',
        type: 'range',
        min: '0', max: '1', step: '0.05', value: '0.8',
        attrs: { 'aria-label': 'Общая громкость' }
      });

      var hero = el('section', { class: 'card hero home-hero', dataset: { state: 'pending' } },
        el('div', { class: 'hero__orb' }, orb),
        el('div', { class: 'hero__info' },
          el('div', { class: 'hero__pills' }, connBadge),
          el('p', { class: 'hero__eyebrow', text: 'Состояние ассистента' }),
          stateLabel,
          stateHint,
          el('div', { class: 'hero-controls' },
            el('div', { class: 'hero-control' },
              el('span', { class: 'hero-control__label', text: 'Режим' }),
              el('div', { class: 'hero-control__body' }, modeGroup, modeNote)
            ),
            el('div', { class: 'hero-control' },
              el('span', { class: 'hero-control__label', text: 'Громкость' }),
              el('div', { class: 'hero-control__body hero-volume-row' }, volumeSlider, volumeOut)
            )
          )
        )
      );

      // ===== Сейчас играет =====
      var mediaBadge = el('span', { class: 'badge badge--neutral', text: 'Тишина' });
      var mediaTitle = el('h2', { class: 'track-title', text: 'Ничего не играет' });
      var mediaSub = el('p', { class: 'track-artists', text: 'Выберите музыку, радио или подкаст' });
      var mediaStatus = el('p', { class: 'home-media__status', text: '—' });
      var mediaError = el('div', { class: 'alert', hidden: true });
      var toggleBtn = ui.button({ icon: 'play', variant: 'primary', ariaLabel: 'Воспроизвести', title: 'Воспроизвести', disabled: true });
      var prevBtn = ui.button({ icon: 'skip-back', variant: 'ghost', ariaLabel: 'Предыдущий', title: 'Предыдущий', disabled: true });
      var nextBtn = ui.button({ icon: 'skip-forward', variant: 'ghost', ariaLabel: 'Следующий', title: 'Следующий', disabled: true });
      var stopBtn = ui.button({ icon: 'stop', variant: 'ghost', ariaLabel: 'Остановить', title: 'Остановить', disabled: true });
      var mediaActions = el('div', { class: 'home-media__actions' }, prevBtn, toggleBtn, nextBtn, stopBtn);
      var mediaCard = el('section', { class: 'card home-media' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('music', 18), el('span', { text: 'Сейчас играет' })),
          mediaBadge
        ),
        mediaError,
        el('div', { class: 'home-media__main' }, mediaTitle, mediaSub, mediaStatus),
        mediaActions
      );

      // ===== Избранные станции =====
      var favList = el('div', { class: 'home-fav-list' });
      var favCount = el('span', { class: 'badge badge--neutral', text: '0' });
      var openFavoritesBtn = ui.button({ label: 'Все', icon: 'chevron-right', variant: 'ghost', className: 'btn--sm', ariaLabel: 'Открыть все избранные станции' });
      openFavoritesBtn.addEventListener('click', function () { navigate('music', 'favorites'); });
      var favoritesCard = el('section', { class: 'card home-favorites' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('heart', 18), el('span', { text: 'Избранное' })),
          el('div', { class: 'home-favorites__head' }, favCount, openFavoritesBtn)
        ),
        favList
      );

      // ===== Нейросеть =====
      var AI_NAMES = {
        deepseek: 'DeepSeek',
        pollinations: 'Pollinations',
        openrouter: 'OpenRouter',
        groq: 'Groq',
        gemini: 'Gemini',
        cloudflare: 'Cloudflare',
        aihorde: 'AI Horde'
      };
      var aiModelValue = el('span', { class: 'kv__v', text: '—' });
      var aiLastValue = el('span', { class: 'kv__v', text: '—' });
      var aiOpenBtn = ui.button({ label: 'Открыть', icon: 'chevron-right', variant: 'ghost', className: 'btn--sm', ariaLabel: 'Открыть настройки нейросети' });
      aiOpenBtn.addEventListener('click', function () { navigate('eva', 'intellect'); });
      var aiCard = el('section', { class: 'card home-ai' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('sparkles', 18), el('span', { text: 'Нейросеть' })),
          aiOpenBtn
        ),
        el('div', { class: 'kv-list' },
          el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Используется' }), aiModelValue),
          el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Последний ответ' }), aiLastValue)
        )
      );

      root.appendChild(el('div', { class: 'view-head' },
        el('div', null,
          el('h1', { class: 'view-title', text: 'Главная' }),
          el('p', { class: 'view-sub', text: 'EVA, музыка и любимые станции — всё необходимое на одном экране.' })
        )
      ));
      root.appendChild(el('div', { class: 'home-v2' }, hero, el('div', { class: 'home-v2__side' }, mediaCard, aiCard, favoritesCard)));

      // ================= Режим =================
      function dashboard() {
        return NS.store && NS.store.dashboard && typeof NS.store.dashboard === 'object' ? NS.store.dashboard : null;
      }

      function currentMode() {
        var dash = dashboard();
        return dash && dash.assistant_mode ? String(dash.assistant_mode) : '';
      }

      function modeDisabled() {
        var dash = dashboard();
        var modules = dash && dash.modules && typeof dash.modules === 'object' ? dash.modules : null;
        return !(NS.store && NS.store.online) || !!(modules && modules.voice === false);
      }

      function refreshModeUI() {
        var mode = currentMode();
        var disabled = modeDisabled() || modeBusy;
        [[aliceBtn, 'alice'], [evaBtn, 'eva']].forEach(function (pair) {
          var active = pair[1] === mode;
          pair[0].classList.toggle('is-active', active);
          pair[0].setAttribute('aria-pressed', active ? 'true' : 'false');
          pair[0].disabled = disabled;
        });
        var note = mode ? 'Сейчас: ' + (MODE_LABELS[mode] || mode) : 'Нет данных о режиме';
        var dash = dashboard();
        var modules = dash && dash.modules && typeof dash.modules === 'object' ? dash.modules : null;
        if (modules && modules.voice === false) note = 'Модуль «Голос» отключён';
        else if (!(NS.store && NS.store.online)) note = 'Нет связи с панелью';
        else if (modeBusy) note = 'Переключаем…';
        modeNote.textContent = note;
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

      // ================= Громкость =================
      function currentMediaInfo() {
        var online = !!(NS.store && NS.store.online && NS.store.dashboard);
        return player ? player.info(online ? NS.store.dashboard : null) : null;
      }

      function syncVolume(info) {
        var value = info && typeof info.volume === 'number' ? info.volume : null;
        var online = !!(NS.store && NS.store.online);
        if (value === null) {
          volumeSlider.disabled = true;
          volumeOut.textContent = '—';
          return;
        }
        lastVolume = value;
        if (document.activeElement !== volumeSlider) volumeSlider.value = String(value);
        volumeOut.textContent = ui.formatVolume(value);
        volumeSlider.disabled = !online;
      }

      volumeSlider.addEventListener('input', function () {
        volumeOut.textContent = ui.formatVolume(Number(volumeSlider.value));
      });
      volumeSlider.addEventListener('change', function () {
        var value = Number(volumeSlider.value);
        if (!isFinite(value) || !player) return;
        var previous = lastVolume;
        player.setVolume(value).then(function () {
          if (!alive) return;
          lastVolume = Math.max(0, Math.min(1, value));
          if (NS.app && typeof NS.app.retryNow === 'function') NS.app.retryNow();
        }).catch(function (err) {
          if (!alive) return;
          ui.toast((err && err.message) || 'Не удалось изменить громкость.', 'error');
          if (previous !== null) {
            lastVolume = previous;
            volumeSlider.value = String(previous);
            volumeOut.textContent = ui.formatVolume(previous);
          }
        });
      });

      // ================= Плеер =================
      function setMediaIcon(iconName) {
        ui.clear(toggleBtn);
        toggleBtn.appendChild(icon(iconName, 18));
      }

      function renderMedia(info) {
        if (!info) {
          mediaBadge.textContent = 'Тишина';
          mediaBadge.className = 'badge badge--neutral';
          mediaTitle.textContent = 'Нет связи';
          mediaSub.textContent = 'Данные панели недоступны';
          mediaStatus.textContent = '';
          mediaError.hidden = true;
          toggleBtn.disabled = true;
          prevBtn.disabled = true;
          nextBtn.disabled = true;
          stopBtn.disabled = true;
          prevBtn.hidden = true;
          nextBtn.hidden = true;
          setMediaIcon('play');
          toggleBtn.setAttribute('aria-label', 'Воспроизвести');
          toggleBtn.title = 'Воспроизвести';
          return;
        }
        var hasError = !!info.error;
        mediaBadge.textContent = info.kindLabel;
        mediaBadge.className = 'badge ' + (hasError ? 'badge--bad' : info.playing ? 'badge--ok' : info.paused ? 'badge--warn' : 'badge--neutral');
        mediaTitle.textContent = info.title;
        mediaSub.textContent = info.subtitle || '—';
        mediaStatus.textContent = info.status;
        if (hasError) ui.showAlert(mediaError, info.error, 'warn');
        else mediaError.hidden = true;

        var playable = info.kind === 'music' || info.kind === 'radio' || info.kind === 'podcast';
        var skip = info.kind === 'music' || info.kind === 'radio';
        prevBtn.hidden = !skip;
        nextBtn.hidden = !skip;
        toggleBtn.disabled = !info.canToggle;
        prevBtn.disabled = !info.canSkip;
        nextBtn.disabled = !info.canSkip;
        stopBtn.disabled = !info.canStop;
        if (info.playing) {
          setMediaIcon('pause');
          toggleBtn.setAttribute('aria-label', 'Пауза');
          toggleBtn.title = 'Пауза';
        } else {
          setMediaIcon('play');
          toggleBtn.setAttribute('aria-label', 'Продолжить');
          toggleBtn.title = 'Продолжить';
        }
        if (!playable) {
          toggleBtn.setAttribute('aria-label', 'Воспроизвести');
          toggleBtn.title = 'Воспроизвести';
        }
      }

      function mediaTask(btn, task) {
        ui.withBusy(btn, function () {
          var info = currentMediaInfo();
          if (!info) {
            ui.toast('Нет связи с панелью EVA.', 'error');
            return undefined;
          }
          return task(info).then(function () {
            if (NS.app && typeof NS.app.retryNow === 'function') return NS.app.retryNow();
            return undefined;
          }).catch(function (err) {
            if (alive) ui.toast((err && err.message) || 'Не удалось выполнить действие.', 'error');
          });
        });
      }

      toggleBtn.addEventListener('click', function () {
        mediaTask(toggleBtn, function (info) { return player.toggle(info); });
      });
      prevBtn.addEventListener('click', function () {
        mediaTask(prevBtn, function (info) { return player.skip(info, 'previous'); });
      });
      nextBtn.addEventListener('click', function () {
        mediaTask(nextBtn, function (info) { return player.skip(info, 'next'); });
      });
      stopBtn.addEventListener('click', function () {
        mediaTask(stopBtn, function (info) { return player.stop(info); });
      });

      // ================= Избранное =================
      function renderFavorites() {
        ui.clear(favList);
        favCount.textContent = String(favorites.length);
        if (!favorites.length) {
          favList.appendChild(ui.emptyState('В избранном пока нет станций. Добавьте их в разделе «Музыка».', 'heart'));
          var radioBtn = ui.button({ label: 'Открыть радио', icon: 'radio', variant: 'soft' });
          radioBtn.addEventListener('click', function () { navigate('music', 'radio'); });
          favList.appendChild(el('div', { class: 'form-actions' }, radioBtn));
          return;
        }
        var dash = dashboard();
        var modules = dash && dash.modules && typeof dash.modules === 'object' ? dash.modules : null;
        var radioOff = !!(modules && modules.radio === false);
        var limit = 6;
        favorites.slice(0, limit).forEach(function (station) {
          if (!station || typeof station !== 'object') return;
          var id = station.id === undefined || station.id === null ? '' : String(station.id);
          var name = stationName(station) || 'Без названия';
          var meta = stationMeta(station);
          var playBtn = ui.button({ icon: 'play', variant: 'soft', ariaLabel: 'Включить ' + name, title: 'Включить', className: 'btn--icon', disabled: radioOff || !id });
          playBtn.addEventListener('click', function () {
            ui.withBusy(playBtn, async function () {
              try {
                await api.post('/radio/play', { station_id: id, name: name });
                if (!alive) return;
                ui.toast('Включаем: ' + name, 'success');
                if (NS.app && typeof NS.app.retryNow === 'function') await NS.app.retryNow();
              } catch (err) {
                if (alive) ui.toast((err && err.message) || 'Не удалось включить станцию.', 'error');
              }
            });
          });
          favList.appendChild(el('div', { class: 'fav-item' },
            el('div', { class: 'fav-item__main' },
              el('span', { class: 'fav-item__name', text: name }),
              meta ? el('span', { class: 'fav-item__meta', text: meta }) : null
            ),
            playBtn
          ));
        });
        if (favorites.length > limit) {
          favList.appendChild(el('p', { class: 'fav-more', text: 'Показаны первые ' + limit + ' из ' + favorites.length + '. Откройте «Все», чтобы увидеть остальные.' }));
        }
      }

      async function loadFavorites(showSkeleton) {
        var seq = ++favSeq;
        if (showSkeleton) {
          ui.clear(favList);
          favList.appendChild(ui.loadingRow('Загружаем избранное…'));
        }
        try {
          var data = await api.get('/radio/favorites');
          if (!alive || seq !== favSeq) return;
          favorites = ui.asList(data, ['favorites', 'stations']).filter(function (station) { return station && typeof station === 'object'; });
          renderFavorites();
        } catch (err) {
          if (!alive || seq !== favSeq) return;
          ui.clear(favList);
          favList.appendChild(ui.notice((err && err.message) || 'Не удалось загрузить избранное.', 'error'));
          var retry = ui.button({ label: 'Повторить', icon: 'refresh', variant: 'soft' });
          retry.addEventListener('click', function () { ui.withBusy(retry, function () { return loadFavorites(true); }).catch(function () {}); });
          favList.appendChild(el('div', { class: 'form-actions' }, retry));
        }
      }

      // ================= Обновление =================
      function apply(detail) {
        detail = detail || {};
        var online = detail.online === true;
        var dash = detail.dashboard && typeof detail.dashboard === 'object' ? detail.dashboard : null;
        var pending = detail.pending === true && !online;
        var stateKey = pending ? 'pending' : deriveState(online, dash);
        var info = STATE_INFO[stateKey] || STATE_INFO.offline;

        orb.dataset.state = stateKey;
        hero.dataset.state = stateKey;
        var orbLabel = 'Состояние ассистента EVA: ' + info.label;
        if (orb.getAttribute('aria-label') !== orbLabel) orb.setAttribute('aria-label', orbLabel);
        if (stateLabel.textContent !== info.label) stateLabel.textContent = info.label;
        var hint = info.hint;
        if (stateKey === 'error' && dash && dash.audio && typeof dash.audio.error === 'string' && dash.audio.error.trim()) {
          hint = 'Голосовой движок сообщил об ошибке: ' + dash.audio.error.trim();
        } else if (stateKey === 'offline' && !pending && typeof detail.error === 'string' && detail.error.trim()) {
          hint = detail.error.trim();
        }
        if (stateHint.textContent !== hint) stateHint.textContent = hint;

        connBadge.className = 'pill ' + (pending ? 'pill--neutral' : online ? 'pill--ok' : 'pill--bad');
        var badgeText = pending ? 'Проверка…' : online ? 'Соединение установлено' : 'Нет соединения';
        if (connBadgeText.textContent !== badgeText) connBadgeText.textContent = badgeText;

        var mediaInfo = online && dash && player ? player.info(dash) : null;
        renderMedia(mediaInfo);
        syncVolume(mediaInfo);
        refreshModeUI();

        var ai = online && dash && dash.ai && typeof dash.ai === 'object' ? dash.ai : null;
        if (ai) {
          var aiProvider = ai.last_provider || ai.provider || '';
          var aiModel = ai.last_model || ai.model || '';
          var aiName = AI_NAMES[aiProvider] || aiProvider || '—';
          aiModelValue.textContent = aiProvider || aiModel ? aiName + ' · ' + (aiModel || '—') : '—';
          aiLastValue.textContent = ai.last_at ? ui.formatDateTime(ai.last_at) : 'Ещё не было';
        } else {
          aiModelValue.textContent = online ? '—' : 'Нет связи';
          aiLastValue.textContent = '—';
        }
      }

      var off = NS.on('eva:dashboard', function (event) { if (alive) apply(event.detail); });
      var store = NS.store || {};
      apply({ online: store.online, dashboard: store.dashboard, pending: store.pending, error: store.error });
      loadFavorites(true);

      return function () {
        alive = false;
        favSeq++;
        off();
      };
    }
  };
})();
