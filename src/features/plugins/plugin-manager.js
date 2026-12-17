import { api } from '../../ipc.js';
import { escapeHtml } from '../../utils/dom.js';
import { bus } from '../../utils/event-bus.js';
import { createCustomSelectComponent } from '../../components/custom-select.js';

let currentEditingPlugin = null;
let activePluginSelects = [];
let saveDebounceTimer = null;

function destroyActivePluginSelects() {
  activePluginSelects.forEach(cs => {
    if (cs && typeof cs.destroy === 'function') cs.destroy();
  });
  activePluginSelects = [];
}

function flushPendingPluginSave() {
  if (saveDebounceTimer) {
    clearTimeout(saveDebounceTimer);
    saveDebounceTimer = null;
    if (currentEditingPlugin) {
      autoSavePluginSettings(currentEditingPlugin);
    }
  }
}

function debouncedAutoSave(pluginName) {
  if (saveDebounceTimer) clearTimeout(saveDebounceTimer);
  saveDebounceTimer = setTimeout(() => {
    saveDebounceTimer = null;
    autoSavePluginSettings(pluginName);
  }, 300);
}

export async function loadPluginsData() {
  const listEl = document.getElementById('installed-plugins-list');
  if (!listEl) return;
  listEl.innerHTML = '<div class="settings-empty-tip">加载中...</div>';

  try {
    const plugins = await api.listPlugins();
    let disabledStr = '[]';
    try {
      disabledStr = await window.WebBox.fs.read('_disabled_plugins.json') || '[]';
    } catch(e) {}
    const disabledList = JSON.parse(disabledStr);

    if (plugins.length === 0) {
      listEl.innerHTML = '<div class="settings-empty-tip">未安装任何插件。拖入 .zip 插件包或点击上方按钮进行安装。</div>';
      return;
    }

    listEl.innerHTML = '';
    plugins.forEach(p => {
      const isEnabled = !disabledList.includes(p.name);
      const card = document.createElement('div');
      card.className = 'codex-settings-row';
      card.innerHTML = `
        <div class="codex-row-text">
          <div class="codex-row-title">
            ${escapeHtml(p.displayName || p.name)}
            <span class="plugin-version-tag">v${escapeHtml(p.version || '1.0.0')}</span>
          </div>
          <div class="codex-row-desc">${escapeHtml(p.description || '无描述')}</div>
        </div>
        <div class="plugin-toggle-container">
          <div class="switch-container">
            <input type="checkbox" id="plugin-switch-${p.name}" class="form-switch-checkbox plugin-toggle-checkbox" data-name="${p.name}" ${isEnabled ? 'checked' : ''} />
            <label for="plugin-switch-${p.name}" class="form-switch-label"></label>
          </div>
        </div>
      `;

      const toggleContainer = card.querySelector('.plugin-toggle-container');
      const checkbox = card.querySelector('.plugin-toggle-checkbox');

      if (isEnabled) {
        const slots = window.WebBox?.dashboard?.slots?.settings || [];
        const hasSettings = slots.some(s => s.pluginName === p.name);
        if (hasSettings) {
          const settingsBtn = document.createElement('button');
          settingsBtn.className = 'btn-plugin-settings';
          settingsBtn.title = '插件设置';
          settingsBtn.innerHTML = `
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="3"></circle>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l-.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06-.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l.06-.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
            </svg>
          `;
          settingsBtn.addEventListener('click', () => {
            openPluginSettings(p.name);
          });
          toggleContainer.insertBefore(settingsBtn, toggleContainer.firstChild);
        }
      }

      checkbox.addEventListener('change', async (e) => {
        const name = e.target.dataset.name;
        let currentDisabled = [];
        try {
          const s = await window.WebBox.fs.read('_disabled_plugins.json') || '[]';
          currentDisabled = JSON.parse(s);
        } catch(err) {}

        if (e.target.checked) {
          currentDisabled = currentDisabled.filter(n => n !== name);
          if (!window.WebBoxPlugins[name] || Object.keys(window.WebBoxPlugins[name]).length === 0) {
            try {
              const selector = `script[data-plugin-name="${CSS.escape(name)}"]`;
              if (!document.querySelector(selector)) {
                const jsCode = await api.getPluginScript(name);
                const pluginNameJson = JSON.stringify(name);
                const scriptEl = document.createElement('script');
                scriptEl.dataset.pluginName = name;
                scriptEl.textContent = `(function(WebBox, exports) {\n${jsCode}\n})(window.createPluginSandbox(window.WebBox, ${pluginNameJson}), window.WebBoxPlugins[${pluginNameJson}] = {});`;
                document.body.appendChild(scriptEl);
              }
            } catch (err) {
              console.error(`动态加载并执行插件 ${name} 失败:`, err);
            }
          }
        } else {
          if (!currentDisabled.includes(name)) {
            currentDisabled.push(name);
          }
        }
        await window.WebBox.fs.write('_disabled_plugins.json', JSON.stringify(currentDisabled, null, 2));
        
        await loadPluginsData();
        bus.emit('request-dashboard-render');
      });

      listEl.appendChild(card);
    });
  } catch (err) {
    listEl.innerHTML = `<div class="settings-error-tip">加载失败: ${err}</div>`;
  }
}

