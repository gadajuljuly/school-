// ITASK
// © 2026 Ahmad Juljoly. All rights reserved.
var CACHE_NAME = "tasks-app-v796";
var CORE_ASSETS = [
  "./tasks-app.js?v=093b0a4a36",
  "./tasks.css?v=1910f2ab70",
  "./tasks.html",
  "./tasks-manifest.json",
  "./tasks-icon-192.png",
  "./tasks-icon-512.png",
  "./tasks-badge-96.png",
  "./vendor/supabase-js-2.118.0.js",
  "./vendor/firebase-app-compat-10.7.1.js",
  "./vendor/firebase-auth-compat-10.7.1.js",
  "./tasks-library-icon.webp",
  "./tasks-archive-icon.webp",
  "./tasks-chat-icon.webp",
  "./tasks-menu-copy-icon.webp",
  "./tasks-menu-move-icon.webp",
  "./tasks-menu-share-icon.webp",
  "./tasks-assign-icon.webp",
  "./tasks-pdf-edit-icon.svg",
  "./tasks-data-entry-icon.webp",
  "./tasks-report-icon.webp",
  "./tasks-menu-icon.webp",
  "./tasks-plus-icon.webp",
  "./tasks-scan-icon.webp",
  "./tasks-work-plan-icon.webp",
  "./tasks-sketch-icon.webp",
  "./tasks-print-icon.webp",
  "./tasks-toolbox.webp",
  "./tasks-folder-add-icon.webp",
  "./tasks-photos-icon.webp",
  "./tasks-budget-icon.webp",
  "./tasks-calendar-icon.webp",
  "./tasks-calendar-app-icon.webp",
  "./tasks-calendar-app-icon-blank.webp",
  "./tasks-office-reports-icon.webp",
  "./tasks-attendance-icon.webp",
  "./tasks-tools-icon.webp",
  "./tasks-contractors-icon.webp",
  "./tasks-works-icon.webp",
  "./tasks-procurement-icon.webp",
  "./tasks-head-office-icon.webp",
  "./tasks-reminder-icon.webp",
  "./vendor/html2canvas.min.js",
  "./vendor/jspdf.umd.min.js",
  "./vendor/leaflet-1.9.4.js",
  "./vendor/leaflet-1.9.4.css",
  "./tasks-weather-icon.webp",
  "./tasks-map-measure-icon.webp",
  "./tasks-measure-icon.webp",
  "./tasks-rebar-icon.webp",
  "./tasks-surplus-icon.webp",
  "./tasks-dayplan-icon.webp",
  "./tasks-delay-icon.svg",
  "./tasks-rfi-icon.svg",
  "./tasks-calc-icon.webp",
  "./tasks-surveyor-icon.webp"
];

self.addEventListener("install", function (event) {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(CORE_ASSETS);
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (key) { return key !== CACHE_NAME; })
          .map(function (key) { return caches.delete(key); })
      );
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  if (event.request.method !== "GET") return;
  var isSameOrigin = event.request.url.indexOf(self.location.origin) === 0;

  // The HTML page itself: the network first, so a new deploy shows up
  // at once - but never waiting on a connection that stalls (one weak bar
  // on a building site): after 3 seconds the copy on the phone opens, and
  // the network's answer, when it comes, is kept for next time. Offline:
  // the copy on the phone right away.
  if (event.request.mode === "navigate" || event.request.destination === "document") {
    var fromCache = function () {
      return caches.match(event.request).then(function (cached) {
        return cached || caches.match("./tasks.html");
      });
    };
    var network = fetch(event.request, { cache: "no-store" }).then(function (response) {
      if (response && response.ok && isSameOrigin) {
        var copy = response.clone();
        caches.open(CACHE_NAME).then(function (cache) { cache.put(event.request, copy); });
      }
      return response;
    });
    event.respondWith(new Promise(function (resolve) {
      var done = false;
      var finish = function (r) { if (!done && r) { done = true; resolve(r); } };
      var timer = setTimeout(function () { fromCache().then(finish); }, 3000);
      network.then(function (r) { clearTimeout(timer); finish(r); }, function () {
        clearTimeout(timer);
        fromCache().then(function (cached) { finish(cached || Response.error()); });
      });
    }));
    event.waitUntil(network.catch(function () {}));
    return;
  }

  // Static assets (manifest, icons, fonts): serve from cache instantly,
  // refresh the cache in the background for next time.
  event.respondWith(
    caches.match(event.request).then(function (cached) {
      var network = fetch(event.request).then(function (response) {
        if (response && response.ok && isSameOrigin) {
          var copy = response.clone();
          caches.open(CACHE_NAME).then(function (cache) { cache.put(event.request, copy); });
        }
        return response;
      }).catch(function () {
        return cached;
      });
      return cached || network;
    })
  );
});

self.addEventListener("push", function (event) {
  var payload = { title: "ITASK", body: "יש לך משימה שלא הושלמה" };
  if (event.data) {
    try { payload = event.data.json(); } catch (e) {}
  }
  // A per-task reminder (send-reminders' findDueTaskReminders path, see
  // its "alarm":"1" data flag) is meant to nag like a real alarm clock,
  // not pass by quietly like the general "תזכורות משימות" nudge - stays
  // on screen until dismissed instead of auto-clearing, and buzzes.
  // Note: this only governs the web/PWA notification. The native Android
  // app's own backgrounded system-tray notification for an FCM message
  // with a "notification" payload is drawn by Android itself from the
  // app's default notification channel, never through this handler - a
  // true heads-up/vibrate alarm there needs a dedicated high-importance
  // channel declared in the native project's own code, which lives
  // outside this repo (android-app/android is generated locally, not
  // checked in).
  var isAlarm = !!(payload.data && payload.data.alarm);
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "./tasks-icon-192.png",
      // Android masks this into a plain white silhouette for the status
      // bar/collapsed view using only its alpha channel - the full-color
      // square icon has no transparency at all, so it was rendering as an
      // unrecognizable blank blob there. This is a dedicated, already-
      // transparent monochrome cutout of the "X" glyph instead.
      badge: "./tasks-badge-96.png",
      tag: (payload.data && payload.data.tag) || "task-reminder",
      renotify: true,
      requireInteraction: isAlarm,
      vibrate: isAlarm ? [300, 150, 300, 150, 300, 150, 300] : undefined,
      data: payload.data || null
    })
  );
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var taskData = event.notification.data || {};
  var url = "./tasks.html";
  if (taskData.sheetId || taskData.date || taskData.taskId || taskData.chat || taskData.projectInvite) {
    var params = new URLSearchParams();
    if (taskData.sheetId) params.set("sheet", taskData.sheetId);
    if (taskData.date) params.set("date", taskData.date);
    if (taskData.taskId) params.set("task", taskData.taskId);
    if (taskData.chat) params.set("chat", "1");
    if (taskData.projectInvite) params.set("invite", "1");
    url = "./tasks.html?" + params.toString();
  }
  var targetUrl = new URL(url, self.location.href).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (clientList) {
      for (var i = 0; i < clientList.length; i++) {
        var client = clientList[i];
        if ("focus" in client) {
          client.postMessage({
            type: "navigate-task",
            sheetId: taskData.sheetId,
            date: taskData.date,
            taskId: taskData.taskId,
            chat: taskData.chat,
            projectInvite: taskData.projectInvite
          });
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    }).catch(function () {
      return self.clients.openWindow(targetUrl);
    })
  );
});
