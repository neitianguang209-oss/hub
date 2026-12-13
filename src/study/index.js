// 勉強タブ(v11): 科目ごとに「目標日まであと何日」「どこまでやったか(章ごとに 読んだ・解いた)」「過去問の正答率」。
// 長く続けるもの(英語)は、やった日に印を付けて続いた日数を出す
import React, { useEffect, useState } from 'react';
import { html, today, addDays, daysBetween, dateShort, uuid, useToast, Sheet, Fold } from '../core.js';
import { Icon } from '../icons.js';
import * as store from './store.js';
import { TrackCard, MoveSheet, EditTrack, Chooser } from './tracks.js';
import { Player, flushPending } from './player.js';

export const studyExport = store.exportData;

const PASS = 60; // 合格の目安(%)
const md = (d) => dateShort(d).replace(/（.）/, '');

const useStudy = () => {
  const [s, setS] = useState(store.getState);
  useEffect(() => {
    const un = store.subscribe(setS);
    store.load(false);
    const f = () => { if (document.visibilityState === 'visible') store.load(false); };
    document.addEventListener('visibilitychange', f);
    return () => { un(); document.removeEventListener('visibilitychange', f); };
  }, []);
  return s;
};

// 目標日までの残りと、間に合わせるための1週間の章の数
export function paceOf(sub, done, t) {
  if (!sub.exam_date) return null;
  const left = daysBetween(t, sub.exam_date);
  const total = sub.chapters.length;
  const rest = total - done;
  const from = sub.start_date && sub.start_date > t ? sub.start_date : t;
  const weeks = Math.max(1, Math.ceil(daysBetween(from, sub.exam_date) / 7));
  // 始めた日から均等に進めたら、今日までに何章終わっているはずか
  const span = sub.start_date ? daysBetween(sub.start_date, sub.exam_date) : 0;
  const should = span > 0 ? Math.floor(total * Math.min(1, Math.max(0, daysBetween(sub.start_date, t) / span))) : 0;
  return { left, rest, perWeek: Math.ceil(rest / weeks), late: Math.max(0, should - done), notYet: !!sub.start_date && sub.start_date > t };
}

function Countdown({ sub, t }) {
  if (!sub.exam_date) return null;
  const left = daysBetween(t, sub.exam_date);
  return html`<div class="count"><span>${left > 0 ? '目標まで' : left === 0 ? '目標日' : '目標日を過ぎました'}</span>
    <b class="num">${left > 0 ? left : left === 0 ? '今日' : -left}<small>${left === 0 ? '' : '日'}</small></b><span>${md(sub.exam_date)}</span></div>`;
}

// 正答率の伸び。横線は合格の目安
function Chart({ rows }) {
  const W = 320, H = 110, P = 14;
  const x = (i) => (rows.length === 1 ? W / 2 : P + (i * (W - P * 2)) / (rows.length - 1));
  const y = (v) => H - P - (v * (H - P * 2)) / 100;
  const pts = rows.map((r, i) => [x(i), y((r.correct / r.total) * 100), r]);
  return html`<svg class="scorechart" viewBox=${`0 0 ${W} ${H}`} role="img" aria-label=${`正答率の推移。最新は${Math.round((rows.at(-1).correct / rows.at(-1).total) * 100)}%`}>
    <line x1="0" x2=${W} y1=${y(PASS)} y2=${y(PASS)} class="pass" /><text x="2" y=${y(PASS) - 4}>合格の目安 ${PASS}%</text>
    <polyline points=${pts.map(([a, b]) => `${a},${b}`).join(' ')} />
    ${pts.map(([a, b, r]) => html`<circle key=${r.id} cx=${a} cy=${b} r="3.5" />`)}
  </svg>`;
}

