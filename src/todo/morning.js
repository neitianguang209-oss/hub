// 朝のこと(v18・2026-12-21、v19 で作り直し): 筋トレ・朝家事・洗濯・周期掃除・1捨てを「きょう」の上にまとめる
// 決めごと(本人の仕様):
//  ・筋トレ=やったら次のパターン(やらない日は同じものが残る)。朝家事・1捨て=日付で次へ(溜めない)。周期掃除・洗濯=消えずに残る
//  ・完了はタップだけ・催促や通知は出さない。範囲は薬・散歩・夜スキンケアを入れない
// 状態は全端末共通の hub_prefs.morning:
//  { wi 次のパターン, wlast 最後にやったパターン, wdone やった日, wmin やった分,
//    chores:{day,ids}, fold 取り込みをした日, rain 雨の日, lite 忙しい日, pull:{day,ids} 今日に引き入れた掃除,
//    rest:{days:[],ranges:[[from,to]]} 休む日, skips:{日付:{項目:理由}}, log:{日付:{c:家事の数}}, leave:'HH:MM' 出発時刻 }
// 1捨て候補・洗濯の予告などは todo_tasks のリスト「朝」(題に「捨て」を含むものが1捨て候補。期限=その日。Muse が前夜に書く)
import React, { useState } from 'react';
import { html, today, addDays, weekStart, daysBetween, Sheet, Fold, addMonth, dateShort } from '../core.js';
import { usePrefs, setPref, getPrefs } from '../prefs.js';
import * as store from './store.js';
import * as health from '../health/store.js';

export const MORNING_LIST = '朝';
export const WORKOUT_MIN = 15;
export const LITE_MIN = 5;
export const KAJI_CAP = 25; // 朝家事を収めたい分
export const WORKOUTS = [
  ['腕立て伏せ 10回×2セット', 'ナロー腕立て伏せ 10回×2セット', 'プランク 1分×2セット'],
  ['スクワット 20回×2セット', 'クランチ 10回×2セット', 'ヒップリフト 20回×2セット'],
  ['背筋 10回×2セット', '腕立て伏せ 10回×2セット', 'ランジ 10回×2セット'],
];
// 朝家事の初期値。days は曜日(0=日〜6=土)、from〜to は出す月(冬だけ=11〜3)、min は目安の分。hub_prefs.morning_chores があればそちらが優先
export const CHORES = [
  { id: 'humid', title: '加湿器の水汲み', days: [0, 1, 2, 3, 4, 5, 6], from: 11, to: 3, min: 2 },
  { id: 'vacuum', title: '掃除機がけ', days: [1, 3, 5, 6], min: 8 },
];
const MIN = { laundry: 5, fold: 5, clean: 5, junk: 5, extra: 3 };
const SKIP_WHY = ['時間なし', '体調', '外出', 'ほか'];
const isOpen = (x) => x.status !== '完了' && x.status !== '取り消し';
const dow = (d) => new Date(`${d}T00:00:00`).getDay();
export const isMorning = (x) => x.list === MORNING_LIST;
export const isJunk = (x) => isMorning(x) && /捨て/.test(x.title);
// 「今日の朝」側に寄せた掃除(洗濯も含む)。下の「今日やること」には出さない
export const isMorningClean = (x, t) => x.list === '掃除' && isOpen(x) && x.due && x.due <= t;

// 深夜3時までは前の日の扱い(夜更かしした日でも記録がずれない)
export function morningDay(t) {
  const real = new Date(Date.now() + 9 * 3600e3);
  return t === real.toISOString().slice(0, 10) && real.getUTCHours() < 3 ? addDays(t, -1) : t;
}
export const isRest = (m, d) => !!m && ((m.rest?.days || []).includes(d) || (m.rest?.ranges || []).some(([a, b]) => d >= a && d <= b));
const inSeason = (c, mon) => !c.from || !c.to || (c.from <= c.to ? mon >= c.from && mon <= c.to : mon >= c.from || mon <= c.to);
export const activeChores = (p, d) => (Array.isArray(p.morning_chores) && p.morning_chores.length ? p.morning_chores : CHORES)
  .filter((c) => (c.days || []).includes(dow(d)) && inSeason(c, +d.slice(5, 7)));

// 設定を、いま保存されている最新の値の上に重ねて保存する(二重に押しても・別の端末で変えても壊れにくい)
const upd = (patch) => setPref('morning', { ...(getPrefs().morning || {}), ...patch });
const last = {};
const guard = (k, fn) => (...a) => { const n = Date.now(); if (last[k] && n - last[k] < 700) return undefined; last[k] = n; return fn(...a); };
const pruneKeys = (o, n) => Object.fromEntries(Object.entries(o || {}).sort(([a], [b]) => a.localeCompare(b)).slice(-n));

