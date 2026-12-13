// 勉強タブ「続きから」のアプリ内プレーヤー(v13)。YouTube 公式の埋め込み(iframe API)で、カードの倍速のまま流す。
// 1本終わったら再生リストの次の1本へ自動で進む。閉じると「11〜15本目を見た・次は16本目(途中なら何秒から)」を記録する。
// 動画そのものや広告には手を加えない。
import React, { useEffect, useRef, useState } from 'react';
import { html } from '../core.js';
import * as store from './store.js';

const RATES = [1, 1.25, 1.5, 1.75, 2];
export const DEFAULT_RATE = 1.5;
export const videoId = (url) => (String(url || '').match(/(?:[?&]v=|youtu\.be\/|\/embed\/|\/shorts\/)([A-Za-z0-9_-]{11})/) || [])[1] || '';
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const shortTitle = (s) => String(s || '').replace(/【[^】]*】/g, '').trim() || s;

// 再生中にアプリごと閉じられたときのため、いまの場所を端末に控えておき、次に勉強タブを開いたときに記録する
const PEND = 'hub:study:playing';
const savePending = (o) => { try { localStorage.setItem(PEND, JSON.stringify(o)); } catch (_) { /* 何もしない */ } };
const clearPending = () => { try { localStorage.removeItem(PEND); } catch (_) { /* 何もしない */ } };
export async function flushPending(toast) {
  let o = null;
  try { o = JSON.parse(localStorage.getItem(PEND) || 'null'); } catch (_) { /* 壊れた控え */ }
  if (!o?.id) return;
  clearPending();
  if (o.nextN === o.startN && !o.t) return;
  try {
    const r = await store.progressTrack({ id: o.id, next_n: o.nextN, ...(o.t ? { t: o.t } : {}), ...(o.minutes ? { minutes: o.minutes } : {}) });
    toast({ text: `前回の再生を記録しました：${watchedText(r.from_n, r.next_n, r.total)}` });
  } catch (_) { savePending(o); }
}

let apiPromise = null;
function loadApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    const to = setTimeout(() => { apiPromise = null; reject(new Error('YouTube のプレーヤーを読み込めませんでした(電波が弱いかも)')); }, 15000);
    window.onYouTubeIframeAPIReady = () => { clearTimeout(to); prev && prev(); resolve(window.YT); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => { clearTimeout(to); apiPromise = null; reject(new Error('YouTube のプレーヤーを読み込めませんでした')); };
    document.head.appendChild(s);
  });
  return apiPromise;
}

// 動画を見た「どこからどこまで」を返り値から作る(n本目の途中まで、または n本目まで見終わり)
export function watchedText(from, to, total) {
  if (from == null || to == null) return '';
  if (to === from) return `${from}本目の途中まで`;
  const last = to - 1;
  if (total && to > total) return from === last ? `${last}本目(最後)まで見終わり` : `${from}〜${last}本目(最後)まで`;
  return from === last ? `${from}本目を見た` : `${from}〜${last}本目を見た`;
}

