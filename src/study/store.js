// 勉強の記録。正本は Supabase の study_subjects / study_marks / study_records(入口は study_api)。端末には控え
// 押したらすぐ画面に出して、電波がないときは未送信の控え(outbox)にためる
import { rpc, lsSet, lsJson, today, getKey, SB_URL, SB_KEY } from '../core.js';
import * as outbox from '../outbox.js';

const CACHE = 'hub:study';
let state = { subjects: [], marks: [], records: [], tracks: [], logs: [], syncedAt: null, loading: false, error: '', ...lsJson(CACHE, {}) };
const subs = new Set();
const keep = (s) => ({ subjects: s.subjects, marks: s.marks, records: s.records, tracks: s.tracks || [], logs: s.logs || [], syncedAt: s.syncedAt });
const set = (patch) => {
  state = { ...state, ...patch };
  if ('subjects' in patch || 'marks' in patch || 'records' in patch || 'tracks' in patch) lsSet(CACHE, JSON.stringify(keep(state)));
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
    set({ subjects: merged.subjects, marks: merged.marks, records: merged.records, tracks: d.tracks || [], logs: d.logs || [], syncedAt: new Date().toISOString(), loading: false, error: '' });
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

// ---- 続きから(v12): 再生リスト・本・サイトの「次はここから」。電波が要る操作なので、送ってから読み直す ----
async function trackCall(action, args) {
  writes += 1;
  const r = await rpc('study_api', action, args);
  await load();
  return r;
}
// 押した瞬間に画面を「計測中」にしてから送る(リンクはすぐ開きたいので待たない)
export function startTrack(id) {
  set({ tracks: state.tracks.map((t) => (t.id === id ? { ...t, started_at: new Date().toISOString() } : t)) });
  return trackCall('start', { id });
}
export const stopTrack = (id, minutes) => trackCall('stop', { id, ...(minutes != null ? { minutes } : {}) });
export const progressTrack = (args) => trackCall('progress', args);
export const setMinutes = (id, logId, minutes) => trackCall('minutes', { id, log_id: logId, minutes });
export const saveTrack = (t) => trackCall('track', t);
// 倍速はすぐ画面に当てて、裏で送る(読み直しはしない)
export function setSpeed(id, speed) {
  set({ tracks: state.tracks.map((t) => (t.id === id ? { ...t, speed } : t)) });
  return rpc('study_api', 'speed', { id, speed });
}

// YouTube の再生リストの中身を読む(Edge Function study-playlist)
export async function readPlaylists(urls) {
  const r = await fetch(`${SB_URL}/functions/v1/study-playlist`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SB_KEY, 'x-kb-key': getKey() },
    body: JSON.stringify({ urls }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error === 'bad key' ? '合言葉がちがいます' : d.error || `エラー ${r.status}`);
  return d.lists;
}
