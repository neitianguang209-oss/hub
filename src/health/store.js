// 健康の記録(歩数・睡眠・筋トレ・体重)。正本は Supabase の hub_health(1日1行)
import { rpc, lsSet, lsJson, today, addDays, weekStart } from '../core.js';
import * as outbox from '../outbox.js';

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
  if (outbox.pendingFor('health_set').length) await outbox.flush();
  try {
    const d = await rpc('hub_api', 'health');
    // まだ送れていない日の記録は、端末の分を見せる
    const un = new Map(outbox.pendingFor('health_set').map((it) => [it.args.day, it.args]));
    const days = d.days.filter((x) => !un.has(x.day)).concat([...un.values()].map((f) => asRow(f, d.days.find((x) => x.day === f.day)))).sort((a, b) => b.day.localeCompare(a.day));
    if (!d.days.length && state.days.length) set({ loading: false, error: 'サーバーが空でした。端末の控えを表示しています。' });
    else set({ days, syncedAt: new Date().toISOString(), loading: false, error: '' });
  } catch (e) { set({ loading: false, error: e.message }); }
}

const putDay = (row) => set({ days: [row, ...state.days.filter((x) => x.day !== row.day)].sort((a, b) => b.day.localeCompare(a.day)), error: '' });
// 画面に出す形(空欄は記録なし)
const asRow = (f, old = {}) => {
  const n = (v) => (v === '' || v == null ? null : Number(v));
  // 送った欄だけ変える(気分だけ送ったときに歩数などを消さない)
  const y = { ...old, day: f.day, source: 'app', unsent: true };
  ['steps', 'sleep_min', 'weight', 'workout_min', 'mood'].forEach((k) => { if (k in f) y[k] = n(f[k]); });
  ['workout', 'note'].forEach((k) => { if (k in f) y[k] = f[k] || null; });
  return y;
};
// 電波がないときは端末にためて、つながったら送る(v7)
export async function save(fields) {
  try {
    const d = await rpc('hub_api', 'health_set', fields);
    putDay(d.day);
    return d.day;
  } catch (e) {
    if (!outbox.isNetErr(e)) throw e;
    outbox.enqueue('health_set', 'hub_api', 'health_set', fields);
    const row = asRow(fields, state.days.find((x) => x.day === fields.day));
    putDay(row);
    return row;
  }
}
outbox.register('health_set', { done: (it, d) => d?.day && putDay(d.day), fail: (it, e) => set({ error: `${it.args.day}の記録を送れませんでした(${e.message})` }) });

// 週の平均(記録のある日だけで割る)。筋トレは回数
export function weekStats(days, from) {
  const to = addDays(from, 6);
  const ds = days.filter((d) => d.day >= from && d.day <= to);
  const avg = (k) => { const v = ds.map((d) => d[k]).filter((x) => x != null && x !== ''); return v.length ? v.reduce((a, b) => a + Number(b), 0) / v.length : null; };
  return { steps: avg('steps'), sleep: avg('sleep_min'), weight: avg('weight'), mood: avg('mood'), workouts: ds.filter((d) => d.workout || d.workout_min).length, n: ds.length };
}
export const thisWeek = (days, t = today()) => weekStats(days, weekStart(t));
export const lastWeek = (days, t = today()) => weekStats(days, addDays(weekStart(t), -7));
export const fmtSleep = (m) => (m == null ? '—' : `${Math.floor(m / 60)}時間${Math.round(m % 60) ? `${Math.round(m % 60)}分` : ''}`);
