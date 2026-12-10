import { ask, expect, expectNoSeriousAxeViolations, test } from './fixtures';

test('clicking a marker, heading, or crumb opens the fetched source section', async ({ page }) => {
  await ask(page, 'What is first-degree murder in Michigan?');
  const panel = page.getByRole('region', { name: 'Source section' });

  await page.getByRole('link', { name: 'Citation 1' }).click();
  await expect(panel.getByTestId('section-cite-key')).toHaveText('MCL 750.316');
  await expect(panel.getByTestId('section-title')).toHaveText('First-degree murder');
  await expect(panel.getByTestId('section-kind')).toHaveText('Section');
  await expect(panel.getByTestId('section-version')).toHaveText('2024-1');
  await expect(panel.getByTestId('section-text')).toHaveText(
    'A person who commits first-degree murder is guilty of a felony.',
  );

  await page.locator('#citation-2').getByRole('button', { name: /Citation 2/ }).click();
  await expect(panel.getByTestId('section-text')).toHaveText(
    'A party may move for summary disposition under this rule.',
  );

  await page.locator('#citation-1').getByRole('button', { name: 'Michigan Compiled Laws' }).click();
  await expect(panel.getByTestId('section-title')).toHaveText('Michigan Compiled Laws');
  await expect(panel.getByTestId('section-text')).toHaveText('No text available for this node.');

  await expectNoSeriousAxeViolations(page);
});

test('source panel shows error and retries when a node fetch fails', async ({ page }) => {
  let attempts = 0;
  await page.route('**/api/v1/nodes/mcl-750-316', async (route) => {
    attempts += 1;
    if (attempts === 1) {
      await route.fulfill({
        status: 503,
        contentType: 'application/problem+json',
        body: JSON.stringify({
          type: 'about:blank',
          title: 'Store unavailable',
          status: 503,
          detail: 'The legal graph store is not available.',
          code: 'store_unavailable',
        }),
      });
      return;
    }
    await route.continue();
  });

  await ask(page, 'What is first-degree murder in Michigan?');
  await page.locator('#citation-1').getByRole('button', { name: 'First-degree murder' }).click();
  const panel = page.getByRole('region', { name: 'Source section' });
  const alert = panel.getByTestId('source-error');
  await expect(alert).toBeVisible();
  await expect(alert).toContainText('Could not load this source section.');
  await alert.getByRole('button', { name: 'Retry' }).click();
  await expect(panel.getByTestId('section-cite-key')).toHaveText('MCL 750.316');
  expect(attempts).toBe(2);
});
