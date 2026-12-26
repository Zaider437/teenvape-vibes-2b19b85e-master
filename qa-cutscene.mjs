export default async function run(page, ui) {
  const res = {};
  await page.waitForTimeout(1500);
  res.videoEl = await page.evaluate(() => {
    const v = document.getElementById("cutsceneVideo");
    if (!v) return null;
    return { src: v.currentSrc || v.src, readyState: v.readyState, paused: v.paused, visible: v.style.display, error: v.error ? v.error.code : null };
  });
  res.overlay = await page.evaluate(() => {
    const o = document.getElementById("overlay");
    return o ? { display: getComputedStyle(o).display, inner: o.innerText.slice(0, 200) } : null;
  });
  await page.screenshot({ path: "qa-cutscene.png" });
  return res;
}
