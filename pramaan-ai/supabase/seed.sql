-- Apex Tutor seed — a small NCERT Class 10 knowledge graph.
-- Content is an original, curriculum-aligned summary (not verbatim textbook text).
-- Embeddings are intentionally NULL; run `python -m scripts.ingest_curriculum`
-- to populate them with Gemini/Ollama, or let the API use lexical retrieval.

begin;

insert into concepts (id, slug, title, subject, grade, chapter, description, difficulty) values
  ('10000000-0000-4000-8000-000000000001', 'real_numbers', 'Real Numbers', 'mathematics', 10, 'Chapter 1',
   'Euclid''s division lemma, the Fundamental Theorem of Arithmetic, HCF and LCM, and proofs that numbers such as sqrt(2) are irrational.', 0.30),
  ('10000000-0000-4000-8000-000000000002', 'polynomials', 'Polynomials', 'mathematics', 10, 'Chapter 2',
   'Degrees and zeros of polynomials, the division algorithm, and the relationship between zeros and coefficients.', 0.45),
  ('10000000-0000-4000-8000-000000000003', 'linear_equations', 'Pair of Linear Equations', 'mathematics', 10, 'Chapter 3',
   'Solving two-variable linear systems graphically and algebraically, and classifying systems as consistent or inconsistent.', 0.50),
  ('10000000-0000-4000-8000-000000000004', 'quadratic_equations', 'Quadratic Equations', 'mathematics', 10, 'Chapter 4',
   'Standard form, factorisation, completing the square, the quadratic formula, the discriminant, and word problems.', 0.62),
  ('10000000-0000-4000-8000-000000000005', 'arithmetic_progressions', 'Arithmetic Progressions', 'mathematics', 10, 'Chapter 5',
   'Common difference, the nth term, and the sum of the first n terms of an arithmetic progression.', 0.48),
  ('10000000-0000-4000-8000-000000000006', 'coordinate_geometry', 'Coordinate Geometry', 'mathematics', 10, 'Chapter 7',
   'The distance formula, the section formula, and using coordinates to prove geometric properties.', 0.52),
  ('10000000-0000-4000-8000-000000000007', 'triangles', 'Triangles', 'mathematics', 10, 'Chapter 6',
   'Similarity of triangles, the Basic Proportionality Theorem, and the ratio of areas of similar triangles.', 0.55),
  ('10000000-0000-4000-8000-000000000008', 'trigonometry', 'Introduction to Trigonometry', 'mathematics', 10, 'Chapter 8',
   'Trigonometric ratios, standard-angle values, identities, and applications to heights and distances.', 0.66),
  ('10000000-0000-4000-8000-000000000009', 'statistics', 'Statistics', 'mathematics', 10, 'Chapter 13',
   'Mean, median and mode of grouped data, and interpreting cumulative frequency curves.', 0.44),
  ('10000000-0000-4000-8000-00000000000a', 'probability', 'Probability', 'mathematics', 10, 'Chapter 14',
   'Classical probability, complementary events, and sample spaces for coins, dice and cards.', 0.40)
on conflict (id) do nothing;

insert into concept_edges (prerequisite_id, dependent_id, weight) values
  ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', 0.9),
  ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003', 0.8),
  ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000005', 0.7),
  ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000007', 0.7),
  ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000009', 0.6),
  ('10000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000004', 0.8),
  ('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000004', 0.9),
  ('10000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000006', 0.7),
  ('10000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000008', 0.9),
  ('10000000-0000-4000-8000-000000000009', '10000000-0000-4000-8000-00000000000a', 0.8)
on conflict (prerequisite_id, dependent_id) do nothing;

