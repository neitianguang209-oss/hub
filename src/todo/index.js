// 進捗管理の本体。下のボタンの きょう(#/today)・リスト(#/list: To Do・就活・作る/直す)・買い物(#/shop)・掃除(#/clean) を section で切り替える
// どの画面でも右下の「＋」から1行で足せる(期限・くり返し・リストは文字から読み取る)。押したらすぐ画面に出て、電波がなくても端末にためる
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Ring, html, today, daysBetween, dateShort, dateJa, addDays, lsGet, lsSet, Sheet, useToast, dueClass, dueLabel, DUE_GROUPS, DUE_COLOR, copyText, Fold, Group, LinkList,
} from '../core.js';
import { usePrefs, setPref } from '../prefs.js';
import { MOODS } from '../health/index.js';
import { Icon } from '../icons.js';
import * as store from './store.js';
import * as outbox from '../outbox.js';
import * as health from '../health/store.js';
import { Jobs, JobRow, JobSheet } from './jobs.js';
import { Morning, MorningReview, isMorning, isMorningClean, buildModel, isRest, morningDay } from './morning.js';
import { LIST_SHORT, addLists, setCustomLists, parseText, parseLine, dueChoices } from './quick.js';
import { nextAfter, everyJa, laterJa, lastDoneMap, dirt, dirtLevel, DIRT_JA, areaOf, AREA_ORDER } from './clean.js';

export const todoExport = store.exportData;

// リストごとの色は固定(色だけで見分けられるように)
export const LIST_COLOR = {
  'To Doリスト': 'var(--l-todo)', 就活: 'var(--l-job)', 掃除: 'var(--l-clean)', '作りたい・直したい': 'var(--l-make)',
  欲しいもの: 'var(--l-want)', 食材: 'var(--l-food)', 日用品: 'var(--l-goods)', 本: 'var(--l-book)',
};
const SHORT = LIST_SHORT;
// 下のリスト。「買い物」は 食材・日用品・本・欲しいもの をまとめたもの(データ上のリスト名はそのまま)
const LISTS = { 'To Doリスト': ['To Do'], 就活: ['就活'], 掃除: ['掃除'], 買い物: ['買い物', 'var(--l-food)'], '作りたい・直したい': ['作る・直す'] };
const DEFAULT_ORDER = ['To Doリスト', '就活', '掃除', '買い物', '作りたい・直したい'];
const BUILTIN = Object.keys(LISTS);
const CUSTOM_COLORS = ['#d9775f', '#5f9e8f', '#8a8fd0', '#b39340', '#c56f9d', '#6c9bb8'];
let customs = [];
// 自分で足したリストを、色・URL・選べるリストに反映する(画面を描くたびに呼ぶ)
export function syncLists(p) {
  const next = (p.custom_lists || []).filter((n) => typeof n === 'string' && n && !BUILTIN.includes(n));
  customs.forEach((n) => { delete LISTS[n]; delete LIST_COLOR[n]; delete LIST_SLUG[n]; });
  next.forEach((n, i) => { LISTS[n] = [n]; LIST_COLOR[n] = CUSTOM_COLORS[i % CUSTOM_COLORS.length]; LIST_SLUG[n] = 'c-' + n; });
  customs = next;
  setCustomLists(next);
  return next;
}
export const SHOP = ['食材', '日用品', '本', '欲しいもの'];
// 「前に買ったもの」に出さないリスト(本や欲しいものは、同じものを二度買わない)
const ONCE = ['本', '欲しいもの'];
const orderOf = (p) => { const o = (p.todo_order || []).filter((k) => LISTS[k]); return [...o, ...[...DEFAULT_ORDER, ...customs].filter((k) => !o.includes(k))]; };
// 通知するリスト(全端末共通)。未設定は掃除だけ通知しない
export const NOTIFY_LISTS = [['To Doリスト', 'To Do'], ['就活', '就活'], ['掃除', '掃除'], ['作りたい・直したい', '作る・直す'], ['食材', '食材'], ['日用品', '日用品'], ['本', '本'], ['欲しいもの', '欲しいもの']];
export const notifyOn = (p, l) => { const n = p.notify_lists || {}; return l in n ? n[l] !== false : l !== '掃除'; };
const REPEATS = [['', 'くり返さない'], ['1:day', '毎日'], ['1:week', '毎週'], ['2:week', '2週間ごと'], ['1:month', '毎月'], ['2:month', '2か月ごと'], ['3:month', '3か月ごと'], ['6:month', '半年ごと']];
const repeatKey = (x) => (x.repeat_every ? `${x.repeat_every}:${x.repeat_unit}` : '');
const repeatLabel = (x) => (REPEATS.find(([k]) => k === repeatKey(x))?.[1] || `${x.repeat_every}${{ day: '日', week: '週間', month: 'か月' }[x.repeat_unit]}ごと`);
const repeatFields = (k) => { const [e, u] = k.split(':'); return { repeat_every: e || '', repeat_unit: u || '' }; };
const repeatName = (k) => REPEATS.find(([x]) => x === k)?.[1] || (k ? repeatLabel(repeatFields(k)) : '');
const WHO = ['本人', 'Muse', 'Claude'];
const WHO_JA = { 本人: '自分', Muse: 'Muse', Claude: 'Claude' };
const STATUSES = ['未着手', '依頼中', '確認待ち', '完了'];
const isOpen = (x) => x.status !== '完了' && x.status !== '取り消し';
const copyBody = (x) => (x.notes ? `${x.title}\n\n${x.notes}` : x.title);
const isShop = (l) => SHOP.includes(l);
// 買い物と「朝」(朝のことの枠で出す分)は、今日やること・期限切れ・数には入れない
const offToday = (l) => isShop(l) || l === '朝';
// URL の #/list/〇〇 の名前と、リスト
const LIST_SLUG = { 'To Doリスト': 'todo', 就活: 'job', '作りたい・直したい': 'make' };
const listViews = () => Object.keys(LIST_SLUG);
const MOOD_JA = Object.fromEntries(MOODS);
const TITLE = { today: 'きょう', list: 'リスト', shop: '買い物', clean: '掃除' };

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

function DueTag({ due, t, prefix = '' }) {
  if (!due) return null;
  return html`<span class=${'tag c due ' + dueClass(due, t)}>${prefix}${dueLabel(due, t)}</span>`;
}

// 右端の「消す」。完了(買った)とは別で、やらない・買わないものを一覧から外す
function DelButton({ x, onRemove }) {
  return html`<button class="delbtn" onClick=${() => onRemove(x)} aria-label=${`「${x.title}」を消す`}><${Icon} name="x" size=${18} />消す</button>`;
}

