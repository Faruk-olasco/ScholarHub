-- ============================================================================
-- ScholarHub Forum Upgrade: Compressed Question/Diagram Image Attachments
-- • Zero Front-Page Bloat: images live in `forum_media` (loaded only inside open threads)
-- • Hard Ceiling: max ~48 KB compressed image · capped at 250 newest images (~11 MB max = ~2% of DB)
-- • Instant Cleanup: auto-deletes unreferenced, reported (2 flags), & 14-day inactive images
-- ============================================================================

-- 1) Dedicated `forum_media` table + `media_id` foreign keys
create table if not exists forum_media (
  id         bigserial primary key,
  data_url   text not null check (
    char_length(data_url) between 64 and 68000
    and data_url ~ '^data:image/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$'
  ),
  created_at timestamptz not null default now()
);

alter table forum_topics
  add column if not exists media_id bigint references forum_media(id) on delete set null;

alter table forum_replies
  add column if not exists media_id bigint references forum_media(id) on delete set null;

alter table forum_media enable row level security;
revoke all on table forum_media from anon, authenticated;
grant select on table forum_media to anon, authenticated;

drop policy if exists "public read visible forum_media" on forum_media;
create policy "public read visible forum_media" on forum_media
  for select using (
    exists (select 1 from forum_topics  t where t.media_id = forum_media.id and t.hidden = false)
    or exists (select 1 from forum_replies r where r.media_id = forum_media.id and r.hidden = false)
  );

-- 2) Upgrade `forum_enforce_storage_cap()` to cap both threads AND images
create or replace function forum_enforce_storage_cap() returns void
language plpgsql security definer set search_path = public as $$
begin
  -- a) Delete unpinned topics with zero new replies for 14 days (cascades replies)
  delete from forum_topics
  where pinned = false
    and last_post_at < now() - interval '14 days';

  -- b) Hard ceiling: never exceed 250 unpinned topics
  delete from forum_topics
  where id in (
    select id
    from forum_topics
    where pinned = false
    order by last_post_at desc
    offset 250
  );

  -- c) Delete hidden/auto-moderated spam older than 24 hours
  delete from forum_topics  where hidden = true and created_at < now() - interval '24 hours';
  delete from forum_replies where hidden = true and created_at < now() - interval '24 hours';
  delete from forum_reports where created_at < now() - interval '14 days';

  -- d) Immediately purge any image whose post was deleted or hidden
  delete from forum_media m
  where not exists (select 1 from forum_topics  t where t.media_id = m.id and t.hidden = false)
    and not exists (select 1 from forum_replies r where r.media_id = m.id and r.hidden = false);

  -- e) Hard image ceiling: keep at most 250 newest images across the entire forum (~11 MB max forever)
  delete from forum_media
  where id in (
    select id
    from forum_media
    order by id desc
    offset 250
  );
end;
$$;

-- 3) Upgrade `forum_create_topic` to accept optional compressed `p_image`
drop function if exists forum_create_topic(text, text, text, text, text);
drop function if exists forum_create_topic(text, text, text, text, text, text);

