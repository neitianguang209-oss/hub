// エンタメの読み書き。正本は Supabase。端末には表示用の控えだけ持つ(通信できないときも一覧と書き出しができる)
import { rpc, lsGet, lsSet, lsJson, uuid } from '../core.js';

const CACHE = 'hub:entame';
let state = { works: [], log: [], history: [], syncedAt: null, loading: false, error: '', ...lsJson(CACHE, {}) };
const subs = new Set();
const set = (patch) => {
  state = { ...state, ...patch };
  if ('works' in patch) {
    const { works, log, history, syncedAt } = state;
    lsSet(CACHE, JSON.stringify({ works, log, history, syncedAt }));
  }
  subs.forEach((f) => f(state));
};
export const getState = () => state;
export const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
export const exportData = () => { const { works, log, history, syncedAt } = state; return { works, log, history, syncedAt }; };

let writes = 0;
export async function load() {
  if (state.loading) return;
  set({ loading: true });
  const at = writes;
  try {
    const d = await rpc('entame_api', 'load');
    // 読み込み中に書き込みがあったら、古い中身で上書きしない
    if (at !== writes) { set({ loading: false }); load(); return; }
    // サーバーが空なのに端末に控えがあるときは消さない
    if (!d.works.length && state.works.length) set({ loading: false, error: 'サーバーの一覧が空でした。端末の控えを表示しています。' });
    else set({ works: d.works, log: d.log, history: d.history, syncedAt: d.now, loading: false, error: '' });
  } catch (e) {
    set({ loading: false, error: e.message });
  }
}

export async function act(action, args) {
  const d = await rpc('entame_api', action, args);
  writes += 1;
  const w = d.work;
  const works = state.works.some((x) => x.id === w.id) ? state.works.map((x) => (x.id === w.id ? w : x)) : [...state.works, w];
  set({
    works,
    log: [...d.log, ...state.log.filter((l) => l.work_id !== w.id)],
    history: [...d.history, ...state.history.filter((h) => h.work_id !== w.id)],
    error: '',
  });
  return w;
}

// 同じ記録を2回送っても1回になるように、記録の番号を端末で決める
export const watch = (workId, delta = 1, id = uuid()) => act('watch', { work_id: workId, delta, id });
export const setStatus = (workId, status) => act('set_status', { work_id: workId, status });
export const pin = (workId, month) => act('pin', { work_id: workId, month: month || '' });
export const saveWork = (fields) => act('save_work', fields);
export const setAvailability = (workId, service, v) => act('set_availability', { work_id: workId, service, ...v });
export const hasCache = () => !!lsGet(CACHE);