// 1行。丸で完了・題で詳しく・右に「明日へ」(期限切れ・今日のもの)か「コピー」(作る・直す)、いちばん右に「消す」
function Row({ x, t, onOpen, onToggle, onSnooze, onRemove, showList, toast }) {
  const done = x.status === '完了';
  const lc = LIST_COLOR[x.list];
  const copy = async () => { toast({ text: (await copyText(copyBody(x))) ? 'コピーしました。Claude に貼れます' : 'コピーできませんでした' }); };
  const canSnooze = onSnooze && !done && x.due && x.due <= t;
  return html`<div class=${'todo' + (done ? ' done' : '') + (x.unsent ? ' unsent' : '')} style=${{ '--lc': lc }}>
    <button class="check" onClick=${() => onToggle(x)} aria-label=${done ? `「${x.title}」を未完了に戻す` : `「${x.title}」を${isShop(x.list) ? '買った' : '完了'}にする`}><i>✓</i></button>
    <button class="todo-body" onClick=${() => onOpen(x.id)}>
      <span class="ttl">${x.title}</span>
      <span class="tags">
        ${showList && html`<span class="tag c" style=${{ '--c': lc }}>${SHORT[x.list] || x.list}</span>`}
        ${x.list === '掃除' && !done ? html`<${DueTag} due=${x.due} t=${t} prefix="次回 " />` : !done && html`<${DueTag} due=${x.due} t=${t} />`}
        ${x.repeat_every && html`<span class="tag">${repeatLabel(x)}</span>`}
        ${x.list !== '掃除' && !isShop(x.list) && x.assignee && x.assignee !== '本人' && html`<span class="tag">${WHO_JA[x.assignee]}</span>`}
        ${!done && x.status !== '未着手' && html`<span class="tag tc">${x.status}</span>`}
        ${x.notes && !done && html`<span class="tag">メモ</span>`}
        ${x.unsent && html`<span class="tag c" style=${{ '--c': 'var(--d-tmr)' }}>未送信</span>`}
        ${done && x.completed_jst && html`<span class="fine">${x.completed_jst.slice(5, 10).replace('-', '/')} ${WHO_JA[x.completed_by] || ''}が完了</span>`}
      </span>
    </button>
    <div class="side">
      ${canSnooze ? html`<button class="copybtn snooze" onClick=${() => onSnooze(x)} aria-label=${`「${x.title}」を明日に回す`}><${Icon} name="right" size=${20} />明日へ</button>`
        : x.list === '作りたい・直したい' && html`<button class="copybtn" onClick=${copy} aria-label=${`「${x.title}」をコピー`}><${Icon} name="copy" size=${20} />コピー</button>`}
      ${!done && onRemove && html`<${DelButton} x=${x} onRemove=${onRemove} />`}
    </div>
  </div>`;
}

// 期限: すぐ選べるボタン＋日付を選ぶ
function DuePicker({ value, onChange, t, label = '期限' }) {
  const ch = dueChoices(t);
  const custom = value && !ch.some(([d]) => d === value);
  return html`<div class="duepick"><span class="lbl">${label}</span>
    <div class="chips wrap">${ch.map(([d, l]) => html`<button type="button" key=${l} class=${'chip' + (value === d ? ' on' : '')} aria-pressed=${value === d} onClick=${() => onChange(d)}>${l}${d && l !== '今日' && l !== '明日' ? html`<small> ${dateShort(d).replace(/（.）/, '')}</small>` : ''}</button>`)}
      <label class=${'chip datechip' + (custom ? ' on' : '')}>${custom ? dateShort(value) : '日付…'}<input type="date" value=${value || ''} onChange=${(e) => onChange(e.target.value)} aria-label=${`${label}を日付で選ぶ`} /></label></div></div>`;
}

function Edit({ x, onClose, toast, t, onDone, onRemove }) {
  const init = { title: x.title, notes: x.notes || '', due: x.due || '', assignee: x.assignee || '本人', status: x.status, repeat: repeatKey(x), list: x.list };
  const [v, setV] = useState(init);
  const up = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const diffOf = () => {
    const d = {};
    if (v.title.trim() && v.title.trim() !== x.title) d.title = v.title.trim();
    if (v.notes !== (x.notes || '')) d.notes = v.notes;
    if (v.due !== (x.due || '')) d.due = v.due;
    if (v.assignee !== (x.assignee || '本人')) d.assignee = v.assignee;
    if (v.status !== x.status) d.status = v.status;
    if (v.repeat !== repeatKey(x)) Object.assign(d, repeatFields(v.repeat));
    if (v.list !== x.list) d.list_name = v.list;
    return d;
  };
  // 閉じたら保存(押し忘れで消えないように)。画面はすぐ閉じて、裏で送る
  const close = () => {
    const d = diffOf();
    onClose();
    if (!Object.keys(d).length) return;
    store.change(x.id, d).then((r) => toast({ text: r === null ? '端末にためました。つながったら送ります' : d.list_name ? `${SHORT[d.list_name] || d.list_name}へ移しました` : '保存しました' }))
      .catch((e) => toast({ text: `保存できませんでした：${e.message}` }));
  };
  const copy = async () => toast({ text: (await copyText(copyBody({ title: v.title, notes: v.notes }))) ? 'コピーしました' : 'コピーできませんでした' });
  const shop = isShop(v.list);
  const remove = () => { onClose(); onRemove(x); };
  // 掃除などくり返しのもの: やった日を選んで完了(次回はその日＋周期)。今回は飛ばす
  const rep = isOpen(x) && x.repeat_every && !String(x.id).startsWith('tmp:');
  const [doneDay, setDoneDay] = useState('');
  const didOn = (d) => { if (!d) return; onClose(); onDone(x, d); };
  const skip = () => {
    const nd = nextAfter(x, t);
    onClose();
    store.change(x.id, { due: nd }).then(() => toast({ text: `今回は飛ばしました。次回は${dateShort(nd)}`, undo: () => store.change(x.id, { due: x.due || '' }).catch((e) => toast({ text: e.message })) }))
      .catch((e) => toast({ text: e.message }));
  };
  return html`<${Sheet} title=${SHORT[v.list] || v.list} onClose=${close}>
    ${rep && html`<div class="didbox">
      <span class="lbl">やった日を押すと完了(次回は その日の${laterJa(x)})</span>
      <div class="chips wrap">${[0, -1, -2].map((n) => { const d = addDays(t, n); return html`<button type="button" key=${n} class="chip big" onClick=${() => didOn(d)}>${n === 0 ? '今日やった' : n === -1 ? 'きのう' : 'おととい'}<small> → ${dateShort(nextAfter(x, d)).replace(/（.）/, '')}</small></button>`; })}
        <label class="chip datechip">${doneDay ? dateShort(doneDay) : '日付…'}<input type="date" max=${t} value=${doneDay} onChange=${(e) => { setDoneDay(e.target.value); didOn(e.target.value); }} aria-label="やった日を選ぶ" /></label></div>
      <button type="button" class="link" onClick=${skip}>今回は飛ばす(次回を${dateShort(nextAfter(x, t))}に)</button>
    </div>`}
    <form class="form" onSubmit=${(e) => { e.preventDefault(); close(); }}>
      <label>題<textarea rows="2" value=${v.title} onChange=${up('title')}></textarea></label>
      <${DuePicker} value=${v.due} onChange=${(d) => setV({ ...v, due: d })} t=${t} label=${v.list === '掃除' ? '次回' : '期限'} />
      ${!shop && html`<label>くり返し(完了すると次の回ができる)<select value=${v.repeat} onChange=${up('repeat')}>${!REPEATS.some(([k]) => k === v.repeat) && html`<option value=${v.repeat}>${repeatLabel(x)}</option>`}${REPEATS.map(([k, l]) => html`<option key=${k} value=${k}>${l}</option>`)}</select></label>`}
      <div><span class="lbl">リスト(押すと移す)</span><div class="chips wrap">${addLists().map((l) => html`<button type="button" key=${l} class=${'chip' + (v.list === l ? ' on' : '')} style=${{ '--tc': LIST_COLOR[l] }} aria-pressed=${v.list === l} onClick=${() => setV({ ...v, list: l })}>${SHORT[l] || l}</button>`)}</div></div>
      ${!shop && html`<div class="two">
        <label>担当<select value=${v.assignee} onChange=${up('assignee')}>${WHO.map((w) => html`<option key=${w} value=${w}>${WHO_JA[w]}</option>`)}</select></label>
        <label>状態<select value=${v.status} onChange=${up('status')}>${STATUSES.map((s) => html`<option key=${s}>${s}</option>`)}</select></label>
      </div>`}
      <label>メモ<textarea rows="5" value=${v.notes} onChange=${up('notes')} placeholder="URL や ID を書くと、下に「開く」「コピー」が出ます"></textarea></label>
      <${LinkList} text=${v.notes} toast=${toast} />
      <button type="button" class="btn small soft" onClick=${copy}><${Icon} name="copy" size=${16} />題とメモをコピー</button>
      <p class="fine">登録: ${WHO_JA[x.created_by] || '不明'}${x.completed_jst ? ` ／ 完了: ${x.completed_jst}` : ''}。閉じると自動で保存します。</p>
      <button class="btn primary">保存して閉じる</button>
      <button type="button" class="btn danger" onClick=${remove}>消す(${shop ? '買わない' : 'やらない'}ことにする)</button>
    </form>
  <//>`;
}

