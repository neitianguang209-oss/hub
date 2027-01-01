// 「これから」(v21): 期限を日付の順に見せる。7日先までは1日ずつ、その先は月ごと。きょう・To Do・就活で同じ並べ方を使う
import React, { useState } from 'react';
import { html, daysBetween, addDays, dateShort, dueClass, DUE_COLOR } from '../core.js';
import { Group, Skeleton } from '../ui.js';

const wdOf = (d) => dateShort(d).match(/（(.)）/)[1];
const near = (n) => (n <= 0 ? '今日' : n === 1 ? '明日' : n === 2 ? 'あさって' : `あと${n}日`);
const DAYS_AHEAD = 7;

// 行の下に添える一言(月ごとのまとまりの中だけ): 1/15(金)・あと24日
export const dueNote = (due, t, time = '') => `${dateShort(due).replace('（', '(').replace('）', ')')}${time ? ` ${time}` : ''}・${near(daysBetween(t, due))}`;

// entries = { key, due, at(時刻。並べる用), … }。render(entry, month) の month は、月ごとのまとまりの中かどうか
export function Timeline({ entries, t, render, scope }) {
  const xs = [...entries].sort((a, b) => a.due.localeCompare(b.due) || String(a.at || '99').localeCompare(String(b.at || '99')));
  const groups = new Map();
  xs.forEach((e) => {
    const k = daysBetween(t, e.due) <= DAYS_AHEAD ? e.due : e.due.slice(0, 7);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(e);
  });
  return [...groups].map(([k, es]) => {
    if (k.length === 7) {
      const y = k.slice(0, 4) === t.slice(0, 4) ? '' : `${k.slice(0, 4)}年`;
      const label = k === t.slice(0, 7) ? '今月のこのあと' : `${y}${+k.slice(5)}月`;
      return html`<${Group} key=${k} id=${`up21:${scope}:${k}`} label=${label} count=${es.length} color="var(--d-later)"><div class="list">${es.map((e) => render(e, true))}</div><//>`;
    }
    return html`<section class="upday" key=${k} style=${{ '--gc': DUE_COLOR[dueClass(k, t)] }}>
      <h3><b class="num">${+k.slice(5, 7)}/${+k.slice(8)}</b><span>${wdOf(k)}</span><em>${near(daysBetween(t, k))}</em></h3>
      <div class="list">${es.map((e) => render(e, false))}</div></section>`;
  });
}

// 明日から2週間。数字は件数。押すとその日だけになる
function Strip({ entries, from, picked, onPick, t }) {
  const n = {};
  entries.forEach((e) => { n[e.due] = (n[e.due] || 0) + 1; });
  const days = Array.from({ length: 14 }, (_, i) => addDays(from, i));
  return html`<div class="upstrip" role="group" aria-label="明日から2週間">
    ${days.slice(0, 7).map((d) => html`<span class="wd" key=${'w' + d}>${wdOf(d)}</span>`)}
    ${days.map((d, i) => html`<button type="button" key=${d} class=${(n[d] ? 'has' : '') + (picked === d ? ' on' : '')} style=${{ '--gc': DUE_COLOR[dueClass(d, t)] }} aria-pressed=${picked === d}
      aria-label=${`${dateShort(d)} ${n[d] || 0}件`} onClick=${() => onPick(picked === d ? '' : d)}><span class="num">${i === 0 || d.endsWith('-01') ? `${+d.slice(5, 7)}/${+d.slice(8)}` : +d.slice(8)}</span><i class="num">${n[d] || ''}</i></button>`)}
  </div>`;
}

export function Upcoming({ entries, t, from, render, onAdd, loading, unread }) {
  const [picked, setPicked] = useState('');
  const day = picked >= from ? picked : '';
  const shown = day ? entries.filter((e) => e.due === day) : entries;
  return html`<div class="upcoming">
    <h2 class="sec-title"><span class="dot" style=${{ background: 'var(--d-week)' }}></span>これから<small class="fine">${entries.length}件</small>
      ${day && html`<button type="button" class="more-link" onClick=${() => setPicked('')}>ぜんぶ見る</button>`}</h2>
    <${Strip} entries=${entries} from=${from} picked=${day} onPick=${setPicked} t=${t} />
    <${Timeline} entries=${shown} t=${t} render=${render} scope="today" />
    ${loading && html`<${Skeleton} n=${3} />`}${!loading && !shown.length && html`<p class="empty mini">${unread ? 'まだ読み込めていません。' : day ? `${dateShort(day)}の期限や予定はありません。` : 'この先の期限や予定はありません。'}</p>`}
    ${day && html`<button type="button" class="btn small wide" onClick=${() => onAdd(day)}>＋ ${dateShort(day)}までのことを足す</button>`}
  </div>`;
}
