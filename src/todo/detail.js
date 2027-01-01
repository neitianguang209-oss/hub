// 1件の詳細・期限だけ変える・足す・期限切れを1件ずつ片づける(どれもモーダル。閉じる・背景・戻るで閉じる)
import React, { useLayoutEffect, useRef, useState } from 'react';
import { html, today, dateShort, addDays, daysBetween, copyText, LinkList, lsGet, lsSet, lsJson } from '../core.js';
import { Sheet, Modal, Radio, Pulldown, Group, Carousel, Empty, confirmBox, closeLayers, useDraft } from '../ui.js';
import { Icon } from '../icons.js';
import * as store from './store.js';
import { addLists, parseText } from './quick.js';
import { nextAfter, laterJa } from './clean.js';
import { jobWhen } from './jobs.js';
import { SHORT, LIST_COLOR, WHO, WHO_JA, STATUSES, PRIORITIES, isOpen, isShop, copyBody, dueOptions, shortDue, DueTag, repeatKey, repeatFields, repeatName } from './common.js';

const listOptions = () => addLists().map((l) => ({ v: l, l: SHORT[l] || l, color: LIST_COLOR[l] }));
const say = (toast) => (e) => toast({ text: e.message });

/* ---- くり返し: 単位はラジオボタン、数字は − ＋ ---- */
const UNITS = [['', 'しない'], ['day', '日'], ['week', '週'], ['month', '月']];
export function RepeatPick({ value, onChange, name = 'くり返し' }) {
  const [e, u] = value ? value.split(':') : ['', ''];
  const n = Number(e) || 1;
  const set = (k) => onChange(`${Math.max(1, Math.min(99, k))}:${u}`);
  return html`<div class="repeat"><${Radio} label=${name} hideLabel=${name !== 'くり返し'} value=${u} options=${UNITS} onChange=${(v) => onChange(v ? `${n}:${v}` : '')} />
    ${u && html`<div class="stepper"><button type="button" class="btn small" disabled=${n <= 1} onClick=${() => set(n - 1)} aria-label=${`${name}の数を1減らす`}>−</button>
      <b class="grow num" aria-live="polite">${repeatName(value)}</b><button type="button" class="btn small" onClick=${() => set(n + 1)} aria-label=${`${name}の数を1増やす`}>＋</button></div>`}</div>`;
}

/* ---- サブ項目 ---- */
function Subs({ subs, onChange }) {
  const [v, setV] = useState('');
  const add = () => { if (!v.trim()) return; onChange([...subs, { t: v.trim(), d: false }].slice(0, 50)); setV(''); };
  const patch = (i, o) => onChange(subs.map((s, j) => (j === i ? { ...s, ...o } : s)));
  return html`<div class="card subs">
    ${subs.map((s, i) => html`<div class=${'todo sub' + (s.d ? ' done' : '')} key=${i} style=${{ '--lc': 'var(--tc)' }}>
      <button type="button" class="check" aria-pressed=${s.d} onClick=${() => patch(i, { d: !s.d })} aria-label=${`「${s.t}」を${s.d ? '未完了に戻す' : '済みにする'}`}><i>✓</i></button>
      <input type="text" value=${s.t} maxlength="120" onChange=${(e) => patch(i, { t: e.target.value })} aria-label=${`サブ項目${i + 1}`} />
      <button type="button" class="rowact del" onClick=${() => onChange(subs.filter((_, j) => j !== i))} aria-label=${`「${s.t}」を外す`}><${Icon} name="x" size=${18} /></button></div>`)}
    <div class="adder small"><input type="text" value=${v} maxlength="120" onChange=${(e) => setV(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); add(); } }} onBlur=${add} placeholder="サブ項目を足す" aria-label="サブ項目を足す" enterkeyhint="done" />
      <button type="button" class="btn small" disabled=${!v.trim()} onClick=${add}>足す</button></div>
  </div>`;
}

