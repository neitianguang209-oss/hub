// 作品カードと「＋1本見た」などの操作
import React, { useState } from 'react';
import { html, dateJa, monthOf } from '../core.js';
import { Icon } from '../icons.js';
import { SERVICES, SVC, CATS, REGIONS, STATUS, STATE, av, endings, needsCheck } from './logic.js';
import * as store from './store.js';

export const Pri = ({ p }) => html`<b class=${'pri ' + p} aria-label=${'優先度' + p}>${p}</b>`;

// 配信は「見放題・レンタル」を札で見せ、なし・不明は小さくまとめる
export function Services({ w, t }) {
  const rows = SERVICES.map(([s, l]) => {
    const a = av(w, s);
    const old = a.state === 'subscription' && a.ends_on && a.ends_on < t;
    return { s, l, state: old ? 'unknown' : a.state, note: a.scope_note };
  });
  const has = rows.filter((r) => r.state === 'subscription' || r.state === 'rental')
    .sort((a, b) => (a.state === 'rental') - (b.state === 'rental'));
  const rest = ['none', 'unknown'].map((k) => [k, rows.filter((r) => r.state === k).map((r) => r.l)]).filter(([, a]) => a.length);
  return html`<div class="svcs">
    ${has.map((r) => html`<span key=${r.s} class=${'svc ' + r.state}>${r.l}<small>${r.state === 'rental' ? 'レンタル' : '見放題'}${r.note ? '※' : ''}</small></span>`)}
    ${rest.map(([k, a]) => html`<span key=${k} class="svc-rest">${STATE[k]}：${a.join('・')}</span>`)}
  </div>`;
}

export function Card({ w, t, reason, onOpen, toast }) {
  const [busy, setBusy] = useState(false);
  const run = async (f) => {
    setBusy(true);
    try { await f(); } catch (e) { toast({ text: `保存できませんでした：${e.message}` }); }
    setBusy(false);
  };
  const plus = () => run(async () => {
    const next = await store.watch(w.id, 1);
    toast({
      text: next.status === 'watched' ? `「${w.title}」を視聴済にしました` : `「${w.title}」を記録しました（${next.watched_count}/${next.watch_target}）`,
      undo: () => run(() => store.watch(w.id, -1)),
    });
  });
  const pinned = w.pinned_month === monthOf(t);
  const ends = endings(w, t);
  const scopes = SERVICES.filter(([s]) => av(w, s).scope_note && ['subscription', 'rental'].includes(av(w, s).state));
  return html`<article class=${'work' + (w.status === 'watched' ? ' done' : '') + (busy ? ' busy' : '')}>
    ${ends.map((e) => html`<p class="ending" key=${e.service}>${dateJa(e.ends_on)}まで　${SVC[e.service]}で見放題終了予定</p>`)}
    <button class="work-t" onClick=${() => onOpen(w.id)}><${Pri} p=${w.priority} /><h3>${w.title}</h3><span class="chev"><${Icon} name="right" size=${16} /></span></button>
    <p class="meta">${REGIONS[w.region]}の${CATS[w.category]}${w.genre ? `　${w.genre}` : ''}${w.release_year ? `　${w.release_year}年` : ''}${w.series_group ? `　${w.series_group}` : ''}</p>
    ${(reason || w.is_trending) && html`<p class="tags">
      ${reason && html`<span class="tag why">${reason}</span>`}
      ${w.is_trending && html`<span class="tag hot">今話題</span>`}</p>`}
    ${w.memo && html`<p class="memo">${w.memo}</p>`}
    ${w.is_trending && w.trending_note && html`<p class="memo">話題の理由：${w.trending_note}</p>`}
    <dl class="facts">
      <dt>最低限</dt><dd>${w.min_watch_note || '未設定'}</dd>
      <dt>配信</dt><dd><${Services} w=${w} t=${t} />
        ${scopes.length > 0 && html`<details class="scope"><summary>※の範囲</summary>${scopes.map(([s, l]) => html`<p key=${s}>${l}：${av(w, s).scope_note}</p>`)}</details>`}</dd>
      <dt>進み具合</dt><dd class="progline"><span class="num">${w.watched_count} / ${w.watch_target}</span>
        <span class="bar"><i style=${{ width: Math.min(100, (w.watched_count / w.watch_target) * 100) + '%' }}></i></span></dd>
    </dl>
    <div class="acts">
      <select value=${w.status} disabled=${busy} aria-label="視聴状況" onChange=${(e) => { const v = e.target.value; run(() => store.setStatus(w.id, v)); }}>
        ${Object.entries(STATUS).map(([k, l]) => html`<option key=${k} value=${k}>${l}</option>`)}
      </select>
      <button class="btn primary" disabled=${busy} onClick=${plus}>＋1本見た</button>
      <button class=${'btn' + (pinned ? ' on' : '')} disabled=${busy} aria-pressed=${pinned} onClick=${() => run(() => store.pin(w.id, pinned ? '' : monthOf(t)))}><${Icon} name="pin" size=${15} />${pinned ? '固定中' : '今月見る'}</button>
    </div>
    ${needsCheck(w, t) && html`<p class="stale">配信状況：要確認</p>`}
  </article>`;
}
