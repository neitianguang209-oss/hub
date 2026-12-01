// 線の絵(絵文字は使わない)。色はまわりの文字色
import { html } from './core.js';

const P = {
  film: 'M4 5h16v14H4zM4 9h16M8 5v14M16 5v14',
  check: 'M4 4h16v16H4zM8 12.5l3 3 5.5-6.5',
  gear: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 4.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM8 14.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z',
  reload: 'M19 12a7 7 0 1 1-2.1-5M17 3v4.5h-4.5',
  filter: 'M4 6h16M7 12h10M10 18h4',
  pin: 'M9 4h6l-1 6 3 3v2H7v-2l3-3zM12 15v6',
  plus: 'M12 5v14M5 12h14',
  right: 'M9 5l7 7-7 7',
};

export const Icon = ({ name, size = 22 }) => html`<svg class="ic" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true"><path d=${P[name]} /></svg>`;
