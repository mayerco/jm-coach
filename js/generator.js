// Workout generator: pure, deterministic, no DOM. Runs in the browser and in Node.
//
//   generateWorkout(library, choices, seed, opts?) -> workout
//   swapMove(library, workout, moveIndex, seed)     -> workout | null
//   reshuffle(library, workout, seed, opts?)        -> workout
//
// choices = { duration: 5|10|20, type: "full_body"|"core", equipment: "bodyweight"|"weights" }
// opts.avoidIds = exercise ids to avoid where possible (e.g. her last saved workout).

export const DURATIONS = [5, 10, 20];
export const TYPES = ['full_body', 'core'];
export const EQUIPMENT = ['bodyweight', 'weights'];

// ---------- formats ----------

const AMRAP_LADDERS = [
  { blocks: [4, 5, 6], rest: 2 },
  { blocks: [5, 6, 7], rest: 1 },
  { blocks: [2, 3, 4, 5], rest: 2 },
];

const FORMATS = {
  5: [
    { id: 'emom-5', kind: 'emom', interval: 1, windows: 5 },
    { id: 'tabata-5', kind: 'tabata', blocks: 1, finisher: true },
    { id: 'amrap-5', kind: 'amrap', minutes: 5 },
  ],
  10: [
    { id: 'emom-10', kind: 'emom', interval: 1, windows: 10 },
    { id: 'e2mom-10', kind: 'emom', interval: 2, windows: 5 },
    { id: 'e3mom-9', kind: 'emom', interval: 3, windows: 3 },
    { id: 'tabata-10', kind: 'tabata', blocks: 2, finisher: false },
    { id: 'amrap-10', kind: 'amrap', minutes: 10 },
    { id: 'ladder-10', kind: 'rep_ladder', minutes: 10 },
  ],
  20: [
    { id: 'emom-20', kind: 'emom', interval: 1, windows: 20 },
    { id: 'e2mom-20', kind: 'emom', interval: 2, windows: 10 },
    { id: 'e3mom-18', kind: 'emom', interval: 3, windows: 6 },
    { id: 'e4mom-20', kind: 'emom', interval: 4, windows: 5 },
    { id: 'e5mom-20', kind: 'emom', interval: 5, windows: 4 },
    { id: 'tabata-20', kind: 'tabata', blocks: 4, finisher: false },
    { id: 'amrap-20', kind: 'amrap', minutes: 20 },
    { id: 'amrap-ladder-20', kind: 'amrap_ladder' },
    { id: 'ladder-20', kind: 'rep_ladder', minutes: 20 },
  ],
};

export function formatsFor(duration) {
  return FORMATS[duration].map((f) => f.id);
}

const TABATA_ROUNDS = 8;
const TABATA_ON = 20;
const TABATA_OFF = 10;
const TABATA_BLOCK_REST = 60;
const FINISHER_SEC = 60;
const WORK_SEC_PER_MIN = 40; // target work per minute in rep-based EMOMs (35–45 allowed)

// ---------- patterns ----------

export const GROUPS = {
  lower: ['squat', 'hinge', 'lunge'],
  push: ['push'],
  pull: ['pull'],
  upper: ['push', 'pull'],
  cc: ['core_flexion', 'core_anti_extension', 'core_rotation', 'cardio', 'carry'],
  core: ['core_flexion', 'core_anti_extension', 'core_rotation'],
  cardio: ['cardio'],
};

const FULL_BODY_SEQ = {
  2: ['lower', 'upper'],
  3: ['lower', 'upper', 'cc'],
  4: ['lower', 'push', 'pull', 'cc'],
  5: ['lower', 'push', 'lower', 'pull', 'cc'],
};
const TABATA_PAIRS = [['lower', 'push'], ['pull', 'cc'], ['lower', 'pull'], ['push', 'cc']];

