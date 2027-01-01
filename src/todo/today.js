// 「きょう」(v22): 予定 → 今日やること(To Do と就活をまとめて急ぎ順) → 朝のこと(横送りカード) → これから
// 見出しの下に、期限切れ・いまのカテゴリ・残りが付いてくる帯(Tracking Shot)を置く
import React, { useEffect, useRef, useState } from 'react';
import { html, daysBetween, addDays, lsGet, lsSet } from '../core.js';
import { usePrefs } from '../prefs.js';
import { Skeleton, Empty, celebrate } from '../ui.js';
import { go as anim, onceToday, MS } from '../motion.js';
import * as health from '../health/store.js';
import { Morning, buildModel, catsOf, isRest } from './morning.js';
import { JobRow, EventRow } from './jobs.js';
import { Upcoming, dueNote } from './upcoming.js';
import { Row, isOpen, offToday, prank } from './common.js';

// 過ぎた締切のうち、きょうに並べるのはこの日数まで。古いものは「片づける」1行にまとめる
export const RECENT_DAYS = 7;

// t = きょう(夜中3時までは前の日)、real = 実際の日付(締切や予定はこちら)
export function todayItems(s, t, real) {
  const todos = s.tasks.filter((x) => isOpen(x) && x.due && x.due <= t && !offToday(x.list));
  const due = s.jobs.filter((j) => j.due && j.due <= real);
  const jobsNow = due.filter((j) => daysBetween(j.due, real) <= RECENT_DAYS);
  const jobsOld = due.filter((j) => daysBetween(j.due, real) > RECENT_DAYS);
  return { todos, jobsNow, jobsOld };
}
// 画面の見出しと下のボタンの赤い数字で、同じ数を使う
export function todayCount(s, h, prefs, t, real) {
  const { todos, jobsNow } = todayItems(s, t, real);
  return todos.length + jobsNow.length + buildModel(s, h, prefs, t).left;
}
export const lateItems = (s, t, real) => {
  const { todos, jobsNow } = todayItems(s, t, real);
  return [...todos.filter((x) => x.due < t).map((x) => ({ key: x.id, due: x.due, x })), ...jobsNow.filter((j) => j.due < real).map((j) => ({ key: j.id, due: j.due, job: j }))]
    .sort((a, b) => a.due.localeCompare(b.due) || prank(a.x) - prank(b.x));
};

const hm = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
// 予定: 就活の面接・説明会は題名つき。ほかはカレンダーから届く「時間と種類」だけ
function schedule(events, prefs, real) {
  const own = (events || []).filter((e) => e.day === real).map((e) => ({ key: e.id, at: +e.time.slice(0, 2) * 60 + +e.time.slice(3), time: e.time === '00:00' ? '' : e.time, kind: '就活', title: `${e.company}　${e.title}`, job: true }));
  const busy = ((prefs.study_busy?.days || {})[real] || [])
    .filter(([a, b, k]) => !(a === 0 && b >= 1440) && !(k === '就活' && own.some((o) => Math.abs(o.at - a) <= 30)))
    .map(([a, b, k]) => ({ key: `b${a}-${b}-${k}`, at: a, time: a === 0 ? `〜${hm(b)}` : `${hm(a)}〜${b >= 1440 ? '' : hm(b)}`, kind: k, title: '' }));
  return [...own, ...busy].sort((a, b) => a.at - b.at);
}
function Schedule({ events, prefs, real, go }) {
  const [all, setAll] = useState(false);
  const xs = schedule(events, prefs, real);
  if (!xs.length) return null;
  return html`<div class="sched" aria-label="今日の予定">
    ${(all ? xs : xs.slice(0, 3)).map((e) => (e.job ? html`<button type="button" key=${e.key} class="schedrow job" onClick=${() => go('就活')}><b class="num">${e.time || '終日'}</b><span>${e.title}</span></button>`
      : html`<div key=${e.key} class="schedrow"><b class="num">${e.time || '終日'}</b><span>${e.kind}</span></div>`))}
    ${xs.length > 3 && html`<button type="button" class="more-link" aria-expanded=${all} onClick=${() => setAll(!all)}>${all ? 'とじる' : `ほか${xs.length - 3}件`}</button>`}
  </div>`;
}

