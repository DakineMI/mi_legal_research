import { DISCLAIMER_ACK_KEY, DISCLAIMER_NOTICE } from '../src/api/disclaimer';
import { fixtureKeywords } from '../src/api/fixtures/keywords';
import { ask, expect, expectNoSeriousAxeViolations, gotoApp, test } from './fixtures';

test('shows the persistent notice once as a labelled region', async ({ page }) => {
  await gotoApp(page);

  const banner = page.getByRole('region', { name: 'Legal information notice' });
  await expect(banner).toContainText(DISCLAIMER_NOTICE);
  await expect(page.getByText(DISCLAIMER_NOTICE)).toHaveCount(1);
  await expectNoSeriousAxeViolations(page);
});

test('blocks asking until acknowledged and remembers the acknowledgement', async ({ page }) => {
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

  await page.getByRole('button', { name: 'I understand' }).click();
  await expect(input).toBeEnabled();
  await expect(input).toBeFocused();
  await expect(askButton).toBeEnabled();
  await expect(page.getByTestId('ack-gate')).toHaveCount(0);
  await expect
    .poll(() => page.evaluate((key) => window.localStorage.getItem(key), DISCLAIMER_ACK_KEY))
    .toBe('true');

  await page.reload();
  await expect(input).toBeEnabled();
  await expect(page.getByTestId('ack-gate')).toHaveCount(0);
  await expectNoSeriousAxeViolations(page);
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