/* ---- きょうの朝の分をまとめて数える(画面とヒーローの両方が使う) ---- */
export function buildModel(s, h, p, t) {
  const m = p.morning || {};
  const tm = morningDay(t);
  const rest = isRest(m, tm);
  const lite = m.lite === tm;
  const skipMap = (m.skips && m.skips[tm]) || {};
  const sk = (k) => k in skipMap;
  const wi = Number.isInteger(m.wi) ? m.wi % WORKOUTS.length : 0;
  const wDone = m.wdone === tm;
  const shownI = wDone && Number.isInteger(m.wlast) ? m.wlast : wi;
  const menu = lite && !wDone ? [WORKOUTS[shownI][0]] : WORKOUTS[shownI];
  const wMin = wDone ? m.wmin || WORKOUT_MIN : lite ? LITE_MIN : WORKOUT_MIN;
  const choreIds = m.chores?.day === tm ? m.chores.ids || [] : [];
  const chores = activeChores(p, tm).map((c) => ({ key: 'c:' + c.id, id: c.id, title: c.title, min: c.min || MIN.extra, done: choreIds.includes(c.id) }));
  // 洗濯: 2〜3日に1回。今日〜明日が目安。やらなければ翌日に残る
  const lTasks = s.tasks.filter((x) => x.list === '掃除' && x.title === '洗濯');
  const lOpen = lTasks.filter((x) => isOpen(x) && x.due && x.due <= tm).sort((a, b) => a.due.localeCompare(b.due))[0];
  const lDoneTask = lTasks.find((x) => x.status === '完了' && x.completed_jst?.startsWith(tm));
  const lDone = !!lDoneTask;
  const laundry = lOpen || lDone ? { key: 'laundry', task: lOpen || lDoneTask, done: !lOpen && lDone, late: lOpen ? Math.max(0, daysBetween(lOpen.due, tm)) : 0, min: MIN.laundry } : null;
  const foldShow = lTasks.some((x) => x.status === '完了' && x.completed_jst?.startsWith(addDays(tm, -1)));
  const fold = foldShow ? { key: 'fold', done: m.fold === tm, min: MIN.fold } : null;
  // 周期掃除: 朝家事を25分に収めるため、今日は1〜2件に絞る。残りは翌日へ回せる
  const cOpen = s.tasks.filter((x) => x.list === '掃除' && x.title !== '洗濯' && isOpen(x) && x.due && x.due <= tm)
    .sort((a, b) => a.due.localeCompare(b.due) || a.title.localeCompare(b.title, 'ja'));
  const cDone = s.tasks.filter((x) => x.list === '掃除' && x.title !== '洗濯' && x.status === '完了' && x.completed_jst?.startsWith(tm));
  const pull = m.pull?.day === tm ? m.pull.ids || [] : [];
  const fixedMin = chores.reduce((a, c) => a + c.min, 0) + (laundry ? MIN.laundry : 0);
  const shown = [];
  let used = cDone.length * MIN.clean; // 済んだ分も今日の1〜2件に数える(終えるたびに次が出てきて減らない、を防ぐ)
  cOpen.forEach((x) => {
    const n = cDone.length + shown.length;
    if (pull.includes(x.id) || (n < 2 && (n === 0 || fixedMin + used + MIN.clean <= KAJI_CAP))) { shown.push(x); used += MIN.clean; }
  });
  const cleans = [...cDone.map((x) => ({ key: 'k:' + x.id, task: x, done: true, min: MIN.clean })), ...shown.map((x) => ({ key: 'k:' + x.id, task: x, done: false, late: Math.max(0, daysBetween(x.due, tm)), min: MIN.clean }))];
  const deferred = cOpen.filter((x) => !shown.includes(x));
  // 1捨て
  const cands = s.tasks.filter((x) => isJunk(x) && x.due === tm && x.status !== '取り消し').map((x) => {
    const notes = x.notes || '';
    const kind = /デジタル/.test(x.title + notes) ? 'デジタル' : /物理|モノ|もの/.test(x.title + notes) ? '物理' : '';
    return { x, kind, name: x.title.replace(/^\s*1?\s*捨て\s*[:：]?\s*/, '') || x.title, note: (notes.split('\n')[0] || '').replace(/^(物理|デジタル)\s*[\/／:：]?\s*/, '') };
  });
  const junk = { cands, done: cands.some((c) => c.x.status === '完了'), total: s.tasks.filter((x) => isJunk(x) && x.status === '完了').length,
    both: cands.some((c) => c.kind === '物理') && cands.some((c) => c.kind === 'デジタル') };
  const extras = s.tasks.filter((x) => isMorning(x) && !isJunk(x) && x.due === tm && x.status !== '取り消し');

  // 数える(休む日は0。やらない日は分母から外す)
  const rows = [];
  if (!rest) {
    if (!sk('workout')) rows.push({ key: 'workout', done: wDone, min: wMin, kind: 'w' });
    let kaji = [...chores.filter((c) => !sk(c.key)).map((c) => ({ key: c.key, done: c.done, min: c.min })),
      ...(laundry && !sk('laundry') ? [{ key: 'laundry', done: laundry.done, min: laundry.min }] : []),
      ...cleans.filter((c) => !sk(c.key)).map((c) => ({ key: c.key, done: c.done, min: c.min }))];
    if (lite) { // 忙しい日: 家事は1つだけ
      const pick = kaji.find((r) => r.done) || kaji[0];
      kaji = pick ? [pick] : [];
    }
    rows.push(...kaji);
    if (!lite) {
      if (fold && !sk('fold')) rows.push({ key: 'fold', done: fold.done, min: fold.min });
      if (cands.length && !sk('junk')) rows.push({ key: 'junk', done: junk.done, min: MIN.junk });
      extras.filter((x) => !sk('x:' + x.id)).forEach((x) => rows.push({ key: 'x:' + x.id, done: x.status === '完了', min: MIN.extra }));
    }
  }
  const total = rows.length;
  const done = rows.filter((r) => r.done).length;
  const leftMin = rows.filter((r) => !r.done).reduce((a, r) => a + r.min, 0);
  const leftWork = rows.filter((r) => !r.done && r.kind === 'w').reduce((a, r) => a + r.min, 0);
  const visible = new Set(rows.map((r) => r.key));
  return { m, tm, shifted: tm !== t, rest, lite, skipMap, sk, wi, wDone, shownI, menu, wMin, chores, laundry, fold, cleans, deferred, junk, extras,
    total, done, left: total - done, leftMin, leftWork, visible };
}

