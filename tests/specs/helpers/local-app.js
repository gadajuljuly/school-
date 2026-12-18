// Runs tasks.html with no backend at all (Supabase/Firebase/CDNs blocked,
// so the app falls back to its local-only mode) and, optionally, with a
// fake Capacitor bridge standing in for the Android app's native plugins:
// ItaskAlarm (alarm-clock reminders, widget), ItaskCalendar (the phone's
// calendar, kept in memory) and SpeechRecognition (voice commands). The fakes record every call in
// window.__native so tests can check what the app asked the phone to do.
// Fully deterministic and offline - runs the same locally and in CI.

const NATIVE_FAKE = () => {
  const native = (window.__native = {
    alarms: [], alarmCalls: 0, widget: null,
    events: {}, nextEventId: 100, saved: [], deleted: [],
  });
  const ok = (v) => Promise.resolve(v);
  const instancesBetween = (from, to) => Object.values(native.events)
    .filter((e) => e.start < to && e.end > from)
    .map((e) => ({ eventId: e.id, title: e.title, begin: e.start, end: e.end, allDay: !!e.allDay,
      calendarId: e.calendarId, color: -16737844, location: e.location || "", rrule: e.rrule || null }));
  window.Capacitor = {
    isNativePlatform: () => true,
    getPlatform: () => "android",
    Plugins: {
      ItaskAlarm: {
        setAlarms: ({ alarms }) => { native.alarms = alarms; native.alarmCalls++; return ok(); },
        takeTurnedOffAlarms: () => ok({ ids: native.turnedOff ? native.turnedOff.splice(0) : [] }),
        takeLaunchView: () => ok(null),
        // files shared in from another app (copied to the cache natively)
        readSharedFile: ({ path }) => ok({ data: btoa("bytes of " + path) }),
        // tests send a launch view (the widget's taps) through native.listeners.launchView
        addListener: (name, fn) => { (native.listeners = native.listeners || {})[name] = fn; return ok({ remove() {} }); },
        setWidgetData: (d) => { native.widget = d; return ok(); },
        canScheduleExact: () => ok({ value: true }),
        openExactAlarmSettings: () => ok(),
        openFile: (o) => { (native.opened = native.opened || []).push(o); return ok(); },
        // the assistant bubble (version 29) only when a test sets window.__bubble
        features: () => ok(Object.assign({ quietAlarms: true, floatingTask: true }, window.__bubble ? { assistantBubble: true } : {}, window.__printPdf ? { printPdf: true } : {})),
        // Android's print screen (app version 32+, when window.__printPdf)
        printPdf: (o) => { (native.printed = native.printed || []).push(o); return ok(); },
        bubbleStatus: () => ok({ on: !!native.bubbleOn, canDraw: !window.__floatNoPermission }),
        setBubbleOn: ({ on }) => { native.bubbleOn = on; return ok(); },
        // the floating task: on, and allowed over other apps unless a test says otherwise
        floatStatus: () => ok({ on: native.floatOn !== false, canDraw: !window.__floatNoPermission }),
        setFloatOn: ({ on }) => { native.floatOn = on; return ok(); },
        openFloatSettings: () => { native.floatSettingsOpened = (native.floatSettingsOpened || 0) + 1; return ok(); },
        // the see-through window (version 39, Android 11+) only when a test sets window.__floatWindow
        windowMode: () => ok({ floating: !!window.__floatWindow }),
      },
      // the on-phone model, only when a test sets window.__fakeAi(prompt) -> reply
      ...(window.__fakeAi ? { ItaskAI: {
        available: () => ok({ available: true, status: "available" }),
        generate: ({ prompt }) => { (native.aiPrompts = native.aiPrompts || []).push(prompt); return ok({ text: window.__fakeAi(prompt) }); },
      } } : {}),
      Filesystem: {
        writeFile: ({ path, data }) => { (native.files = native.files || []).push({ path, size: (data || "").length }); return ok({ uri: "file:///cache/" + path }); },
      },
      Share: {
        share: (o) => { (native.shared = native.shared || []).push(o); return ok({}); },
      },
      // the phone's contacts: pickContact hands over window.__pickContact ({ name, tel })
      Contacts: {
        checkPermissions: () => ok({ contacts: "granted" }),
        requestPermissions: () => ok({ contacts: "granted" }),
        getContacts: () => ok({ contacts: [] }),
        pickContact: () => window.__pickContact
          ? ok({ contact: { name: { display: window.__pickContact.name }, phones: [{ number: window.__pickContact.tel }] } })
          : Promise.reject(new Error("cancelled")),
      },
      // the phone's speech recognizer: "hears" window.__voiceSay (a list: one line per listen)
      SpeechRecognition: {
        requestPermissions: () => ok({ speechRecognition: "granted" }),
        start: (o) => { (native.speech = native.speech || []).push(o); return ok({ matches: [(Array.isArray(window.__voiceSay) ? window.__voiceSay.shift() : window.__voiceSay) || ""] }); },
        stop: () => ok(),
      },
      ItaskCalendar: {
        checkPermissions: () => ok({ calendar: "granted" }),
        requestPermissions: () => ok({ calendar: "granted" }),
        listCalendars: () => ok({ calendars: [{ id: 1, name: "Test", account: "test", color: -16737844, writable: true, primary: true }] }),
        listEvents: ({ from, to }) => ok({ events: instancesBetween(from, to) }),
        getEvent: ({ eventId }) => {
          const e = native.events[eventId];
          if (!e) return Promise.reject(new Error("no event"));
          return ok({ eventId: e.id, title: e.title, dtstart: e.start, dtend: e.end, allDay: !!e.allDay,
            calendarId: e.calendarId, location: e.location || "", description: e.description || "", rrule: e.rrule || null, reminders: [] });
        },
        saveEvent: (p) => {
          const id = p.eventId != null ? p.eventId : native.nextEventId++;
          native.events[id] = { id, title: p.title, start: p.start, end: p.end, allDay: p.allDay,
            calendarId: p.calendarId, location: p.location, description: p.description, rrule: p.rrule || null };
          native.saved.push({ ...p, eventId: id });
          return ok({ eventId: id });
        },
        deleteEvent: ({ eventId }) => { delete native.events[eventId]; native.deleted.push(eventId); return ok(); },
      },
    },
  };
};

