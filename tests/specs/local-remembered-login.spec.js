// The SMS code is asked once per install (like WhatsApp): when Firebase
// reports no user although this device holds a valid session token, the
// app opens on that token instead of the sign-in screen, and renews it.
const { test, expect } = require("@playwright/test");
const { FAKE_BACKEND } = require("./helpers/local-app");

const DAY = 24 * 60 * 60 * 1000;

async function openWithFakeAuth(page, cachedSession) {
  page.on("pageerror", (err) => console.log(`[pageerror] ${err}`));
  await page.addInitScript(FAKE_BACKEND);
  await page.addInitScript((cached) => {
    window.__fnReplies = { "mint-session-token": (b) => (b && b.sessionToken ? { token: "renewed-token", userId: "user-1", phone: "+972500000001" } : null) };
    if (cached && !sessionStorage.getItem("__seeded")) {
      localStorage.setItem("itask-session-jwt-v1", JSON.stringify(cached));
      sessionStorage.setItem("__seeded", "1");
    }
  }, cachedSession);
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (/\/vendor\/supabase-js/.test(url)) {
      return route.fulfill({ contentType: "text/javascript", body:
        "window.supabase={createClient:function(){var c=window.__backend.client;c.realtime=c.realtime||{setAuth:function(t){window.__authToken=t;}};return c;}};" });
    }
    if (/\/vendor\/firebase-app/.test(url)) {
      return route.fulfill({ contentType: "text/javascript", body:
        "(function(){var a={setPersistence:function(){return Promise.resolve();},onAuthStateChanged:function(cb){setTimeout(function(){cb(null);},10);},signOut:function(){return Promise.resolve();}};" +
        "var auth=function(){return a;};auth.Auth={Persistence:{LOCAL:'local'}};window.firebase={initializeApp:function(){},auth:auth};})();" });
    }
    if (/\/vendor\/firebase-/.test(url)) return route.fulfill({ contentType: "text/javascript", body: "" });
    if (url.startsWith("http://localhost")) return route.continue();
    return route.abort();
  });
  await page.goto("/tasks.html");
}

test("Firebase lost the user but the device is remembered: opens without the SMS code", async ({ page }) => {
  await openWithFakeAuth(page, { phone: "+972500000001", token: "old-token", userId: "user-1", mintedAt: Date.now() - 10 * DAY });
  await expect(page.locator("#appRoot")).toBeVisible();
  await expect(page.locator("#authGate")).toBeHidden();
  // the old token is traded for a fresh one and kept
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("itask-session-jwt-v1")).token)).toBe("renewed-token");
  const calls = await page.evaluate(() => window.__backend.log.filter((l) => l.fn === "mint-session-token").map((l) => l.body));
  expect(calls[0]).toEqual({ sessionToken: "old-token" });
});

test("no remembered session: the sign-in screen shows", async ({ page }) => {
  await openWithFakeAuth(page, null);
  await expect(page.locator("#authGate")).toBeVisible();
  await expect(page.locator("#appRoot")).toBeHidden();
});

test("an expired remembered session is not used", async ({ page }) => {
  await openWithFakeAuth(page, { phone: "+972500000001", token: "old-token", userId: "user-1", mintedAt: Date.now() - 31 * DAY });
  await expect(page.locator("#authGate")).toBeVisible();
});
