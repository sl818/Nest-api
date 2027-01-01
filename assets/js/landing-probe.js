/* =========================================================
   Nest-API · landing-probe.js
   官网第七屏：接通测试与历史接通数据（虚拟数据可交互演示）
   - 概览四卡：可接通 / 不可接通 / 待检测 / 平均延迟
   - 左：中转站接通状态列表（筛选、单条测试 / 重测、检测全部、检测未接通）
   - 右：历史接通性看板（近 7 天 / 近 30 天 / 全部；接通率条 + 最近 12 次方块）
   - 底部检测说明 + 重置示例
   纯前端演示：数据均为虚构，检测与历史记录为本地模拟，不请求接口。
   模块注入位置：在 #lpRecon（滚动文字高亮）之前插入 #lpProbe（位于 #lpPerks 之后）。
   ========================================================= */
(function () {
  'use strict';

  var IC_PATHS = {
    pulse: '<path d="M3 12h4l2.2-6.5 4.2 13 2.4-6.5H21"/>',
    check: '<path d="m5 12.5 4.3 4.3L19 7"/>',
    alert: '<path d="M12 4.2 3.6 19h16.8L12 4.2Z"/><path d="M12 9.5v4.2M12 16.6h.01"/>',
    clock: '<circle cx="12" cy="12" r="8.2"/><path d="M12 7.8V12l2.7 1.7"/>',
    lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
    sync: '<path d="M20 11.2A8 8 0 0 0 5.7 6.8L4 8.4"/><path d="M4 4.2v4.4h4.4"/><path d="M4 12.8a8 8 0 0 0 14.3 4.4l1.7-1.6"/><path d="M20 19.8v-4.4h-4.4"/>'
  };
  function ic(name, size) {
    var s = size || 14;
    return '<svg class="lpp-ico-svg" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (IC_PATHS[name] || '') + '</svg>';
  }
  function icSpin(name, size) {
    return '<svg class="lpp-ico-svg lpp-spin" width="' + (size || 13) + '" height="' + (size || 13) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66"/></svg>';
  }

  var SECTION_HTML =
    '<section class="section lp-probe" id="lpProbe" aria-labelledby="lpProbeTitle">' +
    '  <div class="wrap">' +
    '    <header class="lpp-head">' +
    '      <h2 id="lpProbeTitle">接通测试，哪些站能用当场知道</h2>' +
    '      <p class="lpp-lead">只读 /models 探活，不发对话请求、不消耗额度；单条重测或一键检测全部中转站，每次结果自动计入历史接通性看板，稳定度排名一目了然。</p>' +
    '    </header>' +
    '    <div class="lpp-frame">' +
    '      <div class="lpp-topbar">' +
    '        <span class="lpp-topbar-title"><i class="lpp-live-dot" aria-hidden="true"></i>接通测试<small>· 只读探活，不耗额度</small></span>' +
    '        <div class="lpp-actions">' +
    '          <button type="button" class="lpp-btn" id="lppRetryFail"></button>' +
    '          <button type="button" class="lpp-btn lpp-btn-primary" id="lppRunAll"></button>' +
    '        </div>' +
    '      </div>' +

    '      <section class="lpp-stats" aria-label="接通概览">' +
    '        <div class="lpp-stat"><span class="lpp-stat-ico teal">' + ic('check', 17) + '</span><div class="lpp-stat-body"><div class="lpp-stat-num"><span id="lppStatOk">0</span><small>个</small></div><div class="lpp-stat-name">可接通</div><div class="lpp-stat-sub" id="lppStatOkSub">暂无接通记录</div></div></div>' +
    '        <div class="lpp-stat"><span class="lpp-stat-ico coral">' + ic('alert', 17) + '</span><div class="lpp-stat-body"><div class="lpp-stat-num"><span id="lppStatFail">0</span><small>个</small></div><div class="lpp-stat-name">不可接通</div><div class="lpp-stat-sub" id="lppStatFailSub">暂无失败记录</div></div></div>' +
    '        <div class="lpp-stat"><span class="lpp-stat-ico amber">' + ic('clock', 17) + '</span><div class="lpp-stat-body"><div class="lpp-stat-num"><span id="lppStatIdle">0</span><small>个</small></div><div class="lpp-stat-name">待检测</div><div class="lpp-stat-sub" id="lppStatIdleSub">等待首次检测</div></div></div>' +
    '        <div class="lpp-stat"><span class="lpp-stat-ico blue">' + ic('pulse', 17) + '</span><div class="lpp-stat-body"><div class="lpp-stat-num"><span id="lppStatLat">—</span><small>ms</small></div><div class="lpp-stat-name">平均延迟</div><div class="lpp-stat-sub" id="lppStatLatSub">暂无延迟数据</div></div></div>' +
    '      </section>' +

    '      <div class="lpp-grid">' +
    '        <section class="lpp-panel lpp-status" aria-label="中转站接通状态">' +
    '          <div class="lpp-panel-head">' +
    '            <div class="lpp-panel-title">中转站接通状态<small id="lppCount">共 0 个中转站</small></div>' +
    '            <span class="lpp-saved">' + ic('lock', 12) + '密钥只在服务端使用 · 结果保存最近一次检测</span>' +
    '          </div>' +
    '          <div class="lpp-toolbar">' +
    '            <div class="lpp-tabs" id="lppTabs" role="group" aria-label="按接通状态筛选">' +
    '              <button type="button" class="lpp-tab is-on" data-filter="all" aria-pressed="true">全部<span class="cnt" data-count="all">0</span></button>' +
    '              <button type="button" class="lpp-tab" data-filter="ok" aria-pressed="false"><i class="lpp-pdot ok" aria-hidden="true"></i>可接通<span class="cnt" data-count="ok">0</span></button>' +
    '              <button type="button" class="lpp-tab" data-filter="fail" aria-pressed="false"><i class="lpp-pdot fail" aria-hidden="true"></i>不可接通<span class="cnt" data-count="fail">0</span></button>' +
    '              <button type="button" class="lpp-tab" data-filter="idle" aria-pressed="false"><i class="lpp-pdot idle" aria-hidden="true"></i>待检测<span class="cnt" data-count="idle">0</span></button>' +
    '            </div>' +
    '          </div>' +
    '          <ul class="lpp-list" id="lppList"></ul>' +
    '        </section>' +

    '        <section class="lpp-panel lpp-history" aria-label="历史接通性看板">' +
    '          <div class="lpp-panel-head">' +
    '            <div class="lpp-panel-title">历史接通性<small>按每次检测结果统计 · 接通率从高到低排名</small></div>' +
    '            <div class="lpp-seg" id="lppRange" role="group" aria-label="统计范围">' +
    '              <button type="button" data-range="7" aria-pressed="false">近 7 天</button>' +
    '              <button type="button" data-range="30" class="is-on" aria-pressed="true">近 30 天</button>' +
    '              <button type="button" data-range="all" aria-pressed="false">全部</button>' +
    '            </div>' +
    '          </div>' +
    '          <div class="lpp-hmeta">' +
    '            <span id="lppHistSummary">—</span>' +
    '            <span class="lpp-champ" id="lppChamp">' + ic('check', 12) + '最稳定 <strong id="lppChampName"></strong><em id="lppChampRate"></em></span>' +
    '          </div>' +
    '          <ol class="lpp-hist-list" id="lppHistList"></ol>' +
    '          <p class="lpp-hist-empty" id="lppHistEmpty" hidden>该时间范围内还没有检测记录，跑一次「检测全部中转站」后这里会自动生成排名。</p>' +
    '          <p class="lpp-hist-note">每次测试（单条或批量）都会追加一条历史记录；从未检测的中转站暂不参与排名。稳定：接通率 ≥ 90%，良好：70%–89%，不稳定：&lt; 70%。</p>' +
    '        </section>' +
    '      </div>' +

    '      <div class="lpp-guide" aria-label="检测说明">' +
    '        <div class="lpp-gitem"><span class="lpp-gico teal">' + ic('pulse', 14) + '</span><div><strong>只读探活，不耗额度</strong><small>仅请求站方 /models 接口，验证域名可达与鉴权通过；不发对话请求。</small></div></div>' +
    '        <div class="lpp-gitem"><span class="lpp-gico blue">' + ic('sync', 14) + '</span><div><strong>OpenAI / Anthropic 双鉴权</strong><small>Bearer 遇 401 / 403 / 404 时自动改用 x-api-key 再试一次，兼容两类中转站。</small></div></div>' +
    '        <div class="lpp-gitem"><span class="lpp-gico amber">' + ic('lock', 14) + '</span><div><strong>密钥不出服务器</strong><small>服务端解密后直接请求，明文密钥不下发浏览器，页面只展示脱敏后缀。</small></div></div>' +
    '      </div>' +

    '      <div class="lpp-foot">' +
    '        <span>演示数据均为虚构，检测与历史记录为本地模拟，不会请求外网</span>' +
    '        <button type="button" class="lpp-reset" id="lppReset">重置示例数据</button>' +
    '      </div>' +
    '    </div>' +
    '  </div>' +
    '</section>';

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function () {
    try {
      var gate = document.getElementById('loginGate');
      if (!gate) return;
      var shell = gate.querySelector('.landing-shell');
      if (!shell || shell.querySelector('#lpProbe')) return;
      var anchor = shell.querySelector('#lpRecon');
      if (!anchor) return;
      anchor.insertAdjacentHTML('beforebegin', SECTION_HTML);
      initProbe();
    } catch (err) {
      if (window.console && console.warn) console.warn('landing-probe init failed', err);
    }
  });

  function initProbe() {
    function $(id) { return document.getElementById(id); }
    function pad2(n) { return n < 10 ? '0' + n : '' + n; }
    function nowLabel() {
      var d = new Date();
      return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    }
    function bits(str) {
      return String(str).split('').map(function (c) { return c === '1'; });
    }

    /* ---------- 虚构数据：7 个中转站（4 可接通 / 1 不可接通 / 2 待检测） ---------- */
    function buildRelays() {
      return [
        {
          id: 'songta', name: '松塔API', mono: '松', a: '#5B4A86', b: '#2E2346',
          endpoint: 'api.songta.example/v1', key: 'sk-st-••••7f2c',
          status: 'ok', latency: 142, message: '已接通 · 12 个模型 · OpenAI 兼容',
          meta: 'HTTP 200 · 142 ms · 12-23 14:48', running: false,
          outcome: { status: 'ok', code: 200, latency: 142, message: '已接通 · 12 个模型 · OpenAI 兼容' },
          hist: { '7': { total: 3, ok: 3, avg: 145 }, '30': { total: 12, ok: 12, avg: 146 }, all: { total: 42, ok: 42, avg: 149 } },
          recent: bits('111111111111')
        },
        {
          id: 'wudao', name: '雾岛中转', mono: '雾', a: '#2F8A86', b: '#15524E',
          endpoint: 'api.wudao.example/v1', key: 'sk-wd-••••2b9e',
          status: 'ok', latency: 186, message: '已接通 · 10 个模型 · Anthropic 兼容',
          meta: 'HTTP 200 · 186 ms · 12-23 14:31', running: false,
          outcome: { status: 'ok', code: 200, latency: 186, message: '已接通 · 10 个模型 · Anthropic 兼容' },
          hist: { '7': { total: 3, ok: 3, avg: 190 }, '30': { total: 12, ok: 12, avg: 188 }, all: { total: 44, ok: 41, avg: 191 } },
          recent: bits('111111111111')
        },
        {
          id: 'xiaoman', name: '小满API', mono: '小', a: '#C27A45', b: '#77401F',
          endpoint: 'api.xiaoman.example/v1', key: 'sk-xm-••••c41a',
          status: 'ok', latency: 210, message: '已接通 · 9 个模型 · OpenAI 兼容',
          meta: 'HTTP 200 · 210 ms · 12-23 13:58', running: false,
          outcome: { status: 'ok', code: 200, latency: 210, message: '已接通 · 9 个模型 · OpenAI 兼容' },
          hist: { '7': { total: 3, ok: 3, avg: 214 }, '30': { total: 12, ok: 12, avg: 212 }, all: { total: 42, ok: 39, avg: 214 } },
          recent: bits('111111111111')
        },
        {
          id: 'shiqiao', name: '石桥API', mono: '石', a: '#4C6FD4', b: '#273F8E',
          endpoint: 'api.shiqiao.example/v1', key: 'sk-sq-••••8d10',
          status: 'ok', latency: 334, message: '已接通 · 7 个模型 · Anthropic 兼容',
          meta: 'HTTP 200 · 334 ms · 12-22 22:14', running: false,
          outcome: { status: 'ok', code: 200, latency: 334, message: '已接通 · 7 个模型 · Anthropic 兼容' },
          hist: { '7': { total: 3, ok: 2, avg: 330 }, '30': { total: 12, ok: 11, avg: 329 }, all: { total: 38, ok: 32, avg: 331 } },
          recent: bits('111111101111')
        },
        {
          id: 'beifeng', name: '北风API', mono: '北', a: '#B1556A', b: '#6B2C3D',
          endpoint: 'api.beifeng.example/v1', key: 'sk-bf-••••5a7c',
          status: 'fail', latency: 118, message: 'HTTP 401 · 密钥无效',
          meta: 'HTTP 401 · 118 ms · 12-22 17:39', running: false,
          outcome: { status: 'fail', code: 401, latency: 118, message: 'HTTP 401 · 密钥无效' },
          hist: { '7': { total: 3, ok: 2, avg: 120 }, '30': { total: 12, ok: 10, avg: 118 }, all: { total: 31, ok: 22, avg: 121 } },
          recent: bits('111111111100')
        },
        {
          id: 'jiudou', name: '旧渡口API', mono: '旧', a: '#3E8E63', b: '#1F5538',
          endpoint: 'api.jiudou.example/v1', key: 'sk-jd-••••3e84',
          status: 'idle', latency: null, message: '尚未检测',
          meta: '待检测 · 点击「测试」开始首次检测', running: false,
          outcome: { status: 'ok', code: 200, latency: 228, message: '已接通 · 8 个模型 · OpenAI 兼容' },
          hist: null, recent: []
        },
        {
          id: 'yunshan', name: '云杉API', mono: '云', a: '#4A8A8A', b: '#245454',
          endpoint: 'api.yunshan.example/v1', key: 'sk-ys-••••6f19',
          status: 'idle', latency: null, message: '尚未检测',
          meta: '待检测 · 点击「测试」开始首次检测', running: false,
          outcome: { status: 'ok', code: 200, latency: 240, message: '已接通 · 11 个模型 · OpenAI 兼容' },
          hist: null, recent: []
        }
      ];
    }

    var relays = buildRelays();
    var filter = 'all';
    var currentRange = '30';
    var busy = false;
    var batchRunning = false;
    var batchDone = 0;
    var batchTotal = 0;
    var runToken = 0;

    var TYPE_LABEL = { ok: '可接通', fail: '不可接通', idle: '待检测', running: '检测中' };
    var RANGE_LABEL = { '7': '近 7 天', '30': '近 30 天', all: '全部' };

    var listEl = $('lppList');
    var tabsEl = $('lppTabs');
    var rangeEl = $('lppRange');
    var runAllBtn = $('lppRunAll');
    var retryBtn = $('lppRetryFail');
    var resetBtn = $('lppReset');
    var histListEl = $('lppHistList');
    var histEmptyEl = $('lppHistEmpty');
    var histSummaryEl = $('lppHistSummary');
    var champEl = $('lppChamp');
    var champNameEl = $('lppChampName');
    var champRateEl = $('lppChampRate');

    function findRelay(id) {
      for (var i = 0; i < relays.length; i++) if (relays[i].id === id) return relays[i];
      return null;
    }

    /* ---------- 记录一次检测结果到历史 ---------- */
    function finishTest(r) {
      var out = r.outcome;
      var okNow = out.status === 'ok';
      r.status = out.status;
      r.latency = out.latency;
      r.message = out.message;
      r.meta = (okNow ? 'HTTP 200' : 'HTTP ' + (out.code || 401)) + ' · ' + out.latency + ' ms · ' + nowLabel();
      if (!r.hist) {
        r.hist = {
          '7': { total: 0, ok: 0, avg: 0 },
          '30': { total: 0, ok: 0, avg: 0 },
          all: { total: 0, ok: 0, avg: 0 }
        };
      }
      ['7', '30', 'all'].forEach(function (k) {
        var h = r.hist[k];
        if (h.total > 0) h.avg = Math.round((h.avg * h.total + out.latency) / (h.total + 1));
        else h.avg = out.latency;
        h.total += 1;
        if (okNow) h.ok += 1;
      });
      r.recent = (r.recent || []).concat([okNow]).slice(-12);
    }

    /* ---------- 渲染 ---------- */
    function renderStats() {
      var ok = [], fail = [];
      relays.forEach(function (r) {
        if (r.status === 'ok') ok.push(r);
        else if (r.status === 'fail') fail.push(r);
      });
      var idle = relays.filter(function (r) { return r.status === 'idle'; });
      var total = relays.length;
      var latSum = 0;
      var latN = 0;
      ok.forEach(function (r) { if (r.latency !== null && r.latency !== undefined) { latSum += Number(r.latency); latN += 1; } });
      var avg = latN ? Math.round(latSum / latN) : null;
      $('lppStatOk').textContent = ok.length;
      $('lppStatFail').textContent = fail.length;
      $('lppStatIdle').textContent = idle.length;
      $('lppStatLat').textContent = avg === null ? '—' : avg;
      $('lppStatOkSub').textContent = total ? ('占比 ' + Math.round(ok.length / total * 100) + '% · 共 ' + total + ' 个中转站') : '暂无接通记录';
      $('lppStatFailSub').textContent = fail.length ? (fail.length + ' 个需要检查密钥或地址') : '暂无失败记录';
      $('lppStatIdleSub').textContent = idle.length ? '等待首次检测' : '全部已检测';
      $('lppStatLatSub').textContent = avg === null ? '暂无延迟数据' : ('基于 ' + latN + ' 个可接通中转站');
    }

    function renderTabs() {
      var counts = { all: relays.length, ok: 0, fail: 0, idle: 0 };
      relays.forEach(function (r) {
        if (r.status === 'ok') counts.ok += 1;
        else if (r.status === 'fail') counts.fail += 1;
        else if (r.status === 'idle') counts.idle += 1;
      });
      Object.keys(counts).forEach(function (k) {
        var c = tabsEl.querySelector('[data-count="' + k + '"]');
        if (c) c.textContent = counts[k];
      });
      Array.prototype.slice.call(tabsEl.querySelectorAll('.lpp-tab')).forEach(function (b) {
        var on = b.getAttribute('data-filter') === filter;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }

    function rowHtml(r) {
      var shown = r.running ? 'running' : r.status;
      var msg = r.running ? '正在请求站方 /models 接口…' : r.message;
      var meta = r.running ? '检测中…' : r.meta;
      var btnLabel = r.running ? '检测中' : ((r.status === 'idle' && !r.hist) ? '测试' : '重测');
      var btnIcon = r.running ? icSpin('sync', 12) : ic('sync', 12);
      var disabled = (r.running || busy) ? ' disabled' : '';
      return '<li class="lpp-row st-' + shown + (r.running ? ' is-running' : '') + '" data-id="' + esc(r.id) + '">' +
          '<div class="lpp-id">' +
            '<span class="lpp-tile" style="--tile-a:' + r.a + ';--tile-b:' + r.b + '" aria-hidden="true">' + esc(r.mono) + '</span>' +
            '<div class="lpp-id-text">' +
              '<strong class="lpp-name" title="' + esc(r.name) + '">' + esc(r.name) + '</strong>' +
              '<p class="lpp-sub"><span class="lpp-endpoint" title="' + esc(r.endpoint) + '">' + esc(r.endpoint) + '</span>' +
                '<i class="sep" aria-hidden="true"></i><span class="lpp-key">' + esc(r.key) + '</span></p>' +
            '</div>' +
          '</div>' +
          '<div class="lpp-result">' +
            '<div class="lpp-res-line"><span class="lpp-pill ' + shown + '"><i aria-hidden="true"></i>' + esc(TYPE_LABEL[shown] || shown) + '</span>' +
              '<span class="lpp-msg" title="' + esc(msg) + '">' + esc(msg) + '</span></div>' +
            '<p class="lpp-meta" title="' + esc(meta) + '">' + esc(meta) + '</p>' +
          '</div>' +
          '<button type="button" class="lpp-run" data-run="' + esc(r.id) + '"' + disabled + ' aria-label="' + esc(btnLabel + ' ' + r.name) + '">' + btnIcon + '<span>' + esc(btnLabel) + '</span></button>' +
        '</li>';
    }

    function renderList() {
      var rows = relays.filter(function (r) { return filter === 'all' || r.status === filter; });
      if (!rows.length) {
        listEl.innerHTML = '<li class="lpp-list-empty">当前筛选下没有中转站</li>';
      } else {
        listEl.innerHTML = rows.map(rowHtml).join('');
      }
      var countEl = $('lppCount');
      if (countEl) countEl.textContent = '共 ' + relays.length + ' 个中转站';
    }

    function tierOf(rate) {
      if (rate >= 90) return { key: 'stable', label: '稳定' };
      if (rate >= 70) return { key: 'good', label: '良好' };
      return { key: 'weak', label: '不稳定' };
    }

    function renderHistory() {
      if (!histListEl) return;
      var label = RANGE_LABEL[currentRange] || '近 30 天';
      var stats = [];
      relays.forEach(function (r) {
        if (!r.hist) return;
        var h = r.hist[currentRange];
        if (!h || !h.total) return;
        stats.push({ r: r, total: h.total, ok: h.ok, avg: h.avg, rate: h.ok / h.total * 100 });
      });
      stats.sort(function (a, b) {
        return (b.rate - a.rate) || (a.avg - b.avg) || String(a.r.name).localeCompare(String(b.r.name), 'zh-CN');
      });
      var totalTests = stats.reduce(function (n, s) { return n + s.total; }, 0);
      if (histSummaryEl) {
        histSummaryEl.textContent = stats.length
          ? (label + ' · ' + stats.length + ' 个中转站有检测记录 · 共 ' + totalTests + ' 次检测')
          : (label + ' · 暂无检测记录');
      }
      if (champEl) {
        if (stats.length) {
          champEl.hidden = false;
          if (champNameEl) champNameEl.textContent = stats[0].r.name;
          if (champRateEl) champRateEl.textContent = stats[0].rate.toFixed(1) + '%';
        } else {
          champEl.hidden = true;
        }
      }
      if (histEmptyEl) histEmptyEl.hidden = stats.length > 0;
      if (histListEl) histListEl.hidden = stats.length === 0;
      if (!stats.length) {
        histListEl.innerHTML = '';
        return;
      }
      histListEl.innerHTML = stats.map(function (s, i) {
        var tier = tierOf(s.rate);
        var recent = (s.r.recent || []).slice(-12);
        var strip = recent.map(function (ok) { return '<span class="lpp-cell ' + (ok ? 'ok' : 'fail') + '"></span>'; }).join('');
        var name = s.r.name;
        return '<li class="lpp-hrow tier-' + tier.key + (i === 0 ? ' is-top' : '') + '">' +
            '<span class="lpp-rank" aria-hidden="true">' + (i + 1) + '</span>' +
            '<span class="lpp-tile sm" style="--tile-a:' + s.r.a + ';--tile-b:' + s.r.b + '" aria-hidden="true">' + esc(s.r.mono) + '</span>' +
            '<div class="lpp-hinfo">' +
              '<div class="lpp-hname-row"><strong class="lpp-hname" title="' + esc(name) + '">' + esc(name) + '</strong><span class="lpp-tier ' + tier.key + '">' + tier.label + '</span></div>' +
              '<p class="lpp-hsub">均延迟 ' + esc(s.avg) + ' ms · ' + s.total + ' 次检测</p>' +
            '</div>' +
            '<div class="lpp-hmeter">' +
              '<div class="lpp-hmeter-top"><span class="lpp-rate">' + s.rate.toFixed(1) + '<small>%</small></span><span class="lpp-frac">' + s.ok + ' / ' + s.total + ' 次接通</span></div>' +
              '<div class="lpp-bar" role="img" aria-label="接通率 ' + s.rate.toFixed(1) + '%"><i style="transform:scaleX(' + (s.rate / 100).toFixed(4) + ')"></i></div>' +
            '</div>' +
            '<div class="lpp-hrecent"><span class="lpp-hlabel">最近 ' + recent.length + ' 次</span><span class="lpp-strip">' + strip + '</span></div>' +
          '</li>';
      }).join('');
    }

    function renderActions() {
      if (runAllBtn) {
        runAllBtn.disabled = busy;
        if (batchRunning) {
          runAllBtn.innerHTML = icSpin('pulse', 13) + '<span>检测中 ' + Math.min(batchTotal, batchDone + 1) + ' / ' + batchTotal + '</span>';
        } else {
          runAllBtn.innerHTML = ic('pulse', 14) + '<span>检测全部中转站</span>';
        }
      }
      if (retryBtn) {
        var hasFail = relays.some(function (r) { return r.status === 'fail'; });
        retryBtn.disabled = busy || !hasFail;
        retryBtn.innerHTML = ic('sync', 13) + '<span>检测未接通</span>';
      }
    }

    function renderAll() {
      renderStats();
      renderTabs();
      renderList();
      renderHistory();
      renderActions();
    }

    /* ---------- 检测动作（本地模拟） ---------- */
    function startSingle(r) {
      if (busy || !r) return;
      busy = true;
      r.running = true;
      renderAll();
      var tok = runToken;
      setTimeout(function () {
        if (tok !== runToken) return;
        r.running = false;
        finishTest(r);
        busy = false;
        renderAll();
      }, 650);
    }

    function startBatch(targets) {
      if (busy || !targets || !targets.length) return;
      busy = true;
      batchRunning = true;
      batchTotal = targets.length;
      batchDone = 0;
      renderAll();
      var tok = runToken;
      function step() {
        if (tok !== runToken) return;
        if (batchDone >= batchTotal) {
          batchRunning = false;
          busy = false;
          renderAll();
          return;
        }
        var r = targets[batchDone];
        r.running = true;
        renderAll();
        setTimeout(function () {
          if (tok !== runToken) return;
          r.running = false;
          finishTest(r);
          batchDone += 1;
          renderAll();
          step();
        }, 340);
      }
      step();
    }

    /* ---------- 事件 ---------- */
    if (tabsEl) {
      tabsEl.addEventListener('click', function (ev) {
        var btn = ev.target instanceof Element ? ev.target.closest('.lpp-tab') : null;
        if (!btn) return;
        var f = btn.getAttribute('data-filter') || 'all';
        if (f === filter) return;
        filter = f;
        renderTabs();
        renderList();
      });
    }
    if (rangeEl) {
      rangeEl.addEventListener('click', function (ev) {
        var btn = ev.target instanceof Element ? ev.target.closest('button[data-range]') : null;
        if (!btn) return;
        var rg = btn.getAttribute('data-range');
        if (!rg || rg === currentRange) return;
        currentRange = rg;
        Array.prototype.slice.call(rangeEl.querySelectorAll('button[data-range]')).forEach(function (b) {
          var on = b === btn;
          b.classList.toggle('is-on', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        renderHistory();
      });
    }
    if (listEl) {
      listEl.addEventListener('click', function (ev) {
        var btn = ev.target instanceof Element ? ev.target.closest('.lpp-run') : null;
        if (!btn || btn.disabled || busy) return;
        startSingle(findRelay(btn.getAttribute('data-run')));
      });
    }
    if (runAllBtn) {
      runAllBtn.addEventListener('click', function () { startBatch(relays.slice()); });
    }
    if (retryBtn) {
      retryBtn.addEventListener('click', function () {
        startBatch(relays.filter(function (r) { return r.status === 'fail'; }));
      });
    }
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        runToken += 1;
        busy = false;
        batchRunning = false;
        batchDone = 0;
        batchTotal = 0;
        relays = buildRelays();
        filter = 'all';
        currentRange = '30';
        Array.prototype.slice.call(tabsEl.querySelectorAll('.lpp-tab')).forEach(function (b) {
          var on = b.getAttribute('data-filter') === 'all';
          b.classList.toggle('is-on', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        Array.prototype.slice.call(rangeEl.querySelectorAll('button[data-range]')).forEach(function (b) {
          var on = b.getAttribute('data-range') === '30';
          b.classList.toggle('is-on', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        renderAll();
      });
    }

    renderAll();
  }
})();
