import { expect, test } from '@playwright/test';

// The launch check against a fake release (?update=1): prompt, download, relaunch, then up to date.
test('a new release is offered on launch, installs and relaunches', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('auxiox-split.ui')) localStorage.setItem('auxiox-split.ui', JSON.stringify({ state: { onboarded: true }, version: 0 }));
  });
  await page.goto('/?boot=0&update=1#/separate');

  const prompt = page.getByRole('dialog', { name: 'Auxiox Split 0.1.1 is ready to install' });
  await expect(prompt).toBeVisible({ timeout: 10_000 });
  await expect(prompt.getByText("What's new")).toBeVisible();

  await prompt.getByRole('button', { name: 'Install and restart' }).click();
  await expect(prompt.getByRole('progressbar')).toBeVisible();

  // The mock relaunch reloads the page; the next check finds nothing newer.
  await page.waitForEvent('load', { timeout: 15_000 });
  await page.goto('/?boot=0&update=1#/settings');
  await page.getByRole('button', { name: 'Check now' }).click();
  await expect(page.getByText('You have the latest version.')).toBeVisible();
});

test('"Skip this version" keeps the launch prompt quiet for that release', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('auxiox-split.ui')) localStorage.setItem('auxiox-split.ui', JSON.stringify({ state: { onboarded: true }, version: 0 }));
  });
  await page.goto('/?boot=0&update=1#/separate');
  const prompt = page.getByRole('dialog', { name: 'Auxiox Split 0.1.1 is ready to install' });
  await prompt.getByRole('button', { name: 'Skip this version' }).click();
  await expect(prompt).toBeHidden();

  await page.reload();
  await page.waitForTimeout(4_000);
  await expect(prompt).toBeHidden();
  // Still reachable by hand.
  await page.getByRole('button', { name: 'Update to 0.1.1' }).click();
  await expect(prompt).toBeVisible();
});
