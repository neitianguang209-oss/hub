// ToDo のどの画面でも使うもの: リストの色と並び・期限の選択肢・1件1行の行
import React, { useRef } from 'react';
import { html, daysBetween, dateShort, addDays, dueClass, dueLabel, copyText } from '../core.js';
import { Icon } from '../icons.js';
import { pressCheck, slideOff } from '../motion.js';
import { LIST_SHORT, setCustomLists, dueChoices } from './quick.js';
import { everyJa } from './clean.js';

// リストごとの色は固定(色だけで見分けられるように)
export const LIST_COLOR = {
  'To Doリスト': 'var(--l-todo)', 就活: 'var(--l-job)', 掃除: 'var(--l-clean)', '作りたい・直したい': 'var(--l-make)',
  欲しいもの: 'var(--l-want)', 食材: 'var(--l-food)', 日用品: 'var(--l-goods)', 本: 'var(--l-book)', 朝: 'var(--c-health)',
};
export const SHORT = LIST_SHORT;
// 下のリスト。「買い物」は 食材・日用品・本・欲しいもの をまとめたもの(データ上のリスト名はそのまま)
export const LISTS = { 'To Doリスト': ['To Do'], 就活: ['就活'], 掃除: ['掃除'], 買い物: ['買い物', 'var(--l-food)'], '作りたい・直したい': ['作る・直す'] };
const DEFAULT_ORDER = ['To Doリスト', '就活', '掃除', '買い物', '作りたい・直したい'];
const BUILTIN = Object.keys(LISTS);
const CUSTOM_COLORS = ['#d9775f', '#5f9e8f', '#8a8fd0', '#b39340', '#c56f9d', '#6c9bb8'];
// URL の #/list/〇〇 の名前と、リスト
export const LIST_SLUG = { 'To Doリスト': 'todo', '作りたい・直したい': 'make' };
export let customs = [];
// 自分で足したリストを、色・URL・選べるリストに反映する(画面を描くたびに呼ぶ)
export function syncLists(p) {
  const next = (p.custom_lists || []).filter((n) => typeof n === 'string' && n && !BUILTIN.includes(n));
  customs.forEach((n) => { delete LISTS[n]; delete LIST_COLOR[n]; delete LIST_SLUG[n]; });
  next.forEach((n, i) => { LISTS[n] = [n]; LIST_COLOR[n] = CUSTOM_COLORS[i % CUSTOM_COLORS.length]; LIST_SLUG[n] = 'c-' + n; });
  customs = next;
  setCustomLists(next);
  return next;
}
export const listViews = () => Object.keys(LIST_SLUG);
export const SHOP = ['食材', '日用品', '本', '欲しいもの'];
export const orderOf = (p) => { const o = (p.todo_order || []).filter((k) => LISTS[k]); return [...o, ...[...DEFAULT_ORDER, ...customs].filter((k) => !o.includes(k))]; };
export const hashOf = (v) => (v === 'today' ? '#/today' : v === '買い物' ? '#/shop' : v === '掃除' ? '#/clean' : v === '就活' ? '#/job' : `#/list/${LIST_SLUG[v]}`);

export const REPEAT_JA = { day: '日', week: '週間', month: 'か月' };
export const repeatKey = (x) => (x.repeat_every ? `${x.repeat_every}:${x.repeat_unit}` : '');
export const repeatFields = (k) => { const [e, u] = k.split(':'); return { repeat_every: e || '', repeat_unit: u || '' }; };
export const repeatName = (k) => { const [e, u] = (k || '').split(':'); return e ? everyJa({ repeat_every: Number(e), repeat_unit: u }) : 'くり返さない'; };

export const WHO = [['本人', '自分'], ['Muse', 'Muse'], ['Claude', 'Claude']];
export const WHO_JA = Object.fromEntries(WHO);
export const STATUSES = ['未着手', '依頼中', '確認待ち', '完了'];
export const PRIORITIES = [['高', '高'], ['', 'ふつう'], ['低', '低']];
export const prank = (x) => (x?.priority === '高' ? 0 : x?.priority === '低' ? 2 : 1);
export const isOpen = (x) => x.status !== '完了' && x.status !== '取り消し';
export const isShop = (l) => SHOP.includes(l);
// 買い物・朝・掃除(朝のことの枠で出す分)は、今日やること・期限切れの数には入れない
export const offToday = (l) => isShop(l) || l === '朝' || l === '掃除';
export const copyBody = (x) => (x.notes ? `${x.title}\n\n${x.notes}` : x.title);

