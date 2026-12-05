-- ============================================================================
-- ScholarHub — CBT Upgrade: Post-UTME + University CBT + School CBT
-- Paste into Supabase → SQL Editor → Run (100% safe, keeps your JAMB/WAEC/NECO!)
--
-- What this adds:
--   1. Adds `school` and optional `access_code` columns to `cbt_sessions`
--      (and `school` to `cbt_notices`) so every university or secondary school
--      appears under its OWN card and never mixes up with another school!
--   2. Updates the `exam` constraint to allow all 6 categories:
--      'JAMB' | 'WAEC' | 'NECO' | 'POST_UTME' | 'UNIV' | 'SCHOOL'
--   3. Adds `cbt_now` server-clock view so even phones with wrong time/date
--      sync accurately to Supabase's clock.
--   4. Adds starter Post-UTME sessions + sample University CBT & School CBT
--      sessions (which you can edit or delete anytime in Table Editor).
-- ============================================================================

begin;

-- 1) Add `school` and optional `access_code` columns cleanly
alter table cbt_sessions add column if not exists school text;
alter table cbt_sessions add column if not exists access_code text;
alter table cbt_notices  add column if not exists school text;

create index if not exists cbt_sessions_school_idx
  on cbt_sessions (exam, school, starts_at);

-- 2) Allow all 6 exam categories in cbt_sessions
alter table cbt_sessions drop constraint if exists cbt_sessions_exam_check;
alter table cbt_sessions add constraint cbt_sessions_exam_check
  check (exam in ('JAMB', 'WAEC', 'NECO', 'POST_UTME', 'UNIV', 'SCHOOL'));

-- 3) Server clock view (keeps countdowns accurate even when a student's phone clock is wrong)
create or replace view cbt_now as
  select now() as t;
grant select on cbt_now to anon, authenticated;

-- 4) Category notices for Post-UTME, University CBT & School CBT (idempotent)
delete from cbt_notices where exam in ('POST_UTME', 'UNIV', 'SCHOOL') or exam is null;

insert into cbt_notices (exam, school, body, active) values
  (null,        null, 'Free CBT practice runs daily across JAMB, WAEC, NECO, Post-UTME, University CBT and School CBT. Select your exam or institution above.', true),
  ('POST_UTME', null, 'Select your target University, Polytechnic or College below to practise its scheduled Post-UTME screening test.', true),
  ('UNIV',      null, 'Select your University below to take your scheduled GST, faculty or departmental CBT test. Each university''s tests are kept strictly separate.', true),
  ('SCHOOL',    null, 'Select your School below to take your scheduled student test or continuous assessment. Each school''s tests are kept strictly separate.', true);

-- Remove only previous starter rows for POST_UTME / UNIV / SCHOOL if re-running this script
delete from cbt_sessions where exam in ('POST_UTME', 'UNIV', 'SCHOOL');

-- ============================================================================
-- 5) POST-UTME Sessions (Separated by Institution Name)
-- ============================================================================