async function openLocalApp(page, { native = false, data = null, calendarEvents = null, home = false, weather = null, zoom = false } = {}) {
  page.on("pageerror", (err) => console.log(`[pageerror] ${err}`));
  // the page at its designed size, unless a test is about the scaling to the phone's width
  if (!zoom) await page.addInitScript(() => { window.__noAppZoom = true; });
  // the app opens on 🏠 היום שלי; the tests open on the project unless they ask
  if (!home) await page.addInitScript(() => { if (localStorage.getItem("itask-home-start") == null) localStorage.setItem("itask-home-start", "0"); });
  // only the app's own files - no Supabase, Firebase or CDNs
  await page.route("**/*", (route) => {
    const url = route.request().url();
    // the real Supabase / Firebase stay out (as when they came from their
    // CDNs): the tests run on the fake backend
    if (/\/vendor\/(supabase-js|firebase-)/.test(url)) return route.abort();
    if (url.startsWith("http://localhost")) return route.continue();
    // the weather (open-meteo), when the test gives an answer
    if (weather && /api\.open-meteo\.com\/v1\/forecast/.test(url)) return route.fulfill({ contentType: "application/json", body: JSON.stringify(weather) });
    if (weather && weather.town && /geocoding-api\.open-meteo\.com/.test(url)) return route.fulfill({ contentType: "application/json", body: JSON.stringify({ results: [weather.town] }) });
    return route.abort();
  });
  if (native) await page.addInitScript(NATIVE_FAKE);
  // events already in the fake phone calendar: [{id, title, start, end}]
  if (native && calendarEvents) {
    await page.addInitScript((evs) => {
      evs.forEach((e) => { window.__native.events[e.id] = Object.assign({ calendarId: 1 }, e); });
    }, calendarEvents);
  }
  if (data) {
    await page.addInitScript((d) => {
      if (!sessionStorage.getItem("__seeded")) {
        localStorage.setItem("daily-tasks-sheets-v1", JSON.stringify(d));
        sessionStorage.setItem("__seeded", "1");
      }
    }, data);
  }
  // auto-accept confirm()/alert() like a user tapping OK
  page.on("dialog", (d) => d.accept());
  await page.goto("/tasks.html");
  await page.locator("#appRoot").waitFor({ state: "visible" });
  await page.locator("#appLoadingOverlay").waitFor({ state: "hidden" });
}

