// 進捗管理の本体。きょう(#/today)・リスト(#/list)・就活(#/job)・買い物(#/shop)・掃除(#/clean)と、
// メニューから開く 全体(#/overview)・完了したもの(#/done)・周期の設定(#/cycle)・リストの編集(#/lists) を section で切り替える
// どの画面でも右下の「＋」から1行で追加できる(就活だけは締切の追加)。押したらすぐ画面に出て、電波がなくても端末にためる
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { html, today, daysBetween, dateShort, addDays, lsGet, lsSet, lsJson, useToast, DUE_GROUPS, DueText, dueClass } from '../core.js';
import { usePrefs } from '../prefs.js';
import { Icon } from '../icons.js';
import { Sheet, Group, Pulldown, Crumbs, Skeleton, Empty, ErrorBox, Sure, Go, NavRow, rowClick, useSeen, closeLayers, confirmBox } from '../ui.js';
import { go as anim, pressCheck, MS } from '../motion.js';
import { MenuButton } from '../menu.js';
import * as store from './store.js';
import * as outbox from '../outbox.js';
import * as health from '../health/store.js';
import { Jobs, JobSheet, JobAdd } from './jobs.js';
import { morningDay } from './morning.js';
import { Today, todayCount, lateItems } from './today.js';
import { Timeline, dueNote } from './upcoming.js';
import { Overview } from '../overview.js';
import { DonePage, CyclePage, ListsPage } from './manage.js';
import { Detail, QuickAdd, Sweep, addMany } from './detail.js';
import { addLists, parseLine } from './quick.js';
import { nextAfter, everyJa, laterJa, lastDoneMap, areaOf, AREA_ORDER } from './clean.js';
import { Row, LISTS, LIST_COLOR, LIST_SLUG, SHORT, SHOP, WHO, WHO_JA, PRIORITIES, syncLists, listViews, orderOf, hashOf, isOpen, isShop, prank } from './common.js';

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
const SORTS = [['', '期限順'], ['pri', '優先度順'], ['name', '名前順']];
const NOFILTER = { who: '', due: '', sort: '' };
function useFilter(view) {
  const [all, setAll] = useState(() => lsJson('hub:filter', {}));
  const f = { ...NOFILTER, ...(all[view] || {}) };
  return [f, (patch) => { const n = { ...all, [view]: { ...f, ...patch } }; setAll(n); lsSet('hub:filter', JSON.stringify(n)); }];
}
const fits = (x, f, t) => (!f.who || x.assignee === f.who) && (!f.due || (f.due === 'none' ? !x.due : x.due && (f.due === 'late' ? x.due < t : f.due === 'today' ? x.due <= t : daysBetween(t, x.due) <= 7)));

