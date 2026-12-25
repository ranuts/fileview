import { DOCX, PDF, PPTX, XLS, XLSX } from './constant';
import { renderOffice, type OfficeSession } from './office';
import { createRequestId } from './request-id';
import type { PdfViewerControls } from './types';
import less from './index.less?inline';

const DEFAULT_RENDERER = 'https://edit.chaxus.com';
const mimeByExtension: Record<string, string> = { pdf: PDF, docx: DOCX, pptx: PPTX, xlsx: XLSX, xls: XLS };
const supported = new Set(Object.values(mimeByExtension));
const opened: PreviewElement[] = [];
const FOCUSABLE_SELECTOR =
  'button:not([disabled]), iframe, a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function createDownloadIcon(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4');
  const polyline = document.createElementNS(ns, 'polyline');
  polyline.setAttribute('points', '7 10 12 15 17 10');
  const line = document.createElementNS(ns, 'line');
  line.setAttribute('x1', '12');
  line.setAttribute('y1', '15');
  line.setAttribute('x2', '12');
  line.setAttribute('y2', '3');
  svg.append(path, polyline, line);
  return svg;
}

function div(className: string, ...children: Node[]): HTMLDivElement {
  const element = document.createElement('div');
  element.className = className;
  element.append(...children);
  return element;
}

function safeDecodeSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function extractContentDispositionFilename(header: string | null): string | null {
  if (!header) return null;
  const utf8Match = /filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;]+)/i.exec(header);
  if (utf8Match) {
    const decoded = safeDecodeSegment(utf8Match[1].trim().replace(/^["']|["']$/g, ''));
    const base = decoded.split(/[\\/]/).pop()?.trim();
    if (base) return base;
  }
  const plainMatch = /filename\s*=\s*(?:"([^"]+)"|'([^']+)'|([^;\s]+))/i.exec(header);
  const raw = plainMatch?.[1] ?? plainMatch?.[2] ?? plainMatch?.[3];
  const base = raw?.split(/[\\/]/).pop()?.trim();
  return base || null;
}

function normalizeMimeType(type: string): string {
  return type.split(';')[0].trim().toLowerCase();
}

function getExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : '';
}

/** Browser implementation, loaded only when registration is explicitly requested. */
export class PreviewElement extends HTMLElement {
  static observedAttributes = [
    'src',
    'closeable',
    'downloadable',
    'toolbar',
    'readonly',
    'baseurl',
    'label',
    'pdf-mode',
    'text-layer',
    'display',
  ];
  private modal?: HTMLDivElement;
  private header?: HTMLDivElement;
  private contain?: HTMLDivElement;
  private context?: HTMLDivElement;
  private loading?: HTMLDivElement;
  private headerBadge?: HTMLSpanElement;
  private headerTitle?: HTMLSpanElement;
  private headerReadonly?: HTMLSpanElement;
  private pdfControlsBar?: HTMLDivElement;
  private pageIndicator?: HTMLSpanElement;
  private zoomOutButton?: HTMLButtonElement;
  private zoomInButton?: HTMLButtonElement;
  private zoomValue?: HTMLButtonElement;
  private downloadButton?: HTMLButtonElement;
  private closeSlot?: HTMLDivElement;
  private closeButton?: HTMLButtonElement;
  private operation?: AbortController;
  private officeSession?: OfficeSession;
  private pdfControls?: PdfViewerControls;
  private activeFile?: File;
  private zoomLevel = 1;
  private activePdf = false;
  private modeError?: HTMLDivElement;
  private previousFocus?: HTMLElement;
  private focusFrame?: number;

  constructor() {
    super();
    const shadow = this.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent =
      ':host{cursor:pointer;display:inline-block}:host([display="inline"]){cursor:default;display:block;width:100%;height:600px}:host(:focus-visible){outline:2px solid #006bff;outline-offset:2px}';
    shadow.append(style, document.createElement('slot'));
  }
  get src(): string | null {
    return this.getAttribute('src');
  }
  set src(value: string | null) {
    if (value) this.setAttribute('src', value);
    else this.removeAttribute('src');
  }
  get label(): string | null {
    return this.getAttribute('label');
  }
  set label(value: string | null) {
    if (value) this.setAttribute('label', value);
    else this.removeAttribute('label');
  }
  get baseUrl(): string {
    return this.getAttribute('baseurl') || DEFAULT_RENDERER;
  }
  set baseUrl(value: string) {
    this.setAttribute('baseurl', value);
  }
  // Retain the existing string attribute/property contract.
  get closeable(): string | null {
    return this.getAttribute('closeable');
  }
  set closeable(value: string | null) {
    if (value === null) this.removeAttribute('closeable');
    else this.setAttribute('closeable', value);
  }
  get readonly(): boolean {
    return this.hasAttribute('readonly') && this.getAttribute('readonly') !== 'false';
  }
  set readonly(value: boolean) {
    if (value) this.setAttribute('readonly', '');
    else this.removeAttribute('readonly');
  }

