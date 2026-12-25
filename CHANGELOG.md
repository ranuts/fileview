# Changelog

## 0.5.1

- Keep eager PDF `TextLayer` `--total-scale-factor` synchronized when zooming so selectable text highlights stay aligned at all zoom levels.
- Clean up modal `opened` stack, global `Escape` listener, and host ARIA attributes when switching `display` between `modal` and `inline` at runtime.
- Mount the loading overlay inside `.r-preview-contain` (`inset: 0`) so it stays vertically centered even when `toolbar="false"`.

## 0.5.0

- Add `display="inline"` embedded viewer mode so `<r-preview>` can render directly inside a layout panel or split-pane without opening a full-screen dialog, stealing focus, or intercepting global `Escape` / `Tab`.
- Add PDF selectable text layer powered by `pdfjs-dist` `TextLayer` (enabled by default, controllable via `text-layer="false"` / `textLayer` property and `RenderOptions.textLayer`), with clean cancellation and disposal on abort or virtual page eviction.
- Add `toolbar` (`toolbar="false"`) and `downloadable` (`downloadable="false"`) attributes/properties for fine-grained viewer chrome control, plus `Ctrl/Cmd + / - / 0` keyboard zoom shortcuts in inline mode.

## 0.4.0

- Redesign the preview modal with a unified 52px top viewer toolbar (file-type badge, filename, Office `Read-only` status pill, one-click file download, and accessible close control) over a high-contrast dark reading backdrop.
- Add PDF page indicator (`current / total`) and zoom controls (`50%–200%` with reset button and `+`/`-`/`0` keyboard shortcuts); expose optional `onPageChange` and `onControls` (`PdfViewerControls`) callbacks on `RenderOptions`.
- Optimize virtual PDF scrolling with O(log N) binary-search viewport selection, `Map`-based O(MAX_LIVE_PAGES) canvas eviction, `requestAnimationFrame` coalescing, `DocumentFragment` placeholder batching, and hidden-container resize guards.
- Support `Content-Disposition` filename extraction, parameterized MIME normalization (e.g. `application/pdf; charset=utf-8`), safe URL percent-decoding, Trusted Types-compatible SVG DOM creation, and full horizontal scrolling when zoomed past 100%.
- Fix modal loading overlay cleanup on mid-load close, PDF error toolbar state, nested PDF scrollbar sizing, close-button font sizing, legacy Office iterator termination guard, and npm 12 `verify-package.mjs` JSON output compatibility.
- Declare explicit `sideEffects` and npm `keywords` in `package.json`; remove unused `base.less`, broken `e2e-office.mjs`, and stale config entries.
- Upgrade `ranuts` to 0.5.8, `pdfjs-dist` to 6.5.438, `vite` to 8.4.5, `typescript` to 7.1.2, `@playwright/test` to 1.66.1, and remaining dev tooling to latest; update README with real host-app screenshots and framework integration guides.

## 0.3.0

- Preserve unsaved Office edits when updating read-only mode or close-button visibility; serialize correlated mode changes without rebuilding the iframe.
- Retry editor readiness negotiation for slow startup and retain legacy editable compatibility; stream legacy chunks with cancellation and acknowledgement backpressure.
- Support ordinary HTTP hosts without `crypto.randomUUID`.
- Make PDF canvases responsive and cap per-page backing pixels/DPR; add opt-in virtual rendering with bounded active canvases and explicit cancellation lifetime.
- Expose the full custom element TypeScript API and safely identify constructors returned by manual registration.
- Remove the unused production ranui dependency and obsolete style transformer.
- Release demo-owned Blob URLs on replacement/disposal and explain the remote Office iframe privacy boundary.
- Verify release source inputs and exact artifact integrity; make matching-version publish retries idempotent.

## 0.2.0

