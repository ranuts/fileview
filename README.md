# @ranui/preview

[English](README.md) | [中文](README.zh-CN.md)

[![npm version](https://img.shields.io/npm/v/@ranui/preview.svg)](https://www.npmjs.com/package/@ranui/preview)
[![npm downloads](https://img.shields.io/npm/dt/@ranui/preview.svg)](https://www.npmjs.com/package/@ranui/preview)
[![CI](https://github.com/ranuts/fileview/actions/workflows/ci.yml/badge.svg)](https://github.com/ranuts/fileview/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE)

A framework-free Web Component (`<r-preview>`) for browser-native **PDF** and **Office** (`DOCX`, `XLSX`, `XLS`, `PPTX`) file preview. PDF rendering runs locally via bundled PDF.js 6.5; Office files open in a configurable document editor iframe. No application account or file-conversion server is required.

## What It Looks Like After `npm install @ranui/preview`

| Embedded in a Host App (`<r-preview>` triggers)               | Local PDF Preview Modal (`pdf-mode="virtual"`)          |
| ------------------------------------------------------------- | ------------------------------------------------------- |
| ![Host app using r-preview](docs/images/host-app-trigger.png) | ![Local PDF preview modal](docs/images/pdf-preview.png) |

| Word `.docx` Preview (`readonly` mode)                               | Mobile Responsive (`390×844` + Safe Areas)                                                   |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| ![Word docx read-only preview](docs/images/office-docx-readonly.png) | <img src="docs/images/mobile-preview.png" alt="Mobile Responsive PDF Preview" width="260" /> |

## Highlights

- **One tag, zero framework lock-in:** Works in plain HTML, React, Vue, Svelte, Angular, or UMD `<script>`.
- **Local PDF rendering:** Uses a bundled PDF.js 6.5 worker plus local CMaps, standard fonts, and WASM — zero PDF CDN calls.
- **Bounded memory for large PDFs:** Opt-in `pdf-mode="virtual"` renders only the visible viewport + buffer (at most 6 live canvases) with O(log N) viewport selection.
- **Office preview & live read-only toggle:** Supports `DOCX`, `PPTX`, `XLSX`, and `XLS` via a configurable self-hostable editor iframe; toggling `readonly` or `closeable` preserves unsaved edits.
- **Accessible & responsive:** Full keyboard support (`Enter`/`Space` open, `Escape` close, `Tab` focus trap, focus restoration), dark mode, and mobile dynamic viewport / safe-area handling.
- **Smart file resolution:** Handles `Content-Disposition` filenames, parameterized MIME types (e.g. `application/pdf; charset=utf-8`), `blob:` URLs, and malformed percent-encoded URLs safely.

## Quick Start

### 1. Install

```sh
npm install @ranui/preview
# or
pnpm add @ranui/preview
```

### 2. Automatic Registration (Plain HTML / Vanilla JS)

```ts
import '@ranui/preview';
await customElements.whenDefined('r-preview');
```

```html
<r-preview src="/reports/annual.pdf" label="Open annual report">Open report</r-preview>
```

Setting `src` on a connected element opens the dialog immediately. Clicking the trigger opens it again after closing. HTTP URLs require standard browser CORS headers.

## Usage Scenarios

### React / Next.js (SSR-Safe Manual Registration)

The `@ranui/preview/manual` entry registers nothing on import and is safe during SSR. Register the element on the client (for example in `useEffect`):

```tsx
import { useEffect } from 'react';
import { registerPreview } from '@ranui/preview/manual';

export function ReportButton() {
  useEffect(() => {
    void registerPreview('r-preview');
  }, []);

  return (
    <r-preview src="/reports/q4.pdf" pdf-mode="virtual" label="Open Q4 report">
      Preview Q4 Report
    </r-preview>
  );
}
```

### Vue 3 / Nuxt

Configure the Vue template compiler to treat your chosen tag as a custom element, then register it on the client:

```ts
// vite.config.ts (with @vitejs/plugin-vue)
vue({
  template: {
    compilerOptions: {
      isCustomElement: (tag) => tag === 'app-file-preview',
    },
  },
});
```

```vue
<script setup lang="ts">
import { onMounted } from 'vue';
import { registerPreview } from '@ranui/preview/manual';

onMounted(() => {
  void registerPreview('app-file-preview');
});
</script>

<template>
  <app-file-preview src="/slides/deck.pptx" readonly>View slides</app-file-preview>
</template>
```

### Local File Picker (`<input type="file">`) & Blob URLs

Blob URLs must carry a supported MIME type (browsers populate `File.type` automatically for standard Office/PDF files). Always revoke the previous object URL when replacing the source or unmounting:

```ts
import '@ranui/preview';

const input = document.querySelector<HTMLInputElement>('#picker')!;
const preview = document.querySelector('r-preview')!;
let currentUrl: string | undefined;

input.addEventListener('change', () => {
  const file = input.files?.[0];
  if (!file) return;
  if (currentUrl) URL.revokeObjectURL(currentUrl);
  currentUrl = URL.createObjectURL(file);
  preview.src = currentUrl;
});
```

### Large Multi-Page PDFs (`pdf-mode="virtual"`)

For long PDFs (dozens or hundreds of pages), enable virtual rendering to keep memory bounded to at most 6 live canvases:

```html
<r-preview src="/manuals/handbook-200p.pdf" pdf-mode="virtual">Read handbook</r-preview>
```

### Office Read-Only Mode & Live Toggling

Add `readonly` to open Office documents in enforced read-only mode. Updating `readonly` while open sends `document:set-readonly` to the active editor without reloading the file or discarding unsaved edits:

```html
<r-preview id="doc" src="/contracts/msa.docx" readonly>Review contract</r-preview>
```

```ts
const doc = document.querySelector<HTMLElement & { readonly: boolean }>('#doc')!;
doc.readonly = false; // switches to editable mode in place
```

### Inline Embedded Mode (`display="inline"`)

Embed the viewer directly inside a layout panel or split-pane instead of opening a full-screen dialog. Combine with `toolbar="false"`, `downloadable="false"`, or `text-layer="false"` to tailor the chrome:

```html
<r-preview
  src="/reports/q4.pdf"
  display="inline"
  pdf-mode="virtual"
  downloadable="false"
  style="height: 640px"
></r-preview>
```

### Programmatic Control & Events (`load` / `error`)

```ts
const preview = document.querySelector('r-preview')!;

preview.addEventListener('load', () => {
  console.log('Preview ready');
});

preview.addEventListener('error', (event) => {
  console.error('Preview failed:', (event as CustomEvent).detail);
});

preview.src = '/api/download?id=42'; // supports Content-Disposition & MIME parameters
// Reopen or close programmatically after registration:
preview.showPreview();
preview.closePreview();
```

### Custom Tag Name & Type Narrowing

`document.createElement('r-preview')` exposes the full TypeScript `PreviewElement` interface. When registering a custom tag that might already be owned by a host application, narrow the return value with `isPreviewConstructor`:

```ts
import { registerPreview, isPreviewConstructor } from '@ranui/preview/manual';

const Preview = await registerPreview('app-file-preview');
if (isPreviewConstructor(Preview)) {
  const element = new Preview();
  element.pdfMode = 'virtual';
  document.body.append(element);
}
```

The root namespace (`import { preview } from '@ranui/preview'`), `@ranui/preview/preview` entry, and UMD global `ranui.preview` remain available.

## API Reference

| Attribute / property       | Default                        | Behavior                                                                                                    |
| -------------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `src`                      | unset                          | PDF, DOCX, PPTX, XLSX, or XLS URL; setting it opens the preview                                             |
| `display`                  | `modal`                        | `modal` full-screen dialog, or `inline` embedded viewer inside the element                                  |
| `baseUrl` / `baseurl`      | `https://edit.chaxus.com`      | Office editor deployment URL, including a path/query if needed                                              |
| `readonly`                 | `false`                        | Opt-in Office read-only mode; empty attribute or property `true` enables it; `readonly="false"` disables it |
| `closeable`                | enabled                        | Set `closeable="false"` to hide the close control and disable `Escape` dismissal                            |
| `downloadable`             | enabled                        | Set `downloadable="false"` to hide the toolbar download button                                              |
| `toolbar`                  | enabled                        | Set `toolbar="false"` to hide the top viewer toolbar (useful with `display="inline"`)                       |
| `pdfMode` / `pdf-mode`     | `eager`                        | PDF rendering mode: all pages (`eager`), or opt-in viewport rendering (`virtual`)                           |
| `textLayer` / `text-layer` | `true`                         | Render selectable transparent text layer over PDF canvases; set `text-layer="false"` for canvas-only        |
| `label`                    | trigger text or “Preview file” | Accessible name (`aria-label`) of the trigger                                                               |

- `src`, `label`, `baseUrl`, and `closeable` retain their string property contracts; `readonly` is a boolean property; `pdfMode` accepts `'eager' | 'virtual'`. Use HTML attributes before registration completes.
- `load` fires once when all PDF pages finish painting (`eager`), the initial viewport and buffer finish painting (`virtual`), or the Office editor confirms opening.
- `error` fires once on a download, unsupported format, or renderer error; `event.detail` contains the error. Both `load` and `error` bubble and cross shadow boundaries (`composed: true`).
- Replacing the source, closing, or disconnecting cancels the active operation and suppresses obsolete events. Each element owns its dialog, iframe, and PDF worker independently.

## Office Renderer and Read-Only Mode

Office rendering belongs to the iframe deployment, not PDF.js. The [document project](https://github.com/ranuts/document) exposes the structured `document:*` embed API: `fileview` probes `document:get-state`, sends `document:open-file` with a browser `File` and the requested `readonly` flag, and waits for the correlated `document:opened` or `document:error` response. Messages are accepted only from that iframe and its configured origin.

Existing deployments using the `RENDER_OFFICE` chunk protocol remain supported in the default editable mode. An older renderer without the embed API cannot guarantee enforced read-only mode, so requesting `readonly` returns an explicit error asking to update the deployment. Updating `readonly` while open uses `document:set-readonly` without reloading the file; changing `closeable` only updates the dialog control. Mode-change errors emit `error` while leaving the existing editor intact. Note that `readonly` controls editing inside the renderer — it does not prevent users from downloading or copying bytes they already have access to.

## PDF Rendering and Memory

PDF canvases resize with their container. Backing stores are capped at DPR 2, 4,194,304 pixels per page, and 8,192 pixels per dimension; unusually large pages trade resolution for bounded allocation. Default `eager` mode paints every page before `load`, so total canvas memory grows with page count.

With `<r-preview pdf-mode="virtual" src="/long.pdf">`, the viewer mounts page-height placeholders and renders only the active viewport plus a buffer, retaining at most 6 live canvases. Scrolling and container resizing repaint as needed using `requestAnimationFrame` coalescing and binary-search viewport selection. Its PDF worker stays alive until the preview closes, its source changes, or the element disconnects. Errors after initial `load` emit `error`.

## Intranet and Offline Deployment

- **PDF:** Serve the installed package's complete `dist` directory. Its bundled PDF.js API/worker and `dist/pdfjs/{cmaps,standard_fonts,wasm}` assets stay local. Preserve these relative paths when copying or deploying; a bundler that relocates its JavaScript must also copy `pdfjs/` beside the emitted ES entry (one directory above `umd/` for UMD). No PDF CDN is contacted.
- **Office:** Deploy the document editor's complete static distribution inside your network (including its WASM engine, Office editor scripts, fonts, and assets) and set `baseUrl="https://office.internal.example/editor"`. A URL containing only a WASM binary is not an Office rendering page, and replacing `baseUrl` does not proxy editor dependencies.
- Host the preview page, input files, and editor assets on reachable intranet HTTP(S) origins with appropriate iframe embedding and CORS headers. For PDF workers, CSP must permit `worker-src blob:`; serve `.wasm` with `application/wasm`.
- Files sent to a remote Office `baseUrl` become available to that iframe. Use your own deployment when documents must stay inside your network.

Default PDF preview never creates an Office iframe, and registering an idle component makes no request to the remote Office editor.

## Compatibility and Migration

- **0.5.0** adds `display="inline"` embedded viewer mode, selectable PDF `TextLayer` (controlled via `text-layer`), and configurable `toolbar` and `downloadable` attributes plus `Ctrl/Cmd + / - / 0` zoom shortcuts in inline mode.
- **0.4.0** adds the unified viewer toolbar (file badge, filename, Office `Read-only` pill, download, PDF page indicator and `50%–200%` zoom controls), O(log N) virtual PDF scrolling, `Content-Disposition` / parameterized MIME support, and upgrades `pdfjs-dist` to 6.5.438 and `ranuts` to 0.5.8.
- **0.3.0** preserves eager PDF completion, adds optional `virtual` rendering, keeps the active Office editor intact on UI and `readonly` changes, and removes the unused `ranui` dependency and obsolete style transformer.
- **0.2.0** preserves automatic `r-preview` registration and URL attributes while adding manual registration and opt-in `readonly` mode. It replaces vendored PDF.js 3.2 with 6.4. Evergreen Chromium, Firefox, and WebKit are verified in CI. Node.js 24+ is required for development/build tooling.
- If an older application still uses `https://ranuts.github.io/document`, replace that redirect URL with the final renderer URL (cross-origin redirects break the origin-pinned messaging contract).

## Development and Release

```sh
pnpm install --frozen-lockfile  # pnpm 11.6.0, Node 24+
pnpm exec playwright install
pnpm typecheck
pnpm format:check
pnpm test
pnpm test:release
pnpm build
pnpm test:package
```

Package verification installs the actual tarball in an isolated consumer and checks strict TypeScript (`NodeNext`, `Bundler`, React TSX), manual SSR imports, public exports, `publint --strict`, and local PDF assets. GitHub CI runs browser regressions across Chromium, Firefox, and WebKit plus packaging checks. Stable releases publish the verified tarball through npm trusted publishing with SHA-512 integrity verification.

Live Office checks and release coverage: [0.3.0 verification report](docs/verification-0.3.0.md) and [0.2.0 report](docs/verification-0.2.0.md).

See [CHANGELOG.md](CHANGELOG.md). Licensed under [AGPL-3.0](LICENSE).
