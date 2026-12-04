-- ============================================================================
-- ScholarHub — Reusable Template for Adding a School's Passworded CBT Subjects
-- How to use whenever a school books assessments with you:
--   1. Replace 'Bright Future College' with the exact School Name (same across all subjects).
--   2. Set each subject's Class Password in `access_code` (e.g. 'BFC-MATH-204').
--      (PostgreSQL automatically moves it into the private lock vault!)
--   3. Keep `delay_result = false` so students see their score + corrections immediately
--      (or set `true` ONLY if the school asks to hold scores until later).
--   4. `starts_at` opens a 3-hour window for students to begin; their `duration_min` timer
--      starts individually when they tap Start, and they may finish after the shared window closes.
--   5. At the bottom, set ONE School-Wide Teacher PIN (e.g. 'BFC-TEACH-8841')
--      and send the school:
--        • Student Link: https://scholarhub.smartaiintel.com/app/?cbt=SCHOOL&school=Bright%20Future%20College
--        • Teacher Link: https://scholarhub.smartaiintel.com/results/   (PIN: BFC-TEACH-8841)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- SUBJECT 1: e.g. SS2 Mathematics Continuous Assessment
-- ----------------------------------------------------------------------------
with new_sess as (
  insert into cbt_sessions (
    exam, school, access_code, subject, starts_at, duration_min, review_min, n_questions, leaderboard, delay_result, active
  )
  values (
    'SCHOOL',
    'Bright Future College',              -- Exact School Name
    'BFC-MATH-204',                       -- Student Class Password (case-insensitive)
    'SS2 Mathematics — First Term Test',  -- Subject & Class Title
    '2026-12-05 10:00:00+01',             -- Start Date & Time (Nigeria WAT = +01)
    40,                                   -- Duration in minutes
    45,                                   -- Correction review window in minutes
    30,                                   -- Number of questions served to each student
    false,                                -- false = private to Teacher Score Sheet; true = also show Top 10 Leaderboard
    false,                                -- false = students see score + corrections immediately (default); true = hold until released
    true
  )
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Algebra',  NULL::text, NULL::text, 'If 3x + 4 = 19, find x.', '3', '5', '7', '15', 'B', '3x = 15, so x = 5.'),
    ('Geometry', NULL,       NULL,       'Find the interior angle sum of a pentagon.', '360°', '540°', '720°', '900°', 'B', '(5 − 2) × 180° = 540°.')
    -- Paste the remaining questions here in the exact same ('Topic', NULL, NULL, 'Question...', 'A', 'B', 'C', 'D', 'Ans', 'Explanation') format!
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);


-- ----------------------------------------------------------------------------
-- TEACHER SCORE SHEET PIN (Covers ALL subjects of this school for 14 days!)
-- ----------------------------------------------------------------------------
insert into cbt_teacher_pins (pin, exam, school, session_id, teacher_name, active)
values (
  'BFC-TEACH-8841',                       -- Give this PIN to the Principal / Teacher
  'SCHOOL',
  'Bright Future College',                -- Must match the exact School Name above
  null,                                   -- null = sees ALL subjects for this school!
  'Principal / Exam Officer',
  true
)
on conflict (pin) do update
  set exam         = excluded.exam,
      school       = excluded.school,
      session_id   = excluded.session_id,
      teacher_name = excluded.teacher_name,
      active       = true;

commit;
