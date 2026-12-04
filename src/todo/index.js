// ToDo タブ: きょう(まとめ)と、リスト(To Do・就活・掃除・買い物・作る/直す)。リストの並びは全端末共通で変えられる
import React, { useEffect, useState } from 'react';
import {
  html, today, daysBetween, dateShort, dateJa, lsGet, lsSet, Sheet, useToast, dueClass, dueLabel, DUE_GROUPS, DUE_COLOR, copyText, Fold, LinkList,
} from '../core.js';
import { usePrefs, setPref } from '../prefs.js';
import { Icon } from '../icons.js';
import * as store from './store.js';
import * as entame from '../entame/store.js';
import * as health from '../health/store.js';
import { urgent } from '../entame/logic.js';
import { Jobs } from './jobs.js';

export const todoExport = store.exportData;

// リストごとの色は固定(色だけで見分けられるように)
export const LIST_COLOR = {
  'To Doリスト': 'var(--l-todo)', 就活: 'var(--l-job)', 掃除: 'var(--l-clean)', '作りたい・直したい': 'var(--l-make)',
  欲しいもの: 'var(--l-want)', 食材: 'var(--l-food)', 日用品: 'var(--l-goods)',
};
const SHORT = { 'To Doリスト': 'To Do', '作りたい・直したい': '作る・直す' };
// 下のリスト。「買い物」は 食材・日用品・欲しいもの をまとめたもの(データ上のリスト名はそのまま)
const LISTS = { 'To Doリスト': ['To Do'], 就活: ['就活'], 掃除: ['掃除'], 買い物: ['買い物', 'var(--l-food)'], '作りたい・直したい': ['作る・直す'] };
const DEFAULT_ORDER = ['To Doリスト', '就活', '掃除', '買い物', '作りたい・直したい'];
export const SHOP = ['食材', '日用品', '欲しいもの'];
const orderOf = (p) => { const o = (p.todo_order || []).filter((k) => LISTS[k]); return [...o, ...DEFAULT_ORDER.filter((k) => !o.includes(k))]; };
// 通知するリスト(全端末共通)。未設定は掃除だけ通知しない
export const NOTIFY_LISTS = [['To Doリスト', 'To Do'], ['就活', '就活'], ['掃除', '掃除'], ['作りたい・直したい', '作る・直す'], ['食材', '食材'], ['日用品', '日用品'], ['欲しいもの', '欲しいもの']];
export const notifyOn = (p, l) => { const n = p.notify_lists || {}; return l in n ? n[l] !== false : l !== '掃除'; };
const REPEATS = [['', 'くり返さない'], ['1:week', '毎週'], ['2:week', '2週間ごと'], ['1:month', '毎月'], ['2:month', '2か月ごと'], ['3:month', '3か月ごと'], ['6:month', '半年ごと']];
const repeatKey = (x) => (x.repeat_every ? `${x.repeat_every}:${x.repeat_unit}` : '');
const repeatLabel = (x) => (REPEATS.find(([k]) => k === repeatKey(x))?.[1] || `${x.repeat_every}${{ day: '日', week: '週間', month: 'か月' }[x.repeat_unit]}ごと`);
const repeatFields = (k) => { const [e, u] = k.split(':'); return { repeat_every: e || '', repeat_unit: u || '' }; };
const WHO = ['本人', 'Muse', 'Claude'];
const WHO_JA = { 本人: '自分', Muse: 'Muse', Claude: 'Claude' };
const STATUSES = ['未着手', '依頼中', '確認待ち', '完了'];
const isOpen = (x) => x.status !== '完了' && x.status !== '取り消し';
const copyBody = (x) => (x.notes ? `${x.title}\n\n${x.notes}` : x.title);

const useStores = () => {
  const [s, setS] = useState(store.getState);
  const [e, setE] = useState(entame.getState);
  const [h, setH] = useState(health.getState);
  useEffect(() => {
    const a = store.subscribe(setS), b = entame.subscribe(setE), c = health.subscribe(setH);
    store.load(false); health.load(false);
    const f = () => { if (document.visibilityState === 'visible') store.load(); };
    document.addEventListener('visibilitychange', f);
    return () => { a(); b(); c(); document.removeEventListener('visibilitychange', f); };
  }, []);
  return [s, e, h];
};

function DueTag({ due, t, prefix = '' }) {
  if (!due) return null;
  return html`<span class=${'tag c due ' + dueClass(due, t)}>${prefix}${dueLabel(due, t)}</span>`;
}

