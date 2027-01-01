// 進捗管理(旧ハブ)の枠: 下のボタンは きょう・リスト・買い物・掃除・設定。健康・全体・完了したものなどは右上のメニューから開く(v22)。
// 勉強は「まなび」、エンタメは「みるもの」へ引っ越した
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { html, takeKeyFromUrl, getKey, setKey, lsGet, lsSet, rpc, today } from './core.js';
import { Icon } from './icons.js';
import { TodoTab, todoExport } from './todo/index.js';
import { todayCount, lateItems } from './todo/today.js';
import { morningDay } from './todo/morning.js';
import * as healthStore from './health/store.js';
import { HealthTab, healthExport } from './health/index.js';
import { Moved } from './moved.js';
import { Notify } from './notify.js';
import { NotifyLists } from './todo/manage.js';
import { Hosts, Radio, Crumbs, NavRow, Skeleton, confirmBox } from './ui.js';
import { ghost, go as anim, MS } from './motion.js';
import { MenuButton } from './menu.js';
import * as todoStore from './todo/store.js';
import * as prefs from './prefs.js';
import * as outbox from './outbox.js';

// 下のボタンに置けるもの(設定で最大5つ。きょうは固定)。既定は前の5つ
export const ALL_TABS = [
  { id: 'today', label: 'きょう', icon: 'home', color: 'var(--c-todo)' },
  { id: 'todo', label: 'To Do', icon: 'check', color: 'var(--l-todo)', href: '#/list/todo' },
  { id: 'job', label: '就活', icon: 'case', color: 'var(--l-job)' },
  { id: 'shop', label: '買い物', icon: 'cart', color: 'var(--l-food)' },
  { id: 'clean', label: '掃除', icon: 'broom', color: 'var(--l-clean)' },
  { id: 'make', label: '作る・直す', icon: 'pen', color: 'var(--l-make)', href: '#/list/make' },
];
const DEFAULT_TABS = ['today', 'todo', 'job', 'shop', 'clean'];
const tabsOf = (p) => { const ids = (p.bottom_tabs || DEFAULT_TABS).filter((k) => ALL_TABS.some((t) => t.id === k)); return ALL_TABS.filter((t) => t.id === 'today' || ids.includes(t.id)); };
const EXPORTS = { todo: todoExport, health: healthExport };

takeKeyFromUrl();

// 明るさ: 指定がなければ端末の設定に合わせる
const THEMES = [['', '端末に合わせる'], ['light', 'ライト'], ['dark', 'ダーク']];
function applyTheme(v) {
  document.documentElement.dataset.theme = v;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    const dark = v ? v === 'dark' : m.media.includes('dark');
    m.content = dark ? '#17131a' : '#fbf0ef';
  });
}
applyTheme(lsGet('hub:theme') || '');