// 期限で分けて、色つきの見出しで並べる
function Grouped({ items, t, rowProps, emptyText, scope }) {
  const by = new Map(DUE_GROUPS.map(([k]) => [k, []]));
  items.forEach((x) => by.get(dueClass(x.due, t)).push(x));
  const groups = DUE_GROUPS.filter(([k]) => by.get(k).length);
  if (!groups.length) return html`<p class="empty">${emptyText}</p>`;
  return groups.map(([k, l]) => html`<${Group} key=${`${scope}:${k}`} id=${`due:${scope}:${k}`} label=${l} count=${by.get(k).length} color=${DUE_COLOR[k]}>
    <div class="list">${by.get(k).map((x) => html`<${Row} key=${x.id} x=${x} t=${t} ...${rowProps} />`)}</div><//>`);
}

// 足す(1件でも、改行でまとめてでも)。結果を一言で知らせる
async function addMany(items, toast, who) {
  let ok = 0, dup = 0, queued = 0;
  const lists = new Set();
  for (const it of items) {
    const f = { list_name: it.list, title: it.title, ...(it.due ? { due: it.due } : it.list === '掃除' ? { due: today() } : {}), ...(who ? { assignee: who } : {}),
      ...(it.repeat ? repeatFields(it.repeat) : it.list === '掃除' ? repeatFields('1:week') : {}) };
    try {
      let d = await store.add(f);
      if (d.similar) {
        if (!window.confirm(`似たものがあります：「${d.task.title}」\n「${it.title}」を別のものとして足しますか?`)) continue;
        d = await store.add({ ...f, force: 'true' });
      }
      if (d.dup) dup += 1; else ok += 1;
      if (d.queued) queued += 1;
      lists.add(SHORT[it.list] || it.list);
    } catch (e) { toast({ text: `「${it.title}」を足せませんでした：${e.message}` }); return -1; }
  }
  const where = [...lists].join('・');
  toast({ text: queued ? `${ok}件を端末にためました（${where}）。つながったら送ります`
    : ok ? `${ok}件足しました（${where}）${dup ? `。${dup}件はもう入っていました` : ''}` : dup ? 'もう入っていました' : '足すものがありません' });
  return ok;
}

// 一覧の上の「足す」。日付やくり返しは文字から読む(「明日 レポート」「毎週 トイレ掃除」)。改行入りを貼るとまとめて足す画面へ
function Adder({ list, t, who, toast, lists, tasks, onMany }) {
  const [text, setText] = useState('');
  const [due, setDue] = useState(null); // null = 文字から読む
  const [target, setTarget0] = useState(lists ? lists[0] : list);
  const [picked, setPicked] = useState(false); // チップを自分で押したら、そのリストに決める
  const setTarget = (l) => { setTarget0(l); setPicked(true); };
  const [adding, setAdding] = useState(false);
  useEffect(() => { if (lists && !lists.includes(target)) { setTarget0(lists[0]); setPicked(false); } }, [lists?.join()]);
  const L = lists ? target : list;
  const p = text.trim() ? parseLine(text, t, { def: L, force: lists && (lists.length === 1 || picked) ? L : '', tasks }) : null;
  const finalDue = due ?? p?.due ?? '';
  const submit = async (e) => {
    e.preventDefault();
    if (!p || adding) return;
    setAdding(true);
    const n = await addMany([{ ...p, due: finalDue }], toast, who);
    if (n >= 0) { setText(''); setDue(null); }
    setAdding(false);
  };
  const onPaste = (e) => {
    const s = e.clipboardData?.getData('text') || '';
    if (/\n/.test(s.trim())) { e.preventDefault(); onMany(s); }
  };
  return html`<form class="adder" onSubmit=${submit}>
    <input type="text" value=${text} onChange=${(e) => setText(e.target.value)} onPaste=${onPaste} placeholder=${lists ? '買うものを足す(例：卵)' : list === '掃除' ? '例：毎週 トイレ掃除' : '例：明日 レポート提出'} aria-label="新しい項目" enterkeyhint="done" />
    <button class="btn primary" disabled=${adding || !p}>追加</button>
    ${lists && lists.length > 1 && html`<div class="adder-opt chips">${lists.map((l) => html`<button type="button" key=${l} class=${'chip' + (target === l ? ' on' : '')} onClick=${() => setTarget(l)}>${l}</button>`)}</div>`}
    ${p && html`<div class="adder-opt col">
      ${p.list !== L && html`<span class="fine">→ ${SHORT[p.list] || p.list}に入れます(${p.why})</span>`}
      ${!isShop(p.list) && html`<${DuePicker} value=${finalDue} onChange=${setDue} t=${t} label=${p.list === '掃除' ? '次回' : '期限'} />`}
      ${p.repeat && html`<span class="fine">くり返し：${repeatName(p.repeat)}</span>`}
    </div>`}
  </form>`;
}

