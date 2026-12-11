import { generateWorkout, swapMove, reshuffle } from './generator.js';
import { startTimer } from './timer.js';
import { getHistory, addToHistory, lastSavedWorkout, getFavorites, isFavorite, toggleFavorite } from './storage.js';

const state = {
  library: null,
  choices: {},
  workout: null,
  screen: 'duration',
  savedTab: 'recent',
};

const STEPS = ['duration', 'type', 'equipment'];

// ---------- utilities ----------

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function newSeed() {
  try {
    return crypto.getRandomValues(new Uint32Array(1))[0];
  } catch {
    return Math.floor(Math.random() * 2 ** 32);
  }
}

function seeHowUrl(move) {
  if (move.videoUrl) return move.videoUrl;
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${move.name} exercise form`).replace(/%20/g, '+')}`;
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

function show(name) {
  state.screen = name;
  document.querySelectorAll('[data-screen]').forEach((s) => { s.hidden = s.dataset.screen !== name; });
  window.scrollTo(0, 0);
}

const pad2 = (n) => String(n).padStart(2, '0');

function scoreText(score) {
  if (!score) return '';
  if (score.rounds != null) return `${score.rounds} round${score.rounds === 1 ? '' : 's'}`;
  if (score.rungs != null) return score.rungs ? `Rung ${score.rungs} (${score.lastRungReps} reps)` : 'No rungs logged';
  return '';
}

// ---------- flow ----------

function choose(kind, value) {
  state.choices[kind] = kind === 'duration' ? Number(value) : value;
  const i = STEPS.indexOf(kind);
  if (i < STEPS.length - 1) show(STEPS[i + 1]);
  else newWorkout();
}

function avoidIds() {
  const last = lastSavedWorkout();
  return last ? last.moves.map((m) => m.id) : [];
}

function newWorkout() {
  state.workout = generateWorkout(state.library, state.choices, newSeed(), { avoidIds: avoidIds() });
  renderResult();
  show('result');
}

function doReshuffle() {
  state.workout = reshuffle(state.library, state.workout, newSeed(), { avoidIds: avoidIds() });
  renderResult();
  window.scrollTo(0, 0);
}

function doSwap(index) {
  const next = swapMove(state.library, state.workout, index, newSeed());
  if (!next) {
    toast('No other move fits that spot');
    return;
  }
  state.workout = next;
  renderResult();
  toast(`Swapped in ${next.moves[index].name}`);
}

function doFavorite() {
  const on = toggleFavorite(state.workout);
  if (on === null) {
    toast("Couldn't save on this device");
    return;
  }
  renderResult();
  toast(on ? 'Added to favorites' : 'Removed from favorites');
}

// ---------- result (workout summary) ----------

const REFRESH_ICON =
  '<svg class="how-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SWAP_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7h12l-3-3M17 17H5l3 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function moveItem(it, n, w) {
  const m = w.moves[it.moveIndex];
  const meta = [it.detail, m.load ? `${m.load} weight` : ''].filter(Boolean).join(' · ');
  return `
    <li class="move">
      <span class="move-num">${esc(it.marker || pad2(n + 1))}</span>
      <div class="move-what">
        <span class="move-line"><span class="move-amt">${esc(it.amount)}</span> <span class="move-name">${esc(it.name)}</span></span>
        ${meta ? `<span class="move-meta">${esc(meta)}</span>` : ''}
      </div>
      <button class="icon-btn" data-swap="${it.moveIndex}" aria-label="Swap ${esc(it.name)}" title="Swap">${SWAP_ICON}</button>
      <a class="pill" href="${esc(seeHowUrl(m))}" target="_blank" rel="noopener">See how</a>
    </li>`;
}

