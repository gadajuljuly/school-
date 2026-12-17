// 🏠 היום שלי: the first tab and the page the app opens on - the day, the
// date, the weather where the phone is, every task not yet done, the
// urgent ones, today's meetings (the phone's calendar); a line opens its
// list, a project's tab the project, the home tab brings it back.
const { test, expect } = require("@playwright/test");
const { openWithSharedProject } = require("./helpers/local-app");

test.use({
  serviceWorkers: "block", viewport: { width: 390, height: 820 },
  geolocation: { latitude: 32.23, longitude: 34.95 }, permissions: ["geolocation"]
});
const ME = "+972500000001";
const today = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const WEATHER = { current: { temperature_2m: 18.4, weather_code: 2 }, daily: { temperature_2m_max: [19.6], temperature_2m_min: [11.8], precipitation_probability_max: [40] } };

function sheets() {
  const d = today();
  return [
    { id: "pA", name: "בניין A", members: [ME], tasks: [
      { id: "a1", text: "להזמין בטון", status: 0, urgent: true, type: "task", date: d },
      { id: "a2", text: "פיקוח מהנדס", status: 1, urgent: false, type: "task", date: "2026-01-02" },
      { id: "a3", text: "בוצע כבר", status: 2, urgent: true, type: "task", date: d },
      { id: "a4", text: "מזכרת", status: 0, type: "note", date: d }
    ] },
    { id: "pB", name: "וילה B", members: [ME], tasks: [
      { id: "b1", text: "אישור תוכניות", status: 0, urgent: true, type: "task", date: "2030-05-01" },
      { id: "b2", text: "הצעת מחיר", status: 0, urgent: false, type: "task", date: d }
    ] }
  ];
}

test("opens on היום שלי: the day, the weather, open / urgent / meetings; tabs to the projects and back", async ({ page }) => {
  const start = new Date(); start.setHours(10, 0, 0, 0);
  const evs = [0, 1, 2].map((i) => ({ id: 900 + i, title: "פגישה " + i, start: start.getTime() + i * 3600000, end: start.getTime() + i * 3600000 + 1800000 }));
  await openWithSharedProject(page, { phone: ME, sheets: sheets(), home: true, native: true, calendarEvents: evs, weather: WEATHER });
  const home = page.locator("#homeView");
  await expect(home).toBeVisible();
  await expect(page.locator("#homeTab")).toHaveClass(/active/);
  await expect(page.locator(".sheets-bar .sheet-tab.active")).toHaveCount(1);
  const weekday = await page.evaluate(() => new Date().toLocaleDateString("he-IL", { weekday: "long" }));
  await expect(page.locator("#homeDay")).toHaveText(weekday);
  await expect(page.locator("#homeDate")).toContainText(String(new Date().getFullYear()));
  // the counts: not done (partial counts, notes don't), urgent, meetings
  await expect(page.locator("#homeOpenLine")).toContainText("יש לך 4 משימות פתוחות");
  await expect(page.locator("#homeUrgentLine")).toContainText("יש לך 2 משימות דחופות");
  await expect(page.locator("#homeMeetLine")).toContainText("יש לך 3 פגישות היום");
  // the weather where the phone is
  await expect(page.locator("#homeWxTemp")).toHaveText("18°");
  await expect(page.locator("#homeWxWords")).not.toHaveText("");
  await expect(page.locator("#homeWxMore")).toHaveText("12°–20° · ☂ 40%");

  // the open tasks: every project's
  await page.locator("#homeOpenLine").click();
  await expect(page.locator("#urgentView")).toBeVisible();
  await expect(page.locator("#urgentViewTitleEl")).toHaveText("משימות פתוחות");
  const shown = await page.locator("#urgentBody .urgent-task-text > span").allTextContents();
  expect(shown.sort()).toEqual(["אישור תוכניות", "הצעת מחיר", "להזמין בטון", "פיקוח מהנדס"].sort());
  await page.locator("#urgentBackBtn").click();
  await expect(home).toBeVisible();
  // the urgent ones
  await page.locator("#homeUrgentLine").click();
  await expect(page.locator("#urgentViewTitleEl")).toHaveText("משימות דחופות");
  expect((await page.locator("#urgentBody .urgent-task-text > span").allTextContents()).sort()).toEqual(["אישור תוכניות", "להזמין בטון"].sort());
  await page.locator("#urgentBackBtn").click();

  // the cover over the whole notebook (its pages' edges along the open side and the bottom); the rows and the page wait under it
  const box = await home.boundingBox();
  const book = await page.locator(".notebook").boundingBox();
  expect(Math.abs(box.y - book.y)).toBeLessThan(2);
  expect(Math.abs(box.y + box.height + 14 - (book.y + book.height))).toBeLessThan(2);
  await expect(page.locator(".notebook-head")).toBeHidden();
  await expect(page.locator("#menuBtn")).toBeHidden();
  await expect(page.locator("#dateLabel")).toBeHidden();
  await expect(page.locator("#tasksFabBtn")).toBeHidden();
  await expect(page.locator(".ruled-body")).toBeHidden();
  await expect(page.locator("html")).not.toHaveClass(/native-float/); // an opaque window: the desk around it
  await expect(page.locator("#homeYear")).toHaveText(String(new Date().getFullYear()));
  // a tap on the cover: opened on the first project, the cover swinging off
  await page.locator("#homeOpenHint").click({ force: true });
  await expect(home).toHaveClass(/hc-opening/);
  await expect(page.locator("body")).toHaveClass(/hc-icons-in/); // the icons slide into the rows
  await expect(home).toBeHidden();
  await expect(page.locator("#menuBtn")).toBeVisible();
  const first = await page.evaluate(() => document.querySelector(".sheet-tab.active").getAttribute("data-sheet-id"));
  expect(first).toBeTruthy(); // the first project in the list (the default private one here)
  await expect(page.locator("#homeTab")).not.toHaveClass(/active/);
  // its tab: the cover closes over the page again
  await page.locator("#homeTab").click();
  await expect(home).toBeVisible();
  await expect(home).toHaveClass(/hc-closing/);
  await expect(page.locator("body")).toHaveClass(/hc-icons-out/); // and slide out of them
  await expect(home).not.toHaveClass(/hc-closing/);
  await expect(page.locator("#menuBtn")).toBeHidden();
  await expect(page.locator("#homeTab")).toHaveClass(/active/);
  // the lines still open their lists, not the diary
  await page.locator("#homeUrgentLine").click();
  await expect(page.locator("#urgentView")).toBeVisible();
  await page.locator("#urgentBackBtn").click();
  await expect(home).toBeVisible();
  await expect(page.locator(".sheet-tab-rename-input, #sheetTabRenameInput")).toHaveCount(0);
});