-- 5A) University of Ibadan (UI) — LIVE NOW for 90 mins
with new_sess as (
  insert into cbt_sessions (exam, school, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('POST_UTME', 'University of Ibadan (UI)', 'Post-UTME General Screening', date_trunc('minute', now()) - interval '1 minute', 90, 45, 8, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Lexis and structure', NULL::text, NULL::text, 'Neither the lecturer nor the students _____ informed about the venue change.', 'was', 'were', 'is', 'has been', 'B', 'With ''neither...nor'', the verb agrees with the nearer subject (''students'', plural), so ''were'' is correct.'),
    ('Synonyms and Antonyms', NULL, NULL, 'Choose the option NEAREST in meaning to CANDID: She gave a CANDID assessment of the project.', 'Frank', 'Timid', 'Vague', 'Hostile', 'A', '''Candid'' means honest, open, and frank.'),
    ('Algebra', NULL, NULL, 'If 2x + y = 9 and x − y = 3, find the value of x + y.', '5', '6', '7', '8', 'A', 'Add the two equations: 3x = 12 => x = 4. From x − y = 3, y = 1. Therefore x + y = 4 + 1 = 5.'),
    ('Indices and logarithms', NULL, NULL, 'Evaluate log₁₀ 25 + log₁₀ 4.', '1', '2', '3', '10', 'B', 'log₁₀ 25 + log₁₀ 4 = log₁₀(25 × 4) = log₁₀ 100 = 2.'),
    ('Motion and Mechanics', NULL, NULL, 'A body starts from rest and accelerates uniformly at 4 m/s² for 5 s. Find its final velocity.', '10 m/s', '15 m/s', '20 m/s', '25 m/s', 'C', 'v = u + at = 0 + 4 × 5 = 20 m/s.'),
    ('Stoichiometry and Mole Concept', NULL, NULL, 'What is the relative molecular mass of CaCO₃? (Ca = 40, C = 12, O = 16)', '68', '84', '100', '116', 'C', '40 + 12 + 3(16) = 40 + 12 + 48 = 100.'),
    ('Cell Biology', NULL, NULL, 'Which organelle is the site of protein synthesis in a living cell?', 'Ribosome', 'Vacuole', 'Lysosome', 'Centriole', 'A', 'Ribosomes assemble amino acids into proteins.'),
    ('Oral English', NULL, NULL, 'Choose the word that contains a silent ''k'':', 'Kettle', 'Knowledge', 'Market', 'Basket', 'B', 'In ''knowledge'', the initial ''k'' before ''n'' is silent.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

-- 5B) University of Lagos (UNILAG) — Scheduled for 12:00 PM (2026-11-28)
with new_sess as (
  insert into cbt_sessions (exam, school, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('POST_UTME', 'University of Lagos (UNILAG)', 'Post-UTME English, Maths & General Paper', '2026-11-28 12:00:00+01', 30, 30, 8, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Lexis and structure', NULL::text, NULL::text, 'One of the applicants _____ shortlisted for the final interview yesterday.', 'were', 'are', 'was', 'have been', 'C', 'The subject is ''One'' (singular), so it takes the singular past verb ''was''.'),
    ('Statistics and Probability', NULL, NULL, 'Find the median of the numbers 9, 3, 7, 12, 5, 11, 8.', '7', '8', '9', '11', 'B', 'Ordered: 3, 5, 7, 8, 9, 11, 12. The middle (4th) value is 8.'),
    ('Algebra', NULL, NULL, 'Factorise completely: x² − 9.', '(x − 3)²', '(x + 3)²', '(x − 3)(x + 3)', 'x(x − 9)', 'C', 'Difference of two squares: a² − b² = (a − b)(a + b), so x² − 3² = (x − 3)(x + 3).'),
    ('Basic Economic Concepts', NULL, NULL, 'The headquarters of ECOWAS is currently located in _____ .', 'Lagos', 'Accra', 'Abuja', 'Dakar', 'C', 'Although founded by the Treaty of Lagos (1975), the ECOWAS Commission headquarters is in Abuja.'),
    ('Constitutions and Citizenship', NULL, NULL, 'How many Senators represent each state of the Federation in Nigeria''s National Assembly?', '2', '3', '4', '5', 'B', 'Each of the 36 states elects 3 Senators (plus 1 for the FCT = 109 Senators).'),
    ('Geometry', NULL, NULL, 'Each exterior angle of a regular polygon is 45°. How many sides has the polygon?', '6', '8', '9', '10', 'B', 'Sum of exterior angles = 360°, so number of sides n = 360° / 45° = 8 (octagon).'),
    ('Synonyms and Antonyms', NULL, NULL, 'Choose the option OPPOSITE in meaning to MANDATORY:', 'Compulsory', 'Optional', 'Necessary', 'Urgent', 'B', '''Mandatory'' means compulsory; its opposite is ''optional''.'),
    ('Number bases', NULL, NULL, 'Express 19₁₀ as a binary (base 2) number.', '10001₂', '10011₂', '10101₂', '11001₂', 'B', '19 = 16 + 2 + 1 = 1(2⁴) + 0(2³) + 0(2²) + 1(2¹) + 1(2⁰) = 10011₂.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

-- 5C) Obafemi Awolowo University (OAU) — Scheduled for 4:00 PM (2026-11-28)
with new_sess as (
  insert into cbt_sessions (exam, school, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('POST_UTME', 'Obafemi Awolowo University (OAU)', 'OAU Post-UTME Aptitude & Use of English', '2026-11-28 16:00:00+01', 35, 30, 6, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Lexis and structure', NULL::text, NULL::text, 'No sooner had the rain stopped _____ the football match resumed.', 'when', 'than', 'then', 'that', 'B', '''No sooner'' is always followed by ''than''.'),
    ('Idioms and Figurative Usage', NULL, NULL, 'To ''let the cat out of the bag'' means to _____ .', 'free a trapped pet', 'reveal a secret unintentionally', 'abandon a difficult task', 'start a loud argument', 'B', '''Let the cat out of the bag'' means to disclose a secret.'),
    ('Trigonometry', NULL, NULL, 'If tan θ = 3/4 for an acute angle θ, find sin θ.', '3/5', '4/5', '5/3', '3/7', 'A', 'By Pythagoras, hypotenuse = √(3² + 4²) = 5, so sin θ = opposite / hypotenuse = 3/5.'),
    ('Acids, Bases and Salts', NULL, NULL, 'Which indicator turns pink in an alkaline (basic) solution and colourless in an acidic solution?', 'Methyl orange', 'Litmus', 'Phenolphthalein', 'Universal indicator', 'C', 'Phenolphthalein is colourless in acid and pink in alkali.'),
    ('Electricity and Magnetism', NULL, NULL, 'A 60 W electric bulb is switched on for 5 hours. How much electrical energy in kWh is consumed?', '0.12 kWh', '0.30 kWh', '3.00 kWh', '12.0 kWh', 'B', 'Energy = 60 W × 5 h = 300 Wh = 0.30 kWh.'),
    ('Figures of Speech', NULL, NULL, '''The wind whispered secrets through the palm trees'' is an example of _____ .', 'simile', 'personification', 'oxymoron', 'litotes', 'B', 'Giving the wind the human action of whispering is personification.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

-- ============================================================================
-- 6) UNIVERSITY CBT TEST — Demo Sessions (Delete or replace anytime in Table Editor!)
-- ============================================================================

with new_sess as (
  insert into cbt_sessions (exam, school, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('UNIV', 'ScholarHub Demo University', 'GST 101 — Use of English & Communication Skills', date_trunc('minute', now()) - interval '1 minute', 90, 45, 6, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Study Skills', NULL::text, NULL::text, 'In academic reading, scanning a text quickly to locate a specific date or name is called _____ .', 'skimming', 'scanning', 'paraphrasing', 'proofreading', 'B', 'Scanning looks for a specific piece of information (such as a date, figure, or name), whereas skimming reads for general gist.'),
    ('Library Use', NULL, NULL, 'Which library classification scheme uses letters of the alphabet (A–Z) for major disciplines in most Nigerian university libraries?', 'Dewey Decimal Classification', 'Library of Congress (LC) Classification', 'ISBN Catalogue', 'ISSN Index', 'B', 'Most Nigerian universities use the Library of Congress (LC) alphanumeric classification scheme.'),
    ('Grammar and Concord', NULL, NULL, 'The Vice-Chancellor, together with the Deans of Faculties, _____ attending the convocation lecture.', 'are', 'were', 'is', 'have been', 'C', 'Phrases like ''together with'' do not change the number of the singular subject (''The Vice-Chancellor''), so ''is'' is correct.'),
    ('Academic Writing', NULL, NULL, 'Presenting another author''s ideas or words as your own without proper citation is known as _____ .', 'bibliography', 'plagiarism', 'footnote', 'abstracting', 'B', 'Plagiarism is using another person''s work without acknowledgement.'),
    ('Communication', NULL, NULL, 'In the communication process, anything that distorts or interferes with the message between sender and receiver is termed _____ .', 'feedback', 'channel', 'noise', 'encoding', 'C', 'Noise is any physical, semantic, or psychological barrier that distorts transmission of a message.'),
    ('Referencing', NULL, NULL, 'In APA 7th edition in-text citation, how is a work by Adeyemi published in 2024 cited?', '(Adeyemi, 2024)', '[Adeyemi: 2024]', '(2024, Adeyemi p.)', '{Adeyemi 2024}', 'A', 'APA style uses author surname and year of publication separated by a comma in parentheses: (Adeyemi, 2024).')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

-- ============================================================================
-- 7) SCHOOL CBT TEST — Demo Session (Delete or replace anytime in Table Editor!)
-- ============================================================================

with new_sess as (
  insert into cbt_sessions (exam, school, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('SCHOOL', 'ScholarHub Demo Secondary School', 'SS2 Mathematics & Civic Assessment', date_trunc('minute', now()) - interval '1 minute', 90, 45, 6, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Algebra', NULL::text, NULL::text, 'Solve for x: 5x − 7 = 2x + 8.', '3', '5', '7', '15', 'B', '5x − 2x = 8 + 7 => 3x = 15 => x = 5.'),
    ('Geometry', NULL, NULL, 'Two angles are supplementary. If one of them is 68°, find the other angle.', '22°', '112°', '122°', '292°', 'B', 'Supplementary angles add up to 180°: 180° − 68° = 112°.'),
    ('Statistics', NULL, NULL, 'Find the mode of the scores: 4, 7, 5, 7, 8, 6, 7, 5.', '5', '6', '7', '8', 'C', '7 appears three times, more frequently than any other score.'),
    ('Fractions and Percentages', NULL, NULL, 'A textbook marked at ₦4,000 is sold at a 15% discount. How much does the buyer pay?', '₦600', '₦3,400', '₦3,600', '₦3,850', 'B', '15% of 4,000 = ₦600; amount paid = 4,000 − 600 = ₦3,400.'),
    ('Civic Values', NULL, NULL, 'Traffic light showing AMBER (yellow) after green instructs motorists to _____ .', 'accelerate as fast as possible', 'prepare to stop safely behind the stop line', 'turn around immediately', 'park on the pedestrian walkway', 'B', 'Amber warns drivers that red is about to appear so they should slow down and prepare to stop.'),
    ('Rule of Law', NULL, NULL, 'Which arm of government is constitutionally empowered to interpret laws and settle disputes?', 'Executive', 'Legislature', 'Judiciary', 'Press', 'C', 'The Judiciary interprets the constitution and laws and adjudicates disputes.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

notify pgrst, 'reload schema';

commit;
