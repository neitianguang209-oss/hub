// 健康タブ(v6): 今週の平均(固定) → 週の帯(7マス・押すとその日を記録/直す) → 記録する → グラフ(週/月/年) → 振り返り → 最近の記録
// 体重・睡眠・筋トレは Muse が自分の記録から取り込む(中継 muse-bridge の health)。歩数は Apple Health から Muse が入れる
import React, { useEffect, useRef, useState } from 'react';
import { html, today, dateShort, dateJa, addDays, weekStart, useToast, Fold, daysBetween } from '../core.js';
import { Icon } from '../icons.js';
import * as store from './store.js';

export const healthExport = store.exportData;

const WD = '日月火水木金土';
const wdOf = (d) => WD[new Date(d + 'T00:00:00Z').getUTCDay()];
const hasWorkout = (r) => !!(r && (r.workout || r.workout_min));
const KINDS = [
  { k: 'steps', label: '歩数', unit: '歩', fmt: (v) => Math.round(v).toLocaleString(), c: 'var(--h-steps)' },
  { k: 'sleep', label: '睡眠', unit: '時間', fmt: (v) => (v / 60).toFixed(1), c: 'var(--h-sleep)' },
  { k: 'weight', label: '体重', unit: 'kg', fmt: (v) => Number(v).toFixed(1), c: 'var(--h-weight)' },
  { k: 'workout', label: '筋トレ', unit: '回', fmt: (v) => String(Math.round(v)), c: 'var(--h-workout)' },
];
const val = (r, k) => (!r ? null : k === 'steps' ? r.steps : k === 'sleep' ? r.sleep_min : k === 'weight' ? r.weight : hasWorkout(r) ? 1 : null);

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

/* ---- 週の帯: 月〜日の7マス。4つの点で記録の有無 ---- */
function WeekStrip({ byDay, t, day, onPick }) {
  const [ws, setWs] = useState(weekStart(t));
  const xs = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
  return html`<section class="card strip">
    <div class="strip-h"><button class="iconbtn" onClick=${() => setWs(addDays(ws, -7))} aria-label="前の週">‹</button>
      <span class="grow">${dateShort(ws)}〜${dateShort(addDays(ws, 6))}${ws === weekStart(t) ? '（今週）' : ''}</span>
      <button class="iconbtn" disabled=${ws >= weekStart(t)} onClick=${() => setWs(addDays(ws, 7))} aria-label="次の週">›</button></div>
    <div class="strip-days">${xs.map((d) => {
      const r = byDay.get(d);
      const fut = d > t;
      return html`<button key=${d} disabled=${fut} class=${'sday' + (d === t ? ' today' : '') + (d === day ? ' on' : '')} onClick=${() => onPick(d)} aria-label=${`${dateJa(d)}を記録・直す`}>
        <span class="wd">${wdOf(d)}</span><b class="num">${+d.slice(8)}</b>
        <span class="dots">${KINDS.map((x) => html`<i key=${x.k} class=${val(r, x.k) != null ? 'y' : ''} style=${{ '--c': x.c }}></i>`)}</span></button>`;
    })}</div>
    <p class="fine legend">${KINDS.map((x) => html`<span key=${x.k}><i style=${{ '--c': x.c }}></i>${x.label}</span>`)}<span class="grow"></span>日付を押すとその日を直せます</p>
  </section>`;
}

function Entry({ days, t, day, setDay, toast, formRef }) {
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
      const r = await store.save({ day, steps: String(f.steps), sleep_min: sleep, weight: String(f.weight), workout: f.workout, workout_min: String(f.workout_min) });
      toast({ text: r?.unsent ? `${dateShort(day)}の記録を端末にためました。つながったら送ります` : `${dateShort(day)}の記録を保存しました` });
    } catch (err) { toast({ text: err.message }); }
    setBusy(false);
  };
  return html`<form class="card form" onSubmit=${save} ref=${formRef}>
    <h3><span class="dot"></span>記録する<span class="more-link">${dateJa(day)}</span></h3>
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
    <p class="fine">空にした欄は「記録なし」になります。${cur.source === 'muse' ? 'この日は Muse が取り込んだ記録です。' : ''}</p>
  </form>`;
}