function Scores({ sub, records, t, toast }) {
  const rows = records.filter((r) => r.subject_id === sub.id && r.kind === 'score');
  const [f, setF] = useState({ correct: '', total: '' });
  const [day, setDay] = useState('');
  const c = Number(f.correct), n = Number(f.total || rows.at(-1)?.total || 0);
  const ok = f.correct !== '' && Number.isInteger(c) && Number.isInteger(n) && n >= 1 && n <= 1000 && c >= 0 && c <= n;
  const add = async (e) => {
    e.preventDefault();
    if (!ok) { toast({ text: '正解の数と問題の数を入れてください' }); return; }
    try {
      const sent = await store.record({ id: uuid(), subject_id: sub.id, kind: 'score', day: day || t, correct: c, total: n });
      setF({ correct: '', total: '' }); setDay('');
      toast({ text: `記録しました：${Math.round((c / n) * 100)}%${sent ? '' : '（未送信）'}` });
    } catch (err) { toast({ text: err.message }); }
  };
  const remove = async (r) => {
    try {
      await store.record({ ...r, deleted: true });
      toast({ text: '点数を消しました', undo: () => store.record({ ...r, deleted: false }).catch((err) => toast({ text: err.message })) });
    } catch (err) { toast({ text: err.message }); }
  };
  return html`<div>
    <h3 class="study-h">過去問の正答率</h3>
    ${rows.length > 0 && html`<${Chart} rows=${rows.slice(-20)} />`}
    <form class="scoreform" onSubmit=${add}>
      <input type="number" inputmode="numeric" min="0" value=${f.correct} onChange=${(e) => setF({ ...f, correct: e.target.value })} placeholder="正解" aria-label="正解の数" />
      <span>／</span>
      <input type="number" inputmode="numeric" min="1" value=${f.total} onChange=${(e) => setF({ ...f, total: e.target.value })} placeholder=${rows.at(-1)?.total || '問題数'} aria-label="問題の数" />
      <label class="chip datechip">${day ? md(day) : '今日'}<input type="date" max=${t} value=${day} onChange=${(e) => setDay(e.target.value)} aria-label="解いた日" /></label>
      <button class="btn small primary">記録</button>
    </form>
    ${rows.slice(-4).reverse().map((r) => html`<div class="scorerow" key=${r.id}><span>${md(r.day)}</span><b class="num">${Math.round((r.correct / r.total) * 100)}%</b><span class="fine grow">${r.correct}/${r.total}問</span>
      <button class="delbtn" onClick=${() => remove(r)} aria-label=${`${md(r.day)}の点数を消す`}><${Icon} name="x" size=${16} />消す</button></div>`)}
  </div>`;
}

// その科目の「続きから」カード
function Tracks({ sub, s, toast, onTrack, onMove, onPlay }) {
  const list = (s.tracks || []).filter((x) => x.subject_id === sub.id);
  if (!list.length) return null;
  return html`<div class="tracks">${list.map((tr) => html`<${TrackCard} key=${tr.id} tr=${tr} sub=${sub} s=${s} toast=${toast} onEdit=${onTrack} onMove=${onMove} onPlay=${onPlay} />`)}</div>`;
}

function ChapterSubject({ sub, s, t, toast, onEdit, onTrack, onMove, onPlay }) {
  const marks = new Map(s.marks.filter((m) => m.subject_id === sub.id).map((m) => [m.chapter_id, m]));
  const read = sub.chapters.filter((c) => marks.get(c.id)?.read_on).length;
  const solved = sub.chapters.filter((c) => marks.get(c.id)?.solved_on).length;
  const total = sub.chapters.length;
  const pct = total ? Math.round(((read + solved) / (total * 2)) * 100) : 0;
  const p = paceOf(sub, solved, t);
  const flip = (c, step, on) => store.mark(sub.id, c.id, step, on).catch((err) => toast({ text: err.message }));
  return html`<section class="card study">
    <div class="study-top">
      <div class="grow">${sub.tag && html`<span class="tag tc">${sub.tag}</span>`}<h2>${sub.name}</h2></div>
      <${Countdown} sub=${sub} t=${t} />
    </div>
    <${Tracks} sub=${sub} s=${s} toast=${toast} onTrack=${onTrack} onMove=${onMove} onPlay=${onPlay} />
    <div class="study-prog"><span class="bar"><i style=${{ width: pct + '%' }}></i></span><b class="num">${pct}%</b></div>
    <p class="fine">読んだ ${read}/${total}章 ・ 解いた ${solved}/${total}章</p>
    ${p && p.left >= 0 && html`<p class=${'pace' + (p.late ? ' late' : '')}>${p.rest === 0 ? '全部の章を解き終わりました。過去問で仕上げ' : html`${p.notYet ? `${md(sub.start_date)}から` : ''}1週間に <b>${p.perWeek}章</b> 解けば間に合います(残り${p.rest}章)${p.late ? `。予定より${p.late}章おくれ` : ''}`}</p>`}
    <${Fold} id=${'study-ch-' + sub.id} title="章ごとの進み" open=${!sub.start_date || daysBetween(t, sub.start_date) <= 14}>
      ${sub.chapters.map((c) => { const m = marks.get(c.id); return html`<div class="chrow" key=${c.id}><span class="grow">${c.name}</span>
        ${[['read', '読んだ', m?.read_on], ['solved', '解いた', m?.solved_on]].map(([step, l, on]) => html`<button key=${step} class=${'chip step' + (on ? ' on' : '')} aria-pressed=${!!on} aria-label=${`${c.name}を${l}`} onClick=${() => flip(c, step, !on)}>${on ? '✓ ' : ''}${l}</button>`)}</div>`; })}
      ${!total && html`<p class="muted">章がまだありません。下の「直す」で足してください。</p>`}
    <//>
    <${Scores} sub=${sub} records=${s.records} t=${t} toast=${toast} />
    ${sub.material && html`<p class="fine">教材：${sub.material}</p>`}
    <button class="link" onClick=${() => onEdit(sub)}>章・目標日を直す</button>
  </section>`;
}

