// 進捗管理の本体。きょう(#/today)・リスト(#/list)・就活(#/job)・買い物(#/shop)・掃除(#/clean)と、
// メニューから開く 全体(#/overview)・完了したもの(#/done)・周期の設定(#/cycle)・リストの編集(#/lists) を section で切り替える
// どの画面でも右下の「＋」から1行で足せる。押したらすぐ画面に出て、電波がなくても端末にためる
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { html, today, daysBetween, dateShort, addDays, lsGet, lsSet, lsJson, useToast, DUE_GROUPS, DUE_COLOR, dueClass } from '../core.js';
import { usePrefs } from '../prefs.js';
import { Icon } from '../icons.js';
import { Sheet, Group, Pulldown, Crumbs, Skeleton, Empty, ErrorBox, Num, confirmBox } from '../ui.js';
import { go as anim, useGrow, growX, pressCheck, MS } from '../motion.js';
import { MenuButton } from '../menu.js';
import * as store from './store.js';
import * as outbox from '../outbox.js';
import * as health from '../health/store.js';
import { Jobs, JobSheet } from './jobs.js';
import { morningDay } from './morning.js';
import { Today, todayCount, lateItems } from './today.js';
import { Timeline, dueNote } from './upcoming.js';
import { Overview } from '../overview.js';
import { DonePage, CyclePage, ListsPage } from './manage.js';
import { Detail, DueSheet, QuickAdd, Sweep, addMany } from './detail.js';
import { addLists, parseLine } from './quick.js';
import { nextAfter, everyJa, laterJa, lastDoneMap, dirt, dirtLevel, DIRT_JA, areaOf, AREA_ORDER } from './clean.js';
import { Row, DueTag, LISTS, LIST_COLOR, LIST_SLUG, SHORT, SHOP, WHO, WHO_JA, PRIORITIES, syncLists, listViews, orderOf, hashOf, isOpen, isShop, prank } from './common.js';

export const todoExport = store.exportData;
// 「前に買ったもの」に出さないリスト(本や欲しいものは、同じものを二度買わない)
const ONCE = ['本', '欲しいもの'];
const SUB = { overview: '全体', done: '完了したもの', cycle: '周期の設定', lists: 'リストの編集' };

const useStores = () => {
  const [s, setS] = useState(store.getState);
  const [h, setH] = useState(health.getState);
  useEffect(() => {
    const a = store.subscribe(setS), c = health.subscribe(setH);
    store.load(false); health.load(false);
    const f = () => { if (document.visibilityState === 'visible') store.load(false); };
    document.addEventListener('visibilitychange', f);
    window.addEventListener('online', f);
    return () => { a(); c(); document.removeEventListener('visibilitychange', f); window.removeEventListener('online', f); };
  }, []);
  return [s, h];
};
const useOutbox = () => {
  const [q, setQ] = useState(outbox.items);
  useEffect(() => outbox.subscribe(setQ), []);
  return q;
};

/* ---- 絞り込みと並び(リストごとに、この端末に覚える) ---- */
const DUES = [['', 'すべて'], ['late', '期限切れ'], ['today', '今日まで'], ['week', '7日以内'], ['none', '期限なし']];
const SORTS = [['', '期限が近い順'], ['pri', '優先度が高い順'], ['name', '名前順']];
const NOFILTER = { who: '', due: '', sort: '' };
function useFilter(view) {
  const [all, setAll] = useState(() => lsJson('hub:filter', {}));
  const f = { ...NOFILTER, ...(all[view] || {}) };
  return [f, (patch) => { const n = { ...all, [view]: { ...f, ...patch } }; setAll(n); lsSet('hub:filter', JSON.stringify(n)); }];
}
const fits = (x, f, t) => (!f.who || x.assignee === f.who) && (!f.due || (f.due === 'none' ? !x.due : x.due && (f.due === 'late' ? x.due < t : f.due === 'today' ? x.due <= t : daysBetween(t, x.due) <= 7)));

