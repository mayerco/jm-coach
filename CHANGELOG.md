# Changelog

All notable changes to this project are documented here. This project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- Generation rules: timed 60-sec EMOM variant and rep ladder format (10 and 20 min).
- `js/generator.js`: pure, seeded workout generator (`generateWorkout`, `swapMove`, `reshuffle`) covering every format for 5/10/20 min, full body/core and bodyweight/weights, with summary text, section lists and a timer timeline.
- `tests/generator.test.js`: 200 workouts per combination, checking timing, formats, EMOM work sizing, pattern balance, core/cardio limits, equipment ratio, "each side", determinism, avoiding her last workout, swap and reshuffle.

## [0.1.0]

### Added
- Project instructions (`CLAUDE.md`).
- `.gitignore` excluding the private `reference/` screenshots.
- `data/exercises.json`: 119-move HIIT/core library (47 bodyweight, 40 dumbbell, 32 kettlebell) covering all ten movement patterns, with rep or time ranges, unilateral flags and light/medium/heavy load hints.
