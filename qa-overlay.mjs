export default async function run(page, ui) {
  const report = {};
  const found = await page.evaluate(() => {
    const out = [];
    document.querySelectorAll("#overlay *").forEach(el => {
      const t = (el.innerText || "").trim();
      const r = el.getBoundingClientRect();
      if (r.width > 0 && t.length < 100 && el.children.length === 0) out.push({ tag: el.tagName, id: el.id, cls: (el.className||"").toString().slice(0,50), text: t.slice(0, 60) });
    });
    return out;
  });
  report.found = found;
  return report;
}