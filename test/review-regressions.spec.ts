import { expect, test } from '@playwright/test';

async function reopenFirst(page: import('@playwright/test').Page) {
  await page.route('**/*.docx', (route) =>
    route.fulfill({
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      body: 'Office stacking fixture',
    }),
  );
  await page.goto('/test/fixtures/preview.html');
  await page.evaluate(() => customElements.whenDefined('r-preview'));
  return page.evaluate(async () => {
    for (const name of ['first', 'second']) {
      const preview = document.createElement('r-preview') as HTMLElement & {
        src: string;
        baseUrl: string;
      };
      preview.id = name;
      preview.baseUrl = `${location.origin}/test/fixtures/modern-editor.html`;
      document.body.append(preview);
      const loaded = new Promise((resolve) => preview.addEventListener('load', resolve, { once: true }));
      preview.src = `/${name}.docx`;
      await loaded;
    }
    const firstDialog = document.querySelector('.r-preview-mask')!.id;
    const first = document.querySelector('#first') as HTMLElement & { showPreview(): void };
    const loaded = new Promise((resolve) => first.addEventListener('load', resolve, { once: true }));
    first.showPreview();
    await loaded;
    return firstDialog;
  });
}

test('reopening an earlier instance brings its dialog above the later dialog', async ({ page }) => {
  const firstDialog = await reopenFirst(page);
  const topDialog = await page.evaluate(
    () => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('.r-preview-mask')?.id,
  );
  expect(topDialog).toBe(firstDialog);
});

test('Escape dismisses only one dialog after reopening an earlier instance', async ({ page }) => {
  await reopenFirst(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('.r-preview-mask:visible')).toHaveCount(1);
});

test('MIME parameters, Content-Disposition filename, and malformed percent URLs load cleanly', async ({ page }) => {
  await page.route('**/api/download*', (route) =>
    route.fulfill({
      status: 200,
      headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document; charset=utf-8',
        'content-disposition': 'attachment; filename="Q4 Report.docx"',
      },
      body: 'Office disposition fixture',
    }),
  );
  await page.route('**/100%25_bad%ZZ.pdf', async (route) => {
    const pdf = await page.request.get('/test/fixtures/pdf-two-pages.pdf');
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'application/pdf; charset=utf-8' },
      body: await pdf.body(),
    });
  });
  await page.goto('/test/fixtures/preview.html');
  await page.evaluate(() => customElements.whenDefined('r-preview'));
  await page.evaluate(async () => {
    const preview = document.createElement('r-preview') as HTMLElement & { src: string; baseUrl: string };
    preview.baseUrl = `${location.origin}/test/fixtures/modern-editor.html`;
    document.body.append(preview);
    const loaded = new Promise((resolve) => preview.addEventListener('load', resolve, { once: true }));
    preview.src = '/api/download?id=123';
    await loaded;
  });
  await expect(page.frameLocator('iframe').locator('body')).toHaveText('Q4 Report.docx:false');

  const pdfMetrics = await page.evaluate(async () => {
    const preview = document.querySelector('r-preview') as HTMLElement & { src: string };
    const loaded = new Promise((resolve) => preview.addEventListener('load', resolve, { once: true }));
    preview.src = '/100%25_bad%ZZ.pdf';
    await loaded;
    const context = document.querySelector<HTMLElement>('.r-preview-context')!;
    const pdf = document.querySelector<HTMLElement>('.r-preview-context-pdf')!;
    const close = document.querySelector<HTMLElement>('.r-preview-options-close')!;
    return {
      canvases: pdf.querySelectorAll('canvas').length,
      pdfFitsContext: pdf.getBoundingClientRect().height <= context.getBoundingClientRect().height + 1,
      closeFontSize: Number.parseFloat(getComputedStyle(close).fontSize),
    };
  });
  expect(pdfMetrics.canvases).toBe(2);
  expect(pdfMetrics.pdfFitsContext).toBe(true);
  expect(pdfMetrics.closeFontSize).toBeGreaterThanOrEqual(24);
});

test('closing a preview during loading removes the loading overlay immediately', async ({ page }) => {
  await page.route('**/pending.docx', async () => {
    // Intentionally keep the request pending until aborted by closePreview.
  });
  await page.goto('/test/fixtures/preview.html');
  await page.evaluate(() => customElements.whenDefined('r-preview'));
  await page.evaluate(() => {
    const preview = document.createElement('r-preview') as HTMLElement & { src: string; closePreview(): void };
    document.body.append(preview);
    preview.src = '/pending.docx';
    preview.closePreview();
  });
  await expect(page.locator('.r-preview-loading')).toHaveCount(0);
});

