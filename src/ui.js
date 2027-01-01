// 画面の部品(v22): モーダル・パンくず・ラジオ・プルダウン・開け閉め(アコーディオン)・横送りカード(カルーセル)・空/読み込み中/エラー
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { html, lsJson, lsSet, dateShort } from './core.js';
import { Icon } from './icons.js';
import { go, calm, MS, useGrow, useCount, growX } from './motion.js';
import { useLayer, closeLayers } from './nav.js';

/* ---- キーボードが出たぶん、下から出る画面を持ち上げる(iPhone は画面の高さが変わらないため) ---- */
if (typeof window !== 'undefined' && window.visualViewport) {
  const vv = window.visualViewport;
  const f = () => {
    const kb = vv.scale > 1.05 ? 0 : Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty('--kb', kb > 80 ? `${Math.round(kb)}px` : '0px');
  };
  vv.addEventListener('resize', f); vv.addEventListener('scroll', f);
}

/* ---- パンくず: 2階層目から出す。items = [[名前, 押したとき か URL], …]、最後が今いる場所 ---- */
export function Crumbs({ items, here }) {
  return html`<nav class="crumbs" aria-label="いまの場所">${items.map(([l, to], i) => html`<span class="cr1" key=${i}>${typeof to === 'string'
    ? html`<a href=${to}>${l}</a>` : html`<button type="button" onClick=${to}>${l}</button>`}<i aria-hidden="true">›</i></span>`)}<b aria-current="page">${here}</b></nav>`;
}

/* ---- モーダル: 閉じるボタン・背景・戻る(Esc)の3通りで閉じる ----
   kind = sheet(下から) / zoom(押した行がそのまま広がる・Dolly In) / right(右から。メニュー)
   onWillClose は閉じ始めにすぐ呼ぶ(保存用)。onClose は消えたあと */
let locks = 0;
export function Modal({ title, crumbs, kind = 'sheet', origin, onClose, onWillClose, children, foot }) {
  const box = useRef(null), bg = useRef(null), shutting = useRef(false);
  const [live, setLive] = useState(true);
  const cb = useRef({});
  cb.current = { onClose, onWillClose };
  const from = () => {
    const b = box.current?.getBoundingClientRect(), r = origin?.isConnected && origin.getBoundingClientRect();
    if (!b || !r || !r.height || r.bottom < 0 || r.top > window.innerHeight) return null;
    const n = (v) => `${Math.max(0, Math.round(v))}px`;
    return `inset(${n(r.top - b.top)} ${n(b.right - r.right)} ${n(b.bottom - r.bottom)} ${n(r.left - b.left)} round 14px)`;
  };
  const frames = () => {
    if (kind === 'right') return [{ transform: 'translateX(100%)' }, { transform: 'none' }];
    if (kind === 'zoom') { const f = from(); return f ? [{ clipPath: f, opacity: 0.4 }, { clipPath: 'inset(0px 0px 0px 0px round 0px)', opacity: 1 }] : [{ transform: 'scale(.94)', opacity: 0 }, { transform: 'none', opacity: 1 }]; }
    return [{ transform: 'translateY(100%)' }, { transform: 'none' }];
  };
  const shut = useCallback(async () => {
    if (shutting.current) return;
    shutting.current = true;
    setLive(false);
    cb.current.onWillClose?.();
    if (bg.current) bg.current.style.pointerEvents = 'none'; // 閉じている途中でも下を押せる
    go(bg.current, [{ backgroundColor: 'rgba(40,20,30,.4)' }, { backgroundColor: 'rgba(40,20,30,0)' }], 160, { fill: 'forwards' });
    await go(box.current, frames().reverse(), kind === 'zoom' ? 200 : 160, { fill: 'forwards' });
    cb.current.onClose?.();
  }, []);
  useLayer(live, shut);
  useLayoutEffect(() => {
    go(box.current, frames(), kind === 'zoom' ? MS.dolly : MS.pan);
    go(bg.current, [{ backgroundColor: 'rgba(40,20,30,0)' }, { backgroundColor: 'rgba(40,20,30,.4)' }], 160);
    const back = document.activeElement;
    locks += 1; document.body.classList.add('noscroll');
    if (!box.current.contains(document.activeElement)) box.current.focus({ preventScroll: true });
    return () => { locks -= 1; if (!locks) document.body.classList.remove('noscroll'); if (back?.isConnected) back.focus?.({ preventScroll: true }); };
  }, []);
  // Tab で後ろの画面へ出ないように
  const trap = (e) => {
    if (e.key !== 'Tab') return;
    const xs = [...box.current.querySelectorAll('a[href],button:not(:disabled),input,textarea,select,[tabindex="0"]')].filter((x) => x.offsetParent);
    if (!xs.length) return;
    const a = document.activeElement;
    if (e.shiftKey && (a === xs[0] || a === box.current)) { e.preventDefault(); xs[xs.length - 1].focus(); } else if (!e.shiftKey && a === xs[xs.length - 1]) { e.preventDefault(); xs[0].focus(); }
  };
  const name = typeof title === 'string' ? title : 'くわしく';
  return html`<div class=${'sheet-bg k-' + kind} ref=${bg} onClick=${(e) => { if (e.target === e.currentTarget) shut(); }}>
    <div class=${'sheet k-' + kind} role="dialog" aria-modal="true" aria-label=${name} tabindex="-1" ref=${box} onKeyDown=${trap}>
      <div class="sheet-h">${crumbs ? html`<${Crumbs} items=${crumbs} here=${title} />` : html`<h2>${title}</h2>`}<button type="button" class="x" onClick=${shut}>閉じる</button></div>
      <div class="sheet-body">${typeof children === 'function' ? children(shut) : children}</div>
      ${foot && html`<div class="sheet-f">${typeof foot === 'function' ? foot(shut) : foot}</div>`}
    </div>
  </div>`;
}
export const Sheet = Modal;

