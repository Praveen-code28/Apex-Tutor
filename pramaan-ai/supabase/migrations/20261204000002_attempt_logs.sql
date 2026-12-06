-- Apex Tutor — per-attempt practice log.
--
-- `learner_concept_state` holds the current belief; `review_events` holds the
-- rating-based FSRS transitions. Neither keeps the raw practice history a
-- dashboard needs to draw a mastery curve. `attempt_logs` is that append-only
-- timeline: every diagnostic, hint, practice item, transfer task and teach-back
-- with the mastery before/after that attempt.
--
-- The migration is idempotent because the API replays every file on startup.

create table if not exists attempt_logs (
  id bigint generated always as identity primary key,
  learner_id uuid not null references learners(id) on delete cascade,
  concept_id uuid not null references concepts(id) on delete cascade,
  session_id uuid references learning_sessions(id) on delete set null,
  attempt_no integer not null check (attempt_no > 0),
  kind text not null default 'practice'
    check (kind in ('diagnostic', 'practice', 'hint', 'transfer', 'teach_back', 'review')),
  correct boolean not null default false,
  score double precision not null check (score between 0 and 100),
  confidence double precision check (confidence between 0 and 1),
  brier double precision check (brier between 0 and 1),
  mastery_before double precision not null check (mastery_before between 0 and 1),
  mastery_after double precision not null check (mastery_after between 0 and 1),
  duration_seconds integer not null default 60 check (duration_seconds >= 0),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (learner_id, concept_id, attempt_no)
);

create index if not exists attempt_logs_learner_idx
  on attempt_logs (learner_id, created_at desc);

create index if not exists attempt_logs_concept_idx
  on attempt_logs (concept_id, created_at desc);

-- Same posture as the rest of the schema: the API is the only client.
alter table attempt_logs enable row level security;
