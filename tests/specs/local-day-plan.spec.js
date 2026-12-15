// 📋 סידור למחר: crews and equipment per project for a day - edited per
// project, seen across all projects (with the totals and a crew/machine
// put in two places), copied from the previous one, shared as text.
const { test, expect } = require("@playwright/test");
const { openWithSharedProject } = require("./helpers/local-app");

test.use({ serviceWorkers: "block", viewport: { width: 390, height: 820 } });
const ME = "+972500000001";
const A = { id: "pA", name: "בניין A", members: [ME] };
const B = { id: "pB", name: "וילה B", members: [ME] };
const plansOf = (page, id) => page.evaluate((id) => (window.__backend.tables.shared_projects.find((r) => r.id === id).data.dayPlans || []), id);

async function openDayPlan(page) {
  await page.addInitScript(() => {
    window.__shared = [];
    navigator.share = (d) => { window.__shared.push(d.text); return Promise.resolve(); };
  });
  await openWithSharedProject(page, { phone: ME, sheets: [A, B] });
  await page.locator("#toolboxBtn").click();
  await page.locator("#toolboxDayPlan").click();
  await expect(page.locator("#dayPlanView")).toBeVisible();
}
async function fillRow(page, box, i, name, count, note) {
  const row = page.locator(`${box} .dp-row`).nth(i);
  await row.locator(".dp-name").fill(name);
  if (count != null) await row.locator(".dp-count").fill(String(count));
  if (note) await row.locator(".dp-note").fill(note);
}

test("plan a project's day, see all projects with totals and a double booking, share it", async ({ page }) => {
  await openDayPlan(page);
  const tomorrow = await page.evaluate(() => {
    const d = new Date(); d.setDate(d.getDate() + 1); if (d.getDay() === 6) d.setDate(d.getDate() + 1);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  });
  await expect(page.locator("#dpDateInput")).toHaveValue(tomorrow);
  await expect(page.locator("#dpTabAll")).toHaveClass(/on/);
  await expect(page.locator("#dpAll .dp-card")).toHaveCount(3); // and the private default project

  // project A
  await page.locator('#dpAll .dp-card[data-sheet="pA"]').click();
  await expect(page.locator("#dpProject")).toBeVisible();
  await expect(page.locator("#dpProjectSelect")).toHaveValue("pA");
  await page.locator("#dpStart").fill("07:00");
  await page.locator("#dpAddCrew").click();
  await fillRow(page, "#dpCrewRows", 0, "צוות שלד", 6, "יציקת תקרה");
  await page.locator("#dpAddEquip").click();
  await fillRow(page, "#dpEquipRows", 0, "מנוף של מוחמד", 1);
  await expect(page.locator("#dpProjectTotals")).toHaveText("👷 6 · 🚜 1");
  await expect.poll(async () => (await plansOf(page, "pA")).length).toBe(1);
  const saved = (await plansOf(page, "pA"))[0];
  expect(saved).toMatchObject({ date: tomorrow, start: "07:00" });
  expect(saved.crews[0]).toMatchObject({ name: "צוות שלד", count: "6", note: "יציקת תקרה" });

  // project B: the same crane
  await page.locator("#dpProjectSelect").selectOption("pB");
  await expect(page.locator("#dpCrewRows .dp-row")).toHaveCount(0);
  await page.locator("#dpAddEquip").click();
  await fillRow(page, "#dpEquipRows", 0, "מנוף של מוחמד", 1);
  await page.locator("#dpAddCrew").click();
  await fillRow(page, "#dpCrewRows", 0, "פועלים", 3);
  await expect.poll(async () => (await plansOf(page, "pB")).length).toBe(1);

  // all projects
  await page.locator("#dpTabAll").click();
  await expect(page.locator("#dpAll .dp-summary")).toContainText("9 עובדים");
  await expect(page.locator("#dpAll .dp-summary")).toContainText("2 כלים");
  await expect(page.locator("#dpAll .dp-conflict")).toHaveCount(1);
  await expect(page.locator("#dpAll .dp-conflict")).toContainText("מנוף של מוחמד");
  await expect(page.locator('#dpAll .dp-card[data-sheet="pA"]')).toContainText("צוות שלד ×6 (יציקת תקרה)");
  await expect(page.locator('#dpAll .dp-card[data-sheet="pA"]')).toContainText("07:00");

  // shared as text
  await page.locator("#dayPlanShareBtn").click();
  const text = await page.evaluate(() => window.__shared[0]);
  expect(text).toContain("בניין A");
  expect(text).toContain("וילה B");
  expect(text).toContain("צוות שלד ×6");
  expect(text).toContain("מנוף של מוחמד");

  // the next day is empty; copying brings the previous one
  await page.locator("#dpNextDay").click();
  await expect(page.locator("#dpAll .dp-card-empty")).toHaveCount(3);
  await page.locator('#dpAll .dp-card[data-sheet="pA"]').click();
  await page.locator("#dpCopyPrev").click();
  await expect(page.locator("#dpCrewRows .dp-name")).toHaveValue("צוות שלד");
  await expect(page.locator("#dpStart")).toHaveValue("07:00");
  await expect.poll(async () => (await plansOf(page, "pA")).length).toBe(2);
});

test("removing every line removes the day's plan", async ({ page }) => {
  await openDayPlan(page);
  await page.locator('#dpAll .dp-card[data-sheet="pB"]').click();
  await page.locator("#dpAddCrew").click();
  await fillRow(page, "#dpCrewRows", 0, "מודד");
  await expect.poll(async () => (await plansOf(page, "pB")).length).toBe(1);
  await page.locator("#dpCrewRows .dp-x").click();
  await expect.poll(async () => (await plansOf(page, "pB")).length).toBe(0);
});