/* ---- 詳細。閉じると、変えたところだけ保存する。書いている途中でアプリが落ちても、次に開くと続きから ---- */
export function Detail({ x, origin, from, onClose, toast, t, onDone, onRemove }) {
  const init = useRef(null);
  if (!init.current) init.current = { title: x.title, notes: x.notes || '', due: x.due || '', assignee: x.assignee || '本人', status: x.status, repeat: repeatKey(x), list: x.list, priority: x.priority || '', subs: x.subs || [] };
  const base = init.current, KEY = 'hub:draft:edit:' + x.id;
  const [left0] = useState(() => lsJson(KEY, null));
  const [v, setV0] = useState(() => ({ ...base, ...(left0 || {}) }));
  const [sec, setSec] = useState('');
  const body = useRef(null), skipSave = useRef(false), cur = useRef(v);
  const same = (k, o) => JSON.stringify(o[k]) === JSON.stringify(base[k]);
  const changed = (o) => Object.fromEntries(Object.keys(base).filter((k) => !same(k, o)).map((k) => [k, o[k]]));
  const set = (patch) => {
    const n = { ...cur.current, ...patch };
    cur.current = n; setV0(n);
    const c = changed(n);
    lsSet(KEY, Object.keys(c).length ? JSON.stringify(c) : null);
  };
  const up = (k) => (e) => set({ [k]: e.target.value });
  const save = () => {
    const c = changed(cur.current), d = {};
    lsSet(KEY, null);
    if (skipSave.current) return;
    if ('title' in c && c.title.trim() && c.title.trim() !== base.title) d.title = c.title.trim();
    ['notes', 'due', 'assignee', 'status'].forEach((k) => { if (k in c) d[k] = c[k]; });
    if ('priority' in c) d.priority = c.priority || 'ふつう';
    if ('subs' in c) d.subs = c.subs.filter((s) => s.t.trim()).map((s) => ({ t: s.t.trim(), d: !!s.d }));
    if ('repeat' in c) Object.assign(d, repeatFields(c.repeat));
    if ('list' in c) d.list_name = c.list;
    if (!Object.keys(d).length) return;
    if (d.status === '完了') d.done_on = t;
    store.change(x.id, d).then((r) => toast({ text: r === null ? '端末にためました。つながったら送ります' : d.list_name ? `${SHORT[d.list_name] || d.list_name}へ移しました` : '保存しました' }))
      .catch((e) => { lsSet(KEY, JSON.stringify(c)); toast({ text: `保存できませんでした：${e.message}。書いたものは残してあるので、開き直すと続きから直せます` }); });
  };
  const copy = async () => toast({ text: (await copyText(copyBody(v))) ? 'コピーしました' : 'コピーできませんでした' });
  const shop = isShop(v.list);
  // くり返しのもの: やった日を選んで完了(次回はその日＋周期)。今回は飛ばす
  const rep = isOpen(x) && x.repeat_every && !String(x.id).startsWith('tmp:');
  const didOn = (d, shut) => { if (!d) return; shut(); onDone(x, d); };
  const skip = (shut) => {
    const nd = nextAfter(x, t);
    skipSave.current = true; shut();
    store.change(x.id, { due: nd }).then(() => toast({ text: `今回は飛ばしました。次回は${dateShort(nd)}`, undo: () => store.change(x.id, { due: x.due || '' }).catch(say(toast)) })).catch(say(toast));
  };
  const remove = async (shut) => {
    if (!await confirmBox({ title: '消しますか?', text: `「${x.title}」を${shop ? '買わない' : 'やらない'}ことにして、一覧から外します。`, ok: '消す', danger: true })) return;
    skipSave.current = true; shut(); onRemove(x);
  };
  const done = v.subs.filter((s) => s.d).length;
  const top = () => { setSec(''); body.current?.closest('.sheet-body')?.scrollTo({ top: 0 }); };
  const listName = SHORT[v.list] || v.list;
  const trail = from ? from.map(([l, n]) => [l, () => closeLayers(n)]) : [[listName, () => closeLayers(1)]];
  const inSec = (name) => ({ onClickCapture: () => setSec(name), onFocusCapture: () => setSec(name) });
  return html`<${Modal} kind="zoom" origin=${origin} title=${sec || 'タスク'} crumbs=${sec ? [...trail, ['タスク', top]] : trail} onWillClose=${save} onClose=${onClose}
    foot=${(shut) => html`<button type="button" class="btn primary wide" onClick=${shut}>保存して閉じる</button>`}>${(shut) => html`<div class="form detail" ref=${body}>
      ${left0 && html`<p class="notice">前に書きかけたものを戻しました。</p>`}
      <label>題<textarea rows="2" value=${v.title} onChange=${up('title')}></textarea></label>
      ${rep && html`<div class="didbox"><span class="lbl">やった日を押すと完了(次回は その日の${laterJa(x)})</span>
        <div class="chips wrap">${[0, -1, -2].map((n) => { const d = addDays(t, n); return html`<button type="button" key=${n} class="chip big" onClick=${() => didOn(d, shut)}>${n === 0 ? '今日やった' : n === -1 ? 'きのう' : 'おととい'}<small> → ${dateShort(nextAfter(x, d)).replace(/（.）/, '')}</small></button>`; })}
          <label class="chip datechip">日付…<input type="date" max=${t} onChange=${(e) => didOn(e.target.value, shut)} aria-label="やった日を選ぶ" /></label></div>
        <button type="button" class="link" onClick=${() => skip(shut)}>今回は飛ばす(次回を${dateShort(nextAfter(x, t))}に)</button></div>`}
      <div class="two"><div><span class="lbl">${v.list === '掃除' ? '次回' : '期限'}</span><${Pulldown} label=${v.list === '掃除' ? '次回' : '期限'} value=${v.due} options=${dueOptions(t)} onChange=${(d) => set({ due: d })} /></div>
        <div><span class="lbl">リスト</span><${Pulldown} label="リスト" value=${v.list} text=${listName} options=${listOptions()} onChange=${(l) => set({ list: l })} /></div></div>
      ${!shop && html`<${Radio} label="優先度" value=${v.priority} options=${PRIORITIES} onChange=${(p) => set({ priority: p })} />
        <${Radio} label="担当" value=${v.assignee} options=${WHO} onChange=${(a) => set({ assignee: a })} />`}
      <div ...${inSec('メモ')}><${Group} id="d:memo" label="メモ" open=${!!x.notes} note=${v.notes ? v.notes.split('\n')[0].slice(0, 14) : 'なし'}>
        <div class="form"><textarea rows="5" value=${v.notes} onChange=${up('notes')} placeholder="URL や ID を書くと、下に「開く」「コピー」が出ます" aria-label="メモ"></textarea>
          <${LinkList} text=${v.notes} toast=${toast} />
          <button type="button" class="btn small soft" onClick=${copy}><${Icon} name="copy" size=${16} />題とメモをコピー</button></div><//></div>
      ${!shop && html`<div ...${inSec('サブ項目')}><${Group} id="d:subs" label="サブ項目" open=${v.subs.length > 0} note=${v.subs.length ? `${done}/${v.subs.length}` : 'なし'}><${Subs} subs=${v.subs} onChange=${(s) => set({ subs: s })} /><//></div>
        <div ...${inSec('くり返しと状態')}><${Group} id="d:rep" label="くり返しと状態" open=${false} note=${[v.repeat && repeatName(v.repeat), v.status].filter(Boolean).join('・')}>
          <div class="card form"><${RepeatPick} value=${v.repeat} onChange=${(r) => set({ repeat: r })} />
            <${Radio} label="状態" value=${v.status} options=${STATUSES.map((s) => [s, s])} onChange=${(s) => set({ status: s })} /></div><//></div>`}
      <p class="fine">登録: ${WHO_JA[x.created_by] || '不明'}${x.completed_jst ? ` ／ 完了: ${x.completed_jst}` : ''}。閉じると自動で保存します。</p>
      <button type="button" class="btn danger" onClick=${() => remove(shut)}>消す(${shop ? '買わない' : 'やらない'}ことにする)</button>
    </div>`}<//>`;
}

