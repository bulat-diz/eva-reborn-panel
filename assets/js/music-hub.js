/* EVA Control Center — раздел «Музыка» v2: YouTube Music, радио, подкасты и избранное. */
(function () {
  'use strict';
  var NS = window.EVA = window.EVA || {};
  var ui = NS.ui;
  var api = NS.api;
  var el = ui.el;
  var icon = ui.icon;
  var player = NS.player;

  var SECTIONS = [
    { id: 'ytmusic', label: 'YouTube Music', icon: 'music', module: 'ytmusic' },
    { id: 'radio', label: 'Радио', icon: 'radio', module: 'radio' },
    { id: 'podcasts', label: 'Подкасты', icon: 'podcast', module: 'podcasts' },
    { id: 'favorites', label: 'Избранное', icon: 'heart', module: 'radio', options: { only: 'favorites' } }
  ];

  function writeHash(tabId) {
    var target = '#/music?tab=' + encodeURIComponent(tabId);
    try { history.replaceState(null, '', target); } catch (e) { /* ignore */ }
  }

  function embedSection(item) {
    return function (panel) {
      var module = NS.sections[item.module];
      if (!module || typeof module.mount !== 'function') {
        panel.appendChild(ui.notice('Модуль недоступен.', 'error'));
        return null;
      }
      var options = { embedded: true };
      if (item.options) Object.keys(item.options).forEach(function (key) { options[key] = item.options[key]; });
      return module.mount(panel, options);
    };
  }

  NS.sections.music = {
    title: 'Музыка',
    icon: 'music',
    mount: function (root, opts) {
      var alive = true;

      // ===== Общий мини-плеер =====
      var playerBadge = el('span', { class: 'badge badge--neutral', text: 'Тишина' });
      var playerTitle = el('strong', { class: 'music-hub-player__title', text: 'Ничего не играет' });
      var playerSub = el('span', { class: 'music-hub-player__sub', text: '' });
      var playerError = el('div', { class: 'alert', hidden: true });
      var toggleBtn = ui.button({ icon: 'play', variant: 'primary', ariaLabel: 'Воспроизвести', title: 'Воспроизвести', disabled: true });
      var prevBtn = ui.button({ icon: 'skip-back', variant: 'ghost', ariaLabel: 'Предыдущий', title: 'Предыдущий', disabled: true });
      var nextBtn = ui.button({ icon: 'skip-forward', variant: 'ghost', ariaLabel: 'Следующий', title: 'Следующий', disabled: true });
      var stopBtn = ui.button({ icon: 'stop', variant: 'ghost', ariaLabel: 'Остановить', title: 'Остановить', disabled: true });
      var playerCard = el('section', { class: 'card music-hub-player', hidden: true },
        el('div', { class: 'music-hub-player__main' },
          el('div', { class: 'music-hub-player__text' },
            el('div', { class: 'music-hub-player__eyebrow' }, icon('music', 14), el('span', { text: 'Сейчас играет' }), playerBadge),
            playerTitle,
            playerSub
          ),
          el('div', { class: 'music-hub-player__actions' }, prevBtn, toggleBtn, nextBtn, stopBtn)
        ),
        playerError
      );

      root.appendChild(el('div', { class: 'view-head' },
        el('div', null,
          el('h1', { class: 'view-title', text: 'Музыка' }),
          el('p', { class: 'view-sub', text: 'Треки, радио, подкасты и избранные станции.' })
        )
      ));
      root.appendChild(playerCard);

      var tabs = ui.tabs({
        label: 'Разделы музыки',
        initial: opts && opts.tab ? opts.tab : 'ytmusic',
        keepMounted: false,
        onChange: function (tabId) { writeHash(tabId); },
        tabs: SECTIONS.map(function (item) {
          return { id: item.id, label: item.label, icon: item.icon, render: embedSection(item) };
        })
      });
      root.appendChild(tabs.root);

      // ===== Мини-плеер =====
      function currentInfo() {
        var online = !!(NS.store && NS.store.online && NS.store.dashboard);
        return online && player ? player.info(NS.store.dashboard) : null;
      }

      function setIcon(btn, name) {
        ui.clear(btn);
        btn.appendChild(icon(name, 18));
      }

      function applyPlayer() {
        var info = currentInfo();
        if (!info || info.kind === 'none') {
          playerCard.hidden = true;
          return;
        }
        playerCard.hidden = false;
        playerBadge.textContent = info.kindLabel;
        playerBadge.className = 'badge ' + (info.error ? 'badge--bad' : info.playing ? 'badge--ok' : info.paused ? 'badge--warn' : 'badge--neutral');
        playerTitle.textContent = info.title;
        playerSub.textContent = [info.status, info.subtitle].filter(Boolean).join(' · ');
        if (info.error) ui.showAlert(playerError, info.error, 'warn');
        else playerError.hidden = true;
        prevBtn.hidden = !info.canSkip;
        nextBtn.hidden = !info.canSkip;
        toggleBtn.disabled = !info.canToggle;
        prevBtn.disabled = !info.canSkip;
        nextBtn.disabled = !info.canSkip;
        stopBtn.disabled = !info.canStop;
        if (info.playing) {
          setIcon(toggleBtn, 'pause');
          toggleBtn.setAttribute('aria-label', 'Пауза');
          toggleBtn.title = 'Пауза';
        } else {
          setIcon(toggleBtn, 'play');
          toggleBtn.setAttribute('aria-label', 'Продолжить');
          toggleBtn.title = 'Продолжить';
        }
      }

      function run(btn, task) {
        ui.withBusy(btn, function () {
          var info = currentInfo();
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

      toggleBtn.addEventListener('click', function () { run(toggleBtn, function (info) { return player.toggle(info); }); });
      prevBtn.addEventListener('click', function () { run(prevBtn, function (info) { return player.skip(info, 'previous'); }); });
      nextBtn.addEventListener('click', function () { run(nextBtn, function (info) { return player.skip(info, 'next'); }); });
      stopBtn.addEventListener('click', function () { run(stopBtn, function (info) { return player.stop(info); }); });

      var off = NS.on('eva:dashboard', function () { if (alive) applyPlayer(); });
      applyPlayer();

      NS.sections.music.setTab = function (tabId) { tabs.activate(tabId, { silent: true }); };

      return function () {
        alive = false;
        delete NS.sections.music.setTab;
        off();
        tabs.destroy();
      };
    }
  };
})();
