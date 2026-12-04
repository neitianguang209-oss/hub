// 就活の締切。正本は就活アプリ。ここで済みにすると、就活アプリと Google ToDo にも反映される
import React, { useState } from 'react';
import { html, daysBetween, dateShort, Sheet, dueClass, findUrls, findIds, LinkList, copyText } from '../core.js';
import { Icon } from '../icons.js';
import * as store from './store.js';

const when = (j, t) => {
  if (!j.due) return '期限なし';
  const n = daysBetween(t, j.due);
  const d = n === 0 ? '今日' : n === 1 ? '明日' : dateShort(j.due);
  return d + (j.time ? ` ${j.time}まで` : '') + (n < 0 ? '　期限切れ' : '');
};

export function Jobs({ jobs, t, loading, toast }) {
  const [busy, setBusy] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ company: '', title: 'ES提出', due: '', time: '' });
  const [msg, setMsg] = useState('');
  const up = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const open = openId && jobs.find((j) => j.id === openId);
  const late = jobs.filter((j) => j.due && j.due < t);
  const rest = jobs.filter((j) => !j.due || j.due >= t);

  const done = async (j) => {
    setBusy(j.id);
    try {
      await store.jobDone(j.id);
      setOpenId(null);
      toast({ text: `済みにしました：${j.title}`, undo: () => store.jobDone(j.id, true).catch((e) => toast({ text: e.message })) });
    } catch (e) { toast({ text: e.message }); }
    setBusy(null);
  };
  const add = async (e) => {
    e.preventDefault();
    setMsg(''); setBusy('add');
    try { await store.jobAdd(f); toast({ text: '締切を足しました（就活アプリにも入ります）' }); setF({ company: '', title: 'ES提出', due: '', time: '' }); setAdding(false); } catch (err) { setMsg(err.message); }
    setBusy(null);
  };
  // 右側: マイページを開く・IDをコピー(就活アプリと同じく、行から直接)
  const row = (j) => {
    const url = j.url || findUrls(j.notes)[0];
    const id = j.mypage_id || findIds(j.notes)[0];
    return html`<div class="todo" key=${j.id} style=${{ '--lc': 'var(--l-job)' }}>
    <button class="check" disabled=${busy === j.id} onClick=${() => done(j)} aria-label=${`「${j.title}」を済みにする`}><i></i></button>
    <button class="todo-body" onClick=${() => setOpenId(j.id)}><span class="ttl">${j.title}</span>
      <span class="tags"><span class=${'tag c due ' + dueClass(j.due, t)}>${when(j, t)}</span></span></button>
    ${(url || id) && html`<div class="side">
      ${url && html`<a class="copybtn" style=${{ color: 'var(--l-job)' }} href=${url} target="_blank" rel="noopener noreferrer" aria-label=${`「${j.title}」のマイページを開く`}><${Icon} name="right" size=${20} />開く</a>`}
      ${id && html`<button class="copybtn" style=${{ color: 'var(--l-job)' }} onClick=${async () => toast({ text: (await copyText(id)) ? `IDをコピーしました：${id}` : 'コピーできませんでした' })} aria-label=${`「${j.title}」のIDをコピー`}><${Icon} name="copy" size=${20} />ID</button>`}
    </div>`}</div>`;
  };

  return html`<div>
    <button class="btn wide" onClick=${() => setAdding(!adding)}><${Icon} name="plus" size=${16} />締切を足す</button>
    ${adding && html`<form class="card form" onSubmit=${add}>
      <label>会社名<input value=${f.company} onChange=${up('company')} /></label>
      <label>内容<input value=${f.title} onChange=${up('title')} /></label>
      <div class="two"><label>締切日<input type="date" value=${f.due} onChange=${up('due')} /></label><label>時刻(分かれば)<input type="time" value=${f.time} onChange=${up('time')} /></label></div>
      ${msg && html`<p class="warn">${msg}</p>`}
      <button class="btn primary" disabled=${busy === 'add'}>足す</button></form>`}
    <div class="list">${rest.map(row)}</div>
    ${!rest.length && html`<p class="empty">${loading && !jobs.length ? '読み込み中…' : '残っている締切はありません。'}</p>`}
    ${late.length > 0 && html`<details class="hidden-list"><summary>期限を過ぎたもの（${late.length}）</summary><div class="list">${late.map(row)}</div></details>`}
    <p class="fine"><a class="link" href="https://neitianguang209-oss.github.io/shukatsu-app/" target="_blank" rel="noopener">就活アプリを開く</a></p>
    ${open && html`<${Sheet} title=${open.title} onClose=${() => setOpenId(null)}>
      <div class="form">
        <p>${when(open, t)}</p>
        <${LinkList} text=${open.notes} url=${open.url} id=${open.mypage_id} toast=${toast} />
        ${open.notes && html`<p class="muted pre">${open.notes}</p>`}
        <p class="fine">${open.source}の記録</p>
        <button class="btn primary" disabled=${busy === open.id} onClick=${() => done(open)}>済みにする</button>
      </div><//>`}
  </div>`;
}
