// Flow tests: the file is named after the flow (openspec/specs/flows/topup), each test after one of its scenarios.
// A rule's scenarios carry the rule's id. tools/kit/trace.mjs checks both.
import { expect, test } from '@playwright/test';

test('Payment succeeds', async ({ page }) => {
  await page.goto('/settings/credits?topup=1');
  await page.getByTestId('topup-amount').fill('10');
  await page.getByTestId('topup-submit').click();   // the fake payment provider approves
  await expect(page.getByTestId('topup-done')).toBeVisible();
});

test('Payment is declined', async ({ page }) => {
  await page.route('**/api/topup', (r) => r.fulfill({ status: 402, body: '{"error":"declined"}' }));
  await page.goto('/settings/credits?topup=1');
  await page.getByTestId('topup-amount').fill('10');
  await page.getByTestId('topup-submit').click();
  await expect(page.getByTestId('topup-retry')).toBeVisible();
});

test('POL-CREDIT-001 An amount that is not a multiple of 10', async ({ page }) => {
  await page.goto('/settings/credits?topup=1');
  await page.getByTestId('topup-amount').fill('15');
  await expect(page.getByTestId('topup-submit')).toBeDisabled();
  await expect(page.getByText('Buy in steps of 10')).toBeVisible();
});

test('POL-CREDIT-001 An amount over the maximum', async ({ page }) => {
  await page.goto('/settings/credits?topup=1');
  await page.getByTestId('topup-amount').fill('1010');
  await expect(page.getByTestId('topup-submit')).toBeDisabled();
});
