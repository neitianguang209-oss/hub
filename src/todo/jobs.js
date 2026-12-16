// 就活の締切。正本は就活アプリ。ここで済みにすると、就活アプリと Google ToDo にも反映される
import React, { useEffect, useState } from 'react';
import { html, daysBetween, dateShort, Sheet, dueClass, findUrls, findIds, LinkList, copyText, lsGet, lsSet, Group, DUE_GROUPS, DUE_COLOR } from '../core.js';
import { Icon } from '../icons.js';
import * as store from './store.js';

export const jobWhen = (j, t) => {
  if (!j.due) return '期限なし';
  const n = daysBetween(t, j.due);
  const d = n === 0 ? '今日' : n === 1 ? '明日' : dateShort(j.due);
  return d + (j.time ? ` ${j.time}まで` : '') + (n < 0 ? '　期限切れ' : '');
};

// 済みにする(取り消しつき)
export async function jobDoneWithUndo(j, toast) {
  try {
    await store.jobDone(j.id);
    toast({ text: `済みにしました：${j.title}`, undo: () => store.jobDone(j.id, true).catch((e) => toast({ text: e.message })) });
    return true;
  } catch (e) { toast({ text: e.message }); return false; }
}

// 1行: 丸で済み・題で詳しく・右で マイページを開く/IDコピー(きょうの画面でも同じ行を使う)
export function JobRow({ j, t, toast, onOpen }) {
  const [busy, setBusy] = useState(false);
  const url = j.url || findUrls(j.notes)[0];
  const id = j.mypage_id || findIds(j.notes)[0];
  const done = async () => { setBusy(true); await jobDoneWithUndo(j, toast); setBusy(false); };
  return html`<div class="todo" style=${{ '--lc': 'var(--l-job)' }}>
    <button class="check" disabled=${busy} onClick=${done} aria-label=${`「${j.title}」を済みにする`}><i>✓</i></button>
    <button class="todo-body" onClick=${() => onOpen(j.id)}><span class="ttl">${j.title}</span>
      <span class="tags"><span class=${'tag c due ' + dueClass(j.due, t)}>${jobWhen(j, t)}</span></span></button>
    ${(url || id) && html`<div class="side">
      ${url && html`<a class="copybtn" style=${{ color: 'var(--l-job)' }} href=${url} target="_blank" rel="noopener noreferrer" aria-label=${`「${j.title}」のマイページを開く`}><${Icon} name="right" size=${20} />開く</a>`}
      ${id && html`<button class="copybtn" style=${{ color: 'var(--l-job)' }} onClick=${async () => toast({ text: (await copyText(id)) ? `IDをコピーしました：${id}` : 'コピーできませんでした' })} aria-label=${`「${j.title}」のIDをコピー`}><${Icon} name="copy" size=${20} />ID</button>`}
    </div>`}</div>`;
}

export function JobSheet({ j, t, toast, onClose }) {
  const [busy, setBusy] = useState(false);
  return html`<${Sheet} title=${j.title} onClose=${onClose}>
    <div class="form">
      <p>${jobWhen(j, t)}</p>
      <${LinkList} text=${j.notes} url=${j.url} id=${j.mypage_id} toast=${toast} />
      ${j.notes && html`<p class="muted pre">${j.notes}</p>`}
      <p class="fine">${j.source}の記録</p>
      <button class="btn primary" disabled=${busy} onClick=${async () => { setBusy(true); if (await jobDoneWithUndo(j, toast)) onClose(); else setBusy(false); }}>済みにする</button>
    </div><//>`;
}