create or replace function forum_create_topic(
  p_board       text,
  p_title       text,
  p_body        text,
  p_author_name text,
  p_device_id   text,
  p_image       text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_board  text := lower(btrim(coalesce(p_board, 'general')));
  v_title  text := regexp_replace(btrim(coalesce(p_title, '')), '\s+', ' ', 'g');
  v_body   text := btrim(coalesce(p_body, ''));
  v_author text := regexp_replace(btrim(coalesce(p_author_name, '')), '\s+', ' ', 'g');
  v_img    text := nullif(btrim(coalesce(p_image, '')), '');
  v_tag    text;
  v_err    text;
  v_recent int;
  v_mid    bigint := null;
  v_id     bigint;
begin
  if char_length(btrim(coalesce(p_device_id, ''))) < 4 then
    return jsonb_build_object('ok', false, 'error', 'Invalid device session.');
  end if;
  v_tag := forum_tag_of(p_device_id);

  if v_board not in ('scholarships', 'exams', 'campus', 'jobs_tech', 'lifestyle', 'sports', 'general') then
    v_board := 'general';
  end if;
  if char_length(v_author) < 2 or char_length(v_author) > 32 then
    return jsonb_build_object('ok', false, 'error', 'Please enter a display name between 2 and 32 characters.');
  end if;
  if char_length(v_title) < 6 or char_length(v_title) > 120 then
    return jsonb_build_object('ok', false, 'error', 'Topic title must be between 6 and 120 characters.');
  end if;
  if char_length(v_body) < (case when v_img is not null then 2 else 8 end) or char_length(v_body) > 1200 then
    return jsonb_build_object('ok', false, 'error', 'Opening post must be between 8 and 1,200 characters.');
  end if;

  if v_img is not null then
    if char_length(v_img) > 68000 or v_img !~ '^data:image/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$' then
      return jsonb_build_object('ok', false, 'error', 'Invalid or oversized image attachment.');
    end if;
  end if;

  v_err := coalesce(forum_clean_error(v_title), forum_clean_error(v_body), forum_clean_error(v_author));
  if v_err is not null then
    return jsonb_build_object('ok', false, 'error', v_err);
  end if;

  select count(*)::int into v_recent
  from forum_topics
  where author_tag = v_tag
    and created_at >= now() - interval '90 seconds';

  if v_recent > 0 then
    return jsonb_build_object('ok', false, 'error', 'Please wait 90 seconds before creating another topic.');
  end if;

  if v_img is not null then
    insert into forum_media (data_url) values (v_img) returning id into v_mid;
  end if;

  insert into forum_topics (board, title, body, author_name, author_tag, last_author, media_id)
  values (v_board, v_title, v_body, v_author, v_tag, v_author, v_mid)
  returning id into v_id;

  perform forum_enforce_storage_cap();

  return jsonb_build_object('ok', true, 'id', v_id, 'author_tag', v_tag, 'media_id', v_mid);
end;
$$;

grant execute on function forum_create_topic(text, text, text, text, text, text) to anon, authenticated;

-- 4) Upgrade `forum_add_reply` to accept optional compressed `p_image`
drop function if exists forum_add_reply(bigint, text, text, text);
drop function if exists forum_add_reply(bigint, text, text, text, text);

