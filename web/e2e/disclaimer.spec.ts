import { DISCLAIMER_NOTICE } from '../src/api/disclaimer';
import { fixtureKeywords } from '../src/api/fixtures/keywords';
import { ask, expect, expectNoSeriousAxeViolations, gotoApp, test } from './fixtures';

const ACK = {
  disclaimer: DISCLAIMER_NOTICE,
  disclaimer_version: '2026-12-09.1',
  acknowledged: false,
  acknowledged_at: null,
};

test('shows the persistent notice once as a labelled region', async ({ page }) => {
  await gotoApp(page);

  const banner = page.getByRole('region', { name: 'Legal information notice' });
  await expect(banner).toContainText(DISCLAIMER_NOTICE);
  await expect(page.getByText(DISCLAIMER_NOTICE)).toHaveCount(1);
  await expectNoSeriousAxeViolations(page);
});

test('blocks asking until acknowledged and remembers the acknowledgement', async ({ page }) => {
  let acked = false;
  let puts = 0;
  await page.route('**/api/v1/acknowledgement', async (route) => {
    const method = route.request().method();
    if (method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ...ACK, acknowledged: acked, acknowledged_at: acked ? '2026-12-09T12:00:00Z' : null }),
      });
      return;
    }
    if (method === 'PUT') {
      puts += 1;
      acked = true;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ...ACK, acknowledged: true, acknowledged_at: '2026-12-09T12:00:00Z' }),
      });
      return;
    }
    await route.continue();
  });

  await page.goto('/');

  const input = page.getByLabel('Question', { exact: true });
  const askButton = page.getByRole('button', { name: 'Ask' });
  const examples = page.getByTestId('empty-state').getByRole('button');

  await expect(input).toBeDisabled();
  await expect(askButton).toBeDisabled();
  await expect(examples).toHaveCount(3);
  for (let index = 0; index < 3; index += 1) {
    await expect(examples.nth(index)).toBeDisabled();
  }
  await expectNoSeriousAxeViolations(page);

  // Keyboard only: tab to the ack button and activate with Enter.
  await page.keyboard.press('Tab'); // input (disabled but may be tabbable in some browsers) - focus may land on ack
  // Ensure we reach the ack button via keyboard.
  for (let i = 0; i < 6; i++) {
    const focused = await page.getByRole('button', { name: 'I understand' }).evaluate(
      (el) => el === document.activeElement,
    );
    if (focused) break;
    await page.keyboard.press('Tab');
  }
  await expect(page.getByRole('button', { name: 'I understand' })).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(input).toBeEnabled();
  await expect(input).toBeFocused();
  await expect(askButton).toBeEnabled();
  await expect(page.getByTestId('ack-gate')).toHaveCount(0);
  expect(puts).toBe(1);

  await page.reload();
  await expect(input).toBeEnabled();
  await expect(page.getByTestId('ack-gate')).toHaveCount(0);
  await expectNoSeriousAxeViolations(page);
});

test('428 on chat re-gates and keeps the question', async ({ page }) => {
  let acked = true;
  await page.route('**/api/v1/acknowledgement', async (route) => {
    const method = route.request().method();
    if (method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ...ACK, acknowledged: acked, acknowledged_at: acked ? '2026-12-09T12:00:00Z' : null }),
      });
      return;
    }
    await route.continue();
  });
  await page.route('**/api/v1/chat', async (route) => {
    acked = false;
    await route.fulfill({
      status: 428,
      contentType: 'application/problem+json',
      body: JSON.stringify({
        type: 'about:blank',
        title: 'Acknowledgement required',
        status: 428,
        detail: 'The current disclaimer version must be acknowledged before asking a question.',
        code: 'acknowledgement_required',
      }),
    });
  });

  await page.goto('/');
  await expect(page.getByLabel('Question', { exact: true })).toBeEnabled();
  await page.getByLabel('Question', { exact: true }).fill('What is first-degree murder in Michigan?');
  await page.getByRole('button', { name: 'Ask' }).click();

  await expect(page.getByTestId('ack-gate')).toBeVisible();
  await expect(page.getByLabel('Question', { exact: true })).toHaveValue('What is first-degree murder in Michigan?');
  await expect(page.getByTestId('error')).toHaveCount(0);
  await expect(page.getByTestId('ack-message')).toContainText('Please acknowledge the notice');
});

test('renders the server disclaimer beneath an answer, not inside the answer text', async ({ page }) => {
  await ask(page, fixtureKeywords.answered);

  await expect(page.getByTestId('answer').getByTestId('disclaimer')).toHaveText(DISCLAIMER_NOTICE);
  await expect(page.getByTestId('answer-text')).not.toContainText(DISCLAIMER_NOTICE);
  await expectNoSeriousAxeViolations(page);
});

test('renders the server disclaimer beneath a refusal', async ({ page }) => {
  await ask(page, fixtureKeywords.noCitedPath);

  await expect(page.getByTestId('refusal')).toBeVisible();
  await expect(page.getByTestId('disclaimer')).toHaveText(DISCLAIMER_NOTICE);
  await expect(page.getByTestId('answer')).toHaveCount(0);
  await expectNoSeriousAxeViolations(page);
});

test('a response missing its disclaimer is a contract error, never an answer', async ({ page }) => {
  await ask(page, fixtureKeywords.missingDisclaimer);

  await expect(page.getByTestId('error')).toContainText('Chat response is missing its disclaimer');
  await expect(page.getByTestId('answer')).toHaveCount(0);
  await expectNoSeriousAxeViolations(page);
});

test('reflows at 320px without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await gotoApp(page);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(page.getByTestId('disclaimer-banner')).toBeVisible();
  await expectNoSeriousAxeViolations(page);
});
