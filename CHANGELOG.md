# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.3.1] - 2026-12-17

### Added

- Local patch, minor, and major release preparation commands with changelog rotation and guarded version commits.

## [1.3.0] - 2026-12-16

### Added

- The toolbar can expand the editor to the browser viewport and restore it with Exit fullscreen or Escape.
- Ctrl/Cmd+K opens the link dialog from the rich-text editor.
- Set `showWordCount` to display an optional live word count.
- Toggle the live word count in Settings or through `settings.showWordCount`.
- Hosts can provide `uploadImage` to upload an image dropped onto the image preview.
- Hosts can display an optional `saveStatus` indicator without delegating persistence to the editor.

### Changed

- Image selection failures include a localized retry instruction while retaining entered details.

## [1.2.0] - 2026-12-11

### Added

- Exported `markdownToHtml` to convert Markdown to a sanitized HTML fragment in the browser.

### Changed

- Code-block language options now appear in the Code block dropdown instead of expanding the editor toolbar; choose a language before insertion or change an existing block's language.
- Underline insertion is now opt-in via `settings.enableUnderline`; the toolbar button is hidden by default and existing underlined content is preserved.
- The image dialog indicates when dimensions or alignment require an HTML image tag; `settings.allowImgTag` suppresses the notice.

### Fixed

- Link text now uses the full selection when it extends beyond an existing link.
- TypeScript can resolve the package's declarations with legacy `moduleResolution: "node"`.

## [1.1.0] - 2026-12-10

### Added

- Editable Markdown source view, with a warning before switching when the change would lose content.
- Find and replace in the toolbar for literal, case-sensitive text in both the visual and source editors.
- Table size grid (up to 12×12, growing and shrinking with the pointer) and an Align submenu in the Table menu, plus improved table editing.
- Image preview in the image dialog, with optional width, height, and alignment stored as inline HTML only when set.
- Code block language control for the code block containing the caret.
- Underline toolbar button and Ctrl/Cmd+U, stored as inline `<u>` HTML, with an `underline` entry in `disabledFeatures`.
- The package version is shown beside the logo in the About dialog.

### Changed

- Dialog buttons now read "Insert image"/"Update image" and "Insert link"/"Edit link".
- Dialogs have a minimum width of 420px, limited to the available viewport.
- Selected and active states and links use green accents in light and dark themes.
- Checkboxes use a green SVG check and selects use a custom chevron.
- The toolbar groups links with inline formatting, and code blocks with blockquotes; the About dialog no longer has a header.
- Toolbar menus scroll within small editors, and inputs and dialog actions are restyled.

### Fixed

- Inline code can be removed when a whole code-formatted paragraph is selected.

## [1.0.1] - 2026-12-10

### Changed

- Prepared the MIT-licensed package release and updated the release workflow's artifact action.

## [1.0.0] - 2026-12-09

### Added

- Initial release of the `<jigsaw-md>` web component: a browser-only, framework-agnostic GitHub Flavored Markdown editor.
- Toolbar and keyboard shortcuts for bold, italic, strikethrough, inline code, headings 1–4, lists, blockquotes, code blocks, links, images, and tables, with Markdown typing shortcuts and undo/redo.
- Event-based custom link and image lookup with Standard and Specific tabs, answered asynchronously through `respondWith()`.
- Settings dialog with theme, spellcheck, language, and `disabledFeatures`, plus per-instance English and Dutch localization.
- Document information, Markdown help, and About dialogs, and HTML and Markdown downloads.
- Light and dark themes, host typography inheritance, a bundled Ubuntu interface font, and Front Crafter branding.
- CI and a dual-registry release workflow.

[Unreleased]: https://github.com/Soesah/JigsawMD/compare/v1.3.1...HEAD
[1.3.1]: https://github.com/Soesah/JigsawMD/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/Soesah/JigsawMD/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/Soesah/JigsawMD/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/Soesah/JigsawMD/compare/v1.0.1...v1.1.0
[1.0.1]: https://github.com/Soesah/JigsawMD/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/Soesah/JigsawMD/releases/tag/v1.0.0
