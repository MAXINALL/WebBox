/// <reference path="../../webbox.d.ts" />
(function () {
  'use strict';

  var APP_NAME = '全屏3D时钟';
  var WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  var CLOCK_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' +
      '<circle cx="12" cy="12.5" r="8.5" fill="currentColor" fill-opacity="0.14"/>' +
      '<path d="M12 8v4.5l3 2"/><path d="M9.5 2.5h5"/>' +
    '</svg>';

  var CLOCK_CSS = [
    '.card { height: 100%; display: flex; flex-direction: column; justify-content: space-between; padding: 16px; }',
    '.top { display: flex; align-items: flex-start; justify-content: space-between; padding-right: 32px; }',
    '.emblem { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; color: var(--ink-primary); }',
    '.emblem svg { width: 24px; height: 24px; }',
    '.bottom { margin-top: auto; display: flex; flex-direction: column; gap: 6px; }',
    '.time-row { display: flex; align-items: baseline; gap: 2px; font-variant-numeric: tabular-nums; }',
    '.hm { font-size: 32px; line-height: 1; font-weight: 600; letter-spacing: -0.04em; color: var(--ink-primary); }',
    '.ss { font-size: 13px; font-weight: 500; color: var(--text-muted); }',
    '.meta-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }',
    '.name { font-size: 12.5px; font-weight: 500; color: var(--ink-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '.date { flex-shrink: 0; font-size: 12px; color: var(--text-muted); font-variant-numeric: tabular-nums; }'
  ].join('\n');

  if (!WebBox || !WebBox.dashboard || typeof WebBox.dashboard.registerSlot !== 'function') {
    return;
  }

  WebBox.dashboard.registerSlot('card-icons', {
    getIcon: async function (appName) {
      if (appName === APP_NAME) return CLOCK_ICON;
      return null;
    }
  });

  WebBox.dashboard.registerSlot('card-preview', {
    getPreviews: async function (appName) {
      if (appName !== APP_NAME) return [];
      return [
        {
          id: 'realtime-clock',
          name: '实时时钟小组件',
          mount: function (root, ctx) {
            var style = document.createElement('style');
            style.textContent = CLOCK_CSS;
            var wrap = document.createElement('div');
            wrap.className = 'card';
            wrap.innerHTML =
              '<div class="top"><span class="emblem">' + CLOCK_ICON + '</span></div>' +
              '<div class="bottom">' +
                '<div class="time-row"><span class="hm"></span><span class="ss"></span></div>' +
                '<div class="meta-row"><span class="name"></span><span class="date"></span></div>' +
              '</div>';
            root.appendChild(style);
            root.appendChild(wrap);

            var hmEl = wrap.querySelector('.hm');
            var ssEl = wrap.querySelector('.ss');
            var nameEl = wrap.querySelector('.name');
            var dateEl = wrap.querySelector('.date');
            if (nameEl) nameEl.textContent = ctx.app.name;

            function paint() {
              var now = new Date();
              var hh = String(now.getHours()).padStart(2, '0');
              var mm = String(now.getMinutes()).padStart(2, '0');
              var ss = String(now.getSeconds()).padStart(2, '0');
              if (hmEl) hmEl.textContent = hh + ':' + mm;
              if (ssEl) ssEl.textContent = ':' + ss;
              if (dateEl) {
                dateEl.textContent = (now.getMonth() + 1) + '月' + now.getDate() + '日 ' + WEEKDAYS[now.getDay()];
              }
            }

            paint();
            var timer = window.setInterval(function () {
              if (!ctx.isPaused()) paint();
            }, 1000);
            var onVis = function () {
              if (!document.hidden) paint();
            };
            document.addEventListener('visibilitychange', onVis);
            var unsubRefresh = typeof ctx.onRefresh === 'function' ? ctx.onRefresh(paint) : null;

            return function () {
              window.clearInterval(timer);
              document.removeEventListener('visibilitychange', onVis);
              if (typeof unsubRefresh === 'function') unsubRefresh();
            };
          }
        }
      ];
    }
  });

  WebBox.dashboard.registerSlot('settings', {
    pluginName: 'clock-widgets',
    getSchema: function () {
      return [
        {
          key: 'defaultTheme',
          type: 'select',
          label: '默认启动风格',
          options: ['flip', 'morandi'],
          default: 'flip'
        },
        {
          key: 'defaultPomodoro',
          type: 'number',
          label: '番茄钟默认时长 (分钟)',
          min: 5,
          max: 90,
          default: 25
        }
      ];
    }
  });

  if (typeof exports === 'object' && exports) {
    exports.getVersion = function () { return '1.0.0'; };
  }
})();