// ---------- helpers ----------

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pickOne = (arr, rng) => arr[Math.floor(rng() * arr.length)];
const isWeighted = (ex) => ex.equipment !== 'bodyweight';
const range = (ex) => ex.reps || ex.seconds;
const mid = (ex) => (range(ex).min + range(ex).max) / 2;
const round5 = (n) => Math.max(10, Math.round(n / 5) * 5);
const PROPER = /^(Arnold|Russian|American|Romanian|Bulgarian|Cossack|Superman|Farmer's)\b/;
const inSentence = (name) => (PROPER.test(name) ? name : name[0].toLowerCase() + name.slice(1));

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function validateChoices(c) {
  if (!c || !DURATIONS.includes(c.duration) || !TYPES.includes(c.type) || !EQUIPMENT.includes(c.equipment)) {
    throw new Error(`Invalid choices: ${JSON.stringify(c)}`);
  }
}

// ---------- slots ----------

// Builds the move slots for a format: what group each slot draws from, how it is dosed,
// and which slots run back-to-back (so they must not share a pattern).
function buildSlots(format, choices, rng) {
  const { kind } = format;
  let count;
  let dose;
  if (kind === 'emom' && format.interval === 1) {
    count = pickOne([2, 3, 4, 5].filter((k) => format.windows % k === 0), rng);
    dose = format.timed ? { kind: 'timed', sec: 60 } : { kind: 'dose', sec: WORK_SEC_PER_MIN };
  } else if (kind === 'emom') {
    count = pickOne({ 2: [2, 3], 3: [3, 4], 4: [3, 4, 5], 5: [4, 5] }[format.interval], rng);
    dose = { kind: 'dose', sec: (WORK_SEC_PER_MIN * format.interval) / count };
  } else if (kind === 'amrap') {
    count = pickOne(format.minutes === 5 ? [3, 4] : [3, 4, 5], rng);
    dose = { kind: 'dose', sec: Math.min(40, (format.minutes * 60) / (count * 3)) };
  } else if (kind === 'amrap_ladder') {
    count = 3;
    dose = { kind: 'steps' };
  } else if (kind === 'rep_ladder') {
    count = pickOne(format.minutes === 10 ? [2, 3] : [3, 4], rng);
    dose = { kind: 'ladder' };
  } else if (kind === 'tabata') {
    count = format.blocks * 2 + (format.finisher ? 1 : 0);
  }

  // groups
  let groups;
  if (choices.type === 'full_body') {
    if (kind === 'tabata') {
      groups = TABATA_PAIRS.slice(0, format.blocks).flat();
      if (format.blocks === 1) groups = ['lower', 'upper'];
      if (format.finisher) groups.push('cc');
    } else {
      groups = FULL_BODY_SEQ[count].slice();
    }
  } else {
    groups = Array(count).fill('core');
    if (count >= 3 && rng() < 0.35) groups[Math.floor(rng() * count)] = 'cardio';
  }

  // which slots run back-to-back
  const adj = [];
  if (kind === 'tabata') {
    for (let b = 0; b < format.blocks; b++) adj.push([2 * b, 2 * b + 1]);
    if (format.finisher) adj.push([count - 2, count - 1]);
  } else {
    for (let i = 0; i < count; i++) if (count > 1) adj.push([i, (i + 1) % count]);
  }

  // weighted requirement: at least 2/3 of moves
  const mustWeight = new Set();
  if (choices.equipment === 'weights') {
    const need = Math.ceil((2 * count) / 3);
    shuffle([...Array(count).keys()], rng).slice(0, need).forEach((i) => mustWeight.add(i));
  }

  const repsOnly = kind === 'amrap' || kind === 'amrap_ladder' || kind === 'rep_ladder';
  return groups.map((group, i) => {
    let slotDose = dose;
    if (kind === 'tabata') {
      const isFinisher = format.finisher && i === count - 1;
      slotDose = isFinisher ? { kind: 'max', sec: FINISHER_SEC } : { kind: 'interval', sec: TABATA_ON };
    }
    const neighbors = adj.filter((p) => p.includes(i)).map((p) => (p[0] === i ? p[1] : p[0]));
    return {
      group,
      dose: slotDose,
      neighbors,
      weighted: choices.equipment === 'bodyweight' ? 'no' : mustWeight.has(i) ? 'yes' : 'any',
      repsOnly: repsOnly || slotDose.kind === 'max',
      bilateralOnly: kind === 'tabata',
    };
  });
}

function slotAllows(ex, slot, type) {
  if (!ex.category.includes(type)) return false;
  if (slot.weighted === 'no' && isWeighted(ex)) return false;
  if (slot.weighted === 'yes' && !isWeighted(ex)) return false;
  if (slot.repsOnly && !ex.reps) return false;
  if (slot.bilateralOnly && ex.unilateral) return false;
  return true;
}

function fillSlots(library, slots, type, rng, avoid) {
  const chosen = Array(slots.length).fill(null);
  const used = new Set();
  const usedPatterns = new Set();
  slots.forEach((slot, i) => {
    const blocked = new Set(slot.neighbors.map((n) => chosen[n]?.pattern).filter(Boolean));
    const pool = library.filter((ex) => !used.has(ex.id) && slotAllows(ex, slot, type));
    const byPattern = (patterns) =>
      patterns
        .map((p) => ({ p, all: pool.filter((ex) => ex.pattern === p) }))
        .map((o) => ({ ...o, fresh: o.all.filter((ex) => !avoid.has(ex.id)) }))
        .filter((o) => o.all.length);
    // Full body: no same pattern back-to-back is a hard rule. Core: only a preference,
    // ranked below avoiding her last workout.
    const hardAdjacency = type === 'full_body';
    const all = byPattern(GROUPS[slot.group]);
    const options = all.filter((o) => !blocked.has(o.p));
    if (!options.length && (hardAdjacency || !all.length)) throw new Error(`No exercise for slot ${slot.group} (${type})`);
    const fresh = (list) => list.filter((o) => o.fresh.length);
    const unusedPat = (list) => list.filter((o) => !usedPatterns.has(o.p));
    const tiers = [
      unusedPat(fresh(options)),
      fresh(options),
      hardAdjacency ? [] : fresh(all),
      unusedPat(options),
      options,
      hardAdjacency ? [] : all,
    ];
    const tier = tiers.find((t) => t.length);
    const opt = pickOne(tier, rng);
    const ex = pickOne(opt.fresh.length ? opt.fresh : opt.all, rng);
    chosen[i] = ex;
    used.add(ex.id);
    usedPatterns.add(ex.pattern);
  });
  return chosen;
}

// ---------- prescription ----------

const secPerUnit = (ex) => WORK_SEC_PER_MIN / mid(ex);

function repsFor(ex, sec) {
  // Friendly numbers like her favorites: any count up to 10, even up to 20, then multiples of 5.
  const raw = Math.max(2, sec / secPerUnit(ex));
  let reps = raw <= 10 ? Math.round(raw) : raw <= 20 ? Math.round(raw / 2) * 2 : Math.round(raw / 5) * 5;
  if (/alternating/i.test(ex.name) && reps % 2) reps += 1;
  return reps;
}

// Returns what she does for this move in its slot.
export function prescribe(ex, dose, blocks) {
  const side = ex.unilateral ? ' each side' : '';
  switch (dose.kind) {
    case 'dose':
      if (ex.seconds) {
        const s = round5(ex.unilateral ? dose.sec / 2 : dose.sec);
        return { seconds: s, amount: `${s}s`, text: `${s} sec${side}` };
      } else {
        const r = repsFor(ex, dose.sec);
        return { reps: r, amount: `${r}`, text: `${r}${side}` };
      }
    case 'timed': {
      const s = ex.unilateral ? dose.sec / 2 : dose.sec;
      return { seconds: s, amount: `${s}s`, text: `${s} sec${side}` };
    }
    case 'interval':
      return { seconds: dose.sec, amount: `${dose.sec}s`, text: `${dose.sec} sec on` };
    case 'max':
      return { seconds: dose.sec, amount: 'MAX', text: `max reps in ${dose.sec} sec${side}` };
    case 'steps': {
      const step = Math.max(2, Math.round(mid(ex) / 4));
      const byBlock = blocks.map((_, b) => step * (b + 1));
      return { repsByBlock: byBlock, amount: byBlock.join('-'), text: `${byBlock.join('/')}${side}` };
    }
    case 'ladder':
      return { ladder: true, amount: '2-4-6…', text: `2, 4, 6…${side}` };
    default:
      throw new Error(`Unknown dose ${dose.kind}`);
  }
}

// Estimated seconds of work for one prescription (used for EMOM sizing and tests).
export function estimateWorkSec(move) {
  const p = move.prescription;
  if (p.seconds) return p.seconds * (move.unilateral ? 2 : 1);
  // A rep range (per side for unilateral moves) is sized as one ~40-sec set, both sides included.
  if (p.reps) return p.reps * secPerUnit(move);
  return 0;
}

// ---------- rendering ----------

function labelFor(format) {
  const { kind } = format;
  if (kind === 'emom') {
    const total = format.interval * format.windows;
    const main = format.interval === 1 ? 'EMOM' : `E${format.interval}MOM`;
    return { label: `${main} ${total}`, headline: { main, accent: `${total}` } };
  }
  if (kind === 'tabata') {
    const accent = format.finisher ? '+ FINISHER' : `× ${format.blocks}`;
    return { label: `TABATA ${accent}`, headline: { main: 'TABATA', accent } };
  }
  if (kind === 'amrap') return { label: `AMRAP ${format.minutes}`, headline: { main: 'AMRAP', accent: `${format.minutes}` } };
  if (kind === 'amrap_ladder') {
    const accent = format.blocks.join('-');
    return { label: `AMRAP ${accent}`, headline: { main: 'AMRAP', accent } };
  }
  return { label: `LADDER ${format.minutes}`, headline: { main: 'LADDER', accent: `${format.minutes}` } };
}

function eyebrowFor(moves, choices) {
  const eq = new Set(moves.filter(isWeighted).map((m) => m.equipment));
  let gear = 'BODYWEIGHT';
  if (eq.size === 2) gear = 'DUMBBELLS + KETTLEBELL';
  else if (eq.has('dumbbell')) gear = 'DUMBBELLS';
  else if (eq.has('kettlebell')) gear = 'ONE KETTLEBELL';
  return `${gear} · ${choices.type === 'core' ? 'CORE' : 'FULL BODY'}`;
}

const listJoin = (parts) =>
  parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;

// "12 goblet squats", "10 Arnold presses". Leaves names that are already plural or end in a phrase alone.
const NO_PLURAL = /([^s]s|\))$|\bover\b|\bback$|\bworld$/;
function plural(name) {
  if (NO_PLURAL.test(name)) return name;
  if (/(ss|ch|sh|x)$/.test(name)) return `${name}es`;
  if (/[^aeiou]y$/.test(name)) return `${name.slice(0, -1)}ies`;
  return `${name}s`;
}

