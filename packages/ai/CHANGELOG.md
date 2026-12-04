# Changelog

## [Unreleased]

### Added

- Added Gemini 4 Neon support with level-based reasoning, native streaming and tool calls, and a unified context budget.

- Muse (Meta Model API) provider serving `muse-spark-1.1`, `muse-spark-1.2`, `muse-spark-1.3`, and contributor-tier variants over the OpenAI Responses API, with API-key auth (`MODEL_API_KEY` or `META_API_KEY`).

### Changed

- Replaced the Anthropic SDK with native fetch for Messages requests, retaining compatible provider support and removing the SDK dependency.

### Fixed

- Cloudflare AI Gateway model generation retains Workers AI models when absent from the Gateway listing and resolves Anthropic aliases to native model IDs.

## [0.0.1] - 2026-08-07

### Added

- Initial `@dotkaio/dot-ai` release.
