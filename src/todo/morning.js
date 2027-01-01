// 朝のこと(v18・2026-12-21、v19 で作り直し): 筋トレ・朝家事・洗濯・周期掃除・1捨てを「きょう」の上にまとめる
// 決めごと(本人の仕様):
//  ・筋トレ=やったら次のパターン(やらない日は同じものが残る)。朝家事・1捨て=日付で次へ(溜めない)。周期掃除・洗濯=消えずに残る
//  ・完了はタップだけ・催促や通知は出さない。範囲は薬・散歩・夜スキンケアを入れない
// 状態は全端末共通の hub_prefs.morning:
//  { wi 次のパターン, wlast 最後にやったパターン, wdone やった日, wmin やった分,
//    chores:{day,ids}, fold 取り込みをした日, rain 雨の日, lite 忙しい日, pull:{day,ids} 今日に引き入れた掃除,
//    rest:{days:[],ranges:[[from,to]]} 休む日, skips:{日付:{項目:理由}}, log:{日付:{c:家事の数}}, leave:'HH:MM' 出発時刻 }
// 1捨て候補・洗濯の予告などは todo_tasks のリスト「朝」(題に「捨て」を含むものが1捨て候補。期限=その日。Muse が前夜に書く)
// v22: 画面は横に送るカード5枚(筋トレ・朝家事・1捨て・掃除・洗濯)。カードの見出しを押すと、そのカテゴリの画面(やらない・忙しい日・休む日)
// v23: 窓は1枚だけ。1捨ての候補・休む期間・朝家事の設定は、カテゴリの画面の中で切り替わる
import React, { useEffect, useRef, useState } from 'react';
import { html, addDays, weekStart, daysBetween, dateShort } from '../core.js';
import { Sheet, Modal, Group, Carousel, Radio, Pane, Sure, Go, NavRow, rowClick, closeLayers } from '../ui.js';
import { pressCheck } from '../motion.js';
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

/* ---- カードの並び。今日ないものは出さない。数は buildModel の left と必ず同じになる ---- */
export function catsOf(mo) {
  if (mo.rest) return [];
  const v = (k) => mo.visible.has(k);
  const xs = [
    { id: 'w', name: '筋トレ', items: v('workout') ? [{ key: 'w', done: mo.wDone, label: `筋トレ ${mo.wMin}分`, sub: mo.menu.join('・') }] : [], min: mo.wMin },
    { id: 'c', name: '朝家事', items: [...mo.chores.filter((c) => v(c.key)).map((c) => ({ key: c.key, done: c.done, label: c.title, chore: c.id, min: c.min })),
      ...(!mo.lite ? mo.extras.filter((x) => v('x:' + x.id)).map((x) => ({ key: 'x:' + x.id, done: x.status === '完了', label: x.title, task: x, min: MIN.extra, sub: (x.notes || '').split('\n')[0] })) : [])] },
    { id: 'j', name: '1捨て', items: v('junk') ? (mo.junk.done ? mo.junk.cands.filter((c) => c.x.status === '完了').slice(0, 1).map((c) => ({ key: 'junk', done: true, label: c.name, task: c.x, junk: true }))
      : [{ key: 'junk', done: false, label: `${mo.junk.cands.length}つの候補から1つ選ぶ`, junk: true, pick: true }]) : [], min: MIN.junk },
    { id: 'k', name: '掃除', items: mo.cleans.filter((c) => v(c.key)).map((c) => ({ key: c.key, done: c.done, label: c.task.title, task: c.task, late: c.done ? 0 : c.late, min: c.min })) },
    { id: 'l', name: '洗濯', items: [...(mo.laundry && v('laundry') ? [{ key: 'laundry', done: mo.laundry.done, label: '洗濯', task: mo.laundry.task, late: mo.laundry.done ? 0 : mo.laundry.late, min: MIN.laundry }] : []),
      ...(mo.fold && v('fold') ? [{ key: 'fold', done: mo.fold.done, label: '洗濯物の取り込み', sub: 'きのう洗濯したので', fold: true, min: MIN.fold }] : [])] },
  ];
  return xs.filter((c) => c.items.length).map((c) => {
    const rest = c.items.filter((i) => !i.done);
    return { ...c, left: rest.length, min: rest.reduce((a, i) => a + (i.min ?? c.min ?? 0), 0) };
  });
}