/* ---- 期間(週・月・年)と、その中のマス ---- */
const PERIODS = [['week', '週'], ['month', '月'], ['year', '年']];
const monthStart = (d) => d.slice(0, 7) + '-01';
const addMonths = (d, n) => { const x = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1 + n, 1)); return x.toISOString().slice(0, 10); };
function periodRange(kind, anchor) {
  if (kind === 'week') { const s = weekStart(anchor); return { from: s, to: addDays(s, 6), label: `${dateShort(s)}〜${dateShort(addDays(s, 6))}` }; }
  if (kind === 'month') { const s = monthStart(anchor); return { from: s, to: addDays(addMonths(s, 1), -1), label: `${+s.slice(0, 4)}年${+s.slice(5, 7)}月` }; }
  const s = anchor.slice(0, 4) + '-01-01';
  return { from: s, to: anchor.slice(0, 4) + '-12-31', label: `${anchor.slice(0, 4)}年` };
}
const shift = (kind, anchor, n) => (kind === 'week' ? addDays(anchor, 7 * n) : kind === 'month' ? addMonths(monthStart(anchor), n) : `${+anchor.slice(0, 4) + n}-06-15`);

// 期間の集計。平均は記録のある日だけで割る。筋トレは回数と合計分
function summarize(rows) {
  const avg = (f) => { const v = rows.map(f).filter((x) => x != null && x !== ''); return v.length ? v.reduce((a, b) => a + Number(b), 0) / v.length : null; };
  const ws = rows.filter((r) => r.weight != null).sort((a, b) => a.day.localeCompare(b.day));
  const best = rows.filter((r) => r.steps != null).sort((a, b) => b.steps - a.steps)[0];
  return {
    steps: avg((r) => r.steps), sleep: avg((r) => r.sleep_min), weight: avg((r) => r.weight),
    workouts: rows.filter(hasWorkout).length, workMin: rows.reduce((a, r) => a + (Number(r.workout_min) || 0), 0),
    wFirst: ws[0]?.weight ?? null, wLast: ws[ws.length - 1]?.weight ?? null, best, n: rows.length,
  };
}

// 棒グラフ(1本=1日、年は1本=1か月)。体重は差が見えるように下を切る
function Chart({ kind, period, range, byDay, t, onPick }) {
  const K = KINDS.find((x) => x.k === kind);
  let bars;
  if (period === 'year') {
    bars = Array.from({ length: 12 }, (_, i) => {
      const s = `${range.from.slice(0, 4)}-${String(i + 1).padStart(2, '0')}-01`;
      const rows = []; for (let d = s; d < addMonths(s, 1); d = addDays(d, 1)) { const r = byDay.get(d); if (r) rows.push(r); }
      const sm = summarize(rows);
      const v = kind === 'steps' ? sm.steps : kind === 'sleep' ? sm.sleep : kind === 'weight' ? sm.weight : rows.length ? sm.workouts : null;
      return { key: s, v, lab: `${i + 1}`, cur: s.slice(0, 7) === t.slice(0, 7), day: null };
    });
  } else {
    const n = daysBetween(range.from, range.to) + 1;
    bars = Array.from({ length: n }, (_, i) => {
      const d = addDays(range.from, i);
      return { key: d, v: d > t ? null : val(byDay.get(d), kind), lab: period === 'week' ? wdOf(d) : (+d.slice(8) % 5 === 1 ? String(+d.slice(8)) : ''), cur: d === t, day: d };
    });
  }
  const vs = bars.map((b) => b.v).filter((v) => v != null).map(Number);
  if (!vs.length) return html`<p class="empty">この期間の${K.label}の記録はありません。</p>`;
  const max = Math.max(...vs);
  const min = kind === 'weight' ? Math.min(...vs) - 1 : 0;
  const h = (v) => (v == null ? 0 : Math.max(4, ((Number(v) - min) / Math.max(1e-9, max - min)) * 100));
  const avg = vs.reduce((a, b) => a + b, 0) / vs.length;
  return html`<div>
    <div class=${'chart ' + period} style=${{ '--c': K.c }} role="img" aria-label=${`${K.label}の棒グラフ（平均 ${K.fmt(avg)}${K.unit}）`}>
      ${kind !== 'workout' && html`<span class="avg" style=${{ bottom: h(avg) + '%' }}><em>平均 ${K.fmt(avg)}</em></span>`}
      ${bars.map((b) => html`<button key=${b.key} class=${'cb' + (b.cur ? ' cur' : '') + (b.v == null ? ' z' : '')} disabled=${!b.day || b.day > t} onClick=${() => b.day && onPick(b.day)}
        title=${b.v == null ? '' : `${b.day ? dateShort(b.day) : b.lab + '月'} ${K.fmt(b.v)}${K.unit}`}><i style=${{ height: h(b.v) + '%' }}></i></button>`)}
    </div>
    <div class=${'chart-x ' + period}>${bars.map((b) => html`<span key=${b.key}>${b.lab}</span>`)}</div>
    <p class="fine">いちばん${kind === 'weight' ? '重い' : '多い'}：${K.fmt(max)}${K.unit}${kind === 'weight' ? `／いちばん軽い：${K.fmt(Math.min(...vs))}${K.unit}` : ''}${period === 'year' ? '（1本＝その月の平均' + (kind === 'workout' ? 'ではなく回数' : '') + '）' : ''}</p>
  </div>`;
}

