// エンタメタブ(v6): 作品一覧(探す＋種類) → 視聴中(大きいカード) → 急ぎ → 今週見よう → 今月の5作品 → 進み具合・シリーズ
// 一覧より下はタップで開け閉めできる
import React, { useEffect, useMemo, useState } from 'react';
import { html, today, daysBetween, dateShort, monthOf, lsJson, lsSet, useToast, Ring, Bar, weekStart, Fold } from '../core.js';
import {
  SERVICES, SVC, CATS, MONTHLY_TARGET, catOf, isSub, byImportance, monthPicks, watchedIn, matches, matchScore,
  urgent, isRec, seriesProgress, genresOf,
} from './logic.js';
import * as store from './store.js';
import { WorkRow, Poster, useSeenFlow, untilTag, SvcTags } from './card.js';
import { Icon } from '../icons.js';
import { Detail, AddWork } from './detail.js';
import { Month } from './month.js';
import { WatchCalendar } from './cal.js';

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
function Search({ works, t, onOpen, onSeen, onAdd }) {
  const [q, setQ] = useState('');
  const [out, setOut] = useState({ q: '', list: [], busy: false, err: '' });
  const k = q.trim();
  const local = k ? works.filter((w) => matches(w, k)).sort((a, b) => matchScore(a, k) - matchScore(b, k) || byImportance(t)(a, b)).slice(0, 8) : [];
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
    <label class="searchbox"><${Icon} name="search" size=${18} /><input type="search" value=${q} onChange=${(e) => setQ(e.target.value)} placeholder="作品名で探す・足す(読みや略称でも)" aria-label="作品を探す" enterkeyhint="search" /></label>
    ${k && html`<div class="sugg">
      ${local.length > 0 && html`<h4>リストにある作品</h4>${local.map((w) => html`<${WorkRow} key=${w.id} w=${w} t=${t} onOpen=${onOpen} onSeen=${onSeen} />`)}`}
      ${k.length >= 2 && html`<h4>リストにない作品${out.busy ? '(探しています…)' : ''}</h4>
        ${outside.map((c) => html`<div class="work" key=${c.page}>
          <span class="poster" aria-hidden="true">${c.thumb ? html`<img src=${c.thumb} alt="" loading="lazy" referrerpolicy="no-referrer" />` : c.title.slice(0, 6)}</span>
          <div class="work-main"><span class="ttl">${c.title}</span><span class="meta">${c.desc}</span></div>
          <div class="work-side"><button class="seen" onClick=${() => { onAdd(c); setQ(''); }}>＋足す</button></div></div>`)}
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

// 視聴中: 横に広い大きめのカード。いちばん上に置く
function Watching({ works, t, urgMap, onOpen, onSeen }) {
  if (!works.length) return null;
  return html`<section class="watching">
    <h2 class="sec-title"><span class="dot"></span>視聴中<small class="fine">${works.length}作品</small></h2>
    <div class=${'wcards' + (works.length === 1 ? ' one' : '')}>${works.map((w) => {
      const u = urgMap.get(w.id);
      return html`<div class="wcard" key=${w.id}>
        <button class="wcard-main" onClick=${() => onOpen(w.id)}><${Poster} w=${w} cls="big" />
          <span class="grow"><span class="ttl">${w.title}</span>
            <span class="meta">${CATS[catOf(w)]}${w.watch_target > 1 ? `・${w.watched_count}/${w.watch_target}` : ''}</span>
            <span class="tags">${u && untilTag(u, t)}<${SvcTags} w=${w} t=${t} /></span>
            ${w.watch_target > 1 && html`<${Bar} n=${w.watched_count} d=${w.watch_target} />`}</span></button>
        <button class="seen" onClick=${() => onSeen(w)}>${w.watch_target > 1 ? '＋1 見た' : '見た'}</button>
      </div>`;
    })}</div></section>`;
}

const SORT_NOTE = '視聴中 → おすすめ → そのほか';
function List({ works, t, pickIds, urgMap, onOpen, onSeen, initSeries, cat }) {
  const saved = useMemo(() => lsJson('hub:entame:view2', {}), []);
  const [genre, setGenre] = useState('');
  const [svc, setSvc] = useState(saved.svc || '');
  const [hideSeen, setHideSeen] = useState(saved.hideSeen ?? true);
  const [series, setSeries] = useState(initSeries || '');
  const [limit, setLimit] = useState(30);
  useEffect(() => setSeries(initSeries || ''), [initSeries]);
  useEffect(() => { lsSet('hub:entame:view2', JSON.stringify({ svc, hideSeen })); setLimit(30); }, [cat, svc, hideSeen, genre, series]);
  useEffect(() => setGenre(''), [cat]);
  const base = works.filter((w) => !w.hidden && (!cat || catOf(w) === cat));
  const gcount = new Map();
  base.forEach((w) => genresOf(w).forEach((g) => gcount.set(g, (gcount.get(g) || 0) + 1)));
  const genres = [...gcount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 16).map(([g]) => g);
  const imp = byImportance(t);
  const rank = (w) => (w.status === 'watched' ? 3 : w.status === 'watching' ? 0 : isRec(w, t, pickIds) ? 1 : 2);
  const list = base.filter((w) => (!genre || genresOf(w).includes(genre)) && (!svc || isSub(w, svc, t)) && (!series || w.series_group === series) && (!hideSeen || w.status !== 'watched'))
    .sort((a, b) => rank(a) - rank(b) || imp(a, b));
  const hidden = works.filter((w) => w.hidden);
  return html`<section>
    <div class="filters">
      <div class="chips" role="group" aria-label="配信サービス">
        <button class=${'chip' + (!svc ? ' on' : '')} onClick=${() => setSvc('')}>全サービス</button>
        ${SERVICES.map(([k, l]) => html`<button key=${k} class=${'chip' + (svc === k ? ' on' : '')} onClick=${() => setSvc(svc === k ? '' : k)}>${l}で見れる</button>`)}
      </div>
      ${genres.length > 1 && html`<div class="chips" role="group" aria-label="ジャンル">
        <button class=${'chip' + (!genre ? ' on' : '')} onClick=${() => setGenre('')}>全ジャンル</button>
        ${genres.map((g) => html`<button key=${g} class=${'chip' + (genre === g ? ' on' : '')} onClick=${() => setGenre(genre === g ? '' : g)}>${g}</button>`)}
      </div>`}
      <div class="chips">
        <button class=${'chip' + (hideSeen ? ' on' : '')} aria-pressed=${hideSeen} onClick=${() => setHideSeen(!hideSeen)}>見たものを隠す</button>
        ${series && html`<button class="chip on" onClick=${() => setSeries('')}>シリーズ：${series} ✕</button>`}
      </div>
    </div>
    <p class="fine">${list.length}作品（並び：${SORT_NOTE}）</p>
    <div class="list">${list.slice(0, limit).map((w) => html`<${WorkRow} key=${w.id} w=${w} t=${t} onOpen=${onOpen} onSeen=${onSeen} urg=${urgMap.get(w.id)} rec=${isRec(w, t, pickIds)} />`)}
      ${!list.length && html`<p class="empty">${svc ? SVC[svc] + 'で' : ''}当てはまる作品はありません。</p>`}</div>
    ${list.length > limit && html`<button class="btn wide" onClick=${() => setLimit(limit + 40)}>もっと見る（残り${list.length - limit}件）</button>`}
    ${hidden.length > 0 && html`<details class="hidden-list"><summary>外した作品（${hidden.length}）</summary><div class="list">${hidden.map((w) => html`<${WorkRow} key=${w.id} w=${w} t=${t} onOpen=${onOpen} onSeen=${onSeen} />`)}</div></details>`}
  </section>`;
}

export function EntameTab({ page }) {
  const s = useStore();
  const t = today();
  const [openId, setOpenId] = useState(null);
  const [adding, setAdding] = useState(null);
  const [series, setSeries] = useState('');
  // 作品一覧の種類。null は閉じている(押すと開く・もう一度押すと閉じる)
  const [cat, setCat0] = useState(() => lsJson('hub:entame:cat', null));
  const setCat = (c) => { setCat0(c); lsSet('hub:entame:cat', JSON.stringify(c)); };
  const [toast, toastView] = useToast();
  const works = s.works;
  const visible = works.filter((w) => !w.hidden);
  const picks = monthPicks(works, t);
  const pickIds = new Set(picks.map((p) => p.w.id));
  const urg = urgent(works, s.plans, t);
  const urgMap = new Map(urg.map((u) => [u.w.id, u]));
  const wk = weekStart(t);
  const week = visible.filter((w) => w.week_of === wk);
  const [seen, rateView] = useSeenFlow(works, t, toast);
  const open = openId && works.find((w) => w.id === openId);
  const sAll = visible.filter((w) => w.priority === 'S');
  const month = watchedIn(s.log, monthOf(t));
  const sp = seriesProgress(works);
  const plans = (s.plans || []).filter((p) => p.until && p.until >= t);
  const watching = visible.filter((w) => w.status === 'watching').sort(byImportance(t));
  const common = { t, onOpen: setOpenId, onSeen: seen };
  const top = html`<header class="top">${page ? html`<a class="back" href="#/entame">‹ 戻る</a>` : ''}
    <h1>${page === 'month' ? '今月の更新' : page === 'cal' ? '見た記録' : 'エンタメ'}</h1>
    ${!page && html`<a class="iconbtn" href="#/entame/cal" aria-label="見た記録のカレンダー"><${Icon} name="cal" size=${20} /></a>`}
    <button class=${'iconbtn' + (s.loading ? ' spin' : '')} onClick=${() => store.load()} aria-label="読み込み直す"><${Icon} name="reload" size=${19} /></button></header>`;
  return html`<div class="page">
    ${top}
    ${s.error && html`<p class="notice">${s.error}${s.syncedAt ? `（${dateShort(s.syncedAt.slice(0, 10))}の控えを表示中）` : ''}${s.error === '合言葉がちがいます' ? html` <a class="link" href="#/settings">設定で入れ直す</a>` : ''}</p>`}
    ${!works.length ? html`<p class="empty">${s.loading ? '読み込み中…' : 'まだ表示できるデータがありません。'}</p>`
      : page === 'month' ? html`<${Month} works=${visible} log=${s.log} history=${s.history} picks=${picks} ...${common} />`
      : page === 'cal' ? html`<${WatchCalendar} works=${works} log=${s.log} ...${common} />`
      : html`
      <section id="works">
        <h2 class="sec-title"><span class="dot"></span>作品一覧<small class="fine">${visible.length}作品</small><button class="more-link" onClick=${() => setAdding({ title: '' })}>＋作品を足す</button></h2>
        <${Search} works=${works} ...${common} onAdd=${(c) => setAdding(c)} />
        <div class="seg" role="group" aria-label="種類で一覧を開く">${[['', 'すべて'], ...Object.entries(CATS)].map(([k, l]) => html`<button key=${k} class=${cat === k ? 'on' : ''} aria-pressed=${cat === k} onClick=${() => setCat(cat === k ? null : k)}>${l}<small class="num"> ${k ? visible.filter((w) => catOf(w) === k).length : ''}</small></button>`)}</div>
        ${cat == null ? html`<p class="fine">種類を押すと一覧が開きます(もう一度押すと閉じます)。</p>`
          : html`<${List} works=${works} cat=${cat} pickIds=${pickIds} urgMap=${urgMap} initSeries=${series} ...${common} />
            <button class="btn wide soft" onClick=${() => setCat(null)}>一覧を閉じる</button>`}
      </section>

      <${Watching} works=${watching} urgMap=${urgMap} ...${common} />

      ${(urg.length > 0 || plans.length > 0) && html`<${Fold} id="entame-urgent" tc="var(--d-today)" title="急ぎ：配信が終わる順" count=${urg.length}>
        ${plans.map((p) => html`<p class="fine" key=${p.service}>${SVC[p.service]}の${p.note || '契約'}は${dateShort(p.until)}まで（あと${daysBetween(t, p.until)}日）</p>`)}
        ${urg.slice(0, 6).map((u) => html`<button class="mini" key=${u.w.id} onClick=${() => setOpenId(u.w.id)}>
          <${Poster} w=${u.w} /><span class="grow"><span class="ttl">${u.w.title}</span><span class="fine">${SVC[u.service]}・${u.why}</span></span>${untilTag(u, t)}</button>`)}
        ${urg.length > 6 && html`<p class="fine">ほか${urg.length - 6}作品（一覧の札で分かります）</p>`}
        ${!urg.length && html`<p class="muted">期限つきで見られる作品はありません。</p>`}
      <//>`}

      <${Fold} id="entame-week" title="今週見よう" count=${week.length}>
        <${Shelf} items=${week.map((w) => ({ w, sub: w.status === 'watching' ? '視聴中' : '' }))} onOpen=${setOpenId} empty="作品を開いて「今週見よう」を押すと、ここに並びます。" /><//>

      <${Fold} id="entame-month" open=${false} title="今月見るべき5作品" right=${html`<a class="more-link" href="#/entame/month">今月の更新 ›</a>`}>
        <${Shelf} items=${picks.map((p) => ({ w: p.w, sub: p.reason }))} onOpen=${setOpenId} empty="今月の候補はありません。" /><//>

      <${Fold} id="entame-progress" open=${false} title="進み具合">
        <div class="rings">
          <${Ring} n=${month} d=${MONTHLY_TARGET} label="今月見た本数" />
          <${Ring} n=${sAll.filter((w) => w.status === 'watched').length} d=${sAll.length} label="Sランク" />
          <${Ring} n=${visible.filter((w) => w.status === 'watched').length} d=${visible.length} label="ぜんぶ" />
        </div><//>

      ${sp.length > 0 && html`<${Fold} id="entame-series" open=${false} title="シリーズ" count=${sp.length}>
        ${sp.slice(0, 8).map((x) => html`<button class="series" key=${x.name} onClick=${() => { setSeries(x.name); if (cat == null) setCat(''); setTimeout(() => document.getElementById('works')?.scrollIntoView({ behavior: 'smooth' }), 50); }}>
          <span class="ttl">${x.name}</span><b class="num">${x.n}/${x.d}</b><${Bar} n=${x.n} d=${x.d} /></button>`)}<//>`}`}
    ${open && html`<${Detail} key=${openId} w=${open} log=${s.log} t=${t} onClose=${() => setOpenId(null)} toast=${toast} onSeen=${seen} />`}
    ${adding && html`<${AddWork} seed=${adding} onClose=${(w) => { setAdding(null); if (w) setOpenId(w.id); }} toast=${toast} />`}
    ${rateView}
    ${toastView}
  </div>`;
}
