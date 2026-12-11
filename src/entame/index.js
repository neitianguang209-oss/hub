// エンタメタブ(v8): 探す → 種類(映画/ドラマ…) → 「視聴中・今週見よう・気になる・見た」の切り替え → 急ぎ・今月の5作品・進み具合・シリーズ
// 一覧の行の右側で「見始める・今週・見た」をワンタップで押せる。見た作品は★(0.5刻み)と感想の一覧になる
import React, { useEffect, useMemo, useState } from 'react';
import { html, today, daysBetween, dateShort, monthOf, lsJson, lsSet, useToast, Ring, Bar, weekStart, addDays, Fold } from '../core.js';
import {
  SERVICES, SVC, CATS, MONTHLY_TARGET, catOf, isSub, byImportance, monthPicks, watchedIn, matches, matchScore,
  urgent, isRec, seriesProgress, genresOf,
} from './logic.js';
import * as store from './store.js';
import { WorkRow, WatchCard, ReviewRow, Poster, useSeenFlow, useQuick, untilTag } from './card.js';
import { fmtStar } from './stars.js';
import { Icon } from '../icons.js';
import { Detail, AddWork } from './detail.js';
import { Month } from './month.js';
import { WatchCalendar } from './cal.js';
import { YearReview } from './year.js';

export const entameExport = store.exportData;