function Row({ x, t, onOpen, onToggle, busy, showList, toast }) {
  const done = x.status === '完了';
  const lc = LIST_COLOR[x.list];
  const copy = async () => { toast({ text: (await copyText(copyBody(x))) ? 'コピーしました。Claude に貼れます' : 'コピーできませんでした' }); };
  return html`<div class=${'todo' + (done ? ' done' : '')} style=${{ '--lc': lc }}>
    <button class="check" disabled=${busy} onClick=${() => onToggle(x)} aria-label=${done ? `「${x.title}」を未完了に戻す` : `「${x.title}」を完了にする`}><i>✓</i></button>
    <button class="todo-body" onClick=${() => onOpen(x.id)}>
      <span class="ttl">${x.title}</span>
      <span class="tags">
        ${showList && html`<span class="tag c" style=${{ '--c': lc }}>${SHORT[x.list] || x.list}</span>`}
        ${x.list === '掃除' && !done ? html`<${DueTag} due=${x.due} t=${t} prefix="次回 " />` : !done && html`<${DueTag} due=${x.due} t=${t} />`}
        ${x.repeat_every && html`<span class="tag">${repeatLabel(x)}</span>`}
        ${!['掃除', '食材', '日用品', '欲しいもの'].includes(x.list) && x.assignee !== '本人' && html`<span class="tag">${WHO_JA[x.assignee]}</span>`}
        ${!done && x.status !== '未着手' && html`<span class="tag tc">${x.status}</span>`}
        ${done && x.completed_jst && html`<span class="fine">${x.completed_jst.slice(5, 10).replace('-', '/')} ${WHO_JA[x.completed_by] || ''}が完了</span>`}
      </span>
    </button>
    ${x.list === '作りたい・直したい' && html`<div class="side"><button class="copybtn" onClick=${copy} aria-label=${`「${x.title}」をコピー`}><${Icon} name="copy" size=${20} />コピー</button></div>`}
  </div>`;
}

function Edit({ x, onClose, toast }) {
  const [v, setV] = useState({ title: x.title, notes: x.notes || '', due: x.due || '', assignee: x.assignee, status: x.status, repeat: repeatKey(x) });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const up = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const send = async (fields, text) => {
    setBusy(true); setMsg('');
    try { await store.change(x.id, fields); if (text) toast({ text }); onClose(); } catch (e) { setMsg(e.message); setBusy(false); }
  };
  const save = (e) => {
    e.preventDefault();
    const diff = {};
    if (v.title.trim() && v.title.trim() !== x.title) diff.title = v.title.trim();
    if (v.notes !== (x.notes || '')) diff.notes = v.notes;
    if (v.due !== (x.due || '')) diff.due = v.due;
    if (v.assignee !== x.assignee) diff.assignee = v.assignee;
    if (v.status !== x.status) diff.status = v.status;
    if (v.repeat !== repeatKey(x)) Object.assign(diff, repeatFields(v.repeat));
    if (!Object.keys(diff).length) { onClose(); return; }
    send(diff, '保存しました');
  };
  const copy = async () => toast({ text: (await copyText(copyBody({ title: v.title, notes: v.notes }))) ? 'コピーしました' : 'コピーできませんでした' });
  return html`<${Sheet} title=${x.list} onClose=${onClose}>
    <form class="form" onSubmit=${save}>
      <label>題<textarea rows="2" value=${v.title} onChange=${up('title')}></textarea></label>
      <button type="button" class="btn small soft" onClick=${copy}><${Icon} name="copy" size=${16} />題とメモをコピー</button>
      ${!['食材', '日用品'].includes(x.list) && html`<div class="two">
        <label>担当<select value=${v.assignee} onChange=${up('assignee')}>${WHO.map((w) => html`<option key=${w} value=${w}>${WHO_JA[w]}</option>`)}</select></label>
        <label>状態<select value=${v.status} onChange=${up('status')}>${STATUSES.map((s) => html`<option key=${s}>${s}</option>`)}</select></label>
      </div>`}
      <label>${x.list === '掃除' ? '次回' : '期限'}<input type="date" value=${v.due} onChange=${up('due')} /></label>
      ${x.list === '掃除' && html`<label>くり返し(完了すると次の回ができる)<select value=${v.repeat} onChange=${up('repeat')}>${!REPEATS.some(([k]) => k === v.repeat) && html`<option value=${v.repeat}>${repeatLabel(x)}</option>`}${REPEATS.map(([k, l]) => html`<option key=${k} value=${k}>${l}</option>`)}</select></label>`}
      <label>メモ<textarea rows="7" value=${v.notes} onChange=${up('notes')}></textarea></label>
      <${LinkList} text=${v.notes} toast=${toast} />
      <p class="fine">登録: ${WHO_JA[x.created_by] || '不明'}${x.completed_jst ? ` ／ 完了: ${x.completed_jst}` : ''}</p>
      ${msg && html`<p class="warn">${msg}</p>`}
      <button class="btn primary" disabled=${busy}>保存</button>
      <button type="button" class="btn danger" disabled=${busy} onClick=${() => { if (window.confirm('このタスクを一覧から取り消しますか?')) send({ status: '取り消し' }, '取り消しました'); }}>取り消す(やらないことにする)</button>
    </form>
  <//>`;
}

