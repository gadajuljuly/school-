// 📋 סידור למחר: one table for the day - rows צוותים / כלים / קבלנים / מודדים /
// תיאור עבודות, a column per project added with + (picked from the project list),
// lines added in each cell; kept on the projects; a PDF preview and share.
const { test, expect } = require("@playwright/test");
const { openWithSharedProject } = require("./helpers/local-app");

test.use({ serviceWorkers: "block", viewport: { width: 390, height: 820 } });
const ME = "+972500000001";
const A = { id: "pA", name: "בניין A", members: [ME] };
const B = { id: "pB", name: "וילה B", members: [ME] };
const plansOf = (page, id) => page.evaluate((id) => (window.__backend.tables.shared_projects.find((r) => r.id === id).data.dayPlans || []), id);

async function openDayPlan(page) {
  await page.addInitScript(() => {
    window.__sharedFiles = [];
    navigator.canShare = () => true;
    navigator.share = (d) => { window.__sharedFiles.push((d.files || []).map((f) => f.name + "|" + f.type)); return Promise.resolve(); };
  });
  await openWithSharedProject(page, { phone: ME, sheets: [A, B] });
  await page.locator("#toolboxBtn").click();
  await page.locator("#toolboxDayPlan").click();
  await expect(page.locator("#dayPlanView")).toBeVisible();
}
async function addColumn(page, sheetId) {
  await page.locator("#dpAddProject").click();
  await expect(page.locator("#dpPicker")).toBeVisible();
  await page.locator(`#dpPickerList .dp-pick[data-sheet="${sheetId}"]`).click();
  await expect(page.locator(`.dp-proj[data-sheet="${sheetId}"]`)).toBeVisible();
}
function cell(page, row, sheetId) {
  return page.locator(`tr[data-row="${row}"] .dp-cell[data-sheet="${sheetId}"]`);
}
async function addLine(page, row, sheetId, text) {
  const c = cell(page, row, sheetId);
  await c.locator(".dp-add-line").click();
  await c.locator(".dp-line").last().fill(text);
}

test("the table: rows, a project column per +, lines in each cell, saved on the project", async ({ page }) => {
  await openDayPlan(page);
  const tomorrow = await page.evaluate(() => {
    const d = new Date(); d.setDate(d.getDate() + 1); if (d.getDay() === 6) d.setDate(d.getDate() + 1);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  });
  await expect(page.locator("#dpDateInput")).toHaveValue(tomorrow);
  await expect(page.locator(".dp-table tbody .dp-cat .dp-cat-name")).toHaveText(["צוותים", "כלים", "קבלנים", "מודדים", "תיאור עבודות"]);
  await expect(page.locator(".dp-table tbody .dp-cat img")).toHaveCount(5);
  await expect(page.locator(".dp-proj")).toHaveCount(0);

  // + -> the project list -> a column; the crews cell opens a line
  await addColumn(page, "pA");
  await expect(cell(page, "crews", "pA").locator(".dp-line")).toBeFocused();
  await cell(page, "crews", "pA").locator(".dp-line").fill("צוות שלד - 6");
  await addLine(page, "crews", "pA", "צוות טפסנות - 4");
  await addLine(page, "equipment", "pA", "מנוף 30 טון");
  await addLine(page, "contractors", "pA", "חשמלאי - אבו מוחמד");
  await addLine(page, "surveyors", "pA", "מודד - סימון צירים");
  await expect.poll(async () => {
    const p = (await plansOf(page, "pA"))[0] || {};
    return [p.date, (p.crews || []).map((l) => l.text), (p.equipment || []).map((l) => l.text), (p.contractors || []).map((l) => l.text), (p.surveyors || []).map((l) => l.text)];
  }).toEqual([tomorrow, ["צוות שלד - 6", "צוות טפסנות - 4"], ["מנוף 30 טון"], ["חשמלאי - אבו מוחמד"], ["מודד - סימון צירים"]]);

  // a second project; an added project isn't offered again
  await page.locator("#dpAddProject").click();
  await expect(page.locator('#dpPickerList .dp-pick[data-sheet="pA"]')).toHaveCount(0);
  await page.locator("#dpPickerCancel").click();
  await addColumn(page, "pB");
  await expect(page.locator(".dp-proj .dp-proj-name")).toHaveText(["בניין A", "וילה B"]);
  await expect(page.locator(".dp-proj").first()).toHaveAttribute("data-sheet", "pA");

  // an emptied line goes away
  await cell(page, "crews", "pA").locator(".dp-line").nth(1).fill("");
  await page.locator(".dp-cat").first().click();
  await expect(cell(page, "crews", "pA").locator(".dp-line")).toHaveCount(1);
  await expect.poll(async () => ((await plansOf(page, "pA"))[0].crews || []).map((l) => l.text)).toEqual(["צוות שלד - 6"]);

  // the next day is empty; back again - the same table
  await page.locator("#dpNextDay").click();
  await expect(page.locator(".dp-proj")).toHaveCount(0);
  await page.locator("#dpPrevDay").click();
  await expect(page.locator(".dp-proj")).toHaveCount(2);
  await expect(cell(page, "equipment", "pA").locator(".dp-line")).toHaveValue("מנוף 30 טון");

  // removing a column with lines asks first (the harness answers yes)
  const asked = [];
  page.on("dialog", (d) => asked.push(d.message()));
  await page.locator('.dp-proj[data-sheet="pA"] .dp-col-x').click();
  await expect(page.locator(".dp-proj")).toHaveCount(1);
  await expect.poll(async () => (await plansOf(page, "pA")).length).toBe(0);
  expect(asked).toEqual([expect.stringContaining("בניין A")]);
});