// まとめて足す画面(右下の＋)。1行＝1件
function QuickAdd({ t, def, tasks, toast, onClose, seed = '' }) {
  const [text, setText] = useState(seed);
  const [force, setForce] = useState('');
  const [due, setDue] = useState(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  useEffect(() => { setTimeout(() => ref.current?.focus(), 60); }, []);
  const items = parseText(text, t, { def, force, tasks }).map((x) => (due != null ? { ...x, due } : x));
  const submit = async () => {
    if (!items.length || busy) return;
    setBusy(true);
    const n = await addMany(items, toast);
    setBusy(false);
    if (n < 0) return; // 失敗したときは打ったものを残す
    setText('');
    onClose();
  };
  return html`<${Sheet} title="すばやく足す" onClose=${onClose}>
    <div class="form">
      <textarea ref=${ref} rows="4" value=${text} onChange=${(e) => setText(e.target.value)} placeholder=${'1行に1つ。例：\n明日 レポート提出\n卵\nシャンプー\n毎月 換気扇の掃除'} aria-label="足すもの(1行に1つ)"></textarea>
      <div><span class="lbl">リスト(選ばなければ自動)</span><div class="chips wrap">
        <button type="button" class=${'chip' + (!force ? ' on' : '')} onClick=${() => setForce('')}>自動</button>
        ${addLists().map((l) => html`<button type="button" key=${l} class=${'chip' + (force === l ? ' on' : '')} style=${{ '--tc': LIST_COLOR[l] }} onClick=${() => setForce(force === l ? '' : l)}>${SHORT[l] || l}</button>`)}</div></div>
      <${DuePicker} value=${due} onChange=${(d) => setDue(due === d ? null : d)} t=${t} label="期限(全部に。選ばなければ各行の言葉から)" />
      ${items.length > 0 && html`<div class="list preview">${items.map((x, i) => html`<div class="todo" key=${i} style=${{ '--lc': LIST_COLOR[x.list] }}><span class="check"><i></i></span>
        <span class="todo-body"><span class="ttl">${x.title}</span><span class="tags"><span class="tag c" style=${{ '--c': LIST_COLOR[x.list] }}>${SHORT[x.list] || x.list}</span>
          ${x.due && html`<${DueTag} due=${x.due} t=${t} />`}${x.repeat && html`<span class="tag">${repeatName(x.repeat)}</span>`}${x.why && html`<span class="fine">${x.why}</span>`}</span></span></div>`)}</div>`}
      <button class="btn primary" disabled=${busy || !items.length} onClick=${submit}>${items.length > 1 ? `${items.length}件まとめて足す` : '足す'}</button>
      <p class="fine">日付は行の頭か終わりに(今日・明日・あさって・週末・来週・金曜・12/9・3日後)。くり返しは「毎週」「2週間ごと」「毎月」。リストは「食材:卵」のように頭に書いても選べます。前に足したことのある名前は、前と同じリストに入ります。</p>
    </div>
  <//>`;
}

function Done({ items, rowProps, label = '完了' }) {
  const [limit, setLimit] = useState(20);
  if (!items.length) return null;
  return html`<details class="hidden-list"><summary>${label}（${items.length}）</summary>
    <div class="list">${items.slice(0, limit).map((x) => html`<${Row} key=${x.id} x=${x} ...${rowProps} />`)}</div>
    ${items.length > limit && html`<button class="btn wide" onClick=${() => setLimit(limit + 30)}>もっと見る</button>`}</details>`;
}

/* ---- きょう: 今日やることを、その場で終わらせられるように ---- */
function Today({ s, h, t, rowProps, go, toast, onJob }) {
  const open = s.tasks.filter(isOpen);
  const prefs = usePrefs();
  const mo = buildModel(s, h, prefs, t);
  const inAm = (x) => isMorningClean(x, t); // 期限の来た掃除・洗濯は「朝のこと」側で出す
  const now = open.filter((x) => x.due && x.due <= t && !offToday(x.list) && !inAm(x)).sort((a, b) => a.due.localeCompare(b.due) || a.title.localeCompare(b.title, 'ja'));
  const jobsNow = s.jobs.filter((j) => j.due === t);
  const soon = open.filter((x) => x.list !== '掃除' && !offToday(x.list) && x.due && x.due > t && daysBetween(t, x.due) <= 6);
  const jobsSoon = s.jobs.filter((j) => j.due && j.due > t && daysBetween(t, j.due) <= 6);
  const late = open.filter((x) => x.due && x.due < t && !offToday(x.list) && !inAm(x));
  const clean = open.filter((x) => x.list === '掃除' && x.due && x.due > t).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 5);
  const wk = health.thisWeek(h.days, t);
  const shop = open.filter((x) => x.list === '食材' || x.list === '日用品').length;
  const nodue = open.filter((x) => x.list === 'To Doリスト' && !x.due).length;
  // 今日終わらせた数と、何日つづけて何か終わらせたか(Things・TickTick の「今日の達成」)
  const doneDays = new Set(s.tasks.filter((x) => x.status === '完了' && x.completed_by === '本人' && x.completed_jst).map((x) => x.completed_jst.slice(0, 10)));
  const doneToday = s.tasks.filter((x) => x.status === '完了' && x.completed_jst?.startsWith(t) && !offToday(x.list) && x.list !== '掃除').length;
  const restDays = prefs.morning || {};
  const otherLeft = now.length + jobsNow.length;
  const left = otherLeft + mo.left;
  // つづけて何日: 休む日はとばして数える(休んでもゼロに戻らない)。朝を1つでもやった日も数える
  Object.keys(restDays.log || {}).forEach((d) => { if (restDays.log[d].c > 0) doneDays.add(d); });
  s.tasks.filter((x) => x.status === '完了' && x.list === '掃除' && x.completed_jst).forEach((x) => doneDays.add(x.completed_jst.slice(0, 10)));
  h.days.filter((d) => d.workout_min > 0).forEach((d) => doneDays.add(d.day));
  let streak = 0;
  const okDay = (d) => doneDays.has(d) || isRest(restDays, d);
  for (let d = doneDays.has(t) || isRest(restDays, t) ? t : addDays(t, -1); okDay(d); d = addDays(d, -1)) { if (!isRest(restDays, d) || doneDays.has(d)) streak += 1; }
  const best = (() => { const ds = [...doneDays].sort(); let b = 0, c = 0, prev = ''; ds.forEach((d) => { c = prev && addDays(prev, 1) === d ? c + 1 : 1; b = Math.max(b, c); prev = d; }); return b; })();
  const last = useMemo(() => lastDoneMap(s.tasks), [s.tasks]);
  const snoozeAll = async () => {
    if (!window.confirm(`期限切れ ${late.length}件を、ぜんぶ明日に回しますか?`)) return;
    for (const x of late) { try { await store.change(x.id, { due: addDays(t, 1) }); } catch (err) { toast({ text: err.message }); return; } }
    toast({ text: `${late.length}件を明日に回しました` });
  };
  return html`<div>
    <section class="hero">
      <div class="grow"><p class="hello">${dateJa(t)}</p>
        <p class="cheer">${left === 0 ? (doneToday + mo.done ? '今日の分はぜんぶ終わり。おつかれさま' : '今日までのものはありません') : `今日の分は あと${left}件`}</p>
        <p class="fine">${mo.rest ? '今日は休む日(朝の分は数えません) ・ ' : `朝 あと${mo.left}件 ＋ ほか あと${otherLeft}件 ・ `}${streak > 1 ? `${streak}日つづけています` : 'また今日から1日目でだいじょうぶ'}${best > 1 ? `(最長${best}日)` : ''}</p></div>
      <${Ring} n=${doneToday + mo.done} d=${doneToday + mo.done + left} label="今日の達成" size=${72} />
    </section>
    <${Morning} s=${s} h=${h} t=${t} toast=${toast} model=${mo} />
    <div class="stat-row">
      <button class="stat" style=${{ '--c': 'var(--d-late)' }} onClick=${() => go('due:late')} aria-label=${`期限切れ ${late.length}件を見る`}><b class="num">${late.length}</b><span>期限切れ ›</span></button>
      <button class="stat" style=${{ '--c': 'var(--d-today)' }} onClick=${() => go('due:today')} aria-label=${`今日まで ${now.length - late.length + jobsNow.length}件を見る`}><b class="num">${open.filter((x) => x.due === t && !offToday(x.list) && !inAm(x)).length + jobsNow.length}</b><span>今日まで ›</span></button>
      <button class="stat" style=${{ '--c': 'var(--l-food)' }} onClick=${() => go('買い物')}><b class="num">${shop}</b><span>買うもの ›</span></button>
    </div>

    <h2 class="sec-title" style=${{ '--tc': 'var(--d-today)' }}><span class="dot"></span>今日やること<small class="fine">${now.length + jobsNow.length}件</small>
      ${late.length > 1 && html`<button class="more-link" onClick=${snoozeAll}>期限切れを全部明日へ</button>`}</h2>
    ${now.length + jobsNow.length === 0 ? html`<p class="empty">今日までのものはありません。${nodue ? `期限なしのTo Doが${nodue}件あります。` : ''}</p>`
      : html`<div>
        ${jobsNow.length > 0 && html`<${Group} id="today:就活" label="就活" count=${jobsNow.length} color="var(--l-job)"><div class="list">${jobsNow.map((j) => html`<${JobRow} key=${j.id} j=${j} t=${t} toast=${toast} onOpen=${onJob} />`)}</div><//>`}
        ${[...new Set(now.map((x) => x.list))].map((l) => { const xs = now.filter((x) => x.list === l); return html`<${Group} key=${l} id=${'today:' + l} label=${SHORT[l] || l} count=${xs.length} color=${LIST_COLOR[l]}>
          <div class="list">${xs.map((x) => html`<${Row} key=${x.id} x=${x} ...${rowProps} />`)}</div><//>`; })}
      </div>`}

    <${MorningReview} s=${s} h=${h} t=${t} />
    <${Fold} id="today-soon" title="これから1週間" count=${soon.length + jobsSoon.length}>
      ${soon.length + jobsSoon.length === 0 && html`<p class="empty">1週間以内の期限はありません。</p>`}
      ${jobsSoon.length > 0 && html`<${Group} id="soon:就活" label="就活の締切" count=${jobsSoon.length} color="var(--l-job)"><div class="list">${jobsSoon.map((j) => html`<${JobRow} key=${j.id} j=${j} t=${t} toast=${toast} onOpen=${onJob} />`)}</div><//>`}
      ${soon.length > 0 && html`<${Grouped} scope="soon" items=${soon} t=${t} rowProps=${{ ...rowProps, showList: true }} emptyText="" />`}
    <//>

    <${Fold} id="today-clean" open=${false} tc="var(--l-clean)" title="掃除の次回" count=${clean.length} right=${html`<button class="more-link" onClick=${() => go('掃除')}>ぜんぶ ›</button>`}>
      ${clean.map((x) => html`<button class="mini" key=${x.id} onClick=${() => rowProps.onOpen(x.id)}>
        <span class="grow"><span class="ttl">${x.title}</span><span class="fine">${x.repeat_every ? repeatLabel(x) : ''}</span><${Meter} r=${dirt(x, t, last.get(x.title))} /></span>
        <span class="when" style=${{ '--c': DUE_COLOR[dueClass(x.due, t)] }}>${dueLabel(x.due, t)}</span></button>`)}
      ${!clean.length && html`<p class="muted">この先の掃除の予定はありません。</p>`}<//>

    ${ONCE.map((l) => { const n = open.filter((x) => x.list === l).length; return n > 0 && html`<button key=${l} class="mini card" style=${{ margin: '12px 0', padding: '10px 16px' }} onClick=${() => { lsSet('hub:todo:shop', l); go('買い物'); }}>
      <span class="dot" style=${{ background: LIST_COLOR[l] }}></span><span class="grow"><span class="ttl">${l}</span></span><span class="when">${n}件 ›</span></button>`; })}

    <a class="mini card" href="#/health" style=${{ margin: '12px 0', padding: '12px 16px' }}>
      <span class="dot" style=${{ background: 'var(--c-health)' }}></span><span class="grow"><span class="ttl">健康(今週の平均)</span>
        <span class="fine">${wk.steps == null ? '歩数 —' : `${Math.round(wk.steps).toLocaleString()}歩`} ・ 睡眠 ${health.fmtSleep(wk.sleep == null ? null : Math.round(wk.sleep))} ・ 気分 ${wk.mood == null ? '—' : MOOD_JA[Math.round(wk.mood)]}</span></span><span class="when">›</span></a>
  </div>`;
}

/* ---- 「期限切れ」「今日まで」を押したときの一覧(リストごと) ---- */
function DueList({ s, t, which, rowProps, go, toast, onJob }) {
  const hit = (d) => d && (which === 'late' ? d < t : d === t);
  const open = s.tasks.filter((x) => isOpen(x) && hit(x.due) && !isMorning(x) && !isMorningClean(x, t));
  const jobs = which === 'today' ? s.jobs.filter((j) => j.due === t) : [];
  const lists = [...new Set(open.map((x) => x.list))];
  const snoozeAll = async () => {
    if (!window.confirm(`${open.length}件を、ぜんぶ明日に回しますか?`)) return;
    for (const x of open) { try { await store.change(x.id, { due: addDays(t, 1) }); } catch (e) { toast({ text: e.message }); return; } }
    toast({ text: `${open.length}件を明日に回しました` });
  };
  return html`<div>
    <button class="back" onClick=${() => go('today')}>‹ きょうに戻る</button>
    <h2 class="sec-title" style=${{ '--tc': which === 'late' ? 'var(--d-late)' : 'var(--d-today)' }}><span class="dot"></span>${which === 'late' ? '期限切れ' : '今日まで'}<small class="fine">${open.length + jobs.length}件</small>
      ${open.length > 1 && html`<button class="more-link" onClick=${snoozeAll}>全部明日へ</button>`}</h2>
    ${jobs.length > 0 && html`<${Group} id=${which + ':就活'} label="就活" count=${jobs.length} color="var(--l-job)" right=${html`<button class="more-link" onClick=${() => go('就活')}>就活のリスト ›</button>`}>
      <div class="list">${jobs.map((j) => html`<${JobRow} key=${j.id} j=${j} t=${t} toast=${toast} onOpen=${onJob} />`)}</div><//>`}
    ${lists.map((l) => html`<${Group} key=${l} id=${which + ':' + l} label=${SHORT[l] || l} count=${open.filter((x) => x.list === l).length} color=${LIST_COLOR[l]} right=${html`<button class="more-link" onClick=${() => go(isShop(l) ? '買い物' : l)}>リストへ ›</button>`}>
      <div class="list">${open.filter((x) => x.list === l).map((x) => html`<${Row} key=${x.id} x=${x} ...${rowProps} />`)}</div><//>`)}
    ${!open.length && !jobs.length && html`<p class="empty">${which === 'late' ? '期限切れはありません。' : '今日までのものはありません。'}</p>`}
  </div>`;
}

/* ---- タブ(リスト)の追加・しまう・並び、下のボタン、通知(全端末共通) ---- */
export const BOTTOM_OPT = [['shop', '買い物'], ['clean', '掃除']];
function ListSettings({ prefs, tasks, onClose, toast }) {
  const all = orderOf(prefs);
  const order = all.filter((k) => listViews().includes(k));
  const hidden = prefs.hidden_lists || [];
  const hiddenTabs = prefs.hidden_tabs || [];
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (key, value) => { try { await setPref(key, value); return true; } catch (e) { toast({ text: e.message }); return false; } };
  const move = (i, d) => {
    const o = [...order];
    [o[i], o[i + d]] = [o[i + d], o[i]];
    save('todo_order', [...o, ...all.filter((k) => !listViews().includes(k))]);
  };
  const toggleHide = (k) => {
    if (!hidden.includes(k) && order.filter((x) => !hidden.includes(x)).length <= 1) { toast({ text: 'タブは1つは残してください' }); return; }
    save('hidden_lists', hidden.includes(k) ? hidden.filter((x) => x !== k) : [...hidden, k]);
  };
  const addList = async (e) => {
    e.preventDefault();
    const n = name.trim();
    if (!n || busy) return;
    if (/[/#:：]/.test(n)) { toast({ text: '「/」「#」「:」は名前に使えません' }); return; }
    if (addLists().includes(n) || LISTS[n] || Object.values(LISTS).some(([l]) => l === n)) { toast({ text: 'その名前はもうあります' }); return; }
    setBusy(true);
    if (await save('custom_lists', [...customs, n])) { setName(''); toast({ text: `「${n}」のタブを足しました` }); }
    setBusy(false);
  };
  // 自分で足したタブは消せる。残っているものは To Do へ移してから消す(中身は消さない)
  const removeList = async (n) => {
    const left = tasks.filter((x) => x.list === n && isOpen(x));
    if (!window.confirm(left.length ? `「${n}」に${left.length}件残っています。To Do へ移してから、タブを消しますか?` : `「${n}」のタブを消しますか?`)) return;
    setBusy(true);
    try {
      for (const x of left) await store.change(x.id, { list_name: 'To Doリスト' });
      await save('custom_lists', customs.filter((x) => x !== n));
    } catch (e) { toast({ text: `消せませんでした：${e.message}` }); }
    setBusy(false);
  };
  const flip = (l) => save('notify_lists', { ...(prefs.notify_lists || {}), [l]: !notifyOn(prefs, l) });
  const flipTab = (id) => save('hidden_tabs', hiddenTabs.includes(id) ? hiddenTabs.filter((x) => x !== id) : [...hiddenTabs, id]);
  return html`<${Sheet} title="タブの編集" onClose=${onClose}>
    <h3>リストのタブ</h3>
    <p class="fine">しまっても中身は消えません。変えたことは全部の端末に反映されます。</p>
    <div class="list">${order.map((k, i) => html`<div class=${'orderrow' + (hidden.includes(k) ? ' off' : '')} key=${k} style=${{ '--lc': LISTS[k][1] || LIST_COLOR[k] }}>
      <span class="grow"><i class="sw"></i>${LISTS[k][0]}</span>
      ${customs.includes(k) && html`<button class="btn small" disabled=${busy} onClick=${() => removeList(k)} aria-label=${`${k}のタブを消す`}>消す</button>`}
      <button class="btn small" onClick=${() => toggleHide(k)} aria-label=${`${LISTS[k][0]}を${hidden.includes(k) ? '出す' : 'しまう'}`}>${hidden.includes(k) ? '出す' : 'しまう'}</button>
      <button class="btn small" disabled=${i === 0} onClick=${() => move(i, -1)} aria-label=${`${LISTS[k][0]}を上へ`}>↑</button>
      <button class="btn small" disabled=${i === order.length - 1} onClick=${() => move(i, 1)} aria-label=${`${LISTS[k][0]}を下へ`}>↓</button></div>`)}</div>
    <form class="adder" onSubmit=${addList}>
      <input type="text" value=${name} maxlength="12" onChange=${(e) => setName(e.target.value)} placeholder="新しいタブの名前(例：旅行)" aria-label="新しいタブの名前" enterkeyhint="done" />
      <button class="btn primary" disabled=${busy || !name.trim()}>足す</button></form>
    <h3>下のボタン</h3>
    <p class="fine">押すと出す・しまう(きょう・リスト・設定はいつも出ます)。</p>
    <div class="chips wrap">${BOTTOM_OPT.map(([id, l]) => html`<button key=${id} class=${'chip' + (!hiddenTabs.includes(id) ? ' on' : '')} aria-pressed=${!hiddenTabs.includes(id)} onClick=${() => flipTab(id)}>${l}</button>`)}</div>
    <h3>朝の通知に入れるリスト</h3>
    <p class="fine">通知そのもののオン・オフは設定タブで。</p>
    <div class="chips wrap">${[...NOTIFY_LISTS, ...customs.map((n) => [n, n])].map(([l, n]) => html`<button key=${l} class=${'chip' + (notifyOn(prefs, l) ? ' on' : '')} aria-pressed=${notifyOn(prefs, l)} onClick=${() => flip(l)}>${n}</button>`)}</div>
  <//>`;
}

