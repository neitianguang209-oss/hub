# ハブ

自分用のハブアプリ(PWA・ビルド不要)。下のタブは ToDo → エンタメ → 健康 → 設定(v5、2026-12-03)。

- 公開先: https://neitianguang209-oss.github.io/hub/
- データの正本: Supabase `gzayrjlhruhvklsidraw` の `entame_works`(作品)・`entame_availability`(配信状況)・`entame_watch_log`(視聴記録)・`entame_availability_history`(配信の変化)
- 画面の入口: RPC `entame_api(合言葉, load|watch|set_status|pin|save_work|set_availability, 引数)`。表は公開キーから直接は読めない
- Muse の入口: Edge Function `muse-bridge` の `fn:"entame"` → DB関数 `entame_muse`(正本は `reading-log-app/edge/muse-bridge.ts`)
- ToDo タブ: 正本は `todo_tasks`(To Doリスト・作りたい/直したい・欲しいもの)。画面の入口は RPC `todo_api(合言葉, list|add|set, 引数)`。Muse は `muse-bridge` の `fn:"todo"`。DB は migration `todo_tasks_base`・`todo_cutover_planA` ほか
- ToDo タブのリスト: To Doリスト・掃除(くり返しは `todo_tasks.repeat_every/unit`、完了で次の回ができる)・作りたい/直したい・欲しいもの。就活は `todo_api` の `shukatsu`/`shukatsu_done`/`shukatsu_add`(正本は就活アプリ)
- v5 で増えたもの(`supabase/05_hub_v5.sql`):
  - `entame_works` に `poster_url`・`rating`(1〜5)・`comment`・`week_of`(今週見よう)。種類 `other`(恋リアは other＋ジャンル恋リアリティ)
  - `entame_service_plan`: 本人の契約期限(U-NEXT 無料期間 12/25 など)。「急ぎ」は契約期限と `ends_on` の近い順
  - `entame_api` に `rate`・`week`・`poster`・`plan`。`entame_muse` に `pin`(今月の5作品)・`ends`(配信終了日、https の出典必須)。元の関数は `*_core`
  - ToDo のリストに 食材・日用品
  - 健康 `hub_health`、通知の登録 `hub_push_subs`。画面の入口は RPC `hub_api(合言葉, health|health_set|push_sub|push_unsub, 引数)`
  - 通知: pg_cron `hub-push-morning`(毎朝 7:30)→ Edge Function `hub-push`(web-push)。VAPID の秘密鍵と呼び出し用の合言葉は Vault(`hub_vapid_private`・`hub_push_cron`)。公開鍵は `src/notify.js`
- ポスター: `tools/find-posters.py`(Wikipedia の画像。外れたものは手で消した)。画面の「画像を探す」でも取れる
- 構成の決まり: `supabase/`(適用した順のSQL)

## タブを足す

1. `src/<名前>/index.js` に画面の部品を作る
2. `src/main.js` の `TABS` に1行足す
3. `sw.js` の `APP_SHELL` にファイルを足し、`CACHE_NAME` の数字を上げる

## 決まりの置き場所

- 「今月見る5作品」の順番は `src/entame/logic.js` の `monthPicks` と DB の `entame_picks` の2か所。直すときは両方
- 確認: `preview_start` の `hub`(ポート5516)で `/.devdata/dev.html`(見本データ。公開しない)。`?today=2026-12-26` で日付を変えられる(localhost のみ)
- 週次バックアップは `app_backups_dump_part` の対象一覧と `backup-supabase.ps1` に追加済み

## iPhone に入れる

Safari で公開URLを開き(初回は `tools/copy-link.ps1` の合言葉入りリンク)、共有 →「ホーム画面に追加」。
