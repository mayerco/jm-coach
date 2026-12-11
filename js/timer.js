// Full-screen workout timer. Driven by the generator's `timeline`; uses wall-clock time
// so it stays accurate if the phone throttles timers.

const COUNTDOWN_SEC = 3;
const TICK_MS = 100;

// ---------- sound ----------

let audioCtx = null;

// Must be called from a tap (iOS only allows audio that starts from a user gesture).
function unlockAudio() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch {
    audioCtx = null;
  }
}

function tone(freq, ms, { type = 'sine', gain = 0.35, delay = 0 } = {}) {
  if (!audioCtx) return;
  try {
    const t0 = audioCtx.currentTime + delay / 1000;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + ms / 1000);
    osc.connect(g).connect(audioCtx.destination);
    osc.start(t0);
    osc.stop(t0 + ms / 1000 + 0.02);
  } catch {
    /* sound is best-effort */
  }
}

const SOUNDS = {
  pip: () => tone(660, 120),
  go: () => tone(990, 450, { type: 'triangle' }),
  interval: () => tone(880, 350, { type: 'triangle' }),
  work: () => { tone(988, 160, { type: 'square', gain: 0.2 }); tone(1319, 260, { type: 'square', gain: 0.2, delay: 170 }); },
  rest: () => { tone(523, 200); tone(392, 320, { delay: 210 }); },
  done: () => { tone(784, 200); tone(988, 200, { delay: 220 }); tone(1319, 500, { delay: 440 }); },
};

// ---------- screen wake lock ----------

let wakeLock = null;

async function keepAwake() {
  try {
    if ('wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener?.('release', () => { wakeLock = null; });
    }
  } catch {
    wakeLock = null; // unsupported or refused: the timer still works
  }
}

function releaseWake() {
  try { wakeLock?.release(); } catch { /* ignore */ }
  wakeLock = null;
}

