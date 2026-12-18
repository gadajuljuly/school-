// Without signal on a building site: the shared projects are kept on the
// phone too - opened offline they're still there, a change made offline is
// kept (even across closing the app) and goes out, merged with what others
// did meanwhile, once the signal is back.
const { test, expect } = require("@playwright/test");
const { openWithSharedProject, openLocalApp, addTask, FAKE_BACKEND } = require("./helpers/local-app");

test.use({ serviceWorkers: "block", viewport: { width: 390, height: 800 } });
const ME = "+972500000001";
const today = () => new Date().toISOString().slice(0, 10);

// the server unreachable: every call fails like a dropped connection
const goOffline = (page) => page.evaluate(() => {
  const b = window.__backend;
  b.realFrom = b.realFrom || b.client.from;
  b.client.from = () => {
    const q = new Proxy({}, { get: (_, k) => k === "then" ? (res, rej) => Promise.reject(new TypeError("Failed to fetch")).then(res, rej) : () => q });
    return q;
  };
});
const goOnline = (page) => page.evaluate(() => { const b = window.__backend; b.client.from = b.realFrom; window.dispatchEvent(new Event("online")); });
const serverTasks = (page, id) => page.evaluate((id) => window.__backend.tables.shared_projects.find((r) => r.id === id).data.tasks.map((t) => t.text), id);

test("a change to a shared project without signal is kept on the phone and goes out when the signal is back", async ({ page }) => {
  await openWithSharedProject(page, { phone: ME, sheet: { id: "p1", name: "בניין A", members: [ME], tasks: [{ id: "a", text: "קיימת", status: 0, type: "task", date: today(), createdAt: 1 }] } });
  await goOffline(page);
  await addTask(page, "נכתבה בלי קליטה");
  await expect(page.locator("html")).toHaveClass(/sync-waiting/); // waiting to go out (no notice on screen)
  await expect(page.locator("#offlineSyncBadge")).toBeHidden();
  // kept on the phone (would survive closing the app)
  await expect.poll(() => page.evaluate((k) => (localStorage.getItem(k) || "").includes("נכתבה בלי קליטה"), "itask-shared-cache:" + ME)).toBe(true);
  expect(await serverTasks(page, "p1")).toEqual(["קיימת"]);
  // the signal is back - and no private change is waiting: the shared one goes out by itself
  await goOnline(page);
  await expect.poll(() => serverTasks(page, "p1")).toEqual(["קיימת", "נכתבה בלי קליטה"]);
  await expect(page.locator("html")).not.toHaveClass(/sync-waiting/);
});

test("opened without signal: the shared projects from the phone, with a change not yet sent; once online it merges with what others added", async ({ page }) => {
  const kept = {
    id: "p1", shared: true, name: "בניין A", members: [ME], memberNames: {}, createdBy: ME, messages: [], reports: [], siteLogs: [], files: [],
    tasks: [
      { id: "a", text: "קיימת", status: 0, type: "task", date: today(), createdAt: 1 },
      { id: "b", text: "נכתבה לפני שנסגרה", status: 0, type: "task", date: today(), createdAt: 2 }
    ],
    _syncedData: { tasks: [{ id: "a", text: "קיימת", status: 0, type: "task", date: today(), createdAt: 1 }], reports: [], siteLogs: [], ended: false, endedDate: null, logoId: null }
  };
  await page.addInitScript(({ key, kept }) => {
    if (!sessionStorage.getItem("__k")) { localStorage.setItem(key, JSON.stringify({ at: Date.now(), sheets: [kept] })); sessionStorage.setItem("__k", "1"); }
    window.__itaskTestHooks = (h) => { window.__hooks = h; };
  }, { key: "itask-shared-cache:" + ME, kept });
  await page.addInitScript(FAKE_BACKEND);
  await openLocalApp(page);
  // the server: another member added a task meanwhile
  await page.evaluate(({ ME, d }) => {
    window.__backend.tables.shared_projects = [{ id: "p1", name: "בניין A", members: [ME], created_by: ME, member_names: {}, messages: [], messages_version: 1, data_version: 2,
      data: { tasks: [{ id: "a", text: "קיימת", status: 0, type: "task", date: d, createdAt: 1 }, { id: "c", text: "של חבר צוות", status: 0, type: "task", date: d, createdAt: 3 }], reports: [], siteLogs: [] } }];
    window.__hooks.setBackendForTest(window.__backend.client, ME);
  }, { ME, d: today() });
  await goOffline(page);
  await page.evaluate(() => window.__hooks.loadSharedSheets());
  const tab = page.locator(".sheet-tab", { hasText: "בניין A" });
  await expect(tab).toBeVisible();
  await tab.click();
  await expect(page.locator("#taskList li.task", { hasText: "נכתבה לפני שנסגרה" })).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/sync-waiting/); // waiting to go out (no notice on screen)
  await expect(page.locator("#offlineSyncBadge")).toBeHidden();
  // the signal is back: a refresh never drops the change; it goes out merged
  await goOnline(page);
  await page.evaluate(() => window.__hooks.loadSharedSheets());
  await expect.poll(() => serverTasks(page, "p1")).toEqual(["קיימת", "של חבר צוות", "נכתבה לפני שנסגרה"]);
  await expect(page.locator("#taskList li.task", { hasText: "של חבר צוות" })).toBeVisible();
  await expect(page.locator("#taskList li.task", { hasText: "נכתבה לפני שנסגרה" })).toBeVisible();
  await expect(page.locator("html")).not.toHaveClass(/sync-waiting/);
});