/* ---- 振り返り: 期間のまとめと前の期間との比べ ---- */
function Review({ period, range, prev, byDay, rows, t }) {
  const sm = summarize(rows);
  const pv = summarize(prev);
  const days = daysBetween(range.from, range.to < t ? range.to : t) + 1;
  const cmp = (a, b, fmt, unit, goodUp = true) => {
    if (a == null || b == null) return '';
    const d = a - b; if (Math.abs(d) < 1e-9) return '（前と同じ）';
    return html`<span class=${(d > 0) === goodUp ? 'up' : 'down'}>（前より${d > 0 ? '+' : '−'}${fmt(Math.abs(d))}${unit}）</span>`;
  };
  const name = period === 'week' ? '週' : period === 'month' ? '月' : '年';
  const lines = [
    ['歩数', sm.steps == null ? '—' : `1日平均 ${Math.round(sm.steps).toLocaleString()}歩`, cmp(sm.steps, pv.steps, (v) => Math.round(v).toLocaleString(), '歩')],
    ['睡眠', sm.sleep == null ? '—' : `1日平均 ${store.fmtSleep(Math.round(sm.sleep))}`, cmp(sm.sleep == null ? null : sm.sleep / 60, pv.sleep == null ? null : pv.sleep / 60, (v) => v.toFixed(1), '時間')],
    ['体重', sm.wFirst == null ? '—' : sm.wFirst === sm.wLast ? `${sm.wLast.toFixed(1)}kg` : `${Number(sm.wFirst).toFixed(1)} → ${Number(sm.wLast).toFixed(1)}kg（${sm.wLast - sm.wFirst > 0 ? '+' : '−'}${Math.abs(sm.wLast - sm.wFirst).toFixed(1)}）`, ''],
    ['筋トレ', `${sm.workouts}回${sm.workMin ? `・合計${sm.workMin}分` : ''}`, cmp(sm.workouts, pv.workouts, (v) => String(v), '回')],
  ];
  // 週ごと(年のときは月ごと)の表
  const units = [];
  if (period === 'year') for (let m = 0; m < 12; m += 1) { const s = `${range.from.slice(0, 4)}-${String(m + 1).padStart(2, '0')}-01`; units.push([`${m + 1}月`, s, addDays(addMonths(s, 1), -1)]); }
  else for (let s = weekStart(range.from); s <= range.to; s = addDays(s, 7)) units.push([`${dateShort(s).replace(/（.）/, '')}〜`, s, addDays(s, 6)]);
  const table = units.map(([l, a, b]) => { const r = []; for (let d = a; d <= b; d = addDays(d, 1)) { const x = byDay.get(d); if (x) r.push(x); } return [l, summarize(r)]; }).filter(([, x]) => x.n);
  return html`<div>
    <p class="fine">記録した日：${sm.n}／${days}日${sm.best ? `　いちばん歩いた日：${dateShort(sm.best.day)} ${Number(sm.best.steps).toLocaleString()}歩` : ''}</p>
    <div class="review">${lines.map(([k, v, c]) => html`<div key=${k}><span class="k">${k}</span><span class="v">${v}<small>${c}</small></span></div>`)}</div>
    ${table.length > (period === 'week' ? 0 : 1) && html`<h4 class="sub">${period === 'year' ? '月ごと' : '週ごと'}のまとめ</h4>
      <div class="tbl-wrap"><table class="tbl num"><thead><tr><th>${period === 'year' ? '月' : '週'}</th><th>歩数</th><th>睡眠</th><th>体重</th><th>筋トレ</th></tr></thead>
      <tbody>${table.map(([l, x]) => html`<tr key=${l}><td>${l}</td><td>${x.steps == null ? '—' : Math.round(x.steps).toLocaleString()}</td><td>${x.sleep == null ? '—' : (x.sleep / 60).toFixed(1) + 'h'}</td><td>${x.weight == null ? '—' : x.weight.toFixed(1)}</td><td>${x.workouts}回</td></tr>`)}</tbody></table></div>
      <p class="fine">歩数・睡眠・体重はその${period === 'year' ? '月' : '週'}の平均。この${name}の記録は Muse も読めます。</p>`}
  </div>`;
}