function moveText(m) {
  const p = m.prescription;
  const name = p.reps > 1 ? plural(inSentence(m.name)) : inSentence(m.name);
  const side = m.unilateral ? ' each side' : '';
  if (p.reps) return `${p.reps} ${name}${side}`;
  if (p.seconds) return `${name} for ${p.seconds} sec${side}`;
  return name;
}

function item(m, i, extra = {}) {
  return {
    moveIndex: i,
    id: m.id,
    name: m.name,
    amount: m.prescription.amount,
    detail: m.unilateral ? 'each side' : '',
    load: m.load,
    ...extra,
  };
}

function render(core) {
  const { format, moves, choices } = core;
  const { label, headline } = labelFor(format);
  const sections = [];
  const timeline = [];
  let howItRuns = '';
  const n = moves.length;

  if (format.kind === 'emom' && format.interval === 1) {
    const rounds = format.windows / n;
    sections.push({ label: 'EACH MINUTE', items: moves.map((m, i) => item(m, i, { marker: `Min ${i + 1}` })) });
    if (format.timed) {
      const parts = moves.map((m, i) => {
        const s = m.unilateral ? `${m.prescription.seconds} sec each side` : '60 sec';
        return `Minute ${i + 1}: ${inSentence(m.name)} for ${s}.`;
      });
      howItRuns = `${parts.join(' ')} Repeat for ${rounds} round${rounds > 1 ? 's' : ''} / ${format.windows} minutes.`;
    } else {
      howItRuns =
        `At the top of every minute, do the next move in order: ${listJoin(moves.map(moveText))}. ` +
        `Rest for whatever time remains in the minute. Cycle through ${rounds} time${rounds > 1 ? 's' : ''} for ${format.windows} minutes.`;
    }
    for (let w = 0; w < format.windows; w++) {
      const i = w % n;
      timeline.push({ kind: 'interval', sec: 60, moveIndexes: [i], counter: `Minute ${w + 1} of ${format.windows}`, round: Math.floor(w / n) + 1 });
    }
  } else if (format.kind === 'emom') {
    const win = format.interval;
    sections.push({ label: 'THE ROUND', items: moves.map((m, i) => item(m, i)) });
    howItRuns =
      `Every ${win} minutes, complete ${listJoin(moves.map(moveText))}. ` +
      `Rest for whatever time remains in the ${win}-minute window. Repeat for ${format.windows} rounds / ${win * format.windows} minutes.`;
    for (let w = 0; w < format.windows; w++) {
      timeline.push({ kind: 'interval', sec: win * 60, moveIndexes: moves.map((_, i) => i), counter: `Round ${w + 1} of ${format.windows}`, round: w + 1 });
    }
  } else if (format.kind === 'amrap') {
    sections.push({ label: 'THE ROUND', items: moves.map((m, i) => item(m, i)) });
    howItRuns = `Complete ${listJoin(moves.map(moveText))}. Repeat for as many rounds as you can in ${format.minutes} minutes.`;
    timeline.push({ kind: 'amrap', sec: format.minutes * 60, moveIndexes: moves.map((_, i) => i), counter: `AMRAP ${format.minutes}` });
  } else if (format.kind === 'amrap_ladder') {
    const { blocks, rest } = format;
    blocks.forEach((mins, b) => {
      const lbl = b === 0 ? `AMRAP ${mins} MINUTES` : `REST ${rest} MINUTE${rest > 1 ? 'S' : ''}, THEN AMRAP ${mins} MINUTES`;
      sections.push({
        label: lbl,
        items: moves.map((m, i) => item(m, i, { amount: `${m.prescription.repsByBlock[b]}` })),
      });
      if (b > 0) timeline.push({ kind: 'rest', sec: rest * 60, moveIndexes: [], counter: `Rest before block ${b + 1}` });
      timeline.push({
        kind: 'amrap',
        sec: mins * 60,
        moveIndexes: moves.map((_, i) => i),
        repsByMove: moves.map((m) => m.prescription.repsByBlock[b]),
        counter: `Block ${b + 1} of ${blocks.length}`,
      });
    });
    const names = listJoin(moves.map((m) => inSentence(m.name) + (m.unilateral ? ' (each side)' : '')));
    howItRuns =
      `${blocks.length} AMRAPs of ${listJoin(blocks.map(String))} minutes with ${rest} minute${rest > 1 ? 's' : ''} rest between. ` +
      `Each block, cycle ${names} for as many rounds as you can; the reps step up every block.`;
  } else if (format.kind === 'rep_ladder') {
    sections.push({ label: 'EACH RUNG', items: moves.map((m, i) => item(m, i)) });
    const names = listJoin(moves.map((m) => inSentence(m.name) + (m.unilateral ? ' on each side' : '')));
    howItRuns =
      `Start at 2 reps and climb 2, 4, 6, 8 and on. At each rung complete ${names} for that many reps. ` +
      `Keep climbing until the ${format.minutes}-minute cap; your score is the last rung you finish.`;
    timeline.push({ kind: 'ladder', sec: format.minutes * 60, moveIndexes: moves.map((_, i) => i), counter: `Ladder ${format.minutes}` });
  } else if (format.kind === 'tabata') {
    for (let b = 0; b < format.blocks; b++) {
      const pair = [2 * b, 2 * b + 1];
      const lbl = b === 0 ? `TABATA 1 · 20s ON / 10s OFF × 8` : `REST 1 MINUTE, THEN TABATA ${b + 1}`;
      sections.push({ label: lbl, items: pair.map((i) => item(moves[i], i)) });
      if (b > 0) timeline.push({ kind: 'rest', sec: TABATA_BLOCK_REST, moveIndexes: [], counter: `Rest before Tabata ${b + 1}` });
      for (let r = 0; r < TABATA_ROUNDS; r++) {
        const i = pair[r % 2];
        timeline.push({ kind: 'work', sec: TABATA_ON, moveIndexes: [i], counter: `Tabata ${b + 1} · ${r + 1}/${TABATA_ROUNDS}`, round: r + 1 });
        timeline.push({ kind: 'rest', sec: TABATA_OFF, moveIndexes: [], counter: `Tabata ${b + 1} · ${r + 1}/${TABATA_ROUNDS}`, round: r + 1 });
      }
    }
    const blockText = [];
    for (let b = 0; b < format.blocks; b++) {
      blockText.push(`${inSentence(moves[2 * b].name)} and ${inSentence(moves[2 * b + 1].name)}`);
    }
    howItRuns =
      `Tabata: 20 sec on, 10 sec off for 8 rounds (4:00), alternating ${blockText[0]}` +
      (format.blocks > 1
        ? `. Rest 1 minute between blocks; the next block${format.blocks > 2 ? 's alternate' : ' alternates'} ${blockText.slice(1).join(', then ')}.`
        : '.');
    if (format.finisher) {
      const f = moves[n - 1];
      sections.push({ label: 'THEN 1:00 MAX-REPS FINISHER', items: [item(f, n - 1)] });
      timeline.push({ kind: 'work', sec: FINISHER_SEC, moveIndexes: [n - 1], counter: 'Finisher' });
      howItRuns += ` Then 1:00 of max-reps ${inSentence(f.name)}${f.unilateral ? ', switching sides halfway' : ''}.`;
    }
  }

  const totalSec = timeline.reduce((s, t) => s + t.sec, 0);
  return {
    ...core,
    format: { ...format, label },
    headline,
    eyebrow: eyebrowFor(moves, choices),
    howItRuns,
    sections,
    timeline,
    totalSec,
    totalLabel: `${Math.floor(totalSec / 60)}:${String(totalSec % 60).padStart(2, '0')} total`,
  };
}