// 会社名 = 題の最初の空白まで(「日清食品　ES提出」→ 日清食品)
const companyOf = (j) => j.title.trim().split(/[\s　]+/)[0];
const byDue = (a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999'));

function JobGroups({ jobs, t, mode, row }) {
  if (mode === 'company') {
    const m = new Map();
    [...jobs].sort(byDue).forEach((j) => { const c = companyOf(j); if (!m.has(c)) m.set(c, []); m.get(c).push(j); });
    return [...m].map(([c, js]) => html`<${Group} key=${'job:c:' + c} id=${'job:c:' + c} label=${c} count=${js.length} open=${false}
      color=${js[0].due ? DUE_COLOR[dueClass(js[0].due, t)] : 'var(--ink3)'} note=${jobWhen(js[0], t)}><div class="list">${js.map(row)}</div><//>`);
  }
  return DUE_GROUPS.map(([k, l]) => {
    const js = jobs.filter((j) => dueClass(j.due, t) === k).sort(byDue);
    return js.length > 0 && html`<${Group} key=${'job:d:' + k} id=${'job:d:' + k} label=${l} count=${js.length} color=${DUE_COLOR[k]}><div class="list">${js.map(row)}</div><//>`;
  });
}

export function Jobs({ jobs, t, loading, toast }) {
  const [mode, setMode] = useState(lsGet('hub:job:mode') || 'due');
  useEffect(() => lsSet('hub:job:mode', mode), [mode]);
  const [busy, setBusy] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ company: '', title: 'ES提出', due: '', time: '' });
  const [msg, setMsg] = useState('');
  const up = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const open = openId && jobs.find((j) => j.id === openId);
  const late = jobs.filter((j) => j.due && j.due < t);
  const rest = jobs.filter((j) => !j.due || j.due >= t);

  const add = async (e) => {
    e.preventDefault();
    if (!f.company.trim()) { setMsg('会社名を入れてください'); return; }
    setMsg(''); setBusy('add');
    try { await store.jobAdd(f); toast({ text: '締切を足しました（就活アプリにも入ります）' }); setF({ company: '', title: 'ES提出', due: '', time: '' }); setAdding(false); } catch (err) { setMsg(err.message); }
    setBusy(null);
  };
  const row = (j) => html`<${JobRow} key=${j.id} j=${j} t=${t} toast=${toast} onOpen=${setOpenId} />`;

  return html`<div>
    <button class="btn wide" onClick=${() => setAdding(!adding)}><${Icon} name="plus" size=${16} />締切を足す</button>
    ${adding && html`<form class="card form" onSubmit=${add}>
      <label>会社名<input value=${f.company} onChange=${up('company')} autofocus /></label>
      <div class="chips wrap">${['ES提出', 'Webテスト', '説明会', '面接', '書類提出', '選考予約'].map((x) => html`<button type="button" key=${x} class=${'chip' + (f.title === x ? ' on' : '')} onClick=${() => setF({ ...f, title: x })}>${x}</button>`)}</div>
      <label>内容<input value=${f.title} onChange=${up('title')} /></label>
      <div class="two"><label>締切日<input type="date" value=${f.due} onChange=${up('due')} /></label><label>時刻(分かれば)<input type="time" value=${f.time} onChange=${up('time')} /></label></div>
      ${msg && html`<p class="warn">${msg}</p>`}
      <button class="btn primary" disabled=${busy === 'add'}>足す</button></form>`}
    <div class="seg" role="group" aria-label="まとめ方">${[['due', '期限ごと'], ['company', '会社ごと']].map(([k, l]) => html`<button type="button" key=${k} class=${mode === k ? 'on' : ''} aria-pressed=${mode === k} onClick=${() => setMode(k)}>${l}</button>`)}</div>
    <${JobGroups} jobs=${rest} t=${t} mode=${mode} row=${row} />
    ${!rest.length && html`<p class="empty">${loading && !jobs.length ? '読み込み中…' : '残っている締切はありません。'}</p>`}
    ${late.length > 0 && html`<details class="hidden-list"><summary>期限を過ぎたもの（${late.length}）</summary><div class="list">${late.map(row)}</div></details>`}
    <p class="fine"><a class="link" href="https://neitianguang209-oss.github.io/shukatsu-app/" target="_blank" rel="noopener">就活アプリを開く</a></p>
    ${open && html`<${JobSheet} key=${open.id} j=${open} t=${t} toast=${toast} onClose=${() => setOpenId(null)} />`}
  </div>`;
}