const plain = (d) => dateShort(d).replace('（', '(').replace('）', ')');
export const shortDue = (due, t) => { const n = daysBetween(t, due); return n < 0 ? `${-n}日過ぎ` : n === 0 ? '今日' : n === 1 ? '明日' : plain(due); };
// 期限のプルダウンの中身
export function dueOptions(t, none = 'なし') {
  const seen = new Set();
  return [...dueChoices(t).filter(([d]) => !seen.has(d) && seen.add(d)).map(([d, l]) => ({ v: d, l: d ? l : none, sub: d ? plain(d) : '' })), { date: true, v: '\u0000', l: '日付' }];
}
export function DueTag({ due, t, prefix = '' }) {
  return due ? html`<span class=${'tag c due ' + dueClass(due, t)}>${prefix}${dueLabel(due, t)}</span>` : null;
}

// 1件1行。丸で完了・題でくわしく・期限の札で期限だけ変える。右は「明日へ」(期限切れ・今日)か「今日」(いつかやる)か「コピー」(作る・直す)
export function Row({ x, t, onOpen, onToggle, onSnooze, onRemove, onPull, onDue, showList, toast, note }) {
  const ref = useRef(null);
  const done = x.status === '完了';
  const lc = LIST_COLOR[x.list];
  const copy = async () => { toast({ text: (await copyText(copyBody(x))) ? 'コピーしました。Claude に貼れます' : 'コピーできませんでした' }); };
  const canSnooze = onSnooze && !done && x.due && x.due <= t;
  const subs = x.subs || [];
  return html`<div class=${'todo one' + (done ? ' done' : '')} style=${{ '--lc': lc }} ref=${ref}>
    <button type="button" class="check" onClick=${(e) => (done ? onToggle(x) : pressCheck(e.currentTarget, () => onToggle(x)))} aria-label=${done ? `「${x.title}」を未完了に戻す` : `「${x.title}」を${isShop(x.list) ? '買った' : '完了'}にする`}><i>✓</i></button>
    <button type="button" class="todo-body" onClick=${() => onOpen(x.id, ref.current)}>
      <span class="ttl">${x.title}${note && html`<small class="when">${note}</small>`}</span>
      ${!done && x.priority === '高' && html`<span class="tag hi" aria-label="優先度 高">高</span>`}
      ${subs.length > 0 && html`<span class="mk num" aria-label=${`サブ項目 ${subs.length}件のうち${subs.filter((s) => s.d).length}件済み`}>${subs.filter((s) => s.d).length}/${subs.length}</span>`}
      ${x.notes && html`<span class="mk" role="img" aria-label="メモあり"><${Icon} name="memo" size=${15} /></span>`}
      ${showList && html`<span class="tag c" style=${{ '--c': lc }}>${SHORT[x.list] || x.list}</span>`}
      ${!done && x.status !== '未着手' && html`<span class="tag tc">${x.status}</span>`}
      ${x.unsent && html`<span class="tag c" style=${{ '--c': 'var(--d-tmr)' }}>未送信</span>`}
      ${done && x.completed_jst && html`<span class="fine">${x.completed_jst.slice(5, 10).replace('-', '/')}</span>`}
    </button>
    ${!done && x.due && note == null && html`<button type="button" class="duebtn" onClick=${() => (onDue ? onDue(x.id) : onOpen(x.id, ref.current))} aria-label=${`「${x.title}」の期限を変える(いまは${shortDue(x.due, t)})`}><span class=${'tag c due ' + dueClass(x.due, t)}>${shortDue(x.due, t)}</span></button>`}
    ${canSnooze && html`<button type="button" class="rowact snooze" onClick=${() => slideOff(ref.current, () => onSnooze(x))} aria-label=${`「${x.title}」を明日に回す`}>明日へ</button>`}
    ${!canSnooze && onPull && !done && !x.due && !offToday(x.list) && html`<button type="button" class="rowact" onClick=${() => onPull(x)} aria-label=${`「${x.title}」を今日やるにする`}>今日</button>`}
    ${!done && x.list === '作りたい・直したい' && html`<button type="button" class="rowact" onClick=${copy} aria-label=${`「${x.title}」をコピー`}>コピー</button>`}
    ${!done && onRemove && isShop(x.list) && html`<button type="button" class="rowact del" onClick=${() => onRemove(x)} aria-label=${`「${x.title}」を消す`}><${Icon} name="x" size=${18} /></button>`}
  </div>`;
}
