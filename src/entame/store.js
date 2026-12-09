// エンタメの読み書き。正本は Supabase。端末には表示用の控えだけ持つ(通信できないときも一覧と書き出しができる)
import { rpc, lsGet, lsSet, lsJson, uuid } from '../core.js';

const CACHE = 'hub:entame';
let state = { works: [], log: [], history: [], plans: [], syncedAt: null, loading: false, error: '', ...lsJson(CACHE, {}) };
const subs = new Set();
const set = (patch) => {
  state = { ...state, ...patch };
  if ('works' in patch || 'plans' in patch) {
    const { works, log, history, plans, syncedAt } = state;
    lsSet(CACHE, JSON.stringify({ works, log, history, plans, syncedAt }));
  }
  subs.forEach((f) => f(state));
};
export const getState = () => state;
export const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
export const exportData = () => { const { works, log, history, plans, syncedAt } = state; return { works, log, history, plans, syncedAt }; };

let writes = 0;
let lastLoad = 0;
export async function load(force = true) {
  if (state.loading || (!force && Date.now() - lastLoad < 30000)) return;
  set({ loading: true });
  const at = writes;
  try {
    const d = await rpc('entame_api', 'load');
    lastLoad = Date.now();
    // 読み込み中に書き込みがあったら、古い中身で上書きしない
    if (at !== writes) { set({ loading: false }); load(); return; }
    // サーバーが空なのに端末に控えがあるときは消さない
    if (!d.works.length && state.works.length) set({ loading: false, error: 'サーバーの一覧が空でした。端末の控えを表示しています。' });
    else set({ works: d.works, log: d.log, history: d.history, plans: d.plans || [], syncedAt: d.now, loading: false, error: '' });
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
    log: [...(d.log || []), ...state.log.filter((l) => l.work_id !== w.id)],
    history: [...(d.history || []), ...state.history.filter((h) => h.work_id !== w.id)],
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
export const rate = (workId, rating, comment) => act('rate', { work_id: workId, rating: rating || '', ...(comment !== undefined ? { comment } : {}) });
export const setWeek = (workId, weekOf) => act('week', { work_id: workId, week_of: weekOf || '' });
// 視聴中の「どこまで見たか」(例: S2 5話)
export const setProgress = (workId, note) => act('progress', { work_id: workId, progress_note: note || '' });
// 「見た」の記録の日付を直す(昨日見た、など)
export const setLogDate = (workId, logId, day) => act('log_date', { work_id: workId, id: logId, watched_on: day });
export const setPoster =(workId, url) => act('poster', { work_id: workId, poster_url: url || '' });
export async function setPlan(service, until, note) {
  const d = await rpc('entame_api', 'plan', { service, until: until || '', note: note || '' });
  writes += 1;
  set({ plans: d.plans });
}
export const hasCache = () => !!lsGet(CACHE);

/* ---- Wikipedia で作品を探す(リストにない作品の候補とポスター) ---- */
const WP = (host, params) => fetch(`https://${host}/w/api.php?${new URLSearchParams({ ...params, format: 'json', formatversion: 2, origin: '*' })}`)
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error('探せませんでした'))));

export async function searchOutside(q) {
  const d = await WP('ja.wikipedia.org', { action: 'query', generator: 'search', gsrsearch: q, gsrlimit: 8, prop: 'pageimages|description|langlinks', pilicense: 'any', pithumbsize: 300, lllang: 'en', redirects: 1 });
  const pages = (d.query?.pages || []).sort((a, b) => a.index - b.index);
  return pages.filter((p) => !/一覧|曖昧さ回避|^\d+年/.test(p.title)).map((p) => ({
    title: p.title.replace(/\s*\((映画|テレビドラマ|アニメ|漫画|[^)]*作品)\)$/, ''),
    page: p.title,
    desc: p.description || '',
    thumb: p.thumbnail?.source || '',
    en: p.langlinks?.[0]?.title || '',
  }));
}
// 英語版の記事の代表画像(ポスターが多い)を先に、なければ日本語版
export async function posterFor(c) {
  if (c.en) {
    try {
      const d = await WP('en.wikipedia.org', { action: 'query', titles: c.en, prop: 'pageimages', pilicense: 'any', pithumbsize: 400, redirects: 1 });
      const u = d.query?.pages?.[0]?.thumbnail?.source;
      if (u) return u;
    } catch { /* 日本語版へ */ }
  }
  return c.thumb || '';
}
export async function findPoster(title) {
  const list = await searchOutside(title);
  return list.length ? posterFor(list[0]) : '';
}