test("ticking a task done: the count on the page follows", async ({ page }) => {
  await openWithSharedProject(page, { phone: ME, sheets: sheets(), home: true, weather: WEATHER });
  await expect(page.locator("#homeOpenLine")).toContainText("יש לך 4 משימות פתוחות");
  await expect(page.locator("#homeMeetLine")).toBeHidden(); // no phone calendar here
  await page.locator("#homeUrgentLine").click();
  const row = page.locator("#urgentBody .morning-task", { hasText: "להזמין בטון" });
  await row.locator(".morning-mark").click(); // partly
  await row.locator(".morning-mark").click(); // done
  await page.locator("#urgentBackBtn").click();
  await expect(page.locator("#homeOpenLine")).toContainText("יש לך 3 משימות פתוחות");
  await expect(page.locator("#homeUrgentLine")).toContainText("יש לך 1 משימות דחופות");
});

test.describe("no location from the phone", () => {
  test.use({ permissions: [] });
  test("the weather: tap to type a town - its weather, and it's kept", async ({ page }) => {
    const town = { name: "טירה", latitude: 32.23, longitude: 34.95 };
    await openWithSharedProject(page, { phone: ME, sheets: sheets(), home: true, weather: Object.assign({ town }, WEATHER) });
    await expect(page.locator("#homeWxWords")).toHaveText("מזג האוויר: אין מיקום - לחץ לבחירת יישוב", { timeout: 15000 });
    page.removeAllListeners("dialog");
    page.once("dialog", (d) => d.accept("טירה"));
    await page.locator("#homeWeather").click();
    await expect(page.locator("#homeWxTemp")).toHaveText("18°");
    await expect(page.locator("#homeWxMore")).toHaveText("12°–20° · ☂ 40% · טירה");
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("itask-home-town")).name)).toBe("טירה");
  });
});

test.describe("a swipe on the page", () => {
  test.use({ hasTouch: true });
  async function swipe(page, selector, dx) {
    await page.evaluate(({ selector, dx }) => {
      const el = document.querySelector(selector);
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const t = (cx, cy) => new Touch({ identifier: 1, target: el, clientX: cx, clientY: cy });
      el.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: [t(x, y)], changedTouches: [t(x, y)] }));
      el.dispatchEvent(new TouchEvent("touchend", { bubbles: true, touches: [], changedTouches: [t(x + dx, y + 5)] }));
    }, { selector, dx });
  }
  test("the cover comes before the first project: swiped open and closed", async ({ page }) => {
    await openWithSharedProject(page, { phone: ME, sheets: sheets(), home: true, weather: WEATHER });
    await expect(page.locator("#homeView")).toBeVisible();
    // the next page: the first project
    await swipe(page, "#homeView", 120);
    await expect(page.locator("#homeView")).toHaveClass(/hc-opening/);
    await expect(page.locator("#homeView")).toBeHidden();
    await expect(page.locator("#homeTab")).not.toHaveClass(/active/);
    const firstId = await page.evaluate(() => window.__hooks && document.querySelector(".sheet-tab.active").getAttribute("data-sheet-id"));
    // nothing before home
    await swipe(page, "#taskList", -120);
    await expect(page.locator("#homeView")).toBeVisible();
    await expect(page.locator("#homeTab")).toHaveClass(/active/);
    await swipe(page, "#homeView", -120);
    await expect(page.locator("#homeView")).toBeVisible();
    expect(firstId).toBeTruthy();
  });
});

test("a see-through window (the native app, Android 11+): the notebook floats - no desk around it", async ({ page }) => {
  await page.addInitScript(() => { window.__floatWindow = true; });
  await openWithSharedProject(page, { phone: ME, sheets: sheets(), home: true, native: true, weather: WEATHER });
  await expect(page.locator("#homeView")).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/native-float/);
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  // opened, the notebook itself floats with its shadow
  await page.locator("#homeOpenHint").click({ force: true });
  await expect(page.locator("#homeView")).toBeHidden();
  expect(await page.locator(".notebook").evaluate((el) => getComputedStyle(el).boxShadow)).toContain("rgba(0, 0, 0, 0.45)");
});
