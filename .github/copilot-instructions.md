# JigsawMD

JigsawMD is a browser-only, framework-agnostic `<jigsaw-md>` web component for current evergreen browsers. Keep the component usable without a framework or external service, and avoid unnecessary dependencies.

## Architecture and behavior

- `src/index.ts` defines the component and public API; `src/editor.ts` implements editing, `src/markdown.ts` handles conversion and sanitization, and `src/dialogs/` contains the dialogs. See `README.md` for detailed API contracts and supported behavior.
- Preserve supported GitHub Flavored Markdown semantics, while expecting normalized rather than byte-identical Markdown. Reuse the existing conversion, sanitization, and URL validation paths for content and paste.
- The host owns persistence, submission, and image uploads. Preserve the existing properties and events, including `value`, `getMarkdown()`, `input`, `submit`, `settings`, and `selectImage`; local downloads must not submit or change the document.
- Optional specific-link and specific-image providers use bubbling, composed events and synchronous, single-use `respondWith()` calls that may receive promises. Keep standard flows usable without a provider, reject invalid responses, surface errors, and ignore stale or cancelled requests.
- Respect `disabledFeatures` across editing paths while preserving the documented operations on existing content; these preferences are not a security boundary.
- Localization is per instance, defaults and falls back to English, and supports Dutch and host dictionaries. Localize interface text and accessibility labels as plain text, preserve document/provider content, and keep runtime locale changes from disrupting editing or open dialogs.
- Maintain keyboard access, focus management, screen-reader support, and light/dark and RTL behavior. The editing surface inherits host typography; the interface uses the bundled Ubuntu font.

## Validation

Use the existing npm scripts: `npm run typecheck`, `npm run build`, and `npm test`. Playwright tests run in Chromium, Firefox, and WebKit; use a focused test file or `npm test -- --project=chromium` when appropriate. Update related tests and documentation when behavior or public contracts change.