/* ---- どこからでも出せるもの(確認・プルダウンの中身・全部終えた瞬間)。App の一番外に1つだけ置く ---- */
let setHost = null;
export function confirmBox({ title = '確認', text = '', ok = 'はい', cancel = 'やめる', danger = false }) {
  return new Promise((done) => { if (setHost) setHost((h) => ({ ...h, ask: { title, text, ok, cancel, danger, done } })); else done(false); });
}
const openPop = (p) => setHost?.((h) => ({ ...h, pop: p }));
export const celebrate = () => setHost?.((h) => ({ ...h, party: Date.now() }));
export function Hosts() {
  const [h, set] = useState({});
  useEffect(() => { setHost = set; return () => { setHost = null; }; }, []);
  return html`<div class="hosts">
    ${h.ask && html`<${Ask} key="ask" a=${h.ask} onEnd=${() => set((x) => ({ ...x, ask: null }))} />`}
    ${h.pop && html`<${Pop} key=${h.pop.id} p=${h.pop} onEnd=${() => { h.pop.onEnd?.(); set((x) => (x.pop === h.pop ? { ...x, pop: null } : x)); }} />`}
    ${h.party && html`<${Party} key=${h.party} onEnd=${() => set((x) => ({ ...x, party: null }))} />`}
  </div>`;
}
function Ask({ a, onEnd }) {
  const ans = useRef(false);
  return html`<${Modal} title=${a.title} onWillClose=${() => a.done(ans.current)} onClose=${onEnd}>${(shut) => html`
    ${a.text && html`<p class="pre asktext">${a.text}</p>`}
    <div class="btnrow"><button type="button" class="btn" onClick=${shut}>${a.cancel}</button>
      <button type="button" class=${'btn ' + (a.danger ? 'danger' : 'primary')} onClick=${() => { ans.current = true; shut(); }}>${a.ok}</button></div>`}<//>`;
}
// 1日分を全部終えた瞬間(Dolly Zoom): ✓は動かさず、後ろの色だけ伸ばす
function Party({ onEnd }) {
  const bg = useRef(null);
  useEffect(() => {
    go(bg.current, [{ transform: 'scale(.35)', opacity: 0 }, { transform: 'scale(2.6)', opacity: 1 }], MS.zoom, { fill: 'forwards' });
    const id = setTimeout(onEnd, 1000);
    return () => clearTimeout(id);
  }, []);
  return html`<div class="party" role="status" aria-label="今日の分がぜんぶ終わりました"><i ref=${bg}></i><b aria-hidden="true">✓</b></div>`;
}