- Restore bubbling, composed `load` and `error` events; emit only for the current operation.
- Add passive, SSR-safe manual registration with an optional custom element name.
- Add opt-in Office read-only mode through the document embed API, retaining legacy editable renderer support.
- Isolate dialogs, network requests, Office connections and PDF workers per instance; cancel obsolete loads on source replacement, close and disconnect.
- Add accessible dialog controls, keyboard activation, focus restoration and mobile safe-area/dynamic viewport sizing.
- Upgrade ranui/ranuts to 0.5.0 and PDF.js to 6.4.299; correct PDF page numbering, completion, errors, pixel density and cleanup.
- Ship PDF workers, fonts, cMaps and WASM assets for local deployment.
- Update Node 24+ tooling, strict installed-package type checks, browser regressions and CI/trusted-publishing workflows.
- Document Vue registration, configurable Office hosts, offline deployment and migration limitations.

## 0.1.0-alpha-3 (2026-08-08)

### Changed

- Dependencies aligned with the ecosystem: `ranui` `0.2.0-alpha.5` → `0.4.2-alpha.2`, `ranuts` `0.2.0-alpha.0` → `0.4.0-alpha.2`. This package bundles its own copy of `ranui` (it self-registers `r-icon` / `r-message` via `customElements.define`, guarded so a duplicate registration is a silent no-op), so a consumer's own `ranui` import and this package's bundled one race to claim those tags — whichever wins was, until now, up to two feature releases behind. This bump does not remove the race, but it does mean both sides are current code either way. `md5` / `isSafari` / `Client` / `MessageCodec` / `noop` (from `ranuts/utils`) and `View` / `Div` / `Slot` / `Span` / `Style` (from `ranui/builder`) — the only symbols this package imports — are unchanged across the jump; `tsc --noEmit` and both build targets (`build:es`, `build:umd`) pass with no new errors.
- Not verified in this pass: the office-editor message chunk wire format against the deployed editor (the previous dependency bump's changelog entry called this out explicitly as checked) — worth a manual smoke test against a real DOCX/XLSX preview before publishing.

### Known pre-existing issue (unrelated to this bump)

- `tsc --noEmit` reports `Property 'message' does not exist on type 'Window'` (`components/preview/index.ts`) and two `Property 'pdfjsLib' does not exist` errors (`components/preview/pdf.ts`). Both are declared as global `Window` augmentations in `typings.d.ts`, but that file only reaches the type-checker via `compilerOptions.types` (a field meant for `@types` package names, not relative paths) — reproduces identically on the old dependency versions, so it predates this change.

## 0.1.0-alpha-1 (2026-07-11)

### Fixed

- **Office preview hung forever with the default `baseUrl`.** The default rendering host `https://ranuts.github.io/document` became a redirect-only page after the editor moved to `https://edit.chaxus.com`; postMessage was silently dropped after the cross-origin redirect. The default now points at `https://edit.chaxus.com`. If you are stuck on an older version, set `baseUrl="https://edit.chaxus.com"` explicitly.
- **File chunks could be lost when the preview opened before the editor iframe finished loading.** The transport has no retry, so chunks posted too early were dropped and the preview never resolved. Rendering now waits for the iframe `load` event.
- **Files served with a wrong or empty `Content-Type` failed silently.** The MIME type is now only trusted when it is a renderable type; otherwise it is recovered from the URL extension, and unsupported types show a warning instead of hanging on the loading spinner.
- **Blob URLs (`URL.createObjectURL`) were rejected by the editor with “Unsupported file format”.** Blob URLs expose an extensionless UUID as the filename and XHR blobs carry no name at all (previously sent as `"undefined"`), but the editor detects the format from the extension. The filename is now recovered from the URL and, when the extension is missing, derived from the MIME type.

### Changed

- Dependencies aligned with the ecosystem: `ranui` → `0.2.0-alpha.5`, `ranuts` → `0.2.0-alpha.0` (message chunk wire format verified identical to the deployed editor).
- Toolchain upgraded: Vite 8 (Rolldown), TypeScript 7, Babel 8, Playwright 1.61.
- Removed the dangling `./style` package export — `dist/ranui.css` never existed; styles are injected at runtime.

## 0.0.1-alpha-3 and earlier

Initial extraction of `<r-preview>` from `ranui` into the standalone `@ranui/preview` package: PDF rendered locally via pdf.js, DOCX/XLSX/PPTX/XLS rendered through the embedded document editor.
