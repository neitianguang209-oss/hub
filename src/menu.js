// ハンバーガーメニュー(右上): たまにしか使わないものだけ。期限切れ・今日やること・追加・検索は入れない
import React, { useEffect, useState } from 'react';
import { html } from './core.js';
import { Icon } from './icons.js';
import { Modal } from './ui.js';
import * as outbox from './outbox.js';
import { unsentCount } from './prefs.js';

const ITEMS = [['#/overview', '全体と統計', 'cal'], ['#/done', '完了したもの', 'done'], ['#/health', '健康', 'heart'], ['#/cycle', '周期の設定', 'broom'], ['#/lists', 'リストの編集', 'pen'], ['#/notify', '通知', 'bell'], ['#/settings', 'アプリの設定', 'gear']];
export function MenuButton() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState(outbox.items);
  useEffect(() => outbox.subscribe(setQ), []);
  const n = q.length + unsentCount();
  const here = location.hash;
  return html`<button type="button" class="iconbtn" aria-label=${n ? `メニュー(未送信 ${n}件)` : 'メニュー'} aria-haspopup="dialog" aria-expanded=${open} onClick=${() => setOpen(true)}><${Icon} name="menu" size=${22} />${n > 0 && html`<i class="ndot"></i>`}</button>
    ${open && html`<${Modal} kind="right" title="メニュー" onClose=${() => setOpen(false)}>${() => html`
      ${n > 0 && html`<div class="notice row"><span class="grow">未送信 ${n}件</span><button type="button" class="btn small" onClick=${() => outbox.flush()}>いま送る</button></div>`}
      <nav class="menu">${ITEMS.map(([h, l, ic]) => html`<a key=${h} href=${h} aria-current=${here === h ? 'page' : null}><${Icon} name=${ic} size=${20} /><span class="grow">${l}</span><span aria-hidden="true">›</span></a>`)}</nav>`}<//>`}`;
}