/* ---- プルダウン。選択肢が8つ以上なら検索つき。options = [{ v, l, sub, color }]。{ date: true } は日付を選ぶ行 ---- */
const nrm = (v) => String(v || '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
function Pop({ p, onEnd }) {
  const box = useRef(null);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState(p.value || '');
  const [live, setLive] = useState(true);
  const shut = () => { if (!live) return; setLive(false); onEnd(); };
  useLayer(live, shut);
  const r = p.rect, W = window.innerWidth, H = window.innerHeight;
  const width = Math.min(Math.max(r.width, p.min || 210), W - 24);
  const left = Math.min(Math.max(12, r.left), W - width - 12);
  const below = H - r.bottom - 16, up = below < 260 && r.top > below;
  const style = { width, left, maxHeight: Math.min(420, up ? r.top - 16 : below), ...(up ? { bottom: H - r.top + 4 } : { top: r.bottom + 4 }) };
  useLayoutEffect(() => {
    go(box.current, [{ opacity: 0, transform: `translateY(${up ? 6 : -6}px)` }, { opacity: 1, transform: 'none' }], MS.drop);
    const on = box.current.querySelector('[aria-selected="true"]') || box.current.querySelector('[role=option]');
    on?.focus({ preventScroll: true }); on?.scrollIntoView({ block: 'nearest' });
  }, []);
  const xs = p.options.filter((o) => o.date || !q || nrm(o.l + (o.sub || '')).includes(nrm(q)));
  const key = (e) => {
    const os = [...box.current.querySelectorAll('[role=option]')], i = os.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); os[Math.max(0, Math.min(os.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus(); }
    if (e.key === 'Tab') shut();
  };
  const choose = (v) => { shut(); p.onPick(v); };
  const isDate = p.options.some((o) => o.date) && picked && !p.options.some((o) => !o.date && o.v === picked);
  return html`<div class="pop-bg" onClick=${(e) => { if (e.target === e.currentTarget) shut(); }}>
    <div class="pop" ref=${box} style=${style} onKeyDown=${key}>
      ${p.options.length >= 8 && html`<label class="pop-q"><${Icon} name="search" size=${17} /><input type="search" value=${q} onChange=${(e) => setQ(e.target.value)} placeholder="名前で探す" aria-label=${`${p.label}を探す`} /></label>`}
      <div role="listbox" aria-label=${p.label}>${xs.map((o, i) => (o.date
        ? html`<div class=${'pop-o' + (isDate ? ' on' : '')} key="date"><label class="grow">${isDate ? dateShort(picked) : '日付を選ぶ…'}<input type="date" min=${o.min} max=${o.max} value=${picked} onChange=${(e) => { setPicked(e.target.value); if (e.target.value) p.onPick(e.target.value); }} aria-label=${`${p.label}を日付で選ぶ`} /></label>
            ${isDate && picked !== p.value && html`<button type="button" class="btn small primary" onClick=${shut}>これにする</button>`}</div>`
        : html`<button type="button" role="option" aria-selected=${o.v === p.value && !isDate} class=${'pop-o' + (o.v === p.value && !isDate ? ' on' : '')} key=${i + ':' + o.v} onClick=${() => choose(o.v)}>
            ${o.color && html`<i class="sw" style=${{ background: o.color }}></i>`}<span class="grow">${o.l}</span>${o.sub != null && o.sub !== '' && html`<small>${o.sub}</small>`}</button>`))}
        ${!xs.some((o) => !o.date) && html`<p class="empty mini">見つかりません。</p>`}</div>
    </div></div>`;
}
let popN = 0;
export function openMenu(el, { label, options, value, onPick, min, onEnd }) { openPop({ id: ++popN, rect: el.getBoundingClientRect(), label, options, value, onPick, min, onEnd }); }
export function Pulldown({ label, options, value, onChange, look = 'field', text, min, on }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  const cur = options.find((o) => !o.date && o.v === value);
  const show = text || (cur ? cur.l : value && options.some((o) => o.date) ? dateShort(value) : '選ぶ');
  return html`<button type="button" ref=${ref} class=${`pd ${look}` + (on ? ' on' : '')} aria-haspopup="listbox" aria-expanded=${open} aria-label=${`${label}：${typeof show === 'string' ? show : cur?.l || ''}`}
    onClick=${() => { setOpen(true); openMenu(ref.current, { label, options, value, min, onPick: onChange, onEnd: () => setOpen(false) }); }}>
    ${look === 'chip' && html`<small>${label}</small>`}<span class="grow">${show}${look === 'field' && cur?.sub ? html`<small> ${cur.sub}</small>` : ''}</span><i class="chev" aria-hidden="true"></i></button>`;
}

/* ---- ラジオボタン: 少ない選択肢を、開かずに全部見せる。矢印キーでも選べる ---- */
export function Radio({ label, options, value, onChange, col, hideLabel }) {
  const ref = useRef(null);
  const at = options.findIndex(([v]) => v === value);
  const key = (e) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    const n = (Math.max(0, at) + d + options.length) % options.length;
    onChange(options[n][0]);
    ref.current.querySelectorAll('[role=radio]')[n]?.focus();
  };
  return html`<div class="radio">${!hideLabel && html`<span class="lbl">${label}</span>`}<div class=${'rg' + (col ? ' col' : '')} role="radiogroup" aria-label=${label} ref=${ref} onKeyDown=${key}>
    ${options.map(([v, l, sub], i) => html`<button type="button" role="radio" key=${v} aria-checked=${v === value} tabindex=${i === Math.max(0, at) ? 0 : -1} onClick=${() => onChange(v)}><i aria-hidden="true"></i><span>${l}${sub && html`<small>${sub}</small>`}</span></button>`)}</div></div>`;
}

/* ---- 開け閉め(Tilt): 縦に開くだけ。開け閉めはこの端末に覚える ---- */
const FOLD_KEY = 'hub:fold';
function useFold(id, def) {
  const [open, setOpen] = useState(() => { const v = lsJson(FOLD_KEY, {})[id]; return v == null ? def : v; });
  const toggle = () => { const n = !open; setOpen(n); lsSet(FOLD_KEY, JSON.stringify({ ...lsJson(FOLD_KEY, {}), [id]: n })); };
  return [open, toggle];
}
export function Tilt({ open, children, cls = '' }) {
  const ref = useRef(null), first = useRef(true), anim = useRef(null);
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  useLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
    const el = ref.current;
    if (!el) return;
    if (calm() || !el.animate) { if (!open) setShown(false); return; }
    const now = anim.current ? el.offsetHeight : open ? 0 : el.scrollHeight;
    anim.current?.cancel();
    el.style.overflow = 'clip';
    const a = el.animate([{ height: `${now}px` }, { height: `${open ? el.scrollHeight : 0}px` }], { duration: MS.tilt, easing: 'ease-out', fill: 'forwards' });
    anim.current = a;
    const end = () => { if (anim.current !== a) return; anim.current = null; el.style.overflow = ''; if (open) a.cancel(); else setShown(false); };
    a.finished.then(end).catch(() => {});
    setTimeout(end, MS.tilt + 80);
  }, [open]);
  return shown ? html`<div class=${cls} ref=${ref}>${children}</div>` : null;
}
export function Fold({ id, title, right, count, open: def = true, tc, children }) {
  const [open, toggle] = useFold(id, def);
  return html`<section class=${'card fold' + (open ? ' open' : '')} style=${tc ? { '--tc': tc } : null}>
    <div class="fold-h"><button type="button" class="fold-t" aria-expanded=${open} onClick=${toggle}><span class="dot"></span><span class="grow">${title}${count != null && html`<small class="num">${count}</small>`}</span><span class="chev" aria-hidden="true"></span></button>${right}</div>
    <${Tilt} open=${open} cls="fold-b">${children}<//>
  </section>`;
}
// 一覧の中の小さなまとまり。見出しを押すと開け閉め
export function Group({ id, label, count, color, note, right, open: def = true, children }) {
  const [open, toggle] = useFold(id, def);
  return html`<div class=${'group' + (open ? ' open' : '')}>
    <h3 class="grp" style=${color ? { '--gc': color } : null}><button type="button" class="grp-t" aria-expanded=${open} onClick=${toggle}><span class="name">${label}</span>${count != null && html`<small>${count}</small>`}${note && html`<small class="note">${note}</small>`}<span class="chev" aria-hidden="true"></span></button>${right}</h3>
    <${Tilt} open=${open}>${children}<//>
  </div>`;
}