/* ---- 期限だけ変える(行の期限の札を押したとき) ---- */
export function DueSheet({ x, t, toast, onClose }) {
  const pick = (d, shut) => {
    shut();
    const before = x.due || '';
    if (d === before) return;
    store.change(x.id, { due: d }).then((r) => toast({ text: `${d ? `期限を${shortDue(d, t)}にしました` : '期限をなくしました'}：${x.title}${r === null ? '（未送信）' : ''}`, undo: () => store.change(x.id, { due: before }).catch(say(toast)) })).catch(say(toast));
  };
  const [day, setDay] = useState('');
  return html`<${Sheet} title="期限を変える" onClose=${onClose}>${(shut) => html`<div class="form">
    <p class="asktext">${x.title}</p>
    <${Radio} col=${true} hideLabel=${true} label="期限" value=${x.due || ''} onChange=${(d) => pick(d, shut)} options=${dueOptions(t).filter((o) => !o.date).map((o) => [o.v, o.l, o.sub])} />
    <label>日付で選ぶ<input type="date" value=${day} onChange=${(e) => setDay(e.target.value)} /></label>
    <button type="button" class="btn primary" disabled=${!day} onClick=${() => pick(day, shut)}>${day ? `${dateShort(day)}にする` : '日付を選んでください'}</button></div>`}<//>`;
}

