  // The app's scale (tasks.html zooms the page with the phone's width,
  // from the 384-point phone it was designed on). On-screen coordinates -
  // getBoundingClientRect, a touch's clientX, innerHeight - are in the
  // screen's points; a style's px are the page's: zpx() turns the first
  // into the second wherever a position is set from one.
  function appZoom() { return window.__appZoom || 1; }
  function zpx(v) { return v / appZoom(); }
  // an element's box in the page's px
  function zRect(el) {
    var r = el.getBoundingClientRect(), z = appZoom();
    return { left: r.left / z, top: r.top / z, right: r.right / z, bottom: r.bottom / z, width: r.width / z, height: r.height / z };
  }
