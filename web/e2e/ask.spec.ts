import { fixtureKeywords } from '../src/api/fixtures/keywords';
import { expect, expectNoSeriousAxeViolations, gotoApp, test } from './fixtures';

test('empty state explains cited answers and offers keyboard-accessible examples', async ({ page }) => {
  await gotoApp(page);

  const empty = page.getByTestId('empty-state');
  await expect(empty.getByRole('heading')).toHaveText('Start with a cited question');
  await expect(empty).toContainText('answers only with citations');
  await expect(empty).toContainText('refuses questions it cannot support');

  const examples = empty.getByRole('button');
  await expect(examples).toHaveCount(3);

  // Use keyboard (Tab + Enter) rather than click.
  const input = page.getByLabel('Question', { exact: true });
  await input.focus();
  await page.keyboard.press('Tab'); // Ask button
  await page.keyboard.press('Tab'); // first example
  await expect(examples.first()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(input).toHaveValue('What is first-degree murder in Michigan?');
  await expect(input).toBeFocused();

  await expectNoSeriousAxeViolations(page);
});

test('submit sends exactly {question} and shows the pending state', async ({ page }) => {
  const bodies: unknown[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/api/v1/chat')) {
      bodies.push(request.postDataJSON());
    }
  });

  await gotoApp(page);
  await page.getByLabel('Question', { exact: true }).fill(fixtureKeywords.slowAnswer);
  await page.getByRole('button', { name: 'Ask' }).click();

  await expect(page.getByRole('button', { name: 'Asking…' })).toBeDisabled();
  await expect(page.getByTestId('answer-region')).toHaveAttribute('aria-busy', 'true');
  await expect.poll(() => bodies.length).toBe(1);
  expect(bodies[0]).toEqual({ question: fixtureKeywords.slowAnswer });

  await expect(page.getByTestId('answer')).toBeVisible();
  await expect(page.getByTestId('empty-state')).toHaveCount(0);
});
