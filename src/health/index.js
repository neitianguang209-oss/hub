// 健康タブ: 開いてすぐ今週の平均が分かる → 今日の記録 → 7日の棒 → 日ごとの一覧
import React, { useEffect, useState } from 'react';
import { html, today, dateShort, dateJa, addDays, weekStart, useToast } from '../core.js';
import { Icon } from '../icons.js';
import * as store from './store.js';

export const healthExport = store.exportData;

const diff = (a, b, unit, dec = 0, goodUp = true) => {
  if (a == null || b == null) return html`<span class="d">先週 —</span>`;
  const d = a - b;
  const up = d >= 0;
  const cls = Math.abs(d) < 1e-9 ? '' : (up === goodUp ? 'up' : 'down');
  return html`<span class=${'d ' + cls}>先週より ${up ? '+' : '−'}${Math.abs(d).toFixed(dec)}${unit}</span>`;
};

function Metric({ k, v, unit, sub }) {
  return html`<div class="metric"><span class="k">${k}</span><span class="v num">${v}<small>${unit}</small></span>${sub}</div>`;
}

function Spark({ days, t, field, label }) {
  const xs = Array.from({ length: 7 }, (_, i) => addDays(t, i - 6));
  const vals = xs.map((d) => days.find((x) => x.day === d)?.[field] ?? null);
  const max = Math.max(1, ...vals.filter((v) => v != null).map(Number));
  return html`<div class="card"><h3><span class="dot"></span>${label}（7日）</h3>
    <div class="spark" aria-hidden="true">${vals.map((v, i) => html`<i key=${i} class=${v == null ? 'z' : xs[i] === t ? 't' : ''} style=${{ height: v == null ? '4px' : `${Math.max(6, (Number(v) / max) * 100)}%` }}></i>`)}</div>
    <div style=${{ display: 'flex', justifyContent: 'space-between' }}>${xs.map((d) => html`<span key=${d} class="fine" style=${{ flex: 1, textAlign: 'center' }}>${'日月火水木金土'[new Date(d + 'T00:00:00Z').getUTCDay()]}</span>`)}</div></div>`;
}

function Entry({ days, t, toast }) {
  const [day, setDay] = useState(t);
  const cur = days.find((x) => x.day === day) || {};
  const init = () => ({ steps: cur.steps ?? '', sh: cur.sleep_min != null ? Math.floor(cur.sleep_min / 60) : '', sm: cur.sleep_min != null ? cur.sleep_min % 60 : '',
    weight: cur.weight ?? '', workout: cur.workout ?? '', workout_min: cur.workout_min ?? '' });
  const [f, setF] = useState(init);
  const [busy, setBusy] = useState(false);
  useEffect(() => setF(init()), [day, cur.updated_at]);
  const up = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    const sleep = f.sh === '' && f.sm === '' ? '' : String(Number(f.sh || 0) * 60 + Number(f.sm || 0));
    try {
      await store.save({ day, steps: String(f.steps), sleep_min: sleep, weight: String(f.weight), workout: f.workout, workout_min: String(f.workout_min) });
      toast({ text: `${dateShort(day)}の記録を保存しました` });
    } catch (err) { toast({ text: err.message }); }
    setBusy(false);
  };
  return html`<form class="card form" onSubmit=${save}>
    <h3><span class="dot"></span>記録する</h3>
    <div class="chips">${[0, -1, -2].map((n) => { const d = addDays(t, n); return html`<button type="button" key=${d} class=${'chip' + (day === d ? ' on' : '')} onClick=${() => setDay(d)}>${n === 0 ? '今日' : n === -1 ? 'きのう' : 'おととい'}</button>`; })}
      <input type="date" value=${day} max=${t} onChange=${(e) => e.target.value && setDay(e.target.value)} style=${{ width: '150px', flex: 'none', minHeight: '34px', padding: '2px 8px' }} aria-label="日付" /></div>
    <div class="two">
      <label>歩数<input type="number" inputmode="numeric" min="0" value=${f.steps} onChange=${up('steps')} placeholder="例 8000" /></label>
      <label>体重(kg)<input type="number" inputmode="decimal" step="0.1" min="20" value=${f.weight} onChange=${up('weight')} placeholder="例 55.0" /></label>
    </div>
    <label>睡眠<div class="two"><input type="number" inputmode="numeric" min="0" max="24" value=${f.sh} onChange=${up('sh')} placeholder="時間" aria-label="睡眠 時間" /><input type="number" inputmode="numeric" min="0" max="59" value=${f.sm} onChange=${up('sm')} placeholder="分" aria-label="睡眠 分" /></div></label>
    <div class="two">
      <label>筋トレ(したこと)<input value=${f.workout} onChange=${up('workout')} placeholder="例 腹筋・スクワット" /></label>
      <label>筋トレ(分)<input type="number" inputmode="numeric" min="0" value=${f.workout_min} onChange=${up('workout_min')} placeholder="例 20" /></label>
    </div>
    <button class="btn primary" disabled=${busy}>${busy ? '保存中…' : `${dateShort(day)}の分を保存`}</button>
    <p class="fine">空にした欄は「記録なし」になります。</p>
  </form>`;
}

