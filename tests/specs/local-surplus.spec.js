// ♻️ עודפים: the team's shared list of leftover material, with photos.
const { test, expect } = require("@playwright/test");
const { openWithSharedProject } = require("./helpers/local-app");

const ME = "+972500000001";
const BOSS = "+972500000009";

// the list lives in the in-memory fake backend: no service worker taking
// over (and reloading the page) mid-test
test.use({ serviceWorkers: "block" });

async function openSurplus(page) {
  await openWithSharedProject(page, { phone: ME, sheet: { id: "p1", name: "בניין A", members: [ME] } });
  await page.locator("#menuBtn").click();
  await page.locator("#surplusBtn").click();
  await expect(page.locator("#surplusView")).toBeVisible();
}

test("add an item with a photo; the team is notified; it shows in the list and in search", async ({ page }) => {
  await openSurplus(page);
  await expect(page.locator("#surplusEmpty")).toBeVisible();
  await page.locator("#surplusNewBtn").click();
  await expect(page.locator("#surplusItemView")).toBeVisible();
  // the project open now is offered as where it was left over from
  await expect(page.locator("#surplusFrom")).toHaveValue("בניין A");
  await page.locator("#surplusGalleryInput").setInputFiles({
    name: "rebar.png", mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"),
  });
  await expect(page.locator("#surplusPhotos .sp-photo")).toHaveCount(1);
  await page.locator("#surplusName").fill("ברזל 12 מ\"מ");
  await page.locator("#surplusQty").fill("120");
  await page.locator("#surplusUnit").selectOption("spUnitM");
  await page.locator("#surplusLocation").selectOption("worker");
  await page.locator("#surplusLocationNote").fill("אצל מוחמד");
  await page.locator("#surplusSaveBtn").click();
  await expect(page.locator("#surplusItemView")).toBeHidden();
  const card = page.locator("#surplusList .sp-card");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("ברזל 12");
  await expect(card).toContainText("120 מ׳");
  await expect(card).toContainText("אצל מוחמד");
  await expect(card.locator("img.sp-thumb")).toHaveCount(1);

  const saved = await page.evaluate(() => window.__backend.tables.surplus_items);
  expect(saved[0].owner_phone).toBe("+972500000001");
  expect(saved[0].data.photos[0].path).toMatch(/^surplus\/972500000001\//);
  const uploads = await page.evaluate(() => window.__backend.uploads.map((u) => u.path));
  expect(uploads[0]).toMatch(/^surplus\/972500000001\/.+\.jpg$/);
  const notes = await page.evaluate(() => window.__backend.log.filter((l) => l.fn === "send-chat-notification").map((l) => l.body));
  expect(notes).toHaveLength(1);
  expect(notes[0].kind).toBe("surplus");
  expect(notes[0].text).toContain("ברזל 12");

  await page.locator("#surplusSearch").fill("בלוקים");
  await expect(card).toHaveCount(0);
  await expect(page.locator("#surplusEmpty")).toHaveText("לא נמצא פריט מתאים");
  await page.locator("#surplusSearch").fill("מוחמד");
  await expect(card).toHaveCount(1);
});

test("taking part leaves the rest; taking all removes it from the list; edit and delete", async ({ page }) => {
  await openSurplus(page);
  await page.evaluate(({ BOSS }) => {
    window.__backend.tables.surplus_items = [
      { id: "s1", owner_phone: BOSS, created_at: "2026-12-01T08:00:00Z", data: { name: "בלוקים 20", qty: 100, unit: "spUnitPcs", location: "warehouse", condition: "new", photos: [], createdBy: BOSS } },
      { id: "s2", owner_phone: BOSS, created_at: "2026-12-02T08:00:00Z", data: { name: "צינור PVC", qty: 6, unit: "spUnitM", location: "site", condition: "used", photos: [], createdBy: BOSS } },
    ];
  }, { BOSS });
  // this phone is on the boss's team: it sees the boss's list
  await page.evaluate(({ BOSS }) => {
    window.__backend.tables.team_roles = [{ owner_phone: BOSS, phone: "+972500000001", name: "", role: "site_manager" }];
    return window.__hooks.loadTeam();
  }, { BOSS });
  await page.locator("#surplusBackBtn").click();
  await page.evaluate(() => document.getElementById("surplusBtn").click());
  const cards = page.locator("#surplusList .sp-card");
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText("צינור PVC");

  await cards.filter({ hasText: "בלוקים" }).click();
  await page.locator("#surplusTakeBtn").click();
  await page.locator("#surplusTakeQty").fill("30");
  await page.locator("#surplusTakeTo").fill("בניין A");
  await page.locator("#surplusTakeConfirmBtn").click();
  await expect(page.locator("#surplusItemView")).toBeHidden();
  await expect(cards.filter({ hasText: "בלוקים" })).toContainText("70 יח׳");
  const blocks = await page.evaluate(() => window.__backend.tables.surplus_items.find((r) => r.id === "s1").data);
  expect(blocks.history).toEqual([expect.objectContaining({ by: "+972500000001", qty: 30, to: "בניין A" })]);

  await cards.filter({ hasText: "בלוקים" }).click();
  await expect(page.locator("#surplusHistory")).toContainText("לקח 30 יח׳ לפרויקט בניין A");
  await page.locator("#surplusTakeBtn").click();
  await page.locator("#surplusTakeConfirmBtn").click(); // all that's left
  await expect(cards).toHaveCount(1);

  // edit
  await cards.first().click();
  await page.locator("#surplusQty").fill("4");
  await page.locator("#surplusSaveBtn").click();
  await expect(cards.first()).toContainText("4 מ׳");
  // a new item from this phone goes to the boss's list
  await page.locator("#surplusNewBtn").click();
  await page.locator("#surplusName").fill("דבק");
  await page.locator("#surplusSaveBtn").click();
  await expect(cards).toHaveCount(2);
  const glue = await page.evaluate(() => window.__backend.tables.surplus_items.find((r) => r.data.name === "דבק"));
  expect(glue.owner_phone).toBe(BOSS);
  // delete
  await cards.filter({ hasText: "צינור" }).click();
  await page.locator("#surplusDeleteBtn").click();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("דבק");
});

test("a name is required", async ({ page }) => {
  await openSurplus(page);
  await page.locator("#surplusNewBtn").click();
  await page.locator("#surplusSaveBtn").click();
  await expect(page.locator("#surplusError")).toHaveText("צריך לכתוב מה הפריט");
  await expect(page.locator("#surplusItemView")).toBeVisible();
});