function DailySubject({ sub, s, t, toast, onEdit, onTrack, onMove, onPlay }) {
  const rows = s.records.filter((r) => r.subject_id === sub.id && r.kind === 'daily');
  const byDay = new Map();
  rows.forEach((r) => byDay.set(r.day, [...(byDay.get(r.day) || []), r]));
  const mins = (d) => (byDay.get(d) || []).reduce((a, r) => a + (r.minutes || 0), 0);
  let streak = 0;
  for (let d = byDay.has(t) ? t : addDays(t, -1); byDay.has(d); d = addDays(d, -1)) streak += 1;
  const week = Array.from({ length: 7 }, (_, i) => addDays(t, -i)).filter((d) => byDay.has(d)).length;
  const days = Array.from({ length: 28 }, (_, i) => addDays(t, i - 27));
  const put = async (minutes) => {
    const r = { id: uuid(), subject_id: sub.id, kind: 'daily', day: t, minutes };
    try {
      await store.record(r);
      toast({ text: `今日の分を記録しました（${minutes}分）`, undo: () => store.record({ ...r, deleted: true }).catch((err) => toast({ text: err.message })) });
    } catch (err) { toast({ text: err.message }); }
  };
  const clear = async () => {
    try { for (const r of byDay.get(t) || []) await store.record({ ...r, deleted: true }); toast({ text: '今日の記録を消しました' }); } catch (err) { toast({ text: err.message }); }
  };
  return html`<section class="card study">
    <div class="study-top">
      <div class="grow">${sub.tag && html`<span class="tag tc">${sub.tag}</span>`}<h2>${sub.name}</h2></div>
      ${sub.exam_date ? html`<${Countdown} sub=${sub} t=${t} />` : html`<div class="count"><span>続いた日</span><b class="num">${streak}<small>日</small></b><span>この7日で${week}日</span></div>`}
    </div>
    <${Tracks} sub=${sub} s=${s} toast=${toast} onTrack=${onTrack} onMove=${onMove} onPlay=${onPlay} />
    <div class="chips wrap">${[15, 30].map((m) => html`<button key=${m} class="chip big" onClick=${() => put(m)}>＋${m}分やった</button>`)}
      ${byDay.has(t) && html`<button class="chip" onClick=${clear}>今日の分を消す</button>`}</div>
    <p class="fine">${byDay.has(t) ? `今日は ${mins(t)}分` : '今日はまだです'}</p>
    <div class="daygrid" role="img" aria-label=${`この4週間で${days.filter((d) => byDay.has(d)).length}日やりました`}>${days.map((d) => html`<span key=${d} class=${(byDay.has(d) ? 'on' : '') + (d === t ? ' today' : '')}>${+d.slice(8)}</span>`)}</div>
    ${sub.material && html`<p class="fine">教材：${sub.material}</p>`}
    <button class="link" onClick=${() => onEdit(sub)}>教材・目標日を直す</button>
  </section>`;
}

