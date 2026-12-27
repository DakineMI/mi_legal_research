import { fixtureKeywords } from '../src/api/fixtures/keywords';
import { ask, expect, expectNoSeriousAxeViolations, test } from './fixtures';

for (const [question, label] of [
  [fixtureKeywords.noCitedPath, 'No cited path'],
  [fixtureKeywords.outOfScope, 'Out of scope'],
] as const) {
  test(`${label} refusal is a non-error outcome`, async ({ page }) => {
    await ask(page, question);

    const refusal = page.getByTestId('refusal');
    await expect(refusal).toContainText(label);
    await expect(page.getByTestId('error')).toHaveCount(0);
    await expect(page.getByTestId('answer')).toHaveCount(0);
    await expect(refusal).toHaveAttribute('role', 'status');

    await expectNoSeriousAxeViolations(page);
  });
}

test('renders the server refusal message exactly', async ({ page }) => {
  await ask(page, fixtureKeywords.unusualRefusal);

  await expect(page.getByTestId('refusal')).toContainText('⟦ Verbatim: 117% ✳ — no rewrite! ⟧');
  await expect(page.getByTestId('error')).toHaveCount(0);
});
