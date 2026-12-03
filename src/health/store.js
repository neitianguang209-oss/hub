// 健康の記録(歩数・睡眠・筋トレ・体重)。正本は Supabase の hub_health(1日1行)
import { rpc, lsSet, lsJson, today, addDays, weekStart } from '../core.js';

const CACHE = 'hub:health';
let state = { days: [], syncedAt: null, loading: false, error: '', ...lsJson(CACHE, {}) };
const subs = new Set();
const set = (patch) => {
  state = { ...state, ...patch };
  if ('days' in patch) lsSet(CACHE, JSON.stringify({ days: state.days, syncedAt: state.syncedAt }));
  subs.forEach((f) => f(state));
};
export const getState = () => state;
export const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
export const exportData = () => ({ days: state.days, syncedAt: state.syncedAt });

let lastLoad = 0;
export async function load(force = true) {
  if (state.loading || (!force && Date.now() - lastLoad < 30000)) return;
  lastLoad = Date.now();
  set({ loading: true });
  try {
    const d = await rpc('hub_api', 'health');
    if (!d.days.length && state.days.length) set({ loading: false, error: 'サーバーが空でした。端末の控えを表示しています。' });
    else set({ days: d.days, syncedAt: new Date().toISOString(), loading: false, error: '' });
  } catch (e) { set({ loading: false, error: e.message }); }
}

export async function save(fields) {
  const d = await rpc('hub_api', 'health_set', fields);
  set({ days: [d.day, ...state.days.filter((x) => x.day !== d.day.day)].sort((a, b) => b.day.localeCompare(a.day)), error: '' });
  return d.day;
}

// 週の平均(記録のある日だけで割る)。筋トレは回数
export function weekStats(days, from) {
  const to = addDays(from, 6);
  const ds = days.filter((d) => d.day >= from && d.day <= to);
  const avg = (k) => { const v = ds.map((d) => d[k]).filter((x) => x != null && x !== ''); return v.length ? v.reduce((a, b) => a + Number(b), 0) / v.length : null; };
  return { steps: avg('steps'), sleep: avg('sleep_min'), weight: avg('weight'), workouts: ds.filter((d) => d.workout || d.workout_min).length, n: ds.length };
}
export const thisWeek = (days, t = today()) => weekStats(days, weekStart(t));
export const lastWeek = (days, t = today()) => weekStats(days, addDays(weekStart(t), -7));
export const fmtSleep = (m) => (m == null ? '—' : `${Math.floor(m / 60)}時間${Math.round(m % 60) ? `${Math.round(m % 60)}分` : ''}`);
