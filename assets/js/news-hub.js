/* EVA Control Center — раздел «Новости» v2: сводка, источники и расписание. */
(function () {
  'use strict';
  var NS = window.EVA = window.EVA || {};
  var ui = NS.ui;
  var api = NS.api;
  var el = ui.el;
  var icon = ui.icon;

  var DAY_LABELS = { 0: 'Вс', 1: 'Пн', 2: 'Вт', 3: 'Ср', 4: 'Чт', 5: 'Пт', 6: 'Сб' };

  function writeHash(tabId) {
    var target = '#/news?tab=' + encodeURIComponent(tabId);
    try { history.replaceState(null, '', target); } catch (e) { /* ignore */ }
  }

  function daysText(days) {
    if (!Array.isArray(days)) return '';
    return days.map(function (day) {
      var n = Number(day);
      return isFinite(n) && DAY_LABELS[n] ? DAY_LABELS[n] : '';
    }).filter(Boolean).join(', ');
  }

  function isNewsSchedule(item) {
    if (!item || typeof item !== 'object') return false;
    if (item.action === 'news') return true;
    var name = item.name ? String(item.name).toLowerCase() : '';
    return name.indexOf('новост') >= 0;
  }

  function renderScheduleCard(item) {
    var enabled = item.enabled === true;
    var bits = [];
    if (item.last_run) bits.push('Последний запуск: ' + ui.formatDateTime(item.last_run));
    if (typeof item.last_error === 'string' && item.last_error.trim()) bits.push('Ошибка: ' + item.last_error.trim());
    return el('article', { class: 'schedule' + (enabled ? ' is-enabled' : '') },
      el('div', { class: 'schedule__title-row' },
        el('h3', { class: 'schedule__name', text: item.name ? String(item.name) : 'Новости' }),
        el('span', { class: 'badge ' + (enabled ? 'badge--ok' : 'badge--neutral'), text: enabled ? 'Включено' : 'Выключено' })
      ),
      el('div', { class: 'schedule__meta' },
        el('span', { class: 'schedule__time', text: item.time ? String(item.time) : '—' }),
        el('span', { class: 'schedule__action' }, icon('newspaper', 14), el('span', { text: 'Новости' })),
        daysText(item.days) ? el('span', { class: 'muted small', text: daysText(item.days) }) : null
      ),
      bits.length ? el('p', { class: 'muted small', text: bits.join(' · ') }) : null
    );
  }

  function scheduleTab(panel, navigate) {
    var alive = true;
    var seq = 0;
    var listBox = el('div', { class: 'schedule-list' });
    var openBtn = ui.button({ label: 'Открыть автоматизацию', icon: 'clock', variant: 'soft' });
    openBtn.addEventListener('click', function () { navigate('settings', 'automation'); });
    panel.appendChild(el('section', { class: 'card' },
      el('div', { class: 'card__head' },
        el('h2', { class: 'card__title' }, icon('clock', 18), el('span', { text: 'Новости по расписанию' }))
      ),
      el('p', { class: 'card__sub', text: 'Расписания с действием «Новости». Заголовки в ленте остаются локальными и не переписываются ИИ.' }),
      listBox,
      el('div', { class: 'form-actions' }, openBtn)
    ));

    async function load(showSkeleton) {
      var my = ++seq;
      if (showSkeleton) {
        ui.clear(listBox);
        listBox.appendChild(ui.loadingRow('Загружаем расписания…'));
      }
      try {
        var data = await api.get('/automation/schedules');
        if (!alive || my !== seq) return;
        var schedules = ui.asList(data, ['schedules']).filter(isNewsSchedule);
        ui.clear(listBox);
        if (!schedules.length) {
          listBox.appendChild(ui.emptyState('Новостных расписаний нет. Их можно создать в разделе «Настройки → Автоматизация».', 'clock'));
          return;
        }
        schedules.forEach(function (item) { listBox.appendChild(renderScheduleCard(item)); });
      } catch (err) {
        if (!alive || my !== seq) return;
        ui.clear(listBox);
        listBox.appendChild(ui.notice((err && err.message) || 'Не удалось загрузить расписания.', 'error'));
        var retry = ui.button({ label: 'Повторить', icon: 'refresh', variant: 'soft' });
        retry.addEventListener('click', function () { ui.withBusy(retry, function () { return load(true); }).catch(function () {}); });
        listBox.appendChild(el('div', { class: 'form-actions' }, retry));
      }
    }

    load(true);
    return function () { alive = false; seq++; };
  }

  function newsfeedTab(only) {
    return function (panel) {
      if (!NS.sections.newsfeed || typeof NS.sections.newsfeed.mount !== 'function') {
        panel.appendChild(ui.notice('Модуль новостей недоступен.', 'error'));
        return null;
      }
      return NS.sections.newsfeed.mount(panel, { embedded: true, only: only });
    };
  }

  NS.sections.news = {
    title: 'Новости',
    icon: 'newspaper',
    mount: function (root, opts) {
      var navigate = opts && typeof opts.navigate === 'function' ? opts.navigate : function () {};

      root.appendChild(el('div', { class: 'view-head' },
        el('div', null,
          el('h1', { class: 'view-title', text: 'Новости' }),
          el('p', { class: 'view-sub', text: 'Лента из ваших источников, источники и расписание. Заголовки остаются локальными.' })
        )
      ));

      var tabs = ui.tabs({
        label: 'Разделы новостей',
        initial: opts && opts.tab ? opts.tab : 'overview',
        keepMounted: false,
        onChange: function (tabId) { writeHash(tabId); },
        tabs: [
          { id: 'overview', label: 'Сводка', icon: 'newspaper', render: newsfeedTab('overview') },
          { id: 'sources', label: 'Источники', icon: 'list', render: newsfeedTab('sources') },
          { id: 'schedule', label: 'Расписание', icon: 'clock', render: function (panel) { return scheduleTab(panel, navigate); } }
        ]
      });
      root.appendChild(tabs.root);

      NS.sections.news.setTab = function (tabId) { tabs.activate(tabId, { silent: true }); };

      return function () {
        delete NS.sections.news.setTab;
        tabs.destroy();
      };
    }
  };
})();
