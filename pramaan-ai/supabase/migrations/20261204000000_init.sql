-- Apex Tutor schema — migration 0001
-- Postgres 16 + pgvector. Compatible with `supabase db reset` and plain Postgres.
--
-- Design notes
--   * Every learner/concept pair has one RT-BKT + FSRS memory state row.
--   * Review events are append-only evidence; current state is a materialised
--     projection so reads stay O(1).
--   * Receipts form a per-learner SHA-256 hash chain, minted inside an advisory
--     lock so concurrent requests cannot fork the chain.

create schema if not exists extensions;

create extension if not exists vector with schema extensions;
create extension if not exists pgcrypto with schema extensions;

set search_path = public, extensions;

-- ─────────────────────────────────────────────────────────────
-- Helpers
-- ─────────────────────────────────────────────────────────────
create or replace function set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- Identity & curriculum
-- ─────────────────────────────────────────────────────────────
create table if not exists learners (
  id uuid primary key default gen_random_uuid(),
  display_name text not null check (length(btrim(display_name)) between 1 and 120),
  language text not null default 'en-US',
  brier_score double precision not null default 0 check (brier_score between 0 and 1),
  brier_n integer not null default 0 check (brier_n >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists learners_name_unique
  on learners (lower(btrim(display_name)));

create table if not exists concepts (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9_]+$'),
  title text not null,
  subject text not null check (subject in ('mathematics', 'science', 'english', 'social_science')),
  grade integer not null default 10 check (grade between 1 and 12),
  chapter text,
  description text not null,
  difficulty double precision not null default 0.5 check (difficulty between 0 and 1),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists concept_edges (
  prerequisite_id uuid not null references concepts(id) on delete cascade,
  dependent_id uuid not null references concepts(id) on delete cascade,
  weight double precision not null default 1 check (weight > 0 and weight <= 1),
  primary key (prerequisite_id, dependent_id),
  check (prerequisite_id <> dependent_id)
);

create index if not exists concept_edges_dependent_idx
  on concept_edges (dependent_id);

create table if not exists curriculum_chunks (
  id uuid primary key default gen_random_uuid(),
  concept_id uuid not null references concepts(id) on delete cascade,
  source text not null default 'NCERT',
  chapter text,
  section text,
  content text not null check (length(content) > 0),
  embedding extensions.vector(768),
  embedding_model text,
  tsv tsvector generated always as (to_tsvector('simple', content)) stored,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists curriculum_chunks_concept_idx
  on curriculum_chunks (concept_id);

create index if not exists curriculum_chunks_tsv_idx
  on curriculum_chunks using gin (tsv);

create index if not exists curriculum_chunks_embedding_idx
  on curriculum_chunks using hnsw (embedding extensions.vector_cosine_ops)
  where embedding is not null;

-- ─────────────────────────────────────────────────────────────
-- Learner knowledge state (RT-BKT + FSRS-6 DSR)
-- ─────────────────────────────────────────────────────────────
create table if not exists learner_concept_state (
  learner_id uuid not null references learners(id) on delete cascade,
  concept_id uuid not null references concepts(id) on delete cascade,

  -- RT-BKT
  p_known double precision not null default 0.30 check (p_known between 0 and 1),
  p_transit double precision not null default 0.15 check (p_transit between 0 and 1),
  p_slip double precision not null default 0.10 check (p_slip between 0 and 1),
  p_guess double precision not null default 0.20 check (p_guess between 0 and 1),

  -- FSRS-6 (difficulty, stability, retrievability)
  stability double precision not null default 0 check (stability >= 0),
  difficulty double precision not null default 0 check (difficulty between 0 and 10),
  retrievability double precision not null default 0 check (retrievability between 0 and 1),
  fsrs_state integer not null default 1 check (fsrs_state in (1, 2, 3)),
  fsrs_step integer not null default 0 check (fsrs_step >= 0),
  fsrs_due timestamptz,
  last_review timestamptz,

  -- Evidence
  reps integer not null default 0 check (reps >= 0),
  lapses integer not null default 0 check (lapses >= 0),
  transfer_score double precision check (transfer_score between 0 and 1),
  teachback_score double precision check (teachback_score between 0 and 1),
  composite_mastery double precision not null default 0 check (composite_mastery between 0 and 1),
  confidence_last double precision check (confidence_last between 0 and 1),
  brier_last double precision check (brier_last between 0 and 1),

  updated_at timestamptz not null default now(),
  primary key (learner_id, concept_id)
);

create index if not exists learner_concept_state_due_idx
  on learner_concept_state (learner_id, fsrs_due);

-- ─────────────────────────────────────────────────────────────
-- Sessions & turn log (durable source of truth for graph replay)
-- ─────────────────────────────────────────────────────────────
create table if not exists learning_sessions (
  id uuid primary key default gen_random_uuid(),
  learner_id uuid not null references learners(id) on delete cascade,
  concept_id uuid not null references concepts(id) on delete restrict,
  status text not null default 'active' check (status in ('active', 'awaiting_assessment', 'completed')),
  mode text not null default 'guided' check (mode in ('guided', 'diagnostic', 'exam')),
  language text not null default 'en-US',
  graph_state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists learning_sessions_learner_idx
  on learning_sessions (learner_id, created_at desc);

create table if not exists session_turns (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references learning_sessions(id) on delete cascade,
  seq integer not null check (seq > 0),
  role text not null check (role in ('learner', 'assistant', 'system')),
  agent text,
  content text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (session_id, seq)
);

create index if not exists session_turns_session_idx
  on session_turns (session_id, seq);

create table if not exists assessments (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references learning_sessions(id) on delete cascade,
  learner_id uuid not null references learners(id) on delete cascade,
  concept_id uuid not null references concepts(id) on delete cascade,
  kind text not null check (kind in ('transfer', 'teach_back')),
  prompt text not null,
  response text,
  score double precision check (score between 0 and 100),
  rubric jsonb,
  feedback text,
  confidence double precision check (confidence between 0 and 1),
  brier double precision check (brier between 0 and 1),
  created_at timestamptz not null default now(),
  graded_at timestamptz
);

create index if not exists assessments_session_idx
  on assessments (session_id, created_at desc);

create table if not exists review_events (
  id bigint generated always as identity primary key,
  learner_id uuid not null references learners(id) on delete cascade,
  concept_id uuid not null references concepts(id) on delete cascade,
  session_id uuid references learning_sessions(id) on delete set null,
  assessment_id uuid references assessments(id) on delete set null,
  rating integer not null check (rating between 1 and 4),
  p_known_prior double precision not null,
  p_known_posterior double precision not null,
  stability double precision not null,
  difficulty double precision not null,
  retrievability double precision not null,
  composite_mastery double precision not null,
  hake_gain double precision,
  brier double precision,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists review_events_learner_idx
  on review_events (learner_id, concept_id, created_at desc);

-- ─────────────────────────────────────────────────────────────
-- Proof-of-learning receipts (per-learner SHA-256 chain)
-- ─────────────────────────────────────────────────────────────
create table if not exists receipts (
  id uuid primary key,
  learner_id uuid not null references learners(id) on delete cascade,
  session_id uuid not null references learning_sessions(id) on delete cascade,
  seq bigint not null check (seq > 0),
  prev_hash text,
  sha256 text not null unique check (sha256 ~ '^[0-9a-f]{64}$'),
  payload jsonb not null,
  canonical text not null,
  created_at timestamptz not null default now(),
  unique (learner_id, seq)
);

create index if not exists receipts_learner_idx
  on receipts (learner_id, seq);

-- ─────────────────────────────────────────────────────────────
-- Triggers
-- ─────────────────────────────────────────────────────────────
drop trigger if exists learners_updated_at on learners;
create trigger learners_updated_at before update on learners
  for each row execute function set_updated_at();

drop trigger if exists concepts_updated_at on concepts;
create trigger concepts_updated_at before update on concepts
  for each row execute function set_updated_at();

drop trigger if exists states_updated_at on learner_concept_state;
create trigger states_updated_at before update on learner_concept_state
  for each row execute function set_updated_at();

drop trigger if exists sessions_updated_at on learning_sessions;
create trigger sessions_updated_at before update on learning_sessions
  for each row execute function set_updated_at();

-- ─────────────────────────────────────────────────────────────
-- Atomic writers
-- ─────────────────────────────────────────────────────────────
create or replace function append_session_turn(
  p_session_id uuid,
  p_role text,
  p_agent text,
  p_content text,
  p_metadata jsonb default '{}'::jsonb
)
returns session_turns
language plpgsql
as $$
declare
  v_seq integer;
  v_turn session_turns;
begin
  perform pg_advisory_xact_lock(hashtext('turn:' || p_session_id::text));

  select coalesce(max(seq), 0) + 1 into v_seq
  from session_turns
  where session_id = p_session_id;

  insert into session_turns (session_id, seq, role, agent, content, metadata)
  values (p_session_id, v_seq, p_role, p_agent, p_content, p_metadata)
  returning * into v_turn;

  return v_turn;
end;
$$;

create or replace function apply_learning_review(
  p_learner_id uuid,
  p_concept_id uuid,
  p_session_id uuid,
  p_assessment_id uuid,
  p_p_known double precision,
  p_stability double precision,
  p_difficulty double precision,
  p_retrievability double precision,
  p_fsrs_state integer,
  p_fsrs_step integer,
  p_fsrs_due timestamptz,
  p_last_review timestamptz,
  p_rating integer,
  p_lapsed boolean,
  p_transfer double precision,
  p_teachback double precision,
  p_composite double precision,
  p_brier double precision,
  p_confidence double precision,
  p_hake_gain double precision,
  p_payload jsonb default '{}'::jsonb
)
returns learner_concept_state
language plpgsql
as $$
declare
  v_prior double precision;
  v_state learner_concept_state;
begin
  select p_known into v_prior
  from learner_concept_state
  where learner_id = p_learner_id and concept_id = p_concept_id;

  insert into learner_concept_state (
    learner_id, concept_id, p_known, stability, difficulty, retrievability,
    fsrs_state, fsrs_step, fsrs_due, last_review, reps, lapses,
    transfer_score, teachback_score, composite_mastery, confidence_last, brier_last
  )
  values (
    p_learner_id, p_concept_id, p_p_known, p_stability, p_difficulty, p_retrievability,
    p_fsrs_state, p_fsrs_step, p_fsrs_due, p_last_review, 1,
    case when p_lapsed then 1 else 0 end,
    p_transfer, p_teachback, p_composite, p_confidence, p_brier
  )
  on conflict (learner_id, concept_id) do update set
    p_known = excluded.p_known,
    stability = excluded.stability,
    difficulty = excluded.difficulty,
    retrievability = excluded.retrievability,
    fsrs_state = excluded.fsrs_state,
    fsrs_step = excluded.fsrs_step,
    fsrs_due = excluded.fsrs_due,
    last_review = excluded.last_review,
    reps = learner_concept_state.reps + 1,
    lapses = learner_concept_state.lapses + case when p_lapsed then 1 else 0 end,
    transfer_score = coalesce(p_transfer, learner_concept_state.transfer_score),
    teachback_score = coalesce(p_teachback, learner_concept_state.teachback_score),
    composite_mastery = excluded.composite_mastery,
    confidence_last = excluded.confidence_last,
    brier_last = excluded.brier_last
  returning * into v_state;

  insert into review_events (
    learner_id, concept_id, session_id, assessment_id, rating,
    p_known_prior, p_known_posterior, stability, difficulty, retrievability,
    composite_mastery, hake_gain, brier, payload
  )
  values (
    p_learner_id, p_concept_id, p_session_id, p_assessment_id, p_rating,
    coalesce(v_prior, 0.30), p_p_known, p_stability, p_difficulty, p_retrievability,
    p_composite, p_hake_gain, p_brier, p_payload
  );

  if p_brier is not null then
    update learners
    set brier_score = (brier_score * brier_n + p_brier) / (brier_n + 1),
        brier_n = brier_n + 1
    where id = p_learner_id;
  end if;

  return v_state;
end;
$$;

create or replace function append_learning_receipt(
  p_session_id uuid,
  p_learner_id uuid,
  p_payload jsonb,
  p_canonical text
)
returns table (
  receipt_id uuid,
  seq bigint,
  sha256 text,
  prev_hash text,
  payload jsonb,
  created_at timestamptz
)
language plpgsql
as $$
declare
  v_seq bigint;
  v_prev text;
  v_hash text;
  v_id uuid := gen_random_uuid();
  v_created timestamptz := now();
begin
  -- One lock per learner keeps each hash chain linear under concurrency.
  perform pg_advisory_xact_lock(hashtext('receipt:' || p_learner_id::text));

  select r.seq, r.sha256 into v_seq, v_prev
  from receipts r
  where r.learner_id = p_learner_id
  order by r.seq desc
  limit 1;

  v_seq := coalesce(v_seq, 0) + 1;

  v_hash := encode(
    digest(
      convert_to(
        p_canonical || '|' || coalesce(v_prev, 'genesis') || '|' || v_seq::text,
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  );

  insert into receipts (id, learner_id, session_id, seq, prev_hash, sha256, payload, canonical)
  values (v_id, p_learner_id, p_session_id, v_seq, v_prev, v_hash, p_payload, p_canonical);

  return query
  select v_id, v_seq, v_hash, v_prev, p_payload, v_created;
end;
$$;

create or replace function verify_receipt_chain(p_learner_id uuid)
returns table (
  receipt_id uuid,
  seq bigint,
  expected text,
  actual text,
  prev_ok boolean,
  seq_ok boolean,
  valid boolean
)
language plpgsql
as $$
declare
  r receipts;
  v_prev text;
  v_last_seq bigint := 0;
  v_expected text;
  v_prev_ok boolean;
  v_seq_ok boolean;
begin
  for r in
    select * from receipts where learner_id = p_learner_id order by seq asc
  loop
    v_expected := encode(
      digest(
        convert_to(
          r.canonical || '|' || coalesce(r.prev_hash, 'genesis') || '|' || r.seq::text,
          'UTF8'
        ),
        'sha256'
      ),
      'hex'
    );

    v_prev_ok := (r.prev_hash is not distinct from v_prev);
    v_seq_ok := (r.seq = v_last_seq + 1);

    receipt_id := r.id;
    seq := r.seq;
    expected := v_expected;
    actual := r.sha256;
    prev_ok := v_prev_ok;
    seq_ok := v_seq_ok;
    valid := (v_expected = r.sha256) and v_prev_ok and v_seq_ok;
    return next;

    v_prev := r.sha256;
    v_last_seq := r.seq;
  end loop;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- Read helpers
-- ─────────────────────────────────────────────────────────────
create or replace function match_curriculum_chunks(
  query_embedding extensions.vector(768),
  p_concept_id uuid default null,
  match_count integer default 5,
  match_threshold double precision default 0.15
)
returns table (
  chunk_id uuid,
  concept_id uuid,
  source text,
  chapter text,
  section text,
  content text,
  similarity double precision
)
language sql
stable
as $$
  select
    c.id,
    c.concept_id,
    c.source,
    c.chapter,
    c.section,
    c.content,
    1 - (c.embedding <=> query_embedding) as similarity
  from curriculum_chunks c
  where c.embedding is not null
    and (p_concept_id is null or c.concept_id = p_concept_id)
    and 1 - (c.embedding <=> query_embedding) >= match_threshold
  order by c.embedding <=> query_embedding asc
  limit greatest(match_count, 1);
$$;

create or replace function concept_prerequisites(p_concept_id uuid)
returns table (concept_id uuid, depth integer)
language sql
stable
as $$
  with recursive ancestors as (
    select e.prerequisite_id as concept_id, 1 as depth
    from concept_edges e
    where e.dependent_id = p_concept_id
    union
    select e.prerequisite_id, a.depth + 1
    from concept_edges e
    join ancestors a on e.dependent_id = a.concept_id
    where a.depth < 12
  )
  select ancestors.concept_id, min(ancestors.depth)::integer
  from ancestors
  group by ancestors.concept_id;
$$;

-- ─────────────────────────────────────────────────────────────
-- RLS: the API is the only database client. Deny direct anon access.
-- The service role / direct Postgres connection bypasses these policies.
-- ─────────────────────────────────────────────────────────────
alter table learners enable row level security;
alter table concepts enable row level security;
alter table concept_edges enable row level security;
alter table curriculum_chunks enable row level security;
alter table learner_concept_state enable row level security;
alter table learning_sessions enable row level security;
alter table session_turns enable row level security;
alter table assessments enable row level security;
alter table review_events enable row level security;
alter table receipts enable row level security;
