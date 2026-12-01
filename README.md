# ハブ

自分用のハブアプリ(PWA・ビルド不要)。タブは「エンタメ共通知識リスト」と「ToDo」。

- 公開先: https://neitianguang209-oss.github.io/hub/
- データの正本: Supabase `gzayrjlhruhvklsidraw` の `entame_works`(作品)・`entame_availability`(配信状況)・`entame_watch_log`(視聴記録)・`entame_availability_history`(配信の変化)
- 画面の入口: RPC `entame_api(合言葉, load|watch|set_status|pin|save_work|set_availability, 引数)`。表は公開キーから直接は読めない
- Muse の入口: Edge Function `muse-bridge` の `fn:"entame"` → DB関数 `entame_muse`(正本は `reading-log-app/edge/muse-bridge.ts`)
- ToDo タブ: 正本は `todo_tasks`(To Doリスト・作りたい/直したい・欲しいもの)。画面の入口は RPC `todo_api(合言葉, list|add|set, 引数)`。Muse は `muse-bridge` の `fn:"todo"`。DB は migration `todo_tasks_base`・`todo_cutover_planA` ほか
- ToDo タブのリスト: To Doリスト・掃除(くり返しは `todo_tasks.repeat_every/unit`、完了で次の回ができる)・作りたい/直したい・欲しいもの。就活は `todo_api` の `shukatsu`/`shukatsu_done`/`shukatsu_add`(正本は就活アプリ)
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
