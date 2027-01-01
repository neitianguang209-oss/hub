// 「戻る」(v22): 開いた画面(モーダル・メニュー・プルダウン)を重ねて覚え、端末の「戻る」で上から1枚ずつ閉じる
// 履歴の印は { layer: 何枚目か }。閉じるボタンで閉じたときは、足した履歴も1つ戻して数を合わせる
import { useEffect, useRef } from 'react';

const layers = [];
const depth = () => (window.history.state && window.history.state.layer) || 0;
let busy = false; // 自分で履歴を戻している途中
let timer = 0;

function sync() {
  if (busy) return;
  const d = depth(), n = layers.length;
  if (n > d) { for (let i = d + 1; i <= n; i += 1) window.history.pushState({ layer: i }, ''); } else if (n < d) {
    busy = true;
    clearTimeout(timer);
    timer = setTimeout(() => { busy = false; }, 600);
    window.history.go(n - d);
  }
}
const later = () => setTimeout(sync, 0);
const shutDownTo = (d) => layers.splice(d).reverse().forEach((l) => l.close());

if (typeof window !== 'undefined') {
  if (depth()) window.history.replaceState(null, '', window.location.href); // 開いたまま読み込み直したとき
  window.addEventListener('popstate', () => {
    if (busy) { busy = false; clearTimeout(timer); sync(); return; }
    if (layers.length > depth()) shutDownTo(depth()); else sync();
  });
  // 画面の中のリンクで別の場所へ移ったとき
  window.addEventListener('hashchange', () => { if (!busy && layers.length > depth()) shutDownTo(depth()); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && layers.length && !e.isComposing) { e.preventDefault(); closeLayers(1); } });
}

// 上から n 枚閉じる(パンくずで2つ前へ戻るときなど)
export function closeLayers(n = 1) { layers.slice(-n).reverse().forEach((l) => l.close()); }

export function useLayer(active, onBack) {
  const cb = useRef(onBack);
  cb.current = onBack;
  useEffect(() => {
    if (!active) return undefined;
    const l = { close: () => cb.current() };
    layers.push(l);
    later();
    return () => { const i = layers.indexOf(l); if (i >= 0) layers.splice(i, 1); later(); };
  }, [active]);
}
