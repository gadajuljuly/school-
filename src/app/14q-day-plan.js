  // ---------------------------------------------------------------------
  // 📋 סידור למחר (the toolbox): one table for the day (tomorrow by default).
  // The rows are צוותים / כלים / קבלנים / מודדים; each column is a project,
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
    { key: "crews", label: "dpCrews", img: "tasks-attendance-icon.webp" },
    { key: "equipment", label: "dpEquipment", img: "tasks-tools-icon.webp" },
    { key: "contractors", label: "dpContractors", img: "tasks-contractors-icon.webp" },
    { key: "surveyors", label: "dpSurveyors", img: "tasks-surveyor-icon.webp" }
  ];
  var dp = { date: null, dirty: {}, saveTimer: null, model: {} };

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
    }, function () {
      showToast(tr("dpSaveError"), 3500);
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
    add.addEventListener("click", function () {
      var line = { id: uid(), text: "" };
      plan[row.key].push(line);
      var input = dpLineInput(sheet, plan, row, line);
      td.insertBefore(input, add);
      input.focus();
    });
    td.appendChild(add);
    return td;
  }
  function dpLineInput(sheet, plan, row, line) {
    var input = document.createElement("input");
    input.type = "text";
    input.className = "dp-line";
    input.maxLength = 120;
    input.value = line.text;
    // no suggestions while typing - not the app's, not the keyboard's
    input.autocomplete = "off";
    input.setAttribute("autocorrect", "off");
    input.setAttribute("spellcheck", "false");
    input.addEventListener("input", function () {
      line.text = input.value;
      dpTouch(plan);
      dpSaveSoon(sheet.id);
    });
    // an emptied line goes away
    input.addEventListener("blur", function () {
      if (input.value.trim()) return;
      plan[row.key] = plan[row.key].filter(function (l) { return l.id !== line.id; });
      if (input.parentNode) input.parentNode.removeChild(input);
      dpTouch(plan);
      dpSaveSoon(sheet.id);
    });
    return input;
  }

  // ---- adding / removing a project column -----------------------------------------------------------------
  function dpOpenPicker() {
    var picker = document.getElementById("dpPicker");
    var list = document.getElementById("dpPickerList");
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
  document.getElementById("dpPickerCancel").addEventListener("click", function () { document.getElementById("dpPicker").hidden = true; });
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
    var w = parseFloat(el.style.width);
    var avail = box.clientWidth || w;
    var k = Math.min(1, avail / w);
    el.style.transform = "scale(" + k + ")";
    el.style.transformOrigin = "top right";
    box.style.height = Math.ceil(el.offsetHeight * k) + "px";
  }
  document.getElementById("dpPdfPreviewBtn").addEventListener("click", dpOpenPreview);
  document.getElementById("dpPreviewClose").addEventListener("click", function () { dpPreview.hidden = true; });
  document.getElementById("dpPreviewShare").addEventListener("click", dpSharePdf);
  document.getElementById("dpPdfShareBtn").addEventListener("click", dpSharePdf);
  document.getElementById("dayPlanShareBtn").addEventListener("click", dpSharePdf);

  // ---- open / close -----------------------------------------------------------------------------------------------
  function openDayPlan() {
    if (typeof brandMarkImage === "function") brandMarkImage().catch(function () {}); // (ready for the PDF)
    dp.date = dpDefaultDate();
    dp.dirty = {};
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
