// 作品カードと「＋1本見た」などの操作
import React, { useState } from 'react';
import { html, dateJa, monthOf } from '../core.js';
import { SERVICES, SVC, CATS, FLAG, PRI, STATUS, STATE, STATE_MARK, av, endings, needsCheck } from './logic.js';
import * as store from './store.js';

export function Services({ w, t }) {
  return html`<div class="svcs">${SERVICES.map(([s, l]) => {
    const a = av(w, s);
    const old = a.state === 'subscription' && a.ends_on && a.ends_on < t;
    const state = old ? 'unknown' : a.state;
    return html`<span key=${s} class=${'svc ' + state} title=${l + ' ' + STATE[state]} aria-label=${l + ' ' + STATE[state]}>
      <i>${STATE_MARK[state]}</i>${l}${a.scope_note && state !== 'unknown' ? '※' : ''}</span>`;
  })}</div>`;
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
  const scopes = SERVICES.filter(([s]) => av(w, s).scope_note && av(w, s).state !== 'unknown');
  return html`<article class=${'work' + (w.status === 'watched' ? ' done' : '') + (busy ? ' busy' : '')}>
    <button class="work-t" onClick=${() => onOpen(w.id)}><h3>${w.title}</h3><span class="chev">›</span></button>
    <p class="meta"><b class=${'pri ' + w.priority}>${PRI[w.priority]} ${w.priority}</b>｜${FLAG[w.region]} ${CATS[w.category]}${w.genre ? '｜' + w.genre : ''}${w.release_year ? `｜${w.release_year}年` : ''}</p>
    ${(reason || w.is_trending || w.series_group) && html`<p class="tags">
      ${reason && html`<span class="tag why">${reason}</span>`}
      ${w.is_trending && html`<span class="tag hot">今話題</span>`}
      ${w.series_group && html`<span class="tag">${w.series_group}</span>`}</p>`}
    ${w.memo && html`<p class="memo">「${w.memo}」</p>`}
    ${w.is_trending && w.trending_note && html`<p class="memo">話題の理由：${w.trending_note}</p>`}
    <div class="line"><span class="k">配信</span><${Services} w=${w} t=${t} /></div>
    ${scopes.map(([s, l]) => html`<p class="scope" key=${s}>※${l}：${av(w, s).scope_note}</p>`)}
    <div class="line"><span class="k">最低限</span><span>${w.min_watch_note || '未設定'}</span></div>
    <div class="line"><span class="k">進み具合</span><span class="num">${w.watched_count} / ${w.watch_target}</span>
      <span class="bar"><i style=${{ width: Math.min(100, (w.watched_count / w.watch_target) * 100) + '%' }}></i></span></div>
    <div class="acts">
      <select value=${w.status} disabled=${busy} aria-label="視聴状況" onChange=${(e) => { const v = e.target.value; run(() => store.setStatus(w.id, v)); }}>
        ${Object.entries(STATUS).map(([k, l]) => html`<option key=${k} value=${k}>${l}</option>`)}
      </select>
      <button class="btn primary" disabled=${busy} onClick=${plus}>＋1本見た</button>
      <button class=${'btn' + (pinned ? ' on' : '')} disabled=${busy} aria-pressed=${pinned} onClick=${() => run(() => store.pin(w.id, pinned ? '' : monthOf(t)))}>${pinned ? '固定中📌' : '今月見る📌'}</button>
    </div>
    ${ends.map((e) => html`<p class="ending" key=${e.service}>🔥 ${dateJa(e.ends_on)}まで ${SVC[e.service]}で見放題終了予定</p>`)}
    ${needsCheck(w, t) && html`<p class="stale">配信状況：要確認</p>`}
  </article>`;
}
