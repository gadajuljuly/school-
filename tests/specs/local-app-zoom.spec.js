const { test, expect } = require("@playwright/test");
const { openWithSharedProject } = require("./helpers/local-app");

// The whole app scales with the phone's width, from the 384-point phone it
// was designed on: the layout stays the same, only larger or smaller.
test.use({ serviceWorkers: "block" });
const ME = "+972500000001";
const BASE = 384;

async function measure(page) {
  return page.evaluate(() => {
    const r = (sel) => document.querySelector(sel).getBoundingClientRect();
    const nb = r(".notebook");
    return {
      zoom: window.__appZoom,
      w: window.innerWidth, h: window.innerHeight,
      menu: r("#menuBtn").width,
      // what sticks out sideways, and the notebook within the screen
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      nbLeft: nb.left, nbRight: nb.right, nbBottom: nb.bottom,
      done: r("#doneTasksXBtn").right <= nb.right + 1
    };
  });
}

test("the same layout on every phone width: larger on a larger phone, smaller on a smaller one; tablets as they are", async ({ page }) => {
  await page.setViewportSize({ width: BASE, height: 800 });
  await openWithSharedProject(page, { phone: ME, zoom: true, sheet: { id: "p1", name: "רכבת נתניה", members: [ME], tasks: [] } });
  const base = await measure(page);
  expect(base.zoom).toBe(1); // the designed phone: just as it was

  for (const width of [320, 360, 412, 480]) {
    const height = Math.round(width * 2.1);
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.evaluate(() => window.__appZoom)).toBeCloseTo(width / BASE, 2);
    const m = await measure(page);
    expect(m.menu).toBeCloseTo(base.menu * width / BASE, 0); // icons in proportion
    expect(m.overflowX).toBeLessThanOrEqual(1); // nothing sticks out sideways
    expect(m.nbLeft).toBeGreaterThanOrEqual(0);
    expect(m.nbRight).toBeLessThanOrEqual(width + 1);
    expect(Math.abs(m.nbBottom - height)).toBeLessThanOrEqual(40); // down to the bottom, not past it
    expect(m.done).toBe(true);
  }
  // a phone close to the designed one stays as it is
  await page.setViewportSize({ width: 393, height: 850 });
  await expect.poll(() => page.evaluate(() => window.__appZoom)).toBe(1);
  // a tablet keeps its own layout
  await page.setViewportSize({ width: 800, height: 1100 });
  await expect.poll(() => page.evaluate(() => window.__appZoom)).toBe(1);
});

test("on a scaled phone a finger still draws where it touches (sketch)", async ({ page }) => {
  await page.setViewportSize({ width: 440, height: 900 });
  await openWithSharedProject(page, { phone: ME, zoom: true, sheets: [{ id: "p1", name: "בניין A", members: [ME], tasks: [] }] });
  expect(await page.evaluate(() => window.__appZoom)).toBeGreaterThan(1.1);
  await page.locator("#toolboxBtn").click(); await page.locator("#toolboxSketch").click();
  const canvas = page.locator("#sketchCanvas");
  const box = await canvas.boundingBox();
  // the pad fills its place on the screen, not more
  const parent = await page.evaluate(() => {
    const p = document.getElementById("sketchCanvas").parentNode.getBoundingClientRect();
    return { w: p.width, h: p.height };
  });
  expect(Math.abs(box.width - parent.w)).toBeLessThanOrEqual(1);
  expect(Math.abs(box.height - parent.h)).toBeLessThanOrEqual(1);

  await page.locator(".sk-tool[data-tool=pen]").click();
  const from = [100, 250], to = [220, 330];
  await page.mouse.move(box.x + from[0], box.y + from[1]);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + from[0] + (to[0] - from[0]) * i / 8, box.y + from[1] + (to[1] - from[1]) * i / 8);
  await page.mouse.up();
  // where the line's start is on the screen: under the finger
  const start = await page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((x) => x.startsWith("itask-sketch:"))));
    const el = d.els[d.els.length - 1];
    const p = el.pts ? el.pts[0] : el.a || el.p;
    const pt = Array.isArray(p) ? { x: p[0], y: p[1] } : p;
    return { x: (pt.x - d.view.x) * d.view.z, y: (pt.y - d.view.y) * d.view.z, type: el.type };
  });
  expect(Math.abs(start.x - from[0])).toBeLessThanOrEqual(6);
  expect(Math.abs(start.y - from[1])).toBeLessThanOrEqual(6);
});