const useStore = () => {
  const [s, setS] = useState(store.getState);
  useEffect(() => store.subscribe(setS), []);
  useEffect(() => {
    store.load(false);
    const f = () => { if (document.visibilityState === 'visible') store.load(); };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);
  return s;
};

// 検索: 手元のリスト(別名・読みも)と、リストにない作品(Wikipedia)をいっしょに出す
function Search({ works, row, onAdd }) {
  const [q, setQ] = useState('');
  const [out, setOut] = useState({ q: '', list: [], busy: false, err: '' });
  const k = q.trim();
  const local = k ? works.filter((w) => matches(w, k)).sort((a, b) => matchScore(a, k) - matchScore(b, k)).slice(0, 8) : [];
  useEffect(() => {
    if (k.length < 2) { setOut({ q: '', list: [], busy: false, err: '' }); return undefined; }
    const id = setTimeout(() => {
      setOut((o) => ({ ...o, busy: true }));
      store.searchOutside(k)
        .then((list) => setOut({ q: k, list, busy: false, err: '' }))
        .catch((e) => setOut({ q: k, list: [], busy: false, err: e.message }));
    }, 450);
    return () => clearTimeout(id);
  }, [k]);
  const have = new Set(works.flatMap((w) => [w.title, ...(w.title_aliases || [])]));
  const outside = out.list.filter((c) => !have.has(c.title) && !have.has(c.page)).slice(0, 5);
  return html`<div>
    <label class="searchbox"><${Icon} name="search" size=${18} /><input type="search" value=${q} onChange=${(e) => setQ(e.target.value)} placeholder="作品名で探す・足す(読みや略称でも)" aria-label="作品を探す" enterkeyhint="search" />
      ${q && html`<button class="clear" onClick=${(e) => { e.preventDefault(); setQ(''); }} aria-label="検索を消す">✕</button>`}</label>
    ${k && html`<div class="sugg">
      ${local.length > 0 && html`<h4>リストにある作品</h4>${local.map((w) => row(w))}`}
      ${k.length >= 2 && html`<h4>リストにない作品${out.busy ? '(探しています…)' : ''}</h4>
        ${outside.map((c) => html`<div class="work" key=${c.page}>
          <span class="poster" aria-hidden="true">${c.thumb ? html`<img src=${c.thumb} alt="" loading="lazy" referrerpolicy="no-referrer" />` : c.title.slice(0, 6)}</span>
          <div class="work-main"><span class="grow"><span class="ttl">${c.title}</span><span class="meta">${c.desc}</span></span></div>
          <div class="work-side"><button class="seen main" onClick=${() => { onAdd(c); setQ(''); }}>＋足す</button></div></div>`)}
        ${!out.busy && !outside.length && html`<p class="empty">${out.err || '候補がありません。'}</p>`}`}
      <button class="btn wide soft" onClick=${() => { onAdd({ title: k }); setQ(''); }}>「${k}」をそのまま足す</button>
    </div>`}
  </div>`;
}

function Shelf({ items, onOpen, empty }) {
  if (!items.length) return html`<p class="empty">${empty}</p>`;
  return html`<div class="shelf">${items.map(({ w, sub }) => html`<button class="shelf-item" key=${w.id} onClick=${() => onOpen(w.id)}>
    <${Poster} w=${w} /><span class="ttl">${w.title}</span>${sub && html`<span class="fine">${sub}</span>`}</button>`)}</div>`;
}

const Hint = ({ children }) => html`<p class="hint">${children}</p>`;

// 視聴中: 大きいカード。続きメモ・＋1・見終わった
function WatchingView({ list, weekTodo, t, urgMap, row, card }) {
  return html`<section>
    ${list.length ? html`<div class=${'wcards' + (list.length === 1 ? ' one' : '')}>${list.map((w) => card(w, urgMap.get(w.id)))}</div>`
      : html`<${Hint}>視聴中の作品はありません。「気になる」や「今週見よう」の <b>見始める</b> を押すとここに並びます。<//>`}
    ${weekTodo.length > 0 && html`<h3 class="sub-h">今週見ようから見始める</h3><div class="list">${weekTodo.map((w) => row(w))}</div>`}
  </section>`;
}

// 今週見よう: 今週の作品 → 先週の残り → 入れる候補
function WeekView({ works, list, picks, t, q, row, toast }) {
  const wk = q.wk;
  const done = list.filter((w) => w.status === 'watched').length;
  const order = { watching: 0, unwatched: 1, watched: 2 };
  const sorted = [...list].sort((a, b) => order[a.status] - order[b.status] || byImportance(t)(a, b));
  const left = works.filter((w) => !w.hidden && w.week_of && w.week_of < wk && w.status !== 'watched').sort((a, b) => b.week_of.localeCompare(a.week_of));
  const cands = picks.filter((p) => p.w.week_of !== wk).slice(0, 5);
  const carry = async (w, keep) => {
    try { await store.setWeek(w.id, keep ? wk : ''); toast({ text: keep ? `「${w.title}」を今週にも入れました` : `「${w.title}」を外しました` }); } catch (e) { toast({ text: e.message }); }
  };
  return html`<section>
    <div class="weekhead"><span>${dateShort(wk)}〜${dateShort(addDays(wk, 6))}</span>${list.length > 0 && html`<span class="grow"><${Bar} n=${done} d=${list.length} /></span><b class="num">${done}/${list.length} 見た</b>`}</div>
    ${list.length ? html`<div class="list">${sorted.map((w) => row(w))}</div>`
      : html`<${Hint}>今週見たい作品の <b>今週</b>(しおりの形)を押すと、ここに並びます。<//>`}
    ${left.length > 0 && html`<h3 class="sub-h">先週までの残り<small class="fine">${left.length}</small></h3>
      <div class="list">${left.map((w) => html`<div class="work" key=${w.id}><${Poster} w=${w} />
        <div class="work-main"><span class="grow"><span class="ttl">${w.title}</span><span class="meta">${dateShort(w.week_of)}の週${w.status === 'watching' ? '・視聴中' : ''}</span></span></div>
        <div class="work-side row"><button class="seen main" onClick=${() => carry(w, true)}>今週も</button><button class="link" onClick=${() => carry(w, false)}>外す</button></div></div>`)}</div>`}
    ${cands.length > 0 && html`<h3 class="sub-h">入れる候補(今月見るべき作品)</h3>
      <div class="list">${cands.map((p) => row(p.w, p.reason))}</div>`}
  </section>`;
}

// 気になる(まだ見ていない): 配信・ジャンル・シリーズで絞る
function WantView({ base, hidden, t, pickIds, row, initSeries, onSeries }) {
  const saved = useMemo(() => lsJson('hub:entame:view2', {}), []);
  const [genre, setGenre] = useState('');
  const [svc, setSvc] = useState(saved.svc || '');
  const [limit, setLimit] = useState(30);
  const series = initSeries || '';
  useEffect(() => { lsSet('hub:entame:view2', JSON.stringify({ ...saved, svc })); setLimit(30); }, [svc, genre, series]);
  const gcount = new Map();
  base.forEach((w) => genresOf(w).forEach((g) => gcount.set(g, (gcount.get(g) || 0) + 1)));
  const genres = [...gcount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 16).map(([g]) => g);
  const imp = byImportance(t);
  const list = base.filter((w) => (!genre || genresOf(w).includes(genre)) && (!svc || isSub(w, svc, t)) && (!series || w.series_group === series))
    .sort((a, b) => isRec(b, t, pickIds) - isRec(a, t, pickIds) || imp(a, b));
  // 迷ったらこれ: 絞り込みの中から1つ(おすすめ・大事なものほど出やすい)
  const [lucky, setLucky] = useState(null);
  const roll = () => {
    const pool = list.slice(0, 25).filter((w) => w.id !== lucky);
    if (!pool.length) return;
    const wt = pool.map((w, i) => (isRec(w, t, pickIds) ? 3 : 1) * (25 - i));
    let r = Math.random() * wt.reduce((a, b) => a + b, 0);
    setLucky(pool[wt.findIndex((x) => (r -= x) < 0)]?.id || pool[0].id);
  };
  const luckyW = lucky && list.find((w) => w.id === lucky);
  return html`<section>
    ${list.length > 1 && html`<div class="lucky">${luckyW ? html`<span class="lbl">今日はこれはどう?</span>${row(luckyW)}<button class="link" onClick=${roll}>別のにする</button>`
      : html`<button class="btn wide soft" onClick=${roll}>迷ったらこれ(${svc ? SVC[svc] + 'で見られる作品から' : ''}1つえらぶ)</button>`}</div>`}
    <div class="filters">
      <div class="chips" role="group" aria-label="配信サービス">
        <button class=${'chip' + (!svc ? ' on' : '')} onClick=${() => setSvc('')}>全サービス</button>
        ${SERVICES.map(([k, l]) => html`<button key=${k} class=${'chip' + (svc === k ? ' on' : '')} onClick=${() => setSvc(svc === k ? '' : k)}>${l}で見れる</button>`)}
      </div>
      ${genres.length > 1 && html`<div class="chips" role="group" aria-label="ジャンル">
        <button class=${'chip' + (!genre ? ' on' : '')} onClick=${() => setGenre('')}>全ジャンル</button>
        ${genres.map((g) => html`<button key=${g} class=${'chip' + (genre === g ? ' on' : '')} onClick=${() => setGenre(genre === g ? '' : g)}>${g}</button>`)}
      </div>`}
      ${series && html`<div class="chips"><button class="chip on" onClick=${() => onSeries('')}>シリーズ：${series} ✕</button></div>`}
    </div>
    <p class="fine">${list.length}作品(おすすめ → 大事な順)</p>
    <div class="list">${list.slice(0, limit).map((w) => row(w))}
      ${!list.length && html`<p class="empty">${svc ? SVC[svc] + 'で' : ''}当てはまる作品はありません。</p>`}</div>
    ${list.length > limit && html`<button class="btn wide" onClick=${() => setLimit(limit + 40)}>もっと見る(残り${list.length - limit}件)</button>`}
    ${hidden.length > 0 && html`<details class="hidden-list"><summary>外した作品(${hidden.length})</summary><div class="list">${hidden.map((w) => row(w))}</div></details>`}
  </section>`;
}

// 見た: ★と感想の一覧
const RSORT = [['date', '見た順'], ['rating', '★が高い順'], ['comment', '感想あり']];
function WatchedView({ list, onOpen, onRate }) {
  const [sort, setSort] = useState(() => lsJson('hub:entame:rsort', 'date'));
  const [limit, setLimit] = useState(30);
  useEffect(() => lsSet('hub:entame:rsort', JSON.stringify(sort)), [sort]);
  const rated = list.filter((w) => w.rating);
  const avg = rated.length ? rated.reduce((a, w) => a + Number(w.rating), 0) / rated.length : 0;
  const shown = (sort === 'comment' ? list.filter((w) => w.comment) : list).slice().sort((a, b) => (sort === 'rating' ? (Number(b.rating) || 0) - (Number(a.rating) || 0) : 0)
    || String(b.watched_at || '').localeCompare(String(a.watched_at || '')) || a.title.localeCompare(b.title, 'ja'));
  const noRate = list.filter((w) => !w.rating).length;
  return html`<section>
    <div class="rstats"><div><b class="num">${list.length}</b><span>見た作品</span></div><div><b class="num">${avg ? fmtStar(Math.round(avg * 10) / 10) : '−'}</b><span>★の平均</span></div><div><b class="num">${list.filter((w) => w.comment).length}</b><span>感想</span></div></div>
    ${noRate > 0 && html`<p class="fine">★がまだの作品が${noRate}件あります(右の「書く」から)。</p>`}
    <div class="chips" role="group" aria-label="並び">${RSORT.map(([k, l]) => html`<button key=${k} class=${'chip' + (sort === k ? ' on' : '')} onClick=${() => setSort(k)}>${l}</button>`)}</div>
    <div class="list">${shown.slice(0, limit).map((w) => html`<${ReviewRow} key=${w.id} w=${w} onOpen=${onOpen} onRate=${onRate} />`)}
      ${!shown.length && html`<p class="empty">${sort === 'comment' ? '感想を書いた作品はまだありません。' : 'まだありません。見終わったら「見た」を押すと、ここに★と感想が並びます。'}</p>`}</div>
    ${shown.length > limit && html`<button class="btn wide" onClick=${() => setLimit(limit + 40)}>もっと見る(残り${shown.length - limit}件)</button>`}
  </section>`;
}

const VIEWS = [['watching', '視聴中'], ['week', '今週見よう'], ['want', '気になる'], ['watched', '見た']];

export function EntameTab({ page }) {
  const s = useStore();
  const t = today();
  const [openId, setOpenId] = useState(null);
  const [adding, setAdding] = useState(null);
  const [series, setSeries] = useState('');
  const [cat, setCat0] = useState(() => { const c = lsJson('hub:entame:cat2', ''); return CATS[c] ? c : ''; });
  const setCat = (c) => { setCat0(c); lsSet('hub:entame:cat2', JSON.stringify(c)); };
  const [toast, toastView] = useToast();
  const works = s.works;
  const visible = works.filter((w) => !w.hidden);
  const picks = monthPicks(works, t);
  const pickIds = new Set(picks.map((p) => p.w.id));
  const urg = urgent(works, s.plans, t);
  const urgMap = new Map(urg.map((u) => [u.w.id, u]));
  const q = useQuick(t, toast);
  const wk = q.wk;
  const [seen, rateView, openRate] = useSeenFlow(works, t, toast);
  const open = openId && works.find((w) => w.id === openId);
  const sAll = visible.filter((w) => w.priority === 'S');
  const month = watchedIn(s.log, monthOf(t));
  const sp = seriesProgress(works);
  const plans = (s.plans || []).filter((p) => p.until && p.until >= t);
  // 種類で絞った中で、状態ごとに分ける
  const inCat = visible.filter((w) => !cat || catOf(w) === cat);
  const by = {
    watching: inCat.filter((w) => w.status === 'watching').sort(byImportance(t)),
    week: inCat.filter((w) => w.week_of === wk),
    want: inCat.filter((w) => w.status === 'unwatched'),
    watched: inCat.filter((w) => w.status === 'watched'),
  };
  const [view, setView0] = useState(() => {
    const v = lsJson('hub:entame:tab', '');
    if (VIEWS.some(([k]) => k === v)) return v;
    return 'watching';
  });
  const setView = (v) => { setView0(v); lsSet('hub:entame:tab', JSON.stringify(v)); };
  const common = { t, onOpen: setOpenId, onSeen: seen };
  const row = (w, sub) => html`<${WorkRow} key=${w.id} w=${w} q=${q} sub=${sub} urg=${urgMap.get(w.id)} rec=${isRec(w, t, pickIds)} onRate=${openRate} ...${common} />`;
  const card = (w, u) => html`<${WatchCard} key=${w.id} w=${w} urg=${u} q=${q} toast=${toast} ...${common} />`;
  const weekNow = visible.filter((w) => w.week_of === wk).length;
  const top = html`<header class="top">${page ? html`<a class="back" href="#/entame">‹ 戻る</a>` : ''}
    <h1>${page === 'month' ? '今月の更新' : page === 'cal' ? '見た記録' : 'エンタメ'}</h1>
    ${!page && html`<button class="iconbtn" onClick=${() => setAdding({ title: '' })} aria-label="作品を足す"><${Icon} name="plus" size=${21} /></button>
      <a class="iconbtn" href="#/entame/cal" aria-label="見た記録のカレンダー"><${Icon} name="cal" size=${20} /></a>`}
    <button class=${'iconbtn' + (s.loading ? ' spin' : '')} onClick=${() => store.load()} aria-label="読み込み直す"><${Icon} name="reload" size=${19} /></button></header>`;
  return html`<div class="page">
    ${top}
    ${s.error && html`<p class="notice">${s.error}${s.syncedAt ? `(${dateShort(s.syncedAt.slice(0, 10))}の控えを表示中)` : ''}${s.error === '合言葉がちがいます' ? html` <a class="link" href="#/settings">設定で入れ直す</a>` : ''}</p>`}
    ${!works.length ? html`<p class="empty">${s.loading ? '読み込み中…' : 'まだ表示できるデータがありません。'}</p>`
      : page === 'month' ? html`<${Month} works=${visible} log=${s.log} history=${s.history} picks=${picks} ...${common} />`
      : page === 'cal' ? html`<${WatchCalendar} works=${works} log=${s.log} ...${common} />`
      : html`
      <${Search} works=${works} row=${(w) => row(w)} onAdd=${(c) => setAdding(c)} />
      <div class="entame-nav">
        <div class="subtabs" role="tablist" aria-label="見たかどうかで分ける">${VIEWS.map(([k, l]) => html`<button key=${k} role="tab" aria-selected=${view === k} class=${view === k ? 'on' : ''} onClick=${() => setView(k)}>${l}<span class="n num">${by[k].length}</span></button>`)}</div>
        <div class="seg" role="group" aria-label="種類">${[['', 'すべて'], ...Object.entries(CATS)].map(([k, l]) => html`<button key=${k} class=${cat === k ? 'on' : ''} aria-pressed=${cat === k} onClick=${() => setCat(k)}>${l}</button>`)}</div>
      </div>

      ${view === 'watching' && html`<${WatchingView} list=${by.watching} weekTodo=${by.week.filter((w) => w.status === 'unwatched')} t=${t} urgMap=${urgMap} row=${row} card=${card} />`}
      ${view === 'week' && html`<${WeekView} works=${inCat} list=${by.week} picks=${picks.filter((p) => !cat || catOf(p.w) === cat)} t=${t} q=${q} row=${row} toast=${toast} />`}
      ${view === 'want' && html`<${WantView} base=${by.want} hidden=${works.filter((w) => w.hidden)} t=${t} pickIds=${pickIds} row=${row} initSeries=${series} onSeries=${setSeries} />`}
      ${view === 'watched' && html`<${WatchedView} list=${by.watched} onOpen=${setOpenId} onRate=${openRate} />`}

      ${(urg.length > 0 || plans.length > 0) && html`<${Fold} id="entame-urgent" open=${false} tc="var(--d-today)" title="急ぎ：配信が終わる順" count=${urg.length}>
        ${plans.map((p) => html`<p class="fine" key=${p.service}>${SVC[p.service]}の${p.note || '契約'}は${dateShort(p.until)}まで(あと${daysBetween(t, p.until)}日)</p>`)}
        ${urg.slice(0, 6).map((u) => html`<button class="mini" key=${u.w.id} onClick=${() => setOpenId(u.w.id)}>
          <${Poster} w=${u.w} /><span class="grow"><span class="ttl">${u.w.title}</span><span class="fine">${SVC[u.service]}・${u.why}</span></span>${untilTag(u, t)}</button>`)}
        ${urg.length > 6 && html`<p class="fine">ほか${urg.length - 6}作品(一覧の札で分かります)</p>`}
        ${!urg.length && html`<p class="muted">期限つきで見られる作品はありません。</p>`}
      <//>`}

      <${Fold} id="entame-month" open=${false} title="今月見るべき5作品" right=${html`<a class="more-link" href="#/entame/month">今月の更新 ›</a>`}>
        <${Shelf} items=${picks.map((p) => ({ w: p.w, sub: p.reason }))} onOpen=${setOpenId} empty="今月の候補はありません。" /><//>

      <${Fold} id="entame-progress" open=${false} title="進み具合">
        <div class="rings">
          <${Ring} n=${month} d=${MONTHLY_TARGET} label="今月見た本数" />
          <${Ring} n=${visible.filter((w) => w.week_of === wk && w.status === 'watched').length} d=${weekNow} label="今週見よう" />
          <${Ring} n=${sAll.filter((w) => w.status === 'watched').length} d=${sAll.length} label="Sランク" />
        </div><//>

      <${Fold} id="entame-year" open=${false} title="今年のまとめ">
        <${YearReview} works=${works} log=${s.log} t=${t} onOpen=${setOpenId} /><//>

      ${sp.length > 0 && html`<${Fold} id="entame-series" open=${false} title="シリーズ" count=${sp.length}>
        ${sp.slice(0, 8).map((x) => html`<button class="series" key=${x.name} onClick=${() => { setSeries(x.name); setCat(''); setView('want'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
          <span class="ttl">${x.name}</span><b class="num">${x.n}/${x.d}</b><${Bar} n=${x.n} d=${x.d} /></button>`)}<//>`}`}
    ${open && html`<${Detail} key=${openId} w=${open} log=${s.log} t=${t} onClose=${() => setOpenId(null)} toast=${toast} onSeen=${seen} onRate=${openRate} />`}
    ${adding && html`<${AddWork} seed=${adding} onClose=${(w) => { setAdding(null); if (w) setOpenId(w.id); }} toast=${toast} />`}
    ${rateView}
    ${toastView}
  </div>`;
}
