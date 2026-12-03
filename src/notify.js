// 通知(Web Push)。毎朝7時半ごろ、期限切れ・今日の ToDo、配信終了が近い作品、健康の記録忘れをまとめて1通。
// iPhone は「ホーム画面に追加」したハブから開いたときだけ使える(iOS 16.4 以降)
import React, { useEffect, useState } from 'react';
import { html, rpc, lsJson, lsSet } from './core.js';

const VAPID = 'BEnjTiefjD90bvuBP3npAKUZzclRv8XmLKRIxTfAOt8KlcDi1UQIT1HZ3OQalLbbxGuxAHAn6HtZkm9H7cTFMI8';
const PREFS = [['todo', 'ToDo の期限(期限切れ・今日)と今日の掃除'], ['entame', '配信終了が3日以内の作品'], ['health', 'きのうの健康の記録がまだのとき']];
const key = (s) => {
  const p = '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + p).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

export function Notify() {
  const [sub, setSub] = useState(null);
  const [prefs, setPrefs] = useState(() => lsJson('hub:push:prefs', { todo: true, entame: true, health: true }));
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  useEffect(() => {
    if (!supported() || local) return;
    navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).then(setSub).catch(() => {});
  }, []);
  const send = async (s, p) => {
    const j = s.toJSON();
    await rpc('hub_api', 'push_sub', { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, prefs: p });
  };
  const on = async () => {
    setBusy(true); setMsg('');
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('通知が許可されませんでした。端末の設定 → 通知 → ハブ で許可してください');
      const reg = await navigator.serviceWorker.ready;
      const s = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(VAPID) });
      await send(s, prefs);
      setSub(s);
      setMsg('オンにしました。毎朝7時半ごろ、知らせることがある日だけ届きます。');
    } catch (e) { setMsg(e.message); }
    setBusy(false);
  };
  const off = async () => {
    setBusy(true);
    try { await rpc('hub_api', 'push_unsub', { endpoint: sub.endpoint }); await sub.unsubscribe(); setSub(null); setMsg('オフにしました'); } catch (e) { setMsg(e.message); }
    setBusy(false);
  };
  const toggle = async (k) => {
    const p = { ...prefs, [k]: !prefs[k] };
    setPrefs(p); lsSet('hub:push:prefs', JSON.stringify(p));
    if (sub) { try { await send(sub, p); } catch (e) { setMsg(e.message); } }
  };
  const test = async () => {
    const reg = await navigator.serviceWorker.ready;
    reg.showNotification('ハブ', { body: '通知のテストです。届いていれば大丈夫です。', icon: 'icons/icon-192.png', tag: 'hub-test' });
  };
  if (local) return html`<p class="muted">このPCの確認用の画面では通知は使いません(公開版で設定してください)。</p>`;
  if (!supported()) {
    return html`<p class="muted">${isIOS() && !standalone()
      ? 'iPhone では、Safari の共有 →「ホーム画面に追加」で入れたハブから開くと通知を使えます(iOS 16.4 以降)。'
      : 'この端末・ブラウザは通知に対応していません。'}</p>`;
  }
  return html`<div>
    <p class="muted">${sub ? '通知はオンです。' : '毎朝7時半ごろ、知らせることがある日だけ1通まとめて届きます。'}</p>
    <div class="chips wrap">${PREFS.map(([k, l]) => html`<button key=${k} class=${'chip' + (prefs[k] ? ' on' : '')} aria-pressed=${!!prefs[k]} onClick=${() => toggle(k)}>${l}</button>`)}</div>
    <div class="btnrow" style=${{ marginTop: '10px' }}>
      ${sub ? html`<button class="btn" disabled=${busy} onClick=${off}>オフにする</button><button class="btn soft" onClick=${test}>テスト</button>`
        : html`<button class="btn primary" disabled=${busy} onClick=${on}>通知をオンにする</button>`}
    </div>
    ${msg && html`<p class="muted">${msg}</p>`}
  </div>`;
}
