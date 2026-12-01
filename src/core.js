// ハブ全体で共通のもの: Supabase との接続・合言葉・保存・日付・小さな部品
import React from 'react';
import htm from 'htm';

export const html = htm.bind(React.createElement);

export const SB_URL = 'https://gzayrjlhruhvklsidraw.supabase.co';
export const SB_KEY = 'sb_publishable_-sNQxpwsU7JxhPF9S2vn5A_-CCTqQZL';
// 合言葉は じぶんノート・就活・家計簿と共通(同じ github.io なので保存場所も共通)
const KEY_NAME = 'jibun-note:key';

export function lsGet(k) {
  try { return localStorage.getItem(k); } catch { return null; }
}
export function lsSet(k, v) {
  try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* 保存できない環境 */ }
}
export function lsJson(k, def) {
  try { return JSON.parse(lsGet(k)) ?? def; } catch { return def; }
}

// 合言葉入りリンク(#k=…)で開いたら保存して、URL から消す
export function takeKeyFromUrl() {
  const m = location.hash.match(/[#&]k=([^&]+)/);
  if (!m) return;
  lsSet(KEY_NAME, decodeURIComponent(m[1]));
  const rest = location.hash.replace(/[#&]k=[^&]+/, '').replace(/^#&/, '#');
  history.replaceState(null, '', location.pathname + location.search + (rest === '#' ? '' : rest));
}
export const getKey = () => lsGet(KEY_NAME) || '';
export const setKey = (k) => lsSet(KEY_NAME, k || null);

export class ApiError extends Error {
  constructor(msg, status) { super(msg); this.status = status; }
}

// タブごとの入口(RPC)を呼ぶ。どのタブも (合言葉, 操作名, 引数) の形にそろえる
export async function rpc(fn, action, args = {}, key = getKey()) {
  let r;
  try {
    r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
      body: JSON.stringify({ p_key: key, p_action: action, p_args: args }),
      signal: AbortSignal.timeout ? AbortSignal.timeout(25000) : undefined,
    });
  } catch {
    throw new ApiError(navigator.onLine === false ? 'オフラインです' : 'つながりませんでした', 0);
  }
  let data = null;
  try { data = await r.json(); } catch { /* 空 */ }
  if (!r.ok) {
    const msg = data?.message || data?.error || `エラー ${r.status}`;
    throw new ApiError(/bad key/.test(msg) ? '合言葉がちがいます' : msg, r.status);
  }
  return data;
}

/* ---- 日付(日本時間) ---- */
const jst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' });
// このPCでの確認用に、localhost だけ ?today=2026-12-26 で日付を変えられる
const fake = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? new URLSearchParams(location.search).get('today') : null;
export const today = () => (/^\d{4}-\d{2}-\d{2}$/.test(fake || '') ? fake : jst.format(new Date()));
const toUTC = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
export const daysBetween = (from, to) => Math.round((toUTC(to) - toUTC(from)) / 864e5);
const WD = '日月火水木金土';
export const dateJa = (s) => `${+s.slice(5, 7)}月${+s.slice(8, 10)}日（${WD[new Date(toUTC(s)).getUTCDay()]}）`;
export const dateShort = (s) => `${+s.slice(5, 7)}/${+s.slice(8, 10)}（${WD[new Date(toUTC(s)).getUTCDay()]}）`;
export const monthOf = (s) => s.slice(0, 7);
export const addMonth = (ym, n) => {
  const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};

export const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));

/* ---- 小さな部品 ---- */
export function Sheet({ title, onClose, children }) {
  React.useEffect(() => {
    document.body.classList.add('noscroll');
    return () => document.body.classList.remove('noscroll');
  }, []);
  return html`<div class="sheet-bg" onClick=${(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div class="sheet" role="dialog" aria-label=${title}>
      <div class="sheet-h"><h2>${title}</h2><button class="x" onClick=${onClose} aria-label="閉じる">閉じる</button></div>
      <div class="sheet-body">${children}</div>
    </div>
  </div>`;
}
