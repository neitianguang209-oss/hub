// ハブの枠: タブの切り替え・合言葉・設定。機能を足すときは TABS に1行足す
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { html, takeKeyFromUrl, getKey, setKey, lsGet, lsSet, rpc } from './core.js';
import { Icon } from './icons.js';
import { EntameTab, entameExport } from './entame/index.js';
import { TodoTab, todoExport } from './todo/index.js';

const TABS = [
  { id: 'entame', label: 'エンタメ', icon: 'film', component: EntameTab, exportData: entameExport, keyCheck: 'entame_api' },
  { id: 'todo', label: 'ToDo', icon: 'check', component: TodoTab, exportData: todoExport, keyCheck: 'todo_api' },
];
const SKINS = [['', 'えんじ'], ['orange', 'オレンジ'], ['forest', 'みどり'], ['navy', 'こん'], ['mono', 'すみ']];

takeKeyFromUrl();
document.documentElement.dataset.skin = lsGet('hub:skin') || '';

// 明るさ: 指定がなければ端末の設定に合わせる
const THEMES = [['', '端末に合わせる'], ['light', 'ライト'], ['dark', 'ダーク']];
function applyTheme(v) {
  document.documentElement.dataset.theme = v;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    const dark = v ? v === 'dark' : m.media.includes('dark');
    m.content = dark ? '#141210' : '#f4f1ea';
  });
}
applyTheme(lsGet('hub:theme') || '');

const parse = () => {
  const [tab, page] = location.hash.replace(/^#\/?/, '').split('/');
  if (tab === 'settings') return { tab: 'settings' };
  // タブの指定なしで開いたとき(ホーム画面のアイコン)は、最後に見ていたタブ
  const want = tab || lsGet('hub:tab');
  return { tab: TABS.some((t) => t.id === want) ? want : TABS[0].id, page: page || '' };
};

function KeyGate({ onDone }) {
  const [v, setV] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    if (!v.trim()) return;
    setBusy(true); setMsg('');
    try {
      await rpc(TABS[0].keyCheck, 'load', {}, v.trim());
      setKey(v.trim()); onDone();
    } catch (err) { setMsg(err.message); }
    setBusy(false);
  };
  return html`<form class="card gate" onSubmit=${save}>
    <h2>合言葉を入れてください</h2>
    <p class="muted">就活アプリ・家計簿と同じ合言葉です。この端末に覚えておきます。</p>
    <input type="password" value=${v} onChange=${(e) => setV(e.target.value)} autocomplete="current-password" aria-label="合言葉" />
    ${msg && html`<p class="warn">${msg}</p>`}
    <button class="btn primary" disabled=${busy}>${busy ? '確認中…' : '保存して開く'}</button>
  </form>`;
}

function Settings({ onKey }) {
  const [skin, setSkin] = useState(lsGet('hub:skin') || '');
  const pick = (s) => { setSkin(s); lsSet('hub:skin', s || null); document.documentElement.dataset.skin = s; };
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
    <header class="top"><a class="back" href="#/entame">‹ 戻る</a><h1>設定</h1><span class="bar-r"></span></header>
    <section class="card"><h3>明るさ</h3><div class="chips">${THEMES.map(([v, l]) => html`<button key=${v} class=${'chip' + (theme === v ? ' on' : '')} aria-pressed=${theme === v} onClick=${() => pickTheme(v)}>${l}</button>`)}</div></section>
    <section class="card"><h3>色</h3><div class="chips">${SKINS.map(([s, l]) => html`<button key=${s} class=${'chip' + (skin === s ? ' on' : '')} onClick=${() => pick(s)}>${l}</button>`)}</div></section>
    <section class="card"><h3>データの書き出し</h3><p class="muted">この端末にある控えをファイルにします(通信なしでも使えます)。</p><button class="btn" onClick=${download}>JSONで書き出す</button></section>
    <section class="card"><h3>合言葉</h3><p class="muted">${getKey() ? 'この端末に保存されています。' : 'まだ入っていません。'}</p>
      <button class="btn" onClick=${() => { setKey(''); onKey(); }}>合言葉を入れ直す</button></section>
  </div>`;
}

function App() {
  const [route, setRoute] = useState(parse);
  const [hasKey, setHasKey] = useState(!!getKey());
  useEffect(() => {
    const f = () => { setRoute(parse()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  const tab = TABS.find((t) => t.id === route.tab);
  useEffect(() => { if (tab) lsSet('hub:tab', tab.id); }, [tab]);
  return html`<div class="shell">
    <main class="main">
      ${!hasKey ? html`<${KeyGate} onDone=${() => setHasKey(true)} />`
        : route.tab === 'settings' ? html`<${Settings} onKey=${() => { setHasKey(false); location.hash = '#/entame'; }} />`
        : html`<${tab.component} page=${route.page} />`}
      <div class="bottom-space"></div>
    </main>
    <nav class="tabbar">
      ${TABS.map((t) => html`<a key=${t.id} href=${'#/' + t.id} class=${route.tab === t.id ? 'on' : ''}><${Icon} name=${t.icon} />${t.label}</a>`)}
      <a href="#/settings" class=${route.tab === 'settings' ? 'on' : ''}><${Icon} name="gear" />設定</a>
    </nav>
  </div>`;
}

createRoot(document.getElementById('root')).render(html`<${App} />`);

if ('serviceWorker' in navigator && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
