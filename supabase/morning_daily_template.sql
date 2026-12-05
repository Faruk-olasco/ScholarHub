-- ============================================================================
-- ScholarHub — Morning Daily CBT & Partner School Upload Template (WAT = +01)
-- ============================================================================
-- HOW THE 6 CATEGORIES WORK:
--   exam = 'JAMB'       (school = NULL)                      -> JAMB (UTME)
--   exam = 'WAEC'       (school = NULL)                      -> WAEC (SSCE)
--   exam = 'NECO'       (school = NULL)                      -> NECO (SSCE)
--   exam = 'POST_UTME'  (school = 'University of Ibadan (UI)') -> Post-UTME (grouped by institution!)
--   exam = 'UNIV'       (school = 'LAUTECH, Ogbomoso')       -> University CBT Test (grouped by university!)
--   exam = 'SCHOOL'     (school = 'Bright Stars College')    -> School CBT Test (grouped by school!)
--
-- ZERO MIX-UP RULE:
--   Every distinct `school` name gets its OWN folder/card inside Post-UTME,
--   University CBT Test, and School CBT Test! Keep the spelling of a school's
--   name identical across all its subjects so all its tests appear together.
--
-- OPTIONAL CLASS CODE (`access_code`):
--   - Leave `access_code = NULL` for FREE open tests.
--   - Or set e.g. `access_code = 'SS3B'` if a private school/lecturer wants ONLY
--     their own students with that code to start the test!
-- ============================================================================

begin;

-- Optional housekeeping: deletes expired CBT sessions older than 8 days
select purge_old_cbt();

-- ----------------------------------------------------------------------------
-- EXAMPLE 1: Daily General Exam (JAMB / WAEC / NECO -> school is NULL)
--            Set `leaderboard = true` ONLY on subjects you want to rank/reward!
-- ----------------------------------------------------------------------------
with new_sess as (
  insert into cbt_sessions (exam, school, access_code, subject, starts_at, duration_min, review_min, n_questions, leaderboard, active)
  values ('JAMB', NULL, NULL, 'Economics', '2026-11-29 09:00:00+01', 40, 30, 40, true, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Basic Economic Concepts', NULL::text, NULL::text,
     'Opportunity cost is defined as the _____ .',
     'money spent on goods', 'next best alternative forgone', 'total cost of production', 'market price of a commodity', 'B',
     'Opportunity cost is the real cost measured in terms of the next best alternative sacrificed.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

-- ----------------------------------------------------------------------------
-- EXAMPLE 2: University CBT Test (exam = 'UNIV', put exact University in `school`)
-- ----------------------------------------------------------------------------
with new_sess as (
  insert into cbt_sessions (exam, school, access_code, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('UNIV', 'University of Ibadan (UI)', NULL, 'GST 101 — Use of English', '2026-11-29 11:00:00+01', 35, 30, 30, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Grammar', NULL::text, NULL::text,
     'Neither the HOD nor the lecturers _____ present at the briefing.',
     'was', 'were', 'is', 'has been', 'B',
     'With ''neither...nor'', the verb agrees with the closer subject (''lecturers'', plural).')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

-- ----------------------------------------------------------------------------
-- EXAMPLE 3: School CBT Test (exam = 'SCHOOL', put exact School Name in `school`)
--            Set `access_code` to NULL (open) or e.g. 'SS2A' (code-protected)
-- ----------------------------------------------------------------------------
with new_sess as (
  insert into cbt_sessions (exam, school, access_code, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('SCHOOL', 'King''s Model College, Ibadan', NULL, 'SS2 Biology Continuous Assessment', '2026-11-29 14:00:00+01', 30, 30, 25, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Cell Biology', NULL::text, NULL::text,
     'Which organelle is responsible for aerobic respiration in cells?',
     'Ribosome', 'Mitochondrion', 'Chloroplast', 'Golgi body', 'B',
     'Mitochondria release energy (ATP) through cellular aerobic respiration.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

commit;
