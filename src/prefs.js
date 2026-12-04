// 全端末で共通の設定(リストの並び・通知するリストなど)。正本は Supabase の hub_prefs。端末には控え
import { useEffect, useState } from 'react';
import { rpc, lsJson, lsSet } from './core.js';

const CACHE = 'hub:prefs';
let state = lsJson(CACHE, {});
const subs = new Set();
const set = (p) => { state = p; lsSet(CACHE, JSON.stringify(p)); subs.forEach((f) => f(p)); };

let loaded = false;
export async function load() {
  try { const d = await rpc('hub_api', 'prefs'); loaded = true; set(d.prefs || {}); } catch { /* 控えのまま */ }
}
export async function setPref(key, value) {
  set({ ...state, [key]: value });
  const d = await rpc('hub_api', 'prefs_set', { key, value });
  set(d.prefs || {});
}
export function usePrefs() {
  const [p, setP] = useState(state);
  useEffect(() => { subs.add(setP); if (!loaded) load(); return () => subs.delete(setP); }, []);
  return p;
}
export const getPrefs = () => state;