with rows (concept_id, chapter, section, content) as (
  values
    ('10000000-0000-4000-8000-000000000001', 'Chapter 1', 'Fundamental Theorem of Arithmetic',
     'Every composite number can be written as a product of primes, and apart from the order of the factors that factorisation is unique. This lets us compute HCF and LCM from prime factorisations: the HCF is the product of the smallest powers of common primes, while the LCM is the product of the largest powers of all primes involved. For two positive integers a and b, HCF(a,b) x LCM(a,b) = a x b.'),
    ('10000000-0000-4000-8000-000000000001', 'Chapter 1', 'Irrationality proof',
     'A number is irrational when it cannot be written as p/q with integers p and q and q not zero. To prove that sqrt(2) is irrational, assume the opposite: let sqrt(2) = p/q in lowest terms. Squaring gives p^2 = 2q^2, so p^2 is even, which forces p to be even. Writing p = 2k gives 4k^2 = 2q^2, so q^2 = 2k^2 and q is also even. This contradicts the assumption that p/q is in lowest terms.'),
    ('10000000-0000-4000-8000-000000000002', 'Chapter 2', 'Zeros and coefficients',
     'For a quadratic polynomial ax^2 + bx + c with a not zero, if alpha and beta are its zeros then alpha + beta = -b/a and alpha x beta = c/a. These identities connect factorisation with coefficients and are useful when one zero is known or when the polynomial must be reconstructed from its zeros. For a cubic with zeros alpha, beta and gamma, the sum is -b/a, the pairwise sum is c/a, and the product is -d/a.'),
    ('10000000-0000-4000-8000-000000000002', 'Chapter 2', 'Division algorithm',
     'The division algorithm for polynomials states that for polynomials p(x) and g(x) with g(x) not the zero polynomial, there exist unique polynomials q(x) and r(x) such that p(x) = g(x) q(x) + r(x), where either r(x) is zero or the degree of r(x) is less than the degree of g(x). If r(x) is zero then g(x) is a factor of p(x). This generalises integer division and underpins the factor theorem and remainder theorem.'),
    ('10000000-0000-4000-8000-000000000003', 'Chapter 3', 'Graphical meaning of solutions',
     'A pair of linear equations in two variables represents two straight lines. If the lines intersect at exactly one point, the system is consistent and has a unique solution. If the lines are parallel, there is no solution and the system is inconsistent. If the lines coincide, there are infinitely many solutions. Algebraically these cases correspond to different ratios of the coefficients a1/a2, b1/b2 and c1/c2.'),
    ('10000000-0000-4000-8000-000000000003', 'Chapter 3', 'Elimination and substitution',
     'The substitution method solves one equation for a variable and substitutes that expression into the other. The elimination method multiplies the equations by suitable constants so that adding or subtracting eliminates one variable. Both methods reduce a two-variable system to a single-variable equation. Always substitute the recovered value back into an original equation and check the solution in both equations.'),
    ('10000000-0000-4000-8000-000000000004', 'Chapter 4', 'Standard form and factorisation',
     'A quadratic equation has the form ax^2 + bx + c = 0 with a not zero. Factorisation rewrites the quadratic as a product of two linear factors, and the zero-product property then gives the roots. For x^2 + 5x + 6 = 0, find two numbers whose product is 6 and whose sum is 5: they are 2 and 3, so (x + 2)(x + 3) = 0 and the roots are -2 and -3.'),
    ('10000000-0000-4000-8000-000000000004', 'Chapter 4', 'Quadratic formula and discriminant',
     'Completing the square on ax^2 + bx + c = 0 gives the quadratic formula x = (-b +/- sqrt(b^2 - 4ac)) / (2a). The discriminant D = b^2 - 4ac decides the nature of the roots: if D > 0 there are two distinct real roots, if D = 0 there is exactly one real root (a repeated root), and if D < 0 there are no real roots. The roots are real and equal exactly when D is zero.'),
    ('10000000-0000-4000-8000-000000000004', 'Chapter 4', 'Word problems',
     'Quadratic word problems usually describe a product, an area, or a speed-time relationship. Define one unknown carefully, translate each condition into an equation, and check that the units match. After solving, reject roots that are impossible in context, such as a negative length or a negative time. For example, if the product of two consecutive positive integers is 156, write n(n+1) = 156 and solve n^2 + n - 156 = 0.'),
    ('10000000-0000-4000-8000-000000000005', 'Chapter 5', 'nth term',
     'An arithmetic progression is a sequence in which each term after the first is obtained by adding a fixed common difference d. The nth term is a_n = a + (n - 1)d, where a is the first term. If two terms are known, subtract their equations to find d first. An arithmetic progression can be increasing, decreasing, or constant when d is zero.'),
    ('10000000-0000-4000-8000-000000000005', 'Chapter 5', 'Sum of n terms',
     'The sum of the first n terms of an arithmetic progression is S_n = n/2 [2a + (n - 1)d]. When the last term l is known, the equivalent form is S_n = n/2 (a + l). These formulas are useful for counting patterns, such as the number of seats in rows of a stadium or the total of a finite series with a constant difference.'),
    ('10000000-0000-4000-8000-000000000006', 'Chapter 7', 'Distance formula',
     'The distance between points A(x1, y1) and B(x2, y2) is sqrt((x2 - x1)^2 + (y2 - y1)^2), which follows from the Pythagorean theorem. The distance from a point to the origin is sqrt(x^2 + y^2). Use the formula to test whether three points form an isosceles, equilateral or right triangle, and to verify that a quadrilateral has equal sides or equal diagonals.'),
    ('10000000-0000-4000-8000-000000000006', 'Chapter 7', 'Section formula',
     'If a point P divides the segment joining A(x1, y1) and B(x2, y2) internally in the ratio m:n, then the coordinates of P are ((m x2 + n x1)/(m + n), (m y2 + n y1)/(m + n)). The midpoint is the special case m = n = 1. For external division the signs change. The section formula is often used to find a centroid or to locate a point at a given fractional distance along a segment.'),
    ('10000000-0000-4000-8000-000000000007', 'Chapter 6', 'Basic Proportionality Theorem',
     'If a line is drawn parallel to one side of a triangle and intersects the other two sides in distinct points, then it divides those two sides in the same ratio. This is the Basic Proportionality Theorem, also called Thales theorem. Its converse is equally useful: if a line divides two sides of a triangle in the same ratio, then the line is parallel to the third side.'),
    ('10000000-0000-4000-8000-000000000007', 'Chapter 6', 'Similarity criteria',
     'Two triangles are similar when their corresponding angles are equal and corresponding sides are proportional. The main criteria are AA (two equal angles), SSS (all three pairs of sides proportional), and SAS (two pairs of sides proportional with the included angle equal). Similar triangles have the same shape but not necessarily the same size; the ratio of their areas equals the square of the ratio of corresponding sides.'),
    ('10000000-0000-4000-8000-000000000008', 'Chapter 8', 'Trigonometric ratios',
     'In a right triangle, for an acute angle theta, sin theta = opposite/hypotenuse, cos theta = adjacent/hypotenuse, and tan theta = opposite/adjacent. The reciprocal ratios are cosec, sec and cot. Standard values include sin 30 = 1/2, cos 60 = 1/2, tan 45 = 1, and sin 90 = 1. The identity sin^2 theta + cos^2 theta = 1 follows directly from the Pythagorean theorem.'),
    ('10000000-0000-4000-8000-000000000008', 'Chapter 8', 'Heights and distances',
     'Heights-and-distances problems model a tall object, the observer and the ground as a right triangle. The angle of elevation is measured upward from the horizontal to the object, while the angle of depression is measured downward. Draw the diagram, mark the known side and angle, then choose the ratio that connects them. If the angle changes as the observer moves, set up two right triangles sharing a side and solve the resulting equations.'),
    ('10000000-0000-4000-8000-000000000009', 'Chapter 13', 'Mean of grouped data',
     'For grouped data, the mean can be computed by the direct method as the sum of f_i x_i divided by the sum of f_i, where x_i is a class mark. For large values, the assumed-mean method uses deviations from a convenient assumed mean, and the step-deviation method scales those deviations by the class width. All three methods give the same mean; the step-deviation method usually reduces arithmetic.'),
    ('10000000-0000-4000-8000-000000000009', 'Chapter 13', 'Median and mode',
     'The median of grouped data is found from the cumulative frequency distribution using the formula median = l + [(n/2 - cf)/f] h, where l is the lower boundary of the median class, cf is the cumulative frequency before it, f is its frequency and h is the class width. The mode is the value with the highest frequency and can be estimated from the modal class. For a moderately skewed distribution, the empirical relation is mode = 3 median - 2 mean.'),
    ('10000000-0000-4000-8000-00000000000a', 'Chapter 14', 'Classical probability',
     'For an experiment with equally likely outcomes, the probability of an event E is P(E) = number of favourable outcomes / total number of outcomes. Probabilities lie between 0 and 1. The probability of the complement is P(not E) = 1 - P(E). The sum of probabilities of all elementary outcomes in the sample space is 1.'),
    ('10000000-0000-4000-8000-00000000000a', 'Chapter 14', 'Sample spaces',
     'A sample space lists every possible outcome. For one die the sample space is {1,2,3,4,5,6}; for two dice it has 36 equally likely ordered pairs. For a standard deck of 52 cards there are 4 suits and 13 ranks. When drawing cards, count favourable outcomes carefully: for example there are 4 aces, 12 face cards, and 26 red cards. Do not double-count cards that satisfy two descriptions.')
)
insert into curriculum_chunks (concept_id, source, chapter, section, content, metadata)
select r.concept_id::uuid, 'NCERT Class 10 Mathematics', r.chapter, r.section, r.content,
       jsonb_build_object('board', 'NCERT', 'grade', 10, 'language', 'en')