// 期限切れ・今日 → この先は日ごと・月ごと(これから) → いつかやる
function Grouped({ items, t, rowProps, scope }) {
  const by = new Map(DUE_GROUPS.map(([k]) => [k, []]));
  items.forEach((x) => by.get(dueClass(x.due, t)).push(x));
  const one = ([k, l]) => by.get(k).length > 0 && html`<${Group} key=${`${scope}:${k}`} id=${`due20:${scope}:${k}`} label=${k ? l : 'いつかやる(期限なし)'} count=${by.get(k).length} color=${DUE_COLOR[k]} open=${!!k}>
    <div class="list">${by.get(k).map((x) => html`<${Row} key=${x.id} x=${x} ...${rowProps} />`)}</div><//>`;
  return html`${DUE_GROUPS.filter(([k]) => k === 'late' || k === 'today').map(one)}
    <${Timeline} entries=${items.filter((x) => x.due && x.due > t).map((x) => ({ key: x.id, due: x.due, x }))} t=${t} scope=${scope}
      render=${(e, month) => html`<${Row} key=${e.key} x=${e.x} ...${rowProps} note=${month ? dueNote(e.due, t) : ''} />`} />
    ${DUE_GROUPS.filter(([k]) => !k).map(one)}`;
}
function ListView({ s, view, t, rowProps, onAdd }) {
  const [f, setF] = useFilter(view);
  const open = s.tasks.filter((x) => x.list === view && isOpen(x));
  const items = open.filter((x) => fits(x, f, t)).sort((a, b) => (f.sort === 'name' ? 0 : f.sort === 'pri' ? prank(a) - prank(b) : 0)
    || (f.sort === 'name' ? 0 : String(a.due || '9999').localeCompare(String(b.due || '9999'))) || prank(a) - prank(b) || a.title.localeCompare(b.title, 'ja'));
  const done = s.tasks.filter((x) => x.list === view && x.status === '完了').sort((a, b) => String(b.completed_jst || '').localeCompare(String(a.completed_jst || '')));
  const on = !!(f.who || f.due);
  const hiddenLate = on ? open.filter((x) => x.due && x.due < t && !items.includes(x)).length : 0;
  const clear = () => setF({ who: '', due: '' });
  const cnt = (g) => open.filter((x) => fits(x, { ...f, ...g }, t)).length;
  const flat = (xs) => html`<div class="list">${xs.map((x) => html`<${Row} key=${x.id} x=${x} ...${rowProps} />`)}</div>`;
  return html`<div class="tracked">
    <div class="filters1" role="group" aria-label="絞り込みと並び">
      <${Pulldown} look="chip" label="担当" value=${f.who} on=${!!f.who} onChange=${(v) => setF({ who: v })} options=${[['', '全員'], ...WHO].map(([v, l]) => ({ v, l, sub: cnt({ who: v }) }))} />
      <${Pulldown} look="chip" label="期限" value=${f.due} on=${!!f.due} onChange=${(v) => setF({ due: v })} options=${DUES.map(([v, l]) => ({ v, l, sub: cnt({ due: v }) }))} />
      <${Pulldown} look="chip" label="並び" value=${f.sort} on=${!!f.sort} onChange=${(v) => setF({ sort: v })} options=${SORTS.map(([v, l]) => ({ v, l }))} /></div>
    ${on && html`<div class="notice row"><span class="grow">${[f.who && `担当 ${WHO_JA[f.who]}`, f.due && DUES.find(([v]) => v === f.due)[1]].filter(Boolean).join('・')} で絞り込み中（${items.length}/${open.length}件）</span><button type="button" class="btn small" onClick=${clear}>外す</button></div>`}
    ${hiddenLate > 0 && html`<button type="button" class="linkbar late" onClick=${clear}><span>ほかに期限切れ${hiddenLate}件</span><span>見る ›</span></button>`}
    ${s.loading && !s.tasks.length ? html`<${Skeleton} n=${5} />`
      : !items.length ? (on ? html`<${Empty} s=${s} text="当てはまるものはありません。" act="絞り込みを外す" onAct=${clear} />` : html`<${Empty} s=${s} text="残っているものはありません。" act="足す" onAct=${onAdd} />`)
        : f.sort === 'pri' ? PRIORITIES.map(([v, l]) => { const xs = items.filter((x) => (x.priority || '') === v); return xs.length > 0 && html`<${Group} key=${v} id=${`pri:${view}:${v}`} label=${`優先度 ${l}`} count=${xs.length} color=${v === '高' ? 'var(--d-late)' : v ? 'var(--d-later)' : 'var(--d-week)'}>${flat(xs)}<//>`; })
          : f.sort === 'name' ? flat(items) : html`<${Grouped} scope=${view} items=${items} t=${t} rowProps=${rowProps} />`}
    <${Done} items=${done} rowProps=${rowProps} id=${view} />
  </div>`;
}

// 買い物の一覧の上の「足す」。改行入りを貼るとまとめて足す画面へ。打ちかけは端末に残る
function Adder({ list, lists, t, toast, tasks, onMany }) {
  const [text, setText0] = useState(() => lsGet('hub:draft:shop') || '');
  const setText = (v) => { setText0(v); lsSet('hub:draft:shop', v || null); };
  const [adding, setAdding] = useState(false);
  const p = text.trim() ? parseLine(text, t, { def: list, force: lists.length === 1 ? list : '', tasks }) : null;
  const submit = async (e) => {
    e.preventDefault();
    if (!p || adding) return;
    setAdding(true);
    if (await addMany([p], toast) >= 0) setText('');
    setAdding(false);
  };
  const onPaste = (e) => {
    const s = e.clipboardData?.getData('text') || '';
    if (/\n/.test(s.trim())) { e.preventDefault(); onMany(s); }
  };
  return html`<form class="adder" onSubmit=${submit}>
    <input type="text" value=${text} onChange=${(e) => setText(e.target.value)} onPaste=${onPaste} placeholder="買うものを足す(例：卵)" aria-label="買うものを足す" enterkeyhint="done" />
    <button class="btn primary" disabled=${adding || !p}>追加</button>
    ${p && p.list !== list && html`<span class="fine adder-opt">→ ${SHORT[p.list] || p.list}に入れます(${p.why})</span>`}
  </form>`;
}

function Done({ items, rowProps, label = '完了', id }) {
  const [limit, setLimit] = useState(20);
  if (!items.length) return null;
  return html`<${Group} id=${'fin:' + id} label=${label} count=${items.length} open=${false} color="var(--ok)">
    <div class="list">${items.slice(0, limit).map((x) => html`<${Row} key=${x.id} x=${x} ...${rowProps} />`)}
      ${items.length > limit && html`<button type="button" class="morebar" onClick=${() => setLimit(limit + 30)}>もっと見る(あと${items.length - limit}件)</button>`}</div><//>`;
}

