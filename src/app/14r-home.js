  // ---------------------------------------------------------------------
  // 🏠 היום שלי: the diary's cover (red cloth, as on an old pocket diary)
  // over the tabs and the page - the top row with the date stays above it -
  // and what the app opens on; its tab comes before the projects. On it: the day and the date, the weather
  // where the phone is, and three lines - every task not yet done (all the
  // projects), the urgent ones, and today's meetings (the phone's
  // calendar). A line opens its list; a project's tab opens the project.
  // (localStorage itask-home-start = "0": the app opens on the project, as
  // before - the tests' default.)
  // ---------------------------------------------------------------------
  var homeView = document.getElementById("homeView");
  var HOME_START_KEY = "itask-home-start";
  var HOME_WEATHER_KEY = "itask-home-weather";
  var HOME_WEATHER_MAX_AGE = 30 * 60000;
  var HOME_TOWN_KEY = "itask-home-town"; // {name, lat, lon}: when the phone gives no location
  var homeWeather = null; // { at, temp, code, min, max, rainP }
  var homeWeatherLoading = false;
  var homeMeetings = null; // today's count, null: unknown / no calendar
  var homeMeetingsAt = 0;

  (function () {
    var start = null;
    try { start = localStorage.getItem(HOME_START_KEY); } catch (e) {}
    state.homeOpen = start !== "0";
    try { homeWeather = JSON.parse(localStorage.getItem(HOME_WEATHER_KEY) || "null"); } catch (e) {}
  })();

  function openHome() {
    state.homeOpen = true;
    state.viewMode = "tasks";
    state.menuOpen = false;
    render();
  }
  function homeAvailable() { return !viewingArchive && !isHeadOfficeMode; }
  // turning the page, like between the projects' tabs: home comes before the
  // first project
  // the cover swings on its spine (the right edge): closed over the page, opened off it
  var homeAnimating = false;
  function homeAnimate(cls, then) {
    homeAnimating = true;
    homeView.hidden = false;
    homeView.classList.remove("hc-opening", "hc-closing");
    void homeView.offsetWidth;
    homeView.classList.add(cls);
    setTimeout(function () {
      homeView.classList.remove(cls);
      homeAnimating = false;
      then();
    }, 460);
  }
  // the icons of the top and bottom rows: slide in from the right as the
  // cover opens, out to the right as it closes
  var homeIconsTimer = 0;
  function homeIcons(cls) {
    clearTimeout(homeIconsTimer);
    document.body.classList.remove("hc-icons-in", "hc-icons-out");
    void document.body.offsetWidth;
    document.body.classList.add(cls);
    homeIconsTimer = setTimeout(function () { document.body.classList.remove(cls); }, 1150);
  }
  function turnToHome() {
    if (state.homeOpen || !homeAvailable()) return;
    homeIcons("hc-icons-out");
    openHome();
    homeAnimate("hc-closing", function () {});
  }
  function turnFromHome(sheetId) {
    if (!sheetId || homeAnimating) return;
    state.homeOpen = false;
    data.activeSheetId = sheetId;
    saveData();
    render();
    homeIcons("hc-icons-in");
    homeAnimate("hc-opening", function () { renderHome(); });
  }
  // a tap on the cover (not on a line): opened on the first project
  homeView.addEventListener("click", function (e) {
    if (e.target.closest("button")) return;
    var first = visibleSheets()[0];
    if (first) turnFromHome(first.id);
  });
  function closeHome() {
    if (!state.homeOpen) return;
    state.homeOpen = false;
  }

  // the counts
  function homeSheets() {
    return allSheets().filter(function (s) { return !s.ended && s.id !== HEAD_OFFICE_SHEET_ID; });
  }
  function homeIsTask(t) {
    return t && t.type !== "note" && !t.headOfficeVirtual && (t.text || "").trim();
  }
  function homeOpenCount() {
    return homeSheets().reduce(function (n, s) {
      return n + (s.tasks || []).filter(function (t) { return homeIsTask(t) && t.status !== 2; }).length;
    }, 0);
  }

  // the home tab: the first in the row in front (by the page)
  function appendHomeTab(bar) {
    var tab = document.createElement("div");
    tab.className = "sheet-tab home-tab" + (state.homeOpen ? " active" : "");
    tab.id = "homeTab";
    tab.title = tr("homeTitle");
    var label = document.createElement("span");
    label.className = "sheet-tab-label";
    label.textContent = "🏠 " + tr("homeTitle");
    tab.appendChild(label);
    tab.addEventListener("click", turnToHome);
    bar.insertBefore(tab, bar.firstChild);
    if (state.homeOpen) {
      // in view: the bar scrolls to the open project's tab otherwise
      setTimeout(function () { bar.scrollLeft = 0; if (tab.scrollIntoView) tab.scrollIntoView({ inline: "nearest", block: "nearest" }); }, 0);
      document.querySelectorAll(".sheets-bar .sheet-tab.active:not(.home-tab)").forEach(function (t) { t.classList.remove("active"); });
    }
  }

  // ---- the page ------------------------------------------------------------------------------------------------
  function homeLocale() { return { he: "he-IL", en: "en-GB", ar: "ar", ru: "ru-RU" }[currentLang] || "he-IL"; }
  function renderHome() {
    var show = !!state.homeOpen && state.viewMode === "tasks" && !viewingArchive && !isHeadOfficeMode;
    if (homeAnimating) return;
    homeView.hidden = !show;
    document.body.classList.toggle("home-open", show);
    if (!show) return;
    // between the top row and the bottom row (both stay, empty, as its frame)
    var head = document.querySelector(".notebook-head");
    if (head) homeView.style.top = (head.offsetTop + head.offsetHeight) + "px";
    var foot = document.querySelector(".notebook > .footer-divider") || document.getElementById("notebookFooter");
    var book = homeView.parentElement;
    if (foot && book && foot.offsetParent) homeView.style.bottom = Math.max(0, book.clientHeight - foot.offsetTop) + 14 + "px"; // room for the pages' edges
    else homeView.style.bottom = "14px";
    if (typeof updateLiveCalendarIcons === "function") updateLiveCalendarIcons();
    var now = new Date();
    var loc = homeLocale();
    document.getElementById("homeYear").textContent = String(now.getFullYear());
    document.getElementById("homeDay").textContent = now.toLocaleDateString(loc, { weekday: "long" });
    document.getElementById("homeDate").textContent = now.toLocaleDateString(loc, { day: "numeric", month: "long", year: "numeric" });
    homeSetLine("homeOpenLine", homeOpenCount(), "homeOpenTasks");
    var nUrgent = urgentCount();
    homeSetLine("homeUrgentLine", nUrgent, "homeUrgentTasks");
    document.getElementById("homeUrgentDot").textContent = String(nUrgent);
    var meet = document.getElementById("homeMeetLine");
    meet.hidden = homeMeetings == null;
    if (homeMeetings != null) homeSetLine("homeMeetLine", homeMeetings, "homeMeetings");
    renderHomeWeather();
    homeRefreshWeather();
    homeRefreshMeetings();
  }
  function homeSetLine(id, n, key) {
    var el = document.getElementById(id);
    var text = el.querySelector(".home-line-text");
    text.innerHTML = "";
    var parts = tr(key).split("{n}");
    text.appendChild(document.createTextNode(parts[0] || ""));
    var b = document.createElement("b");
    b.className = "home-n";
    b.textContent = String(n);
    text.appendChild(b);
    text.appendChild(document.createTextNode(parts[1] || ""));
    el.classList.toggle("home-zero", !n);
  }

  // ---- the weather where the phone is (open-meteo; kept half an hour) ---------------------------------------------
  function renderHomeWeather() {
    var box = document.getElementById("homeWeather");
    var w = homeWeather;
    if (!w) {
      box.classList.add("home-wx-empty");
      document.getElementById("homeWxTemp").textContent = "";
      document.getElementById("homeWxSign").textContent = "";
      document.getElementById("homeWxWords").textContent = homeWeatherLoading ? tr("homeWxLoading") : tr("homeWxNone");
      document.getElementById("homeWxMore").textContent = "";
      return;
    }
    box.classList.remove("home-wx-empty");
    var words = diaryWeatherWords(w.code);
    document.getElementById("homeWxSign").textContent = words.sign ? words.sign + "\uFE0F" : "";
    document.getElementById("homeWxTemp").textContent = Math.round(w.temp) + "°";
    document.getElementById("homeWxWords").textContent = words.words || "";
    var more = [];
    if (w.min != null && w.max != null) more.push(Math.round(w.min) + "°–" + Math.round(w.max) + "°");
    if (w.rainP) more.push("☂ " + w.rainP + "%");
    if (w.town) more.push(w.town);
    document.getElementById("homeWxMore").textContent = more.join(" · ");
  }
  function homeRefreshWeather(force) {
    if (homeWeatherLoading) return;
    if (!force && homeWeather && Date.now() - homeWeather.at < HOME_WEATHER_MAX_AGE) return;
    homeWeatherLoading = true;
    if (!homeWeather) renderHomeWeather();
    diaryPhoneLocation().then(function (loc) {
      if (!loc) loc = homeTown();
      if (!loc) return null;
      var townName = loc.name || "";
      return fetch("https://api.open-meteo.com/v1/forecast?latitude=" + loc.lat + "&longitude=" + loc.lon +
        "&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=1")
        .then(function (r) { if (!r.ok) throw new Error("http " + r.status); return r.json(); })
        .then(function (res) {
          var c = res.current || {}, d = res.daily || {};
          if (c.temperature_2m == null) return null;
          return {
            at: Date.now(), temp: c.temperature_2m, code: c.weather_code,
            min: d.temperature_2m_min ? d.temperature_2m_min[0] : null,
            max: d.temperature_2m_max ? d.temperature_2m_max[0] : null,
            rainP: d.precipitation_probability_max ? d.precipitation_probability_max[0] || 0 : 0,
            town: townName
          };
        });
    }).then(function (w) {
      if (w) {
        homeWeather = w;
        try { localStorage.setItem(HOME_WEATHER_KEY, JSON.stringify(w)); } catch (e) {}
      }
    }, function () {}).then(function () {
      homeWeatherLoading = false;
      if (!homeView.hidden) renderHomeWeather();
    });
  }
  // the town typed in, for when the phone gives no location (the app before
  // version 37 had no location permission at all)
  function homeTown() {
    try { return JSON.parse(localStorage.getItem(HOME_TOWN_KEY) || "null"); } catch (e) { return null; }
  }
  function homeAskTown() {
    var name = window.prompt(tr("homeWxAskTown"), (homeTown() || {}).name || "");
    if (name == null || !name.trim()) return;
    fetch("https://geocoding-api.open-meteo.com/v1/search?count=1&language=he&name=" + encodeURIComponent(name.trim()))
      .then(function (r) { return r.json(); })
      .then(function (res) {
        var g = res && res.results && res.results[0];
        if (!g) { showToast(tr("homeWxTownNotFound"), 3000); return; }
        try { localStorage.setItem(HOME_TOWN_KEY, JSON.stringify({ name: g.name, lat: g.latitude, lon: g.longitude })); } catch (e) {}
        homeRefreshWeather(true);
      }, function () { showToast(tr("homeWxTownNotFound"), 3000); });
  }
  document.getElementById("homeWeather").addEventListener("click", function () {
    if (!homeWeather) { homeAskTown(); return; }
    if (typeof openWeatherTool === "function" && activeSheet()) openWeatherTool();
  });

  // ---- today's meetings: the phone's calendar (only with access already given - never asks here) --------------------
  function homeRefreshMeetings() {
    if (typeof calPlugin === "undefined" || !calPlugin) return;
    if (Date.now() - homeMeetingsAt < 60000) return;
    homeMeetingsAt = Date.now();
    calPlugin.checkPermissions().then(function (st) {
      if (!st || st.calendar !== "granted") return null;
      var d = new Date();
      var from = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      var to = from + 86400000;
      return calPlugin.listEvents({ from: from, to: to }).then(function (res) {
        var hidden = (typeof calState !== "undefined" && calState.hidden) || {};
        return ((res && res.events) || []).filter(function (ev) {
          if (hidden[String(ev.calendarId)]) return false;
          var s = Number(ev.begin != null ? ev.begin : ev.start), e = Number(ev.end != null ? ev.end : s);
          return s < to && e >= from;
        }).length;
      });
    }).then(function (n) {
      if (n == null) return;
      homeMeetings = n;
      if (homeView.hidden) return;
      homeSetLine("homeMeetLine", n, "homeMeetings");
      document.getElementById("homeMeetLine").hidden = false;
    }, function () {});
  }

  // ---- the lines open their lists ---------------------------------------------------------------------------------
  document.getElementById("homeOpenLine").addEventListener("click", function () { openUrgentView("open"); });
  document.getElementById("homeUrgentLine").addEventListener("click", function () { openUrgentView("urgent"); });
  document.getElementById("homeMeetLine").addEventListener("click", function () {
    if (typeof openCalendarToday === "function") openCalendarToday();
  });

  // back to the app: the counts and the meetings anew
  document.addEventListener("visibilitychange", function () {
    if (document.hidden || homeView.hidden) return;
    homeMeetingsAt = 0;
    renderHome();
  });
