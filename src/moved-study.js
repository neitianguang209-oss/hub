// 勉強は 2026-12-14 に「まなび」アプリへ引っ越した。案内は 2027-01 半ばに消してよい
import React from 'react';
import { html } from './core.js';

export function StudyMoved() {
  return html`<div class="page">
    <header class="top"><h1>勉強</h1></header>
    <section class="card">
      <h2>「まなび」に引っ越しました</h2>
      <p class="muted">これまでの記録はそのまま入っています。下のボタンで開いて、共有 →「ホーム画面に追加」をしてください。</p>
      <a class="btn primary wide" href="../manabi/">まなびを開く</a>
    </section>
  </div>`;
}
