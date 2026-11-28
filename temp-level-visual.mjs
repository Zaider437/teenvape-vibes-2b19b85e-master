export default async function run(page, ui) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://localhost:5173/game/index.html');
  await page.waitForSelector('#overlayInner input');
  await page.locator('#overlayInner input').fill('HolidayQA');
  await page.getByRole('button', { name: 'Войти вручную' }).click();
  await page.getByRole('button', { name: 'Играть' }).click();
  await page.waitForTimeout(9000);
  const snapshot = await page.locator('#hud').innerText();
  await page.screenshot({ path: 'C:/Users/User/Downloads/newyear-level-start.png' });
  return { hud: snapshot, errors, sceneChildren: await page.locator('#gameWrap canvas').count() };
}
