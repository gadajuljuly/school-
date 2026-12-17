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
  await expect(page.locator("#offlineSyncBadge")).toBeVisible();
  // kept on the phone (would survive closing the app)
  await expect.poll(() => page.evaluate((k) => (localStorage.getItem(k) || "").includes("נכתבה בלי קליטה"), "itask-shared-cache:" + ME)).toBe(true);
  expect(await serverTasks(page, "p1")).toEqual(["קיימת"]);
  // the signal is back - and no private change is waiting: the shared one goes out by itself
  await goOnline(page);
  await expect.poll(() => serverTasks(page, "p1")).toEqual(["קיימת", "נכתבה בלי קליטה"]);
  await expect(page.locator("#offlineSyncBadge")).toBeHidden();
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
  await expect(page.locator("#offlineSyncBadge")).toBeVisible();
  // the signal is back: a refresh never drops the change; it goes out merged
  await goOnline(page);
  await page.evaluate(() => window.__hooks.loadSharedSheets());
  await expect.poll(() => serverTasks(page, "p1")).toEqual(["קיימת", "של חבר צוות", "נכתבה לפני שנסגרה"]);
  await expect(page.locator("#taskList li.task", { hasText: "של חבר צוות" })).toBeVisible();
  await expect(page.locator("#taskList li.task", { hasText: "נכתבה לפני שנסגרה" })).toBeVisible();
  await expect(page.locator("#offlineSyncBadge")).toBeHidden();
});