test('PDF viewer header updates zoom bounds and hides controls on malformed PDF errors', async ({ page }) => {
  await page.route('**/broken.pdf', (route) =>
    route.fulfill({ status: 200, contentType: 'application/pdf', body: 'not-a-pdf' }),
  );
  await page.goto('/test/fixtures/preview.html');
  await page.evaluate(() => customElements.whenDefined('r-preview'));
  await page.evaluate(async () => {
    const preview = document.createElement('r-preview') as HTMLElement & { src: string };
    document.body.append(preview);
    const loaded = new Promise((resolve) => preview.addEventListener('load', resolve, { once: true }));
    preview.src = '/test/fixtures/pdf-two-pages.pdf';
    await loaded;
  });

  await expect(page.locator('.r-preview-header-title')).toHaveText('pdf-two-pages.pdf');
  await expect(page.locator('.r-preview-page-indicator')).toHaveText('1 / 2');
  const zoomIn = page.getByRole('button', { name: 'Zoom in' });
  const zoomOut = page.getByRole('button', { name: 'Zoom out' });
  const resetZoom = page.getByRole('button', { name: 'Reset zoom' });

  for (let i = 0; i < 4; i++) await zoomIn.click();
  await expect(resetZoom).toHaveText('200%');
  await expect(zoomIn).toBeDisabled();
  await resetZoom.click();
  await expect(resetZoom).toHaveText('100%');
  for (let i = 0; i < 2; i++) await zoomOut.click();
  await expect(resetZoom).toHaveText('50%');
  await expect(zoomOut).toBeDisabled();

  await page.evaluate(async () => {
    const preview = document.querySelector('r-preview') as HTMLElement & { src: string };
    const errored = new Promise((resolve) => preview.addEventListener('error', resolve, { once: true }));
    preview.src = '/broken.pdf';
    await errored;
  });
  await expect(page.locator('.r-preview-header-controls')).toBeHidden();
  await expect(page.locator('.r-preview-error')).toBeVisible();
});

test('inline display embeds inside the element and respects toolbar, downloadable, and text-layer attributes', async ({
  page,
}) => {
  await page.goto('/test/fixtures/preview.html');
  await page.evaluate(async () => {
    await customElements.whenDefined('r-preview');
    const host = document.createElement('div');
    host.style.cssText = 'width:600px;height:480px;';
    const preview = document.createElement('r-preview') as HTMLElement & {
      src: string;
      display: 'modal' | 'inline';
      downloadable: boolean;
      toolbar: boolean;
      textLayer: boolean;
    };
    preview.display = 'inline';
    preview.downloadable = false;
    host.append(preview);
    document.body.append(host);
    const loaded = new Promise((resolve) => preview.addEventListener('load', resolve, { once: true }));
    preview.src = '/test/fixtures/pdf-two-pages.pdf';
    await loaded;
  });

  await expect(page.locator('r-preview > .r-preview-mask.r-preview-inline')).toHaveCount(1);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Close preview' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Download file' })).toBeHidden();
  await expect(page.locator('.r-preview-pdf-text-layer').first()).toContainText('Offline PDF');

  await page.evaluate(() => {
    const preview = document.querySelector('r-preview') as HTMLElement & { toolbar: boolean; downloadable: boolean };
    preview.toolbar = false;
  });
  await expect(page.locator('.r-preview-options')).toBeHidden();

  await page.evaluate(async () => {
    const preview = document.querySelector('r-preview') as HTMLElement & { textLayer: boolean; toolbar: boolean };
    preview.toolbar = true;
    const loaded = new Promise((resolve) => preview.addEventListener('load', resolve, { once: true }));
    preview.textLayer = false;
    await loaded;
  });
  await expect(page.locator('.r-preview-options')).toBeVisible();
  await expect(page.locator('.r-preview-pdf-text-layer')).toHaveCount(0);
  await expect(page.locator('canvas')).toHaveCount(2);
});

test('eager PDF zoom updates text-layer scale and switching modal to inline detaches Escape listener', async ({
  page,
}) => {
  await page.goto('/test/fixtures/preview.html');
  await page.evaluate(async () => {
    await customElements.whenDefined('r-preview');
    const preview = document.createElement('r-preview') as HTMLElement & { src: string };
    document.body.append(preview);
    const loaded = new Promise((resolve) => preview.addEventListener('load', resolve, { once: true }));
    preview.src = '/test/fixtures/pdf-two-pages.pdf';
    await loaded;
  });

  const beforeScale = await page
    .locator('.r-preview-pdf-text-layer')
    .first()
    .evaluate((el) => Number(el.style.getPropertyValue('--total-scale-factor')));
  await page.getByRole('button', { name: 'Zoom in' }).click();
  const afterScale = await page
    .locator('.r-preview-pdf-text-layer')
    .first()
    .evaluate((el) => Number(el.style.getPropertyValue('--total-scale-factor')));
  expect(afterScale).toBeCloseTo(beforeScale * 1.25, 3);

  await page.evaluate(async () => {
    const preview = document.querySelector('r-preview') as HTMLElement & { display: 'modal' | 'inline' };
    const loaded = new Promise((resolve) => preview.addEventListener('load', resolve, { once: true }));
    preview.display = 'inline';
    await loaded;
  });
  await page.keyboard.press('Escape');
  await expect(page.locator('r-preview > .r-preview-mask.r-preview-inline')).toBeVisible();
});