test("PDF: the preview shows the table, share sends a PDF file", async ({ page }) => {
  await openDayPlan(page);
  await addColumn(page, "pA");
  await cell(page, "crews", "pA").locator(".dp-line").fill("צוות שלד");
  await addLine(page, "equipment", "pA", "בובקט");
  await page.locator("#dpPdfPreviewBtn").click();
  await expect(page.locator("#dpPreview")).toBeVisible();
  const pdf = page.locator("#dpPreviewPage .dp-pdf");
  await expect(pdf.locator(".dp-pdf-title")).toContainText("סידור עבודה ל");
  await expect(pdf.locator("img.dp-pdf-brand")).toHaveAttribute("alt", "ITASK");
  await expect(pdf.locator(".dp-pdf-table tr").first().locator("th")).toHaveText(["", "בניין A"]);
  await expect(pdf.locator(".dp-pdf-cat .dp-cat-name")).toHaveText(["צוותים", "כלים", "קבלנים", "מודדים", "תיאור עבודות"]);
  await expect(pdf.locator(".dp-pdf-line")).toHaveText(["צוות שלד", "בובקט"]);
  await page.locator("#dpPreviewShare").click();
  await expect.poll(() => page.evaluate(() => window.__sharedFiles), { timeout: 15000 }).toEqual([[expect.stringMatching(/^סידור למחר .*\.pdf\|application\/pdf$/)]]);
  await page.locator("#dpPreviewClose").click();
  await expect(page.locator("#dpPreview")).toBeHidden();
});

test("copy the latest earlier day's plan into the day", async ({ page }) => {
  await openDayPlan(page);
  const asked = [];
  page.on("dialog", (d) => asked.push(d.message()));
  // nothing earlier yet
  await page.locator("#dpCopyPrev").click();
  await expect(page.locator(".dp-proj")).toHaveCount(0);
  expect(asked).toEqual([]);
  // a plan for the day, then two days on: copy it
  await addColumn(page, "pB");
  await cell(page, "crews", "pB").locator(".dp-line").fill("צוות ריצוף");
  await addLine(page, "surveyors", "pB", "מודד");
  await addColumn(page, "pA");
  await cell(page, "crews", "pA").locator(".dp-line").fill("צוות שלד");
  const day = await page.locator("#dpDateInput").inputValue();
  await page.locator("#dpNextDay").click();
  await page.locator("#dpNextDay").click();
  await expect(page.locator(".dp-proj")).toHaveCount(0);
  await page.locator("#dpCopyPrev").click();
  expect(asked).toHaveLength(1);
  await expect(page.locator(".dp-proj .dp-proj-name")).toHaveText(["וילה B", "בניין A"]);
  await expect(cell(page, "crews", "pB").locator(".dp-line")).toHaveValue("צוות ריצוף");
  await expect(cell(page, "surveyors", "pB").locator(".dp-line")).toHaveValue("מודד");
  const copiedDay = await page.locator("#dpDateInput").inputValue();
  await expect.poll(async () => (await plansOf(page, "pA")).map((p) => p.date + ":" + p.crews.map((l) => l.text).join())).toEqual([day + ":צוות שלד", copiedDay + ":צוות שלד"]);
  // the copy is its own: editing it leaves the earlier day as it was
  await cell(page, "crews", "pA").locator(".dp-line").fill("צוות שלד ב");
  await expect.poll(async () => (await plansOf(page, "pA")).map((p) => p.crews[0].text)).toEqual(["צוות שלד", "צוות שלד ב"]);
});

