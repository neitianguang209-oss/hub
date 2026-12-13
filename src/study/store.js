// 勉強の記録。正本は Supabase の study_subjects / study_marks / study_records(入口は study_api)。端末には控え
// 押したらすぐ画面に出して、電波がないときは未送信の控え(outbox)にためる
import { rpc, lsSet, lsJson, today } from '../core.js';
import * as outbox from '../outbox.js';

const CACHE = 'hub:study';
let state = { subjects: [], marks: [], records: [], syncedAt: null, loading: false, error: '', ...lsJson(CACHE, {}) };
const subs = new Set();
const keep = (s) => ({ subjects: s.subjects, marks: s.marks, records: s.records, syncedAt: s.syncedAt });
const set = (patch) => {
  state = { ...state, ...patch };
  if ('subjects' in patch || 'marks' in patch || 'records' in patch) lsSet(CACHE, JSON.stringify(keep(state)));
  subs.forEach((f) => f(state));
};
export const getState = () => state;
export const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
export const exportData = () => keep(state);

// 送る操作を、手元の中身にも同じように当てはめる
function apply(s, action, a) {
  if (action === 'mark') {
    const same = (m) => m.subject_id === a.subject_id && m.chapter_id === a.chapter_id;
    const m = { ...(s.marks.find(same) || { subject_id: a.subject_id, chapter_id: a.chapter_id }) };
    const col = a.step === 'read' ? 'read_on' : 'solved_on';
    m[col] = a.on ? m[col] || a.day : null;
    return { ...s, marks: [...s.marks.filter((x) => !same(x)), m] };
  }
  if (action === 'record') {
    const rest = s.records.filter((r) => r.id !== a.id);
    return { ...s, records: a.deleted ? rest : [...rest, { ...a }].sort((x, y) => x.day.localeCompare(y.day)) };
  }
  if (action === 'subject') {
    const rest = s.subjects.filter((x) => x.id !== a.id);
    return { ...s, subjects: a.hidden ? rest : [...rest, { ...a }].sort((x, y) => (x.sort ?? 100) - (y.sort ?? 100)) };
  }
  return s;
}

let writes = 0;
let lastLoad = 0;
export async function load(force = true) {
  if (state.loading || (!force && Date.now() - lastLoad < 30000)) return;
  lastLoad = Date.now();
  set({ loading: true });
  if (outbox.pendingFor('study').length) await outbox.flush();
  const at = writes;
  try {
    const d = await rpc('study_api', 'load');
    if (at !== writes) { set({ loading: false }); load(); return; }
    if (!d.subjects.length && state.subjects.length) { set({ loading: false, error: 'サーバーが空でした。端末の控えを表示しています。' }); return; }
    const merged = outbox.pendingFor('study').reduce((s, it) => apply(s, it.action, it.args), d);
    set({ subjects: merged.subjects, marks: merged.marks, records: merged.records, syncedAt: new Date().toISOString(), loading: false, error: '' });
  } catch (e) { set({ loading: false, error: outbox.isNetErr(e) ? 'つながりませんでした。押したことは端末にためて、つながったら送ります。' : e.message }); }
}

async function send(action, args) {
  const before = keep(state);
  writes += 1;
  set({ ...apply(state, action, args), error: '' });
  // 先に送り待ちがあるときは順番を守って後ろに並べる
  if (!outbox.pendingFor('study').length) {
    try { await rpc('study_api', action, args); return true; } catch (e) {
      if (!outbox.isNetErr(e)) { set(before); throw e; }
    }
  }
  outbox.enqueue('study', 'study_api', action, args);
  outbox.flush();
  return false;
}
outbox.register('study', { fail: (it, e) => { set({ error: `送れなかった勉強の記録があります(${e.message})` }); load(); } });

export const mark = (subjectId, chapterId, step, on) => send('mark', { subject_id: subjectId, chapter_id: chapterId, step, on, day: today() });
export const record = (r) => send('record', r);
export const saveSubject = (s) => send('subject', s);
