// 掃除(v9): 「やった日から周期を数えて次回を決める」の計算と、きれい度メーター(Tody 風)・場所ごとの分け方
// 次回の日付はサーバー(todo_repeat_after)が「やった日＋周期」で作る。画面ではその見込みを先に出すだけ
import { addDays, daysBetween } from '../core.js';

const UNIT_DAYS = { day: 1, week: 7, month: 30.44 };
export const intervalDays = (x) => (x.repeat_every ? Math.round(x.repeat_every * (UNIT_DAYS[x.repeat_unit] || 7)) : null);

// やった日＋周期(月はカレンダーどおり。1/31＋1か月→2/28)
export function nextAfter(x, doneOn) {
  if (!x.repeat_every) return null;
  if (x.repeat_unit === 'day') return addDays(doneOn, x.repeat_every);
  if (x.repeat_unit === 'week') return addDays(doneOn, 7 * x.repeat_every);
  const y = +doneOn.slice(0, 4), m = +doneOn.slice(5, 7) - 1 + x.repeat_every, d = +doneOn.slice(8, 10);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10);
}
export const everyJa = (x) => (!x.repeat_every ? '' : x.repeat_every === 1 ? { day: '毎日', week: '毎週', month: '毎月' }[x.repeat_unit]
  : `${x.repeat_every}${{ day: '日', week: '週間', month: 'か月' }[x.repeat_unit]}ごと`);
export const laterJa = (x) => (!x.repeat_every ? '' : `${x.repeat_every}${{ day: '日', week: '週間', month: 'か月' }[x.repeat_unit]}後`);

// 前にやった日: 同じ題の完了のうちいちばん新しいもの
export function lastDoneMap(tasks) {
  const m = new Map();
  tasks.forEach((x) => {
    if (x.list !== '掃除' || x.status !== '完了' || !x.completed_jst) return;
    const d = x.completed_jst.slice(0, 10);
    if (!m.has(x.title) || m.get(x.title) < d) m.set(x.title, d);
  });
  return m;
}

// よごれ具合 0(やったばかり)〜1(次回の日)〜(過ぎるほど大きい)
export function dirt(x, t, last) {
  const iv = intervalDays(x);
  if (!x.due) return 0;
  if (!iv) return daysBetween(t, x.due) <= 0 ? 1 : 0.3;
  const from = last && last <= t ? last : addDays(x.due, -iv);
  return Math.max(0, daysBetween(from, t) / Math.max(1, daysBetween(from, x.due)));
}
export const dirtLevel = (r) => (r >= 1 ? 'late' : r >= 0.85 ? 'today' : r >= 0.6 ? 'tmr' : 'ok');
export const DIRT_JA = { late: 'やりどき', today: 'そろそろ', tmr: 'まだ大丈夫', ok: 'きれい' };

// 場所: 題の言葉から分ける(当てはまらなければ「そのほか」)
export const AREAS = [
  ['キッチン', /キッチン|台所|コンロ|シンク|レンジ|冷蔵庫|換気扇|浄水|ポット|食洗|排水/],
  ['お風呂・洗面', /風呂|浴|洗面|洗濯機|歯ブラシ|ドライヤー|スポンジ/],
  ['トイレ', /トイレ|便/],
  ['寝室・布団', /シーツ|布団|枕|カバー|寝/],
  ['リビング・部屋', /リビング|テレビ|机|床|窓|エアコン|掃除機|ゴミ箱|棚|カーテン|フィルター/],
  ['玄関', /玄関|靴/],
];
export const areaOf = (title) => (AREAS.find(([, re]) => re.test(title)) || ['そのほか'])[0];
export const AREA_ORDER = [...AREAS.map(([a]) => a), 'そのほか'];
