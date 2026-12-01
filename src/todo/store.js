// ToDo の読み書き。正本は Supabase の todo_tasks。端末には表示用の控えだけ持つ
import { rpc, lsSet, lsJson } from '../core.js';

const CACHE = 'hub:todo';
let state = { tasks: [], syncedAt: null, loading: false, error: '', ...lsJson(CACHE, {}) };
const subs = new Set();
const set = (patch) => {
  state = { ...state, ...patch };
  if ('tasks' in patch) lsSet(CACHE, JSON.stringify({ tasks: state.tasks, syncedAt: state.syncedAt }));
  subs.forEach((f) => f(state));
};
export const getState = () => state;
export const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
export const exportData = () => ({ tasks: state.tasks, syncedAt: state.syncedAt });

let writes = 0;
export async function load() {
  if (state.loading) return;
  set({ loading: true });
  const at = writes;
  try {
    const open = await rpc('todo_api', 'list', { status: 'open' });
    const done = await rpc('todo_api', 'list', { status: 'done' });
    // 読み込み中に書き込みがあったら、古い中身で上書きしない
    if (at !== writes) { set({ loading: false }); load(); return; }
    const tasks = [...open.tasks, ...done.tasks];
    // サーバーが空なのに端末に控えがあるときは消さない
    if (!tasks.length && state.tasks.length) set({ loading: false, error: 'サーバーの一覧が空でした。端末の控えを表示しています。' });
    else set({ tasks, syncedAt: new Date().toISOString(), loading: false, error: '' });
  } catch (e) {
    set({ loading: false, error: e.message });
  }
}

const put = (task) => {
  writes += 1;
  const rest = state.tasks.filter((x) => x.id !== task.id);
  set({ tasks: [task, ...rest], error: '' });
};

export async function change(id, fields) {
  const d = await rpc('todo_api', 'set', { id, ...fields });
  put(d.task);
  return d.task;
}

// 返り値: { task, dup } か { similar, task }
export async function add(fields) {
  const d = await rpc('todo_api', 'add', fields);
  if (!d.similar) put(d.task);
  return d;
}