export function HealthTab() {
  const [s, setS] = useState(store.getState);
  const [toast, toastView] = useToast();
  useEffect(() => { const u = store.subscribe(setS); store.load(false); return u; }, []);
  const t = today();
  const w = store.thisWeek(s.days, t);
  const l = store.lastWeek(s.days, t);
  const recent = s.days.filter((d) => d.day <= t).slice(0, 14);
  return html`<div class="page">
    <header class="top"><h1>健康<small>${dateShort(weekStart(t))}〜の週</small></h1>
      <button class=${'iconbtn' + (s.loading ? ' spin' : '')} onClick=${() => store.load()} aria-label="読み込み直す"><${Icon} name="reload" size=${19} /></button></header>
    ${s.error && html`<p class="notice">${s.error}</p>`}
    <div class="metrics">
      <${Metric} k="歩数(1日平均)" v=${w.steps == null ? '—' : Math.round(w.steps).toLocaleString()} unit="歩" sub=${diff(w.steps, l.steps, '歩')} />
      <${Metric} k="睡眠(1日平均)" v=${w.sleep == null ? '—' : (w.sleep / 60).toFixed(1)} unit="時間" sub=${diff(w.sleep == null ? null : w.sleep / 60, l.sleep == null ? null : l.sleep / 60, '時間', 1)} />
      <${Metric} k="体重(平均)" v=${w.weight == null ? '—' : w.weight.toFixed(1)} unit="kg" sub=${diff(w.weight, l.weight, 'kg', 1, false)} />
      <${Metric} k="筋トレ" v=${w.workouts} unit="回" sub=${html`<span class="d">先週 ${l.workouts}回</span>`} />
    </div>
    <${Entry} days=${s.days} t=${t} toast=${toast} />
    <${Spark} days=${s.days} t=${t} field="steps" label="歩数" />
    <${Spark} days=${s.days} t=${t} field="sleep_min" label="睡眠" />
    <section class="card days"><h3><span class="dot"></span>最近の記録</h3>
      ${recent.map((d) => html`<div class="mini" key=${d.day}><span class="grow"><span class="ttl">${dateJa(d.day)}</span>
        <span class="fine">${[d.steps != null && `${Number(d.steps).toLocaleString()}歩`, d.sleep_min != null && `睡眠${store.fmtSleep(d.sleep_min)}`, d.weight != null && `${d.weight}kg`, (d.workout || d.workout_min) && `筋トレ${d.workout ? ' ' + d.workout : ''}${d.workout_min ? ` ${d.workout_min}分` : ''}`].filter(Boolean).join('・') || '—'}</span></span></div>`)}
      ${!recent.length && html`<p class="empty">${s.loading ? '読み込み中…' : 'まだ記録はありません。上から入れてみてください。'}</p>`}
    </section>
    ${toastView}
  </div>`;
}
