// 作品の詳しい画面: 中身を直す・配信状況を直す・非表示にする・作品を足す
import React, { useState } from 'react';
import { html, Sheet, dateShort } from '../core.js';
import { SERVICES, CATS, REGIONS, STATE, av } from './logic.js';
import * as store from './store.js';

const SITE = { netflix: /netflix\.com/, prime: /(amazon\.co\.jp|primevideo\.com)/, unext: /unext\.(jp|co\.jp)/, telasa: /telasa\.jp/ };

function AvRow({ w, s, label, toast }) {
  const a = av(w, s);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(null);
  const [msg, setMsg] = useState('');
  const start = () => { setF({ state: a.state, ends_on: a.ends_on || '', scope_note: a.scope_note || '', source_url: a.source_url || '' }); setMsg(''); setOpen(true); };
  const up = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    const url = f.source_url.trim();
    if (f.state !== 'unknown' && !(url.startsWith('https://') && SITE[s].test(url))) { setMsg(`確認した${label}の公式ページのURLを入れてください（確認できないときは「不明」）`); return; }
    try { await store.setAvailability(w.id, s, { ...f, source_url: url }); setOpen(false); toast({ text: '配信状況を保存しました' }); } catch (e) { setMsg(e.message); }
  };
  return html`<div class="avrow">
    <div class="avhead"><b>${label}</b><span class=${'svc ' + a.state}>${STATE[a.state]}</span><button class="link" onClick=${() => (open ? setOpen(false) : start())}>${open ? 'やめる' : '直す'}</button></div>
    ${a.ends_on && html`<p class="fine">${dateShort(a.ends_on)}まで</p>`}
    ${a.scope_note && html`<p class="fine">${a.scope_note}</p>`}
    <p class="fine">${a.checked_at ? `確認日 ${a.checked_at}` : '未確認'}${a.source_url && html`　<a class="link" href=${a.source_url} target="_blank" rel="noopener noreferrer">出典を開く</a>`}</p>
    ${open && html`<div class="form">
      <label>状態<select value=${f.state} onChange=${up('state')}>${Object.entries(STATE).map(([k, l]) => html`<option key=${k} value=${k}>${l}</option>`)}</select></label>
      ${f.state === 'subscription' && html`<label>見放題の終了予定日(公式に出ているときだけ)<input type="date" value=${f.ends_on} onChange=${up('ends_on')} /></label>`}
      <label>メモ(一部だけ配信など)<input value=${f.scope_note} onChange=${up('scope_note')} /></label>
      <label>出典URL(公式ページ)<input type="url" inputmode="url" value=${f.source_url} onChange=${up('source_url')} placeholder="https://" /></label>
      ${msg && html`<p class="warn">${msg}</p>`}
      <button class="btn primary" onClick=${save}>この内容で保存</button>
    </div>`}
  </div>`;
}

const EMPTY = { title: '', category: 'movie', region: 'japan', genre: '', priority: 'B', commonness: 1, must_know: false, min_watch_note: '', watch_target: 1, memo: '', title_aliases: [] };

