/* EVA Control Center — внутренний модуль «YouTube Music»: состояние ytm-alice, очередь, поиск и громкость. */
(function () {
  'use strict';
  var NS = window.EVA = window.EVA || {};
  var ui = NS.ui;
  var api = NS.api;
  var el = ui.el;
  var icon = ui.icon;

  var STATUS_LABELS = { playing: 'Играет', paused: 'Пауза', stopped: 'Остановлено', idle: 'Ожидание' };

  function field(labelText, control, hint) {
    return el('label', { class: 'field' },
      el('span', { class: 'field__label', text: labelText }),
      control,
      hint ? el('span', { class: 'field__hint', text: hint }) : null
    );
  }

  function artistsText(value) {
    if (Array.isArray(value)) {
      return value.map(function (a) {
        if (typeof a === 'string' || typeof a === 'number') return String(a);
        if (a && typeof a === 'object') return a.name ? String(a.name) : (a.title ? String(a.title) : '');
        return '';
      }).filter(Boolean).join(', ');
    }
    if (value && typeof value === 'object') return value.name ? String(value.name) : '';
    if (typeof value === 'string' || typeof value === 'number') return String(value);
    return '';
  }

  function safeHttpUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
      var url = new URL(value.trim());
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
      return url.href;
    } catch (e) {
      return '';
    }
  }

  function trackTitle(track) {
    if (!track || typeof track !== 'object') return '';
    if (track.title) return String(track.title);
    if (track.name) return String(track.name);
    return '';
  }

  function setBtnDisabled(btn, disabled) {
    if (btn.getAttribute('aria-busy') === 'true') return;
    btn.disabled = !!disabled;
  }

  NS.sections.ytmusic = {
    title: 'YouTube Music',
    icon: 'music',
    mount: function (root, mountOptions) {
      var embedded = !!(mountOptions && mountOptions.embedded);
      var alive = true;
      var musicState = null;
      var pollTimer = null;
      var stateSeq = 0;
      var searchSeq = 0;
      var lastVolume = null;
      var lastCoverUrl = null;

      var moduleAlert = el('div', { class: 'alert', hidden: true });

      // ===== Сейчас играет =====
      var statusBadge = el('span', { class: 'badge badge--neutral', text: 'Состояние: —' });
      var musicError = el('div', { class: 'alert', hidden: true });
      var coverBox = el('div', { class: 'cover' });
      var trackTitleNode = el('h2', { class: 'track-title', text: 'Ничего не играет' });
      var trackArtistsNode = el('p', { class: 'track-artists', text: '—' });
      var progressFill = el('span', { class: 'progress__fill' });
      var progressBar = el('div', { class: 'progress', attrs: { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' } }, progressFill);
      var positionText = el('span', { class: 'track-time', text: '0:00' });
      var durationText = el('span', { class: 'track-time', text: '0:00' });
      var announceNode = el('p', { class: 'field__hint', hidden: true });

      var toggleIcon = el('span', { class: 'btn__icon', attrs: { 'aria-hidden': 'true' } }, icon('play', 18));
      var toggleLabel = el('span', { text: 'Пауза' });
      var toggleBtn = el('button', { type: 'button', class: 'btn btn--soft', disabled: true }, toggleIcon, toggleLabel);
      var stopBtn = ui.button({ label: 'Стоп', icon: 'stop', variant: 'ghost', disabled: true });
      var prevBtn = ui.button({ label: 'Предыдущая', icon: 'skip-back', variant: 'ghost', disabled: true });
      var nextBtn = ui.button({ label: 'Следующая', icon: 'skip-forward', variant: 'ghost', disabled: true });

      var nowCard = el('section', { class: 'card music-now' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('music', 18), el('span', { text: 'Сейчас играет' })),
          statusBadge
        ),
        musicError,
        el('div', { class: 'music-now__body' },
          coverBox,
          el('div', { class: 'music-now__info' },
            trackTitleNode,
            trackArtistsNode,
            el('div', { class: 'track-progress' }, progressBar, el('div', { class: 'track-times' }, positionText, durationText)),
            announceNode,
            el('div', { class: 'btn-row' }, toggleBtn, stopBtn, prevBtn, nextBtn)
          )
        )
      );

      // ===== Очередь =====
      var queueBox = el('div', { class: 'queue-list' });
      var queueCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('list', 18), el('span', { text: 'Очередь' }))
        ),
        queueBox
      );

      // ===== Громкость =====
      var volOut = el('output', { class: 'range__value', text: '—' });
      var volSlider = el('input', { class: 'range', type: 'range', min: '0', max: '1', step: '0.05', value: '0.8', attrs: { 'aria-label': 'Общая громкость' } });
      var volHint = el('p', { class: 'field__hint', text: 'Громкость появится после обновления состояния панели.' });
      var volumeCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('volume', 18), el('span', { text: 'Громкость' }))
        ),
        el('label', { class: 'field' },
          el('span', { class: 'field__label' }, el('span', { text: 'Общая громкость (master)' }), volOut),
          volSlider
        ),
        volHint
      );

      // ===== Поиск =====
      var searchInput = el('input', {
        class: 'input',
        type: 'search',
        autocomplete: 'off',
        spellcheck: false,
        placeholder: 'Название трека или исполнитель',
        attrs: { 'aria-label': 'Поиск музыки' }
      });
      var searchBtn = ui.button({ label: 'Найти', icon: 'search', variant: 'primary', type: 'submit' });
      var playQueryBtn = ui.button({ label: 'Включить по запросу', icon: 'play', variant: 'soft' });
      var searchMsg = el('div', { class: 'alert', hidden: true });
      var searchResultsBox = el('div', { class: 'search-results' });
      var searchForm = el('form', { class: 'form-stack', novalidate: true },
        field('Поиск или запрос для воспроизведения', searchInput),
        el('div', { class: 'form-actions' }, searchBtn, playQueryBtn),
        searchMsg
      );
      var searchCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('search', 18), el('span', { text: 'Поиск музыки' }))
        ),
        el('p', { class: 'card__sub', text: 'Поиск и воспроизведение идут через ytm-alice. Запуск музыки останавливает радио и подкасты.' }),
        searchForm,
        searchResultsBox
      );

      // ===== Шапка =====
      var refreshBtn = ui.button({ label: 'Обновить', icon: 'refresh', variant: 'soft' });
      if (embedded) {
        root.appendChild(el('div', { class: 'tab-actions' }, refreshBtn));
      } else {
        root.appendChild(el('div', { class: 'view-head' },
          el('div', null,
            el('h1', { class: 'view-title', text: 'YouTube Music' }),
            el('p', { class: 'view-sub', text: 'Текущий трек, очередь, поиск и громкость.' })
          ),
          el('div', { class: 'view-actions' }, refreshBtn)
        ));
      }
      root.appendChild(moduleAlert);
      root.appendChild(el('div', { class: 'music-layout' },
        el('div', { class: 'music-main' }, nowCard, searchCard),
        el('div', { class: 'music-side' }, queueCard, volumeCard)
      ));

      function renderCover(current) {
        var coverUrl = current && typeof current.thumbnail_url === 'string' ? safeHttpUrl(current.thumbnail_url) : '';
        if (coverUrl === lastCoverUrl && coverBox.firstChild) return;
        lastCoverUrl = coverUrl;
        ui.clear(coverBox);
        var placeholder = el('div', { class: 'cover__placeholder' }, icon('music', 34));
        coverBox.appendChild(placeholder);
        if (!coverUrl) return;
        var img = el('img', {
          class: 'cover__img',
          src: coverUrl,
          alt: 'Обложка: ' + (current.title ? String(current.title) : 'трек'),
          loading: 'lazy',
          decoding: 'async',
          referrerpolicy: 'no-referrer',
          hidden: true
        });
        img.addEventListener('load', function () {
          if (!img.isConnected) return;
          img.hidden = false;
          placeholder.hidden = true;
        });
        img.addEventListener('error', function () {
          img.remove();
          placeholder.hidden = false;
        });
        coverBox.appendChild(img);
      }

      function renderNow() {
        var s = musicState && typeof musicState === 'object' ? musicState : null;
        var current = s && s.current && typeof s.current === 'object' ? s.current : null;
        var status = s && s.status !== undefined && s.status !== null ? String(s.status) : '';
        var statusLabel = STATUS_LABELS[status] || status || '—';
        statusBadge.textContent = 'Состояние: ' + (statusLabel || '—');
        statusBadge.className = 'badge ' + (status === 'playing' ? 'badge--ok' : status === 'paused' ? 'badge--warn' : 'badge--neutral');

        var title = current ? trackTitle(current) : '';
        var artists = current ? artistsText(current.artists) : '';
        trackTitleNode.textContent = title || 'Ничего не играет';
        trackArtistsNode.textContent = artists || (current ? 'Исполнитель не указан' : '—');

        var position = s && typeof s.position_ms === 'number' && isFinite(s.position_ms) ? Math.max(0, s.position_ms) : 0;
        var duration = current && typeof current.duration_ms === 'number' && isFinite(current.duration_ms) ? Math.max(0, current.duration_ms) : 0;
        positionText.textContent = ui.formatClockMs(position);
        durationText.textContent = duration > 0 ? ui.formatClockMs(duration) : '0:00';
        var progress = duration > 0 ? ui.clamp(position / duration * 100, 0, 100) : 0;
        progressFill.style.width = (isFinite(progress) ? progress : 0) + '%';
        if (duration > 0) progressBar.setAttribute('aria-valuenow', String(Math.round(progress)));
        else progressBar.removeAttribute('aria-valuenow');

        if (s && typeof s.announce === 'string' && s.announce.trim()) {
          announceNode.textContent = s.announce.trim();
          announceNode.hidden = false;
        } else {
          announceNode.hidden = true;
        }
        if (s && typeof s.error === 'string' && s.error.trim()) {
          ui.showAlert(musicError, s.error.trim(), 'warn');
        }

        var playing = status === 'playing';
        var paused = status === 'paused';
        if (playing) {
          ui.clear(toggleIcon); toggleIcon.appendChild(icon('pause', 18));
          toggleLabel.textContent = 'Пауза';
        } else if (paused) {
          ui.clear(toggleIcon); toggleIcon.appendChild(icon('play', 18));
          toggleLabel.textContent = 'Продолжить';
        } else {
          ui.clear(toggleIcon); toggleIcon.appendChild(icon('play', 18));
          toggleLabel.textContent = 'Пауза';
        }
        var hasTrack = !!current;
        setBtnDisabled(toggleBtn, !(playing || paused));
        setBtnDisabled(stopBtn, !(playing || paused || hasTrack));
        setBtnDisabled(prevBtn, !s || (!hasTrack && !(s.queue && s.queue.length)));
        setBtnDisabled(nextBtn, !s || (!hasTrack && !(s.queue && s.queue.length)));

        renderCover(current);
      }

      function renderQueue() {
        ui.clear(queueBox);
        var s = musicState && typeof musicState === 'object' ? musicState : null;
        var queue = s && Array.isArray(s.queue) ? s.queue : [];
        if (!queue.length) {
          queueBox.appendChild(ui.emptyState('Очередь пуста.', 'list'));
          return;
        }
        var currentIndex = s && typeof s.index === 'number' ? s.index : -1;
        queue.forEach(function (track, i) {
          if (!track || typeof track !== 'object') return;
          var title = trackTitle(track) || 'Без названия';
          var artists = artistsText(track.artists);
          var isCurrent = i === currentIndex;
          var meta = [];
          if (artists) meta.push(artists);
          if (typeof track.duration_ms === 'number' && isFinite(track.duration_ms) && track.duration_ms > 0) {
            meta.push(ui.formatClockMs(track.duration_ms));
          }
          queueBox.appendChild(el('div', { class: 'queue-item' + (isCurrent ? ' is-current' : '') },
            el('span', { class: 'queue-item__index', text: String(i + 1) }),
            el('div', { class: 'queue-item__main' },
              el('span', { class: 'queue-item__title', text: title }),
              meta.length ? el('span', { class: 'queue-item__meta', text: meta.join(' · ') }) : null
            ),
            isCurrent ? el('span', { class: 'badge badge--accent', text: 'Сейчас' }) : null
          ));
        });
      }

      async function refreshState() {
        var seq = ++stateSeq;
        try {
          var data = await api.get('/music/state');
          if (!alive || seq !== stateSeq) return;
          musicState = data && typeof data === 'object' ? data : null;
          ui.showAlert(musicError, '', 'info');
          renderNow();
          renderQueue();
        } catch (err) {
          if (!alive || seq !== stateSeq) return;
          musicState = null;
          renderNow();
          renderQueue();
          ui.showAlert(musicError, err.message || 'Музыкальный мост недоступен.', 'error');
        }
      }

      // ===== Управление =====
      toggleBtn.addEventListener('click', function () {
        var s = musicState;
        if (!s) return;
        var status = String(s.status || '');
        if (status !== 'playing' && status !== 'paused') return;
        ui.withBusy(toggleBtn, async function () {
          try {
            await api.post(status === 'playing' ? '/music/pause' : '/music/resume', {});
            await refreshState();
          } catch (err) {
            if (alive) ui.showAlert(musicError, err.message || 'Не удалось изменить состояние музыки.', 'error');
          }
        });
      });

      function control(endpoint, btn) {
        btn.addEventListener('click', function () {
          ui.withBusy(btn, async function () {
            try {
              await api.post(endpoint, {});
              await refreshState();
            } catch (err) {
              if (alive) ui.showAlert(musicError, err.message || 'Команда музыки не выполнена.', 'error');
            }
          });
        });
      }
      control('/music/stop', stopBtn);
      control('/music/next', nextBtn);
      control('/music/previous', prevBtn);

      function playQuery(query, btn, sourceMsg) {
        var value = query.trim();
        if (!value) {
          ui.showAlert(searchMsg, 'Введите название трека или исполнителя.', 'warn');
          searchInput.focus();
          return;
        }
        ui.withBusy(btn, async function () {
          try {
            await api.post('/music/play', { query: value });
            if (!alive) return;
            if (sourceMsg) ui.showAlert(searchMsg, 'Команда воспроизведения отправлена.', 'success');
            await refreshState();
          } catch (err) {
            if (alive) ui.showAlert(searchMsg, err.message || 'Не удалось включить музыку.', 'error');
          }
        });
      }

      playQueryBtn.addEventListener('click', function () { playQuery(searchInput.value, playQueryBtn, false); });
      searchForm.addEventListener('submit', function (event) {
        event.preventDefault();
        runSearch();
      });

      function resultQuery(item) {
        if (typeof item === 'string' || typeof item === 'number') return String(item);
        if (!item || typeof item !== 'object') return '';
        var title = trackTitle(item);
        var artists = artistsText(item.artists !== undefined ? item.artists : (item.artist !== undefined ? item.artist : (item.channel !== undefined ? item.channel : item.uploader)));
        return (title + ' ' + artists).trim();
      }

      function renderSearchResults(items) {
        ui.clear(searchResultsBox);
        if (!items.length) {
          searchResultsBox.appendChild(ui.emptyState('Ничего не найдено. Попробуйте изменить запрос.', 'search'));
          return;
        }
        searchResultsBox.appendChild(el('p', { class: 'muted small', text: 'Найдено: ' + items.length + '. Выберите трек для воспроизведения.' }));
        items.forEach(function (item) {
          var query = resultQuery(item);
          if (!query) return;
          var object = item && typeof item === 'object' ? item : {};
          var title = trackTitle(object) || query;
          var artists = artistsText(object.artists !== undefined ? object.artists : (object.artist !== undefined ? object.artist : object.channel));
          var meta = [];
          if (artists) meta.push(artists);
          if (typeof object.duration_ms === 'number' && isFinite(object.duration_ms)) meta.push(ui.formatClockMs(object.duration_ms));
          else if (typeof object.duration === 'number' && isFinite(object.duration)) meta.push(ui.formatClockMs(object.duration < 1000 ? object.duration * 1000 : object.duration));
          var playBtn = ui.button({ label: 'Играть', icon: 'play', variant: 'soft' });
          playBtn.addEventListener('click', function () { playQuery(query, playBtn, true); });
          searchResultsBox.appendChild(el('article', { class: 'search-result' },
            el('div', { class: 'search-result__main' },
              el('h3', { class: 'search-result__title', text: title }),
              meta.length ? el('p', { class: 'search-result__meta', text: meta.join(' · ') }) : null
            ),
            el('div', { class: 'search-result__actions' }, playBtn)
          ));
        });
      }

      async function runSearch() {
        var query = searchInput.value.trim();
        if (!query) {
          ui.showAlert(searchMsg, 'Введите поисковый запрос.', 'warn');
          searchInput.focus();
          return;
        }
        var seq = ++searchSeq;
        ui.showAlert(searchMsg, 'Ищем треки…', 'info');
        ui.clear(searchResultsBox);
        searchResultsBox.appendChild(ui.loadingRow('Поиск…'));
        try {
          var data = await api.post('/music/search', { query: query });
          if (!alive || seq !== searchSeq) return;
          var items = ui.asList(data, ['results', 'items', 'tracks', 'songs', 'data']);
          searchMsg.hidden = true;
          renderSearchResults(items);
        } catch (err) {
          if (!alive || seq !== searchSeq) return;
          ui.showAlert(searchMsg, err.message || 'Поиск музыки не удался.', 'error');
          ui.clear(searchResultsBox);
          searchResultsBox.appendChild(ui.emptyState('Поиск недоступен. Проверьте ytm-alice и повторите попытку.', 'music'));
        }
      }

      // ===== Громкость =====
      function syncVolume() {
        var dash = NS.store && NS.store.dashboard;
        var audio = dash && dash.audio && typeof dash.audio === 'object' ? dash.audio : null;
        var v = audio ? audio.volume : undefined;
        if (typeof v === 'number' && isFinite(v)) {
          lastVolume = ui.clamp(v, 0, 1);
          volSlider.disabled = false;
          volHint.textContent = 'Общая громкость ytm-alice. Значение синхронизируется с панелью.';
          if (document.activeElement !== volSlider) {
            volSlider.value = String(lastVolume);
            volOut.textContent = ui.formatVolume(lastVolume);
          }
        } else {
          volSlider.disabled = true;
          volOut.textContent = '—';
          volHint.textContent = 'Громкость появится после обновления состояния панели.';
        }
      }

      volSlider.addEventListener('input', function () {
        volOut.textContent = ui.formatVolume(Number(volSlider.value));
      });
      volSlider.addEventListener('change', function () {
        var volume = Number(volSlider.value);
        if (!isFinite(volume)) return;
        api.post('/music/volume', { volume: volume }).then(function () {
          if (!alive) return;
          lastVolume = ui.clamp(volume, 0, 1);
          if (NS.app && typeof NS.app.retryNow === 'function') NS.app.retryNow();
        }).catch(function (err) {
          if (!alive) return;
          ui.toast(err.message || 'Не удалось изменить громкость.', 'error');
          if (typeof lastVolume === 'number') {
            volSlider.value = String(lastVolume);
            volOut.textContent = ui.formatVolume(lastVolume);
          }
        });
      });

      refreshBtn.addEventListener('click', function () {
        ui.withBusy(refreshBtn, function () { return refreshState(); }).catch(function () {});
      });

      function updateDashboardBits() {
        var dash = NS.store && NS.store.dashboard;
        var modules = dash && dash.modules && typeof dash.modules === 'object' ? dash.modules : null;
        if (modules && modules.music === false) {
          ui.showAlert(moduleAlert, 'Модуль «Музыка» отключён в разделе «Настройки → Дополнительно». Команды могут быть недоступны.', 'warn');
        } else {
          moduleAlert.hidden = true;
        }
        syncVolume();
      }
      var off = NS.on('eva:dashboard', updateDashboardBits);

      updateDashboardBits();
      renderNow();
      renderQueue();
      refreshState();
      pollTimer = window.setInterval(function () {
        if (document.hidden) return;
        refreshState();
      }, 3000);

      return function () {
        alive = false;
        stateSeq++;
        searchSeq++;
        if (pollTimer) window.clearInterval(pollTimer);
        off();
      };
    }
  };
})();
