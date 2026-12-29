/* EVA Control Center — общий помощник медиаплеера: состояние из дашборда и команды. */
(function () {
  'use strict';
  var NS = window.EVA = window.EVA || {};
  var api = NS.api;

  var KIND_LABELS = { none: 'Тишина', music: 'Музыка', radio: 'Радио', podcast: 'Подкаст', tts: 'Голос EVA' };

  var ENDPOINTS = {
    music: {
      pause: '/music/pause', resume: '/music/resume', stop: '/music/stop',
      next: '/music/next', previous: '/music/previous'
    },
    radio: {
      pause: '/radio/pause', resume: '/radio/resume', stop: '/radio/stop',
      next: '/radio/next', previous: '/radio/previous'
    },
    podcast: { pause: '/podcasts/pause', resume: '/podcasts/resume', stop: '/podcasts/stop' }
  };

  function stationName(value) {
    if (!value) return '';
    if (typeof value === 'string') return value;
    if (typeof value === 'object') {
      if (value.name) return String(value.name);
      if (value.title) return String(value.title);
    }
    return '';
  }

  function info(dashboard) {
    var audio = dashboard && dashboard.audio && typeof dashboard.audio === 'object' ? dashboard.audio : null;
    var kind = audio && audio.kind ? String(audio.kind) : 'none';
    var kindLabel = KIND_LABELS[kind] || kind;
    var title = audio && audio.title ? String(audio.title) : '';
    var artist = audio && audio.artist ? String(audio.artist) : '';
    var station = stationName(audio && audio.station);
    var error = audio && audio.error ? String(audio.error) : '';
    var playing = !!(audio && audio.playing === true);
    var paused = !!(audio && audio.paused === true);
    var subtitle = '';
    if (kind === 'radio') subtitle = [station, artist].filter(Boolean).join(' · ');
    else if (kind === 'tts') subtitle = artist;
    else subtitle = [artist, station].filter(Boolean).join(' · ');
    var volume = audio && typeof audio.volume === 'number' && isFinite(audio.volume)
      ? Math.max(0, Math.min(1, audio.volume)) : null;
    var playable = kind === 'music' || kind === 'radio' || kind === 'podcast';
    return {
      kind: kind,
      kindLabel: kindLabel,
      title: title || (kind === 'none' ? 'Ничего не играет' : kindLabel),
      subtitle: subtitle || (kind === 'none' ? 'Выберите музыку, радио или подкаст' : ''),
      status: error ? 'Ошибка' : playing ? 'Играет' : paused ? 'Пауза' : (kind === 'none' ? 'Тишина' : 'Остановлено'),
      error: error,
      playing: playing,
      paused: paused,
      volume: volume,
      canToggle: playable && (playing || paused),
      canStop: playable && (playing || paused),
      canSkip: (kind === 'music' || kind === 'radio') && (playing || paused)
    };
  }

  function command(kind, action) {
    var map = ENDPOINTS[kind];
    var url = map && map[action];
    if (!url) return Promise.reject(new Error('Действие недоступно для этого источника.'));
    return api.post(url, {});
  }

  function toggle(current) {
    if (!current || !current.canToggle) return Promise.reject(new Error('Сейчас нечего воспроизводить или останавливать.'));
    return command(current.kind, current.playing ? 'pause' : 'resume');
  }

  function stop(current) {
    if (!current || !current.canStop) return Promise.reject(new Error('Сейчас нечего останавливать.'));
    return command(current.kind, 'stop');
  }

  function skip(current, direction) {
    if (!current || !current.canSkip) return Promise.reject(new Error('Переключение недоступно для этого источника.'));
    return command(current.kind, direction === 'previous' ? 'previous' : 'next');
  }

  function setVolume(volume) {
    var value = Number(volume);
    if (!isFinite(value) || value < 0 || value > 1) return Promise.reject(new Error('Некорректная громкость.'));
    return api.put('/settings', { voice: { volume: value } });
  }

  NS.player = {
    KIND_LABELS: KIND_LABELS,
    info: info,
    toggle: toggle,
    stop: stop,
    skip: skip,
    setVolume: setVolume
  };
})();
