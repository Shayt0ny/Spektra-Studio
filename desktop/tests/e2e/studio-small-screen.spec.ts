import { expect, test } from '@playwright/test';
import type { sessionStore } from '../../src/state/session';

for (const language of ['english', 'simplifiedChinese']) for (const scale of [100, 130]) {
  test(`small studio ${language} ${scale}% keeps tools reachable and focus preserves edits`, async ({ page }, info) => {
    await page.setViewportSize({ width: 1100, height: 680 });
    await page.addInitScript(({ language, scale }) => localStorage.setItem('ui2.settings', JSON.stringify({ language, interfaceScale: scale })), { language, scale });
    await page.goto('/?open=');
    await expect(page.getByTestId('tier-badge')).toHaveText('full');
    const recipe = () => page.evaluate(() => {
      const s = (window as unknown as { __spk: { sessionStore: typeof sessionStore } }).__spk.sessionStore.getState();
      return { selection: s.selection, sidecar: s.sidecar, undo: s.undo.length };
    });
    const before = await recipe();
    const failures = await page.evaluate(() => {
      const issues: string[] = [];
      if (document.documentElement.scrollWidth > innerWidth + 1) issues.push('window overflow');
      for (const selector of ['.workspace-header button', '.topbar-controls button', '.resource-tabs button', '.inspector-stage button']) {
        for (const el of document.querySelectorAll(selector)) {
          const b = el.getBoundingClientRect();
          if (b.width && b.height && (b.left < -1 || b.right > innerWidth + 1 || b.top < -1 || b.bottom > innerHeight + 1)) issues.push(`${selector}: ${el.textContent || el.getAttribute('title')}`);
        }
      }
      for (const el of document.querySelectorAll('.rail-scroll')) if (el.scrollWidth > el.clientWidth + 1) {
        const bounds = el.getBoundingClientRect();
        issues.push(`rail overflow ${el.clientWidth}/${el.scrollWidth}: ${Array.from(el.querySelectorAll('*')).filter(child => child.getBoundingClientRect().right > bounds.right + 1).map(child => `${child.className}: ${child.parentElement?.outerHTML.slice(0, 750)}`).slice(0, 8).join('; ')}`);
      }
      return issues;
    });
    expect(failures).toEqual([]);
    const focus = page.getByTestId('photo-focus');
    const normal = await page.locator('.centre').boundingBox();
    await focus.click();
    await expect(focus).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await page.locator('.centre').boundingBox())!.width).toBeGreaterThan(normal!.width + 300);
    expect(await recipe()).toEqual(before);
    await page.keyboard.press('Control+b');
    await expect(focus).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('film-list')).toBeVisible();
    expect(await recipe()).toEqual(before);
    await page.screenshot({ path: info.outputPath(`small-studio-${language}-${scale}.png`) });
  });
}
