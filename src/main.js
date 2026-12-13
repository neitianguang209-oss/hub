// 進捗管理(旧ハブ)の枠: 下のボタンでタブを切り替える(左から ToDo・勉強・エンタメ・健康・設定)。機能を足すときは TABS に1行足す
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { html, takeKeyFromUrl, getKey, setKey, lsGet, lsSet, rpc, today, daysBetween } from './core.js';
import { Icon } from './icons.js';
import { TodoTab, todoExport } from './todo/index.js';
import { EntameTab, entameExport } from './entame/index.js';
import { HealthTab, healthExport } from './health/index.js';
import { StudyTab, studyExport } from './study/index.js';
import { Notify } from './notify.js';
import * as todoStore from './todo/store.js';
import * as entameStore from './entame/store.js';
import * as prefs from './prefs.js';
import * as outbox from './outbox.js';
import { urgent } from './entame/logic.js';

const TABS = [
  { id: 'todo', label: 'ToDo', icon: 'check', color: 'var(--c-todo)', component: TodoTab, exportData: todoExport },
  { id: 'study', label: '勉強', icon: 'book', color: 'var(--c-study)', component: StudyTab, exportData: studyExport },
  { id: 'entame', label: 'エンタメ', icon: 'film', color: 'var(--c-entame)', component: EntameTab, exportData: entameExport },
  { id: 'health', label: '健康', icon: 'heart', color: 'var(--c-health)', component: HealthTab, exportData: healthExport },
];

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

const parse = () => {
  const [tab, page] = location.hash.replace(/^#\/?/, '').split('/');
  if (tab === 'settings') return { tab: 'settings' };
  // タブの指定なしで開いたとき(ホーム画面のアイコン)は ToDo の「きょう」から
  return { tab: TABS.some((t) => t.id === tab) ? tab : 'todo', page: page || '' };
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
    const data = Object.fromEntries(TABS.map((t) => [t.id, t.exportData?.() ?? null]));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
    a.download = `hub-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  return html`<div class="page">
    <header class="top"><h1>設定</h1></header>
    <section class="card"><h3><span class="dot"></span>通知</h3><${Notify} /></section>
    <section class="card"><h3><span class="dot"></span>明るさ</h3><div class="chips wrap">${THEMES.map(([v, l]) => html`<button key=${v} class=${'chip' + (theme === v ? ' on' : '')} aria-pressed=${theme === v} onClick=${() => pickTheme(v)}>${l}</button>`)}</div></section>
    <${Unsent} />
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

// 下のボタンのしるし: ToDo は期限切れ+今日、エンタメは配信終了が3日以内
function useBadges() {
  const [s, setS] = useState({ todo: todoStore.getState(), entame: entameStore.getState() });
  useEffect(() => {
    const a = todoStore.subscribe((x) => setS((p) => ({ ...p, todo: x })));
    const b = entameStore.subscribe((x) => setS((p) => ({ ...p, entame: x })));
    return () => { a(); b(); };
  }, []);
  const t = today();
  const late = s.todo.tasks.filter((x) => x.due && x.status !== '完了' && x.status !== '取り消し' && x.due <= t).length
    + s.todo.jobs.filter((j) => j.due && j.due <= t && j.due >= t).length;
  const ends = urgent(s.entame.works, s.entame.plans || [], t).filter((u) => daysBetween(t, u.until) <= 3).length;
  useEffect(() => {
    if (navigator.setAppBadge) (late ? navigator.setAppBadge(late) : navigator.clearAppBadge?.())?.catch?.(() => {});
  }, [late]);
  return { todo: late, entame: ends };
}

function App() {
  const [route, setRoute] = useState(parse);
  const [hasKey, setHasKey] = useState(!!getKey());
  const badges = useBadges();
  useEffect(() => {
    const f = () => { setRoute(parse()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  // 裏でも読み込んでおく(しるしと「きょう」のため)
  useEffect(() => { if (hasKey) { outbox.flush().finally(() => { todoStore.load(); entameStore.load(); prefs.load(); }); } }, [hasKey]);
  const tab = TABS.find((t) => t.id === route.tab);
  useEffect(() => { document.documentElement.dataset.tab = route.tab; }, [route.tab]);
  return html`<div class="shell">
    <main class="main">
      ${!hasKey ? html`<${KeyGate} onDone=${() => setHasKey(true)} />`
        : route.tab === 'settings' ? html`<${Settings} onKey=${() => { setHasKey(false); location.hash = '#/todo'; }} />`
        : html`<${tab.component} page=${route.page} />`}
      <div class="bottom-space"></div>
    </main>
    <nav class="tabbar">
      ${TABS.map((t) => html`<a key=${t.id} href=${'#/' + t.id} class=${route.tab === t.id ? 'on' : ''} style=${{ '--tabc': t.color }} aria-current=${route.tab === t.id ? 'page' : null}>
        <span class="pill"><${Icon} name=${t.icon} /></span>${t.label}
        ${badges[t.id] > 0 && html`<span class=${'badge' + (t.id === 'entame' ? ' soon' : '')} aria-label=${t.id === 'todo' ? `期限切れ・今日 ${badges[t.id]}件` : `配信終了が近い ${badges[t.id]}件`}>${badges[t.id]}</span>`}</a>`)}
      <a href="#/settings" class=${route.tab === 'settings' ? 'on' : ''} style=${{ '--tabc': 'var(--c-set)' }}><span class="pill"><${Icon} name="gear" /></span>設定</a>
    </nav>
  </div>`;
}

createRoot(document.getElementById('root')).render(html`<${App} />`);

if ('serviceWorker' in navigator && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
