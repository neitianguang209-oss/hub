// 全端末で共通の設定(リストの並び・通知するリストなど)。正本は Supabase の hub_prefs。端末には控え
// v19(2026-12-21): 電波がないときは「送れていない設定」を端末にためて、つながったら送る(朝のこと・筋トレの記録が消えないように)
import { useEffect, useState } from 'react';
import { rpc, lsJson, lsSet } from './core.js';
import { isNetErr } from './outbox.js';

const CACHE = 'hub:prefs';
const PEND = 'hub:prefs:pending';
let state = lsJson(CACHE, {});
let pending = lsJson(PEND, {}); // key -> 送れていない値
const subs = new Set();
const set = (p) => { state = p; lsSet(CACHE, JSON.stringify(p)); subs.forEach((f) => f(p)); };
const savePend = () => lsSet(PEND, Object.keys(pending).length ? JSON.stringify(pending) : null);
const withPending = (p) => ({ ...p, ...pending });

let loaded = false;
let flushing = false;
export async function flush() {
  if (flushing) return;
  flushing = true;
  try {
    while (Object.keys(pending).length) {
      const k = Object.keys(pending)[0];
      const v = pending[k];
      try {
        const d = await rpc('hub_api', 'prefs_set', { key: k, value: v });
        if (JSON.stringify(pending[k]) === JSON.stringify(v)) delete pending[k];
        savePend();
        set(withPending(d.prefs || {}));
      } catch (e) {
        if (isNetErr(e)) return; // まだつながらない。次の機会に
        delete pending[k]; savePend(); // 断られたものは捨てる(いつまでも詰まらせない)
        throw e;
      }
    }
  } finally { flushing = false; }
}
export async function load() {
  try { const d = await rpc('hub_api', 'prefs'); loaded = true; set(withPending(d.prefs || {})); } catch { /* 控えのまま */ }
  if (Object.keys(pending).length) flush().catch(() => {});
}
// 画面にはすぐ反映。送れなかったら端末にためる(返り値 queued: true)
export async function setPref(key, value) {
  set({ ...state, [key]: value });
  pending[key] = value;
  savePend();
  await flush();
  return { queued: key in pending };
}
export const unsentCount = () => Object.keys(pending).length;
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => flush().catch(() => {}));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Object.keys(pending).length) flush().catch(() => {}); });
}
export function usePrefs() {
  const [p, setP] = useState(state);
  useEffect(() => { subs.add(setP); if (!loaded) load(); return () => subs.delete(setP); }, []);
  return p;
}
export const getPrefs = () => state;
