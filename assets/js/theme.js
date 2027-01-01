/* =========================================================
   Nest台账 · theme.js
   主题（外观）模块：跟随系统 / 浅色 / 深色
   - 偏好保存在服务器 app_state.theme（system | light | dark），跨设备一致
   - localStorage['nest-theme'] 仅作首屏防闪缓存，不存任何业务数据
   - 顶栏 #themeBtn 在浅 / 深之间切换；账户页 #themeSeg 三档直选
   - 通过 NestLedgerModules 挂接，暴露 window.NestLedger.theme
   ========================================================= */
(function () {
  'use strict';

  var CACHE_KEY = 'nest-theme';
  var PREFS = ['system', 'light', 'dark'];
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var api = null;
  var pref = 'system';
  var bound = false;
  var vtBusy = false;

  function norm(p) {
    return PREFS.indexOf(p) !== -1 ? p : 'system';
  }
  function readCache() {
    try {
      var v = window.localStorage.getItem(CACHE_KEY);
      return PREFS.indexOf(v) !== -1 ? v : 'system';
    } catch (e) { return 'system'; }
  }
  function writeCache(p) {
    try {
      if (p === 'system') window.localStorage.removeItem(CACHE_KEY);
      else window.localStorage.setItem(CACHE_KEY, p);
    } catch (e) { /* 隐私模式等场景忽略缓存失败 */ }
  }
  function resolved(p) {
    var q = norm(p == null ? pref : p);
    if (q === 'light' || q === 'dark') return q;
    return media && media.matches ? 'dark' : 'light';
  }
  function paint() {
    var theme = resolved();
    var root = document.documentElement;
    if (root.getAttribute('data-theme') !== theme) root.setAttribute('data-theme', theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0E141C' : '#F4F6F9');
    var btn = document.getElementById('themeBtn');
    if (btn) {
      var label = theme === 'dark' ? '切换到浅色模式' : '切换到深色模式';
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
      btn.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
    }
    var seg = document.getElementById('themeSeg');
    if (seg) {
      Array.prototype.forEach.call(seg.querySelectorAll('[data-theme-pref]'), function (b) {
        var on = b.getAttribute('data-theme-pref') === pref;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    if (typeof CustomEvent === 'function') {
      document.dispatchEvent(new CustomEvent('nestthemechange', { detail: { pref: pref, resolved: theme } }));
    }
  }
  function apply(p, cache) {
    pref = norm(p);
    paint();
    if (cache) writeCache(pref);
  }
  function loggedIn() {
    return typeof currentUser !== 'undefined' && !!currentUser && !!api;
  }
  function setPref(next) {
    var p = norm(next);
    if (p === pref) { paint(); return Promise.resolve(p); }
    var prev = pref;
    apply(p, false);
    if (!loggedIn()) {
      writeCache(p);
      return Promise.resolve(p);
    }
    return api.apiRequest('records.php', { body: { action: 'theme', theme: p } })
      .then(function () {
        writeCache(p);
        return p;
      })
      .catch(function (err) {
        pref = prev;
        paint();
        if (api && typeof api.showToast === 'function') {
          api.showToast('主题偏好保存失败：' + (err && err.message ? err.message : '请稍后重试'), 'error');
        }
        return prev;
      });
  }
  /* 圆形扩散换肤（全局）：View Transitions；切深色新页从触发点圆形长大，切浅色旧页圆形收回触发点。
     只改 documentElement 的 data-theme；不支持 / 减少动态 / 连续点击 / 出错时直接切换。 */
  function toggle(origin) {
    var next = resolved() === 'dark' ? 'light' : 'dark';
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!document.startViewTransition || reduce || vtBusy) return setPref(next);
    var root = document.documentElement;
    var target = origin && typeof origin.getBoundingClientRect === 'function' ? origin : null;
    if (!target) {
      var candidates = ['themeBtn', 'lpTheme'];
      for (var i = 0; i < candidates.length; i++) {
        var el = document.getElementById(candidates[i]);
        if (el) {
          var r = el.getBoundingClientRect();
          if (r.width > 0 || r.height > 0) { target = el; break; }
        }
      }
    }
    var rect = target ? target.getBoundingClientRect() : { left: window.innerWidth / 2, top: window.innerHeight / 2, width: 0, height: 0 };
    var x = rect.left + rect.width / 2;
    var y = rect.top + rect.height / 2;
    var radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    var goingDark = next === 'dark';
    var oldDir = root.getAttribute('data-tcr-direction');
    var changed = false;
    var done = false;
    var anim = null;
    vtBusy = true;
    root.setAttribute('data-tcr-direction', goingDark ? 'dark' : 'light');
    function cleanup() {
      if (done) return;
      done = true;
      vtBusy = false;
      if (oldDir === null) root.removeAttribute('data-tcr-direction');
      else root.setAttribute('data-tcr-direction', oldDir);
      if (anim) { try { anim.cancel(); } catch (e) { /* 忽略 */ } anim = null; }
    }
    try {
      var transition = document.startViewTransition(function () {
        setPref(next);
        changed = true;
        return undefined;
      });
      transition.ready.then(function () {
        if (done) return;
        var small = 'circle(0px at ' + x + 'px ' + y + 'px)';
        var large = 'circle(' + radius + 'px at ' + x + 'px ' + y + 'px)';
        /* fill: 'both'：动画结束到转场销毁之间保持最终裁剪，避免旧截图瞬间整屏露出造成闪烁 */
        anim = root.animate({ clipPath: goingDark ? [small, large] : [large, small] }, {
          duration: 600,
          easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
          fill: 'both',
          pseudoElement: goingDark ? '::view-transition-new(root)' : '::view-transition-old(root)'
        });
        return anim.finished.catch(function () { /* 动画被跳过时忽略 */ });
      }).catch(function () { /* 浏览器跳过截图时更新仍会完成 */ })
        .then(function () {
          return transition.finished.catch(function () {
            if (!changed) { try { setPref(next); } catch (e) { /* 忽略 */ } }
          });
        })
        .then(cleanup);
    } catch (e) {
      if (!changed) { try { setPref(next); } catch (e2) { /* 忽略 */ } }
      cleanup();
    }
    return Promise.resolve(next);
  }
  function syncFromServer(t) {
    var p = norm(t);
    pref = p;
    writeCache(p);
    paint();
  }
  function bind() {
    if (bound) return;
    bound = true;
    var btn = document.getElementById('themeBtn');
    if (btn) btn.addEventListener('click', function () { toggle(btn); });
    var seg = document.getElementById('themeSeg');
    if (seg) {
      seg.addEventListener('click', function (event) {
        var b = event.target.closest('[data-theme-pref]');
        if (!b) return;
        setPref(b.getAttribute('data-theme-pref'));
      });
    }
    if (media) {
      var onChange = function () { if (pref === 'system') paint(); };
      if (media.addEventListener) media.addEventListener('change', onChange);
      else if (media.addListener) media.addListener(onChange);
    }
  }

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function (NL) {
    api = NL;
    pref = readCache();
    bind();
    paint();
    NL.theme = {
      CACHE_KEY: CACHE_KEY,
      pref: function () { return pref; },
      resolved: function () { return resolved(); },
      setPref: setPref,
      toggle: toggle,
      apply: apply,
      syncFromServer: syncFromServer,
      refresh: paint
    };
  });
})();
