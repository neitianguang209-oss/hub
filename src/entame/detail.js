// 作品の詳しい画面と、作品を足す画面
import React, { useState } from 'react';
import { html, Sheet, dateShort, monthOf, weekStart } from '../core.js';
import { SERVICES, CATS, REGIONS, STATE, STATUS, av, catOf } from './logic.js';
import { Poster } from './card.js';
import { StarPicker } from './stars.js';
import * as store from './store.js';

function AvRow({ w, s, label, toast }) {
  const a = av(w, s);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(null);
  const [msg, setMsg] = useState('');
  const start = () => { setF({ state: a.state, ends_on: a.ends_on || '', scope_note: a.scope_note || '', source_url: a.source_url || '' }); setMsg(''); setOpen(true); };
  const up = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    const url = f.source_url.trim();
    if (f.state !== 'unknown' && !url.startsWith('https://')) { setMsg('確かめたページのURL(https://〜)を入れてください。分からないときは「不明」'); return; }
    try { await store.setAvailability(w.id, s, { ...f, source_url: url }); setOpen(false); toast({ text: '配信状況を保存しました' }); } catch (e) { setMsg(e.message); }
  };
  return html`<div class="avrow">
    <div class="avhead"><b>${label}</b><span class=${'tag' + (a.state === 'subscription' ? ' c svc ' + s : '')}>${STATE[a.state]}</span><button class="link" onClick=${() => (open ? setOpen(false) : start())}>${open ? 'やめる' : '直す'}</button></div>
    ${a.ends_on && html`<p class="fine">${dateShort(a.ends_on)}まで</p>`}
    ${a.scope_note && html`<p class="fine">${a.scope_note}</p>`}
    <p class="fine">${a.checked_at ? `確認日 ${a.checked_at}` : '未確認'}${a.source_url && html`　<a class="link" href=${a.source_url} target="_blank" rel="noopener noreferrer">出典</a>`}</p>
    ${open && html`<div class="form">
      <label>状態<select value=${f.state} onChange=${up('state')}>${Object.entries(STATE).map(([k, l]) => html`<option key=${k} value=${k}>${l}</option>`)}</select></label>
      ${f.state === 'subscription' && html`<label>見放題の終了日(分かれば)<input type="date" value=${f.ends_on} onChange=${up('ends_on')} /></label>`}
      <label>メモ(一部だけ配信など)<input value=${f.scope_note} onChange=${up('scope_note')} /></label>
      <label>出典URL(公式ページやニュース)<input type="url" inputmode="url" value=${f.source_url} onChange=${up('source_url')} placeholder="https://" /></label>
      ${msg && html`<p class="warn">${msg}</p>`}
      <button class="btn primary" onClick=${save}>この内容で保存</button>
    </div>`}
  </div>`;
}

const FIELDS = ['title', 'category', 'region', 'genre', 'priority', 'commonness', 'must_know', 'min_watch_note', 'watch_target', 'memo', 'poster_url', 'release_year', 'series_group'];

