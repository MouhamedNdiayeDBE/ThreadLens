/* Detect a narrow physical screen even when Android WebView reports a
   desktop-sized layout viewport (a common legacy WebView/desktop-site failure). */
(function () {
  'use strict';

  var root = document.documentElement;
  var previousWidth = 0;

  function updateDeviceLayout() {
    try {
      var viewportWidth = Number(window.innerWidth || root.clientWidth || 0);
      var screenWidth = Number(window.screen && window.screen.width || 0);
      var width = screenWidth > 0 && viewportWidth > 0
        ? Math.min(screenWidth, viewportWidth)
        : (screenWidth || viewportWidth);

      if (!width || !isFinite(width)) return;

      root.style.setProperty('--threadlens-layout-width', Math.round(width) + 'px');

      if (width <= 920) {
        root.setAttribute('data-device-layout', 'compact');
      } else {
        root.removeAttribute('data-device-layout');
      }

      if (previousWidth && previousWidth !== Math.round(width)) {
        window.scrollTo(0, 0);
      }
      previousWidth = Math.round(width);
    } catch (_) {
      // Responsive CSS media queries remain the fallback if screen metrics
      // are unavailable or restricted by an embedded browser.
    }
  }

  updateDeviceLayout();
  window.addEventListener('resize', updateDeviceLayout, { passive: true });
  window.addEventListener('orientationchange', updateDeviceLayout, { passive: true });
})();
