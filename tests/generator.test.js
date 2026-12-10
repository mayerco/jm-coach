import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  generateWorkout,
  swapMove,
  reshuffle,
  formatsFor,
  estimateWorkSec,
  GROUPS,
  DURATIONS,
  TYPES,
  EQUIPMENT,
} from '../js/generator.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const library = JSON.parse(readFileSync(root + 'data/exercises.json', 'utf8'));
const generatorSource = readFileSync(root + 'js/generator.js', 'utf8');

const RUNS = 200;
const PATTERNS = ['squat', 'hinge', 'lunge', 'push', 'pull', 'carry', 'core_flexion', 'core_anti_extension', 'core_rotation', 'cardio'];
const CORE_PATTERNS = GROUPS.core;
const isWeighted = (m) => m.equipment !== 'bodyweight';
const groupOf = (p) => (GROUPS.lower.includes(p) ? 'lower' : p === 'push' ? 'push' : p === 'pull' ? 'pull' : 'cc');

const combos = [];
for (const duration of DURATIONS) for (const type of TYPES) for (const equipment of EQUIPMENT) combos.push({ duration, type, equipment });

// Pairs of move indexes that run back-to-back.
function adjacentPairs(w) {
  const n = w.moves.length;
  if (w.format.kind === 'tabata') {
    const pairs = [];
    for (let b = 0; b < w.format.blocks; b++) pairs.push([2 * b, 2 * b + 1]);
    if (w.format.finisher) pairs.push([n - 2, n - 1]);
    return pairs;
  }
  return n > 1 ? w.moves.map((_, i) => [i, (i + 1) % n]) : [];
}

describe('exercise library', () => {
  test('has 80–120 valid, unique entries', () => {
    assert.ok(library.length >= 80 && library.length <= 120, `size ${library.length}`);
    const ids = new Set();
    for (const e of library) {
      assert.ok(!ids.has(e.id), `duplicate ${e.id}`);
      ids.add(e.id);
      assert.ok(e.category.length && e.category.every((c) => TYPES.includes(c)), e.id);
      assert.ok(['bodyweight', 'dumbbell', 'kettlebell'].includes(e.equipment), e.id);
      assert.ok(PATTERNS.includes(e.pattern), e.id);
      assert.equal(typeof e.unilateral, 'boolean', e.id);
      assert.ok(!!e.reps !== !!e.seconds, `${e.id} needs exactly one of reps/seconds`);
      const r = e.reps || e.seconds;
      assert.ok(r.min > 0 && r.min <= r.max, e.id);
      if (e.equipment === 'bodyweight') assert.equal(e.load, null, e.id);
      else assert.ok(['light', 'medium', 'heavy'].includes(e.load), e.id);
      assert.equal(e.videoUrl, null, e.id);
    }
  });
});