// ---------- public API ----------

function chooseFormat(choices, rng, excludeId) {
  let list = FORMATS[choices.duration];
  if (excludeId && list.length > 1) list = list.filter((f) => f.id !== excludeId);
  const f = { ...pickOne(list, rng) };
  if (f.kind === 'emom' && f.interval === 1) f.timed = rng() < 0.5;
  if (f.kind === 'amrap_ladder') Object.assign(f, pickOne(AMRAP_LADDERS, rng));
  if (f.blocks && Array.isArray(f.blocks)) f.blocks = f.blocks.slice();
  return f;
}

function snapshot(ex, dose, format) {
  const { id, name, category, equipment, pattern, unilateral, reps, seconds, load, videoUrl } = ex;
  const base = { id, name, category, equipment, pattern, unilateral, load, videoUrl };
  if (reps) base.reps = reps;
  if (seconds) base.seconds = seconds;
  return { ...base, dose, prescription: prescribe(ex, dose, format.blocks) };
}

function build(library, choices, seed, opts = {}) {
  validateChoices(choices);
  const rng = mulberry32(seed);
  const format = chooseFormat(choices, rng, opts.excludeFormatId);
  const slots = buildSlots(format, choices, rng);
  const avoid = new Set(opts.avoidIds || []);
  const picked = fillSlots(library, slots, choices.type, rng, avoid);
  const moves = picked.map((ex, i) => ({ ...snapshot(ex, slots[i].dose, format), slot: slots[i] }));
  return render({ version: 1, seed, choices: { ...choices }, format, moves });
}

