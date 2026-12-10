# JigsawMD

JigsawMD is a browser-only, framework-agnostic `<jigsaw-md>` web component for editing GitHub Flavored Markdown (GFM). It provides a rich-text editor with formatting, Markdown shortcuts, undo/redo, and optional host-provided link and image pickers.

## Setup

Once published, install the package with `npm install @soesah/jigsaw-md`, or install a built local checkout with `npm install /path/to/JigsawMD`. Then import it with an ES module bundler:

```html
<jigsaw-md></jigsaw-md>
<script type="module">
  import '@soesah/jigsaw-md'

  const editor = document.querySelector('jigsaw-md')
  editor.value = '# Notes\n\nStart writing here.'

  editor.addEventListener('input', () => {
    console.log(editor.value) // Live Markdown; persist it in your application.
  })

  editor.addEventListener('submit', (event) => {
    console.log(event.detail.markdown) // Save or publish in your application.
  })

  // Both functions are provided by the host application.
  editor.selectImage = async () => {
    const file = await chooseImage()
    return file ? await uploadImage(file) : null
  }
</script>
```

Alternatively, [build this repository](#development) and import `dist/jigsaw-md.js` as a browser module. Importing the module registers the custom element. The package also exports `JigsawMdElement` and TypeScript types.

## API

| API | Description |
| --- | --- |
| `value: string` | Read the current Markdown or replace the document. Setting it does not emit `input` and resets undo history when the document changes. |
| `getMarkdown(): string` | Return the current Markdown. |
| `theme: 'system' \| 'light' \| 'dark'` | Appearance preference, default `system`. System follows the browser's color scheme and updates when it changes. |
| `editorSpellcheck: boolean` | Enable or disable spellchecking on the editing surface; default `true`. This is separate from the native `HTMLElement.spellcheck` property. |
| `settings: EditorSettings` | Read the effective preferences and disabled feature identifiers; assign a partial settings object to update only the specified properties. |
| `locale: string` / `locale` attribute | UI locale as a BCP 47 language tag; defaults to `en`. The bundled languages are English (`en`) and Dutch (`nl`). |
| `translations: TranslationCatalog` | Replace this instance's locale dictionaries with host-provided translations and optional text directions. |
| `settings-change` | Bubbling, composed `CustomEvent<SettingsChangeDetail>` with `{ theme, spellcheck, disabledFeatures, locale }`, emitted when a user changes a preference in Settings. |
| `selectImage: (() => string \| null \| Promise<string \| null>) \| null` | Host callback for the standard image selection/upload flow. Returns a URL, or `null` to cancel. Specific image search is available independently through events. |
| `input` | Bubbling, composed event emitted for user edits, undo, and redo. Read `value` or `getMarkdown()` for the latest Markdown. |
| `submit` | Bubbling, composed `CustomEvent` with `{ markdown }` in `detail`, emitted by the Save button or Ctrl+Enter (Cmd+Enter on macOS). |
| `image-error` | Bubbling, composed `CustomEvent` with `{ error }` in `detail`, emitted when image availability, search, selection, upload, or insertion fails. The error is also shown in the component. |
| `export-error` | Bubbling, composed `CustomEvent<ExportErrorDetail>` with `{ format: 'html' \| 'markdown', error }` in `detail` when preparing or initiating a download fails. The error is also shown in the component. |
| `link-dialog-open` | Bubbling, composed `CustomEvent<LinkDialogOpenDetail>` emitted each time the link dialog opens. Call `detail.respondWith(boolean \| PromiseLike<boolean>)` to indicate whether specific links are available. |
| `link-search` | Bubbling, composed `CustomEvent<LinkSearchDetail>` with `{ query, respondWith }` in `detail`. Respond with `CustomLink[] \| PromiseLike<CustomLink[]>`, where each link is `{ text: string, url: string }`. |
| `image-dialog-open` | Bubbling, composed `CustomEvent<ImageDialogOpenDetail>` emitted each time the image dialog opens. Call `detail.respondWith(boolean \| PromiseLike<boolean>)` to indicate whether specific images are available. |
| `image-search` | Bubbling, composed `CustomEvent<ImageSearchDetail>` with `{ query, respondWith }` in `detail`. Respond with `CustomImage[] \| PromiseLike<CustomImage[]>`, where each image is `{ alt: string, url: string }`. |

The host owns storage and submission; apart from user-initiated local downloads, JigsawMD does not save documents or upload images. Multiple instances are independent. If the host replaces the document while an image callback is pending, the result is rejected rather than inserted into the wrong document.

### Menu and document information

The logo menu provides Settings, Markdown help, Document info, HTML and Markdown downloads, and About. Use Arrow keys, Home/End, Enter, and Escape to operate the menu; dialogs close with their close button or Escape.

The toolbar's **Find and replace** searches literal, case-sensitive text in either editor. Find next cycles through non-overlapping matches; Replace all replaces them as plain text. Visual searches can span inline formatting, but not blocks, line breaks, or images. Visual replacements are one undoable edit; undo for source replacements depends on the browser.

The Table menu's **Insert table** item opens a grid flyout beside it when hovered (or on a first touch tap), starting at 3 by 3 each time. Clicking or activating the item itself (including Enter or Space) inserts the default 3 by 3 table. In the grid, hover, click, or drag (including by touch) to choose 2–12 rows (including the header) and 1–12 columns; the grid starts at 6 by 6, grows as the pointer (hover, drag, or touch) or keyboard reaches its edge, and shrinks again (never below 6 by 6) as it moves back, and a label shows the size. Release or click to insert. With the keyboard, press Right Arrow (Left in right-to-left) on the item, then use the arrow keys, Home/End, and Enter or Space to insert; Escape returns to the item. The flyout stays within small editors, and Insert table is unavailable inside tables or when `table` is disabled. In a table, insert rows or columns before or after the current cell, delete them, or set the current column's alignment from the **Align** submenu (opens beside the item on hover, click, or Right Arrow, closes with Escape or Left Arrow; it is enabled only inside a table). A row cannot be inserted before the header.

Downloads are local and do not submit or change the document. `document.md` contains the current `getMarkdown()` result; `document.html` is a standalone UTF-8 document generated from normalized Markdown using the sanitizer, without editor UI or styles. Images remain URL references, not embedded files: relative URLs may not work locally, and opening the HTML may request remote images. Browser settings may prevent or change downloads; failures after initiation cannot be detected by the editor.

Document info snapshots the current editing surface each time it opens. Its word count includes text, image alt text, table and list text, and visible code, but excludes Markdown markup, task markers, image URLs and titles, and link destinations unless displayed. Adjacent inline formatting stays in the same word. Multilingual segmentation counts segments containing letters or numbers and varies by browser; when unavailable, a Unicode letter/number-run fallback is labeled approximate, especially for languages without spaces. An empty document has zero words. The dialog does not fetch external content or change the document or history.

The H1–H6 outline lists headings in document order and advises on multiple H1s, a first heading other than H1, and jumps to a deeper heading that skip a level. Moving to a higher-level heading is not a jump; no headings or no H1 alone produces no warning. These are suggestions, not Markdown validity rules: multiple H1s can be appropriate.

### Settings

Settings apply immediately. Preferences are per instance, with no built-in persistence; an application can save and restore them:

```ts
const editor = document.querySelector('jigsaw-md')!
editor.theme = 'dark'
editor.editorSpellcheck = false
editor.settings = { disabledFeatures: ['image', 'table'] }
editor.addEventListener('settings-change', (event) => {
  console.log(event.detail.theme, event.detail.spellcheck, event.detail.disabledFeatures, event.detail.locale)
})
```

The package exports `Theme`, `EditorFeature`, `EditorSettings`, and `SettingsChangeDetail`. Defaults are `{ theme: 'system', spellcheck: true, disabledFeatures: [], locale: 'en' }`. Each assignment merges with the current settings; `disabledFeatures` replaces the entire list, removes duplicates, and `[]` re-enables all features. The getter and event detail contain independent arrays. `theme`, `editorSpellcheck`, and `locale` remain synchronized with `settings`. Pre-registration assignments are supported; when both are supplied before registration, the individual properties take precedence.

Supported `disabledFeatures` identifiers are `bold`, `italic`, `underline`, `strike`, `inline-code`, `heading`, `bullet-list`, `ordered-list`, `blockquote`, `code-block`, `link`, `image`, and `table`. Disabled features cannot be newly inserted using toolbar controls, supported keyboard or Markdown typing shortcuts, or rich-text paste. Paste retains usable text, including image alt text, rather than inserting disabled structures. Existing formatting can be removed; existing links can be edited or removed, and an existing image's alt text can be edited without replacing its URL. Disabling links or images closes an open picker and invalidates pending requests. Disabled controls remain visible but unavailable except for these existing-content operations.

When the caret is in a code block, a **Code language** field appears above the editor with common-language suggestions. It reads and sets the fenced-code info string (for example ` ```js `), stored as a `language-*` class and round-tripped through Markdown, source view, and HTML export. Only letters, numbers, `_`, `+`, and `-` are accepted; an empty value removes the language. The field is disabled when `code-block` is in `disabledFeatures`.

These settings do not sanitize host-provided `value` or remove existing content. Editing within an existing formatted element retains its formatting, and undo/redo may restore earlier content containing disabled features. This is an editing preference, not a security boundary. Configuration changes do not reset history, alter the document, or emit `input`.

Programmatic property assignments, including restoring settings, do not emit `settings-change`; only changes made in the Settings dialog do. System color-scheme changes update the appearance without changing the `theme` preference or emitting the event. Invalid settings or unknown identifiers throw `TypeError` without applying any part of the assignment.

### Localization

The interface defaults to English; set the property or use `<jigsaw-md locale="nl"></jigsaw-md>` for Dutch, or another BCP 47 language tag for a host-provided language. Locale tags are canonicalized, so for example `NL-be` becomes `nl-BE`. The property, `settings.locale`, and attribute stay synchronized; assigning either property or changing Language reflects the canonical attribute. Removing the attribute restores English and leaves the attribute absent. Attribute changes are programmatic and do not emit `settings-change`. For pre-registration values, an assigned `locale` property takes precedence over `settings.locale`, which takes precedence over markup.

An invalid or empty `locale` attribute is restored to its previous value (or removed if none existed), leaving the effective locale unchanged. The custom-element reaction reports a `TypeError` through the browser's global error reporting; `setAttribute()` itself does not synchronously throw that reaction error. Invalid property or `settings.locale` assignments throw `TypeError` synchronously without changing the attribute or settings. Assigning `translations` **replaces** the instance's entire host catalog; use `{}` to clear it.

Settings offers English, Dutch, host catalog locales, and the current locale. Options use native names when available and tags to distinguish variants; unsupported names fall back to tags. A current locale that is neither bundled nor in the catalog disappears from the list after switching away. Changing Language applies immediately without closing Settings, updates both `locale` and `settings.locale`, and emits one `settings-change` event. Programmatic assignments do not emit that event.

Each dictionary may contain `messages` and an optional `direction` (`ltr` or `rtl`):

```ts
import { englishTranslations, helpShortcutTokens } from '@soesah/jigsaw-md'

editor.translations = {
  nl: {
    messages: {
      save: 'Bewaren',
      helpBold: 'Gebruik {0} of typ {1}.',
    },
  },
  ar: { direction: 'rtl', messages: { bold: 'عريض' } },
}
editor.locale = 'nl-BE'

console.log(englishTranslations.helpBold, helpShortcutTokens.helpBold)
```

For each message, lookup uses host overrides for the exact locale and then its primary language, the bundled exact locale and primary language, the host's `en` overrides, and finally bundled English. The exported, frozen `englishTranslations` and `dutchTranslations` list all message keys and default templates; `TranslationKey`, `TranslationDictionary`, and `TranslationCatalog` provide TypeScript types. `helpShortcutTokens` lists the fixed shortcut text for numbered help placeholders. Translations are plain text, never HTML. Templates must retain the same placeholder names as the English template; placeholders may be reordered. Unknown keys, blank or non-string translations, incorrect placeholders, invalid locale tags, and invalid directions throw `TypeError` without applying the assignment. Catalog inputs and getters are copied, so later mutations do not change the editor.

Locale and dictionary changes update the UI, accessible labels, and current editor-generated messages immediately without changing the document, history, selection, open dialogs, or input values. Provider-supplied result text and errors are displayed as supplied, not translated. Built-in `image-error` and `export-error` event errors retain their original English messages; the visible alerts are localized. The UI direction is inferred from the locale's script unless the exact or primary-language host dictionary specifies `direction`. UI text outside the editing surface carries its source language for screen readers. The editable content and its accessible label inherit the host element's language and direction; set `lang` and `dir` on `<jigsaw-md>` if needed. Localization is per instance, works with assignments before custom-element registration, and does not use a network service or persist preferences.

### Specific/custom links

The standard manual link dialog works without a provider. Respond with `true` to `link-dialog-open` to show Standard and Specific tabs; no response or `false` leaves only the standard flow. Availability may resolve asynchronously without blocking manual entry.

```ts
import '@soesah/jigsaw-md'
import type { CustomLink } from '@soesah/jigsaw-md'

const editor = document.querySelector('jigsaw-md')!

editor.addEventListener('link-dialog-open', (event) => {
  event.detail.respondWith(true) // Or a promise resolving to a boolean.
})

editor.addEventListener('link-search', (event) => {
  event.detail.respondWith(findLinks(event.detail.query))
})

async function findLinks(query: string): Promise<CustomLink[]> {
  const response = await fetch(`/api/links?q=${encodeURIComponent(query)}`)
  if (!response.ok) throw new Error('Unable to search links.')
  return response.json()
}
```

Call `respondWith()` synchronously in the listener, passing a value or a promise for the asynchronous work (do not await before calling it). Only one listener may respond to each request, once; late or duplicate calls throw `InvalidStateError`. The package exports `CustomLink`, `LinkDialogOpenDetail`, and `LinkSearchDetail`, and provides typed `addEventListener` overloads.

Opening the Specific tab searches with the current query, initially `""`; each search-field edit sends another request. Enter retries the current search. Results from superseded searches or closed dialogs are ignored. Loading and empty states are announced; rejected promises, invalid responses, and missing search providers show an error instead of an empty result. Availability errors leave manual entry usable.

Choosing a result fills the URL and text, but text selected in the editor when the dialog opened takes precedence over the result's text. Both fields remain editable before Insert link or Edit link, including when updating an existing link. Provider URLs use the same safety validation as manual URLs. Replacing the document or disconnecting the component closes the link dialog and invalidates pending requests.

### Specific/custom images

The image picker follows the same event/`respondWith()` contract as links. Respond with `true` to `image-dialog-open` to show Standard and Specific tabs. No response or `false` leaves the standard image dialog. The toolbar's Insert image button can open the dialog even without `selectImage`, allowing event-only providers; without either provider, choosing and applying a new image remain disabled. Existing images can still have their alt text edited.

```ts
import '@soesah/jigsaw-md'
import type { CustomImage } from '@soesah/jigsaw-md'

const editor = document.querySelector('jigsaw-md')!

editor.addEventListener('image-dialog-open', (event) => {
  event.detail.respondWith(true) // Or a promise resolving to a boolean.
})

editor.addEventListener('image-search', (event) => {
  event.detail.respondWith(findImages(event.detail.query))
})

async function findImages(query: string): Promise<CustomImage[]> {
  const response = await fetch(`/api/images?q=${encodeURIComponent(query)}`)
  if (!response.ok) throw new Error('Unable to search images.')
  return response.json()
}
```

The package exports `CustomImage`, `ImageDialogOpenDetail`, and `ImageSearchDetail` with typed listeners. Call `respondWith()` synchronously and pass the asynchronous promise, once per event. Late or duplicate responses throw `InvalidStateError`. The Specific tab searches the current query, initially `""`, and every field edit requests new results; Enter retries. Loading and empty states are announced. Rejections, malformed responses, and missing search providers are shown as errors and emit `image-error`.

Selecting a result populates its URL and alt text. The URL remains read-only, as in the upload flow; the alt text is editable and may be empty for decorative images. Insert image (Update image when editing an existing image) inserts at the saved selection or replaces the selected image. Only HTTP(S) and relative image URLs are accepted. Standard continues to use `selectImage` for choosing or uploading a file, without replacing the entered alt text. Uploads disable source switching until they finish or are cancelled.

The image dialog shows a preview of the URL (with loading and error states; only HTTP(S) and relative URLs are loaded) and offers optional width and height (whole pixels, 1–10000, with an optional aspect-ratio lock) and alignment (left, center, right). When any of these is set, the image is stored in Markdown as an inline `<img src alt [title] width height align>` tag; otherwise plain `![alt](url)` is kept. Only these attributes are accepted — any other attribute (such as `style`) or an invalid value makes the tag unsupported raw HTML that is discarded, and the lossy source-view warning applies. Rich view, source view, HTML export, and document info all honour the sizes and alignment. Dialogs have a 420px minimum width, capped to the viewport.

Superseded searches, closed dialogs, and disconnections invalidate pending lookups. Results for a replaced document cannot be applied; pending responses report the document change, just like pending uploads. Availability errors do not block the standard upload or existing-image editing flow.

## Editing and Markdown

The logo menu's **Markdown source** toggle switches between the rich-text editor and an editable Markdown textarea. While source mode is active, `value`, `getMarkdown()`, Save, and Markdown downloads use the raw, unsanitized source, and edits emit `input`. HTML downloads use the existing sanitizer. The textarea uses native undo/redo; returning to rich text applies source edits as one undoable change, sanitizes content, and normalizes supported Markdown. Formatting controls are unavailable in source mode. To respect editing restrictions, source mode is unavailable while any `disabledFeatures` are set; setting one while source mode is active returns to rich text.

Before switching to rich text, the editor compares parsed document structure and warns if content or formatting cannot survive the conversion. Cancel to keep editing the original source. Markdown syntax changes alone, such as list marker normalization, do not require confirmation. If applying disabled features would force a lossy switch, the settings assignment throws instead; switch explicitly first.

The toolbar groups inline formatting, links, and headings; lists, tables, and images; blockquotes and code blocks; and history. The Heading menu applies or toggles levels 1–4 and indicates the current level. The Table menu inserts tables and adds or removes rows, columns, or the whole table; row and column actions require a selection inside a table. Select an existing image to edit its alt text or choose a replacement.

Use Arrow keys, Home/End, Enter, and Escape in menus; picker tabs also support Tab. Tab and Shift+Tab move between table cells. Ctrl/Cmd+B and Ctrl/Cmd+I toggle bold and italic; Ctrl/Cmd+Z undoes and Ctrl/Cmd+Shift+Z or Ctrl+Y redoes.

At the start of a paragraph, type one of these markers followed by a space:

| Trigger | Result |
| --- | --- |
| `#`, `##`, `###`, `####`, `#####`, or `######` + Space | Heading level 1–6, respectively |
| `-`, `+`, or `*` + Space | Bulleted list |
| One or more digits followed by `.` + Space, e.g. `1.` | Numbered list |
| `>` + Space | Blockquote |
| `` ``` `` or `~~~` + Space | Fenced code block |

Underline (toolbar or Ctrl/Cmd+U) has no Markdown syntax, so it is stored as inline HTML `<u>text</u>`; it renders in rich view and HTML export and is supported by the round-trip check.

While typing within a block, `**bold**`, `*italic*`, `~~strikethrough~~`, and `` `code` `` become formatted as soon as the closing marker is typed.

The component parses and emits GFM, including task lists, table alignment, autolinks, and fenced code-block languages. Supported rich formatting is retained when pasting; unsupported markup is simplified and executable content is discarded. Link URLs accept HTTP(S), `mailto:`, `tel:`, and relative URLs; images accept HTTP(S) and relative URLs. Image alt text can be left empty for decorative images.

Markdown is normalized rather than preserved byte-for-byte: marker style, whitespace, references, and layout may change. Embedded HTML and features that cannot be represented by the editor's supported elements are not preserved. Avoid complex table content such as merged cells or multiple blocks in one cell. The editor targets current evergreen browsers.

### Typography

Document text inherits typography from the surrounding page or `<jigsaw-md>`; code remains monospace. Use `jigsaw-md::part(editor)` to override the editing surface. The interface uses bundled Ubuntu Regular with system-font fallback. Its Ubuntu Font Licence 1.0 and notice are included as `src/fonts/LICENCE.txt` and `src/fonts/NOTICE.txt` in the package. Restrictive Content Security Policies must allow `data:` in `font-src` for the embedded font.

## Development

```sh
npm install
npm run dev                 # Local demo
npm run typecheck
npm run build               # ES module and declarations in dist/
npx playwright install      # Install browser engines once
npm test                    # Chromium, Firefox, and WebKit
```

To run one browser, use `npm test -- --project=chromium`.

The editing engine is in `src/editor.ts`; the link and image dialogs are in `src/dialogs/`.

## CI and releases

The `CI and release` workflow runs on pushes to `main` and `develop` and pull requests targeting either branch. It uses Node 24, `npm ci`, typechecking, the production build, release-script tests, and the full Playwright suite in Chromium, Firefox, and WebKit. It also checks the actual npm tarball for the bundle, declarations, and Ubuntu font license and notice. A successful check is required before publication for that exact commit; pull requests and `develop` never publish.

On a successful push to `main`, the workflow checks the GitHub tag/release and both registries for the `package.json` version. If any already exists, it skips all release and publishing actions and reports the skip. Otherwise it creates a GitHub Release and matching `v<version>` tag at the checked commit, then publishes the same tarball to npmjs.com and GitHub Packages. Stable versions use the `latest` distribution tag; SemVer prereleases use `next` and a GitHub prerelease. Versions must be valid SemVer without build metadata. Publication runs are serialized; GitHub's queue holds at most 100 pending runs and does not guarantee dispatch order. Tag protection and repository access rules should restrict who can change release tags. There is no separate release-event trigger, avoiding recursive publication.

Before enabling releases:

- Configure these prerequisites before pushing the workflow to `main`: an unpublished version is eligible for an immediate release after the checks pass.
- Confirm control of the `@soesah` namespace on **both** registries, package-name availability, and permissions for the repository's Actions token. Neither registry nor namespace ownership is provisioned by this repository.
- On npmjs.com, configure a [trusted publisher](https://docs.npmjs.com/trusted-publishers/) for `Soesah/JigsawMD`, workflow filename `ci-release.yml`, and allow direct `npm publish`. The workflow uses a GitHub-hosted runner, Node 24, npm 11.5.1 or later, and OIDC (`id-token: write`), with no npm token. npm provenance requires a public repository and package. If npm requires the package to exist before trusted-publisher configuration, bootstrap it using npm's supported process and configure trust before relying on this workflow. A new trust configuration must complete its first publication within npm's stated validity period.
- For GitHub Packages, allow this repository's `GITHUB_TOKEN` to write the package, including any organization/package access settings. The workflow supplies scoped registry configuration only in its publishing job. New GitHub packages are private by default; configure visibility and access as needed.
- The project is licensed under MIT; see `LICENSE`. The included Ubuntu font has its own license and notice.

The two registries and GitHub Release are independent and cannot be updated atomically. The workflow stops after a publication failure; for example, an npm failure prevents the subsequent GitHub Packages attempt. Registry authentication, network errors, tag conflicts, package permissions, and already-used immutable versions can cause partial publication. A GitHub Packages 404 can also mean the token cannot see an existing package; check package access if publication fails. Ordinary same-version pushes intentionally do not repair partial releases.

To recover, inspect the release and both registry versions first, resolve permissions or other failures, and run **CI and release** via Actions on `main` with the full original release commit SHA as the `commit` input. It must be an ancestor of current `main`. The workflow reruns all checks for that commit, verifies any existing tag points to it and any existing package's SHA-512 integrity matches the newly built tarball, then creates the missing release or publishes only missing registry versions. A mismatch or missing integrity fails rather than overwriting immutable packages; investigate and use a new version if necessary. Recovery requires the original commit to contain the release workflow's scripts. A complete existing release can be safely checked through the same recovery path. Do not retry by changing a tag or deleting/reusing a published version.

To install from GitHub Packages instead of npmjs.com, configure `@soesah:registry=https://npm.pkg.github.com` in the consuming project's npm configuration and authenticate to GitHub Packages. Even public GitHub npm packages require authentication; outside Actions, use a classic personal access token with appropriate `read:packages` access. Never commit tokens. Both registries use the same import name, `@soesah/jigsaw-md`; the previous unscoped import must be updated.
