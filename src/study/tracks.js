// 勉強タブ「続きから」(v12)。講座(YouTube の再生リスト)・本・過去問サイトごとに「次はここから」を1枚のカードにする。
// 「続きから」を押す → 次の動画が開いて時間を測り始める。終わったら次の画面のスクショを Muse か Claude に送る
// (または下の「ここまで進んだ」)→ 次の場所が新しくなり、測った時間が勉強の記録に入る。章の動画を全部見たらその章に「読んだ」が付く
import React, { useEffect, useState } from 'react';
import { html, today, daysBetween, addDays, dateShort, Sheet, Fold, Bar, copyText } from '../core.js';
import { Icon } from '../icons.js';
import * as store from './store.js';

export const KIND = { video: '動画', book: '参考書', drill: '問題集', web: 'サイト' };
const md = (d) => dateShort(d).replace(/（.）/, '');
const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)}時間${m % 60 ? `${m % 60}分` : ''}` : `${m}分`);
const withT = (url, t) => (url && t ? url + (url.includes('?') ? '&' : '?') + `t=${t}s` : url);
const shortTitle = (s) => String(s || '').replace(/【[^】]*】/g, '').trim() || s;

// 時間を測っているあいだ、経過分を1分ごとに出し直す
function useMinutesSince(iso) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!iso) return undefined;
    const id = setInterval(() => tick((x) => x + 1), 30000);
    return () => clearInterval(id);
  }, [iso]);
  return iso ? Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)) : null;
}

function AskMinutes({ tr, log, toast }) {
  const [m, setM] = useState('');
  const put = async (e) => {
    e.preventDefault();
    const n = Number(m);
    if (!Number.isInteger(n) || n < 1 || n > 1440) { toast({ text: '1〜1440 の分で入れてください' }); return; }
    try { await store.setMinutes(tr.id, log.id, n); toast({ text: `${n}分を記録しました` }); } catch (err) { toast({ text: err.message }); }
  };
  return html`<form class="askmin" onSubmit=${put}>
    <span class="grow">${md(log.day)} ${watchedText(log.from_n, log.to_n) || '前回の分'}。何分だった？</span>
    <input type="number" inputmode="numeric" min="1" value=${m} onChange=${(e) => setM(e.target.value)} placeholder="分" aria-label="かかった分" />
    <button class="btn small primary">入れる</button>
  </form>`;
}

// 進んだ範囲を言葉にする(n本目の途中まで、または n本目まで見終わり)
function watchedText(from, to, total) {
  if (from == null || to == null) return '';
  if (to === from) return `${from}本目の途中まで`;
  const last = to - 1;
  if (total && to > total) return from === last ? `${last}本目(最後)まで見終わり` : `${from}〜${last}本目(最後)まで`;
  return from === last ? `${from}本目を見た` : `${from}〜${last}本目を見た`;
}

// 「続きから」はふつうのリンク(YouTube やサイトがそのまま開く)。押したときに時間を測り始める
const startTimer = (tr, toast) => store.startTrack(tr.id).catch((err) => toast({ text: `時間を測り始められませんでした(${err.message})` }));
const linkOf = (tr) => withT(tr.next_url, tr.next_t);

export function TrackCard({ tr, sub, s, toast, onEdit, onMove }) {
  const t = today();
  const total = tr.items?.length || 0;
  const done = Math.max(0, Math.min(total, (tr.next_n || 1) - 1));
  const finished = total > 0 && (tr.next_n || 1) > total;
  const running = useMinutesSince(tr.started_at);
  const logs = s.logs.filter((l) => l.track_id === tr.id);
  const ask = logs.filter((l) => l.minutes == null && l.from_n !== l.to_n && daysBetween(l.day, t) <= 3).slice(0, 2);
  const week = s.records.filter((r) => r.track_id === tr.id && daysBetween(r.day, t) < 7).reduce((a, r) => a + (r.minutes || 0), 0);
  const notes = logs.filter((l) => l.note);
  // 試験日までに終わらせるペース(動画の本数)
  let pace = null;
  if (sub.exam_date && total && !finished) {
    const from = sub.start_date && sub.start_date > t ? sub.start_date : t;
    const days = Math.max(1, daysBetween(from, addDays(sub.exam_date, -14)));
    const rest = total - done;
    const per = rest / days;
    pace = per >= 1 ? `1日 ${Math.ceil(per)}本` : `${Math.max(1, Math.floor(1 / per))}日に1本`;
  }
  const url = linkOf(tr);
  const copy = async () => { await copyText(url); toast({ text: 'リンクをコピーしました' }); };
  const stop = async (minutes) => {
    try {
      const r = await store.stopTrack(tr.id, minutes);
      toast({ text: minutes === 0 ? '測るのをやめました' : `${fmtMin(r.minutes || 0)}を記録しました` });
    } catch (err) { toast({ text: err.message }); }
  };
  return html`<div class=${'track' + (running != null ? ' running' : '')}>
    <div class="track-h"><span class="tag">${KIND[tr.kind] || '動画'}</span><b class="grow">${tr.name}</b>
      <button class="link" onClick=${() => onEdit(tr)}>直す</button></div>
    <p class="track-next">${finished ? '全部終わりました 🎉' : html`次は <b>${tr.kind === 'video' && tr.next_n ? `${tr.next_n}本目 ` : ''}${shortTitle(tr.next_title) || (tr.kind === 'video' ? '(未設定)' : 'はじめから')}</b>`}</p>
    ${url && !finished && html`<p class="track-link"><a href=${url} target="_blank" rel="noopener" onClick=${() => !tr.started_at && startTimer(tr, toast)}>${url.replace(/^https:\/\/(www\.)?/, '').replace(/&list=[^&]+/, '')}</a>
      <button class="link" onClick=${copy}>コピー</button></p>`}
    ${total > 0 && html`<div class="study-prog"><${Bar} n=${done} d=${total} /><span class="fine num">${done}/${total}本</span></div>`}
    ${(pace || week > 0) && html`<p class="fine">${pace ? `試験の2週間前までに終えるなら ${pace}` : ''}${pace && week ? ' ・ ' : ''}${week ? `この7日で ${fmtMin(week)}` : ''}</p>`}
    ${running != null
      ? html`<div class="track-run"><span class="grow">⏱ 測っています ${fmtMin(running)}</span>
          <button class="btn small" onClick=${() => stop(0)}>やめる</button>
          <button class="btn small primary" onClick=${() => stop()}>終わった</button></div>
        <p class="fine">次の動画の画面をスクショして Muse か Claude に送ると、続きと時間がまとめて入ります。</p>`
      : html`<div class="chips wrap">
          ${url
            ? html`<a class="btn primary" href=${url} target="_blank" rel="noopener" onClick=${() => startTimer(tr, toast)}><${Icon} name="play" size=${16} />${tr.kind === 'video' ? 'YouTubeで続きから' : '続きから'}</a>`
            : html`<button class="btn primary" onClick=${() => startTimer(tr, toast)}><${Icon} name="play" size=${16} />始める</button>`}
          <button class="btn" onClick=${() => onMove(tr)}>ここまで進んだ</button></div>`}
    ${ask.map((l) => html`<${AskMinutes} key=${l.id} tr=${tr} log=${l} toast=${toast} />`)}
    ${logs.length > 0 && html`<${Fold} id=${'track-log-' + tr.id} title="これまで" count=${logs.length} open=${false}>
      ${logs.slice(0, 8).map((l) => html`<div class="scorerow" key=${l.id}><span>${md(l.day)}</span>
        <span class="grow">${tr.kind === 'video' ? watchedText(l.from_n, l.to_n, total) || '時間だけ' : l.from_n !== l.to_n && l.to_n != null ? `${l.from_n ?? ''}→${l.to_n}` : '時間だけ'}${l.note ? `「${l.note}」` : ''}</span>
        <span class="fine">${l.minutes ? fmtMin(l.minutes) : '−'}</span></div>`)}
    <//>`}
    ${notes.length > 0 && html`<p class="fine">メモ ${notes.length}件(「これまで」の中)</p>`}
  </div>`;
}

// 「ここまで進んだ」: 次にやる場所を選ぶ(動画は一覧から、本・サイトはページか題)
export function MoveSheet({ tr, onClose, toast }) {
  const items = tr.items || [];
  const [n, setN] = useState(Math.min((tr.next_n || 1) + 1, items.length + 1));
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [min, setMin] = useState('');
  // 開いたとき、いま選んでいる行(次の1本)を見える所へ
  useEffect(() => { document.querySelector('.picklist .pick.on')?.scrollIntoView({ block: 'center' }); }, []);
  const send = async () => {
    const a = { id: tr.id, note };
    if (min !== '') a.minutes = Number(min);
    if (items.length) a.next_n = n;
    else if (/^\d+$/.test(text.trim())) a.next_page = Number(text.trim());
    else if (/^https?:\/\//.test(text.trim())) a.next_url = text.trim();
    else if (text.trim()) a.next_title = text.trim();
    else { toast({ text: '次にやるところを入れてください' }); return; }
    try {
      const r = await store.progressTrack(a);
      onClose();
      toast({ text: `次は「${shortTitle(r.next_title) || ''}」から${r.minutes ? `(${fmtMin(r.minutes)}を記録)` : ''}` });
    } catch (err) { toast({ text: err.message }); }
  };
  return html`<${Sheet} title=${`${tr.name}：次はどこから？`} onClose=${onClose}>
    ${items.length
      ? html`<div class="picklist">${items.map((it) => html`<button key=${it.n} class=${'pick' + (it.n === n ? ' on' : '') + (it.n < (tr.next_n || 1) ? ' past' : '')} onClick=${() => setN(it.n)}>
          <span class="num">${it.n}</span><span class="grow">${shortTitle(it.title)}</span></button>`)}
          <button class=${'pick' + (n === items.length + 1 ? ' on' : '')} onClick=${() => setN(items.length + 1)}><span class="num">✓</span><span class="grow">全部見終わった</span></button></div>`
      : html`<label class="form">次のページ・題・リンク<input value=${text} onChange=${(e) => setText(e.target.value)} placeholder="例：121(ページ)/ 第4回 / https://…" /></label>`}
    <div class="form">
      <label>かかった時間(分)。空なら測った分<input type="number" inputmode="numeric" min="0" value=${min} onChange=${(e) => setMin(e.target.value)} /></label>
      <label>ひとことメモ(なくてよい)<input value=${note} onChange=${(e) => setNote(e.target.value)} placeholder="例：係数のところがあやしい" /></label>
      <button class="btn primary" onClick=${send}>ここから続ける</button>
    </div>
  <//>`;
}

