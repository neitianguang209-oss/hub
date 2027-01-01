# 進捗管理(旧ハブ)

自分用の進捗管理アプリ(PWA・ビルド不要)。v9(2026-12-11)。下のタブは ToDo → エンタメ → 健康 → 設定(v7、2026-12-07)。2026-12-07 に名前を「ハブ」から「進捗管理」に変えた(URL とフォルダ名・データの名前 hub_* はそのまま)。

- 公開先: https://neitianguang209-oss.github.io/hub/
- データの正本: Supabase `gzayrjlhruhvklsidraw` の `entame_works`(作品)・`entame_availability`(配信状況)・`entame_watch_log`(視聴記録)・`entame_availability_history`(配信の変化)
- 画面の入口: RPC `entame_api(合言葉, load|watch|set_status|pin|save_work|set_availability, 引数)`。表は公開キーから直接は読めない
- Muse の入口: Edge Function `muse-bridge` の `fn:"entame"` → DB関数 `entame_muse`(正本は `reading-log-app/edge/muse-bridge.ts`)
- ToDo タブ: 正本は `todo_tasks`(To Doリスト・作りたい/直したい・欲しいもの・掃除・食材・日用品・本)。画面の入口は RPC `todo_api(合言葉, list|add|set, 引数)`。Muse は `muse-bridge` の `fn:"todo"`。DB は migration `todo_tasks_base`・`todo_cutover_planA` ほか
- ToDo タブのリスト: To Doリスト・掃除(くり返しは `todo_tasks.repeat_every/unit`、完了で次の回ができる)・作りたい/直したい・欲しいもの。就活は `todo_api` の `shukatsu`/`shukatsu_done`/`shukatsu_add`(正本は就活アプリ)
- v5 で増えたもの(`supabase/05_hub_v5.sql`):
  - `entame_works` に `poster_url`・`rating`(1〜5)・`comment`・`week_of`(今週見よう)。種類 `other`(恋リアは other＋ジャンル恋リアリティ)
  - `entame_service_plan`: 本人の契約期限(U-NEXT 無料期間 12/25 など)。「急ぎ」は契約期限と `ends_on` の近い順
  - `entame_api` に `rate`・`week`・`poster`・`plan`。`entame_muse` に `pin`(今月の5作品)・`ends`(配信終了日、https の出典必須)。元の関数は `*_core`
  - ToDo のリストに 食材・日用品
  - 健康 `hub_health`、通知の登録 `hub_push_subs`。画面の入口は RPC `hub_api(合言葉, health|health_set|push_sub|push_unsub, 引数)`
  - 通知: pg_cron `hub-push-morning`(毎朝 7:30)→ Edge Function `hub-push`(web-push)。VAPID の秘密鍵と呼び出し用の合言葉は Vault(`hub_vapid_private`・`hub_push_cron`)。公開鍵は `src/notify.js`
- v6 で増えたもの(`supabase/06_hub_v6.sql`・`edge/hub-push.ts`):
  - 全端末共通の設定 `hub_prefs`(`todo_order` リストの並び、`notify_lists` 通知するリスト)。`hub_api` に `prefs`・`prefs_set`。画面は `src/prefs.js`
  - 通知はセクションごとに別の通知(題が ToDo／エンタメ／健康)。ToDo はリストごとに通知する・しない(未設定は掃除だけしない)。就活の締切(今日・明日)も入る
  - ToDo: 「きょう」の期限切れ・今日まで を押すとその一覧へ。リストの並べ替え(「並べ替え」ボタン)。買い物に 食材・日用品・欲しいもの をまとめた(データのリスト名はそのまま)。就活の行から マイページを開く・IDコピー(メモの中の URL・ID も拾う)
  - エンタメ: 作品一覧(探す＋種類。種類を押すと開く)→ 視聴中(大きいカード)→ 急ぎ → 今週見よう…の順
  - 健康: 週の帯(7マス・押すとその日を直す)・グラフ(歩数/睡眠/体重/筋トレ × 週/月/年)・振り返り(期間のまとめ・前との比べ・週ごと/月ごとの表)
  - 全体: まとまりはタップで開け閉め(`core.js` の `Fold`、開け閉めは端末ごとに覚える)。状態の色を統一(期限切れ=赤・今日=オレンジ・あと数日=黄、配信終了は「あと○日」の札)
  - Muse: `muse-bridge` に `fn:"health"`(list/set。体重・睡眠・筋トレ・歩数の取り込み)と `fn:"entame_poster"`(missing/set。表紙が無い作品だけ埋める)
