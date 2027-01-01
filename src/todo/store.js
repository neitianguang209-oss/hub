// ToDo の読み書き。正本は Supabase の todo_tasks。端末には表示用の控えだけ持つ
// v7: 押したらすぐ画面に出す(返事を待たない)。電波がないときは未送信の控え(outbox)にためて、つながったら送る
import { rpc, lsSet, lsJson, uuid, today } from '../core.js';
import * as outbox from '../outbox.js';

const CACHE = 'hub:todo';
let state = { tasks: [], jobs: [], events: [], syncedAt: null, loading: false, error: '', ...lsJson(CACHE, {}) };
const subs = new Set();
const set = (patch) => {
  state = { ...state, ...patch };
  if ('tasks' in patch || 'jobs' in patch) lsSet(CACHE, JSON.stringify({ tasks: state.tasks, jobs: state.jobs, events: state.events, syncedAt: state.syncedAt }));
  subs.forEach((f) => f(state));
};
export const getState = () => state;
export const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
export const exportData = () => ({ tasks: state.tasks, jobs: state.jobs, syncedAt: state.syncedAt, unsent: outbox.items() });

const nowJst = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
// サーバーへ送る形 → 画面の形
function applyFields(x, f) {
  const y = { ...x };
  if ('status' in f) {
    y.status = f.status;
    if (f.status === '完了') { y.completed_jst = f.done_on ? `${f.done_on} 12:00` : nowJst(); y.completed_by = '本人'; } else { delete y.completed_jst; delete y.completed_by; }
  }
  if ('due' in f) { if (f.due) y.due = f.due; else delete y.due; }
  if (f.title) y.title = f.title;
  if ('notes' in f) y.notes = f.notes || undefined;
  if (f.assignee) y.assignee = f.assignee;
  if (f.list_name) y.list = f.list_name;
  if ('repeat_every' in f) { y.repeat_every = f.repeat_every ? Number(f.repeat_every) : undefined; y.repeat_unit = f.repeat_unit || undefined; }
  if ('priority' in f) y.priority = f.priority === '高' || f.priority === '低' ? f.priority : undefined;
  if ('subs' in f) y.subs = f.subs?.length ? f.subs : undefined;
  return y;
}
const tmpTask = (tmp, f) => applyFields({ id: tmp, list: f.list_name, title: f.title, status: '未着手', assignee: f.assignee || (f.list_name === '作りたい・直したい' ? 'Claude' : '本人'), created_by: '本人', unsent: true }, f);

// まだ送れていないものを、読み込んだ一覧の上に重ねる(読み直しても押したことが消えないように)
function overlay(tasks) {
  let out = tasks;
  for (const it of outbox.items()) {
    if (it.kind === 'todo_add' && !out.some((x) => x.id === it.tmp)) out = [tmpTask(it.tmp, it.args), ...out];
    if (it.kind === 'todo_set') {
      const id = outbox.realId(it.args.id);
      out = out.map((x) => (x.id === id || x.id === it.args.id ? { ...applyFields(x, it.args), unsent: true } : x));
    }
  }
  return out;
}

let writes = 0;
let lastLoad = 0;
export async function load(force = true) {
  if (state.loading || (!force && Date.now() - lastLoad < 30000)) return;
  set({ loading: true });
  lastLoad = Date.now();
  if (outbox.items().length) await outbox.flush();
  const at = writes;
  try {
    const [open, done, jobs] = await Promise.all([
      rpc('todo_api', 'list', { status: 'open' }),
      rpc('todo_api', 'list', { status: 'done' }),
      rpc('todo_api', 'shukatsu'),
    ]);
    // 読み込み中に書き込みがあったら、古い中身で上書きしない
    if (at !== writes) { set({ loading: false }); load(); return; }
    const tasks = [...open.tasks, ...done.tasks];
    // サーバーが空なのに端末に控えがあるときは消さない
    if (!tasks.length && state.tasks.length) set({ loading: false, error: 'サーバーの一覧が空でした。端末の控えを表示しています。' });
    else set({ tasks: overlay(tasks), jobs: jobs.items, events: jobs.events || [], syncedAt: new Date().toISOString(), loading: false, error: '' });
  } catch (e) {
    set({ loading: false, error: outbox.isNetErr(e) ? (navigator.onLine === false ? 'オフラインです。押したことは端末にためて、つながったら送ります。' : 'つながりませんでした。押したことは端末にためておきます。') : e.message });
  }
}

