// エンタメの決まりごと(画面に依存しない)。「今月見る作品」の順番はDBの entame_picks と同じにする
import { daysBetween, monthOf } from '../core.js';

export const SERVICES = [['netflix', 'Netflix'], ['prime', 'Prime'], ['unext', 'U-NEXT'], ['telasa', 'TELASA']];
export const SVC = Object.fromEntries(SERVICES);
export const CATS = { movie: '映画', drama: 'ドラマ', anime: 'アニメ' };
export const REGIONS = { japan: '日本', overseas: '海外' };
export const FLAG = { japan: '🇯🇵', overseas: '🌍' };
export const PRI = { S: '🔴', A: '🟠', B: '🟡' };
export const STATUS = { unwatched: '未視聴', watching: '視聴中', watched: '視聴済' };
export const STATE = { subscription: '見放題', rental: 'レンタル・購入', none: '配信なし', unknown: '不明' };
export const STATE_MARK = { subscription: '🟢', rental: '🟡', none: '⚪', unknown: '？' };

export const UNEXT_LIMIT = '2026-12-25';
export const ALERT_DAYS = 30;
export const STALE_DAYS = 90;
export const MONTHLY_TARGET = 4; // 週1本ペース

export const av = (w, s) => w.availability?.[s] || { state: 'unknown' };
// 終了日を過ぎた見放題は、確認し直すまで見放題に数えない
export const isSub = (w, s, t) => { const a = av(w, s); return a.state === 'subscription' && (!a.ends_on || a.ends_on >= t); };
export const anySub = (w, t) => SERVICES.some(([s]) => isSub(w, s, t));
export const unextOnly = (w, t) => isSub(w, 'unext', t) && !SERVICES.some(([s]) => s !== 'unext' && isSub(w, s, t));
export const endings = (w, t) => SERVICES.map(([s]) => ({ service: s, ...av(w, s) }))
  .filter((a) => a.state === 'subscription' && a.ends_on && a.ends_on >= t && daysBetween(t, a.ends_on) <= ALERT_DAYS)
  .sort((a, b) => a.ends_on.localeCompare(b.ends_on));

const PR = { S: 0, A: 1, B: 2 };
export const byImportance = (t) => (a, b) => PR[a.priority] - PR[b.priority] || b.commonness - a.commonness
  || (anySub(b, t) - anySub(a, t)) || a.title.localeCompare(b.title, 'ja');

export function monthPicks(works, t, limit = 5) {
  const ym = monthOf(t);
  const list = [];
  for (const w of works) {
    if (w.hidden || w.status === 'watched') continue;
    const e = endings(w, t)[0];
    let g = 0, reason = '';
    if (w.pinned_month === ym) [g, reason] = [1, '今月見るに固定'];
    else if (w.status === 'watching') [g, reason] = [2, '続きを見る'];
    else if (e) [g, reason] = [3, 'もうすぐ見放題終了'];
    else if (t <= UNEXT_LIMIT && unextOnly(w, t)) [g, reason] = [4, 'U-NEXTだけで見放題'];
    else if (w.priority === 'S' && w.status === 'unwatched') [g, reason] = [5, 'Sランク'];
    else if (w.is_trending) [g, reason] = [6, '今話題'];
    if (g) list.push({ w, g, reason, end: e?.ends_on || '' });
  }
  const imp = byImportance(t);
  list.sort((a, b) => a.g - b.g
    || (a.g === 3 ? a.end.localeCompare(b.end) : 0)
    || (a.g === 6 ? String(b.w.trending_since || '').localeCompare(String(a.w.trending_since || '')) : 0)
    || imp(a.w, b.w));
  return list.slice(0, limit);
}

export function unextPicks(works, t, limit = 4) {
  const imp = byImportance(t);
  return works.filter((w) => !w.hidden && w.status !== 'watched' && isSub(w, 'unext', t))
    .sort((a, b) => unextOnly(b, t) - unextOnly(a, t) || imp(a, b))
    .slice(0, limit);
}

export const alerts = (works, t) => works.filter((w) => !w.hidden && w.status !== 'watched')
  .flatMap((w) => endings(w, t).map((e) => ({ w, ...e })))
  .sort((a, b) => a.ends_on.localeCompare(b.ends_on) || byImportance(t)(a.w, b.w));

// 今月(ym)見た本数。「前に見た分」の登録は数えない
export const watchedIn = (log, ym) => Math.max(0, log.filter((l) => l.counts_for_pace && monthOf(l.watched_on) === ym)
  .reduce((n, l) => n + l.count_delta, 0));

export const needsCheck = (w, t) => Object.values(w.availability || {}).some((a) => a.checked_at
  && (daysBetween(a.checked_at, t) >= STALE_DAYS || (a.state === 'subscription' && a.ends_on && a.ends_on < t)));

export const norm = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s・、。,.!?'"“”:;&/\-‐—–~〜×☆★【】「」『』()[\]]/g, '');
export const matches = (w, q) => !q || [w.title, w.series_group, ...(w.title_aliases || [])].some((s) => norm(s).includes(norm(q)));
