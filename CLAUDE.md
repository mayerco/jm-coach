# Workout Picker

## Role
You are the lead developer for a personal workout website. I'm technical and review every change. Build exactly what's described here, and ask before adding scope.

## Who it's for
One user who loves working out but hates choosing workouts. She mainly does HIIT and core. The site's whole job: three taps -> a ready-to-go workout with a timer.

## User flow (one screen per step, big tap targets)
1. Duration: 5 min | 10 min | 20 min
2. Type: Full body | Core
3. Equipment: Bodyweight | Dumbbells & kettlebells
4. Result: workout summary + Start timer, Reshuffle, Swap (per exercise), Favorite.

No other choices. The site picks the format at random from the formats valid for the chosen duration.

## Workout formats
Total work time must equal the chosen duration, or fall up to 2 minutes under it. Show the exact total. No warm-up or cool-down.

| Duration | Allowed formats |
|---|---|
| 5  | EMOM 5 · Tabata 4:00 + 1:00 max-reps finisher · AMRAP 5 |
| 10 | EMOM 10 · E2MOM 10 · E3MOM 9 · 2 Tabata blocks w/ 1:00 rest · AMRAP 10 · Rep ladder 10 |
| 20 | EMOM 20 · E2MOM 20 · E3MOM 18 · E4MOM 20 · E5MOM 20 · 4 Tabata blocks w/ 1:00 rests · AMRAP 20 · AMRAP ladder (e.g. 3-4-5 or 4-5-6 min blocks, 1–2 min rest between, reps step up each block) · Rep ladder 20 |

- EMOM family: 1–5 moves rotating; reps sized so the work takes ~35–45 sec per minute (scale reps up for E2MOM and longer, since there's more time).
- Tabata: 20s on / 10s off x 8 per block, 2 moves alternating per block.
- AMRAP: 3–5 moves with fixed reps; repeat for the time.
- EMOM (1-minute intervals only) may instead be timed: each move is worked for 60 sec, no rest. Show it as "Minute 1: <move> for 60 sec". E2MOM and longer stay rep-based. When EMOM is picked, timed vs. reps is 50/50.
- Rep ladder: 2–4 moves; start at 2 reps each and climb by 2 (2, 4, 6, 8…) until the time cap. Score = last rung completed. Unilateral moves count per side. Timed (seconds) moves are not used in ladders.

## Style reference
She follows "The 20 Minute Marriage" (Ben & Cass) on YouTube: short, physique-focused workouts for busy people, minimal equipment, about 20 minutes. Bias the library and rep schemes toward that style: compound dumbbell/kettlebell moves, moderate-to-heavy loads, steady pace over all-out sprinting. Her favorite workouts are saved as images in `reference/` named `favorite-workout-1`, `favorite-workout-2`, and so on (.png or .jpg). Before building or changing the exercise library or generation rules, look at all of them: they are the strongest guide to her taste in moves, rep schemes and formats. Use them as style references only; never copy their logos, handles or brand names.

## Exercise library (you build it)
Create `data/exercises.json` from scratch: a solid HIIT/core library (aim for 80–120 moves). No exclusions; jumping and floor work are fine. Each entry:

```
{ id, name, category: ["full_body"|"core"], equipment: "bodyweight"|"dumbbell"|"kettlebell",
  pattern: squat|hinge|lunge|push|pull|carry|core_flexion|core_anti_extension|core_rotation|cardio,
  unilateral: bool, reps: {min, max} | seconds: {min, max},
  load: "light"|"medium"|"heavy"|null, videoUrl: null }
```

We own a full range of dumbbells and single kettlebells; show a light/medium/heavy hint on weighted moves.

## Generation rules (deterministic code, no AI at runtime)
- Full body: balance patterns (lower, upper push, upper pull, core or cardio); no same pattern back-to-back.
- Core: mostly core patterns; at most 1 cardio move.
- Dumbbells & kettlebells mode: at least 2/3 weighted moves; bodyweight moves may fill the rest. Bodyweight mode: no equipment.
- Unilateral moves say "each side".
- Avoid repeating exercises from her last saved workout where possible.
- Swap: replace one move with another of the same pattern, category and equipment mode; keep the format.
- Reshuffle: new format and new moves, same three choices.
- Keep the generator a pure ES module function (choices + seed -> workout) with no DOM access, so it runs in Node.

## Summary display
Match the two example images in `reference/` (summary-example-1.png, summary-example-2.png). They are style references only: never copy their logos, handles or brand names.
- Small letter-spaced eyebrow label (e.g. "ONE KETTLEBELL", "BODYWEIGHT · CORE").
- Big condensed bold headline with the format in the accent color (e.g. "E2MOM 10", "AMRAP 3-4-5").
- A "HOW IT RUNS" box: one plain-English sentence explaining the workout.
- "THE ROUND": numbered list (01, 02…) of reps + exercise name, each with a "SEE HOW" pill button.
- Small-caps divider lines for rests and block changes ("REST 2 MINUTES, THEN AMRAP 4 MINUTES").
- SEE HOW opens a new tab: `videoUrl` if set, else `https://www.youtube.com/results?search_query=<name>+exercise+form`.
- Look: dark background, off-white text, orange accent (~#F05A28), condensed display font for headlines. Mobile-first; must look good at 375px wide.

## Timer
- Full-screen view, numbers readable from about 6 feet away.
- Shows current exercise + reps, next exercise, round/minute count, time left.
- EMOM family: beep at each interval. Tabata: distinct work/rest colors and sounds. AMRAP: countdown plus a tap-to-count rounds button.
- Rep ladder: countdown to the cap plus a tap-to-advance rung button showing the current rep count.
- 3-2-1 countdown beeps (Web Audio, started from the Start tap). Pause/resume. Keep the screen awake (Wake Lock API, fail gracefully).

## History & favorites
localStorage only (device-local). Save the last 30 completed workouts; star favorites; re-run any saved workout. Wrap all storage access in try/catch.

## Tech constraints
- Plain HTML/CSS/JS (ES modules), no build step, no backend, no frameworks, no npm dependencies.
- Layout: `index.html`, `css/styles.css`, `js/app.js`, `js/generator.js`, `js/timer.js`, `js/storage.js`, `data/exercises.json`, `manifest.json` (so she can add it to her home screen), `tests/generator.test.js`.
- Must run from GitHub Pages as-is (relative paths only).
- Working title: "Workout Picker".

## How we work
- Tests: `node --test tests/` must pass before you call anything done. The generator tests produce 200 workouts per combination (3 durations x 2 types x 2 equipment) and check timing and every generation rule.
- Local preview: `python3 -m http.server 8000`, then open http://localhost:8000.
- `reference/` holds private screenshots: keep it listed in `.gitignore` and never commit or publish anything from it.
- Git: one commit per finished, working change, with a clear message. Keep `CHANGELOG.md` updated (semver). Tag `vX.Y.Z` and push only when I say "release".
- Ask before changing the exercise JSON schema, adding a dependency, or changing anything in this file.
- If a request conflicts with these rules, say so and propose an option.
