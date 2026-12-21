// 進捗管理(旧ハブ)の枠: 下のボタンは きょう・リスト・買い物・掃除・設定。健康は「きょう」の下の1行から開く。
// 勉強は「まなび」、エンタメは「みるもの」へ引っ越した
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { html, takeKeyFromUrl, getKey, setKey, lsGet, lsSet, rpc, today } from './core.js';
import { Icon } from './icons.js';
import { TodoTab, todoExport } from './todo/index.js';
import { HealthTab, healthExport } from './health/index.js';
import { Moved } from './moved.js';
import { Notify } from './notify.js';
import * as todoStore from './todo/store.js';
import * as prefs from './prefs.js';
import * as outbox from './outbox.js';

const TABS = [
  { id: 'today', label: 'きょう', icon: 'home', color: 'var(--c-todo)' },
  { id: 'list', label: 'リスト', icon: 'check', color: 'var(--l-todo)' },
  { id: 'shop', label: '買い物', icon: 'cart', color: 'var(--l-food)' },
  { id: 'clean', label: '掃除', icon: 'broom', color: 'var(--l-clean)' },
];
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
const OLD = { shop: 'shop', kaimono: 'shop', clean: 'clean', todo: 'list/todo', job: 'list/job', make: 'list/make', late: 'today/due:late', today: 'today', add: 'today/add' };
const parse = () => {
  let path = location.hash.replace(/^#\/?/, '');
  try { path = decodeURIComponent(path); } catch { /* そのまま */ }
  let [tab, page = ''] = path.split('/');
  if (tab === 'todo') [tab, page = ''] = (OLD[page] || 'today').split('/');
  if (tab === 'settings' || tab === 'health') return { tab, page: '' };
  if (tab === 'study' || tab === 'entame') return { tab: 'moved', page: tab };
  // 指定なしで開いたとき(ホーム画面のアイコン)は「きょう」
  return TABS.some((t) => t.id === tab) ? { tab, page } : { tab: 'today', page: '' };
};

// 合言葉は全アプリ共通の入力画面(aikotoba.js)で入れる
function KeyGate({ onDone }) {
  const open = async () => { if (await window.Aikotoba?.ask({ app: '進捗管理' })) onDone(); };
  useEffect(() => { open(); }, []);
  return html`<div class="card gate">
    <h2>合言葉を入れてください</h2>
    <p class="muted">どのアプリも同じ合言葉です。この端末で1回入れると覚えておきます。</p>
    <button class="btn primary" onClick=${open}>合言葉を入れる</button>
  </div>`;
}

// 合言葉で登録した端末の一覧。なくした端末はここで取り消す
function Devices() {
  const [list, setList] = useState(null);
  const [msg, setMsg] = useState('');
  const load = () => window.Aikotoba?.devices('list').then((d) => setList(d.devices || [])).catch((e) => setMsg(e.message === 'bad key' ? '合言葉を入れ直してください' : 'つながりませんでした'));
  useEffect(() => { load(); }, []);
  const remove = async (d) => {
    if (!confirm(`「${d.label.replace(/^端末:/, '')}」を取り消しますか?
その端末では、次に開いたときに合言葉が要ります。`)) return;
    try { await window.Aikotoba.devices('remove', { id: d.id }); load(); } catch { setMsg('取り消せませんでした'); }
  };
  return html`<section class="card"><h3><span class="dot"></span>合言葉で入った端末</h3>
    <p class="muted">どのアプリも同じ合言葉です。なくした端末や使わなくなった端末は取り消してください。</p>
    ${msg && html`<p class="warn">${msg}</p>`}
    ${list && html`<ul class="dev-list">${list.map((d) => html`<li key=${d.id}>
      <span>${d.label.replace(/^端末:/, '')}<small class="fine"> ${(d.created_at || '').slice(0, 10)}${d.me ? '・この端末' : ''}</small></span>
      ${!d.me && html`<button class="btn small" onClick=${() => remove(d)}>取り消す</button>`}</li>`)}</ul>`}
    <button class="btn" onClick=${() => window.Aikotoba?.relogin({ app: '進捗管理' })}>合言葉を入れ直す</button>
  </section>`;
}

function Settings({ onKey }) {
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
    <header class="top"><h1>設定</h1></header>
    <section class="card"><h3><span class="dot"></span>通知</h3><${Notify} /></section>
    <section class="card"><h3><span class="dot"></span>明るさ</h3><div class="chips wrap">${THEMES.map(([v, l]) => html`<button key=${v} class=${'chip' + (theme === v ? ' on' : '')} aria-pressed=${theme === v} onClick=${() => pickTheme(v)}>${l}</button>`)}</div></section>
    <${Unsent} />
    <section class="card"><h3><span class="dot"></span>ほかのアプリ</h3>
      <a class="mini" href="../manabi/"><span class="grow ttl">まなび(勉強)</span></a>
      <a class="mini" href="../mirumono/"><span class="grow ttl">みるもの(映画・ドラマ・アニメ)</span></a>
      <a class="mini" href="#/health"><span class="grow ttl">健康</span></a></section>
    <section class="card"><h3><span class="dot"></span>データの書き出し</h3><p class="muted">この端末にある控えをファイルにします(通信なしでも使えます)。</p><button class="btn" onClick=${download}>JSONで書き出す</button></section>
    ${getKey() ? html`<${Devices} />` : html`<section class="card"><h3><span class="dot"></span>合言葉</h3><p class="muted">まだ入っていません。</p><button class="btn" onClick=${() => { setKey(''); onKey(); }}>合言葉を入れる</button></section>`}
  </div>`;
}

// 未送信(電波がなかったときに押したこと)。送れるまで端末に残る
function Unsent() {
  const [q, setQ] = useState(outbox.items);
  const [msg, setMsg] = useState('');
  useEffect(() => outbox.subscribe(setQ), []);
  if (!q.length) return null;
  const send = async () => { setMsg('送っています…'); const n = await outbox.flush(); setMsg(outbox.items().length ? `${n}件送りました。残りはつながったら送ります` : `${n}件送りました`); };
  return html`<section class="card"><h3><span class="dot"></span>未送信 ${q.length}件</h3>
    <p class="muted">電波がないときに押したことが、この端末にたまっています。つながると自動で送ります。</p>
    <button class="btn" onClick=${send}>いま送る</button>${msg && html`<p class="fine">${msg}</p>`}</section>`;
}

// 「きょう」のしるしとアプリの数字: 期限切れ+今日
function useBadge() {
  const [s, setS] = useState(todoStore.getState);
  useEffect(() => todoStore.subscribe(setS), []);
  const t = today();
  const late = s.tasks.filter((x) => x.due && x.status !== '完了' && x.status !== '取り消し' && x.due <= t && x.list !== '朝').length
    + s.jobs.filter((j) => j.due === t).length;
  useEffect(() => {
    if (navigator.setAppBadge) (late ? navigator.setAppBadge(late) : navigator.clearAppBadge?.())?.catch?.(() => {});
  }, [late]);
  return late;
}

function App() {
  const [route, setRoute] = useState(parse);
  const [hasKey, setHasKey] = useState(!!getKey());
  const badge = useBadge();
  const hiddenTabs = prefs.usePrefs().hidden_tabs || [];
  useEffect(() => {
    const f = () => { setRoute(parse()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  // 裏でも読み込んでおく(しるしと「きょう」のため)
  useEffect(() => { if (hasKey) { outbox.flush().finally(() => { todoStore.load(); prefs.load(); }); } }, [hasKey]);
  useEffect(() => { document.documentElement.dataset.tab = route.tab === 'health' || route.tab === 'settings' ? route.tab : 'todo'; }, [route.tab]);
  // 健康と引っ越し案内は「きょう」の下
  const on = route.tab === 'health' || route.tab === 'moved' ? 'today' : route.tab;
  const view = () => {
    if (!hasKey) return html`<${KeyGate} onDone=${() => setHasKey(true)} />`;
    if (route.tab === 'settings') return html`<${Settings} onKey=${() => { setHasKey(false); location.hash = '#/today'; }} />`;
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
      ${TABS.filter((t) => !hiddenTabs.includes(t.id) || on === t.id).map((t) => html`<a key=${t.id} href=${'#/' + t.id} class=${on === t.id ? 'on' : ''} style=${{ '--tabc': t.color }} aria-current=${on === t.id ? 'page' : null}>
        <span class="pill"><${Icon} name=${t.icon} /></span>${t.label}
        ${t.id === 'today' && badge > 0 && html`<span class="badge" aria-label=${`期限切れ・今日 ${badge}件`}>${badge}</span>`}</a>`)}
      <a href="#/settings" class=${on === 'settings' ? 'on' : ''} style=${{ '--tabc': 'var(--c-set)' }}><span class="pill"><${Icon} name="gear" /></span>設定</a>
    </nav>
  </div>`;
}

createRoot(document.getElementById('root')).render(html`<${App} />`);

if ('serviceWorker' in navigator && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
