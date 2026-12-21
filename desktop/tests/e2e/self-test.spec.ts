import { expect, test } from '@playwright/test';
test('self-test view reports passed/skipped results and saves a report without editing the photograph', async ({ page }) => {
  await page.goto('/?open='); await expect(page.getByTestId('tier-badge')).toHaveText('full');
  const before = await page.evaluate(async () => {
    // @ts-expect-error Vite test hook.
    const { host } = await import('/src/host/client.ts');
    // @ts-expect-error Vite test hook.
    const { sessionStore } = await import('/src/state/session.ts');
    const s = sessionStore.getState(); sessionStore.setState({ hello: { ...s.hello, methods: [...s.hello.methods, 'self_test'] } });
    const worker = host(), request = worker.transport.request.bind(worker.transport);
    worker.transport.request = async (method: string, ...args: unknown[]) => method === 'self_test' ? { result: { version: 1, passed: true, width: 160, height: 120, uses_user_images: false, temporary_files_removed: true,
      backend: 'fixture', entries: [{ name: 'CPU render', status: 'passed', detail: 'Generated chart OK', ms: 10 }, { name: 'GPU render', status: 'skipped', detail: 'CPU selected', ms: 0 }] }, payload: new Uint8Array() } : request(method, ...args);
    return JSON.stringify([s.selection, s.sidecar, s.undo]);
  });
  await page.keyboard.press('Control+,'); await page.getByRole('button', { name: 'Diagnostics', exact: true }).click();
  await page.getByTestId('run-self-test').click();
  await expect(page.getByTestId('self-test-controls')).toContainText('Basic render and export checks passed.');
  await expect(page.getByTestId('self-test-controls')).toContainText('CPU selected');
  const download = page.waitForEvent('download'); await page.getByRole('button', { name: 'Save report…', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('Spektra-render-self-test.json');
  expect(await page.evaluate(async () => {
    // @ts-expect-error Vite test hook.
    const { sessionStore } = await import('/src/state/session.ts'); const s = sessionStore.getState(); return JSON.stringify([s.selection, s.sidecar, s.undo]);
  })).toBe(before);
});
