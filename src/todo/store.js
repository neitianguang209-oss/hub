// ToDo の読み書き。正本は Supabase の todo_tasks。端末には表示用の控えだけ持つ
import { rpc, lsSet, lsJson } from '../core.js';

const CACHE = 'hub:todo';
let state = { tasks: [], jobs: [], syncedAt: null, loading: false, error: '', ...lsJson(CACHE, {}) };
const subs = new Set();
const set = (patch) => {
  state = { ...state, ...patch };
  if ('tasks' in patch || 'jobs' in patch) lsSet(CACHE, JSON.stringify({ tasks: state.tasks, jobs: state.jobs, syncedAt: state.syncedAt }));
  subs.forEach((f) => f(state));
};
export const getState = () => state;
export const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
export const exportData = () => ({ tasks: state.tasks, jobs: state.jobs, syncedAt: state.syncedAt });

let writes = 0;
let lastLoad = 0;
export async function load(force = true) {
  if (state.loading || (!force && Date.now() - lastLoad < 30000)) return;
  set({ loading: true });
  lastLoad = Date.now();
  const at = writes;
  try {
    const open = await rpc('todo_api', 'list', { status: 'open' });
    const done = await rpc('todo_api', 'list', { status: 'done' });
    const jobs = await rpc('todo_api', 'shukatsu');
    // 読み込み中に書き込みがあったら、古い中身で上書きしない
    if (at !== writes) { set({ loading: false }); load(); return; }
    const tasks = [...open.tasks, ...done.tasks];
    // サーバーが空なのに端末に控えがあるときは消さない
    if (!tasks.length && state.tasks.length) set({ loading: false, error: 'サーバーの一覧が空でした。端末の控えを表示しています。' });
    else set({ tasks, jobs: jobs.items, syncedAt: new Date().toISOString(), loading: false, error: '' });
  } catch (e) {
    set({ loading: false, error: e.message });
  }
}

const put = (task) => {
  writes += 1;
  const rest = state.tasks.filter((x) => x.id !== task.id);
  set({ tasks: [task, ...rest], error: '' });
};

// くり返すものは完了すると次の回ができるので、読み直す
export async function change(id, fields) {
  const before = state.tasks.find((x) => x.id === id);
  const d = await rpc('todo_api', 'set', { id, ...fields });
  put(d.task);
  if (before?.repeat_every && fields.status) await load();
  return d.task;
}

/* 就活の締切(正本は就活アプリ) */
export async function jobDone(id, undo = false) {
  const d = await rpc('todo_api', 'shukatsu_done', { id, undo });
  writes += 1;
  set({ jobs: d.items, error: '' });
}
export async function jobAdd(fields) {
  const d = await rpc('todo_api', 'shukatsu_add', fields);
  writes += 1;
  set({ jobs: d.items, error: '' });
}

// 返り値: { task, dup } か { similar, task }
export async function add(fields) {
  const d = await rpc('todo_api', 'add', fields);
  if (!d.similar) put(d.task);
  return d;
}
