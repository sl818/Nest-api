/* =========================================================
   Nest台账 · dashboard.js
   工作台模块：问候语、最近更新（按 updatedAt 倒序前 5 条）、
   台账看板三列（待处理 / 使用中 / 已归档）。
   通过 NestLedgerModules 挂接，暴露 window.NestLedger.dashboard。
   ========================================================= */
(function () {
  'use strict';

  var api = null;
  var bound = false;

  function el(id) { return document.getElementById(id); }
  function greetingText() {
    var h = new Date().getHours();
    var word = h < 6 ? '夜深了' : (h < 12 ? '上午好' : (h < 14 ? '中午好' : (h < 18 ? '下午好' : '晚上好')));
    var name = (typeof currentUser !== 'undefined' && currentUser && currentUser.username) ? currentUser.username : '';
    return name ? word + '，' + name : word;
  }
  function relativeTime(iso) {
    if (!iso) return '未知时间';
    var t = new Date(iso).getTime();
    if (!isFinite(t)) return '未知时间';
    var diff = Date.now() - t;
    if (diff < 0) diff = 0;
    var mins = Math.floor(diff / 60000);
    if (mins < 1) return '刚刚';
    if (mins < 60) return mins + ' 分钟前';
    var hours = Math.floor(mins / 60);
    if (hours < 24) return hours + ' 小时前';
    var days = Math.floor(hours / 24);
    if (days === 1) return '昨天';
    if (days < 7) return days + ' 天前';
    var d = new Date(t);
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }
  function costSummary(r) {
    if (r.billing === 'free') return r.category === 'relay' ? '不按月收费' : '免费';
    if (r.billing === 'payg') {
      if (r.price === null || r.price === undefined) return '按用量扣费';
      return '最近充值 ' + currencyMeta(r.currency).symbol + formatNumber(r.price, false);
    }
    if (r.price === null || r.price === undefined) return '金额未填写';
    return '¥' + formatNumber(monthlyCost(r), true) + ' / 月';
  }
  function tileHtml(r, sizeClass) {
    return r.category === 'relay' ? relayTileHtml(r, sizeClass) : officialLogoTileHtml(r, sizeClass);
  }

  /* ---------- 最近更新 ---------- */
  function renderRecent() {
    var host = el('recentList');
    if (!host) return;
    var records = (state && Array.isArray(state.records)) ? state.records.slice() : [];
    records.sort(function (a, b) {
      var ta = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
      var tb = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
      if (tb !== ta) return tb - ta;
      return String(b.id || '').localeCompare(String(a.id || ''));
    });
    var top = records.slice(0, 5);
    var counter = el('recentCount');
    if (counter) counter.textContent = records.length ? Math.min(5, records.length) + ' 条' : '';
    if (!top.length) {
      host.innerHTML = '<p class="recent-empty">还没有记录，点上方「新增记录」或到「导入与导出」导入 JSON 备份。</p>';
      return;
    }
    host.innerHTML = top.map(function (r) {
      var st = STATUS[r.status] || STATUS.testing;
      return '<button type="button" class="recent-row" data-record-id="' + api.esc(r.id) + '" aria-label="查看 ' + api.esc(r.name) + ' 详情">' +
        tileHtml(r, 'sm') +
        '<span class="recent-main">' +
          '<span class="r-title">' + api.esc(r.name) + '</span>' +
          '<span class="r-meta">更新于 ' + api.esc(relativeTime(r.updatedAt)) + ' · ' + api.esc(costSummary(r)) + '</span>' +
        '</span>' +
        '<span class="status-pill st-' + api.esc(r.status) + '"><i class="dot" aria-hidden="true"></i>' + api.esc(st.label) + '</span>' +
      '</button>';
    }).join('');
  }

  /* ---------- 台账看板 ---------- */
  function kanbanGroups(records) {
    var pending = [], active = [], archived = [];
    records.forEach(function (r) {
      if (isTerminalStatus(r.status)) archived.push(r);
      else if (r.status === 'active') active.push(r);
      else pending.push(r);
    });
    return [
      { key: 'pending', label: '待处理', color: '#C28A1E', list: pending },
      { key: 'active', label: '使用中', color: '#1F86C2', list: active },
      { key: 'archived', label: '已归档', color: '#8B93A0', list: archived }
    ];
  }
  function renderKanban() {
    var host = el('kanban');
    if (!host) return;
    var records = (state && Array.isArray(state.records)) ? state.records : [];
    var counter = el('boardCount');
    if (counter) counter.textContent = '全部记录 · ' + records.length + ' 条';
    host.innerHTML = kanbanGroups(records).map(function (g) {
      var cards = g.list.length
        ? g.list.map(function (r) {
            var isRelay = r.category === 'relay';
            return '<button type="button" class="kcard" data-record-id="' + api.esc(r.id) + '" aria-label="查看 ' + api.esc(r.name) + ' 详情">' +
              '<strong>' + api.esc(r.name) + '</strong>' +
              '<span class="kcard-foot"><span class="ktag ' + (isRelay ? 'relay' : 'sub') + '">' + (isRelay ? '中转站' : '官方订阅') + '</span>' +
              tileHtml(r, 'sm') + '</span>' +
            '</button>';
          }).join('')
        : '<p class="kempty">暂无记录</p>';
      return '<div class="kcol" data-group="' + g.key + '">' +
        '<div class="kcol-head"><i style="background:' + g.color + '" aria-hidden="true"></i>' + g.label + '<span>' + g.list.length + '</span></div>' +
        cards +
      '</div>';
    }).join('');
  }

  function render() {
    var greet = el('dashGreeting');
    if (greet) greet.textContent = greetingText();
    renderRecent();
    renderKanban();
  }

  function bind() {
    if (bound) return;
    bound = true;
    ['recentList', 'kanban'].forEach(function (id) {
      var host = el(id);
      if (!host) return;
      host.addEventListener('click', function (event) {
        var item = event.target.closest('[data-record-id]');
        if (!item) return;
        var rid = item.getAttribute('data-record-id');
        if (rid && api && typeof api.openDetail === 'function') api.openDetail(rid);
      });
    });
    document.addEventListener('nestthemechange', function () { /* 主题切换无需重绘数据，仅保留挂点 */ });
  }

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function (NL) {
    api = NL;
    bind();
    render();
    NL.dashboard = { render: render, relativeTime: relativeTime, costSummary: costSummary };
  });
})();
