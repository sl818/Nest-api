/* =========================================================
   Nest台账 · wizard.js
   记录弹窗分步向导：步骤条切换、上一步 / 下一步、底部按钮显隐
   独立功能模块：通过 NestLedgerModules 挂接，对外暴露
   window.NestLedgerWizard（10-record-dialog.js 用于复位与校验跳步）。
   ========================================================= */
(function () {
  'use strict';

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function (NL) {
    var dialog = document.getElementById('recordDialog');
    var form = document.getElementById('recordForm');
    if (!dialog || !form) return;
    var steps = Array.prototype.slice.call(dialog.querySelectorAll('.wizard-step'));
    var tabs = Array.prototype.slice.call(dialog.querySelectorAll('.wizard-step-tab'));
    var prevBtn = document.getElementById('wizardPrevBtn');
    var nextBtn = document.getElementById('wizardNextBtn');
    var saveBtn = document.getElementById('saveRecordBtn');
    var body = dialog.querySelector('.modal-body');
    if (!steps.length || !tabs.length) return;

    var total = steps.length;
    var current = 1;
    var labels = tabs.map(function (t) {
      var name = t.querySelector('.ws-name');
      return name ? name.textContent.trim() : '';
    });

    function stepOf(el) {
      var sec = el && el.closest ? el.closest('.wizard-step') : null;
      return sec ? Number(sec.dataset.step) : 0;
    }

    function show(step) {
      var n = Number(step) || 1;
      if (n < 1) n = 1;
      if (n > total) n = total;
      current = n;
      steps.forEach(function (sec) {
        sec.hidden = Number(sec.dataset.step) !== n;
      });
      tabs.forEach(function (tab) {
        var k = Number(tab.dataset.step);
        tab.classList.toggle('is-current', k === n);
        tab.classList.toggle('is-done', k < n);
        if (k === n) tab.setAttribute('aria-current', 'step');
        else tab.removeAttribute('aria-current');
        tab.setAttribute('aria-label', '第 ' + k + ' 步：' + (labels[k - 1] || ''));
      });
      if (prevBtn) prevBtn.hidden = n <= 1;
      if (nextBtn) nextBtn.hidden = n >= total;
      if (saveBtn) saveBtn.hidden = n < total;
      if (body) body.scrollTop = 0;
      /* 步骤条在窄屏可能横向滚动：把当前步骤滚进可见区 */
      var active = tabs.filter(function (t) { return Number(t.dataset.step) === n; })[0];
      if (active && typeof active.scrollIntoView === 'function') {
        try { active.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) { /* 忽略 */ }
      }
    }

    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        show(Number(tab.dataset.step));
      });
    });
    if (prevBtn) {
      prevBtn.addEventListener('click', function () { show(current - 1); });
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', function () { show(current + 1); });
    }

    var api = {
      show: show,
      current: function () { return current; },
      total: total,
      /* 把字段所在步骤切出来，用于提交校验定位 */
      revealField: function (el) {
        var n = stepOf(el);
        if (n) show(n);
      }
    };
    window.NestLedgerWizard = api;
    if (NL) NL.wizard = api;
    show(1);
  });
})();
