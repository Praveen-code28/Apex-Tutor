-- Apex Tutor — English-only cutover.
--
-- The application no longer accepts a language choice from clients. This
-- migration normalizes existing rows, pins the column defaults, and adds a
-- check so a non-English locale cannot be written even by an older client.

alter table learners alter column language set default 'en-US';
alter table learning_sessions alter column language set default 'en-US';

update learners set language = 'en-US' where language <> 'en-US';
update learning_sessions set language = 'en-US' where language <> 'en-US';

alter table learners drop constraint if exists learners_language_english;
alter table learners
  add constraint learners_language_english check (language = 'en-US');

alter table learning_sessions drop constraint if exists sessions_language_english;
alter table learning_sessions
  add constraint sessions_language_english check (language = 'en-US');

-- Rewrite the seeded demo identity and greeting away from non-English copy.
-- Only the fixed demo UUIDs are touched, never a real learner.
update learners
   set display_name = 'Alex'
 where id = '20000000-0000-4000-8000-000000000001'
   and display_name = 'Aarav';

update session_turns
   set content = 'Hello Alex. We are rebuilding quadratic equations from the ground up: factorisation first, then the formula, then a transfer problem. Tell me what you already remember about splitting the middle term, or press the mic and speak.'
 where session_id = '30000000-0000-4000-8000-000000000001'
   and seq = 1
   and role = 'assistant'
   and agent = 'tutor'
   and content not like 'Hello Alex.%';
