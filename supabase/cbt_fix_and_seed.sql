-- ============================================================================
-- ScholarHub — Complete CBT Fix + JAMB, WAEC & NECO Live/Daily Seed
-- Paste this ENTIRE file into Supabase → SQL Editor → Run.
--
-- What this script fixes immediately:
--   1. Creates / verifies all 5 CBT tables (cbt_sessions, cbt_questions,
--      cbt_notices, cbt_tips, app_settings).
--   2. Fixes Row Level Security (RLS) & anon SELECT grants so the mobile app
--      can read active JAMB, WAEC, and NECO sessions (removing "Coming soon"!)
--      and read questions during live + review windows.
--   3. Removes duplicate notices ("WAEC and NECO start later") and adds clean
--      announcements for JAMB, WAEC, and NECO.
--   4. Seeds topic study tips across all 10 Science, Commercial & Arts subjects
--      for JAMB, WAEC, and NECO.
--   5. Schedules 3 IMMEDIATE LIVE sessions (1 JAMB, 1 WAEC, 1 NECO) starting
--      right now so "Coming soon" disappears immediately and you can test right
--      away, PLUS tonight's and tomorrow's full 10-subject timetable!
-- ============================================================================

begin;

-- 1) Tables & indexes (safe if they already exist)
create table if not exists app_settings (
  key   text primary key,
  value text not null
);

create table if not exists cbt_notices (
  id         bigserial primary key,
  exam       text,                    -- NULL = shown on main CBT picker; or 'JAMB' | 'WAEC' | 'NECO'
  body       text not null,
  active     boolean default true,
  created_at timestamptz default now()
);

create table if not exists cbt_sessions (
  id           bigserial primary key,
  exam         text not null,         -- 'JAMB' | 'WAEC' | 'NECO'
  subject      text not null,
  starts_at    timestamptz not null,
  duration_min int not null default 40,
  review_min   int not null default 30,
  n_questions  int not null default 40,
  active       boolean default true,
  created_at   timestamptz default now()
);
create index if not exists cbt_sessions_starts_idx on cbt_sessions (starts_at);
create index if not exists cbt_sessions_exam_idx   on cbt_sessions (exam, active, starts_at);

create table if not exists cbt_questions (
  id          bigserial primary key,
  session_id  bigint not null references cbt_sessions(id) on delete cascade,
  topic       text not null default 'General',
  passage     text,
  image       text,
  question    text not null,
  a           text not null,
  b           text not null,
  c           text not null,
  d           text not null,
  answer      text not null check (answer in ('A', 'B', 'C', 'D')),
  explanation text
);
create index if not exists cbt_questions_session_idx on cbt_questions (session_id);

create table if not exists cbt_tips (
  id      bigserial primary key,
  exam    text not null,
  subject text not null,
  topic   text not null,
  tip     text not null
);

-- Deduplicate any existing cbt_tips before ensuring unique index
delete from cbt_tips a
using cbt_tips b
where a.id > b.id
  and a.exam = b.exam
  and a.subject = b.subject
  and a.topic = b.topic;

create unique index if not exists cbt_tips_exam_subject_topic_idx
  on cbt_tips (exam, subject, topic);

-- Upgrade any old CHECK constraints so JAMB, WAEC, and NECO are all permitted
do $$
declare
  con record;
begin
  for con in
    select conname, conrelid::regclass as tbl
    from pg_constraint
    where contype = 'c'
      and conrelid in ('public.cbt_sessions'::regclass, 'public.cbt_tips'::regclass, 'public.cbt_notices'::regclass)
  loop
    execute format('alter table %s drop constraint if exists %I', con.tbl, con.conname);
  end loop;
end $$;

alter table cbt_sessions add constraint cbt_sessions_exam_check check (exam in ('JAMB', 'WAEC', 'NECO'));

-- 2) Row Level Security & anon read permissions (CRITICAL: fixes empty [] response!)
alter table app_settings  enable row level security;
alter table cbt_notices   enable row level security;
alter table cbt_sessions  enable row level security;
alter table cbt_questions enable row level security;
alter table cbt_tips      enable row level security;

-- Drop any old/restrictive policies on these 5 tables so there are zero conflicts
do $$
declare
  pol record;
begin
  for pol in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('app_settings', 'cbt_notices', 'cbt_sessions', 'cbt_questions', 'cbt_tips')
  loop
    execute format('drop policy if exists %I on %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  end loop;
end $$;

create policy "public read app_settings" on app_settings
  for select using (true);

create policy "public read cbt_notices" on cbt_notices
  for select using (active = true);

create policy "public read cbt_sessions" on cbt_sessions
  for select using (active = true);

-- Questions are readable during the live exam window + review window (with a 2-min clock-drift buffer)
create policy "public read live cbt_questions" on cbt_questions
  for select using (
    exists (
      select 1 from cbt_sessions s
      where s.id = cbt_questions.session_id
        and s.active = true
        and now() >= s.starts_at - interval '2 minutes'
        and now() <= s.starts_at + (s.duration_min + s.review_min + 5) * interval '1 minute'
    )
  );

create policy "public read cbt_tips" on cbt_tips
  for select using (true);

grant select on app_settings, cbt_notices, cbt_sessions, cbt_questions, cbt_tips to anon, authenticated;

-- Helper function you can run anytime (or let daily SQL call) to delete sessions older than 8 days
create or replace function purge_old_cbt() returns void language sql as $$
  delete from cbt_sessions where starts_at < now() - interval '8 days';
$$;

-- 3) WhatsApp link + clean Notices for JAMB, WAEC & NECO (replaces old "WAEC and NECO start later" duplicates)
insert into app_settings (key, value)
values ('whatsapp_url', 'https://chat.whatsapp.com/DhVUXvIO8GZBoWsCw4IR0t')
on conflict (key) do update set value = excluded.value;

delete from cbt_notices;
insert into cbt_notices (exam, body, active) values
  (null,   'Free JAMB, WAEC and NECO CBT practice runs daily across Science, Commercial and Arts subjects. Open your exam below to check today''s timetable.', true),
  ('JAMB', 'JAMB UTME scheduled tests run daily across all streams. Answers stay hidden until you submit, and full corrections stay open during the review window.', true),
  ('WAEC', 'WAEC WASSCE objective practice runs daily across core and elective subjects. Be on the exam page when the countdown hits zero.', true),
  ('NECO', 'NECO SSCE objective practice runs daily across Science, Commercial and Arts subjects. Your weekly scores are saved on your phone.', true);