/* ---- 足す(1件でも、改行でまとめてでも)。結果を一言で知らせる ---- */
export async function addMany(items, toast) {
  let ok = 0, dup = 0, queued = 0;
  const lists = new Set();
  for (const it of items) {
    const f = { list_name: it.list, title: it.title, ...(it.due ? { due: it.due } : it.list === '掃除' ? { due: today() } : {}), ...(it.priority ? { priority: it.priority } : {}),
      ...(it.repeat ? repeatFields(it.repeat) : it.list === '掃除' ? repeatFields('1:week') : {}) };
    try {
      let d = await store.add(f);
      if (d.similar) {
        if (!await confirmBox({ title: '似たものがあります', text: `すでにあるもの：「${d.task.title}」\n足そうとしたもの：「${it.title}」\n別のものとして足しますか?`, ok: '足す' })) continue;
        d = await store.add({ ...f, force: 'true' });
      }
      if (d.dup) dup += 1; else ok += 1;
      if (d.queued) queued += 1;
      lists.add(SHORT[it.list] || it.list);
    } catch (e) { toast({ text: `「${it.title}」を足せませんでした：${e.message}` }); return -1; }
  }
  const where = [...lists].join('・');
  toast({ text: queued ? `${ok}件を端末にためました（${where}）。つながったら送ります`
    : ok ? `${ok}件足しました（${where}）${dup ? `。${dup}件はもう入っていました` : ''}` : dup ? 'もう入っていました' : '足しませんでした' });
  return ok;
}

// 右下の＋。1行＝1件。書きかけは閉じても端末に残る
export function QuickAdd({ t, def, tasks, toast, onClose, seed = '', seedDue = null }) {
  const [v, set, clear, kept] = useDraft('add', { text: '', force: '', due: 'auto', priority: '' });
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (seed || seedDue != null) set((o) => ({ ...(seed ? { text: o.text.trim() ? `${o.text.trimEnd()}\n${seed}` : seed } : {}), ...(seedDue != null ? { due: seedDue } : {}) }));
    ref.current?.focus({ preventScroll: true });
  }, []);
  const items = parseText(v.text, t, { def, force: v.force, tasks }).map((x) => ({ ...x, ...(v.due !== 'auto' ? { due: v.due } : {}), priority: isShop(x.list) ? '' : v.priority }));
  const submit = async (shut) => {
    if (!items.length || busy) return;
    setBusy(true);
    const n = await addMany(items, toast);
    setBusy(false);
    if (n < 0) return; // 失敗したときは打ったものを残す
    clear(); shut();
  };
  return html`<${Sheet} title="すばやく足す" onClose=${() => { if (!v.text.trim()) clear(); onClose(); }}
    foot=${(shut) => html`<button type="button" class="btn primary wide" disabled=${busy || !items.length} onClick=${() => submit(shut)}>${busy ? '足しています…' : items.length > 1 ? `${items.length}件まとめて足す` : '足す'}</button>`}>
    <div class="form">
      ${kept && v.text.trim() && html`<p class="notice row"><span class="grow">前の書きかけです。</span><button type="button" class="btn small" onClick=${() => { set({ text: '', force: '', due: 'auto', priority: '' }); ref.current?.focus(); }}>消して新しく</button></p>`}
      <textarea ref=${ref} rows="3" value=${v.text} onChange=${(e) => set({ text: e.target.value })} placeholder=${'1行に1つ。例：\n明日 レポート提出\n卵'} aria-label="足すもの(1行に1つ)"></textarea>
      <div class="two"><div><span class="lbl">リスト</span><${Pulldown} label="リスト" value=${v.force} options=${[{ v: '', l: '自動で選ぶ' }, ...listOptions()]} onChange=${(l) => set({ force: l })} /></div>
        <div><span class="lbl">期限</span><${Pulldown} label="期限" value=${v.due} options=${[{ v: 'auto', l: '文字から読む' }, ...dueOptions(t)]} onChange=${(d) => set({ due: d })} /></div></div>
      <${Radio} label="優先度" value=${v.priority} options=${PRIORITIES} onChange=${(p) => set({ priority: p })} />
      ${items.length > 0 && html`<div class="list preview">${items.map((x, i) => html`<div class="todo" key=${i} style=${{ '--lc': LIST_COLOR[x.list] }}><span class="check"><i></i></span>
        <span class="todo-body"><span class="ttl">${x.title}</span><span class="tags"><span class="tag c" style=${{ '--c': LIST_COLOR[x.list] }}>${SHORT[x.list] || x.list}</span>
          ${x.due && html`<${DueTag} due=${x.due} t=${t} />`}${x.repeat && html`<span class="tag">${repeatName(x.repeat)}</span>`}${x.priority && html`<span class="tag">優先度 ${x.priority}</span>`}${x.why && html`<span class="fine">${x.why}</span>`}</span></span></div>`)}</div>`}
      <p class="fine">日付は行の頭か終わりに(今日・明日・週末・来週・金曜・12/9・3日後)。くり返しは「毎週」「2週間ごと」「毎月」。リストは「食材:卵」のように頭に書いても選べます。</p>
    </div><//>`;
}

