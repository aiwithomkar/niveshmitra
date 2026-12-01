import { expect, test } from '@playwright/test';

test('an eligible fictional fund reaches the portfolio after purchase review', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try an example' }).click();
  await page.getByPlaceholder('Your first name').fill('Demo Investor');
  await page.getByRole('button', { name: 'Build my persona' }).click();
  await page.locator('input[name="portfolio-approach"]').first().check();
  await page.getByRole('button', { name: /Confirm persona/ }).click();
  await page.getByRole('button', { name: /^Buy Demo/ }).first().click();
  const order = page.getByRole('dialog');
  await order.getByRole('spinbutton').fill('500');
  await order.getByRole('button', { name: /Add to cart/ }).click();
  await page.getByRole('button', { name: /Your cart/ }).first().click();
  await page.getByRole('button', { name: 'Review purchase' }).click();
  await page.getByRole('button', { name: 'Confirm purchase' }).click();
  await page.getByRole('button', { name: /Your portfolio/ }).first().click();
  await expect(page.getByText(/Demo .* Fund/).first()).toBeVisible();
});
