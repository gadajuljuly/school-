  // ---------------------------------------------------------------------
  // 📋 סידור למחר (the toolbox): one table for the day (tomorrow by default).
  // The rows are צוותים / כלים / קבלנים / מודדים / תיאור עבודות; each column is a project,
  // added with the + column (picked from the project list) and removed with
  // its ✕. Each cell is a list of free lines, + adds one. Kept on each
  // project (sheet.dayPlans, one per date), so every member of a project
  // sees and edits its column. Shared as a PDF, and previewed as one first.
  // ---------------------------------------------------------------------
  var dayPlanView = document.getElementById("dayPlanView");
  var dpTableWrap = document.getElementById("dpTableWrap");
  var dpPreview = document.getElementById("dpPreview");
  var DP_KEEP_DAYS = 120;
  var DP_ROWS = [
    { key: "crews", label: "dpCrews", img: "tasks-attendance-icon.webp", folders: ["workers", "crews"] },
    { key: "equipment", label: "dpEquipment", img: "tasks-tools-icon.webp", folders: ["operators"] },
    { key: "contractors", label: "dpContractors", img: "tasks-contractors-icon.webp", folders: ["crews"] },
    { key: "surveyors", label: "dpSurveyors", img: "tasks-surveyor-icon.webp", folders: ["surveyors"] },
    // what's to be done there: free lines of any length (wrapping), or
    // picked (▾) from the project's own work plan - the activities due then
    { key: "works", label: "dpWorks", img: "tasks-works-icon.webp", fromPlan: true, long: true }
  ];
  var dp = { date: null, dirty: {}, saveTimer: null, model: {}, pickingLine: null, undo: [], typingSnap: null };

  function dpCopy(x) { return JSON.parse(JSON.stringify(x)); }
  function dpSheets() {
    return allSheets().filter(function (s) {
      return s.id !== HEAD_OFFICE_SHEET_ID && !s.ended && !officeHides(s) && !(typeof hiddenSharedProjectIds !== "undefined" && hiddenSharedProjectIds[s.id]);
    }).sort(typeof compareSheetNames === "function" ? compareSheetNames : function (a, b) { return String(a.name).localeCompare(String(b.name)); });
  }
  function dpSheet(id) { return allSheets().find(function (s) { return s.id === id; }); }
  function dpPlanOf(sheet, date) {
    return ((sheet && sheet.dayPlans) || []).find(function (p) { return p.date === date; }) || null;
  }
  // a line: {id, text} (the first version had {name, count, note})
  function dpLineText(r) {
    if (!r) return "";
    if (r.text != null) return String(r.text);
    var n = parseFloat(r.count);
    return [(r.name || "").trim(), n > 0 ? "×" + n : "", (r.note || "").trim()].filter(Boolean).join(" ");
  }
  function dpLines(plan, key) {
    return ((plan && plan[key]) || []).map(function (r) { return { id: r.id || uid(), text: dpLineText(r) }; });
  }
  function dpFilled(plan, key) {
    return dpLines(plan, key).filter(function (r) { return r.text.trim(); });
  }
  // the default day: tomorrow - Sunday when tomorrow is Saturday
  function dpDefaultDate() {
    var d = addDaysToISO(todayISO(), 1);
    var p = d.split("-");
    if (new Date(+p[0], +p[1] - 1, +p[2]).getDay() === 6) d = addDaysToISO(d, 1);
    return d;
  }
  function dpEl(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  // the day's columns: the projects with a plan for it, in the order added
  // (dp.model: the day's plans being edited, one per project - saving
  // replaces the plan objects on the projects, so the table keeps its own)
  function dpColumns() {
    return dpSheets().map(function (s) { return { sheet: s, plan: dp.model[s.id] }; })
      .filter(function (c) { return c.plan; })
      .sort(function (a, b) { return (a.plan.addedAt || 0) - (b.plan.addedAt || 0); });
  }

  // ---- saving ---------------------------------------------------------------------------------------
  // plan null = the column removed
  function dpPersist(sheetId, date, plan) {
    var sheet = dpSheet(sheetId);
    if (!sheet) return Promise.resolve();
    var oldest = addDaysToISO(todayISO(), -DP_KEEP_DAYS);
    var mutate = function (list) {
      list = (list || []).filter(function (p) { return p.date !== date && p.date >= oldest; });
      if (plan) list.push(dpCopy(plan));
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
    }, function (err) {
      if (!sharedSaveOffline(err)) showToast(tr("dpSaveError"), 3500);
    });
  }
  function dpTouch(plan) {
    plan.updatedAt = Date.now();
    plan.by = myPhoneNumber || null;
  }
  function dpSaveSoon(sheetId) {
    dp.dirty[sheetId] = true;
    clearTimeout(dp.saveTimer);
    dp.saveTimer = setTimeout(dpSaveNow, 700);
  }
  function dpSaveNow() {
    clearTimeout(dp.saveTimer);
    dp.saveTimer = null;
    var ids = Object.keys(dp.dirty);
    dp.dirty = {};
    return Promise.all(ids.map(function (id) {
      var plan = dp.model[id];
      return plan ? dpPersist(id, dp.date, plan) : Promise.resolve();
    }));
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
    pending.then(function () {
      dp.date = date;
      dpUndoClear();
      dpRenderDate();
      dpRender();
    });
  }
  document.getElementById("dpPrevDay").addEventListener("click", function () { dpSetDate(addDaysToISO(dp.date, -1)); });
  document.getElementById("dpNextDay").addEventListener("click", function () { dpSetDate(addDaysToISO(dp.date, 1)); });
  document.getElementById("dpDateInput").addEventListener("change", function () { dpSetDate(this.value); });

  // ---- the table ---------------------------------------------------------------------------------------
  function dpLoadModel() {
    dp.model = {};
    dpSheets().forEach(function (s) {
      var p = dpPlanOf(s, dp.date);
      if (!p) return;
      p = dpCopy(p);
      DP_ROWS.forEach(function (r) { p[r.key] = dpLines(p, r.key); });
      dp.model[s.id] = p;
    });
  }
  function dpRender(keepModel) {
    if (!keepModel) dpLoadModel();
    var cols = dpColumns();
    var table = dpEl("table", "dp-table");
    var thead = dpEl("thead");
    var hr = dpEl("tr");
    hr.appendChild(dpEl("th", "dp-corner"));
    cols.forEach(function (c) {
      var th = dpEl("th", "dp-proj");
      th.setAttribute("data-sheet", c.sheet.id);
      var name = dpEl("span", "dp-proj-name", c.sheet.name);
      var x = dpEl("button", "dp-col-x", "✕");
      x.type = "button";
      x.title = tr("dpRemoveColumn");
      x.addEventListener("click", function () { dpRemoveColumn(c.sheet); });
      th.appendChild(name);
      th.appendChild(x);
      hr.appendChild(th);
    });
    var addTh = dpEl("th", "dp-addcol-cell");
    var add = dpEl("button", "dp-addcol", "+");
    add.type = "button";
    add.id = "dpAddProject";
    add.title = tr("dpAddProject");
    add.addEventListener("click", dpOpenPicker);
    addTh.appendChild(add);
    hr.appendChild(addTh);
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = dpEl("tbody");
    DP_ROWS.forEach(function (row) {
      var tr_ = dpEl("tr");
      tr_.setAttribute("data-row", row.key);
      tr_.appendChild(dpCatLabel("th", "dp-cat", row));
      cols.forEach(function (c) { tr_.appendChild(dpCell(c.sheet, row)); });
      tr_.appendChild(dpEl("td", "dp-addcol-cell"));
      tbody.appendChild(tr_);
    });
    table.appendChild(tbody);
    dpTableWrap.innerHTML = "";
    dpTableWrap.appendChild(table);
    if (!cols.length) dpTableWrap.appendChild(dpEl("p", "dp-hint", tr("dpHint")));
    var copy = dpEl("button", "dp-copy-prev", tr("dpCopyPrevDay"));
    copy.type = "button";
    copy.id = "dpCopyPrev";
    copy.addEventListener("click", dpCopyPrevDay);
    dpTableWrap.appendChild(copy);
  }
  // the row's name with its icon - the app's own (the diary's workers,
  // tools and contractors)
  function dpCatLabel(tag, cls, row) {
    var el = dpEl(tag, cls);
    if (row.img) {
      var img = document.createElement("img");
      img.src = row.img;
      img.alt = "";
      el.appendChild(img);
    } else {
      el.appendChild(dpEl("span", "dp-cat-emoji", row.icon));
    }
    el.appendChild(dpEl("span", "dp-cat-name", tr(row.label)));
    return el;
  }
  function dpCell(sheet, row) {
    var td = dpEl("td", "dp-cell");
    td.setAttribute("data-sheet", sheet.id);
    var plan = dp.model[sheet.id];
    plan[row.key].forEach(function (line) { td.appendChild(dpLineInput(sheet, plan, row, line)); });
    var add = dpEl("button", "dp-add-line", "+");
    add.type = "button";
    add.title = tr("dpAddLine");
    // (the line being typed keeps the focus until the new one takes it: an
    // empty line going away under the finger would move the + away first)
    add.addEventListener("mousedown", function (e) { e.preventDefault(); });
    add.addEventListener("click", function () {
      var line = { id: uid(), text: "" };
      plan[row.key].push(line);
      var lineEl = dpLineInput(sheet, plan, row, line);
      td.insertBefore(lineEl, add);
      lineEl.querySelector(".dp-line").focus();
    });
    td.appendChild(add);
    return td;
  }
  // a line: the text, and ▾ - a pick from the הזנת נתונים lists
  function dpLineInput(sheet, plan, row, line) {
    var wrap = dpEl("div", "dp-line-wrap");
    var input = document.createElement(row.long ? "textarea" : "input");
    if (row.long) {
      input.rows = 1;
      input.maxLength = 400;
    } else {
      input.type = "text";
      input.maxLength = 120;
    }
    input.className = "dp-line" + (row.long ? " dp-line-long" : "");
    input.value = line.text;
    // a long line grows with its text
    var fit = function () {
      if (!row.long) return;
      input.style.height = "auto";
      input.style.height = input.scrollHeight + 2 + "px";
    };
    if (row.long) {
      input.addEventListener("input", fit);
      setTimeout(fit, 0);
    }
    // no suggestions while typing - not the app's, not the keyboard's
    input.autocomplete = "off";
    input.setAttribute("autocorrect", "off");
    input.setAttribute("spellcheck", "false");
    var drop = dpEl("button", "dp-drop", "▾");
    drop.type = "button";
    drop.tabIndex = -1;
    drop.title = tr("dpPickFromData");
    var setText = function (text) {
      input.value = text;
      fit();
      line.text = text;
      dpTouch(plan);
      dpSaveSoon(sheet.id);
    };
    var removeIfEmpty = function () {
      if (input.value.trim() || dp.pickingLine === line.id) return;
      plan[row.key] = plan[row.key].filter(function (l) { return l.id !== line.id; });
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
      dpTouch(plan);
      dpSaveSoon(sheet.id);
    };
    input.addEventListener("focus", function () { dp.typingSnap = dpSnapshot(); });
    input.addEventListener("input", function () {
      if (dp.typingSnap) { dpUndoPush(dp.typingSnap); dp.typingSnap = null; }
      setText(input.value);
    });
    // an emptied line goes away
    input.addEventListener("blur", removeIfEmpty);
    // a long press on a written line: delete it (↶ brings it back)
    var holdTimer = null, holdAt = null;
    var holdCancel = function () { clearTimeout(holdTimer); holdTimer = null; };
    input.addEventListener("pointerdown", function (e) {
      if (!input.value.trim()) return;
      holdAt = { x: e.clientX, y: e.clientY };
      holdCancel();
      holdTimer = setTimeout(function () {
        holdTimer = null;
        input.blur();
        if (!confirm(tr("dpDeleteLineConfirm").replace("{text}", input.value.trim()))) return;
        dpUndoPush();
        plan[row.key] = plan[row.key].filter(function (l) { return l.id !== line.id; });
        if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
        dpTouch(plan);
        dpSaveSoon(sheet.id);
      }, 600);
    });
    input.addEventListener("pointermove", function (e) {
      if (holdTimer && holdAt && Math.hypot(e.clientX - holdAt.x, e.clientY - holdAt.y) > 10) holdCancel();
    });
    input.addEventListener("pointerup", holdCancel);
    input.addEventListener("pointercancel", holdCancel);
    // (no text-selection menu over it meanwhile)
    input.addEventListener("contextmenu", function (e) { if (input.value.trim()) e.preventDefault(); });
    // (pressing ▾ doesn't take the focus from the line)
    drop.addEventListener("mousedown", function (e) { e.preventDefault(); });
    drop.addEventListener("click", function () {
      var names = row.fromPlan ? dpPlanNames(sheet) : dpDataNames(row);
      if (!names.length) { showToast(tr(row.fromPlan ? "dpNoPlanItems" : "dpNoData"), 3000); return; }
      dp.pickingLine = line.id;
      dpOpenList(tr(row.label), names, function (name) {
        dp.pickingLine = null;
        if (name != null) { dpUndoPush(); setText(name); }
        removeIfEmpty();
      });
    });
    wrap.appendChild(input);
    wrap.appendChild(drop);
    return wrap;
  }
  // the project's work plan: the activities going on that day (not done),
  // then any others not done yet
  function dpPlanNames(sheet) {
    var items = (sheet.workPlan || []).filter(function (it) { return it && it.name && it.status !== "done"; });
    var on = items.filter(function (it) { return (!it.start || it.start <= dp.date) && (!it.end || it.end >= dp.date); });
    var names = [], seen = {};
    on.concat(items).forEach(function (it) {
      var n = String(it.name).trim();
      if (n && !seen[n]) { seen[n] = true; names.push(n); }
    });
    return names;
  }
  // the names in the row's הזנת נתונים folders - the office's own lists,
  // and the copies the office handed to the projects
  function dpDataNames(row) {
    var names = [], seen = {};
    var dirs = [data.officeDirectory].concat(allSheets().map(function (s) { return s.officeDirectory; }));
    (row.folders || []).forEach(function (key) {
      dirs.forEach(function (dir) {
        ((dir && dir[key]) || []).forEach(function (e) {
          var n = String((e && e.name) || "").trim();
          if (n && !seen[n]) { seen[n] = true; names.push(n); }
        });
      });
    });
    return names;
  }

  // ---- adding / removing a project column -----------------------------------------------------------------
  // the bottom sheet: pick one of the names (onPick(null) when cancelled)
  var dpListPick = null;
  function dpOpenList(title, names, onPick) {
    var list = document.getElementById("dpPickerList");
    document.getElementById("dpPickerTitle").textContent = title;
    list.innerHTML = "";
    dpListPick = onPick;
    names.forEach(function (n) {
      var b = dpEl("button", "dp-pick dp-pick-name", n);
      b.type = "button";
      b.addEventListener("click", function () { dpClosePicker(n); });
      list.appendChild(b);
    });
    document.getElementById("dpPicker").hidden = false;
  }
  function dpClosePicker(value) {
    document.getElementById("dpPicker").hidden = true;
    var cb = dpListPick;
    dpListPick = null;
    if (cb) cb(value == null ? null : value);
  }
  function dpOpenPicker() {
    var picker = document.getElementById("dpPicker");
    var list = document.getElementById("dpPickerList");
    document.getElementById("dpPickerTitle").textContent = tr("dpPickProject");
    dpListPick = null;
    list.innerHTML = "";
    var free = dpSheets().filter(function (s) { return !dp.model[s.id]; });
    if (!free.length) list.appendChild(dpEl("div", "dp-hint", tr(dpSheets().length ? "dpAllAdded" : "dpNoProjects")));
    free.forEach(function (s) {
      var b = dpEl("button", "dp-pick", s.name);
      b.type = "button";
      b.setAttribute("data-sheet", s.id);
      b.addEventListener("click", function () {
        picker.hidden = true;
        dpAddColumn(s);
      });
      list.appendChild(b);
    });
    picker.hidden = false;
  }
  document.getElementById("dpPickerCancel").addEventListener("click", function () { dpClosePicker(null); });
  // ---- copying the latest earlier day that has a plan ------------------------------------------------------------
  function dpHasLines(plan) {
    return !!plan && DP_ROWS.some(function (r) { return dpFilled(plan, r.key).length; });
  }
  function dpCopyPrevDay() {
    var from = null;
    dpSheets().forEach(function (s) {
      (s.dayPlans || []).forEach(function (p) {
        if (p.date < dp.date && dpHasLines(p) && (!from || p.date > from)) from = p.date;
      });
    });
    if (!from) { showToast(tr("dpNoPrevDay"), 2500); return; }
    var replacing = dpColumns().some(function (c) { return dpHasLines(c.plan); });
    var ask = tr(replacing ? "dpCopyReplaceConfirm" : "dpCopyConfirm").replace("{date}", (typeof weekdayName === "function" ? weekdayName(from) + " " : "") + isoToDisplay(from));
    if (!confirm(ask)) return;
    dpUndoPush();
    var now = Date.now();
    dpSheets().forEach(function (s, i) {
      var src = dpPlanOf(s, from);
      if (!dpHasLines(src)) return;
      var plan = { date: dp.date, addedAt: (src.addedAt || now) };
      DP_ROWS.forEach(function (r) {
        plan[r.key] = dpFilled(src, r.key).map(function (l) { return { id: uid(), text: l.text }; });
      });
      dpTouch(plan);
      dp.model[s.id] = plan;
      delete dp.dirty[s.id];
      dpPersist(s.id, dp.date, plan);
    });
    dpRender(true);
    showToast(tr("dpCopied").replace("{date}", isoToDisplay(from)), 2500);
  }
  function dpAddColumn(sheet) {
    dpUndoPush();
    var plan = { date: dp.date, addedAt: Date.now() };
    DP_ROWS.forEach(function (r) { plan[r.key] = []; });
    dpTouch(plan);
    dp.model[sheet.id] = plan;
    dpPersist(sheet.id, dp.date, plan);
    dpRender(true);
    var cell = dpTableWrap.querySelector('tr[data-row="crews"] .dp-cell[data-sheet="' + sheet.id + '"] .dp-add-line');
    if (cell) {
      cell.scrollIntoView({ block: "nearest", inline: "nearest" });
      cell.click();
    }
  }
  function dpRemoveColumn(sheet) {
    var plan = dp.model[sheet.id];
    var hasLines = plan && DP_ROWS.some(function (r) { return dpFilled(plan, r.key).length; });
    if (hasLines && !confirm(tr("dpRemoveConfirm").replace("{name}", sheet.name))) return;
    dpUndoPush();
    delete dp.dirty[sheet.id];
    delete dp.model[sheet.id];
    dpPersist(sheet.id, dp.date, null);
    dpRender(true);
  }

  // ---- PDF: preview and share -----------------------------------------------------------------------------
  function dpTitleText() {
    var wd = typeof weekdayName === "function" ? weekdayName(dp.date) : "";
    return tr("dpShareHeader").replace("{weekday}", wd).replace("{date}", isoToDisplay(dp.date)).replace(/\s+/g, " ").trim();
  }
  function dpFileName() { return tr("dpTitle") + " " + isoToFileNameDate(dp.date) + ".pdf"; }
  function dpWide() { return dpColumns().length > 3; }
  function dpBuildPdfElement() {
    var cols = dpColumns();
    var wrap = dpEl("div", "dp-pdf");
    wrap.dir = RTL_LANGS[currentLang] ? "rtl" : "ltr";
    wrap.style.width = (dpWide() ? 1100 : 760) + "px";
    // the app's mark at the top left, as on its other documents (in the
    // page itself, so the preview shows it too)
    if (brandMarkCached) {
      var mark = document.createElement("img");
      mark.className = "dp-pdf-brand";
      mark.src = brandMarkCached.url;
      mark.alt = "ITASK";
      mark.style.width = Math.round(23 * brandMarkCached.ratio) + "px";
      wrap.appendChild(mark);
    }
    var head = dpEl("div", "dp-pdf-head");
    var logo = document.createElement("img");
    logo.src = "tasks-dayplan-icon.webp";
    logo.alt = "";
    head.appendChild(logo);
    head.appendChild(dpEl("h1", "dp-pdf-title", dpTitleText()));
    wrap.appendChild(head);
    var table = dpEl("table", "dp-pdf-table");
    var hr = dpEl("tr");
    hr.appendChild(dpEl("th", "dp-pdf-corner"));
    cols.forEach(function (c) { hr.appendChild(dpEl("th", null, c.sheet.name)); });
    table.appendChild(hr);
    DP_ROWS.forEach(function (row) {
      var r = dpEl("tr");
      r.appendChild(dpCatLabel("th", "dp-pdf-cat", row));
      cols.forEach(function (c) {
        var td = dpEl("td");
        dpFilled(c.plan, row.key).forEach(function (l) { td.appendChild(dpEl("div", "dp-pdf-line", l.text.trim())); });
        r.appendChild(td);
      });
      table.appendChild(r);
    });
    wrap.appendChild(table);
    if (!cols.length) wrap.appendChild(dpEl("p", "dp-hint", tr("dpEmptyDay")));
    return wrap;
  }
  function dpPdfBlob() {
    var ready = (window.html2canvas && window.jspdf) ? Promise.resolve() : Promise.all([
      window.html2canvas ? Promise.resolve() : loadScriptOnce("vendor/html2canvas.min.js"),
      window.jspdf ? Promise.resolve() : loadScriptOnce("vendor/jspdf.umd.min.js")
    ]);
    return ready.then(function () {
      return brandMarkImage().catch(function () {});
    }).then(function () {
      var el = dpBuildPdfElement();
      var holder = dpEl("div");
      holder.style.cssText = "position:fixed;top:0;left:-99999px;background:#fff;";
      holder.appendChild(el);
      document.body.appendChild(holder);
      return window.html2canvas(el, { scale: 2, backgroundColor: "#ffffff" }).then(function (canvas) {
        document.body.removeChild(holder);
        var orientation = dpWide() ? "landscape" : "portrait";
        var pdf = new window.jspdf.jsPDF({ unit: "mm", format: "a4", orientation: orientation });
        var pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight();
        var imgH = canvas.height * pw / canvas.width;
        var img = canvas.toDataURL("image/jpeg", 0.92);
        for (var y = 0; y < imgH; y += ph) {
          if (y > 0) pdf.addPage("a4", orientation);
          pdf.addImage(img, "JPEG", 0, -y, pw, imgH);
        }
        return pdf.output("blob");
      }, function (err) {
        if (holder.parentNode) document.body.removeChild(holder);
        throw err;
      });
    });
  }
  function dpSharePdf() {
    var pending = dp.saveTimer ? dpSaveNow() : Promise.resolve();
    if (!dpColumns().length) { showToast(tr("dpEmptyDay"), 2500); return; }
    showToast(tr("dpPdfMaking"), 2000);
    pending.then(dpPdfBlob).then(function (blob) {
      attemptShare(blob, dpFileName(), "application/pdf");
    }).catch(function (err) {
      console.error("day plan pdf failed:", err);
      alert(tr("reportPdfError"));
    });
  }
  // the preview: the very page that goes into the PDF, fitted to the screen
  function dpOpenPreview() {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    var box = document.getElementById("dpPreviewPage");
    box.innerHTML = "";
    var el = dpBuildPdfElement();
    box.appendChild(el);
    dpPreview.hidden = false;
    box.style.width = "";
    var w = parseFloat(el.style.width);
    var avail = box.clientWidth || w;
    dpPv = { el: el, avail: avail, fit: Math.min(1, avail / w), z: 1 };
    el.style.transformOrigin = "top right";
    dpPvApply();
    dpPreviewScroll.scrollTop = 0;
    dpPreviewScroll.scrollLeft = 0;
  }
  // ---- the preview zooms: two fingers (about the point between them), a
  // double tap (in / back to the whole page), ctrl + the wheel ----------------
  var dpPv = null;
  var dpPreviewScroll = document.querySelector("#dpPreview .dp-preview-scroll");
  var DP_PV_MAX = 4;
  function dpPvApply() {
    var box = document.getElementById("dpPreviewPage");
    var k = dpPv.fit * dpPv.z;
    dpPv.el.style.transform = "scale(" + k + ")";
    box.style.width = dpPv.z > 1 ? dpPv.avail * dpPv.z + "px" : "";
    box.style.height = Math.ceil(dpPv.el.offsetHeight * k) + "px";
  }
  // the spot of the page under the screen point (x, y), at zoom 1 (screen px
  // from the page's top right)
  function dpPvSpot(x, y) {
    var r = document.getElementById("dpPreviewPage").getBoundingClientRect();
    return { x: (r.right - x) / dpPv.z, y: (y - r.top) / dpPv.z };
  }
  // zoom to z with the spot (from dpPvSpot - by default the one under the
  // point now) brought under the screen point (x, y)
  function dpPvZoomAt(z, x, y, spot) {
    if (!dpPv) return;
    spot = spot || dpPvSpot(x, y);
    z = Math.max(1, Math.min(DP_PV_MAX, z));
    dpPv.z = z;
    dpPvApply();
    var r = document.getElementById("dpPreviewPage").getBoundingClientRect();
    dpPreviewScroll.scrollLeft += zpx(r.right - spot.x * z - x);
    dpPreviewScroll.scrollTop += zpx(r.top + spot.y * z - y);
  }
  var dpPinch = null, dpLastTap = 0;
  function dpTouchMid(t) { return { x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2, d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1 }; }
  dpPreviewScroll.addEventListener("touchstart", function (e) {
    if (e.touches.length === 2 && dpPv) {
      var m = dpTouchMid(e.touches);
      // the spot between the fingers stays between them, wherever they go
      dpPinch = { d: m.d, z: dpPv.z, spot: dpPvSpot(m.x, m.y) };
      e.preventDefault();
    } else if (e.touches.length === 1) {
      var now = Date.now(), t = e.touches[0];
      if (now - dpLastTap < 300 && dpPv) {
        dpPvZoomAt(dpPv.z > 1.05 ? 1 : 2.5, t.clientX, t.clientY);
        dpLastTap = 0;
        e.preventDefault();
      } else dpLastTap = now;
    }
  }, { passive: false });
  dpPreviewScroll.addEventListener("touchmove", function (e) {
    if (!dpPinch || e.touches.length !== 2) return;
    e.preventDefault();
    var m = dpTouchMid(e.touches);
    dpPvZoomAt(dpPinch.z * m.d / dpPinch.d, m.x, m.y, dpPinch.spot);
  }, { passive: false });
  dpPreviewScroll.addEventListener("touchend", function (e) { if (e.touches.length < 2) dpPinch = null; });
  dpPreviewScroll.addEventListener("touchcancel", function () { dpPinch = null; });
  dpPreviewScroll.addEventListener("wheel", function (e) {
    if (!e.ctrlKey || !dpPv) return;
    e.preventDefault();
    dpPvZoomAt(dpPv.z * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY);
  }, { passive: false });
  document.getElementById("dpPdfPreviewBtn").addEventListener("click", dpOpenPreview);
  document.getElementById("dpPreviewClose").addEventListener("click", function () { dpPreview.hidden = true; });
  document.getElementById("dpPreviewShare").addEventListener("click", dpSharePdf);
  document.getElementById("dpPdfShareBtn").addEventListener("click", dpSharePdf);
  document.getElementById("dayPlanShareBtn").addEventListener("click", dpSharePdf);

  // ---- open / close -----------------------------------------------------------------------------------------------
  // ---- undo: the day's table before each change (typing in a line: once,
  // from the moment it's tapped) ------------------------------------------------------------------------------
  var DP_UNDO_MAX = 40;
  var dpUndoBtn = document.getElementById("dpUndoBtn");
  function dpSnapshot() {
    var snap = dpCopy(dp.model);
    Object.keys(snap).forEach(function (id) {
      DP_ROWS.forEach(function (r) {
        snap[id][r.key] = (snap[id][r.key] || []).filter(function (l) { return (l.text || "").trim(); });
      });
    });
    return snap;
  }
  function dpUndoPush(snap) {
    dp.undo.push(snap || dpSnapshot());
    if (dp.undo.length > DP_UNDO_MAX) dp.undo.shift();
    dpUndoBtn.disabled = false;
  }
  function dpUndoClear() {
    dp.undo = [];
    dp.typingSnap = null;
    dpUndoBtn.disabled = true;
  }
  function dpUndo() {
    if (!dp.undo.length) return;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    var snap = dp.undo.pop();
    dp.typingSnap = null;
    var ids = {};
    Object.keys(dp.model).concat(Object.keys(snap)).forEach(function (id) { ids[id] = true; });
    Object.keys(ids).forEach(function (id) {
      var before = snap[id] || null;
      delete dp.dirty[id];
      if (JSON.stringify(before) === JSON.stringify(dp.model[id] || null)) return;
      if (before) dpTouch(before);
      dpPersist(id, dp.date, before);
    });
    dp.model = snap;
    dpRender(true);
    dpUndoBtn.disabled = !dp.undo.length;
  }
  dpUndoBtn.addEventListener("mousedown", function (e) { e.preventDefault(); });
  dpUndoBtn.addEventListener("click", dpUndo);

  function openDayPlan() {
    if (typeof brandMarkImage === "function") brandMarkImage().catch(function () {}); // (ready for the PDF)
    dp.date = dpDefaultDate();
    dp.dirty = {};
    dpUndoClear();
    dpPreview.hidden = true;
    document.getElementById("dpPicker").hidden = true;
    dpRenderDate();
    dpRender();
    dayPlanView.hidden = false;
  }
  function closeDayPlan() {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    if (dp.saveTimer) dpSaveNow();
    dayPlanView.hidden = true;
  }
  document.getElementById("dayPlanBackBtn").addEventListener("click", function () {
    if (!dpPreview.hidden) { dpPreview.hidden = true; return; }
    closeDayPlan();
  });
  document.getElementById("toolboxDayPlan").addEventListener("click", function () {
    if (typeof closeToolbox === "function") closeToolbox();
    openDayPlan();
  });