/* ---- 買い物(食材・日用品・本・欲しいもの)。店で片手で使えるように大きく。前に買ったものはワンタップで足せる ---- */
function Shopping({ s, t, rowProps, toast, onMany }) {
  const [which, setWhich] = useState(lsGet('hub:todo:shop') || '');
  useEffect(() => lsSet('hub:todo:shop', which || null), [which]);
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
    <div class="seg shop" role="group" aria-label="買い物の種類">${[['', 'すべて'], ...SHOP.map((l) => [l, l])].map(([k, l]) => { const n = s.tasks.filter((x) => isOpen(x) && (k ? x.list === k : SHOP.includes(x.list))).length; return html`<button key=${k} class=${which === k ? 'on' : ''} aria-pressed=${which === k} onClick=${() => setWhich(k)}>${l}${n > 0 && html`<small class="num"> ${n}</small>`}</button>`; })}</div>
    <${Adder} list=${lists[0]} lists=${lists} t=${t} toast=${toast} tasks=${s.tasks} onMany=${onMany} />
    ${again.length > 0 && html`<div class="again"><span class="lbl">前に買ったもの(押すと足す)</span><div class="chips wrap">${again.map((x) => html`<button key=${x.id} class="chip" style=${{ '--tc': LIST_COLOR[x.list] }} onClick=${() => reAdd(x)}>＋${x.title}</button>`)}</div></div>`}
    ${which === '' ? SHOP.map((l) => { const xs = open.filter((x) => x.list === l); return xs.length ? html`<${Group} key=${l} id=${'shop:' + l} label=${l} count=${xs.length} color=${LIST_COLOR[l]}>
        <div class="list">${xs.map((x) => html`<${Row} key=${x.id} x=${x} t=${t} ...${rowProps} />`)}</div><//>` : null; })
      : html`<div class="list">${open.map((x) => html`<${Row} key=${x.id} x=${x} t=${t} ...${rowProps} />`)}</div>`}
    ${!open.length && html`<p class="empty">${s.loading && !s.tasks.length ? '読み込み中…' : '買うものはありません。'}</p>`}
    <p class="fine">丸を押すと「買った」、右の「消す」は買わないことにしたとき。題を押すとメモや期限を直したり、別のリストへ移したりできます。</p>
    <${Done} items=${done} rowProps=${{ ...rowProps, t }} label="買った" />
  </div>`;
}

/* ---- 掃除(v9): やった日から周期を数えて次回が決まる。きれい度メーター(Tody 風)・場所ごと ---- */
function Meter({ r, wide }) {
  const lv = dirtLevel(r);
  return html`<span class=${'meter lv-' + lv + (wide ? ' wide' : '')} role="img" aria-label=${DIRT_JA[lv]}><i style=${{ width: Math.min(100, Math.max(4, r * 100)) + '%' }}></i></span>`;
}
function CleanRow({ c, t, onToggle, onOpen, onRemove }) {
  const { x, r, last } = c;
  const lv = dirtLevel(r);
  return html`<div class=${'todo clean' + (x.unsent ? ' unsent' : '')} style=${{ '--lc': 'var(--l-clean)' }}>
    <button class="check" onClick=${() => onToggle(x)} aria-label=${`「${x.title}」を今日やったにする`}><i>✓</i></button>
    <button class="todo-body" onClick=${() => onOpen(x.id)}>
      <span class="ttl">${x.title}</span>
      <${Meter} r=${r} />
      <span class="tags">
        ${x.due && html`<${DueTag} due=${x.due} t=${t} prefix="次回 " />`}
        ${x.repeat_every ? html`<span class="tag">${everyJa(x)}</span>` : html`<span class="tag c" style=${{ '--c': 'var(--d-tmr)' }}>周期なし</span>`}
        ${last && html`<span class="fine">前回 ${dateShort(last).replace(/（.）/, '')}・${daysBetween(last, t)}日前</span>`}
        ${x.unsent && html`<span class="tag c" style=${{ '--c': 'var(--d-tmr)' }}>未送信</span>`}
      </span>
    </button>
    <div class="side"><span class=${'dirt lv-' + lv}>${DIRT_JA[lv]}</span><${DelButton} x=${x} onRemove=${onRemove} /></div>
  </div>`;
}
function Cleaning({ s, t, rowProps, toast, onMany }) {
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
  const rowsOf = (cs) => html`<div class="list">${cs.map((c) => html`<${CleanRow} key=${c.x.id} c=${c} t=${t} onToggle=${rowProps.onToggle} onOpen=${rowProps.onOpen} onRemove=${rowProps.onRemove} />`)}</div>`;
  const groups = mode === 'area'
    ? AREA_ORDER.map((a) => [a, rows.filter((c) => areaOf(c.x.title) === a)]).filter(([, cs]) => cs.length)
    : [['やりどき', due, 'var(--d-late)'], ['今週', week, 'var(--d-tmr)'], ['それ以降', rows.filter((c) => !due.includes(c) && !week.includes(c)), 'var(--d-later)']].filter(([, cs]) => cs.length);
  return html`<div>
    <section class="card cleanhero">
      <div class="grow"><span class="lbl">家のきれい度</span><b class="num big">${score}<small>%</small></b>
        <${Meter} r=${1 - score / 100} wide=${true} /></div>
      <div class="cleanstats">
        <div><b class="num">${due.length}</b><span>やりどき</span></div>
        <div><b class="num">${week.length}</b><span>今週</span></div>
        <div><b class="num">${thisMonth}</b><span>今月やった</span></div>
      </div>
    </section>
    <p class="fine">丸を押すと「今日やった」。次回は <b>やった日から</b> 周期を数えて自動で決まります(例：3か月ごと → 今日やれば3か月後)。きのうやった分は、題を押して「きのう」を選べます。</p>
    ${noRep > 0 && html`<p class="notice">周期が決まっていない掃除が${noRep}件あります。題を押して「くり返し」を選ぶと、次回が自動で決まります。</p>`}
    <${Adder} list="掃除" t=${t} toast=${toast} tasks=${s.tasks} onMany=${onMany} />
    <div class="seg" role="group" aria-label="並べ方">${[['due', '次回が近い順'], ['area', '場所ごと']].map(([k, l]) => html`<button key=${k} class=${mode === k ? 'on' : ''} aria-pressed=${mode === k} onClick=${() => setMode(k)}>${l}</button>`)}</div>
    ${groups.map(([g, cs, c]) => {
      const avg = cs.reduce((a, x) => a + Math.min(1, x.r), 0) / cs.length;
      return html`<${Group} key=${mode + ':' + g} id=${'clean:' + mode + ':' + g} label=${g} count=${cs.length} color=${c || 'var(--l-clean)'} right=${mode === 'area' && html`<span class="grp-meter"><${Meter} r=${avg} /></span>`}>
        ${rowsOf(cs)}<//>`;
    })}
    ${!rows.length && html`<p class="empty">${s.loading && !s.tasks.length ? '読み込み中…' : '掃除の予定はありません。'}</p>`}
    <${Done} items=${done} rowProps=${rowProps} label="やった記録" />
  </div>`;
}

/* ---- 探す: 全部のリストから(終わったものも) ---- */
const nrm = (v) => String(v || '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/\s/g, '');
function Search({ s, t, rowProps, onClose }) {
  const [q, setQ] = useState('');
  const k = nrm(q);
  const hits = k ? s.tasks.filter((x) => x.status !== '取り消し' && (nrm(x.title).includes(k) || nrm(x.notes).includes(k)))
    .sort((a, b) => (a.status === '完了') - (b.status === '完了') || String(a.due || '9999').localeCompare(String(b.due || '9999'))).slice(0, 60) : [];
  const jobs = k ? s.jobs.filter((j) => nrm(j.title).includes(k) || nrm(j.notes).includes(k)) : [];
  return html`<${Sheet} title="ToDoを探す" onClose=${onClose}>
    <label class="searchbox"><${Icon} name="search" size=${18} /><input type="search" value=${q} onChange=${(e) => setQ(e.target.value)} placeholder="題やメモの言葉で探す" autofocus aria-label="ToDoを探す" enterkeyhint="search" /></label>
    ${k && html`<p class="fine">${hits.length + jobs.length}件</p>`}
    ${jobs.length > 0 && html`<div class="list">${jobs.map((j) => html`<div class="todo" key=${j.id} style=${{ '--lc': 'var(--l-job)' }}><span class="check"><i></i></span><span class="todo-body"><span class="ttl">${j.title}</span><span class="tags"><span class="tag c" style=${{ '--c': 'var(--l-job)' }}>就活</span><${DueTag} due=${j.due} t=${t} /></span></span></div>`)}</div>`}
    ${hits.length > 0 && html`<div class="list">${hits.map((x) => html`<${Row} key=${x.id} x=${x} t=${t} ...${rowProps} showList=${true} />`)}</div>`}
    ${k && !hits.length && !jobs.length && html`<p class="empty">見つかりませんでした。</p>`}
  <//>`;
}