// 続きカードを足す・直す。動画は再生リストの URL を貼ると中身を読み込む(複数なら順につなぐ)
export function EditTrack({ tr, subjects, onClose, toast }) {
  const isNew = !tr.id;
  const [v, setV] = useState({ name: tr.name || '', subject_id: tr.subject_id || subjects[0]?.id || '', kind: tr.kind || 'video', source_url: tr.source_url || '' });
  const [lists, setLists] = useState(null); // 読み込んだ再生リスト [{title, items, chapter_id}]
  const [busy, setBusy] = useState(false);
  const sub = subjects.find((x) => x.id === v.subject_id);
  const chapters = sub?.chapters || [];
  const up = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const fetchLists = async () => {
    const urls = v.source_url.split(/\s+/).filter(Boolean);
    if (!urls.length) { toast({ text: '再生リストの URL を貼ってください' }); return; }
    setBusy(true);
    try {
      const ls = await store.readPlaylists(urls);
      // 再生リストの数と章の数が同じなら、順に章を当てる
      setLists(ls.map((l, i) => ({ ...l, chapter_id: ls.length === chapters.length ? chapters[i].id : '' })));
      if (!v.name) setV({ ...v, name: ls[0].title });
    } catch (err) { toast({ text: err.message }); }
    setBusy(false);
  };
  const save = async (hidden = false) => {
    if (!v.name.trim()) { toast({ text: '名前を入れてください' }); return; }
    const a = { id: tr.id || `t${Date.now().toString(36)}`, subject_id: v.subject_id, name: v.name.trim(), kind: v.kind, source_url: v.source_url.trim(), sort: tr.sort ?? 100, hidden };
    if (lists) {
      let n = 0;
      a.items = lists.flatMap((l) => l.items.map((it) => ({ n: ++n, title: it.title, url: it.url, chapter_id: l.chapter_id || '' })));
      if (isNew) a.next_n = 1;
    } else if (isNew && v.kind !== 'video') {
      a.items = [];
    }
    try {
      await store.saveTrack(a);
      onClose();
      toast({ text: hidden ? '一覧から外しました' : '保存しました' });
    } catch (err) { toast({ text: err.message }); }
  };
  return html`<${Sheet} title=${isNew ? '続きカードを足す' : tr.name} onClose=${onClose}>
    <div class="form">
      <div class="chips wrap">${Object.entries(KIND).map(([k, l]) => html`<button type="button" key=${k} class=${'chip' + (v.kind === k ? ' on' : '')} onClick=${() => setV({ ...v, kind: k })}>${l}</button>`)}</div>
      <label>科目<select value=${v.subject_id} onChange=${up('subject_id')}>${subjects.map((x) => html`<option key=${x.id} value=${x.id}>${x.name}</option>`)}</select></label>
      <label>名前<input value=${v.name} onChange=${up('name')} placeholder=${v.kind === 'video' ? '例：キズナアカリの音楽理論' : v.kind === 'book' ? '例：みんなが欲しかった FPの教科書' : v.kind === 'drill' ? '例：みんなが欲しかった FPの問題集' : '例：FP2級過去問道場'} /></label>
      <label>${v.kind === 'video' ? '再生リストの URL(いくつでも。順につなぎます)' : 'リンク(なくてよい)'}
        <textarea rows="3" value=${v.source_url} onChange=${up('source_url')} placeholder="https://www.youtube.com/playlist?list=…"></textarea></label>
      ${v.kind === 'video' && html`<button type="button" class="btn" onClick=${fetchLists} disabled=${busy}>${busy ? '読み込み中…' : isNew ? '再生リストを読み込む' : '再生リストを読み込み直す'}</button>`}
      ${lists && html`<div>${lists.map((l, i) => html`<div class="chrow" key=${l.list}><span class="grow">${l.title || l.list}<br /><span class="fine">${l.items.length}本</span></span>
        ${chapters.length > 0 && html`<select value=${l.chapter_id} aria-label="当てる章" onChange=${(e) => setLists(lists.map((x, j) => (j === i ? { ...x, chapter_id: e.target.value } : x)))}>
          <option value="">章なし</option>${chapters.map((c) => html`<option key=${c.id} value=${c.id}>${c.name}</option>`)}</select>`}</div>`)}
        <p class="fine">全${lists.reduce((a, l) => a + l.items.length, 0)}本。章を当てると、その章の動画を見終わったとき「読んだ」が付きます。</p></div>`}
      ${!isNew && tr.items?.length > 0 && !lists && html`<p class="fine">いまの中身：${tr.items.length}本(読み込み直しても、次の番号はそのまま)</p>`}
      <button class="btn primary" onClick=${() => save()} disabled=${busy || (isNew && v.kind === 'video' && !lists)}>保存する</button>
      ${!isNew && html`<button type="button" class="btn danger" onClick=${() => save(true)}>このカードを一覧から外す(記録は残る)</button>`}
    </div>
  <//>`;
}

