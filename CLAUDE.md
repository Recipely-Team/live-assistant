# CLAUDE.md

`@live-assistant/*`: a real-time voice assistant library for React Native / Expo / web — seven
npm packages in one workspace, all on one version. Generic: no app's code or names belong here.

## Commands

- `npm run check` — everything CI runs: workspace links, lint, typecheck, build, tests with
  coverage floors, native resolution, tarballs, doc links. Run it before every PR.
- `npm run check:fast` — lint + typecheck (the pre-commit hook).
- `npx jest <path>` — one area while working. `npm run check:example` — the Expo example builds.

## Layout and direction

`core` ← `gemini`, `audio`, `react`, `token-server` ← `widget` ← `react-native` (the umbrella).
`core` imports no other package and no React. `assert-workspace-links.mjs` checks the graph.

## Rules

- One exported declaration per file (`eslint-rules/one-declaration-per-file`); no bare numbers
  (`no-magic-numbers`); vocabularies are `as const` objects (`PageAction`, `PageToolError`).
- Strict TypeScript (`packages/tsconfig.base.json`). `exactOptionalPropertyTypes` stays off on
  purpose: it would change the published types for every consumer.
- Coverage floors per package in `jest.config.js` only go up.
- A behaviour change ships a test; a bug fix the test that fails without it, plus a
  `docs/regressions.md` row. Every user-visible change gets a CHANGELOG line under `[Unreleased]`.
- Public API changes go through the package's `src/index.ts` and its README.

## Releasing

`npm version <x.y.z> --workspaces --include-workspace-root --git-tag-version=false`, move
`[Unreleased]` in CHANGELOG.md, `npm run check`, commit, tag `v<x.y.z>`, push with tags.
`release.yml` stages all seven on npm; the owner approves each on npmjs.com in dependency order
(core, gemini, audio, react, token-server, widget, react-native). Details: CONTRIBUTING.md.
