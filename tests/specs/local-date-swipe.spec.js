// Swiping along the top row moves the day: a short, slanted swipe - even
// one starting right on the date - still counts.
const { test, expect } = require("@playwright/test");
const { openLocalApp } = require("./helpers/local-app");

test.use({ hasTouch: true });

async function swipe(page, selector, dx, dy) {
  await page.evaluate(({ selector, dx, dy }) => {
    const el = document.querySelector(selector);
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const t = (cx, cy) => new Touch({ identifier: 1, target: el, clientX: cx, clientY: cy });
    el.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: [t(x, y)], changedTouches: [t(x, y)] }));
    el.dispatchEvent(new TouchEvent("touchend", { bubbles: true, touches: [], changedTouches: [t(x + dx, y + dy)] }));
  }, { selector, dx, dy });
}

test("a short slanted swipe on the date itself moves the day both ways", async ({ page }) => {
  await openLocalApp(page);
  const before = await page.locator("#dateInput").inputValue();
  const shift = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  await swipe(page, "#dateInput", 45, 30);
  await expect(page.locator("#dateInput")).toHaveValue(shift(before, 1));
  await expect(page.locator("#weekdayLabel")).not.toHaveText("");
  await swipe(page, "#weekdayLabel", -45, 20);
  await swipe(page, "#weekdayLabel", -45, 20);
  await expect(page.locator("#dateInput")).toHaveValue(shift(before, -1));
  // a mostly-vertical move is not a swipe
  await swipe(page, "#weekdayLabel", 40, 60);
  await expect(page.locator("#dateInput")).toHaveValue(shift(before, -1));
});
