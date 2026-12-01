import { expect, test } from '@playwright/test'

test('abre la app en el celular', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('img', { name: 'GolAPPzo' }).first()).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Mis grupos' })).toBeVisible()
})