// 期限で分けて、色つきの見出しで並べる
function Grouped({ items, t, rowProps, emptyText }) {
  const by = new Map(DUE_GROUPS.map(([k]) => [k, []]));
  items.forEach((x) => by.get(dueClass(x.due, t)).push(x));
  const groups = DUE_GROUPS.filter(([k]) => by.get(k).length);
  if (!groups.length) return html`<p class="empty">${emptyText}</p>`;
  return groups.map(([k, l]) => html`<${React.Fragment} key=${k}>
    <h3 class="grp" style=${{ '--gc': DUE_COLOR[k] }}>${l}<small>${by.get(k).length}</small></h3>
    <div class="list">${by.get(k).map((x) => html`<${Row} key=${x.id} x=${x} t=${t} ...${rowProps} />`)}</div><//>`);
}

function Adder({ list, t, who, toast, lists }) {
  const [text, setText] = useState('');
  const [due, setDue] = useState('');
  const [rep, setRep] = useState('1:week');
  const [target, setTarget] = useState(lists ? lists[0] : list);
  const [adding, setAdding] = useState(false);
  useEffect(() => { if (lists && !lists.includes(target)) setTarget(lists[0]); }, [lists?.join()]);
  const L = lists ? target : list;
  const submit = async (e) => {
    e.preventDefault();
    const title = text.trim();
    if (!title || adding) return;
    setAdding(true);
    try {
      const f = { list_name: L, title, ...(due ? { due } : L === '掃除' ? { due: t } : {}), ...(who ? { assignee: who } : {}), ...(L === '掃除' && rep ? repeatFields(rep) : {}) };
      let d = await store.add(f);
      if (d.similar) {
        if (!window.confirm(`似たものがあります：「${d.task.title}」\n別のものとして足しますか?`)) { setAdding(false); return; }
        d = await store.add({ ...f, force: 'true' });
      }
      toast({ text: d.dup ? `もう入っています：${d.task.title}（${d.task.list}）` : `足しました（${SHORT[L] || L}）` });
      setText(''); setDue('');
    } catch (err) { toast({ text: err.message }); }
    setAdding(false);
  };
  return html`<form class="adder" onSubmit=${submit}>
    <input type="text" value=${text} onChange=${(e) => setText(e.target.value)} placeholder=${lists ? '買うものを足す' : '足す'} aria-label="新しい項目" enterkeyhint="done" />
    <button class="btn primary" disabled=${adding || !text.trim()}>追加</button>
    ${lists && lists.length > 1 && html`<div class="adder-opt chips">${lists.map((l) => html`<button type="button" key=${l} class=${'chip' + (target === l ? ' on' : '')} onClick=${() => setTarget(l)}>${l}</button>`)}</div>`}
    ${text.trim() !== '' && !lists && html`<label class="adder-opt">${L === '掃除' ? '次回' : '期限'}<input type="date" value=${due} onChange=${(e) => setDue(e.target.value)} /></label>`}
    ${text.trim() !== '' && L === '掃除' && html`<label class="adder-opt">くり返し<select value=${rep} onChange=${(e) => setRep(e.target.value)}>${REPEATS.map(([k, l]) => html`<option key=${k} value=${k}>${l}</option>`)}</select></label>`}
  </form>`;
}

