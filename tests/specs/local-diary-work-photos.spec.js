const { test, expect } = require("@playwright/test");
const { openWithSharedProject } = require("./helpers/local-app");

// The diary's "תיאור העבודות": each line can have several pictures / files -
// from the gallery several at once, from the camera one more each time - each
// removable on its own; the diary's page and its PDF show them all.
test.use({ viewport: { width: 390, height: 800 }, serviceWorkers: "block" });

const ME = "+972500000001";
const pad = (n) => String(n).padStart(2, "0");
const today = (() => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; })();
const work = (page) => page.evaluate((d) => window.__backend.tables.shared_projects[0].data.siteLogs.find((l) => l.date === d).works[0], today);

async function png(page, color) {
  const b64 = await page.evaluate((c) => { const k = document.createElement("canvas"); k.width = 40; k.height = 30; const g = k.getContext("2d"); g.fillStyle = c; g.fillRect(0, 0, 40, 30); return k.toDataURL("image/png").split(",")[1]; }, color);
  return Buffer.from(b64, "base64");
}

test("a work line takes several pictures; each can be removed; old single-picture lines still show", async ({ page }) => {
  const old = { id: "L1", date: today, works: [{ id: "w0", text: "ישן: יציקה", attachment: { name: "a.png", path: "p1/x/a.png", url: "about:blank#a", type: "image/png" } }] };
  await openWithSharedProject(page, { phone: ME, sheet: { id: "p1", name: "בניין A", members: [ME], tasks: [], siteLogs: [old] } });
  await page.locator("#calendarFabBtn").click();
  await page.locator("#siteLogWorksBtn").click();
  const entry = page.locator("#siteLogWorksList .site-log-work-entry").first();
  // the old line: its picture, and the buttons to add more
  await expect(entry.locator(".site-log-work-attachment-preview")).toHaveCount(1);
  await expect(entry.locator(".site-log-work-attach-btn")).toHaveCount(2);
  // two more at once from the gallery
  await page.locator("#siteLogWorksList .site-log-work-entry").first().locator(".site-log-work-attach-btn").nth(1).click();
  await page.locator("#siteLogWorksFileInput").setInputFiles([
    { name: "b.png", mimeType: "image/png", buffer: await png(page, "#f00") },
    { name: "c.png", mimeType: "image/png", buffer: await png(page, "#0f0") },
  ]);
  await expect(entry.locator(".site-log-work-attachment-preview")).toHaveCount(3);
  // one more from the camera
  await entry.locator(".site-log-work-attach-btn").first().click();
  await page.locator("#siteLogWorksCameraInput").setInputFiles({ name: "d.png", mimeType: "image/png", buffer: await png(page, "#00f") });
  await expect(entry.locator(".site-log-work-attachment-preview")).toHaveCount(4);
  await expect.poll(async () => { const w = await work(page); return [w.attachment && w.attachment.name, (w.attachments || []).map((a) => a.name)]; })
    .toEqual(["a.png", ["b.png", "c.png", "d.png"]]);
  // remove the first: the next one takes its place (older app versions read .attachment)
  await entry.locator(".site-log-work-attachment-remove").first().click();
  await expect(entry.locator(".site-log-work-attachment-preview")).toHaveCount(3);
  await expect.poll(async () => { const w = await work(page); return [w.attachment && w.attachment.name, (w.attachments || []).map((a) => a.name)]; })
    .toEqual(["b.png", ["c.png", "d.png"]]);
  // the diary's page shows all three
  await page.locator("#siteLogWorksBackBtn").click();
  await expect(page.locator('[data-doc="siteLogWorksBtn"] .pdf-doc-work-row-image')).toHaveCount(3);
});
