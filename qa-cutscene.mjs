export default async function run(page, ui) {
  await page.getByRole("button", { name: "Играть" }).click();
  await page.waitForTimeout(1200);
  const state = await page.evaluate(() => ({
    stage: document.body.dataset.gameStage,
    canvases: [...document.querySelectorAll("#gameWrap canvas")].map((canvas) => ({
      id: canvas.id || "webgl",
      alpha: canvas.getContext("webgl")?.getContextAttributes()?.alpha ?? null,
      zIndex: getComputedStyle(canvas).zIndex,
      visible: getComputedStyle(canvas).display !== "none",
    })),
    overlay: document.getElementById("overlay")?.className,
  }));
  await page.screenshot({ path: "game-camera-background-play.png" });
  return state;
}
