import { expect, test } from '@playwright/test';
test('frozen export remains alive when hidden and offers read-only browsing, details and cancellation', async ({ page }) => {
  await page.goto('/?open='); await expect(page.getByTestId('tier-badge')).toHaveText('full');
  await page.evaluate(async () => {
    // @ts-expect-error Vite test hook.
    const { host } = await import('/src/host/client.ts');
    const transport = host().transport, request = transport.request.bind(transport);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    (window as unknown as { releaseExport(): void }).releaseExport = release;
    transport.request = async (method: string, ...args: unknown[]) => {
      if (method === 'export_frame') await gate;
      return request(method, ...args);
    };
  });
  await page.getByTestId('export-button').click(); await page.getByTestId('export-run').click();
  await expect(page.getByTestId('hide-export')).toBeVisible(); await page.getByTestId('hide-export').click();
  await expect(page.getByTestId('export-page')).toHaveCount(0);
  await expect(page.getByTestId('export-task-status')).toContainText('Exporting');
  await page.getByTestId('library-button').click(); await expect(page.getByTestId('export-cached-browsing')).toBeVisible();
  await page.getByTestId('export-task-status').getByRole('button', { name: 'Details', exact: true }).click();
  await expect(page.getByTestId('lighttable')).toHaveCount(0); await expect(page.getByTestId('export-page')).toBeVisible();
  await page.getByTestId('hide-export').click();
  await page.getByTestId('export-task-status').getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(page.getByTestId('export-task-status')).toContainText('Stopping');
  await page.evaluate(() => (window as unknown as { releaseExport(): void }).releaseExport());
  await expect(page.getByTestId('export-task-status')).toContainText('Export stopped');
  await expect(page.getByTestId('open-button')).toBeEnabled();
});
