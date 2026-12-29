/* EVA Control Center — раздел «Подкасты»: подписки, выпуски и управление воспроизведением. */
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

  function setBtnDisabled(btn, disabled) {
    if (btn.getAttribute('aria-busy') === 'true') return;
    btn.disabled = !!disabled;
  }

  NS.sections.podcasts = {
    title: 'Подкасты',
    icon: 'podcast',
    mount: function (root, mountOptions) {
      var embedded = !!(mountOptions && mountOptions.embedded);
      var alive = true;
      var subscriptions = [];
      var episodes = [];
      var player = null;
      var pollTimer = null;
      var subSeq = 0;
      var epSeq = 0;
      var stateSeq = 0;

      var moduleAlert = el('div', { class: 'alert', hidden: true });

      // ===== Плеер =====
      var playerBadge = el('span', { class: 'badge badge--neutral', text: 'Состояние: —' });
      var playerTitle = el('span', { class: 'kv__v', text: '—' });
      var playerPosition = el('span', { class: 'kv__v', text: '—' });
      var playerError = el('div', { class: 'alert', hidden: true });
      var toggleIcon = el('span', { class: 'btn__icon', attrs: { 'aria-hidden': 'true' } }, icon('play', 18));
      var toggleLabel = el('span', { text: 'Пауза' });
      var toggleBtn = el('button', { type: 'button', class: 'btn btn--soft', disabled: true }, toggleIcon, toggleLabel);
      var stopBtn = ui.button({ label: 'Стоп', icon: 'stop', variant: 'ghost', disabled: true });
      var backBtn = ui.button({ label: '−15 с', icon: 'skip-back', variant: 'ghost', disabled: true });
      var fwdBtn = ui.button({ label: '+15 с', icon: 'skip-forward', variant: 'ghost', disabled: true });
      var playerCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('podcast', 18), el('span', { text: 'Сейчас играет' })),
          playerBadge
        ),
        playerError,
        el('div', { class: 'kv-list' },
          el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Выпуск' }), playerTitle),
          el('div', { class: 'kv' }, el('span', { class: 'kv__k', text: 'Позиция' }), playerPosition)
        ),
        el('div', { class: 'btn-row' }, backBtn, toggleBtn, fwdBtn, stopBtn),
        el('p', { class: 'field__hint', text: 'Запуск музыки или радио останавливает подкаст.' })
      );

      // ===== Добавление подписки =====
      var addUrl = el('input', {
        class: 'input',
        type: 'url',
        inputmode: 'url',
        autocomplete: 'off',
        spellcheck: false,
        placeholder: 'https://<адрес>/podcast/rss.xml'
      });
      var addMsg = el('div', { class: 'alert', hidden: true });
      var addBtn = ui.button({ label: 'Добавить подписку', icon: 'plus', variant: 'primary', type: 'submit' });
      var addForm = el('form', { class: 'form-stack', novalidate: true },
        field('RSS-ссылка подкаста', addUrl, 'Только http/https.'),
        addMsg,
        el('div', { class: 'form-actions' }, addBtn)
      );
      var addCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('plus', 18), el('span', { text: 'Новая подписка' }))
        ),
        addForm
      );

      // ===== Каталог подкастов =====
      var catalogQuery = el('input', {
        class: 'input', type: 'search', autocomplete: 'off', spellcheck: false,
        placeholder: 'Название подкаста', attrs: { 'aria-label': 'Поиск подкастов в каталоге' }
      });
      var catalogMsg = el('div', { class: 'alert', hidden: true });
      var catalogResults = el('div', { class: 'sub-list' });
      var catalogBtn = ui.button({ label: 'Искать', icon: 'search', variant: 'primary', type: 'submit' });
      var catalogForm = el('form', { class: 'form-stack', novalidate: true },
        field('Каталог', catalogQuery, 'Поиск по iTunes Search API; подписка остаётся обычной RSS-ссылкой.'),
        catalogMsg,
        el('div', { class: 'form-actions' }, catalogBtn)
      );
      var catalogCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('search', 18), el('span', { text: 'Каталог подкастов' }))
        ),
        catalogForm, catalogResults
      );

      function alreadySubscribed(feedUrl) {
        return subscriptions.some(function (s) { return s && String(s.url) === String(feedUrl); });
      }

      function renderCatalogResults(items) {
        ui.clear(catalogResults);
        if (!items.length) {
          catalogResults.appendChild(ui.emptyState('В каталоге ничего не найдено.', 'podcast'));
          return;
        }
        items.forEach(function (item) {
          if (!item || typeof item !== 'object' || !item.feed_url) return;
          var name = item.name ? String(item.name) : 'Подкаст';
          var artist = item.artist ? String(item.artist) : '';
          var subscribed = alreadySubscribed(item.feed_url);
          var subBtn = ui.button({ label: subscribed ? 'Уже подписана' : 'Подписаться', icon: subscribed ? 'check' : 'plus', variant: subscribed ? 'ghost' : 'soft' });
          subBtn.disabled = subscribed;
          subBtn.addEventListener('click', function () {
            ui.withBusy(subBtn, async function () {
              try {
                await api.post('/podcasts/subscriptions', { url: item.feed_url });
                if (!alive) return;
                ui.toast('Подписка добавлена.', 'success');
                await loadSubscriptions(false);
                await loadEpisodes(false);
                renderCatalogResults(items);
              } catch (err) {
                if (alive) ui.showAlert(catalogMsg, err.message || 'Не удалось подписаться.', 'error');
              }
            });
          });
          catalogResults.appendChild(el('article', { class: 'sub' },
            el('div', { class: 'sub__main' },
              el('h3', { class: 'sub__name', text: name }),
              artist ? el('p', { class: 'sub__url', text: artist }) : null
            ),
            el('div', { class: 'sub__actions' }, subBtn)
          ));
        });
      }

      catalogForm.addEventListener('submit', function (event) {
        event.preventDefault();
        var q = catalogQuery.value.trim();
        if (!q) { ui.showAlert(catalogMsg, 'Введите название подкаста.', 'warn'); return; }
        ui.withBusy(catalogBtn, async function () {
          ui.showAlert(catalogMsg, 'Ищем подкасты…', 'info');
          ui.clear(catalogResults);
          catalogResults.appendChild(ui.loadingRow('Загрузка каталога…'));
          try {
            var data = await api.get('/podcasts/search?q=' + encodeURIComponent(q));
            if (!alive) return;
            var results = ui.asList(data, ['results']).filter(function (x) { return x && typeof x === 'object'; });
            ui.showAlert(catalogMsg, 'Найдено: ' + results.length + '.', 'success');
            renderCatalogResults(results);
          } catch (err) {
            if (!alive) return;
            ui.clear(catalogResults);
            ui.showAlert(catalogMsg, err.message || 'Каталог подкастов недоступен.', 'error');
          }
        });
      });

      // ===== Подписки =====
      var subCount = el('span', { class: 'badge badge--neutral', text: '0' });
      var subsBox = el('div', { class: 'sub-list' });
      var subsCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('list', 18), el('span', { text: 'Подписки' })),
          subCount
        ),
        subsBox
      );

      // ===== Выпуски =====
      var filterSelect = el('select', { class: 'input select', attrs: { 'aria-label': 'Фильтр по подписке' } }, el('option', { value: '', text: 'Все подписки' }));
      var episodeCount = el('span', { class: 'badge badge--neutral', text: '0' });
      var episodesBox = el('div', { class: 'episode-list' });
      var episodesCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('list', 18), el('span', { text: 'Выпуски' })),
          episodeCount
        ),
        el('div', { class: 'news-toolbar' },
          el('label', { class: 'field field--inline' },
            el('span', { class: 'field__label', text: 'Подписка' }),
            filterSelect
          )
        ),
        episodesBox
      );

      // ===== Шапка =====
      var refreshBtn = ui.button({ label: 'Обновить', icon: 'refresh', variant: 'soft' });
      if (embedded) {
        root.appendChild(el('div', { class: 'tab-actions' }, refreshBtn));
      } else {
        root.appendChild(el('div', { class: 'view-head' },
          el('div', null,
            el('h1', { class: 'view-title', text: 'Подкасты' }),
            el('p', { class: 'view-sub', text: 'RSS-подписки, выпуски и прослушивание.' })
          ),
          el('div', { class: 'view-actions' }, refreshBtn)
        ));
      }
      root.appendChild(moduleAlert);
      root.appendChild(playerCard);
      root.appendChild(el('div', { class: 'podcast-layout' },
        el('div', { class: 'podcast-main' }, episodesCard),
        el('div', { class: 'podcast-side' }, catalogCard, addCard, subsCard)
      ));

      function subscriptionName(id) {
        for (var i = 0; i < subscriptions.length; i++) {
          var s = subscriptions[i];
          if (s && String(s.id) === String(id)) return s.title ? String(s.title) : (s.name ? String(s.name) : (s.url ? String(s.url) : String(id)));
        }
        return '';
      }

      function renderPlayer() {
        var s = player && typeof player === 'object' ? player : null;
        var playing = !!(s && s.playing === true);
        var paused = !!(s && s.paused === true);
        var active = playing || paused;
        if (!s) {
          playerBadge.textContent = 'Состояние: —';
          playerBadge.className = 'badge badge--neutral';
          playerTitle.textContent = '—';
          playerPosition.textContent = '—';
        } else {
          playerBadge.textContent = 'Состояние: ' + (playing ? 'Играет' : paused ? 'Пауза' : 'Остановлено');
          playerBadge.className = 'badge ' + (playing ? 'badge--ok' : paused ? 'badge--warn' : 'badge--neutral');
          playerTitle.textContent = s.title ? String(s.title) : '—';
          var pos = Number(s.position_seconds);
          playerPosition.textContent = isFinite(pos) && pos >= 0 ? ui.formatClockMs(pos * 1000) : '—';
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
        setBtnDisabled(backBtn, !active);
        setBtnDisabled(fwdBtn, !active);
      }

      async function refreshPlayerState() {
        var seq = ++stateSeq;
        try {
          var data = await api.get('/podcasts/state');
          if (!alive || seq !== stateSeq) return;
          if (data && typeof data === 'object' && typeof data.kind === 'string' && data.kind && data.kind !== 'podcast') {
            // Это радио, музыка или TTS — подкаст сейчас не воспроизводится.
            player = null;
          } else {
            player = data && typeof data === 'object' ? data : null;
          }
          playerError.hidden = true;
          renderPlayer();
        } catch (err) {
          if (!alive || seq !== stateSeq) return;
          player = null;
          renderPlayer();
          ui.showAlert(playerError, err.message || 'Состояние подкаста недоступно.', 'error');
        }
      }

      toggleBtn.addEventListener('click', function () {
        var s = player;
        if (!s) return;
        ui.withBusy(toggleBtn, async function () {
          try {
            if (s.playing === true) await api.post('/podcasts/pause', {});
            else if (s.paused === true) await api.post('/podcasts/resume', {});
            else return;
            await refreshPlayerState();
          } catch (err) {
            if (alive) ui.showAlert(playerError, err.message || 'Не удалось изменить состояние воспроизведения.', 'error');
          }
        });
      });

      function seekBy(delta, btn) {
        var s = player;
        if (!s) return;
        ui.withBusy(btn, async function () {
          try {
            await api.post('/podcasts/seek', { delta: delta });
            if (!alive) return;
            await refreshPlayerState();
          } catch (err) {
            if (alive) ui.showAlert(playerError, err.message || 'Не удалось перемотать выпуск.', 'error');
          }
        });
      }
      backBtn.addEventListener('click', function () { seekBy(-15, backBtn); });
      fwdBtn.addEventListener('click', function () { seekBy(15, fwdBtn); });

      stopBtn.addEventListener('click', function () {
        ui.withBusy(stopBtn, async function () {
          try {
            await api.post('/podcasts/stop', {});
            await refreshPlayerState();
          } catch (err) {
            if (alive) ui.showAlert(playerError, err.message || 'Не удалось остановить подкаст.', 'error');
          }
        });
      });

      function playEpisode(subscriptionId, episodeId, btn) {
        ui.withBusy(btn, async function () {
          try {
            var body = { subscription_id: subscriptionId };
            if (episodeId !== undefined && episodeId !== null && episodeId !== '') body.episode_id = episodeId;
            await api.post('/podcasts/play', body);
            if (!alive) return;
            ui.toast('Воспроизведение запущено.', 'success');
            await refreshPlayerState();
          } catch (err) {
            if (alive) ui.toast(err.message || 'Не удалось запустить выпуск.', 'error');
          }
        });
      }

      function renderSubscriptions() {
        ui.clear(subsBox);
        subCount.textContent = String(subscriptions.length);
        if (!subscriptions.length) {
          subsBox.appendChild(ui.emptyState('Подписок пока нет. Добавьте RSS-ссылку подкаста.', 'podcast'));
          return;
        }
        subscriptions.forEach(function (sub) {
          if (!sub || typeof sub !== 'object') return;
          var id = sub.id === undefined || sub.id === null ? '' : String(sub.id);
          var name = sub.title ? String(sub.title) : (sub.name ? String(sub.name) : 'Подкаст');
          var badges = [];
          if (typeof sub.episode_count === 'number') badges.push(el('span', { class: 'badge badge--neutral', text: 'Выпусков: ' + sub.episode_count }));
          var checked = sub.last_checked || sub.last_fetched;
          if (checked) badges.push(el('span', { class: 'badge badge--neutral', text: 'Проверен: ' + ui.formatDateTime(checked) }));
          var errorText = sub.last_error || sub.error || (sub.last_status && sub.last_status !== 'ok' && sub.last_status !== 'успешно' ? sub.last_status : '');
          if (errorText) badges.push(el('span', { class: 'badge badge--warn', text: 'Есть ошибка обновления' }));
          var playBtn = ui.button({ label: 'Слушать', icon: 'play', variant: 'soft' });
          playBtn.addEventListener('click', function () { playEpisode(id, null, playBtn); });
          var refreshBtn = ui.button({ label: 'Обновить', icon: 'refresh', variant: 'ghost' });
          refreshBtn.addEventListener('click', function () {
            ui.withBusy(refreshBtn, async function () {
              try {
                await api.post('/podcasts/subscriptions/' + encodeURIComponent(id) + '/refresh', {});
                if (!alive) return;
                ui.toast('Подписка обновлена.', 'success');
                await loadSubscriptions(false);
                await loadEpisodes(false);
              } catch (err) {
                if (alive) ui.toast(err.message || 'Не удалось обновить подписку.', 'error');
              }
            });
          });
          var deleteBtn = ui.button({ label: 'Удалить', icon: 'trash', variant: 'danger' });
          deleteBtn.addEventListener('click', function () {
            ui.withBusy(deleteBtn, async function () {
              var ok = await ui.confirmDialog({
                title: 'Удалить подписку?',
                message: 'Подписка «' + name + '» будет удалена. Её выпуски больше не будут отображаться.',
                confirmText: 'Удалить',
                danger: true
              });
              if (!ok) return;
              try {
                await api.del('/podcasts/subscriptions/' + encodeURIComponent(id));
                if (!alive) return;
                ui.toast('Подписка удалена.', 'success');
                if (filterSelect.value === id) filterSelect.value = '';
                await loadSubscriptions(false);
                await loadEpisodes(false);
              } catch (err) {
                if (alive) ui.toast(err.message || 'Не удалось удалить подписку.', 'error');
              }
            });
          });
          var card = el('article', { class: 'sub' },
            el('div', { class: 'sub__main' },
              el('h3', { class: 'sub__name', text: name }),
              el('div', { class: 'sub__url' }, ui.externalLink(sub.url, sub.url ? String(sub.url) : 'URL не указан', 'source__url')),
              badges.length ? el('div', { class: 'badge-row' }, badges) : null,
              errorText ? el('p', { class: 'sub__error', text: String(errorText) }) : null
            ),
            el('div', { class: 'sub__actions' }, playBtn, refreshBtn, deleteBtn)
          );
          subsBox.appendChild(card);
        });
      }

      function syncFilterOptions() {
        var current = filterSelect.value;
        ui.clear(filterSelect);
        filterSelect.appendChild(el('option', { value: '', text: 'Все подписки' }));
        subscriptions.forEach(function (sub) {
          if (!sub || sub.id === undefined || sub.id === null) return;
          var name = sub.title ? String(sub.title) : (sub.name ? String(sub.name) : ('Подкаст ' + sub.id));
          filterSelect.appendChild(el('option', { value: String(sub.id), text: name }));
        });
        var exists = current === '' || subscriptions.some(function (sub) { return sub && String(sub.id) === current; });
        filterSelect.value = exists ? current : '';
        return exists ? current : '';
      }

      async function loadSubscriptions(showSkeleton) {
        var seq = ++subSeq;
        if (showSkeleton) {
          ui.clear(subsBox);
          subsBox.appendChild(ui.loadingRow('Загружаем подписки…'));
        }
        try {
          var data = await api.get('/podcasts/subscriptions');
          if (!alive || seq !== subSeq) return;
          subscriptions = ui.asList(data, ['subscriptions']).filter(function (s) { return s && typeof s === 'object'; });
          syncFilterOptions();
          renderSubscriptions();
          renderEpisodes();
        } catch (err) {
          if (!alive || seq !== subSeq) return;
          subscriptions = [];
          subCount.textContent = '—';
          ui.clear(subsBox);
          subsBox.appendChild(ui.notice(err.message || 'Не удалось загрузить подписки.', 'error'));
          var retry = ui.button({ label: 'Повторить', icon: 'refresh', variant: 'soft' });
          retry.addEventListener('click', function () { ui.withBusy(retry, function () { return loadSubscriptions(true); }).catch(function () {}); });
          subsBox.appendChild(el('div', { class: 'form-actions' }, retry));
        }
      }

      async function loadEpisodes(showSkeleton) {
        var seq = ++epSeq;
        if (showSkeleton) {
          ui.clear(episodesBox);
          episodesBox.appendChild(ui.loadingRow('Загружаем выпуски…'));
        }
        var params = new URLSearchParams();
        if (filterSelect.value) params.set('subscription', filterSelect.value);
        params.set('limit', '50');
        try {
          var data = await api.get('/podcasts/episodes?' + params.toString());
          if (!alive || seq !== epSeq) return;
          episodes = ui.asList(data, ['episodes']).filter(function (e) { return e && typeof e === 'object'; });
          renderEpisodes();
        } catch (err) {
          if (!alive || seq !== epSeq) return;
          episodes = [];
          episodeCount.textContent = '—';
          ui.clear(episodesBox);
          episodesBox.appendChild(ui.notice(err.message || 'Не удалось загрузить выпуски.', 'error'));
          var retry = ui.button({ label: 'Повторить', icon: 'refresh', variant: 'soft' });
          retry.addEventListener('click', function () { ui.withBusy(retry, function () { return loadEpisodes(true); }).catch(function () {}); });
          episodesBox.appendChild(el('div', { class: 'form-actions' }, retry));
        }
      }

      function renderEpisodes() {
        ui.clear(episodesBox);
        episodeCount.textContent = String(episodes.length);
        if (!episodes.length) {
          episodesBox.appendChild(ui.emptyState(
            subscriptions.length ? 'Выпусков пока нет. Обновите подписку или выберите другую.' : 'Сначала добавьте подписку на подкаст.',
            'podcast'
          ));
          return;
        }
        episodes.forEach(function (ep) {
          if (!ep || typeof ep !== 'object') return;
          var subId = ep.subscription_id !== undefined && ep.subscription_id !== null ? String(ep.subscription_id) : '';
          var epId = ep.id !== undefined && ep.id !== null ? String(ep.id) : '';
          var title = ep.title ? String(ep.title) : 'Без названия';
          var subName = subscriptionName(subId);
          var metaParts = [];
          if (subName) metaParts.push(subName);
          if (ep.published_at) metaParts.push(ui.formatDateTime(ep.published_at));
          if (ep.duration_seconds !== undefined && ep.duration_seconds !== null) metaParts.push(ui.formatDuration(ep.duration_seconds));
          var playBtn = ui.button({ label: 'Слушать', icon: 'play', variant: 'soft' });
          if (!subId) {
            playBtn.disabled = true;
            playBtn.title = 'У выпуска не указана подписка';
          }
          playBtn.addEventListener('click', function () {
            if (!subId) return;
            playEpisode(subId, epId, playBtn);
          });
          var card = el('article', { class: 'episode' },
            el('div', { class: 'episode__main' },
              el('h3', { class: 'episode__title', text: title }),
              metaParts.length ? el('p', { class: 'episode__meta', text: metaParts.join(' · ') }) : null,
              ep.description ? el('p', { class: 'episode__desc', text: String(ep.description) }) : null
            ),
            el('div', { class: 'episode__actions' }, playBtn)
          );
          episodesBox.appendChild(card);
        });
      }

      addForm.addEventListener('submit', function (event) {
        event.preventDefault();
        var url = validHttpUrl(addUrl.value);
        if (!url) {
          ui.showAlert(addMsg, 'Укажите корректный http/https-адрес RSS-подкаста.', 'error');
          addUrl.focus();
          return;
        }
        ui.withBusy(addBtn, async function () {
          try {
            await api.post('/podcasts/subscriptions', { url: url });
            if (!alive) return;
            addUrl.value = '';
            ui.showAlert(addMsg, 'Подписка добавлена.', 'success');
            ui.toast('Подписка добавлена.', 'success');
            await loadSubscriptions(false);
            await loadEpisodes(false);
          } catch (err) {
            if (alive) ui.showAlert(addMsg, err.message || 'Не удалось добавить подписку.', 'error');
          }
        });
      });

      filterSelect.addEventListener('change', function () { loadEpisodes(true); });

      refreshBtn.addEventListener('click', function () {
        ui.withBusy(refreshBtn, function () {
          return Promise.all([loadSubscriptions(true), refreshPlayerState(), loadEpisodes(true)]);
        }).catch(function () {});
      });

      function updateModuleAlert() {
        var dash = NS.store && NS.store.dashboard;
        var modules = dash && dash.modules && typeof dash.modules === 'object' ? dash.modules : null;
        if (modules && modules.podcasts === false) {
          ui.showAlert(moduleAlert, 'Модуль «Подкасты» отключён в разделе «Настройки → Дополнительно». Команды могут быть недоступны.', 'warn');
        } else {
          moduleAlert.hidden = true;
        }
      }
      var off = NS.on('eva:dashboard', updateModuleAlert);

      updateModuleAlert();
      loadSubscriptions(true);
      loadEpisodes(true);
      refreshPlayerState();
      pollTimer = window.setInterval(function () {
        if (document.hidden) return;
        refreshPlayerState();
      }, 5000);

      return function () {
        alive = false;
        subSeq++;
        epSeq++;
        stateSeq++;
        if (pollTimer) window.clearInterval(pollTimer);
        off();
      };
    }
  };
})();