function Done({ items, rowProps, label = '完了' }) {
  const [limit, setLimit] = useState(20);
  if (!items.length) return null;
  return html`<details class="hidden-list"><summary>${label}（${items.length}）</summary>
    <div class="list">${items.slice(0, limit).map((x) => html`<${Row} key=${x.id} x=${x} ...${rowProps} />`)}</div>
    ${items.length > limit && html`<button class="btn wide" onClick=${() => setLimit(limit + 30)}>もっと見る</button>`}</details>`;
}

/* ---- きょう: 1画面で見渡す ---- */
function Today({ s, e, h, t, rowProps, go }) {
  const open = s.tasks.filter(isOpen);
  const soon = open.filter((x) => x.list !== '掃除' && x.due && daysBetween(t, x.due) <= 6);
  const jobs = s.jobs.filter((j) => j.due && j.due >= t && daysBetween(t, j.due) <= 6);
  const late = open.filter((x) => x.due && x.due < t);
  const todayN = open.filter((x) => x.due === t).length + s.jobs.filter((j) => j.due === t).length;
  const clean = open.filter((x) => x.list === '掃除').sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999'))).slice(0, 5);
  const urg = urgent(e.works, e.plans, t).slice(0, 3);
  const wk = health.thisWeek(h.days, t);
  const shop = open.filter((x) => x.list === '食材' || x.list === '日用品').length;
  return html`<div>
    <p class="hello">${dateJa(t)}</p>
    <div class="stat-row">
      <button class="stat" style=${{ '--c': 'var(--d-late)' }} onClick=${() => go('due:late')} aria-label=${`期限切れ ${late.length}件を見る`}><b class="num">${late.length}</b><span>期限切れ ›</span></button>
      <button class="stat" style=${{ '--c': 'var(--d-today)' }} onClick=${() => go('due:today')} aria-label=${`今日まで ${todayN}件を見る`}><b class="num">${todayN}</b><span>今日まで ›</span></button>
      <button class="stat" style=${{ '--c': 'var(--l-food)' }} onClick=${() => go('買い物')}><b class="num">${shop}</b><span>買うもの ›</span></button>
    </div>
    <${Fold} id="today-soon" title="期限が近いもの（1週間）" count=${soon.length + jobs.length}>
    ${soon.length + jobs.length === 0 && html`<p class="empty">1週間以内の期限はありません。</p>`}
    ${(soon.length > 0) && html`<${Grouped} items=${soon} t=${t} rowProps=${{ ...rowProps, showList: true }} emptyText="" />`}
    ${jobs.length > 0 && html`<h3 class="grp" style=${{ '--gc': 'var(--l-job)' }}>就活の締切</h3><div class="list">${jobs.map((j) => html`<button class="todo" key=${j.id} style=${{ '--lc': 'var(--l-job)', width: '100%' }} onClick=${() => go('就活')}>
      <span class="check"><i></i></span><span class="todo-body"><span class="ttl">${j.title}</span><span class="tags"><${DueTag} due=${j.due} t=${t} />${j.time && html`<span class="tag">${j.time}まで</span>`}</span></span></button>`)}</div>`}
    <//>

    <${Fold} id="today-clean" open=${false} tc="var(--l-clean)" title="掃除の次回" count=${clean.length} right=${html`<button class="more-link" onClick=${() => go('掃除')}>ぜんぶ ›</button>`}>
      ${clean.map((x) => html`<button class="mini" key=${x.id} onClick=${() => go('掃除')}>
        <span class="grow"><span class="ttl">${x.title}</span><span class="fine">${x.repeat_every ? repeatLabel(x) : ''}</span></span>
        <span class="when" style=${{ '--c': DUE_COLOR[dueClass(x.due, t)] }}>${x.due ? dueLabel(x.due, t) : '—'}</span></button>`)}
      ${!clean.length && html`<p class="muted">掃除の予定はありません。</p>`}<//>

    <${Fold} id="today-entame" tc="var(--c-entame)" title="配信終了が近い" right=${html`<a class="more-link" href="#/entame">エンタメ ›</a>`}>
      ${urg.map((u) => html`<a class="mini" key=${u.w.id} href="#/entame"><span class="grow"><span class="ttl">${u.w.title}</span><span class="fine">${u.why}</span></span>
        <span class="when" style=${{ '--c': DUE_COLOR[dueClass(u.until, t)] }}>${dateShort(u.until)}まで</span></a>`)}
      ${!urg.length && html`<p class="muted">${e.works.length ? '期限つきで見られる作品はありません。' : '読み込み中…'}</p>`}<//>

    <${Fold} id="today-health" tc="var(--c-health)" title="今週の健康（平均）" right=${html`<a class="more-link" href="#/health">健康 ›</a>`}>
      <a class="stat-row" href="#/health" style=${{ margin: 0 }}>
        <div><b class="num">${wk.steps == null ? '—' : Math.round(wk.steps).toLocaleString()}</b><span class="fine">歩</span></div>
        <div><b class="num">${health.fmtSleep(wk.sleep == null ? null : Math.round(wk.sleep))}</b><span class="fine">睡眠</span></div>
        <div><b class="num">${wk.weight == null ? '—' : wk.weight.toFixed(1)}</b><span class="fine">kg・筋トレ${wk.workouts}回</span></div>
      </a><//>
  </div>`;
}

