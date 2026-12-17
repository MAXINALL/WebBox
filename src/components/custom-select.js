/**
 * 创建自定义 CustomSelect 下拉选择控件
 * @param {Object} config
 * @param {Array<{label: string, value: string}>} config.options
 * @param {string} config.value
 * @param {function(string): void} config.onChange
 * @param {string} [config.containerId]
 */
export function createCustomSelectComponent({ options, value, onChange, containerId }) {
  const container = document.createElement('div');
  container.className = 'custom-select';

  const trigger = document.createElement('div');
  trigger.className = 'custom-select-trigger';

  const selectedText = document.createElement('span');
  selectedText.className = 'selected-text';

  const arrow = document.createElement('span');
  arrow.innerHTML = `
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="6 9 12 15 18 9"></polyline>
    </svg>
  `;

  trigger.appendChild(selectedText);
  trigger.appendChild(arrow);

  const dropdown = document.createElement('div');
  dropdown.className = 'custom-select-dropdown';
  if (typeof dropdown.showPopover === 'function') {
    dropdown.setAttribute('popover', 'manual');
  }

  container.appendChild(trigger);
  document.body.appendChild(dropdown);
  container._dropdown = dropdown;

  if (containerId) {
    const target = document.getElementById(containerId);
    if (target) {
      target.querySelectorAll('.custom-select').forEach(cs => {
        if (cs._dropdown) cs._dropdown.remove();
      });
      target.innerHTML = '';
      target.appendChild(container);
    }
  }

  let currentOptions = options || [];
  let currentValue = value || (currentOptions[0] ? currentOptions[0].value : '');

  const renderDropdown = () => {
    dropdown.innerHTML = '';
    const activeOpt = currentOptions.find(o => o.value === currentValue || o.label === currentValue) || currentOptions[0];
    selectedText.textContent = activeOpt ? activeOpt.label : '请选择';

    currentOptions.forEach(opt => {
      const item = document.createElement('div');
      item.className = 'custom-select-item';
      if (activeOpt && (opt.value === activeOpt.value)) {
        item.classList.add('selected');
      }

      const textSpan = document.createElement('span');
      textSpan.textContent = opt.label;
      item.appendChild(textSpan);

      const checkSpan = document.createElement('span');
      checkSpan.className = 'custom-select-item-check';
      checkSpan.innerHTML = `
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="20 6 9 17 4 12"></polyline>
        </svg>
      `;
      item.appendChild(checkSpan);

      item.addEventListener('click', (e) => {
        e.stopPropagation();
        currentValue = opt.value;
        renderDropdown();
        closeDropdown();
        if (typeof onChange === 'function') {
          onChange(currentValue);
        }
      });

      dropdown.appendChild(item);
    });
  };

  const closeDropdown = () => {
    if (!dropdown.classList.contains('show')) return;
    dropdown.classList.add('is-closing');
    trigger.classList.remove('active');
    setTimeout(() => {
      dropdown.classList.remove('show', 'is-closing');
      if (typeof dropdown.hidePopover === 'function' && dropdown.matches(':popover-open')) {
        try { dropdown.hidePopover(); } catch (_) {}
      }
    }, 110);
  };

  renderDropdown();

  const updatePosition = () => {
    const rect = trigger.getBoundingClientRect();
    dropdown.style.top = `${rect.bottom + 4}px`;
    dropdown.style.left = `${rect.left}px`;
    dropdown.style.width = `${rect.width}px`;
  };

  trigger.addEventListener('click', (e) => {
    e.stopPropagation();
    document.querySelectorAll('.custom-select-dropdown.show').forEach(d => {
      if (d !== dropdown) {
        d.classList.remove('show');
        if (typeof d.hidePopover === 'function' && d.matches(':popover-open')) {
          try { d.hidePopover(); } catch (_) {}
        }
        if (d.previousElementSibling) d.previousElementSibling.classList.remove('active');
      }
    });

    if (!dropdown.classList.contains('show')) {
      const hostRoot = container.closest('dialog') || document.body;
      if (dropdown.parentElement !== hostRoot) {
        hostRoot.appendChild(dropdown);
      }
      if (typeof dropdown.showPopover === 'function' && !dropdown.matches(':popover-open')) {
        try { dropdown.showPopover(); } catch (_) {}
      }
      updatePosition();
      dropdown.classList.add('show');
      dropdown.classList.remove('is-closing');
      trigger.classList.add('active');
    } else {
      closeDropdown();
    }
  });

  const ac = new AbortController();

  window.addEventListener('resize', () => {
    if (dropdown.classList.contains('show')) {
      updatePosition();
    }
  }, { signal: ac.signal });

  window.addEventListener('scroll', () => {
    if (dropdown.classList.contains('show')) {
      updatePosition();
    }
  }, { capture: true, signal: ac.signal });

  document.addEventListener('click', () => {
    closeDropdown();
  }, { signal: ac.signal });

  return {
    element: container,
    getValue: () => currentValue,
    setValue: (val) => {
      currentValue = val;
      renderDropdown();
    },
    updateOptions: (newOptions, newVal) => {
      currentOptions = newOptions || [];
      if (newVal !== undefined) currentValue = newVal;
      renderDropdown();
    },
    destroy: () => {
      ac.abort();
      if (typeof dropdown.hidePopover === 'function' && dropdown.matches(':popover-open')) {
        try { dropdown.hidePopover(); } catch (_) {}
      }
      dropdown.remove();
    }
  };
}
