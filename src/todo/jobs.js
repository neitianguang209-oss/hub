// 就活の締切。正本は就活アプリ。ここで済みにすると、就活アプリと Google ToDo にも反映される
import React, { useEffect, useRef, useState } from 'react';
import { html, daysBetween, dateShort, dueClass, findUrls, findIds, LinkList, copyText, lsGet, lsSet, DUE_GROUPS, DueText } from '../core.js';
import { Sheet, Modal, Group, Pulldown, Skeleton, Empty, Go, NavRow, rowClick, useSeen, closeLayers, useDraft } from '../ui.js';
import { pressCheck } from '../motion.js';
import { Icon } from '../icons.js';
import * as store from './store.js';
import { Timeline, dueNote } from './upcoming.js';

export const jobWhen = (j, t) => {
  if (!j.due) return '期限なし';
  const n = daysBetween(t, j.due);
  const d = n === 0 ? '今日' : n === 1 ? '明日' : dateShort(j.due);
  return d + (j.time ? ` ${j.time}まで` : '') + (n < 0 ? `・${-n}日過ぎ` : '');
};

// 済みにする(取り消しつき)
export async function jobDoneWithUndo(j, toast) {
  try {
    await store.jobDone(j.id);
    toast({ text: `済みにしました：${j.title}`, undo: () => store.jobDone(j.id, true).catch((e) => toast({ text: e.message })) });
    return true;
  } catch (e) { toast({ text: e.message }); return false; }
}

// 1行: 丸で済み・それ以外の場所で詳細・右で マイページ/IDのコピー(きょうの画面でも同じ行を使う)
export function JobRow({ j, t, toast, onOpen, compact, note }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const url = j.url || findUrls(j.notes)[0];
  const id = j.mypage_id || findIds(j.notes)[0];
  const done = async () => { setBusy(true); await jobDoneWithUndo(j, toast); setBusy(false); };
  const open = () => onOpen(j.id, ref.current);
  const n = j.due ? daysBetween(t, j.due) : null;
  const check = html`<button type="button" class="check" disabled=${busy} onClick=${(e) => pressCheck(e.currentTarget, done)} aria-label=${`「${j.title}」を済みにする`}><i>✓</i></button>`;
  if (compact) {
    return html`<div class="todo one" ref=${ref} style=${{ '--lc': 'var(--l-job)' }} onClick=${rowClick(open)}>${check}
      <button type="button" class="todo-body" onClick=${open}><span class="ttl">${j.title}${note && html`<small class="when">${note}</small>`}</span><span class="m">就活</span>
        ${note == null && html`<${DueText} due=${j.due} t=${t} text=${n === 0 && j.time ? `${j.time}まで` : ''} />`}</button><${Go} />
    </div>`;
  }
  return html`<div class="todo two2" ref=${ref} style=${{ '--lc': 'var(--l-job)' }} onClick=${rowClick(open)}>${check}
    <button type="button" class="todo-body" onClick=${open}><span class="ttl">${j.title}</span>
      ${note == null ? html`<small class=${'meta' + (n === 0 ? ' td' : '')}>${jobWhen(j, t)}</small>` : note && html`<small class="meta">${note}</small>`}</button>
    ${url && html`<a class="copybtn" href=${url} target="_blank" rel="noopener noreferrer" aria-label=${`「${j.title}」のマイページを開く`}><${Icon} name="out" size=${19} />マイページ</a>`}
    ${id && html`<button type="button" class="copybtn id" onClick=${async () => toast({ text: (await copyText(id)) ? `IDをコピーしました：${id}` : 'コピーできませんでした' })} aria-label=${`「${j.title}」のIDをコピー`}><${Icon} name="copy" size=${19} />ID</button>`}
    <${Go} /></div>`;
}

export function JobSheet({ j, t, toast, origin, from = '就活', still, onClose }) {
  const [busy, setBusy] = useState(false);
  return html`<${Modal} kind=${still ? 'sheet' : 'zoom'} tall=${still} enter=${!still} exit=${!still} origin=${origin} title="締切" crumbs=${[[from, () => closeLayers(1)]]} onClose=${onClose}
    foot=${(shut) => html`<button type="button" class="btn primary wide" disabled=${busy} onClick=${async () => { setBusy(true); if (await jobDoneWithUndo(j, toast)) shut(); else setBusy(false); }}>済みにする</button>`}>
    <div class="form">
      <h3 class="jobttl">${j.title}</h3>
      <p>${jobWhen(j, t)}</p>
      <${LinkList} text=${j.notes} url=${j.url} id=${j.mypage_id} toast=${toast} />
      ${j.notes && html`<p class="muted pre">${j.notes}</p>`}
      <p class="fine">${j.source}の記録</p>
    </div><//>`;
}