/* ---- 買い物(食材・日用品・本・欲しいもの)。店で片手で使えるように大きく。前に買ったものはワンタップで足せる ---- */
function Shopping({ s, t, rowProps, toast, onMany, which, setWhich }) {
  const lists = which && SHOP.includes(which) ? [which] : SHOP;
  const mine = (x) => lists.includes(x.list) && x.status !== '取り消し';
  const open = s.tasks.filter((x) => mine(x) && x.status !== '完了').sort((a, b) => SHOP.indexOf(a.list) - SHOP.indexOf(b.list) || a.title.localeCompare(b.title, 'ja'));
  const done = s.tasks.filter((x) => mine(x) && x.status === '完了').sort((a, b) => String(b.completed_jst || '').localeCompare(String(a.completed_jst || '')));
  // よく買うもの: 買ったことがあって、いまは入っていないもの(回数の多い順)
  const again = useMemo(() => {
    const openNames = new Set(open.map((x) => x.title));
    const m = new Map();
    done.forEach((x) => { if (ONCE.includes(x.list) || openNames.has(x.title)) return; const k = x.title; const o = m.get(k) || { x, n: 0 }; o.n += 1; m.set(k, o); });
    return [...m.values()].sort((a, b) => b.n - a.n).slice(0, 14).map((o) => o.x);
  }, [s.tasks, which]);
  const reAdd = async (x) => {
    try { const d = await store.add({ list_name: x.list, title: x.title }); toast({ text: d.queued ? `端末にためました：${x.title}` : d.dup ? `もう入っています：${x.title}` : `足しました：${x.title}` }); } catch (e) { toast({ text: e.message }); }
  };
  return html`<div>
    <div class="seg shop" role="group" aria-label="買い物の種類">${[['', 'すべて'], ...SHOP.map((l) => [l, l])].map(([k, l]) => { const n = s.tasks.filter((x) => isOpen(x) && (k ? x.list === k : SHOP.includes(x.list))).length; return html`<button type="button" key=${k} class=${which === k ? 'on' : ''} aria-pressed=${which === k} onClick=${() => setWhich(k)}>${l}${n > 0 && html`<small class="num"> ${n}</small>`}</button>`; })}</div>
    <${Adder} list=${lists[0]} lists=${lists} t=${t} toast=${toast} tasks=${s.tasks} onMany=${onMany} />
    ${again.length > 0 && html`<div class="again"><span class="lbl">前に買ったもの(押すと足す)</span><div class="chips wrap">${again.map((x) => html`<button type="button" key=${x.id} class="chip" style=${{ '--tc': LIST_COLOR[x.list] }} onClick=${() => reAdd(x)}>＋${x.title}</button>`)}</div></div>`}
    ${which === '' ? SHOP.map((l) => { const xs = open.filter((x) => x.list === l); return xs.length ? html`<${Group} key=${l} id=${'shop:' + l} label=${l} count=${xs.length} color=${LIST_COLOR[l]}>
        <div class="list">${xs.map((x) => html`<${Row} key=${x.id} x=${x} ...${rowProps} />`)}</div><//>` : null; })
      : html`<div class="list">${open.map((x) => html`<${Row} key=${x.id} x=${x} ...${rowProps} />`)}</div>`}
    ${!open.length && (s.loading && !s.tasks.length ? html`<${Skeleton} />` : html`<${Empty} s=${s} text="買うものはありません。上の欄から足せます。" />`)}
    <p class="fine">丸を押すと「買った」、×は買わないことにしたとき。題を押すと直せます。</p>
    <${Done} items=${done} rowProps=${rowProps} label="買った" id="shop" />
  </div>`;
}

/* ---- 掃除(v9): やった日から周期を数えて次回が決まる。きれい度メーター(Tody 風)・場所ごと ---- */
function Meter({ r, wide }) {
  const lv = dirtLevel(r);
  return html`<span class=${'meter lv-' + lv + (wide ? ' wide' : '')} role="img" aria-label=${DIRT_JA[lv]}><i style=${{ width: Math.min(100, Math.max(4, r * 100)) + '%' }}></i></span>`;
}
function CleanRow({ c, t, onToggle, onOpen }) {
  const ref = useRef(null);
  const { x, r, last } = c;
  const lv = dirtLevel(r);
  return html`<div class="todo clean" ref=${ref} style=${{ '--lc': 'var(--l-clean)' }}>
    <button type="button" class="check" onClick=${(e) => pressCheck(e.currentTarget, () => onToggle(x))} aria-label=${`「${x.title}」を今日やったにする`}><i>✓</i></button>
    <button type="button" class="todo-body" onClick=${() => onOpen(x.id, ref.current)}>
      <span class="ttl">${x.title}</span>
      <${Meter} r=${r} />
      <span class="tags">
        ${x.due && html`<${DueTag} due=${x.due} t=${t} prefix="次回 " />`}
        ${x.repeat_every ? html`<span class="tag">${everyJa(x)}</span>` : html`<span class="tag c" style=${{ '--c': 'var(--d-tmr)' }}>周期なし</span>`}
        ${last && html`<span class="fine">前回 ${dateShort(last).replace(/（.）/, '')}・${daysBetween(last, t)}日前</span>`}
        ${x.unsent && html`<span class="tag c" style=${{ '--c': 'var(--d-tmr)' }}>未送信</span>`}
      </span>
    </button>
    <div class="side"><span class=${'dirt lv-' + lv}>${DIRT_JA[lv]}</span></div>
  </div>`;
}
function Cleaning({ s, t, rowProps }) {
  const box = useRef(null);
  useGrow(box, '.meter i', growX);
  const [mode, setMode] = useState(lsGet('hub:clean:mode') || 'due');
  useEffect(() => lsSet('hub:clean:mode', mode), [mode]);
  const last = useMemo(() => lastDoneMap(s.tasks), [s.tasks]);
  const open = s.tasks.filter((x) => x.list === '掃除' && isOpen(x));
  const rows = open.map((x) => ({ x, r: dirt(x, t, last.get(x.title)), last: last.get(x.title) }))
    .sort((a, b) => String(a.x.due || '9999').localeCompare(String(b.x.due || '9999')) || b.r - a.r);
  const done = s.tasks.filter((x) => x.list === '掃除' && x.status === '完了').sort((a, b) => String(b.completed_jst || '').localeCompare(String(a.completed_jst || '')));
  const score = rows.length ? Math.round((rows.reduce((a, c) => a + (1 - Math.min(1, c.r)), 0) / rows.length) * 100) : 100;
  const due = rows.filter((c) => c.x.due && c.x.due <= t);
  const week = rows.filter((c) => c.x.due && c.x.due > t && daysBetween(t, c.x.due) <= 6);
  const thisMonth = done.filter((x) => (x.completed_jst || '').slice(0, 7) === t.slice(0, 7)).length;
  const noRep = rows.filter((c) => !c.x.repeat_every).length;
  const rowsOf = (cs) => html`<div class="list">${cs.map((c) => html`<${CleanRow} key=${c.x.id} c=${c} t=${t} onToggle=${rowProps.onToggle} onOpen=${rowProps.onOpen} />`)}</div>`;
  const groups = mode === 'area'
    ? AREA_ORDER.map((a) => [a, rows.filter((c) => areaOf(c.x.title) === a)]).filter(([, cs]) => cs.length)
    : [['やりどき', due, 'var(--d-late)'], ['今週', week, 'var(--d-tmr)'], ['それ以降', rows.filter((c) => !due.includes(c) && !week.includes(c)), 'var(--d-later)']].filter(([, cs]) => cs.length);
  return html`<div class="tracked" ref=${box}>
    <section class="card cleanmini">
      <span>きれい度 <b><${Num} v=${rows.length ? score : null} fmt=${(x) => `${Math.round(x)}%`} /></b></span><${Meter} r=${1 - score / 100} wide=${true} />
      <span class="fine">やりどき${due.length}・今週${week.length}・今月${thisMonth}</span>
    </section>
    ${noRep > 0 && html`<a class="linkbar" href="#/cycle"><span>周期が決まっていない掃除 ${noRep}件</span><span>決める ›</span></a>`}
    <div class="seg" role="group" aria-label="並べ方">${[['due', '次回が近い順'], ['area', '場所ごと']].map(([k, l]) => html`<button type="button" key=${k} class=${mode === k ? 'on' : ''} aria-pressed=${mode === k} onClick=${() => setMode(k)}>${l}</button>`)}</div>
    ${groups.map(([g, cs, c]) => {
      const avg = cs.reduce((a, x) => a + Math.min(1, x.r), 0) / cs.length;
      return html`<${Group} key=${mode + ':' + g} id=${'clean:' + mode + ':' + g} label=${g} count=${cs.length} color=${c || 'var(--l-clean)'} right=${mode === 'area' && html`<span class="grp-meter"><${Meter} r=${avg} /></span>`}>
        ${rowsOf(cs)}<//>`;
    })}
    ${!rows.length && (s.loading && !s.tasks.length ? html`<${Skeleton} />` : html`<${Empty} s=${s} text="掃除の予定はありません。右下の＋で「毎週 トイレ掃除」のように足せます。" />`)}
    <${Done} items=${done} rowProps=${rowProps} label="やった記録" id="clean" />
    <a class="linkbar" href="#/cycle"><span>周期の設定</span><span>まとめて直す ›</span></a>
  </div>`;
}

/* ---- 探す: 全部のリストから(終わったものも) ---- */
const nrm = (v) => String(v || '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/\s/g, '');
function Search({ s, t, rowProps, onJob, onClose }) {
  const [q, setQ] = useState('');
  const ref = useRef(null);
  useLayoutEffect(() => ref.current?.focus({ preventScroll: true }), []);
  const k = nrm(q);
  const hits = k ? s.tasks.filter((x) => x.status !== '取り消し' && nrm(x.title + (x.notes || '') + (x.subs || []).map((i) => i.t).join('')).includes(k))
    .sort((a, b) => (a.status === '完了') - (b.status === '完了') || String(a.due || '9999').localeCompare(String(b.due || '9999'))).slice(0, 60) : [];
  const jobs = k ? s.jobs.filter((j) => nrm(j.title).includes(k) || nrm(j.notes).includes(k)) : [];
  return html`<${Sheet} title="探す" onClose=${onClose}>
    <label class="searchbox"><${Icon} name="search" size=${18} /><input ref=${ref} type="search" value=${q} onChange=${(e) => setQ(e.target.value)} placeholder="題やメモの言葉で探す" aria-label="ToDoを探す" enterkeyhint="search" /></label>
    ${!k && html`<p class="muted">全部のリストと、終わったものから探します。</p>`}
    ${k && html`<p class="fine" role="status">${hits.length + jobs.length}件</p>`}
    ${jobs.length > 0 && html`<div class="list">${jobs.map((j) => html`<button type="button" class="todo one wide" key=${j.id} style=${{ '--lc': 'var(--l-job)' }} onClick=${(e) => onJob(j.id, e.currentTarget)}><span class="todo-body pad"><span class="ttl">${j.title}</span><span class="tag c" style=${{ '--c': 'var(--l-job)' }}>就活</span><${DueTag} due=${j.due} t=${t} /></span></button>`)}</div>`}
    ${hits.length > 0 && html`<div class="list">${hits.map((x) => html`<${Row} key=${x.id} x=${x} ...${rowProps} showList=${true} />`)}</div>`}
    ${k && !hits.length && !jobs.length && html`<${Empty} s=${s} text="見つかりませんでした。" />`}
  <//>`;
}

