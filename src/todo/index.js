// ToDo タブ(To Doリスト・作りたい/直したい・欲しいもの)
import React, { useEffect, useState } from 'react';
import { html, today, daysBetween, dateShort, lsGet, lsSet, Sheet } from '../core.js';
import { Icon } from '../icons.js';
import * as store from './store.js';
import { Jobs } from './jobs.js';

export const todoExport = store.exportData;

const LISTS = [['To Doリスト', 'To Do'], ['就活', '就活'], ['掃除', '掃除'], ['作りたい・直したい', '作る・直す'], ['欲しいもの', '欲しいもの']];
const REPEATS = [['', 'くり返さない'], ['1:week', '毎週'], ['2:week', '2週間ごと'], ['1:month', '毎月'], ['2:month', '2か月ごと'], ['3:month', '3か月ごと'], ['6:month', '半年ごと']];
const repeatKey = (x) => (x.repeat_every ? `${x.repeat_every}:${x.repeat_unit}` : '');
const repeatLabel = (x) => (REPEATS.find(([k]) => k === repeatKey(x))?.[1] || `${x.repeat_every}${{ day: '日', week: '週間', month: 'か月' }[x.repeat_unit]}ごと`);
const repeatFields = (k) => { const [e, u] = k.split(':'); return { repeat_every: e || '', repeat_unit: u || '' }; };
const WHO = ['本人', 'Muse', 'Claude'];
const WHO_JA = { 本人: '自分', Muse: 'Muse', Claude: 'Claude' };
const STATUSES = ['未着手', '依頼中', '確認待ち', '完了'];

