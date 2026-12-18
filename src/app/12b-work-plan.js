
  // ---------------------------------------------------------------------
  // תוכנית עבודה: a project's activities on a Gantt chart (week / month /
  // the whole plan, any length), edited by every member. Kept in the
  // project's own data as workPlan: [{ id, name, start, end (ISO dates),
  // by (who carries it out), status todo|prog|done, progress 0-100, note,
  // updatedBy, updatedAt }]. A shared project's edits are applied to the
  // server's fresh copy one item at a time, so two members editing at once
  // don't overwrite each other. Head Office sees every watched project's
  // plan in one chart (wpState.sheetId null).
  // ---------------------------------------------------------------------
  var workPlanView = document.getElementById("workPlanView");
  var workPlanTitle = document.getElementById("workPlanTitle");
  var workPlanChart = document.getElementById("workPlanChart");
  var workPlanRangeLabel = document.getElementById("workPlanRangeLabel");
  var workPlanNav = document.getElementById("workPlanNav");
  var workPlanLateBanner = document.getElementById("workPlanLateBanner");
  var workPlanEmpty = document.getElementById("workPlanEmpty");
  var workPlanBtn = document.getElementById("workPlanBtn");
  var wpEditOverlay = document.getElementById("workPlanEditOverlay");
  var wpName = document.getElementById("wpName");
  var wpStart = document.getElementById("wpStart");
  var wpEnd = document.getElementById("wpEnd");
  var wpBy = document.getElementById("wpBy");
  var wpByList = document.getElementById("wpByList");
  var wpProgress = document.getElementById("wpProgress");
  var wpProgressLabel = document.getElementById("wpProgressLabel");
  var wpNote = document.getElementById("wpNote");
  var wpProject = document.getElementById("wpProject");
  var wpProjectRow = document.getElementById("wpProjectRow");
  var wpDeleteBtn = document.getElementById("wpDeleteBtn");
  var wpShowInTasks = document.getElementById("wpShowInTasks");
  var WP_NAME_W = 112;
  var wpState = { sheetId: null, zoom: "all", anchor: todayISO(), collapsed: {} };
  var wpEditing = null; // { sheetId, item (a copy), isNew }
  var wpEditStatus = "todo";

  function wpDate(iso) { var p = iso.split("-"); return new Date(+p[0], +p[1] - 1, +p[2], 12); }
  function wpIso(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function wpDiff(a, b) { return Math.round((wpDate(b) - wpDate(a)) / 86400000); }
  function wpIsLate(item) { return item.status !== "done" && item.end < todayISO(); }
  function wpClass(item) { return item.status === "done" ? "done" : wpIsLate(item) ? "late" : item.status === "prog" ? "prog" : "todo"; }
  // the plan's order: the order the user set by dragging (.order), else by
  // start date (an activity never dragged goes after the dragged ones)
  function wpSorted(list) {
    var ord = function (x) { return typeof x.order === "number" ? x.order : Infinity; };
    return (list || []).slice().sort(function (a, b) {
      return (ord(a) - ord(b)) || a.start.localeCompare(b.start) || a.end.localeCompare(b.end);
    });
  }

  // What the chart shows: one project, or (Head Office) every watched one.
  function wpGroups() {
    if (wpState.sheetId) {
      var sheet = allSheets().find(function (s) { return s.id === wpState.sheetId; });
      // (a group's chip chosen: only its activities - 12h-work-plan-groups.js)
      return sheet ? [{ sheet: sheet, items: wpFilterByGroup(sheet, wpSorted(sheet.workPlan)) }] : [];
    }
    return officeReportSheets().slice().sort(compareSheetNames).map(function (s) {
      return { sheet: s, items: wpSorted(s.workPlan) };
    }).filter(function (g) { return g.items.length; });
  }

  function wpRange(groups) {
    var a = wpState.anchor;
    if (wpState.zoom === "week") {
      return { start: addDaysToISO(a, -wpDate(a).getDay()), days: 7 };
    }
    if (wpState.zoom === "month") {
      var d = wpDate(a);
      return { start: a.slice(0, 8) + "01", days: new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() };
    }
    // the whole plan, a day either side
    var all = [].concat.apply([], groups.map(function (g) { return g.items; }));
    if (!all.length) return { start: todayISO().slice(0, 8) + "01", days: 30 };
    var first = all.reduce(function (m, x) { return x.start < m ? x.start : m; }, all[0].start);
    var last = all.reduce(function (m, x) { return x.end > m ? x.end : m; }, all[0].end);
    var start = addDaysToISO(first, -1);
    return { start: start, days: Math.max(14, wpDiff(start, last) + 2) };
  }

  function wpRangeLabel(range) {
    var loc = calLocale();
    var s = wpDate(range.start), e = wpDate(addDaysToISO(range.start, range.days - 1));
    if (wpState.zoom === "month") return s.toLocaleDateString(loc, { month: "long", year: "numeric" });
    var fmt = { day: "numeric", month: "short" };
    if (wpState.zoom === "all") fmt.year = "numeric";
    return s.toLocaleDateString(loc, fmt) + " – " + e.toLocaleDateString(loc, fmt);
  }

  function wpEl(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }

  // Builds the chart into `host`. width = the space for it; forPdf draws
  // every row (no collapsing, no tapping).
  function wpBuildChart(host, groups, range, width, forPdf) {
    host.innerHTML = "";
    var avail = Math.max(120, width - WP_NAME_W - 2);
    var minDay = wpState.zoom === "week" ? 30 : wpState.zoom === "month" ? 6.5 : 4;
    var dayW = Math.max(minDay, avail / range.days);
    var trackW = Math.round(dayW * range.days);
    var today = todayISO();
    var todayIdx = wpDiff(range.start, today);
    var loc = calLocale();

    function track(cls) {
      var t = wpEl("div", "wp-track" + (cls ? " " + cls : ""));
      t.style.width = trackW + "px";
      t.style.backgroundSize = dayW + "px 100%";
      // Saturdays shaded
      for (var i = 0; i < range.days; i++) {
        if (wpDate(addDaysToISO(range.start, i)).getDay() === 6) {
          var sat = wpEl("div", "wp-sat");
          sat.style.right = (i * dayW) + "px";
          sat.style.width = dayW + "px";
          t.appendChild(sat);
        }
      }
      if (todayIdx >= 0 && todayIdx < range.days) {
        var line = wpEl("div", "wp-today");
        line.style.right = (todayIdx * dayW + dayW / 2 - 1) + "px";
        t.appendChild(line);
      }
      return t;
    }

    var head = wpEl("div", "wp-row wp-head-row" + (wpState.zoom === "week" ? " wp-head-week" : ""));
    head.appendChild(wpEl("div", "wp-name wp-name-head", tr("workPlanActivity")));
    var ht = track("wp-head-track");
    for (var i = 0; i < range.days; i++) {
      var d = wpDate(addDaysToISO(range.start, i));
      var label = null;
      if (wpState.zoom === "week") {
        label = d.toLocaleDateString(loc, { weekday: "narrow" }) + "\n" + d.getDate();
      } else if (wpState.zoom === "month") {
        if (dayW >= 14 || d.getDate() === 1 || d.getDate() % 5 === 0) label = String(d.getDate());
      } else if (d.getDate() === 1 || (i === 0 && d.getDate() < 22)) {
        // the month's name where it starts (the first partial month only if
        // there's room before the next one's)
        label = d.toLocaleDateString(loc, { month: "short", year: "2-digit" });
      }
      if (label) {
        var lab = wpEl("span", "wp-day" + (i === todayIdx ? " wp-day-today" : ""), label);
        lab.style.right = (i * dayW) + "px";
        if (wpState.zoom === "week") lab.style.width = dayW + "px";
        ht.appendChild(lab);
      }
    }
    head.appendChild(ht);
    host.appendChild(head);

    groups.forEach(function (g) {
      // each activity's serial number in its project, in the plan's order
      var serial = 0;
      if (!wpState.sheetId) {
        var lateCount = g.items.filter(wpIsLate).length;
        var gh = wpEl("div", "wp-group");
        var collapsed = !forPdf && wpState.collapsed[g.sheet.id];
        gh.appendChild(wpEl("span", "", (collapsed ? "◂ " : "▾ ") + g.sheet.name));
        if (lateCount) gh.appendChild(wpEl("em", "", tr("workPlanLateCount").replace("{n}", lateCount)));
        if (!forPdf) {
          gh.addEventListener("click", function () {
            wpState.collapsed[g.sheet.id] = !wpState.collapsed[g.sheet.id];
            renderWorkPlan();
          });
        }
        host.appendChild(gh);
        if (collapsed) return;
      }
      // a project split into groups: each group's row, then its hammocks and
      // activities under it (12h-work-plan-groups.js)
      var sections = wpGroupSections(g.sheet, g.items);
      if (sections) {
        sections.forEach(function (sec) {
          if (wpBuildGroupRow(host, g.sheet, sec, range, dayW, forPdf, track)) return;
          wpBuildHammockRows(host, { sheet: g.sheet, items: sec.items }, range, dayW, forPdf, track, drawItem);
        });
        return;
      }
      wpBuildHammockRows(host, g, range, dayW, forPdf, track, drawItem);
      function drawItem(item, hammock) {
        var row = wpEl("div", "wp-row" + (hammock ? " wp-in-hammock" : ""));
        var name = wpEl("div", "wp-name");
        if (hammock) name.style.borderRightColor = hammock.color;
        // its serial number: a column of its own, before the name
        var numCell = wpEl("div", "wp-numcol");
        var num = wpEl("b", "wp-num", String(++serial));
        numCell.appendChild(num);
        row.appendChild(numCell);
        name.appendChild(wpEl("span", "wp-name-text", item.name));
        row.setAttribute("data-item", item.id);
        row.setAttribute("data-sheet", g.sheet.id);
        if (!forPdf) wpBindReorder(num, row, g.sheet, item);
        if (item.by) name.appendChild(wpEl("small", "", item.by));
        wpSlipLabel(name, g.sheet, item);
        if (!forPdf) wpBindNameLongPress(name, g.sheet, item);
        row.appendChild(name);
        var t = track();
        var from = Math.max(0, wpDiff(range.start, item.start));
        var to = Math.min(range.days - 1, wpDiff(range.start, item.end));
        if (to >= 0 && from <= range.days - 1) {
          var cls = wpClass(item);
          var bar = wpEl("div", "wp-bar wp-" + cls + (wpLinkFrom && wpLinkFrom.itemId === item.id ? " wp-linking" : ""));
          bar.setAttribute("data-id", item.id);
          if (!forPdf) wpBindBarLongPress(bar, g.sheet, item);
          var barRight = from * dayW + 1;
          var barWidth = Math.max(4, (to - from + 1) * dayW - 2);
          bar.style.right = barRight + "px";
          bar.style.width = barWidth + "px";
          // Two layers along the whole bar: the top third (light) holds who
          // carries it out and the start/end dates (each only when that day
          // is on screen, and only what fits); the lower two thirds are the
          // status colour with the done part in green and the % done.
          var top = wpEl("div", "wp-bar-top");
          var startShown = wpDiff(range.start, item.start) === from;
          var endShown = wpDiff(range.start, item.end) === to;
          // the name first; the dates (~24px each) only where they fit beside it
          var nameW = item.by ? item.by.length * 4.8 + 8 : 0;
          var dateRoom = barWidth - nameW - 8;
          var showStart = startShown && dateRoom >= 24;
          if (showStart) dateRoom -= 26;
          var showEnd = endShown && dateRoom >= 24;
          if (showStart) top.appendChild(wpEl("span", "wp-bar-date", isoToDisplay(item.start)));
          top.appendChild(wpEl("span", "wp-bar-by", barWidth >= 22 ? item.by || "" : ""));
          if (showEnd) top.appendChild(wpEl("span", "wp-bar-date", isoToDisplay(item.end)));
          bar.appendChild(top);
          var main = wpEl("div", "wp-bar-main");
          if (item.progress > 0 && item.status !== "done") {
            var fill = wpEl("span", "wp-fill");
            fill.style.width = item.progress + "%";
            main.appendChild(fill);
          }
          var pct = item.progress > 0 && item.status !== "done" ? item.progress + "%" : "";
          var room = barWidth;
          if (pct && room >= 30) { main.appendChild(wpEl("span", "wp-bar-text", pct)); room -= 34; }
          if (wpState.zoom === "week" && room >= 40) main.appendChild(wpEl("span", "wp-bar-text wp-bar-name", item.name));
          bar.appendChild(main);
          t.appendChild(bar);
        }
        wpDrawBaselineBar(t, g.sheet, item, range, dayW);
        wpDrawForecast(t, name, g.sheet, item, range, dayW, forPdf);
        row.appendChild(t);
        if (!forPdf) {
          row.addEventListener("click", function () { wpRowTapped(g.sheet, item); });
        }
        host.appendChild(row);
      }
    });
    // the number column on every other row too (headings, hammocks, groups): blank
    Array.prototype.forEach.call(host.querySelectorAll(".wp-row"), function (r) {
      if (r.querySelector(":scope > .wp-numcol")) return;
      r.insertBefore(wpEl("div", "wp-numcol", r.classList.contains("wp-head-row") ? "#" : ""), r.firstChild);
    });
  }

  // (kept here: the chart is rebuilt on every render, taking the button out of the page)
  var wpAddBtn = document.getElementById("workPlanAddBtn");
  function renderWorkPlan() {
    if (workPlanView.hidden) return;
    wpUpdateUndoBtn();
    renderWpGroupChips();
    var groups = wpGroups();
    var range = wpRange(groups);
    workPlanRangeLabel.textContent = wpRangeLabel(range);
    workPlanNav.classList.toggle("wp-nav-off", wpState.zoom === "all");
    document.querySelectorAll(".wp-zoom").forEach(function (b) {
      b.classList.toggle("on", b.getAttribute("data-zoom") === wpState.zoom);
    });
    var late = [].concat.apply([], groups.map(function (g) { return g.items.filter(wpIsLate); }));
    workPlanLateBanner.hidden = !late.length;
    workPlanLateBanner.textContent = "⚠ " + (wpState.sheetId ? tr("workPlanLateBanner") :
      tr("workPlanLateBannerOffice").replace("{p}", groups.filter(function (g) { return g.items.some(wpIsLate); }).length))
      .replace("{n}", late.length);
    var any = groups.some(function (g) { return g.items.length; });
    workPlanEmpty.hidden = any;
    workPlanChart.hidden = !any;
    if (any) {
      wpBuildChart(workPlanChart, groups, range, workPlanChart.clientWidth || window.innerWidth, false);
      wpDrawDependencies(workPlanChart, groups);
    }
    // the "+" in the plan's body: under the last activity, or under the
    // empty plan's note
    var addBtn = wpAddBtn;
    if (any) {
      var addRow = wpEl("div", "wp-add-row");
      addRow.appendChild(wpEl("div", "wp-numcol"));
      var addCell = wpEl("div", "wp-name");
      addCell.appendChild(addBtn);
      addRow.appendChild(addCell);
      workPlanChart.appendChild(addRow);
    } else {
      workPlanEmpty.parentNode.insertBefore(addBtn, workPlanEmpty.nextSibling);
    }
    document.getElementById("workPlanCopyWeekBtn").hidden = wpState.zoom !== "week";
    document.getElementById("workPlanBaselineBtn").hidden = !wpState.sheetId; // per project
    document.getElementById("wpLegendBaseline").hidden = !(wpState.showBaseline && groups.some(function (g) { return g.sheet.workBaseline; }));
  }
  function refreshWorkPlanIfOpen() {
    if (!workPlanView.hidden && !wpEditing) renderWorkPlan();
  }

  function openWorkPlan() {
    var sheet = activeSheet();
    if (!sheet) return;
    wpState.sheetId = sheet.id === HEAD_OFFICE_SHEET_ID ? null : sheet.id;
    wpState.anchor = todayISO();
    wpState.zoom = "all"; // opens on the whole plan
    wpState.groupFilter = null; // every group
    workPlanTitle.textContent = wpState.sheetId ? tr("workPlanTitle") + " – " + sheet.name : tr("workPlanOfficeTitle");
    workPlanView.hidden = false;
    wpFitAboveFooter();
    updateActiveFabHighlight();
    renderWorkPlan();
  }
  // The bottom icon bar stays in view under the plan (as under the
  // calendar): the plan ends just above it, and tapping any of its buttons
  // closes the plan first.
  function wpFitAboveFooter() {
    workPlanView.style.bottom = "";
    if (workPlanView.hidden) return;
    var edge = notebookFooterEl.previousElementSibling || notebookFooterEl;
    var top = edge.getBoundingClientRect().top;
    if (notebookFooterEl.offsetHeight && top > window.innerHeight / 2 && top < window.innerHeight) {
      workPlanView.style.bottom = zpx(window.innerHeight - top) + "px";
    }
  }
  window.addEventListener("resize", wpFitAboveFooter);
  notebookFooterEl.addEventListener("click", function () {
    if (!workPlanView.hidden) closeWorkPlan();
  }, true);
  function closeWorkPlan() {
    wpLinkFrom = null;
    workPlanView.hidden = true;
    render(); // the day's tasks follow the plan's changes
  }

  // ---- adding / editing an activity --------------------------------------
  function wpPeopleSuggestions(sheet) {
    var names = [];
    ["crews", "foremen", "engineers", "workers", "operators", "surveyors"].forEach(function (k) {
      officeDirectoryNames(sheet, k).forEach(function (n) { if (names.indexOf(n) === -1) names.push(n); });
    });
    (sheet.workPlan || []).forEach(function (x) { if (x.by && names.indexOf(x.by) === -1) names.push(x.by); });
    return names;
  }
  function wpFillPeople(sheet) {
    wpByList.innerHTML = "";
    wpPeopleSuggestions(sheet).forEach(function (n) {
      var o = document.createElement("option");
      o.value = n;
      wpByList.appendChild(o);
    });
  }
  function wpSetStatus(status) {
    wpEditStatus = status;
    document.querySelectorAll(".wp-status").forEach(function (b) {
      b.classList.toggle("on", b.getAttribute("data-status") === status);
    });
  }
  function wpSetProgress(p) {
    wpProgress.value = String(p);
    wpProgressLabel.textContent = tr("workPlanProgress").replace("{p}", p);
  }

  // fromTask: a task being turned into an activity (prefills it; once
  // saved, the task becomes the activity's own task)
  function openWorkPlanEditor(sheet, item, fromTask) {
    var isNew = !item;
    var start = wpState.zoom === "month" && wpState.anchor.slice(0, 7) !== todayISO().slice(0, 7) ? wpState.anchor.slice(0, 8) + "01" : todayISO();
    if (fromTask) start = fromTask.date && fromTask.date > todayISO() ? fromTask.date : todayISO();
    var copy = item ? JSON.parse(JSON.stringify(item)) :
      { id: uid(), name: fromTask ? fromTask.text : "", start: start, end: start, by: "", group: wpDefaultGroup(),
        status: fromTask && fromTask.status === 1 ? "prog" : "todo", progress: 0, note: "" };
    wpEditing = { sheetId: sheet ? sheet.id : null, item: copy, isNew: isNew, fromTaskId: fromTask ? fromTask.id : null };
    wpName.value = copy.name;
    wpStart.value = copy.start;
    wpEnd.value = copy.end;
    wpBy.value = copy.by || "";
    wpNote.value = copy.note || "";
    wpShowInTasks.checked = copy.showInTasks !== false;
    document.getElementById("wpPostponeRow").hidden = true;
    document.getElementById("wpPostponeBtn").hidden = isNew;
    wpSetStatus(copy.status || "todo");
    wpSetProgress(copy.progress || 0);
    wpFillActuals(copy);
    // Head Office adding: which project
    wpProjectRow.hidden = !(isNew && !wpState.sheetId);
    if (!wpProjectRow.hidden) {
      wpProject.innerHTML = "";
      officeReportSheets().slice().sort(compareSheetNames).forEach(function (s) {
        var o = document.createElement("option");
        o.value = s.id;
        o.textContent = s.name;
        wpProject.appendChild(o);
      });
      wpEditing.sheetId = wpProject.value;
    }
    var peopleSheet = allSheets().find(function (s) { return s.id === wpEditing.sheetId; });
    if (peopleSheet) wpFillPeople(peopleSheet);
    wpFillAfterOptions(peopleSheet, copy);
    wpRenderLinksList(peopleSheet, copy);
    wpFillHammocks(peopleSheet, copy.hammock || null);
    wpFillGroups(peopleSheet, copy.group || null);
    wpDeleteBtn.hidden = isNew;
    document.getElementById("workPlanEditTitle").textContent = tr(isNew ? "workPlanAddTitle" : "workPlanEditTitle");
    wpEditOverlay.hidden = false;
    if (isNew) wpName.focus();
  }
  function closeWorkPlanEditor() {
    wpEditOverlay.hidden = true;
    wpEditing = null;
    renderWorkPlan();
  }

  // Applies one activity's change (or its removal) to a project's plan -
  // locally right away, and for a shared project onto the server's fresh
  // copy (other members' edits in between are kept).
  // hammock (optional): a hammock to add / update along with it; hammocks
  // no activity is in any more are dropped. item may be null (a hammock
  // renamed / recoloured).
  function saveWorkPlanItem(sheet, item, remove, hammock) {
    wpRememberForUndo(sheet); // (↶ - 12g-work-plan-undo.js)
    var apply = function (list) {
      if (!item) return (list || []).slice();
      var out = (list || []).filter(function (x) { return x.id !== item.id; });
      if (!remove) out.push(item);
      return out;
    };
    var applyHammocks = function (list, plan) {
      var out = (list || []).filter(function (h) { return !hammock || h.id !== hammock.id; });
      if (hammock) out.push(hammock);
      return out.filter(function (h) { return plan.some(function (x) { return x.hammock === h.id; }); });
    };
    var prev = item && (sheet.workPlan || []).find(function (x) { return x.id === item.id; });
    var change = item && !remove ? wpApplyActuals(prev, item) : null;
    sheet.workPlan = apply(sheet.workPlan);
    sheet.workHammocks = applyHammocks(sheet.workHammocks, sheet.workPlan);
    wpAfterActuals(sheet, item, change);
    if (!sheet.shared) {
      saveData();
      return;
    }
    if (!supabaseClient) return;
    updateSharedSheetDataSafely(sheet.id, function (current) {
      var plan = apply(current.workPlan);
      return Object.assign({}, current, { workPlan: plan, workHammocks: applyHammocks(current.workHammocks, plan) });
    }).then(function (newData) {
      var live = sharedSheets.find(function (s) { return s.id === sheet.id; });
      if (live) {
        live.workPlan = newData.workPlan || [];
        live.workHammocks = newData.workHammocks || [];
      }
      refreshWorkPlanIfOpen();
    }, function (err) {
      if (!sharedSaveOffline(err)) alert(tr("workPlanSaveError"));
    });
  }

  document.getElementById("workPlanEditForm").addEventListener("submit", function (e) {
    e.preventDefault();
    if (!wpEditing) return;
    var sheet = allSheets().find(function (s) { return s.id === wpEditing.sheetId; });
    var name = wpName.value.replace(/\s+/g, " ").trim();
    if (!sheet || !name || !wpStart.value) return;
    var end = wpEnd.value && wpEnd.value >= wpStart.value ? wpEnd.value : wpStart.value;
    var progress = parseInt(wpProgress.value, 10) || 0;
    var item = Object.assign(wpEditing.item, {
      name: name,
      start: wpStart.value,
      end: end,
      by: wpBy.value.replace(/\s+/g, " ").trim(),
      status: wpEditStatus,
      progress: wpEditStatus === "done" ? 100 : progress,
      note: wpNote.value.trim(),
      showInTasks: wpShowInTasks.checked,
      after: wpAfter.value || null,
      actualStart: wpActualStart.value || null,
      actualEnd: wpActualEnd.value || null,
      hammock: wpHammockSelect.value && wpHammockSelect.value !== "__new" ? wpHammockSelect.value : null,
      group: wpEditorGroup(),
      updatedBy: myPhoneNumber || null,
      updatedAt: Date.now()
    });
    var fromTaskId = wpEditing.fromTaskId;
    var newHammock = wpEditing.newHammock && wpEditing.newHammock.id === item.hammock ? wpEditing.newHammock : null;
    wpEditorSaving = true;
    saveWorkPlanItem(sheet, item, false, newHammock);
    wpEditorSaving = false;
    if (fromTaskId) {
      var task = sheet.tasks.find(function (t) { return t.id === fromTaskId; });
      if (task && !task.planItemId) {
        task.planItemId = item.id;
        saveData();
      }
    }
    closeWorkPlanEditor();
    wpCascadeDependents(sheet, item);
  });
  wpDeleteBtn.addEventListener("click", function () {
    if (!wpEditing) return;
    var editing = wpEditing;
    askConfirm(tr("workPlanDeleteConfirm"), function () {
      var sheet = allSheets().find(function (s) { return s.id === editing.sheetId; });
      if (sheet) saveWorkPlanItem(sheet, editing.item, true);
      closeWorkPlanEditor();
    });
  });
  document.getElementById("wpCancelBtn").addEventListener("click", closeWorkPlanEditor);
  wpStart.addEventListener("change", function () {
    if (!wpEnd.value || wpEnd.value < wpStart.value) wpEnd.value = wpStart.value;
  });
  wpProject.addEventListener("change", function () {
    if (!wpEditing) return;
    wpEditing.sheetId = wpProject.value;
    var s = allSheets().find(function (x) { return x.id === wpProject.value; });
    if (s) wpFillPeople(s);
    wpFillAfterOptions(s, wpEditing.item);
    wpEditing.newHammock = null;
    wpFillHammocks(s, null);
    wpFillGroups(s, null);
  });
  document.querySelectorAll(".wp-status").forEach(function (b) {
    b.addEventListener("click", function () {
      var status = b.getAttribute("data-status");
      wpSetStatus(status);
      if (status === "done") wpSetProgress(100);
      else if (status === "todo") wpSetProgress(0);
      wpActualsForStatus(status);
    });
  });
  wpProgress.addEventListener("input", function () {
    var p = parseInt(wpProgress.value, 10) || 0;
    wpSetProgress(p);
    if (p === 100) wpSetStatus("done");
    else if (p > 0) wpSetStatus("prog");
    wpActualsForStatus(wpEditStatus);
  });

  // ---- PDF -------------------------------------------------------------
  // The chart as on screen (the current week / month / whole plan), drawn
  // wide on landscape A4 pages.
  function workPlanPdf() {
    var groups = wpGroups();
    var range = wpRange(groups);
    var sheet = wpState.sheetId && allSheets().find(function (s) { return s.id === wpState.sheetId; });
    var title = sheet ? tr("workPlanTitle") + " – " + sheet.name : tr("workPlanOfficeTitle");
    var fileName = title + " " + isoToFileNameDate(todayISO()) + ".pdf";
    showToast(tr("workPlanPdfMsg"));
    var ready = (window.html2canvas && window.jspdf) ? Promise.resolve() : Promise.all([
      window.html2canvas ? Promise.resolve() : loadScriptOnce("vendor/html2canvas.min.js"),
      window.jspdf ? Promise.resolve() : loadScriptOnce("vendor/jspdf.umd.min.js")
    ]);
    ready.then(function () {
      var wrap = wpEl("div", "wp-pdf");
      wrap.dir = "rtl";
      wrap.style.cssText = "position:fixed;top:0;left:-99999px;width:1100px;background:#fff;padding:24px;";
      wrap.appendChild(wpEl("h1", "wp-pdf-title", title));
      wrap.appendChild(wpEl("div", "wp-pdf-range", wpRangeLabel(range)));
      var chart = wpEl("div", "wp-chart wp-chart-pdf");
      wrap.appendChild(chart);
      var legend = document.querySelector("#workPlanView .wp-legend").cloneNode(true);
      wrap.appendChild(legend);
      document.body.appendChild(wrap);
      var collapsedBefore = wpState.collapsed;
      wpBuildChart(chart, groups, range, 1052, true);
      wpDrawDependencies(chart, groups);
      wpState.collapsed = collapsedBefore;
      return window.html2canvas(wrap, { scale: 2, backgroundColor: "#ffffff" }).then(function (canvas) {
        document.body.removeChild(wrap);
        var pdf = new window.jspdf.jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
        var pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight();
        var imgH = canvas.height * pw / canvas.width;
        var img = canvas.toDataURL("image/jpeg", 0.92);
        for (var y = 0; y < imgH; y += ph) {
          if (y > 0) pdf.addPage("a4", "landscape");
          pdf.addImage(img, "JPEG", 0, -y, pw, imgH);
        }
        return brandPdf(pdf).then(function () { attemptShare(pdf.output("blob"), fileName, "application/pdf"); });
      }, function (err) {
        if (wrap.parentNode) document.body.removeChild(wrap);
        throw err;
      });
    }).catch(function (err) {
      console.error("work plan pdf failed:", err);
      alert(tr("workPlanSaveError"));
    });
  }

  // ---- wiring ------------------------------------------------------------
  workPlanBtn.addEventListener("click", openWorkPlan);
  document.getElementById("workPlanBackBtn").addEventListener("click", closeWorkPlan);
  wpAddBtn.addEventListener("click", function () {
    var sheet = wpState.sheetId && allSheets().find(function (s) { return s.id === wpState.sheetId; });
    if (!wpState.sheetId && !officeReportSheets().length) return;
    openWorkPlanEditor(sheet || null, null);
  });
  document.getElementById("workPlanPdfBtn").addEventListener("click", workPlanPdf);
  document.querySelectorAll(".wp-zoom").forEach(function (b) {
    b.addEventListener("click", function () {
      wpState.zoom = b.getAttribute("data-zoom");
      renderWorkPlan();
    });
  });
  function wpStep(dir) {
    if (wpState.zoom === "week") wpState.anchor = addDaysToISO(wpState.anchor, 7 * dir);
    else if (wpState.zoom === "month") {
      var d = wpDate(wpState.anchor);
      wpState.anchor = wpIso(new Date(d.getFullYear(), d.getMonth() + dir, 1, 12));
    }
    renderWorkPlan();
  }
  // RTL: the right arrow (earlier) comes first
  document.getElementById("workPlanPrevBtn").addEventListener("click", function () { wpStep(-1); });
  document.getElementById("workPlanNextBtn").addEventListener("click", function () { wpStep(1); });
  document.getElementById("workPlanTodayBtn").addEventListener("click", function () {
    wpState.anchor = todayISO();
    renderWorkPlan();
  });
  window.addEventListener("resize", refreshWorkPlanIfOpen);

  // ---- the plan in the daily task list -----------------------------------
  // Every activity shown in tasks (showInTasks, on by default) has one
  // linked task, id "plan-<activity id>" - the same on every member's
  // device, so two devices creating it at once merge into one. It's dated
  // the activity's start day and then carried from day to day by the usual
  // rollover while open; its text and status follow the plan, and tapping
  // it (cycleStatus) or renaming it updates the plan in turn.
  var WP_TASK_STATUS = { todo: 0, prog: 1, done: 2 };
  var WP_STATUS_FROM_TASK = ["todo", "prog", "done"];
  function wpTaskId(item) { return "plan-" + item.id; }
  function wpItemOf(sheet, task) {
    return task && task.planItemId ? (sheet.workPlan || []).find(function (x) { return x.id === task.planItemId; }) : null;
  }

  function syncWorkPlanTasks() {
    if (dataLoadBlocked) return;
    var today = todayISO();
    var changed = false;
    allSheets().forEach(function (sheet) {
      if (sheet.id === HEAD_OFFICE_SHEET_ID || sheet.ended || !Array.isArray(sheet.tasks)) return;
      var plan = sheet.workPlan || [];
      if (!plan.length && !sheet.tasks.some(function (t) { return t.planItemId; })) return;
      var byId = {};
      plan.forEach(function (it) { byId[it.id] = it; });
      var linked = {};
      var detach = [];
      sheet.tasks = sheet.tasks.filter(function (t) {
        if (!t.planItemId) return true;
        var item = byId[t.planItemId];
        if (!item || item.showInTasks === false) { changed = true; return false; }
        if (t.type === "note") {
          // turned into a note: it's the user's own line now
          delete t.planItemId;
          detach.push(item);
          changed = true;
          return true;
        }
        linked[item.id] = true;
        var st = WP_TASK_STATUS[item.status] || 0;
        if (t.text !== item.name) { t.text = item.name; changed = true; }
        if (t.status !== st) { t.status = st; changed = true; }
        if (st !== 2) {
          var want = item.start > today ? item.start : (t.date !== today ? today : t.date);
          if (t.date !== want) { t.date = want; changed = true; }
        }
        return true;
      });
      plan.forEach(function (item) {
        if (linked[item.id] || item.showInTasks === false || item.status === "done") return;
        if (sheet.tasks.some(function (t) { return t.id === wpTaskId(item); })) return;
        sheet.tasks.push({
          id: wpTaskId(item), text: item.name, status: WP_TASK_STATUS[item.status] || 0, urgent: false,
          type: "task", date: item.start > today ? item.start : today, createdAt: Date.now(), planItemId: item.id
        });
        changed = true;
      });
      detach.forEach(function (item) {
        saveWorkPlanItem(sheet, Object.assign({}, item, { showInTasks: false }), false);
      });
    });
    if (changed) saveData();
  }

  // The task side changed -> the activity follows.
  function workPlanTaskStatusChanged(sheet, task) {
    var item = wpItemOf(sheet, task);
    if (!item) return;
    var status = WP_STATUS_FROM_TASK[task.status] || "todo";
    if (item.status === status) return;
    saveWorkPlanItem(sheet, Object.assign({}, item, {
      status: status,
      progress: status === "done" ? 100 : status === "todo" ? 0 : (item.progress || 0),
      updatedBy: myPhoneNumber || null,
      updatedAt: Date.now()
    }), false);
  }
  function workPlanTaskRenamed(sheet, task) {
    var item = wpItemOf(sheet, task);
    if (!item || item.name === task.text) return;
    saveWorkPlanItem(sheet, Object.assign({}, item, { name: task.text, updatedBy: myPhoneNumber || null, updatedAt: Date.now() }), false);
  }
  // Deleted or moved away from the task list: the activity stays in the
  // plan, it just isn't shown as a task any more.
  function workPlanTaskRemoved(sheet, task) {
    var item = wpItemOf(sheet, task);
    if (!item) return;
    saveWorkPlanItem(sheet, Object.assign({}, item, { showInTasks: false, updatedAt: Date.now() }), false);
  }
  function openWorkPlanItem(sheet, task) {
    var item = wpItemOf(sheet, task);
    if (!item) return;
    openWorkPlan();
    openWorkPlanEditor(sheet, item);
  }
  taskWorkPlanBtn.addEventListener("click", function () {
    var sheet = activeSheet();
    var task = sheet.tasks.find(function (t) { return t.id === pendingMoveTaskId; });
    closeMoveTask();
    openWorkPlanItem(sheet, task);
  });

  // Head Office's mirror of a project's activity (planRef) tapped or ticked.
  function workPlanRefStatusChanged(task) {
    var sheet = allSheets().find(function (s) { return s.id === task.planRef.sheetId; });
    var item = sheet && (sheet.workPlan || []).find(function (x) { return x.id === task.planRef.itemId; });
    if (!item) return;
    var status = WP_STATUS_FROM_TASK[task.status] || "todo";
    if (item.status === status) return;
    saveWorkPlanItem(sheet, Object.assign({}, item, {
      status: status,
      progress: status === "done" ? 100 : status === "todo" ? 0 : (item.progress || 0),
      updatedBy: myPhoneNumber || null,
      updatedAt: Date.now()
    }), false);
  }
  function openHeadOfficeNotificationTarget(task) {
    if (task.planRef) {
      var sheet = allSheets().find(function (s) { return s.id === task.planRef.sheetId; });
      var item = sheet && (sheet.workPlan || []).find(function (x) { return x.id === task.planRef.itemId; });
      if (!item) return;
      openWorkPlan();
      openWorkPlanEditor(sheet, item);
      return;
    }
    openOfficeProcurementView(task.targetSheetId, task.targetDate);
  }

  // Task menu: a task becomes a work-plan activity - the plan opens on the
  // activity editor, prefilled from the task.
  taskToPlanBtn.addEventListener("click", function () {
    var sheet = activeSheet();
    var task = sheet.tasks.find(function (t) { return t.id === pendingMoveTaskId; });
    closeMoveTask();
    if (!task) return;
    openWorkPlan();
    openWorkPlanEditor(sheet, null, task);
  });