function renderResult() {
  const w = state.workout;
  const fav = isFavorite(w);
  const firstLabel = w.sections[0].label;
  // First list gets the "THE ROUND" heading unless its own label already says what it is.
  const plainHeading = ['THE ROUND', 'EACH MINUTE', 'EACH RUNG'].includes(firstLabel);
  const sections = w.sections
    .map((s, si) => {
      const label = si === 0 && !plainHeading
        ? `<p class="list-heading">THE ROUND</p><p class="divider">${esc(s.label)}</p>`
        : si === 0
          ? `<p class="list-heading">${esc(s.label)}</p>`
          : `<p class="divider">${esc(s.label)}</p>`;
      return `${label}<ol class="round">${s.items.map((it, n) => moveItem(it, n, w)).join('')}</ol>`;
    })
    .join('');

  $('#result').innerHTML = `
    <header class="topbar">
      <button class="link" data-action="restart">← New</button>
      <button class="link" data-action="saved">History</button>
    </header>
    <article class="summary">
      <p class="eyebrow">${esc(w.eyebrow)}</p>
      <h1 class="headline">${esc(w.headline.main)} <span class="accent">${esc(w.headline.accent)}</span></h1>
      <p class="total">${esc(w.totalLabel.toUpperCase())}</p>
      <div class="how">
        ${REFRESH_ICON}
        <div>
          <p class="how-label">HOW IT RUNS</p>
          <p class="how-text">${esc(w.howItRuns)}</p>
        </div>
      </div>
      ${sections}
    </article>
    <div class="actions">
      <button class="btn btn-primary btn-big" data-action="start">Start timer</button>
      <div class="actions-row">
        <button class="btn" data-action="reshuffle">Reshuffle</button>
        <button class="btn ${fav ? 'is-on' : ''}" data-action="favorite" aria-pressed="${fav}">${fav ? '★ Favorited' : '☆ Favorite'}</button>
      </div>
    </div>`;
}

// ---------- timer + done ----------

function startWorkout() {
  show('timer');
  startTimer($('#timer'), state.workout, {
    onExit: ({ finished, score }) => {
      state.lastScore = score;
      if (finished) {
        const saved = addToHistory(state.workout, { finished: true, score });
        renderDone({ finished, score, saved: !!saved });
      } else {
        renderDone({ finished, score, saved: false });
      }
      show('done');
    },
  });
}

function renderDone({ finished, score, saved }) {
  const w = state.workout;
  const scoreLine = scoreText(score);
  $('#done').innerHTML = `
    <article class="summary done">
      <p class="eyebrow">${esc(w.eyebrow)}</p>
      <h1 class="headline">${finished ? 'Done.' : 'Ended early'}</h1>
      <p class="done-line">${esc(w.format.label)}${scoreLine ? ` · <span class="accent">${esc(scoreLine)}</span>` : ''}</p>
      <p class="done-note">${
        saved ? 'Saved to your history.'
          : finished ? "Couldn't save to this device's history."
          : 'Save it to your history anyway?'
      }</p>
    </article>
    <div class="actions">
      ${finished || saved ? '' : '<button class="btn btn-primary btn-big" data-action="save-early">Save to history</button>'}
      <div class="actions-row">
        <button class="btn" data-action="back-to-workout">Back to workout</button>
        <button class="btn" data-action="restart">New workout</button>
      </div>
    </div>`;
}

function saveEarly() {
  const saved = addToHistory(state.workout, { finished: false, score: state.lastScore });
  toast(saved ? 'Saved to history' : "Couldn't save on this device");
  renderDone({ finished: false, score: state.lastScore, saved: !!saved });
}

// ---------- saved (history + favorites) ----------

