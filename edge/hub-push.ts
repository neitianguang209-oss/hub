// ハブの朝の通知。pg_cron(hub-push-morning)が毎朝 7:30 JST に呼ぶ。
// 合図(x-hub-push)が Vault の hub_push_cron と合うときだけ動く(確かめは DB 関数 hub_push_job が行う)
// v2(2026-12-04): どこからの通知か分かるように、セクション(ToDo・エンタメ・健康)ごとに別の通知で送る。
//   ToDo はリストごとに通知する・しないを選べる(hub_prefs の notify_lists。未設定は掃除だけ通知しない)
// 正本: hub/edge/hub-push.ts(Supabase へは MCP の deploy で上げる)
import webpush from 'npm:web-push@3.6.7';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SR = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const VAPID_PUBLIC = 'BEnjTiefjD90bvuBP3npAKUZzclRv8XmLKRIxTfAOt8KlcDi1UQIT1HZ3OQalLbbxGuxAHAn6HtZkm9H7cTFMI8';
const DEFAULT_OFF = ['掃除'];
const SHORT: Record<string, string> = { 'To Doリスト': 'To Do', '作りたい・直したい': '作る・直す' };

const rpc = async (fn: string, body: unknown) => {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SR, Authorization: `Bearer ${SR}` },
    body: JSON.stringify(body),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(t);
  return t ? JSON.parse(t) : null;
};

// deno-lint-ignore no-explicit-any
type Any = any;

// ToDo の本文(リストごとに1行)。通知しないリストは入れない
function todoBody(d: Any, on: (l: string) => boolean) {
  const lines: string[] = [];
  const j = d.jobs || {};
  if (on('就活') && (j.today || j.tomorrow)) {
    lines.push('就活：' + [j.today ? `今日まで${j.today}件(${j.one_today}${j.today > 1 ? 'ほか' : ''})` : '', j.tomorrow ? `明日まで${j.tomorrow}件` : ''].filter(Boolean).join('・'));
  }
  for (const x of d.lists || []) {
    if (!on(x.list)) continue;
    const parts = [x.late ? `期限切れ${x.late}件` : '', x.today ? `今日まで${x.today}件${x.list === '掃除' ? '' : `(${x.one}${x.today > 1 ? 'ほか' : ''})`}` : ''].filter(Boolean);
    if (parts.length) lines.push(`${SHORT[x.list] || x.list}：${parts.join('・')}`);
  }
  return lines.join('\n');
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method', { status: 405 });
  const secret = req.headers.get('x-hub-push') || '';
  let job;
  try { job = await rpc('hub_push_job', { p_secret: secret }); } catch { return new Response('forbidden', { status: 403 }); }
  webpush.setVapidDetails('https://neitianguang209-oss.github.io/hub/', VAPID_PUBLIC, job.vapid_private);
  const d = job.digest || {};
  const nl: Record<string, boolean> = job.notify_lists || {};
  const on = (l: string) => (l in nl ? nl[l] !== false : !DEFAULT_OFF.includes(l));
  const sections: [string, string, string][] = [
    ['todo', 'ToDo', todoBody(d, on)],
    ['entame', 'エンタメ', d.entame || ''],
    ['health', '健康', d.health || ''],
  ];
  let sent = 0, skipped = 0, failed = 0;
  for (const s of job.subs) {
    const p = s.prefs || {};
    const msgs = sections.filter(([k, , body]) => p[k] !== false && body);
    if (!msgs.length) { skipped++; continue; }
    let err: Any = null;
    for (const [k, title, body] of msgs) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify({ title, body, url: `./#/${k}`, tag: `hub-${k}` }), { TTL: 6 * 3600, urgency: 'normal' });
      } catch (e) { err = e; break; }
    }
    if (!err) {
      await rpc('hub_push_result', { p_secret: secret, p_endpoint: s.endpoint, p_error: null, p_gone: false });
      sent++;
    } else {
      const code = (err as { statusCode?: number }).statusCode;
      await rpc('hub_push_result', { p_secret: secret, p_endpoint: s.endpoint, p_error: String((err as Error).message || err).slice(0, 300), p_gone: code === 404 || code === 410 }).catch(() => {});
      failed++;
    }
  }
  return new Response(JSON.stringify({ sent, skipped, failed }), { headers: { 'Content-Type': 'application/json' } });
});
