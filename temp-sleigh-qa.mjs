export default async function run(page, ui) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://localhost:5173/game/index.html');
  await page.waitForSelector('#overlayInner input', { timeout: 15000 });
  await page.locator('#overlayInner input').fill('HolidayQA');
  await page.getByRole('button', { name: 'Войти вручную' }).click();
  await page.getByRole('button', { name: 'Играть' }).click();
  await page.waitForFunction(() => {
    const video = document.querySelector('#cutsceneVideo');
    return !video || video.style.display === 'none';
  }, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const videoState = await page.locator('#cutsceneVideo').evaluate((v) => ({ display: v.style.display, time: v.currentTime, duration: v.duration } )).catch(() => null);
  await page.screenshot({ path: 'C:/Users/User/Downloads/newyear-sleigh-qa.png' });
  return { hud: await page.locator('#hud').innerText().catch(() => ''), errors, videoState, canvasCount: await page.locator('#gameWrap canvas').count() };
}
