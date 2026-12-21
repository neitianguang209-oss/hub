// 朝のこと(v18・2026-12-21): 筋トレ・朝家事・1捨てを「きょう」の上にまとめる
// ・筋トレ: 3パターンを順番に回す。やった日だけ次へ進む(やらなかった日は同じものが残る)。やると健康の記録(hub_health)に15分で入る
// ・朝家事: 曜日で決まった分だけ今日出る。チェックは今日の分だけ覚える(翌日は新しい分。やらなかった分は溜めない)
// ・1捨て・洗濯の有無など: todo_tasks の「朝」リストのうち、期限が今日のものだけ出す(Muse が前の晩に書く。前日までの未完了は出さない)
// 状態は全端末共通の hub_prefs.morning: { wi: 次にやるパターン, wlast: 最後にやったパターン, wdone: やった日, chores: { day, ids } }
import React from 'react';
import { html, today } from '../core.js';
import { usePrefs, setPref } from '../prefs.js';
import * as store from './store.js';
import * as health from '../health/store.js';

export const MORNING_LIST = '朝';
export const WORKOUT_MIN = 15;
export const WORKOUTS = [
  ['腕立て伏せ 10回×2セット', 'ナロー腕立て伏せ 10回×2セット', 'プランク 1分×2セット'],
  ['スクワット 20回×2セット', 'クランチ 10回×2セット', 'ヒップリフト 20回×2セット'],
  ['背筋 10回×2セット', '腕立て伏せ 10回×2セット', 'ランジ 10回×2セット'],
];
// 朝家事。days は曜日(0=日〜6=土)。トイレ・洗面所の掃除は「掃除」リストの周期(週1)が出すので、ここには入れない。
// 変えたいときは hub_prefs の morning_chores に [{id,title,days}] を入れると、こちらが優先される
export const CHORES = [
  { id: 'humid', title: '加湿器の水汲み', days: [0, 1, 2, 3, 4, 5, 6] },
  { id: 'vacuum', title: '掃除機がけ', days: [1, 3, 5, 6] },
];
const dayOfWeek = (t) => new Date(`${t}T00:00:00`).getDay();
export const isMorning = (x) => x.list === MORNING_LIST;
export const morningToday = (tasks, t) => tasks.filter((x) => isMorning(x) && x.due === t && x.status !== '取り消し');

const Check = ({ done, label, onClick, sub }) => html`<div class=${'todo mrow' + (done ? ' done' : '')} style=${{ '--lc': 'var(--c-health)' }}>
  <button class="check" onClick=${onClick} aria-label=${label}><i>✓</i></button>
  <div class="todo-body"><span class="ttl">${label}</span>${sub && html`<span class="fine">${sub}</span>`}</div></div>`;

export function Morning({ s, h, t, toast }) {
  const prefs = usePrefs();
  const m = prefs.morning || {};
  const wi = Number.isInteger(m.wi) ? m.wi % WORKOUTS.length : 0;
  const doneToday = m.wdone === t;
  const shownI = doneToday && Number.isInteger(m.wlast) ? m.wlast : wi;
  const menu = WORKOUTS[shownI];
  const chores = (Array.isArray(prefs.morning_chores) && prefs.morning_chores.length ? prefs.morning_chores : CHORES).filter((c) => (c.days || []).includes(dayOfWeek(t)));
  const choreIds = m.chores?.day === t ? m.chores.ids || [] : [];
  const extras = morningToday(s.tasks, t);

  const doWorkout = async () => {
    const prev = h.days.find((d) => d.day === t) || {};
    const next = { ...m, wi: (shownI + 1) % WORKOUTS.length, wlast: shownI, wdone: t };
    try {
      await setPref('morning', next);
      await health.save({ day: t, workout: menu.map((x) => x.replace(/ /g, '')).join('／'), workout_min: WORKOUT_MIN });
      toast({ text: `筋トレを記録しました(${WORKOUT_MIN}分)。あしたは「${WORKOUTS[next.wi][0]}」から`,
        undo: () => { setPref('morning', { ...m, wdone: '' }).catch(() => {}); health.save({ day: t, workout: prev.workout || '', workout_min: prev.workout_min ?? '' }).catch(() => {}); } });
    } catch (e) { toast({ text: e.message }); }
  };
  const undoWorkout = async () => {
    try {
      await setPref('morning', { ...m, wi: shownI, wdone: '' });
      await health.save({ day: t, workout: '', workout_min: '' });
      toast({ text: '筋トレを未完了に戻しました' });
    } catch (e) { toast({ text: e.message }); }
  };
  const toggleChore = (id) => {
    const ids = choreIds.includes(id) ? choreIds.filter((x) => x !== id) : [...choreIds, id];
    setPref('morning', { ...m, chores: { day: t, ids } }).catch((e) => toast({ text: e.message }));
  };
  const toggleExtra = async (x) => {
    try { await store.change(x.id, { status: x.status === '完了' ? '未着手' : '完了' }); } catch (e) { toast({ text: e.message }); }
  };
  const total = 1 + chores.length + extras.length;
  const done = (doneToday ? 1 : 0) + chores.filter((c) => choreIds.includes(c.id)).length + extras.filter((x) => x.status === '完了').length;
  const junk = extras.some((x) => /捨て/.test(x.title));

  return html`<section class="card morning">
    <h3><span class="dot" style=${{ background: 'var(--c-health)' }}></span>朝のこと<small class="fine">${done}/${total}</small></h3>
    <div class=${'mworkout' + (doneToday ? ' done' : '')}>
      <button class="check big" onClick=${doneToday ? undoWorkout : doWorkout} aria-label=${doneToday ? '筋トレを未完了に戻す' : '筋トレをやった'}><i>✓</i></button>
      <div class="grow"><span class="ttl">筋トレ ${WORKOUT_MIN}分<small class="fine"> ${doneToday ? 'やりました' : `パターン${shownI + 1}/${WORKOUTS.length}`}</small></span>
        <ul class="wlist">${menu.map((x) => html`<li key=${x}>${x}</li>`)}</ul>
        <span class="fine">${doneToday ? `あしたは「${WORKOUTS[wi][0]}」から` : 'やらない日は、同じものが残ります'}</span></div>
    </div>
    ${chores.map((c) => html`<${Check} key=${c.id} done=${choreIds.includes(c.id)} label=${c.title} onClick=${() => toggleChore(c.id)} />`)}
    ${extras.map((x) => html`<${Check} key=${x.id} done=${x.status === '完了'} label=${x.title} sub=${x.notes ? x.notes.split('\n')[0] : ''} onClick=${() => toggleExtra(x)} />`)}
    ${!junk && html`<p class="fine mwait">1捨ては、ケロマツが前の晩に候補を書きます。</p>`}
  </section>`;
}
