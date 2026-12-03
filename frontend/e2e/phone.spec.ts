import { expect, test, type Page } from '@playwright/test';
import { importTeam, signUp } from './helpers';

// A small phone, like an iPhone SE. Needs the usage report CI loads for the meta threats test.
test.use({ viewport: { width: 375, height: 740 } });

const TEAM = `Incineroar @ Sitrus Berry
Ability: Intimidate
Level: 50
EVs: 252 HP / 252 SpD
Careful Nature
- Fake Out
- Flare Blitz

Flutter Mane @ Booster Energy
Ability: Protosynthesis
Level: 50
EVs: 252 SpA / 252 Spe
Timid Nature
- Moonblast
- Shadow Ball`;

/** The page is no wider than the screen, so nothing needs sideways scrolling. */
async function fitsTheScreen(page: Page): Promise<void> {
  const { page: width, screen } = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth,
    screen: document.documentElement.clientWidth,
  }));
  expect(width).toBeLessThanOrEqual(screen);
}

test('the app fits a phone screen', async ({ page }) => {
  await signUp(page, 'phone');
  await fitsTheScreen(page);

  await importTeam(page, 'A team name long enough to need the whole width', TEAM);
  await fitsTheScreen(page);

  await page.locator('button.slot', { hasText: 'Incineroar' }).click();
  await expect(page.getByRole('button', { name: 'Done' })).toBeInViewport();
  await fitsTheScreen(page);
  await page.getByRole('button', { name: 'Done' }).click();

  await page.getByRole('button', { name: 'Meta threats' }).click();
  // On phones each threat is a card, with every value inside the screen.
  const card = page.locator('table.threats tbody tr.clickable').first();
  await expect(card).toBeVisible();
  const box = (await card.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(375);
  await fitsTheScreen(page);
});
