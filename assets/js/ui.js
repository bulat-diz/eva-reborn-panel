/* EVA Control Center — общие UI-хелперы: безопасный DOM, форматирование, уведомления. */
(function () {
  'use strict';
  var NS = window.EVA = window.EVA || {};
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var busy = new WeakMap();
  NS.sections = NS.sections || {};

  function appendChildren(node, children) {
    children.forEach(function (child) {
      if (child === null || child === undefined || child === false) return;
      if (Array.isArray(child)) {
        appendChildren(node, child);
      } else if (child instanceof Node) {
        node.appendChild(child);
      } else {
        node.appendChild(document.createTextNode(String(child)));
      }
    });
  }

  /**
   * Создать DOM-узел безопасно. Текст и данные API передаются только через
   * textContent / setAttribute; вставка сырого HTML исключена.
   */
  function el(tag, props, ...children) {
    var node = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (key) {
        var value = props[key];
        if (value === null || value === undefined) return;
        if (key === 'class') {
          node.className = Array.isArray(value) ? value.filter(Boolean).join(' ') : String(value);
        } else if (key === 'text') {
          node.textContent = value === null || value === undefined ? '' : String(value);
        } else if (key === 'on') {
          Object.keys(value).forEach(function (eventName) {
            if (typeof value[eventName] === 'function') node.addEventListener(eventName, value[eventName]);
          });
        } else if (key === 'attrs') {
          Object.keys(value).forEach(function (name) {
            var attr = value[name];
            if (attr === null || attr === undefined || attr === false) return;
            node.setAttribute(name, attr === true ? '' : String(attr));
          });
        } else if (key === 'dataset') {
          Object.keys(value).forEach(function (name) {
            if (value[name] !== null && value[name] !== undefined) node.dataset[name] = String(value[name]);
          });
        } else if (key === 'style') {
          if (typeof value === 'string') node.style.cssText = value;
          else if (value && typeof value === 'object') {
            Object.keys(value).forEach(function (name) { node.style[name] = value[name]; });
          }
        } else if (key === 'value' || key === 'checked' || key === 'disabled' || key === 'hidden' ||
          key === 'selected' || key === 'required' || key === 'readOnly' || key === 'open') {
          node[key] = value;
        } else if (key === 'props') {
          if (value && typeof value === 'object') Object.assign(node, value);
        } else {
          if (value === false) return;
          node.setAttribute(key, value === true ? '' : String(value));
        }
      });
    }
    if (children.length) appendChildren(node, children);
    return node;
  }

  function clear(node) {
    if (!node) return;
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function icon(name, size) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    var paths = (NS.icons && NS.icons[name]) || (NS.icons && NS.icons.info) || [];
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('class', 'icon');
    if (size) {
      svg.setAttribute('width', String(size));
      svg.setAttribute('height', String(size));
    }
    paths.forEach(function (d) {
      var path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', d);
      svg.appendChild(path);
    });
    return svg;
  }

  function button(opts) {
    opts = opts || {};
    var cls = 'btn btn--' + (opts.variant || 'ghost');
    if (opts.className) cls += ' ' + opts.className;
    var node = el('button', {
      type: opts.type || 'button',
      class: cls,
      title: opts.title || null,
      disabled: !!opts.disabled,
      attrs: opts.ariaLabel ? { 'aria-label': opts.ariaLabel } : null,
      on: opts.onClick ? { click: opts.onClick } : null
    });
    if (opts.icon) node.appendChild(icon(opts.icon, 18));
    if (opts.label !== undefined && opts.label !== null && opts.label !== '') {
      node.appendChild(el('span', { text: opts.label }));
    }
    return node;
  }

  function withBusy(btn, task) {
    if (!btn || busy.has(btn)) return Promise.resolve();
    busy.set(btn, btn.disabled);
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    btn.classList.add('is-busy');
    var finish = function () {
      var wasDisabled = busy.get(btn);
      busy.delete(btn);
      if (btn.isConnected) {
        btn.disabled = wasDisabled;
        btn.removeAttribute('aria-busy');
        btn.classList.remove('is-busy');
      }
    };
    var result;
    try {
      result = task();
    } catch (err) {
      finish();
      return Promise.reject(err);
    }
    return Promise.resolve(result).then(function (value) {
      finish();
      return value;
    }, function (err) {
      finish();
      throw err;
    });
  }

  function toast(message, type, timeout) {
    var container = document.getElementById('toasts');
    if (!container) return;
    var kind = type || 'info';
    var ico = kind === 'success' ? 'check' : kind === 'error' ? 'alert' : kind === 'warn' ? 'alert' : 'info';
    while (container.children.length >= 4) container.removeChild(container.firstChild);
    var node = el('div', { class: 'toast toast--' + kind, attrs: { role: kind === 'error' ? 'alert' : 'status' } },
      icon(ico, 18), el('span', { class: 'toast__text', text: String(message === null || message === undefined ? '' : message) })
    );
    container.appendChild(node);
    var life = timeout || (kind === 'error' ? 6500 : 4200);
    window.setTimeout(function () {
      node.classList.add('is-leaving');
      window.setTimeout(function () {
        if (node.parentNode) node.parentNode.removeChild(node);
      }, 240);
    }, life);
  }

  function confirmDialog(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var dlg = document.getElementById('modal');
      if (!dlg || typeof dlg.showModal !== 'function') {
        resolve(window.confirm(opts.message || opts.title || 'Подтвердить действие?'));
        return;
      }
      if (dlg.open) dlg.close();
      clear(dlg);
      var settled = false;
      var title = el('h2', { class: 'modal__title', attrs: { id: 'confirm-title' } }, opts.title || 'Подтверждение');
      var body = el('p', { class: 'modal__text' }, opts.message || '');
      var cancelBtn = button({ label: opts.cancelText || 'Отмена', variant: 'ghost', onClick: function () { finish(false); } });
      var okBtn = button({
        label: opts.confirmText || 'Подтвердить',
        variant: opts.danger ? 'danger' : 'primary',
        onClick: function () { finish(true); }
      });
      dlg.appendChild(el('div', { class: 'modal__card' }, title, body, el('div', { class: 'modal__actions' }, cancelBtn, okBtn)));
      dlg.setAttribute('aria-labelledby', 'confirm-title');
      function onCancel(event) { event.preventDefault(); finish(false); }
      function onClose() { finish(false); }
      function onBackdrop(event) { if (event.target === dlg) finish(false); }
      function finish(value) {
        if (settled) return;
        settled = true;
        dlg.removeEventListener('cancel', onCancel);
        dlg.removeEventListener('close', onClose);
        dlg.removeEventListener('click', onBackdrop);
        if (dlg.open) dlg.close();
        resolve(value);
      }
      dlg.addEventListener('cancel', onCancel);
      dlg.addEventListener('close', onClose);
      dlg.addEventListener('click', onBackdrop);
      try {
        dlg.showModal();
      } catch (e) {
        finish(false);
        return;
      }
      cancelBtn.focus();
    });
  }

  function showAlert(node, text, kind) {
    if (!node) return;
    clear(node);
    if (!text) {
      node.hidden = true;
      return;
    }
    node.hidden = false;
    node.className = 'alert alert--' + (kind || 'info');
    var ico = kind === 'error' ? 'alert' : kind === 'warn' ? 'alert' : kind === 'success' ? 'check' : 'info';
    node.appendChild(icon(ico, 18));
    node.appendChild(el('span', { text: String(text) }));
  }

  function notice(text, kind) {
    var ico = kind === 'error' ? 'alert' : kind === 'warn' ? 'alert' : kind === 'success' ? 'check' : 'info';
    return el('div', { class: 'alert alert--' + (kind || 'info'), attrs: kind === 'error' ? { role: 'alert' } : null }, icon(ico, 18), el('span', { text: String(text) }));
  }

  function loadingRow(text) {
    return el('div', { class: 'loading-row', attrs: { role: 'status' } },
      el('span', { class: 'spinner', attrs: { 'aria-hidden': 'true' } }),
      el('span', { text: text || 'Загрузка…' })
    );
  }

  function emptyState(text, iconName) {
    return el('div', { class: 'empty' }, icon(iconName || 'info', 22), el('p', { text: text }));
  }

  function switchControl(opts) {
    opts = opts || {};
    var input = el('input', {
      type: 'checkbox',
      class: 'switch__input',
      checked: !!opts.checked,
      disabled: !!opts.disabled,
      attrs: { role: 'switch' }
    });
    if (opts.onChange) input.addEventListener('change', function () { opts.onChange(input.checked, input); });
    var label = el('label', { class: 'switch', title: opts.title || null },
      input,
      el('span', { class: 'switch__track', attrs: { 'aria-hidden': 'true' } }, el('span', { class: 'switch__thumb' })),
      el('span', { class: 'switch__text', text: opts.label || '' })
    );
    return { root: label, input: input };
  }

  function asList(data, keys) {
    if (Array.isArray(data)) return data;
    if (data && typeof data === 'object') {
      var all = (keys || []).concat(['items', 'results', 'data', 'list', 'providers', 'models', 'stations', 'facts', 'sources', 'favorites', 'episodes', 'schedules', 'history', 'lines', 'logs', 'tracks', 'songs']);
      for (var i = 0; i < all.length; i++) {
        if (Array.isArray(data[all[i]])) return data[all[i]];
      }
    }
    return [];
  }

  function safeExternalUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return '';
    var raw = value.trim();
    try {
      var url = new URL(raw);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
      return url.href;
    } catch (e) {
      return '';
    }
  }

  function externalLink(url, label, className) {
    var safe = safeExternalUrl(url);
    if (!safe) return el('span', { class: className || null, text: label || '' });
    return el('a', {
      class: className || null,
      href: safe,
      target: '_blank',
      rel: 'noopener noreferrer'
    }, label || safe);
  }

  function text(value, fallback) {
    if (value === null || value === undefined || value === '') return fallback === undefined ? '—' : fallback;
    return String(value);
  }

  function toDate(value) {
    if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
    if (typeof value === 'number' && isFinite(value)) {
      var ms = value < 1e12 ? value * 1000 : value;
      var d = new Date(ms);
      return isNaN(d.getTime()) ? null : d;
    }
    if (typeof value === 'string' && value.trim()) {
      var parsed = new Date(value);
      return isNaN(parsed.getTime()) ? null : parsed;
    }
    return null;
  }

  var dateTimeNoYear = null;
  var dateTimeWithYear = null;
  var timeFmt = null;
  var dateFmt = null;

  function formatters() {
    if (!dateTimeNoYear) {
      try {
        dateTimeNoYear = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        dateTimeWithYear = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
        timeFmt = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
        dateFmt = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
      } catch (e) {
        dateTimeNoYear = false;
      }
    }
    return !!dateTimeNoYear;
  }

  function formatDateTime(value) {
    var d = toDate(value);
    if (!d) return '—';
    if (!formatters()) return d.toLocaleString();
    var sameYear = d.getFullYear() === new Date().getFullYear();
    return (sameYear ? dateTimeNoYear : dateTimeWithYear).format(d);
  }

  function formatTime(value) {
    var d = toDate(value);
    if (!d) return '—';
    if (!formatters()) return d.toLocaleTimeString();
    return timeFmt.format(d);
  }

  function formatDate(value) {
    var d = toDate(value);
    if (!d) return '—';
    if (!formatters()) return d.toLocaleDateString();
    return dateFmt.format(d);
  }

  function isBlank(value) {
    return value === null || value === undefined || value === '' || (typeof value === 'number' && !isFinite(value));
  }

  function formatUptime(totalSeconds) {
    if (isBlank(totalSeconds)) return '—';
    var sec = Number(totalSeconds);
    if (!isFinite(sec) || sec < 0) return '—';
    sec = Math.floor(sec);
    var days = Math.floor(sec / 86400);
    var hours = Math.floor((sec % 86400) / 3600);
    var minutes = Math.floor((sec % 3600) / 60);
    if (days > 0) return days + ' д ' + hours + ' ч ' + minutes + ' мин';
    if (hours > 0) return hours + ' ч ' + minutes + ' мин';
    if (minutes > 0) return minutes + ' мин';
    return sec + ' с';
  }

  function formatDuration(totalSeconds) {
    if (isBlank(totalSeconds)) return '—';
    var sec = Number(totalSeconds);
    if (!isFinite(sec) || sec < 0) return '—';
    sec = Math.floor(sec);
    var hours = Math.floor(sec / 3600);
    var minutes = Math.floor((sec % 3600) / 60);
    if (hours > 0) {
      var mm = minutes < 10 ? '0' + minutes : String(minutes);
      return hours + ' ч ' + mm + ' мин';
    }
    if (minutes > 0) return minutes + ' мин';
    return sec + ' с';
  }

  function formatClockMs(ms) {
    if (isBlank(ms)) return '0:00';
    var n = Number(ms);
    if (!isFinite(n) || n < 0) return '0:00';
    var total = Math.floor(n / 1000);
    var minutes = Math.floor(total / 60);
    var seconds = total % 60;
    return minutes + ':' + (seconds < 10 ? '0' + seconds : String(seconds));
  }

  function formatGbFromKb(kb) {
    if (isBlank(kb)) return '—';
    var n = Number(kb);
    if (!isFinite(n) || n < 0) return '—';
    var gb = n / (1024 * 1024);
    return gb.toLocaleString('ru-RU', { maximumFractionDigits: gb < 10 ? 1 : 0 }) + ' ГБ';
  }

  function formatUsd(value) {
    if (isBlank(value)) return '—';
    var n = Number(value);
    if (!isFinite(n)) return '—';
    var abs = Math.abs(n);
    var digits = abs >= 100 ? 0 : abs >= 1 ? 2 : 4;
    return n.toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits }) + ' $';
  }

  function formatPercent(value) {
    if (isBlank(value)) return '—';
    var n = Number(value);
    if (!isFinite(n)) return '—';
    return Math.round(n) + '%';
  }

  function formatVolume(value) {
    if (isBlank(value)) return '—';
    var n = Number(value);
    if (!isFinite(n)) return '—';
    return Math.round(Math.max(0, Math.min(1, n)) * 100) + '%';
  }

  function plural(n, forms) {
    var num = Math.abs(Number(n));
    if (!isFinite(num)) return forms[2] || '';
    var mod10 = num % 10;
    var mod100 = num % 100;
    if (mod10 === 1 && mod100 !== 11) return forms[0];
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return forms[1];
    return forms[2] || forms[1] || forms[0] || '';
  }

  function downloadJson(data, filename) {
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    downloadBlob(blob, filename);
  }

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename || 'download.json';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function fileStamp() {
    var d = new Date();
    function p(n) { return n < 10 ? '0' + n : String(n); }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
  }

  function debounce(fn, wait) {
    var timer = null;
    return function () {
      var context = this;
      var args = arguments;
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () { timer = null; fn.apply(context, args); }, wait);
    };
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function copyText(value) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(String(value));
    return Promise.reject(new Error('Буфер обмена недоступен.'));
  }

  var tabSeq = 0;

  /**
   * Вкладки для обёрнутых разделов. Содержимое вкладки монтируется лениво;
   * render(panel) может вернуть функцию очистки. При keepMounted:false
   * содержимое скрытой вкладки размонтируется, чтобы не оставлять опросы.
   */
  function tabs(options) {
    options = options || {};
    var items = (Array.isArray(options.tabs) ? options.tabs : []).filter(function (item) {
      return item && item.id && typeof item.render === 'function';
    });
    var keepMounted = options.keepMounted !== false;
    var instanceId = 'tabs-' + (++tabSeq);
    var root = el('div', { class: 'tabs' });
    var bar = el('div', { class: 'tabs__bar', attrs: { role: 'tablist', 'aria-label': options.label || 'Разделы' } });
    var panelsWrap = el('div', { class: 'tabs__panels' });
    root.appendChild(bar);
    root.appendChild(panelsWrap);

    var entries = {};
    var buttons = {};
    var order = [];
    var activeId = null;

    function safeId(value) {
      return String(value).replace(/[^a-zA-Z0-9_-]+/g, '-');
    }

    function renderTabButton(item) {
      var btn = el('button', {
        type: 'button',
        class: 'tabs__tab',
        id: instanceId + '-tab-' + safeId(item.id),
        dataset: { tab: item.id },
        attrs: {
          role: 'tab',
          'aria-selected': 'false',
          'aria-controls': instanceId + '-panel-' + safeId(item.id),
          tabindex: '-1'
        }
      });
      if (item.icon) btn.appendChild(icon(item.icon, 18));
      btn.appendChild(el('span', { text: item.label || item.id }));
      btn.addEventListener('click', function () { activate(item.id); });
      return btn;
    }

    items.forEach(function (item) {
      var panel = el('div', {
        class: 'tabs__panel',
        id: instanceId + '-panel-' + safeId(item.id),
        hidden: true,
        attrs: { role: 'tabpanel', 'aria-labelledby': instanceId + '-tab-' + safeId(item.id), tabindex: '0' }
      });
      entries[item.id] = { item: item, panel: panel, cleanup: null, mounted: false };
      buttons[item.id] = renderTabButton(item);
      order.push(item.id);
      bar.appendChild(buttons[item.id]);
      panelsWrap.appendChild(panel);
    });

    function teardown(id) {
      var entry = entries[id];
      if (!entry) return;
      if (typeof entry.cleanup === 'function') {
        try { entry.cleanup(); } catch (e) { /* модуль не должен ломать вкладки */ }
        entry.cleanup = null;
      }
      clear(entry.panel);
      entry.mounted = false;
    }

    function ensureMounted(id) {
      var entry = entries[id];
      if (!entry || entry.mounted) return;
      entry.mounted = true;
      try {
        var cleanup = entry.item.render(entry.panel, { id: id, activate: activate });
        entry.cleanup = typeof cleanup === 'function' ? cleanup : null;
      } catch (err) {
        clear(entry.panel);
        entry.panel.appendChild(notice('Не удалось открыть вкладку: ' + ((err && err.message) || 'неизвестная ошибка'), 'error'));
      }
    }

    function activate(id, activateOptions) {
      var opts = activateOptions || {};
      if (!entries[id]) {
        if (!order.length) return;
        id = order[0];
      }
      if (activeId === id) {
        entries[id].panel.hidden = false;
        return;
      }
      var previous = activeId;
      if (previous && !keepMounted && entries[previous]) teardown(previous);
      order.forEach(function (key) {
        var active = key === id;
        var btn = buttons[key];
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
        btn.setAttribute('tabindex', active ? '0' : '-1');
        entries[key].panel.hidden = !active;
      });
      activeId = id;
      ensureMounted(id);
      if (!opts.silent && typeof options.onChange === 'function') options.onChange(id, previous);
    }

    bar.addEventListener('keydown', function (event) {
      if (!order.length) return;
      var current = order.indexOf(activeId);
      var next = -1;
      if (event.key === 'ArrowRight') next = (current + 1) % order.length;
      else if (event.key === 'ArrowLeft') next = (current - 1 + order.length) % order.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = order.length - 1;
      if (next < 0) return;
      event.preventDefault();
      activate(order[next]);
      if (buttons[order[next]]) buttons[order[next]].focus();
    });

    var initial = options.initial && entries[options.initial] ? options.initial : order[0];
    if (initial) activate(initial, { silent: true });

    return {
      root: root,
      bar: bar,
      panels: panelsWrap,
      activate: activate,
      getActive: function () { return activeId; },
      has: function (id) { return !!entries[id]; },
      destroy: function () {
        order.forEach(teardown);
      }
    };
  }

  /** Широкое модальное окно для расширенных настроек (например, ключей провайдеров). */
  function openPanel(options) {
    options = options || {};
    var dlg = document.getElementById('v2-dialog');
    if (!dlg) {
      dlg = el('dialog', { id: 'v2-dialog', class: 'modal modal--wide' });
      document.body.appendChild(dlg);
    }
    if (typeof dlg.__evaCleanup === 'function') {
      try { dlg.__evaCleanup(); } catch (e) { /* ignore */ }
    }
    if (dlg.open) {
      try { dlg.close(); } catch (e) { /* ignore */ }
    }
    clear(dlg);
    dlg.className = 'modal modal--wide' + (options.className ? ' ' + options.className : '');
    dlg.setAttribute('aria-label', options.title || 'Диалог');
    var closed = false;
    var cleanup = null;
    var closeBtn = button({ variant: 'ghost', className: 'btn--icon', icon: 'x', ariaLabel: 'Закрыть окно' });
    var body = el('div', { class: 'panel__body' });
    var head = el('div', { class: 'panel__head' },
      el('div', { class: 'panel__heading' },
        options.eyebrow ? el('p', { class: 'brand-eyebrow', text: options.eyebrow }) : null,
        el('h2', { class: 'modal__title', text: options.title || '' }),
        options.subtitle ? el('p', { class: 'modal__text panel__subtitle', text: options.subtitle }) : null
      ),
      closeBtn
    );
    dlg.appendChild(el('div', { class: 'modal__card panel__card' }, head, body));

    function finish() {
      if (closed) return;
      closed = true;
      if (typeof cleanup === 'function') {
        try { cleanup(); } catch (e) { /* ignore */ }
        cleanup = null;
      }
      dlg.__evaCleanup = null;
      dlg.removeEventListener('click', onBackdrop);
      dlg.removeEventListener('cancel', onCancel);
      dlg.removeEventListener('close', onClose);
      if (dlg.open) {
        try { dlg.close(); } catch (e) { /* ignore */ }
      }
      if (typeof options.onClose === 'function') {
        try { options.onClose(); } catch (e) { /* ignore */ }
      }
    }
    function close() { finish(); }
    function onCancel(event) { event.preventDefault(); finish(); }
    function onClose() { finish(); }
    function onBackdrop(event) { if (event.target === dlg) finish(); }
    closeBtn.addEventListener('click', close);
    dlg.addEventListener('click', onBackdrop);
    dlg.addEventListener('cancel', onCancel);
    dlg.addEventListener('close', onClose);

    var built = typeof options.build === 'function' ? options.build(body, { close: close, dialog: dlg }) : null;
    if (typeof built === 'function') cleanup = built;
    dlg.__evaCleanup = finish;
    try {
      dlg.showModal();
    } catch (e) {
      finish();
      return { close: function () {}, dialog: dlg };
    }
    window.setTimeout(function () { if (!closed) closeBtn.focus(); }, 0);
    return { close: close, dialog: dlg };
  }

  NS.emit = function (name, detail) {
    try { window.dispatchEvent(new CustomEvent(name, { detail: detail })); } catch (e) { /* ignore */ }
  };

  NS.on = function (name, fn) {
    window.addEventListener(name, fn);
    return function () { window.removeEventListener(name, fn); };
  };

  NS.icon = icon;
  NS.ui = {
    el: el,
    clear: clear,
    icon: icon,
    button: button,
    withBusy: withBusy,
    toast: toast,
    confirmDialog: confirmDialog,
    showAlert: showAlert,
    notice: notice,
    loadingRow: loadingRow,
    emptyState: emptyState,
    switchControl: switchControl,
    tabs: tabs,
    openPanel: openPanel,
    asList: asList,
    safeExternalUrl: safeExternalUrl,
    externalLink: externalLink,
    text: text,
    formatDateTime: formatDateTime,
    formatTime: formatTime,
    formatDate: formatDate,
    formatUptime: formatUptime,
    formatDuration: formatDuration,
    formatClockMs: formatClockMs,
    formatGbFromKb: formatGbFromKb,
    formatUsd: formatUsd,
    formatPercent: formatPercent,
    formatVolume: formatVolume,
    plural: plural,
    downloadJson: downloadJson,
    downloadBlob: downloadBlob,
    fileStamp: fileStamp,
    debounce: debounce,
    clamp: clamp,
    copyText: copyText
  };
})();