  /** Eager paints every page before load; virtual paints the initial viewport and buffer. */
  get pdfMode(): 'eager' | 'virtual' {
    return this.getAttribute('pdf-mode') === 'virtual' ? 'virtual' : 'eager';
  }
  set pdfMode(value: 'eager' | 'virtual') {
    this.setAttribute('pdf-mode', value);
  }
  /** Modal opens a full-screen dialog; inline embeds the viewer directly inside the element. */
  get display(): 'modal' | 'inline' {
    return this.getAttribute('display') === 'inline' ? 'inline' : 'modal';
  }
  set display(value: 'modal' | 'inline') {
    this.setAttribute('display', value);
  }
  get downloadable(): boolean {
    return this.getAttribute('downloadable') !== 'false';
  }
  set downloadable(value: boolean) {
    if (value) this.removeAttribute('downloadable');
    else this.setAttribute('downloadable', 'false');
  }
  get toolbar(): boolean {
    return this.getAttribute('toolbar') !== 'false';
  }
  set toolbar(value: boolean) {
    if (value) this.removeAttribute('toolbar');
    else this.setAttribute('toolbar', 'false');
  }
  get textLayer(): boolean {
    return this.getAttribute('text-layer') !== 'false';
  }
  set textLayer(value: boolean) {
    if (value) this.removeAttribute('text-layer');
    else this.setAttribute('text-layer', 'false');
  }