// 期限切れ・今日 → この先は日ごと・月ごと → 期限なし
function Grouped({ items, t, rowProps, scope }) {
  const by = new Map(DUE_GROUPS.map(([k]) => [k, []]));
  items.forEach((x) => by.get(dueClass(x.due, t)).push(x));
  const one = ([k, l]) => by.get(k).length > 0 && html`<${Group} key=${`${scope}:${k}`} id=${`due20:${scope}:${k}`} label=${l} count=${by.get(k).length} color=${k === 'late' ? 'var(--d-late)' : ''} open=${!!k || by.get(k).length === items.length}>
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
  const loading = s.loading && !s.tasks.length;
  const seen = useSeen('list:' + view, !loading && !!s.syncedAt, items.length, 5, 9);
  const flat = (xs) => html`<div class="list">${xs.map((x) => html`<${Row} key=${x.id} x=${x} ...${rowProps} />`)}</div>`;
  return html`<div class="tracked">
    <div class="filters1" role="group" aria-label="絞り込みと並び">
      <${Pulldown} look="chip" label="担当" value=${f.who} on=${!!f.who} onChange=${(v) => setF({ who: v })} options=${[['', '全員'], ...WHO].map(([v, l]) => ({ v, l, sub: cnt({ who: v }) }))} />
      <${Pulldown} look="chip" label="期限" value=${f.due} on=${!!f.due} onChange=${(v) => setF({ due: v })} options=${DUES.map(([v, l]) => ({ v, l, sub: cnt({ due: v }) }))} />
      <${Pulldown} look="chip" label="並び" value=${f.sort} on=${!!f.sort} onChange=${(v) => setF({ sort: v })} options=${SORTS.map(([v, l]) => ({ v, l }))} /></div>
    ${on && html`<div class="notice row"><span class="grow">${[f.who && `担当 ${WHO_JA[f.who]}`, f.due && DUES.find(([v]) => v === f.due)[1]].filter(Boolean).join('・')} で絞り込み中（${items.length}/${open.length}件）</span><button type="button" class="btn small" onClick=${clear}>外す</button></div>`}
    ${hiddenLate > 0 && html`<div class="list"><${NavRow} late=${true} onClick=${clear} label=${`ほかに期限切れ${hiddenLate}件`} /></div>`}
    ${loading ? html`<${Skeleton} n=${seen} head=${true} />`
      : !items.length ? (on ? html`<${Empty} s=${s} text="当てはまるものはありません。" act="絞り込みを外す" onAct=${clear} />` : html`<${Empty} s=${s} text="残っているものはありません。" act="追加" onAct=${onAdd} />`)
        : f.sort === 'pri' ? PRIORITIES.map(([v, l]) => { const xs = items.filter((x) => (x.priority || '') === v); return xs.length > 0 && html`<${Group} key=${v} id=${`pri:${view}:${v}`} label=${`優先度 ${l}`} count=${xs.length}>${flat(xs)}<//>`; })
          : f.sort === 'name' ? flat(items) : html`<${Grouped} scope=${view} items=${items} t=${t} rowProps=${rowProps} />`}
    <${Done} items=${done} rowProps=${rowProps} id=${view} />
  </div>`;
}

// 買い物の一覧の上の入力欄。改行入りを貼ると、まとめて追加する画面へ。打ちかけは端末に残る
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
    <input type="text" value=${text} onChange=${(e) => setText(e.target.value)} onPaste=${onPaste} placeholder="買うもの(例：卵)" aria-label="追加する買うもの" enterkeyhint="done" />
    <button class="btn primary" disabled=${adding || !p}>追加</button>
    <span class="fine adder-opt" role="status">${p ? `${SHORT[p.list] || p.list}に入れます${p.why ? `(${p.why})` : ''}` : ''}</span>
  </form>`;
}

function Done({ items, rowProps, label = '完了', id }) {
  const [limit, setLimit] = useState(20);
  if (!items.length) return null;
  return html`<${Group} id=${'fin:' + id} label=${label} count=${items.length} open=${false}>
    <div class="list">${items.slice(0, limit).map((x) => html`<${Row} key=${x.id} x=${x} ...${rowProps} />`)}
      ${items.length > limit && html`<button type="button" class="morebar" onClick=${() => setLimit(limit + 30)}>${`あと${items.length - limit}件を表示`}</button>`}</div><//>`;
}

