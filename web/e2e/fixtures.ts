import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect as baseExpect, test as baseTest, type Page } from '@playwright/test';
import { parse } from 'yaml';

export const expect = baseExpect;

export const test = baseTest.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('console', (message) => {
        if (message.type() !== 'error') {
          return;
        }
        const text = message.text();
        // Browsers log HTTP failures and blocked requests themselves; those are
        // not application console errors. Everything else must be empty.
        if (!text.startsWith('Failed to load resource:')) {
          errors.push(`console.error: ${text}`);
        }
      });
      page.on('pageerror', (error) => {
        errors.push(`pageerror: ${error.message}`);
      });
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

export async function ask(page: Page, question: string) {
  await page.goto('/');
  await page.getByLabel('Question', { exact: true }).fill(question);
  await page.getByRole('button', { name: 'Ask' }).click();
}

export async function expectNoSeriousAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .analyze();
  const serious = results.violations.filter(
    (violation) => violation.impact === 'serious' || violation.impact === 'critical',
  );
  expect(
    serious.map(
      (violation) => `${violation.id}: ${violation.nodes.map((node) => node.html).join(', ')}`,
    ),
  ).toEqual([]);
}

interface SpecForRoutes {
  servers: { url: string }[];
  paths: Record<string, { post?: { operationId?: string } }>;
}

function loadSpec(): SpecForRoutes {
  const candidates = [
    resolve(process.cwd(), '..', 'docs/api/chat-v1.openapi.yaml'),
    resolve(process.cwd(), 'docs/api/chat-v1.openapi.yaml'),
  ];
  const path = candidates.find((candidate) => {
    try {
      readFileSync(candidate);
      return true;
    } catch {
      return false;
    }
  });
  if (!path) {
    throw new Error('Cannot find docs/api/chat-v1.openapi.yaml');
  }
  return parse(readFileSync(path, 'utf8')) as SpecForRoutes;
}

const spec = loadSpec();
const chatPath = Object.entries(spec.paths).find(([, item]) => item.post?.operationId === 'postChat')?.[0];
if (!chatPath) {
  throw new Error('Spec has no postChat operation');
}

/** Chat request path derived from the spec, not a hand-written route. */
export const chatRequestPath = `${spec.servers[0].url}${chatPath}`;