// ---------- helpers ----------

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function clock(sec) {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// What to show for one move in a given segment.
function moveAmount(move, seg, k, rung) {
  if (seg.kind === 'ladder') return `${rung * 2}`;
  if (seg.repsByMove) return `${seg.repsByMove[k]}`;
  const p = move.prescription;
  if (p.reps) return `${p.reps}`;
  if (p.amount === 'MAX') return 'MAX';
  return `${p.seconds}s`;
}

function moveRow(move, seg, k, rung) {
  const side = move.unilateral ? '<span class="t-side">each side</span>' : '';
  return `<li><span class="t-amt">${esc(moveAmount(move, seg, k, rung))}</span><span class="t-name">${esc(move.name)}${side}</span></li>`;
}

const PHASE_LABEL = { interval: 'GO', work: 'WORK', rest: 'REST', amrap: 'AMRAP', ladder: 'LADDER' };

// ---------- timer ----------

/**
 * Starts the timer inside `root`. Call from the Start tap so sound can play.
 * onExit({ finished, score }) is called once when the workout ends or she ends it early.
 */
export function startTimer(root, workout, { onExit }) {
  unlockAudio();
  keepAwake();

  const timeline = workout.timeline;
  const starts = [];
  let total = 0;
  for (const seg of timeline) { starts.push(total); total += seg.sec; }

  let elapsed = -COUNTDOWN_SEC * 1000; // negative = 3-2-1 countdown
  let last = performance.now();
  let running = true;
  let segIdx = -1;
  let lastWhole = null;
  let rounds = 0;
  const roundsByBlock = [];
  let rungsDone = 0;
  let ended = false;

  root.innerHTML = `
    <div class="timer" data-phase="countdown">
      <div class="t-top">
        <span class="t-counter"></span>
        <span class="t-total"></span>
      </div>
      <div class="t-phase"></div>
      <div class="t-time" aria-live="off"></div>
      <ul class="t-moves"></ul>
      <div class="t-next"></div>
      <button class="t-tap" hidden></button>
      <div class="t-controls">
        <button class="btn t-pause">Pause</button>
        <button class="btn btn-ghost t-end" hidden>End workout</button>
      </div>
    </div>`;
  const $ = (sel) => root.querySelector(sel);
  const el = {
    wrap: $('.timer'), counter: $('.t-counter'), total: $('.t-total'), phase: $('.t-phase'),
    time: $('.t-time'), moves: $('.t-moves'), next: $('.t-next'), tap: $('.t-tap'),
    pause: $('.t-pause'), end: $('.t-end'),
  };

  function segAt(t) {
    for (let i = timeline.length - 1; i >= 0; i--) if (t >= starts[i]) return i;
    return 0;
  }

  function score() {
    const kinds = new Set(timeline.map((s) => s.kind));
    if (kinds.has('ladder')) return { rungs: rungsDone, lastRungReps: rungsDone * 2 };
    if (kinds.has('amrap')) {
      const blocks = roundsByBlock.concat(segIdx >= 0 && timeline[segIdx].kind === 'amrap' ? [rounds] : []);
      return { rounds: blocks.reduce((a, b) => a + b, 0), roundsByBlock: blocks };
    }
    return {};
  }

  function renderTap(seg) {
    if (seg.kind === 'amrap') {
      el.tap.hidden = false;
      el.tap.innerHTML = `<span class="t-tap-big">${rounds}</span><span class="t-tap-small">ROUNDS · TAP +1</span>`;
    } else if (seg.kind === 'ladder') {
      el.tap.hidden = false;
      el.tap.innerHTML = `<span class="t-tap-big">${(rungsDone + 1) * 2}</span><span class="t-tap-small">REPS THIS RUNG · TAP WHEN DONE</span>`;
    } else {
      el.tap.hidden = true;
    }
  }

  function enterSegment(i) {
    const seg = timeline[i];
    const prev = timeline[segIdx];
    if (prev?.kind === 'amrap') { roundsByBlock.push(rounds); rounds = 0; }
    segIdx = i;
    el.wrap.dataset.phase = seg.kind;
    el.phase.textContent = PHASE_LABEL[seg.kind] || '';
    el.counter.textContent = seg.counter || '';
    if (seg.kind === 'rest') {
      // Show what's coming in big type so she can set up during the rest.
      const nextSeg = timeline[i + 1];
      el.moves.classList.add('is-upnext');
      el.moves.innerHTML = nextSeg
        ? `<li class="t-upnext-label">UP NEXT</li>${nextSeg.moveIndexes.map((k) => moveRow(workout.moves[k], nextSeg, k, rungsDone + 1)).join('')}`
        : '';
      el.next.innerHTML = '';
    } else {
      el.moves.classList.remove('is-upnext');
      el.moves.innerHTML = seg.moveIndexes.map((k) => moveRow(workout.moves[k], seg, k, rungsDone + 1)).join('');
      const nextSeg = timeline.slice(i + 1).find((s) => s.kind !== 'rest');
      const nextNames = nextSeg && nextSeg.moveIndexes.join() !== seg.moveIndexes.join()
        ? nextSeg.moveIndexes.map((k) => esc(workout.moves[k].name)).join(' + ')
        : '';
      el.next.innerHTML = nextNames ? `<span class="t-next-label">NEXT</span> ${nextNames}` : '';
    }
    renderTap(seg);
    if (seg.kind === 'rest') SOUNDS.rest();
    else if (seg.kind === 'work') SOUNDS.work();
    else if (i === 0) SOUNDS.go();
    else SOUNDS.interval();
  }

  function finish(finished) {
    if (ended) return;
    ended = true;
    clearInterval(handle);
    document.removeEventListener('visibilitychange', onVisible);
    releaseWake();
    if (finished) SOUNDS.done();
    onExit({ finished, score: score() });
  }

  function update() {
    const t = elapsed / 1000;
    if (t < 0) {
      const n = Math.ceil(-t);
      el.time.textContent = String(n);
      el.time.classList.add('is-short');
      el.phase.textContent = 'GET READY';
      el.counter.textContent = workout.format.label;
      if (n !== lastWhole) { lastWhole = n; SOUNDS.pip(); }
      const first = timeline[0];
      el.moves.innerHTML = first.moveIndexes.map((k) => moveRow(workout.moves[k], first, k, 1)).join('');
      return;
    }
    if (t >= total) { el.time.textContent = '0:00'; finish(true); return; }
    const i = segAt(t);
    if (i !== segIdx) enterSegment(i);
    const left = starts[i] + timeline[i].sec - t;
    el.time.textContent = clock(left);
    el.time.classList.toggle('is-short', el.time.textContent.length <= 4);
    el.total.textContent = `${clock(total - t)} left`;
    const whole = Math.ceil(left);
    if (whole <= 3 && whole >= 1 && whole !== lastWhole && i === segIdx) SOUNDS.pip();
    lastWhole = whole;
  }

  function tick() {
    const now = performance.now();
    if (running) elapsed += now - last;
    last = now;
    update();
  }

  function setRunning(on) {
    running = on;
    last = performance.now();
    el.pause.textContent = on ? 'Pause' : 'Resume';
    el.end.hidden = on;
    el.wrap.classList.toggle('is-paused', !on);
    if (on) { unlockAudio(); keepAwake(); }
  }

  function onVisible() {
    if (document.visibilityState === 'visible' && running) keepAwake();
  }

  el.pause.addEventListener('click', () => setRunning(!running));
  el.end.addEventListener('click', () => finish(false));
  el.tap.addEventListener('click', () => {
    const seg = timeline[segIdx];
    if (!seg || !running) return;
    if (seg.kind === 'amrap') rounds += 1;
    if (seg.kind === 'ladder') rungsDone += 1;
    tone(1200, 80, { gain: 0.2 });
    renderTap(seg);
    if (seg.kind === 'ladder') {
      el.moves.innerHTML = seg.moveIndexes.map((k) => moveRow(workout.moves[k], seg, k, rungsDone + 1)).join('');
    }
  });
  document.addEventListener('visibilitychange', onVisible);

  const handle = setInterval(tick, TICK_MS);
  update();

  return { stop: () => finish(false) };
}