const Check = ({ label, onClick, sub, late, min, onOpen, onSkip }) => {
  const [why, setWhy] = useState(false);
  const ref = useRef(null), open = onOpen && (() => onOpen(ref.current));
  return html`<div class="mrow" ref=${ref}><div class="todo two2" style=${{ '--lc': 'var(--c-health)' }} onClick=${open ? rowClick(open) : null}>
    <button type="button" class="check" onClick=${(e) => pressCheck(e.currentTarget, onClick)} aria-label=${`「${label}」を済みにする`}><i>✓</i></button>
    ${open ? html`<button type="button" class="todo-body" onClick=${open}><span class="ttl">${label}</span>${sub && html`<small class="meta">${sub}</small>`}</button>`
    : html`<div class="todo-body"><span class="ttl">${label}</span>${sub && html`<small class="meta">${sub}</small>`}</div>`}
    ${late > 0 ? html`<span class="bad num">${late}日過ぎ</span>` : min ? html`<span class="m num">${min}分</span>` : ''}
    <${SkipBtn} label=${label} open=${why} onClick=${() => setWhy(!why)} />${open && html`<${Go} />`}</div>
    ${why && html`<${SkipWhy} onSkip=${onSkip} />`}</div>`;
};
// 「今日はやらない」。理由はその場で下に開く。選ばなくてもよい
const SkipBtn = ({ label, open, onClick }) => html`<button type="button" class="rowact" aria-expanded=${open} aria-label=${`「${label}」を今日はやらない`} onClick=${onClick}>やらない</button>`;
const SkipWhy = ({ onSkip }) => html`<div class="whyrow" role="group" aria-label="今日はやらない理由">${[['-', '理由なし'], ...SKIP_WHY.map((w) => [w, w])].map(([v, l]) => html`<button type="button" class="chip" key=${v} onClick=${() => onSkip(v)}>${l}</button>`)}</div>`;

