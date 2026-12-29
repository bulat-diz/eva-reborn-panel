/* EVA Control Center — раздел «Радио»: поиск, избранное, воспроизведение, таймер сна, свои потоки. */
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

  function setBtnDisabled(btn, disabled) {
    if (btn.getAttribute('aria-busy') === 'true') return;
    btn.disabled = !!disabled;
  }

  function validHttpUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
      var url = new URL(value.trim());
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
      return url.href;
    } catch (e) {
      return '';
    }
  }

  function stationName(station) {
    if (!station) return '';
    if (typeof station === 'string') return station;
    if (typeof station === 'object') {
      if (station.name) return String(station.name);
      if (station.title) return String(station.title);
    }
    return '';
  }

  function normalizeOptions(data) {
    var list = ui.asList(data, ['tags', 'countries', 'items', 'results']);
    var out = [];
    var seen = {};
    list.forEach(function (item) {
      var value = '';
      var label = '';
      var count = null;
      if (typeof item === 'string' || typeof item === 'number') {
        value = String(item);
        label = value;
      } else if (item && typeof item === 'object') {
        var raw = item.name !== undefined ? item.name : (item.value !== undefined ? item.value : (item.tag !== undefined ? item.tag : (item.country !== undefined ? item.country : item.code)));
        if (raw === undefined || raw === null) return;
        value = String(raw);
        var n = item.stationcount !== undefined ? item.stationcount : (item.count !== undefined ? item.count : item.stations);
        if (n !== undefined && n !== null && isFinite(Number(n))) count = Number(n);
        label = value + (count !== null ? ' (' + count + ')' : '');
      }
      if (!value || seen[value]) return;
      seen[value] = true;
      out.push({ value: value, label: label });
    });
    return out;
  }

  NS.sections.radio = {
    title: 'Радио',
    icon: 'radio',
    mount: function (root, mountOptions) {
      var embedded = !!(mountOptions && mountOptions.embedded);
      var onlyFavorites = !!(mountOptions && mountOptions.only === 'favorites');
      var alive = true;
      var radioState = null;
      var favorites = [];
      var favoritesReady = false;
      var favoritesFailed = false;
      var history = [];
      var currentResults = [];
      var currentResultsTitle = '';
      var filtersLoaded = false;
      var filterOptionsLoaded = false;
      var stateSeq = 0;
      var favSeq = 0;
      var searchSeq = 0;
      var histSeq = 0;
      var pollTimer = null;

      var moduleAlert = el('div', { class: 'alert', hidden: true });

      // ===== Сейчас играет =====
      var nowBadge = el('span', { class: 'badge badge--neutral', text: 'Состояние: —' });
      var nowStation = el('span', { class: 'kv__v', text: '—' });
      var nowTitle = el('span', { class: 'kv__v', text: '—' });
      var nowArtist = el('span', { class: 'kv__v', text: '—' });
      var nowError = el('div', { class: 'alert', hidden: true });
      var toggleIcon = el('span', { class: 'btn__icon', attrs: { 'aria-hidden': 'true' } }, icon('play', 18));
      var toggleLabel = el('span', { text: 'Пауза' });
      var toggleBtn = el('button', { type: 'button', class: 'btn btn--soft', disabled: true }, toggleIcon, toggleLabel);
      var stopBtn = ui.button({ label: 'Стоп', icon: 'stop', variant: 'ghost', disabled: true });
      var prevBtn = ui.button({ label: 'Предыдущая', icon: 'skip-back', variant: 'ghost', disabled: true });
      var nextBtn = ui.button({ label: 'Следующая', icon: 'skip-forward', variant: 'ghost', disabled: true });
      var volOut = el('output', { class: 'range__value', text: '—' });
      var volSlider = el('input', { class: 'range', type: 'range', min: '0', max: '1', step: '0.05', value: '0.8', attrs: { 'aria-label': 'Громкость радио' } });
      var sleepSelect = el('select', { class: 'input select', attrs: { 'aria-label': 'Таймер сна' } });
      [['0', 'Не выключать'], ['15', '15 минут'], ['30', '30 минут'], ['45', '45 минут'], ['60', '1 час'], ['90', '1,5 часа'], ['120', '2 часа']].forEach(function (pair) {
        sleepSelect.appendChild(el('option', { value: pair[0], text: pair[1] }));
      });
      var sleepBtn = ui.button({ label: 'Установить', icon: 'clock', variant: 'soft' });
      var sleepInfo = el('span', { class: 'field__hint', text: 'Таймер сна не установлен.' });

      var nowCard = el('section', { class: 'card radio-now' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('radio', 18), el('span', { text: 'Сейчас в эфире' })),
          nowBadge
        ),
        nowError,
        el('div', { class: 'kv-list' },
          el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Станция' }), nowStation),
          el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Композиция' }), nowTitle),
          el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Исполнитель' }), nowArtist)
        ),
        el('div', { class: 'btn-row' }, toggleBtn, stopBtn, prevBtn, nextBtn),
        el('div', { class: 'radio-controls' },
          el('label', { class: 'field' },
            el('span', { class: 'field__label' }, el('span', { text: 'Громкость' }), volOut),
            volSlider
          ),
          el('div', { class: 'field' },
            el('span', { class: 'field__label', text: 'Таймер сна' }),
            el('div', { class: 'form-inline' }, sleepSelect, sleepBtn),
            sleepInfo
          )
        )
      );

      // ===== Поиск =====
      var qInput = el('input', {
        class: 'input',
        type: 'search',
        autocomplete: 'off',
        spellcheck: false,
        placeholder: 'Название станции или жанр',
        attrs: { 'aria-label': 'Поиск радиостанций' }
      });
      var tagSelect = el('select', { class: 'input select', attrs: { 'aria-label': 'Жанр' } }, el('option', { value: '', text: 'Все жанры' }));
      var countrySelect = el('select', { class: 'input select', attrs: { 'aria-label': 'Страна' } }, el('option', { value: '', text: 'Все страны' }));
      var filterNote = el('p', { class: 'field__hint' });
      var searchInfo = el('span', { class: 'field__hint' });
      var searchBtn = ui.button({ label: 'Найти', icon: 'search', variant: 'primary', type: 'submit' });
      var catalogBtn = ui.button({ label: 'Каталог', icon: 'globe', variant: 'soft' });
      var resultsHead = el('div', { class: 'results-head', hidden: true },
        el('h3', { class: 'results-title' }),
        searchInfo
      );
      var resultsBox = el('div', { class: 'station-list' });
      var searchForm = el('form', { class: 'search-form', novalidate: true },
        el('div', { class: 'search-grid' },
          field('Поиск', qInput),
          field('Жанр', tagSelect),
          field('Страна', countrySelect)
        ),
        filterNote,
        el('div', { class: 'form-actions' }, searchBtn, catalogBtn)
      );
      var searchCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('search', 18), el('span', { text: 'Поиск станций' }))
        ),
        searchForm,
        resultsHead,
        resultsBox
      );

      // ===== Избранное =====
      var favCount = el('span', { class: 'badge badge--neutral', text: '0' });
      var favoritesBox = el('div', { class: 'station-list station-list--compact' });
      var favoritesCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('heart', 18), el('span', { text: 'Избранное' })),
          favCount
        ),
        favoritesBox
      );

      // ===== Свой поток =====
      var customUrl = el('input', {
        class: 'input',
        type: 'url',
        inputmode: 'url',
        autocomplete: 'off',
        spellcheck: false,
        placeholder: 'http://<адрес-потока>'
      });
      var customName = el('input', {
        class: 'input',
        type: 'text',
        autocomplete: 'off',
        placeholder: 'Название (необязательно)'
      });
      var checkResult = el('div', { class: 'alert', hidden: true });
      var checkBtn = ui.button({ label: 'Проверить', icon: 'plug', variant: 'soft' });
      var customPlayBtn = ui.button({ label: 'Включить', icon: 'play', variant: 'primary' });
      var customForm = el('form', { class: 'form-stack', novalidate: true },
        field('URL потока', customUrl, 'Принимаются только публичные http/https-адреса. Проверку выполняет панель EVA.'),
        field('Название', customName),
        el('div', { class: 'form-actions' }, checkBtn, customPlayBtn)
      );
      var customCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('link', 18), el('span', { text: 'Свой поток' }))
        ),
        customForm,
        checkResult
      );

      // ===== История =====
      var historyBox = el('div', { class: 'history-list' });
      var clearHistoryBtn = ui.button({ label: 'Очистить', icon: 'trash', variant: 'ghost' });
      var historyCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('clock', 18), el('span', { text: 'История' })),
          clearHistoryBtn
        ),
        historyBox
      );

      // ===== Шапка =====
      var refreshBtn = ui.button({ label: 'Обновить', icon: 'refresh', variant: 'soft' });
      if (embedded) {
        root.appendChild(el('div', { class: 'tab-actions' }, refreshBtn));
      } else {
        root.appendChild(el('div', { class: 'view-head' },
          el('div', null,
            el('h1', { class: 'view-title', text: 'Радио' }),
            el('p', { class: 'view-sub', text: 'Живой поиск, избранные станции и управление воспроизведением.' })
          ),
          el('div', { class: 'view-actions' }, refreshBtn)
        ));
      }
      root.appendChild(moduleAlert);
      if (onlyFavorites) {
        root.appendChild(el('p', { class: 'card__sub', text: 'Сохранённые станции. Добавить или убрать станцию можно во вкладке «Радио».' }));
        root.appendChild(favoritesCard);
      } else {
        root.appendChild(nowCard);
        root.appendChild(el('div', { class: 'radio-layout' },
          el('div', { class: 'radio-main' }, searchCard),
          el('div', { class: 'radio-side' }, favoritesCard, customCard, historyCard)
        ));
      }

      function stationMeta(station) {
        var parts = [];
        if (station.country) parts.push(String(station.country));
        if (station.codec) parts.push(String(station.codec));
        if (station.bitrate !== undefined && station.bitrate !== null && isFinite(Number(station.bitrate)) && Number(station.bitrate) > 0) {
          parts.push(Math.round(Number(station.bitrate)) + ' кбит/с');
        }
        if (Array.isArray(station.tags)) {
          var tags = station.tags.map(function (t) { return String(t); }).filter(Boolean);
          if (tags.length) parts.push(tags.slice(0, 4).join(', '));
        } else if (typeof station.tags === 'string' && station.tags.trim()) {
          parts.push(station.tags.trim());
        }
        return parts;
      }

      function favoriteFor(stationId) {
        var target = String(stationId);
        for (var i = 0; i < favorites.length; i++) {
          var fav = favorites[i];
          if (fav && typeof fav === 'object' && String(fav.id) === target) return fav;
          if (typeof fav === 'string' && fav === target) return fav;
        }
        return null;
      }

      function showNowError(err) {
        ui.showAlert(nowError, (err && err.message) || 'Ошибка радио.', 'error');
      }

      function clearNowError() { nowError.hidden = true; }

      function renderNow() {
        var s = radioState && typeof radioState === 'object' ? radioState : null;
        // /radio/state возвращает общее аудиосостояние: не выдаём подкаст или TTS за радио.
        if (s && typeof s.kind === 'string' && s.kind && s.kind !== 'radio') s = null;
        var playing = !!(s && s.playing === true);
        var paused = !!(s && s.paused === true);
        var active = playing || paused;
        var station = s ? stationName(s.station) : '';
        if (!s) {
          nowBadge.textContent = 'Состояние: —';
          nowBadge.className = 'badge badge--neutral';
          nowStation.textContent = '—';
          nowTitle.textContent = '—';
          nowArtist.textContent = '—';
          volOut.textContent = '—';
        } else {
          nowBadge.textContent = 'Состояние: ' + (playing ? 'Играет' : paused ? 'Пауза' : 'Остановлено');
          nowBadge.className = 'badge ' + (playing ? 'badge--ok' : paused ? 'badge--warn' : 'badge--neutral');
          nowStation.textContent = station || '—';
          nowTitle.textContent = s.title ? String(s.title) : '—';
          nowArtist.textContent = s.artist ? String(s.artist) : '—';
          volOut.textContent = ui.formatVolume(s.volume);
          if (typeof s.volume === 'number' && isFinite(s.volume) && document.activeElement !== volSlider) {
            volSlider.value = String(ui.clamp(s.volume, 0, 1));
          }
          var remaining = Number(s.sleep_remaining_seconds);
          sleepInfo.textContent = isFinite(remaining) && remaining > 0
            ? 'Таймер сна: осталось ' + ui.formatDuration(remaining) + '.'
            : 'Таймер сна не установлен.';
        }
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
        setBtnDisabled(toggleBtn, !active);
        setBtnDisabled(stopBtn, !active);
        setBtnDisabled(prevBtn, !active);
        setBtnDisabled(nextBtn, !active);
      }

      async function refreshState() {
        var seq = ++stateSeq;
        try {
          var data = await api.get('/radio/state');
          if (!alive || seq !== stateSeq) return;
          radioState = data && typeof data === 'object' ? data : null;
          clearNowError();
          renderNow();
        } catch (err) {
          if (!alive || seq !== stateSeq) return;
          radioState = null;
          renderNow();
          showNowError(err);
        }
      }

      function renderFavorites() {
        ui.clear(favoritesBox);
        favoritesBox.appendChild(el('span', { class: 'muted small', hidden: true }));
        favCount.textContent = String(favorites.length);
        if (!favorites.length) {
          favoritesBox.appendChild(ui.emptyState('В избранном пока нет станций. Добавьте их из результатов поиска.', 'heart'));
          return;
        }
        favorites.forEach(function (fav) {
          if (!fav || typeof fav !== 'object') return;
          var id = fav.id === undefined || fav.id === null ? '' : String(fav.id);
          var name = stationName(fav) || 'Без названия';
          var meta = stationMeta(fav);
          var playBtn = ui.button({ label: 'Слушать', icon: 'play', variant: 'soft' });
          playBtn.addEventListener('click', function () {
            ui.withBusy(playBtn, async function () {
              try {
                await api.post('/radio/play', { station_id: id, name: name });
                clearNowError();
                ui.toast('Включаем: ' + name, 'success');
                await refreshState();
                loadHistory();
              } catch (err) {
                if (alive) showNowError(err);
              }
            });
          });
          var removeBtn = ui.button({ label: 'Убрать', icon: 'trash', variant: 'ghost' });
          removeBtn.addEventListener('click', function () {
            ui.withBusy(removeBtn, async function () {
              try {
                await api.del('/radio/favorites/' + encodeURIComponent(id));
                if (!alive) return;
                ui.toast('Станция убрана из избранного.', 'success');
                await loadFavorites(false);
              } catch (err) {
                if (alive) ui.toast(err.message || 'Не удалось убрать станцию из избранного.', 'error');
              }
            });
          });
          favoritesBox.appendChild(el('article', { class: 'station station--compact' },
            el('div', { class: 'station__main' },
              el('h3', { class: 'station__name', text: name }),
              meta.length ? el('p', { class: 'station__meta', text: meta.join(' · ') }) : null
            ),
            el('div', { class: 'station__actions' }, playBtn, removeBtn)
          ));
        });
      }

      async function loadFavorites(showSkeleton) {
        var seq = ++favSeq;
        if (showSkeleton) {
          ui.clear(favoritesBox);
          favoritesBox.appendChild(ui.loadingRow('Загружаем избранное…'));
        }
        try {
          var data = await api.get('/radio/favorites');
          if (!alive || seq !== favSeq) return;
          favorites = ui.asList(data, ['favorites', 'stations']).filter(function (f) { return f && typeof f === 'object'; });
          favoritesReady = true;
          favoritesFailed = false;
          renderFavorites();
          if (currentResultsTitle) renderResults(currentResults, currentResultsTitle);
        } catch (err) {
          if (!alive || seq !== favSeq) return;
          favorites = [];
          favoritesReady = false;
          favoritesFailed = true;
          ui.clear(favoritesBox);
          favoritesBox.appendChild(ui.notice(err.message || 'Не удалось загрузить избранное.', 'error'));
          var retry = ui.button({ label: 'Повторить', icon: 'refresh', variant: 'soft' });
          retry.addEventListener('click', function () { ui.withBusy(retry, function () { return loadFavorites(true); }).catch(function () {}); });
          favoritesBox.appendChild(el('div', { class: 'form-actions' }, retry));
          favCount.textContent = '—';
          if (currentResultsTitle) renderResults(currentResults, currentResultsTitle);
        }
      }

      function stationCard(station, compact) {
        var id = station.id === undefined || station.id === null ? '' : String(station.id);
        var name = stationName(station) || 'Без названия';
        var meta = stationMeta(station);
        var badges = [];
        if (station.verified === true) badges.push(el('span', { class: 'badge badge--ok', text: 'Проверена' }));
        var fav = favoriteFor(id);
        var main = el('div', { class: 'station__main' },
          el('div', { class: 'station__title-row' },
            el('h3', { class: 'station__name', text: name }),
            badges.length ? el('div', { class: 'badge-row' }, badges) : null
          ),
          meta.length ? el('p', { class: 'station__meta', text: meta.join(' · ') }) : null
        );
        var playBtn = ui.button({ label: 'Слушать', icon: 'play', variant: 'soft' });
        playBtn.addEventListener('click', function () {
          ui.withBusy(playBtn, async function () {
            try {
              await api.post('/radio/play', { station_id: id, name: name });
              clearNowError();
              ui.toast('Включаем: ' + name, 'success');
              await refreshState();
              loadHistory();
            } catch (err) {
              if (alive) showNowError(err);
            }
          });
        });
        var favBtn = ui.button({ label: fav ? 'Убрать из избранного' : 'В избранное', icon: fav ? 'heart' : 'plus', variant: fav ? 'ghost' : 'soft' });
        if (!favoritesReady) {
          favBtn.disabled = true;
          favBtn.title = favoritesFailed ? 'Избранное недоступно' : 'Избранное загружается';
        }
        favBtn.addEventListener('click', function () {
          ui.withBusy(favBtn, async function () {
            try {
              if (fav) {
                await api.del('/radio/favorites/' + encodeURIComponent(id));
                if (!alive) return;
                ui.toast('Станция убрана из избранного.', 'success');
              } else {
                await api.post('/radio/favorites', station);
                if (!alive) return;
                ui.toast('Станция добавлена в избранное.', 'success');
              }
              await loadFavorites(false);
            } catch (err) {
              if (alive) ui.toast(err.message || 'Не удалось изменить избранное.', 'error');
            }
          });
        });
        var card = el('article', { class: 'station' + (compact ? ' station--compact' : '') }, main,
          el('div', { class: 'station__actions' }, playBtn, favBtn));
        return card;
      }

      function renderResults(list, title) {
        currentResults = Array.isArray(list) ? list.slice() : [];
        currentResultsTitle = title || '';
        ui.clear(resultsBox);
        if (!currentResultsTitle) {
          resultsHead.hidden = true;
          searchInfo.textContent = '';
          return;
        }
        resultsHead.hidden = false;
        resultsHead.firstChild.textContent = currentResultsTitle;
        searchInfo.textContent = currentResults.length ? 'Найдено: ' + currentResults.length : '';
        if (!currentResults.length) {
          resultsBox.appendChild(ui.emptyState('Станции не найдены. Попробуйте другой запрос или фильтр.', 'radio'));
          return;
        }
        currentResults.forEach(function (station) {
          if (station && typeof station === 'object') resultsBox.appendChild(stationCard(station));
        });
      }

      function updateLiveSearch() {
        var q = qInput.value.trim();
        if (q.length >= 2 || tagSelect.value || countrySelect.value) doSearch();
        else if (!q) {
          searchSeq++;
          renderResults([], '');
          resultsHead.hidden = true;
          ui.clear(resultsBox);
          resultsBox.appendChild(ui.emptyState('Введите название станции, выберите жанр или страну — или откройте каталог.', 'search'));
        }
      }

      async function doSearch() {
        var q = qInput.value.trim();
        var tag = tagSelect.value;
        var country = countrySelect.value;
        if (!q && !tag && !country) {
          updateLiveSearch();
          return;
        }
        var seq = ++searchSeq;
        resultsHead.hidden = false;
        resultsHead.firstChild.textContent = 'Результаты поиска';
        searchInfo.textContent = 'Поиск…';
        ui.clear(resultsBox);
        resultsBox.appendChild(ui.loadingRow('Ищем станции…'));
        var params = new URLSearchParams();
        if (q) params.set('q', q);
        if (tag) params.set('tag', tag);
        if (country) params.set('country', country);
        params.set('limit', '30');
        try {
          var data = await api.get('/radio/search?' + params.toString());
          if (!alive || seq !== searchSeq) return;
          var stations = ui.asList(data, ['stations']).filter(function (s) { return s && typeof s === 'object'; });
          renderResults(stations, 'Результаты поиска');
        } catch (err) {
          if (!alive || seq !== searchSeq) return;
          resultsHead.hidden = false;
          resultsHead.firstChild.textContent = 'Результаты поиска';
          searchInfo.textContent = '';
          ui.clear(resultsBox);
          resultsBox.appendChild(ui.notice(err.message || 'Не удалось выполнить поиск.', 'error'));
          var retry = ui.button({ label: 'Повторить', icon: 'refresh', variant: 'soft' });
          retry.addEventListener('click', function () { doSearch(); });
          resultsBox.appendChild(el('div', { class: 'form-actions' }, retry));
        }
      }

      async function loadCatalog() {
        var seq = ++searchSeq;
        resultsHead.hidden = false;
        resultsHead.firstChild.textContent = 'Каталог станций';
        searchInfo.textContent = 'Загрузка…';
        ui.clear(resultsBox);
        resultsBox.appendChild(ui.loadingRow('Загружаем каталог…'));
        try {
          var data = await api.get('/radio/catalog');
          if (!alive || seq !== searchSeq) return;
          var stations = ui.asList(data, ['stations']).filter(function (s) { return s && typeof s === 'object'; });
          renderResults(stations, 'Каталог станций');
        } catch (err) {
          if (!alive || seq !== searchSeq) return;
          resultsHead.hidden = false;
          resultsHead.firstChild.textContent = 'Каталог станций';
          searchInfo.textContent = '';
          ui.clear(resultsBox);
          resultsBox.appendChild(ui.notice(err.message || 'Каталог станций недоступен.', 'error'));
        }
      }

      function fillSelect(select, options, allLabel) {
        var current = select.value;
        ui.clear(select);
        select.appendChild(el('option', { value: '', text: allLabel }));
        options.forEach(function (opt) { select.appendChild(el('option', { value: opt.value, text: opt.label })); });
        var exists = options.some(function (opt) { return opt.value === current; });
        select.value = exists ? current : '';
      }

      async function loadFilters() {
        if (!alive) return;
        var results = await Promise.all([
          api.get('/radio/tags').then(function (d) { return { ok: true, data: d }; }, function (e) { return { ok: false, error: e }; }),
          api.get('/radio/countries').then(function (d) { return { ok: true, data: d }; }, function (e) { return { ok: false, error: e }; })
        ]);
        if (!alive) return;
        var tags = results[0].ok ? normalizeOptions(results[0].data) : [];
        var countries = results[1].ok ? normalizeOptions(results[1].data) : [];
        fillSelect(tagSelect, tags, 'Все жанры');
        fillSelect(countrySelect, countries, 'Все страны');
        filterNote.textContent = tags.length || countries.length
          ? 'Списки жанров и стран загружены с панели.'
          : 'Списки жанров и стран сейчас недоступны — поиск по названию работает.';
        filterOptionsLoaded = tags.length > 0 || countries.length > 0;
        filtersLoaded = true;
      }

      function renderHistory() {
        ui.clear(historyBox);
        if (!history.length) {
          historyBox.appendChild(ui.emptyState('История пока пуста.', 'clock'));
          return;
        }
        history.forEach(function (item) {
          var text = '';
          var sub = '';
          if (typeof item === 'string' || typeof item === 'number') {
            text = String(item);
          } else if (item && typeof item === 'object') {
            var parts = [];
            var title = item.title || item.name || item.station_name;
            if (title) parts.push(String(title));
            if (item.artist) parts.push(String(item.artist));
            var station = stationName(item.station);
            if (station && station !== title) parts.push(station);
            text = parts.join(' — ') || (item.text ? String(item.text) : 'Запись истории');
            var when = item.played_at || item.created_at || item.timestamp || item.time;
            if (when) {
              var formatted = ui.formatDateTime(when);
              sub = formatted !== '—' ? formatted : String(when);
            }
          }
          historyBox.appendChild(el('div', { class: 'history-item' },
            el('span', { class: 'history-item__title', text: text }),
            sub ? el('span', { class: 'history-item__time', text: sub }) : null
          ));
        });
      }

      async function loadHistory(showSkeleton) {
        var seq = ++histSeq;
        if (showSkeleton) {
          ui.clear(historyBox);
          historyBox.appendChild(ui.loadingRow('Загружаем историю…'));
        }
        try {
          var data = await api.get('/radio/history');
          if (!alive || seq !== histSeq) return;
          history = ui.asList(data, ['history', 'items']);
          renderHistory();
        } catch (err) {
          if (!alive || seq !== histSeq) return;
          ui.clear(historyBox);
          historyBox.appendChild(ui.notice(err.message || 'Не удалось загрузить историю.', 'error'));
          var retry = ui.button({ label: 'Повторить', icon: 'refresh', variant: 'soft' });
          retry.addEventListener('click', function () { ui.withBusy(retry, function () { return loadHistory(true); }).catch(function () {}); });
          historyBox.appendChild(el('div', { class: 'form-actions' }, retry));
        }
      }

      // ===== Обработчики =====
      refreshBtn.addEventListener('click', function () {
        ui.withBusy(refreshBtn, async function () {
          if (onlyFavorites) {
            await loadFavorites(true);
            return;
          }
          await Promise.all([refreshState(), loadFavorites(false), loadHistory(false)]);
          if (!filtersLoaded) loadFilters();
        }).catch(function () {});
      });

      toggleBtn.addEventListener('click', function () {
        var s = radioState;
        if (!s) return;
        ui.withBusy(toggleBtn, async function () {
          try {
            if (s.playing === true) await api.post('/radio/pause', {});
            else if (s.paused === true) await api.post('/radio/resume', {});
            else return;
            clearNowError();
            await refreshState();
            loadHistory();
          } catch (err) {
            if (alive) showNowError(err);
          }
        });
      });

      function playbackAction(endpoint, btn) {
        btn.addEventListener('click', function () {
          ui.withBusy(btn, async function () {
            try {
              await api.post(endpoint, {});
              clearNowError();
              await refreshState();
              loadHistory();
            } catch (err) {
              if (alive) showNowError(err);
            }
          });
        });
      }
      playbackAction('/radio/stop', stopBtn);
      playbackAction('/radio/next', nextBtn);
      playbackAction('/radio/previous', prevBtn);

      volSlider.addEventListener('input', function () {
        volOut.textContent = ui.formatVolume(Number(volSlider.value));
      });
      volSlider.addEventListener('change', function () {
        var volume = Number(volSlider.value);
        if (!isFinite(volume)) return;
        api.post('/radio/volume', { volume: volume }).then(function () {
          if (!alive) return;
          clearNowError();
          return refreshState();
        }).catch(function (err) {
          if (alive) showNowError(err);
        });
      });

      sleepBtn.addEventListener('click', function () {
        ui.withBusy(sleepBtn, async function () {
          var minutes = Number(sleepSelect.value);
          if (!isFinite(minutes) || minutes < 0) {
            ui.showAlert(nowError, 'Выберите корректное время таймера.', 'error');
            return;
          }
          try {
            await api.post('/radio/sleep', { minutes: minutes });
            if (!alive) return;
            clearNowError();
            ui.toast(minutes === 0 ? 'Таймер сна отключён.' : 'Таймер сна установлен: ' + minutes + ' мин.', 'success');
            await refreshState();
          } catch (err) {
            if (alive) showNowError(err);
          }
        });
      });

      searchForm.addEventListener('submit', function (event) {
        event.preventDefault();
        searchSeq++;
        doSearch();
      });
      qInput.addEventListener('input', ui.debounce(updateLiveSearch, 650));
      tagSelect.addEventListener('change', function () { if (qInput.value.trim() || tagSelect.value || countrySelect.value) doSearch(); else updateLiveSearch(); });
      countrySelect.addEventListener('change', function () { if (qInput.value.trim() || tagSelect.value || countrySelect.value) doSearch(); else updateLiveSearch(); });
      catalogBtn.addEventListener('click', function () {
        ui.withBusy(catalogBtn, function () { return loadCatalog(); }).catch(function () {});
      });

      checkBtn.addEventListener('click', function () {
        ui.withBusy(checkBtn, async function () {
          var url = validHttpUrl(customUrl.value);
          if (!url) {
            ui.showAlert(checkResult, 'Укажите корректный http/https-адрес потока.', 'error');
            return;
          }
          ui.showAlert(checkResult, 'Проверяем поток…', 'info');
          try {
            var data = await api.post('/radio/check', { url: url });
            if (!alive) return;
            data = data && typeof data === 'object' ? data : {};
            if (data.ok === true) {
              var meta = [];
              if (data.status_code !== undefined) meta.push('HTTP ' + data.status_code);
              if (data.content_type) meta.push(String(data.content_type));
              ui.showAlert(checkResult, 'Поток доступен' + (meta.length ? ': ' + meta.join(', ') : '') + '.', 'success');
            } else {
              var reason = data.error ? String(data.error) : 'панель не подтвердила доступность потока';
              if (data.status_code !== undefined) reason += ' (HTTP ' + data.status_code + ')';
              ui.showAlert(checkResult, 'Поток недоступен: ' + reason, 'error');
            }
          } catch (err) {
            if (alive) ui.showAlert(checkResult, err.message || 'Не удалось проверить поток.', 'error');
          }
        });
      });

      function customPlay() {
        var url = validHttpUrl(customUrl.value);
        if (!url) {
          ui.showAlert(checkResult, 'Укажите корректный http/https-адрес потока.', 'error');
          return;
        }
        var name = customName.value.trim();
        ui.withBusy(customPlayBtn, async function () {
          try {
            var body = { url: url };
            if (name) body.name = name;
            await api.post('/radio/play', body);
            if (!alive) return;
            clearNowError();
            ui.showAlert(checkResult, 'Поток передан на воспроизведение.', 'success');
            await refreshState();
            loadHistory();
          } catch (err) {
            if (alive) ui.showAlert(checkResult, err.message || 'Не удалось включить поток.', 'error');
          }
        });
      }
      customPlayBtn.addEventListener('click', customPlay);
      customForm.addEventListener('submit', function (event) { event.preventDefault(); customPlay(); });

      clearHistoryBtn.addEventListener('click', function () {
        ui.withBusy(clearHistoryBtn, async function () {
          var ok = await ui.confirmDialog({
            title: 'Очистить историю радио?',
            message: 'История воспроизведения будет удалена.',
            confirmText: 'Очистить',
            danger: true
          });
          if (!ok) return;
          try {
            await api.del('/radio/history');
            if (!alive) return;
            history = [];
            renderHistory();
            ui.toast('История радио очищена.', 'success');
            refreshState();
          } catch (err) {
            if (alive) ui.toast(err.message || 'Не удалось очистить историю.', 'error');
          }
        });
      });

      function updateModuleAlert() {
        var dash = NS.store && NS.store.dashboard;
        var modules = dash && dash.modules && typeof dash.modules === 'object' ? dash.modules : null;
        if (modules && modules.radio === false) {
          ui.showAlert(moduleAlert, 'Модуль «Радио» отключён в разделе «Настройки → Дополнительно». Команды могут быть недоступны.', 'warn');
        } else {
          moduleAlert.hidden = true;
        }
      }
      var off = NS.on('eva:dashboard', updateModuleAlert);

      // Начальное состояние.
      ui.clear(resultsBox);
      resultsBox.appendChild(ui.emptyState('Введите название станции, выберите жанр или страну — или откройте каталог.', 'search'));
      renderNow();
      updateModuleAlert();
      if (onlyFavorites) {
        loadFavorites(true);
      } else {
        refreshState();
        loadFavorites(false);
        loadHistory(true);
        loadFilters();
        pollTimer = window.setInterval(function () {
          if (document.hidden) return;
          refreshState();
        }, 4000);
      }

      return function () {
        alive = false;
        stateSeq++;
        favSeq++;
        searchSeq++;
        histSeq++;
        if (pollTimer) window.clearInterval(pollTimer);
        off();
      };
    }
  };
})();