// いまから勉強: 科目を選ぶ → 何でやるか(動画・参考書・問題集・サイト)を選ぶ → そのまま始める
export function Chooser({ s, toast, onMove }) {
  const subs = s.subjects.filter((x) => (s.tracks || []).some((t) => t.subject_id === x.id));
  const [pick, setPick] = useState(() => { try { return localStorage.getItem('hub:study:pick') || ''; } catch (_) { return ''; } });
  const sub = subs.find((x) => x.id === pick) || subs[0];
  if (!sub) return null;
  const choose = (id) => { setPick(id); try { localStorage.setItem('hub:study:pick', id); } catch (_) { /* 何もしない */ } };
  const list = s.tracks.filter((t) => t.subject_id === sub.id);
  const running = s.tracks.filter((t) => t.started_at);
  return html`<section class="card chooser">
    <h2>いまから勉強</h2>
    <div class="chips wrap" role="group" aria-label="科目">${subs.map((x) => html`<button key=${x.id} class=${'chip' + (x.id === sub.id ? ' on' : '')} aria-pressed=${x.id === sub.id} onClick=${() => choose(x.id)}>${x.name}</button>`)}</div>
    <div class="how">${list.map((t) => {
      const total = t.items?.length || 0;
      const where = t.kind === 'video' && t.next_n ? (total && t.next_n > total ? '全部見終わり' : `${t.next_n}本目から`) : shortTitle(t.next_title) || 'はじめから';
      const href = t.started_at ? '' : linkOf(t);
      const inner = html`<span class="tag">${KIND[t.kind] || '動画'}</span><b>${t.name}</b><span class="fine">${t.started_at ? '測っています → 押して記録' : where}</span>`;
      return href
        ? html`<a key=${t.id} class="howbtn" href=${href} target="_blank" rel="noopener" onClick=${() => startTimer(t, toast)}>${inner}</a>`
        : html`<button key=${t.id} class=${'howbtn' + (t.started_at ? ' on' : '')} onClick=${() => (t.started_at ? onMove(t) : startTimer(t, toast))}>${inner}</button>`;
    })}</div>
    ${running.length > 0 && html`<p class="fine">測っているもの：${running.map((t) => t.name).join('、')}</p>`}
  </section>`;
}
