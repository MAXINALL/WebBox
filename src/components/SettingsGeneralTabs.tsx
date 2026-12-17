import { useEffect, useState } from 'react';
import { Switch } from '@/components/liquid-glass/controls/Switch';
import { toast } from '@/components/liquid-glass/glass-toast';
import { api } from '@/ipc';
import type { AppConfig, AppMeta } from '@/types';
import { CompactSelect } from './CompactSelect';
import { CloseGlyph, PlusGlyph } from './Icons';

export function GeneralSettingsTab({
  config,
  apps,
  darkTheme,
  alwaysOnTop,
  onToggleTheme,
  onToggleAlwaysOnTop,
  onConfigUpdated,
}: {
  config: AppConfig;
  apps: AppMeta[];
  darkTheme: boolean;
  alwaysOnTop: boolean;
  onToggleTheme: (dark: boolean) => void;
  onToggleAlwaysOnTop: (val: boolean) => void;
  onConfigUpdated: () => Promise<void>;
}) {
  const categorySet = new Set<string>(['全部', '未分类']);
  config.custom_categories.forEach((c) => {
    if (c) categorySet.add(c);
  });
  apps.forEach((app) => {
    app.tags?.forEach((t) => {
      if (t) categorySet.add(t);
    });
  });

  const options = Array.from(categorySet).map((cat) => ({ value: cat, label: cat }));
  const allCategories = new Set<string>(config.custom_categories);
  apps.forEach((a) => a.tags?.forEach((t) => t && allCategories.add(t)));
  const categoryList = Array.from(allCategories);

  const [glassSync, setGlassSync] = useState(false);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    const t1 = window.setTimeout(() => setGlassSync(true), 120);
    const t2 = window.setTimeout(() => setGlassSync(false), 260);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, []);

  const commitAdd = async () => {
    const val = draft.trim();
    setAdding(false);
    setDraft('');
    if (!val || config.custom_categories.includes(val)) return;
    try {
      await api.updateGlobalConfig({
        customCategories: [...config.custom_categories, val],
      });
      await onConfigUpdated();
      toast.success(`已添加分类「${val}」`);
    } catch (err) {
      toast.error(`保存分类失败: ${err}`);
    }
  };

  const removeCategory = async (cat: string) => {
    try {
      await api.updateGlobalConfig({
        customCategories: config.custom_categories.filter((c) => c !== cat),
      });
      await onConfigUpdated();
    } catch (err) {
      toast.error(`删除分类失败: ${err}`);
    }
  };

  return (
    <div className="flex max-w-2xl flex-col gap-5 pr-2">
      {glassSync && <span aria-hidden data-theme={darkTheme ? 'dark' : 'light'} />}

      <section className="flex flex-col">
        <h2 className="settings-section-title px-1 pb-2">外观与窗口</h2>
        <div className="settings-surface overflow-hidden rounded-[18px]">
          <div className="settings-row flex items-center justify-between gap-4 px-5 py-3.5">
            <span className="text-[14px] font-medium">深色外观</span>
            <Switch label="" checked={darkTheme} onChange={onToggleTheme} size="sm" />
          </div>

          <div className="settings-row flex items-center justify-between gap-4 px-5 py-3.5">
            <span className="text-[14px] font-medium">窗口置顶</span>
            <Switch label="" checked={alwaysOnTop} onChange={onToggleAlwaysOnTop} size="sm" />
          </div>

          <div className="settings-row flex items-center justify-between gap-4 px-5 py-3">
            <span className="text-[14px] font-medium">默认启动分类</span>
            <CompactSelect
              ariaLabel="默认启动分类"
              value={config.default_category || '全部'}
              options={options}
              onValueChange={async (val) => {
                try {
                  await api.updateGlobalConfig({ defaultCategory: val });
                  await onConfigUpdated();
                  toast.success('已更新默认启动分类');
                } catch (err) {
                  toast.error(`保存失败: ${err}`);
                }
              }}
            />
          </div>
        </div>
      </section>

      <section className="flex flex-col">
        <h2 className="settings-section-title px-1 pb-2">分类标签</h2>
        <div className="settings-surface flex flex-wrap items-center gap-2 rounded-[18px] p-4.5">
          {categoryList.map((cat) => (
            <span
              key={cat}
              className="meta-pill inline-reveal inline-flex h-[30px] items-center gap-2 rounded-full px-3 text-[12.5px] font-medium"
            >
              <span>{cat}</span>
              <button
                type="button"
                aria-label={`删除分类 ${cat}`}
                onClick={() => void removeCategory(cat)}
                className="flex size-4 cursor-pointer items-center justify-center rounded-full opacity-55 hover:opacity-100"
              >
                <CloseGlyph />
              </button>
            </span>
          ))}

          {adding ? (
            <input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => void commitAdd()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void commitAdd();
                } else if (e.key === 'Escape') {
                  setAdding(false);
                  setDraft('');
                }
              }}
              placeholder="输入分类名称..."
              className="native-field inline-reveal h-[30px] w-36 rounded-full text-[12.5px]"
            />
          ) : (
            <button type="button" onClick={() => setAdding(true)} className="quiet-btn">
              <PlusGlyph className="size-3.5" />
              <span>添加分类</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
