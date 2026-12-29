/* EVA Control Center — темизация (тёмная / светлая / авто). */
(function () {
  'use strict';
  var NS = window.EVA = window.EVA || {};
  var KEY = 'eva.theme.v1';
  var MODES = ['auto', 'light', 'dark'];
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
  var listeners = [];
  var mode = readMode();

  function readMode() {
    try {
      var saved = localStorage.getItem(KEY);
      return MODES.indexOf(saved) >= 0 ? saved : 'auto';
    } catch (e) {
      return 'auto';
    }
  }

  function prefersLight() {
    return !!(media && media.matches);
  }

  function resolve(m) {
    if (m === 'light' || m === 'dark') return m;
    return prefersLight() ? 'light' : 'dark';
  }

  function notify() {
    listeners.slice().forEach(function (fn) {
      try { fn(mode, resolve(mode)); } catch (e) { /* слушатель не должен ломать тему */ }
    });
  }

  function apply() {
    var value = resolve(mode);
    document.documentElement.dataset.theme = value;
    document.documentElement.dataset.themeMode = mode;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', value === 'light' ? '#f3f4f8' : '#0b0c10');
    notify();
  }

  function set(next) {
    if (MODES.indexOf(next) < 0) next = 'auto';
    mode = next;
    try { localStorage.setItem(KEY, mode); } catch (e) { /* localStorage может быть недоступен */ }
    apply();
  }

  function toggle() {
    set(resolve(mode) === 'light' ? 'dark' : 'light');
  }

  function onChange(fn) {
    if (typeof fn !== 'function') return function () {};
    listeners.push(fn);
    return function () {
      var i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    };
  }

  if (media) {
    var onSystemChange = function () { if (mode === 'auto') apply(); };
    if (media.addEventListener) media.addEventListener('change', onSystemChange);
    else if (media.addListener) media.addListener(onSystemChange);
  }

  // Синхронизация между вкладками.
  window.addEventListener('storage', function (event) {
    if (event.key !== KEY) return;
    var next = MODES.indexOf(event.newValue) >= 0 ? event.newValue : 'auto';
    if (next !== mode) {
      mode = next;
      apply();
    }
  });

  apply();

  NS.theme = {
    modes: MODES.slice(),
    get: function () { return mode; },
    resolved: function () { return resolve(mode); },
    set: set,
    toggle: toggle,
    onChange: onChange
  };
})();
