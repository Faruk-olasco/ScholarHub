-- ============================================================================
-- ScholarHub Forum Upgrade: Add "Lifestyle & Wellness" Board (🌿 lifestyle)
-- 100% Google Play & AdMob safe · Zero-downtime · Zero DB bloat
-- ============================================================================

-- 1) Update `forum_topics.board` CHECK constraint to include 'lifestyle'
do $$
declare
  r record;
begin
  for r in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    where t.relname = 'forum_topics'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%scholarships%'
  loop
    execute format('alter table forum_topics drop constraint %I', r.conname);
  end loop;
end $$;

alter table forum_topics
  add constraint forum_topics_board_check
  check (board in ('scholarships', 'exams', 'campus', 'jobs_tech', 'lifestyle', 'sports', 'general'));

-- 2) Server-side content safety filter (keeps spam/scams/controlled substances out quietly)
create or replace function forum_clean_error(p_text text) returns text
language plpgsql immutable as $$
declare
  v_low text := lower(coalesce(p_text, ''));
begin
  if v_low ~ '(chat\.whatsapp\.com|wa\.me/[0-9]|t\.me/|telegram\.me/)' then
    return 'External WhatsApp or Telegram invite links are not allowed to protect members from scams.';
  end if;
  if v_low ~ '(jamb\s*runz|jamb\s*runs|waec\s*expo|neco\s*expo|waec\s*runz|live\s*questions\s*and\s*answers|exam\s*malpractice)' then
    return 'Exam malpractice or "expo/runz" posts are strictly prohibited on ScholarHub.';
  end if;
  if v_low ~ '(fixed\s*odds|sure\s*odds|double\s*your\s*money|investment\s*ponzi|crypto\s*flip|dm\s*for\s*hookup|porn|xxx|buy\s*tramadol|buy\s*codeine|organ\s*harvest|sell\s*kidney)' then
    return 'Spam, betting promotions, prohibited substance sales, and adult content are not permitted.';
  end if;
  return null;
end;
$$;

-- 3) Update `forum_create_topic` RPC to allow `p_board = 'lifestyle'`
create or replace function forum_create_topic(
  p_board       text,
  p_title       text,
  p_body        text,
  p_author_name text,
  p_device_id   text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_board  text := lower(btrim(coalesce(p_board, 'general')));
  v_title  text := regexp_replace(btrim(coalesce(p_title, '')), '\s+', ' ', 'g');
  v_body   text := btrim(coalesce(p_body, ''));
  v_author text := regexp_replace(btrim(coalesce(p_author_name, '')), '\s+', ' ', 'g');
  v_tag    text;
  v_err    text;
  v_recent int;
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
  if char_length(v_body) < 8 or char_length(v_body) > 1200 then
    return jsonb_build_object('ok', false, 'error', 'Opening post must be between 8 and 1,200 characters.');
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

  insert into forum_topics (board, title, body, author_name, author_tag, last_author)
  values (v_board, v_title, v_body, v_author, v_tag, v_author)
  returning id into v_id;

  perform forum_enforce_storage_cap();

  return jsonb_build_object('ok', true, 'id', v_id, 'author_tag', v_tag);
end;
$$;

grant execute on function forum_create_topic(text, text, text, text, text) to anon, authenticated;

-- 4) Seed a welcoming starter discussion in Lifestyle & Wellness
do $$
declare
  v_tid bigint;
begin
  if not exists (select 1 from forum_topics where board = 'lifestyle') then
    insert into forum_topics (board, title, body, author_name, author_tag, pinned, likes_count, replies_count, last_author)
    values (
      'lifestyle',
      'Student Lifestyle & Daily Balance: Rest, Budget Meals, Fitness & Staying Productive',
      'Juggling lectures, night study, and daily routines takes smart habits! How do you structure your sleep schedule, cook quick affordable meals on a student budget, stay active, and avoid study burnout? Share your favorite lifestyle and daily routine tips below!',
      'Tolu_Lifestyle',
      'u_seed0010',
      false,
      8,
      1,
      'Ada_Fitness'
    ) returning id into v_tid;

    insert into forum_replies (topic_id, body, author_name, author_tag, likes_count)
    values (
      v_tid,
      'Taking a 20-minute screen break every hour, drinking plenty of water, and prepping weekend stews in batches changed my whole semester routine!',
      'Ada_Fitness',
      'u_seed0011',
      4
    );
  end if;
end $$;
