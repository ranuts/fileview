import { getDocument, PDFWorker, TextLayer } from 'pdfjs-dist';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import PDF_WORKER_JS from 'pdfjs-dist/build/pdf.worker.min.mjs?raw';
import type { RenderOptions } from '@/components/preview/types';

const PDF_ASSETS = new URL(__FILEVIEW_PDF_ASSET_BASE__, import.meta.url);
const MAX_CANVAS_PIXELS = 4_194_304;
const MAX_CANVAS_DIMENSION = 8192;
const MAX_LIVE_PAGES = 6;

/** Eager completion paints every page; virtual completion paints the first viewport buffer. */
export const renderPdf = async (file: File, options: RenderOptions): Promise<void> => {
  const { signal } = options;
  const virtual = options.mode === 'virtual';
  if (virtual && !signal) throw new Error('Virtual PDF rendering requires an AbortSignal for cleanup');
  if (signal?.aborted) return;

  const dom = options.dom ?? document.body;
  const canvases = new Set<HTMLCanvasElement>();
  const pageWrappers = new Set<HTMLDivElement>();
  const placeholders: HTMLDivElement[] = [];
  let zoom = 1;
  let lastReportedPage = 0;
  let workerUrl: string | undefined;
  let port: Worker | undefined;
  let worker: PDFWorker | undefined;
  let loadingTask: ReturnType<typeof getDocument> | undefined;
  let renderTask: RenderTask | undefined;
  let textLayerTask: TextLayer | undefined;
  let pdf: PDFDocumentProxy | undefined;
  let completed = false;
  let retained = false;
  let workerFailed = false;
  let disposal: Promise<void> | undefined;
  let disconnectViewport = () => {};
  let interrupt: (reason: unknown) => void = () => {};
  const interrupted = new Promise<never>((_, reject) => {
    interrupt = reject;
  });
  // Cancellation can arrive between awaits; keep its rejection handled until the next race.
  void interrupted.catch(() => {});
  const wait = <T>(promise: Promise<T>): Promise<T> => Promise.race([promise, interrupted]);
  const release = (canvas: HTMLCanvasElement) => {
    const parent = canvas.parentElement;
    if (parent instanceof HTMLDivElement && pageWrappers.has(parent)) {
      parent.remove();
      pageWrappers.delete(parent);
    } else {
      parent?.querySelector('.r-preview-pdf-text-layer')?.remove();
      canvas.remove();
    }
    canvas.width = canvas.height = 0;
    canvases.delete(canvas);
  };
  const dispose = (removePages: boolean): Promise<void> => {
    if (disposal) return disposal;
    disconnectViewport();
    renderTask?.cancel();
    textLayerTask?.cancel();
    signal?.removeEventListener('abort', abort);
    if (removePages) {
      for (const canvas of canvases) release(canvas);
      for (const wrapper of pageWrappers) wrapper.remove();
      pageWrappers.clear();
      for (const placeholder of placeholders) placeholder.remove();
    }
    disposal = (async () => {
      if (loadingTask) {
        const destruction = loadingTask.destroy();
        // A crashed worker cannot acknowledge PDF.js's termination message.
        if (workerFailed) void destruction.catch(() => {});
        else await destruction.catch(() => {});
      }
      worker?.destroy();
      port?.removeEventListener('error', workerError);
      port?.removeEventListener('messageerror', workerError);
      port?.terminate();
      if (workerUrl) URL.revokeObjectURL(workerUrl);
    })();
    return disposal;
  };
  const abort = () => {
    renderTask?.cancel();
    textLayerTask?.cancel();
    interrupt(new DOMException('PDF rendering aborted', 'AbortError'));
    if (retained) void dispose(true);
  };
  const backgroundError = (error: unknown) => {
    if (signal?.aborted || disposal) return;
    void dispose(true);
    options.onError?.({ success: false, message: error instanceof Error ? error.message : String(error) });
  };
  const workerError = (event: ErrorEvent | MessageEvent) => {
    workerFailed = true;
    const error = event instanceof ErrorEvent ? new Error(event.message) : new Error('PDF worker message failed');
    interrupt(error);
    if (retained) backgroundError(error);
  };
  signal?.addEventListener('abort', abort, { once: true });

  const paint = async (pageNumber: number, parent: HTMLElement, wrapPage: boolean): Promise<HTMLCanvasElement> => {
    signal?.throwIfAborted();
    const page = await wait(pdf!.getPage(pageNumber));
    let canvas: HTMLCanvasElement | undefined;
    let wrapper: HTMLDivElement | undefined;
    try {
      signal?.throwIfAborted();
      const baseViewport = page.getViewport({ scale: 1 });
      const availableWidth = dom.clientWidth || baseViewport.width;
      const baseScale = Math.min(1, availableWidth / baseViewport.width);
      const viewport = page.getViewport({ scale: baseScale * zoom });
      const density = Math.min(
        window.devicePixelRatio || 1,
        2,
        Math.sqrt(MAX_CANVAS_PIXELS / (viewport.width * viewport.height)),
        MAX_CANVAS_DIMENSION / viewport.width,
        MAX_CANVAS_DIMENSION / viewport.height,
      );
      canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width * density));
      canvas.height = Math.max(1, Math.floor(viewport.height * density));
      canvas.dataset.baseWidth = String(baseViewport.width * baseScale);
      canvas.dataset.baseScale = String(baseScale);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.maxWidth = zoom > 1 ? 'none' : '100%';
      canvas.style.height = 'auto';
      canvas.style.aspectRatio = `${viewport.width} / ${viewport.height}`;
      canvas.style.margin = '0 auto';
      canvas.style.flexShrink = '0';
      canvas.style.display = 'block';
      const canvasContext = canvas.getContext('2d');
      if (!canvasContext) throw new Error('PDF rendering requires a 2D canvas context');
      canvases.add(canvas);
      let host = parent;
      if (wrapPage) {
        wrapper = document.createElement('div');
        wrapper.className = 'r-preview-pdf-page';
        wrapper.style.cssText = 'position:relative;margin:0 auto;flex-shrink:0;';
        wrapper.style.width = `${viewport.width}px`;
        wrapper.style.maxWidth = zoom > 1 ? 'none' : '100%';
        wrapper.style.aspectRatio = `${viewport.width} / ${viewport.height}`;
        pageWrappers.add(wrapper);
        wrapper.append(canvas);
        parent.append(wrapper);
        host = wrapper;
      } else {
        parent.append(canvas);
      }
      renderTask = page.render({
        canvas,
        canvasContext,
        viewport,
        transform: density === 1 ? undefined : [density, 0, 0, density, 0, 0],
      });
      await wait(renderTask.promise);
      renderTask = undefined;
      signal?.throwIfAborted();
      if (options.textLayer !== false) {
        const textLayerDiv = document.createElement('div');
        textLayerDiv.className = 'r-preview-pdf-text-layer textLayer';
        textLayerDiv.style.setProperty('--total-scale-factor', String(viewport.scale));
        host.append(textLayerDiv);
        textLayerTask = new TextLayer({
          textContentSource: page.streamTextContent(),
          container: textLayerDiv,
          viewport,
        });
        await wait(textLayerTask.render());
        textLayerTask = undefined;
      }
      return canvas;
    } catch (error) {
      textLayerTask?.cancel();
      textLayerTask = undefined;
      if (canvas) release(canvas);
      else if (wrapper) {
        wrapper.remove();
        pageWrappers.delete(wrapper);
      }
      throw error;
    } finally {
      page.cleanup();
    }
  };

  try {
    const data = new Uint8Array(await wait(file.arrayBuffer()));
    signal?.throwIfAborted();
    workerUrl = URL.createObjectURL(new Blob([PDF_WORKER_JS], { type: 'text/javascript' }));
    port = new Worker(workerUrl, { type: 'module' });
    port.addEventListener('error', workerError);
    port.addEventListener('messageerror', workerError);
    worker = PDFWorker.create({ port });
    loadingTask = getDocument({
      data,
      worker,
      cMapUrl: new URL('cmaps/', PDF_ASSETS).href,
      cMapPacked: true,
      standardFontDataUrl: new URL('standard_fonts/', PDF_ASSETS).href,
      wasmUrl: new URL('wasm/', PDF_ASSETS).href,
      useSystemFonts: false,
    });
    pdf = await wait(loadingTask.promise);
    dom.style.setProperty('display', 'flex');
    dom.style.setProperty('flex-direction', 'column');
    const reportPage = (page: number) => {
      if (page === lastReportedPage || page < 1 || page > pdf!.numPages) return;
      lastReportedPage = page;
      options.onPageChange?.(page, pdf!.numPages);
    };
    reportPage(1);

    if (!virtual) {
      const eagerCanvases: HTMLCanvasElement[] = [];
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        eagerCanvases.push(await paint(pageNumber, dom, true));
      }
      options.onControls?.({
        setZoom(nextZoom) {
          zoom = Math.min(2, Math.max(0.5, nextZoom));
          for (const canvas of eagerCanvases) {
            const baseWidth = Number(canvas.dataset.baseWidth) || canvas.clientWidth;
            const nextWidth = `${baseWidth * zoom}px`;
            const nextMaxWidth = zoom > 1 ? 'none' : '100%';
            canvas.style.width = nextWidth;
            canvas.style.maxWidth = nextMaxWidth;
            const wrapper = canvas.parentElement;
            if (wrapper instanceof HTMLDivElement && pageWrappers.has(wrapper)) {
              wrapper.style.width = nextWidth;
              wrapper.style.maxWidth = nextMaxWidth;
              const textLayer = wrapper.querySelector<HTMLElement>('.r-preview-pdf-text-layer');
              const baseScale = Number(canvas.dataset.baseScale);
              if (textLayer && baseScale) textLayer.style.setProperty('--total-scale-factor', String(baseScale * zoom));
            }
          }
        },
      });
      if (options.onPageChange && eagerCanvases.length > 1) {
        let eagerFrame: number | undefined;
        const onEagerScroll = () => {
          if (eagerFrame !== undefined) return;
          eagerFrame = requestAnimationFrame(() => {
            eagerFrame = undefined;
            const root = dom.getBoundingClientRect();
            const center = root.top + (dom.clientHeight || window.innerHeight) / 2;
            let best = 1;
            let bestDist = Infinity;
            for (let i = 0; i < eagerCanvases.length; i++) {
              const b = eagerCanvases[i].getBoundingClientRect();
              const dist = Math.abs((b.top + b.bottom) / 2 - center);
              if (dist < bestDist) {
                bestDist = dist;
                best = i + 1;
              }
            }
            reportPage(best);
          });
        };
        dom.addEventListener('scroll', onEagerScroll, { passive: true });
        signal?.addEventListener(
          'abort',
          () => {
            if (eagerFrame !== undefined) cancelAnimationFrame(eagerFrame);
            dom.removeEventListener('scroll', onEagerScroll);
          },
          { once: true },
        );
      }
    } else {
      const widths: number[] = [];
      const fragment = document.createDocumentFragment();
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        const page = await wait(pdf.getPage(pageNumber));
        const viewport = page.getViewport({ scale: 1 });
        page.cleanup();
        const placeholder = document.createElement('div');
        placeholder.dataset.pdfPage = String(pageNumber);
        placeholder.style.cssText = 'position:relative;max-width:100%;height:auto;flex-shrink:0;margin:0 auto;';
        placeholder.style.aspectRatio = `${viewport.width} / ${viewport.height}`;
        widths.push(viewport.width);
        placeholder.style.width = `${Math.min(dom.clientWidth || viewport.width, viewport.width)}px`;
        placeholders.push(placeholder);
        fragment.append(placeholder);
      }
      dom.append(fragment);

      const rendered = new Map<number, HTMLCanvasElement>();
      let selected = new Set<number>();
      let activePage = -1;
      let dirty = false;
      let layoutVersion = 0;
      let pending: Promise<void> | undefined;
      let frame: number | undefined;
      const selectPages = () => {
        const root = dom.getBoundingClientRect();
        const height = dom.clientHeight || window.innerHeight;
        const center = root.top + height / 2;
        const minBottom = root.top - height;
        const maxTop = root.top + height * 2;
        // Placeholders are stacked vertically; binary search finds the first candidate in O(log N).
        let low = 0;
        let high = placeholders.length;
        while (low < high) {
          const mid = (low + high) >>> 1;
          if (placeholders[mid].getBoundingClientRect().bottom < minBottom) low = mid + 1;
          else high = mid;
        }
        const candidates: { index: number; distance: number }[] = [];
        for (let index = low; index < placeholders.length; index++) {
          const bounds = placeholders[index].getBoundingClientRect();
          if (bounds.top > maxTop) break;
          if (bounds.bottom >= minBottom) {
            candidates.push({ index, distance: Math.abs((bounds.top + bounds.bottom) / 2 - center) });
          }
        }
        candidates.sort((a, b) => a.distance - b.distance);
        if (candidates.length > 0) reportPage(candidates[0].index + 1);
        selected = new Set(candidates.slice(0, MAX_LIVE_PAGES).map(({ index }) => index));
        if (activePage >= 0 && !selected.has(activePage)) renderTask?.cancel();
        for (const [index, canvas] of rendered) {
          if (!selected.has(index)) {
            release(canvas);
            rendered.delete(index);
          }
        }
      };
      const pump = async () => {
        do {
          dirty = false;
          selectPages();
          for (const index of selected) {
            if (dirty || signal!.aborted || disposal) break;
            if (rendered.has(index)) continue;
            activePage = index;
            const paintingLayout = layoutVersion;
            try {
              const canvas = await paint(index + 1, placeholders[index], false);
              if (paintingLayout === layoutVersion && selected.has(index) && !signal!.aborted && !disposal) {
                rendered.set(index, canvas);
              } else {
                release(canvas);
              }
            } catch (error) {
              if ((selected.has(index) && paintingLayout === layoutVersion) || signal!.aborted) throw error;
            } finally {
              activePage = -1;
            }
          }
        } while (dirty && !signal!.aborted && !disposal);
      };
      const schedule = () => {
        if (signal!.aborted || disposal) return;
        dirty = true;
        selectPages();
        if (!pending) {
          pending = pump().finally(() => {
            pending = undefined;
          });
          void pending.catch((error) => {
            if (retained) backgroundError(error);
          });
        }
      };
      const scheduleDeferred = () => {
        if (signal!.aborted || disposal || frame !== undefined) return;
        frame = requestAnimationFrame(() => {
          frame = undefined;
          schedule();
        });
      };
      const applyLayout = (force = false) => {
        if (dom.clientWidth <= 0) return;
        let changed = force;
        placeholders.forEach((placeholder, index) => {
          const width = `${Math.min(dom.clientWidth, widths[index]) * zoom}px`;
          const maxWidth = zoom > 1 ? 'none' : '100%';
          if (!force && placeholder.style.width === width && placeholder.style.maxWidth === maxWidth) return;
          changed = true;
          placeholder.style.width = width;
          placeholder.style.maxWidth = maxWidth;
          const canvas = rendered.get(index);
          if (canvas) {
            release(canvas);
            rendered.delete(index);
          }
        });
        if (changed) {
          layoutVersion++;
          renderTask?.cancel();
          schedule();
        }
      };
      const resize = new ResizeObserver(() => applyLayout(false));
      options.onControls?.({
        setZoom(nextZoom) {
          const clamped = Math.min(2, Math.max(0.5, nextZoom));
          if (clamped === zoom || signal!.aborted || disposal) return;
          zoom = clamped;
          applyLayout(true);
        },
      });
      const intersection = new IntersectionObserver(scheduleDeferred, { root: dom, rootMargin: '100% 0px' });
      placeholders.forEach((placeholder) => intersection.observe(placeholder));
      resize.observe(dom);
      dom.addEventListener('scroll', scheduleDeferred, { passive: true });
      disconnectViewport = () => {
        if (frame !== undefined) {
          cancelAnimationFrame(frame);
          frame = undefined;
        }
        rendered.clear();
        resize.disconnect();
        intersection.disconnect();
        dom.removeEventListener('scroll', scheduleDeferred);
      };
      schedule();
      await pending;
      signal!.throwIfAborted();
      retained = true;
    }
    signal?.throwIfAborted();
    completed = true;
  } catch (error) {
    if (!signal?.aborted) throw error;
  } finally {
    if (!retained) await dispose(!completed || !!signal?.aborted);
  }
  if (completed && !signal?.aborted) options.onLoad?.({ success: true, data: pdf });
};
