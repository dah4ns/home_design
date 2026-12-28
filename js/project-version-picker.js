/**
 * Project version picker for index.html — lists PROJECT_VERSIONS, remembers the choice in localStorage
 * (same key js/project-version.js reads on every page) and shows what each version changes.
 * Safe DOM construction only.
 */
(function () {
  'use strict';
  var cfg = window.PROJECT_VERSIONS;
  if (!cfg) return;
  var KEY = cfg.storageKey || 'jetski_project_version';

  // ?pv=<id> on the dashboard selects (and remembers) a version too
  try {
    var qpv = new URLSearchParams(window.location.search).get('pv');
    if (qpv && cfg.versions.some(function (v) { return v.id === qpv; })) window.localStorage.setItem(KEY, qpv);
  } catch (e) { /* ignore */ }

  function current() {
    var id = null;
    try { id = window.localStorage.getItem(KEY); } catch (e) { id = null; }
    return cfg.versions.some(function (v) { return v.id === id; }) ? id : 'base';
  }

  function byId(id) { return cfg.versions.filter(function (v) { return v.id === id; })[0] || null; }
  // Changes inherited through `extends` (parent first); guards against cycles
  function inherited(v) {
    var out = [], seen = {}, p = v.extends ? byId(v.extends) : null, chain = [];
    while (p && !seen[p.id]) { seen[p.id] = 1; chain.unshift(p); p = p.extends ? byId(p.extends) : null; }
    chain.forEach(function (c) { out = out.concat(c.changes || []); });
    return out;
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  var css = [
    '.pv-wrap{max-width:1400px;margin:0 auto 28px auto;padding:0 24px;}',
    '.pv-card{border:1px solid rgba(168,85,247,0.35);border-radius:18px;padding:18px 20px;background:linear-gradient(135deg,rgba(168,85,247,0.10),rgba(255,255,255,0.02));}',
    '.pv-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px;}',
    '.pv-head h2{margin:0;font-size:1.15rem;color:#F3F4F6;}',
    '.pv-head span{color:#9CA3AF;font-size:0.85rem;}',
    '.pv-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px;}',
    '.pv-opt{display:block;align-self:start;text-align:left;cursor:pointer;border-radius:14px;padding:14px 16px;border:1px solid rgba(255,255,255,0.10);background:rgba(255,255,255,0.03);color:#F3F4F6;font-family:inherit;}',
    '.pv-opt:hover{border-color:rgba(168,85,247,0.55);}',
    '.pv-opt.active{border-color:#a855f7;background:rgba(168,85,247,0.18);box-shadow:0 0 0 1px rgba(168,85,247,0.45) inset;}',
    '.pv-opt b{display:flex;justify-content:space-between;font-size:1rem;margin-bottom:4px;}',
    '.pv-opt b i{font-style:normal;font-size:0.75rem;color:#e9d5ff;background:rgba(168,85,247,0.35);padding:2px 8px;border-radius:999px;}',
    '.pv-opt p{margin:0 0 6px 0;color:#c7c9cf;font-size:0.85rem;line-height:1.4;}',
    '.pv-opt ul{margin:6px 0 0 0;padding-left:18px;color:#9CA3AF;font-size:0.8rem;line-height:1.45;}',
    '.pv-fork{display:inline-block;margin:0 0 6px 0;padding:2px 8px;border-radius:999px;font-size:0.75rem;color:#e9d5ff;background:rgba(168,85,247,0.20);border:1px solid rgba(168,85,247,0.35);}',
    '.pv-inh{margin-top:8px;color:#9CA3AF;font-size:0.8rem;}',
    '.pv-inh summary{cursor:pointer;color:#c4b5fd;}',
    '.pv-common{margin:0 0 12px 0;padding:10px 14px;border-radius:12px;border:1px dashed rgba(168,85,247,0.45);background:rgba(168,85,247,0.08);color:#e9d5ff;font-size:0.85rem;}',
    '.pv-common ul{margin:6px 0 0 0;padding-left:18px;color:#c7c9cf;font-size:0.8rem;line-height:1.45;}'
  ].join('\n');
  var st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  function render(host) {
    host.replaceChildren();
    var card = el('div', 'pv-card');
    var head = el('div', 'pv-head');
    head.appendChild(el('h2', null, '🔀 Project version'));
    head.appendChild(el('span', null, 'Applies to floor plans, facades, 3D objects, MEP and the 3D walkthrough. The base model is never modified.'));
    card.appendChild(head);
    var common = (cfg.common && cfg.common.changes) || [];
    if (common.length) {
      var cbox = el('div', 'pv-common');
      cbox.appendChild(el('b', null, 'Applied to all versions (incl. base)'));
      var cul = el('ul');
      common.forEach(function (c) { cul.appendChild(el('li', null, c)); });
      cbox.appendChild(cul);
      card.appendChild(cbox);
    }
    var list = el('div', 'pv-list');
    var cur = current();
    cfg.versions.forEach(function (v) {
      var b = el('div', 'pv-opt' + (v.id === cur ? ' active' : ''));
      b.setAttribute('role', 'button');
      b.tabIndex = 0;
      b.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); b.click(); } });
      var title = el('b', null, v.name);
      if (v.id === cur) title.appendChild(el('i', null, 'active'));
      b.appendChild(title);
      var parent = v.extends ? byId(v.extends) : null;
      if (parent) b.appendChild(el('div', 'pv-fork', '⑂ Forked from “' + parent.name + '” — inherits all of its changes'));
      b.appendChild(el('p', null, v.tagline || ''));
      if (v.changes && v.changes.length) {
        var ul = el('ul');
        v.changes.forEach(function (c) { ul.appendChild(el('li', null, c)); });
        b.appendChild(ul);
      }
      var inh = inherited(v);
      if (inh.length) {
        var det = el('details', 'pv-inh');
        det.addEventListener('click', function (e) { e.stopPropagation(); });
        det.appendChild(el('summary', null, 'Inherited changes (' + inh.length + ')'));
        var ul2 = el('ul');
        inh.forEach(function (c) { ul2.appendChild(el('li', null, c)); });
        det.appendChild(ul2);
        b.appendChild(det);
      }
      b.addEventListener('click', function () {
        try { window.localStorage.setItem(KEY, v.id); } catch (e) { /* storage blocked */ }
        render(host);
      });
      list.appendChild(b);
    });
    card.appendChild(list);
    host.appendChild(card);
  }

  function init() {
    var host = el('div', 'pv-wrap');
    host.id = 'projectVersionPicker';
    var grid = document.querySelector('.dashboard-grid');
    if (grid && grid.parentNode) grid.parentNode.insertBefore(host, grid);
    else document.body.appendChild(host);
    render(host);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