/* ---- 横送りカード(Pan): ドット＋何枚目か＋次のカードの端で、いまの場所が分かる ----
   items = [{ key, label, node }]。api.current に { pan(i), idleSince(ms) } を入れる */
export function Carousel({ label, items, index, onIndex, api }) {
  const ref = useRef(null), touch = useRef({ at: 0, down: false });
  const n = items.length;
  const i = Math.min(index, n - 1);
  const xOf = (k) => { const c = ref.current, el = c?.children[k]; return el ? el.offsetLeft - c.children[0].offsetLeft : 0; };
  const pan = (k, quick) => ref.current?.scrollTo({ left: xOf(k), behavior: quick || calm() ? 'auto' : 'smooth' });
  if (api) api.current = { pan, touchedSince: (t) => touch.current.down || touch.current.at > t };
  useLayoutEffect(() => { if (i > 0) pan(i, true); }, []);
  const onScroll = () => {
    const c = ref.current;
    if (!c.children.length) return;
    let k = 0;
    if (n > 1 && c.scrollLeft + c.clientWidth >= c.scrollWidth - 4) k = n - 1;
    else for (let j = 1; j < n; j += 1) if (c.scrollLeft >= (xOf(j - 1) + xOf(j)) / 2) k = j;
    if (k !== i) onIndex(k);
  };
  const key = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d && e.target === ref.current) { e.preventDefault(); pan(Math.max(0, Math.min(n - 1, i + d))); } };
  const down = () => { touch.current = { at: Date.now(), down: true }; }, up = () => { touch.current = { at: Date.now(), down: false }; };
  return html`<div class="carousel" role="group" aria-roledescription="カルーセル" aria-label=${label}>
    <div class=${'car' + (n === 1 ? ' one' : '')} ref=${ref} tabindex="0" onScroll=${onScroll} onKeyDown=${key} onTouchStart=${down} onTouchEnd=${up} onTouchCancel=${up} onWheel=${() => { touch.current.at = Date.now(); }}>
      ${items.map((x, k) => html`<div class="slide" key=${x.key} role="group" aria-label=${`${x.label}（${k + 1}/${n}）`}>${x.node}</div>`)}</div>
    ${n > 1 && html`<div class="dots-row">${items.map((x, k) => html`<button type="button" key=${x.key} class=${k === i ? 'on' : ''} aria-label=${`${x.label}を見る`} aria-current=${k === i ? 'true' : null} onClick=${() => pan(k)}><i></i></button>`)}<span class="num">${i + 1} / ${n}</span></div>`}
  </div>`;
}