export function TodoTab({ section = 'today', page = '' }) {
  const [s, h] = useStores();
  const q = useOutbox();
  const real = today();
  const t = morningDay(real); // 夜中3時までは前の日
  const prefs = usePrefs();
  syncLists(prefs);
  const hidden = prefs.hidden_lists || [];
  const shown = orderOf(prefs).filter((k) => listViews().includes(k) && !hidden.includes(k));
  // 画面は URL で決まる
  const view = section === 'shop' ? '買い物' : section === 'clean' ? '掃除' : section === 'job' ? '就活'
    : section === 'list' ? (listViews().find((k) => LIST_SLUG[k] === page) || shown.find((k) => k === lsGet('hub:todo:list')) || shown[0] || 'To Doリスト')
    : section;
  const [which, setWhich0] = useState(() => (SHOP.includes(lsGet('hub:todo:shop')) ? lsGet('hub:todo:shop') : ''));
  const setWhich = (v) => { setWhich0(v); lsSet('hub:todo:shop', v || null); };
  const pan = useRef(0), panel = useRef(null);
  // しまったリストも、直接開いたときはタブに出す
  const views = orderOf(prefs).filter((k) => listViews().includes(k) && (shown.includes(k) || k === view));
  const setView = (v) => {
    if (SHOP.includes(v)) { setWhich(v); v = '買い物'; }
    if (v === view) return;
    const a = views.indexOf(view), b = views.indexOf(v);
    pan.current = a >= 0 && b >= 0 ? Math.sign(b - a) : 0; // リストの切り替えは、並び順の向きから入る(Pan)
    location.hash = hashOf(v);
  };
  useLayoutEffect(() => {
    if (pan.current) anim(panel.current, [{ transform: `translateX(${pan.current * 36}%)`, opacity: 0.2 }, { transform: 'none', opacity: 1 }], MS.pan);
    pan.current = 0;
  }, [view]);
  const [openT, setOpenT] = useState(null); // { id, el, from }
  const [dueId, setDueId] = useState(null);
  const [jobO, setJobO] = useState(null);
  const [quick, setQuick] = useState(null); // null か { seed, due }
  const [finding, setFinding] = useState(false);
  const [sweeping, setSweeping] = useState(false);
  const [toast, toastView] = useToast();
  useEffect(() => { if (section === 'list') lsSet('hub:todo:list', view); }, [view]);
  // #/today/add(ホーム画面のショートカット)は、そのまま足す画面を開く
  useEffect(() => { if (page === 'add') { window.history.replaceState(null, '', `#/${section}`); setQuick({}); } }, [section, page]);
  const bad = (e) => toast({ text: e.message });

  const toggle = async (x, doneOn) => {
    const before = x.status;
    const d = doneOn || t;
    try {
      if (before === '完了') {
        if (!await confirmBox({ title: '未完了に戻しますか?', text: `「${x.title}」を、まだ終わっていないものに戻します。`, ok: '戻す' })) return;
        await store.change(x.id, { status: '未着手' });
        toast({ text: `未完了に戻しました：${x.title}`, undo: () => store.change(x.id, { status: '完了', done_on: (x.completed_jst || t).slice(0, 10) }).catch(bad) });
        return;
      }
      const r = await store.change(x.id, { status: '完了', done_on: d });
      const nx = x.repeat_every && nextAfter(x, d);
      toast({ text: `${isShop(x.list) ? '買った' : x.list === '掃除' ? 'やった' : '完了'}：${x.title}${nx ? `。次回は${dateShort(nx)}（${d === t ? '今日' : dateShort(d)}から${laterJa(x)}）` : ''}${r === null ? '（未送信）' : ''}`,
        undo: () => store.change(x.id, { status: before }).catch(bad) });
    } catch (e) { bad(e); }
  };
  const snooze = async (x) => {
    const before = x.due;
    try {
      await store.change(x.id, { due: addDays(t, 1) });
      toast({ text: `明日に回しました：${x.title}`, undo: () => store.change(x.id, { due: before || '' }).catch(bad) });
    } catch (e) { bad(e); }
  };
  // 消しても記録はデータベースに残るので、下の「取り消し」で戻せる
  const remove = async (x) => {
    const before = x.status;
    try {
      const r = await store.change(x.id, { status: '取り消し' });
      toast({ text: `消しました：${x.title}${r === null ? '（未送信）' : ''}`, undo: () => store.change(x.id, { status: before }).catch(bad) });
    } catch (e) { bad(e); }
  };
  const pull = async (x) => {
    try { await store.change(x.id, { due: t }); toast({ text: `今日やることに入れました：${x.title}`, undo: () => store.change(x.id, { due: '' }).catch(bad) }); } catch (e) { bad(e); }
  };
  const openTask = (id, el, from) => setOpenT({ id, el, from });
  const rowProps = { t, onOpen: openTask, onToggle: toggle, onSnooze: snooze, onRemove: remove, onPull: pull, onDue: setDueId, toast };
  const openJob = (id, el) => setJobO({ id, el, from: finding ? '探す' : view === 'today' ? 'きょう' : '就活' });
  const find = (id) => id && s.tasks.find((x) => x.id === id || x.id === outbox.realId(id));
  const open = s.tasks.filter(isOpen);
  const count = (k) => (k === '就活' ? s.jobs.length : open.filter((x) => (k === '買い物' ? isShop(x.list) : x.list === k)).length);
  const hot = (id) => open.some((x) => x.list === id && x.due && x.due <= t);
  const total = view === 'today' ? todayCount(s, h, prefs, t, real) : 0;
  const editing = openT && find(openT.id), dueing = find(dueId);
  const job = jobO && s.jobs.find((j) => j.id === jobO.id);
  // ＋で足すときの初めのリスト: 開いているリスト(買い物は選んでいる種類)
  const defList = view === '買い物' ? which || '食材' : addLists().includes(view) ? view : 'To Doリスト';
  const unsent = q.filter((x) => x.kind.startsWith('todo')).length;
  const reload = () => { store.load(); health.load(); };
  const jump = orderOf(prefs).flatMap((k) => [{ v: k, l: LISTS[k][0], color: LISTS[k][1] || LIST_COLOR[k], sub: count(k) || '' }, ...(k === '買い物' ? SHOP.map((l) => ({ v: l, l: `　${l}`, color: LIST_COLOR[l], sub: count(l) || '' })) : [])]);

  return html`<div class="page">
    <header class="top">
      ${section === 'today' ? html`<h1>${dateShort(t).replace(/（(.)）/, '($1)')}<small>${s.loading && !s.tasks.length ? '読み込み中' : total ? `あと${total}件` : 'ぜんぶ終わり'}</small></h1>`
        : SUB[section] ? html`<div class="grow"><h1 class="sr">${SUB[section]}</h1><${Crumbs} items=${[['きょう', '#/today']]} here=${SUB[section]} /></div>`
          : html`<h1><span class="sr">${LISTS[view][0]}</span><${Pulldown} look="title" label="リストを選ぶ" value=${view} text=${LISTS[view][0]} options=${jump} onChange=${setView} min=${240} /></h1>`}
      <button type="button" class="iconbtn" onClick=${() => setFinding(true)} aria-label="ToDoを探す"><${Icon} name="search" size=${20} /></button>
      <button type="button" class=${'iconbtn' + (s.loading ? ' spin' : '')} onClick=${reload} aria-label="読み込み直す"><${Icon} name="reload" size=${20} /></button>
      <${MenuButton} /></header>
    ${unsent > 0 && html`<div class="notice row warnbar"><span class="grow">未送信 ${unsent}件。つながると自動で送ります</span><button type="button" class="btn small" onClick=${() => outbox.flush().then(() => store.load())}>いま送る</button></div>`}
    ${s.error && html`<${ErrorBox} text=${`${s.error}${s.syncedAt && !/端末/.test(s.error) ? `（${dateShort(s.syncedAt.slice(0, 10))}の控えを表示中）` : ''}`} busy=${s.loading} onRetry=${reload}>${s.error === '合言葉がちがいます' && html` <a class="link" href="#/settings">設定で入れ直す</a>`}<//>`}
    ${section === 'list' && html`<div class="subtabs" role="tablist">${views.map((id) => html`<button type="button" key=${id} role="tab" aria-selected=${view === id} class=${view === id ? 'on' : ''}
      style=${{ '--sc': LISTS[id][1] || LIST_COLOR[id] }} onClick=${() => setView(id)}>${LISTS[id][0]}${count(id) > 0 && html`<span class=${'n num' + (hot(id) && view !== id ? ' hot' : '')}>${count(id)}</span>`}</button>`)}
      <a class="sort" href="#/lists">編集</a></div>`}
    ${view === '買い物' && which && html`<${Crumbs} items=${[['買い物', () => setWhich('')]]} here=${which} />`}

    <div class="panel" ref=${panel}>
    ${view === 'today' && html`<${Today} s=${s} h=${h} t=${t} real=${real} rowProps=${rowProps} go=${setView} toast=${toast} onJob=${openJob} total=${total} onSweep=${() => setSweeping(true)}
      onTask=${(x, el, name) => openTask(x.id, el, [['きょう', 2], [name, 1]])} onAdd=${(d) => setQuick({ due: d })} />`}
    ${view === '買い物' && html`<${Shopping} s=${s} t=${t} rowProps=${rowProps} toast=${toast} which=${which} setWhich=${setWhich} onMany=${(x) => setQuick({ seed: x })} />`}
    ${view === '掃除' && html`<${Cleaning} s=${s} t=${t} rowProps=${rowProps} />`}
    ${view === '就活' && html`<${Jobs} loaded=${s} jobs=${s.jobs} events=${s.events} t=${real} loading=${s.loading} toast=${toast} onJob=${openJob} />`}
    ${view === 'overview' && html`<${Overview} s=${s} h=${h} t=${t} real=${real} go=${setView} onSweep=${() => setSweeping(true)} />`}
    ${view === 'done' && html`<${DonePage} s=${s} rowProps=${rowProps} />`}
    ${view === 'cycle' && html`<${CyclePage} s=${s} toast=${toast} />`}
    ${view === 'lists' && html`<${ListsPage} s=${s} toast=${toast} />`}
    ${section === 'list' && html`<${ListView} key=${view} s=${s} view=${view} t=${t} rowProps=${rowProps} onAdd=${() => setQuick({})} />`}
    </div>
    ${!['就活', 'overview', 'done', 'lists'].includes(view) && html`<button type="button" class="fab" onClick=${() => setQuick({})} aria-label="すばやく足す"><${Icon} name="plus" size=${26} /></button>`}
    ${finding && html`<${Search} s=${s} t=${t} onJob=${openJob} rowProps=${{ ...rowProps, onOpen: (id, el) => openTask(id, el, [['探す', 1]]) }} onClose=${() => setFinding(false)} />`}
    ${sweeping && html`<${Sweep} items=${lateItems(s, t, real)} t=${t} real=${real} toast=${toast} onClose=${() => setSweeping(false)} />`}
    ${editing && html`<${Detail} key=${openT.id} x=${editing} origin=${openT.el} from=${openT.from} t=${t} onClose=${() => setOpenT(null)} toast=${toast} onDone=${toggle} onRemove=${remove} />`}
    ${dueing && html`<${DueSheet} key=${dueId} x=${dueing} t=${t} toast=${toast} onClose=${() => setDueId(null)} />`}
    ${job && html`<${JobSheet} key=${job.id} j=${job} t=${real} origin=${jobO.el} from=${jobO.from} toast=${toast} onClose=${() => setJobO(null)} />`}
    ${quick && html`<${QuickAdd} t=${t} def=${defList} tasks=${s.tasks} seed=${quick.seed} seedDue=${quick.due ?? null} toast=${toast} onClose=${() => setQuick(null)} />`}
    ${toastView}
  </div>`;
}
