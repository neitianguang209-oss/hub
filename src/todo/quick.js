// すばやく足すための読み取り(v7)。1行＝1件。
//   日付:「明日 レポート」「歯医者 12/9」「金曜まで 申し込み」「3日後 返信」など、行の頭か終わりにある言葉を期限にする
//   くり返し:「毎週」「2週間ごと」「毎月」「3か月ごと」
//   リスト:「食材:卵」「#日用品 シャンプー」のように頭に書くとそのリストへ。
//   書いていなければ、前に同じ名前で足したリスト → よくある品名(食材・日用品) → いま開いているリスト の順で決める
import { addDays, daysBetween } from '../core.js';

export const ADD_LISTS = ['To Doリスト', '掃除', '作りたい・直したい', '食材', '日用品', '本', '欲しいもの'];
export const LIST_SHORT = { 'To Doリスト': 'To Do', '作りたい・直したい': '作る・直す' };
// 自分で足したリスト(全端末共通の設定 custom_lists)
let custom = [];
export const setCustomLists = (a) => { custom = a; };
export const addLists = () => [...ADD_LISTS, ...custom];

const WDS = '日月火水木金土';
const wd = (s) => new Date(s + 'T00:00:00Z').getUTCDay();
// 次の○曜(今日が○曜なら今日)
const nextWd = (t, w) => addDays(t, (w - wd(t) + 7) % 7);
// 来週の○曜 = 次の月曜から始まる週の○曜
const nextWeekWd = (t, w) => { const mon = addDays(t, ((1 - wd(t) + 7) % 7) || 7); return addDays(mon, (w - 1 + 7) % 7); };

const DATE_WORDS = [
  [/今日|きょう|本日/, (t) => t],
  [/明日|あした|あす/, (t) => addDays(t, 1)],
  [/明後日|あさって/, (t) => addDays(t, 2)],
  [/今週末|週末|土日/, (t) => (wd(t) === 0 ? t : nextWd(t, 6))],
  [/来週/, (t) => nextWeekWd(t, 1)],
  [/来週の?([月火水木金土日])(?:曜日?)?/, (t, m) => nextWeekWd(t, WDS.indexOf(m[1]))],
  [/([月火水木金土日])曜日?/, (t, m) => nextWd(t, WDS.indexOf(m[1]))],
  [/(\d{1,2})[/／月](\d{1,2})日?/, (t, m) => {
    const mo = +m[1], d = +m[2];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
    let y = +t.slice(0, 4);
    let s = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (daysBetween(t, s) < -60) { y += 1; s = `${y}-${s.slice(5)}`; }
    return s;
  }],
  [/(\d{1,3})日後/, (t, m) => addDays(t, +m[1])],
  [/(\d{1,2})週間後/, (t, m) => addDays(t, 7 * +m[1])],
];
// 長い言葉から先に試す(「来週の金曜」を「来週」より先に)
const DATE_ORDER = [5, 7, 8, 9, 2, 0, 1, 3, 6, 4].map((i) => DATE_WORDS[i]);

const SEP = '[\\s　、,，:：]';
const TAIL = '(?:まで(?:に)?|中|に)?';
function takeDate(s, t) {
  for (const [re, f] of DATE_ORDER) {
    const src = re.source;
    // 行の頭(区切りか「まで」が続く)
    const head = new RegExp(`^(?:${src})(?:(?:まで(?:に)?|中に)${SEP}*|(?:中|に)?(?:${SEP}+|$))`);
    let m = s.match(head);
    if (!m) {
      // 行の終わり(前に区切り)
      const tail = new RegExp(`(?:^|${SEP}+)(?:${src})${TAIL}$`);
      m = s.match(tail);
    }
    if (m) {
      const inner = m[0].match(re);
      const d = f(t, inner);
      if (d) return { due: d, rest: (s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)).trim() };
    }
  }
  return { due: '', rest: s };
}

const REPEAT_RE = new RegExp(`(?:^|${SEP}+)(毎週|毎月|毎日|隔週|(\\d{1,2})\\s*(日|週間?|か月|ヶ月|カ月|ヵ月)(?:ごと|おき))(?=${SEP}|$)`);
function takeRepeat(s) {
  const m = s.match(REPEAT_RE);
  if (!m) return { repeat: '', rest: s };
  let r = '';
  if (m[1] === '毎週') r = '1:week';
  else if (m[1] === '毎月') r = '1:month';
  else if (m[1] === '毎日') r = '1:day';
  else if (m[1] === '隔週') r = '2:week';
  else r = `${+m[2]}:${m[3].startsWith('日') ? 'day' : m[3].startsWith('週') ? 'week' : 'month'}`;
  return { repeat: r, rest: (s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)).trim() };
}