// 締切を追加(右下の＋から)。書きかけは端末に残る
const NEW = { company: '', title: 'ES提出', due: '', time: '' };
export function JobAdd({ toast, onClose }) {
  const [f, set, clear] = useDraft('job', NEW);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const up = (k) => (e) => set({ [k]: e.target.value });
  const add = async (shut) => {
    if (!f.company.trim()) { setMsg('会社名を入れてください'); return; }
    setMsg(''); setBusy(true);
    try { await store.jobAdd(f); toast({ text: '締切を追加しました（就活アプリにも入ります）' }); clear(); shut(); } catch (err) { setMsg(`追加できませんでした：${err.message}`); setBusy(false); }
  };
  return html`<${Sheet} title="締切を追加" onClose=${onClose} foot=${(shut) => html`${msg && html`<p class="warn" role="alert">${msg}</p>`}<button type="button" class="btn primary wide" disabled=${busy} onClick=${() => add(shut)}>${busy ? '追加しています…' : '追加'}</button>`}>
    <div class="form"><label>会社名<input value=${f.company} onChange=${up('company')} /></label>
      <div class="chips wrap">${['ES提出', 'Webテスト', '説明会', '面接', '書類提出', '選考予約'].map((x) => html`<button type="button" key=${x} class=${'chip' + (f.title === x ? ' on' : '')} aria-pressed=${f.title === x} onClick=${() => set({ title: x })}>${x}</button>`)}</div>
      <label>内容<input value=${f.title} onChange=${up('title')} /></label>
      <div class="two"><label>締切日<input type="date" value=${f.due} onChange=${up('due')} /></label><label>時刻(分かれば)<input type="time" value=${f.time} onChange=${up('time')} /></label></div></div><//>`;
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
  const ref = useRef(null), open = () => onOpen(j.id, ref.current);
  return html`<div class="past" ref=${ref} onClick=${rowClick(open)}>
    <button type="button" class="past-h" onClick=${open}><span class="grow"><span class="ttl">${j.title}</span><small class="meta"><${DueText} due=${j.due} t=${t} />${dateShort(j.due)}まで</small></span><${Go} /></button>
    <div class="chips wrap"><button type="button" class="chip" disabled=${busy} onClick=${() => finish(false)}>出した</button>
      <button type="button" class="chip" disabled=${busy} onClick=${() => finish(true)}>見送った</button>
      ${canDate && html`<label class="chip datechip">締切を決め直す<input type="date" min=${t} onChange=${(e) => move(e.target.value)} aria-label="新しい締切日" /></label>`}</div>
  </div>`;
}

export function EventRow({ e, t, onOpen }) {
  return html`<button type="button" class="eventrow" onClick=${() => onOpen(e.id)}>
    <b class="num">${dateShort(e.day).replace(/（.）/, '')}<small>${e.time === '00:00' ? '' : e.time}</small></b>
    <span class="ttl">${e.company}　${e.title}</span><span class="m">予定</span><${Go} /></button>`;
}

function JobGroups({ jobs, events, t, mode, row, eventRow }) {
  if (mode === 'company') {
    const m = new Map();
    [...jobs].sort(byDue).forEach((j) => { const c = companyOf(j); if (!m.has(c)) m.set(c, []); m.get(c).push(j); });
    return [...m].map(([c, js]) => html`<${Group} key=${'job:c:' + c} id=${'job:c:' + c} label=${c} count=${js.length} open=${false}
      note=${jobWhen(js[0], t)}><div class="list">${js.map((j) => row(j))}</div><//>`);
  }
  // 締切と予定(面接・説明会)を日付順に
  const all = [...jobs.map((j) => ({ due: j.due, at: j.time || '99', j })), ...events.map((e) => ({ due: e.day, at: e.time, e }))]
    .sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')) || a.at.localeCompare(b.at));
  const group = ([k, l]) => {
    const xs = all.filter((x) => dueClass(x.due, t) === k);
    return xs.length > 0 && html`<${Group} key=${'job:d:' + k} id=${'job:d:' + k} label=${l} count=${xs.length}>
      <div class="list">${xs.map((x) => (x.j ? row(x.j) : eventRow(x.e)))}</div><//>`;
  };
  const pick = (k) => group(DUE_GROUPS.find(([x]) => x === k));
  return html`${pick('today')}<${Timeline} entries=${all.filter((x) => x.due && x.due > t).map((x) => ({ ...x, key: x.j ? x.j.id : 'e' + x.e.id }))} t=${t} scope="job"
    render=${(x, month) => (x.j ? row(x.j, month ? dueNote(x.due, t, x.j.time && `${x.j.time}まで`) : x.j.time ? `${x.j.time}まで` : '') : eventRow(x.e))} />${pick('')}`;
}