/* ---- 空・読み込み中・エラー ---- */
export const Skeleton = ({ n = 4 }) => html`<div class="list skel" role="status" aria-label="読み込み中">${Array.from({ length: n }, (_, i) => html`<div key=${i}><i></i><span style=${{ width: `${72 - ((i * 17) % 34)}%` }}></span></div>`)}</div>`;
// s を渡すと、まだ一度も読み込めていないときは「ありません」と言い切らない
export const Empty = ({ text, act, onAct, s }) => s && !s.syncedAt ? html`<div class="empty"><p>まだ読み込めていません。つながると、ここに出ます。</p></div>` : html`<div class="empty"><p>${text}</p>${act && html`<button type="button" class="btn soft" onClick=${onAct}>${act}</button>`}</div>`;
export const ErrorBox = ({ text, busy, onRetry, children }) => html`<div class="notice err" role="alert"><span class="grow">${text}${children}</span><button type="button" class="btn small" disabled=${busy} onClick=${onRetry}>もう一度</button></div>`;

/* ---- 数字と棒 ---- */
export function Num({ v, fmt = (x) => String(Math.round(x)), none = '記録なし' }) {
  const ref = useRef(null);
  useCount(ref, v, fmt);
  return v == null ? html`<span class="none">${none}</span>` : html`<span class="num" ref=${ref} data-v=${fmt(v)}>${fmt(v)}</span>`;
}
export function Bars({ rows, unit = '' }) {
  const ref = useRef(null);
  useGrow(ref, '.bk i', growX);
  const max = Math.max(1, ...rows.map((r) => r.n));
  return html`<div class="bars" ref=${ref}>${rows.map((r) => {
    const inner = html`<span class="bl">${r.label}</span><span class="bk"><i style=${{ width: `${(r.n / max) * 100}%`, background: r.color || 'var(--tc)' }}></i></span><b class="num">${r.n}${unit}</b>${r.note && html`<small>${r.note}</small>`}`;
    return r.onClick ? html`<button type="button" key=${r.label} onClick=${r.onClick}>${inner}</button>` : html`<div key=${r.label}>${inner}</div>`;
  })}</div>`;
}

/* ---- 書きかけを端末に残す(閉じても消えない) ---- */
export function useDraft(key, init) {
  const k = 'hub:draft:' + key;
  const [saved] = useState(() => lsJson(k, null));
  const [v, setV] = useState(() => (saved ? { ...init, ...saved } : init));
  const set = (patch) => setV((o) => { const n = { ...o, ...(typeof patch === 'function' ? patch(o) : patch) }; lsSet(k, JSON.stringify(n)); return n; });
  const clear = () => lsSet(k, null);
  return [v, set, clear, !!saved];
}
export { closeLayers };
