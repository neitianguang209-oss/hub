-- v18(2026-12-21): 「きょう」の朝ルーティン。1捨て・洗濯の有無など、日付で消えるものの置き場「朝」リストを足す
-- 「朝」は due_date=その日の分だけ画面に出す(前日以前の未完了は出さない・催促もしない)。Muse が前夜に翌日分を書く
create or replace function todo_list_names() returns text[] language sql stable security definer set search_path to 'public' as $$
  select array['To Doリスト','作りたい・直したい','欲しいもの','掃除','食材','日用品','本','朝']
    || coalesce((select array_agg(e) from hub_prefs h, jsonb_array_elements_text(case when jsonb_typeof(h.value)='array' then h.value else '[]'::jsonb end) e
                  where h.key = 'custom_lists' and char_length(btrim(e)) between 1 and 20), '{}'::text[])
$$;
revoke all on function todo_list_names() from public, anon, authenticated;

-- 朝の通知は送らない(未完了の催促はしない)
update hub_prefs set value = coalesce(value, '{}'::jsonb) || '{"朝": false}'::jsonb, updated_at = now() where key = 'notify_lists';

-- 洗濯(2日に1回)を掃除リストへ。完了でやった日から2日後に次回ができる
select todo_add('{"list_name":"掃除","title":"洗濯","due":"2026-12-21","repeat_every":2,"repeat_unit":"day","force":"true"}'::jsonb, '本人');