/* ---- 「期限切れ」「今日まで」を押したときの一覧(リストごと) ---- */
function DueList({ s, t, which, rowProps, go }) {
  const hit = (d) => d && (which === 'late' ? d < t : d === t);
  const open = s.tasks.filter((x) => isOpen(x) && hit(x.due));
  const jobs = which === 'today' ? s.jobs.filter((j) => j.due === t) : [];
  const lists = [...new Set(open.map((x) => x.list))];
  return html`<div>
    <button class="back" onClick=${() => go('today')}>‹ きょうに戻る</button>
    <h2 class="sec-title" style=${{ '--tc': which === 'late' ? 'var(--d-late)' : 'var(--d-today)' }}><span class="dot"></span>${which === 'late' ? '期限切れ' : '今日まで'}<small class="fine">${open.length + jobs.length}件</small></h2>
    ${jobs.length > 0 && html`<h3 class="grp" style=${{ '--gc': 'var(--l-job)' }}>就活<button class="more-link" onClick=${() => go('就活')}>就活のリスト ›</button></h3>
      <div class="list">${jobs.map((j) => html`<button class="todo" key=${j.id} style=${{ '--lc': 'var(--l-job)', width: '100%' }} onClick=${() => go('就活')}>
        <span class="check"><i></i></span><span class="todo-body"><span class="ttl">${j.title}</span><span class="tags"><${DueTag} due=${j.due} t=${t} />${j.time && html`<span class="tag">${j.time}まで</span>`}</span></span></button>`)}</div>`}
    ${lists.map((l) => html`<${React.Fragment} key=${l}>
      <h3 class="grp" style=${{ '--gc': LIST_COLOR[l] }}>${SHORT[l] || l}<button class="more-link" onClick=${() => go(SHOP.includes(l) ? '買い物' : l)}>リストへ ›</button></h3>
      <div class="list">${open.filter((x) => x.list === l).map((x) => html`<${Row} key=${x.id} x=${x} ...${rowProps} />`)}</div><//>`)}
    ${!open.length && !jobs.length && html`<p class="empty">${which === 'late' ? '期限切れはありません。' : '今日までのものはありません。'}</p>`}
  </div>`;
}

/* ---- リストの並びと通知(全端末共通) ---- */
function ListSettings({ prefs, onClose, toast }) {
  const order = orderOf(prefs);
  const move = async (i, d) => {
    const o = [...order];
    [o[i], o[i + d]] = [o[i + d], o[i]];
    try { await setPref('todo_order', o); } catch (e) { toast({ text: e.message }); }
  };
  const flip = async (l) => {
    try { await setPref('notify_lists', { ...(prefs.notify_lists || {}), [l]: !notifyOn(prefs, l) }); } catch (e) { toast({ text: e.message }); }
  };
  return html`<${Sheet} title="リストの並びと通知" onClose=${onClose}>
    <h3>並び（「きょう」の次から。全部の端末で同じ並びになります）</h3>
    <div class="list">${order.map((k, i) => html`<div class="orderrow" key=${k} style=${{ '--lc': LISTS[k][1] || LIST_COLOR[k] }}>
      <span class="grow"><i class="sw"></i>${LISTS[k][0]}</span>
      <button class="btn small" disabled=${i === 0} onClick=${() => move(i, -1)} aria-label=${`${LISTS[k][0]}を上へ`}>↑</button>
      <button class="btn small" disabled=${i === order.length - 1} onClick=${() => move(i, 1)} aria-label=${`${LISTS[k][0]}を下へ`}>↓</button></div>`)}</div>
    <h3>朝の通知に入れるリスト</h3>
    <p class="fine">締切を動かせないもの(就活など)だけ通知して、後ろ倒しできるもの(掃除など)は外せます。通知そのもののオン・オフは設定タブで。</p>
    <div class="chips wrap">${NOTIFY_LISTS.map(([l, n]) => html`<button key=${l} class=${'chip' + (notifyOn(prefs, l) ? ' on' : '')} aria-pressed=${notifyOn(prefs, l)} onClick=${() => flip(l)}>${n}</button>`)}</div>
  <//>`;
}