  connectedCallback() {
    if (this.display === 'modal') {
      if (!this.hasAttribute('role')) this.setAttribute('role', 'button');
      if (!this.hasAttribute('tabindex')) this.tabIndex = 0;
      if (!this.hasAttribute('aria-label'))
        this.setAttribute('aria-label', this.label || this.textContent?.trim() || 'Preview file');
      this.setAttribute('aria-haspopup', 'dialog');
    }
    this.addEventListener('click', this.onHostClick);
    this.addEventListener('keydown', this.triggerKeydown);
    if (this.src) this.showPreview();
  }
  disconnectedCallback() {
    this.removeEventListener('click', this.onHostClick);
    this.removeEventListener('keydown', this.triggerKeydown);
    this.closePreview(false);
    this.modal?.remove();
    this.modal = undefined;
    this.header = undefined;
    this.contain = undefined;
    this.context = undefined;
    this.loading = undefined;
    this.headerBadge = undefined;
    this.headerTitle = undefined;
    this.headerReadonly = undefined;
    this.pdfControlsBar = undefined;
    this.pageIndicator = undefined;
    this.zoomOutButton = undefined;
    this.zoomInButton = undefined;
    this.zoomValue = undefined;
    this.downloadButton = undefined;
    this.closeSlot = undefined;
    this.closeButton = undefined;
  }
  attributeChangedCallback(name: string, oldValue: string | null, value: string | null) {
    if (oldValue === value || !this.isConnected) return;
    if (name === 'label') this.setAttribute('aria-label', value || this.textContent?.trim() || 'Preview file');
    else if (name === 'src') {
      if (value) this.showPreview();
      else this.closePreview();
    } else if (name === 'display') {
      if (this.modal) {
        this.syncDisplayMode();
        if (this.modal.style.display !== 'none') this.showPreview();
      }
    } else if (this.modal?.style.display !== 'none' && this.modal) {
      if (name === 'closeable') this.updateCloseButton();
      else if (name === 'downloadable') this.updateDownloadButton();
      else if (name === 'toolbar') this.updateToolbar();
      else if (name === 'readonly') this.updateReadonly();
      else if (name === 'pdf-mode' || name === 'text-layer') {
        if (this.activePdf) this.showPreview();
      } else this.showPreview();
    }
  }
  private onHostClick = (event: MouseEvent) => {
    if (this.display === 'inline') return;
    if (this.modal?.contains(event.target as Node)) return;
    this.showPreview();
  };
  private triggerKeydown = (event: KeyboardEvent) => {
    if (this.display === 'inline') {
      if (this.activePdf && (event.ctrlKey || event.metaKey) && !event.altKey) {
        if (event.key === '+' || event.key === '=') {
          event.preventDefault();
          this.setZoom(this.zoomLevel + 0.25);
        } else if (event.key === '-') {
          event.preventDefault();
          this.setZoom(this.zoomLevel - 0.25);
        } else if (event.key === '0') {
          event.preventDefault();
          this.setZoom(1);
        }
      }
      return;
    }
    if (event.target === this && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      this.showPreview();
    }
  };
  private dialogKeydown = (event: KeyboardEvent) => {
    if (opened.at(-1) !== this) return;
    if (event.key === 'Escape' && this.closeable !== 'false') {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.closePreview();
    } else if (this.activePdf && !event.altKey && (event.key === '+' || event.key === '=')) {
      event.preventDefault();
      this.setZoom(this.zoomLevel + 0.25);
    } else if (this.activePdf && !event.altKey && event.key === '-') {
      event.preventDefault();
      this.setZoom(this.zoomLevel - 0.25);
    } else if (this.activePdf && !event.altKey && event.key === '0') {
      event.preventDefault();
      this.setZoom(1);
    } else if (event.key === 'Tab' && this.modal) {
      const controls = Array.from(this.modal.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      const first = controls[0] || this.modal;
      const last = controls.at(-1) || this.modal;
      if (!this.modal.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && (document.activeElement === first || document.activeElement === this.modal)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };
  closePreview = (restoreFocus: boolean | Event = true) => {
    this.operation?.abort();
    this.operation = undefined;
    this.officeSession = undefined;
    this.pdfControls = undefined;
    this.activeFile = undefined;
    this.activePdf = false;
    this.zoomLevel = 1;
    this.loading?.remove();
    this.loading = undefined;
    this.modeError?.remove();
    this.modeError = undefined;
    this.context?.replaceChildren();
    if (this.pdfControlsBar) this.pdfControlsBar.hidden = true;
    if (this.downloadButton) this.downloadButton.hidden = true;
    if (this.headerReadonly) this.headerReadonly.hidden = true;
    if (this.modal) this.modal.style.display = 'none';
    if (this.focusFrame !== undefined) {
      cancelAnimationFrame(this.focusFrame);
      this.focusFrame = undefined;
    }
    document.removeEventListener('keydown', this.dialogKeydown);
    const index = opened.indexOf(this);
    if (index >= 0) opened.splice(index, 1);
    this.setAttribute('aria-expanded', 'false');
    if (restoreFocus !== false && this.previousFocus?.isConnected) this.previousFocus.focus();
    this.previousFocus = undefined;
  };
  private setZoom(next: number) {
    const clamped = Math.round(Math.min(2, Math.max(0.5, next)) * 100) / 100;
    this.zoomLevel = clamped;
    if (this.zoomValue) this.zoomValue.textContent = `${Math.round(clamped * 100)}%`;
    if (this.zoomOutButton) this.zoomOutButton.disabled = clamped <= 0.5;
    if (this.zoomInButton) this.zoomInButton.disabled = clamped >= 2;
    this.pdfControls?.setZoom(clamped);
  }
  private downloadActiveFile = () => {
    if (!this.activeFile) return;
    const url = URL.createObjectURL(this.activeFile);
    const link = document.createElement('a');
    link.href = url;
    link.download = this.activeFile.name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  };
  private createModal() {
    if (!document.querySelector('style[data-fileview]')) {
      const style = document.createElement('style');
      style.dataset.fileview = '';
      style.textContent = less;
      document.head.append(style);
    }
    const badge = document.createElement('span');
    badge.className = 'r-preview-header-badge';
    badge.textContent = 'FILE';
    const title = document.createElement('span');
    title.className = 'r-preview-header-title';
    title.textContent = 'Loading…';
    const readonlyPill = document.createElement('span');
    readonlyPill.className = 'r-preview-header-pill';
    readonlyPill.textContent = 'Read-only';
    readonlyPill.hidden = true;
    this.headerBadge = badge;
    this.headerTitle = title;
    this.headerReadonly = readonlyPill;
    const meta = div('r-preview-header-meta', badge, title, readonlyPill);

    const pageIndicator = document.createElement('span');
    pageIndicator.className = 'r-preview-page-indicator';
    pageIndicator.textContent = '1 / 1';
    const zoomOut = document.createElement('button');
    zoomOut.type = 'button';
    zoomOut.className = 'r-preview-ctrl-btn';
    zoomOut.setAttribute('aria-label', 'Zoom out');
    zoomOut.textContent = '−';
    zoomOut.addEventListener('click', () => this.setZoom(this.zoomLevel - 0.25));
    const zoomValue = document.createElement('button');
    zoomValue.type = 'button';
    zoomValue.className = 'r-preview-ctrl-btn r-preview-zoom-value';
    zoomValue.setAttribute('aria-label', 'Reset zoom');
    zoomValue.textContent = '100%';
    zoomValue.addEventListener('click', () => this.setZoom(1));
    const zoomIn = document.createElement('button');
    zoomIn.type = 'button';
    zoomIn.className = 'r-preview-ctrl-btn';
    zoomIn.setAttribute('aria-label', 'Zoom in');
    zoomIn.textContent = '+';
    zoomIn.addEventListener('click', () => this.setZoom(this.zoomLevel + 0.25));
    const controlsBar = div(
      'r-preview-header-controls',
      pageIndicator,
      div('r-preview-header-divider'),
      zoomOut,
      zoomValue,
      zoomIn,
    );
    controlsBar.hidden = true;
    this.pdfControlsBar = controlsBar;
    this.pageIndicator = pageIndicator;
    this.zoomOutButton = zoomOut;
    this.zoomInButton = zoomIn;
    this.zoomValue = zoomValue;

    const download = document.createElement('button');
    download.type = 'button';
    download.className = 'r-preview-action-btn';
    download.setAttribute('aria-label', 'Download file');
    download.title = 'Download';
    download.append(createDownloadIcon());
    download.hidden = true;
    download.addEventListener('click', this.downloadActiveFile);
    this.downloadButton = download;

    const closeSlot = div('r-preview-close-slot');
    this.closeSlot = closeSlot;
    const actions = div('r-preview-header-actions', download, closeSlot);

    const header = div('r-preview-options', meta, controlsBar, actions);
    this.header = header;
    this.context = div('r-preview-context');
    this.contain = div('r-preview-contain', this.context);
    this.modal = div('r-preview-mask');
    this.modal.id = document.getElementById('r-preview-mask')
      ? `r-preview-mask-${createRequestId()}`
      : 'r-preview-mask';
    this.modal.setAttribute('aria-label', 'File preview');
    this.modal.tabIndex = -1;
    this.modal.append(header, this.contain);
    this.syncDisplayMode();
  }
  private syncDisplayMode() {
    if (!this.modal) return;
    const inline = this.display === 'inline';
    this.modal.classList.toggle('r-preview-inline', inline);
    if (inline) {
      const index = opened.indexOf(this);
      if (index >= 0) opened.splice(index, 1);
      document.removeEventListener('keydown', this.dialogKeydown);
      this.removeAttribute('aria-expanded');
      this.removeAttribute('aria-haspopup');
      this.modal.setAttribute('role', 'region');
      this.modal.removeAttribute('aria-modal');
      if (this.modal.parentElement !== this) this.append(this.modal);
    } else {
      if (!this.hasAttribute('role')) this.setAttribute('role', 'button');
      if (!this.hasAttribute('tabindex')) this.tabIndex = 0;
      if (!this.hasAttribute('aria-label'))
        this.setAttribute('aria-label', this.label || this.textContent?.trim() || 'Preview file');
      this.setAttribute('aria-haspopup', 'dialog');
      this.modal.setAttribute('role', 'dialog');
      this.modal.setAttribute('aria-modal', 'true');
      if (this.modal.parentElement !== document.body) document.body.append(this.modal);
    }
  }
  private updateDownloadButton() {
    if (!this.downloadButton) return;
    this.downloadButton.hidden = !this.activeFile || !this.downloadable;
  }
  private updateToolbar() {
    if (!this.header) return;
    this.header.hidden = !this.toolbar;
  }
  private updateCloseButton() {
    const slot = this.closeSlot!;
    const hadFocus = this.closeButton === document.activeElement;
    const shouldShow = this.display !== 'inline' && this.closeable !== 'false';
    if (Boolean(this.closeButton) === shouldShow) return;
    slot.replaceChildren();
    this.closeButton = undefined;
    if (shouldShow) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'r-preview-options-close';
      button.setAttribute('aria-label', 'Close preview');
      button.textContent = '×';
      button.addEventListener('click', this.closePreview);
      slot.append(button);
      this.closeButton = button;
    }
    if (hadFocus) (this.closeButton || this.modal)?.focus();
  }
  private reportSessionError(error: unknown, controller: AbortController) {
    if (controller.signal.aborted || this.operation !== controller || !this.isConnected) return;
    this.modeError?.remove();
    this.modeError = div('r-preview-error');
    this.modeError.setAttribute('role', 'alert');
    this.modeError.textContent = error instanceof Error ? error.message : String(error);
    this.context!.append(this.modeError);
    this.dispatchEvent(new CustomEvent('error', { bubbles: true, composed: true, detail: error }));
  }
  private updateReadonly() {
    if (!this.officeSession || !this.operation) return;
    const controller = this.operation;
    const nextReadonly = this.readonly;
    this.modeError?.remove();
    this.modeError = undefined;
    void this.officeSession
      .setReadonly(nextReadonly)
      .then(() => {
        if (this.operation === controller && this.isConnected && this.headerReadonly)
          this.headerReadonly.hidden = !nextReadonly;
      })
      .catch((error) => this.reportSessionError(error, controller));
  }
  private createLoading() {
    const badge = document.createElement('span');
    badge.className = 'r-preview-loading-badge';
    badge.textContent = 'FILE';
    const name = document.createElement('span');
    name.className = 'r-preview-loading-name';
    name.textContent = 'Loading file…';
    const status = document.createElement('span');
    status.className = 'r-preview-loading-status';
    status.textContent = 'Preparing preview…';
    const bar = div('r-preview-loading-bar', div('r-preview-loading-bar-fill'));
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', 'Loading file preview');
    this.loading?.remove();
    this.loading = div(
      'r-preview-loading is-indeterminate',
      div(
        'r-preview-loading-card',
        div('r-preview-loading-head', badge, name),
        bar,
        div('r-preview-loading-foot', status),
      ),
    );
    this.loading.setAttribute('role', 'status');
    this.loading.setAttribute('aria-live', 'polite');
    (this.contain || this.modal!).append(this.loading);
  }
  showPreview = () => {
    if (!this.src || !this.isConnected) return;
    this.operation?.abort();
    this.officeSession = undefined;
    this.pdfControls = undefined;
    this.activeFile = undefined;
    this.activePdf = false;
    this.zoomLevel = 1;
    this.modeError?.remove();
    this.modeError = undefined;
    const controller = new AbortController();
    this.operation = controller;
    if (!this.modal) this.createModal();
    this.syncDisplayMode();
    const inline = this.display === 'inline';
    if (!inline && !this.modal!.contains(document.activeElement))
      this.previousFocus =
        document.activeElement instanceof HTMLElement && document.activeElement !== document.body
          ? document.activeElement
          : this;
    this.context!.replaceChildren();
    if (this.headerBadge) {
      this.headerBadge.textContent = 'FILE';
      delete this.headerBadge.dataset.ext;
    }
    if (this.headerTitle) {
      this.headerTitle.textContent = 'Loading…';
      this.headerTitle.removeAttribute('title');
    }
    if (this.headerReadonly) this.headerReadonly.hidden = true;
    if (this.pdfControlsBar) this.pdfControlsBar.hidden = true;
    if (this.zoomValue) this.zoomValue.textContent = '100%';
    if (this.zoomOutButton) this.zoomOutButton.disabled = false;
    if (this.zoomInButton) this.zoomInButton.disabled = false;
    if (this.downloadButton) this.downloadButton.hidden = true;
    this.modal!.style.display = 'flex';
    this.updateToolbar();
    this.updateCloseButton();
    this.updateDownloadButton();
    this.createLoading();
    if (!inline) {
      // Keep paint order aligned with the keyboard stack when an older instance reopens.
      document.body.append(this.modal!);
      const previousIndex = opened.indexOf(this);
      if (previousIndex >= 0) opened.splice(previousIndex, 1);
      opened.push(this);
      this.setAttribute('aria-expanded', 'true');
      document.addEventListener('keydown', this.dialogKeydown);
      if (this.focusFrame !== undefined) cancelAnimationFrame(this.focusFrame);
      this.focusFrame = requestAnimationFrame(() => (this.closeButton || this.modal)?.focus());
    }
    void this.load(this.src, controller);
  };
  private async load(src: string, controller: AbortController) {
    const { signal } = controller;
    const current = () => !signal.aborted && this.operation === controller && this.isConnected;
    try {
      const response = await fetch(src, { signal });
      if (!response.ok) throw new Error(`Failed to load document (HTTP ${response.status})`);
      const blob = await response.blob();
      signal.throwIfAborted();
      let name =
        extractContentDispositionFilename(response.headers.get('content-disposition')) ||
        safeDecodeSegment(new URL(src, location.href).pathname.split('/').pop() || 'file');
      const extension = getExtension(name);
      const blobType = normalizeMimeType(blob.type);
      const type = supported.has(blobType) ? blobType : mimeByExtension[extension] || blobType;
      if (!supported.has(type)) throw new Error(`Unsupported file type: ${type || '(unknown)'}`);
      if (!mimeByExtension[extension])
        name += `.${Object.keys(mimeByExtension).find((key) => mimeByExtension[key] === type)}`;
      const file = new File([blob], name, { type });
      const extLabel = getExtension(name).toUpperCase() || 'FILE';
      this.activeFile = file;
      if (this.headerBadge) {
        this.headerBadge.textContent = extLabel;
        this.headerBadge.dataset.ext = extLabel.toLowerCase();
      }
      if (this.headerTitle) {
        this.headerTitle.textContent = name;
        this.headerTitle.title = name;
      }
      this.updateDownloadButton();
      this.loading!.querySelector('.r-preview-loading-name')!.textContent = name;
      this.loading!.querySelector('.r-preview-loading-badge')!.textContent = extLabel;
      if (type === PDF) {
        this.activePdf = true;
        if (this.pdfControlsBar) this.pdfControlsBar.hidden = false;
        const container = div('r-preview-context-pdf');
        this.context!.append(container);
        const { renderPdf } = await import('./pdf');
        signal.throwIfAborted();
        let backgroundError = false;
        await renderPdf(file, {
          dom: container,
          signal,
          mode: this.pdfMode,
          textLayer: this.textLayer,
          onPageChange: (page, totalPages) => {
            if (!current() || !this.pageIndicator) return;
            this.pageIndicator.textContent = `${page} / ${totalPages}`;
          },
          onControls: (controls) => {
            if (!current()) return;
            this.pdfControls = controls;
          },
          onError: (result) => {
            if (backgroundError || !current()) return;
            backgroundError = true;
            this.reportSessionError(new Error(result?.message || 'PDF rendering failed'), controller);
          },
        });
      } else {
        const iframe = document.createElement('iframe');
        iframe.title = 'Document preview';
        iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-modals');
        iframe.setAttribute('allow', 'clipboard-write; fullscreen');
        iframe.className = 'r-preview-office-frame';
        this.context!.append(iframe);
        const url = new URL(this.baseUrl, location.href);
        if (!['https:', 'http:'].includes(url.protocol)) throw new Error('baseUrl must be an HTTP(S) renderer URL');
        const preview = this;
        const session = await renderOffice(file, {
          iframe,
          url,
          signal,
          get readonly() {
            return preview.readonly;
          },
        });
        if (!current()) return;
        this.officeSession = session;
        if (this.headerReadonly) this.headerReadonly.hidden = !session.initialReadonly;
        // Attribute changes during fetch/readiness/open apply to this same editor.
        if (this.readonly !== session.initialReadonly) {
          const targetReadonly = this.readonly;
          await session
            .setReadonly(targetReadonly)
            .then(() => {
              if (current() && this.headerReadonly) this.headerReadonly.hidden = !targetReadonly;
            })
            .catch((error) => this.reportSessionError(error, controller));
        }
      }
      if (!current()) return;
      this.loading?.remove();
      this.loading = undefined;
      this.dispatchEvent(new CustomEvent('load', { bubbles: true, composed: true }));
    } catch (error) {
      if (!current()) return;
      this.activePdf = false;
      this.pdfControls = undefined;
      if (this.pdfControlsBar) this.pdfControlsBar.hidden = true;
      this.loading?.remove();
      this.loading = undefined;
      const alert = div('r-preview-error');
      alert.setAttribute('role', 'alert');
      alert.textContent = error instanceof Error ? error.message : String(error);
      this.context!.replaceChildren(alert);
      this.dispatchEvent(new CustomEvent('error', { bubbles: true, composed: true, detail: error }));
    }
  }
}
