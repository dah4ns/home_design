/**
 * Mounts the Design 2D viewer (js/design-2d-viewer.js) in furniture_layout.html as the default workspace,
 * with a header toggle back to the legacy drag-and-drop configurator. Safe DOM only.
 */
(function () {
  'use strict';
  var KEY = 'jetski_furniture_layout_mode';

  function init() {
    var header = document.querySelector('.top-header');
    var legacy = document.querySelector('.workspace');
    if (!header || !window.Design2DViewer) return;
    var mount = document.createElement('div');
    mount.id = 'design2d-mount';
    document.body.insertBefore(mount, header.nextSibling);

    var nav = header.querySelector('.nav-links') || header;
    var bNew = document.createElement('button');
    bNew.type = 'button';
    bNew.className = 'nav-btn';
    bNew.textContent = '📐 Plans & wall elevations';
    var bOld = document.createElement('button');
    bOld.type = 'button';
    bOld.className = 'nav-btn';
    bOld.textContent = '🧩 Legacy configurator';
    nav.insertBefore(bOld, nav.firstChild);
    nav.insertBefore(bNew, nav.firstChild);

    var started = false;
    function place() {
      var r = mount.firstChild;
      if (r) r.style.top = Math.ceil(header.getBoundingClientRect().bottom) + 'px';
    }
    function setMode(m) {
      var viewer = m !== 'legacy';
      try { window.localStorage.setItem(KEY, m); } catch (e) { /* ignore */ }
      if (viewer && !started) { window.Design2DViewer.init(mount); started = true; }
      mount.style.display = viewer ? '' : 'none';
      if (mount.firstChild) mount.firstChild.style.display = viewer ? '' : 'none';
      if (legacy) legacy.style.display = viewer ? 'none' : '';
      bNew.style.borderColor = viewer ? '#38bdf8' : '';
      bNew.style.color = viewer ? '#7dd3fc' : '';
      bOld.style.borderColor = viewer ? '' : '#38bdf8';
      bOld.style.color = viewer ? '' : '#7dd3fc';
      place();
      window.dispatchEvent(new Event('resize'));
    }
    bNew.addEventListener('click', function () { setMode('viewer'); });
    bOld.addEventListener('click', function () { setMode('legacy'); });
    window.addEventListener('resize', place);
    var mode = 'viewer';
    try { mode = window.localStorage.getItem(KEY) || 'viewer'; } catch (e2) { mode = 'viewer'; }
    if (new URLSearchParams(window.location.search).get('mode') === 'legacy') mode = 'legacy';
    setMode(mode);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
