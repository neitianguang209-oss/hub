// 「きょう」(v23): 今日やること(To Do と就活をまとめて急ぎ順) → 予定 → 朝のこと(横送りカード) → 明日以降
// 見出し(残り○件)の下に、期限切れ・朝のいまのカテゴリが付いてくる帯を置く
import React, { useEffect, useRef, useState } from 'react';
import { html, daysBetween, addDays, lsGet, lsSet } from '../core.js';
import { usePrefs } from '../prefs.js';
import { Skeleton, Empty, Go, NavRow, useSeen, celebrate } from '../ui.js';
import { go as anim, onceToday, MS } from '../motion.js';
import * as health from '../health/store.js';
import { Morning, buildModel, catsOf, isRest } from './morning.js';
import { JobRow, EventRow } from './jobs.js';
import { Upcoming, dueNote } from './upcoming.js';
import { Row, isOpen, offToday, prank } from './common.js';

// 過ぎた締切のうち、きょうに並べるのはこの日数まで。古いものは「過ぎた就活の締切」1行にまとめる
export const RECENT_DAYS = 7;

// t = きょう(夜中3時までは前の日)、real = 実際の日付(締切や予定はこちら)
export function todayItems(s, t, real) {
  const todos = s.tasks.filter((x) => isOpen(x) && x.due && x.due <= t && !offToday(x.list));
  const due = s.jobs.filter((j) => j.due && j.due <= real);
  const jobsNow = due.filter((j) => daysBetween(j.due, real) <= RECENT_DAYS);
  const jobsOld = due.filter((j) => daysBetween(j.due, real) > RECENT_DAYS);
  return { todos, jobsNow, jobsOld };
}
// 画面の見出しと下のボタンの数字で、同じ数を使う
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
const Sched = ({ events, prefs, real, go, loading }) => {
  const [all, setAll] = useState(false);
  const xs = schedule(events, prefs, real);
  const n = useSeen('sched', !loading, xs.length, 2, 3);
  const inner = (e) => html`<b class="num">${e.time || '終日'}</b><span class="grow">${e.title || e.kind}</span>`;
  return html`<h2 class="sec-title">予定${!loading && xs.length > 0 && html`<small>${xs.length}件</small>`}</h2>
    ${loading ? html`<${Skeleton} n=${n} plain=${true} />` : html`<div class="list">
      ${!xs.length && html`<p class="none-row">予定はありません</p>`}
      ${(all ? xs : xs.slice(0, 3)).map((e) => (e.job ? html`<button type="button" key=${e.key} class="schedrow" onClick=${() => go('就活')}>${inner(e)}<${Go} /></button>` : html`<div key=${e.key} class="schedrow">${inner(e)}</div>`))}
      ${xs.length > 3 && html`<button type="button" class="morebar" aria-expanded=${all} onClick=${() => setAll(!all)}>${all ? '3件だけ表示' : `ほか${xs.length - 3}件を表示`}</button>`}</div>`}`;
};

// 付いてくる帯。期限切れはカードの外に固定。1日1回だけ、後ろの色が伸びて気づかせる(Dolly Zoom)
function Band({ late, c, onLate, onCat, day }) {
  const pill = useRef(null);
  useEffect(() => {
    if (!late || !onceToday('late', day)) return;
    anim(pill.current, [{ transform: 'scale(.6)' }, { transform: 'scale(1.16,1.35)' }, { transform: 'none' }], MS.zoom, { pseudoElement: '::before' });
  }, [late > 0]);
  if (!late && !c) return null;
  return html`<div class="band">
    ${late > 0 && html`<button type="button" class="latepill" ref=${pill} onClick=${onLate} aria-label=${`期限切れ${late}件を開く`}><span>期限切れ <b class="num">${late}</b>　›</span></button>`}
    ${c && html`<button type="button" class="nowcat" onClick=${onCat} aria-label=${`朝のこと ${c.name}へ`}><span class="grow">朝のこと：<b>${c.name}</b> ${c.left ? `残り${c.left}` : '済み'}</span><${Go} /></button>`}
  </div>`;
}
// 1つ以上終えた日が続いた日数。休む日はとばして数える(「全体」で使う)
export function streakDays(s, h, prefs, t) {
  const m = prefs.morning || {};
  const done = new Set(s.tasks.filter((x) => x.status === '完了' && x.completed_jst && (x.completed_by === '本人' || x.list === '掃除')).map((x) => x.completed_jst.slice(0, 10)));
  Object.keys(m.log || {}).forEach((d) => { if (m.log[d].c > 0) done.add(d); });
  h.days.filter((d) => d.workout_min > 0).forEach((d) => done.add(d.day));
  let n = 0;
  for (let d = done.has(t) || isRest(m, t) ? t : addDays(t, -1), i = 0; i < 400 && (done.has(d) || isRest(m, d)); d = addDays(d, -1), i += 1) { if (done.has(d)) n += 1; }
  return n;
}