create or replace function forum_add_reply(
  p_topic_id    bigint,
  p_body        text,
  p_author_name text,
  p_device_id   text,
  p_image       text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_topic  forum_topics%rowtype;
  v_body   text := btrim(coalesce(p_body, ''));
  v_author text := regexp_replace(btrim(coalesce(p_author_name, '')), '\s+', ' ', 'g');
  v_img    text := nullif(btrim(coalesce(p_image, '')), '');
  v_tag    text;
  v_err    text;
  v_cnt    int;
  v_recent int;
  v_mid    bigint := null;
  v_id     bigint;
begin
  if char_length(btrim(coalesce(p_device_id, ''))) < 4 then
    return jsonb_build_object('ok', false, 'error', 'Invalid device session.');
  end if;
  v_tag := forum_tag_of(p_device_id);

  select * into v_topic from forum_topics where id = p_topic_id and hidden = false;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Topic not found or has been archived.');
  end if;

  if char_length(v_author) < 2 or char_length(v_author) > 32 then
    return jsonb_build_object('ok', false, 'error', 'Please enter a display name between 2 and 32 characters.');
  end if;
  if char_length(v_body) < 2 or char_length(v_body) > 800 then
    return jsonb_build_object('ok', false, 'error', 'Reply must be between 2 and 800 characters.');
  end if;

  if v_img is not null then
    if char_length(v_img) > 68000 or v_img !~ '^data:image/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$' then
      return jsonb_build_object('ok', false, 'error', 'Invalid or oversized image attachment.');
    end if;
  end if;

  v_err := coalesce(forum_clean_error(v_body), forum_clean_error(v_author));
  if v_err is not null then
    return jsonb_build_object('ok', false, 'error', v_err);
  end if;

  select count(*)::int into v_cnt
  from forum_replies
  where topic_id = v_topic.id and hidden = false;

  if v_cnt >= 80 then
    return jsonb_build_object('ok', false, 'error', 'This thread has reached the 80-comment limit! Start a "Part 2" topic to continue the discussion.');
  end if;

  select count(*)::int into v_recent
  from forum_replies
  where author_tag = v_tag
    and created_at >= now() - interval '10 seconds';

  if v_recent > 0 then
    return jsonb_build_object('ok', false, 'error', 'Please wait a few seconds before posting another comment.');
  end if;

  if v_img is not null then
    insert into forum_media (data_url) values (v_img) returning id into v_mid;
  end if;

  insert into forum_replies (topic_id, body, author_name, author_tag, media_id)
  values (v_topic.id, v_body, v_author, v_tag, v_mid)
  returning id into v_id;

  update forum_topics
  set replies_count = (select count(*)::int from forum_replies where topic_id = v_topic.id and hidden = false),
      last_post_at  = now(),
      last_author   = v_author
  where id = v_topic.id;

  perform forum_enforce_storage_cap();

  return jsonb_build_object('ok', true, 'id', v_id, 'author_tag', v_tag, 'media_id', v_mid);
end;
$$;

grant execute on function forum_add_reply(bigint, text, text, text, text) to anon, authenticated;

-- 5) Stricter image moderation: posts with an image auto-hide at 2 unique reports (and purge unlinked media immediately)
create or replace function forum_report(
  p_kind      text,
  p_id        bigint,
  p_device_id text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tag       text;
  v_cnt       int;
  v_has_media boolean := false;
  v_hide      boolean := false;
begin
  if p_kind not in ('topic', 'reply') or char_length(btrim(coalesce(p_device_id, ''))) < 4 then
    return jsonb_build_object('ok', false, 'error', 'Invalid report request.');
  end if;
  v_tag := forum_tag_of(p_device_id);

  insert into forum_reports (target_kind, target_id, reporter_tag)
  values (p_kind, p_id, v_tag)
  on conflict do nothing;

  select count(*)::int into v_cnt
  from forum_reports
  where target_kind = p_kind and target_id = p_id;

  if p_kind = 'topic' then
    select (media_id is not null) into v_has_media from forum_topics where id = p_id;
    v_hide := v_cnt >= (case when coalesce(v_has_media, false) then 2 else 3 end);
    update forum_topics
    set reports_count = v_cnt,
        hidden        = v_hide
    where id = p_id;
  else
    select (media_id is not null) into v_has_media from forum_replies where id = p_id;
    v_hide := v_cnt >= (case when coalesce(v_has_media, false) then 2 else 3 end);
    update forum_replies
    set reports_count = v_cnt,
        hidden        = v_hide
    where id = p_id;
  end if;

  if v_hide then
    perform forum_enforce_storage_cap();
  end if;

  return jsonb_build_object('ok', true, 'auto_hidden', v_hide);
end;
$$;

grant execute on function forum_report(text, bigint, text) to anon, authenticated;

-- 6) Ensure Admin delete also immediately purges unreferenced `forum_media`
create or replace function forum_admin_action(
  p_admin_pin text,
  p_action    text,
  p_id        bigint
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_real_pin text;
  v_tid      bigint;
begin
  select value into v_real_pin from app_settings where key = 'admin_pin';
  if v_real_pin is null or btrim(coalesce(p_admin_pin, '')) <> btrim(v_real_pin) then
    return jsonb_build_object('ok', false, 'error', 'Invalid Admin PIN.');
  end if;

  if p_action = 'delete_topic' then
    delete from forum_topics where id = p_id;
    perform forum_enforce_storage_cap();
  elsif p_action = 'delete_reply' then
    select topic_id into v_tid from forum_replies where id = p_id;
    delete from forum_replies where id = p_id;
    if v_tid is not null then
      update forum_topics
      set replies_count = (select count(*)::int from forum_replies where topic_id = v_tid and hidden = false)
      where id = v_tid;
    end if;
    perform forum_enforce_storage_cap();
  elsif p_action = 'pin_topic' then
    update forum_topics set pinned = true where id = p_id;
  elsif p_action = 'unpin_topic' then
    update forum_topics set pinned = false where id = p_id;
  else
    return jsonb_build_object('ok', false, 'error', 'Unknown admin action.');
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function forum_admin_action(text, text, bigint) to anon, authenticated;
