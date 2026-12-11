import { expect, test } from '@playwright/test';

// Main flow against the mock engine: drop → separate → results.
test('drop a song, separate it, audition the stems', async ({ page }) => {
  await page.goto('/?boot=0&speed=0.05#/separate');

  // First run offers the recommended preset's models; skip for now.
  await page.getByRole('button', { name: 'Choose later' }).click();

  const dt = await page.evaluateHandle(() => {
    const d = new DataTransfer();
    d.items.add(new File(['RIFF'], 'Test Song.wav', { type: 'audio/wav' }));
    d.items.add(new File(['x'], 'notes.txt', { type: 'text/plain' }));
    return d;
  });
  await page.dispatchEvent('body', 'dragenter', { dataTransfer: dt });
  await page.dispatchEvent('body', 'drop', { dataTransfer: dt });

  await expect(page.getByText('1 song ready')).toBeVisible();
  await expect(page.getByText(/Skipped 1 file/)).toBeVisible();

  await page.getByRole('radio', { name: /^2 stems/ }).click();
  await page.getByRole('radio', { name: 'Fast: Vocals / Instrumental' }).click();
  await expect(page.getByRole('heading', { name: 'Vocals / Instrumental', level: 3 })).toBeVisible();
  await page.getByRole('button', { name: 'Separate 1 song' }).click();

  const audition = page.getByRole('button', { name: 'Audition' });
  await expect(audition).toBeVisible({ timeout: 30_000 });
  await audition.click();

  await expect(page.getByRole('heading', { name: 'Test Song' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Solo Vocals/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Solo Instrumental/ })).toBeVisible();

  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
});

test('a crashed engine shows the error state and recovers on restart', async ({ page }) => {
  await page.goto('/?crash=1&boot=0#/separate');
  await expect(page.getByRole('alert')).toContainText("didn't start");
  await page.getByRole('button', { name: 'Restart engine' }).click();
  await expect(page.getByRole('status')).toContainText('Ready');
});
