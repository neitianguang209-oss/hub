// 作品の行・ポスター・「見た」の流れ(見た → ★ → シリーズの次作)
import React, { useState } from 'react';
import { html, Sheet, dateShort, daysBetween, monthOf, weekStart } from '../core.js';
import { SERVICES, SVC, CATS, catOf, av, isSub, nextInSeries } from './logic.js';
import * as store from './store.js';

export function Poster({ w, cls = '' }) {
  const [bad, setBad] = useState(false);
  return html`<span class=${'poster ' + cls} aria-hidden="true">${w.poster_url && !bad
    ? html`<img src=${w.poster_url} alt="" loading="lazy" referrerpolicy="no-referrer" onError=${() => setBad(true)} />`
    : w.title.slice(0, 8)}</span>`;
}

export const Stars = ({ n }) => (n ? html`<span class="stars" aria-label=${`★${n}`}>${'★'.repeat(n)}</span>` : null);

// 見放題で見られるところ(色つきの札)。レンタルは薄く
export function SvcTags({ w, t, rental = false }) {
  return SERVICES.filter(([s]) => isSub(w, s, t) || (rental && av(w, s).state === 'rental'))
    .map(([s, l]) => html`<span key=${s} class=${'tag c svc ' + s + (isSub(w, s, t) ? '' : ' rental')}>${l}${isSub(w, s, t) ? '' : ' レンタル'}</span>`);
}

export function untilTag(u, t) {
  if (!u) return null;
  const n = daysBetween(t, u.until);
  // 色はアプリ全体と同じ: 今日まで=赤 / あと3日以内=オレンジ / 1週間以内=黄 / それ以降=灰。「あと○日」を札にする
  const cls = n <= 0 ? 'late' : n <= 3 ? 'today' : n <= 7 ? 'tmr' : 'later';
  return html`<span class=${'tag solid due ' + cls}>${n <= 0 ? '今日まで' : n <= 7 ? `あと${n}日` : `${dateShort(u.until)}まで`}</span>`;
}

export function WorkRow({ w, t, onOpen, onSeen, sub, urg, rec }) {
  const done = w.status === 'watched';
  return html`<div class=${'work' + (done ? ' done' : '')}>
    <button class="work-main" style=${{ display: 'flex', gap: '12px' }} onClick=${() => onOpen(w.id)}>
      <${Poster} w=${w} />
      <span class="grow">
        <span class="ttl">${w.title}</span>
        <span class="meta">${CATS[catOf(w)]}${w.genre ? `・${w.genre}` : ''}${w.release_year ? `・${w.release_year}` : ''}${w.watch_target > 1 ? `・${w.watched_count}/${w.watch_target}` : ''}</span>
        <span class="tags">
          ${w.status === 'watching' && html`<span class="tag solid" style=${{ '--c': 'var(--tc)' }}>視聴中</span>`}
          ${rec && !done && w.status !== 'watching' && html`<span class="tag tc">おすすめ</span>`}
          ${w.is_trending && html`<span class="tag c" style=${{ '--c': 'var(--d-today)' }}>今話題</span>`}
          ${urgentTagOrNull(urg, t)}
          <${SvcTags} w=${w} t=${t} />
          <${Stars} n=${w.rating} />
          ${sub && html`<span class="fine">${sub}</span>`}
        </span>
      </span>
    </button>
    <div class="work-side">
      <button class=${'seen' + (done ? ' done' : '')} onClick=${() => onSeen(w)} aria-label=${done ? `「${w.title}」の★を付ける` : `「${w.title}」を見た`}>${done ? '見た✓' : w.watch_target > 1 ? '＋1' : '見た'}</button>
    </div>
  </div>`;
}
const urgentTagOrNull = (u, t) => (u ? untilTag(u, t) : null);

// 見た → ★と一言 → シリーズの次作、を1つの流れで
export function useSeenFlow(works, t, toast) {
  const [rateId, setRateId] = useState(null);
  const seen = async (w) => {
    if (w.status === 'watched') { setRateId(w.id); return; }
    try {
      const left = w.watch_target - w.watched_count;
      if (left > 1) {
        const next = await store.watch(w.id, 1);
        toast({ text: `「${w.title}」${next.watched_count}/${next.watch_target}を記録しました`, undo: () => store.watch(w.id, -1).catch((e) => toast({ text: e.message })) });
        return;
      }
      await store.watch(w.id, 1);
      setRateId(w.id);
    } catch (e) { toast({ text: `保存できませんでした：${e.message}` }); }
  };
  const rw = rateId && works.find((x) => x.id === rateId);
  const view = rw && html`<${RateSheet} key=${rw.id} w=${rw} works=${works} t=${t} toast=${toast} onClose=${() => setRateId(null)} />`;
  return [seen, view];
}

function RateSheet({ w, works, t, toast, onClose }) {
  const [n, setN] = useState(w.rating || 0);
  const [c, setC] = useState(w.comment || '');
  const [busy, setBusy] = useState(false);
  const nx = nextInSeries(works, w);
  const wk = weekStart(t);
  const pick = async (v) => {
    setN(v);
    try { await store.rate(w.id, v); } catch (e) { toast({ text: e.message }); }
  };
  const saveComment = async () => {
    setBusy(true);
    try { await store.rate(w.id, n, c); toast({ text: '一言を保存しました' }); onClose(); } catch (e) { toast({ text: e.message }); setBusy(false); }
  };
  const undo = async () => {
    try { await store.watch(w.id, -1); onClose(); toast({ text: '「見た」を取り消しました' }); } catch (e) { toast({ text: e.message }); }
  };
  return html`<${Sheet} title="見た！" onClose=${onClose}>
    <div class="hero"><${Poster} w=${w} cls="big" /><div class="grow"><b>${w.title}</b><p class="fine">${dateShort(t)}に見たことにしました</p>
      <button class="link" onClick=${undo}>まちがえた(取り消す)</button></div></div>
    <h3>どうだった？(押すだけで保存)</h3>
    <div class="stars big" role="radiogroup" aria-label="評価">${[1, 2, 3, 4, 5].map((v) => html`<button key=${v} role="radio" aria-checked=${n === v} class=${v <= n ? 'on' : ''} onClick=${() => pick(v)} aria-label=${`★${v}`}>★</button>`)}</div>
    <div class="form"><label>一言(なくてよい)<input value=${c} onChange=${(e) => setC(e.target.value)} placeholder="例:ラストが良かった" maxlength="300" /></label>
      ${c.trim() !== (w.comment || '') && html`<button class="btn soft" disabled=${busy} onClick=${saveComment}>一言を保存</button>`}</div>
    ${nx && html`<h3>次はこれ(${w.series_group})</h3>
      <div class="list"><div class="work"><${Poster} w=${nx} /><div class="grow"><b>${nx.title}</b><p class="fine">${nx.release_year || ''}</p>
        <div class="btnrow" style=${{ marginTop: '6px' }}>
          <button class="btn small primary" onClick=${async () => { try { await store.setStatus(nx.id, 'watching'); toast({ text: `「${nx.title}」を視聴中にしました` }); onClose(); } catch (e) { toast({ text: e.message }); } }}>見始める</button>
          <button class="btn small" onClick=${async () => { try { await store.setWeek(nx.id, wk); toast({ text: '今週見ように入れました' }); onClose(); } catch (e) { toast({ text: e.message }); } }}>今週見よう</button>
        </div></div></div></div>`}
    <button class="btn wide" onClick=${onClose}>閉じる</button>
  <//>`;
}

export const pinnedNow = (w, t) => w.pinned_month === monthOf(t);
export { SVC };
