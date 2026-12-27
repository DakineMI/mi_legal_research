import { ask, expect, expectNoSeriousAxeViolations, test } from './fixtures';

test('markers link 1:1 to citations and breadcrumbs show leaf version tags', async ({ page }) => {
  await ask(page, 'What is first-degree murder in Michigan?');

  await expect(page.getByTestId('answer-text')).toContainText('[1]');
  await expect(page.getByTestId('answer-text')).toContainText('[2]');
  await expect(page.getByRole('link', { name: 'Citation 1' })).toHaveAttribute('href', '#citation-1');
  await expect(page.getByRole('link', { name: 'Citation 2' })).toHaveAttribute('href', '#citation-2');

  const first = page.locator('#citation-1');
  await expect(first).toContainText('Michigan Compiled Laws');
  await expect(first).toContainText('Crimes');
  await expect(first).toContainText('First-degree murder');
  await expect(first.getByTestId('version-tag-1')).toHaveText(/Version 2024-1/);

  const second = page.locator('#citation-2');
  await expect(second).toContainText('Michigan Court Rules');
  await expect(second).toContainText('Civil Procedure');
  await expect(second.getByTestId('version-tag-2')).toHaveText(/Version 2023-2/);

  await expectNoSeriousAxeViolations(page);
});

test('fetches one GET /nodes/{id} per breadcrumb', async ({ page }) => {
  const nodeRequests: string[] = [];
  page.on('request', (request) => {
    const pathname = new URL(request.url()).pathname;
    if (request.method() === 'GET' && /^\/api\/v1\/nodes\/[^/]+$/.test(pathname)) {
      nodeRequests.push(pathname);
    }
  });

  await ask(page, 'What is first-degree murder in Michigan?');
  await expect(page.getByTestId('version-tag-1')).toHaveText(/Version 2024-1/);
  await expect.poll(() => nodeRequests.length).toBe(6);
  expect([...nodeRequests].sort()).toEqual(
    [
      '/api/v1/nodes/mcl-corpus',
      '/api/v1/nodes/mcl-ch-750',
      '/api/v1/nodes/mcl-750-316',
      '/api/v1/nodes/mcr-corpus',
      '/api/v1/nodes/mcr-2',
      '/api/v1/nodes/mcr-2-116',
    ].sort(),
  );
});