export function Morning({ s, h, t, toast, model: mo, cats, cur, setCur, api, onTask, covered }) {
  const [cat, setCat0] = useState(null); // 開いているカテゴリ { id, el }
  const [sub, setSub] = useState(''); // その画面の中で切り替えた中身(rest / chores)。カテゴリを開いていないときは窓で出す
  const shown = useRef(false), lastCat = useRef(null), hold = useRef({});
  const setCat = (c) => { shown.current = false; setSub(''); setCat0(c); };
  const { m, tm } = mo;
  const hint = (q) => q?.queued && toast({ text: '電波がないので端末に残しました。つながったら送ります' });
  const run = (p) => p.then(hint).catch((e) => toast({ text: e.message }));

  const doWorkout = guard('w', async () => {
    const now = getPrefs().morning || {};
    if (now.wdone === tm) return; // 二重に押されても1回だけ
    const prev = h.days.find((d) => d.day === tm) || {};
    const next = { ...now, wi: (mo.shownI + 1) % WORKOUTS.length, wlast: mo.shownI, wdone: tm, wmin: mo.wMin, wprev: { day: tm, workout: prev.workout || '', min: prev.workout_min ?? '' } };
    try {
      hint(await setPref('morning', next));
      const menu = mo.menu.map((x) => x.replace(/ /g, '')).join('／');
      await health.save({ day: tm, workout: [prev.workout, menu].filter(Boolean).join('／'), workout_min: (Number(prev.workout_min) || 0) + mo.wMin });
      toast({ text: `筋トレ${mo.wMin}分を健康の記録に入れました。次は「${WORKOUTS[next.wi][0]}」から`,
        undo: () => { setPref('morning', { ...(getPrefs().morning || {}), wi: mo.shownI, wdone: '', wmin: 0 }).catch(() => {}); health.save({ day: tm, workout: prev.workout || '', workout_min: prev.workout_min ?? '' }).catch(() => {}); } });
    } catch (e) { toast({ text: e.message }); }
  });
  const undoWorkout = guard('wu', async () => {
    const now = getPrefs().morning || {};
    if (now.wdone !== tm) return;
    try {
      const before = now.wprev?.day === tm ? now.wprev : { workout: '', min: '' };
      hint(await setPref('morning', { ...now, wi: mo.shownI, wdone: '', wmin: 0, wprev: null }));
      await health.save({ day: tm, workout: before.workout, workout_min: before.min });
      toast({ text: '筋トレを未完了に戻しました(パターンも元に戻りました)' });
    } catch (e) { toast({ text: e.message }); }
  });
  const toggleChore = (id) => guard('c' + id, () => {
    const now = getPrefs().morning || {};
    const ids = now.chores?.day === tm ? now.chores.ids || [] : [];
    const nextIds = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    if (!ids.includes(id)) toast({ text: `済み：${mo.chores.find((c) => c.id === id)?.title || '朝家事'}`, undo: () => toggleChore(id) });
    run(upd({ chores: { day: tm, ids: nextIds }, log: pruneKeys({ ...(now.log || {}), [tm]: { ...(now.log?.[tm] || {}), c: nextIds.length } }, 120) }));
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
    const now = getPrefs().morning || {};
    const day = { ...(now.skips?.[tm] || {}), [key]: why };
    const prevs = task ? { skipPrev: pruneKeys({ ...(now.skipPrev || {}), [tm]: { ...(now.skipPrev?.[tm] || {}), [key]: { id: task.id, due: task.due } } }, 10) } : {};
    run(upd({ skips: pruneKeys({ ...(now.skips || {}), [tm]: day }, 40), ...prevs }));
    if (task) pushTomorrow([task]);
  };
  const unskip = (key) => {
    const now = getPrefs().morning || {};
    const day = { ...(now.skips?.[tm] || {}) };
    delete day[key];
    run(upd({ skips: { ...(now.skips || {}), [tm]: day } }));
    const prev = now.skipPrev?.[tm]?.[key];
    if (prev) store.change(prev.id, { due: prev.due }).catch((e) => toast({ text: e.message }));
  };
  const addJunk = async (name) => {
    try { await store.add({ list_name: MORNING_LIST, title: `1捨て: ${name}`, due: tm, force: 'true' }); } catch (e) { toast({ text: e.message }); }
  };
  const press = (it) => {
    if (it.key === 'w') (it.done ? undoWorkout : doWorkout)();
    else if (it.chore) toggleChore(it.chore);
    else if (it.fold) toggleFold();
    else if (it.task) doneTask(it.task, it.key);
  };

  // 1枚終えたら、残りのある次のカードへ進む。指で触っている間・触った直後は動かさない
  const lefts = useRef({});
  useEffect(() => {
    const before = lefts.current;
    lefts.current = Object.fromEntries(cats.map((c) => [c.id, c.left]));
    const i = Math.min(cur, cats.length - 1), c = cats[i];
    if (!c || c.left || !(before[c.id] > 0) || cat) return undefined;
    const at = Date.now();
    const nx = cats.map((_, k) => (i + 1 + k) % cats.length).find((k) => cats[k].left);
    if (nx == null) return undefined;
    const id = setTimeout(() => { if (!api.current?.touchedSince(at)) api.current?.pan(nx); }, 200);
    return () => clearTimeout(id);
  }, [cats.map((c) => c.id + c.left).join()]);
  // 選んでいるカテゴリのボタンが、横に並んだ中で見えるようにする
  const bar = useRef(null);
  useEffect(() => { const b = bar.current, x = b?.children[Math.min(cur, cats.length - 1)]; if (x) b.scrollTo({ left: x.offsetLeft - b.offsetLeft - 60 }); }, [cur, cats.length]);

  const skippedRows = Object.entries(mo.skipMap).filter(([k]) => !mo.visible.has(k));
  const sname = (k) => (k === 'workout' ? '筋トレ' : k === 'laundry' ? '洗濯' : k === 'fold' ? '洗濯物の取り込み' : k === 'junk' ? '1捨て'
    : k.startsWith('c:') ? (mo.chores.find((c) => 'c:' + c.id === k)?.title || '朝家事') : k.startsWith('k:') ? (s.tasks.find((x) => 'k:' + x.id === k)?.title || '掃除') : '朝のこと');
  const toRest = (on) => run(upd({ rest: { ...(m.rest || {}), days: on ? [...new Set([...(m.rest?.days || []), tm])] : (m.rest?.days || []).filter((d) => d !== tm) } }));
  const openSub = (k) => { if (!cat) shown.current = false; setSub(k); };
  const leaveBy = (() => {
    if (!m.leave || !/^\d\d:\d\d$/.test(m.leave)) return '';
    const mins = +m.leave.slice(0, 2) * 60 + +m.leave.slice(3) - mo.leftMin - 5;
    return `${Math.floor((mins + 1440) % 1440 / 60)}:${String((mins + 1440) % 60).padStart(2, '0')}`;
  })();
  const need = mo.left > 0 ? `残り${mo.left}件・約${mo.leftMin}分` : mo.total > 0 ? '残りなし' : '';
  const tools = html`<${Group} id="morning:tools" label="朝のこと全体の設定" open=${false}>
    ${skippedRows.length > 0 && html`<div class="skips"><span class="lbl">今日はやらないもの</span><div class="chips wrap">${skippedRows.map(([k, w]) => html`<button type="button" class="chip" key=${k} onClick=${() => unskip(k)}>${sname(k)}${w !== '-' ? `(${w})` : ''}<small> 戻す</small></button>`)}</div></div>`}
    <${Radio} label="今日の進め方" value=${mo.lite ? 'lite' : ''} onChange=${(v) => (v === 'rest' ? toRest(true) : run(upd({ lite: v ? tm : '' })))}
      options=${[['', 'ふつう'], ['lite', '忙しい日'], ['rest', '休む']]} />
    <p class="fine">忙しい日は、筋トレ${LITE_MIN}分(1種目)と家事1つだけになります。</p>
    <label class="inl">家を出る時刻<input type="time" value=${m.leave || ''} onChange=${(e) => run(upd({ leave: e.target.value }))} /></label>
    <div class="list"><${NavRow} onClick=${() => openSub('rest')} label="休む期間" /><${NavRow} onClick=${() => openSub('chores')} label="朝家事の設定" /></div>
    <${Tomorrow} s=${s} mo=${mo} /><//>`;

  const doneList = (c) => { const ds = c.items.filter((i) => i.done); return ds.length > 0 && html`<${Group} id="morning:done" label="済み" count=${ds.length} open=${false}>
    <div class="chips wrap">${ds.map((i) => html`<button type="button" class="chip" key=${i.key} onClick=${() => press(i)} aria-label=${`「${i.label}」を未完了に戻す`}>✓ ${i.label}<small> 戻す</small></button>`)}</div><//>`; };
  // 終えてもカードの高さは縮めない(下の画面が動かないように、押す前の高さを取っておく)
  const keep = (c, el) => { const k = el.closest('.mcard'); if (k) hold.current[c.id] = Math.max(hold.current[c.id] || 0, k.offsetHeight); };
  const openCat = (c) => (e) => setCat({ id: c.id, el: e.currentTarget.closest('.mcard') });
  const card = (c) => html`<section class="mcard" style=${hold.current[c.id] ? { minHeight: `${hold.current[c.id]}px` } : null}>
    <h3><button type="button" class="mcard-h" onClick=${openCat(c)}><span class="grow">${c.name}<small class="num">${c.left ? `残り${c.left}・約${c.min}分` : '済み'}</small></span><${Go} /></button></h3>
    ${c.items.filter((i) => !i.done).map((i) => (i.pick ? html`<button type="button" key=${i.key} class="mtap" onClick=${openCat(c)}><span class="grow">${i.label}</span><${Go} /></button>`
      : html`<button type="button" key=${i.key} class="mtap" onClick=${(e) => { keep(c, e.currentTarget); pressCheck(e.currentTarget, () => press(i)); }}
      aria-label=${`「${i.label}」を済みにする`}><i>✓</i><span class="grow">${i.label}${i.sub && html`<small>${i.sub}</small>`}</span>${i.late > 0 && html`<span class="bad num">${i.late}日過ぎ</span>`}</button>`))}
    ${doneList(c)}</section>`;

  // 開いている窓。朝の分が休みや「やらない」で消えても、設定を触っている間は閉じない
  const found = cat && cats.find((c) => c.id === cat.id);
  if (found) lastCat.current = found;
  const open = cat && (found || (sub && lastCat.current));
  const back = () => setSub('');
  const SUBS = { rest: '休む期間', chores: '朝家事の設定' };
  const inner = sub === 'rest' ? html`<${RestBody} m=${m} tm=${tm} run=${run} />` : sub === 'chores' ? html`<${ChoreBody} toast=${toast} />` : null;
  useEffect(() => { if (covered) shown.current = true; }, [covered]);
  const win = open && !covered ? html`<${Modal} key="cat" kind="zoom" origin=${cat.el} enter=${!shown.current} title=${sub ? SUBS[sub] : open.name}
      crumbs=${sub ? [['きょう', () => closeLayers(2)], [open.name, () => closeLayers(1)]] : [['きょう', () => closeLayers(1)]]} onClose=${() => setCat(null)}>
      ${sub ? html`<${Pane} key=${sub} onBack=${back}>${inner}<//>` : html`<div key="main">
        <${Category} c=${open} mo=${mo} h=${h} press=${press} skip=${skip} onTask=${(x, el) => onTask(x, el, open.name, () => setCat(null))} run=${run} pushTomorrow=${pushTomorrow} addJunk=${addJunk} onJunk=${(x) => doneTask(x, 'j' + x.id)} />
        ${doneList(open)}${tools}</div>`}<//>`
    : sub && !cat && html`<${Sheet} key="sub" title=${SUBS[sub]} onClose=${back}>${inner}<//>`;

  const body = mo.rest ? html`<section class="morning"><h2 class="sec-title">朝のこと<small>今日は休む日</small></h2>
      <p class="muted">筋トレのパターンも連続記録もそのままです。</p>
      <div class="btnrow"><button type="button" class="btn small" onClick=${() => toRest(false)}>今日の休みをやめる</button>
        <button type="button" class="btn small" onClick=${() => openSub('rest')}>休む期間を決める</button></div></section>`
    : html`<section>
    <h2 class="sec-title">朝のこと${need && html`<small class="num">${need}</small>`}</h2>
    ${mo.shifted && html`<p class="fine">夜中の3時までは、前の日(${dateShort(tm)})の分として記録されます。</p>`}
    ${mo.left > 0 && leaveBy && html`<p class="fine">${m.leave}に出るなら、${leaveBy}までに始める</p>`}
    ${cats.length > 0 ? html`<div class="cats" role="group" aria-label="朝のことの種類" ref=${bar}>${cats.map((c, i) => html`<button type="button" key=${c.id} class=${i === Math.min(cur, cats.length - 1) ? 'on' : ''} aria-pressed=${i === cur} onClick=${() => api.current?.pan(i)}>${c.name}<b class="num" aria-label=${c.left ? `残り${c.left}件` : '済み'}>${c.left || '✓'}</b></button>`)}</div>
      <${Carousel} label="朝のこと" index=${cur} onIndex=${setCur} api=${api} items=${cats.map((c) => ({ key: c.id, label: c.name, node: card(c) }))} />`
      : html`<div class="list"><p class="none-row">今日の朝の分はありません</p></div>${tools}`}
  </section>`;
  return html`<div>${body}${win}</div>`;
}

// カテゴリの画面: やらない・筋トレの中身と目標・雨の日・あとまわしの掃除・1捨ての候補
function Category({ c, mo, h, press, skip, onTask, run, pushTomorrow, addJunk, onJunk }) {
  const { m, tm } = mo;
  const p = usePrefs();
  const items = c.items.filter((i) => !i.done && !i.pick);
  const g = { workouts: 3, ...(p.health_goals || {}) };
  const goal = Number(g.workouts) || 3;
  const setGoal = (n) => setPref('health_goals', { ...g, workouts: Math.max(1, Math.min(7, n)) }).catch(() => {});
  const rainy = m.rain === tm;
  return html`<div class="morning">
    ${!c.left && html`<div class="list"><p class="none-row">今日の残りはありません</p></div>`}
    ${items.length > 0 && html`<div class="list">${items.map((i) => html`<${Check} key=${i.key} label=${i.label} sub=${i.key === 'w' ? `パターン${mo.shownI + 1}/${WORKOUTS.length}` : i.key === 'laundry' && rainy ? '雨なので部屋干し' : i.sub}
      late=${i.late} min=${i.min || (i.key === 'w' ? mo.wMin : 0)} onClick=${() => press(i)} onOpen=${i.task && !i.junk ? (el) => onTask(i.task, el) : null}
      onSkip=${(w) => skip(i.key === 'w' ? 'workout' : i.key, w, i.key === 'laundry' || i.key.startsWith('k:') ? i.task : null)} />`)}</div>`}
    ${c.id === 'j' && c.left > 0 && html`<${JunkPick} mo=${mo} onDone=${onJunk} onSkip=${(w) => skip('junk', w, null)} />`}
    ${c.id === 'w' && html`<div class="card"><ol class="wmenu">${mo.menu.map((x) => html`<li key=${x}>${x}</li>`)}</ol>
      ${mo.wDone && html`<p class="fine">次は「${WORKOUTS[mo.wi][0]}」から</p>`}
      <div class="stepper"><span class="grow">今週 <b class="num">${weekWorkouts(h, tm)}/${goal}回</b></span><button type="button" class="btn small" onClick=${() => setGoal(goal - 1)} aria-label="目標を1回減らす">−</button><button type="button" class="btn small" onClick=${() => setGoal(goal + 1)} aria-label="目標を1回増やす">＋</button></div></div>`}
    ${c.id === 'l' && mo.laundry && !mo.laundry.done && html`<button type="button" class=${'chip' + (rainy ? ' on' : '')} aria-pressed=${rainy} onClick=${() => run(upd({ rain: rainy ? '' : tm }))}>雨の日(部屋干し)</button>`}
    ${c.id === 'k' && !mo.lite && mo.deferred.length > 0 && html`<div class="card"><p class="muted">ほかに掃除が${mo.deferred.length}件(${mo.deferred.slice(0, 3).map((x) => x.title).join('・')}${mo.deferred.length > 3 ? '…' : ''})。今日の朝に入りきらないので、あとまわしです。</p>
      <div class="btnrow"><button type="button" class="btn small" onClick=${() => pushTomorrow(mo.deferred)}>明日へ回す</button><button type="button" class="btn small" onClick=${() => run(upd({ pull: { day: tm, ids: [...((getPrefs().morning?.pull?.day === tm && getPrefs().morning.pull.ids) || []), mo.deferred[0].id] } }))}>もう1件やる</button></div></div>`}
    ${c.id === 'j' && html`<div class="card"><p class="muted">これまでに${mo.junk.total}個捨てました。</p><${JunkAdd} onAdd=${addJunk} /></div>`}
  </div>`;
}

// 1捨て: 候補から1つ選ぶ(カテゴリの画面の中に並べる)
function JunkPick({ mo, onDone, onSkip }) {
  const xs = mo.junk.cands.filter((c) => c.x.status !== '完了');
  const [v, setV] = useState(xs[0]?.x.id || '');
  const [why, setWhy] = useState(false);
  const pick = xs.find((c) => c.x.id === v) || xs[0];
  return html`<div><${Radio} col=${true} label="今日の候補" value=${pick?.x.id} onChange=${setV} options=${xs.map((c) => [c.x.id, c.name, [c.kind, c.note].filter(Boolean).join('・')])} />
    <div class="btnrow mt"><button type="button" class="btn" aria-expanded=${why} onClick=${() => setWhy(!why)}>今日はやらない</button><button type="button" class="btn primary" disabled=${!pick} onClick=${() => onDone(pick.x)}>これを捨てた</button></div>
    ${why && html`<${SkipWhy} onSkip=${onSkip} />`}</div>`;
}

function JunkAdd({ onAdd }) {
  const [v, setV] = useState('');
  return html`<form class="adder small" onSubmit=${(e) => { e.preventDefault(); const n = v.trim(); if (n) { onAdd(n); setV(''); } }}>
    <input type="text" value=${v} maxlength="40" onInput=${(e) => setV(e.target.value)} placeholder="候補の名前" aria-label="追加する1捨ての候補" enterkeyhint="done" />
    <button class="btn small" disabled=${!v.trim()}>候補を追加</button></form>`;
}

// 明日の予告(小さく): 筋トレ・洗濯・期限の掃除・1捨て
function Tomorrow({ s, mo }) {
  const { tm } = mo;
  const tmr = addDays(tm, 1);
  const nextI = mo.wDone ? mo.wi : mo.shownI;
  const parts = [`筋トレ「${WORKOUTS[nextI][0]}」から`];
  const lDue = s.tasks.some((x) => x.list === '掃除' && x.title === '洗濯' && isOpen(x) && x.due && x.due <= tmr);
  if (mo.laundry?.done) parts.push('洗濯物の取り込み');
  else if (lDue) parts.push('洗濯(目安)');
  const cl = s.tasks.filter((x) => x.list === '掃除' && x.title !== '洗濯' && isOpen(x) && x.due === tmr).map((x) => x.title);
  if (cl.length) parts.push(`掃除: ${cl.slice(0, 2).join('・')}${cl.length > 2 ? '…' : ''}`);
  const jc = s.tasks.filter((x) => isJunk(x) && x.due === tmr && x.status !== '取り消し').length;
  parts.push(jc ? `1捨て候補 ${jc}つ(確定済み)` : '1捨て候補はまだ');
  return html`<p class="fine mtmr">明日：${parts.join('・')}</p>`;
}

function weekWorkouts(h, tm) {
  const ws = weekStart(tm);
  return h.days.filter((d) => d.day >= ws && d.day <= tm && (d.workout_min > 0 || d.workout)).length;
}

function RestBody({ m, tm, run }) {
  const [a, setA] = useState(tm);
  const [b, setB] = useState(addDays(tm, 6));
  const ranges = m.rest?.ranges || [];
  const days = m.rest?.days || [];
  const save = (r) => run(upd({ rest: { ...(m.rest || {}), ...r } }));
  return html`<div>
    <p class="fine">体調・外出・帰省などの日は、朝の分をその日だけ畳みます。筋トレのパターンは進まず、連続記録も切れません。</p>
    <div class="chips wrap"><button class=${'chip' + (days.includes(tm) ? ' on' : '')} onClick=${() => save({ days: days.includes(tm) ? days.filter((d) => d !== tm) : [...days, tm] })}>今日(${dateShort(tm)})を休む</button></div>
    <h3>期間をまとめて休む(帰省など)</h3>
    <div class="chips wrap"><label class="chip">から <input type="date" value=${a} onChange=${(e) => setA(e.target.value)} /></label><label class="chip">まで <input type="date" value=${b} onChange=${(e) => setB(e.target.value)} /></label>
      <button class="btn small primary" disabled=${!a || !b || b < a} onClick=${() => save({ ranges: [...ranges, [a, b]] })}>この期間を休む</button>
      <button class="btn small" onClick=${() => { const y = +tm.slice(0, 4); setA(`${y}-12-27`); setB(`${y + 1}-01-11`); }}>年末年始(12/27〜1/11)</button></div>
    ${ranges.length > 0 && html`<div class="list">${ranges.map(([x, y], i) => html`<div class="orderrow" key=${x + y}><span class="grow">${dateShort(x)} 〜 ${dateShort(y)}</span>
      <button class="btn small" onClick=${() => save({ ranges: ranges.filter((_, j) => j !== i) })}>外す</button></div>`)}</div>`}
  </div>`;
}

// 朝家事を自分で追加・消す・並べ替え・季節で止める・曜日で出す
const DAYS = ['日', '月', '火', '水', '木', '金', '土'];
function ChoreBody({ toast }) {
  const p = usePrefs();
  const list = Array.isArray(p.morning_chores) && p.morning_chores.length ? p.morning_chores : CHORES;
  const [name, setName] = useState('');
  const [sure, setSure] = useState(''); // 消す前の確認を出している家事
  const save = (next) => setPref('morning_chores', next).catch((e) => toast({ text: e.message }));
  const patch = (i, o) => save(list.map((c, j) => (j === i ? { ...c, ...o } : c)));
  const move = (i, d) => { const n = [...list]; [n[i], n[i + d]] = [n[i + d], n[i]]; save(n); };
  const mons = Array.from({ length: 12 }, (_, i) => i + 1);
  return html`<div>
    <p class="fine">朝に出す家事です。曜日・季節・目安の分を決められます(トイレなどの周期掃除は「掃除」リスト側)。</p>
    ${list.map((c, i) => html`<div class="choreedit" key=${c.id}>
      <div class="row"><input type="text" value=${c.title} maxlength="24" onChange=${(e) => e.target.value.trim() && patch(i, { title: e.target.value.trim() })} aria-label="家事の名前" />
        <button class="btn small" disabled=${i === 0} onClick=${() => move(i, -1)} aria-label="上へ">↑</button><button class="btn small" disabled=${i === list.length - 1} onClick=${() => move(i, 1)} aria-label="下へ">↓</button>
        <button class="btn small" onClick=${() => setSure(c.id)}>消す</button></div>
      ${sure === c.id && html`<${Sure} danger=${true} text=${`「${c.title}」を消しますか？\n朝のことに出なくなります。これまでの記録は残ります。`} ok="消す" onCancel=${() => setSure('')} onOk=${() => { setSure(''); save(list.filter((x) => x.id !== c.id)); }} />`}
      <div class="days7" role="group" aria-label="出す曜日">${DAYS.map((d, k) => html`<button key=${k} class=${'chip' + ((c.days || []).includes(k) ? ' on' : '')} aria-pressed=${(c.days || []).includes(k)}
        onClick=${() => patch(i, { days: (c.days || []).includes(k) ? c.days.filter((x) => x !== k) : [...(c.days || []), k].sort() })}>${d}</button>`)}</div>
      <div class="whenrow"><label>季節<select value=${c.from || ''} onChange=${(e) => patch(i, e.target.value ? { from: +e.target.value, to: c.to || +e.target.value } : { from: 0, to: 0 })}><option value="">通年</option>${mons.map((x) => html`<option key=${x} value=${x}>${x}月</option>`)}</select>
        〜<select value=${c.to || ''} disabled=${!c.from} onChange=${(e) => patch(i, { to: +e.target.value })}>${mons.map((x) => html`<option key=${x} value=${x}>${x}月</option>`)}</select></label>
        <label>約<input type="number" min="1" max="60" value=${c.min || 3} onChange=${(e) => patch(i, { min: Math.max(1, +e.target.value || 3) })} />分</label></div>
    </div>`)}
    <form class="adder" onSubmit=${(e) => { e.preventDefault(); const n = name.trim(); if (!n) return; save([...list, { id: 'c' + Date.now().toString(36), title: n, days: [0, 1, 2, 3, 4, 5, 6], min: 3 }]); setName(''); }}>
      <input type="text" value=${name} maxlength="24" onInput=${(e) => setName(e.target.value)} placeholder="家事の名前(例：ゴミ出し)" aria-label="追加する家事の名前" enterkeyhint="done" />
      <button class="btn primary" disabled=${!name.trim()}>家事を追加</button></form>
    <p class="fine">ゴミの日などは、追加してから曜日を選んでください。</p>
  </div>`;
}

/* ---- ふりかえり(「全体」の画面で使う): 今週のまとめと、実施日が点で見える月表示 ---- */
const dayOf = (x) => x.completed_jst.slice(0, 10);
const finished = (s) => s.tasks.filter((x) => x.status === '完了' && x.completed_jst);
export function morningWeek(s, h, p, t) {
  const m = p.morning || {}, tm = morningDay(t), ws = weekStart(tm);
  const inWeek = (d) => d >= ws && d <= tm;
  const ds = finished(s).filter((x) => inWeek(dayOf(x)));
  const why = {};
  Object.entries(m.skips || {}).forEach(([d, o]) => { if (inWeek(d)) Object.values(o).forEach((w) => { const k = w === '-' ? '理由なし' : w; why[k] = (why[k] || 0) + 1; }); });
  return { goal: Number((p.health_goals || {}).workouts) || 3, workouts: weekWorkouts(h, tm), kaji: Object.entries(m.log || {}).filter(([d, v]) => inWeek(d) && v.c > 0).length,
    junk: ds.filter(isJunk).length, laundry: ds.filter((x) => x.list === '掃除' && x.title === '洗濯').length, clean: ds.filter((x) => x.list === '掃除' && x.title !== '洗濯').length,
    rest: Array.from({ length: daysBetween(ws, tm) + 1 }, (_, i) => addDays(ws, i)).filter((d) => isRest(m, d)).length, why: Object.entries(why).map(([k, v]) => `${k}${v}`).join('・') };
}
export function MorningMonth({ s, h, t, ym }) {
  const m = usePrefs().morning || {};
  const tm = morningDay(t);
  const lead = (new Date(`${ym}-01T00:00:00Z`).getUTCDay() + 6) % 7;
  const nDays = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
  const done = finished(s);
  const woSet = new Set(h.days.filter((d) => d.workout_min > 0 || d.workout).map((d) => d.day));
  const kajiSet = new Set([...Object.entries(m.log || {}).filter(([, v]) => v.c > 0).map(([d]) => d), ...done.filter((x) => x.list === '掃除').map(dayOf)]);
  const junkSet = new Set(done.filter(isJunk).map(dayOf));
  const cells = [...Array(lead).fill(null), ...Array.from({ length: nDays }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)];
  return html`<div><p class="fine"><i class="pt w"></i>筋トレ <i class="pt k"></i>家事・掃除 <i class="pt j"></i>1捨て</p>
    <div class="mcal">${['月', '火', '水', '木', '金', '土', '日'].map((d) => html`<span class="wd" key=${d}>${d}</span>`)}
      ${cells.map((d, i) => (d == null ? html`<span key=${'e' + i}></span>` : html`<span key=${d} class=${'cd' + (d === tm ? ' today' : '') + (isRest(m, d) ? ' rest' : '')}>${+d.slice(8)}
        <span class="pts">${woSet.has(d) && html`<i class="pt w"></i>`}${kajiSet.has(d) && html`<i class="pt k"></i>`}${junkSet.has(d) && html`<i class="pt j"></i>`}</span></span>`))}</div></div>`;
}
