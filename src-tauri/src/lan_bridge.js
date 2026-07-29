(function() {
  // 仅在非 Tauri 环境（局域网 / 浏览器直接访问）下生效。
  // Tauri WebView 内 window.__TAURI_INTERNALS__ 已存在且已由 init 脚本注入 window.WebBox，直接跳过。
  if (window.__TAURI_INTERNALS__) return;
  if (window.WebBox) return;

  // ── 用户要求：局域网访问不允许离线缓存回放 ──
  // 主动注销页面注册的 Service Worker 并清空 Cache Storage，
  // 使本地服务器关闭后浏览器直接连接失败，而不是回放旧页面。
  // 该逻辑仅在浏览器/局域网模式（本脚本被注入时）运行，不影响 Tauri WebView。
  try {
    if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistrations) {
      navigator.serviceWorker.getRegistrations()
        .then(function(regs) { regs.forEach(function(r) { r.unregister(); }); })
        .catch(function() {});
    }
    if (window.caches && caches.keys) {
      caches.keys()
        .then(function(keys) { keys.forEach(function(k) { caches.delete(k); }); })
        .catch(function() {});
    }
  } catch (e) {}

  {ICONS_JS}

  const API_BASE = '/api/invoke';

  // 用 fetch('/api/invoke') 替代 Tauri 的 invoke，作为局域网模式下的后端桥。
  async function call(cmd, args) {
    try {
      const res = await fetch(API_BASE, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cmd: cmd, args: args || {} })
      });
      const json = await res.json();
      if (json && json.success) return json.data;
      throw new Error((json && json.error) ? json.error : ('调用失败: ' + cmd));
    } catch (e) {
      console.error('[WebBox LAN] ' + cmd + ' 调用失败:', e);
      throw e;
    }
  }
  const invoke = call;

  const WebBox = {
    getIcon: (name) => {
      if (typeof window.getWebBoxIcon === 'function') return window.getWebBoxIcon(name);
      return '';
    },
    getIconNames: () => {
      if (typeof window.getWebBoxIconNames === 'function') return window.getWebBoxIconNames();
      return [];
    },
    fs: {
      write: async (filename, content) => {
        const r = await invoke('write_shared_data', { filename, content });
        try { await invoke('notify_dashboard_updated'); } catch (e) {}
        return r;
      },
      read: async (filename) => invoke('read_shared_data', { filename }),
      list: async (subdir) => invoke('list_shared_data', { subdir }),
      remove: async (filename) => invoke('remove_shared_data', { filename }),
      exists: async (filename) => invoke('shared_data_exists', { filename }),
      getBasePath: async () => {
        console.warn('[WebBox LAN] getBasePath 在局域网模式下不可用');
        return null;
      }
    },
    app: {
      // 局域网模式下无法直接拉起 Tauri 窗口，退化为在当前源下带参数跳转。
      launch: async (appName, params) => {
        const origin = window.location.origin;
        let url = origin + '/?app=' + encodeURIComponent(appName);
        if (params) {
          const json = JSON.stringify(params);
          const b64 = btoa(unescape(encodeURIComponent(json)));
          url += '&_webbox_params=' + encodeURIComponent(b64);
        }
        window.location.href = url;
      },
      getParams: () => {
        try {
          const urlParams = new URLSearchParams(window.location.search);
          const rawParams = urlParams.get('_webbox_params');
          if (!rawParams) return null;
          const decoded = atob(rawParams);
          const utf8Decoder = new TextDecoder('utf-8');
          const u8arr = new Uint8Array(decoded.split('').map(c => c.charCodeAt(0)));
          return JSON.parse(utf8Decoder.decode(u8arr));
        } catch (e) {
          console.error('[WebBox LAN] 解析 WebBox 参数失败:', e);
          return null;
        }
      }
    },
    notify: {
      send: async (title, body) => invoke('send_notification', { title, body })
    },
    media: {
      // 信息：直接读 GSMTC（标题/歌手/专辑/进度/状态/封面 base64/控制能力等）
      info: async () => invoke('get_media_info'),
      // 传输控制
      play: async () => invoke('control_media', { action: 'play' }),
      pause: async () => invoke('control_media', { action: 'pause' }),
      stop: async () => invoke('control_media', { action: 'stop' }),
      playPause: async () => invoke('control_media', { action: 'play_pause' }),
      prev: async () => invoke('control_media', { action: 'prev' }),
      next: async () => invoke('control_media', { action: 'next' }),
      ff: async () => invoke('control_media', { action: 'ff' }),
      rewind: async () => invoke('control_media', { action: 'rewind' }),
      // 带参控制
      seek: async (sec) => invoke('control_media', { action: 'seek', value: sec }),
      setRate: async (r) => invoke('control_media', { action: 'rate', value: r }),
      setShuffle: async (on) => invoke('control_media', { action: 'shuffle', value: on ? 1 : 0 }),
      setRepeat: async (mode) => invoke('control_media', { action: 'repeat', value: mode }),
      // 音量（系统音量键）
      volumeUp: async () => invoke('control_media', { action: 'volume_up' }),
      volumeDown: async () => invoke('control_media', { action: 'volume_down' }),
      control: async (action, value) => invoke('control_media', { action, value }),
      getSessions: async () => invoke('get_media_sessions'),
      setActiveSession: async (appId) => invoke('set_active_media_session', { appId })
    },
    // 插件宿主命令代理：网页只能按 (插件名, 命令名, 参数) 触发插件已声明的受控命令，
    // 与桌面 WebView 注入的 WebBox.plugin 对称。底层脚本/程序由插件 manifest 声明，网页无法指定。
    plugin: (pluginName) => new Proxy({}, {
      get: (_t, command) => {
        if (typeof command !== 'string' || command === 'then') return undefined;
        return (params) => invoke('invoke_plugin_command', { plugin: pluginName, command, params: params || {} });
      }
    }),
    window: {
      setAlwaysOnTop: async () => console.warn('[WebBox LAN] 窗口控制不可用'),
      setSize: async () => console.warn('[WebBox LAN] 窗口控制不可用'),
      setPosition: async () => console.warn('[WebBox LAN] 窗口控制不可用'),
      setDecorations: async () => console.warn('[WebBox LAN] 窗口控制不可用'),
      minimize: async () => console.warn('[WebBox LAN] 窗口控制不可用'),
      close: async () => console.warn('[WebBox LAN] 窗口控制不可用')
    },
    dashboard: {
      slots: {},
      registerSlot: function(slotName, extensionObj) {
        this.slots[slotName] = this.slots[slotName] || [];
        if (extensionObj && extensionObj.pluginName) {
          this.slots[slotName] = this.slots[slotName].filter(s => s.pluginName !== extensionObj.pluginName);
        }
        this.slots[slotName].push(extensionObj);
      }
    }
  };

  window.WebBox = WebBox;
  window.WebBoxPlugins = {};

  function createPluginSandbox(baseWebBox, pluginName) {
    const sandbox = Object.create(baseWebBox);
    sandbox.dashboard = Object.create(baseWebBox.dashboard);
    sandbox.dashboard.registerSlot = function(slotName, extensionObj) {
      extensionObj.pluginName = pluginName;
      baseWebBox.dashboard.registerSlot(slotName, extensionObj);
    };
    return sandbox;
  }
  window.createPluginSandbox = createPluginSandbox;

  // 局域网模式下动态加载已启用插件（与 Tauri init 脚本中的插件注入逻辑对齐）。
  (async function loadPluginsOverLan() {
    try {
      const plugins = await invoke('list_plugins');
      let disabled = [];
      try {
        const raw = await WebBox.fs.read('_disabled_plugins.json');
        disabled = raw ? JSON.parse(raw) : [];
      } catch (e) {}
      for (const p of plugins) {
        if (!p || disabled.includes(p.name)) continue;
        try {
          const jsCode = await invoke('get_plugin_script', { name: p.name });
          const scriptEl = document.createElement('script');
          scriptEl.textContent = `(function(WebBox, exports){
${jsCode}
})(window.createPluginSandbox(window.WebBox, '${p.name}'), window.WebBoxPlugins['${p.name}'] = {});`;
          document.body.appendChild(scriptEl);
        } catch (e) {
          console.error('[WebBox LAN] 加载插件 ' + p.name + ' 失败:', e);
        }
      }
      console.log('[WebBox LAN] 插件加载完成');
    } catch (e) {
      console.error('[WebBox LAN] 拉取插件列表失败:', e);
    }
  })();
})();