const praise = ['いいね', 'ナイス', 'その調子', 'いい朝です'];
const Check = ({ done, label, onClick, sub, badge, tone, children }) => html`<div class=${'todo mrow' + (done ? ' done' : '')} style=${{ '--lc': 'var(--c-health)' }}>
  <button class="check" onClick=${onClick} aria-label=${label}><i>✓</i></button>
  <div class="todo-body"><span class="ttl">${label}${badge && html` <span class=${'mbadge ' + (tone || '')}>${badge}</span>`}</span>${sub && html`<span class="fine">${sub}</span>`}</div>
  ${children}</div>`;

// 「今日はやらない」+理由を1タップ(理由は任意)
function SkipBtn({ onSkip }) {
  const [open, setOpen] = useState(false);
  if (!open) return html`<button class="mskip" onClick=${() => setOpen(true)} aria-label="今日はやらない">⋯</button>`;
  return html`<div class="mwhy">${SKIP_WHY.map((w) => html`<button key=${w} class="chip" onClick=${() => { setOpen(false); onSkip(w); }}>${w}</button>`)}
    <button class="chip" onClick=${() => { setOpen(false); onSkip('-'); }}>理由なし</button><button class="chip" onClick=${() => setOpen(false)}>やめる</button></div>`;
}

export function Morning({ s, h, t, toast, model: mo }) {
  const [sheet, setSheet] = useState('');
  const { m, tm } = mo;
  const hint = (q) => q?.queued && toast({ text: '電波がないので端末に残しました。つながったら送ります' });
  const run = (p) => p.then(hint).catch((e) => toast({ text: e.message }));

  const doWorkout = guard('w', async () => {
    const cur = getPrefs().morning || {};
    if (cur.wdone === tm) return; // 二重に押されても1回だけ
    const prev = h.days.find((d) => d.day === tm) || {};
    const next = { ...cur, wi: (mo.shownI + 1) % WORKOUTS.length, wlast: mo.shownI, wdone: tm, wmin: mo.wMin, wprev: { day: tm, workout: prev.workout || '', min: prev.workout_min ?? '' } };
    try {
      hint(await setPref('morning', next));
      const menu = mo.menu.map((x) => x.replace(/ /g, '')).join('／');
      await health.save({ day: tm, workout: [prev.workout, menu].filter(Boolean).join('／'), workout_min: (Number(prev.workout_min) || 0) + mo.wMin });
      toast({ text: `${praise[Math.floor(Math.random() * praise.length)]}。筋トレ${mo.wMin}分を健康の記録に入れました。あしたは「${WORKOUTS[next.wi][0]}」から`,
        undo: () => { setPref('morning', { ...(getPrefs().morning || {}), wi: mo.shownI, wdone: '', wmin: 0 }).catch(() => {}); health.save({ day: tm, workout: prev.workout || '', workout_min: prev.workout_min ?? '' }).catch(() => {}); } });
    } catch (e) { toast({ text: e.message }); }
  });
  const undoWorkout = guard('wu', async () => {
    const cur = getPrefs().morning || {};
    if (cur.wdone !== tm) return;
    try {
      const before = cur.wprev?.day === tm ? cur.wprev : { workout: '', min: '' };
      hint(await setPref('morning', { ...cur, wi: mo.shownI, wdone: '', wmin: 0, wprev: null }));
      await health.save({ day: tm, workout: before.workout, workout_min: before.min });
      toast({ text: '筋トレを未完了に戻しました(パターンも元に戻りました)' });
    } catch (e) { toast({ text: e.message }); }
  });
  const toggleChore = (id) => guard('c' + id, () => {
    const cur = getPrefs().morning || {};
    const ids = cur.chores?.day === tm ? cur.chores.ids || [] : [];
    const nextIds = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    if (!ids.includes(id)) toast({ text: `済み：${mo.chores.find((c) => c.id === id)?.title || '朝家事'}`, undo: () => toggleChore(id) });
    run(upd({ chores: { day: tm, ids: nextIds }, log: pruneKeys({ ...(cur.log || {}), [tm]: { ...(cur.log?.[tm] || {}), c: nextIds.length } }, 120) }));
  })();
  const toggleFold = guard('fold', () => {
    if (!mo.fold?.done) toast({ text: '済み：洗濯物の取り込み', undo: () => run(upd({ fold: '' })) });
    run(upd({ fold: mo.fold?.done ? '' : tm }));
  });
  const doneTask = (x, key) => guard(key, async () => {
    const back = () => store.change(x.id, { status: '未着手' }).catch((e) => toast({ text: e.message }));
    if (x.status === '完了') { back(); return; }
    try { await store.change(x.id, { status: '完了', done_on: tm }); toast({ text: `済み：${x.title}`, undo: back }); } catch (e) { toast({ text: e.message }); }
  })();
  const pushTomorrow = async (xs) => {
    try { for (const x of xs) await store.change(x.id, { due: addDays(tm, 1) }); toast({ text: `${xs.length}件を明日に回しました` }); } catch (e) { toast({ text: e.message }); }
  };
  const skip = (key, why, task) => {
    const cur = getPrefs().morning || {};
    const day = { ...(cur.skips?.[tm] || {}), [key]: why };
    const prevs = task ? { skipPrev: pruneKeys({ ...(cur.skipPrev || {}), [tm]: { ...(cur.skipPrev?.[tm] || {}), [key]: { id: task.id, due: task.due } } }, 10) } : {};
    run(upd({ skips: pruneKeys({ ...(cur.skips || {}), [tm]: day }, 40), ...prevs }));
    if (task) pushTomorrow([task]);
  };
  const unskip = (key) => {
    const cur = getPrefs().morning || {};
    const day = { ...(cur.skips?.[tm] || {}) };
    delete day[key];
    run(upd({ skips: { ...(cur.skips || {}), [tm]: day } }));
    const prev = cur.skipPrev?.[tm]?.[key];
    if (prev) store.change(prev.id, { due: prev.due }).catch((e) => toast({ text: e.message }));
  };
  const addJunk = async (name) => {
    try { await store.add({ list_name: MORNING_LIST, title: `1捨て: ${name}`, due: tm, force: 'true' }); } catch (e) { toast({ text: e.message }); }
  };
  const resting = mo.rest;
  const rainy = m.rain === tm;
  const skippedRows = Object.entries(mo.skipMap).filter(([k]) => k === 'workout' || mo.visible.has(k) === false);
  const sname = (k) => (k === 'workout' ? '筋トレ' : k === 'laundry' ? '洗濯' : k === 'fold' ? '洗濯物の取り込み' : k === 'junk' ? '1捨て'
    : k.startsWith('c:') ? (mo.chores.find((c) => 'c:' + c.id === k)?.title || '朝家事') : k.startsWith('k:') ? (s.tasks.find((x) => 'k:' + x.id === k)?.title || '掃除') : '朝のこと');
  const liteOn = mo.lite;
  const toggleLite = () => run(upd({ lite: liteOn ? '' : tm }));
  const leaveBy = (() => {
    if (!m.leave || !/^\d\d:\d\d$/.test(m.leave)) return '';
    const mins = +m.leave.slice(0, 2) * 60 + +m.leave.slice(3) - mo.leftMin - 5;
    return `${Math.floor((mins + 1440) % 1440 / 60)}:${String((mins + 1440) % 60).padStart(2, '0')}`;
  })();

  const close = () => setSheet('');
  if (resting) {
    return html`<section class="card morning rest"><h3><span class="dot" style=${{ background: 'var(--c-health)' }}></span>今日は休む日<small class="fine">朝の分はお休み。筋トレのパターンも連続記録もそのままです</small></h3>
      <div class="mtools"><button class="btn small" onClick=${() => run(upd({ rest: { ...(m.rest || {}), days: (m.rest?.days || []).filter((d) => d !== tm) } }))}>休みをやめる</button>
        <button class="btn small" onClick=${() => setSheet('rest')}>休む期間を決める</button></div>
      ${sheet === 'rest' && html`<${RestSheet} m=${m} tm=${tm} onClose=${() => setSheet('')} run=${run} />`}</section>`;
  }

  const wRows = mo.menu;
  const g = { workouts: 3, ...((getPrefs().health_goals) || {}) };
  const goal = Number(g.workouts) || 3;
  const wk = weekWorkouts(h, tm);
  const hasAny = mo.total > 0 || mo.sk('workout');
  const need = mo.left > 0 ? `あと約${mo.leftMin}分` : mo.total > 0 ? 'ぜんぶ終わり' : '今日はありません';
  const tiles = [
    ...(!mo.sk('workout') ? [{ key: 'w', done: mo.wDone, label: `筋トレ ${mo.wMin}分`, run: mo.wDone ? undoWorkout : doWorkout }] : []),
    ...mo.chores.filter((c) => mo.visible.has(c.key)).map((c) => ({ key: c.key, done: c.done, label: c.title, run: () => toggleChore(c.id) })),
    ...(mo.laundry && mo.visible.has('laundry') ? [{ key: 'laundry', done: mo.laundry.done, label: '洗濯', late: !mo.laundry.done && mo.laundry.late > 0, run: () => mo.laundry.task && doneTask(mo.laundry.task, 'laundry') }] : []),
    ...(mo.fold && mo.visible.has('fold') ? [{ key: 'fold', done: mo.fold.done, label: '洗濯の取り込み', run: toggleFold }] : []),
    ...mo.cleans.filter((c) => mo.visible.has(c.key)).map((c) => ({ key: c.key, done: c.done, label: c.task.title, late: !c.done && c.late > 0, run: () => doneTask(c.task, c.key) })),
    ...(!mo.lite && mo.junk.cands.length && !mo.junk.done && mo.visible.has('junk') ? [{ key: 'junk', done: false, label: '1捨て', run: () => setSheet('detail') }] : []),
    ...mo.junk.cands.filter((c) => c.x.status === '完了').map((c) => ({ key: 'j' + c.x.id, done: true, label: `1捨て: ${c.name}`, run: () => doneTask(c.x, 'j' + c.x.id) })),
    ...(!mo.lite ? mo.extras.filter((x) => mo.visible.has('x:' + x.id)).map((x) => ({ key: 'x:' + x.id, done: x.status === '完了', label: x.title, run: () => doneTask(x, 'x' + x.id) })) : []),
  ];
  // 済んだものはその場で消して「済み」に畳む(v21)。押すと戻せる
  const todoTiles = tiles.filter((c) => !c.done);
  const doneTiles = tiles.filter((c) => c.done);
  const doneBar = doneTiles.length > 0 && html`<details class="mdone"><summary>済み ${doneTiles.length}件</summary>
    <div class="chips wrap">${doneTiles.map((c) => html`<button key=${c.key} class="chip" onClick=${c.run} aria-label=${`「${c.label}」を未完了に戻す`}>✓ ${c.label}<small> 戻す</small></button>`)}</div></details>`;
  return html`<section class="amini">
    <div class="sec-title"><span class="dot" style=${{ background: 'var(--c-health)' }}></span>朝のこと<small class="fine num">${mo.done}/${mo.total} ・ ${need}</small>
      <button class="more-link" onClick=${() => setSheet('detail')}>くわしく ›</button></div>
    ${todoTiles.length > 0 && html`<div class="tiles">${todoTiles.map((c) => html`<button key=${c.key} class=${'tile' + (c.done ? ' done' : '') + (c.late ? ' late' : '')} aria-pressed=${c.done} onClick=${c.run}><i>✓</i><span>${c.label}</span></button>`)}</div>`}
    ${doneBar}
    ${sheet === 'detail' && html`<${Sheet} title="朝のこと" onClose=${close}><div class="morning">
    <p class="fine">${need}${mo.left > 0 && leaveBy ? ` ・ ${m.leave}に出るなら ${leaveBy} までに始める` : ''}</p>
    ${mo.shifted && html`<p class="fine mnote">夜中の3時までは前の日(${dateShort(tm)})の分として記録されます</p>`}
    ${liteOn && html`<p class="fine mnote">忙しい日モード: 筋トレ${LITE_MIN}分(1種目)＋家事は1つだけ。やったらパターンも進みます</p>`}

    ${!mo.sk('workout') && !mo.wDone && html`<div class=${'mworkout' + (mo.wDone ? ' done' : '')}>
      <button class="check big" onClick=${mo.wDone ? undoWorkout : doWorkout} aria-label=${mo.wDone ? '筋トレを未完了に戻す' : '筋トレをやった'}><i>✓</i></button>
      <div class="grow"><span class="ttl">筋トレ ${mo.wMin}分<small class="fine"> ${mo.wDone ? 'やりました(押すと戻せます)' : `パターン${mo.shownI + 1}/${WORKOUTS.length}`}</small></span>
        <span class="mmenu">${wRows.join(' ／ ')}</span>
        <span class="fine">${mo.wDone ? `あしたは「${WORKOUTS[mo.wi][0]}」から` : '未実施なら同じものが残る'}　今週 <b>${wk}/${goal}回</b>
          <button class="mini-btn" onClick=${() => setPref('health_goals', { ...g, workouts: Math.max(1, goal - 1) }).catch(() => {})} aria-label="目標を減らす">−</button><button class="mini-btn" onClick=${() => setPref('health_goals', { ...g, workouts: Math.min(7, goal + 1) }).catch(() => {})} aria-label="目標を増やす">＋</button></span></div>
      ${!mo.wDone && html`<${SkipBtn} onSkip=${(w) => skip('workout', w)} />`}
    </div>`}

    ${mo.chores.filter((c) => !c.done && mo.visible.has(c.key)).map((c) => html`<${Check} key=${c.key} done=${c.done} label=${c.title} badge=${`${c.min}分`} tone="min" onClick=${() => toggleChore(c.id)}>
      ${!c.done && html`<${SkipBtn} onSkip=${(w) => skip(c.key, w)} />`}<//>`)}

    ${mo.laundry && !mo.laundry.done && mo.visible.has('laundry') && html`<${Check} done=${mo.laundry.done} label="洗濯" badge=${mo.laundry.done ? '' : mo.laundry.late > 0 ? `${mo.laundry.late}日過ぎ` : '今日〜明日が目安'} tone=${mo.laundry.late > 0 ? 'late' : ''}
      sub=${mo.laundry.done ? 'やりました。あしたは取り込み' : rainy ? '雨なので部屋干し' : ''}
      onClick=${() => mo.laundry.task && doneTask(mo.laundry.task, 'laundry')}>
      ${!mo.laundry.done && html`<button class=${'mini-btn rain' + (rainy ? ' on' : '')} onClick=${() => run(upd({ rain: rainy ? '' : tm }))} aria-label="雨の日(部屋干し)">${rainy ? '雨' : '雨?'}</button>`}
      ${!mo.laundry.done && html`<${SkipBtn} onSkip=${(w) => skip('laundry', w, mo.laundry.task)} />`}<//>`}
    ${mo.fold && !mo.fold.done && mo.visible.has('fold') && html`<${Check} done=${mo.fold.done} label="洗濯物の取り込み" sub="きのう洗濯したので" onClick=${toggleFold}>${!mo.fold.done && html`<${SkipBtn} onSkip=${(w) => skip('fold', w)} />`}<//>`}

    ${mo.cleans.filter((c) => !c.done && mo.visible.has(c.key)).map((c) => html`<${Check} key=${c.key} done=${c.done} label=${c.task.title} badge=${c.done ? '' : c.late > 0 ? `${c.late}日過ぎ` : '今日'} tone=${c.late > 0 ? 'late' : ''}
      onClick=${() => doneTask(c.task, c.key)}>${!c.done && html`<${SkipBtn} onSkip=${(w) => skip(c.key, w, c.task)} />`}<//>`)}
    ${!mo.lite && mo.deferred.length > 0 && html`<div class="mdefer fine">ほかに掃除 ${mo.deferred.length}件(${mo.deferred.slice(0, 3).map((x) => x.title).join('・')}${mo.deferred.length > 3 ? '…' : ''})は今日の朝に入りきらないので、あとまわし。
      <button class="mini-btn" onClick=${() => pushTomorrow(mo.deferred)}>明日へ回す</button><button class="mini-btn" onClick=${() => upd({ pull: { day: tm, ids: [...((getPrefs().morning?.pull?.day === tm && getPrefs().morning.pull.ids) || []), mo.deferred[0].id] } })}>もう1件やる</button></div>`}

    ${!mo.lite && mo.junk.cands.length > 0 && html`<div class="mjunk">
      <p class="mhead"><b>1捨て</b><small class="fine"> 1つ選ぶと1件${mo.junk.done ? '(済み)' : ''}・これまで${mo.junk.total}個</small></p>
      ${mo.junk.cands.filter((c) => c.x.status !== '完了').map((c) => html`<${Check} key=${c.x.id} done=${c.x.status === '完了'} label=${c.name} badge=${c.kind} sub=${c.note} onClick=${() => doneTask(c.x, 'j' + c.x.id)} />`)}
      ${!mo.sk('junk') && !mo.junk.done && html`<${SkipBtn} onSkip=${(w) => skip('junk', w)} />`}
    </div>`}
    ${!mo.lite && html`<div class="mjunk"><${JunkAdd} onAdd=${addJunk} /></div>`}
    ${!mo.lite && mo.extras.filter((x) => x.status !== '完了' && mo.visible.has('x:' + x.id)).map((x) => html`<${Check} key=${x.id} done=${x.status === '完了'} label=${x.title} sub=${x.notes ? x.notes.split('\n')[0] : ''} onClick=${() => doneTask(x, 'x' + x.id)} />`)}

    ${doneBar}
    ${skippedRows.length > 0 && html`<p class="fine mnote">今日はやらない: ${skippedRows.map(([k, w]) => html`<span key=${k}>${sname(k)}${w !== '-' ? `(${w})` : ''} <button class="mini-btn" onClick=${() => unskip(k)}>戻す</button> </span>`)}</p>`}
    ${!hasAny && html`<p class="empty mini">今日の朝の分はありません。</p>`}

    <${Tomorrow} s=${s} mo=${mo} />
    <div class="mtools">
      <button class=${'chip' + (liteOn ? ' on' : '')} aria-pressed=${liteOn} onClick=${toggleLite}>忙しい日モード</button>
      <button class="chip" onClick=${() => run(upd({ rest: { ...(m.rest || {}), days: [...new Set([...(m.rest?.days || []), tm])] } }))}>今日は休む</button>
      <button class="chip" onClick=${() => setSheet('rest')}>休む期間</button>
      <label class="chip">出発 <input type="time" value=${m.leave || ''} onChange=${(e) => run(upd({ leave: e.target.value }))} aria-label="出発時刻" /></label>
      <button class="chip" onClick=${() => setSheet('chores')}>朝家事の設定</button>
    </div>
    </div><//>`}
    ${sheet === 'rest' && html`<${RestSheet} m=${m} tm=${tm} onClose=${close} run=${run} />`}
    ${sheet === 'chores' && html`<${ChoreSheet} onClose=${close} toast=${toast} />`}
  </section>`;
}

function JunkAdd({ onAdd }) {
  const [v, setV] = useState('');
  return html`<form class="adder small" onSubmit=${(e) => { e.preventDefault(); const n = v.trim(); if (n) { onAdd(n); setV(''); } }}>
    <input type="text" value=${v} maxlength="40" onInput=${(e) => setV(e.target.value)} placeholder="1捨ての候補を足す" aria-label="1捨ての候補を足す" enterkeyhint="done" />
    <button class="btn small" disabled=${!v.trim()}>足す</button></form>`;
}

// 明日の予告(小さく): 筋トレ・洗濯・期限の掃除・1捨て
function Tomorrow({ s, mo }) {
  const { tm } = mo;
  const tmr = addDays(tm, 1);
  const nextI = mo.wDone ? mo.wi : mo.shownI;
  const parts = [`筋トレ「${WORKOUTS[nextI][0]}」から`];
  const lDue = s.tasks.some((x) => x.list === '掃除' && x.title === '洗濯' && isOpen(x) && x.due && x.due <= tmr);
  if (mo.laundry?.done || mo.fold?.show) parts.push('洗濯物の取り込み');
  else if (lDue) parts.push('洗濯(目安)');
  const cl = s.tasks.filter((x) => x.list === '掃除' && x.title !== '洗濯' && isOpen(x) && x.due === tmr).map((x) => x.title);
  if (cl.length) parts.push(`掃除: ${cl.slice(0, 2).join('・')}${cl.length > 2 ? '…' : ''}`);
  const jc = s.tasks.filter((x) => isJunk(x) && x.due === tmr && x.status !== '取り消し').length;
  parts.push(jc ? `1捨て候補 ${jc}つ(確定済み)` : '1捨て候補はまだ');
  return html`<p class="fine mtmr">あした: ${parts.join(' ／ ')}</p>`;
}

function weekWorkouts(h, tm) {
  const ws = weekStart(tm);
  return h.days.filter((d) => d.day >= ws && d.day <= tm && (d.workout_min > 0 || d.workout)).length;
}

function RestSheet({ m, tm, onClose, run }) {
  const [a, setA] = useState(tm);
  const [b, setB] = useState(addDays(tm, 6));
  const ranges = m.rest?.ranges || [];
  const days = m.rest?.days || [];
  const save = (r) => run(upd({ rest: { ...(m.rest || {}), ...r } }));
  return html`<${Sheet} title="休む日・休む期間" onClose=${onClose}>
    <p class="fine">体調・外出・帰省などの日は、朝の分をその日だけ畳みます。筋トレのパターンは進まず、連続記録も切れません。</p>
    <div class="chips wrap"><button class=${'chip' + (days.includes(tm) ? ' on' : '')} onClick=${() => save({ days: days.includes(tm) ? days.filter((d) => d !== tm) : [...days, tm] })}>今日(${dateShort(tm)})を休む</button></div>
    <h3>期間をまとめて休む(帰省など)</h3>
    <div class="chips wrap"><label class="chip">から <input type="date" value=${a} onChange=${(e) => setA(e.target.value)} /></label><label class="chip">まで <input type="date" value=${b} onChange=${(e) => setB(e.target.value)} /></label>
      <button class="btn small primary" disabled=${!a || !b || b < a} onClick=${() => save({ ranges: [...ranges, [a, b]] })}>この期間を休む</button>
      <button class="btn small" onClick=${() => { const y = +tm.slice(0, 4); setA(`${y}-12-27`); setB(`${y + 1}-01-11`); }}>年末年始(12/27〜1/11)</button></div>
    ${ranges.length > 0 && html`<div class="list">${ranges.map(([x, y], i) => html`<div class="orderrow" key=${x + y}><span class="grow">${dateShort(x)} 〜 ${dateShort(y)}</span>
      <button class="btn small" onClick=${() => save({ ranges: ranges.filter((_, j) => j !== i) })}>外す</button></div>`)}</div>`}
  <//>`;
}