export function Detail({ w, log, t, onClose: close0, toast, onSeen }) {
  const [f, setF] = useState(() => ({ ...Object.fromEntries(FIELDS.map((k) => [k, w[k] ?? ''])), category: catOf(w), aliases: (w.title_aliases || []).join('、') }));
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(false);
  const [c, setC] = useState(w.comment || '');
  const [pn, setPn] = useState(w.progress_note || '');
  // 感想と続きメモは閉じるときに保存(保存ボタンを押さなくてよい)
  const onClose = async () => {
    try {
      if (w.status === 'watched' && c.trim() !== (w.comment || '')) { await store.rate(w.id, w.rating, c); toast({ text: '感想を保存しました' }); }
      if (pn.trim() !== (w.progress_note || '')) await store.setProgress(w.id, pn.trim());
    } catch (e) { toast({ text: `保存できませんでした：${e.message}` }); return; }
    close0();
  };
  const up = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const run = async (fn, text) => { setBusy(true); try { await fn(); if (text) toast({ text }); } catch (e) { toast({ text: e.message }); } setBusy(false); };
  const wk = weekStart(t);
  const inWeek = w.week_of === wk;
  const pinned = w.pinned_month === monthOf(t);
  const submit = async (extra = {}, done = '保存しました') => {
    if (!f.title.trim()) { setMsg('作品名を入れてください'); return; }
    const target = Math.floor(Number(f.watch_target));
    if (!(target >= 1)) { setMsg('目標本数は1以上にしてください'); return; }
    setBusy(true); setMsg('');
    const { aliases, ...rest } = f;
    try {
      await store.saveWork({ ...rest, id: w.id, watch_target: target, commonness: Number(f.commonness), release_year: f.release_year ? String(f.release_year) : '',
        title_aliases: aliases.split(/[、,;]/).map((s) => s.trim()).filter(Boolean), ...extra });
      toast({ text: done }); onClose();
    } catch (e) { setMsg(e.message); }
    setBusy(false);
  };
  const findImg = async () => {
    setBusy(true);
    try { const u = await store.findPoster(w.title); if (u) setF({ ...f, poster_url: u }); else setMsg('見つかりませんでした。画像のURLを直接入れてください'); } catch (e) { setMsg(e.message); }
    setBusy(false);
  };
  const sel = (k, o) => html`<select value=${f[k]} onChange=${up(k)}>${Object.entries(o).map(([v, l]) => html`<option key=${v} value=${v}>${l}</option>`)}</select>`;
  const mine = log.filter((l) => l.work_id === w.id).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 8);
  return html`<${Sheet} title=${w.title} onClose=${onClose}>
    <div class="hero"><${Poster} w=${w} cls="big" /><div class="grow">
      <p class="meta">${REGIONS[w.region]}の${CATS[catOf(w)]}${w.genre ? `・${w.genre}` : ''}${w.release_year ? `・${w.release_year}年` : ''}</p>
      ${w.series_group && html`<p class="fine">シリーズ：${w.series_group}</p>`}
      ${w.min_watch_note && html`<p class="fine">最低限：${w.min_watch_note}</p>`}
      ${w.memo && html`<p class="muted">${w.memo}</p>`}
      ${w.is_trending && w.trending_note && html`<p class="fine">話題の理由：${w.trending_note}</p>`}
    </div></div>
    <div class="btnrow">
      ${w.status === 'unwatched' && html`<button class="btn primary" disabled=${busy} onClick=${() => run(() => store.setStatus(w.id, 'watching'), '視聴中にしました')}>見始める</button>`}
      ${w.status !== 'watched' && html`<button class=${'btn' + (w.status === 'watching' ? ' primary' : '')} disabled=${busy} onClick=${() => { close0(); onSeen(w); }}>${w.watch_target > 1 ? `＋1本見た(${w.watched_count}/${w.watch_target})` : '見た'}</button>`}
      <button class=${'btn' + (inWeek ? ' on' : '')} disabled=${busy} aria-pressed=${inWeek} onClick=${() => run(() => store.setWeek(w.id, inWeek ? '' : wk), inWeek ? '今週見ようから外しました' : '今週見ように入れました')}>${inWeek ? '今週見よう ✓' : '今週見よう'}</button>
      <button class=${'btn' + (pinned ? ' on' : '')} disabled=${busy} aria-pressed=${pinned} onClick=${() => run(() => store.pin(w.id, pinned ? '' : monthOf(t)), pinned ? '今月見るを外しました' : '今月見るに入れました')}>${pinned ? '今月見る ✓' : '今月見る'}</button>
    </div>
    <h3>見たかどうか</h3>
    <div class="seg" role="group" aria-label="視聴状況">${Object.entries(STATUS).map(([k, l]) => html`<button key=${k} class=${w.status === k ? 'on' : ''} aria-pressed=${w.status === k} disabled=${busy} onClick=${() => run(() => store.setStatus(w.id, k))}>${l}</button>`)}</div>
    ${w.status === 'watching' && html`<div class="form"><label>どこまで見たか(閉じると保存)<input value=${pn} onChange=${(e) => setPn(e.target.value)} placeholder="例:S2 5話 / 1時間12分" maxlength="100" /></label></div>`}
    ${w.status === 'watched' && html`<h3>★と感想${w.watched_at ? html`<small class="fine" style=${{ display: 'inline', marginLeft: '8px' }}>${dateShort(w.watched_at)}に見た</small>` : ''}</h3>
      <${StarPicker} value=${w.rating} onChange=${(v) => run(() => store.rate(w.id, v))} onClear=${() => run(() => store.rate(w.id, ''))} />
      <div class="form"><label>感想(なくてよい・閉じると保存)<textarea rows="3" value=${c} onChange=${(e) => setC(e.target.value)} placeholder="例:ラストの30分で泣いた" maxlength="1000"></textarea></label></div>`}
    <h3>配信</h3>
    ${SERVICES.map(([s, l]) => html`<${AvRow} key=${s} w=${w} s=${s} label=${l} toast=${toast} />`)}
    ${mine.length > 0 && html`<h3>見た記録</h3>${mine.map((l) => html`<p class="fine" key=${l.id}>${dateShort(l.watched_on)}　${l.count_delta > 0 ? '+' : ''}${l.count_delta}${l.note ? '　' + l.note : ''}${l.reported_via === 'muse' ? '　(Muse)' : ''}</p>`)}`}
    <h3><button class="link" onClick=${() => setEdit(!edit)}>${edit ? '作品の情報を閉じる' : '作品の情報を直す(画像・ジャンルなど)'}</button></h3>
    ${edit && html`<div class="form">
      <label>正式名称<input value=${f.title} onChange=${up('title')} /></label>
      <label>別名・読み仮名・略称(「、」で区切る。検索に使う)<input value=${f.aliases} onChange=${up('aliases')} /></label>
      <label>ポスター画像のURL<input type="url" value=${f.poster_url} onChange=${up('poster_url')} placeholder="https://" /></label>
      <button class="btn small" disabled=${busy} onClick=${findImg}>画像を探す(Wikipedia)</button>
      <div class="two"><label>種類${sel('category', CATS)}</label><label>日本／海外${sel('region', REGIONS)}</label></div>
      <div class="two"><label>ジャンル<input value=${f.genre} onChange=${up('genre')} placeholder="例:ヒューマンドラマ" /></label><label>公開年<input type="number" inputmode="numeric" value=${f.release_year} onChange=${up('release_year')} /></label></div>
      <div class="two"><label>優先度${sel('priority', { S: 'S', A: 'A', B: 'B' })}</label><label>共通知識度${sel('commonness', { 3: '3(ほぼ誰でも)', 2: '2', 1: '1' })}</label></div>
      <label>最低限どこまで見るか<input value=${f.min_watch_note} onChange=${up('min_watch_note')} /></label>
      <label>目標本数(作品数・シーズン数)<input type="number" min="1" inputmode="numeric" value=${f.watch_target} onChange=${up('watch_target')} /></label>
      <label>一言メモ<input value=${f.memo} onChange=${up('memo')} /></label>
      <label class="check"><input type="checkbox" checked=${f.must_know} onChange=${up('must_know')} />配信がなくても知っておく</label>
      ${msg && html`<p class="warn">${msg}</p>`}
      <button class="btn primary" disabled=${busy} onClick=${() => submit()}>保存</button>
      <button class="btn" disabled=${busy} onClick=${() => submit({ hidden: !w.hidden }, w.hidden ? '一覧に戻しました' : '一覧から外しました(一覧の下「外した作品」から戻せます)')}>${w.hidden ? '一覧に戻す' : 'この作品を一覧から外す'}</button>
    </div>`}
  <//>`;
}

