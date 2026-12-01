// エンタメタブ
import React, { useEffect, useMemo, useState } from 'react';
import { html, today, daysBetween, dateJa, dateShort, monthOf, lsJson, lsSet } from '../core.js';
import {
  SERVICES, SVC, CATS, REGIONS, STATUS, UNEXT_LIMIT, MONTHLY_TARGET,
  av, isSub, anySub, unextOnly, byImportance, monthPicks, unextPicks, alerts, watchedIn, matches,
} from './logic.js';
import * as store from './store.js';
import { Card, Pri } from './card.js';
import { Icon } from '../icons.js';
import { Detail, QuickAdd } from './detail.js';
import { Month } from './month.js';

export const entameExport = store.exportData;

const LISTS = [
  ['streaming', '配信中のおすすめ'],
  ['trending', '今話題'],
  ['mustknow', '配信なしでも知っておく'],
  ['all', 'すべて'],
];
const inList = (w, id, t) => (id === 'streaming' ? anySub(w, t) : id === 'trending' ? w.is_trending : id === 'mustknow' ? w.must_know && !anySub(w, t) : true);
const NOFILTER = { category: '', region: '', service: '', priority: '', status: '', series: '' };

const useStore = () => {
  const [s, setS] = useState(store.getState);
  useEffect(() => store.subscribe(setS), []);
  useEffect(() => {
    store.load();
    const f = () => { if (document.visibilityState === 'visible') store.load(); };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);
  return s;
};

function Banner({ works, t, onOpen }) {
  if (t > UNEXT_LIMIT) return null;
  const left = daysBetween(t, UNEXT_LIMIT);
  const picks = unextPicks(works, t);
  return html`<section class="banner">
    <p class="banner-t">U-NEXT無料期間 <b>${left === 0 ? '今日まで' : `あと${left}日`}</b><span class="until">（12/25（金）まで）</span></p>
    <h3>U-NEXTで見るべき作品</h3>
    ${picks.length ? picks.map((w) => html`<button class="row" key=${w.id} onClick=${() => onOpen(w.id)}>
      <${Pri} p=${w.priority} />
      <span class="grow"><span class="ttl">${w.title}</span><span class="fine">${w.min_watch_note}</span></span>
      ${unextOnly(w, t) && html`<span class="tag why">${SERVICES.some(([s]) => s !== 'unext' && av(w, s).state === 'unknown') ? '他は未確認あり' : 'U-NEXTだけ'}</span>`}</button>`)
      : html`<p class="muted">U-NEXTで見放題と確認できた未視聴の作品はまだありません。</p>`}
  </section>`;
}

function Progress({ works, log, t }) {
  const v = works.filter((w) => !w.hidden);
  const s = v.filter((w) => w.priority === 'S');
  const done = (a) => a.filter((w) => w.status === 'watched').length;
  const month = watchedIn(log, monthOf(t));
  // 週1本のペースなら、今日までに何本か
  const sofar = Math.min(MONTHLY_TARGET, Math.ceil(+t.slice(8, 10) / 7));
  const row = (label, n, d) => html`<div class="prog"><span>${label}</span><b class="num">${n}<small> / ${d}</small></b><span class="bar"><i style=${{ width: (d ? Math.min(100, (n / d) * 100) : 0) + '%' }}></i></span></div>`;
  return html`<section class="card"><h3>進み具合</h3>
    ${row('視聴済み', done(v), v.length)}
    ${row('Sランク', done(s), s.length)}
    ${row('今月', month, MONTHLY_TARGET)}
    <p class="muted">今月 ${month}本／目安 ${MONTHLY_TARGET}本（週1本。今日までの目安は${sofar}本・${month >= sofar ? '順調です' : `あと${sofar - month}本で追いつきます`}）</p>
  </section>`;
}

// 今週の話題(Museの週報で入る)と、自分が見ている・気になる作品
function Mine({ works, t, onOpen, onAdd, toast }) {
  const [busy, setBusy] = useState(null);
  const week = works.filter((w) => !w.hidden && w.is_trending && daysBetween(w.trending_last_on || w.trending_since || '2000-01-01', t) <= 7);
  const mine = works.filter((w) => !w.hidden && w.status !== 'watched' && (w.status === 'watching' || w.own))
    .sort((a, b) => (b.status === 'watching') - (a.status === 'watching') || String(b.updated_at).localeCompare(String(a.updated_at)));
  const plus = async (w) => {
    setBusy(w.id);
    try {
      await store.watch(w.id, 1);
      toast({ text: `「${w.title}」を記録しました`, undo: () => store.watch(w.id, -1).catch((e) => toast({ text: e.message })) });
    } catch (e) { toast({ text: `保存できませんでした：${e.message}` }); }
    setBusy(null);
  };
  const row = (w, sub, act) => html`<div class="row" key=${w.id}><${Pri} p=${w.priority} />
    <button class="grow left" onClick=${() => onOpen(w.id)}><span class="ttl">${w.title}</span><span class="fine">${sub}</span></button>${act}</div>`;
  return html`
    <section class="card"><h3>今週の話題</h3>
      ${week.length ? week.map((w) => row(w, w.trending_note || CATS[w.category])) : html`<p class="muted">今週の分はまだありません。月曜のMuseの週報で入ります。</p>`}</section>
    <section class="card"><h3>見ている・気になる</h3>
      ${mine.map((w) => row(w, `${CATS[w.category]}　${w.status === 'watching' ? '見ている' : '気になる'}　${w.watched_count} / ${w.watch_target}`,
        html`<button class="btn small" disabled=${busy === w.id} onClick=${() => plus(w)}>＋1</button>`))}
      <button class="btn wide" onClick=${onAdd}><${Icon} name="plus" size=${16} />見ている作品を足す</button></section>`;
}

function Chips({ label, value, options, onChange, all = 'すべて' }) {
  return html`<div class="chips" role="group" aria-label=${label}>
    <button class=${'chip' + (!value ? ' on' : '')} onClick=${() => onChange('')}>${all}</button>
    ${options.map(([k, l]) => html`<button key=${k} class=${'chip' + (value === k ? ' on' : '')} onClick=${() => onChange(value === k ? '' : k)}>${l}</button>`)}
  </div>`;
}

function List({ works, t, onOpen, onAdd, toast }) {
  const saved = useMemo(() => lsJson('hub:entame:view', {}), []);
  const [tab, setTab] = useState(saved.tab || 'streaming');
  const [flt, setFlt] = useState({ ...NOFILTER, ...saved.flt });
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(30);
  const [more, setMore] = useState(false);
  useEffect(() => { lsSet('hub:entame:view', JSON.stringify({ tab, flt })); setLimit(30); }, [tab, flt, q]);
  const up = (k) => (v) => setFlt({ ...flt, [k]: v });
  const filtered = works.filter((w) => !w.hidden
    && (!flt.category || w.category === flt.category)
    && (!flt.region || w.region === flt.region)
    && (!flt.service || isSub(w, flt.service, t))
    && (!flt.priority || w.priority === flt.priority)
    && (!flt.status || w.status === flt.status)
    && (!flt.series || w.series_group === flt.series)
    && matches(w, q));
  const imp = byImportance(t);
  const list = filtered.filter((w) => inList(w, tab, t)).sort((a, b) => (a.status === 'watched') - (b.status === 'watched')
    || (tab === 'trending' ? String(b.trending_since || '').localeCompare(String(a.trending_since || '')) : 0) || imp(a, b));
  const series = [...new Set(works.map((w) => w.series_group).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ja'));
  const filtering = Object.values(flt).some(Boolean) || q;
  const hidden = works.filter((w) => w.hidden);
  // 種類はいつも出し、ほかの切り替えは「絞り込み」の中。使っている数を出す
  const used = ['region', 'service', 'priority', 'status', 'series'].filter((k) => flt[k]).length;
  return html`<section class="listsec">
    <div class="ltabs" role="tablist">${LISTS.map(([id, l]) => html`<button key=${id} role="tab" aria-selected=${tab === id} class=${tab === id ? 'on' : ''} onClick=${() => setTab(id)}>
      ${l}<small class="num">${filtered.filter((w) => inList(w, id, t)).length}</small></button>`)}</div>
    <div class="filters">
      <div class="seg" role="group" aria-label="種類">${[['', 'すべて'], ...Object.entries(CATS)].map(([k, l]) => html`<button key=${k} class=${flt.category === k ? 'on' : ''} aria-pressed=${flt.category === k} onClick=${() => up('category')(k)}>${l}</button>`)}</div>
      <div class="search"><input type="search" placeholder="作品名・略称で探す" value=${q} onChange=${(e) => setQ(e.target.value)} />
        <button class=${'btn' + (used ? ' on' : '')} aria-expanded=${more} onClick=${() => setMore(!more)}><${Icon} name="filter" size=${16} />絞り込み${used ? ` ${used}` : ''}</button></div>
      ${more && html`<div class="more">
      <${Chips} label="日本・海外" value=${flt.region} options=${Object.entries(REGIONS)} onChange=${up('region')} />
      <${Chips} label="配信サービス(見放題)" all="全サービス" value=${flt.service} options=${SERVICES} onChange=${up('service')} />
      <${Chips} label="優先度" value=${flt.priority} options=${['S', 'A', 'B'].map((p) => [p, `${p}ランク`])} onChange=${up('priority')} />
      <${Chips} label="視聴状況" value=${flt.status} options=${Object.entries(STATUS)} onChange=${up('status')} />
      <select aria-label="シリーズ" value=${flt.series} onChange=${(e) => up('series')(e.target.value)}><option value="">すべてのシリーズ</option>${series.map((s) => html`<option key=${s}>${s}</option>`)}</select>
      </div>`}
      ${filtering && html`<button class="link" onClick=${() => { setFlt(NOFILTER); setQ(''); }}>絞り込みをすべて外す</button>`}
    </div>
    ${list.slice(0, limit).map((w) => html`<${Card} key=${w.id} w=${w} t=${t} onOpen=${onOpen} toast=${toast} />`)}
    ${list.length === 0 && html`<p class="empty">${tab === 'trending' && !filtering ? '今話題の作品はまだありません。Museの週報で入ります。' : `${flt.service ? SVC[flt.service] + 'で' : ''}当てはまる作品はありません。`}</p>`}
    ${list.length > limit && html`<button class="btn wide" onClick=${() => setLimit(limit + 40)}>もっと見る（残り${list.length - limit}件）</button>`}
    <button class="btn wide" onClick=${onAdd}><${Icon} name="plus" size=${16} />作品を足す</button>
    ${hidden.length > 0 && html`<details class="hidden-list"><summary>外した作品（${hidden.length}）</summary>${hidden.map((w) => html`<button class="row" key=${w.id} onClick=${() => onOpen(w.id)}><span class="grow">${w.title}</span><span class="chev">›</span></button>`)}</details>`}
  </section>`;
}

export function EntameTab({ page }) {
  const s = useStore();
  const t = today();
  const [openId, setOpenId] = useState(null);
  const [toastMsg, setToast] = useState(null);
  useEffect(() => {
    if (!toastMsg) return undefined;
    const id = setTimeout(() => setToast(null), toastMsg.undo ? 8000 : 4500);
    return () => clearTimeout(id);
  }, [toastMsg]);
  const works = s.works;
  const visible = works.filter((w) => !w.hidden);
  const picks = monthPicks(works, t);
  const al = alerts(works, t);
  const open = openId && openId !== 'new' ? works.find((w) => w.id === openId) : null;
  const props = { t, onOpen: setOpenId, toast: setToast };
  return html`<div class="page">
    <header class="top">${page === 'month' ? html`<a class="back" href="#/entame">‹ 戻る</a>` : html`<span class="bar-l"></span>`}
      <h1>${page === 'month' ? '今月の更新' : 'エンタメ'}</h1>
      <button class=${'reload' + (s.loading ? ' spin' : '')} onClick=${() => store.load()} aria-label="読み込み直す"><${Icon} name="reload" size=${19} /></button></header>
    ${s.error && html`<p class="notice">${s.error}${s.syncedAt ? `（${dateShort(s.syncedAt.slice(0, 10))}の控えを表示中）` : ''}${s.error === '合言葉がちがいます' ? html` <a class="link" href="#/settings">設定で入れ直す</a>` : ''}</p>`}
    ${!works.length ? html`<p class="empty">${s.loading ? '読み込み中…' : 'まだ表示できるデータがありません。'}</p>`
      : page === 'month' ? html`<${Month} works=${visible} log=${s.log} history=${s.history} picks=${picks} ...${props} />`
      : html`
      <${Banner} works=${works} t=${t} onOpen=${setOpenId} />
      <${Mine} works=${works} onAdd=${() => setOpenId('new')} ...${props} />
      <h2 class="grp">今月見るべき5作品</h2>
      ${picks.map((p) => html`<${Card} key=${p.w.id} w=${p.w} reason=${p.reason} ...${props} />`)}
      ${!picks.length && html`<p class="empty">今月の候補はありません。</p>`}
      <a class="btn wide" href="#/entame/month">今月の更新を見る ›</a>
      ${al.length > 0 && html`<section class="card alert"><h3>配信終了アラート（30日以内）</h3>
        ${al.map((a) => html`<button class="row" key=${a.w.id + a.service} onClick=${() => setOpenId(a.w.id)}>
          <span class="grow"><span class="ending">${dateJa(a.ends_on)}まで　${SVC[a.service]}で見放題終了予定</span><span class="ttl">${a.w.title}</span></span><span class="chev">›</span></button>`)}</section>`}
      <${Progress} works=${works} log=${s.log} t=${t} />
      <h2 class="grp">作品一覧</h2>
      <${List} works=${works} ...${props} onAdd=${() => setOpenId('new')} />`}
    ${open && html`<${Detail} key=${openId} w=${open} log=${s.log} onClose=${() => setOpenId(null)} toast=${setToast} />`}
    ${openId === 'new' && html`<${QuickAdd} onClose=${() => setOpenId(null)} toast=${setToast} />`}
    ${toastMsg && html`<div class="toast" role="status"><span>${toastMsg.text}</span>${toastMsg.undo && html`<button onClick=${() => { const u = toastMsg.undo; setToast(null); u(); }}>取り消し</button>`}</div>`}
  </div>`;
}