-- 4) Topic revision tips for JAMB, WAEC & NECO across all subjects
insert into cbt_tips (exam, subject, topic, tip) values
  ('JAMB', 'Use of English', 'Comprehension', 'Read the questions quickly first, then read the passage looking for evidence. Never bring in outside assumptions not supported by the text.'),
  ('JAMB', 'Use of English', 'Lexis and structure', 'Pay attention to collocations, phrasal verbs, prepositions and subject-verb concord (especially with ''neither...nor'', ''each'', and ''one of the...'').'),
  ('JAMB', 'Use of English', 'Synonyms and Antonyms', 'Always read the underlined word inside its sentence context — many English words change meaning depending on usage.'),
  ('JAMB', 'Use of English', 'Oral English', 'Practise vowel and consonant sounds, silent letters (e.g. ''b'' in plumber, ''p'' in psalm), and word stress on multi-syllable words.'),
  ('JAMB', 'Use of English', 'Idioms and Figurative Usage', 'Learn standard English idioms in context rather than translating word for word.'),
  ('JAMB', 'Mathematics', 'Number bases', 'Convert carefully to base 10 when unsure, and verify your final answer by converting back.'),
  ('JAMB', 'Mathematics', 'Indices and logarithms', 'Rewrite numbers in a common prime base (2, 3, 5, 10) and apply index/log laws step by step.'),
  ('JAMB', 'Mathematics', 'Sets and Venn diagrams', 'Sketch the Venn diagram, fill the intersection first, and use n(A ∪ B) = n(A) + n(B) − n(A ∩ B).'),
  ('JAMB', 'Mathematics', 'Algebra', 'Check quadratic roots and simultaneous equation solutions by substituting back into the original equation.'),
  ('JAMB', 'Mathematics', 'Geometry', 'Sum of interior angles of an n-gon is (n − 2) × 180°. Revise circle theorems: angle at centre = 2 × angle at circumference.'),
  ('JAMB', 'Mathematics', 'Trigonometry', 'Memorise exact trig values for 30°, 45°, 60° and apply SOHCAHTOA, sine rule, and cosine rule carefully.'),
  ('JAMB', 'Mathematics', 'Statistics and Probability', 'Mean = Σfx / Σf. For probability, check whether selection is with or without replacement.'),
  ('JAMB', 'Mathematics', 'Calculus and Mensuration', 'For polynomials, d/dx(ax^n) = anx^(n−1). Keep all length, area, and volume units consistent.'),
  ('JAMB', 'Physics', 'Motion and Mechanics', 'Write down knowns (u, v, a, s, t) with SI units first, then pick the right equation of motion.'),
  ('JAMB', 'Physics', 'Work, Energy and Power', 'Use conservation of mechanical energy (mgh = ½mv²) and Power = Work / time = Fv.'),
  ('JAMB', 'Physics', 'Waves, Light and Sound', 'Use v = fλ, mirror/lens formula 1/f = 1/u + 1/v, and Snell''s law n = sin i / sin r.'),
  ('JAMB', 'Physics', 'Electricity and Magnetism', 'Combine series/parallel resistors step by step; use V = IR, P = I²R = V²/R, and Q = It.'),
  ('JAMB', 'Physics', 'Heat and Gas Laws', 'Always convert Celsius to Kelvin (K = °C + 273) before using P₁V₁/T₁ = P₂V₂/T₂.'),
  ('JAMB', 'Physics', 'Modern Physics', 'Revise half-life calculations N = N₀(½)^(t/T½), nuclear equations, and photoelectric effect.'),
  ('JAMB', 'Chemistry', 'Atomic Structure and Bonding', 'Use atomic number to write electronic configuration and predict valency, group, period, and bond type.'),
  ('JAMB', 'Chemistry', 'Stoichiometry and Mole Concept', 'Balance the chemical equation first! Use n = mass / molar mass = C × V(dm³) = V / 22.4 dm³ at STP.'),
  ('JAMB', 'Chemistry', 'Gas Laws', 'Convert temperatures to Kelvin and use Graham''s law of diffusion: R₁/R₂ = √(M₂/M₁).'),
  ('JAMB', 'Chemistry', 'Acids, Bases and Salts', 'Use CₐVₐ / C_bV_b = nₐ / n_b for titrations and revise pH = −log₁₀[H⁺] plus salt solubility rules.'),
  ('JAMB', 'Chemistry', 'Electrochemistry and Redox', 'Assign oxidation states carefully; OIL RIG (Oxidation Is Loss of electrons, Reduction Is Gain). From Q = It, 1 Faraday = 96,500 C.'),
  ('JAMB', 'Chemistry', 'Organic Chemistry', 'Know homologous series general formulas, IUPAC naming, functional groups, and key reactions of alkanes, alkenes, alkanols, and alkanoates.'),
  ('JAMB', 'Biology', 'Cell Biology', 'Compare plant vs animal cells, osmosis vs diffusion, and mitosis (growth) vs meiosis (gametes).'),
  ('JAMB', 'Biology', 'Classification and Adaptation', 'Revise the five kingdoms, arthropod classes, vertebrate groups, and structural/behavioural adaptations.'),
  ('JAMB', 'Biology', 'Plant and Animal Physiology', 'Study photosynthesis, digestion enzymes, mammalian heart/circulation, excretion (nephron), and hormones.'),
  ('JAMB', 'Biology', 'Ecology', 'Trace energy flow along food chains, ecological pyramids, nutrient cycles (carbon, nitrogen), and ecological instruments.'),
  ('JAMB', 'Biology', 'Genetics and Evolution', 'Draw Punnett squares for monohybrid crosses; know genotype vs phenotype, sex-linked traits, and ABO blood groups.'),
  ('JAMB', 'Economics', 'Basic Economic Concepts', 'Distinguish scarcity, choice, scale of preference, and opportunity cost (the next best alternative forgone).'),
  ('JAMB', 'Economics', 'Demand, Supply and Elasticity', 'Price elasticity of demand PED = (%ΔQd) / (%ΔP). Distinguish shifts in demand from movements along the curve.'),
  ('JAMB', 'Economics', 'Production, Cost and Market Structures', 'Know TC = TFC + TVC, MC = ΔTC/ΔQ, and compare perfect competition, monopoly, and oligopoly.'),
  ('JAMB', 'Economics', 'Money, Banking and Inflation', 'Revise functions of money, Central Bank monetary policy tools (OMO, bank rate, cash ratio), and types of inflation.'),
  ('JAMB', 'Economics', 'National Income and Public Finance', 'Compare GDP, GNP, and NNP; distinguish direct taxes (income, company tax) from indirect taxes (VAT, excise duty).'),
  ('JAMB', 'Government', 'Organs and Systems of Government', 'Compare presidential vs parliamentary, unitary vs federal systems, separation of powers, and checks and balances.'),
  ('JAMB', 'Government', 'Constitutions and Citizenship', 'Trace Nigeria''s constitutional development: Clifford (1922), Richards (1946), Macpherson (1951), Lyttleton (1954), Independence (1960), Republican (1963), 1979, and 1999.'),
  ('JAMB', 'Government', 'Political Parties, Elections and Pressure Groups', 'Distinguish political parties (seek power) from pressure groups (influence policy) and revise electoral systems.'),
  ('JAMB', 'Government', 'Pre-colonial and Colonial Administration', 'Compare Hausa/Fulani centralized emirate system, Yoruba constitutional monarchy (checks via Oyomesi/Ogboni), and Igbo acephalous system.'),
  ('JAMB', 'Government', 'International Organizations', 'Revise the aims, organs, and headquarters of ECOWAS, AU, Commonwealth, OPEC, and the UN.'),
  ('JAMB', 'Literature-in-English', 'Figures of Speech', 'Distinguish simile, metaphor, personification, oxymoron, paradox, synecdoche, metonymy, euphemism, and irony.'),
  ('JAMB', 'Literature-in-English', 'Literary Appreciation and Unseen Poetry', 'Look at diction, tone, mood, imagery, rhyme scheme, and stanza structure to uncover the poet''s theme.'),
  ('JAMB', 'Literature-in-English', 'Drama', 'Know dramatic irony, soliloquy, aside, tragic flaw (hamartia), comic relief, protagonist, and antagonist.'),
  ('JAMB', 'Literature-in-English', 'Prose', 'Identify narrative point of view (first-person vs omniscient), setting, plot conflict, characterization, and foreshadowing.'),
  ('JAMB', 'CRS', 'Creation, Covenant and Leadership', 'Revise the two creation accounts (Genesis 1 & 2), God''s covenants with Noah and Abraham, and leadership of Joseph, Moses, Joshua, and Deborah.'),
  ('JAMB', 'CRS', 'Parental Responsibility and Monarchy', 'Contrast Eli''s sons with Samuel, and study Saul''s disobedience, David''s repentance, and Solomon''s wisdom and downfall.'),
  ('JAMB', 'CRS', 'Prophets in Israel', 'Focus on Elijah (Mount Carmel), Amos (social justice), Hosea (God''s steadfast love), and Jeremiah/Isaiah.'),
  ('JAMB', 'CRS', 'The Gospels and Acts', 'Compare the Synoptic Gospels on Jesus'' baptism, temptations, parables, miracles, crucifixion, resurrection, Pentecost, and Paul''s missionary journeys.'),
  ('JAMB', 'CRS', 'Christian Living in the Epistles', 'Revise teachings on faith and works (James), spiritual gifts, love, civic responsibility, and dignity of labour.'),
  ('JAMB', 'Commerce', 'Trade and Aids to Trade', 'Remember the aids to trade: banking, insurance, advertising, warehousing, transportation, communication, and tourism.'),
  ('JAMB', 'Commerce', 'Business Units', 'Compare sole proprietorship, partnership, limited liability companies (private vs public), cooperative societies, and public corporations.'),
  ('JAMB', 'Commerce', 'Money, Banking and Insurance', 'Study cheques, central vs commercial banks, and insurance principles (utmost good faith, insurable interest, indemnity, subrogation).'),
  ('JAMB', 'Commerce', 'Marketing, Stock Exchange and Consumer Protection', 'Revise the 4 Ps of marketing (Product, Price, Place, Promotion), capital market securities, and consumer rights.'),
  ('JAMB', 'Civic Education', 'Values, Citizenship and Nationalism', 'Revise core values (integrity, content, discipline, courage), ways of acquiring citizenship, and Nigerian nationalists.'),
  ('JAMB', 'Civic Education', 'Human Rights and Rule of Law', 'Know the UDHR (1948), fundamental rights in Chapter IV of the 1999 Constitution, and A.V. Dicey''s principles of Rule of Law.'),
  ('JAMB', 'Civic Education', 'Democracy and Pillars of Democracy', 'Understand how the legislature, independent judiciary, free press, INEC, and civil society safeguard democracy.'),
  ('JAMB', 'Civic Education', 'Social Issues and Public Service', 'Revise cultism, drug abuse (NDLEA, NAFDAC), human trafficking (NAPTIP), HIV/AIDS stigmatization, and public service accountability.'),
  ('WAEC', 'English Language', 'Comprehension', 'Identify main ideas, writer''s tone, grammatical names/functions of clauses, and contextual word replacements.'),
  ('WAEC', 'English Language', 'Lexis and structure', 'Revise concord, tense sequence, reported speech, question tags, and prepositional phrases.'),
  ('WAEC', 'English Language', 'Synonyms and Antonyms', 'Test each option inside the original sentence to check both meaning and grammatical fit.'),
  ('WAEC', 'English Language', 'Oral English', 'Practise vowel and consonant sounds, silent letters, minimal pairs, rhyme, and word/emphatic stress.'),
  ('WAEC', 'English Language', 'Test of Orals', 'Practise minimal pairs, vowel diphthongs, consonant clusters, rhyme, and emphatic stress.'),
  ('WAEC', 'English Language', 'Idioms and Figurative Usage', 'Learn standard English idioms in context rather than translating word for word.'),
  ('WAEC', 'Mathematics', 'Number bases', 'Convert carefully to base 10 when unsure, and verify your final answer by converting back.'),
  ('WAEC', 'Mathematics', 'Indices and logarithms', 'Rewrite numbers in a common prime base (2, 3, 5, 10) and apply index/log laws step by step.'),
  ('WAEC', 'Mathematics', 'Sets and Venn diagrams', 'Sketch the Venn diagram, fill the intersection first, and use n(A ∪ B) = n(A) + n(B) − n(A ∩ B).'),
  ('WAEC', 'Mathematics', 'Algebra', 'Check quadratic roots and simultaneous equation solutions by substituting back into the original equation.'),
  ('WAEC', 'Mathematics', 'Geometry', 'Sum of interior angles of an n-gon is (n − 2) × 180°. Revise circle theorems: angle at centre = 2 × angle at circumference.'),
  ('WAEC', 'Mathematics', 'Trigonometry', 'Memorise exact trig values for 30°, 45°, 60° and apply SOHCAHTOA, sine rule, and cosine rule carefully.'),
  ('WAEC', 'Mathematics', 'Statistics and Probability', 'Mean = Σfx / Σf. For probability, check whether selection is with or without replacement.'),
  ('WAEC', 'Mathematics', 'Calculus and Mensuration', 'For polynomials, d/dx(ax^n) = anx^(n−1). Keep all length, area, and volume units consistent.'),
  ('WAEC', 'Physics', 'Motion and Mechanics', 'Write down knowns (u, v, a, s, t) with SI units first, then pick the right equation of motion.'),
  ('WAEC', 'Physics', 'Work, Energy and Power', 'Use conservation of mechanical energy (mgh = ½mv²) and Power = Work / time = Fv.'),
  ('WAEC', 'Physics', 'Waves, Light and Sound', 'Use v = fλ, mirror/lens formula 1/f = 1/u + 1/v, and Snell''s law n = sin i / sin r.'),
  ('WAEC', 'Physics', 'Electricity and Magnetism', 'Combine series/parallel resistors step by step; use V = IR, P = I²R = V²/R, and Q = It.'),
  ('WAEC', 'Physics', 'Heat and Gas Laws', 'Always convert Celsius to Kelvin (K = °C + 273) before using P₁V₁/T₁ = P₂V₂/T₂.'),
  ('WAEC', 'Physics', 'Modern Physics', 'Revise half-life calculations N = N₀(½)^(t/T½), nuclear equations, and photoelectric effect.'),
  ('WAEC', 'Chemistry', 'Atomic Structure and Bonding', 'Use atomic number to write electronic configuration and predict valency, group, period, and bond type.'),
  ('WAEC', 'Chemistry', 'Stoichiometry and Mole Concept', 'Balance the chemical equation first! Use n = mass / molar mass = C × V(dm³) = V / 22.4 dm³ at STP.'),
  ('WAEC', 'Chemistry', 'Gas Laws', 'Convert temperatures to Kelvin and use Graham''s law of diffusion: R₁/R₂ = √(M₂/M₁).'),
  ('WAEC', 'Chemistry', 'Acids, Bases and Salts', 'Use CₐVₐ / C_bV_b = nₐ / n_b for titrations and revise pH = −log₁₀[H⁺] plus salt solubility rules.'),
  ('WAEC', 'Chemistry', 'Electrochemistry and Redox', 'Assign oxidation states carefully; OIL RIG (Oxidation Is Loss of electrons, Reduction Is Gain). From Q = It, 1 Faraday = 96,500 C.'),
  ('WAEC', 'Chemistry', 'Organic Chemistry', 'Know homologous series general formulas, IUPAC naming, functional groups, and key reactions of alkanes, alkenes, alkanols, and alkanoates.'),
  ('WAEC', 'Biology', 'Cell Biology', 'Compare plant vs animal cells, osmosis vs diffusion, and mitosis (growth) vs meiosis (gametes).'),
  ('WAEC', 'Biology', 'Classification and Adaptation', 'Revise the five kingdoms, arthropod classes, vertebrate groups, and structural/behavioural adaptations.'),
  ('WAEC', 'Biology', 'Plant and Animal Physiology', 'Study photosynthesis, digestion enzymes, mammalian heart/circulation, excretion (nephron), and hormones.'),
  ('WAEC', 'Biology', 'Ecology', 'Trace energy flow along food chains, ecological pyramids, nutrient cycles (carbon, nitrogen), and ecological instruments.'),
  ('WAEC', 'Biology', 'Genetics and Evolution', 'Draw Punnett squares for monohybrid crosses; know genotype vs phenotype, sex-linked traits, and ABO blood groups.'),
  ('WAEC', 'Economics', 'Basic Economic Concepts', 'Distinguish scarcity, choice, scale of preference, and opportunity cost (the next best alternative forgone).'),
  ('WAEC', 'Economics', 'Demand, Supply and Elasticity', 'Price elasticity of demand PED = (%ΔQd) / (%ΔP). Distinguish shifts in demand from movements along the curve.'),
  ('WAEC', 'Economics', 'Production, Cost and Market Structures', 'Know TC = TFC + TVC, MC = ΔTC/ΔQ, and compare perfect competition, monopoly, and oligopoly.'),
  ('WAEC', 'Economics', 'Money, Banking and Inflation', 'Revise functions of money, Central Bank monetary policy tools (OMO, bank rate, cash ratio), and types of inflation.'),
  ('WAEC', 'Economics', 'National Income and Public Finance', 'Compare GDP, GNP, and NNP; distinguish direct taxes (income, company tax) from indirect taxes (VAT, excise duty).'),
  ('WAEC', 'Government', 'Organs and Systems of Government', 'Compare presidential vs parliamentary, unitary vs federal systems, separation of powers, and checks and balances.'),
  ('WAEC', 'Government', 'Constitutions and Citizenship', 'Trace Nigeria''s constitutional development: Clifford (1922), Richards (1946), Macpherson (1951), Lyttleton (1954), Independence (1960), Republican (1963), 1979, and 1999.'),
  ('WAEC', 'Government', 'Political Parties, Elections and Pressure Groups', 'Distinguish political parties (seek power) from pressure groups (influence policy) and revise electoral systems.'),
  ('WAEC', 'Government', 'Pre-colonial and Colonial Administration', 'Compare Hausa/Fulani centralized emirate system, Yoruba constitutional monarchy (checks via Oyomesi/Ogboni), and Igbo acephalous system.'),
  ('WAEC', 'Government', 'International Organizations', 'Revise the aims, organs, and headquarters of ECOWAS, AU, Commonwealth, OPEC, and the UN.'),
  ('WAEC', 'Literature-in-English', 'Figures of Speech', 'Distinguish simile, metaphor, personification, oxymoron, paradox, synecdoche, metonymy, euphemism, and irony.'),
  ('WAEC', 'Literature-in-English', 'Literary Appreciation and Unseen Poetry', 'Look at diction, tone, mood, imagery, rhyme scheme, and stanza structure to uncover the poet''s theme.'),
  ('WAEC', 'Literature-in-English', 'Drama', 'Know dramatic irony, soliloquy, aside, tragic flaw (hamartia), comic relief, protagonist, and antagonist.'),
  ('WAEC', 'Literature-in-English', 'Prose', 'Identify narrative point of view (first-person vs omniscient), setting, plot conflict, characterization, and foreshadowing.'),
  ('WAEC', 'CRS', 'Creation, Covenant and Leadership', 'Revise the two creation accounts (Genesis 1 & 2), God''s covenants with Noah and Abraham, and leadership of Joseph, Moses, Joshua, and Deborah.'),
  ('WAEC', 'CRS', 'Parental Responsibility and Monarchy', 'Contrast Eli''s sons with Samuel, and study Saul''s disobedience, David''s repentance, and Solomon''s wisdom and downfall.'),
  ('WAEC', 'CRS', 'Prophets in Israel', 'Focus on Elijah (Mount Carmel), Amos (social justice), Hosea (God''s steadfast love), and Jeremiah/Isaiah.'),
  ('WAEC', 'CRS', 'The Gospels and Acts', 'Compare the Synoptic Gospels on Jesus'' baptism, temptations, parables, miracles, crucifixion, resurrection, Pentecost, and Paul''s missionary journeys.'),
  ('WAEC', 'CRS', 'Christian Living in the Epistles', 'Revise teachings on faith and works (James), spiritual gifts, love, civic responsibility, and dignity of labour.'),
  ('WAEC', 'Civic Education', 'Values, Citizenship and Nationalism', 'Revise core values (integrity, content, discipline, courage), ways of acquiring citizenship, and Nigerian nationalists.'),
  ('WAEC', 'Civic Education', 'Human Rights and Rule of Law', 'Know the UDHR (1948), fundamental rights in Chapter IV of the 1999 Constitution, and A.V. Dicey''s principles of Rule of Law.'),
  ('WAEC', 'Civic Education', 'Democracy and Pillars of Democracy', 'Understand how the legislature, independent judiciary, free press, INEC, and civil society safeguard democracy.'),
  ('WAEC', 'Civic Education', 'Social Issues and Public Service', 'Revise cultism, drug abuse (NDLEA, NAFDAC), human trafficking (NAPTIP), HIV/AIDS stigmatization, and public service accountability.'),
  ('WAEC', 'Commerce', 'Trade and Aids to Trade', 'Remember the aids to trade: banking, insurance, advertising, warehousing, transportation, communication, and tourism.'),
  ('WAEC', 'Commerce', 'Business Units', 'Compare sole proprietorship, partnership, limited liability companies (private vs public), cooperative societies, and public corporations.'),
  ('WAEC', 'Commerce', 'Money, Banking and Insurance', 'Study cheques, central vs commercial banks, and insurance principles (utmost good faith, insurable interest, indemnity, subrogation).'),
  ('WAEC', 'Commerce', 'Marketing, Stock Exchange and Consumer Protection', 'Revise the 4 Ps of marketing (Product, Price, Place, Promotion), capital market securities, and consumer rights.'),
  ('NECO', 'English Language', 'Comprehension', 'Identify main ideas, writer''s tone, grammatical names/functions of clauses, and contextual word replacements.'),
  ('NECO', 'English Language', 'Lexis and structure', 'Revise concord, tense sequence, reported speech, question tags, and prepositional phrases.'),
  ('NECO', 'English Language', 'Synonyms and Antonyms', 'Test each option inside the original sentence to check both meaning and grammatical fit.'),
  ('NECO', 'English Language', 'Oral English', 'Practise vowel and consonant sounds, silent letters, minimal pairs, rhyme, and word/emphatic stress.'),
  ('NECO', 'English Language', 'Test of Orals', 'Practise minimal pairs, vowel diphthongs, consonant clusters, rhyme, and emphatic stress.'),
  ('NECO', 'English Language', 'Idioms and Figurative Usage', 'Learn standard English idioms in context rather than translating word for word.'),
  ('NECO', 'Mathematics', 'Number bases', 'Convert carefully to base 10 when unsure, and verify your final answer by converting back.'),
  ('NECO', 'Mathematics', 'Indices and logarithms', 'Rewrite numbers in a common prime base (2, 3, 5, 10) and apply index/log laws step by step.'),
  ('NECO', 'Mathematics', 'Sets and Venn diagrams', 'Sketch the Venn diagram, fill the intersection first, and use n(A ∪ B) = n(A) + n(B) − n(A ∩ B).'),
  ('NECO', 'Mathematics', 'Algebra', 'Check quadratic roots and simultaneous equation solutions by substituting back into the original equation.'),
  ('NECO', 'Mathematics', 'Geometry', 'Sum of interior angles of an n-gon is (n − 2) × 180°. Revise circle theorems: angle at centre = 2 × angle at circumference.'),
  ('NECO', 'Mathematics', 'Trigonometry', 'Memorise exact trig values for 30°, 45°, 60° and apply SOHCAHTOA, sine rule, and cosine rule carefully.'),
  ('NECO', 'Mathematics', 'Statistics and Probability', 'Mean = Σfx / Σf. For probability, check whether selection is with or without replacement.'),
  ('NECO', 'Mathematics', 'Calculus and Mensuration', 'For polynomials, d/dx(ax^n) = anx^(n−1). Keep all length, area, and volume units consistent.'),
  ('NECO', 'Physics', 'Motion and Mechanics', 'Write down knowns (u, v, a, s, t) with SI units first, then pick the right equation of motion.'),
  ('NECO', 'Physics', 'Work, Energy and Power', 'Use conservation of mechanical energy (mgh = ½mv²) and Power = Work / time = Fv.'),
  ('NECO', 'Physics', 'Waves, Light and Sound', 'Use v = fλ, mirror/lens formula 1/f = 1/u + 1/v, and Snell''s law n = sin i / sin r.'),
  ('NECO', 'Physics', 'Electricity and Magnetism', 'Combine series/parallel resistors step by step; use V = IR, P = I²R = V²/R, and Q = It.'),
  ('NECO', 'Physics', 'Heat and Gas Laws', 'Always convert Celsius to Kelvin (K = °C + 273) before using P₁V₁/T₁ = P₂V₂/T₂.'),
  ('NECO', 'Physics', 'Modern Physics', 'Revise half-life calculations N = N₀(½)^(t/T½), nuclear equations, and photoelectric effect.'),
  ('NECO', 'Chemistry', 'Atomic Structure and Bonding', 'Use atomic number to write electronic configuration and predict valency, group, period, and bond type.'),
  ('NECO', 'Chemistry', 'Stoichiometry and Mole Concept', 'Balance the chemical equation first! Use n = mass / molar mass = C × V(dm³) = V / 22.4 dm³ at STP.'),
  ('NECO', 'Chemistry', 'Gas Laws', 'Convert temperatures to Kelvin and use Graham''s law of diffusion: R₁/R₂ = √(M₂/M₁).'),
  ('NECO', 'Chemistry', 'Acids, Bases and Salts', 'Use CₐVₐ / C_bV_b = nₐ / n_b for titrations and revise pH = −log₁₀[H⁺] plus salt solubility rules.'),
  ('NECO', 'Chemistry', 'Electrochemistry and Redox', 'Assign oxidation states carefully; OIL RIG (Oxidation Is Loss of electrons, Reduction Is Gain). From Q = It, 1 Faraday = 96,500 C.'),
  ('NECO', 'Chemistry', 'Organic Chemistry', 'Know homologous series general formulas, IUPAC naming, functional groups, and key reactions of alkanes, alkenes, alkanols, and alkanoates.'),
  ('NECO', 'Biology', 'Cell Biology', 'Compare plant vs animal cells, osmosis vs diffusion, and mitosis (growth) vs meiosis (gametes).'),
  ('NECO', 'Biology', 'Classification and Adaptation', 'Revise the five kingdoms, arthropod classes, vertebrate groups, and structural/behavioural adaptations.'),
  ('NECO', 'Biology', 'Plant and Animal Physiology', 'Study photosynthesis, digestion enzymes, mammalian heart/circulation, excretion (nephron), and hormones.'),
  ('NECO', 'Biology', 'Ecology', 'Trace energy flow along food chains, ecological pyramids, nutrient cycles (carbon, nitrogen), and ecological instruments.'),
  ('NECO', 'Biology', 'Genetics and Evolution', 'Draw Punnett squares for monohybrid crosses; know genotype vs phenotype, sex-linked traits, and ABO blood groups.'),
  ('NECO', 'Economics', 'Basic Economic Concepts', 'Distinguish scarcity, choice, scale of preference, and opportunity cost (the next best alternative forgone).'),
  ('NECO', 'Economics', 'Demand, Supply and Elasticity', 'Price elasticity of demand PED = (%ΔQd) / (%ΔP). Distinguish shifts in demand from movements along the curve.'),
  ('NECO', 'Economics', 'Production, Cost and Market Structures', 'Know TC = TFC + TVC, MC = ΔTC/ΔQ, and compare perfect competition, monopoly, and oligopoly.'),
  ('NECO', 'Economics', 'Money, Banking and Inflation', 'Revise functions of money, Central Bank monetary policy tools (OMO, bank rate, cash ratio), and types of inflation.'),
  ('NECO', 'Economics', 'National Income and Public Finance', 'Compare GDP, GNP, and NNP; distinguish direct taxes (income, company tax) from indirect taxes (VAT, excise duty).'),
  ('NECO', 'Government', 'Organs and Systems of Government', 'Compare presidential vs parliamentary, unitary vs federal systems, separation of powers, and checks and balances.'),
  ('NECO', 'Government', 'Constitutions and Citizenship', 'Trace Nigeria''s constitutional development: Clifford (1922), Richards (1946), Macpherson (1951), Lyttleton (1954), Independence (1960), Republican (1963), 1979, and 1999.'),
  ('NECO', 'Government', 'Political Parties, Elections and Pressure Groups', 'Distinguish political parties (seek power) from pressure groups (influence policy) and revise electoral systems.'),
  ('NECO', 'Government', 'Pre-colonial and Colonial Administration', 'Compare Hausa/Fulani centralized emirate system, Yoruba constitutional monarchy (checks via Oyomesi/Ogboni), and Igbo acephalous system.'),
  ('NECO', 'Government', 'International Organizations', 'Revise the aims, organs, and headquarters of ECOWAS, AU, Commonwealth, OPEC, and the UN.'),
  ('NECO', 'Literature-in-English', 'Figures of Speech', 'Distinguish simile, metaphor, personification, oxymoron, paradox, synecdoche, metonymy, euphemism, and irony.'),
  ('NECO', 'Literature-in-English', 'Literary Appreciation and Unseen Poetry', 'Look at diction, tone, mood, imagery, rhyme scheme, and stanza structure to uncover the poet''s theme.'),
  ('NECO', 'Literature-in-English', 'Drama', 'Know dramatic irony, soliloquy, aside, tragic flaw (hamartia), comic relief, protagonist, and antagonist.'),
  ('NECO', 'Literature-in-English', 'Prose', 'Identify narrative point of view (first-person vs omniscient), setting, plot conflict, characterization, and foreshadowing.'),
  ('NECO', 'CRS', 'Creation, Covenant and Leadership', 'Revise the two creation accounts (Genesis 1 & 2), God''s covenants with Noah and Abraham, and leadership of Joseph, Moses, Joshua, and Deborah.'),
  ('NECO', 'CRS', 'Parental Responsibility and Monarchy', 'Contrast Eli''s sons with Samuel, and study Saul''s disobedience, David''s repentance, and Solomon''s wisdom and downfall.'),
  ('NECO', 'CRS', 'Prophets in Israel', 'Focus on Elijah (Mount Carmel), Amos (social justice), Hosea (God''s steadfast love), and Jeremiah/Isaiah.'),
  ('NECO', 'CRS', 'The Gospels and Acts', 'Compare the Synoptic Gospels on Jesus'' baptism, temptations, parables, miracles, crucifixion, resurrection, Pentecost, and Paul''s missionary journeys.'),
  ('NECO', 'CRS', 'Christian Living in the Epistles', 'Revise teachings on faith and works (James), spiritual gifts, love, civic responsibility, and dignity of labour.'),
  ('NECO', 'Civic Education', 'Values, Citizenship and Nationalism', 'Revise core values (integrity, content, discipline, courage), ways of acquiring citizenship, and Nigerian nationalists.'),
  ('NECO', 'Civic Education', 'Human Rights and Rule of Law', 'Know the UDHR (1948), fundamental rights in Chapter IV of the 1999 Constitution, and A.V. Dicey''s principles of Rule of Law.'),
  ('NECO', 'Civic Education', 'Democracy and Pillars of Democracy', 'Understand how the legislature, independent judiciary, free press, INEC, and civil society safeguard democracy.'),
  ('NECO', 'Civic Education', 'Social Issues and Public Service', 'Revise cultism, drug abuse (NDLEA, NAFDAC), human trafficking (NAPTIP), HIV/AIDS stigmatization, and public service accountability.'),
  ('NECO', 'Commerce', 'Trade and Aids to Trade', 'Remember the aids to trade: banking, insurance, advertising, warehousing, transportation, communication, and tourism.'),
  ('NECO', 'Commerce', 'Business Units', 'Compare sole proprietorship, partnership, limited liability companies (private vs public), cooperative societies, and public corporations.'),
  ('NECO', 'Commerce', 'Money, Banking and Insurance', 'Study cheques, central vs commercial banks, and insurance principles (utmost good faith, insurable interest, indemnity, subrogation).'),
  ('NECO', 'Commerce', 'Marketing, Stock Exchange and Consumer Protection', 'Revise the 4 Ps of marketing (Product, Price, Place, Promotion), capital market securities, and consumer rights.')