test("▾ on a line: a pick from the הזנת נתונים folders of the row", async ({ page }) => {
  await page.addInitScript(() => { navigator.share = () => Promise.resolve(); });
  const dir = {
    workers: [{ id: "w1", name: "אחמד" }], crews: [{ id: "c1", name: "צוות אבו חסן" }],
    operators: [{ id: "o1", name: "סמיר - מחפר" }], surveyors: [{ id: "s1", name: "מודד יוסי" }]
  };
  await openWithSharedProject(page, { phone: ME, sheets: [Object.assign({}, A, { officeDirectory: dir }), B] });
  await page.locator("#toolboxBtn").click();
  await page.locator("#toolboxDayPlan").click();
  await addColumn(page, "pA");
  // crews: workers + crews
  const crews = cell(page, "crews", "pA");
  await crews.locator(".dp-drop").click();
  await expect(page.locator("#dpPickerTitle")).toHaveText("צוותים");
  await expect(page.locator("#dpPickerList .dp-pick")).toHaveText(["אחמד", "צוות אבו חסן"]);
  await page.locator("#dpPickerList .dp-pick", { hasText: "צוות אבו חסן" }).click();
  await expect(page.locator("#dpPicker")).toBeHidden();
  await expect(crews.locator(".dp-line")).toHaveValue("צוות אבו חסן");
  // equipment: operators; surveyors: surveyors
  await cell(page, "equipment", "pA").locator(".dp-add-line").click();
  await cell(page, "equipment", "pA").locator(".dp-drop").click();
  await expect(page.locator("#dpPickerList .dp-pick")).toHaveText(["סמיר - מחפר"]);
  await page.locator("#dpPickerList .dp-pick").click();
  await cell(page, "surveyors", "pA").locator(".dp-add-line").click();
  await cell(page, "surveyors", "pA").locator(".dp-drop").click();
  await expect(page.locator("#dpPickerList .dp-pick")).toHaveText(["מודד יוסי"]);
  // cancelled on an empty line: the line goes
  await page.locator("#dpPickerCancel").click();
  await expect(cell(page, "surveyors", "pA").locator(".dp-line")).toHaveCount(0);
  await expect.poll(async () => {
    const p = (await plansOf(page, "pA"))[0] || {};
    return [(p.crews || []).map((l) => l.text), (p.equipment || []).map((l) => l.text), (p.surveyors || []).length];
  }).toEqual([["צוות אבו חסן"], ["סמיר - מחפר"], 0]);
  // typing still works next to it
  await cell(page, "crews", "pA").locator(".dp-line").fill("צוות אבו חסן - 5");
  await expect.poll(async () => (await plansOf(page, "pA"))[0].crews[0].text).toBe("צוות אבו חסן - 5");
});

