import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { listen } from '@tauri-apps/api/event';
import { api, isTauriRuntime } from '@/ipc';
import { AppEmblem } from './Icons';

const STUDY_NAMES = ['物理光学', '线性代数', '模电', '大学物理', '光电信息', '大学英语'] as const;
const STUDY_PHASES = [
  '待开始',
  '一轮梳理',
  '二轮练习',
  '考前回顾',
  '待资料',
  '机动',
  '已完成',
] as const;
const STUDY_TIPS = [
  '先梳理第一章，再进入干涉。衍射优先看基础题，第四章范围等老师确认。',
  '通览 15 道复习题，对照范围从行列式开始。第二轮独立重做。',
  '用纸笔梳理电路，考前几天集中练习。',
  '等复习题。12 月 25 日还没发，就先从磁场和电磁感应开始。',
  '客观题等题库，主观题从平时作业入手。',
  '先看四篇翻译和十篇阅读，再决定要不要刷选择题。',
] as const;
const STUDY_ORDER = [0, 1, 2, 0, 4, 3, 5] as const;
const STUDY_SCHEDULE: ReadonlyArray<readonly [number, string]> = [
  [2, '12.30'],
  [3, '01.05'],
  [0, '01.06'],
  [5, '01.06'],
  [4, '01.06'],
  [1, '01.08'],
];

interface StudyState {
  pos: number;
  data: Array<[number, string]>;
  log: Array<[number, string, string, boolean]>;
}

const DEFAULT_STUDY_STATE: StudyState = {
  pos: 0,
  data: [
    [1, '第一章 · 继续剩下的 2/5'],
    [0, '通览 15 道复习题'],
    [0, '二极管与限幅电路'],
    [4, '等复习资料'],
    [4, '等客观题库'],
    [5, '翻译与阅读'],
  ],
  log: [],
};

function parseStudyState(raw: string | null): StudyState {
  if (!raw) return DEFAULT_STUDY_STATE;
  try {
    const x = JSON.parse(raw) as Partial<StudyState>;
    if (
      !x ||
      typeof x.pos !== 'number' ||
      !Number.isInteger(x.pos) ||
      STUDY_ORDER[x.pos] === undefined ||
      !Array.isArray(x.data) ||
      x.data.length !== 6 ||
      !x.data.every(
        (a) =>
          Array.isArray(a) &&
          typeof a[0] === 'number' &&
          Number.isInteger(a[0]) &&
          STUDY_PHASES[a[0]] !== undefined &&
          typeof a[1] === 'string',
      ) ||
      !Array.isArray(x.log)
    ) {
      return DEFAULT_STUDY_STATE;
    }
    return {
      pos: x.pos,
      data: x.data.map(([stage, note]) => [stage, note]),
      log: x.log,
    };
  } catch {
    return DEFAULT_STUDY_STATE;
  }
}

function getNextExamLabel(doneSubjects: number): string {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const baseYear = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();

  for (const [idx, mmdd] of STUDY_SCHEDULE) {
    const [mmStr, ddStr] = mmdd.split('.');
    const month = Number(mmStr);
    const day = Number(ddStr);
    const year = month === 12 ? baseYear : baseYear + 1;
    const examDate = new Date(year, month - 1, day);
    const diffDays = Math.round((examDate.getTime() - today.getTime()) / 86_400_000);
    if (diffDays >= 0) {
      return diffDays === 0
        ? `${STUDY_NAMES[idx]} ${mmdd} · 今天`
        : `距 ${STUDY_NAMES[idx]} ${mmdd} · ${diffDays}天`;
    }
  }

  return `已完成 ${doneSubjects}/6 科`;
}

export function NativeStudyCardBody({
  appName,
  iconSrc,
  pluginSvg,
  badges,
}: {
  appName: string;
  iconSrc?: string;
  pluginSvg?: string;
  badges?: ReactNode;
}) {
  const [studyState, setStudyState] = useState<StudyState>(DEFAULT_STUDY_STATE);

  const loadStudyState = useCallback(async () => {
    try {
      const raw = await api.readSharedData('studyloop_state.json');
      setStudyState(parseStudyState(raw));
    } catch {
      // keep fallback state
    }
  }, []);

  useEffect(() => {
    void loadStudyState();

    const onRefresh = () => {
      if (
        !document.hidden &&
        !document.body.classList.contains('webbox-anims-paused')
      ) {
        void loadStudyState();
      }
    };
    window.addEventListener('focus', onRefresh);
    document.addEventListener('visibilitychange', onRefresh);

    const unlisteners: Array<Promise<() => void>> = [];
    if (isTauriRuntime()) {
      unlisteners.push(listen('shared-data-updated', onRefresh));
    }

    return () => {
      window.removeEventListener('focus', onRefresh);
      document.removeEventListener('visibilitychange', onRefresh);
      unlisteners.forEach((p) => {
        p.then((u) => u()).catch(() => {});
      });
    };
  }, [loadStudyState]);

  const curIdx = STUDY_ORDER[studyState.pos] ?? 0;
  const [stage, note] = studyState.data[curIdx] ?? [0, ''];
  const allDone = studyState.data.every((a) => a[0] === 6);
  const curCompleted = studyState.log.filter((item) => item[0] === curIdx && item[3]).length;
  const doneSubjects = studyState.data.filter((a) => a[0] === 6).length;
  const examLabel = getNextExamLabel(doneSubjects);

  return (
    <div className="flex h-full flex-col justify-between p-5">
      <div className="flex items-center justify-between gap-2 pr-8">
        <div className="flex min-w-0 items-center gap-2">
          <AppEmblem name={appName} iconSrc={iconSrc} pluginSvg={pluginSvg} compact />
          <span className="truncate text-[12.5px] font-medium text-[var(--ink-secondary)]">
            {appName}
          </span>
          <span className="study-phase-pill">
            {allDone ? '全部完成' : STUDY_PHASES[stage]}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span className="text-[12px] text-[var(--text-muted)] tabular-nums">{examLabel}</span>
          {badges}
        </div>
      </div>

      <div className="my-auto flex items-end justify-between gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate text-[22px] leading-tight font-semibold tracking-[-0.03em] text-[var(--ink-primary)]">
            {allDone ? '全部完成' : STUDY_NAMES[curIdx]}
          </span>
          <span className="truncate text-[12.5px] text-[var(--ink-secondary)]">
            {allDone ? '大二上 · 这一学期收好啦。' : note || STUDY_TIPS[curIdx]}
          </span>
        </div>

        <div className="shrink-0 text-right">
          <div className="text-[20px] leading-none font-semibold text-[var(--ink-primary)] tabular-nums">
            {allDone ? '6/6' : curCompleted}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-muted)]">
            {allDone ? '全部收官' : '本轮已打卡'}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-6 gap-2">
        {STUDY_NAMES.map((subject, idx) => {
          const subjectStage = studyState.data[idx]?.[0] ?? 0;
          const isCurrent = !allDone && idx === curIdx;
          const isDone = subjectStage === 6;
          const isActive = subjectStage >= 1 && subjectStage <= 3;
          const stateClass = isCurrent
            ? 'is-current'
            : isDone
              ? 'is-done'
              : isActive
                ? 'is-active'
                : '';

          return (
            <div key={subject} className={`study-chip ${stateClass}`}>
              <span className="truncate text-[11px] font-medium text-[var(--ink-primary)]">
                {subject}
              </span>
              <span className="study-chip-bar" />
            </div>
          );
        })}
      </div>
    </div>
  );
}