for (const choices of combos) {
  const name = `${choices.duration} min · ${choices.type} · ${choices.equipment}`;
  describe(name, () => {
    const workouts = [];
    for (let seed = 1; seed <= RUNS; seed++) workouts.push(generateWorkout(library, choices, seed));

    test('timing: total equals duration or up to 2 minutes under, and matches the timeline', () => {
      for (const w of workouts) {
        const sum = w.timeline.reduce((s, t) => s + t.sec, 0);
        assert.equal(w.totalSec, sum);
        assert.ok(w.totalSec <= choices.duration * 60 && w.totalSec >= choices.duration * 60 - 120, `${w.format.label} = ${w.totalSec}s`);
        const [mm, ss] = w.totalLabel.split(' ')[0].split(':').map(Number);
        assert.equal(mm * 60 + ss, w.totalSec);
      }
    });

    test('format is allowed for the duration, and every allowed format appears', () => {
      const allowed = formatsFor(choices.duration);
      const seen = new Set();
      for (const w of workouts) {
        assert.ok(allowed.includes(w.format.id), w.format.id);
        seen.add(w.format.id);
      }
      assert.deepEqual([...seen].sort(), [...allowed].sort());
    });

    test('format structure', () => {
      for (const w of workouts) {
        const n = w.moves.length;
        const { kind } = w.format;
        if (kind === 'emom') assert.ok(n >= 1 && n <= 5, `${w.format.label}: ${n} moves`);
        if (kind === 'emom' && w.format.interval === 1) assert.equal(w.format.windows % n, 0);
        if (kind === 'amrap') assert.ok(n >= 3 && n <= 5);
        if (kind === 'rep_ladder') assert.ok(n >= 2 && n <= 4);
        if (kind === 'amrap_ladder') {
          assert.equal(n, 3);
          for (const m of w.moves) {
            const r = m.prescription.repsByBlock;
            assert.ok(r.every((x, i) => i === 0 || x > r[i - 1]), 'reps step up each block');
          }
        }
        if (kind === 'amrap' || kind === 'amrap_ladder' || kind === 'rep_ladder') {
          assert.ok(w.moves.every((m) => m.reps && !m.seconds), 'reps-only moves');
        }
        if (kind === 'tabata') {
          assert.equal(n, w.format.blocks * 2 + (w.format.finisher ? 1 : 0));
          const work = w.timeline.filter((t) => t.kind === 'work' && t.counter !== 'Finisher');
          assert.equal(work.length, w.format.blocks * 8);
          assert.ok(work.every((t) => t.sec === 20));
          assert.ok(w.timeline.filter((t) => t.kind === 'rest' && t.sec === 10).length === w.format.blocks * 8);
          for (let b = 0; b < w.format.blocks; b++) {
            const block = work.slice(b * 8, b * 8 + 8).map((t) => t.moveIndexes[0]);
            assert.deepEqual(block, [0, 1, 0, 1, 0, 1, 0, 1].map((x) => x + 2 * b), 'two moves alternating');
          }
          if (w.format.finisher) assert.ok(w.moves[n - 1].reps, 'finisher is a max-reps move');
        }
      }
    });

    test('EMOM work sizing: reps ~35–45 sec per minute; timed EMOM is 60 sec', () => {
      for (const w of workouts.filter((x) => x.format.kind === 'emom')) {
        const perWindow = w.format.interval === 1
          ? w.moves.map((m) => estimateWorkSec(m)) // one move per minute
          : [w.moves.reduce((s, m) => s + estimateWorkSec(m), 0) / w.format.interval];
        if (w.format.timed) {
          assert.equal(w.format.interval, 1);
          for (const s of perWindow) assert.equal(s, 60);
        } else {
          for (const s of perWindow) assert.ok(s >= 35 && s <= 45, `${w.format.label}: ${s.toFixed(1)} s/min`);
        }
      }
    });

    test('no repeated exercise within a workout; category and equipment respected', () => {
      for (const w of workouts) {
        const ids = w.moves.map((m) => m.id);
        assert.equal(new Set(ids).size, ids.length);
        for (const m of w.moves) assert.ok(m.category.includes(choices.type), `${m.id} not ${choices.type}`);
        if (choices.equipment === 'bodyweight') {
          assert.ok(w.moves.every((m) => m.equipment === 'bodyweight'));
        } else {
          const weighted = w.moves.filter(isWeighted).length;
          assert.ok(weighted >= Math.ceil((2 * w.moves.length) / 3), `${weighted}/${w.moves.length} weighted`);
        }
      }
    });

    if (choices.type === 'full_body') {
      test('full body: balanced patterns, no same pattern back-to-back', () => {
        for (const w of workouts) {
          for (const [a, b] of adjacentPairs(w)) {
            assert.notEqual(w.moves[a].pattern, w.moves[b].pattern, `${w.format.label}: ${w.moves[a].id} / ${w.moves[b].id}`);
          }
          const groups = new Set(w.moves.map((m) => groupOf(m.pattern)));
          const n = w.moves.length;
          assert.ok(groups.has('lower'), 'has lower body');
          assert.ok(groups.has('push') || groups.has('pull'), 'has upper body');
          if (n >= 3) assert.ok(groups.has('cc'), 'has core or cardio');
          if (n >= 4) assert.ok(groups.has('push') && groups.has('pull'), 'has push and pull');
        }
      });
    } else {
      test('core: mostly core patterns, at most 1 cardio move', () => {
        for (const w of workouts) {
          const cardio = w.moves.filter((m) => m.pattern === 'cardio').length;
          const core = w.moves.filter((m) => CORE_PATTERNS.includes(m.pattern)).length;
          assert.ok(cardio <= 1);
          assert.ok(core > w.moves.length / 2, `${core}/${w.moves.length} core`);
        }
      });
    }

    test('unilateral moves say "each side"', () => {
      for (const w of workouts) {
        for (const s of w.sections) {
          for (const it of s.items) {
            const m = w.moves[it.moveIndex];
            assert.equal(it.detail === 'each side', m.unilateral, `${m.id} in ${w.format.label}`);
          }
        }
        for (const m of w.moves.filter((x) => x.unilateral)) {
          assert.ok(w.howItRuns.includes('each side') || w.howItRuns.includes('switching sides'), w.howItRuns);
        }
      }
    });

    test('summary fields are present', () => {
      for (const w of workouts) {
        assert.ok(w.eyebrow.endsWith(choices.type === 'core' ? 'CORE' : 'FULL BODY'));
        if (choices.equipment === 'bodyweight') assert.ok(w.eyebrow.startsWith('BODYWEIGHT'));
        assert.ok(w.headline.main && w.headline.accent);
        assert.ok(w.howItRuns.length > 20 && !w.howItRuns.includes('undefined'), w.howItRuns);
        const listed = new Set(w.sections.flatMap((s) => s.items.map((i) => i.moveIndex)));
        assert.equal(listed.size, w.moves.length, 'every move appears in the list');
      }
    });

    test('deterministic: same choices + seed -> same workout', () => {
      for (const seed of [1, 42, 199]) {
        assert.deepEqual(generateWorkout(library, choices, seed), generateWorkout(library, choices, seed));
      }
    });

    test('avoids exercises from her last saved workout', () => {
      for (let i = 0; i < RUNS; i++) {
        const prev = workouts[i];
        const next = generateWorkout(library, choices, 10_000 + i, { avoidIds: prev.moves.map((m) => m.id) });
        const overlap = next.moves.filter((m) => prev.moves.some((p) => p.id === m.id));
        // "Where possible": a 4-block weighted core Tabata needs 8 two-sided core moves (6 weighted)
        // from a pool of 12 weighted ones, so a repeat can be unavoidable there.
        const tight = next.format.id === 'tabata-20' && choices.type === 'core' && choices.equipment === 'weights';
        assert.ok(overlap.length <= (tight ? 2 : 0), `${next.format.label} repeats ${overlap.map((m) => m.id)}`);
      }
    });

    test('swap keeps pattern, category, equipment kind and format', () => {
      for (const w of workouts.slice(0, 50)) {
        w.moves.forEach((old, i) => {
          const s = swapMove(library, w, i, 7 + i);
          if (!s) return; // no alternative exists
          const m = s.moves[i];
          assert.notEqual(m.id, old.id);
          assert.ok(!w.moves.some((x) => x.id === m.id), 'not already in workout');
          assert.equal(m.pattern, old.pattern);
          assert.ok(m.category.includes(choices.type));
          assert.equal(isWeighted(m), isWeighted(old));
          if (choices.equipment === 'bodyweight') assert.equal(m.equipment, 'bodyweight');
          assert.equal(s.format.id, w.format.id);
          assert.equal(s.format.label, w.format.label);
          assert.equal(s.totalSec, w.totalSec);
          assert.deepEqual(s.moves.filter((_, j) => j !== i).map((x) => x.id), w.moves.filter((_, j) => j !== i).map((x) => x.id));
        });
      }
    });

    test('reshuffle gives a new format and new moves, same choices', () => {
      for (const w of workouts.slice(0, 100)) {
        const r = reshuffle(library, w, w.seed + 5000);
        assert.deepEqual(r.choices, w.choices);
        assert.notEqual(r.format.id, w.format.id);
        assert.ok(!r.moves.some((m) => w.moves.some((p) => p.id === m.id)), 'new moves');
      }
    });
  });
}

test('generator is DOM-free', () => {
  assert.ok(!/\b(document|window|localStorage|navigator|globalThis)(\.\w|\[)/.test(generatorSource));
  assert.ok(!/^import /m.test(generatorSource), 'no imports');
});

test('rejects invalid choices', () => {
  assert.throws(() => generateWorkout(library, { duration: 15, type: 'core', equipment: 'bodyweight' }, 1));
});