async function autoSavePluginSettings(pluginName) {
  if (!pluginName) return;
  const fields = document.querySelectorAll('.plugin-setting-field');
  const values = {};
  fields.forEach(field => {
    const key = field.dataset.key;
    const type = field.dataset.type;
    if (!key) return;
    
    if (type === 'toggle') {
      values[key] = field.checked;
    } else if (type === 'number') {
      values[key] = Number(field.value);
    } else {
      values[key] = field.value;
    }
  });
  
  try {
    await window.WebBox.fs.write(`_plugin_settings/${pluginName}.json`, JSON.stringify(values, null, 2));
    
    const slots = window.WebBox?.dashboard?.slots?.settings || [];
    const slot = slots.find(s => s.pluginName === pluginName);
    if (slot && typeof slot.onSettingsChanged === 'function') {
      try {
        slot.onSettingsChanged(values);
      } catch (err) {
        console.error(`插件 ${pluginName} settingsChanged 回调执行出错:`, err);
      }
    }
  } catch (e) {
    console.error(`自动保存插件 ${pluginName} 设置失败:`, e);
  }
}

export async function openPluginSettings(pluginName) {
  flushPendingPluginSave();
  destroyActivePluginSelects();
  currentEditingPlugin = pluginName;
  
  const listView = document.getElementById('plugins-list-view');
  const detailView = document.getElementById('plugin-detail-view');
  const titleEl = document.getElementById('plugin-detail-title');
  const bodyEl = document.getElementById('plugin-detail-form-body');
  
  if (!listView || !detailView || !bodyEl) return;
  
  if (titleEl) {
    titleEl.textContent = `更新 ${pluginName}`;
  }
  
  listView.classList.remove('is-block');
  listView.classList.add('is-hidden');
  detailView.classList.remove('is-hidden');
  detailView.classList.add('is-block');
  bodyEl.innerHTML = '<div class="settings-empty-tip">加载中...</div>';
  
  try {
    const slots = window.WebBox?.dashboard?.slots?.settings || [];
    const slot = slots.find(s => s.pluginName === pluginName);
    if (!slot || typeof slot.getSchema !== 'function') {
      bodyEl.innerHTML = '<div class="settings-error-tip">该插件未配置可用的设置项。</div>';
      return;
    }
    
    const schema = slot.getSchema();
    if (!Array.isArray(schema) || schema.length === 0) {
      bodyEl.innerHTML = '<div class="settings-empty-tip">该插件没有需要配置的选项。</div>';
      return;
    }
    
    let savedValues = {};
    try {
      const raw = await window.WebBox.fs.read(`_plugin_settings/${pluginName}.json`);
      if (raw) {
        savedValues = JSON.parse(raw);
      }
    } catch (e) {}
    
    bodyEl.innerHTML = '';
    schema.forEach(field => {
      if (!field.key || !field.type || !field.label) {
        console.warn('忽略非法的插件配置字段:', field);
        return;
      }
      
      const val = savedValues[field.key] !== undefined ? savedValues[field.key] : (field.default !== undefined ? field.default : '');
      
      const rowEl = document.createElement('div');
      rowEl.className = 'codex-settings-row plugin-settings-row-col';
      
      const textWrapper = document.createElement('div');
      textWrapper.className = 'codex-row-text';
      
      const titleItem = document.createElement('div');
      titleItem.className = 'codex-row-title';
      titleItem.textContent = field.label;
      textWrapper.appendChild(titleItem);
      
      if (field.description) {
        const itemDesc = document.createElement('div');
        itemDesc.className = 'codex-row-desc';
        itemDesc.textContent = field.description;
        textWrapper.appendChild(itemDesc);
      }
      
      rowEl.appendChild(textWrapper);
      
      const controlWrapper = document.createElement('div');
      controlWrapper.className = 'settings-row-control is-full-width';

      if (field.type === 'toggle') {
        rowEl.className = 'codex-settings-row plugin-settings-row-flex';
        
        const switchWrap = document.createElement('div');
        switchWrap.className = 'switch-container';

        const checkInput = document.createElement('input');
        checkInput.type = 'checkbox';
        checkInput.className = 'form-switch-checkbox plugin-setting-field';
        checkInput.checked = !!val;
        checkInput.id = `plugin-opt-${field.key}`;
        checkInput.dataset.key = field.key;
        checkInput.dataset.type = 'toggle';

        checkInput.addEventListener('change', () => autoSavePluginSettings(pluginName));

        const checkLabel = document.createElement('label');
        checkLabel.className = 'form-switch-label';
        checkLabel.htmlFor = checkInput.id;

        switchWrap.appendChild(checkInput);
        switchWrap.appendChild(checkLabel);
        controlWrapper.appendChild(switchWrap);
      } else if (field.type === 'select') {
        const optionsList = Array.isArray(field.options) ? field.options.map(opt => typeof opt === 'object' ? opt : { label: String(opt), value: String(opt) }) : [];
        
        const hiddenField = document.createElement('input');
        hiddenField.type = 'hidden';
        hiddenField.value = val;
        hiddenField.dataset.key = field.key;
        hiddenField.dataset.type = 'select';
        hiddenField.className = 'plugin-setting-field';

        const customSelect = createCustomSelectComponent({
          options: optionsList,
          value: val,
          onChange: (selectedVal) => {
            hiddenField.value = selectedVal;
            autoSavePluginSettings(pluginName);
          }
        });
        activePluginSelects.push(customSelect);

        controlWrapper.appendChild(hiddenField);
        controlWrapper.appendChild(customSelect.element);
      } else if (field.type === 'textarea') {
        const inputEl = document.createElement('textarea');
        inputEl.className = 'form-input plugin-setting-field plugin-textarea-field';
        inputEl.rows = field.rows || 3;
        inputEl.value = val;
        inputEl.dataset.key = field.key;
        inputEl.dataset.type = 'textarea';
        if (field.placeholder) inputEl.placeholder = field.placeholder;
        inputEl.addEventListener('input', () => debouncedAutoSave(pluginName));
        controlWrapper.appendChild(inputEl);
      } else if (field.type === 'number') {
        const inputEl = document.createElement('input');
        inputEl.type = 'number';
        inputEl.className = 'form-input plugin-setting-field is-full-width';
        inputEl.value = val;
        inputEl.dataset.key = field.key;
        inputEl.dataset.type = 'number';
        if (field.min !== undefined) inputEl.min = field.min;
        if (field.max !== undefined) inputEl.max = field.max;
        inputEl.addEventListener('input', () => debouncedAutoSave(pluginName));
        controlWrapper.appendChild(inputEl);
      } else if (field.type === 'button') {
        const btnEl = document.createElement('button');
        btnEl.type = 'button';
        btnEl.className = 'btn-codex-action is-full-width';
        btnEl.textContent = field.buttonText || field.label || '点击执行';

        btnEl.addEventListener('click', (e) => {
          e.preventDefault();
          if (typeof field.onClick === 'function') {
            const currentValues = {};
            const fields = document.querySelectorAll('.plugin-setting-field');
            fields.forEach(f => {
              const k = f.dataset.key;
              const t = f.dataset.type;
              if (!k) return;
              if (t === 'toggle') {
                currentValues[k] = f.checked;
              } else if (t === 'number') {
                currentValues[k] = Number(f.value);
              } else {
                currentValues[k] = f.value;
              }
            });
            field.onClick(currentValues);
          }
        });

        controlWrapper.appendChild(btnEl);
      } else {
        const inputEl = document.createElement('input');
        inputEl.type = 'text';
        inputEl.className = 'form-input plugin-setting-field is-full-width';
        inputEl.value = val;
        inputEl.dataset.key = field.key;
        inputEl.dataset.type = 'text';
        if (field.placeholder) inputEl.placeholder = field.placeholder;
        inputEl.addEventListener('input', () => debouncedAutoSave(pluginName));
        controlWrapper.appendChild(inputEl);
      }

      rowEl.appendChild(controlWrapper);
      bodyEl.appendChild(rowEl);
    });

    const oldTip = detailView.querySelector('.plugin-detail-footer-tip');
    if (oldTip) oldTip.remove();

    const footerTip = document.createElement('div');
    footerTip.className = 'plugin-detail-footer-tip';
    footerTip.innerHTML = `
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
        <polyline points="22 4 12 14.01 9 11.01"></polyline>
      </svg>
      <span>更改已实时自动持久化保存</span>
    `;
    detailView.appendChild(footerTip);
    
  } catch (e) {
    bodyEl.innerHTML = `<div class="settings-error-tip">加载设置项失败: ${e}</div>`;
  }
}

export function closePluginSettings() {
  flushPendingPluginSave();
  destroyActivePluginSelects();
  const listView = document.getElementById('plugins-list-view');
  const detailView = document.getElementById('plugin-detail-view');
  if (listView) {
    listView.classList.remove('is-hidden');
    listView.classList.add('is-block');
  }
  if (detailView) {
    detailView.classList.remove('is-block');
    detailView.classList.add('is-hidden');
  }
  currentEditingPlugin = null;
}
