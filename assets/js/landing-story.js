/* =========================================================
   Nest-API · landing-story.js
   官网第四屏（新）：粘性分屏叙事 —— 六种计费形态，一本账记清
   - 全局滚动驱动（不再用页面里的内嵌滚动框）：整页往下滑，左列 sticky 显示
     当前卡片（直接同步 demo / relay 两屏里真实可交互的 .record-card DOM，
     点卡片看详情、更新用量 / 额度 / 余额、记一笔充值都照常生效），
     右列六段各占一屏；按滚动位置选最近一段，400ms / cubic-bezier(.4,0,.2,1)
     淡入当前卡片，其余淡出并 aria-hidden + inert 退出读屏。
   - 桌面：左列 sticky 卡片，右列 6 段；移动端（≤860）：卡片 sticky 在顶部、
     说明在下方随页面滚动经过卡片下方窗口，同样按全局滚动切换。
   - 参考 donglang.linter.top/effects/scrollytelling.md：基础样式全部静态可见；
     启用后由脚本增强；减少动态 / 极矮屏静态排列；滚轮、触摸、方向键均可读完。
   ========================================================= */
(function () {
  'use strict';

  var DURATION = 400;
  var EASING = 'cubic-bezier(0.4, 0, 0.2, 1)';

  var PICS = [
    { group: 'demo', index: 0, alt: 'Claude Pro 卡片原型：官方订阅 · 窗口型' },
    { group: 'demo', index: 1, alt: 'Cursor Pro 卡片原型：官方订阅 · 订阅额度型' },
    { group: 'demo', index: 2, alt: 'DeepSeek 卡片原型：官方订阅 · 余额制' },
    { group: 'relay', index: 0, alt: '松塔API 卡片原型：中转站 · 按量充值 · Token 额度型' },
    { group: 'relay', index: 1, alt: '雾岛中转 卡片原型：中转站 · 周期订阅 · 周期额度型' },
    { group: 'relay', index: 2, alt: '小满API 卡片原型：中转站 · 免费试用 · 按站内积分' }
  ];

  var STEPS = [
    {
      name: 'Claude Pro', kicker: '01 / 06 · 官方订阅 · 窗口型',
      title: 'Claude Pro：只记两个百分比',
      text: '官方页面只给已用比例，没有绝对总量。台账里只手动记 5 小时窗和每周窗两个数字，双条用量进度一眼看清；不登录官方账号，也不做自动抓取。',
      points: ['5 小时窗已用 38% · 每周窗已用 62%', '月均成本 ¥150.00 · 5 天后续费', '手动记录 · 今天 14:20 更新']
    },
    {
      name: 'Cursor Pro', kicker: '02 / 06 · 官方订阅 · 订阅额度型',
      title: 'Cursor Pro：记单位、已用、总量与重置周期',
      text: '订阅额度型记清计量单位、已用、总量与重置周期；金额、次数、积分、Token 或自定义单位都行，需要时还能单独记加油包余额。',
      points: ['金额 ¥140.00 · 已用 ¥54.00 → 剩余 ¥86.00', '随订阅周期重置 · 月均成本 ¥140.00', '手动记录 · 今天 09:10 更新']
    },
    {
      name: 'DeepSeek', kicker: '03 / 06 · 官方订阅 · 余额制',
      title: 'DeepSeek：只记当前余额，已用按累计入账推',
      text: '充值余额不过期，只填当前余额；已用比例按累计入账推导，记一笔充值时还能同步把余额加上——充 100 用掉 13.6，就是已用 14%。',
      points: ['当前余额 ¥86.40', '累计入账 ¥100.00 · 已用 ¥13.60（14%）', '余额不过期 · 无续费日']
    },
    {
      name: '松塔API', kicker: '04 / 06 · 中转站 · 按量充值',
      title: '松塔API：按量充值记 Token 额度与到期日',
      text: '按量充值先充后用，以 Token 额度记录剩余与总额度，不计入月均；到期日、货源与卡号备注一起收进卡片，用多少扣多少。',
      points: ['剩余 1.32 亿 Token / 总额度 2 亿 · 已用 34%', '到期日 2027-01-20 · 官转直连', 'Token 包 #ST-2088 · 2 小时前更新']
    },
    {
      name: '雾岛中转', kicker: '05 / 06 · 中转站 · 周期订阅',
      title: '雾岛中转：周期订阅记周期额度，按重置节奏更新',
      text: '周期订阅按周期额度记账：记下周期剩余与基准，已用比例随每次手动更新重算；到期前标出续费倒计时，月均成本按周期自动折算。',
      points: ['周期剩余 ¥18.60 / 基准 ¥30.00 · 已用 38%', '每周窗重置 · 5 天后续费', '月均成本 ¥49.00 · 号池']
    },
    {
      name: '小满API', kicker: '06 / 06 · 中转站 · 免费试用',
      title: '小满API：免费试用按积分盯住每日赠送',
      text: '免费试用不按月收费，只选一种计量方式——Token、站内积分或站内余额；每天送多少、有效期到哪天都记上，体验什么时候结束心里有数。',
      points: ['积分余额 6,400 / 基准 8,000 · 已用 20%', '每日 8000 积分 / 天', '有效期 8 天后 · 体验积分卡 #XM-0316']
    }
  ];

  function buildHtml() {
    var pics = PICS.map(function (p) {
      return '      <figure class="st-picture" data-group="' + p.group + '" data-index="' + p.index + '">' +
        '<div class="st-card-slot"></div>' +
        '<figcaption class="st-sr">' + p.alt + '</figcaption>' +
        '</figure>';
    }).join('');
    var steps = STEPS.map(function (s, i) {
      return '      <section class="st-step" data-step="' + i + '" aria-labelledby="stStepH' + (i + 1) + '">' +
        '<span class="st-kicker">' + s.kicker + '</span>' +
        '<h3 id="stStepH' + (i + 1) + '">' + s.title + '</h3>' +
        '<p>' + s.text + '</p>' +
        '<ul class="st-points">' + s.points.map(function (pt) { return '<li>' + pt + '</li>'; }).join('') + '</ul>' +
        '</section>';
    }).join('');
    return '<section class="section lp-story" id="lpStory" aria-labelledby="lpStoryTitle">' +
      '  <div class="wrap">' +
      '    <header class="st-head">' +
      '      <h2 id="lpStoryTitle">六种计费形态，一本账记清</h2>' +
      '      <p class="st-lead">官方订阅和中转站看似两套东西，落到台账里其实是同一种卡片：按自己的计费形态记用量、额度或余额。往下滑（或按方向键），左边切到对应卡片——卡片就是可交互原型，能点开详情、直接改数。</p>' +
      '    </header>' +
      '    <div class="st" id="lpStoryScroller" tabindex="0" aria-label="官方订阅与中转站六种计费形态：向下滚动页面或按方向键浏览">' +
      '      <div class="st-layout">' +
      '        <div class="st-visual">' +
      '          <div class="st-hint"><i aria-hidden="true"></i>可交互原型 · 点卡片看详情、改用量</div>' +
      pics +
      '          <div class="st-dots" id="lpStoryDots" role="group" aria-label="跳到对应卡片"></div>' +
      '        </div>' +
      '        <div class="st-steps">' +
      steps +
      '        </div>' +
      '      </div>' +
      '    </div>' +
      '    <p class="st-foot"><span>演示数据均为虚构，改动仅保存在当前页面；滚动页面或按方向键（← → ↑ ↓ / PageUp / PageDown / Home / End）可逐段读完，开启「减少动态效果」时六张卡片与说明静态排列。</span><button type="button" class="st-reset" id="lpStoryReset">重置示例数据</button></p>' +
      '  </div>' +
      '</section>';
  }

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function () {
    try {
      var gate = document.getElementById('loginGate');
      if (!gate) return;
      var shell = gate.querySelector('.landing-shell');
      if (!shell || shell.querySelector('#lpStory')) return;
      var perks = shell.querySelector('#lpPerks');
      if (!perks) return;

      /* 新叙事屏接在新增订阅四步之后、小优化堆叠页之前 */
      perks.insertAdjacentHTML('beforebegin', buildHtml());
      initStory(gate, shell);
    } catch (err) {
      if (window.console && console.warn) console.warn('landing-story init failed', err);
    }
  });

  function initStory(gate, shell) {
    var root = document.getElementById('lpStoryScroller');
    if (!root) return;
    var visual = root.querySelector('.st-visual');
    var pictures = Array.prototype.slice.call(root.querySelectorAll('.st-picture'));
    var steps = Array.prototype.slice.call(root.querySelectorAll('.st-step'));
    if (!pictures.length || pictures.length !== steps.length || !visual) return;

    /* ---------- 1. 把两张原型网格里的真实卡片同步进左侧卡片槽（随更新 / 充值 / 重置同步） ---------- */
    function syncCards() {
      [['demo', '#lpDemoGrid'], ['relay', '#lpRelayGrid']].forEach(function (pair) {
        var grid = shell.querySelector(pair[1]);
        if (!grid) return;
        var cards = grid.querySelectorAll('.record-card');
        var pics = root.querySelectorAll('.st-picture[data-group="' + pair[0] + '"]');
        Array.prototype.slice.call(pics).forEach(function (pic, idx) {
          var slot = pic.querySelector('.st-card-slot');
          var card = cards[idx];
          if (slot && card) slot.innerHTML = card.outerHTML;
        });
      });
    }
    syncCards();
    document.addEventListener('lp-demo-rendered', function () { syncCards(); schedule(); });
    document.addEventListener('lp-relay-rendered', function () { syncCards(); schedule(); });
    document.addEventListener('lp-shell-restored', function () { syncCards(); schedule(); });
    var storyReset = root.querySelector('#lpStoryReset') || shell.querySelector('#lpStoryReset');
    if (storyReset) {
      storyReset.addEventListener('click', function () {
        var dReset = shell.querySelector('#lpDemoReset');
        var rReset = shell.querySelector('#lpRelayReset');
        if (dReset) dReset.click();
        if (rReset) rReset.click();
        syncCards();
        schedule();
      });
    }

    /* ---------- 2. 进度圆点（可点击跳到对应段） ---------- */
    var dotsEl = root.querySelector('#lpStoryDots');
    if (dotsEl) {
      dotsEl.innerHTML = steps.map(function (s, i) {
        return '<button type="button" data-dot="' + i + '" aria-label="跳到第 ' + (i + 1) + ' 段：' + STEPS[i].name + '"></button>';
      }).join('');
    }
    var dotBtns = dotsEl ? Array.prototype.slice.call(dotsEl.querySelectorAll('button[data-dot]')) : [];

    /* ---------- 3. 粘性分屏叙事（全局滚动驱动，400ms / cubic-bezier(.4,0,.2,1)） ---------- */
    var orig = pictures.map(function (el) {
      return { style: el.getAttribute('style'), aria: el.getAttribute('aria-hidden'), inert: el.hasAttribute('inert') };
    });
    var mqReduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var mqMobile = window.matchMedia ? window.matchMedia('(max-width: 860px)') : null;
    var mqTiny = window.matchMedia ? window.matchMedia('(max-width: 860px) and (max-height: 740px)') : null;
    var frame = 0;
    var current = -1;

    function isStatic() {
      return !!(mqReduce && mqReduce.matches) || !!(mqTiny && mqTiny.matches);
    }
    function isMobile() { return !!(mqMobile && mqMobile.matches); }

    function restoreAll() {
      pictures.forEach(function (el, i) {
        el.style.transition = 'none';
        if (orig[i].style === null) el.removeAttribute('style');
        else el.setAttribute('style', orig[i].style);
        if (orig[i].aria === null) el.removeAttribute('aria-hidden');
        else el.setAttribute('aria-hidden', orig[i].aria);
        el.toggleAttribute('inert', orig[i].inert);
        el.classList.remove('is-on');
      });
      void root.offsetHeight;
      steps.forEach(function (el) { el.classList.remove('is-active'); });
      dotBtns.forEach(function (b) { b.classList.remove('is-on'); b.removeAttribute('aria-current'); });
      root.classList.remove('st-js');
      root.classList.remove('st-boot');
      root.style.removeProperty('--st-vh');
      root.style.removeProperty('--st-duration');
      root.style.removeProperty('--st-easing');
      root.style.removeProperty('--st-nav');
      current = -1;
    }
    function applyIndex(next) {
      current = next;
      pictures.forEach(function (el, i) {
        var on = i === next;
        el.classList.toggle('is-on', on);
        el.style.opacity = on ? '1' : '0';
        el.setAttribute('aria-hidden', on ? 'false' : 'true');
        el.toggleAttribute('inert', !on);
      });
      steps.forEach(function (el, i) { el.classList.toggle('is-active', i === next); });
      dotBtns.forEach(function (b, i) {
        var on = i === next;
        b.classList.toggle('is-on', on);
        if (on) b.setAttribute('aria-current', 'true');
        else b.removeAttribute('aria-current');
      });
      try { root.dispatchEvent(new CustomEvent('storychange', { detail: { index: next } })); } catch (e) { /* ignore */ }
    }
    /* 参考线：桌面取视口纵向中点；移动端取 sticky 卡片下方文字窗口的中点 */
    function refY() {
      var gr = gate.getBoundingClientRect();
      if (isMobile()) {
        var navH = parseFloat(getComputedStyle(root).getPropertyValue('--st-nav')) || 81;
        var top = gr.top + navH + visual.offsetHeight;
        var bottom = gr.bottom;
        if (top > bottom - 40) top = bottom - 40;
        return (top + bottom) / 2;
      }
      return gr.top + gate.clientHeight * 0.5;
    }
    function computeActive() {
      var ref = refY();
      var best = 0, bestD = Infinity;
      for (var i = 0; i < steps.length; i++) {
        var r = steps[i].getBoundingClientRect();
        var d = Math.abs(r.top + r.height / 2 - ref);
        if (d < bestD - 0.5) { bestD = d; best = i; }
      }
      return best;
    }
    function stepTargetScroll(i) {
      var gr = gate.getBoundingClientRect();
      var sr = steps[i].getBoundingClientRect();
      var centerY = sr.top + sr.height / 2;
      var ref;
      if (isMobile()) {
        var navH = parseFloat(getComputedStyle(root).getPropertyValue('--st-nav')) || 81;
        var winTop = navH + visual.offsetHeight;
        ref = gr.top + winTop + Math.max(40, gate.clientHeight - winTop) / 2;
      } else {
        ref = gr.top + gate.clientHeight * 0.5;
      }
      var max = Math.max(0, gate.scrollHeight - gate.clientHeight);
      return Math.max(0, Math.min(max, gate.scrollTop + (centerY - ref)));
    }
    function update() {
      frame = 0;
      if (isStatic()) {
        if (root.classList.contains('st-js') || current !== -1) restoreAll();
        return;
      }
      try {
        var navEl = gate.querySelector('.nav');
        var navH = Math.round(navEl ? navEl.getBoundingClientRect().height : 86) || (isMobile() ? 81 : 86);
        var nh = navH + 'px';
        if (root.style.getPropertyValue('--st-nav') !== nh) root.style.setProperty('--st-nav', nh);
        var vh = gate.clientHeight + 'px';
        if (root.style.getPropertyValue('--st-vh') !== vh) root.style.setProperty('--st-vh', vh);
        if (!gate.clientWidth || !gate.clientHeight) return;
        var enhanced = root.classList.contains('st-js');
        if (!enhanced) {
          /* 先写入初始状态再启用 .st-js；.st-boot 屏蔽首帧过渡，避免屏幕外未触发 / 滚入时六张叠在一起淡出 */
          root.classList.add('st-boot');
          if (current !== 0) applyIndex(0);
          root.classList.add('st-js');
          root.style.setProperty('--st-duration', DURATION + 'ms');
          root.style.setProperty('--st-easing', EASING);
          var first = computeActive();
          if (first !== current) applyIndex(first);
          var dropBoot = function () { root.classList.remove('st-boot'); };
          if (window.requestAnimationFrame) window.requestAnimationFrame(function () { window.requestAnimationFrame(dropBoot); });
          else setTimeout(dropBoot, 60);
          return;
        }
        root.style.setProperty('--st-duration', DURATION + 'ms');
        root.style.setProperty('--st-easing', EASING);
        var next = computeActive();
        if (next !== current) applyIndex(next);
      } catch (err) {
        restoreAll();
      }
    }
    function schedule() {
      if (frame) return;
      frame = (window.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); })(update);
    }

    function jumpTo(i) {
      var next = Math.max(0, Math.min(steps.length - 1, i));
      gate.scrollTop = stepTargetScroll(next);
      update();
    }
    function onKey(ev) {
      if (isStatic()) return;
      if (!root.contains(ev.target) || ev.altKey || ev.metaKey || ev.ctrlKey) return;
      var next;
      switch (ev.key) {
        case 'ArrowDown': case 'ArrowRight': case 'PageDown': next = (current < 0 ? 0 : current + 1); break;
        case 'ArrowUp': case 'ArrowLeft': case 'PageUp': next = (current < 0 ? 0 : current - 1); break;
        case 'Home': next = 0; break;
        case 'End': next = steps.length - 1; break;
        default: return;
      }
      next = Math.max(0, Math.min(steps.length - 1, next));
      if (next === current) return;
      ev.preventDefault();
      jumpTo(next);
    }
    if (dotsEl) {
      dotsEl.addEventListener('click', function (ev) {
        var btn = ev.target instanceof Element ? ev.target.closest('button[data-dot]') : null;
        if (!btn || !root.classList.contains('st-js')) return;
        jumpTo(Number(btn.getAttribute('data-dot')) || 0);
      });
    }

    /* 滚动驱动在全局页面滚动容器 #loginGate 上；滚轮 / 触摸 / 键盘自然可用 */
    gate.addEventListener('scroll', schedule, { passive: true });
    root.addEventListener('keydown', onKey);
    window.addEventListener('resize', schedule);
    if (window.addEventListener) window.addEventListener('load', schedule);
    if (window.matchMedia) {
      ['(prefers-reduced-motion: reduce)', '(max-width: 860px)', '(max-width: 860px) and (max-height: 740px)'].forEach(function (q) {
        var m = window.matchMedia(q);
        if (m.addEventListener) m.addEventListener('change', schedule);
        else if (m.addListener) m.addListener(schedule);
      });
    }
    if (typeof ResizeObserver === 'function') {
      try {
        var ro = new ResizeObserver(schedule);
        ro.observe(root);
        ro.observe(visual);
      } catch (e) { /* ignore */ }
    }
    update();
    if (window.requestAnimationFrame) window.requestAnimationFrame(update);
  }
})();