const LIST_PREFIX = [
  [/^(?:食材|食べ物|食料)/, '食材'], [/^(?:日用品|消耗品)/, '日用品'], [/^(?:本|書籍)$/, '本'], [/^(?:欲しい(?:もの)?|ほしい(?:もの)?|買いたい)/, '欲しいもの'],
  [/^(?:掃除|そうじ)/, '掃除'], [/^(?:作りたい|直したい|作る|直す|アプリ)/, '作りたい・直したい'], [/^(?:to ?do|やること|タスク)/i, 'To Doリスト'],
];
function takeList(s) {
  const m = s.match(/^[#＃]?(\S+?)[:：]\s*|^[#＃](\S+)\s+/);
  if (!m) return { list: '', rest: s };
  const word = m[1] || m[2];
  const hit = custom.includes(word) ? [null, word] : LIST_PREFIX.find(([re]) => re.test(word));
  return hit ? { list: hit[1], rest: s.slice(m[0].length).trim() } : { list: '', rest: s };
}

// よくある品名(短い題のときだけ使う)
const FOOD = '卵 たまご 牛乳 豆乳 豆腐 納豆 肉 豚 鶏 ひき肉 挽肉 魚 鮭 さけ ツナ ハム ベーコン ウインナー ソーセージ チーズ ヨーグルト バター パン 食パン 米 ご飯 パスタ うどん そば ラーメン 野菜 キャベツ 玉ねぎ たまねぎ 玉葱 にんじん 人参 じゃがいも トマト きゅうり レタス もやし ねぎ ネギ ほうれん草 白菜 大根 なす ピーマン ブロッコリー きのこ しめじ えのき まいたけ 果物 バナナ りんご みかん いちご キウイ 醤油 しょうゆ 味噌 みそ 砂糖 塩 こしょう 胡椒 サラダ油 オリーブオイル マヨネーズ ケチャップ ソース だし ポン酢 麦茶 お茶 コーヒー 紅茶 ジュース 炭酸水 水 アイス お菓子 冷凍 餃子 カレー ルー 小麦粉 片栗粉 わかめ のり 海苔 キムチ'.split(' ');
const GOODS = 'シャンプー リンス コンディショナー トリートメント ボディソープ 石鹸 せっけん 洗剤 柔軟剤 漂白剤 ティッシュ トイレットペーパー キッチンペーパー ラップ アルミホイル ゴミ袋 ごみ袋 歯磨き 歯みがき 歯ブラシ 歯磨き粉 フロス 洗顔 化粧水 乳液 日焼け止め 綿棒 マスク 絆創膏 目薬 薬 電池 スポンジ ハンドソープ 生理用品 ナプキン カミソリ コットン 除菌 消臭 入浴剤 ハンガー 保湿 リップ コンタクト 洗浄液 ウェットティッシュ 芳香剤 クイックルワイパー'.split(' ');
const norm = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/[\s・、。,.!?()（）]/g, '');
const NF = FOOD.map(norm), NG = GOODS.map(norm);
export function guessShop(title) {
  const k = norm(title);
  // 「〜を考える」のような文は品名ではない。短い名詞だけ見る
  if (!k || k.length > 12 || /を|[るすうくつ]$/.test(k)) return '';
  if (NG.some((w) => k.includes(w))) return '日用品';
  if (NF.some((w) => k.includes(w))) return '食材';
  return '';
}

// 前に同じ名前で足したリスト(いちばん新しいもの)
export function learnedList(title, tasks) {
  const k = norm(title);
  if (!k) return '';
  const hit = tasks.filter((x) => norm(x.title) === k && addLists().includes(x.list))
    .sort((a, b) => String(b.completed_jst || '9').localeCompare(String(a.completed_jst || '9')))[0];
  return hit ? hit.list : '';
}

// 1行を読む。def は いま開いているリスト。force はチップで選んだリスト(全行に効く)
export function parseLine(line, t, { def = 'To Doリスト', force = '', tasks = [] } = {}) {
  let s = String(line || '').replace(/^[\s　・\-*●○□☐✓✔]+/, '').trim();
  if (!s) return null;
  const L = takeList(s); s = L.rest;
  const R = takeRepeat(s); s = R.rest;
  const D = takeDate(s, t); s = D.rest;
  const title = s.replace(/\s{2,}/g, ' ').trim();
  if (!title) return null;
  let list = force || L.list;
  let why = force ? '' : L.list ? '書いたリスト' : '';
  if (!list) { const l = learnedList(title, tasks); if (l) { list = l; why = '前と同じ'; } }
  if (!list && def !== '掃除' && /掃除|そうじ/.test(title) && !/掃除機$/.test(title) && (R.repeat || def === 'To Doリスト')) { list = '掃除'; why = '掃除の言葉'; }
  // 「本を買う：〜」「〜の本を買う」は本
  if (!list && def !== '作りたい・直したい' && /^本を買う|の本を買う/.test(title)) { list = '本'; why = '本を買う'; }
  if (!list && (def === 'To Doリスト' || ['食材', '日用品', '欲しいもの'].includes(def)) && !D.due && !R.repeat) {
    const g = guessShop(title);
    if (g) { list = g; why = 'よくある品名'; }
  }
  if (!list) list = def;
  return { title, list, due: D.due, repeat: R.repeat, why };
}

export function parseText(text, t, opt) {
  return String(text || '').split(/\r?\n/).map((l) => parseLine(l, t, opt)).filter(Boolean);
}

// 期限のすぐ選べるボタン
export function dueChoices(t) {
  return [['', 'なし'], [t, '今日'], [addDays(t, 1), '明日'], [wd(t) === 6 ? t : wd(t) === 0 ? t : nextWd(t, 6), '週末'], [nextWeekWd(t, 1), '来週']];
}