test("undo: typing, a removed column, an added column - one step at a time", async ({ page }) => {
  await openDayPlan(page);
  await expect(page.locator("#dpUndoBtn")).toBeDisabled();
  await addColumn(page, "pA");
  await cell(page, "crews", "pA").locator(".dp-line").fill("צוות שלד");
  await addLine(page, "equipment", "pA", "מנוף");
  await page.locator(".dp-cat").first().click();
  await expect.poll(async () => ((await plansOf(page, "pA"))[0].equipment || []).map((l) => l.text)).toEqual(["מנוף"]);
  // the column removed, then back
  await page.locator('.dp-proj[data-sheet="pA"] .dp-col-x').click();
  await expect(page.locator(".dp-proj")).toHaveCount(0);
  await expect.poll(async () => (await plansOf(page, "pA")).length).toBe(0);
  await page.locator("#dpUndoBtn").click();
  await expect(page.locator(".dp-proj")).toHaveCount(1);
  await expect(cell(page, "equipment", "pA").locator(".dp-line")).toHaveValue("מנוף");
  await expect.poll(async () => ((await plansOf(page, "pA"))[0] || {}).crews?.map((l) => l.text)).toEqual(["צוות שלד"]);
  // the equipment line typed - undone
  await page.locator("#dpUndoBtn").click();
  await expect(cell(page, "equipment", "pA").locator(".dp-line")).toHaveCount(0);
  await expect(cell(page, "crews", "pA").locator(".dp-line")).toHaveValue("צוות שלד");
  // the crews line typed - undone, then the column added - undone
  await page.locator("#dpUndoBtn").click();
  await expect(cell(page, "crews", "pA").locator(".dp-line")).toHaveCount(0);
  await page.locator("#dpUndoBtn").click();
  await expect(page.locator(".dp-proj")).toHaveCount(0);
  await expect(page.locator("#dpUndoBtn")).toBeDisabled();
  await expect.poll(async () => (await plansOf(page, "pA")).length).toBe(0);
});

test("תיאור עבודות: free lines that wrap and grow, or ▾ - the activities of the project's work plan due that day", async ({ page }) => {
  await page.addInitScript(() => { navigator.share = () => Promise.resolve(); });
  const iso = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const workPlan = [
    { id: "w1", name: "עבודות עפר", start: iso(-5), end: iso(10), status: "todo", progress: 0 },
    { id: "w2", name: "ריצוף", start: iso(30), end: iso(40), status: "todo", progress: 0 },
    { id: "w3", name: "יסודות", start: iso(-20), end: iso(20), status: "done", progress: 100 },
    { id: "w4", name: "קירות תומכים", start: iso(-2), end: iso(5), status: "todo", progress: 30 },
  ];
  await openWithSharedProject(page, { phone: ME, sheets: [Object.assign({}, A, { workPlan }), B] });
  await page.locator("#toolboxBtn").click();
  await page.locator("#toolboxDayPlan").click();
  await addColumn(page, "pA");
  const works = cell(page, "works", "pA");
  await expect(page.locator('tr[data-row="works"] .dp-cat-name')).toHaveText("תיאור עבודות");
  // ▾: those under way that day first, then the rest not done; none done
  await works.locator(".dp-add-line").click();
  await works.locator(".dp-drop").click();
  await expect(page.locator("#dpPickerTitle")).toHaveText("תיאור עבודות");
  await expect(page.locator("#dpPickerList .dp-pick")).toHaveText(["עבודות עפר", "קירות תומכים", "ריצוף"]);
  await page.locator("#dpPickerList .dp-pick", { hasText: "קירות תומכים" }).click();
  await expect(works.locator(".dp-line")).toHaveValue("קירות תומכים");
  // a long description: wraps onto more lines, the box grows
  await works.locator(".dp-add-line").click();
  const long = works.locator(".dp-line").last();
  const h0 = (await long.boundingBox()).height;
  await long.fill("יציקת בטון רזה לקירות התומכים בציר הצפוני, כולל הכנת הטפסות, הברזל וזימון משאבה למשמרת בוקר");
  expect((await long.boundingBox()).height).toBeGreaterThan(h0 + 10);
  await expect.poll(async () => (((await plansOf(page, "pA"))[0] || {}).works || []).map((l) => l.text)).toEqual(["קירות תומכים", "יציקת בטון רזה לקירות התומכים בציר הצפוני, כולל הכנת הטפסות, הברזל וזימון משאבה למשמרת בוקר"]);
  // in the PDF too, last
  await page.locator("#dpPdfPreviewBtn").click();
  await expect(page.locator(".dp-pdf-cat .dp-cat-name").last()).toHaveText("תיאור עבודות");
  await expect(page.locator("#dpPreviewPage .dp-pdf-table tr").last()).toContainText("קירות תומכים");
});