// 見ている・気になる作品を、少ない入力で足す
export function QuickAdd({ onClose, toast }) {
  const [f, setF] = useState({ title: '', category: 'reality', region: 'japan', status: 'watching' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const up = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const sel = (k, o) => html`<select value=${f[k]} onChange=${up(k)}>${Object.entries(o).map(([v, l]) => html`<option key=${v} value=${v}>${l}</option>`)}</select>`;
  const submit = async (e) => {
    e.preventDefault();
    if (!f.title.trim()) { setMsg('作品名を入れてください'); return; }
    setBusy(true); setMsg('');
    try {
      await store.saveWork({ ...f, title: f.title.trim(), watch_target: 1, min_watch_note: f.category === 'movie' ? 'この1本' : '第1シーズン' });
      toast({ text: `足しました：${f.title.trim()}` }); onClose();
    } catch (err) { setMsg(err.message); setBusy(false); }
  };
  return html`<${Sheet} title="見ている作品を足す" onClose=${onClose}>
    <form class="form" onSubmit=${submit}>
      <label>作品名<input value=${f.title} onChange=${up('title')} autofocus /></label>
      <div class="two"><label>種類${sel('category', CATS)}</label><label>日本／海外${sel('region', REGIONS)}</label></div>
      <label>状態${sel('status', { watching: '見ている', unwatched: '気になる（これから）' })}</label>
      ${msg && html`<p class="warn">${msg}</p>`}
      <button class="btn primary" disabled=${busy}>足す</button>
      <p class="fine">優先度や「最低限どこまで見るか」は、足したあとで作品を押すと直せます。</p>
    </form>
  <//>`;
}

export function Detail({ w, log, onClose, toast }) {
  const isNew = !w;
  const base = w || EMPTY;
  const [f, setF] = useState(() => ({ ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, base[k]])), aliases: (base.title_aliases || []).join('、') }));
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const up = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const submit = async (extra = {}, done = '保存しました') => {
    if (!f.title.trim()) { setMsg('作品名を入れてください'); return; }
    const target = Math.floor(Number(f.watch_target));
    if (!(target >= 1)) { setMsg('目標本数は1以上にしてください'); return; }
    setBusy(true); setMsg('');
    const { aliases, ...rest } = f;
    try {
      await store.saveWork({ ...rest, ...(w ? { id: w.id } : {}), watch_target: target, commonness: Number(f.commonness), title_aliases: aliases.split(/[、,;]/).map((s) => s.trim()).filter(Boolean), ...extra });
      toast({ text: done }); onClose();
    } catch (e) { setMsg(e.message); }
    setBusy(false);
  };
  const sel = (k, o) => html`<select value=${f[k]} onChange=${up(k)}>${Object.entries(o).map(([v, l]) => html`<option key=${v} value=${v}>${l}</option>`)}</select>`;
  const mine = w ? log.filter((l) => l.work_id === w.id).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 8) : [];
  return html`<${Sheet} title=${isNew ? '作品を足す' : w.title} onClose=${onClose}>
    ${w && html`<section><h3>配信状況</h3>${SERVICES.map(([s, l]) => html`<${AvRow} key=${s} w=${w} s=${s} label=${l} toast=${toast} />`)}</section>`}
    <section><h3>${isNew ? '作品の情報' : '作品の情報を直す'}</h3>
      <div class="form">
        <label>正式名称<input value=${f.title} onChange=${up('title')} /></label>
        <label>別名・略称(「、」で区切る)<input value=${f.aliases} onChange=${up('aliases')} /></label>
        <div class="two"><label>種類${sel('category', CATS)}</label><label>日本／海外${sel('region', REGIONS)}</label></div>
        <div class="two"><label>優先度${sel('priority', { S: 'S', A: 'A', B: 'B' })}</label><label>共通知識度${sel('commonness', { 3: '3(ほぼ誰でも)', 2: '2', 1: '1' })}</label></div>
        <label>ジャンル<input value=${f.genre} onChange=${up('genre')} /></label>
        <label>最低限どこまで見るか<input value=${f.min_watch_note} onChange=${up('min_watch_note')} /></label>
        <label>目標本数(作品数・シーズン数)<input type="number" min="1" inputmode="numeric" value=${f.watch_target} onChange=${up('watch_target')} /></label>
        <label>一言メモ<input value=${f.memo} onChange=${up('memo')} /></label>
        <label class="check"><input type="checkbox" checked=${f.must_know} onChange=${up('must_know')} />配信がなくても知っておく</label>
        ${msg && html`<p class="warn">${msg}</p>`}
        <button class="btn primary" disabled=${busy} onClick=${() => submit()}>${isNew ? 'この作品を足す' : '保存'}</button>
        ${w && html`<button class="btn" disabled=${busy} onClick=${() => submit({ hidden: !w.hidden }, w.hidden ? '一覧に戻しました' : '一覧から外しました（設定画面ではなく一覧の下「外した作品」から戻せます）')}>${w.hidden ? '一覧に戻す' : 'この作品を一覧から外す'}</button>`}
      </div>
    </section>
    ${mine.length > 0 && html`<section><h3>視聴の記録</h3>${mine.map((l) => html`<p class="fine" key=${l.id}>${dateShort(l.watched_on)}　${l.count_delta > 0 ? '+' : ''}${l.count_delta}本${l.note ? '　' + l.note : ''}${l.reported_via === 'muse' ? '　(Muse)' : ''}</p>`)}</section>`}
  <//>`;
}
