# JigsawMD

JigsawMD is a browser-only, framework-agnostic `<jigsaw-md>` web component for editing GitHub Flavored Markdown (GFM). It has one rich-text editing surface, a formatting toolbar, Markdown typing shortcuts, and undo/redo. The editing engine is implemented with browser APIs; Markdown libraries handle parsing and serialization.

## Setup

From this repository, install dependencies and build the package:

```sh
npm install
npm run build
```

For a local checkout, install it in an application with `npm install /path/to/JigsawMD`. Then import it with an ES module bundler:

```html
<jigsaw-md></jigsaw-md>
<script type="module">
  import 'jigsaw-md'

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

Alternatively, build this repository and import `dist/jigsaw-md.js` as a browser module. Importing the module registers the custom element. The package also exports `JigsawMdElement` and TypeScript types.

## API

| API | Description |
| --- | --- |
| `value: string` | Read the current Markdown or replace the document. Setting it does not emit `input` and resets undo history when the document changes. |
| `getMarkdown(): string` | Return the current Markdown. |
| `selectImage: (() => string \| null \| Promise<string \| null>) \| null` | Host callback that selects and uploads an image and returns its URL. Return `null` to cancel. A callback is needed to choose a new image. |
| `input` | Bubbling, composed event emitted for user edits, undo, and redo. Read `value` or `getMarkdown()` for the latest Markdown. |
| `submit` | Bubbling, composed `CustomEvent` with `{ markdown }` in `detail`, emitted by the Save button or Ctrl+Enter (Cmd+Enter on macOS). |
| `image-error` | Bubbling, composed `CustomEvent` with `{ error }` in `detail`, emitted when image selection, upload, or insertion fails. The error is also shown in the component. |
| `link-dialog-open` | Bubbling, composed `CustomEvent<LinkDialogOpenDetail>` emitted each time the link dialog opens. Call `detail.respondWith(boolean \| PromiseLike<boolean>)` to indicate whether specific links are available. |
| `link-search` | Bubbling, composed `CustomEvent<LinkSearchDetail>` with `{ query, respondWith }` in `detail`. Respond with `SpecificLink[] \| PromiseLike<SpecificLink[]>`, where each link is `{ text: string, url: string }`. |

The host owns storage and submission; JigsawMD does not save documents or upload images. Multiple instances are independent. If the host replaces the document while an image callback is pending, the result is rejected rather than inserted into the wrong document.

### Specific/custom links

The standard manual link dialog works without a provider. Respond with `true` to `link-dialog-open` to show Standard and Specific tabs; no response or `false` leaves only the standard flow. Availability may resolve asynchronously without blocking manual entry.

```ts
import 'jigsaw-md'
import type { SpecificLink } from 'jigsaw-md'

const editor = document.querySelector('jigsaw-md')!

editor.addEventListener('link-dialog-open', (event) => {
  event.detail.respondWith(true) // Or a promise resolving to a boolean.
})

editor.addEventListener('link-search', (event) => {
  event.detail.respondWith(findLinks(event.detail.query))
})

async function findLinks(query: string): Promise<SpecificLink[]> {
  const response = await fetch(`/api/links?q=${encodeURIComponent(query)}`)
  if (!response.ok) throw new Error('Unable to search links.')
  return response.json()
}
```

Call `respondWith()` synchronously in the listener, passing a value or a promise for the asynchronous work (do not await before calling it). Only one listener may respond to each request, once; late or duplicate calls throw `InvalidStateError`. The package exports `SpecificLink`, `LinkDialogOpenDetail`, and `LinkSearchDetail`, and provides typed `addEventListener` overloads.

Opening the Specific tab searches with the current query, initially `""`; each search-field edit sends another request. Enter retries the current search. Results from superseded searches or closed dialogs are ignored. Loading and empty states are announced; rejected promises, invalid responses, and missing search providers show an error instead of an empty result. Availability errors leave manual entry usable.

Choosing a result fills the URL and text, but text selected in the editor when the dialog opened takes precedence over the result's text. Both fields remain editable before Apply link, including when updating an existing link. Provider URLs use the same safety validation as manual URLs. Replacing the document or disconnecting the component closes the link dialog and invalidates pending requests.

## Editing and Markdown

The toolbar supports headings, bold, italic, strikethrough, inline code, links, images, lists, blockquotes, code blocks, tables, and history. The link dialog edits both text and target URL. The image dialog calls the host to select or upload an image and accepts alt text; click an existing image and open the dialog to update its alt text or choose a replacement. The Table dropdown menu inserts a table and adds or removes rows, columns, or the whole table; row and column actions are enabled only when the selection is inside a table. Use Arrow keys, Home/End, Enter, and Escape to operate the menu. Tab and Shift+Tab move between table cells. Ctrl/Cmd+B and Ctrl/Cmd+I toggle bold and italic; Ctrl/Cmd+Z undoes and Ctrl/Cmd+Shift+Z or Ctrl+Y redoes.

At the start of a paragraph, type one of these markers followed by a space:

| Trigger | Result |
| --- | --- |
| `#`, `##`, `###`, `####`, `#####`, or `######` + Space | Heading level 1–6, respectively |
| `-`, `+`, or `*` + Space | Bulleted list |
| One or more digits followed by `.` + Space, e.g. `1.` | Numbered list |
| `>` + Space | Blockquote |
| `` ``` `` or `~~~` + Space | Fenced code block |

While typing within a block, `**bold**`, `*italic*`, `~~strikethrough~~`, and `` `code` `` become formatted as soon as the closing marker is typed.

The component parses and emits GFM, including task lists, table alignment, autolinks, and fenced code-block languages. Supported rich formatting is retained when pasting; unsupported markup is simplified and executable content is discarded. Link URLs accept HTTP(S), `mailto:`, `tel:`, and relative URLs; images accept HTTP(S) and relative URLs. Image alt text can be left empty for decorative images.

Markdown is normalized rather than preserved byte-for-byte: marker style, whitespace, references, and layout may change. Embedded HTML and features that cannot be represented by the editor's supported elements are not preserved. Avoid complex table content such as merged cells or multiple blocks in one cell. The editor targets current evergreen browsers.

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
