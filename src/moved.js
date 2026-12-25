// 勉強は「まなび」、エンタメは「みるもの」へ 2026-12-14 に引っ越した(古い URL で来たときの案内。2027-01 半ばに消してよい)
import React from 'react';
import { html } from './core.js';

const TO = { study: ['勉強', 'まなび', '../manabi/'], entame: ['エンタメ', 'ふたじまく', '../futajimaku/'] };

export function Moved({ what }) {
  const [from, name, url] = TO[what] || TO.study;
  return html`<div class="page">
    <header class="top"><h1>${from}</h1></header>
    <section class="card">
      <h2>「${name}」に引っ越しました</h2>
      <p class="muted">これまでの記録はそのまま入っています。下のボタンで開いて、共有 →「ホーム画面に追加」をしてください。</p>
      <a class="btn primary wide" href=${url}>${name}を開く</a>
    </section>
  </div>`;
}