const put = (task) => {
  writes += 1;
  const rest = state.tasks.filter((x) => x.id !== task.id);
  set({ tasks: [task, ...rest], error: '' });
};

// 押したらすぐ画面を変えて、裏で送る。断られたら元に戻す。電波がなければためる
export async function change(id, fields) {
  // 完了には「やった日」を付けて送る(電波がなくて後から送っても、押した日から次回を数える。v9)
  if (fields.status === '完了' && !fields.done_on) fields = { ...fields, done_on: today() };
  const before = state.tasks.find((x) => x.id === id);
  if (before) put(applyFields(before, fields));
  if (String(id).startsWith('tmp:')) {
    outbox.enqueue('todo_set', 'todo_api', 'set', { id, ...fields });
    return state.tasks.find((x) => x.id === id);
  }
  try {
    const d = await rpc('todo_api', 'set', { id, ...fields });
    put(d.task);
    if (before?.repeat_every && fields.status) load();
    return d.task;
  } catch (e) {
    if (outbox.isNetErr(e)) {
      outbox.enqueue('todo_set', 'todo_api', 'set', { id, ...fields });
      if (before) put({ ...applyFields(before, fields), unsent: true });
      return null;
    }
    if (before) put(before);
    throw e;
  }
}

/* 就活の締切(正本は就活アプリ) */
export async function jobDone(id, undo = false) {
  const keep = state.jobs;
  if (!undo) set({ jobs: state.jobs.filter((j) => j.id !== id) });
  try {
    const d = await rpc('todo_api', 'shukatsu_done', { id, undo });
    writes += 1;
    set({ jobs: d.items, error: '' });
  } catch (e) { set({ jobs: keep }); throw e; }
}
// 過ぎた締切の片づけ(v20): 見送った / 締切日を決め直す
export async function jobClose(id, skip) {
  const d = await rpc('todo_api', 'shukatsu_done', skip ? { id, closed: '見送り' } : { id });
  writes += 1;
  set({ jobs: d.items, error: '' });
}
export async function jobDue(id, due) {
  const d = await rpc('todo_api', 'shukatsu_done', { id, due });
  writes += 1;
  set({ jobs: d.items, error: '' });
}
export async function jobAdd(fields) {
  const d = await rpc('todo_api', 'shukatsu_add', fields);
  writes += 1;
  set({ jobs: d.items, error: '' });
}

// 返り値: { task, dup } か { similar, task } か { task, queued }
export async function add(fields) {
  try {
    const d = await rpc('todo_api', 'add', fields);
    if (!d.similar) put(d.task);
    return d;
  } catch (e) {
    if (!outbox.isNetErr(e)) throw e;
    const tmp = 'tmp:' + uuid();
    // つながってから送るときは、似たものの確認はしない(打ったものをそのまま足す)
    outbox.enqueue('todo_add', 'todo_api', 'add', { ...fields, force: 'true' }, { tmp });
    const task = tmpTask(tmp, fields);
    put(task);
    return { task, queued: true };
  }
}

// 送れたら一覧を本物に入れかえる
outbox.register('todo_add', {
  done: (it, d) => { if (d?.task) set({ tasks: [d.task, ...state.tasks.filter((x) => x.id !== it.tmp && x.id !== d.task.id)] }); },
  fail: (it, e) => set({ tasks: state.tasks.filter((x) => x.id !== it.tmp), error: `送れなかったもの：「${it.args.title}」(${e.message})` }),
});
outbox.register('todo_set', {
  done: (it, d) => { if (d?.task) set({ tasks: [d.task, ...state.tasks.filter((x) => x.id !== d.task.id && x.id !== it.args.id)] }); },
  fail: (it, e) => { set({ error: `送れなかった変更があります(${e.message})。読み込み直します` }); load(); },
});