// 付いてくる帯。期限切れはカードの外に固定。1日1回だけ、後ろの色が伸びて気づかせる(Dolly Zoom)
function Band({ late, cats, cur, total, onLate, onCat, day }) {
  const pill = useRef(null);
  useEffect(() => {
    if (!late || !onceToday('late', day)) return;
    anim(pill.current, [{ transform: 'scale(.6)' }, { transform: 'scale(1.16,1.35)' }, { transform: 'none' }], MS.zoom, { pseudoElement: '::before' });
  }, [late > 0]);
  const i = Math.min(cur, cats.length - 1), c = cats[i];
  if (!late && !c) return null;
  return html`<div class="band">
    ${late > 0 && html`<button type="button" class="latepill" ref=${pill} onClick=${onLate} aria-label=${`期限切れ${late}件を片づける`}><span>期限切れ <b class="num">${late}</b></span></button>`}
    ${c && html`<button type="button" class="nowcat" onClick=${onCat} aria-label=${`朝のこと ${c.name}へ`}><span><b>${c.name}</b> ${c.left ? `あと${c.left}` : '済み'}<small class="num">今日 あと${total}件</small></span>
      <i aria-hidden="true">${cats.map((x, k) => html`<u key=${x.id} class=${(x.left ? '' : 'd') + (k === i ? ' c' : '')}></u>`)}</i></button>`}
  </div>`;
}