- v7 で増えたもの(2026-12-07、`supabase/07_hub_v7.sql`):
  - 右下の「＋」(すばやく足す): 1行＝1件でまとめて足せる。期限(今日・明日・週末・来週・金曜・12/9・3日後)・くり返し(毎週・2週間ごと・毎月)・リスト(「食材:卵」)を文字から読む。書かなければ 前に同じ名前で足したリスト → よくある品名(食材・日用品) → 開いているリスト。読み取りは `src/todo/quick.js`
  - 押したらすぐ画面に出る(返事を待たない)。電波がないときは未送信の控え `src/outbox.js`(localStorage `hub:outbox`)にためて、つながった・画面に戻ったときに順番に送る。ToDo の足す/変更・健康の記録が対象(エンタメは通信が要る)
  - 編集画面は閉じると自動保存。期限はワンタップ(今日・明日・週末・来週)。別のリストへ移せる(`todo_set` の `list_name`)。くり返しは買い物以外のどのリストでも
  - 「きょう」: 今日やること(期限切れ・今日・掃除・就活)をその場で完了・「明日へ」。期限切れは全部明日へ回せる。ToDo の検索(虫めがね)
  - 買い物: 前に買ったものをワンタップで足し直せる。種類ごとに見出し
  - `#/todo/add`(すばやく足す)・`#/todo/shop`(買い物)・`#/todo/today` で直接開ける(manifest の shortcuts も同じ)
- v8 で増えたもの(2026-12-10、`supabase/08_entame_v8.sql`。エンタメの作り直し):
  - 上に「視聴中・今週見よう・気になる・見た」の切り替え＋種類(映画/ドラマ/アニメ/その他)。最後に開いたものを端末に覚える
  - 一覧の行の右で ワンタップ:「見始める」「今週」(しおり)「見た」。どれも取り消しつき
  - 視聴中は大きいカード: ＋1 見た・最後まで見た・続きメモ(`entame_works.progress_note`、`entame_api` の `progress`)
  - ★は0.5刻み(`rating` を numeric(2,1) に)。星の左半分で .5・なぞっても付く(`src/entame/stars.js`)。感想は複数行・閉じると保存(1000字まで)
  - 「見た」のあと 見た日を 今日/昨日/おととい/日付 で直せる(`entame_api` の `log_date`)
  - 「見た」画面は★と感想の一覧(見た順/★が高い順/感想あり・平均)。「今週見よう」は今週の進み・先週までの残り(今週も/外す)・入れる候補
- v9 で増えたもの(2026-12-11、`supabase/09_hub_v9.sql`):
  - 掃除: 完了にすると **やった日＋周期** で次回が自動で決まる(前からの仕組み `todo_repeat_after`)。画面は完了に `done_on`(やった日)を付けて送るので、電波がなくて後から送っても押した日で数える。詳しい画面で「きのう」「おととい」「日付」でも完了できる・「今回は飛ばす」
  - 掃除タブ: きれい度メーター(Tody 風。前回やった日〜次回の間でどこまで来たか)・家のきれい度%・場所ごと(題の言葉で分ける `src/todo/clean.js`)・やった記録
  - きょう: 今日の達成リング・何日つづけて終わらせたか
  - 健康: 今日の調子(気分1〜5、`hub_health.mood`)・ひとこと(`note`)・今週の目標(全端末共通 `hub_prefs.health_goals`)・気づき(睡眠と気分などの関係。データが少ないうちは出さない)
  - エンタメ: 気になるに「迷ったらこれ」・今年のまとめ(`src/entame/year.js`)
- ポスター: `tools/find-posters.py`(Wikipedia の画像。外れたものは手で消した)。画面の「画像を探す」でも取れる
- 構成の決まり: `supabase/`(適用した順のSQL)

