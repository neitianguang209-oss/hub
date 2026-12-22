// 就活の締切。正本は就活アプリ。ここで済みにすると、就活アプリと Google ToDo にも反映される
import React, { useEffect, useState } from 'react';
import { html, daysBetween, dateShort, Sheet, dueClass, findUrls, findIds, LinkList, copyText, lsGet, lsSet, Group, DUE_GROUPS, DUE_COLOR } from '../core.js';
import { Icon } from '../icons.js';
import * as store from './store.js';
import { Timeline, dueNote } from './upcoming.js';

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
export function JobRow({ j, t, toast, onOpen, compact, note }) {
  const [busy, setBusy] = useState(false);
  const url = j.url || findUrls(j.notes)[0];
  const id = j.mypage_id || findIds(j.notes)[0];
  const done = async () => { setBusy(true); await jobDoneWithUndo(j, toast); setBusy(false); };
  if (compact) {
    const n = j.due ? daysBetween(t, j.due) : null;
    return html`<div class="todo one" style=${{ '--lc': 'var(--l-job)' }}>
      <button class="check" disabled=${busy} onClick=${done} aria-label=${`「${j.title}」を済みにする`}><i>✓</i></button>
      <button class="todo-body" onClick=${() => onOpen(j.id)}><span class="ttl">${j.title}${note && html`<small class="when">${note}</small>`}</span><span class="tag c" style=${{ '--c': 'var(--l-job)' }}>就活</span>
        ${j.due && note == null && html`<span class=${'tag c due ' + dueClass(j.due, t)}>${n < 0 ? `${-n}日過ぎ` : n === 0 ? (j.time || '今日') : n === 1 ? '明日' : dateShort(j.due).replace(/（.）/, '')}</span>`}</button>
    </div>`;
  }
  return html`<div class="todo" style=${{ '--lc': 'var(--l-job)' }}>
    <button class="check" disabled=${busy} onClick=${done} aria-label=${`「${j.title}」を済みにする`}><i>✓</i></button>
    <button class="todo-body" onClick=${() => onOpen(j.id)}><span class="ttl">${j.title}</span>
      <span class="tags">${note == null ? html`<span class=${'tag c due ' + dueClass(j.due, t)}>${jobWhen(j, t)}</span>` : note && html`<small class="when">${note}</small>`}</span></button>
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

// 過ぎた締切の片づけ: 出した / 見送った / 日付を決め直す
function PastRow({ j, t, toast, onOpen }) {
  const [busy, setBusy] = useState(false);
  const canDate = j.id.startsWith('d:');
  const finish = async (skip) => {
    setBusy(true);
    try {
      await store.jobClose(j.id, skip);
      toast({ text: `${skip ? '見送りにしました' : '済みにしました'}：${j.title}`, undo: () => store.jobDone(j.id, true).catch((e) => toast({ text: e.message })) });
    } catch (e) { toast({ text: e.message }); }
    setBusy(false);
  };
  const move = async (due) => {
    if (!due) return;
    setBusy(true);
    try { await store.jobDue(j.id, due); toast({ text: `締切を${dateShort(due)}にしました` }); } catch (e) { toast({ text: e.message }); }
    setBusy(false);
  };
  return html`<div class="past">
    <button class="todo-body" onClick=${() => onOpen(j.id)}><span class="ttl">${j.title}</span><span class="fine">${jobWhen(j, t)}</span></button>
    <div class="chips wrap"><button class="chip" disabled=${busy} onClick=${() => finish(false)}>出した</button>
      <button class="chip" disabled=${busy} onClick=${() => finish(true)}>見送った</button>
      ${canDate && html`<label class="chip datechip">まだやる<input type="date" min=${t} onChange=${(e) => move(e.target.value)} aria-label="新しい締切日" /></label>`}</div>
  </div>`;
}

export function EventRow({ e, t, onOpen }) {
  return html`<button class="eventrow" onClick=${() => onOpen(e.id)}>
    <b class="num">${dateShort(e.day).replace(/（.）/, '')}<small>${e.time === '00:00' ? '' : e.time}</small></b>
    <span class="ttl">${e.company}　${e.title}</span><span class="tag">予定</span></button>`;
}

function JobGroups({ jobs, events, t, mode, row, eventRow }) {
  if (mode === 'company') {
    const m = new Map();
    [...jobs].sort(byDue).forEach((j) => { const c = companyOf(j); if (!m.has(c)) m.set(c, []); m.get(c).push(j); });
    return [...m].map(([c, js]) => html`<${Group} key=${'job:c:' + c} id=${'job:c:' + c} label=${c} count=${js.length} open=${false}
      color=${js[0].due ? DUE_COLOR[dueClass(js[0].due, t)] : 'var(--ink3)'} note=${jobWhen(js[0], t)}><div class="list">${js.map((j) => row(j))}</div><//>`);
  }
  // 締切と予定(面接・説明会)を日付順に
  const all = [...jobs.map((j) => ({ due: j.due, at: j.time || '99', j })), ...events.map((e) => ({ due: e.day, at: e.time, e }))]
    .sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')) || a.at.localeCompare(b.at));
  const group = ([k, l]) => {
    const xs = all.filter((x) => dueClass(x.due, t) === k);
    return xs.length > 0 && html`<${Group} key=${'job:d:' + k} id=${'job:d:' + k} label=${l} count=${xs.length} color=${DUE_COLOR[k]}>
      <div class="list">${xs.map((x) => (x.j ? row(x.j) : eventRow(x.e)))}</div><//>`;
  };
  const pick = (k) => group(DUE_GROUPS.find(([x]) => x === k));
  return html`${pick('today')}<${Timeline} entries=${all.filter((x) => x.due && x.due > t).map((x) => ({ ...x, key: x.j ? x.j.id : 'e' + x.e.id }))} t=${t} scope="job"
    render=${(x, month) => (x.j ? row(x.j, month ? dueNote(x.due, t, x.j.time && `${x.j.time}まで`) : x.j.time ? `${x.j.time}まで` : '') : eventRow(x.e))} />${pick('')}`;
}