const useStore = () => {
  const [s, setS] = useState(store.getState);
  useEffect(() => store.subscribe(setS), []);
  useEffect(() => {
    setS(store.getState());
    store.load();
    const f = () => { if (document.visibilityState === 'visible') store.load(); };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);
  return s;
};

function Due({ due, done, t }) {
  if (!due) return null;
  const n = daysBetween(t, due);
  const late = !done && n < 0;
  const label = done ? dateShort(due) : n === 0 ? '今日' : n === 1 ? '明日' : late ? `${dateShort(due)} 期限切れ` : dateShort(due);
  return html`<span class=${'tag' + (!done && n <= 0 ? ' due-now' : '')}>${label}</span>`;
}

function Row({ x, t, onOpen, onToggle, busy }) {
  const done = x.status === '完了';
  return html`<div class=${'todo' + (done ? ' done' : '')}>
    <button class="check" disabled=${busy} onClick=${() => onToggle(x)} aria-label=${done ? `「${x.title}」を未完了に戻す` : `「${x.title}」を完了にする`}><i>${done ? '✓' : ''}</i></button>
    <button class="todo-body" onClick=${() => onOpen(x.id)}>
      <span class="ttl">${x.title}</span>
      <span class="tags">
        ${x.list !== '掃除' && html`<span class=${'tag who ' + x.assignee}>${WHO_JA[x.assignee]}</span>`}
        ${x.repeat_every && html`<span class="tag">${repeatLabel(x)}</span>`}
        ${!done && x.status !== '未着手' && html`<span class="tag why">${x.status}</span>`}
        <${Due} due=${x.due} done=${done} t=${t} />
        ${done && x.completed_by && html`<span class="fine">${WHO_JA[x.completed_by] || '不明'}が完了</span>`}
      </span>
    </button>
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
  return html`<${Sheet} title=${x.list} onClose=${onClose}>
    <form class="form" onSubmit=${save}>
      <label>題<textarea rows="2" value=${v.title} onChange=${up('title')}></textarea></label>
      <div class="two">
        <label>担当<select value=${v.assignee} onChange=${up('assignee')}>${WHO.map((w) => html`<option key=${w} value=${w}>${WHO_JA[w]}</option>`)}</select></label>
        <label>状態<select value=${v.status} onChange=${up('status')}>${STATUSES.map((s) => html`<option key=${s}>${s}</option>`)}</select></label>
      </div>
      <label>期限<input type="date" value=${v.due} onChange=${up('due')} /></label>
      ${x.list === '掃除' && html`<label>くり返し(完了すると次の回ができる)<select value=${v.repeat} onChange=${up('repeat')}>${!REPEATS.some(([k]) => k === v.repeat) && html`<option value=${v.repeat}>${repeatLabel(x)}</option>`}${REPEATS.map(([k, l]) => html`<option key=${k} value=${k}>${l}</option>`)}</select></label>`}
      <label>メモ<textarea rows="8" value=${v.notes} onChange=${up('notes')}></textarea></label>
      <p class="fine">登録: ${WHO_JA[x.created_by] || '不明'}${x.completed_jst ? ` ／ 完了: ${x.completed_jst}` : ''}</p>
      ${msg && html`<p class="warn">${msg}</p>`}
      <button class="btn primary" disabled=${busy}>保存</button>
      <button type="button" class="btn danger" disabled=${busy} onClick=${() => { if (window.confirm('このタスクを一覧から取り消しますか?')) send({ status: '取り消し' }, '取り消しました'); }}>取り消す(やらないことにする)</button>
    </form>
  </${Sheet}>`;
}

export function TodoTab() {
  const s = useStore();
  const t = today();
  const [list, setList] = useState(lsGet('hub:todo:list') || 'To Doリスト');
  const [who, setWho] = useState('');
  const [text, setText] = useState('');
  const [due, setDue] = useState('');
  const [rep, setRep] = useState('1:week');
  const [openId, setOpenId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [adding, setAdding] = useState(false);
  const [msg, setToast] = useState(null);
  const [limit, setLimit] = useState(20);
  useEffect(() => { lsSet('hub:todo:list', list); setLimit(20); }, [list]);
  useEffect(() => {
    if (!msg) return undefined;
    const id = setTimeout(() => setToast(null), msg.undo ? 8000 : 4500);
    return () => clearTimeout(id);
  }, [msg]);

  const filterWho = list === '掃除' ? '' : who;
  const mine = (x) => x.list === list && (!filterWho || x.assignee === filterWho) && x.status !== '取り消し';
  const open = s.tasks.filter((x) => mine(x) && x.status !== '完了')
    .sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')) || a.title.localeCompare(b.title, 'ja'));
  const done = s.tasks.filter((x) => mine(x) && x.status === '完了')
    .sort((a, b) => String(b.completed_jst || '').localeCompare(String(a.completed_jst || '')));
  // 就活と掃除のタブの数字は「今日まで」を先に気づけるように、就活は過ぎていないもの・掃除は今日までのもの
  const count = (id) => (id === '就活' ? s.jobs.filter((j) => !j.due || j.due >= t).length
    : s.tasks.filter((x) => x.list === id && x.status !== '完了' && x.status !== '取り消し' && (id !== '掃除' || !x.due || x.due <= t)).length);
  const editing = openId && s.tasks.find((x) => x.id === openId);

  const toggle = async (x) => {
    setBusyId(x.id);
    const before = x.status;
    const next = before === '完了' ? '未着手' : '完了';
    try {
      await store.change(x.id, { status: next });
      setToast({ text: next === '完了' ? `完了にしました：${x.title}` : '未完了に戻しました',
        undo: () => store.change(x.id, { status: before }).catch((e) => setToast({ text: e.message })) });
    } catch (e) { setToast({ text: e.message }); }
    setBusyId(null);
  };

  const submit = async (e, force) => {
    if (e) e.preventDefault();
    const title = text.trim();
    if (!title || adding) return;
    setAdding(true);
    try {
      const f = { list_name: list, title, ...(due ? { due } : list === '掃除' ? { due: t } : {}), ...(filterWho ? { assignee: filterWho } : {}),
        ...(list === '掃除' && rep ? repeatFields(rep) : {}), ...(force ? { force: 'true' } : {}) };
      let d = await store.add(f);
      if (d.similar) {
        if (!window.confirm(`似たものがあります：「${d.task.title}」\n別のものとして足しますか?`)) { setAdding(false); return; }
        d = await store.add({ ...f, force: 'true' });
      }
      setToast({ text: d.dup ? `もう入っています：${d.task.title}（${d.task.list}）` : '足しました' });
      setText(''); setDue('');
    } catch (err) { setToast({ text: err.message }); }
    setAdding(false);
  };

  return html`<div class="page">
    <header class="top"><span class="bar-l"></span><h1>ToDo</h1>
      <button class=${'reload' + (s.loading ? ' spin' : '')} onClick=${() => store.load()} aria-label="読み込み直す"><${Icon} name="reload" size=${19} /></button></header>
    ${s.error && html`<p class="notice">${s.error}${s.syncedAt ? `（${dateShort(s.syncedAt.slice(0, 10))}の控えを表示中）` : ''}${s.error === '合言葉がちがいます' ? html` <a class="link" href="#/settings">設定で入れ直す</a>` : ''}</p>`}
    <div class="ltabs five" role="tablist">${LISTS.map(([id, l]) => html`<button key=${id} role="tab" aria-selected=${list === id} class=${list === id ? 'on' : ''} onClick=${() => setList(id)}>${l}<small class="num">${count(id)}</small></button>`)}</div>
    ${list === '就活' ? html`<${Jobs} jobs=${s.jobs} t=${t} loading=${s.loading} toast=${setToast} />` : html`
    ${list !== '掃除' && html`<div class="chips" role="group" aria-label="担当">
      <button class=${'chip' + (!who ? ' on' : '')} onClick=${() => setWho('')}>全員</button>
      ${WHO.map((w) => html`<button key=${w} class=${'chip' + (who === w ? ' on' : '')} onClick=${() => setWho(who === w ? '' : w)}>${WHO_JA[w]}</button>`)}
    </div>`}
    <form class="adder" onSubmit=${submit}>
      <input type="text" value=${text} onChange=${(e) => setText(e.target.value)} placeholder="足す" aria-label="新しいタスク" enterkeyhint="done" />
      <button class="btn primary" disabled=${adding || !text.trim()}>追加</button>
      ${text.trim() !== '' && html`<label class="adder-due">期限<input type="date" value=${due} onChange=${(e) => setDue(e.target.value)} /></label>`}
      ${text.trim() !== '' && list === '掃除' && html`<label class="adder-due">くり返し<select value=${rep} onChange=${(e) => setRep(e.target.value)}>${REPEATS.map(([k, l]) => html`<option key=${k} value=${k}>${l}</option>`)}</select></label>`}
    </form>
    ${list === '掃除' && open.some((x) => x.due && x.due <= t) && html`<h2 class="grp">今日まで</h2>`}
    ${open.map((x, i) => html`<${React.Fragment} key=${x.id}>
      ${list === '掃除' && x.due > t && !(open[i - 1]?.due > t) && html`<h2 class="grp">これから</h2>`}
      <${Row} x=${x} t=${t} onOpen=${setOpenId} onToggle=${toggle} busy=${busyId === x.id} /><//>`)}
    ${!open.length && html`<p class="empty">${s.loading && !s.tasks.length ? '読み込み中…' : '残っているものはありません。'}</p>`}
    ${done.length > 0 && html`<details class="hidden-list"><summary>完了（${done.length}）</summary>
      ${done.slice(0, limit).map((x) => html`<${Row} key=${x.id} x=${x} t=${t} onOpen=${setOpenId} onToggle=${toggle} busy=${busyId === x.id} />`)}
      ${done.length > limit && html`<button class="btn wide" onClick=${() => setLimit(limit + 30)}>もっと見る</button>`}</details>`}`}
    ${editing && html`<${Edit} key=${editing.id} x=${editing} onClose=${() => setOpenId(null)} toast=${setToast} />`}
    ${msg && html`<div class="toast" role="status"><span>${msg.text}</span>${msg.undo && html`<button onClick=${() => { const u = msg.undo; setToast(null); u(); }}>取り消し</button>`}</div>`}
  </div>`;
}
