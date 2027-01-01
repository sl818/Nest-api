/* =========================================================
   Nest-API · landing-spotlight.js
   落点页收尾 CTA 卡片：聚光灯卡片（Spotlight card）
   卡片的背景上叠一层径向渐变的光，光的中心跟着鼠标走；
   鼠标进来时光淡入，离开时淡出。
   参数：光斑直径 260px / 亮度 24% / 淡入淡出 300ms / cubic-bezier(0.4, 0, 0.2, 1)。
   降级：减少动态时跟随鼠标但不做淡入淡出；脚本出错或未执行时内容照常可见
   （光层由脚本创建，CSS 不隐藏任何原有内容）。
   ========================================================= */
(function () {
  'use strict';

  var SIZE = 260;          /* 光斑直径 px */
  var INTENSITY = 24;      /* 光的亮度 % */
  var DURATION = 300;      /* 淡入淡出时长 ms */
  var EASING = 'cubic-bezier(0.4, 0, 0.2, 1)';
  var reduceMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

  function prefersReduced() {
    return !!(reduceMq && reduceMq.matches);
  }

  function initCard(card) {
    if (!card || card.classList.contains('spotlight')) return;
    var glow = document.createElement('span');
    glow.className = 'spotlight-glow';
    glow.setAttribute('aria-hidden', 'true');
    /* 光按卡片来摆：没有定位时补 relative（不改变位置） */
    if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
    card.classList.add('spotlight');
    card.style.setProperty('--spot-size', SIZE + 'px');
    card.style.setProperty('--spot-intensity', String(INTENSITY / 100));
    card.appendChild(glow);

    var anim = null;
    var level = INTENSITY / 100;

    function move(x, y) {
      card.style.setProperty('--spot-x', x + 'px');
      card.style.setProperty('--spot-y', y + 'px');
    }
    /* 淡入、淡出：还没播完又反过来时，从当前亮度倒回去，不跳 */
    function turn(frames) {
      if (typeof glow.animate !== 'function') return Promise.resolve();
      var fin;
      try {
        if (anim && anim.playState === 'running') {
          anim.reverse();
          fin = anim.finished;
        } else {
          anim = glow.animate(frames, { duration: DURATION, easing: EASING });
          fin = anim.finished;
        }
      } catch (err) {
        return Promise.resolve();
      }
      return fin.then(function () {}, function () {});
    }
    function show(x, y) {
      move(x, y);
      if (card.classList.contains('is-lit')) return;
      card.classList.add('is-lit');
      if (prefersReduced()) return;
      turn([{ opacity: 0 }, { opacity: level }]);
    }
    function hide() {
      if (!card.classList.contains('is-lit')) return;
      card.classList.remove('is-lit');
      if (prefersReduced()) return;
      turn([{ opacity: level }, { opacity: 0 }]);
    }
    /* 鼠标位置换成卡片里的像素：卡片被缩放过也对（横竖分开算），再减掉边框 */
    function local(e) {
      var r = card.getBoundingClientRect();
      var kx = r.width ? card.offsetWidth / r.width : 1;
      var ky = r.height ? card.offsetHeight / r.height : 1;
      return [(e.clientX - r.left) * kx - card.clientLeft, (e.clientY - r.top) * ky - card.clientTop];
    }

    card.addEventListener('pointerenter', function (e) {
      if (e.pointerType === 'touch') return;
      var p = local(e);
      show(p[0], p[1]);
    });
    card.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'touch' && !card.classList.contains('is-lit')) return;
      var p = local(e);
      move(p[0], p[1]);
    });
    card.addEventListener('pointerleave', function (e) {
      if (e.pointerType === 'touch') return;
      hide();
    });
    card.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'touch') return;
      var p = local(e);
      show(p[0], p[1]);
    });
    card.addEventListener('pointerup', function (e) {
      if (e.pointerType === 'touch') hide();
    });
    card.addEventListener('pointercancel', function (e) {
      if (e.pointerType === 'touch') hide();
    });
  }

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function () {
    try {
      var gate = document.getElementById('loginGate');
      if (!gate) return;
      Array.prototype.slice.call(gate.querySelectorAll('.landing-shell [data-spotlight]')).forEach(initCard);
    } catch (err) {
      if (window.console && console.warn) console.warn('landing-spotlight init failed', err);
    }
  });
})();