function savedCard(entry, kind) {
  const w = entry.workout;
  const fav = isFavorite(w);
  const when = new Date(kind === 'recent' ? entry.completedAt : entry.savedAt);
  const date = when.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const score = kind === 'recent' ? scoreText(entry.result?.score) : '';
  const bits = [date, w.totalLabel, score].filter(Boolean).join(' · ');
  return `
    <li class="card">
      <button class="card-main" data-open="${esc(entry.id)}" data-kind="${kind}">
        <span class="eyebrow">${esc(w.eyebrow)}</span>
        <span class="card-title">${esc(w.headline.main)} <span class="accent">${esc(w.headline.accent)}</span></span>
        <span class="card-meta">${esc(bits)}</span>
      </button>
      <button class="icon-btn star ${fav ? 'is-on' : ''}" data-star="${esc(entry.id)}" data-kind="${kind}" aria-pressed="${fav}" aria-label="${fav ? 'Remove from favorites' : 'Add to favorites'}">${fav ? '★' : '☆'}</button>
    </li>`;
}

function renderSaved() {
  const tab = state.savedTab;
  const list = tab === 'recent' ? getHistory() : getFavorites();
  const empty = tab === 'recent'
    ? 'Finished workouts show up here (the last 30).'
    : 'Tap ☆ on a workout to keep it here.';
  $('#saved').innerHTML = `
    <header class="topbar">
      <button class="link" data-action="close-saved">← Back</button>
      <span class="brand">HISTORY</span>
    </header>
    <div class="tabs" role="tablist">
      <button class="tab ${tab === 'recent' ? 'is-on' : ''}" role="tab" aria-selected="${tab === 'recent'}" data-tab="recent">Recent</button>
      <button class="tab ${tab === 'favorites' ? 'is-on' : ''}" role="tab" aria-selected="${tab === 'favorites'}" data-tab="favorites">Favorites</button>
    </div>
    ${list.length ? `<ul class="cards">${list.map((e) => savedCard(e, tab)).join('')}</ul>` : `<p class="empty">${empty}</p>`}`;
}

function findSaved(id, kind) {
  return (kind === 'recent' ? getHistory() : getFavorites()).find((e) => e.id === id);
}

let returnFromSaved = 'duration';
function openSaved() {
  if (state.screen !== 'saved') returnFromSaved = state.screen;
  renderSaved();
  show('saved');
}

// ---------- events ----------

document.addEventListener('click', (e) => {
  const t = e.target.closest('button, a');
  if (!t) return;

  if (t.dataset.choice) return choose(t.dataset.choice, t.dataset.value);
  if (t.dataset.swap != null) return doSwap(Number(t.dataset.swap));
  if (t.dataset.tab) { state.savedTab = t.dataset.tab; return renderSaved(); }
  if (t.dataset.open) {
    const entry = findSaved(t.dataset.open, t.dataset.kind);
    if (!entry) return;
    state.workout = entry.workout;
    state.choices = { ...entry.workout.choices };
    renderResult();
    return show('result');
  }
  if (t.dataset.star) {
    const entry = findSaved(t.dataset.star, t.dataset.kind);
    if (entry && toggleFavorite(entry.workout) === null) toast("Couldn't save on this device");
    return renderSaved();
  }

  switch (t.dataset.action) {
    case 'back': {
      const i = STEPS.indexOf(state.screen);
      return show(STEPS[Math.max(0, i - 1)]);
    }
    case 'restart': state.choices = {}; return show('duration');
    case 'start': return startWorkout();
    case 'reshuffle': return doReshuffle();
    case 'favorite': return doFavorite();
    case 'saved': return openSaved();
    case 'close-saved':
      if (returnFromSaved === 'result' && state.workout) renderResult();
      return show(['timer', 'done'].includes(returnFromSaved) ? 'duration' : returnFromSaved);
    case 'back-to-workout': renderResult(); return show('result');
    case 'save-early': return saveEarly();
    default:
  }
});

// ---------- boot ----------

async function boot() {
  try {
    const res = await fetch('data/exercises.json');
    if (!res.ok) throw new Error(res.statusText);
    state.library = await res.json();
  } catch {
    document.querySelectorAll('.choice').forEach((b) => { b.disabled = true; });
    toast("Couldn't load the exercise list. Check your connection and reload.");
  }
}

boot();
