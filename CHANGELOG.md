# Changelog

All notable changes to this project are documented here. This project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.2.0] - 2026-12-11

### Changed
- Renamed to "JM Coach": top label on the first screen, browser tab title and home-screen name.
- Renamed the "Saved" button and screen to "History" (still holds both recent workouts and favorites).

### Added
- Generation rules: timed 60-sec EMOM variant and rep ladder format (10 and 20 min).
- `js/generator.js`: pure, seeded workout generator (`generateWorkout`, `swapMove`, `reshuffle`) covering every format for 5/10/20 min, full body/core and bodyweight/weights, with summary text, section lists and a timer timeline.
- The app: three-tap picker (duration, type, gear), workout summary in the reference style (eyebrow, condensed headline, How it runs, numbered round with Swap and See how), Start timer, Reshuffle and Favorite.
- `js/timer.js`: full-screen timer driven by the workout timeline; 3-2-1 countdown, interval beeps, distinct Tabata work/rest colors and sounds, AMRAP round counter, ladder rung button, pause/resume/end, screen wake lock.
- `js/storage.js`: device-local history (last 30 completed) and favorites; a new workout avoids the moves of the last saved one.
- `manifest.json` and icons so she can add it to her home screen.
- How-it-runs text uses plural move names ("12 goblet squats").
- `tests/generator.test.js`: 200 workouts per combination, checking timing, formats, EMOM work sizing, pattern balance, core/cardio limits, equipment ratio, "each side", determinism, avoiding her last workout, swap and reshuffle.

## [0.1.0]

### Added
- Project instructions (`CLAUDE.md`).
- `.gitignore` excluding the private `reference/` screenshots.
- `data/exercises.json`: 119-move HIIT/core library (47 bodyweight, 40 dumbbell, 32 kettlebell) covering all ten movement patterns, with rep or time ranges, unilateral flags and light/medium/heavy load hints.