export function TodoTab({ section = 'today', page = '' }) {
  const [s, h] = useStores();
  const q = useOutbox();
  const t = today();
  const prefs = usePrefs();
  syncLists(prefs);
  const hidden = prefs.hidden_lists || [];
  const shown = orderOf(prefs).filter((k) => listViews().includes(k) && !hidden.includes(k));
  const pick = (ok) => listViews().find(ok);
  const [setOpen, setSetOpen] = useState(false);
  // 画面は URL で決まる
  const view = section === 'shop' ? '買い物' : section === 'clean' ? '掃除'
    : section === 'list' ? (pick((k) => LIST_SLUG[k] === page) || shown.find((k) => k === lsGet('hub:todo:list')) || shown[0] || 'To Doリスト')
    : page.startsWith('due:') ? page : 'today';
  const setView = (v) => {
    if (v === '欲しいもの') { lsSet('hub:todo:shop', v); v = '買い物'; }
    location.hash = v === 'today' ? '#/today' : v.startsWith('due:') ? `#/today/${v}` : v === '買い物' ? '#/shop' : v === '掃除' ? '#/clean' : `#/list/${LIST_SLUG[v]}`;
  };
  // しまったリストも、直接開いたときはタブに出す
  const views = orderOf(prefs).filter((k) => shown.includes(k) || k === view).filter((k) => listViews().includes(k)).map((k) => [k, ...LISTS[k]]);
  const [who, setWho] = useState('');
  const [openId, setOpenId] = useState(null);
  const [jobId, setJobId] = useState(null);
  const [quick, setQuick] = useState(null); // null か 最初の文字
  const [finding, setFinding] = useState(false);
  const [toast, toastView] = useToast();
  useEffect(() => { if (section === 'list') lsSet('hub:todo:list', view); }, [view]);
  // #/today/add(ホーム画面のショートカット)は、そのまま足す画面を開く
  useEffect(() => { if (page === 'add') { setQuick(''); window.history.replaceState(null, '', `#/${section}`); } }, [section, page]);

  const toggle = async (x, doneOn) => {
    const before = x.status;
    const next = before === '完了' ? '未着手' : '完了';
    const d = doneOn || t;
    try {
      const r = await store.change(x.id, next === '完了' ? { status: next, done_on: d } : { status: next });
      const shop = isShop(x.list);
      const nx = x.repeat_every && nextAfter(x, d);
      toast({ text: next === '完了' ? `${shop ? '買った' : x.list === '掃除' ? 'やった' : '完了'}：${x.title}${nx ? `。次回は${dateShort(nx)}（${d === t ? '今日' : dateShort(d)}から${laterJa(x)}）` : ''}${r === null ? '（未送信）' : ''}` : '未完了に戻しました',
        undo: () => store.change(x.id, { status: before }).catch((err) => toast({ text: err.message })) });
    } catch (err) { toast({ text: err.message }); }
  };
  const snooze = async (x) => {
    const before = x.due;
    try {
      await store.change(x.id, { due: addDays(t, 1) });
      toast({ text: `明日に回しました：${x.title}`, undo: () => store.change(x.id, { due: before || '' }).catch((err) => toast({ text: err.message })) });
    } catch (err) { toast({ text: err.message }); }
  };
  // 消す: 確認は出さずにその場で外し、下の「取り消し」で戻せるようにする(記録はデータベースに残る)
  const remove = async (x) => {
    const before = x.status;
    try {
      const r = await store.change(x.id, { status: '取り消し' });
      toast({ text: `消しました：${x.title}${r === null ? '（未送信）' : ''}`, undo: () => store.change(x.id, { status: before }).catch((err) => toast({ text: err.message })) });
    } catch (err) { toast({ text: err.message }); }
  };
  const rowProps = { t, onOpen: setOpenId, onToggle: toggle, onSnooze: snooze, onRemove: remove, toast };
  const open = s.tasks.filter(isOpen);
  const count = (id) => {
    if (id === 'today') return open.filter((x) => x.due && x.due <= t && !offToday(x.list)).length + s.jobs.filter((j) => j.due === t).length;
    if (id === '就活') return s.jobs.filter((j) => !j.due || j.due >= t).length;
    if (id === '買い物') return open.filter((x) => isShop(x.list)).length;
    if (id === '掃除') return open.filter((x) => x.list === '掃除' && x.due && x.due <= t).length;
    return open.filter((x) => x.list === id).length;
  };
  const hot = (id) => (id === '就活' ? s.jobs.some((j) => j.due === t) : id === 'today' || id === '買い物' ? false : open.some((x) => (id === '掃除' ? x.list === '掃除' : x.list === id) && x.due && x.due <= t));
  const editing = openId && s.tasks.find((x) => x.id === openId);
  const job = jobId && s.jobs.find((j) => j.id === jobId);
  const isList = !['today', '買い物', '就活', '掃除'].includes(view) && !view.startsWith('due:');
  const filterWho = view === '掃除' ? '' : who;
  const mine = (x) => x.list === view && (!filterWho || x.assignee === filterWho) && x.status !== '取り消し';
  const items = s.tasks.filter((x) => mine(x) && x.status !== '完了').sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')) || a.title.localeCompare(b.title, 'ja'));
  const done = s.tasks.filter((x) => mine(x) && x.status === '完了').sort((a, b) => String(b.completed_jst || '').localeCompare(String(a.completed_jst || '')));
  // ＋で足すときの初めのリスト: 開いているリスト(買い物は選んでいる種類)
  const shopWhich = lsGet('hub:todo:shop');
  const defList = view === '買い物' ? (SHOP.includes(shopWhich) ? shopWhich : '食材') : addLists().includes(view) ? view : 'To Doリスト';
  const unsent = q.filter((x) => x.kind.startsWith('todo')).length;

  return html`<div class="page">
    <header class="top"><h1>${TITLE[section]}</h1>
      ${unsent > 0 && html`<button class="chip warnchip" onClick=${() => outbox.flush().then(() => store.load())}>未送信 ${unsent}件・送る</button>`}
      <button class="iconbtn" onClick=${() => setFinding(true)} aria-label="ToDoを探す"><${Icon} name="search" size=${19} /></button>
      <button class=${'iconbtn' + (s.loading ? ' spin' : '')} onClick=${() => { store.load(); health.load(); }} aria-label="読み込み直す"><${Icon} name="reload" size=${19} /></button></header>
    ${s.error && html`<p class="notice">${s.error}${s.syncedAt && !/端末/.test(s.error) ? `（${dateShort(s.syncedAt.slice(0, 10))}の控えを表示中）` : ''}${s.error === '合言葉がちがいます' ? html` <a class="link" href="#/settings">設定で入れ直す</a>` : ''}</p>`}
    ${section === 'list' && html`<div class="subtabs" role="tablist">${views.map(([id, l, c]) => html`<button key=${id} role="tab" aria-selected=${view === id} class=${view === id ? 'on' : ''}
      style=${{ '--sc': c || LIST_COLOR[id] }} onClick=${() => setView(id)}>${l}${count(id) > 0 && html`<span class=${'n num' + (hot(id) && view !== id ? ' hot' : '')}>${count(id)}</span>`}</button>`)}
      <button class="sort" onClick=${() => setSetOpen(true)} aria-label="タブを足す・しまう・並べ替える">＋ 編集</button></div>`}

    ${view === 'today' && html`<${Today} s=${s} h=${h} t=${t} rowProps=${rowProps} go=${setView} toast=${toast} onJob=${setJobId} />`}
    ${view.startsWith('due:') && html`<${DueList} s=${s} t=${t} which=${view.slice(4)} rowProps=${{ ...rowProps, showList: false }} go=${setView} toast=${toast} onJob=${setJobId} />`}
    ${view === '買い物' && html`<${Shopping} s=${s} t=${t} rowProps=${rowProps} toast=${toast} onMany=${(x) => setQuick(x)} />`}
    ${view === '掃除' && html`<${Cleaning} s=${s} t=${t} rowProps=${rowProps} toast=${toast} onMany=${(x) => setQuick(x)} />`}
    ${view === '就活' && html`<${Jobs} jobs=${s.jobs} t=${t} loading=${s.loading} toast=${toast} />`}
    ${isList && html`
      ${view !== '掃除' && html`<div class="chips" role="group" aria-label="担当">
        <button class=${'chip' + (!who ? ' on' : '')} onClick=${() => setWho('')}>全員</button>
        ${WHO.map((w) => html`<button key=${w} class=${'chip' + (who === w ? ' on' : '')} onClick=${() => setWho(who === w ? '' : w)}>${WHO_JA[w]}</button>`)}
      </div>`}
      <${Adder} list=${view} t=${t} who=${filterWho} toast=${toast} tasks=${s.tasks} onMany=${(x) => setQuick(x)} />
      ${view === '作りたい・直したい' && html`<p class="fine">右の「コピー」で題とメモがコピーされます。Claude にそのまま貼れます。</p>`}
      <${Grouped} scope=${view} items=${items} t=${t} rowProps=${rowProps} emptyText=${s.loading && !s.tasks.length ? '読み込み中…' : '残っているものはありません。'} />
      <${Done} items=${done} rowProps=${rowProps} />`}
    ${view !== '就活' && html`<button class="fab" onClick=${() => setQuick('')} aria-label="すばやく足す"><${Icon} name="plus" size=${26} /></button>`}
    ${editing && html`<${Edit} key=${editing.id} x=${editing} t=${t} onClose=${() => setOpenId(null)} toast=${toast} onDone=${toggle} onRemove=${remove} />`}
    ${job && html`<${JobSheet} key=${job.id} j=${job} t=${t} toast=${toast} onClose=${() => setJobId(null)} />`}
    ${quick != null && html`<${QuickAdd} t=${t} def=${defList} tasks=${s.tasks} seed=${quick} toast=${toast} onClose=${() => setQuick(null)} />`}
    ${finding && html`<${Search} s=${s} t=${t} rowProps=${{ ...rowProps, onOpen: (id) => { setFinding(false); setOpenId(id); } }} onClose=${() => setFinding(false)} />`}
    ${setOpen && html`<${ListSettings} prefs=${prefs} tasks=${s.tasks} onClose=${() => setSetOpen(false)} toast=${toast} />`}
    ${toastView}
  </div>`;
}