/* ---- 買い物(食材・日用品)。店で片手で使えるように大きく ---- */
function Shopping({ s, t, rowProps, toast }) {
  const [which, setWhich] = useState(lsGet('hub:todo:shop') || '');
  useEffect(() => lsSet('hub:todo:shop', which || null), [which]);
  const lists = which && SHOP.includes(which) ? [which] : SHOP;
  const mine = (x) => lists.includes(x.list) && x.status !== '取り消し';
  const open = s.tasks.filter((x) => mine(x) && x.status !== '完了').sort((a, b) => a.list.localeCompare(b.list) || a.title.localeCompare(b.title, 'ja'));
  const done = s.tasks.filter((x) => mine(x) && x.status === '完了').sort((a, b) => String(b.completed_jst || '').localeCompare(String(a.completed_jst || '')));
  return html`<div>
    <div class="seg" role="group" aria-label="買い物の種類">${[['', 'すべて'], ...SHOP.map((l) => [l, l])].map(([k, l]) => { const n = s.tasks.filter((x) => isOpen(x) && (k ? x.list === k : SHOP.includes(x.list))).length; return html`<button key=${k} class=${which === k ? 'on' : ''} aria-pressed=${which === k} onClick=${() => setWhich(k)}>${l}${n > 0 && html`<small class="num"> ${n}</small>`}</button>`; })}</div>
    <${Adder} list=${lists[0]} lists=${lists} t=${t} toast=${toast} />
    <p class="fine">丸を押すと「買った」になります。題を押すとメモや期限を直せます。</p>
    <div class="list">${open.map((x) => html`<${Row} key=${x.id} x=${x} t=${t} ...${rowProps} showList=${!which} />`)}</div>
    ${!open.length && html`<p class="empty">${s.loading && !s.tasks.length ? '読み込み中…' : '買うものはありません。'}</p>`}
    <${Done} items=${done} rowProps=${{ ...rowProps, t }} label="買った" />
  </div>`;
}