test("the work plan without signal: an activity added stays, no error; with the signal back it goes out beside a member's own", async ({ page }) => {
  const dialogs = [];
  page.on("dialog", (d) => dialogs.push(d.message()));
  const iso = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  await openWithSharedProject(page, { phone: ME, sheet: { id: "p1", name: "בניין A", members: [ME], tasks: [],
    workPlan: [{ id: "w1", name: "חפירה", start: iso(0), end: iso(3), status: "todo", progress: 0 }] } });
  await page.locator("#workPlanBtn").click();
  await expect(page.locator("#workPlanView")).toBeVisible();
  await goOffline(page);
  await page.locator("#workPlanAddBtn").click();
  await page.locator("#wpName").fill("יציקת רצפה");
  await page.locator("#wpStart").fill(iso(4));
  await page.locator("#wpEnd").fill(iso(5));
  await page.locator("#workPlanEditForm button[type=submit]").click();
  await expect(page.locator("#workPlanChart .wp-row", { hasText: "יציקת רצפה" })).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/sync-waiting/); // waiting to go out (no notice on screen)
  await expect(page.locator("#offlineSyncBadge")).toBeHidden();
  await expect.poll(() => page.evaluate((k) => (localStorage.getItem(k) || "").includes("יציקת רצפה"), "itask-shared-cache:" + ME)).toBe(true);
  // meanwhile another member adds an activity on the server
  await page.evaluate((d) => {
    const row = window.__backend.tables.shared_projects.find((r) => r.id === "p1");
    row.data.workPlan.push({ id: "w9", name: "איטום", start: d, end: d, status: "todo", progress: 0 });
    row.data_version++;
  }, iso(6));
  await goOnline(page);
  const names = () => page.evaluate(() => window.__backend.tables.shared_projects.find((r) => r.id === "p1").data.workPlan.map((x) => x.name).sort());
  await expect.poll(names).toEqual(["איטום", "חפירה", "יציקת רצפה"].sort());
  await expect(page.locator("#workPlanChart .wp-row", { hasText: "איטום" })).toBeVisible();
  await expect(page.locator("#offlineSyncBadge")).toBeHidden();
  expect(dialogs).toEqual([]); // no "not saved" message on the way
});

test("סידור למחר without signal: the lines stay, no error; with the signal back they reach the project", async ({ page }) => {
  await openWithSharedProject(page, { phone: ME, sheets: [{ id: "pA", name: "בניין A", members: [ME], tasks: [] }] });
  await page.locator("#toolboxBtn").click();
  await page.locator("#toolboxDayPlan").click();
  await expect(page.locator("#dayPlanView")).toBeVisible();
  await goOffline(page);
  await page.locator("#dpAddProject").click();
  await page.locator('#dpPickerList .dp-pick[data-sheet="pA"]').click();
  const c = page.locator('tr[data-row="crews"] .dp-cell[data-sheet="pA"]');
  await c.locator(".dp-line").first().fill("צוות ברזלנים 4"); // (a new column opens its first line)
  await page.waitForTimeout(1200); // (saved 0.7s after typing)
  await expect(page.locator("html")).toHaveClass(/sync-waiting/); // waiting to go out (no notice on screen)
  await expect(page.locator("#offlineSyncBadge")).toBeHidden();
  await expect(page.getByText("הסידור לא נשמר")).toHaveCount(0);
  const serverPlans = () => page.evaluate(() => JSON.stringify(window.__backend.tables.shared_projects.find((r) => r.id === "pA").data.dayPlans || []));
  expect(await serverPlans()).not.toContain("צוות ברזלנים 4");
  await goOnline(page);
  await expect.poll(serverPlans).toContain("צוות ברזלנים 4");
  await expect(page.locator("html")).not.toHaveClass(/sync-waiting/);
});