export function HealthTab() {
  const [s, setS] = useState(store.getState);
  const [toast, toastView] = useToast();
  useEffect(() => { const u = store.subscribe(setS); store.load(false); return u; }, []);
  const t = today();
  const [day, setDay] = useState(t);
  const [kind, setKind] = useState('steps');
  const [period, setPeriod] = useState('week');
  const [anchor, setAnchor] = useState(t);
  const formRef = useRef(null);
  const byDay = new Map(s.days.map((d) => [d.day, d]));
  const w = store.thisWeek(s.days, t);
  const l = store.lastWeek(s.days, t);
  const range = periodRange(period, anchor);
  const prevRange = periodRange(period, shift(period, anchor, -1));
  const inRange = (r) => s.days.filter((d) => d.day >= r.from && d.day <= r.to && d.day <= t);
  const recent = s.days.filter((d) => d.day <= t).slice(0, 14);
  const pick = (d) => { setDay(d); setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30); };
  const atNow = range.to >= t;
  const PeriodBar = html`<div class="period">
    <div class="seg" role="group" aria-label="期間">${PERIODS.map(([k, lab]) => html`<button key=${k} class=${period === k ? 'on' : ''} aria-pressed=${period === k} onClick=${() => { setPeriod(k); setAnchor(t); }}>${lab}</button>`)}</div>
    <div class="period-nav"><button class="iconbtn" onClick=${() => setAnchor(shift(period, anchor, -1))} aria-label="前の期間">‹</button>
      <span class="grow">${range.label}</span>
      <button class="iconbtn" disabled=${atNow} onClick=${() => setAnchor(shift(period, anchor, 1))} aria-label="次の期間">›</button></div></div>`;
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
    <${WeekStrip} byDay=${byDay} t=${t} day=${day} onPick=${pick} />
    <${Entry} days=${s.days} t=${t} day=${day} setDay=${setDay} toast=${toast} formRef=${formRef} />
    <${Fold} id="health-chart" title="グラフ">
      <div class="seg kinds" role="group" aria-label="見るもの">${KINDS.map((x) => html`<button key=${x.k} class=${kind === x.k ? 'on' : ''} aria-pressed=${kind === x.k} onClick=${() => setKind(x.k)}>${x.label}</button>`)}</div>
      ${PeriodBar}
      <${Chart} kind=${kind} period=${period} range=${range} byDay=${byDay} t=${t} onPick=${pick} />
    <//>
    <${Fold} id="health-review" title=${`振り返り（${PERIODS.find(([k]) => k === period)[1]}）`}>
      ${PeriodBar}
      <${Review} period=${period} range=${range} prev=${inRange(prevRange)} byDay=${byDay} rows=${inRange(range)} t=${t} />
    <//>
    <${Fold} id="health-recent" open=${false} title="最近の記録" count=${recent.length}>
      <div class="days">${recent.map((d) => html`<button class="mini" key=${d.day} onClick=${() => pick(d.day)}><span class="grow"><span class="ttl">${dateJa(d.day)}${d.source === 'muse' ? html`<small class="fine" style=${{ display: 'inline', marginLeft: '6px' }}>Muse</small>` : ''}</span>
        <span class="fine">${[d.steps != null && `${Number(d.steps).toLocaleString()}歩`, d.sleep_min != null && `睡眠${store.fmtSleep(d.sleep_min)}`, d.weight != null && `${d.weight}kg`, (d.workout || d.workout_min) && `筋トレ${d.workout ? ' ' + d.workout : ''}${d.workout_min ? ` ${d.workout_min}分` : ''}`].filter(Boolean).join('・') || '—'}</span></span></button>`)}
      ${!recent.length && html`<p class="empty">${s.loading ? '読み込み中…' : 'まだ記録はありません。上から入れてみてください。'}</p>`}</div>
    <//>
    ${toastView}
  </div>`;
}