from rows r
where not exists (
  select 1 from curriculum_chunks c
  where c.concept_id = r.concept_id::uuid and c.section = r.section
);

-- Demo learner and a warm start so the graph is not empty on first load.
insert into learners (id, display_name, language) values
  ('20000000-0000-4000-8000-000000000001', 'Alex', 'en-US'),
  ('20000000-0000-4000-8000-000000000002', 'Demo Learner', 'en-US')
on conflict (id) do nothing;

insert into learner_concept_state (
  learner_id, concept_id, p_known, stability, difficulty, retrievability,
  fsrs_state, fsrs_step, fsrs_due, last_review, reps, lapses, composite_mastery,
  confidence_last, brier_last
) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 0.86, 21.4, 3.1, 0.93, 2, 0, now() + interval '9 days', now() - interval '4 days', 6, 0, 0.82, 0.80, 0.04),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', 0.58, 7.2, 4.6, 0.88, 2, 0, now() + interval '2 days', now() - interval '2 days', 4, 1, 0.61, 0.70, 0.09),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003', 0.72, 12.8, 4.0, 0.90, 2, 0, now() + interval '5 days', now() - interval '3 days', 5, 0, 0.70, 0.75, 0.06),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000004', 0.19, 1.1, 6.8, 0.74, 1, 0, now(), now() - interval '1 day', 1, 1, 0.17, 0.55, 0.20),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000005', 0.12, 0.9, 7.0, 0.71, 1, 0, now(), now() - interval '1 day', 1, 0, 0.10, 0.40, 0.36),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000007', 0.41, 3.4, 5.4, 0.84, 2, 0, now() + interval '1 day', now() - interval '4 days', 3, 1, 0.39, 0.60, 0.24),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000009', 0.50, 5.0, 4.9, 0.86, 2, 0, now() + interval '3 days', now() - interval '3 days', 3, 0, 0.48, 0.65, 0.12)
on conflict (learner_id, concept_id) do nothing;

insert into learning_sessions (id, learner_id, concept_id, status, mode, language) values
  ('30000000-0000-4000-8000-000000000001',
   '20000000-0000-4000-8000-000000000001',
   '10000000-0000-4000-8000-000000000004',
   'active', 'guided', 'en-US')
on conflict (id) do nothing;

do $$
begin
  if not exists (
    select 1 from session_turns
    where session_id = '30000000-0000-4000-8000-000000000001'
  ) then
    perform append_session_turn(
      '30000000-0000-4000-8000-000000000001',
      'assistant',
      'tutor',
      'Hello Alex. We are rebuilding quadratic equations from the ground up: factorisation first, then the formula, then a transfer problem. Tell me what you already remember about splitting the middle term, or press the mic and speak.',
      '{"seeded": true, "phase": "welcome"}'::jsonb
    );
  end if;
end;
$$;

commit;