/* ---- 買い物(食材・日用品・本・欲しいもの)。店で片手で使えるように大きく。前に買ったものは1回押すと追加 ---- */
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
    try { const d = await store.add({ list_name: x.list, title: x.title }); toast({ text: d.queued ? `端末にためました：${x.title}` : d.dup ? `もう入っています：${x.title}` : `追加しました：${x.title}` }); } catch (e) { toast({ text: e.message }); }
  };
  const loading = s.loading && !s.tasks.length;
  const seen = useSeen('shop:' + which, !loading && !!s.syncedAt, open.length, 5, 9);
  return html`<div>
    <div class="seg shop" role="group" aria-label="買い物の種類">${[['', 'すべて'], ...SHOP.map((l) => [l, l])].map(([k, l]) => { const n = s.tasks.filter((x) => isOpen(x) && (k ? x.list === k : SHOP.includes(x.list))).length; return html`<button type="button" key=${k} class=${which === k ? 'on' : ''} aria-pressed=${which === k} onClick=${() => setWhich(k)}>${l}${n > 0 && html`<small class="num"> ${n}</small>`}</button>`; })}</div>
    <${Adder} list=${lists[0]} lists=${lists} t=${t} toast=${toast} tasks=${s.tasks} onMany=${onMany} />
    ${again.length > 0 && html`<div class="again"><span class="lbl">前に買ったもの</span><div class="chips wrap">${again.map((x) => html`<button type="button" key=${x.id} class="chip" style=${{ '--tc': LIST_COLOR[x.list] }} onClick=${() => reAdd(x)}>＋${x.title}</button>`)}</div></div>`}
    ${which === '' ? SHOP.map((l) => { const xs = open.filter((x) => x.list === l); return xs.length ? html`<${Group} key=${l} id=${'shop:' + l} label=${l} count=${xs.length}>
        <div class="list">${xs.map((x) => html`<${Row} key=${x.id} x=${x} ...${rowProps} />`)}</div><//>` : null; })
      : open.length > 0 && html`<div class="list">${open.map((x) => html`<${Row} key=${x.id} x=${x} ...${rowProps} />`)}</div>`}
    ${!open.length && (loading ? html`<${Skeleton} n=${seen} head=${!which} />` : html`<${Empty} s=${s} text="買うものはありません。" />`)}
    <${Done} items=${done} rowProps=${rowProps} label="買った" id="shop" />
  </div>`;
}

/* ---- 掃除(v9): やった日から周期を数えて次回が決まる。次回が近い順か、場所ごと ---- */
function CleanRow({ x, last, t, onToggle, onOpen }) {
  const ref = useRef(null);
  const open = () => onOpen(x.id, ref.current);
  const n = x.due ? daysBetween(t, x.due) : null;
  const say = [n > 0 && `${n === 1 ? '明日' : dateShort(x.due)}${n > 1 && n <= 6 ? `・あと${n}日` : ''}`, everyJa(x), last && `前回 ${dateShort(last).replace(/（.）/, '')}（${daysBetween(last, t) ? `${daysBetween(last, t)}日前` : '今日'}）`].filter(Boolean).join('・');
  return html`<div class="todo two2 clean" ref=${ref} style=${{ '--lc': 'var(--l-clean)' }} onClick=${rowClick(open)}>
    <button type="button" class="check" onClick=${(e) => pressCheck(e.currentTarget, () => onToggle(x))} aria-label=${`「${x.title}」を今日やったにする`}><i>✓</i></button>
    <button type="button" class="todo-body" onClick=${open}><span class="ttl">${x.title}</span>
      <small class="meta">${n != null && n <= 0 && html`<${DueText} due=${x.due} t=${t} />`}${!x.repeat_every && html`<span class="wait">周期が未設定</span>`}${x.unsent && html`<span class="wait">未送信</span>`}<span>${say}</span></small></button>
    <${Go} /></div>`;
}
function Cleaning({ s, t, rowProps, onAdd }) {
  const [mode, setMode] = useState(lsGet('hub:clean:mode') || 'due');
  useEffect(() => lsSet('hub:clean:mode', mode), [mode]);
  const last = useMemo(() => lastDoneMap(s.tasks), [s.tasks]);
  const rows = s.tasks.filter((x) => x.list === '掃除' && isOpen(x))
    .sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')) || a.title.localeCompare(b.title, 'ja'));
  const done = s.tasks.filter((x) => x.list === '掃除' && x.status === '完了').sort((a, b) => String(b.completed_jst || '').localeCompare(String(a.completed_jst || '')));
  const due = rows.filter((x) => x.due && x.due <= t);
  const week = rows.filter((x) => x.due && x.due > t && daysBetween(t, x.due) <= 6);
  const noRep = rows.filter((x) => !x.repeat_every).length;
  const loading = s.loading && !s.tasks.length;
  const seen = useSeen('clean', !loading && !!s.syncedAt, rows.length, 6, 8);
  const groups = (mode === 'area' ? AREA_ORDER.map((a) => [a, rows.filter((x) => areaOf(x.title) === a)])
    : [['今日まで', due], ['今週', week], ['それ以降', rows.filter((x) => !due.includes(x) && !week.includes(x))]]).filter(([, xs]) => xs.length);
  return html`<div class="tracked">
    <div class="seg" role="group" aria-label="並べ方">${[['due', '次回が近い順'], ['area', '場所ごと']].map(([k, l]) => html`<button type="button" key=${k} class=${mode === k ? 'on' : ''} aria-pressed=${mode === k} onClick=${() => setMode(k)}>${l}</button>`)}</div>
    ${noRep > 0 && html`<div class="list"><${NavRow} href="#/cycle" label=${`周期が未設定の掃除 ${noRep}件`} /></div>`}
    ${groups.map(([g, xs]) => html`<${Group} key=${mode + ':' + g} id=${'clean:' + mode + ':' + g} label=${g} count=${xs.length}>
      <div class="list">${xs.map((x) => html`<${CleanRow} key=${x.id} x=${x} last=${last.get(x.title)} t=${t} onToggle=${rowProps.onToggle} onOpen=${rowProps.onOpen} />`)}</div><//>`)}
    ${!rows.length && (loading ? html`<${Skeleton} n=${seen} h=${62} two=${true} head=${true} />` : html`<${Empty} s=${s} text="掃除の予定はありません。" act="追加" onAct=${onAdd} />`)}
    <${Done} items=${done} rowProps=${rowProps} label="やった記録" id="clean" />
    <div class="list navs"><${NavRow} href="#/cycle" label="周期の設定" /></div>
  </div>`;
}

/* ---- 探す: 全部のリストから(終わったものも) ---- */
const nrm = (v) => String(v || '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/\s/g, '');
// mem = { q, top }: タスクを開いて戻ったときに、同じ言葉・同じ位置から見られるように覚えておく
function Search({ s, t, rowProps, onJob, onClose, mem, back }) {
  const [q, setQ0] = useState(mem.q || '');
  const setQ = (v) => { mem.q = v; setQ0(v); };
  const [undo, setUndo] = useState(null); // 未完了に戻す前の確認を出している1件
  const ref = useRef(null);
  const body = () => ref.current?.closest('.sheet-body');
  useLayoutEffect(() => { if (back) body()?.scrollTo({ top: mem.top || 0 }); else ref.current?.focus({ preventScroll: true }); }, []);
  const leave = (fn) => (...a) => { mem.top = body()?.scrollTop || 0; fn(...a); };
  const k = nrm(q);
  const hits = k ? s.tasks.filter((x) => x.status !== '取り消し' && nrm(x.title + (x.notes || '') + (x.subs || []).map((i) => i.t).join('')).includes(k))
    .sort((a, b) => (a.status === '完了') - (b.status === '完了') || String(a.due || '9999').localeCompare(String(b.due || '9999'))).slice(0, 60) : [];
  const jobs = k ? s.jobs.filter((j) => nrm(j.title).includes(k) || nrm(j.notes).includes(k)) : [];
  const rp = { ...rowProps, onOpen: leave(rowProps.onOpen), onToggle: (x) => (x.status === '完了' ? setUndo(x.id) : rowProps.onToggle(x)) };
  return html`<${Sheet} title="探す" tall=${true} enter=${!back} onClose=${onClose}>
    <label class="searchbox"><${Icon} name="search" size=${18} /><input ref=${ref} type="search" value=${q} onChange=${(e) => setQ(e.target.value)} placeholder="題やメモの言葉" aria-label="ToDoを探す" enterkeyhint="search" /></label>
    <p class="fine count" role="status">${!k ? '全部のリストと、終わったものから探します。' : hits.length + jobs.length ? `${hits.length + jobs.length}件` : s.syncedAt ? '見つかりませんでした。' : 'まだ読み込めていません。'}</p>
    ${jobs.length > 0 && html`<div class="list">${jobs.map((j) => html`<button type="button" class="navrow" key=${j.id} onClick=${leave(() => onJob(j.id))}><span class="grow ttl1">${j.title}</span><span class="m">就活</span><${DueText} due=${j.due} t=${t} /><${Go} /></button>`)}</div>`}
    ${hits.length > 0 && html`<div class="list">${hits.map((x) => html`<div key=${x.id} class="wraprow"><${Row} x=${x} ...${rp} showList=${true} />
      ${undo === x.id && x.status === '完了' && html`<${Sure} text="まだ終わっていないものに戻しますか？" ok="戻す" onCancel=${() => setUndo(null)} onOk=${() => { setUndo(null); rowProps.onToggle(x, null, true); }} />`}</div>`)}</div>`}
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
  const [openT, setOpenT] = useState(null); // { id, el, from, still }。still = 開いていた窓の中身が切り替わったように出す(sheet / zoom)
  const [jobO, setJobO] = useState(null);
  const [quick, setQuick] = useState(null); // null か { seed, due }
  const [finding, setFinding] = useState(null); // null か { q, top, back }
  const [sweeping, setSweeping] = useState(false);
  const [toast, toastView] = useToast();
  useEffect(() => { if (section === 'list') lsSet('hub:todo:list', view); }, [view]);
  // #/today/add(ホーム画面のショートカット)は、そのまま追加の画面を開く
  useEffect(() => { if (page === 'add') { window.history.replaceState(null, '', `#/${section}`); setQuick({}); } }, [section, page]);
  const bad = (e) => toast({ text: e.message });

  const toggle = async (x, doneOn, sure) => {
    const before = x.status;
    const d = doneOn || t;
    try {
      if (before === '完了') {
        if (!sure && !await confirmBox({ title: '未完了に戻しますか?', text: `「${x.title}」を、まだ終わっていないものに戻します。`, ok: '戻す' })) return;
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
  const openTask = (id, el, from, still) => setOpenT({ id, el, from, still });
  const openFound = (id) => { finding.back = true; openTask(id, null, [['探す', () => closeLayers(1)]], 'sheet'); };
  const rowProps = { t, onOpen: openTask, onToggle: toggle, onSnooze: snooze, onRemove: remove, onPull: pull, toast };
  const openJob = (id, el) => { if (finding) finding.back = true; setJobO({ id, el, still: !!finding, from: finding ? '探す' : view === 'today' ? 'きょう' : '就活' }); };
  const find = (id) => id && s.tasks.find((x) => x.id === id || x.id === outbox.realId(id));
  const open = s.tasks.filter(isOpen);
  const count = (k) => (k === '就活' ? s.jobs.length : open.filter((x) => (k === '買い物' ? isShop(x.list) : x.list === k)).length);
  const hot = (id) => open.some((x) => x.list === id && x.due && x.due < t);
  const total = view === 'today' ? todayCount(s, h, prefs, t, real) : 0;
  const editing = openT && find(openT.id);
  const job = jobO && s.jobs.find((j) => j.id === jobO.id);
  // ＋で追加するときの初めのリスト: 開いているリスト(買い物は選んでいる種類)
  const defList = view === '買い物' ? which || '食材' : addLists().includes(view) ? view : 'To Doリスト';
  const unsent = q.filter((x) => x.kind.startsWith('todo')).length;
  const reload = () => { store.load(); health.load(); };
  const jump = orderOf(prefs).flatMap((k) => [{ v: k, l: LISTS[k][0], color: LISTS[k][1] || LIST_COLOR[k], sub: count(k) || '' }, ...(k === '買い物' ? SHOP.map((l) => ({ v: l, l: `　${l}`, color: LIST_COLOR[l], sub: count(l) || '' })) : [])]);

  return html`<div class="page">
    <header class="top">
      ${section === 'today' ? html`<h1 class="day"><small class="num">${dateShort(t)}</small><span class="num">${!s.syncedAt && !s.tasks.length ? (s.loading ? '読み込み中' : '未読み込み') : total ? `残り${total}件` : '残りなし'}</span></h1>`
        : SUB[section] ? html`<div class="grow"><h1 class="sr">${SUB[section]}</h1><${Crumbs} items=${[['きょう', '#/today']]} here=${SUB[section]} /></div>`
          : html`<h1><span class="sr">${LISTS[view][0]}</span><${Pulldown} look="title" label="リストを選ぶ" value=${view} text=${LISTS[view][0]} options=${jump} onChange=${setView} min=${240} /></h1>`}
      <button type="button" class="iconbtn" onClick=${() => setFinding({ q: '', top: 0 })} aria-label="ToDoを探す"><${Icon} name="search" size=${20} /></button>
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
      covered=${!!editing} onTask=${(x, el, name, closeCat) => openTask(x.id, null, [['きょう', () => { closeCat(); closeLayers(1); }], [name, () => closeLayers(1)]], 'zoom')} onAdd=${(d) => setQuick({ due: d })} />`}
    ${view === '買い物' && html`<${Shopping} s=${s} t=${t} rowProps=${rowProps} toast=${toast} which=${which} setWhich=${setWhich} onMany=${(x) => setQuick({ seed: x })} />`}
    ${view === '掃除' && html`<${Cleaning} s=${s} t=${t} rowProps=${rowProps} onAdd=${() => setQuick({})} />`}
    ${view === '就活' && html`<${Jobs} loaded=${s} jobs=${s.jobs} events=${s.events} t=${real} loading=${s.loading} toast=${toast} onJob=${openJob} onAdd=${() => setQuick({ job: true })} />`}
    ${view === 'overview' && html`<${Overview} s=${s} h=${h} t=${t} real=${real} go=${setView} onSweep=${() => setSweeping(true)} />`}
    ${view === 'done' && html`<${DonePage} s=${s} rowProps=${rowProps} />`}
    ${view === 'cycle' && html`<${CyclePage} s=${s} toast=${toast} onAdd=${() => setQuick({})} />`}
    ${view === 'lists' && html`<${ListsPage} s=${s} toast=${toast} />`}
    ${section === 'list' && html`<${ListView} key=${view} s=${s} view=${view} t=${t} rowProps=${rowProps} onAdd=${() => setQuick({})} />`}
    </div>
    ${!['overview', 'done', 'lists'].includes(view) && html`<button type="button" class="fab" onClick=${() => setQuick({ job: view === '就活' })} aria-label=${view === '就活' ? '締切を追加' : '追加'}><${Icon} name="plus" size=${26} /></button>`}
    ${finding && !editing && !job && html`<${Search} s=${s} t=${t} mem=${finding} back=${finding.back} onJob=${openJob} rowProps=${{ ...rowProps, onOpen: openFound }} onClose=${() => setFinding(null)} />`}
    ${sweeping && html`<${Sweep} items=${lateItems(s, t, real)} t=${t} real=${real} toast=${toast} onClose=${() => setSweeping(false)} />`}
    ${editing && html`<${Detail} key=${openT.id} x=${editing} origin=${openT.el} from=${openT.from} still=${openT.still} t=${t} onClose=${() => setOpenT(null)} toast=${toast} onDone=${toggle} onRemove=${remove} />`}
    ${job && html`<${JobSheet} key=${job.id} j=${job} t=${real} origin=${jobO.el} from=${jobO.from} still=${jobO.still} toast=${toast} onClose=${() => setJobO(null)} />`}
    ${quick?.job && html`<${JobAdd} toast=${toast} onClose=${() => setQuick(null)} />`}
    ${quick && !quick.job && html`<${QuickAdd} t=${t} def=${defList} tasks=${s.tasks} seed=${quick.seed} seedDue=${quick.due ?? null} toast=${toast} onClose=${() => setQuick(null)} />`}
    ${toastView}
  </div>`;
}