// Long-press (the app's 600ms+ hold) on an element.
async function longPress(page, locator, ms = 1300) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("element not visible for long-press");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

// A typed line is added as a task; a note is made from it with the
// long-press menu's "הפוך למזכרת".
async function addTask(page, text, type = "task") {
  await page.locator("#taskInput").fill(text);
  await page.locator("#addForm button[type=submit]").click();
  const row = page.locator("#taskList li.task", { hasText: text });
  await row.waitFor();
  if (type === "note") {
    await longPress(page, row);
    await page.locator("#convertToNoteBtn").click();
    await page.locator("#moveTaskOverlay").waitFor({ state: "hidden" });
  }
  return row;
}

module.exports = { openLocalApp, longPress, addTask };

// An in-memory stand-in for the Supabase client, installed in the page via
// window.__itaskTestHooks().setBackendForTest. Supports the query-builder
// chains the app uses (select/update/upsert/insert/delete + eq +
// maybeSingle, awaited as a promise) over plain arrays of rows, logs every
// call in window.__backend.log, and can simulate another member writing
// between this device's read and its write (window.__backend.interfere).
const FAKE_BACKEND = () => {
  const tables = {};
  const backend = (window.__backend = { tables, log: [], interfere: null, seq: 0 });
  const clone = (o) => JSON.parse(JSON.stringify(o));
  function from(table) {
    const st = { table, op: "select", filters: [], ins: [], cols: null, payload: null, single: false };
    const rows = () => (tables[table] = tables[table] || []);
    const match = (r) => st.filters.every(([c, v]) => r[c] === v) && st.ins.every(([c, vs]) => vs.indexOf(r[c]) !== -1);
    // select("a, b"): only those columns, like the real server
    const pick = (r) => {
      if (!st.cols || st.cols.trim() === "*") return r;
      const o = {};
      st.cols.split(",").map((c) => c.trim()).forEach((c) => { if (c in r) o[c] = r[c]; });
      return o;
    };
    function run() {
      if (backend.interfere && backend.interfere(st, tables)) backend.interfere = null;
      backend.log.push({ table, op: st.op, cols: st.cols, filters: st.filters.slice(), ins: st.ins.slice(), payload: st.payload && clone(st.payload) });
      if (st.op === "select") {
        const m = rows().filter(match).map(clone).map(pick);
        return { data: st.single ? m[0] || null : m, error: null };
      }
      if (st.op === "update") {
        const m = rows().filter(match);
        m.forEach((r) => Object.assign(r, clone(st.payload)));
        return { data: m.map((r) => ({ id: r.id })), error: null };
      }
      if (st.op === "upsert" || st.op === "insert") {
        const written = [];
        [].concat(st.payload).forEach((p) => {
          const ex = p.id != null && rows().find((r) => r.id === p.id);
          if (ex) { Object.assign(ex, clone(p)); written.push(clone(ex)); return; }
          const row = Object.assign({ id: "row" + (++backend.seq), created_at: new Date(Date.now() + backend.seq).toISOString(), status: "pending" }, clone(p));
          rows().push(row);
          written.push(clone(row));
        });
        return { data: written, error: null };
      }
      if (st.op === "delete") {
        tables[table] = rows().filter((r) => !match(r));
        return { data: null, error: null };
      }
      return { data: null, error: null };
    }
    const b = {
      select(cols) { if (st.op === "select") st.cols = cols || null; return b; },
      eq(c, v) { st.filters.push([c, v]); return b; },
      neq() { return b; }, in(c, vs) { st.ins.push([c, vs]); return b; }, order() { return b; }, limit() { return b; },
      contains() { return b; }, or() { return b; }, filter() { return b; }, gte() { return b; }, lte() { return b; },
      maybeSingle() { st.single = true; return b; },
      single() { st.single = true; return b; },
      update(p) { st.op = "update"; st.payload = p; return b; },
      upsert(p) { st.op = "upsert"; st.payload = p; return b; },
      insert(p) { st.op = "insert"; st.payload = p; return b; },
      delete() { st.op = "delete"; return b; },
      then(res, rej) { return Promise.resolve().then(run).then(res, rej); },
    };
    return b;
  }
  const ok = (data) => Promise.resolve({ data, error: null });
  backend.uploads = [];
  backend.client = {
    from,
    storage: {
      from: (bucket) => ({
        upload: (path, blob) => { backend.uploads.push({ bucket, path, size: blob && blob.size }); return ok({ path }); },
        remove: (paths) => ok(paths),
        createSignedUrl: (path) => ok({ signedUrl: "about:blank#" + path }),
        getPublicUrl: (path) => ({ data: { publicUrl: "about:blank#" + path } }),
      }),
    },
    // a test sets window.__fnReplies[name] = (body) => data to answer a function
    functions: { invoke: (name, o) => {
      backend.log.push({ fn: name, body: o && o.body });
      const reply = window.__fnReplies && window.__fnReplies[name];
      return Promise.resolve({ data: reply ? reply(o && o.body) : null, error: null });
    } },
    channel: () => { const c = { on: () => c, subscribe: () => c }; return c; },
    removeChannel: () => {},
  };
};