- v15(2026-12-14): 勉強は別アプリ「まなび」(../manabi、リポジトリ neitianguang209-oss/manabi)へ独立。勉強タブは引っ越し案内だけ(2027-01 半ばに消してよい)。DB の study_* はそのまま

- v16(2026-12-14): 名前とアイコンは「進捗管理」のまま(一度「くらし」にしたが本人の希望で戻した)。下のボタンは きょう・リスト・買い物・掃除・設定(画面は URL の #/today・#/list・#/shop・#/clean、健康は #/health)。エンタメは別アプリ「みるもの」(../mirumono)へ独立。`src/entame/` は「配信終了が近い」を出すための読み込みと判定だけ残す(直すときは mirumono 側も)。エンタメの通知は sw.js が「みるもの」を開く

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

- v11(2026-12-13): 「勉強」タブ(`src/study/`)。表は study_subjects/study_marks/study_records、入口は RPC `study_api`(SQL は supabase/11)。章ごとの 読んだ・解いた、目標日までの日数とペース、過去問の正答率、毎日やる科目は続いた日数
- v12(2026-12-13): 勉強タブに「続きから」カード(`src/study/tracks.js`)。YouTube の再生リスト・本・過去問サイトの「次はここから」。「続きから」で次の動画を開いて時間を測り、スクショを Muse/Claude に送ると次へ進む(章の動画を見終えると「読んだ」)。表 study_tracks/study_track_logs、操作は study_track_apply(SQL は supabase/12)。再生リストの読み込みは Edge Function `study-playlist`(正本 edge/study-playlist.ts)。Muse は中継の `study`、claude.ai はスキル study-progress
- v13(2026-12-13): 勉強タブの上に「いまから勉強」(科目 → 動画・参考書・問題集・サイトを選んで始める)。YouTube の講座はアプリの中で再生(`src/study/player.js`、iframe API)。カードごとの倍速(study_tracks.speed)、1本終わると次へ自動、「閉じて記録」で 11〜15本目を見た・次は16本目(途中なら秒)と時間を記録。再生中にアプリが閉じられたら端末の控えから次に開いたとき記録。あとから同じ場所のスクショが来ても二重に数えない(SQL は supabase/13)
- v14(2026-12-13): アプリ内プレーヤーはやめた(広告が入る・本人は YouTube で見たい)。「続きから」はふつうのリンクで YouTube が開き、押すと時間を測る。カードに次の動画のリンクとコピー。倍速はリンクでは指定できないので YouTube 側で
- v10(2026-12-13): 買い物を 食材・日用品・本・欲しいもの の4つに(`todo_tasks.list_name` に「本」を追加。SQL は supabase/10)。各行の右に「消す」(状態=取り消し。記録は残り、直後なら下の「取り消し」で戻せる。就活の行には付けない=正本は就活アプリ)
- v17(2026-12-17): 「リスト」の「＋ 編集」で、タブを足す・しまう・並べ替える、下のボタン(買い物・掃除)を出す/しまう(`hub_prefs` の custom_lists・hidden_lists・hidden_tabs、SQL は supabase/14)。一覧の見出しは押すと開け閉め(`core.js` の `Group`)。就活は「期限ごと/会社ごと」。「きょう」の引っ越し案内と「配信終了が近い」は外した(エンタメは「みるもの」)

- v18(2026-12-21): 「きょう」の上に「朝のこと」(`src/todo/morning.js`)。筋トレは3パターンを順に回す(やった日だけ次へ・やると `hub_health` に15分で記録)、朝家事は曜日で今日の分だけ(チェックは翌日に消える。変えたいときは `hub_prefs.morning_chores`)、1捨て・洗濯の有無などは `todo_tasks` のリスト「朝」で期限が今日のものだけ出す(Muse が前の晩に書く。前日までの未完了は出さず、通知もしない)。状態は `hub_prefs.morning`。SQL は `supabase/15_hub_v18.sql`(適用済み)。洗濯は掃除リストに2日ごとで追加

- v20(2026-12-22、`supabase/16_hub_v20.sql`): 「きょう」を1画面に作り直し(`src/todo/today.js`)。予定(就活の面接・説明会は題名つき、ほかはカレンダーの時間と種類)→ 今日やること(To Do と就活をまとめて急ぎ順)→ 朝のこと(小さなマス、中身は「くわしく」)。下のボタンは きょう・To Do・就活・買い物・掃除(設定は右上の歯車。並びは `hub_prefs.bottom_tabs`、最大5つ)。一覧は1件1行、期限なしは「いつかやる」、足すのは右下の＋。就活タブは締切と予定を日付順、過ぎた締切は 出した/見送った/まだやる。DB は `hub_shukatsu_list` に events、`hub_shukatsu_set` に due・closed(元は `_core`)

- v21(2026-12-22): 朝のことは、済ませたらその場で消えて「済み◯件」に畳む(押すと戻せる・下の「取り消し」でも)。周期掃除は済んだ分も「今日は2件まで」に数え、終えても次が出てこない。忙しい日の家事も1つで終わり。期限の見せ方は `src/todo/upcoming.js` にまとめ、きょう・To Do・就活で共通: 7日先までは1日ずつ、その先は月ごとに「1/15(金)・あと24日」。きょうの「これから」には明日から2週間の件数つきカレンダー(押すとその日だけ・その日までのことを足せる)。DB の変更なし

- v22(2027-01-01、`supabase/17_hub_v22.sql`): 画面の部品と動きをそろえた。
  - 部品は `src/ui.js`(モーダル・パンくず・プルダウン・ラジオ・開け閉め・横送りカード・空/読み込み中/失敗)、動きは `src/motion.js`(端末の「視差効果を減らす」がオンなら全部止まる)、「戻る」は `src/nav.js`(開いた画面を上から1枚ずつ閉じる)。新しい画面もここの部品で作る
  - 右上の「≡」(`src/menu.js`): 全体と統計(`src/overview.js`)・完了したもの・健康・周期の設定・リストの編集(`src/todo/manage.js`)・通知・設定
  - きょう: 見出しの下に「期限切れ○」「朝のこと」の帯が付いてくる。期限切れは1件ずつ片づけるカード(`src/todo/detail.js` の `Sweep`)。朝のことは種類ごとの横送りカード
  - ToDo の優先度(`todo_tasks.priority` 高/低、ふつうは空)とサブ項目(`todo_tasks.subs` = `[{"t":題,"d":済み}]`、50件まで)。くり返しの次の回では未チェックに戻る
  - 絞り込み・並び・開け閉め・書きかけは端末に残る。絞り込みで期限切れが隠れるときは「ほかに期限切れ○件」を出す
  - 共通の小物は `src/todo/common.js`。`src/entame/` はもう読み込んでいない(ファイルだけ残す)
  - 戻し方: 画面は `git revert` で v21(2dd3c37)の中身へ。DB は欄が増えただけなので v21 のままでも動く(戻すなら `supabase/17_hub_v22_rollback.sql`。控えは `bak.todo_tasks_20270101`・`bak.todo_fn_20270101`)
- v23(2027-01-01): 「AIっぽさをなくす10ルール」で見た目と言葉を直した(機能・DB の変更なし)。
  - きょう: 見出しは日付と「残り○件」。赤は期限切れ(帯・札・下の数字)だけ。行は全体を押せて、右端に「›」
  - 窓の上に窓を重ねない: 消す・戻すの確認はその場(`Sure`)、くわしい設定は同じ窓の中で切り替え(`Pane`)。期限は詳細画面で変える
  - 掃除: きれい度の点数をやめ、「今日まで・今週・それ以降」。健康: 今日の気分 → 今週の平均 → 日ごとの記録 → 記録する の順(輪のグラフはやめた)
  - 読み込み中の枠は表示後と同じ行の高さ・行数(`useSeen` が前回の件数を覚える)。まだ読めていないときに「0件」「記録なし」と出さない
  - 影は ＋ボタン・プルダウン・お知らせだけ
  - 戻し方: タグ `before-10rules`(v22)の中身へ `git revert`
