# Changelog

All seven `@live-assistant/*` packages share one version. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/) (0.x: a minor may break).

## [Unreleased]

### Fixed
- `GeminiLiveSession` (gemini): a frame delivered as a slice of a larger buffer is decoded from its own
  bytes, not from the whole buffer behind it.

## [0.5.1] - 2026-12-23

### Added
- `PageToolError` / `PageToolErrorType` (core): the failure words the page tool and the phone screen
  runner answer with, exported so an app can match on them.

### Changed
- Releases are staged on npm from CI (trusted publishing) and approved by a maintainer.
- Stricter compiler settings for the packages' own source (no effect on the published types).

## [0.5.0] - 2026-12-23

### Added
- Every screen readable on a phone: `ReadableText`, `ReadableTextInput`, `ReadablePressable`,
  `ReadableScrollView` (react-native) and the `ScreenRegistry` (core) behind them; the page tool
  works on phones through it.
- `AssistantScreenScope` and `useScreenElement` (react).

## [0.4.1] - 2026-11-14

### Changed
- token-server: the user's turn ends after a 500 ms pause, not the server's ~800 ms.

## [0.4.0] - 2026-11-14

### Added
- audio: Android cancels the assistant's own voice, so the user can interrupt it.

## [0.3.5] - 2026-10-18

### Fixed
- audio: phones get the native microphone and player, not the web ones.

## [0.3.4] - 2026-09-18

### Fixed
- token-server keeps the failure's cause and exports the tool rendering.
- An inline `onReady` no longer hangs up a live session.
- The page tool reads the page's own reasons and says what a missing endpoint is.

## [0.3.0] - 2026-09-13

### Added
- `<LiveAssistant>`: one component is the whole integration, and it can act on the web page.

[Unreleased]: https://github.com/Recipely-Team/live-assistant/compare/v0.5.1...HEAD
[0.5.1]: https://github.com/Recipely-Team/live-assistant/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/Recipely-Team/live-assistant/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/Recipely-Team/live-assistant/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/Recipely-Team/live-assistant/compare/v0.3.5...v0.4.0
[0.3.5]: https://github.com/Recipely-Team/live-assistant/compare/v0.3.4...v0.3.5
[0.3.4]: https://github.com/Recipely-Team/live-assistant/compare/v0.3.0...v0.3.4
[0.3.0]: https://github.com/Recipely-Team/live-assistant/compare/v0.2.0...v0.3.0
