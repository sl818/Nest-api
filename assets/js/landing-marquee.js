/* =========================================================
   Nest-API · landing-marquee.js
   官网「新增订阅，四步记清楚」（#lpFlow）底部：官方订阅品牌跑马灯
   - 读取 OFFICIAL_SERVICES 的 22 家官方服务名称与 #li-* 图标；
   - 两组内容无缝衔接匀速左移，悬停暂停；右下小按钮可手动暂停 / 继续；
   - 减少动态时全部静态平铺；脚本未执行时表单与页面原有内容照常显示。
   ========================================================= */
(function () {
  'use strict';

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function itemHtml(svc) {
    return '<span class="lpm-item">' +
      '<span class="lpm-logo" style="background:' + esc(svc.soft) + '" aria-hidden="true">' +
      '<svg viewBox="0 0 24 24" style="color:' + esc(svc.color) + '" aria-hidden="true"><use href="#li-' + esc(svc.symbol) + '"></use></svg>' +
      '</span>' +
      '<span class="lpm-name">' + esc(svc.name) + '</span>' +
      '</span>';
  }

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function () {
    try {
      var services = (typeof OFFICIAL_SERVICES !== 'undefined' && OFFICIAL_SERVICES) ? OFFICIAL_SERVICES : [];
      if (!services.length) return;
      var flow = document.getElementById('lpFlow');
      if (!flow || flow.querySelector('.lpm')) return;
      var stage = flow.querySelector('.flow-stage');
      if (!stage || !stage.parentNode) return;

      var items = services.map(itemHtml).join('');
      var html =
        '<div class="lpm" id="lpFlowMarquee">' +
        '  <div class="lpm-cap">' +
        '    <span>已内置 <b>' + services.length + ' 家</b>官方订阅服务 · 选中自动带出图标、官网与模型</span>' +
        '    <button type="button" class="lpm-pause" id="lpFlowMarqueePause" aria-pressed="false" aria-label="暂停跑马灯" title="暂停滚动">' +
        '      <svg class="lpm-i-pause" viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="6" width="3.2" height="12" rx="1"/><rect x="13.8" y="6" width="3.2" height="12" rx="1"/></svg>' +
        '      <svg class="lpm-i-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5 18.5 12 8 18.5Z"/></svg>' +
        '    </button>' +
        '  </div>' +
        '  <div class="lpm-viewport">' +
        '    <div class="lpm-track">' +
        '      <div class="lpm-group">' + items + '</div>' +
        '      <div class="lpm-group" data-lpm-dup="1" aria-hidden="true">' + items + '</div>' +
        '    </div>' +
        '  </div>' +
        '</div>';

      stage.insertAdjacentHTML('afterend', html);

      var root = document.getElementById('lpFlowMarquee');
      var btn = document.getElementById('lpFlowMarqueePause');
      if (root && btn) {
        btn.addEventListener('click', function () {
          var paused = root.classList.toggle('is-paused');
          btn.setAttribute('aria-pressed', paused ? 'true' : 'false');
          btn.setAttribute('aria-label', paused ? '继续跑马灯' : '暂停跑马灯');
          btn.setAttribute('title', paused ? '继续滚动' : '暂停滚动');
        });
      }
    } catch (err) {
      if (window.console && console.warn) console.warn('landing-marquee init failed', err);
    }
  });
})();
