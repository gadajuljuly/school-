  // ---------------------------------------------------------------------
  // ♻️ עודפים: material left over from the projects - what a worker has or
  // what sits in the warehouse, with photos - in one list the whole team
  // shares: its owner (the one who keeps the team, 10b-team.js) and
  // everyone on it see, add, edit, take ("אני לוקח") and delete. A user
  // with no team keeps a list of their own. Rows: surplus_items (see
  // supabase/sql/surplus_items.sql, which enforces who sees what); photos:
  // project-files/surplus/<owner digits>/...
  // ---------------------------------------------------------------------
  var SURPLUS_TABLE = "surplus_items";
  var SP_UNITS = ["spUnitPcs", "spUnitM", "spUnitM2", "spUnitM3", "spUnitKg", "spUnitTon", "spUnitPallet", "spUnitBox", "spUnitBag"];
  var SP_LOCATIONS = ["warehouse", "worker", "site"];
  var SP_LOC_KEYS = { warehouse: "spLocWarehouse", worker: "spLocWorker", site: "spLocSite" };
  var SP_CONDITIONS = ["new", "used", "damaged"];
  var SP_COND_KEYS = { "new": "spCondNew", used: "spCondUsed", damaged: "spCondDamaged" };

  var surplusView = document.getElementById("surplusView");
  var surplusItemView = document.getElementById("surplusItemView");
  var surplusListEl = document.getElementById("surplusList");
  var surplusEmptyEl = document.getElementById("surplusEmpty");
  var surplusSearch = document.getElementById("surplusSearch");
  var surplusPhotosEl = document.getElementById("surplusPhotos");
  var surplusErrorEl = document.getElementById("surplusError");
  var surplusTakeBox = document.getElementById("surplusTakeBox");
  var spField = function (id) { return document.getElementById(id); };

  var surplusItems = [];   // rows: { id, owner_phone, data, created_at, ... }
  var surplusDraft = null; // the item open in the editor: { id|null, owner, data }
  var surplusUploads = 0;
  var surplusPoll = null;

  // the lists this phone sees: its own, and those of every team it's on
  function surplusOwners() {
    var owners = myPhoneNumber ? [myPhoneNumber] : [];
    (typeof teamMemberships !== "undefined" ? teamMemberships : []).forEach(function (m) {
      if (m.owner && owners.indexOf(m.owner) === -1) owners.push(m.owner);
    });
    return owners;
  }
  // where a new item goes: the team this phone is on - unless it keeps a
  // team of its own (then that one)
  function surplusHomeOwner() {
    var hasOwnTeam = typeof myTeam !== "undefined" && myTeam.length > 0;
    var memberships = typeof teamMemberships !== "undefined" ? teamMemberships : [];
    if (!hasOwnTeam && memberships.length) return memberships[0].owner;
    return myPhoneNumber;
  }

  function spPersonName(phone) {
    if (!phone) return "";
    if (phone === myPhoneNumber) return spMyName();
    var stored = "";
    (typeof myTeam !== "undefined" ? myTeam : []).forEach(function (p) { if (p.phone === phone && p.name) stored = p.name; });
    sharedSheets.forEach(function (s) { if (!stored && s.memberNames && s.memberNames[phone]) stored = s.memberNames[phone]; });
    return (typeof getDeviceContactName === "function" && getDeviceContactName(phone)) || stored || String(phone).replace(/^\+972/, "0");
  }
  function spMyName() {
    var name = "";
    sharedSheets.forEach(function (s) { if (!name && s.memberNames && s.memberNames[myPhoneNumber]) name = s.memberNames[myPhoneNumber]; });
    return name || String(myPhoneNumber || "").replace(/^\+972/, "0");
  }
  function spDate(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return "";
    return d.getDate() + "/" + (d.getMonth() + 1) + "/" + String(d.getFullYear()).slice(2);
  }
  function spNum(v) {
    var n = parseFloat(String(v == null ? "" : v).replace(",", "."));
    return isFinite(n) ? n : null;
  }
  function spRound(n) { return Math.round(n * 1000) / 1000; }
  function spQtyText(d) {
    var unit = d.unit ? tr(d.unit) : "";
    return d.qty == null || d.qty === "" ? "" : (spRound(d.qty) + (unit ? " " + unit : ""));
  }

  // ----- the list -----
  function loadSurplus() {
    if (!supabaseClient || !myPhoneNumber) return Promise.resolve();
    return Promise.resolve(supabaseClient.from(SURPLUS_TABLE).select("*").in("owner_phone", surplusOwners())
      .order("created_at", { ascending: false })).then(function (result) {
      if (result && result.error) throw result.error;
      surplusItems = ((result && result.data) || []).slice().sort(function (a, b) {
        return String(b.created_at).localeCompare(String(a.created_at));
      });
      surplusErrorShown(false);
      renderSurplusList();
    }).catch(function (err) {
      console.error("surplus load failed:", err);
      surplusErrorShown(true);
    });
  }
  function surplusErrorShown(on) {
    if (!on) return;
    surplusEmptyEl.textContent = tr("surplusLoadError");
    surplusEmptyEl.hidden = false;
  }

  function surplusMatches(row, q) {
    if (!q) return true;
    var d = row.data || {};
    var hay = [d.name, d.note, d.locationNote, d.from, tr(SP_LOC_KEYS[d.location] || ""), spPersonName(d.createdBy)].join(" ").toLowerCase();
    return q.split(/\s+/).every(function (w) { return hay.indexOf(w) !== -1; });
  }

  function renderSurplusList() {
    var q = surplusSearch.value.trim().toLowerCase();
    var live = surplusItems.filter(function (r) { return r.data && !r.data.gone; });
    var shown = live.filter(function (r) { return surplusMatches(r, q); });
    surplusListEl.innerHTML = "";
    shown.forEach(function (row) { surplusListEl.appendChild(surplusCard(row)); });
    surplusEmptyEl.hidden = shown.length > 0;
    surplusEmptyEl.textContent = live.length ? tr("surplusNoMatch") : tr("surplusEmpty");
  }

  function surplusCard(row) {
    var d = row.data || {};
    var card = document.createElement("button");
    card.type = "button";
    card.className = "sp-card";
    card.setAttribute("data-id", row.id);
    var photo = (d.photos || [])[0];
    var thumb;
    if (photo && photo.url) {
      thumb = document.createElement("img");
      thumb.src = photo.url;
      thumb.alt = "";
      thumb.loading = "lazy";
    } else {
      thumb = document.createElement("span");
      var ph = document.createElement("img");
      ph.src = "tasks-surplus-icon.webp";
      ph.alt = "";
      thumb.appendChild(ph);
    }
    thumb.className = photo && photo.url ? "sp-thumb" : "sp-thumb sp-thumb-empty";
    card.appendChild(thumb);
    var text = document.createElement("div");
    text.className = "sp-card-text";
    var name = document.createElement("div");
    name.className = "sp-card-name";
    name.textContent = d.name || "";
    if (d.condition && SP_COND_KEYS[d.condition]) {
      var cond = document.createElement("span");
      cond.className = "sp-cond " + d.condition;
      cond.textContent = tr(SP_COND_KEYS[d.condition]);
      name.appendChild(cond);
    }
    text.appendChild(name);
    var qty = spQtyText(d);
    if (qty) {
      var q = document.createElement("div");
      q.className = "sp-card-qty";
      q.textContent = qty;
      text.appendChild(q);
    }
    var where = [d.location ? tr(SP_LOC_KEYS[d.location]) : "", d.locationNote || ""].filter(Boolean).join(" · ");
    if (where) text.appendChild(spLine("📍 " + where));
    if (d.from) text.appendChild(spLine(tr("surplusFromLine").replace("{project}", d.from)));
    text.appendChild(spLine(tr("surplusAddedBy").replace("{name}", spPersonName(d.createdBy)).replace("{date}", spDate(row.created_at))));
    card.appendChild(text);
    card.addEventListener("click", function () { openSurplusItem(row); });
    return card;
  }
  function spLine(s) {
    var el = document.createElement("div");
    el.className = "sp-card-line";
    el.textContent = s;
    return el;
  }

  function openSurplusView() {
    state.menuOpen = false;
    render();
    surplusSearch.value = "";
    surplusView.hidden = false;
    if (!supabaseClient || !myPhoneNumber) {
      surplusListEl.innerHTML = "";
      surplusEmptyEl.textContent = tr("surplusNeedsLogin");
      surplusEmptyEl.hidden = false;
      document.getElementById("surplusNewBtn").hidden = true;
      return;
    }
    document.getElementById("surplusNewBtn").hidden = false;
    renderSurplusList();
    loadSurplus();
    clearInterval(surplusPoll);
    surplusPoll = setInterval(function () {
      if (!document.hidden && !surplusView.hidden && surplusItemView.hidden) loadSurplus();
    }, 20000);
  }
  function closeSurplusView() {
    surplusView.hidden = true;
    clearInterval(surplusPoll);
    surplusPoll = null;
  }
  document.getElementById("surplusBtn").addEventListener("click", openSurplusView);
  document.getElementById("toolboxSurplus").addEventListener("click", function () {
    if (typeof closeToolbox === "function") closeToolbox();
    openSurplusView();
  });
  document.getElementById("surplusBackBtn").addEventListener("click", closeSurplusView);
  surplusSearch.addEventListener("input", renderSurplusList);

  // ----- the editor -----
  function spFillSelect(sel, values, keys) {
    sel.innerHTML = "";
    values.forEach(function (v) {
      var o = document.createElement("option");
      o.value = v;
      o.textContent = tr(keys ? keys[v] : v);
      sel.appendChild(o);
    });
  }
  function spFillProjectNames() {
    var list = document.getElementById("surplusProjectNames");
    list.innerHTML = "";
    var seen = {};
    allSheets().forEach(function (s) {
      if (!s.name || seen[s.name]) return;
      seen[s.name] = true;
      var o = document.createElement("option");
      o.value = s.name;
      list.appendChild(o);
    });
  }

  function openSurplusItem(row) {
    var d = row ? JSON.parse(JSON.stringify(row.data || {})) : { unit: "spUnitPcs", location: "warehouse", condition: "new", photos: [] };
    if (!row) {
      var active = typeof activeSheet === "function" ? activeSheet() : null;
      if (active && active.name) d.from = active.name;
    }
    d.photos = d.photos || [];
    surplusDraft = { id: row ? row.id : null, owner: row ? row.owner_phone : surplusHomeOwner(), data: d, createdAt: row ? row.created_at : null };
    spFillSelect(spField("surplusUnit"), SP_UNITS);
    spFillSelect(spField("surplusLocation"), SP_LOCATIONS, SP_LOC_KEYS);
    spFillSelect(spField("surplusCondition"), SP_CONDITIONS, SP_COND_KEYS);
    spFillProjectNames();
    spField("surplusName").value = d.name || "";
    spField("surplusQty").value = d.qty == null ? "" : d.qty;
    spField("surplusUnit").value = SP_UNITS.indexOf(d.unit) !== -1 ? d.unit : "spUnitPcs";
    spField("surplusLocation").value = SP_LOCATIONS.indexOf(d.location) !== -1 ? d.location : "warehouse";
    spField("surplusLocationNote").value = d.locationNote || "";
    spField("surplusCondition").value = SP_CONDITIONS.indexOf(d.condition) !== -1 ? d.condition : "new";
    spField("surplusFrom").value = d.from || "";
    spField("surplusNote").value = d.note || "";
    document.getElementById("surplusItemTitle").textContent = row ? (d.name || tr("surplusTitle")) : tr("surplusNewTitle");
    document.getElementById("surplusDeleteBtn").hidden = !row;
    document.getElementById("surplusTakeBtn").hidden = !row;
    spField("surplusMeta").textContent = row
      ? tr("surplusAddedBy").replace("{name}", spPersonName(d.createdBy)).replace("{date}", spDate(row.created_at)) : "";
    renderSurplusHistory();
    surplusTakeBox.hidden = true;
    surplusErrorEl.hidden = true;
    renderSurplusPhotos();
    surplusItemView.hidden = false;
    if (!row) spField("surplusName").focus();
  }
  function closeSurplusItem() {
    surplusItemView.hidden = true;
    surplusDraft = null;
  }
  document.getElementById("surplusNewBtn").addEventListener("click", function () { openSurplusItem(null); });
  document.getElementById("surplusItemBackBtn").addEventListener("click", closeSurplusItem);

  function renderSurplusHistory() {
    var el = spField("surplusHistory");
    el.innerHTML = "";
    var d = surplusDraft && surplusDraft.data;
    ((d && d.history) || []).forEach(function (h) {
      var line = document.createElement("div");
      var unit = d.unit ? " " + tr(d.unit) : "";
      line.textContent = "✋ " + tr("surplusTookLine").replace("{date}", spDate(h.at)).replace("{name}", spPersonName(h.by))
        .replace("{qty}", h.qty == null ? "" : spRound(h.qty) + unit) + (h.to ? tr("surplusTookTo").replace("{project}", h.to) : "");
      el.appendChild(line);
    });
  }

  function renderSurplusPhotos() {
    surplusPhotosEl.innerHTML = "";
    if (!surplusDraft) return;
    surplusDraft.data.photos.forEach(function (p, i) {
      var box = document.createElement("div");
      box.className = "sp-photo";
      var img = document.createElement("img");
      img.src = p.url;
      img.alt = "";
      img.addEventListener("click", function () { openSurplusPhotoViewer(p.url); });
      var x = document.createElement("button");
      x.type = "button";
      x.className = "sp-photo-x";
      x.textContent = "✕";
      x.addEventListener("click", function () {
        surplusDraft.data.photos.splice(i, 1);
        renderSurplusPhotos();
      });
      box.appendChild(img);
      box.appendChild(x);
      surplusPhotosEl.appendChild(box);
    });
    for (var u = 0; u < surplusUploads; u++) {
      var up = document.createElement("div");
      up.className = "sp-photo-up";
      up.textContent = tr("surplusUploading");
      surplusPhotosEl.appendChild(up);
    }
  }
  function openSurplusPhotoViewer(url) {
    var v = document.createElement("div");
    v.className = "sp-viewer";
    var img = document.createElement("img");
    img.src = url;
    v.appendChild(img);
    v.addEventListener("click", function () { v.remove(); });
    document.body.appendChild(v);
  }

  // photos are shrunk on the phone first (a camera shot is often 4-8 MB)
  function shrinkSurplusPhoto(file) {
    return new Promise(function (resolve) {
      if (!file || !/^image\//.test(file.type || "")) { resolve(file); return; }
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var scale = Math.min(1, 1400 / Math.max(img.width, img.height));
          var canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
          URL.revokeObjectURL(url);
          canvas.toBlob(function (blob) { resolve(blob || file); }, "image/jpeg", 0.82);
        } catch (e) { URL.revokeObjectURL(url); resolve(file); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }
  function uploadSurplusPhotos(files) {
    var draft = surplusDraft;
    if (!draft || !supabaseClient) return Promise.resolve();
    var list = Array.prototype.slice.call(files || []);
    surplusUploads += list.length;
    renderSurplusPhotos();
    return list.reduce(function (p, file) {
      return p.then(function () {
        var path = "surplus/" + String(draft.owner).replace(/\D/g, "") + "/" + uid() + "-" + safeStorageFileName((file.name || "photo").replace(/\.\w+$/, "") + ".jpg");
        return shrinkSurplusPhoto(file).then(function (blob) {
          return supabaseClient.storage.from(LIBRARY_BUCKET).upload(path, blob, { contentType: "image/jpeg" });
        }).then(function (result) {
          if (result && result.error) throw result.error;
          return resolveFileUrl(path);
        }).then(function (url) {
          draft.data.photos.push({ path: path, url: url });
        }).catch(function (err) {
          console.error("surplus photo upload failed:", err);
          alert(tr("libraryUploadError"));
        }).then(function () {
          surplusUploads = Math.max(0, surplusUploads - 1);
          if (surplusDraft === draft) renderSurplusPhotos();
        });
      });
    }, Promise.resolve());
  }
  ["surplusCameraInput", "surplusGalleryInput"].forEach(function (id) {
    var input = document.getElementById(id);
    input.addEventListener("change", function () {
      var files = Array.prototype.slice.call(input.files || []);
      input.value = "";
      uploadSurplusPhotos(files);
    });
  });

  function surplusFailed(err) {
    console.error("surplus save failed:", err);
    surplusErrorEl.textContent = tr("surplusSaveError");
    surplusErrorEl.hidden = false;
  }

  function saveSurplusItem() {
    var draft = surplusDraft;
    if (!draft) return Promise.resolve();
    var d = draft.data;
    d.name = spField("surplusName").value.trim();
    if (!d.name) {
      surplusErrorEl.textContent = tr("surplusNameRequired");
      surplusErrorEl.hidden = false;
      spField("surplusName").focus();
      return Promise.resolve();
    }
    var qty = spNum(spField("surplusQty").value);
    d.qty = qty == null ? null : qty;
    d.unit = spField("surplusUnit").value;
    d.location = spField("surplusLocation").value;
    d.locationNote = spField("surplusLocationNote").value.trim();
    d.condition = spField("surplusCondition").value;
    d.from = spField("surplusFrom").value.trim();
    d.note = spField("surplusNote").value.trim();
    var now = new Date().toISOString();
    var req;
    var isNew = !draft.id;
    if (isNew) {
      d.createdBy = myPhoneNumber;
      req = supabaseClient.from(SURPLUS_TABLE).insert({ owner_phone: draft.owner, data: d, updated_at: now, updated_by: myPhoneNumber }).select();
    } else {
      req = supabaseClient.from(SURPLUS_TABLE).update({ data: d, updated_at: now, updated_by: myPhoneNumber }).eq("id", draft.id);
    }
    var saveBtn = document.getElementById("surplusSaveBtn");
    saveBtn.disabled = true;
    return Promise.resolve(req).then(function (result) {
      saveBtn.disabled = false;
      if (result && result.error) throw result.error;
      if (isNew) notifySurplusAdded(draft.owner, d.name);
      closeSurplusItem();
      return loadSurplus();
    }).catch(function (err) {
      saveBtn.disabled = false;
      surplusFailed(err);
    });
  }
  document.getElementById("surplusSaveBtn").addEventListener("click", saveSurplusItem);
  document.getElementById("surplusForm").addEventListener("submit", function (e) { e.preventDefault(); saveSurplusItem(); });

  document.getElementById("surplusDeleteBtn").addEventListener("click", function () {
    var draft = surplusDraft;
    if (!draft || !draft.id || !confirm(tr("surplusDeleteConfirm"))) return;
    var paths = (draft.data.photos || []).map(function (p) { return p.path; }).filter(Boolean);
    Promise.resolve(supabaseClient.from(SURPLUS_TABLE).delete().eq("id", draft.id)).then(function (result) {
      if (result && result.error) throw result.error;
      if (paths.length) Promise.resolve(supabaseClient.storage.from(LIBRARY_BUCKET).remove(paths)).then(function () {}, function () {});
      surplusItems = surplusItems.filter(function (r) { return r.id !== draft.id; });
      closeSurplusItem();
      renderSurplusList();
    }).catch(surplusFailed);
  });

  // ✋ אני לוקח: how much, and to which project - taken off the item (all
  // of it: the item leaves the list), and kept in its history
  document.getElementById("surplusTakeBtn").addEventListener("click", function () {
    if (!surplusDraft) return;
    surplusTakeBox.hidden = !surplusTakeBox.hidden;
    if (surplusTakeBox.hidden) return;
    var q = surplusDraft.data.qty;
    spField("surplusTakeQty").value = q == null ? "" : q;
    var active = typeof activeSheet === "function" ? activeSheet() : null;
    spField("surplusTakeTo").value = active && active.name && active.name !== surplusDraft.data.from ? active.name : "";
    spField("surplusTakeQty").focus();
  });
  document.getElementById("surplusTakeConfirmBtn").addEventListener("click", function () {
    var draft = surplusDraft;
    if (!draft || !draft.id) return;
    var take = spNum(spField("surplusTakeQty").value);
    var to = spField("surplusTakeTo").value.trim();
    if (take != null && take <= 0) {
      surplusErrorEl.textContent = tr("surplusTakeBadQty");
      surplusErrorEl.hidden = false;
      return;
    }
    // read the item fresh: someone else may have taken some meanwhile
    Promise.resolve(supabaseClient.from(SURPLUS_TABLE).select("*").eq("id", draft.id).maybeSingle()).then(function (result) {
      if (result && result.error) throw result.error;
      var row = result && result.data;
      var d = (row && row.data) || draft.data;
      var have = spNum(d.qty);
      var took = take == null ? have : (have == null ? take : Math.min(take, have));
      d.history = (d.history || []).concat([{ by: myPhoneNumber, qty: took, to: to, at: new Date().toISOString() }]);
      if (have == null || take == null || took >= have) {
        d.gone = true;
        if (have != null) d.qty = 0;
      } else {
        d.qty = spRound(have - took);
      }
      return supabaseClient.from(SURPLUS_TABLE).update({ data: d, updated_at: new Date().toISOString(), updated_by: myPhoneNumber }).eq("id", draft.id);
    }).then(function (result) {
      if (result && result.error) throw result.error;
      closeSurplusItem();
      return loadSurplus();
    }).catch(surplusFailed);
  });

  // everyone else on the list's team hears of a new item
  function notifySurplusAdded(owner, itemName) {
    if (!supabaseClient || !supabaseClient.functions) return;
    try {
      Promise.resolve(supabaseClient.functions.invoke("send-chat-notification", {
        body: { kind: "surplus", ownerPhone: owner, senderPhone: myPhoneNumber, senderName: spMyName(), text: tr("surplusNotifyText").replace("{item}", itemName) }
      })).then(function () {}, function (err) { console.error("surplus notification failed:", err); });
    } catch (e) {}
  }