export function Player({ tr, onClose, toast }) {
  const items = tr.items || [];
  const startN = Math.min(Math.max(1, tr.next_n || 1), items.length);
  const [n, setN] = useState(startN);
  const [rate, setRate] = useState(Number(tr.speed) || DEFAULT_RATE);
  const [err, setErr] = useState('');
  const [hint, setHint] = useState(false);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0);
  const box = useRef(null);
  const p = useRef(null);
  const st = useRef({ n: startN, ended: false, rate, t0: Date.now() });
  const it = items.find((x) => x.n === n) || items[n - 1];

  // 開いたら時間を測り始める
  useEffect(() => { store.startTrack(tr.id).catch((e) => toast({ text: `時間を測り始められませんでした(${e.message})` })); }, []);

  useEffect(() => {
    let dead = false;
    loadApi().then((YT) => {
      if (dead || !box.current) return;
      const el = document.createElement('div');
      box.current.appendChild(el);
      p.current = new YT.Player(el, {
        width: '100%', height: '100%',
        videoId: videoId(it?.url),
        playerVars: { autoplay: 1, playsinline: 1, rel: 0, hl: 'ja', iv_load_policy: 3, start: tr.next_n === startN ? Math.floor(tr.next_t || 0) : 0, origin: location.origin },
        events: {
          onReady: (e) => { try { e.target.setPlaybackRate(st.current.rate); e.target.playVideo(); } catch (_) { /* 速さを変えられない動画 */ } },
          onStateChange: (e) => {
            if (e.data === 1) { setHint(false); try { if (e.target.getPlaybackRate() !== st.current.rate) e.target.setPlaybackRate(st.current.rate); } catch (_) { /* 何もしない */ } }
            if (e.data === 0) {
              // 1本見終わった → 次の1本へ
              st.current.ended = true;
              const next = st.current.n + 1;
              const ni = items.find((x) => x.n === next);
              if (ni && videoId(ni.url)) { st.current = { ...st.current, n: next, ended: false }; setN(next); e.target.loadVideoById(videoId(ni.url)); }
              else setN(st.current.n);
            }
          },
          onError: (e) => setErr([101, 150].includes(e.data) ? 'この動画はアプリの中では再生できない設定です。' : `再生できませんでした(${e.data})`),
        },
      });
      // iPhone は最初の1回、動画を直接タップしないと始まらないことがある
      setTimeout(() => { try { if (!dead && p.current?.getPlayerState?.() !== 1) setHint(true); } catch (_) { /* まだ */ } }, 3000);
    }).catch((e) => setErr(e.message));
    const tick = setInterval(() => {
      setNow(Date.now());
      let t = 0, ended = st.current.ended;
      try { t = Math.floor(p.current?.getCurrentTime?.() || 0); ended = ended || p.current?.getPlayerState?.() === 0; } catch (_) { /* 何もしない */ }
      savePending({ id: tr.id, startN, nextN: ended ? st.current.n + 1 : st.current.n, t: ended || t < 15 ? 0 : t, minutes: Math.round((Date.now() - st.current.t0) / 60000) });
    }, 15000);
    return () => { dead = true; clearInterval(tick); try { p.current?.destroy(); } catch (_) { /* 閉じ済み */ } };
  }, []);

  const changeRate = (r) => {
    setRate(r);
    st.current.rate = r;
    try { p.current?.setPlaybackRate(r); } catch (_) { /* 何もしない */ }
    store.setSpeed(tr.id, r).catch(() => { /* 次に開いたとき元の速さになるだけ */ });
  };
  const jump = (d) => {
    const next = st.current.n + d;
    const ni = items.find((x) => x.n === next);
    if (!ni) return;
    st.current = { ...st.current, n: next, ended: false };
    setN(next);
    try { p.current?.loadVideoById(videoId(ni.url)); } catch (_) { /* 何もしない */ }
  };

  // 閉じる: いまの場所を記録する(見終わった本数・途中の秒・時間)
  const close = async () => {
    if (busy) return;
    setBusy(true);
    clearPending();
    let t = 0;
    try { t = Math.floor(p.current?.getCurrentTime?.() || 0); } catch (_) { /* 何もしない */ }
    const ended = st.current.ended || (() => { try { return p.current?.getPlayerState?.() === 0; } catch (_) { return false; } })();
    const nextN = ended ? st.current.n + 1 : st.current.n;
    const mins = (Date.now() - st.current.t0) / 60000;
    try { p.current?.pauseVideo(); } catch (_) { /* 何もしない */ }
    try {
      if (nextN === startN && mins < 1 && t < 30) {
        await store.stopTrack(tr.id, 0);
        toast({ text: '記録せずに閉じました' });
      } else {
        const r = await store.progressTrack({ id: tr.id, next_n: nextN, ...(ended || t < 15 ? {} : { t }) });
        const w = watchedText(r.from_n, r.next_n, r.total);
        toast({ text: `${w}${r.minutes ? `(${r.minutes}分)` : ''}。次は${r.next_n > (r.total || 0) ? '全部終わり' : `${r.next_n}本目${!ended && t >= 15 ? `の${fmt(t)}` : ''}から`}` });
      }
    } catch (e) { toast({ text: `記録できませんでした(${e.message})。「ここまで進んだ」で入れてください` }); }
    onClose();
  };

  const mins = Math.max(0, Math.round(((now || Date.now()) - st.current.t0) / 60000));
  return html`<div class="player-bg" role="dialog" aria-label=${`${tr.name}を再生`}>
    <div class="player">
      <div class="player-h"><b class="grow">${tr.name}</b><button class="btn small primary" onClick=${close} disabled=${busy}>${busy ? '記録中…' : '閉じて記録'}</button></div>
      <div class="player-video" ref=${box}></div>
      ${err && html`<p class="notice">${err} <a href=${it?.url} target="_blank" rel="noopener">YouTube で開く</a></p>`}
      ${hint && !err && html`<p class="fine">始まらないときは、動画を一度タップしてください。</p>`}
      <p class="player-now"><span class="num">${n}/${items.length}本目</span> ${shortTitle(it?.title)}</p>
      <div class="chips wrap" role="group" aria-label="再生の速さ">${RATES.map((r) => html`<button key=${r} class=${'chip' + (rate === r ? ' on' : '')} aria-pressed=${rate === r} onClick=${() => changeRate(r)}>${r}×</button>`)}</div>
      <div class="player-nav">
        <button class="btn small" onClick=${() => jump(-1)} disabled=${n <= 1}>◀ 前の動画</button>
        <span class="fine grow">⏱ ${mins}分</span>
        <button class="btn small" onClick=${() => jump(1)} disabled=${n >= items.length}>次の動画 ▶</button>
      </div>
      <p class="fine">1本終わると次の動画へ自動で進みます。「閉じて記録」で、どこまで見たかと時間が入ります(スクショを送らなくても大丈夫)。</p>
    </div>
  </div>`;
}