// 朝家事を自分で足す・消す・並べ替え・季節で止める・曜日で出す
const DAYS = ['日', '月', '火', '水', '木', '金', '土'];
function ChoreSheet({ onClose, toast }) {
  const p = usePrefs();
  const list = Array.isArray(p.morning_chores) && p.morning_chores.length ? p.morning_chores : CHORES;
  const [name, setName] = useState('');
  const save = (next) => setPref('morning_chores', next).catch((e) => toast({ text: e.message }));
  const patch = (i, o) => save(list.map((c, j) => (j === i ? { ...c, ...o } : c)));
  const move = (i, d) => { const n = [...list]; [n[i], n[i + d]] = [n[i + d], n[i]]; save(n); };
  const mons = Array.from({ length: 12 }, (_, i) => i + 1);
  return html`<${Sheet} title="朝家事の設定" onClose=${onClose}>
    <p class="fine">朝に出す家事です。曜日・季節・目安の分を決められます(トイレなどの周期掃除は「掃除」リスト側)。</p>
    ${list.map((c, i) => html`<div class="choreedit" key=${c.id}>
      <div class="row"><input type="text" value=${c.title} maxlength="24" onChange=${(e) => e.target.value.trim() && patch(i, { title: e.target.value.trim() })} aria-label="家事の名前" />
        <button class="btn small" disabled=${i === 0} onClick=${() => move(i, -1)} aria-label="上へ">↑</button><button class="btn small" disabled=${i === list.length - 1} onClick=${() => move(i, 1)} aria-label="下へ">↓</button>
        <button class="btn small" onClick=${() => window.confirm(`「${c.title}」を消しますか?`) && save(list.filter((_, j) => j !== i))}>消す</button></div>
      <div class="chips wrap">${DAYS.map((d, k) => html`<button key=${k} class=${'chip' + ((c.days || []).includes(k) ? ' on' : '')} aria-pressed=${(c.days || []).includes(k)}
        onClick=${() => patch(i, { days: (c.days || []).includes(k) ? c.days.filter((x) => x !== k) : [...(c.days || []), k].sort() })}>${d}</button>`)}</div>
      <div class="chips wrap"><label class="chip">季節 <select value=${c.from || ''} onChange=${(e) => patch(i, e.target.value ? { from: +e.target.value, to: c.to || +e.target.value } : { from: 0, to: 0 })}><option value="">通年</option>${mons.map((x) => html`<option key=${x} value=${x}>${x}月</option>`)}</select>
        〜 <select value=${c.to || ''} disabled=${!c.from} onChange=${(e) => patch(i, { to: +e.target.value })}>${mons.map((x) => html`<option key=${x} value=${x}>${x}月</option>`)}</select></label>
        <label class="chip">約 <input type="number" min="1" max="60" value=${c.min || 3} onChange=${(e) => patch(i, { min: Math.max(1, +e.target.value || 3) })} style=${{ width: '3.2em' }} />分</label></div>
    </div>`)}
    <form class="adder" onSubmit=${(e) => { e.preventDefault(); const n = name.trim(); if (!n) return; save([...list, { id: 'c' + Date.now().toString(36), title: n, days: [0, 1, 2, 3, 4, 5, 6], min: 3 }]); setName(''); }}>
      <input type="text" value=${name} maxlength="24" onInput=${(e) => setName(e.target.value)} placeholder="足す家事(例: ゴミ出し)" aria-label="足す家事の名前" enterkeyhint="done" />
      <button class="btn primary" disabled=${!name.trim()}>足す</button></form>
    <p class="fine">ゴミの日などは、足してから曜日を選んでください。</p>
  <//>`;
}

