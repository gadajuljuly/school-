  // ---------------------------------------------------------------------
  // 📋 סידור למחר (the toolbox): which crews and which equipment go to which
  // site on a given day (tomorrow by default). Two views of the same data:
  //  - כל הפרויקטים: the whole day across the projects - each project's
  //    crews and equipment, the totals, and a warning when the same crew or
  //    machine was put in two projects;
  //  - לפי פרויקט: one project's arrangement, edited - its start time, its
  //    crews (name, how many, a note), its equipment (name, how many, a
  //    note) and notes, or copied from its previous arrangement.
  // It doesn't replace the work plan (what is done, when) - it says who and
  // what is on site. Kept on each project (sheet.dayPlans, one per date),
  // shared with its members; shared on WhatsApp as text.
  // ---------------------------------------------------------------------
  var dayPlanView = document.getElementById("dayPlanView");
  var dpAllEl = document.getElementById("dpAll");
  var dpProjectEl = document.getElementById("dpProject");
  var dpProjectSelect = document.getElementById("dpProjectSelect");
  var DP_TAB_KEY = "itask-dayplan-tab";
  var DP_KEEP_DAYS = 120;
  var dp = { date: null, tab: "all", sheetId: null, draft: null, saveTimer: null };

  function dpCopy(x) { return JSON.parse(JSON.stringify(x)); }
  function dpSheets() {
    return allSheets().filter(function (s) {
      return s.id !== HEAD_OFFICE_SHEET_ID && !s.ended && !(typeof hiddenSharedProjectIds !== "undefined" && hiddenSharedProjectIds[s.id]);
    }).sort(typeof compareSheetNames === "function" ? compareSheetNames : function (a, b) { return String(a.name).localeCompare(String(b.name)); });
  }
  function dpSheet(id) { return allSheets().find(function (s) { return s.id === id; }); }
  function dpPlanOf(sheet, date) {
    return ((sheet && sheet.dayPlans) || []).find(function (p) { return p.date === date; }) || null;
  }
  function dpEmptyPlan(date) { return { date: date, start: "", crews: [], equipment: [], notes: "" }; }
  function dpIsEmpty(p) {
    return !p || (!p.start && !(p.notes || "").trim() && !(p.crews || []).some(dpRowFilled) && !(p.equipment || []).some(dpRowFilled));
  }
  function dpRowFilled(r) { return !!(r && ((r.name || "").trim() || (r.note || "").trim() || r.count)); }
  // the default day: tomorrow - Sunday when tomorrow is Saturday
  function dpDefaultDate() {
    var d = addDaysToISO(todayISO(), 1);
    var p = d.split("-");
    if (new Date(+p[0], +p[1] - 1, +p[2]).getDay() === 6) d = addDaysToISO(d, 1);
    return d;
  }
  function dpNum(v) {
    var n = parseFloat(String(v == null ? "" : v).replace(",", "."));
    return isFinite(n) && n > 0 ? n : 0;
  }

  // ---- saving ---------------------------------------------------------------------------------------
  function dpPersist(sheetId, plan) {
    var sheet = dpSheet(sheetId);
    if (!sheet) return Promise.resolve();
    var oldest = addDaysToISO(todayISO(), -DP_KEEP_DAYS);
    var mutate = function (list) {
      list = (list || []).filter(function (p) { return p.date !== plan.date && p.date >= oldest; });
      if (!dpIsEmpty(plan)) list.push(dpCopy(plan));
      list.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
      return list;
    };
    sheet.dayPlans = mutate(sheet.dayPlans);
    if (!sheet.shared) { saveData(); return Promise.resolve(); }
    if (!supabaseClient) return Promise.resolve();
    return updateSharedSheetDataSafely(sheet.id, function (current) {
      return Object.assign({}, current, { dayPlans: mutate(current.dayPlans) });
    }).then(function (newData) {
      var live = sharedSheets.find(function (s) { return s.id === sheet.id; });
      if (live && newData) live.dayPlans = newData.dayPlans || [];
    }, function () {
      showToast(tr("dpSaveError"), 3500);
    });
  }
  function dpSaveSoon() {
    clearTimeout(dp.saveTimer);
    dp.saveTimer = setTimeout(dpSaveNow, 800);
    dpRenderTotals();
  }
  function dpSaveNow() {
    clearTimeout(dp.saveTimer);
    dp.saveTimer = null;
    if (!dp.draft || !dp.sheetId) return Promise.resolve();
    dp.draft.updatedAt = Date.now();
    dp.draft.by = myPhoneNumber || null;
    return dpPersist(dp.sheetId, dp.draft);
  }

  // ---- the day ----------------------------------------------------------------------------------------
  function dpRenderDate() {
    var wd = typeof weekdayName === "function" ? weekdayName(dp.date) : "";
    document.getElementById("dpDateLabel").textContent = (wd ? wd + " " : "") + isoToDisplay(dp.date);
    document.getElementById("dpDateInput").value = dp.date;
  }
  function dpSetDate(date) {
    if (!date || date === dp.date) return;
    var pending = dp.saveTimer ? dpSaveNow() : Promise.resolve();
    dp.date = date;
    dpRenderDate();
    pending.then(function () {
      dpLoadDraft();
      dpRender();
    });
  }
  document.getElementById("dpPrevDay").addEventListener("click", function () { dpSetDate(addDaysToISO(dp.date, -1)); });
  document.getElementById("dpNextDay").addEventListener("click", function () { dpSetDate(addDaysToISO(dp.date, 1)); });
  document.getElementById("dpDateInput").addEventListener("change", function () { dpSetDate(this.value); });

  // ---- the tabs -----------------------------------------------------------------------------------------
  function dpSetTab(tab) {
    if (dp.saveTimer) dpSaveNow();
    dp.tab = tab;
    try { localStorage.setItem(DP_TAB_KEY, tab); } catch (e) {}
    dpRender();
  }
  document.getElementById("dpTabAll").addEventListener("click", function () { dpSetTab("all"); });
  document.getElementById("dpTabProject").addEventListener("click", function () { dpLoadDraft(); dpSetTab("project"); });

  function dpRender() {
    document.getElementById("dpTabAll").classList.toggle("on", dp.tab === "all");
    document.getElementById("dpTabProject").classList.toggle("on", dp.tab === "project");
    dpAllEl.hidden = dp.tab !== "all";
    dpProjectEl.hidden = dp.tab !== "project";
    dpFillSuggestions();
    if (dp.tab === "all") dpRenderAll(); else dpRenderProject();
  }

  // ---- suggestions: the diary's roles and machines, and every name used before ---------------------------
  function dpBuiltinCrews() {
    return SITE_LOG_ATTENDANCE_COLUMNS.map(function (c) { return tr("siteLogCol" + c.charAt(0).toUpperCase() + c.slice(1)); });
  }
  function dpBuiltinEquip() {
    return SITE_LOG_TOOLS_COLUMNS.map(function (c) { return tr("siteLogCol" + c.charAt(0).toUpperCase() + c.slice(1)); });
  }
  function dpFillSuggestions() {
    var used = { crews: {}, equipment: {} };
    dpSheets().forEach(function (s) {
      (s.dayPlans || []).forEach(function (p) {
        ["crews", "equipment"].forEach(function (k) {
          (p[k] || []).forEach(function (r) { var n = (r.name || "").trim(); if (n) used[k][n] = true; });
        });
      });
    });
    [["dpCrewNames", dpBuiltinCrews(), used.crews], ["dpEquipNames", dpBuiltinEquip(), used.equipment]].forEach(function (x) {
      var list = document.getElementById(x[0]);
      list.innerHTML = "";
      var seen = {};
      Object.keys(x[2]).concat(x[1]).forEach(function (n) {
        if (seen[n]) return;
        seen[n] = true;
        var o = document.createElement("option");
        o.value = n;
        list.appendChild(o);
      });
    });
  }

  // ---- כל הפרויקטים ---------------------------------------------------------------------------------------
  function dpTotals(plans) {
    var workers = 0, machines = 0;
    plans.forEach(function (p) {
      (p.crews || []).forEach(function (r) { if (dpRowFilled(r)) workers += dpNum(r.count) || 1; });
      (p.equipment || []).forEach(function (r) { if (dpRowFilled(r)) machines += dpNum(r.count) || 1; });
    });
    return { workers: workers, machines: machines };
  }
  // the same named crew or machine in two projects on the same day (the
  // generic roles and machine kinds - "פועלים", "מנוף" - aren't one thing)
  function dpConflicts(entries) {
    var generic = {};
    dpBuiltinCrews().concat(dpBuiltinEquip()).forEach(function (n) { generic[n.trim().toLowerCase()] = true; });
    var seen = {};
    entries.forEach(function (e) {
      ["crews", "equipment"].forEach(function (k) {
        (e.plan[k] || []).forEach(function (r) {
          var name = (r.name || "").trim();
          var key = name.toLowerCase();
          if (!name || generic[key]) return;
          var slot = seen[k + "|" + key] = seen[k + "|" + key] || { name: name, projects: [] };
          if (slot.projects.indexOf(e.sheet.name) === -1) slot.projects.push(e.sheet.name);
        });
      });
    });
    return Object.keys(seen).map(function (k) { return seen[k]; }).filter(function (s) { return s.projects.length > 1; });
  }
  function dpEl(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  function dpRowText(r) {
    var n = dpNum(r.count);
    return (r.name || "").trim() + (n ? " ×" + n : "") + ((r.note || "").trim() ? " (" + r.note.trim() + ")" : "");
  }
  function dpRenderAll() {
    dpAllEl.innerHTML = "";
    var sheets = dpSheets();
    if (!sheets.length) { dpAllEl.appendChild(dpEl("div", "library-empty", tr("dpNoProjects"))); return; }
    var entries = sheets.map(function (s) { return { sheet: s, plan: dpPlanOf(s, dp.date) }; });
    var planned = entries.filter(function (e) { return e.plan && !dpIsEmpty(e.plan); });
    var t = dpTotals(planned.map(function (e) { return e.plan; }));
    var sum = dpEl("div", "dp-summary");
    sum.appendChild(dpEl("span", "dp-chip", "👷 " + tr("dpWorkersTotal").replace("{n}", t.workers)));
    sum.appendChild(dpEl("span", "dp-chip", "🚜 " + tr("dpEquipTotal").replace("{n}", t.machines)));
    dpAllEl.appendChild(sum);
    dpConflicts(planned).forEach(function (c) {
      dpAllEl.appendChild(dpEl("div", "dp-conflict", tr("dpConflict").replace("{name}", c.name).replace("{projects}", c.projects.join(", "))));
    });
    // the planned projects first, then the rest
    planned.concat(entries.filter(function (e) { return planned.indexOf(e) === -1; })).forEach(function (e) {
      var card = dpEl("button", "dp-card" + (e.plan && !dpIsEmpty(e.plan) ? "" : " dp-card-empty"));
      card.type = "button";
      card.setAttribute("data-sheet", e.sheet.id);
      var head = dpEl("div", "dp-card-head");
      head.appendChild(dpEl("b", "dp-card-name", e.sheet.name));
      if (e.plan && e.plan.start) head.appendChild(dpEl("span", "dp-card-time", "🕖 " + e.plan.start));
      card.appendChild(head);
      if (!e.plan || dpIsEmpty(e.plan)) {
        card.appendChild(dpEl("div", "dp-card-line dp-muted", tr("dpEmptyProject")));
      } else {
        var crews = (e.plan.crews || []).filter(dpRowFilled);
        var equip = (e.plan.equipment || []).filter(dpRowFilled);
        if (crews.length) card.appendChild(dpEl("div", "dp-card-line", "👷 " + crews.map(dpRowText).join(" · ")));
        if (equip.length) card.appendChild(dpEl("div", "dp-card-line", "🚜 " + equip.map(dpRowText).join(" · ")));
        if ((e.plan.notes || "").trim()) card.appendChild(dpEl("div", "dp-card-line dp-muted", "📝 " + e.plan.notes.trim()));
      }
      card.addEventListener("click", function () {
        dp.sheetId = e.sheet.id;
        dpLoadDraft();
        dpSetTab("project");
      });
      dpAllEl.appendChild(card);
    });
  }

  // ---- לפי פרויקט ----------------------------------------------------------------------------------------
  function dpLoadDraft() {
    var sheets = dpSheets();
    if (!sheets.some(function (s) { return s.id === dp.sheetId; })) {
      var active = activeSheet();
      dp.sheetId = active && sheets.some(function (s) { return s.id === active.id; }) ? active.id : (sheets[0] && sheets[0].id) || null;
    }
    var sheet = dpSheet(dp.sheetId);
    var plan = dpPlanOf(sheet, dp.date);
    dp.draft = plan ? dpCopy(plan) : dpEmptyPlan(dp.date);
    dp.draft.crews = dp.draft.crews || [];
    dp.draft.equipment = dp.draft.equipment || [];
  }
  function dpRenderProject() {
    var sheets = dpSheets();
    dpProjectSelect.innerHTML = "";
    sheets.forEach(function (s) {
      var o = document.createElement("option");
      o.value = s.id;
      o.textContent = s.name;
      dpProjectSelect.appendChild(o);
    });
    if (!dp.draft) dpLoadDraft();
    dpProjectSelect.value = dp.sheetId || "";
    document.getElementById("dpStart").value = dp.draft.start || "";
    document.getElementById("dpNotes").value = dp.draft.notes || "";
    dpRenderRows("crews", document.getElementById("dpCrewRows"), "dpCrewNames", "dpCrewPh");
    dpRenderRows("equipment", document.getElementById("dpEquipRows"), "dpEquipNames", "dpEquipPh");
    dpRenderTotals();
  }
  function dpRenderTotals() {
    var el = document.getElementById("dpProjectTotals");
    if (!dp.draft) { el.textContent = ""; return; }
    var t = dpTotals([dp.draft]);
    el.textContent = "👷 " + t.workers + " · 🚜 " + t.machines;
  }
  function dpRenderRows(kind, box, listId, phKey) {
    box.innerHTML = "";
    dp.draft[kind].forEach(function (r) {
      var row = dpEl("div", "dp-row");
      row.setAttribute("data-id", r.id);
      var name = document.createElement("input");
      name.type = "text";
      name.className = "dp-name";
      name.maxLength = 80;
      name.setAttribute("list", listId);
      name.placeholder = tr(phKey);
      name.value = r.name || "";
      var count = document.createElement("input");
      count.type = "number";
      count.className = "dp-count";
      count.inputMode = "numeric";
      count.min = "0";
      count.step = "1";
      count.placeholder = tr("dpCountPh");
      count.value = r.count || "";
      var note = document.createElement("input");
      note.type = "text";
      note.className = "dp-note";
      note.maxLength = 120;
      note.placeholder = tr("dpNotePh");
      note.value = r.note || "";
      var x = dpEl("button", "dp-x", "✕");
      x.type = "button";
      name.addEventListener("input", function () { r.name = name.value; dpSaveSoon(); });
      count.addEventListener("input", function () { r.count = count.value; dpSaveSoon(); });
      note.addEventListener("input", function () { r.note = note.value; dpSaveSoon(); });
      x.addEventListener("click", function () {
        dp.draft[kind] = dp.draft[kind].filter(function (o) { return o.id !== r.id; });
        dpRenderRows(kind, box, listId, phKey);
        dpSaveSoon();
      });
      row.appendChild(name);
      row.appendChild(count);
      row.appendChild(note);
      row.appendChild(x);
      box.appendChild(row);
    });
  }
  function dpAddRow(kind, boxId, listId, phKey) {
    if (!dp.draft) return;
    dp.draft[kind].push({ id: uid(), name: "", count: "", note: "" });
    var box = document.getElementById(boxId);
    dpRenderRows(kind, box, listId, phKey);
    var inputs = box.querySelectorAll(".dp-name");
    if (inputs.length) inputs[inputs.length - 1].focus();
  }
  document.getElementById("dpAddCrew").addEventListener("click", function () { dpAddRow("crews", "dpCrewRows", "dpCrewNames", "dpCrewPh"); });
  document.getElementById("dpAddEquip").addEventListener("click", function () { dpAddRow("equipment", "dpEquipRows", "dpEquipNames", "dpEquipPh"); });
  document.getElementById("dpStart").addEventListener("input", function () { if (dp.draft) { dp.draft.start = this.value; dpSaveSoon(); } });
  document.getElementById("dpNotes").addEventListener("input", function () { if (dp.draft) { dp.draft.notes = this.value; dpSaveSoon(); } });
  dpProjectSelect.addEventListener("change", function () {
    var to = dpProjectSelect.value;
    var pending = dp.saveTimer ? dpSaveNow() : Promise.resolve();
    pending.then(function () {
      dp.sheetId = to;
      dpLoadDraft();
      dpRenderProject();
    });
  });
  // the project's latest arrangement before this day, copied in
  document.getElementById("dpCopyPrev").addEventListener("click", function () {
    var sheet = dpSheet(dp.sheetId);
    if (!sheet || !dp.draft) return;
    var prev = (sheet.dayPlans || []).filter(function (p) { return p.date < dp.date && !dpIsEmpty(p); })
      .sort(function (a, b) { return a.date < b.date ? 1 : -1; })[0];
    if (!prev) { showToast(tr("dpNoPrev"), 2500); return; }
    if (!dpIsEmpty(dp.draft) && !confirm(tr("dpReplaceConfirm").replace("{date}", isoToDisplay(prev.date)))) return;
    var copy = dpCopy(prev);
    var fresh = function (list) { return (list || []).map(function (r) { return { id: uid(), name: r.name || "", count: r.count || "", note: r.note || "" }; }); };
    dp.draft = { date: dp.date, start: copy.start || "", crews: fresh(copy.crews), equipment: fresh(copy.equipment), notes: copy.notes || "" };
    dpRenderProject();
    dpSaveNow();
  });

  // ---- sharing (WhatsApp...) -----------------------------------------------------------------------------------
  function dpPlanText(sheet, plan) {
    var lines = ["🏗 " + sheet.name + (plan.start ? " - " + tr("dpStartsAt").replace("{time}", plan.start) : "")];
    var crews = (plan.crews || []).filter(dpRowFilled);
    var equip = (plan.equipment || []).filter(dpRowFilled);
    if (crews.length) {
      lines.push("👷 " + tr("dpCrews") + ":");
      crews.forEach(function (r) { lines.push("  • " + dpRowText(r)); });
    }
    if (equip.length) {
      lines.push("🚜 " + tr("dpEquipment") + ":");
      equip.forEach(function (r) { lines.push("  • " + dpRowText(r)); });
    }
    if ((plan.notes || "").trim()) lines.push("📝 " + plan.notes.trim());
    return lines.join("\n");
  }
  function dpShareText() {
    var wd = typeof weekdayName === "function" ? weekdayName(dp.date) : "";
    var head = "📋 " + tr("dpShareHeader").replace("{weekday}", wd).replace("{date}", isoToDisplay(dp.date)).replace(/\s+/g, " ").trim();
    var parts = [];
    if (dp.tab === "project") {
      var sheet = dpSheet(dp.sheetId);
      if (sheet && dp.draft && !dpIsEmpty(dp.draft)) parts.push(dpPlanText(sheet, dp.draft));
    } else {
      dpSheets().forEach(function (s) {
        var p = dpPlanOf(s, dp.date);
        if (p && !dpIsEmpty(p)) parts.push(dpPlanText(s, p));
      });
    }
    return parts.length ? head + "\n\n" + parts.join("\n\n") : "";
  }
  function dpShare(text) {
    if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() &&
        window.Capacitor.Plugins && window.Capacitor.Plugins.Share) {
      window.Capacitor.Plugins.Share.share({ title: tr("dpTitle"), text: text }).catch(function () {});
      return;
    }
    if (navigator.share) { navigator.share({ title: tr("dpTitle"), text: text }).catch(function () {}); return; }
    window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank");
  }
  document.getElementById("dayPlanShareBtn").addEventListener("click", function () {
    var go = function () {
      var text = dpShareText();
      if (!text) { showToast(tr("dpEmptyProject"), 2500); return; }
      dpShare(text);
    };
    if (dp.saveTimer) dpSaveNow();
    go();
  });

  // ---- open / close -----------------------------------------------------------------------------------------------
  function openDayPlan() {
    var saved = null;
    try { saved = localStorage.getItem(DP_TAB_KEY); } catch (e) {}
    dp.tab = saved === "project" ? "project" : "all";
    dp.date = dpDefaultDate();
    var active = activeSheet();
    dp.sheetId = active ? active.id : null;
    dpRenderDate();
    dpLoadDraft();
    dpRender();
    dayPlanView.hidden = false;
  }
  function closeDayPlan() {
    if (dp.saveTimer) dpSaveNow();
    dayPlanView.hidden = true;
    dp.draft = null;
  }
  document.getElementById("dayPlanBackBtn").addEventListener("click", closeDayPlan);
  document.getElementById("toolboxDayPlan").addEventListener("click", function () {
    if (typeof closeToolbox === "function") closeToolbox();
    openDayPlan();
  });