function EditSubject({ sub, onClose, toast }) {
  const isNew = !sub.id;
  const [v, setV] = useState({ name: sub.name || '', tag: sub.tag || '', kind: sub.kind || 'chapters', start_date: sub.start_date || '', exam_date: sub.exam_date || '', material: sub.material || '', chapters: (sub.chapters || []).map((c) => c.name).join('\n') });
  const up = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const save = async (e, hidden = false) => {
    e?.preventDefault();
    if (!v.name.trim()) { toast({ text: '科目の名前を入れてください' }); return; }
    // 同じ名前の章は同じ番号のままにして、付けた印が消えないようにする
    const old = new Map((sub.chapters || []).map((c) => [c.name, c.id]));
    const used = new Set();
    const chapters = v.chapters.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((name) => {
      let id = old.get(name);
      if (!id || used.has(id)) id = uuid();
      used.add(id);
      return { id, name };
    });
    try {
      await store.saveSubject({ id: sub.id || uuid(), name: v.name.trim(), kind: v.kind, tag: v.tag, start_date: v.start_date, exam_date: v.exam_date, material: v.material, chapters, sort: sub.sort ?? 100, hidden });
      onClose();
      toast({ text: hidden ? `「${v.name}」を一覧から外しました` : '保存しました', ...(hidden ? { undo: () => store.saveSubject({ ...sub, hidden: false }).catch((err) => toast({ text: err.message })) } : {}) });
    } catch (err) { toast({ text: err.message }); }
  };
  return html`<${Sheet} title=${isNew ? '科目を足す' : sub.name} onClose=${onClose}>
    <form class="form" onSubmit=${save}>
      <label>科目の名前<input value=${v.name} onChange=${up('name')} placeholder="例：日商簿記2級" /></label>
      ${isNew && html`<div class="chips wrap">${[['chapters', '章を進める'], ['daily', '毎日少しずつ']].map(([k, l]) => html`<button type="button" key=${k} class=${'chip' + (v.kind === k ? ' on' : '')} onClick=${() => setV({ ...v, kind: k })}>${l}</button>`)}</div>`}
      <label>呼び名(集中①・長期など)<input value=${v.tag} onChange=${up('tag')} /></label>
      <div class="two"><label>始める日<input type="date" value=${v.start_date} onChange=${up('start_date')} /></label><label>目標日(受検日)<input type="date" value=${v.exam_date} onChange=${up('exam_date')} /></label></div>
      ${v.kind === 'chapters' && html`<label>章(1行に1つ。目次を貼れます)<textarea rows="9" value=${v.chapters} onChange=${up('chapters')}></textarea></label>`}
      <label>教材<textarea rows="2" value=${v.material} onChange=${up('material')}></textarea></label>
      <button class="btn primary">保存する</button>
      ${!isNew && html`<button type="button" class="btn danger" onClick=${() => save(null, true)}>この科目を一覧から外す(記録は残る)</button>`}
    </form>
  <//>`;
}

export function StudyTab() {
  const s = useStudy();
  const t = today();
  const [edit, setEdit] = useState(null);
  const [editTrack, setEditTrack] = useState(null);
  const [move, setMove] = useState(null);
  const [toast, toastView] = useToast();
  const [play, setPlay] = useState(null);
  const moving = move && (s.tracks || []).find((x) => x.id === move.id);
  // 前回、再生中にアプリが閉じられていたら、その場所を記録する
  useEffect(() => { flushPending(toast); }, []);
  return html`<div class="page">
    <header class="top"><h1>勉強</h1>
      <button class=${'iconbtn' + (s.loading ? ' spin' : '')} onClick=${() => store.load()} aria-label="読み込み直す"><${Icon} name="reload" size=${19} /></button></header>
    ${s.error && html`<p class="notice">${s.error}</p>`}
    <${Chooser} s=${s} toast=${toast} onPlay=${setPlay} onMove=${setMove} />
    ${s.subjects.map((sub) => (sub.kind === 'daily'
      ? html`<${DailySubject} key=${sub.id} sub=${sub} s=${s} t=${t} toast=${toast} onEdit=${setEdit} onTrack=${setEditTrack} onMove=${setMove} onPlay=${setPlay} />`
      : html`<${ChapterSubject} key=${sub.id} sub=${sub} s=${s} t=${t} toast=${toast} onEdit=${setEdit} onTrack=${setEditTrack} onMove=${setMove} onPlay=${setPlay} />`))}
    ${!s.subjects.length && html`<p class="empty">${s.loading ? '読み込み中…' : '科目がありません。'}</p>`}
    <div class="two">
      <button class="btn wide" onClick=${() => setEditTrack({})}><${Icon} name="play" size=${16} />続きカードを足す</button>
      <button class="btn wide" onClick=${() => setEdit({})}><${Icon} name="plus" size=${16} />科目を足す</button></div>
    <p class="fine">続きカード：YouTube の再生リスト・本・過去問サイトの「次はここから」。スクショを Muse か Claude に送ると進みます。</p>
    ${editTrack && html`<${EditTrack} key=${editTrack.id || 'new'} tr=${editTrack} subjects=${s.subjects} onClose=${() => setEditTrack(null)} toast=${toast} />`}
    ${play && html`<${Player} key=${play.id} tr=${play} onClose=${() => setPlay(null)} toast=${toast} />`}
    ${moving && html`<${MoveSheet} key=${moving.id} tr=${moving} onClose=${() => setMove(null)} toast=${toast} />`}
    ${edit && html`<${EditSubject} key=${edit.id || 'new'} sub=${edit} onClose=${() => setEdit(null)} toast=${toast} />`}
    ${toastView}
  </div>`;
}