/* ---- ふりかえり: 今週のまとめ(アプリのタップ記録から自動)と、実施日が点で見える月表示 ---- */
export function MorningReview({ s, h, t }) {
  const p = usePrefs();
  const m = p.morning || {};
  const tm = morningDay(t);
  const [ym, setYm] = useState(tm.slice(0, 7));
  const ws = weekStart(tm);
  const inWeek = (d) => d >= ws && d <= tm;
  const doneTasks = s.tasks.filter((x) => x.status === '完了' && x.completed_jst);
  const dayOf = (x) => x.completed_jst.slice(0, 10);
  const wo = h.days.filter((d) => inWeek(d.day) && (d.workout_min > 0 || d.workout)).length;
  const kajiDays = Object.entries(m.log || {}).filter(([d, v]) => inWeek(d) && v.c > 0).length;
  const junkN = doneTasks.filter((x) => isJunk(x) && inWeek(dayOf(x))).length;
  const laundryN = doneTasks.filter((x) => x.list === '掃除' && x.title === '洗濯' && inWeek(dayOf(x))).length;
  const cleanN = doneTasks.filter((x) => x.list === '掃除' && x.title !== '洗濯' && inWeek(dayOf(x))).length;
  const why = {};
  Object.entries(m.skips || {}).forEach(([d, o]) => { if (inWeek(d)) Object.values(o).forEach((w) => { why[w === '-' ? '理由なし' : w] = (why[w === '-' ? '理由なし' : w] || 0) + 1; }); });
  const restN = Array.from({ length: daysBetween(ws, tm) + 1 }, (_, i) => addDays(ws, i)).filter((d) => isRest(m, d)).length;
  const goal = Number((p.health_goals || {}).workouts) || 3;

  // 月表示
  const first = `${ym}-01`;
  const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const nDays = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
  const woSet = new Set(h.days.filter((d) => d.workout_min > 0 || d.workout).map((d) => d.day));
  const kajiSet = new Set([...Object.entries(m.log || {}).filter(([, v]) => v.c > 0).map(([d]) => d), ...doneTasks.filter((x) => x.list === '掃除').map(dayOf)]);
  const junkSet = new Set(doneTasks.filter(isJunk).map(dayOf));
  const cells = [...Array(lead).fill(null), ...Array.from({ length: nDays }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)];
  return html`<${Fold} id="today-review" open=${false} tc="var(--c-health)" title="朝のふりかえり">
    <p class="mhead"><b>今週</b><small class="fine"> ${dateShort(ws)}〜</small></p>
    <ul class="wlist">
      <li>筋トレ ${wo}/${goal}回</li><li>朝家事をした日 ${kajiDays}日</li><li>洗濯 ${laundryN}回・周期掃除 ${cleanN}件</li><li>1捨て ${junkN}個</li>
      ${restN > 0 && html`<li>休んだ日 ${restN}日(連続記録には影響しません)</li>`}
      ${Object.keys(why).length > 0 && html`<li>やらなかった理由: ${Object.entries(why).map(([k, v]) => `${k}${v}`).join('・')}</li>`}</ul>
    <p class="mhead"><b>${+ym.slice(5, 7)}月</b>
      <button class="mini-btn" onClick=${() => setYm(addMonth(ym, -1))} aria-label="前の月">‹</button><button class="mini-btn" onClick=${() => setYm(addMonth(ym, 1))} aria-label="次の月">›</button>
      <small class="fine"> <i class="pt w"></i>筋トレ <i class="pt k"></i>家事 <i class="pt j"></i>1捨て</small></p>
    <div class="mcal">${['月', '火', '水', '木', '金', '土', '日'].map((d) => html`<span class="wd" key=${d}>${d}</span>`)}
      ${cells.map((d, i) => d == null ? html`<span key=${'e' + i}></span>` : html`<span key=${d} class=${'cd' + (d === tm ? ' today' : '') + (isRest(m, d) ? ' rest' : '')}>${+d.slice(8)}
        <span class="pts">${woSet.has(d) && html`<i class="pt w"></i>`}${kajiSet.has(d) && html`<i class="pt k"></i>`}${junkSet.has(d) && html`<i class="pt j"></i>`}</span></span>`)}</div>
  <//>`;
}
