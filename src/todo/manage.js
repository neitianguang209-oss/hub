// たまに使う画面: 完了したもの・周期の設定・リストの編集・朝の通知に入れるリスト
import React, { useEffect, useRef, useState } from 'react';
import { html, dateShort } from '../core.js';
import { Group, Pulldown, Empty, Skeleton, useSeen, confirmBox } from '../ui.js';
import { usePrefs, setPref } from '../prefs.js';
import * as store from './store.js';
import { Icon } from '../icons.js';
import { RepeatPick } from './detail.js';
import { addLists } from './quick.js';
import { areaOf, AREA_ORDER } from './clean.js';
import { Row, LISTS, LIST_COLOR, SHORT, customs, listViews, orderOf, isOpen, repeatKey, repeatFields } from './common.js';

const nrm = (v) => String(v || '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/\s/g, '');

/* ---- 完了したもの(月ごと) ---- */
export function DonePage({ s, rowProps }) {
  const [list, setList] = useState('');
  const [q, setQ] = useState('');
  const [more, setMore] = useState({});
  const all = s.tasks.filter((x) => x.status === '完了');
  const k = nrm(q);
  const xs = all.filter((x) => (!list || x.list === list) && (!k || nrm(x.title + (x.notes || '')).includes(k))).sort((a, b) => String(b.completed_jst || '').localeCompare(String(a.completed_jst || '')));
  const names = [...new Set(all.map((x) => x.list))];
  const loading = s.loading && !s.tasks.length;
  const seen = useSeen('done', !loading && !!s.syncedAt && !k && !list, xs.length, 8, 9);
  const ms = new Map();
  xs.forEach((x) => { const m = (x.completed_jst || '').slice(0, 7); if (!ms.has(m)) ms.set(m, []); ms.get(m).push(x); });
  return html`<div class="tracked">
    <div class="filters1"><${Pulldown} look="chip" label="リスト" value=${list} on=${!!list} onChange=${setList} options=${[{ v: '', l: 'すべて', sub: all.length }, ...names.map((l) => ({ v: l, l: SHORT[l] || l, color: LIST_COLOR[l], sub: all.filter((x) => x.list === l).length }))]} /></div>
    <label class="searchbox"><${Icon} name="search" size=${18} /><input type="search" value=${q} onChange=${(e) => setQ(e.target.value)} placeholder="題やメモの言葉" aria-label="終わったものから探す" /></label>
    ${loading ? html`<${Skeleton} n=${seen} head=${true} />` : !xs.length && html`<${Empty} s=${s} text=${q || list ? '当てはまるものはありません。' : '終わったものは、まだありません。'} />`}
    ${[...ms].map(([m, es], i) => html`<${Group} key=${m} id=${'done:' + m} label=${m ? `${+m.slice(0, 4)}年${+m.slice(5)}月` : '日付なし'} count=${es.length} open=${i === 0}>
      <div class="list">${es.slice(0, more[m] || 30).map((x) => html`<${Row} key=${x.id} x=${x} ...${rowProps} showList=${!list} />`)}
        ${es.length > (more[m] || 30) && html`<button type="button" class="morebar" onClick=${() => setMore({ ...more, [m]: (more[m] || 30) + 50 })}>あと${es.length - (more[m] || 30)}件を表示</button>`}</div><//>`)}
  </div>`;
}

/* ---- 周期の設定: 掃除の周期をまとめて直す ---- */
function CycleRow({ x, toast }) {
  const [v, setV] = useState(repeatKey(x));
  const st = useRef({ v, saved: v, id: 0 });
  const send = () => {
    clearTimeout(st.current.id);
    const { v: n, saved } = st.current;
    if (n === saved) return;
    st.current.saved = n;
    store.change(x.id, repeatFields(n)).catch((e) => { st.current.v = saved; st.current.saved = saved; setV(saved); toast({ text: `「${x.title}」を変えられませんでした：${e.message}` }); });
  };
  const set = (n) => { setV(n); st.current.v = n; clearTimeout(st.current.id); st.current.id = setTimeout(send, 700); }; // 続けて押している間は待って、1回で送る
  useEffect(() => () => send(), []);
  return html`<div class="cyc"><div class="cyc-h"><b class="grow">${x.title}</b><small class="fine">${x.due ? `次回 ${dateShort(x.due)}` : '次回なし'}</small></div>
    <${RepeatPick} name=${`「${x.title}」の周期`} value=${v} onChange=${set} /></div>`;
}
export function CyclePage({ s, toast, onAdd }) {
  const open = s.tasks.filter((x) => isOpen(x) && !String(x.id).startsWith('tmp:'));
  const clean = open.filter((x) => x.list === '掃除').sort((a, b) => a.title.localeCompare(b.title, 'ja'));
  const other = open.filter((x) => x.list !== '掃除' && x.repeat_every);
  const groups = [...AREA_ORDER.map((a) => [a, clean.filter((x) => areaOf(x.title) === a)]), ['掃除のほか', other]].filter(([, xs]) => xs.length);
  return html`<div class="tracked"><p class="muted">周期は、やった日から数えます。変えても、いま決まっている「次回」の日付は変わりません。</p>
    ${s.loading && !s.tasks.length ? html`<${Skeleton} n=${5} h=${145} plain=${true} two=${true} head=${true} />` : !groups.length && html`<${Empty} s=${s} text="くり返すものは、まだありません。" act="追加" onAct=${onAdd} />`}
    ${groups.map(([a, xs]) => html`<${Group} key=${a} id=${'cyc:' + a} label=${a} count=${xs.length}><div class="list">${xs.map((x) => html`<${CycleRow} key=${x.id} x=${x} toast=${toast} />`)}</div><//>`)}
  </div>`;
}

/* ---- リストの追加・しまう・並び(全端末共通)。下のボタンは設定で ---- */
export function ListsPage({ s, toast }) {
  const prefs = usePrefs();
  const all = orderOf(prefs);
  const order = all.filter((k) => listViews().includes(k));
  const hidden = prefs.hidden_lists || [];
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
    if (await save('custom_lists', [...customs, n])) { setName(''); toast({ text: `「${n}」のタブを追加しました` }); }
    setBusy(false);
  };
  // 自分で追加したタブは消せる。残っているものは To Do へ移してから消す(中身は消さない)
  const removeList = async (n) => {
    const left = s.tasks.filter((x) => x.list === n && isOpen(x));
    if (!await confirmBox({ title: `「${n}」を消しますか?`, text: left.length ? `残っている${left.length}件は、To Do へ移してから消します。` : '中に残っているものはありません。', ok: '消す', danger: true })) return;
    setBusy(true);
    try {
      for (const x of left) await store.change(x.id, { list_name: 'To Doリスト' });
      await save('custom_lists', customs.filter((x) => x !== n));
    } catch (e) { toast({ text: `消せませんでした：${e.message}` }); }
    setBusy(false);
  };
  return html`<div><p class="muted">しまっても中身は消えません。変えたことは全部の端末に反映されます。</p>
    <div class="list">${order.map((k, i) => html`<div class=${'orderrow' + (hidden.includes(k) ? ' off' : '')} key=${k} style=${{ '--lc': LISTS[k][1] || LIST_COLOR[k] }}>
      <span class="grow"><i class="sw"></i>${LISTS[k][0]}</span>
      ${customs.includes(k) && html`<button type="button" class="btn small" disabled=${busy} onClick=${() => removeList(k)} aria-label=${`${k}のタブを消す`}>消す</button>`}
      <button type="button" class="btn small" onClick=${() => toggleHide(k)} aria-label=${`${LISTS[k][0]}を${hidden.includes(k) ? '出す' : 'しまう'}`}>${hidden.includes(k) ? '出す' : 'しまう'}</button>
      <button type="button" class="btn small" disabled=${i === 0} onClick=${() => move(i, -1)} aria-label=${`${LISTS[k][0]}を上へ`}>↑</button>
      <button type="button" class="btn small" disabled=${i === order.length - 1} onClick=${() => move(i, 1)} aria-label=${`${LISTS[k][0]}を下へ`}>↓</button></div>`)}</div>
    <form class="adder" onSubmit=${addList}>
      <input type="text" value=${name} maxlength="12" onChange=${(e) => setName(e.target.value)} placeholder="新しいリストの名前(例：旅行)" aria-label="新しいリストの名前" enterkeyhint="done" />
      <button class="btn primary" disabled=${busy || !name.trim()}>追加</button></form>
  </div>`;
}

/* ---- 朝の通知に入れるリスト(全端末共通)。未設定は掃除だけ通知しない ---- */
const NOTIFY_LISTS = [['To Doリスト', 'To Do'], ['就活', '就活'], ['掃除', '掃除'], ['作りたい・直したい', '作る・直す'], ['食材', '食材'], ['日用品', '日用品'], ['本', '本'], ['欲しいもの', '欲しいもの']];
const notifyOn = (p, l) => { const n = p.notify_lists || {}; return l in n ? n[l] !== false : l !== '掃除'; };
export function NotifyLists() {
  const prefs = usePrefs();
  const [msg, setMsg] = useState('');
  const flip = (l) => setPref('notify_lists', { ...(prefs.notify_lists || {}), [l]: !notifyOn(prefs, l) }).then(() => setMsg('')).catch((e) => setMsg(e.message));
  return html`<section class="card"><h3>朝の通知に入れるリスト</h3>
    <div class="chips wrap">${[...NOTIFY_LISTS, ...(prefs.custom_lists || []).map((n) => [n, n])].map(([l, n]) => html`<button type="button" key=${l} class=${'chip' + (notifyOn(prefs, l) ? ' on' : '')} aria-pressed=${notifyOn(prefs, l)} onClick=${() => flip(l)}>${n}</button>`)}</div>
    ${msg && html`<p class="warn">${msg}</p>`}</section>`;
}