// 検索の候補(Wikipedia)から、そのまま足す
const guessCat = (d) => (/アニメ/.test(d) ? 'anime' : /ドラマ/.test(d) ? 'drama' : /映画/.test(d) ? 'movie' : 'other');
export function AddWork({ seed, onClose, toast }) {
  const [f, setF] = useState({ title: seed.title || '', category: seed.desc ? guessCat(seed.desc) : 'movie', region: /アメリカ|イギリス|韓国|海外|米国/.test(seed.desc || '') ? 'overseas' : 'japan', genre: '', status: 'unwatched', poster_url: '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  React.useEffect(() => {
    let live = true;
    if (seed.page) store.posterFor(seed).then((u) => { if (live && u) setF((x) => ({ ...x, poster_url: x.poster_url || u })); }).catch(() => {});
    return () => { live = false; };
  }, []);
  const up = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const sel = (k, o) => html`<select value=${f[k]} onChange=${up(k)}>${Object.entries(o).map(([v, l]) => html`<option key=${v} value=${v}>${l}</option>`)}</select>`;
  const submit = async (e) => {
    e.preventDefault();
    if (!f.title.trim()) { setMsg('作品名を入れてください'); return; }
    setBusy(true); setMsg('');
    try {
      const w = await store.saveWork({ title: f.title.trim(), category: f.category, region: f.region, genre: f.genre.trim(), status: f.status === 'watching' ? 'watching' : 'unwatched',
        watch_target: 1, min_watch_note: f.category === 'movie' ? 'この1本' : '第1シーズン', poster_url: f.poster_url, title_aliases: seed.page && seed.page !== f.title.trim() ? [seed.page] : [] });
      if (f.status === 'watched') await store.setStatus(w.id, 'watched');
      toast({ text: `足しました：${f.title.trim()}` }); onClose(w);
    } catch (err) { setMsg(err.message); setBusy(false); }
  };
  return html`<${Sheet} title="作品を足す" onClose=${() => onClose()}>
    <form class="form" onSubmit=${submit}>
      <div class="hero"><${Poster} w=${{ title: f.title || '？', poster_url: f.poster_url }} cls="big" /><div class="grow">
        <label>作品名<input value=${f.title} onChange=${up('title')} /></label>
        ${seed.desc && html`<p class="fine">${seed.desc}</p>`}</div></div>
      <div class="two"><label>種類${sel('category', CATS)}</label><label>日本／海外${sel('region', REGIONS)}</label></div>
      <label>ジャンル(なくてよい)<input value=${f.genre} onChange=${up('genre')} placeholder="例:ヒューマンドラマ・リアリティショー" /></label>
      <label>いまの状態${sel('status', { unwatched: '気になる(これから)', watching: '視聴中', watched: 'もう見た' })}</label>
      <label>ポスター画像のURL(自動で入ります)<input type="url" value=${f.poster_url} onChange=${up('poster_url')} placeholder="https://" /></label>
      ${msg && html`<p class="warn">${msg}</p>`}
      <button class="btn primary" disabled=${busy}>足す</button>
    </form>
  <//>`;
}