export function Jobs({ jobs, events = [], t, loading, toast }) {
  const [mode, setMode] = useState(lsGet('hub:job:mode') || 'due');
  useEffect(() => lsSet('hub:job:mode', mode), [mode]);
  const [busy, setBusy] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [eventId, setEventId] = useState(null);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ company: '', title: 'ES提出', due: '', time: '' });
  const [msg, setMsg] = useState('');
  const up = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const open = openId && jobs.find((j) => j.id === openId);
  const ev = eventId && events.find((e) => e.id === eventId);
  const late = jobs.filter((j) => j.due && j.due < t).sort(byDue).reverse();
  const rest = jobs.filter((j) => !j.due || j.due >= t);
  const coming = events.filter((e) => e.day >= t);

  const add = async (e) => {
    e.preventDefault();
    if (!f.company.trim()) { setMsg('会社名を入れてください'); return; }
    setMsg(''); setBusy('add');
    try { await store.jobAdd(f); toast({ text: '締切を足しました（就活アプリにも入ります）' }); setF({ company: '', title: 'ES提出', due: '', time: '' }); setAdding(false); } catch (err) { setMsg(err.message); }
    setBusy(null);
  };
  const row = (j, note) => html`<${JobRow} key=${j.id} j=${j} note=${note} t=${t} toast=${toast} onOpen=${setOpenId} />`;
  const eventRow = (e) => html`<${EventRow} key=${e.id} e=${e} t=${t} onOpen=${setEventId} />`;

  return html`<div>
    <div class="seg" role="group" aria-label="まとめ方">${[['due', '日付順'], ['company', '会社ごと']].map(([k, l]) => html`<button type="button" key=${k} class=${mode === k ? 'on' : ''} aria-pressed=${mode === k} onClick=${() => setMode(k)}>${l}</button>`)}</div>
    ${late.length > 0 && html`<${Group} id="job:past" label="過ぎた締切(片づける)" count=${late.length} color="var(--d-late)">
      <div class="list">${late.map((j) => html`<${PastRow} key=${j.id} j=${j} t=${t} toast=${toast} onOpen=${setOpenId} />`)}</div><//>`}
    <${JobGroups} jobs=${rest} events=${coming} t=${t} mode=${mode} row=${row} eventRow=${eventRow} />
    ${!rest.length && !coming.length && html`<p class="empty">${loading && !jobs.length ? '読み込み中…' : 'これからの締切や予定はありません。'}</p>`}
    <button class="btn wide" onClick=${() => setAdding(!adding)}><${Icon} name="plus" size=${16} />締切を足す</button>
    ${adding && html`<form class="card form" onSubmit=${add}>
      <label>会社名<input value=${f.company} onChange=${up('company')} autofocus /></label>
      <div class="chips wrap">${['ES提出', 'Webテスト', '説明会', '面接', '書類提出', '選考予約'].map((x) => html`<button type="button" key=${x} class=${'chip' + (f.title === x ? ' on' : '')} onClick=${() => setF({ ...f, title: x })}>${x}</button>`)}</div>
      <label>内容<input value=${f.title} onChange=${up('title')} /></label>
      <div class="two"><label>締切日<input type="date" value=${f.due} onChange=${up('due')} /></label><label>時刻(分かれば)<input type="time" value=${f.time} onChange=${up('time')} /></label></div>
      ${msg && html`<p class="warn">${msg}</p>`}
      <button class="btn primary" disabled=${busy === 'add'}>足す</button></form>`}
    <p class="fine"><a class="link" href="https://neitianguang209-oss.github.io/shukatsu-app/" target="_blank" rel="noopener">就活アプリを開く</a></p>
    ${open && html`<${JobSheet} key=${open.id} j=${open} t=${t} toast=${toast} onClose=${() => setOpenId(null)} />`}
    ${ev && html`<${Sheet} title=${ev.company} onClose=${() => setEventId(null)}><div class="form">
      <p>${dateShort(ev.day)}${ev.time === '00:00' ? '' : ` ${ev.time}`}　${ev.title}</p>
      <${LinkList} text=${ev.body} toast=${toast} />
      ${ev.body && html`<p class="muted pre">${ev.body}</p>`}</div><//>`}
  </div>`;
}
