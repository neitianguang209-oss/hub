// 「全体」(v22): 引いて見渡す画面。いまの残り・週の振り返り4枚・月の統計
import React, { useState } from 'react';
import { html, addDays, addMonth, weekStart } from './core.js';
import { usePrefs } from './prefs.js';
import { Radio, Carousel, Bars, Num, Skeleton, Empty, NavRow } from './ui.js';
import * as health from './health/store.js';
import { morningWeek, MorningMonth } from './todo/morning.js';
import { streakDays } from './todo/today.js';
import { LISTS, LIST_COLOR, SHORT, SHOP, orderOf, isOpen, offToday } from './todo/common.js';

const day = (x) => (x.completed_jst || '').slice(0, 10);
const byList = (xs) => { const m = new Map(); xs.forEach((x) => { const k = SHORT[x.list] || x.list; const o = m.get(k) || { label: k, n: 0, color: LIST_COLOR[x.list] }; o.n += 1; m.set(k, o); }); return [...m.values()].sort((a, b) => b.n - a.n); };
const Line = ({ k, children }) => html`<div><span class="k">${k}</span><span class="v">${children}</span></div>`;
const Health = ({ w, none }) => html`<div class="review">
  <${Line} k="歩数"><${Num} none=${none} v=${w.steps} fmt=${(x) => `${Math.round(x).toLocaleString()}歩`} /><//>
  <${Line} k="睡眠"><${Num} none=${none} v=${w.sleep} fmt=${(x) => `${(x / 60).toFixed(1)}時間`} /><//>
  <${Line} k="体重"><${Num} none=${none} v=${w.weight} fmt=${(x) => `${x.toFixed(1)}kg`} /><//>
  <${Line} k="気分"><${Num} none=${none} v=${w.mood} fmt=${(x) => `${x.toFixed(1)} / 5`} /><//>
  <${Line} k="筋トレ"><${Num} none=${none} v=${w.n ? w.workouts : null} fmt=${(x) => `${Math.round(x)}回`} /><//></div>`;

