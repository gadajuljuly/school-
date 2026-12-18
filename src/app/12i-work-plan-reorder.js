  // ---------------------------------------------------------------------
  // תוכנית עבודה: a long press on an activity's serial number lifts its row;
  // dragging it up or down moves it between the project's activities (its
  // place saved as .order on every activity of the project - wpSorted).
  // ---------------------------------------------------------------------
  var wpDrag = null;
  function wpBindReorder(numEl, row, sheet, item) {
    var timer = null, x0 = 0, y0 = 0;
    var cancel = function () { clearTimeout(timer); timer = null; };
    numEl.addEventListener("pointerdown", function (e) {
      e.stopPropagation(); // not the name's own long press (its hammock menu)
      x0 = e.clientX; y0 = e.clientY;
      cancel();
      timer = setTimeout(function () {
        timer = null;
        wpStartDrag(row, sheet, item, y0);
      }, 500);
    });
    numEl.addEventListener("pointermove", function (e) {
      if (!wpDrag && (Math.abs(e.clientX - x0) > 10 || Math.abs(e.clientY - y0) > 10)) cancel();
    });
    numEl.addEventListener("pointerup", cancel);
    numEl.addEventListener("pointercancel", cancel);
    numEl.addEventListener("click", function (e) { e.stopPropagation(); });
    numEl.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  }
  function wpReorderRows(sheetId) {
    return Array.prototype.slice.call(workPlanChart.querySelectorAll('.wp-row[data-item][data-sheet="' + sheetId + '"]'));
  }
  function wpStartDrag(row, sheet, item, y) {
    if (navigator.vibrate) { try { navigator.vibrate(30); } catch (err) {} }
    wpLinkSuppress = { itemId: item.id, until: Date.now() + 1500 }; // the row's tap is not a tap
    var rows = wpReorderRows(sheet.id);
    wpDrag = { row: row, sheet: sheet, item: item, y0: y, rows: rows, from: rows.indexOf(row), to: rows.indexOf(row) };
    row.classList.add("wp-dragging");
    document.addEventListener("pointermove", wpDragMove, { passive: false });
    document.addEventListener("pointerup", wpDragEnd);
    document.addEventListener("pointercancel", wpDragEnd);
    document.addEventListener("touchmove", wpDragTouchBlock, { passive: false });
  }
  function wpDragTouchBlock(e) { if (wpDrag) e.preventDefault(); } // no scrolling while dragging
  function wpDragMove(e) {
    if (!wpDrag) return;
    e.preventDefault();
    var dy = zpx(e.clientY - wpDrag.y0);
    wpDrag.row.style.transform = "translateY(" + dy + "px)";
    // where it would land: the row whose middle it has passed
    var to = wpDrag.from;
    wpDrag.rows.forEach(function (r, i) {
      if (r === wpDrag.row) return;
      var b = r.getBoundingClientRect(), mid = b.top + b.height / 2;
      if (i < wpDrag.from && e.clientY < mid) to = Math.min(to, i);
      if (i > wpDrag.from && e.clientY > mid) to = Math.max(to, i);
    });
    wpDrag.to = to;
    wpDrag.rows.forEach(function (r, i) {
      r.classList.toggle("wp-drop-before", r !== wpDrag.row && to < wpDrag.from && i === to);
      r.classList.toggle("wp-drop-after", r !== wpDrag.row && to > wpDrag.from && i === to);
    });
  }
  function wpDragEnd() {
    var d = wpDrag;
    wpDrag = null;
    document.removeEventListener("pointermove", wpDragMove);
    document.removeEventListener("pointerup", wpDragEnd);
    document.removeEventListener("pointercancel", wpDragEnd);
    document.removeEventListener("touchmove", wpDragTouchBlock);
    if (!d) return;
    d.rows.forEach(function (r) { r.classList.remove("wp-drop-before", "wp-drop-after"); });
    d.row.classList.remove("wp-dragging");
    d.row.style.transform = "";
    if (d.to === d.from) return;
    var ids = d.rows.map(function (r) { return r.getAttribute("data-item"); });
    ids.splice(d.to, 0, ids.splice(d.from, 1)[0]);
    saveWorkPlanOrder(d.sheet, ids);
    renderWorkPlan();
  }
  // every activity of the project numbered in this order (those not on the
  // screen - another group's - keep their place after them)
  function saveWorkPlanOrder(sheet, ids) {
    wpRememberForUndo(sheet); // (↶)
    var apply = function (list) {
      var rest = wpSorted(list).filter(function (x) { return ids.indexOf(x.id) < 0; });
      var byId = {};
      (list || []).forEach(function (x) { byId[x.id] = x; });
      var ordered = ids.filter(function (id) { return byId[id]; }).map(function (id) { return byId[id]; }).concat(rest);
      var pos = {};
      ordered.forEach(function (x, i) { pos[x.id] = i; });
      return (list || []).map(function (x) { return Object.assign({}, x, { order: pos[x.id] }); });
    };
    sheet.workPlan = apply(sheet.workPlan);
    if (!sheet.shared) { saveData(); return; }
    if (!supabaseClient) return;
    updateSharedSheetDataSafely(sheet.id, function (current) {
      return Object.assign({}, current, { workPlan: apply(current.workPlan) });
    }).then(function (newData) {
      var live = sharedSheets.find(function (s) { return s.id === sheet.id; });
      if (live) live.workPlan = newData.workPlan || [];
      refreshWorkPlanIfOpen();
    }, function (err) { if (!sharedSaveOffline(err)) alert(tr("workPlanSaveError")); });
  }