// Opens the app offline with the fake backend and one shared project.
async function openWithSharedProject(page, { phone = "+972500000001", sheet, sheets, native = false, calendarEvents = null, home = false, weather = null, zoom = false }) {
  sheets = sheets || [sheet];
  await page.addInitScript(() => { window.__itaskTestHooks = (h) => { window.__hooks = h; }; });
  await page.addInitScript(FAKE_BACKEND);
  await openLocalApp(page, { native, calendarEvents, home, weather, zoom });
  await page.evaluate(({ phone, sheets }) => {
    const copy = (o) => JSON.parse(JSON.stringify(o));
    window.__backend.tables.shared_projects = sheets.map((sheet) => ({
      id: sheet.id, name: sheet.name, members: sheet.members, created_by: sheet.createdBy || phone,
      data: { tasks: copy(sheet.tasks || []), reports: [], siteLogs: copy(sheet.siteLogs || []), files: [], folders: null, ended: false, workPlan: copy(sheet.workPlan || []), workHammocks: copy(sheet.workHammocks || []), workGroups: copy(sheet.workGroups || []), rebarOrders: copy(sheet.rebarOrders || []), workBaseline: copy(sheet.workBaseline || null), sketches: copy(sheet.sketches || []) },
      data_version: 1, messages: [], messages_version: 1, hidden_from_office: !!sheet.private,
    }));
    window.__hooks.setBackendForTest(window.__backend.client, phone);
    sheets.forEach((sheet) => window.__hooks.addSharedSheetForTest(Object.assign({
      shared: true, memberNames: {}, messages: [], reports: [], siteLogs: [], tasks: [], createdBy: phone, hiddenFromOffice: !!sheet.private,
      _syncedData: { tasks: copy(sheet.tasks || []), reports: [], siteLogs: copy(sheet.siteLogs || []), ended: false, endedDate: null, logoId: null },
    }, copy(sheet))));
  }, { phone, sheets });
}

module.exports.FAKE_BACKEND = FAKE_BACKEND;
module.exports.openWithSharedProject = openWithSharedProject;
