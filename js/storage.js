// Device-local history and favorites. Every storage call is wrapped so private
// browsing, full storage or disabled storage never breaks the app.

const HISTORY_KEY = 'wp.history.v1';
const FAVORITES_KEY = 'wp.favorites.v1';
const HISTORY_LIMIT = 30;

function read(key) {
  try {
    const raw = localStorage.getItem(key);
    const value = raw ? JSON.parse(raw) : [];
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

// Same workout (format + moves + doses) -> same key, so starring works across history and favorites.
export function workoutKey(w) {
  const f = w.format;
  return [
    w.choices.duration,
    w.choices.type,
    w.choices.equipment,
    f.id,
    f.timed ? 'timed' : '',
    Array.isArray(f.blocks) ? f.blocks.join('-') : '',
    ...w.moves.map((m) => `${m.id}:${m.prescription.amount}`),
  ].join('|');
}

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

// ---- history: last 30 completed workouts, newest first ----

export function getHistory() {
  return read(HISTORY_KEY);
}

export function addToHistory(workout, result = {}) {
  const entry = { id: newId(), completedAt: new Date().toISOString(), workout, result };
  const list = [entry, ...read(HISTORY_KEY)].slice(0, HISTORY_LIMIT);
  return write(HISTORY_KEY, list) ? entry : null;
}

export function lastSavedWorkout() {
  return read(HISTORY_KEY)[0]?.workout ?? null;
}

// ---- favorites ----

export function getFavorites() {
  return read(FAVORITES_KEY);
}

export function isFavorite(workout) {
  const key = workoutKey(workout);
  return read(FAVORITES_KEY).some((f) => f.key === key);
}

// Returns the new favorite state, or null if storage failed.
export function toggleFavorite(workout) {
  const key = workoutKey(workout);
  const list = read(FAVORITES_KEY);
  const exists = list.some((f) => f.key === key);
  const next = exists
    ? list.filter((f) => f.key !== key)
    : [{ id: newId(), key, savedAt: new Date().toISOString(), workout }, ...list];
  return write(FAVORITES_KEY, next) ? !exists : null;
}
