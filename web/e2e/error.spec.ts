import { fixtureKeywords } from '../src/api/fixtures/keywords';
import {
  ask,
  chatRequestPath,
  expect,
  expectNoSeriousAxeViolations,
  test,
} from './fixtures';

test('504 answer_timeout is retryable and re-asks the same question', async ({ page }) => {
  const bodies: unknown[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/api/v1/chat')) {
      bodies.push(request.postDataJSON());
    }
  });

  await ask(page, fixtureKeywords.answerTimeout);
  const error = page.getByTestId('error');
  await expect(error).toContainText('The answer took too long. Please try again.');
  await expect(error.getByRole('button', { name: 'Retry' })).toBeVisible();
  await expectNoSeriousAxeViolations(page);

  await error.getByRole('button', { name: 'Retry' }).click();
  await expect(error).toBeVisible();
  await expect.poll(() => bodies.length).toBe(2);
  expect(bodies).toEqual([
    { question: fixtureKeywords.answerTimeout },
    { question: fixtureKeywords.answerTimeout },
  ]);
  await expect(page.getByTestId('answer-region')).toContainText(fixtureKeywords.answerTimeout);
});

test('429 keeps the generic retry message', async ({ page }) => {
  await ask(page, fixtureKeywords.rateLimited);
  const error = page.getByTestId('error');
  await expect(error).toContainText('Too many requests. Please wait a moment and try again.');
  await expect(error).not.toContainText('must not leak');
  await expect(error.getByRole('button', { name: 'Retry' })).toBeVisible();
});

test('network failure has its own retryable error state', async ({ page }) => {
  await ask(page, fixtureKeywords.networkFailure);
  const error = page.getByTestId('error');
  await expect(error).toContainText(
    "Can't reach the chat service. Check your connection and try again.",
  );
  await expect(error).toHaveAttribute('role', 'alert');
  await expect(error.getByRole('button', { name: 'Retry' })).toBeVisible();
});

test('an aborted chat request shows the network error state', async ({ page }) => {
  await page.addInitScript((requestPath) => {
    const originalFetch = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes(requestPath)) {
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      return originalFetch(input, init);
    };
  }, chatRequestPath);

  await ask(page, 'aborted request');
  await expect(page.getByTestId('error')).toContainText("Can't reach the chat service.");
});

test('contract violations are errors, never answers', async ({ page }) => {
  await ask(page, fixtureKeywords.emptyCitations);
  await expect(page.getByTestId('error')).toContainText('Answered response has no citations');
  await expect(page.getByTestId('answer')).toHaveCount(0);
  await expectNoSeriousAxeViolations(page);
});
