// 動き(v22)。どれも1回で終わり、長くて0.5秒。動いている間も押せる(画面を止める仕組みは使わない)
// 端末の「視差効果を減らす」がオンのときは、寄る・引く・すべるをやめて、その場で切り替える
import { useEffect, useRef } from 'react';

const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export const calm = () => !!mq?.matches;
export const EASE = 'cubic-bezier(.2,.7,.2,1)';
export const MS = { drop: 140, tilt: 180, pan: 200, check: 200, dolly: 220, crane: 260, grow: 420, zoom: 480 };

// 動かす。終わりの知らせが来ない場面(画面が裏にあるときなど)でも、必ず先へ進む
export function go(el, frames, ms, opt = {}) {
  if (!el || calm() || !el.animate) return Promise.resolve();
  const a = el.animate(frames, { duration: ms, easing: EASE, ...opt });
  return Promise.race([a.finished.catch(() => {}), new Promise((r) => setTimeout(r, ms + (opt.delay || 0) + 80))]);
}

// 丸を押した反応。見せてから中身を変える(その行だけ0.18秒)
export function pressCheck(btn, fn) {
  if (!btn || calm()) { fn(); return; }
  if (btn.dataset.busy) return;
  btn.dataset.busy = '1';
  btn.classList.add('hit');
  go(btn.querySelector('i'), [{ transform: 'scale(.6)' }, { transform: 'scale(1.2)' }, { transform: 'scale(1)' }], MS.check);
  setTimeout(() => { delete btn.dataset.busy; btn.classList.remove('hit'); fn(); }, 180);
}
// 「明日へ」: 行が右へ抜ける
export function slideOff(el, fn) {
  if (!el || calm()) { fn(); return; }
  go(el, [{ transform: 'none', opacity: 1 }, { transform: 'translateX(45%)', opacity: 0 }], 180, { fill: 'forwards' }).then(() => { fn(); setTimeout(() => el.getAnimations?.().forEach((a) => a.cancel()), 60); });
}

// 画面に入ったとき1回だけ伸ばす(グラフ・輪)
export function useGrow(ref, sel, frames) {
  const done = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (done.current || !el || !el.querySelector(sel)) return undefined;
    if (calm() || typeof IntersectionObserver !== 'function') { done.current = true; return undefined; }
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      io.disconnect();
      if (done.current) return;
      done.current = true;
      el.querySelectorAll(sel).forEach((x, i) => go(x, frames(x), MS.grow, { delay: Math.min(i, 10) * 20, fill: 'backwards' }));
    }, { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  });
}
export const growX = () => [{ transform: 'scaleX(0)' }, { transform: 'none' }];
export const growY = () => [{ transform: 'scaleY(0)' }, { transform: 'none' }];

// 数字を1回だけ数え上げる。入れ物の中身は最初から最後の値
export function useCount(ref, value, fmt) {
  const done = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (done.current || !el || value == null) return undefined;
    done.current = true;
    if (calm() || !value || typeof IntersectionObserver !== 'function') return undefined;
    let raf = 0, tm = 0;
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      io.disconnect();
      const t0 = performance.now();
      const end = () => { cancelAnimationFrame(raf); if (el.dataset.v) el.textContent = el.dataset.v; };
      const step = (n) => {
        const p = Math.min(1, (n - t0) / MS.grow);
        if (p >= 1) { end(); return; }
        el.textContent = fmt(value * (1 - (1 - p) ** 3));
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
      tm = setTimeout(end, MS.grow + 120);
    });
    io.observe(el);
    return () => { io.disconnect(); cancelAnimationFrame(raf); clearTimeout(tm); if (el.dataset.v) el.textContent = el.dataset.v; };
  }, [value == null]);
}

// 1日1回だけ(強調の動きに使う)
export function onceToday(key, day) {
  try {
    if (localStorage.getItem('hub:once:' + key) === day) return false;
    localStorage.setItem('hub:once:' + key, day);
    return true;
  } catch { return false; }
}

// 今の画面の写しを残して、後ろへ引く・手前へ抜ける(Crane Shot)。写しは押せない
export function ghost(el, frames, ms) {
  if (!el || calm()) return;
  const r = el.getBoundingClientRect();
  const g = el.cloneNode(true);
  g.querySelectorAll('.fab,.toast,.sheet-bg').forEach((x) => x.remove());
  g.removeAttribute('id');
  const box = document.createElement('div');
  box.className = 'ghost';
  box.setAttribute('aria-hidden', 'true');
  Object.assign(g.style, { position: 'absolute', top: `${r.top}px`, left: `${r.left}px`, width: `${r.width}px`, margin: 0 });
  box.appendChild(g);
  document.body.appendChild(box);
  go(box, frames, ms, { fill: 'forwards' }).then(() => box.remove());
}