/* ---- 期限切れを1件ずつ片づける(横送りカード) ---- */
export function Sweep({ items, t, real, toast, onClose }) {
  const [cur, setCur] = useState(0);
  const [busy, setBusy] = useState('');
  const act = async (it, p, text, undo) => {
    setBusy(it.key);
    try { await p(); toast({ text: `${text}：${(it.x || it.job).title}`, undo: undo && (() => undo().catch(say(toast))) }); } catch (e) { toast({ text: e.message }); }
    setBusy('');
  };
  const todos = items.filter((i) => i.x);
  const allTmr = async () => {
    if (!await confirmBox({ title: `${todos.length}件を明日へ回しますか?`, text: '期限切れのタスクの期限を、全部明日にします。就活の締切は変えません。', ok: '明日へ回す' })) return;
    const olds = todos.map((i) => [i.x.id, i.x.due]);
    try { for (const [id] of olds) await store.change(id, { due: addDays(t, 1) }); toast({ text: `${olds.length}件を明日に回しました`, undo: async () => { try { for (const [id, due] of olds) await store.change(id, { due }); } catch (e) { toast({ text: e.message }); } } }); } catch (e) { toast({ text: e.message }); }
  };
  const card = (it) => {
    const { x, job } = it, off = busy === it.key;
    const back = x && (() => store.change(x.id, { due: x.due }));
    const due = (d, say2) => act(it, () => (x ? store.change(x.id, { due: d }) : store.jobDue(job.id, d)), say2, x ? back : () => store.jobDue(job.id, job.due));
    const canDate = x || job.id.startsWith('d:');
    return html`<section class="mcard sweep"><header><h3>${(x || job).title}</h3></header>
      <p class="fine">${x ? SHORT[x.list] || x.list : '就活'}・${x ? `${daysBetween(x.due, t)}日過ぎ（${dateShort(x.due)}まで）` : jobWhen(job, real)}</p>
      <div class="grid2">
        <button type="button" class="btn soft" disabled=${off} onClick=${() => (x ? act(it, () => store.change(x.id, { status: '完了', done_on: t }), '完了', () => store.change(x.id, { status: x.status })) : act(it, () => store.jobClose(job.id, false), '済みにしました', () => store.jobDone(job.id, true)))}>${x ? 'もう終わった' : '出した'}</button>
        ${canDate && html`<button type="button" class="btn" disabled=${off} onClick=${() => due(x ? t : real, '今日やることにしました')}>今日やる</button>
          <button type="button" class="btn" disabled=${off} onClick=${() => due(addDays(x ? t : real, 1), '明日に回しました')}>明日</button>
          <label class="btn datechip">日付…<input type="date" min=${x ? t : real} disabled=${off} onChange=${(e) => e.target.value && due(e.target.value, `${dateShort(e.target.value)}にしました`)} aria-label="新しい期限" /></label>`}
        <button type="button" class="btn danger" disabled=${off} onClick=${() => (x ? act(it, () => store.change(x.id, { status: '取り消し' }), 'やらないことにしました', () => store.change(x.id, { status: x.status })) : act(it, () => store.jobClose(job.id, true), '見送りにしました', () => store.jobDone(job.id, true)))}>${x ? 'やらない' : '見送った'}</button>
      </div></section>`;
  };
  return html`<${Sheet} title=${`期限切れ ${items.length}件`} onClose=${onClose}>${(shut) => (items.length ? html`
    <${Carousel} label="期限切れ" index=${cur} onIndex=${setCur} items=${items.map((it) => ({ key: it.key, label: (it.x || it.job).title, node: card(it) }))} />
    ${todos.length > 1 && html`<button type="button" class="btn wide" onClick=${allTmr}>${todos.length}件まとめて明日へ</button>`}`
    : html`<${Empty} text="期限切れは、ぜんぶ片づきました。" act="閉じる" onAct=${shut} />`)}<//>`;
}