// 前の版の場所(通知・ショートカット・ブックマーク)も開けるようにしておく
const OLD = { shop: 'shop', kaimono: 'shop', clean: 'clean', todo: 'list/todo', job: 'job', make: 'list/make', late: 'today', today: 'today', add: 'today/add' };
const parse = () => {
  let path = location.hash.replace(/^#\/?/, '');
  try { path = decodeURIComponent(path); } catch { /* そのまま */ }
  let [tab, page = ''] = path.split('/');
  if (tab === 'todo') [tab, page = ''] = (OLD[page] || 'today').split('/');
  if (tab === 'list' && page === 'job') [tab, page] = ['job', ''];
  if (['settings', 'notify', 'health', 'overview', 'done', 'cycle', 'lists'].includes(tab)) return { tab, page: '' };
  if (tab === 'study' || tab === 'entame') return { tab: 'moved', page: tab };
  // 指定なしで開いたとき(ホーム画面のアイコン)は「きょう」
  return ['today', 'list', 'job', 'shop', 'clean'].includes(tab) ? { tab, page } : { tab: 'today', page: '' };
};

// 合言葉は全アプリ共通の入力画面(aikotoba.js)で入れる
function KeyGate({ onDone }) {
  const open = async () => { if (await window.Aikotoba?.ask({ app: '進捗管理' })) onDone(); };
  useEffect(() => { open(); }, []);
  return html`<div class="card gate">
    <h2>合言葉を入れてください</h2>
    <p class="muted">どのアプリも同じ合言葉です。この端末で1回入れると覚えておきます。</p>
    <button type="button" class="btn primary" onClick=${open}>合言葉を入れる</button>
  </div>`;
}

// 合言葉で登録した端末の一覧。なくした端末はここで取り消す
function Devices() {
  const [list, setList] = useState(null);
  const [msg, setMsg] = useState('');
  const load = () => window.Aikotoba?.devices('list').then((d) => setList(d.devices || [])).catch((e) => setMsg(e.message === 'bad key' ? '合言葉を入れ直してください' : 'つながりませんでした'));
  useEffect(() => { load(); }, []);
  const remove = async (d) => {
    if (!await confirmBox({ title: `「${d.label.replace(/^端末:/, '')}」を取り消しますか?`, text: 'その端末では、次に開いたときに合言葉が要ります。', ok: '取り消す', cancel: 'やめる', danger: true })) return;
    try { await window.Aikotoba.devices('remove', { id: d.id }); load(); } catch { setMsg('取り消せませんでした'); }
  };
  return html`<section class="card"><h3>合言葉で入った端末</h3>
    <p class="muted">どのアプリも同じ合言葉です。なくした端末や使わなくなった端末は取り消してください。</p>
    ${msg && html`<p class="warn">${msg}</p>`}
    ${!list && !msg && html`<${Skeleton} n=${3} h=${60} plain=${true} two=${true} />`}
    ${list && html`<ul class="dev-list">${list.map((d) => html`<li key=${d.id}>
      <span>${d.label.replace(/^端末:/, '')}<small class="fine"> ${(d.created_at || '').slice(0, 10)}${d.me ? '・この端末' : ''}</small></span>
      ${!d.me && html`<button type="button" class="btn small" onClick=${() => remove(d)}>取り消す</button>`}</li>`)}</ul>`}
    <button type="button" class="btn" onClick=${() => window.Aikotoba?.relogin({ app: '進捗管理' })}>合言葉を入れ直す</button>
  </section>`;
}

function Settings({ onKey }) {
  const below = tabsOf(prefs.usePrefs()).map((t) => t.id); // 下のボタンにあるものは、もう一度並べない
  const [theme, setTheme] = useState(lsGet('hub:theme') || '');
  const pickTheme = (v) => { setTheme(v); lsSet('hub:theme', v || null); applyTheme(v); };
  const download = () => {
    const data = Object.fromEntries(Object.entries(EXPORTS).map(([k, f]) => [k, f()]));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
    a.download = `kurashi-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  return html`<div class="page">
    <header class="top"><div class="grow"><h1 class="sr">設定</h1><${Crumbs} items=${[['きょう', '#/today']]} here="設定" /></div><${MenuButton} /></header>
    <${BottomBar} />
    <div class="list"><${NavRow} href="#/notify" label="通知" /><${NavRow} href="#/lists" label="リストの編集" sub="追加・しまう・並び" /></div>
    <section class="card"><h3>明るさ</h3><${Radio} label="明るさ" hideLabel=${true} value=${theme} onChange=${pickTheme} options=${THEMES} /></section>
    <${Unsent} />
    <h2 class="sec-title">ほかの画面・アプリ</h2>
    <div class="list">${ALL_TABS.filter((t) => !below.includes(t.id)).map((t) => html`<${NavRow} key=${t.id} href=${t.href || '#/' + t.id} label=${t.label} />`)}
      <${NavRow} href="#/health" label="健康" />
      <${NavRow} href="../manabi/" label="まなび(勉強)" sub="別のアプリ" />
      <${NavRow} href="../futajimaku/" label="ふたじまく(映画・ドラマ・アニメ)" sub="別のアプリ" /></div>
    <section class="card"><h3>データの書き出し</h3><p class="muted">この端末にある控えをファイルにします(通信なしでも使えます)。</p><button type="button" class="btn" onClick=${download}>JSONで書き出す</button></section>
    ${getKey() ? html`<${Devices} />` : html`<section class="card"><h3>合言葉</h3><p class="muted">まだ入っていません。</p><button type="button" class="btn" onClick=${() => { setKey(''); onKey(); }}>合言葉を入れる</button></section>`}
  </div>`;
}

function NotifyPage() {
  return html`<div class="page">
    <header class="top"><div class="grow"><h1 class="sr">通知</h1><${Crumbs} items=${[['きょう', '#/today'], ['設定', '#/settings']]} here="通知" /></div><${MenuButton} /></header>
    <section class="card"><h3>この端末の通知</h3><${Notify} /></section>
    <${NotifyLists} /></div>`;
}

// 下のボタンの並び(全端末共通)。6つ目は入らない
function BottomBar() {
  const p = prefs.usePrefs();
  const ids = tabsOf(p).map((t) => t.id);
  const [msg, setMsg] = useState('');
  const flip = (id) => {
    if (id === 'today') return;
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    if (next.length > 5) { setMsg('下のボタンは5つまでです。先にどれかを外してください'); return; }
    setMsg('');
    prefs.setPref('bottom_tabs', next).catch((e) => setMsg(e.message));
  };
  return html`<section class="card"><h3>下のボタン</h3>
    <p class="muted">5つまで。外したものは、下の「ほかの画面・アプリ」から開けます。</p>
    <div class="chips wrap">${ALL_TABS.map((t) => html`<button type="button" key=${t.id} class=${'chip' + (ids.includes(t.id) ? ' on' : '')} aria-pressed=${ids.includes(t.id)} disabled=${t.id === 'today'} onClick=${() => flip(t.id)}>${t.label}</button>`)}</div>
    ${msg && html`<p class="warn">${msg}</p>`}</section>`;
}

// 未送信(電波がなかったときに押したこと)。送れるまで端末に残る
function Unsent() {
  const [q, setQ] = useState(outbox.items);
  const [msg, setMsg] = useState('');
  useEffect(() => outbox.subscribe(setQ), []);
  if (!q.length) return null;
  const send = async () => { setMsg('送っています…'); const n = await outbox.flush(); setMsg(outbox.items().length ? `${n}件送りました。残りはつながったら送ります` : `${n}件送りました`); };
  return html`<section class="card"><h3>未送信 ${q.length}件</h3>
    <p class="muted">電波がないときに押したことが、この端末にたまっています。つながると自動で送ります。</p>
    <button type="button" class="btn" onClick=${send}>いま送る</button>${msg && html`<p class="fine">${msg}</p>`}</section>`;
}

// 「きょう」のしるしとアプリの数字: きょうの見出しの「残り○件」と同じ数え方。期限切れがある日だけ赤くする
function useBadge() {
  const [s, setS] = useState(todoStore.getState);
  const [h, setH] = useState(healthStore.getState);
  const p = prefs.usePrefs();
  useEffect(() => todoStore.subscribe(setS), []);
  useEffect(() => healthStore.subscribe(setH), []);
  const real = today();
  const n = todayCount(s, h, p, morningDay(real), real);
  useEffect(() => {
    if (navigator.setAppBadge) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge?.())?.catch?.(() => {});
  }, [n]);
  // まだ何も読めていない間は、途中の数を出さない
  if (!s.syncedAt && !s.tasks.length) return { n: 0, late: 0 };
  return { n, late: lateItems(s, morningDay(real), real).length };
}

function App() {
  const [route, setRoute] = useState(parse);
  const [hasKey, setHasKey] = useState(!!getKey());
  const badge = useBadge();
  const tabs = tabsOf(prefs.usePrefs());
  useEffect(() => {
    let was = parse().tab;
    const f = () => {
      const r = parse();
      const up = r.tab === 'overview' && was !== 'overview', down = was === 'overview' && ['list', 'job', 'shop', 'clean', 'today'].includes(r.tab);
      const main = document.querySelector('.main');
      // Crane Shot: 全体へは引いて、リストへは降りる
      if (up || down) {
        ghost(main, up ? [{ transform: 'none', opacity: 1 }, { transform: 'scale(.72)', opacity: 0 }] : [{ transform: 'none', opacity: 1 }, { transform: 'scale(1.3)', opacity: 0 }], MS.crane);
        anim(main, up ? [{ transform: 'scale(1.14)', opacity: 0 }, { transform: 'none', opacity: 1 }] : [{ transform: 'scale(.86)', opacity: 0 }, { transform: 'none', opacity: 1 }], MS.crane);
      }
      was = r.tab;
      setRoute(r); window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  // 裏でも読み込んでおく(しるしと「きょう」のため)
  useEffect(() => { if (hasKey) { outbox.flush().finally(() => { todoStore.load(); prefs.load(); }); } }, [hasKey]);
  useEffect(() => { document.documentElement.dataset.tab = route.tab === 'health' ? 'health' : route.tab === 'settings' || route.tab === 'notify' ? 'settings' : 'todo'; }, [route.tab]);
  // 健康と引っ越し案内は「きょう」の下
  const on = ['health', 'moved', 'overview'].includes(route.tab) ? 'today'
    : route.tab === 'list' ? (route.page === 'make' && tabs.some((t) => t.id === 'make') ? 'make' : 'todo') : route.tab;
  const view = () => {
    if (!hasKey) return html`<${KeyGate} onDone=${() => setHasKey(true)} />`;
    if (route.tab === 'settings') return html`<${Settings} onKey=${() => { setHasKey(false); location.hash = '#/today'; }} />`;
    if (route.tab === 'notify') return html`<${NotifyPage} />`;
    if (route.tab === 'health') return html`<${HealthTab} />`;
    if (route.tab === 'moved') return html`<${Moved} what=${route.page} />`;
    return html`<${TodoTab} section=${route.tab} page=${route.page} />`;
  };
  return html`<div class="shell">
    <main class="main">
      ${view()}
      <div class="bottom-space"></div>
    </main>
    <nav class="tabbar">
      ${tabs.map((t) => html`<a key=${t.id} href=${t.href || '#/' + t.id} class=${on === t.id ? 'on' : ''} style=${{ '--tabc': t.color }} aria-current=${on === t.id ? 'page' : null}>
        <span class="pill"><${Icon} name=${t.icon} /></span>${t.label}
        ${t.id === 'today' && badge.n > 0 && html`<span class=${'badge' + (badge.late ? ' late' : '')} aria-label=${`残り${badge.n}件${badge.late ? `、期限切れ${badge.late}件` : ''}`}>${badge.n}</span>`}</a>`)}
    </nav>
    <${Hosts} />
  </div>`;
}

createRoot(document.getElementById('root')).render(html`<${App} />`);

if ('serviceWorker' in navigator && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
