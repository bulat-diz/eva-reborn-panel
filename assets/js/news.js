/* EVA Control Center — внутренний модуль новостей: источники, лента и сводки. Внешний контент — только текстом. */
(function () {
  'use strict';
  var NS = window.EVA = window.EVA || {};
  var ui = NS.ui;
  var api = NS.api;
  var el = ui.el;
  var icon = ui.icon;

  var BRIEF_MODES = [
    ['headlines', 'Заголовки'],
    ['short', 'Коротко'],
    ['detailed', 'Подробно'],
    ['compare', 'Сравнение источников'],
    ['last_hour', 'За последний час'],
    ['morning', 'Утренняя сводка'],
    ['evening', 'Вечерняя сводка'],
    ['query', 'По запросу']
  ];
  var BRIEF_MODE_LABELS = {};
  BRIEF_MODES.forEach(function (pair) { BRIEF_MODE_LABELS[pair[0]] = pair[1]; });
  var CATEGORY_DATALIST_ID = 'eva-news-categories';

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

  function describeError(item) {
    if (typeof item === 'string') return item;
    if (typeof item === 'number') return String(item);
    if (item && typeof item === 'object') {
      var name = item.source || item.name || item.source_id || item.id;
      var msg = item.error || item.message || item.detail;
      if (name && msg) return String(name) + ': ' + String(msg);
      if (msg) return String(msg);
      if (name) return String(name);
      try { return JSON.stringify(item); } catch (e) { return 'Ошибка источника'; }
    }
    return 'Ошибка источника';
  }

  NS.sections.newsfeed = {
    title: 'Новости (лента)',
    icon: 'newspaper',
    mount: function (root, mountOptions) {
      var embedded = !!(mountOptions && mountOptions.embedded);
      var only = mountOptions && (mountOptions.only === 'sources' || mountOptions.only === 'overview') ? mountOptions.only : '';
      var alive = true;
      var sources = [];
      var headlines = null;
      var briefText = '';
      var knownCategories = [];
      var sourcesSeq = 0;
      var newsSeq = 0;
      var briefSeq = 0;

      var moduleAlert = el('div', { class: 'alert', hidden: true });

      // ===== Сводка =====
      var briefMode = el('select', { class: 'input select', attrs: { 'aria-label': 'Режим сводки' } });
      BRIEF_MODES.forEach(function (pair) { briefMode.appendChild(el('option', { value: pair[0], text: pair[1] })); });
      var briefCategory = el('select', { class: 'input select', attrs: { 'aria-label': 'Категория для сводки' } }, el('option', { value: '', text: 'Все категории' }));
      var briefQuery = el('input', {
        class: 'input',
        type: 'text',
        autocomplete: 'off',
        placeholder: 'Например: технологии и нейросети'
      });
      var briefQueryField = field('Запрос', briefQuery, 'Используется только в режиме «По запросу».');
      briefQueryField.hidden = true;
      var briefMsg = el('div', { class: 'alert', hidden: true });
      var briefResult = el('div', { class: 'brief-result', hidden: true });
      var briefBtn = ui.button({ label: 'Сформировать сводку', icon: 'newspaper', variant: 'primary', type: 'submit' });
      var briefForm = el('form', { class: 'form-stack', novalidate: true },
        el('div', { class: 'form-grid' },
          field('Режим', briefMode),
          field('Категория', briefCategory),
          briefQueryField
        ),
        el('div', { class: 'form-actions' }, briefBtn),
        briefMsg
      );
      var briefCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('sparkles', 18), el('span', { text: 'Сводка новостей' }))
        ),
        el('p', { class: 'card__sub', text: 'Сводка строится по загруженным заголовкам. Текст озвучивается встроенным голосом станции.' }),
        briefForm,
        briefResult
      );

      // ===== Лента =====
      var categoryFilter = el('select', { class: 'input select', attrs: { 'aria-label': 'Фильтр по категории' } }, el('option', { value: '', text: 'Все категории' }));
      var headlinesMeta = el('span', { class: 'muted small', text: 'Обновлено: —' });
      var headlinesBox = el('div', { class: 'news-list' });
      var refreshFeedsBtn = ui.button({ label: 'Обновить ленты', icon: 'refresh', variant: 'soft' });
      var headlinesCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('newspaper', 18), el('span', { text: 'Лента' })),
          refreshFeedsBtn
        ),
        el('div', { class: 'news-toolbar' },
          el('label', { class: 'field field--inline' },
            el('span', { class: 'field__label', text: 'Категория' }),
            categoryFilter
          ),
          headlinesMeta
        ),
        headlinesBox
      );

      // ===== Источники =====
      var sourcesMsg = el('div', { class: 'alert', hidden: true });
      var sourcesBox = el('div', { class: 'source-list' });
      var sourceCount = el('span', { class: 'badge badge--neutral', text: '0' });
      var sourceName = el('input', { class: 'input', type: 'text', autocomplete: 'off', placeholder: 'Например, «Технологии»' });
      var sourceUrl = el('input', { class: 'input', type: 'url', inputmode: 'url', autocomplete: 'off', spellcheck: false, placeholder: 'https://<адрес-ленты>/rss.xml' });
      var sourceCategory = el('input', { class: 'input', type: 'text', autocomplete: 'off', list: CATEGORY_DATALIST_ID, placeholder: 'Например, tech' });
      var sourceRegion = el('input', { class: 'input', type: 'text', autocomplete: 'off', placeholder: 'Например, ru или world' });
      var sourceEnabled = ui.switchControl({ label: 'Источник включён', checked: true });
      var sourceMsg = el('div', { class: 'alert', hidden: true });
      var addSourceBtn = ui.button({ label: 'Добавить источник', icon: 'plus', variant: 'primary', type: 'submit' });
      var addSourceForm = el('form', { class: 'form-stack', novalidate: true },
        field('Название', sourceName),
        field('URL RSS-ленты', sourceUrl, 'Только http/https.'),
        el('div', { class: 'field-row' }, field('Категория', sourceCategory), field('Регион', sourceRegion)),
        sourceEnabled.root,
        sourceMsg,
        el('div', { class: 'form-actions' }, addSourceBtn)
      );
      var sourcesCard = el('section', { class: 'card' },
        el('div', { class: 'card__head' },
          el('h2', { class: 'card__title' }, icon('list', 18), el('span', { text: 'Источники' })),
          sourceCount
        ),
        sourcesMsg,
        sourcesBox,
        el('details', { class: 'add-source' },
          el('summary', null, icon('plus', 16), el('span', { text: 'Добавить источник' })),
          addSourceForm
        )
      );

      // ===== Шапка =====
      var refreshBtn = ui.button({ label: 'Обновить', icon: 'refresh', variant: 'soft' });
      if (embedded) {
        root.appendChild(el('div', { class: 'tab-actions' }, refreshBtn));
      } else {
        root.appendChild(el('div', { class: 'view-head' },
          el('div', null,
            el('h1', { class: 'view-title', text: 'Новости' }),
            el('p', { class: 'view-sub', text: 'Лента из ваших источников и сводки для голосового озвучивания.' })
          ),
          el('div', { class: 'view-actions' }, refreshBtn)
        ));
      }
      root.appendChild(moduleAlert);
      if (only === 'sources') {
        root.appendChild(sourcesCard);
      } else if (only === 'overview') {
        root.appendChild(briefCard);
        root.appendChild(headlinesCard);
      } else {
        root.appendChild(briefCard);
        root.appendChild(el('div', { class: 'news-layout' }, headlinesCard, sourcesCard));
      }

      var categoryDatalist = el('datalist', { attrs: { id: CATEGORY_DATALIST_ID } });
      root.appendChild(categoryDatalist);

      function refreshCategoryControls() {
        var set = {};
        sources.forEach(function (s) { if (s && typeof s.category === 'string' && s.category.trim()) set[s.category.trim()] = true; });
        if (headlines && Array.isArray(headlines.items)) {
          headlines.items.forEach(function (it) { if (it && typeof it.category === 'string' && it.category.trim()) set[it.category.trim()] = true; });
        }
        if (categoryFilter.value) set[categoryFilter.value] = true;
        if (briefCategory.value) set[briefCategory.value] = true;
        var list = Object.keys(set).sort();
        knownCategories = list;

        ui.clear(categoryDatalist);
        list.forEach(function (c) { categoryDatalist.appendChild(el('option', { value: c })); });

        [[categoryFilter, 'Все категории'], [briefCategory, 'Все категории']].forEach(function (pair) {
          var select = pair[0];
          var current = select.value;
          ui.clear(select);
          select.appendChild(el('option', { value: '', text: pair[1] }));
          list.forEach(function (c) { select.appendChild(el('option', { value: c, text: c })); });
          select.value = list.indexOf(current) >= 0 ? current : '';
        });
      }

      function renderBrief(data) {
        ui.clear(briefResult);
        briefResult.hidden = false;
        data = data && typeof data === 'object' ? data : {};
        var mode = data.mode && BRIEF_MODE_LABELS[data.mode] ? BRIEF_MODE_LABELS[data.mode] : (BRIEF_MODE_LABELS[briefMode.value] || 'Сводка');
        var text = typeof data.text === 'string' ? data.text.trim() : '';
        briefText = text;

        var badges = el('div', { class: 'badge-row' },
          el('span', { class: 'badge badge--accent', text: mode })
        );
        var metaParts = [];
        if (data.provider) metaParts.push('Провайдер: ' + data.provider);
        if (Array.isArray(data.items)) metaParts.push('Заголовков: ' + data.items.length);
        var head = el('div', { class: 'brief-result__head' },
          el('h3', { class: 'brief-result__title', text: 'Сводка готова' }),
          badges
        );
        briefResult.appendChild(head);
        if (metaParts.length) briefResult.appendChild(el('p', { class: 'brief-result__meta', text: metaParts.join(' · ') }));
        if (!text) {
          briefResult.appendChild(ui.notice('Панель не вернула текст сводки.', 'warn'));
          return;
        }
        briefResult.appendChild(el('div', { class: 'brief-text', text: text }));
        var speakMsg = el('div', { class: 'alert', hidden: true });
        var speakBtn = ui.button({ label: 'Озвучить', icon: 'volume', variant: 'soft' });
        speakBtn.addEventListener('click', function () {
          ui.withBusy(speakBtn, async function () {
            try {
              try {
                await api.post('/news/speak', { text: text });
              } catch (err) {
                if (err && err.status === 404) await api.post('/voice/speak', { text: text });
                else throw err;
              }
              if (!alive) return;
              ui.showAlert(speakMsg, 'Сводка отправлена на озвучивание.', 'success');
            } catch (err) {
              if (alive) ui.showAlert(speakMsg, err.message || 'Не удалось озвучить сводку.', 'error');
            }
          });
        });
        briefResult.appendChild(el('div', { class: 'form-actions' }, speakBtn));
        briefResult.appendChild(speakMsg);
      }

      briefMode.addEventListener('change', function () {
        briefQueryField.hidden = briefMode.value !== 'query';
        if (briefMode.value === 'query') briefQuery.focus();
      });

      briefForm.addEventListener('submit', function (event) {
        event.preventDefault();
        var seq = ++briefSeq;
        var mode = briefMode.value;
        var query = briefQuery.value.trim();
        if (mode === 'query' && !query) {
          ui.showAlert(briefMsg, 'Введите запрос для режима «По запросу».', 'error');
          briefQuery.focus();
          return;
        }
        var body = { mode: mode };
        if (briefCategory.value) body.category = briefCategory.value;
        if (mode === 'query') body.query = query;
        ui.withBusy(briefBtn, async function () {
          ui.showAlert(briefMsg, 'Формируем сводку…', 'info');
          try {
            var data = await api.post('/news/brief', body);
            if (!alive || seq !== briefSeq) return;
            if (data && typeof data === 'object' && data.error) {
              ui.showAlert(briefMsg, String(data.error), 'error');
              return;
            }
            briefMsg.hidden = true;
            renderBrief(data);
          } catch (err) {
            if (alive) ui.showAlert(briefMsg, err.message || 'Не удалось сформировать сводку.', 'error');
          }
        });
      });

      function formatErrors(errors) {
        if (!Array.isArray(errors) || !errors.length) return null;
        var box = el('div', { class: 'alert alert--warn source-errors' },
          icon('alert', 18),
          el('div', null,
            el('strong', { text: 'Недоступные источники' }),
            el('ul', { class: 'source-errors__list' }, errors.map(function (e) {
              return el('li', { text: describeError(e) });
            }))
          )
        );
        return box;
      }

      function newsItem(item) {
        item = item && typeof item === 'object' ? item : {};
        var title = item.title ? String(item.title) : 'Без заголовка';
        var safe = ui.safeExternalUrl(item.url);
        var titleNode = safe
          ? ui.externalLink(safe, title, 'news-item__link')
          : el('span', { class: 'news-item__link news-item__link--plain', text: title });
        var metaParts = [];
        if (item.source) metaParts.push(String(item.source));
        if (item.category) metaParts.push(String(item.category));
        metaParts.push(ui.formatDateTime(item.published_at));
        var card = el('article', { class: 'news-item' },
          el('h3', { class: 'news-item__title' }, titleNode),
          el('div', { class: 'news-item__meta' },
            icon('clock', 14),
            el('span', { text: metaParts.join(' · ') })
          )
        );
        if (item.description) card.appendChild(el('p', { class: 'news-item__desc', text: String(item.description) }));
        return card;
      }

      function renderHeadlines() {
        ui.clear(headlinesBox);
        if (!headlines) {
          headlinesBox.appendChild(ui.notice('Лента недоступна.', 'warn'));
          return;
        }
        var items = Array.isArray(headlines.items) ? headlines.items : [];
        var errors = Array.isArray(headlines.errors) ? headlines.errors : [];
        headlinesMeta.textContent = 'Обновлено: ' + (headlines.updated_at ? ui.formatDateTime(headlines.updated_at) : '—');
        var warnings = formatErrors(errors);
        if (warnings) headlinesBox.appendChild(warnings);
        if (!items.length) {
          headlinesBox.appendChild(ui.emptyState(errors.length ? 'Новостей нет: источники вернули ошибки.' : 'Новостей пока нет. Добавьте источник или обновите ленты.', 'newspaper'));
          return;
        }
        headlinesBox.appendChild(el('p', { class: 'muted small', text: 'Показано новостей: ' + items.length + '. Содержимое — внешние данные, ссылки открываются в новой вкладке.' }));
        items.forEach(function (item) { headlinesBox.appendChild(newsItem(item)); });
      }

      async function loadHeadlines(showSkeleton) {
        var seq = ++newsSeq;
        if (showSkeleton) {
          ui.clear(headlinesBox);
          headlinesBox.appendChild(ui.loadingRow('Загружаем новости…'));
        }
        var params = new URLSearchParams();
        if (categoryFilter.value) params.set('category', categoryFilter.value);
        params.set('limit', '50');
        try {
          var data = await api.get('/news?' + params.toString());
          if (!alive || seq !== newsSeq) return;
          headlines = data && typeof data === 'object' ? data : { items: [], errors: [] };
          refreshCategoryControls();
          renderHeadlines();
        } catch (err) {
          if (!alive || seq !== newsSeq) return;
          headlines = null;
          headlinesMeta.textContent = 'Обновлено: —';
          ui.clear(headlinesBox);
          headlinesBox.appendChild(ui.notice(err.message || 'Не удалось загрузить новости.', 'error'));
          var retry = ui.button({ label: 'Повторить', icon: 'refresh', variant: 'soft' });
          retry.addEventListener('click', function () { ui.withBusy(retry, function () { return loadHeadlines(true); }).catch(function () {}); });
          headlinesBox.appendChild(el('div', { class: 'form-actions' }, retry));
        }
      }

      function renderSources() {
        ui.clear(sourcesBox);
        sourceCount.textContent = String(sources.length);
        if (!sources.length) {
          sourcesBox.appendChild(ui.emptyState('Источники не добавлены. Добавьте RSS-ленту, чтобы получать новости.', 'newspaper'));
          return;
        }
        sources.forEach(function (source) {
          if (!source || typeof source !== 'object') return;
          var id = source.id === undefined || source.id === null ? '' : String(source.id);
          var name = source.name ? String(source.name) : 'Без названия';
          var badges = [];
          if (source.category) badges.push(el('span', { class: 'badge badge--accent', text: String(source.category) }));
          if (source.region) badges.push(el('span', { class: 'badge badge--neutral', text: String(source.region) }));
          if (source.enabled === false) badges.push(el('span', { class: 'badge badge--warn', text: 'Отключён' }));
          var deleteBtn = ui.button({ label: 'Удалить', icon: 'trash', variant: 'danger' });
          deleteBtn.addEventListener('click', function () {
            ui.withBusy(deleteBtn, async function () {
              var ok = await ui.confirmDialog({
                title: 'Удалить источник?',
                message: 'Источник «' + name + '» будет удалён из списка.',
                confirmText: 'Удалить',
                danger: true
              });
              if (!ok) return;
              try {
                await api.del('/news/sources/' + encodeURIComponent(id));
                if (!alive) return;
                ui.toast('Источник удалён.', 'success');
                await loadSources(false);
                loadHeadlines(false);
              } catch (err) {
                if (alive) ui.showAlert(sourceMsg, err.message || 'Не удалось удалить источник.', 'error');
              }
            });
          });
          var urlNode = ui.externalLink(source.url, source.url ? String(source.url) : 'URL не указан', 'source__url');
          var card = el('article', { class: 'source' },
            el('div', { class: 'source__main' },
              el('h3', { class: 'source__name', text: name }),
              badges.length ? el('div', { class: 'badge-row' }, badges) : null,
              urlNode
            ),
            el('div', { class: 'source__actions' }, deleteBtn)
          );
          sourcesBox.appendChild(card);
        });
      }

      async function loadSources(showSkeleton) {
        var seq = ++sourcesSeq;
        if (showSkeleton) {
          ui.clear(sourcesBox);
          sourcesBox.appendChild(ui.loadingRow('Загружаем источники…'));
        }
        try {
          var data = await api.get('/news/sources');
          if (!alive || seq !== sourcesSeq) return;
          sources = ui.asList(data, ['sources']).filter(function (s) { return s && typeof s === 'object'; });
          refreshCategoryControls();
          renderSources();
        } catch (err) {
          if (!alive || seq !== sourcesSeq) return;
          sources = [];
          sourceCount.textContent = '—';
          ui.clear(sourcesBox);
          sourcesBox.appendChild(ui.notice(err.message || 'Не удалось загрузить источники.', 'error'));
          var retry = ui.button({ label: 'Повторить', icon: 'refresh', variant: 'soft' });
          retry.addEventListener('click', function () { ui.withBusy(retry, function () { return loadSources(true); }).catch(function () {}); });
          sourcesBox.appendChild(el('div', { class: 'form-actions' }, retry));
        }
      }

      addSourceForm.addEventListener('submit', function (event) {
        event.preventDefault();
        var name = sourceName.value.trim();
        var url = validHttpUrl(sourceUrl.value);
        if (!name) {
          ui.showAlert(sourceMsg, 'Укажите название источника.', 'error');
          sourceName.focus();
          return;
        }
        if (!url) {
          ui.showAlert(sourceMsg, 'Укажите корректный http/https-адрес RSS-ленты.', 'error');
          sourceUrl.focus();
          return;
        }
        if (!addSourceBtn.getAttribute('aria-busy')) {
          ui.withBusy(addSourceBtn, async function () {
            var body = {
              name: name,
              url: url,
              category: sourceCategory.value.trim(),
              region: sourceRegion.value.trim(),
              enabled: sourceEnabled.input.checked
            };
            try {
              await api.post('/news/sources', body);
              if (!alive) return;
              sourceName.value = '';
              sourceUrl.value = '';
              sourceCategory.value = '';
              sourceRegion.value = '';
              sourceEnabled.input.checked = true;
              ui.showAlert(sourceMsg, 'Источник добавлен.', 'success');
              ui.toast('Источник добавлен.', 'success');
              await loadSources(false);
            } catch (err) {
              if (alive) ui.showAlert(sourceMsg, err.message || 'Не удалось добавить источник.', 'error');
            }
          });
        }
      });

      refreshFeedsBtn.addEventListener('click', function () {
        ui.withBusy(refreshFeedsBtn, async function () {
          try {
            var refreshed = await api.post('/news/refresh', {});
            if (!alive) return;
            var resultText = 'Ленты обновлены.';
            if (refreshed && typeof refreshed === 'object') {
              if (typeof refreshed.count === 'number') resultText = 'Ленты обновлены. Новостей: ' + refreshed.count + '.';
              if (Array.isArray(refreshed.errors) && refreshed.errors.length) resultText += ' Недоступных источников: ' + refreshed.errors.length + '.';
            }
            ui.toast(resultText, Array.isArray(refreshed && refreshed.errors) && refreshed.errors.length ? 'warn' : 'success');
            await loadHeadlines(false);
            loadSources(false);
          } catch (err) {
            if (alive) ui.toast(err.message || 'Не удалось обновить ленты.', 'error');
          }
        });
      });

      categoryFilter.addEventListener('change', function () { loadHeadlines(false); });

      refreshBtn.addEventListener('click', function () {
        ui.withBusy(refreshBtn, function () {
          return Promise.all([loadSources(true), loadHeadlines(true)]);
        }).catch(function () {});
      });

      function updateModuleAlert() {
        var dash = NS.store && NS.store.dashboard;
        var modules = dash && dash.modules && typeof dash.modules === 'object' ? dash.modules : null;
        if (modules && modules.news === false) {
          ui.showAlert(moduleAlert, 'Модуль «Новости» отключён в разделе «Настройки → Дополнительно». Команды могут быть недоступны.', 'warn');
        } else {
          moduleAlert.hidden = true;
        }
      }
      var off = NS.on('eva:dashboard', updateModuleAlert);

      refreshCategoryControls();
      updateModuleAlert();
      loadSources(true);
      loadHeadlines(true);

      return function () {
        alive = false;
        sourcesSeq++;
        newsSeq++;
        briefSeq++;
        off();
      };
    }
  };
})();
