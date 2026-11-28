import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { fixtureKeywords } from '../src/api/fixtures/handlers';

async function ask(page: Page, question: string) {
  await page.goto('/');
  await page.getByLabel('Question').fill(question);
  await page.getByRole('button', { name: 'Ask' }).click();
}

async function expectNoSeriousAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = results.violations.filter(
    (violation) => violation.impact === 'serious' || violation.impact === 'critical',
  );
  expect(
    serious.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.html).join(', ')}`),
  ).toEqual([]);
}

test('answered reply has linked markers, fetched breadcrumbs, and a leaf version tag', async ({ page }) => {
  const nodeRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/v1/nodes/')) {
      nodeRequests.push(request.url());
    }
  });

  await ask(page, 'What is first-degree murder in Michigan?');

  await expect(page.getByTestId('answer-text')).toContainText('[1]');
  await expect(page.getByRole('link', { name: 'Citation 1' })).toHaveAttribute('href', '#citation-1');

  const citation = page.locator('#citation-1');
  await expect(citation).toContainText('Michigan Compiled Laws');
  await expect(citation).toContainText('Crimes');
  await expect(citation).toContainText('First-degree murder');
  await expect(citation.getByTestId('version-tag-1')).toHaveText(/Version 2024-1/);
  await expect.poll(() => nodeRequests.length).toBe(6);

  await expectNoSeriousAxeViolations(page);
});

test('refusal renders as a non-error state', async ({ page }) => {
  await ask(page, fixtureKeywords.noCitedPath);

  await expect(page.getByTestId('refusal')).toContainText('No cited path');
  await expect(page.getByTestId('error')).toHaveCount(0);
  await expect(page.getByTestId('answer')).toHaveCount(0);

  await expectNoSeriousAxeViolations(page);
});

test('error view is accessible', async ({ page }) => {
  await ask(page, fixtureKeywords.validation);

  await expect(page.getByTestId('error')).toContainText('Invalid request');
  await expectNoSeriousAxeViolations(page);
});