const LIMIT = 5;
export function Today({ s, h, t, real, rowProps, go, toast, onJob, onAdd, onSweep, onTask, covered, total }) {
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
  const loading = s.loading && !s.syncedAt && !s.tasks.length;
  const seen = useSeen('today', !loading && !!s.syncedAt, items.length, LIMIT, LIMIT);
  // 今日の分が全部終わった瞬間(1日1回)
  const before = useRef(null);
  useEffect(() => {
    if (before.current > 0 && total === 0 && s.syncedAt && onceToday('done', t)) celebrate();
    before.current = total;
  }, [total]);
  const todo = html`<h2 class="sec-title first">今日やること${!loading && items.length > 0 && html`<small>${items.length}件</small>`}</h2>`;
  if (loading) {
    return html`<div><div class="band" aria-hidden="true"><span class="nowcat ph"></span></div>${todo}<${Skeleton} n=${seen} />
      <${Sched} loading=${true} events=${[]} prefs=${{}} real=${real} go=${go} />
      <h2 class="sec-title">朝のこと</h2><${Skeleton} n=${3} /></div>`;
  }
  const open = s.tasks.filter(isOpen);
  // 明日以降: To Do・就活の締切・就活の予定(面接など)を全部まぜて日付順に
  const coming = [...open.filter((x) => x.due && x.due > t && !offToday(x.list)).map((x) => ({ key: x.id, due: x.due, x })),
    ...s.jobs.filter((j) => j.due && j.due > real).map((j) => ({ key: j.id, due: j.due, at: j.time, job: j })),
    ...(s.events || []).filter((e) => e.day > real).map((e) => ({ key: 'e' + e.id, due: e.day, at: e.time, ev: e }))];
  const shop = open.filter((x) => x.list === '食材' || x.list === '日用品').length;
  const wk = health.thisWeek(h.days, t);

  return html`<div>
    <${Band} late=${late} c=${cats[Math.min(cur, cats.length - 1)]} day=${t} onLate=${onSweep} onCat=${() => mref.current?.scrollIntoView({ block: 'start' })} />

    ${todo}
    ${items.length === 0 && html`<${Empty} s=${s} text="今日までのものはありません。" act="今日のタスクを追加" onAct=${() => onAdd(t)} />`}
    ${(items.length > 0 || jobsOld.length > 0) && html`<div class="list">${shown.map((it) => (it.job
        ? html`<${JobRow} key=${it.key} j=${it.job} t=${real} toast=${toast} onOpen=${onJob} compact=${true} />`
        : html`<${Row} key=${it.key} x=${it.x} ...${rowProps} />`))}
        ${items.length > LIMIT && html`<button type="button" class="morebar" aria-expanded=${all} onClick=${() => setAll(!all)}>${all ? `${LIMIT}件だけ表示` : `ほか${items.length - LIMIT}件を表示`}</button>`}
        ${jobsOld.length > 0 && html`<${NavRow} onClick=${() => go('就活')} label=${`過ぎた就活の締切 ${jobsOld.length}件`} />`}</div>`}

    <${Sched} events=${s.events} prefs=${prefs} real=${real} go=${go} />

    <div ref=${mref} class="mstart"><${Morning} s=${s} h=${h} t=${t} toast=${toast} model=${mo} cats=${cats} cur=${cur} setCur=${setCur} api=${api} onTask=${onTask} covered=${covered} /></div>

    <${Upcoming} entries=${coming} t=${real} from=${addDays(t, 1)} onAdd=${onAdd} unread=${!s.syncedAt} render=${(it, month) => (it.job
      ? html`<${JobRow} key=${it.key} j=${it.job} t=${real} toast=${toast} onOpen=${onJob} compact=${true} note=${month ? dueNote(it.due, real, it.job.time) : it.job.time ? `${it.job.time}まで` : ''} />`
      : it.ev ? html`<${EventRow} key=${it.key} e=${it.ev} t=${real} onOpen=${() => go('就活')} />`
        : html`<${Row} key=${it.key} x=${it.x} ...${rowProps} note=${month ? dueNote(it.due, real) : ''} />`)} />
    <div class="list navs">
      <${NavRow} href="#/overview" label="全体" />
      <${NavRow} onClick=${() => go('買い物')} label="買うもの" sub=${`${shop}件`} />
      <${NavRow} href="#/health" label="健康" sub=${wk.steps == null ? '' : `今週の平均 ${Math.round(wk.steps).toLocaleString()}歩`} /></div>
  </div>`;
}