export function Overview({ s, h, t, real, go, onSweep }) {
  const p = usePrefs();
  const [range, setRange] = useState('week');
  const [cur, setCur] = useState(0);
  const [ym, setYm] = useState(t.slice(0, 7));
  const open = s.tasks.filter(isOpen), done = s.tasks.filter((x) => x.status === '完了' && x.completed_jst);
  const late = (xs) => xs.filter((x) => x.due && x.due < t && !offToday(x.list)).length;
  const rows = orderOf(p).map((k) => {
    const job = k === '就活', xs = job ? s.jobs : open.filter((x) => (k === '買い物' ? SHOP.includes(x.list) : x.list === k));
    const l = job ? xs.filter((j) => j.due && j.due < real).length : k === '買い物' ? 0 : xs.filter((x) => x.due && x.due < t).length;
    return { label: LISTS[k][0], n: xs.length, color: LISTS[k][1] || LIST_COLOR[k], note: l ? `期限切れ${l}` : '', onClick: () => go(k) };
  });
  if (s.loading && !s.tasks.length) {
    return html`<div><section class="card"><h3>いまの残り</h3><${Skeleton} n=${rows.length} h=${50} plain=${true} /></section>
      <h2 class="sec-title">振り返り</h2><div class="ph" style=${{ height: '340px' }}></div></div>`;
  }
  const none = h.syncedAt ? '記録なし' : h.loading ? '読み込み中' : '未読み込み';
  const streak = streakDays(s, h, p, t);
  const ws = weekStart(t), pw = addDays(ws, -7);
  const wk = done.filter((x) => day(x) >= ws && day(x) <= t), prev = done.filter((x) => day(x) >= pw && day(x) < ws);
  const m = morningWeek(s, h, p, t);
  // 週の初めに期限切れだったもの = 期限が週より前で、まだ終わっていないか、今週になって終えたもの
  const base = s.tasks.filter((x) => x.due && x.due < ws && !offToday(x.list) && (isOpen(x) || (x.status === '完了' && day(x) >= ws))).length;
  const now = late(open), d = now - base;
  const card = (title, sub, body) => html`<section class="mcard"><header><h3>${title}</h3><small>${sub}</small></header>${body}</section>`;
  const cards = [
    { key: 'done', label: '終えた数', node: card('終えた数', `先週は${prev.length}件`, html`<p class="bignum"><${Num} v=${wk.length} fmt=${(x) => `${Math.round(x)}件`} /></p>${wk.length ? html`<${Bars} rows=${byList(wk).slice(0, 6)} />` : html`<p class="muted">今週はまだありません。</p>`}${streak > 1 && html`<p class="fine">1件以上終えた日が、${streak}日続いています。</p>`}`) },
    { key: 'morning', label: '朝のこと', node: card('朝のこと', m.rest ? `休み${m.rest}日` : '', html`<${Bars} rows=${[{ label: '筋トレ', n: m.workouts, note: `目標${m.goal}` }, { label: '朝家事', n: m.kaji, note: '日' }, { label: '1捨て', n: m.junk }, { label: '掃除', n: m.clean }, { label: '洗濯', n: m.laundry }].map((r) => ({ ...r, color: 'var(--c-health)' }))} />${m.why && html`<p class="fine">やらなかった理由：${m.why}</p>`}`) },
    { key: 'health', label: '健康の週平均', node: card('健康の週平均', '記録した日だけで平均', html`<${Health} w=${health.thisWeek(h.days, t)} none=${none} />`) },
    { key: 'late', label: '期限切れの増減', node: card('期限切れの増減', '就活と掃除をのぞく', html`<p class="bignum"><${Num} v=${now} fmt=${(x) => `${Math.round(x)}件`} /><small>${d === 0 ? '週の初めと同じ' : `週の初めより${Math.abs(d)}件${d > 0 ? '増えた' : '減った'}`}</small></p>
      <${Bars} rows=${[{ label: '週の初め', n: base, color: 'var(--d-later)' }, { label: 'いま', n: now, color: 'var(--d-late)' }]} /><p class="fine">途中で期限を先にのばしたものは、週の初めの数に入りません。</p>`) },
  ];
  const mdone = done.filter((x) => day(x).startsWith(ym));
  const mh = (() => { const ds = h.days.filter((x) => x.day.startsWith(ym)); const avg = (k) => { const v = ds.map((x) => x[k]).filter((x) => x != null && x !== ''); return v.length ? v.reduce((a, b) => a + Number(b), 0) / v.length : null; };
    return { steps: avg('steps'), sleep: avg('sleep_min'), weight: avg('weight'), mood: avg('mood'), workouts: ds.filter((x) => x.workout || x.workout_min).length, n: ds.length }; })();
  return html`<div>
    <section class="card"><h3>いまの残り</h3><${Bars} rows=${rows} /></section>
    ${now > 0 && html`<div class="list"><${NavRow} late=${true} onClick=${onSweep} label="期限切れを1件ずつ" sub=${`${now}件`} /></div>`}
    <h2 class="sec-title">振り返り</h2>
    <${Radio} label="振り返る範囲" hideLabel=${true} value=${range} onChange=${setRange} options=${[['week', '今週'], ['month', '月']]} />
    ${range === 'week' ? html`<${Carousel} label="週の振り返り" items=${cards} index=${cur} onIndex=${setCur} />`
      : html`<div><div class="period-nav"><button type="button" class="iconbtn" onClick=${() => setYm(addMonth(ym, -1))} aria-label="前の月">‹</button><span class="grow">${+ym.slice(0, 4)}年${+ym.slice(5)}月</span>
          <button type="button" class="iconbtn" disabled=${ym >= t.slice(0, 7)} onClick=${() => setYm(addMonth(ym, 1))} aria-label="次の月">›</button></div>
        <section class="card" key=${'d' + ym}><h3>終えた数<small>${mdone.length}件</small></h3>${mdone.length ? html`<${Bars} rows=${byList(mdone)} />` : html`<${Empty} text="この月の記録はありません。" />`}</section>
        <section class="card"><h3>朝のこと</h3><${MorningMonth} s=${s} h=${h} t=${t} ym=${ym} /></section>
        <section class="card" key=${'h' + ym}><h3>健康の月平均</h3><${Health} w=${mh} none=${none} /></section></div>`}
    <div class="list navs"><${NavRow} href="#/done" label="完了したもの" sub=${`${done.length}件`} /></div>
  </div>`;
}