export function TodoTab() {
  const [s, e, h] = useStores();
  const t = today();
  const prefs = usePrefs();
  const [setOpen, setSetOpen] = useState(false);
  const [view, setView0] = useState(() => { const v = lsGet('hub:todo:view') || 'today'; return v === '欲しいもの' || v.startsWith('due:') ? (v === '欲しいもの' ? '買い物' : 'today') : v; });
  const setView = (v) => { if (v === '欲しいもの') { lsSet('hub:todo:shop', '欲しいもの'); v = '買い物'; } setView0(v); };
  const views = [['today', 'きょう', 'var(--c-todo)'], ...orderOf(prefs).map((k) => [k, ...LISTS[k]])];
  const [who, setWho] = useState('');
  const [openId, setOpenId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [toast, toastView] = useToast();
  useEffect(() => { lsSet('hub:todo:view', view.startsWith('due:') ? 'today' : view); window.scrollTo(0, 0); }, [view]);

  const toggle = async (x) => {
    setBusyId(x.id);
    const before = x.status;
    const next = before === '完了' ? '未着手' : '完了';
    try {
      await store.change(x.id, { status: next });
      const shop = SHOP.includes(x.list);
      toast({ text: next === '完了' ? `${shop ? '買った' : '完了'}：${x.title}${x.repeat_every ? '（次の回ができました）' : ''}` : '未完了に戻しました',
        undo: () => store.change(x.id, { status: before }).catch((err) => toast({ text: err.message })) });
    } catch (err) { toast({ text: err.message }); }
    setBusyId(null);
  };
  const rowProps = { t, onOpen: setOpenId, onToggle: toggle, busy: false, toast };
  const open = s.tasks.filter(isOpen);
  const count = (id) => {
    if (id === 'today') return open.filter((x) => x.due && x.due <= t).length;
    if (id === '就活') return s.jobs.filter((j) => !j.due || j.due >= t).length;
    if (id === '買い物') return open.filter((x) => SHOP.includes(x.list)).length;
    if (id === '掃除') return open.filter((x) => x.list === '掃除' && x.due && x.due <= t).length;
    return open.filter((x) => x.list === id).length;
  };
  const hot = (id) => (id === '就活' ? s.jobs.some((j) => j.due === t) : id === 'today' || id === '買い物' ? false : open.some((x) => (id === '掃除' ? x.list === '掃除' : x.list === id) && x.due && x.due <= t));
  const editing = openId && s.tasks.find((x) => x.id === openId);
  const isList = !['today', '買い物', '就活'].includes(view) && !view.startsWith('due:');
  const filterWho = view === '掃除' ? '' : who;
  const mine = (x) => x.list === view && (!filterWho || x.assignee === filterWho) && x.status !== '取り消し';
  const items = s.tasks.filter((x) => mine(x) && x.status !== '完了').sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')) || a.title.localeCompare(b.title, 'ja'));
  const done = s.tasks.filter((x) => mine(x) && x.status === '完了').sort((a, b) => String(b.completed_jst || '').localeCompare(String(a.completed_jst || '')));

  return html`<div class="page">
    <header class="top"><h1>ToDo</h1>
      <button class=${'iconbtn' + (s.loading ? ' spin' : '')} onClick=${() => { store.load(); entame.load(); health.load(); }} aria-label="読み込み直す"><${Icon} name="reload" size=${19} /></button></header>
    ${s.error && html`<p class="notice">${s.error}${s.syncedAt ? `（${dateShort(s.syncedAt.slice(0, 10))}の控えを表示中）` : ''}${s.error === '合言葉がちがいます' ? html` <a class="link" href="#/settings">設定で入れ直す</a>` : ''}</p>`}
    <div class="subtabs" role="tablist">${views.map(([id, l, c]) => html`<button key=${id} role="tab" aria-selected=${view === id || (id === 'today' && view.startsWith('due:'))} class=${view === id || (id === 'today' && view.startsWith('due:')) ? 'on' : ''}
      style=${{ '--sc': c || LIST_COLOR[id] }} onClick=${() => setView(id)}>${l}${count(id) > 0 && html`<span class=${'n num' + (hot(id) && view !== id ? ' hot' : '')}>${count(id)}</span>`}</button>`)}
      <button class="sort" onClick=${() => setSetOpen(true)} aria-label="リストの並びと通知を変える">並べ替え</button></div>

    ${view === 'today' && html`<${Today} s=${s} e=${e} h=${h} t=${t} rowProps=${rowProps} go=${setView} />`}
    ${view.startsWith('due:') && html`<${DueList} s=${s} t=${t} which=${view.slice(4)} rowProps=${{ ...rowProps, showList: false }} go=${setView} />`}
    ${view === '買い物' && html`<${Shopping} s=${s} t=${t} rowProps=${rowProps} toast=${toast} />`}
    ${view === '就活' && html`<${Jobs} jobs=${s.jobs} t=${t} loading=${s.loading} toast=${toast} />`}
    ${isList && html`
      ${view !== '掃除' && html`<div class="chips" role="group" aria-label="担当">
        <button class=${'chip' + (!who ? ' on' : '')} onClick=${() => setWho('')}>全員</button>
        ${WHO.map((w) => html`<button key=${w} class=${'chip' + (who === w ? ' on' : '')} onClick=${() => setWho(who === w ? '' : w)}>${WHO_JA[w]}</button>`)}
      </div>`}
      <${Adder} list=${view} t=${t} who=${filterWho} toast=${toast} />
      ${view === '作りたい・直したい' && html`<p class="fine">右の「コピー」で題とメモがコピーされます。Claude にそのまま貼れます。</p>`}
      <${Grouped} items=${items} t=${t} rowProps=${rowProps} emptyText=${s.loading && !s.tasks.length ? '読み込み中…' : '残っているものはありません。'} />
      <${Done} items=${done} rowProps=${rowProps} />`}
    ${editing && html`<${Edit} key=${editing.id} x=${editing} onClose=${() => setOpenId(null)} toast=${toast} />`}
    ${setOpen && html`<${ListSettings} prefs=${prefs} onClose=${() => setSetOpen(false)} toast=${toast} />`}
    ${toastView}
  </div>`;
}