export function Jobs({ loaded, jobs, events = [], t, loading, toast, onJob, onAdd }) {
  const [mode, setMode] = useState(lsGet('hub:job:mode') || 'due');
  useEffect(() => lsSet('hub:job:mode', mode), [mode]);
  const [pickC, setPick0] = useState(lsGet('hub:job:company') || '');
  const setPick = (v) => { setPick0(v); lsSet('hub:job:company', v || null); };
  const [eventId, setEventId] = useState(null);
  const evCo = (e) => String(e.company || '').trim().split(/[\s　]+/)[0];
  const names = new Map();
  jobs.forEach((j) => names.set(companyOf(j), (names.get(companyOf(j)) || 0) + 1));
  events.filter((e) => e.day >= t).forEach((e) => names.set(evCo(e), (names.get(evCo(e)) || 0) + 1));
  const company = names.has(pickC) ? pickC : ''; // もう無い会社で絞ったままにしない
  const js = company ? jobs.filter((j) => companyOf(j) === company) : jobs;
  const ev = eventId && events.find((e) => e.id === eventId);
  const late = js.filter((j) => j.due && j.due < t).sort(byDue).reverse();
  const hiddenLate = jobs.filter((j) => j.due && j.due < t).length - late.length;
  const rest = js.filter((j) => !j.due || j.due >= t);
  const coming = events.filter((e) => e.day >= t && (!company || evCo(e) === company));
  const row = (j, note) => html`<${JobRow} key=${j.id} j=${j} note=${note} t=${t} toast=${toast} onOpen=${onJob} />`;
  const eventRow = (e) => html`<${EventRow} key=${e.id} e=${e} t=${t} onOpen=${setEventId} />`;
  const first = loading && !jobs.length;
  const seen = useSeen('job', !!loaded.syncedAt && !first, rest.length + coming.length, 3, 8);

  return html`<div class="tracked">
    <div class="filters1" role="group" aria-label="絞り込みと並び">
      <${Pulldown} look="chip" label="会社" value=${company} on=${!!company} onChange=${setPick} min=${260} options=${[{ v: '', l: 'すべて', sub: jobs.length + events.filter((e) => e.day >= t).length }, ...[...names].sort((a, b) => a[0].localeCompare(b[0], 'ja')).map(([c, n]) => ({ v: c, l: c, sub: n }))]} />
      <${Pulldown} look="chip" label="並び" value=${mode} onChange=${setMode} options=${[{ v: 'due', l: '日付順' }, { v: 'company', l: '会社ごと' }]} /></div>
    ${company && html`<div class="notice row"><span class="grow">${company} で絞り込み中</span><button type="button" class="btn small" onClick=${() => setPick('')}>外す</button></div>`}
    ${hiddenLate > 0 && html`<div class="list"><${NavRow} late=${true} onClick=${() => setPick('')} label=${`ほかに期限切れ${hiddenLate}件`} /></div>`}
    ${late.length > 0 && html`<${Group} id="job:past" label="過ぎた締切" count=${late.length} color="var(--d-late)">
      <div class="list">${late.map((j) => html`<${PastRow} key=${j.id} j=${j} t=${t} toast=${toast} onOpen=${onJob} />`)}</div><//>`}
    <${JobGroups} jobs=${rest} events=${coming} t=${t} mode=${mode} row=${row} eventRow=${eventRow} />
    ${first ? html`<${Skeleton} n=${seen} h=${66} two=${true} head=${true} />` : !rest.length && !coming.length && html`<${Empty} s=${loaded} text="今日からの締切や予定はありません。" act="締切を追加" onAct=${onAdd} />`}
    <p class="fine"><a class="link" href="https://neitianguang209-oss.github.io/shukatsu-app/" target="_blank" rel="noopener">就活アプリを開く</a></p>
    ${ev && html`<${Sheet} title=${ev.company} onClose=${() => setEventId(null)}><div class="form">
      <p>${dateShort(ev.day)}${ev.time === '00:00' ? '' : ` ${ev.time}`}　${ev.title}</p>
      <${LinkList} text=${ev.body} toast=${toast} />
      ${ev.body && html`<p class="muted pre">${ev.body}</p>`}</div><//>`}
  </div>`;
}