on conflict (exam, subject, topic) do update set tip = excluded.tip;

-- 5) Clear any old/expired CBT sessions & prevent duplicates if you run this seed twice
delete from cbt_sessions where starts_at >= now() - interval '2 hours';

-- ============================================================================
-- A) IMMEDIATE LIVE SESSIONS (Open RIGHT NOW for 90 mins so all 3 exams work immediately!)
-- ============================================================================

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('JAMB', 'Use of English', date_trunc('minute', now()) - interval '1 minute', 90, 45, 12, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Comprehension', 'Read the passage carefully and answer the question that follows.

Across West Africa, young entrepreneurs are turning everyday community challenges into sustainable enterprises. Where unreliable power once stalled small workshops, solar micro-grids now hum quietly on rooftops; where farmers previously lost harvests to middlemen and poor storage, mobile cold-rooms preserve produce for days. Yet observers warn that enthusiasm alone cannot sustain this momentum: access to patient capital, practical technical training, and predictable regulation remain indispensable if promising startups are to mature into enduring institutions.', NULL::text, 'According to the passage, what is required for promising startups to grow into lasting institutions?', 'Foreign middlemen and larger farms', 'Enthusiasm and social media publicity alone', 'Patient capital, technical training and predictable regulation', 'Free electricity from the national grid', 'C', 'The final sentence explicitly states that access to patient capital, practical technical training, and predictable regulation remain indispensable.'),
    ('Comprehension', 'Read the passage carefully and answer the question that follows.

Across West Africa, young entrepreneurs are turning everyday community challenges into sustainable enterprises. Where unreliable power once stalled small workshops, solar micro-grids now hum quietly on rooftops; where farmers previously lost harvests to middlemen and poor storage, mobile cold-rooms preserve produce for days. Yet observers warn that enthusiasm alone cannot sustain this momentum: access to patient capital, practical technical training, and predictable regulation remain indispensable if promising startups are to mature into enduring institutions.', NULL, 'Which word can best replace ''indispensable'' as used in the passage without changing its meaning?', 'Optional', 'Essential', 'Temporary', 'Expensive', 'B', '''Indispensable'' means absolutely necessary or essential.'),
    ('Lexis and structure', NULL, NULL, 'Neither the principal nor the teachers _____ aware of the sudden change in the timetable.', 'was', 'were', 'is', 'has been', 'B', 'With ''neither...nor'', the verb agrees with the nearer subject (''teachers'', plural), so ''were'' is correct.'),
    ('Lexis and structure', NULL, NULL, 'Each of the candidates _____ required to present a printed slip before entering the CBT hall.', 'are', 'were', 'is', 'have been', 'C', '''Each'' is singular and takes a singular verb (''is'').'),
    ('Synonyms and Antonyms', NULL, NULL, 'Choose the option NEAREST in meaning to the capitalised word: The panel commended the applicant for her CANDID response.', 'Frank', 'Clever', 'Brief', 'Polite', 'A', '''Candid'' means truthful, straightforward, and frank.'),
    ('Synonyms and Antonyms', NULL, NULL, 'Choose the option OPPOSITE in meaning to the capitalised word: His FRUGAL lifestyle surprised his colleagues.', 'Modest', 'Extravagant', 'Careful', 'Quiet', 'B', '''Frugal'' means economical or sparing with money; its antonym is ''extravagant''.'),
    ('Lexis and structure', NULL, NULL, 'If I _____ earlier, I would not have missed the opening session.', 'leave', 'left', 'had left', 'have left', 'C', 'Third conditional (''would not have missed'') requires past perfect (''had left'') in the if-clause.'),
    ('Idioms and Figurative Usage', NULL, NULL, 'When Tunde was asked about the missing file, he beat about the bush. This means Tunde _____.', 'searched the garden thoroughly', 'avoided addressing the main point directly', 'spoke very loudly in anger', 'blamed his junior colleague', 'B', '''To beat about the bush'' is an idiom meaning to avoid coming straight to the point.'),
    ('Oral English', NULL, NULL, 'Choose the word that has a silent consonant letter:', 'Table', 'Plumber', 'Market', 'Sister', 'B', 'In ''plumber'', the letter ''b'' is silent (/ˈplʌmə/).'),
    ('Lexis and structure', NULL, NULL, 'The scholarship committee congratulated Amina _____ her outstanding academic record.', 'for', 'on', 'about', 'with', 'B', 'The standard English collocation is ''congratulate someone ON something''.'),
    ('Lexis and structure', NULL, NULL, 'Hardly had the invigilator announced the start of the examination _____ the power went out.', 'than', 'when', 'then', 'that', 'B', '''Hardly...when'' (and ''Scarcely...when'') is the correct correlative pair; ''No sooner'' takes ''than''.'),
    ('Oral English', NULL, NULL, 'Identify the word that carries the primary stress on the SECOND syllable:', 'FA-ther', 'de-CIDE', 'TA-ble', 'DOC-tor', 'B', '''Decide'' (/dɪˈsaɪd/) is stressed on the second syllable, unlike father, table, and doctor.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('WAEC', 'Mathematics', date_trunc('minute', now()) - interval '1 minute', 90, 45, 12, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Number bases', NULL::text, NULL::text, 'Convert 11011₂ to base 10.', '25', '27', '29', '31', 'B', '1(16) + 1(8) + 0(4) + 1(2) + 1(1) = 16 + 8 + 0 + 2 + 1 = 27.'),
    ('Indices and logarithms', NULL, NULL, 'Solve for x if 3^(2x − 1) = 27.', '1', '2', '3', '4', 'B', '27 = 3³, so 2x − 1 = 3 ⇒ 2x = 4 ⇒ x = 2.'),
    ('Sets and Venn diagrams', NULL, NULL, 'In a class of 50 students, 32 offer Physics, 28 offer Chemistry, and 4 offer neither. How many offer BOTH subjects?', '10', '12', '14', '16', 'C', 'n(P ∪ C) = 50 − 4 = 46. Both = 32 + 28 − 46 = 14.'),
    ('Algebra', NULL, NULL, 'Find the roots of the quadratic equation x² − 5x + 6 = 0.', '−2 and −3', '1 and 6', '2 and 3', '−1 and 6', 'C', 'x² − 5x + 6 = (x − 2)(x − 3) = 0, so x = 2 or x = 3.'),
    ('Geometry', NULL, '<svg viewBox="0 0 240 220" width="240" height="220" font-family="system-ui" font-size="16"><circle cx="120" cy="115" r="90" fill="none" stroke="#0f172a" stroke-width="2.5"/><circle cx="120" cy="115" r="3"/><text x="112" y="140">O</text><line x1="120" y1="115" x2="46" y2="64" stroke="#0f172a" stroke-width="2"/><line x1="120" y1="115" x2="194" y2="64" stroke="#0f172a" stroke-width="2"/><line x1="46" y1="64" x2="120" y2="205" stroke="#0f172a" stroke-width="2"/><line x1="194" y1="64" x2="120" y2="205" stroke="#0f172a" stroke-width="2"/><text x="104" y="96" fill="#dc2626" font-size="14">124°</text><text x="28" y="60">P</text><text x="200" y="60">Q</text><text x="113" y="222">R</text></svg>', 'In the diagram, O is the centre of the circle and ∠POQ = 124°. Find ∠PRQ.', '56°', '62°', '68°', '124°', 'B', 'Angle at the centre is twice the angle subtended at the circumference on the same arc: 124° ÷ 2 = 62°.'),
    ('Geometry', NULL, NULL, 'Find the sum of the interior angles of a regular octagon.', '720°', '900°', '1080°', '1260°', 'C', 'Sum = (n − 2) × 180° = (8 − 2) × 180° = 6 × 180° = 1080°.'),
    ('Trigonometry', NULL, NULL, 'Evaluate 2 sin 30° + cos 60°.', '1', '1.5', '2', '0.5', 'B', 'sin 30° = 0.5 and cos 60° = 0.5, so 2(0.5) + 0.5 = 1 + 0.5 = 1.5.'),
    ('Statistics and Probability', NULL, NULL, 'The mean of 5, 8, x, 11 and 14 is 10. Find the value of x.', '10', '11', '12', '13', 'C', 'Sum = 5 × 10 = 50. 5 + 8 + 11 + 14 = 38, so x = 50 − 38 = 12.'),
    ('Statistics and Probability', NULL, NULL, 'A bag contains 4 red balls and 6 blue balls. One ball is picked at random. Find the probability that it is red.', '1/5', '2/5', '3/5', '2/3', 'B', 'Total balls = 10; P(red) = 4/10 = 2/5.'),
    ('Algebra', NULL, NULL, 'If 3x − y = 7 and x + y = 5, find the value of y.', '1', '2', '3', '4', 'B', 'Add both equations: 4x = 12 ⇒ x = 3. Since x + y = 5, y = 5 − 3 = 2.'),
    ('Calculus and Mensuration', NULL, NULL, 'Find the derivative of y = 3x³ − 4x + 7 with respect to x.', '9x² − 4', '6x² − 4', '9x² + 7', '3x² − 4', 'A', 'dy/dx = 3(3x²) − 4(1) + 0 = 9x² − 4.'),
    ('Calculus and Mensuration', NULL, NULL, 'Calculate the area of a circle of radius 7 cm. (Take π = 22/7)', '44 cm²', '88 cm²', '154 cm²', '308 cm²', 'C', 'Area = πr² = (22/7) × 7 × 7 = 154 cm².')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('NECO', 'Biology', date_trunc('minute', now()) - interval '1 minute', 90, 45, 10, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Cell Biology', NULL::text, NULL::text, 'Which cell organelle is known as the powerhouse of the cell because it is the site of aerobic respiration?', 'Ribosome', 'Mitochondrion', 'Golgi apparatus', 'Lysosome', 'B', 'Mitochondria generate ATP during cellular aerobic respiration.'),
    ('Cell Biology', NULL, NULL, 'The movement of water molecules from a dilute solution into a concentrated solution across a selectively permeable membrane is _____.', 'diffusion', 'active transport', 'osmosis', 'plasmolysis', 'C', 'Osmosis is the movement of water molecules from higher water potential (dilute) to lower water potential through a semi-permeable membrane.'),
    ('Plant and Animal Physiology', NULL, NULL, 'Which blood vessel carries oxygenated blood from the lungs directly to the left atrium of the mammalian heart?', 'Pulmonary artery', 'Pulmonary vein', 'Aorta', 'Vena cava', 'B', 'The pulmonary vein is the only vein that carries oxygenated blood — from the lungs to the left atrium.'),
    ('Genetics and Evolution', NULL, NULL, 'When two heterozygous tall pea plants (Tt × Tt) are crossed, what is the phenotypic ratio of tall to dwarf offspring?', '1 : 1', '2 : 1', '3 : 1', '1 : 2 : 1', 'C', 'Tt × Tt gives TT, Tt, Tt (3 tall) and tt (1 dwarf) ⇒ 3 : 1 phenotypic ratio.'),
    ('Ecology', NULL, NULL, 'Which instrument is used to measure wind speed in an ecological habitat?', 'Wind vane', 'Anemometer', 'Hygrometer', 'Barometer', 'B', 'An anemometer measures wind speed, whereas a wind vane indicates wind direction.'),
    ('Classification and Adaptation', NULL, NULL, 'Insects are distinguished from spiders (arachnids) because insects possess _____.', 'four pairs of walking legs', 'three pairs of walking legs and one pair of antennae', 'no exoskeleton', 'gills for breathing', 'B', 'Insects have 3 body divisions, 3 pairs (6) legs, and 1 pair of antennae; arachnids have 4 pairs (8) legs and no antennae.'),
    ('Plant and Animal Physiology', NULL, NULL, 'Which enzyme in human saliva begins the chemical digestion of cooked starch into maltose?', 'Pepsin', 'Ptyalin (salivary amylase)', 'Trypsin', 'Lipase', 'B', 'Ptyalin (salivary amylase) hydrolyses cooked starch into maltose in the mouth.'),
    ('Ecology', NULL, NULL, 'In any food chain, green plants are classified as _____.', 'primary consumers', 'decomposers', 'producers (autotrophs)', 'secondary consumers', 'C', 'Green plants synthesize organic food via photosynthesis and form the base of the food chain as producers.'),
    ('Plant and Animal Physiology', NULL, NULL, 'Deficiency of Vitamin C (ascorbic acid) in the human diet causes _____.', 'rickets', 'beriberi', 'scurvy', 'night blindness', 'C', 'Lack of Vitamin C causes scurvy (bleeding gums and poor wound healing).'),
    ('Genetics and Evolution', NULL, NULL, 'A person with blood group O can donate blood safely to all ABO groups because group O red cells lack _____.', 'plasma', 'haemoglobin', 'A and B antigens', 'white blood cells', 'C', 'Group O red blood cells carry neither A nor B antigens on their surface, preventing agglutination in recipients.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

-- ============================================================================
-- B) TONIGHT'S EVENING SCHEDULE (2026-11-27, Nigeria Time UTC+1)
-- ============================================================================

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('JAMB', 'Mathematics', '2026-11-27 20:30:00+01', 40, 30, 12, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Number bases', NULL::text, NULL::text, 'Convert 11011₂ to base 10.', '25', '27', '29', '31', 'B', '1(16) + 1(8) + 0(4) + 1(2) + 1(1) = 16 + 8 + 0 + 2 + 1 = 27.'),
    ('Indices and logarithms', NULL, NULL, 'Solve for x if 3^(2x − 1) = 27.', '1', '2', '3', '4', 'B', '27 = 3³, so 2x − 1 = 3 ⇒ 2x = 4 ⇒ x = 2.'),
    ('Sets and Venn diagrams', NULL, NULL, 'In a class of 50 students, 32 offer Physics, 28 offer Chemistry, and 4 offer neither. How many offer BOTH subjects?', '10', '12', '14', '16', 'C', 'n(P ∪ C) = 50 − 4 = 46. Both = 32 + 28 − 46 = 14.'),
    ('Algebra', NULL, NULL, 'Find the roots of the quadratic equation x² − 5x + 6 = 0.', '−2 and −3', '1 and 6', '2 and 3', '−1 and 6', 'C', 'x² − 5x + 6 = (x − 2)(x − 3) = 0, so x = 2 or x = 3.'),
    ('Geometry', NULL, '<svg viewBox="0 0 240 220" width="240" height="220" font-family="system-ui" font-size="16"><circle cx="120" cy="115" r="90" fill="none" stroke="#0f172a" stroke-width="2.5"/><circle cx="120" cy="115" r="3"/><text x="112" y="140">O</text><line x1="120" y1="115" x2="46" y2="64" stroke="#0f172a" stroke-width="2"/><line x1="120" y1="115" x2="194" y2="64" stroke="#0f172a" stroke-width="2"/><line x1="46" y1="64" x2="120" y2="205" stroke="#0f172a" stroke-width="2"/><line x1="194" y1="64" x2="120" y2="205" stroke="#0f172a" stroke-width="2"/><text x="104" y="96" fill="#dc2626" font-size="14">124°</text><text x="28" y="60">P</text><text x="200" y="60">Q</text><text x="113" y="222">R</text></svg>', 'In the diagram, O is the centre of the circle and ∠POQ = 124°. Find ∠PRQ.', '56°', '62°', '68°', '124°', 'B', 'Angle at the centre is twice the angle subtended at the circumference on the same arc: 124° ÷ 2 = 62°.'),
    ('Geometry', NULL, NULL, 'Find the sum of the interior angles of a regular octagon.', '720°', '900°', '1080°', '1260°', 'C', 'Sum = (n − 2) × 180° = (8 − 2) × 180° = 6 × 180° = 1080°.'),
    ('Trigonometry', NULL, NULL, 'Evaluate 2 sin 30° + cos 60°.', '1', '1.5', '2', '0.5', 'B', 'sin 30° = 0.5 and cos 60° = 0.5, so 2(0.5) + 0.5 = 1 + 0.5 = 1.5.'),
    ('Statistics and Probability', NULL, NULL, 'The mean of 5, 8, x, 11 and 14 is 10. Find the value of x.', '10', '11', '12', '13', 'C', 'Sum = 5 × 10 = 50. 5 + 8 + 11 + 14 = 38, so x = 50 − 38 = 12.'),
    ('Statistics and Probability', NULL, NULL, 'A bag contains 4 red balls and 6 blue balls. One ball is picked at random. Find the probability that it is red.', '1/5', '2/5', '3/5', '2/3', 'B', 'Total balls = 10; P(red) = 4/10 = 2/5.'),
    ('Algebra', NULL, NULL, 'If 3x − y = 7 and x + y = 5, find the value of y.', '1', '2', '3', '4', 'B', 'Add both equations: 4x = 12 ⇒ x = 3. Since x + y = 5, y = 5 − 3 = 2.'),
    ('Calculus and Mensuration', NULL, NULL, 'Find the derivative of y = 3x³ − 4x + 7 with respect to x.', '9x² − 4', '6x² − 4', '9x² + 7', '3x² − 4', 'A', 'dy/dx = 3(3x²) − 4(1) + 0 = 9x² − 4.'),
    ('Calculus and Mensuration', NULL, NULL, 'Calculate the area of a circle of radius 7 cm. (Take π = 22/7)', '44 cm²', '88 cm²', '154 cm²', '308 cm²', 'C', 'Area = πr² = (22/7) × 7 × 7 = 154 cm².')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('WAEC', 'English Language', '2026-11-27 20:30:00+01', 40, 30, 12, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Comprehension', 'Read the passage carefully and answer the question that follows.

Across West Africa, young entrepreneurs are turning everyday community challenges into sustainable enterprises. Where unreliable power once stalled small workshops, solar micro-grids now hum quietly on rooftops; where farmers previously lost harvests to middlemen and poor storage, mobile cold-rooms preserve produce for days. Yet observers warn that enthusiasm alone cannot sustain this momentum: access to patient capital, practical technical training, and predictable regulation remain indispensable if promising startups are to mature into enduring institutions.', NULL::text, 'According to the passage, what is required for promising startups to grow into lasting institutions?', 'Foreign middlemen and larger farms', 'Enthusiasm and social media publicity alone', 'Patient capital, technical training and predictable regulation', 'Free electricity from the national grid', 'C', 'The final sentence explicitly states that access to patient capital, practical technical training, and predictable regulation remain indispensable.'),
    ('Comprehension', 'Read the passage carefully and answer the question that follows.

Across West Africa, young entrepreneurs are turning everyday community challenges into sustainable enterprises. Where unreliable power once stalled small workshops, solar micro-grids now hum quietly on rooftops; where farmers previously lost harvests to middlemen and poor storage, mobile cold-rooms preserve produce for days. Yet observers warn that enthusiasm alone cannot sustain this momentum: access to patient capital, practical technical training, and predictable regulation remain indispensable if promising startups are to mature into enduring institutions.', NULL, 'Which word can best replace ''indispensable'' as used in the passage without changing its meaning?', 'Optional', 'Essential', 'Temporary', 'Expensive', 'B', '''Indispensable'' means absolutely necessary or essential.'),
    ('Lexis and structure', NULL, NULL, 'Neither the principal nor the teachers _____ aware of the sudden change in the timetable.', 'was', 'were', 'is', 'has been', 'B', 'With ''neither...nor'', the verb agrees with the nearer subject (''teachers'', plural), so ''were'' is correct.'),
    ('Lexis and structure', NULL, NULL, 'Each of the candidates _____ required to present a printed slip before entering the CBT hall.', 'are', 'were', 'is', 'have been', 'C', '''Each'' is singular and takes a singular verb (''is'').'),
    ('Synonyms and Antonyms', NULL, NULL, 'Choose the option NEAREST in meaning to the capitalised word: The panel commended the applicant for her CANDID response.', 'Frank', 'Clever', 'Brief', 'Polite', 'A', '''Candid'' means truthful, straightforward, and frank.'),
    ('Synonyms and Antonyms', NULL, NULL, 'Choose the option OPPOSITE in meaning to the capitalised word: His FRUGAL lifestyle surprised his colleagues.', 'Modest', 'Extravagant', 'Careful', 'Quiet', 'B', '''Frugal'' means economical or sparing with money; its antonym is ''extravagant''.'),
    ('Lexis and structure', NULL, NULL, 'If I _____ earlier, I would not have missed the opening session.', 'leave', 'left', 'had left', 'have left', 'C', 'Third conditional (''would not have missed'') requires past perfect (''had left'') in the if-clause.'),
    ('Idioms and Figurative Usage', NULL, NULL, 'When Tunde was asked about the missing file, he beat about the bush. This means Tunde _____.', 'searched the garden thoroughly', 'avoided addressing the main point directly', 'spoke very loudly in anger', 'blamed his junior colleague', 'B', '''To beat about the bush'' is an idiom meaning to avoid coming straight to the point.'),
    ('Oral English', NULL, NULL, 'Choose the word that has a silent consonant letter:', 'Table', 'Plumber', 'Market', 'Sister', 'B', 'In ''plumber'', the letter ''b'' is silent (/ˈplʌmə/).'),
    ('Lexis and structure', NULL, NULL, 'The scholarship committee congratulated Amina _____ her outstanding academic record.', 'for', 'on', 'about', 'with', 'B', 'The standard English collocation is ''congratulate someone ON something''.'),
    ('Lexis and structure', NULL, NULL, 'Hardly had the invigilator announced the start of the examination _____ the power went out.', 'than', 'when', 'then', 'that', 'B', '''Hardly...when'' (and ''Scarcely...when'') is the correct correlative pair; ''No sooner'' takes ''than''.'),
    ('Oral English', NULL, NULL, 'Identify the word that carries the primary stress on the SECOND syllable:', 'FA-ther', 'de-CIDE', 'TA-ble', 'DOC-tor', 'B', '''Decide'' (/dɪˈsaɪd/) is stressed on the second syllable, unlike father, table, and doctor.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('NECO', 'Civic Education', '2026-11-27 20:30:00+01', 40, 30, 10, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Human Rights and Rule of Law', NULL::text, NULL::text, 'The Universal Declaration of Human Rights (UDHR) was adopted by the United Nations General Assembly on _____.', '24 October 1945', '10 December 1948', '1 October 1960', '29 May 1999', 'B', 'The UDHR was adopted in Paris on 10 December 1948 (celebrated annually as Human Rights Day).'),
    ('Human Rights and Rule of Law', NULL, NULL, 'Which principle of the Rule of Law states that nobody — including top government officials — is above the ordinary law of the land?', 'Partiality', 'Equality before the law', 'Executive immunity for all citizens', 'Retroactive legislation', 'B', 'A.V. Dicey''s principle of equality before the law holds that all citizens are subject to the ordinary laws.'),
    ('Social Issues and Public Service', NULL, NULL, 'Which Nigerian agency is primarily responsible for regulating and controlling the manufacture and sale of food, drugs, cosmetics, and bottled water?', 'NDLEA', 'NAFDAC', 'NAPTIP', 'ICPC', 'B', 'NAFDAC (National Agency for Food and Drug Administration and Control) safeguards public health over food, drugs, and packaged water.'),
    ('Social Issues and Public Service', NULL, NULL, 'Which federal agency was specifically established to combat human trafficking and protect victims in Nigeria?', 'EFCC', 'FRSC', 'NAPTIP', 'NOI', 'C', 'NAPTIP is the National Agency for the Prohibition of Trafficking in Persons.'),
    ('Democracy and Pillars of Democracy', NULL, NULL, 'In Nigeria''s 1999 Constitution, the National Assembly is bicameral, consisting of the _____.', 'Senate and House of Representatives', 'House of Lords and House of Commons', 'Federal Executive Council and Council of State', 'Supreme Court and Court of Appeal', 'A', 'Nigeria''s federal legislature comprises the Senate (109 members) and House of Representatives (360 members).'),
    ('Values, Citizenship and Nationalism', NULL, NULL, 'Consistency in standing by moral truth, honesty, and ethical principles even when nobody is watching defines _____.', 'nepotism', 'integrity', 'apathy', 'populism', 'B', 'Integrity is soundness of moral character, honesty, and uprightness.'),
    ('Social Issues and Public Service', NULL, NULL, 'HIV CANNOT be transmitted from one person to another through _____.', 'unscreened blood transfusion', 'sharing unsterilized sharp needles', 'shaking hands or sharing classroom seats', 'unprotected sexual intercourse', 'C', 'Casual everyday contact such as handshakes, hugging, or sharing desks does not transmit HIV.'),
    ('Democracy and Pillars of Democracy', NULL, NULL, 'Political apathy among citizens is commonly manifested by _____.', 'registering to vote early', 'refusal to register or vote during elections', 'peaceful civic debate', 'monitoring constituency projects', 'B', 'Political apathy is indifference toward civic and electoral participation, such as refusing to vote.'),
    ('Values, Citizenship and Nationalism', NULL, NULL, 'Foreign nationals who have lived legally in Nigeria for the required period and fulfilled constitutional conditions acquire citizenship by _____.', 'birth', 'naturalization', 'conquest', 'appointment', 'B', 'Foreigners who meet residency, character, and oath requirements acquire Nigerian citizenship by naturalization.'),
    ('Human Rights and Rule of Law', NULL, NULL, 'During a lawfully declared state of emergency or curfew, which citizen right may be temporarily restricted for public safety?', 'Right to life without trial', 'Freedom of movement', 'Right to human dignity', 'Freedom of thought', 'B', 'Freedom of movement can be lawfully restricted during curfews, quarantines, or states of emergency.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

-- ============================================================================
-- C) TOMORROW'S FULL ALL-STREAMS TIMETABLE (2026-11-28, Nigeria Time UTC+1)
--    Covers Science, Commercial & Arts across JAMB, WAEC & NECO
-- ============================================================================

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('JAMB', 'Use of English', '2026-11-28 09:00:00+01', 40, 30, 12, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Comprehension', 'Read the passage carefully and answer the question that follows.

Across West Africa, young entrepreneurs are turning everyday community challenges into sustainable enterprises. Where unreliable power once stalled small workshops, solar micro-grids now hum quietly on rooftops; where farmers previously lost harvests to middlemen and poor storage, mobile cold-rooms preserve produce for days. Yet observers warn that enthusiasm alone cannot sustain this momentum: access to patient capital, practical technical training, and predictable regulation remain indispensable if promising startups are to mature into enduring institutions.', NULL::text, 'According to the passage, what is required for promising startups to grow into lasting institutions?', 'Foreign middlemen and larger farms', 'Enthusiasm and social media publicity alone', 'Patient capital, technical training and predictable regulation', 'Free electricity from the national grid', 'C', 'The final sentence explicitly states that access to patient capital, practical technical training, and predictable regulation remain indispensable.'),
    ('Comprehension', 'Read the passage carefully and answer the question that follows.

Across West Africa, young entrepreneurs are turning everyday community challenges into sustainable enterprises. Where unreliable power once stalled small workshops, solar micro-grids now hum quietly on rooftops; where farmers previously lost harvests to middlemen and poor storage, mobile cold-rooms preserve produce for days. Yet observers warn that enthusiasm alone cannot sustain this momentum: access to patient capital, practical technical training, and predictable regulation remain indispensable if promising startups are to mature into enduring institutions.', NULL, 'Which word can best replace ''indispensable'' as used in the passage without changing its meaning?', 'Optional', 'Essential', 'Temporary', 'Expensive', 'B', '''Indispensable'' means absolutely necessary or essential.'),
    ('Lexis and structure', NULL, NULL, 'Neither the principal nor the teachers _____ aware of the sudden change in the timetable.', 'was', 'were', 'is', 'has been', 'B', 'With ''neither...nor'', the verb agrees with the nearer subject (''teachers'', plural), so ''were'' is correct.'),
    ('Lexis and structure', NULL, NULL, 'Each of the candidates _____ required to present a printed slip before entering the CBT hall.', 'are', 'were', 'is', 'have been', 'C', '''Each'' is singular and takes a singular verb (''is'').'),
    ('Synonyms and Antonyms', NULL, NULL, 'Choose the option NEAREST in meaning to the capitalised word: The panel commended the applicant for her CANDID response.', 'Frank', 'Clever', 'Brief', 'Polite', 'A', '''Candid'' means truthful, straightforward, and frank.'),
    ('Synonyms and Antonyms', NULL, NULL, 'Choose the option OPPOSITE in meaning to the capitalised word: His FRUGAL lifestyle surprised his colleagues.', 'Modest', 'Extravagant', 'Careful', 'Quiet', 'B', '''Frugal'' means economical or sparing with money; its antonym is ''extravagant''.'),
    ('Lexis and structure', NULL, NULL, 'If I _____ earlier, I would not have missed the opening session.', 'leave', 'left', 'had left', 'have left', 'C', 'Third conditional (''would not have missed'') requires past perfect (''had left'') in the if-clause.'),
    ('Idioms and Figurative Usage', NULL, NULL, 'When Tunde was asked about the missing file, he beat about the bush. This means Tunde _____.', 'searched the garden thoroughly', 'avoided addressing the main point directly', 'spoke very loudly in anger', 'blamed his junior colleague', 'B', '''To beat about the bush'' is an idiom meaning to avoid coming straight to the point.'),
    ('Oral English', NULL, NULL, 'Choose the word that has a silent consonant letter:', 'Table', 'Plumber', 'Market', 'Sister', 'B', 'In ''plumber'', the letter ''b'' is silent (/ˈplʌmə/).'),
    ('Lexis and structure', NULL, NULL, 'The scholarship committee congratulated Amina _____ her outstanding academic record.', 'for', 'on', 'about', 'with', 'B', 'The standard English collocation is ''congratulate someone ON something''.'),
    ('Lexis and structure', NULL, NULL, 'Hardly had the invigilator announced the start of the examination _____ the power went out.', 'than', 'when', 'then', 'that', 'B', '''Hardly...when'' (and ''Scarcely...when'') is the correct correlative pair; ''No sooner'' takes ''than''.'),
    ('Oral English', NULL, NULL, 'Identify the word that carries the primary stress on the SECOND syllable:', 'FA-ther', 'de-CIDE', 'TA-ble', 'DOC-tor', 'B', '''Decide'' (/dɪˈsaɪd/) is stressed on the second syllable, unlike father, table, and doctor.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('WAEC', 'English Language', '2026-11-28 09:00:00+01', 40, 30, 12, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Comprehension', 'Read the passage carefully and answer the question that follows.

Across West Africa, young entrepreneurs are turning everyday community challenges into sustainable enterprises. Where unreliable power once stalled small workshops, solar micro-grids now hum quietly on rooftops; where farmers previously lost harvests to middlemen and poor storage, mobile cold-rooms preserve produce for days. Yet observers warn that enthusiasm alone cannot sustain this momentum: access to patient capital, practical technical training, and predictable regulation remain indispensable if promising startups are to mature into enduring institutions.', NULL::text, 'According to the passage, what is required for promising startups to grow into lasting institutions?', 'Foreign middlemen and larger farms', 'Enthusiasm and social media publicity alone', 'Patient capital, technical training and predictable regulation', 'Free electricity from the national grid', 'C', 'The final sentence explicitly states that access to patient capital, practical technical training, and predictable regulation remain indispensable.'),
    ('Comprehension', 'Read the passage carefully and answer the question that follows.

Across West Africa, young entrepreneurs are turning everyday community challenges into sustainable enterprises. Where unreliable power once stalled small workshops, solar micro-grids now hum quietly on rooftops; where farmers previously lost harvests to middlemen and poor storage, mobile cold-rooms preserve produce for days. Yet observers warn that enthusiasm alone cannot sustain this momentum: access to patient capital, practical technical training, and predictable regulation remain indispensable if promising startups are to mature into enduring institutions.', NULL, 'Which word can best replace ''indispensable'' as used in the passage without changing its meaning?', 'Optional', 'Essential', 'Temporary', 'Expensive', 'B', '''Indispensable'' means absolutely necessary or essential.'),
    ('Lexis and structure', NULL, NULL, 'Neither the principal nor the teachers _____ aware of the sudden change in the timetable.', 'was', 'were', 'is', 'has been', 'B', 'With ''neither...nor'', the verb agrees with the nearer subject (''teachers'', plural), so ''were'' is correct.'),
    ('Lexis and structure', NULL, NULL, 'Each of the candidates _____ required to present a printed slip before entering the CBT hall.', 'are', 'were', 'is', 'have been', 'C', '''Each'' is singular and takes a singular verb (''is'').'),
    ('Synonyms and Antonyms', NULL, NULL, 'Choose the option NEAREST in meaning to the capitalised word: The panel commended the applicant for her CANDID response.', 'Frank', 'Clever', 'Brief', 'Polite', 'A', '''Candid'' means truthful, straightforward, and frank.'),
    ('Synonyms and Antonyms', NULL, NULL, 'Choose the option OPPOSITE in meaning to the capitalised word: His FRUGAL lifestyle surprised his colleagues.', 'Modest', 'Extravagant', 'Careful', 'Quiet', 'B', '''Frugal'' means economical or sparing with money; its antonym is ''extravagant''.'),
    ('Lexis and structure', NULL, NULL, 'If I _____ earlier, I would not have missed the opening session.', 'leave', 'left', 'had left', 'have left', 'C', 'Third conditional (''would not have missed'') requires past perfect (''had left'') in the if-clause.'),
    ('Idioms and Figurative Usage', NULL, NULL, 'When Tunde was asked about the missing file, he beat about the bush. This means Tunde _____.', 'searched the garden thoroughly', 'avoided addressing the main point directly', 'spoke very loudly in anger', 'blamed his junior colleague', 'B', '''To beat about the bush'' is an idiom meaning to avoid coming straight to the point.'),
    ('Oral English', NULL, NULL, 'Choose the word that has a silent consonant letter:', 'Table', 'Plumber', 'Market', 'Sister', 'B', 'In ''plumber'', the letter ''b'' is silent (/ˈplʌmə/).'),
    ('Lexis and structure', NULL, NULL, 'The scholarship committee congratulated Amina _____ her outstanding academic record.', 'for', 'on', 'about', 'with', 'B', 'The standard English collocation is ''congratulate someone ON something''.'),
    ('Lexis and structure', NULL, NULL, 'Hardly had the invigilator announced the start of the examination _____ the power went out.', 'than', 'when', 'then', 'that', 'B', '''Hardly...when'' (and ''Scarcely...when'') is the correct correlative pair; ''No sooner'' takes ''than''.'),
    ('Oral English', NULL, NULL, 'Identify the word that carries the primary stress on the SECOND syllable:', 'FA-ther', 'de-CIDE', 'TA-ble', 'DOC-tor', 'B', '''Decide'' (/dɪˈsaɪd/) is stressed on the second syllable, unlike father, table, and doctor.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('NECO', 'English Language', '2026-11-28 09:00:00+01', 40, 30, 12, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Comprehension', 'Read the passage carefully and answer the question that follows.

Across West Africa, young entrepreneurs are turning everyday community challenges into sustainable enterprises. Where unreliable power once stalled small workshops, solar micro-grids now hum quietly on rooftops; where farmers previously lost harvests to middlemen and poor storage, mobile cold-rooms preserve produce for days. Yet observers warn that enthusiasm alone cannot sustain this momentum: access to patient capital, practical technical training, and predictable regulation remain indispensable if promising startups are to mature into enduring institutions.', NULL::text, 'According to the passage, what is required for promising startups to grow into lasting institutions?', 'Foreign middlemen and larger farms', 'Enthusiasm and social media publicity alone', 'Patient capital, technical training and predictable regulation', 'Free electricity from the national grid', 'C', 'The final sentence explicitly states that access to patient capital, practical technical training, and predictable regulation remain indispensable.'),
    ('Comprehension', 'Read the passage carefully and answer the question that follows.

Across West Africa, young entrepreneurs are turning everyday community challenges into sustainable enterprises. Where unreliable power once stalled small workshops, solar micro-grids now hum quietly on rooftops; where farmers previously lost harvests to middlemen and poor storage, mobile cold-rooms preserve produce for days. Yet observers warn that enthusiasm alone cannot sustain this momentum: access to patient capital, practical technical training, and predictable regulation remain indispensable if promising startups are to mature into enduring institutions.', NULL, 'Which word can best replace ''indispensable'' as used in the passage without changing its meaning?', 'Optional', 'Essential', 'Temporary', 'Expensive', 'B', '''Indispensable'' means absolutely necessary or essential.'),
    ('Lexis and structure', NULL, NULL, 'Neither the principal nor the teachers _____ aware of the sudden change in the timetable.', 'was', 'were', 'is', 'has been', 'B', 'With ''neither...nor'', the verb agrees with the nearer subject (''teachers'', plural), so ''were'' is correct.'),
    ('Lexis and structure', NULL, NULL, 'Each of the candidates _____ required to present a printed slip before entering the CBT hall.', 'are', 'were', 'is', 'have been', 'C', '''Each'' is singular and takes a singular verb (''is'').'),
    ('Synonyms and Antonyms', NULL, NULL, 'Choose the option NEAREST in meaning to the capitalised word: The panel commended the applicant for her CANDID response.', 'Frank', 'Clever', 'Brief', 'Polite', 'A', '''Candid'' means truthful, straightforward, and frank.'),
    ('Synonyms and Antonyms', NULL, NULL, 'Choose the option OPPOSITE in meaning to the capitalised word: His FRUGAL lifestyle surprised his colleagues.', 'Modest', 'Extravagant', 'Careful', 'Quiet', 'B', '''Frugal'' means economical or sparing with money; its antonym is ''extravagant''.'),
    ('Lexis and structure', NULL, NULL, 'If I _____ earlier, I would not have missed the opening session.', 'leave', 'left', 'had left', 'have left', 'C', 'Third conditional (''would not have missed'') requires past perfect (''had left'') in the if-clause.'),
    ('Idioms and Figurative Usage', NULL, NULL, 'When Tunde was asked about the missing file, he beat about the bush. This means Tunde _____.', 'searched the garden thoroughly', 'avoided addressing the main point directly', 'spoke very loudly in anger', 'blamed his junior colleague', 'B', '''To beat about the bush'' is an idiom meaning to avoid coming straight to the point.'),
    ('Oral English', NULL, NULL, 'Choose the word that has a silent consonant letter:', 'Table', 'Plumber', 'Market', 'Sister', 'B', 'In ''plumber'', the letter ''b'' is silent (/ˈplʌmə/).'),
    ('Lexis and structure', NULL, NULL, 'The scholarship committee congratulated Amina _____ her outstanding academic record.', 'for', 'on', 'about', 'with', 'B', 'The standard English collocation is ''congratulate someone ON something''.'),
    ('Lexis and structure', NULL, NULL, 'Hardly had the invigilator announced the start of the examination _____ the power went out.', 'than', 'when', 'then', 'that', 'B', '''Hardly...when'' (and ''Scarcely...when'') is the correct correlative pair; ''No sooner'' takes ''than''.'),
    ('Oral English', NULL, NULL, 'Identify the word that carries the primary stress on the SECOND syllable:', 'FA-ther', 'de-CIDE', 'TA-ble', 'DOC-tor', 'B', '''Decide'' (/dɪˈsaɪd/) is stressed on the second syllable, unlike father, table, and doctor.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('JAMB', 'Mathematics', '2026-11-28 11:00:00+01', 40, 30, 12, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Number bases', NULL::text, NULL::text, 'Convert 11011₂ to base 10.', '25', '27', '29', '31', 'B', '1(16) + 1(8) + 0(4) + 1(2) + 1(1) = 16 + 8 + 0 + 2 + 1 = 27.'),
    ('Indices and logarithms', NULL, NULL, 'Solve for x if 3^(2x − 1) = 27.', '1', '2', '3', '4', 'B', '27 = 3³, so 2x − 1 = 3 ⇒ 2x = 4 ⇒ x = 2.'),
    ('Sets and Venn diagrams', NULL, NULL, 'In a class of 50 students, 32 offer Physics, 28 offer Chemistry, and 4 offer neither. How many offer BOTH subjects?', '10', '12', '14', '16', 'C', 'n(P ∪ C) = 50 − 4 = 46. Both = 32 + 28 − 46 = 14.'),
    ('Algebra', NULL, NULL, 'Find the roots of the quadratic equation x² − 5x + 6 = 0.', '−2 and −3', '1 and 6', '2 and 3', '−1 and 6', 'C', 'x² − 5x + 6 = (x − 2)(x − 3) = 0, so x = 2 or x = 3.'),
    ('Geometry', NULL, '<svg viewBox="0 0 240 220" width="240" height="220" font-family="system-ui" font-size="16"><circle cx="120" cy="115" r="90" fill="none" stroke="#0f172a" stroke-width="2.5"/><circle cx="120" cy="115" r="3"/><text x="112" y="140">O</text><line x1="120" y1="115" x2="46" y2="64" stroke="#0f172a" stroke-width="2"/><line x1="120" y1="115" x2="194" y2="64" stroke="#0f172a" stroke-width="2"/><line x1="46" y1="64" x2="120" y2="205" stroke="#0f172a" stroke-width="2"/><line x1="194" y1="64" x2="120" y2="205" stroke="#0f172a" stroke-width="2"/><text x="104" y="96" fill="#dc2626" font-size="14">124°</text><text x="28" y="60">P</text><text x="200" y="60">Q</text><text x="113" y="222">R</text></svg>', 'In the diagram, O is the centre of the circle and ∠POQ = 124°. Find ∠PRQ.', '56°', '62°', '68°', '124°', 'B', 'Angle at the centre is twice the angle subtended at the circumference on the same arc: 124° ÷ 2 = 62°.'),
    ('Geometry', NULL, NULL, 'Find the sum of the interior angles of a regular octagon.', '720°', '900°', '1080°', '1260°', 'C', 'Sum = (n − 2) × 180° = (8 − 2) × 180° = 6 × 180° = 1080°.'),
    ('Trigonometry', NULL, NULL, 'Evaluate 2 sin 30° + cos 60°.', '1', '1.5', '2', '0.5', 'B', 'sin 30° = 0.5 and cos 60° = 0.5, so 2(0.5) + 0.5 = 1 + 0.5 = 1.5.'),
    ('Statistics and Probability', NULL, NULL, 'The mean of 5, 8, x, 11 and 14 is 10. Find the value of x.', '10', '11', '12', '13', 'C', 'Sum = 5 × 10 = 50. 5 + 8 + 11 + 14 = 38, so x = 50 − 38 = 12.'),
    ('Statistics and Probability', NULL, NULL, 'A bag contains 4 red balls and 6 blue balls. One ball is picked at random. Find the probability that it is red.', '1/5', '2/5', '3/5', '2/3', 'B', 'Total balls = 10; P(red) = 4/10 = 2/5.'),
    ('Algebra', NULL, NULL, 'If 3x − y = 7 and x + y = 5, find the value of y.', '1', '2', '3', '4', 'B', 'Add both equations: 4x = 12 ⇒ x = 3. Since x + y = 5, y = 5 − 3 = 2.'),
    ('Calculus and Mensuration', NULL, NULL, 'Find the derivative of y = 3x³ − 4x + 7 with respect to x.', '9x² − 4', '6x² − 4', '9x² + 7', '3x² − 4', 'A', 'dy/dx = 3(3x²) − 4(1) + 0 = 9x² − 4.'),
    ('Calculus and Mensuration', NULL, NULL, 'Calculate the area of a circle of radius 7 cm. (Take π = 22/7)', '44 cm²', '88 cm²', '154 cm²', '308 cm²', 'C', 'Area = πr² = (22/7) × 7 × 7 = 154 cm².')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('WAEC', 'Biology', '2026-11-28 11:00:00+01', 40, 30, 10, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Cell Biology', NULL::text, NULL::text, 'Which cell organelle is known as the powerhouse of the cell because it is the site of aerobic respiration?', 'Ribosome', 'Mitochondrion', 'Golgi apparatus', 'Lysosome', 'B', 'Mitochondria generate ATP during cellular aerobic respiration.'),
    ('Cell Biology', NULL, NULL, 'The movement of water molecules from a dilute solution into a concentrated solution across a selectively permeable membrane is _____.', 'diffusion', 'active transport', 'osmosis', 'plasmolysis', 'C', 'Osmosis is the movement of water molecules from higher water potential (dilute) to lower water potential through a semi-permeable membrane.'),
    ('Plant and Animal Physiology', NULL, NULL, 'Which blood vessel carries oxygenated blood from the lungs directly to the left atrium of the mammalian heart?', 'Pulmonary artery', 'Pulmonary vein', 'Aorta', 'Vena cava', 'B', 'The pulmonary vein is the only vein that carries oxygenated blood — from the lungs to the left atrium.'),
    ('Genetics and Evolution', NULL, NULL, 'When two heterozygous tall pea plants (Tt × Tt) are crossed, what is the phenotypic ratio of tall to dwarf offspring?', '1 : 1', '2 : 1', '3 : 1', '1 : 2 : 1', 'C', 'Tt × Tt gives TT, Tt, Tt (3 tall) and tt (1 dwarf) ⇒ 3 : 1 phenotypic ratio.'),
    ('Ecology', NULL, NULL, 'Which instrument is used to measure wind speed in an ecological habitat?', 'Wind vane', 'Anemometer', 'Hygrometer', 'Barometer', 'B', 'An anemometer measures wind speed, whereas a wind vane indicates wind direction.'),
    ('Classification and Adaptation', NULL, NULL, 'Insects are distinguished from spiders (arachnids) because insects possess _____.', 'four pairs of walking legs', 'three pairs of walking legs and one pair of antennae', 'no exoskeleton', 'gills for breathing', 'B', 'Insects have 3 body divisions, 3 pairs (6) legs, and 1 pair of antennae; arachnids have 4 pairs (8) legs and no antennae.'),
    ('Plant and Animal Physiology', NULL, NULL, 'Which enzyme in human saliva begins the chemical digestion of cooked starch into maltose?', 'Pepsin', 'Ptyalin (salivary amylase)', 'Trypsin', 'Lipase', 'B', 'Ptyalin (salivary amylase) hydrolyses cooked starch into maltose in the mouth.'),
    ('Ecology', NULL, NULL, 'In any food chain, green plants are classified as _____.', 'primary consumers', 'decomposers', 'producers (autotrophs)', 'secondary consumers', 'C', 'Green plants synthesize organic food via photosynthesis and form the base of the food chain as producers.'),
    ('Plant and Animal Physiology', NULL, NULL, 'Deficiency of Vitamin C (ascorbic acid) in the human diet causes _____.', 'rickets', 'beriberi', 'scurvy', 'night blindness', 'C', 'Lack of Vitamin C causes scurvy (bleeding gums and poor wound healing).'),
    ('Genetics and Evolution', NULL, NULL, 'A person with blood group O can donate blood safely to all ABO groups because group O red cells lack _____.', 'plasma', 'haemoglobin', 'A and B antigens', 'white blood cells', 'C', 'Group O red blood cells carry neither A nor B antigens on their surface, preventing agglutination in recipients.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('NECO', 'Mathematics', '2026-11-28 11:00:00+01', 40, 30, 12, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Number bases', NULL::text, NULL::text, 'Convert 11011₂ to base 10.', '25', '27', '29', '31', 'B', '1(16) + 1(8) + 0(4) + 1(2) + 1(1) = 16 + 8 + 0 + 2 + 1 = 27.'),
    ('Indices and logarithms', NULL, NULL, 'Solve for x if 3^(2x − 1) = 27.', '1', '2', '3', '4', 'B', '27 = 3³, so 2x − 1 = 3 ⇒ 2x = 4 ⇒ x = 2.'),
    ('Sets and Venn diagrams', NULL, NULL, 'In a class of 50 students, 32 offer Physics, 28 offer Chemistry, and 4 offer neither. How many offer BOTH subjects?', '10', '12', '14', '16', 'C', 'n(P ∪ C) = 50 − 4 = 46. Both = 32 + 28 − 46 = 14.'),
    ('Algebra', NULL, NULL, 'Find the roots of the quadratic equation x² − 5x + 6 = 0.', '−2 and −3', '1 and 6', '2 and 3', '−1 and 6', 'C', 'x² − 5x + 6 = (x − 2)(x − 3) = 0, so x = 2 or x = 3.'),
    ('Geometry', NULL, '<svg viewBox="0 0 240 220" width="240" height="220" font-family="system-ui" font-size="16"><circle cx="120" cy="115" r="90" fill="none" stroke="#0f172a" stroke-width="2.5"/><circle cx="120" cy="115" r="3"/><text x="112" y="140">O</text><line x1="120" y1="115" x2="46" y2="64" stroke="#0f172a" stroke-width="2"/><line x1="120" y1="115" x2="194" y2="64" stroke="#0f172a" stroke-width="2"/><line x1="46" y1="64" x2="120" y2="205" stroke="#0f172a" stroke-width="2"/><line x1="194" y1="64" x2="120" y2="205" stroke="#0f172a" stroke-width="2"/><text x="104" y="96" fill="#dc2626" font-size="14">124°</text><text x="28" y="60">P</text><text x="200" y="60">Q</text><text x="113" y="222">R</text></svg>', 'In the diagram, O is the centre of the circle and ∠POQ = 124°. Find ∠PRQ.', '56°', '62°', '68°', '124°', 'B', 'Angle at the centre is twice the angle subtended at the circumference on the same arc: 124° ÷ 2 = 62°.'),
    ('Geometry', NULL, NULL, 'Find the sum of the interior angles of a regular octagon.', '720°', '900°', '1080°', '1260°', 'C', 'Sum = (n − 2) × 180° = (8 − 2) × 180° = 6 × 180° = 1080°.'),
    ('Trigonometry', NULL, NULL, 'Evaluate 2 sin 30° + cos 60°.', '1', '1.5', '2', '0.5', 'B', 'sin 30° = 0.5 and cos 60° = 0.5, so 2(0.5) + 0.5 = 1 + 0.5 = 1.5.'),
    ('Statistics and Probability', NULL, NULL, 'The mean of 5, 8, x, 11 and 14 is 10. Find the value of x.', '10', '11', '12', '13', 'C', 'Sum = 5 × 10 = 50. 5 + 8 + 11 + 14 = 38, so x = 50 − 38 = 12.'),
    ('Statistics and Probability', NULL, NULL, 'A bag contains 4 red balls and 6 blue balls. One ball is picked at random. Find the probability that it is red.', '1/5', '2/5', '3/5', '2/3', 'B', 'Total balls = 10; P(red) = 4/10 = 2/5.'),
    ('Algebra', NULL, NULL, 'If 3x − y = 7 and x + y = 5, find the value of y.', '1', '2', '3', '4', 'B', 'Add both equations: 4x = 12 ⇒ x = 3. Since x + y = 5, y = 5 − 3 = 2.'),
    ('Calculus and Mensuration', NULL, NULL, 'Find the derivative of y = 3x³ − 4x + 7 with respect to x.', '9x² − 4', '6x² − 4', '9x² + 7', '3x² − 4', 'A', 'dy/dx = 3(3x²) − 4(1) + 0 = 9x² − 4.'),
    ('Calculus and Mensuration', NULL, NULL, 'Calculate the area of a circle of radius 7 cm. (Take π = 22/7)', '44 cm²', '88 cm²', '154 cm²', '308 cm²', 'C', 'Area = πr² = (22/7) × 7 × 7 = 154 cm².')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('JAMB', 'Physics', '2026-11-28 13:30:00+01', 40, 30, 10, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Motion and Mechanics', NULL::text, NULL::text, 'A car accelerates uniformly from rest at 3 m/s² for 8 s. Calculate the distance covered.', '24 m', '48 m', '96 m', '192 m', 'C', 'Using s = ut + ½at² with u = 0: s = 0 + ½ × 3 × 8² = 1.5 × 64 = 96 m.'),
    ('Work, Energy and Power', NULL, NULL, 'A boy of mass 50 kg runs up a staircase of vertical height 6 m in 10 s. Find his power output. (g = 10 m/s²)', '30 W', '300 W', '500 W', '3000 W', 'B', 'Power = mgh / t = (50 × 10 × 6) / 10 = 3000 / 10 = 300 W.'),
    ('Electricity and Magnetism', NULL, NULL, 'Two resistors of 6 Ω and 3 Ω are connected in parallel. What is their combined resistance?', '2 Ω', '4.5 Ω', '9 Ω', '18 Ω', 'A', '1/R = 1/6 + 1/3 = 3/6 = 1/2, so R = 2 Ω.'),
    ('Waves, Light and Sound', NULL, NULL, 'A wave of frequency 250 Hz travels with a speed of 350 m/s. Calculate its wavelength.', '0.71 m', '1.40 m', '2.50 m', '87,500 m', 'B', 'λ = v / f = 350 / 250 = 1.40 m.'),
    ('Heat and Gas Laws', NULL, NULL, 'A fixed mass of gas occupies 400 cm³ at 27 °C. At what temperature in °C will its volume double at constant pressure?', '54 °C', '300 °C', '327 °C', '600 °C', 'C', 'T₁ = 27 + 273 = 300 K. By Charles'' law, V₂/V₁ = T₂/T₁ ⇒ T₂ = 2 × 300 = 600 K = 600 − 273 = 327 °C.'),
    ('Electricity and Magnetism', NULL, NULL, 'Calculate the quantity of electric charge passing through a conductor carrying a current of 2.5 A for 4 minutes.', '10 C', '100 C', '600 C', '1000 C', 'C', 'Q = It = 2.5 A × (4 × 60 s) = 2.5 × 240 = 600 C.'),
    ('Modern Physics', NULL, NULL, 'A radioactive isotope has a half-life of 5 days. What fraction of the original sample remains undecayed after 15 days?', '1/3', '1/4', '1/8', '1/16', 'C', 'Number of half-lives = 15 / 5 = 3. Fraction remaining = (1/2)³ = 1/8.'),
    ('Motion and Mechanics', NULL, NULL, 'Which of the following is a vector quantity?', 'Speed', 'Work', 'Displacement', 'Mass', 'C', 'Displacement has both magnitude and direction, making it a vector quantity.'),
    ('Waves, Light and Sound', NULL, NULL, 'An object is placed 15 cm in front of a converging lens of focal length 10 cm. Find the image distance.', '6 cm', '25 cm', '30 cm', '45 cm', 'C', '1/f = 1/u + 1/v ⇒ 1/10 = 1/15 + 1/v ⇒ 1/v = 1/10 − 1/15 = 1/30 ⇒ v = 30 cm.'),
    ('Work, Energy and Power', NULL, NULL, 'A stone of mass 0.5 kg is dropped from a height of 20 m. Find its kinetic energy just before hitting the ground. (g = 10 m/s²)', '10 J', '50 J', '100 J', '200 J', 'C', 'By conservation of energy, KE at impact = initial PE = mgh = 0.5 × 10 × 20 = 100 J.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('WAEC', 'Chemistry', '2026-11-28 13:30:00+01', 40, 30, 10, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Atomic Structure and Bonding', NULL::text, NULL::text, 'An element X has atomic number 17. What type of bond does X form with sodium (atomic number 11)?', 'Covalent', 'Electrovalent (ionic)', 'Metallic', 'Coordinate (dative)', 'B', 'Sodium (2,8,1) transfers 1 valence electron to chlorine-like X (2,8,7), forming an electrovalent (ionic) bond.'),
    ('Stoichiometry and Mole Concept', NULL, NULL, 'Calculate the number of moles in 11 g of carbon(IV) oxide, CO₂. (C = 12, O = 16)', '0.10 mol', '0.25 mol', '0.50 mol', '4.00 mol', 'B', 'Molar mass of CO₂ = 12 + 2(16) = 44 g/mol. Moles = 11 / 44 = 0.25 mol.'),
    ('Acids, Bases and Salts', NULL, NULL, 'What is the pH of a 0.001 mol/dm³ solution of HCl, assuming complete ionization?', '1', '2', '3', '11', 'C', '[H⁺] = 10⁻³ mol/dm³, so pH = −log₁₀(10⁻³) = 3.'),
    ('Electrochemistry and Redox', NULL, NULL, 'Determine the oxidation number of manganese (Mn) in KMnO₄.', '+2', '+4', '+6', '+7', 'D', '1(+1) + Mn + 4(−2) = 0 ⇒ 1 + Mn − 8 = 0 ⇒ Mn = +7.'),
    ('Gas Laws', NULL, NULL, 'Which gas diffuses FASTEST under the same temperature and pressure? (H = 1, C = 12, N = 14, O = 16, S = 32)', 'SO₂', 'CO₂', 'NH₃', 'O₂', 'C', 'By Graham''s law, the gas with the smallest molar mass diffuses fastest: NH₃ = 17, O₂ = 32, CO₂ = 44, SO₂ = 64.'),
    ('Organic Chemistry', NULL, NULL, 'What is the general molecular formula of the alkene homologous series?', 'CₙH₂ₙ₊₂', 'CₙH₂ₙ', 'CₙH₂ₙ₋₂', 'CₙH₂ₙ₊₁OH', 'B', 'Alkenes are unsaturated hydrocarbons containing one C=C double bond with general formula CₙH₂ₙ.'),
    ('Organic Chemistry', NULL, NULL, 'The reaction between an alkanol and an alkanoic acid in the presence of concentrated H₂SO₄ is called _____.', 'saponification', 'esterification', 'hydrogenation', 'fermentation', 'B', 'Alkanol + alkanoic acid ⇌ alkyl alkanoate (ester) + water; this reversible reaction is esterification.'),
    ('Atomic Structure and Bonding', NULL, NULL, 'Isotopes of the same element have the same number of _____.', 'neutrons', 'protons', 'nucleons', 'mass numbers', 'B', 'Isotopes have the same atomic number (protons) but different numbers of neutrons.'),
    ('Acids, Bases and Salts', NULL, NULL, 'Which of the following salts is insoluble in water?', 'NaCl', 'KNO₃', 'AgCl', 'NH₄Cl', 'C', 'All chlorides are soluble in cold water except AgCl and PbCl₂.'),
    ('Stoichiometry and Mole Concept', NULL, NULL, 'What volume does 0.5 mole of oxygen gas occupy at STP? (Molar volume at STP = 22.4 dm³)', '5.6 dm³', '11.2 dm³', '22.4 dm³', '44.8 dm³', 'B', 'Volume = moles × 22.4 dm³ = 0.5 × 22.4 = 11.2 dm³.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('NECO', 'Physics', '2026-11-28 13:30:00+01', 40, 30, 10, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Motion and Mechanics', NULL::text, NULL::text, 'A car accelerates uniformly from rest at 3 m/s² for 8 s. Calculate the distance covered.', '24 m', '48 m', '96 m', '192 m', 'C', 'Using s = ut + ½at² with u = 0: s = 0 + ½ × 3 × 8² = 1.5 × 64 = 96 m.'),
    ('Work, Energy and Power', NULL, NULL, 'A boy of mass 50 kg runs up a staircase of vertical height 6 m in 10 s. Find his power output. (g = 10 m/s²)', '30 W', '300 W', '500 W', '3000 W', 'B', 'Power = mgh / t = (50 × 10 × 6) / 10 = 3000 / 10 = 300 W.'),
    ('Electricity and Magnetism', NULL, NULL, 'Two resistors of 6 Ω and 3 Ω are connected in parallel. What is their combined resistance?', '2 Ω', '4.5 Ω', '9 Ω', '18 Ω', 'A', '1/R = 1/6 + 1/3 = 3/6 = 1/2, so R = 2 Ω.'),
    ('Waves, Light and Sound', NULL, NULL, 'A wave of frequency 250 Hz travels with a speed of 350 m/s. Calculate its wavelength.', '0.71 m', '1.40 m', '2.50 m', '87,500 m', 'B', 'λ = v / f = 350 / 250 = 1.40 m.'),
    ('Heat and Gas Laws', NULL, NULL, 'A fixed mass of gas occupies 400 cm³ at 27 °C. At what temperature in °C will its volume double at constant pressure?', '54 °C', '300 °C', '327 °C', '600 °C', 'C', 'T₁ = 27 + 273 = 300 K. By Charles'' law, V₂/V₁ = T₂/T₁ ⇒ T₂ = 2 × 300 = 600 K = 600 − 273 = 327 °C.'),
    ('Electricity and Magnetism', NULL, NULL, 'Calculate the quantity of electric charge passing through a conductor carrying a current of 2.5 A for 4 minutes.', '10 C', '100 C', '600 C', '1000 C', 'C', 'Q = It = 2.5 A × (4 × 60 s) = 2.5 × 240 = 600 C.'),
    ('Modern Physics', NULL, NULL, 'A radioactive isotope has a half-life of 5 days. What fraction of the original sample remains undecayed after 15 days?', '1/3', '1/4', '1/8', '1/16', 'C', 'Number of half-lives = 15 / 5 = 3. Fraction remaining = (1/2)³ = 1/8.'),
    ('Motion and Mechanics', NULL, NULL, 'Which of the following is a vector quantity?', 'Speed', 'Work', 'Displacement', 'Mass', 'C', 'Displacement has both magnitude and direction, making it a vector quantity.'),
    ('Waves, Light and Sound', NULL, NULL, 'An object is placed 15 cm in front of a converging lens of focal length 10 cm. Find the image distance.', '6 cm', '25 cm', '30 cm', '45 cm', 'C', '1/f = 1/u + 1/v ⇒ 1/10 = 1/15 + 1/v ⇒ 1/v = 1/10 − 1/15 = 1/30 ⇒ v = 30 cm.'),
    ('Work, Energy and Power', NULL, NULL, 'A stone of mass 0.5 kg is dropped from a height of 20 m. Find its kinetic energy just before hitting the ground. (g = 10 m/s²)', '10 J', '50 J', '100 J', '200 J', 'C', 'By conservation of energy, KE at impact = initial PE = mgh = 0.5 × 10 × 20 = 100 J.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('JAMB', 'Chemistry', '2026-11-28 15:30:00+01', 40, 30, 10, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Atomic Structure and Bonding', NULL::text, NULL::text, 'An element X has atomic number 17. What type of bond does X form with sodium (atomic number 11)?', 'Covalent', 'Electrovalent (ionic)', 'Metallic', 'Coordinate (dative)', 'B', 'Sodium (2,8,1) transfers 1 valence electron to chlorine-like X (2,8,7), forming an electrovalent (ionic) bond.'),
    ('Stoichiometry and Mole Concept', NULL, NULL, 'Calculate the number of moles in 11 g of carbon(IV) oxide, CO₂. (C = 12, O = 16)', '0.10 mol', '0.25 mol', '0.50 mol', '4.00 mol', 'B', 'Molar mass of CO₂ = 12 + 2(16) = 44 g/mol. Moles = 11 / 44 = 0.25 mol.'),
    ('Acids, Bases and Salts', NULL, NULL, 'What is the pH of a 0.001 mol/dm³ solution of HCl, assuming complete ionization?', '1', '2', '3', '11', 'C', '[H⁺] = 10⁻³ mol/dm³, so pH = −log₁₀(10⁻³) = 3.'),
    ('Electrochemistry and Redox', NULL, NULL, 'Determine the oxidation number of manganese (Mn) in KMnO₄.', '+2', '+4', '+6', '+7', 'D', '1(+1) + Mn + 4(−2) = 0 ⇒ 1 + Mn − 8 = 0 ⇒ Mn = +7.'),
    ('Gas Laws', NULL, NULL, 'Which gas diffuses FASTEST under the same temperature and pressure? (H = 1, C = 12, N = 14, O = 16, S = 32)', 'SO₂', 'CO₂', 'NH₃', 'O₂', 'C', 'By Graham''s law, the gas with the smallest molar mass diffuses fastest: NH₃ = 17, O₂ = 32, CO₂ = 44, SO₂ = 64.'),
    ('Organic Chemistry', NULL, NULL, 'What is the general molecular formula of the alkene homologous series?', 'CₙH₂ₙ₊₂', 'CₙH₂ₙ', 'CₙH₂ₙ₋₂', 'CₙH₂ₙ₊₁OH', 'B', 'Alkenes are unsaturated hydrocarbons containing one C=C double bond with general formula CₙH₂ₙ.'),
    ('Organic Chemistry', NULL, NULL, 'The reaction between an alkanol and an alkanoic acid in the presence of concentrated H₂SO₄ is called _____.', 'saponification', 'esterification', 'hydrogenation', 'fermentation', 'B', 'Alkanol + alkanoic acid ⇌ alkyl alkanoate (ester) + water; this reversible reaction is esterification.'),
    ('Atomic Structure and Bonding', NULL, NULL, 'Isotopes of the same element have the same number of _____.', 'neutrons', 'protons', 'nucleons', 'mass numbers', 'B', 'Isotopes have the same atomic number (protons) but different numbers of neutrons.'),
    ('Acids, Bases and Salts', NULL, NULL, 'Which of the following salts is insoluble in water?', 'NaCl', 'KNO₃', 'AgCl', 'NH₄Cl', 'C', 'All chlorides are soluble in cold water except AgCl and PbCl₂.'),
    ('Stoichiometry and Mole Concept', NULL, NULL, 'What volume does 0.5 mole of oxygen gas occupy at STP? (Molar volume at STP = 22.4 dm³)', '5.6 dm³', '11.2 dm³', '22.4 dm³', '44.8 dm³', 'B', 'Volume = moles × 22.4 dm³ = 0.5 × 22.4 = 11.2 dm³.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('WAEC', 'Physics', '2026-11-28 15:30:00+01', 40, 30, 10, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Motion and Mechanics', NULL::text, NULL::text, 'A car accelerates uniformly from rest at 3 m/s² for 8 s. Calculate the distance covered.', '24 m', '48 m', '96 m', '192 m', 'C', 'Using s = ut + ½at² with u = 0: s = 0 + ½ × 3 × 8² = 1.5 × 64 = 96 m.'),
    ('Work, Energy and Power', NULL, NULL, 'A boy of mass 50 kg runs up a staircase of vertical height 6 m in 10 s. Find his power output. (g = 10 m/s²)', '30 W', '300 W', '500 W', '3000 W', 'B', 'Power = mgh / t = (50 × 10 × 6) / 10 = 3000 / 10 = 300 W.'),
    ('Electricity and Magnetism', NULL, NULL, 'Two resistors of 6 Ω and 3 Ω are connected in parallel. What is their combined resistance?', '2 Ω', '4.5 Ω', '9 Ω', '18 Ω', 'A', '1/R = 1/6 + 1/3 = 3/6 = 1/2, so R = 2 Ω.'),
    ('Waves, Light and Sound', NULL, NULL, 'A wave of frequency 250 Hz travels with a speed of 350 m/s. Calculate its wavelength.', '0.71 m', '1.40 m', '2.50 m', '87,500 m', 'B', 'λ = v / f = 350 / 250 = 1.40 m.'),
    ('Heat and Gas Laws', NULL, NULL, 'A fixed mass of gas occupies 400 cm³ at 27 °C. At what temperature in °C will its volume double at constant pressure?', '54 °C', '300 °C', '327 °C', '600 °C', 'C', 'T₁ = 27 + 273 = 300 K. By Charles'' law, V₂/V₁ = T₂/T₁ ⇒ T₂ = 2 × 300 = 600 K = 600 − 273 = 327 °C.'),
    ('Electricity and Magnetism', NULL, NULL, 'Calculate the quantity of electric charge passing through a conductor carrying a current of 2.5 A for 4 minutes.', '10 C', '100 C', '600 C', '1000 C', 'C', 'Q = It = 2.5 A × (4 × 60 s) = 2.5 × 240 = 600 C.'),
    ('Modern Physics', NULL, NULL, 'A radioactive isotope has a half-life of 5 days. What fraction of the original sample remains undecayed after 15 days?', '1/3', '1/4', '1/8', '1/16', 'C', 'Number of half-lives = 15 / 5 = 3. Fraction remaining = (1/2)³ = 1/8.'),
    ('Motion and Mechanics', NULL, NULL, 'Which of the following is a vector quantity?', 'Speed', 'Work', 'Displacement', 'Mass', 'C', 'Displacement has both magnitude and direction, making it a vector quantity.'),
    ('Waves, Light and Sound', NULL, NULL, 'An object is placed 15 cm in front of a converging lens of focal length 10 cm. Find the image distance.', '6 cm', '25 cm', '30 cm', '45 cm', 'C', '1/f = 1/u + 1/v ⇒ 1/10 = 1/15 + 1/v ⇒ 1/v = 1/10 − 1/15 = 1/30 ⇒ v = 30 cm.'),
    ('Work, Energy and Power', NULL, NULL, 'A stone of mass 0.5 kg is dropped from a height of 20 m. Find its kinetic energy just before hitting the ground. (g = 10 m/s²)', '10 J', '50 J', '100 J', '200 J', 'C', 'By conservation of energy, KE at impact = initial PE = mgh = 0.5 × 10 × 20 = 100 J.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('NECO', 'Chemistry', '2026-11-28 15:30:00+01', 40, 30, 10, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Atomic Structure and Bonding', NULL::text, NULL::text, 'An element X has atomic number 17. What type of bond does X form with sodium (atomic number 11)?', 'Covalent', 'Electrovalent (ionic)', 'Metallic', 'Coordinate (dative)', 'B', 'Sodium (2,8,1) transfers 1 valence electron to chlorine-like X (2,8,7), forming an electrovalent (ionic) bond.'),
    ('Stoichiometry and Mole Concept', NULL, NULL, 'Calculate the number of moles in 11 g of carbon(IV) oxide, CO₂. (C = 12, O = 16)', '0.10 mol', '0.25 mol', '0.50 mol', '4.00 mol', 'B', 'Molar mass of CO₂ = 12 + 2(16) = 44 g/mol. Moles = 11 / 44 = 0.25 mol.'),
    ('Acids, Bases and Salts', NULL, NULL, 'What is the pH of a 0.001 mol/dm³ solution of HCl, assuming complete ionization?', '1', '2', '3', '11', 'C', '[H⁺] = 10⁻³ mol/dm³, so pH = −log₁₀(10⁻³) = 3.'),
    ('Electrochemistry and Redox', NULL, NULL, 'Determine the oxidation number of manganese (Mn) in KMnO₄.', '+2', '+4', '+6', '+7', 'D', '1(+1) + Mn + 4(−2) = 0 ⇒ 1 + Mn − 8 = 0 ⇒ Mn = +7.'),
    ('Gas Laws', NULL, NULL, 'Which gas diffuses FASTEST under the same temperature and pressure? (H = 1, C = 12, N = 14, O = 16, S = 32)', 'SO₂', 'CO₂', 'NH₃', 'O₂', 'C', 'By Graham''s law, the gas with the smallest molar mass diffuses fastest: NH₃ = 17, O₂ = 32, CO₂ = 44, SO₂ = 64.'),
    ('Organic Chemistry', NULL, NULL, 'What is the general molecular formula of the alkene homologous series?', 'CₙH₂ₙ₊₂', 'CₙH₂ₙ', 'CₙH₂ₙ₋₂', 'CₙH₂ₙ₊₁OH', 'B', 'Alkenes are unsaturated hydrocarbons containing one C=C double bond with general formula CₙH₂ₙ.'),
    ('Organic Chemistry', NULL, NULL, 'The reaction between an alkanol and an alkanoic acid in the presence of concentrated H₂SO₄ is called _____.', 'saponification', 'esterification', 'hydrogenation', 'fermentation', 'B', 'Alkanol + alkanoic acid ⇌ alkyl alkanoate (ester) + water; this reversible reaction is esterification.'),
    ('Atomic Structure and Bonding', NULL, NULL, 'Isotopes of the same element have the same number of _____.', 'neutrons', 'protons', 'nucleons', 'mass numbers', 'B', 'Isotopes have the same atomic number (protons) but different numbers of neutrons.'),
    ('Acids, Bases and Salts', NULL, NULL, 'Which of the following salts is insoluble in water?', 'NaCl', 'KNO₃', 'AgCl', 'NH₄Cl', 'C', 'All chlorides are soluble in cold water except AgCl and PbCl₂.'),
    ('Stoichiometry and Mole Concept', NULL, NULL, 'What volume does 0.5 mole of oxygen gas occupy at STP? (Molar volume at STP = 22.4 dm³)', '5.6 dm³', '11.2 dm³', '22.4 dm³', '44.8 dm³', 'B', 'Volume = moles × 22.4 dm³ = 0.5 × 22.4 = 11.2 dm³.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('JAMB', 'Economics', '2026-11-28 17:30:00+01', 40, 30, 10, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Basic Economic Concepts', NULL::text, NULL::text, 'A student has ₦5,000 and needs a textbook (₦5,000) or a pair of shoes (₦5,000). If she buys the textbook, the pair of shoes represents the _____.', 'money cost', 'scarcity', 'opportunity cost', 'marginal cost', 'C', 'Opportunity cost (real cost) is the next best alternative sacrificed in order to satisfy a want.'),
    ('Demand, Supply and Elasticity', NULL, NULL, 'When the price of a commodity falls from ₦100 to ₦80, quantity demanded rises from 50 units to 70 units. Calculate the price elasticity of demand.', '0.5', '1.0', '2.0', '2.5', 'C', '%ΔQd = (20/50)×100 = 40%; %ΔP = (20/100)×100 = 20%. PED = 40% / 20% = 2.0.'),
    ('Production, Cost and Market Structures', NULL, NULL, 'If a firm''s Total Fixed Cost is ₦12,000 and Total Variable Cost for 100 units is ₦28,000, what is the Average Total Cost (ATC)?', '₦120', '₦280', '₦400', '₦40,000', 'C', 'TC = 12,000 + 28,000 = ₦40,000. ATC = TC / Q = 40,000 / 100 = ₦400.'),
    ('Money, Banking and Inflation', NULL, NULL, 'To curb inflation in the economy, the Central Bank of Nigeria (CBN) will _____ in Open Market Operations.', 'buy treasury bills from the public', 'sell government securities to commercial banks and the public', 'reduce the cash reserve ratio', 'lower the monetary policy rate', 'B', 'Selling securities withdraws excess liquidity from banks and the public, reducing aggregate money supply.'),
    ('National Income and Public Finance', NULL, NULL, 'Which of the following is an example of an INDIRECT tax?', 'Pay-As-You-Earn (PAYE)', 'Company income tax', 'Value Added Tax (VAT)', 'Capital gains tax', 'C', 'VAT is levied on goods and services rather than directly on personal or corporate income.'),
    ('Production, Cost and Market Structures', NULL, NULL, 'A market structure characterized by a single seller of a commodity with no close substitutes and strong barriers to entry is _____.', 'perfect competition', 'monopolistic competition', 'monopoly', 'duopoly', 'C', 'A pure monopoly has one seller, no close substitutes, and blocked entry.'),
    ('Demand, Supply and Elasticity', NULL, NULL, 'Petrol and motor cars are examples of _____.', 'competitive (substitute) demand', 'complementary (joint) demand', 'composite demand', 'derived supply', 'B', 'Cars and petrol are used together, so they exhibit joint / complementary demand.'),
    ('Money, Banking and Inflation', NULL, NULL, 'Inflation caused by rising wages and prices of raw materials is known as _____.', 'demand-pull inflation', 'cost-push inflation', 'creeping deflation', 'stagflation only', 'B', 'Rising costs of factors of production push up general prices, known as cost-push inflation.'),
    ('Basic Economic Concepts', NULL, NULL, 'In a capitalist (free market) economy, resource allocation is primarily determined by _____.', 'central planning boards', 'the price mechanism', 'traditional rulers', 'trade unions', 'B', 'In a free market economy, forces of demand and supply (the price mechanism) allocate scarce resources.'),
    ('National Income and Public Finance', NULL, NULL, 'A tax system in which the tax rate increases as the taxpayer''s income increases is _____.', 'regressive', 'proportional', 'progressive', 'indirect', 'C', 'A progressive tax takes a higher percentage from higher-income earners (e.g. PAYE).')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('WAEC', 'Government', '2026-11-28 17:30:00+01', 40, 30, 10, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Constitutions and Citizenship', NULL::text, NULL::text, 'Which colonial constitution first introduced the elective principle into Nigeria?', 'Richards Constitution of 1946', 'Clifford Constitution of 1922', 'Macpherson Constitution of 1951', 'Lyttleton Constitution of 1954', 'B', 'Sir Hugh Clifford''s 1922 Constitution introduced the elective principle (3 seats for Lagos, 1 for Calabar).'),
    ('Organs and Systems of Government', NULL, NULL, 'The doctrine of separation of powers was popularized by the French political philosopher _____.', 'John Locke', 'Baron de Montesquieu', 'A.V. Dicey', 'Karl Marx', 'B', 'Montesquieu articulated separation of powers among the legislature, executive, and judiciary in ''The Spirit of the Laws'' (1748).'),
    ('Pre-colonial and Colonial Administration', NULL, NULL, 'In the pre-colonial Oyo Empire, which council served as kingmakers and checked the powers of the Alaafin?', 'Ogboni', 'Oyomesi', 'Aare-Ona-Kakanfo', 'Age grades', 'B', 'The Oyomesi (led by the Bashorun) were the seven hereditary kingmakers who checked the Alaafin''s authority.'),
    ('Constitutions and Citizenship', NULL, NULL, 'Which constitution formally established true federalism in Nigeria by sharing powers between the central and regional governments?', '1922 Clifford Constitution', '1946 Richards Constitution', '1954 Lyttleton Constitution', '1963 Republican Constitution', 'C', 'The 1954 Lyttleton Constitution established the federal structure in Nigeria with exclusive, concurrent, and residual lists.'),
    ('Organs and Systems of Government', NULL, NULL, 'In a parliamentary (cabinet) system of government, the Head of Government is the _____.', 'Ceremonial President', 'Prime Minister', 'Chief Justice', 'Senate President', 'B', 'In a parliamentary system, the Prime Minister heads the cabinet and exercises real executive power, while the Monarch/President is ceremonial Head of State.'),
    ('Political Parties, Elections and Pressure Groups', NULL, NULL, 'Unlike a political party, the primary objective of a pressure group is to _____.', 'contest elections and form the government', 'influence government policies in favour of its members', 'appoint judges to the Supreme Court', 'conduct national population censuses', 'B', 'Pressure groups do not contest to capture state power; they lobby and influence government decisions.'),
    ('International Organizations', NULL, NULL, 'The Economic Community of West African States (ECOWAS) was founded on 28 May 1975 in _____.', 'Accra', 'Abuja', 'Lagos', 'Lomé', 'C', 'The Treaty of Lagos establishing ECOWAS was signed in Lagos on 28 May 1975 (the Secretariat later moved to Abuja).'),
    ('Constitutions and Citizenship', NULL, NULL, 'Nigeria became a Republic, replacing the Queen of England with a ceremonial President as Head of State, in _____.', '1960', '1963', '1979', '1999', 'B', 'On 1 October 1963, Nigeria adopted the Republican Constitution with Dr Nnamdi Azikiwe as ceremonial President.'),
    ('Pre-colonial and Colonial Administration', NULL, NULL, 'Why did Lord Lugard''s Indirect Rule policy meet strong resistance in Eastern Nigeria (Igboland)?', 'Absence of centralized traditional rulers with absolute tax-collecting authority', 'Presence of too many emirates', 'Complete lack of educated elites', 'Abundance of British district officers', 'A', 'Traditional Igbo society was largely acephalous/republican without centralized monarchs, so British-appointed ''Warrant Chiefs'' were rejected.'),
    ('International Organizations', NULL, NULL, 'Which organ of the United Nations has five permanent members wielding veto power?', 'General Assembly', 'Security Council', 'International Court of Justice', 'Secretariat', 'B', 'The UN Security Council has 5 permanent veto-holding members (USA, UK, France, Russia, China) and 10 non-permanent members.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('NECO', 'Commerce', '2026-11-28 17:30:00+01', 40, 30, 10, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Trade and Aids to Trade', NULL::text, NULL::text, 'Commerce is broadly divided into _____.', 'industry and agriculture', 'trade and aids to trade', 'wholesaling and mining', 'import and manufacturing', 'B', 'Commerce comprises Trade (home and foreign) and Aids to Trade (banking, insurance, transport, warehousing, advertising, communication).'),
    ('Business Units', NULL, NULL, 'A business organization owned by between 2 and 20 persons sharing profits and unlimited liability is typically a _____.', 'sole proprietorship', 'partnership', 'public limited company', 'public corporation', 'B', 'An ordinary partnership has 2 to 20 partners (up to 10 in banking) who share profits and usually bear unlimited liability.'),
    ('Money, Banking and Insurance', NULL, NULL, 'Which principle of insurance requires the insured to disclose all material facts honestly before the policy is signed?', 'Indemnity', 'Subrogation', 'Utmost good faith (Uberrimae fidei)', 'Contribution', 'C', 'Uberrimae fidei (utmost good faith) obliges both parties to reveal every material fact affecting the risk.'),
    ('Marketing, Stock Exchange and Consumer Protection', NULL, NULL, 'The four elements of the marketing mix (the 4 Ps) are _____.', 'People, Profit, Power and Policy', 'Product, Price, Place and Promotion', 'Planning, Purchasing, Packaging and Posting', 'Production, Privatization, Pricing and Publicity', 'B', 'The classic marketing mix consists of Product, Price, Place (distribution), and Promotion.'),
    ('Trade and Aids to Trade', NULL, NULL, 'Which aid to trade bridges the time gap between when seasonal goods are produced and when consumers demand them?', 'Advertising', 'Warehousing', 'Insurance', 'Communication', 'B', 'Warehousing stores goods safely from the time of production until they are needed in the market.'),
    ('Money, Banking and Insurance', NULL, NULL, 'Two parallel lines drawn across the face of a cheque make it a _____.', 'dishonoured cheque', 'crossed cheque (payable only into a bank account)', 'stale cheque', 'post-dated cheque', 'B', 'Crossing a cheque with two parallel transverse lines ensures it cannot be cashed over the counter; it must be paid into a bank account.'),
    ('Business Units', NULL, NULL, 'The document that regulates the INTERNAL management and rules of a limited liability company is the _____.', 'Memorandum of Association', 'Articles of Association', 'Certificate of Incorporation', 'Prospectus', 'B', 'Articles of Association govern internal company rules, whereas the Memorandum defines external objectives and powers.'),
    ('Marketing, Stock Exchange and Consumer Protection', NULL, NULL, 'Existing long-term shares and debentures are bought and sold on the _____.', 'money market', 'Nigerian Exchange / Stock Exchange (capital market)', 'foreign exchange bureau', 'commodity warehouse', 'B', 'A stock exchange is a secondary capital market for trading existing long-term securities.'),
    ('Trade and Aids to Trade', NULL, NULL, 'Selling goods imported from one country to buyers in a third country after temporary storage is called _____.', 'visible domestic trade', 'entrepôt trade', 'retail trade', 'barter trade', 'B', 'Entrepôt trade is importing goods specifically for re-exporting to another country.'),
    ('Money, Banking and Insurance', NULL, NULL, 'A cheque presented to the bank more than six months after the date written on it is rejected as a _____.', 'post-dated cheque', 'stale cheque', 'certified cheque', 'blank cheque', 'B', 'In banking practice, an unpresented cheque older than six months becomes stale and will not be honoured.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('JAMB', 'Literature-in-English', '2026-11-28 19:30:00+01', 40, 30, 10, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Figures of Speech', NULL::text, NULL::text, '''The classroom was a beehive of noisy whispers before the bell rang.'' The dominant figure of speech here is _____.', 'simile', 'metaphor', 'hyperbole', 'euphemism', 'B', 'The classroom is directly equated to ''a beehive'' without ''like'' or ''as'', which is a metaphor.'),
    ('Figures of Speech', NULL, NULL, '''Parting is such sweet sorrow'' illustrates the use of _____.', 'alliteration and oxymoron', 'irony and litotes', 'personification and pun', 'metonymy and climax', 'A', '''Sweet sorrow'' places two contradictory words side by side (oxymoron), and ''such sweet sorrow'' repeats the /s/ sound (alliteration).'),
    ('Drama', NULL, NULL, 'A speech delivered by a character alone on stage to reveal inner thoughts directly to the audience is a _____.', 'prologue', 'dialogue', 'soliloquy', 'epilogue', 'C', 'A soliloquy is spoken by a lone character on stage expressing private thoughts aloud.'),
    ('Drama', NULL, NULL, 'When the audience knows a crucial truth that a character on stage does not yet realize, the playwright is using _____.', 'comic relief', 'dramatic irony', 'flashback', 'catharsis', 'B', 'Dramatic irony occurs when the audience knows more about the situation than the character speaking or acting.'),
    ('Literary Appreciation and Unseen Poetry', 'The sun sinks low behind the silent hills,
Shadowy cloaks wrap round the weary town;
No songbird stirs beside the darkened rills,
As night gently lays its silver sceptre down.', NULL, 'What is the rhyme scheme of the stanza above?', 'AABB', 'ABAB', 'ABBA', 'ABCD', 'B', '''hills'' (A) rhymes with ''rills'' (A), and ''town'' (B) rhymes with ''down'' (B), giving ABAB.'),
    ('Literary Appreciation and Unseen Poetry', 'The sun sinks low behind the silent hills,
Shadowy cloaks wrap round the weary town;
No songbird stirs beside the darkened rills,
As night gently lays its silver sceptre down.', NULL, '''As night gently lays its silver sceptre down'' is an example of _____.', 'personification', 'apostrophe', 'onomatopoeia', 'sarcasm', 'A', 'Night is given the human/royal action of laying down a sceptre, which is personification.'),
    ('Prose', NULL, NULL, 'A narrative told using the pronoun ''I'' by one of the characters inside the story employs the _____.', 'omniscient point of view', 'first-person point of view', 'third-person limited point of view', 'epistolary chorus', 'B', 'Narration by ''I'' participating in the story is the first-person point of view.'),
    ('Figures of Speech', NULL, NULL, '''Ten thousand hands built the railway across the savannah.'' Referring to workers as ''hands'' is an example of _____.', 'synecdoche', 'pun', 'irony', 'litotes', 'A', 'Synecdoche uses a part (''hands'') to represent the whole (''workers'').'),
    ('Drama', NULL, NULL, 'In classical tragedy, the protagonist''s fatal weakness or error of judgment leading to downfall is called _____.', 'peripeteia', 'hamartia (tragic flaw)', 'denouement', 'prologue', 'B', 'Hamartia is the tragic flaw or error in judgment that brings about the hero''s downfall.'),
    ('Figures of Speech', NULL, NULL, 'Saying ''The elder statesman passed away peacefully last night'' instead of ''died'' is an example of _____.', 'hyperbole', 'euphemism', 'paradox', 'antithesis', 'B', 'Euphemism substitutes a mild, gentle expression (''passed away'') for a blunt or harsh reality (''died'').')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('WAEC', 'Civic Education', '2026-11-28 19:30:00+01', 40, 30, 10, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Human Rights and Rule of Law', NULL::text, NULL::text, 'The Universal Declaration of Human Rights (UDHR) was adopted by the United Nations General Assembly on _____.', '24 October 1945', '10 December 1948', '1 October 1960', '29 May 1999', 'B', 'The UDHR was adopted in Paris on 10 December 1948 (celebrated annually as Human Rights Day).'),
    ('Human Rights and Rule of Law', NULL, NULL, 'Which principle of the Rule of Law states that nobody — including top government officials — is above the ordinary law of the land?', 'Partiality', 'Equality before the law', 'Executive immunity for all citizens', 'Retroactive legislation', 'B', 'A.V. Dicey''s principle of equality before the law holds that all citizens are subject to the ordinary laws.'),
    ('Social Issues and Public Service', NULL, NULL, 'Which Nigerian agency is primarily responsible for regulating and controlling the manufacture and sale of food, drugs, cosmetics, and bottled water?', 'NDLEA', 'NAFDAC', 'NAPTIP', 'ICPC', 'B', 'NAFDAC (National Agency for Food and Drug Administration and Control) safeguards public health over food, drugs, and packaged water.'),
    ('Social Issues and Public Service', NULL, NULL, 'Which federal agency was specifically established to combat human trafficking and protect victims in Nigeria?', 'EFCC', 'FRSC', 'NAPTIP', 'NOI', 'C', 'NAPTIP is the National Agency for the Prohibition of Trafficking in Persons.'),
    ('Democracy and Pillars of Democracy', NULL, NULL, 'In Nigeria''s 1999 Constitution, the National Assembly is bicameral, consisting of the _____.', 'Senate and House of Representatives', 'House of Lords and House of Commons', 'Federal Executive Council and Council of State', 'Supreme Court and Court of Appeal', 'A', 'Nigeria''s federal legislature comprises the Senate (109 members) and House of Representatives (360 members).'),
    ('Values, Citizenship and Nationalism', NULL, NULL, 'Consistency in standing by moral truth, honesty, and ethical principles even when nobody is watching defines _____.', 'nepotism', 'integrity', 'apathy', 'populism', 'B', 'Integrity is soundness of moral character, honesty, and uprightness.'),
    ('Social Issues and Public Service', NULL, NULL, 'HIV CANNOT be transmitted from one person to another through _____.', 'unscreened blood transfusion', 'sharing unsterilized sharp needles', 'shaking hands or sharing classroom seats', 'unprotected sexual intercourse', 'C', 'Casual everyday contact such as handshakes, hugging, or sharing desks does not transmit HIV.'),
    ('Democracy and Pillars of Democracy', NULL, NULL, 'Political apathy among citizens is commonly manifested by _____.', 'registering to vote early', 'refusal to register or vote during elections', 'peaceful civic debate', 'monitoring constituency projects', 'B', 'Political apathy is indifference toward civic and electoral participation, such as refusing to vote.'),
    ('Values, Citizenship and Nationalism', NULL, NULL, 'Foreign nationals who have lived legally in Nigeria for the required period and fulfilled constitutional conditions acquire citizenship by _____.', 'birth', 'naturalization', 'conquest', 'appointment', 'B', 'Foreigners who meet residency, character, and oath requirements acquire Nigerian citizenship by naturalization.'),
    ('Human Rights and Rule of Law', NULL, NULL, 'During a lawfully declared state of emergency or curfew, which citizen right may be temporarily restricted for public safety?', 'Right to life without trial', 'Freedom of movement', 'Right to human dignity', 'Freedom of thought', 'B', 'Freedom of movement can be lawfully restricted during curfews, quarantines, or states of emergency.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('NECO', 'CRS', '2026-11-28 19:30:00+01', 40, 30, 10, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Creation, Covenant and Leadership', NULL::text, NULL::text, 'In the first creation account (Genesis 1), on which day did God create human beings, male and female?', 'Fourth day', 'Fifth day', 'Sixth day', 'Seventh day', 'C', 'God created land animals and human beings in His image on the sixth day, and rested on the seventh day.'),
    ('Creation, Covenant and Leadership', NULL, NULL, 'What was the outward sign of God''s everlasting covenant with Noah never again to destroy all flesh by a flood?', 'Circumcision', 'Stone tablets', 'The rainbow in the clouds', 'A burning bush', 'C', 'In Genesis 9:12–17, God set the rainbow in the clouds as the sign of the Noahic covenant.'),
    ('Parental Responsibility and Monarchy', NULL, NULL, 'Why did God reject King Saul from continuing as king over Israel after the battle against the Amalekites?', 'He fled from Goliath', 'He spared King Agag and the best livestock instead of obeying God completely', 'He refused to build the Temple in Jerusalem', 'He taxed the northern tribes heavily', 'B', 'In 1 Samuel 15, Saul disobeyed God''s command by sparing Agag and the choice sheep and oxen; Samuel declared ''to obey is better than sacrifice''.'),
    ('Prophets in Israel', NULL, NULL, 'On Mount Carmel, Prophet Elijah contested against 450 prophets of _____.', 'Dagon', 'Ashtaroth', 'Baal', 'Molech', 'C', 'In 1 Kings 18, Elijah challenged the 450 prophets of Baal on Mount Carmel, and fire from the Lord consumed Elijah''s sacrifice.'),
    ('Prophets in Israel', NULL, NULL, 'Which prophet used his marriage to unfaithful Gomer to illustrate God''s steadfast love for unfaithful Israel?', 'Amos', 'Hosea', 'Isaiah', 'Ezekiel', 'B', 'Hosea''s marriage to Gomer symbolized God''s redeeming love despite Israel''s spiritual unfaithfulness.'),
    ('The Gospels and Acts', NULL, NULL, 'At Jesus'' baptism in the River Jordan, the Holy Spirit descended upon Him in bodily form like a _____.', 'tongue of fire', 'mighty wind', 'dove', 'bright cloud', 'C', 'All Synoptic Gospels record the Spirit descending upon Jesus like a dove and the Father''s voice from heaven.'),
    ('The Gospels and Acts', NULL, NULL, 'In the Parable of the Good Samaritan, Jesus taught that one''s neighbour is _____.', 'only members of one''s tribe and synagogue', 'anyone in need whom we can show mercy and help', 'only priests and Levites', 'strictly our blood relatives', 'B', 'Jesus used the merciful Samaritan to show that neighbourly love crosses ethnic and religious boundaries.'),
    ('The Gospels and Acts', NULL, NULL, 'Who was chosen by lot to replace Judas Iscariot among the twelve apostles in Acts chapter 1?', 'Barnabas', 'Stephen', 'Matthias', 'Silas', 'C', 'Between Joseph Barsabbas and Matthias, the lot fell on Matthias (Acts 1:26).'),
    ('Christian Living in the Epistles', NULL, NULL, 'According to the Epistle of James, faith by itself, if it is not accompanied by works (action), is _____.', 'sufficient', 'dead', 'invisible only', 'prophetic', 'B', 'James 2:17 teaches that ''faith by itself, if it does not have works, is dead''.'),
    ('The Gospels and Acts', NULL, NULL, 'Saul of Tarsus encountered the risen Christ on his way to _____ to arrest believers.', 'Antioch', 'Damascus', 'Tarsus', 'Corinth', 'B', 'In Acts 9, a light from heaven shone around Saul on the road to Damascus.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('JAMB', 'Government', '2026-11-28 21:00:00+01', 40, 30, 10, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Constitutions and Citizenship', NULL::text, NULL::text, 'Which colonial constitution first introduced the elective principle into Nigeria?', 'Richards Constitution of 1946', 'Clifford Constitution of 1922', 'Macpherson Constitution of 1951', 'Lyttleton Constitution of 1954', 'B', 'Sir Hugh Clifford''s 1922 Constitution introduced the elective principle (3 seats for Lagos, 1 for Calabar).'),
    ('Organs and Systems of Government', NULL, NULL, 'The doctrine of separation of powers was popularized by the French political philosopher _____.', 'John Locke', 'Baron de Montesquieu', 'A.V. Dicey', 'Karl Marx', 'B', 'Montesquieu articulated separation of powers among the legislature, executive, and judiciary in ''The Spirit of the Laws'' (1748).'),
    ('Pre-colonial and Colonial Administration', NULL, NULL, 'In the pre-colonial Oyo Empire, which council served as kingmakers and checked the powers of the Alaafin?', 'Ogboni', 'Oyomesi', 'Aare-Ona-Kakanfo', 'Age grades', 'B', 'The Oyomesi (led by the Bashorun) were the seven hereditary kingmakers who checked the Alaafin''s authority.'),
    ('Constitutions and Citizenship', NULL, NULL, 'Which constitution formally established true federalism in Nigeria by sharing powers between the central and regional governments?', '1922 Clifford Constitution', '1946 Richards Constitution', '1954 Lyttleton Constitution', '1963 Republican Constitution', 'C', 'The 1954 Lyttleton Constitution established the federal structure in Nigeria with exclusive, concurrent, and residual lists.'),
    ('Organs and Systems of Government', NULL, NULL, 'In a parliamentary (cabinet) system of government, the Head of Government is the _____.', 'Ceremonial President', 'Prime Minister', 'Chief Justice', 'Senate President', 'B', 'In a parliamentary system, the Prime Minister heads the cabinet and exercises real executive power, while the Monarch/President is ceremonial Head of State.'),
    ('Political Parties, Elections and Pressure Groups', NULL, NULL, 'Unlike a political party, the primary objective of a pressure group is to _____.', 'contest elections and form the government', 'influence government policies in favour of its members', 'appoint judges to the Supreme Court', 'conduct national population censuses', 'B', 'Pressure groups do not contest to capture state power; they lobby and influence government decisions.'),
    ('International Organizations', NULL, NULL, 'The Economic Community of West African States (ECOWAS) was founded on 28 May 1975 in _____.', 'Accra', 'Abuja', 'Lagos', 'Lomé', 'C', 'The Treaty of Lagos establishing ECOWAS was signed in Lagos on 28 May 1975 (the Secretariat later moved to Abuja).'),
    ('Constitutions and Citizenship', NULL, NULL, 'Nigeria became a Republic, replacing the Queen of England with a ceremonial President as Head of State, in _____.', '1960', '1963', '1979', '1999', 'B', 'On 1 October 1963, Nigeria adopted the Republican Constitution with Dr Nnamdi Azikiwe as ceremonial President.'),
    ('Pre-colonial and Colonial Administration', NULL, NULL, 'Why did Lord Lugard''s Indirect Rule policy meet strong resistance in Eastern Nigeria (Igboland)?', 'Absence of centralized traditional rulers with absolute tax-collecting authority', 'Presence of too many emirates', 'Complete lack of educated elites', 'Abundance of British district officers', 'A', 'Traditional Igbo society was largely acephalous/republican without centralized monarchs, so British-appointed ''Warrant Chiefs'' were rejected.'),
    ('International Organizations', NULL, NULL, 'Which organ of the United Nations has five permanent members wielding veto power?', 'General Assembly', 'Security Council', 'International Court of Justice', 'Secretariat', 'B', 'The UN Security Council has 5 permanent veto-holding members (USA, UK, France, Russia, China) and 10 non-permanent members.')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('WAEC', 'Economics', '2026-11-28 21:00:00+01', 40, 30, 10, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Basic Economic Concepts', NULL::text, NULL::text, 'A student has ₦5,000 and needs a textbook (₦5,000) or a pair of shoes (₦5,000). If she buys the textbook, the pair of shoes represents the _____.', 'money cost', 'scarcity', 'opportunity cost', 'marginal cost', 'C', 'Opportunity cost (real cost) is the next best alternative sacrificed in order to satisfy a want.'),
    ('Demand, Supply and Elasticity', NULL, NULL, 'When the price of a commodity falls from ₦100 to ₦80, quantity demanded rises from 50 units to 70 units. Calculate the price elasticity of demand.', '0.5', '1.0', '2.0', '2.5', 'C', '%ΔQd = (20/50)×100 = 40%; %ΔP = (20/100)×100 = 20%. PED = 40% / 20% = 2.0.'),
    ('Production, Cost and Market Structures', NULL, NULL, 'If a firm''s Total Fixed Cost is ₦12,000 and Total Variable Cost for 100 units is ₦28,000, what is the Average Total Cost (ATC)?', '₦120', '₦280', '₦400', '₦40,000', 'C', 'TC = 12,000 + 28,000 = ₦40,000. ATC = TC / Q = 40,000 / 100 = ₦400.'),
    ('Money, Banking and Inflation', NULL, NULL, 'To curb inflation in the economy, the Central Bank of Nigeria (CBN) will _____ in Open Market Operations.', 'buy treasury bills from the public', 'sell government securities to commercial banks and the public', 'reduce the cash reserve ratio', 'lower the monetary policy rate', 'B', 'Selling securities withdraws excess liquidity from banks and the public, reducing aggregate money supply.'),
    ('National Income and Public Finance', NULL, NULL, 'Which of the following is an example of an INDIRECT tax?', 'Pay-As-You-Earn (PAYE)', 'Company income tax', 'Value Added Tax (VAT)', 'Capital gains tax', 'C', 'VAT is levied on goods and services rather than directly on personal or corporate income.'),
    ('Production, Cost and Market Structures', NULL, NULL, 'A market structure characterized by a single seller of a commodity with no close substitutes and strong barriers to entry is _____.', 'perfect competition', 'monopolistic competition', 'monopoly', 'duopoly', 'C', 'A pure monopoly has one seller, no close substitutes, and blocked entry.'),
    ('Demand, Supply and Elasticity', NULL, NULL, 'Petrol and motor cars are examples of _____.', 'competitive (substitute) demand', 'complementary (joint) demand', 'composite demand', 'derived supply', 'B', 'Cars and petrol are used together, so they exhibit joint / complementary demand.'),
    ('Money, Banking and Inflation', NULL, NULL, 'Inflation caused by rising wages and prices of raw materials is known as _____.', 'demand-pull inflation', 'cost-push inflation', 'creeping deflation', 'stagflation only', 'B', 'Rising costs of factors of production push up general prices, known as cost-push inflation.'),
    ('Basic Economic Concepts', NULL, NULL, 'In a capitalist (free market) economy, resource allocation is primarily determined by _____.', 'central planning boards', 'the price mechanism', 'traditional rulers', 'trade unions', 'B', 'In a free market economy, forces of demand and supply (the price mechanism) allocate scarce resources.'),
    ('National Income and Public Finance', NULL, NULL, 'A tax system in which the tax rate increases as the taxpayer''s income increases is _____.', 'regressive', 'proportional', 'progressive', 'indirect', 'C', 'A progressive tax takes a higher percentage from higher-income earners (e.g. PAYE).')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

with new_sess as (
  insert into cbt_sessions (exam, subject, starts_at, duration_min, review_min, n_questions, active)
  values ('NECO', 'Literature-in-English', '2026-11-28 21:00:00+01', 40, 30, 10, true)
  returning id
)
insert into cbt_questions (session_id, topic, passage, image, question, a, b, c, d, answer, explanation)
select new_sess.id, v.topic, v.passage, v.image, v.question, v.a, v.b, v.c, v.d, v.answer, v.explanation
from new_sess
cross join (
  values
    ('Figures of Speech', NULL::text, NULL::text, '''The classroom was a beehive of noisy whispers before the bell rang.'' The dominant figure of speech here is _____.', 'simile', 'metaphor', 'hyperbole', 'euphemism', 'B', 'The classroom is directly equated to ''a beehive'' without ''like'' or ''as'', which is a metaphor.'),
    ('Figures of Speech', NULL, NULL, '''Parting is such sweet sorrow'' illustrates the use of _____.', 'alliteration and oxymoron', 'irony and litotes', 'personification and pun', 'metonymy and climax', 'A', '''Sweet sorrow'' places two contradictory words side by side (oxymoron), and ''such sweet sorrow'' repeats the /s/ sound (alliteration).'),
    ('Drama', NULL, NULL, 'A speech delivered by a character alone on stage to reveal inner thoughts directly to the audience is a _____.', 'prologue', 'dialogue', 'soliloquy', 'epilogue', 'C', 'A soliloquy is spoken by a lone character on stage expressing private thoughts aloud.'),
    ('Drama', NULL, NULL, 'When the audience knows a crucial truth that a character on stage does not yet realize, the playwright is using _____.', 'comic relief', 'dramatic irony', 'flashback', 'catharsis', 'B', 'Dramatic irony occurs when the audience knows more about the situation than the character speaking or acting.'),
    ('Literary Appreciation and Unseen Poetry', 'The sun sinks low behind the silent hills,
Shadowy cloaks wrap round the weary town;
No songbird stirs beside the darkened rills,
As night gently lays its silver sceptre down.', NULL, 'What is the rhyme scheme of the stanza above?', 'AABB', 'ABAB', 'ABBA', 'ABCD', 'B', '''hills'' (A) rhymes with ''rills'' (A), and ''town'' (B) rhymes with ''down'' (B), giving ABAB.'),
    ('Literary Appreciation and Unseen Poetry', 'The sun sinks low behind the silent hills,
Shadowy cloaks wrap round the weary town;
No songbird stirs beside the darkened rills,
As night gently lays its silver sceptre down.', NULL, '''As night gently lays its silver sceptre down'' is an example of _____.', 'personification', 'apostrophe', 'onomatopoeia', 'sarcasm', 'A', 'Night is given the human/royal action of laying down a sceptre, which is personification.'),
    ('Prose', NULL, NULL, 'A narrative told using the pronoun ''I'' by one of the characters inside the story employs the _____.', 'omniscient point of view', 'first-person point of view', 'third-person limited point of view', 'epistolary chorus', 'B', 'Narration by ''I'' participating in the story is the first-person point of view.'),
    ('Figures of Speech', NULL, NULL, '''Ten thousand hands built the railway across the savannah.'' Referring to workers as ''hands'' is an example of _____.', 'synecdoche', 'pun', 'irony', 'litotes', 'A', 'Synecdoche uses a part (''hands'') to represent the whole (''workers'').'),
    ('Drama', NULL, NULL, 'In classical tragedy, the protagonist''s fatal weakness or error of judgment leading to downfall is called _____.', 'peripeteia', 'hamartia (tragic flaw)', 'denouement', 'prologue', 'B', 'Hamartia is the tragic flaw or error in judgment that brings about the hero''s downfall.'),
    ('Figures of Speech', NULL, NULL, 'Saying ''The elder statesman passed away peacefully last night'' instead of ''died'' is an example of _____.', 'hyperbole', 'euphemism', 'paradox', 'antithesis', 'B', 'Euphemism substitutes a mild, gentle expression (''passed away'') for a blunt or harsh reality (''died'').')
) as v(topic, passage, image, question, a, b, c, d, answer, explanation);

notify pgrst, 'reload schema';

commit;
