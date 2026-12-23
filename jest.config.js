/**
 * The library's own suite.
 *
 * @remarks
 * - **`react-native` preset, not `jest-expo`** — the packages import `react`,
 *   `react-native`, `react-test-renderer` and `react-native-audio-api` and
 *   nothing else. A library that any React Native app can install should not
 *   need Expo to test itself.
 * - **Two mapper rules, not one.** The controller fixtures are imported by a
 *   deep specifier (`@live-assistant/core/src/controller/__fixtures__/...`), and
 *   a single anchored rule sends those to the package index instead of the file.
 * - **`react-native-audio-api` must be transformed** — it ships untranspiled,
 *   and one player test reaches for the real module with `requireActual`.
 * - **`dist/` is ignored** so a built tree cannot be discovered twice.
 */
module.exports = {
  preset: 'react-native',
  testPathIgnorePatterns: ['/node_modules/', '/dist/', '/examples/'],
  // Coverage counts every source file, not only those a test loads. Floors per
  // package sit just under the numbers measured on 2026-12-23; they only go up.
  collectCoverageFrom: [
    'packages/*/src/**/*.{ts,tsx}',
    '!**/__tests__/**',
    '!**/__fixtures__/**',
    '!**/*.d.ts',
  ],
  coverageReporters: ['text-summary', 'json-summary'],
  coverageThreshold: {
    './packages/assistant-audio/src/': { statements: 73, branches: 58, functions: 58, lines: 78 },
    './packages/assistant-core/src/': { statements: 91, branches: 81, functions: 95, lines: 95 },
    './packages/assistant-gemini/src/': { statements: 94, branches: 91, functions: 92, lines: 96 },
    './packages/assistant-react-native/src/': { statements: 87, branches: 78, functions: 82, lines: 92 },
    './packages/assistant-react/src/': { statements: 92, branches: 88, functions: 87, lines: 92 },
    './packages/assistant-token-server/src/': { statements: 96, branches: 89, functions: 100, lines: 98 },
    './packages/assistant-widget/src/': { statements: 96, branches: 78, functions: 89, lines: 97 },
  },
  modulePathIgnorePatterns: ['<rootDir>/packages/[^/]+/dist/'],
  moduleNameMapper: {
    '^@live-assistant/([a-z-]+)/(.*)$': '<rootDir>/packages/assistant-$1/$2',
    '^@live-assistant/([a-z-]+)$': '<rootDir>/packages/assistant-$1/src/index.ts',
  },
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|react-native-audio-api)/)',
  ],
};
