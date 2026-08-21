/// <reference path="../../webbox.d.ts" />
// 3D 时钟小组件插件：为「全屏3D时钟」卡片提供主面板实时走动时钟预览小组件
(function (WebBox, exports) {
  'use strict';

  var APP_NAME = '全屏3D时钟';

  // 1. 注册卡片动态数据预览小组件槽 (card-preview)
  if (WebBox.dashboard && typeof WebBox.dashboard.registerSlot === 'function') {
    WebBox.dashboard.registerSlot('card-preview', {
      getPreviews: async function (appName) {
        if (appName !== APP_NAME) return [];

        return [
          {
            id: 'mini-flip',
            name: '3D 翻牌小组件',
            render: async function () {
              var now = new Date();
              var h = String(now.getHours()).padStart(2, '0');
              var m = String(now.getMinutes()).padStart(2, '0');
              var s = String(now.getSeconds()).padStart(2, '0');

              return {
                type: 'html',
                html: `
                  <div data-clock-widget="flip" style="width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; gap: 8px; background: rgba(18, 20, 26, 0.7); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); border-radius: 12px; margin: 8px; box-sizing: border-box; font-family: -apple-system, sans-serif;">
                    <div style="background: #14171d; color: #f8fafc; font-size: 32px; font-weight: 700; padding: 6px 10px; border-radius: 6px; box-shadow: 0 4px 10px rgba(0,0,0,0.5); border-top: 1px solid rgba(255,255,255,0.15);">${h}</div>
                    <div style="color: #64748b; font-size: 24px; font-weight: 700;">:</div>
                    <div style="background: #14171d; color: #f8fafc; font-size: 32px; font-weight: 700; padding: 6px 10px; border-radius: 6px; box-shadow: 0 4px 10px rgba(0,0,0,0.5); border-top: 1px solid rgba(255,255,255,0.15);">${m}</div>
                    <div style="color: #64748b; font-size: 24px; font-weight: 700;">:</div>
                    <div style="background: #14171d; color: #38bdf8; font-size: 32px; font-weight: 700; padding: 6px 10px; border-radius: 6px; box-shadow: 0 4px 10px rgba(0,0,0,0.5); border-top: 1px solid rgba(255,255,255,0.15);">${s}</div>
                  </div>
                `
              };
            }
          },
          {
            id: 'morandi-minimal',
            name: '极简莫兰迪小组件',
            render: async function () {
              var now = new Date();
              var h = String(now.getHours()).padStart(2, '0');
              var m = String(now.getMinutes()).padStart(2, '0');
              var s = String(now.getSeconds()).padStart(2, '0');

              return {
                type: 'html',
                html: `
                  <div data-clock-widget="morandi" style="width: 100%; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; background: rgba(255, 255, 255, 0.65); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); border-radius: 12px; margin: 8px; box-sizing: border-box; color: #0f172a; font-family: -apple-system, sans-serif;">
                    <div style="font-size: 34px; font-weight: 300; letter-spacing: -0.04em; line-height: 1;">${h}:${m}<span style="font-size: 20px; color: #2563eb; font-weight: 400; margin-left: 4px;">${s}</span></div>
                    <div style="font-size: 11px; font-weight: 500; letter-spacing: 0.1em; color: #64748b; margin-top: 6px;">FOCUS & TIME</div>
                  </div>
                `
              };
            }
          }
        ];
      }
    });

    // 2. 注册卡片动态角标槽 (card-badges)
    WebBox.dashboard.registerSlot('card-badges', {
      getBadges: async function () {
        return [
          {
            appName: APP_NAME,
            badge: "3D 沉浸",
            color: "#2563eb"
          }
        ];
      }
    });

    // 3. 注册插件设置面板
    WebBox.dashboard.registerSlot('settings', {
      pluginName: "clock-widgets",
      getSchema: function () {
        return [
          {
            key: "defaultTheme",
            type: "select",
            label: "默认启动风格",
            options: ["flip", "dial", "tube", "morandi", "gradient"],
            default: "flip"
          },
          {
            key: "defaultPomodoro",
            type: "number",
            label: "番茄钟默认时长 (分钟)",
            min: 5,
            max: 90,
            default: 25
          }
        ];
      },
      onSettingsChanged: function (values) {
        console.log("[Clock Plugin] 设置已更新:", values);
      }
    });
  }

  exports.getVersion = function () {
    return '1.0.0';
  };

})(window.WebBox, window.WebBoxPlugins['clock-widgets'] = {});