export function generateWorkout(library, choices, seed, opts = {}) {
  return build(library, choices, seed, opts);
}

// Replaces one move with another of the same pattern, category and equipment kind.
// Keeps the format and dosing. Returns null if there is no alternative.
export function swapMove(library, workout, moveIndex, seed) {
  const current = workout.moves[moveIndex];
  if (!current) throw new Error(`No move at index ${moveIndex}`);
  const inWorkout = new Set(workout.moves.map((m) => m.id));
  const slot = current.slot;
  const cands = library.filter(
    (ex) =>
      !inWorkout.has(ex.id) &&
      ex.pattern === current.pattern &&
      isWeighted(ex) === isWeighted(current) &&
      slotAllows(ex, { ...slot, weighted: 'any' }, workout.choices.type),
  );
  if (!cands.length) return null;
  const ex = pickOne(cands, mulberry32(seed));
  const moves = workout.moves.slice();
  moves[moveIndex] = { ...snapshot(ex, current.dose, workout.format), slot };
  const { version, choices } = workout;
  const format = { ...workout.format };
  delete format.label;
  return render({ version, seed: workout.seed, choices, format, moves });
}

// New format and new moves, same three choices.
export function reshuffle(library, workout, seed, opts = {}) {
  const avoidIds = [...(opts.avoidIds || []), ...workout.moves.map((m) => m.id)];
  return build(library, workout.choices, seed, { avoidIds, excludeFormatId: workout.format.id });
}

// Free-text summary used by the timer and sharing.
export function moveLine(move) {
  return moveText(move);
}