test("the PDF preview zooms with two fingers about the point between them, and a double tap", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 820 });
  await openDayPlan(page);
  await addColumn(page, "pA");
  await cell(page, "crews", "pA").locator(".dp-line").fill("צוות שלד - 6");
  await addColumn(page, "pB");
  await cell(page, "crews", "pB").locator(".dp-line").fill("צוות ריצוף");
  await page.locator("#dpPdfPreviewBtn").click();
  await expect(page.locator("#dpPreview")).toBeVisible();
  const scale = () => page.evaluate(() => document.querySelector("#dpPreviewPage .dp-pdf").getBoundingClientRect().width);
  const w0 = await scale();
  // the spot of the page under the fingers' middle
  const line = page.locator("#dpPreviewPage .dp-pdf-line", { hasText: "צוות ריצוף" });
  const b = await line.boundingBox();
  const mid = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, d) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: mid.x - d, y: mid.y, id: 1 }, { x: mid.x + d, y: mid.y, id: 2 }] });
  await touch("touchStart", 20);
  for (let d = 30; d <= 80; d += 10) await touch("touchMove", d);
  await touch("touchEnd");
  const w1 = await scale();
  expect(w1 / w0).toBeGreaterThan(3.8); // fingers 40 -> 160 apart: 4 times (the most)
  const b1 = await line.boundingBox();
  expect(Math.abs(b1.x + b1.width / 2 - mid.x)).toBeLessThan(12); // still under the fingers
  expect(Math.abs(b1.y + b1.height / 2 - mid.y)).toBeLessThan(12);
  // a double tap: back to the whole page
  for (let i = 0; i < 2; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 100, y: 300, id: 1 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
  await expect.poll(scale).toBeCloseTo(w0, 0);
  // opened again: the whole page
  await page.locator("#dpPreviewClose").click();
  await page.locator("#dpPdfPreviewBtn").click();
  expect(await scale()).toBeCloseTo(w0, 0);
});

test("a long press on a written line: delete it (asked first); ↶ brings it back", async ({ page }) => {
  await openDayPlan(page);
  await addColumn(page, "pA");
  await cell(page, "crews", "pA").locator(".dp-line").fill("צוות שלד - 6");
  await addLine(page, "crews", "pA", "צוות טפסנות - 4");
  await expect.poll(async () => (((await plansOf(page, "pA"))[0] || {}).crews || []).length).toBe(2);
  // the question, answered here
  await page.evaluate(() => { window.__asked = []; window.__answer = false; window.confirm = (m) => { window.__asked.push(m); return window.__answer; }; });
  const asked = () => page.evaluate(() => window.__asked);
  const second = cell(page, "crews", "pA").locator(".dp-line").nth(1);
  const hold = async (loc) => {
    const b = await loc.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(800);
    await page.mouse.up();
  };
  // a short tap only types
  await second.click();
  expect(await asked()).toEqual([]);
  // held: asked; "no" keeps it
  await hold(second);
  await expect.poll(async () => (await asked()).length).toBe(1);
  expect((await asked())[0]).toBe('למחוק את השורה "צוות טפסנות - 4"?');
  await expect(cell(page, "crews", "pA").locator(".dp-line")).toHaveCount(2);
  // "yes": gone, saved
  await page.evaluate(() => { window.__answer = true; });
  await hold(second);
  await expect(cell(page, "crews", "pA").locator(".dp-line")).toHaveCount(1);
  await expect.poll(async () => ((await plansOf(page, "pA"))[0].crews || []).map((l) => l.text)).toEqual(["צוות שלד - 6"]);
  // ↶: back
  await page.locator("#dpUndoBtn").click();
  await expect(cell(page, "crews", "pA").locator(".dp-line")).toHaveCount(2);
  await expect.poll(async () => ((await plansOf(page, "pA"))[0].crews || []).map((l) => l.text)).toEqual(["צוות שלד - 6", "צוות טפסנות - 4"]);
});