const LIMIT = 5;
export function Today({ s, h, t, real, rowProps, go, toast, onJob, onAdd, onSweep, onTask, total }) {
  const prefs = usePrefs();
  const mo = buildModel(s, h, prefs, t);
  const cats = catsOf(mo);
  const [cur, setCur] = useState(() => { const i = cats.findIndex((c) => c.left); return i < 0 ? 0 : i; });
  const api = useRef(null), mref = useRef(null);
  const { todos, jobsNow, jobsOld } = todayItems(s, t, real);
  const [all, setAll0] = useState(lsGet('hub:today:all') === '1');
  const setAll = (v) => { setAll0(v); lsSet('hub:today:all', v ? '1' : null); };
  const items = [...jobsNow.map((j) => ({ key: j.id, due: j.due, job: j })), ...todos.map((x) => ({ key: x.id, due: x.due, x }))]
    .sort((a, b) => a.due.localeCompare(b.due) || (a.job ? 0 : 1) - (b.job ? 0 : 1) || prank(a.x) - prank(b.x) || String((a.x || a.job).title).localeCompare(String((b.x || b.job).title), 'ja'));
  const shown = all ? items : items.slice(0, LIMIT);
  const late = lateItems(s, t, real).length;
  const loading = s.loading && !s.tasks.length;
  // 今日の分が全部終わった瞬間(1日1回)
  const before = useRef(null);
  useEffect(() => {
    if (before.current > 0 && total === 0 && s.syncedAt && onceToday('done', t)) celebrate();
    before.current = total;
  }, [total]);
  const open = s.tasks.filter(isOpen);
  // これから: To Do・就活の締切・就活の予定(面接など)を全部まぜて日付順に
  const coming = [...open.filter((x) => x.due && x.due > t && !offToday(x.list)).map((x) => ({ key: x.id, due: x.due, x })),
    ...s.jobs.filter((j) => j.due && j.due > real).map((j) => ({ key: j.id, due: j.due, at: j.time, job: j })),
    ...(s.events || []).filter((e) => e.day > real).map((e) => ({ key: 'e' + e.id, due: e.day, at: e.time, ev: e }))];
  const shop = open.filter((x) => x.list === '食材' || x.list === '日用品').length;
  // つづけて何日: 休む日はとばして数える
  const m = prefs.morning || {};
  const doneDays = new Set(s.tasks.filter((x) => x.status === '完了' && x.completed_jst && (x.completed_by === '本人' || x.list === '掃除')).map((x) => x.completed_jst.slice(0, 10)));
  Object.keys(m.log || {}).forEach((d) => { if (m.log[d].c > 0) doneDays.add(d); });
  h.days.filter((d) => d.workout_min > 0).forEach((d) => doneDays.add(d.day));
  let streak = 0;
  for (let d = doneDays.has(t) || isRest(m, t) ? t : addDays(t, -1), n = 0; n < 400 && (doneDays.has(d) || isRest(m, d)); d = addDays(d, -1), n += 1) { if (doneDays.has(d)) streak += 1; }
  const wk = health.thisWeek(h.days, t);

  return html`<div>
    <${Band} late=${late} cats=${cats} cur=${cur} total=${total} day=${t} onLate=${onSweep} onCat=${() => mref.current?.scrollIntoView({ block: 'start' })} />
    <${Schedule} events=${s.events} prefs=${prefs} real=${real} go=${go} />

    <h2 class="sec-title"><span class="dot" style=${{ background: 'var(--d-today)' }}></span>今日やること<small class="fine">${items.length}件</small>
      ${late > 0 && html`<button type="button" class="more-link" onClick=${onSweep}>期限切れを片づける ›</button>`}</h2>
    ${loading ? html`<${Skeleton} n=${3} />` : items.length === 0 ? html`<${Empty} s=${s} text="今日までのものはありません。" act="今日やることを足す" onAct=${() => onAdd(t)} />`
      : html`<div class="list">${shown.map((it) => (it.job
        ? html`<${JobRow} key=${it.key} j=${it.job} t=${real} toast=${toast} onOpen=${onJob} compact=${true} />`
        : html`<${Row} key=${it.key} x=${it.x} ...${rowProps} />`))}
        ${items.length > LIMIT && html`<button type="button" class="morebar" aria-expanded=${all} onClick=${() => setAll(!all)}>${all ? 'とじる' : `もっと見る(あと${items.length - LIMIT}件)`}</button>`}</div>`}
    ${jobsOld.length > 0 && html`<button type="button" class="linkbar" onClick=${() => go('就活')}><span>過ぎた就活の締切 ${jobsOld.length}件を片づける</span><span>›</span></button>`}

    <div ref=${mref} class="mstart"><${Morning} s=${s} h=${h} t=${t} toast=${toast} model=${mo} cats=${cats} cur=${cur} setCur=${setCur} api=${api} onTask=${onTask} /></div>

    <${Upcoming} entries=${coming} t=${real} from=${addDays(t, 1)} onAdd=${onAdd} loading=${loading} unread=${!s.syncedAt} render=${(it, month) => (it.job
      ? html`<${JobRow} key=${it.key} j=${it.job} t=${real} toast=${toast} onOpen=${onJob} compact=${true} note=${month ? dueNote(it.due, real, it.job.time) : it.job.time ? `${it.job.time}まで` : ''} />`
      : it.ev ? html`<${EventRow} key=${it.key} e=${it.ev} t=${real} onOpen=${() => go('就活')} />`
        : html`<${Row} key=${it.key} x=${it.x} ...${rowProps} note=${month ? dueNote(it.due, real) : ''} />`)} />
    <a class="linkbar" href="#/overview"><span>全体を見る</span><span>残り・週の振り返り ›</span></a>
    <button type="button" class="linkbar" onClick=${() => go('買い物')}><span>買うもの</span><span>${shop}件 ›</span></button>
    <a class="linkbar" href="#/health"><span>健康</span><span>${streak > 1 ? `${streak}日つづき ・ ` : ''}${wk.steps == null ? '' : `平均${Math.round(wk.steps).toLocaleString()}歩 `}›</span></a>
  </div>`;
}
