/* =========================================================
   Nest台账 · probe.js
   接通测试模块：新增页面「接通测试」（hash #/probe）
   - 列表直接读取台账中未归档的中转站记录（category=relay 且非终态），无需重复填写地址与密钥
   - 单条 / 批量检测调用 api/probe.php（服务端解密密钥并读取站方 /models 探活）
   - 历史接通性看板读取 api/probe.php?range=7|30|all（probe_logs 聚合）
   通过 NestLedgerModules 挂接，暴露 window.NestLedger.probe。
   ========================================================= */
(function () {
  'use strict';

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function (NL) {
    var pageEl = document.querySelector('section.page[data-page="probe"]');
    if (!pageEl) return;

    var PILL = { ok: '可接通', fail: '不可接通', idle: '待检测', missing: '缺配置', running: '检测中' };
    var local = {
      filter: 'all',
      query: '',
      historyRange: '30',
      historyLoaded: false,
      historyError: false,
      historyLoading: false,
      historySeq: 0,
      historyErrShown: false,
      boards: [],
      lastSig: null,
      running: {},
      batchBusy: false,
      batchDone: 0,
      batchTotal: 0
    };

    function iconSvg(name, size) { return icon(name, size); }
    function escHtml(v) { return NL.esc(v == null ? '' : v); }

    /* ---------- 页面骨架（模块自行注入 DOM，不堆进 index.html） ---------- */
    pageEl.innerHTML =
      '<div class="page-head">' +
        '<div>' +
          '<h1>接通测试</h1>' +
          '<p>检测中转站的接入地址与 API 密钥能否接通：只读取站方 /models 探活，不发送对话请求，不消耗额度；每次检测自动计入历史接通性看板。已归档（已用完 / 已放弃 / 已过期）记录不参与接通测试。</p>' +
        '</div>' +
        '<div class="probe-actions">' +
          '<button type="button" class="btn btn-outline" id="probeRetryFailBtn">' + iconSvg('sync', 15) + '检测未接通</button>' +
          '<button type="button" class="btn btn-primary" id="probeRunAllBtn">' + iconSvg('pulse', 15) + '<span id="probeRunAllLabel">检测全部中转站</span></button>' +
        '</div>' +
      '</div>' +

      '<section class="probe-stats" aria-label="接通概览">' +
        '<div class="pstat">' +
          '<span class="pstat-ico teal" aria-hidden="true">' + iconSvg('check', 19) + '</span>' +
          '<div class="pstat-body">' +
            '<p class="pstat-num"><span id="probeStatOk">0</span><span class="un">个</span></p>' +
            '<p class="pstat-name">可接通</p>' +
            '<p class="pstat-sub" id="probeStatOkSub">暂无接通记录</p>' +
          '</div>' +
        '</div>' +
        '<div class="pstat">' +
          '<span class="pstat-ico coral" aria-hidden="true">' + iconSvg('alert', 19) + '</span>' +
          '<div class="pstat-body">' +
            '<p class="pstat-num"><span id="probeStatFail">0</span><span class="un">个</span></p>' +
            '<p class="pstat-name">不可接通</p>' +
            '<p class="pstat-sub" id="probeStatFailSub">暂无失败记录</p>' +
          '</div>' +
        '</div>' +
        '<div class="pstat">' +
          '<span class="pstat-ico amber" aria-hidden="true">' + iconSvg('clock', 19) + '</span>' +
          '<div class="pstat-body">' +
            '<p class="pstat-num"><span id="probeStatIdle">0</span><span class="un">个</span></p>' +
            '<p class="pstat-name">待检测</p>' +
            '<p class="pstat-sub" id="probeStatIdleSub">等待首次检测</p>' +
          '</div>' +
        '</div>' +
        '<div class="pstat">' +
          '<span class="pstat-ico blue" aria-hidden="true">' + iconSvg('pulse', 19) + '</span>' +
          '<div class="pstat-body">' +
            '<p class="pstat-num"><span id="probeStatLat">—</span><span class="un" id="probeStatLatUnit">ms</span></p>' +
            '<p class="pstat-name">平均延迟</p>' +
            '<p class="pstat-sub" id="probeStatLatSub">暂无延迟数据</p>' +
          '</div>' +
        '</div>' +
      '</section>' +

      '<section class="panel probe-panel" aria-label="中转站接通状态">' +
        '<div class="probe-panel-head">' +
          '<h2>中转站接通状态<small id="probeCountLabel">共 0 个中转站</small></h2>' +
          '<span class="probe-saved">' + iconSvg('lock', 13) + '密钥只在服务端使用 · 结果保存最近一次检测</span>' +
        '</div>' +
        '<div class="probe-toolbar">' +
          '<div class="tabs probe-tabs" id="probeTabs" role="group" aria-label="按接通状态筛选">' +
            '<button type="button" class="tab is-active" data-filter="all" aria-pressed="true">全部<span class="count" data-count="all">0</span></button>' +
            '<button type="button" class="tab" data-filter="ok" aria-pressed="false"><i class="pdot ok" aria-hidden="true"></i>可接通<span class="count" data-count="ok">0</span></button>' +
            '<button type="button" class="tab" data-filter="fail" aria-pressed="false"><i class="pdot fail" aria-hidden="true"></i>不可接通<span class="count" data-count="fail">0</span></button>' +
            '<button type="button" class="tab" data-filter="idle" aria-pressed="false"><i class="pdot idle" aria-hidden="true"></i>待检测<span class="count" data-count="idle">0</span></button>' +
            '<button type="button" class="tab" data-filter="missing" aria-pressed="false"><i class="pdot missing" aria-hidden="true"></i>缺配置<span class="count" data-count="missing">0</span></button>' +
          '</div>' +
          '<label class="search-box probe-search" for="probeSearch">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg>' +
            '<input type="search" id="probeSearch" placeholder="搜索名称、地址或密钥后缀" autocomplete="off" spellcheck="false">' +
          '</label>' +
        '</div>' +
        '<ul class="probe-list" id="probeList"></ul>' +
        '<div class="probe-empty" id="probeEmpty" hidden>' +
          '<strong id="probeEmptyTitle">没有匹配的中转站</strong>' +
          '<p id="probeEmptyText">换个关键词，或清除当前筛选条件。</p>' +
          '<button type="button" id="probeEmptyBtn">清除筛选</button>' +
        '</div>' +
      '</section>' +

      '<section class="panel history-panel" aria-label="历史接通性看板">' +
        '<div class="history-head">' +
          '<h2>历史接通性<small>按每次检测结果统计 · 接通率从高到低排名</small></h2>' +
          '<div class="seg history-seg" id="probeHistoryRange" role="group" aria-label="统计范围">' +
            '<button type="button" data-range="7" aria-pressed="false">近 7 天</button>' +
            '<button type="button" data-range="30" class="is-on" aria-pressed="true">近 30 天</button>' +
            '<button type="button" data-range="all" aria-pressed="false">全部</button>' +
          '</div>' +
        '</div>' +
        '<div class="history-meta">' +
          '<span id="probeHistorySummary">—</span>' +
          '<span class="history-champ" id="probeHistoryChamp" hidden>' + iconSvg('check', 13) +
            '最稳定 <strong id="probeChampName"></strong><em id="probeChampRate"></em>' +
          '</span>' +
        '</div>' +
        '<ol class="history-list" id="probeHistoryList"></ol>' +
        '<p class="history-empty" id="probeHistoryEmpty" hidden>该时间范围内还没有检测记录，跑一次「检测全部中转站」后这里会自动生成排名。</p>' +
        '<p class="history-note">每次测试（单条或批量）都会追加一条历史记录；缺配置与从未检测的中转站暂不参与排名。稳定性分级：接通率 ≥ 90% 为稳定，70%–89% 为良好，低于 70% 为不稳定。已归档记录保留历史数据并标记「已归档」，不参与「最稳定」评选。</p>' +
      '</section>' +

      '<section class="panel probe-guide" aria-label="检测说明">' +
        '<div class="panel-head"><h2>检测说明</h2></div>' +
        '<div class="guide-grid">' +
          '<div class="guide-item">' +
            '<span class="guide-ico teal" aria-hidden="true">' + iconSvg('pulse', 15) + '</span>' +
            '<div><strong>只读探活，不耗额度</strong><small>仅请求站方 /models 接口，验证域名可达、鉴权通过；不发送对话请求，不消耗对话额度。</small></div>' +
          '</div>' +
          '<div class="guide-item">' +
            '<span class="guide-ico blue" aria-hidden="true">' + iconSvg('sync', 15) + '</span>' +
            '<div><strong>OpenAI / Anthropic 双鉴权</strong><small>先用 Bearer 鉴权；遇到 401 / 403 / 404 时自动改用 x-api-key 再试一次，兼容两类中转站。</small></div>' +
          '</div>' +
          '<div class="guide-item">' +
            '<span class="guide-ico amber" aria-hidden="true">' + iconSvg('lock', 15) + '</span>' +
            '<div><strong>密钥不出服务器</strong><small>服务端解密后直接发起请求，明文密钥不下发到浏览器；页面只展示脱敏后缀与最近一次检测结果。</small></div>' +
          '</div>' +
        '</div>' +
      '</section>';

    function byId(id) { return document.getElementById(id); }
    var els = {
      tabs: byId('probeTabs'),
      list: byId('probeList'),
      empty: byId('probeEmpty'),
      emptyTitle: byId('probeEmptyTitle'),
      emptyText: byId('probeEmptyText'),
      emptyBtn: byId('probeEmptyBtn'),
      search: byId('probeSearch'),
      runAllBtn: byId('probeRunAllBtn'),
      runAllLabel: byId('probeRunAllLabel'),
      retryFailBtn: byId('probeRetryFailBtn'),
      historyRange: byId('probeHistoryRange'),
      historyList: byId('probeHistoryList'),
      historyEmpty: byId('probeHistoryEmpty'),
      historySummary: byId('probeHistorySummary'),
      historyChamp: byId('probeHistoryChamp'),
      champName: byId('probeChampName'),
      champRate: byId('probeChampRate')
    };

    /* ---------- 数据与状态口径 ---------- */
    function relayRecords() {
      var list = (typeof state !== 'undefined' && state && Array.isArray(state.records)) ? state.records : [];
      return list.filter(function (r) { return r && r.category === 'relay'; });
    }
    /* 非归档中转站（排除已用完 / 已放弃 / 已过期终态）：参与列表、概览、页签与批量检测 */
    function activeRelayRecords() {
      return relayRecords().filter(function (r) { return !isTerminalStatus(r.status); });
    }
    function findRelay(id) {
      var list = (typeof state !== 'undefined' && state && Array.isArray(state.records)) ? state.records : [];
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].id === id && list[i].category === 'relay') return list[i];
      }
      return null;
    }
    function missingInfo(r) {
      var noEndpoint = !r.endpoint;
      var noKey = !r.hasKey;
      if (!noEndpoint && !noKey) return null;
      if (noEndpoint && noKey) return { msg: '缺少接入地址与密钥' };
      if (noEndpoint) return { msg: '缺少接入地址' };
      return { msg: '缺少 API 密钥' };
    }
    /* 计数 / 筛选口径：检测中的记录暂算在检测前的分类；缺配置优先 */
    function bucketOf(r) {
      if (local.running[r.id]) return local.running[r.id];
      if (missingInfo(r)) return 'missing';
      if (r.probeStatus === 'ok' || r.probeStatus === 'fail') return r.probeStatus;
      return 'idle';
    }
    function statusOf(r) {
      if (local.running[r.id]) return 'running';
      return bucketOf(r);
    }
    function recordSignature(relays) {
      return (relays || activeRelayRecords()).map(function (r) {
        return r.id + ':' + (r.status || '') + ':' + (r.probeTestedAt || '') + ':' + (r.probeStatus || '') + ':' + (r.hasKey ? 'k' : '') + ':' + (r.endpoint ? 'e' : '');
      }).join('|');
    }
    function updateRecordFromServer(rec) {
      if (!rec || typeof state === 'undefined' || !state || !Array.isArray(state.records)) return;
      for (var i = 0; i < state.records.length; i++) {
        if (state.records[i].id === rec.id) {
          state.records[i] = Object.assign({}, rec, { apiKey: '' });
          return;
        }
      }
    }

    function resultMetaHtml(r) {
      if (r.probeStatus !== 'ok' && r.probeStatus !== 'fail') return '';
      var parts = [];
      parts.push(r.probeHttp === null || r.probeHttp === undefined || r.probeHttp === 0 ? '无响应' : 'HTTP ' + escHtml(r.probeHttp));
      if (r.probeLatencyMs !== null && r.probeLatencyMs !== undefined) {
        parts.push('延迟 <b class="latnum">' + escHtml(r.probeLatencyMs) + ' ms</b>');
      }
      var t = formatProbeTime(r.probeTestedAt);
      if (t) parts.push('检测于 ' + escHtml(t));
      return parts.join(' · ');
    }
    function resultText(r) {
      var st = statusOf(r);
      if (st === 'running') return '正在请求 /models 探活…';
      if (st === 'missing') return missingInfo(r).msg;
      if (st === 'ok' || st === 'fail') return probeResultText(r);
      return '尚未检测';
    }
    function resultMeta(r) {
      var st = statusOf(r);
      if (st === 'running') return '依次尝试 OpenAI / Anthropic 鉴权';
      if (st === 'missing') return '请先在台账中补全接入地址与密钥';
      if (st === 'ok' || st === 'fail') return resultMetaHtml(r);
      return '点击右侧「测试」开始探活';
    }

    /* ---------- 列表渲染 ---------- */
    function rowHtml(r) {
      var st = statusOf(r);
      var bucket = bucketOf(r);
      var keyHtml = r.keyMask
        ? '<span class="sep" aria-hidden="true"></span><span class="probe-key">' + escHtml(r.keyMask) + '</span>'
        : '';
      var disabled = local.batchBusy || st === 'running' || st === 'missing';
      var label = st === 'running' ? '检测中…' : (st === 'ok' || st === 'fail' ? '重测' : '测试');
      var titleAttr = st === 'missing' ? ' title="请先在台账中补全接入地址与密钥"' : '';
      var text = resultText(r);
      return '<li class="probe-row is-' + bucket + (st === 'running' ? ' is-running' : '') + '" data-probe-id="' + escHtml(r.id) + '">' +
        '<div class="probe-id">' +
          relayTileHtml(r, '') +
          '<div class="probe-id-text">' +
            '<div class="probe-name-row">' +
              '<strong class="probe-name" title="' + escHtml(r.name) + '">' + escHtml(r.name) + '</strong>' +
              '<span class="probe-pill ' + st + '"><i aria-hidden="true"></i>' + PILL[st] + '</span>' +
            '</div>' +
            '<div class="probe-sub">' +
              (r.endpoint
                ? '<span class="probe-endpoint" title="' + escHtml(r.endpoint) + '">' + escHtml(r.endpoint) + '</span>'
                : '<span class="probe-endpoint">未填写接入地址</span>') +
              keyHtml +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="probe-result">' +
          '<p class="probe-msg" title="' + escHtml(text) + '">' + escHtml(text) + '</p>' +
          '<p class="probe-meta">' + resultMeta(r) + '</p>' +
        '</div>' +
        '<div class="probe-side">' +
          '<button type="button" class="btn btn-outline probe-run" data-probe-run="' + escHtml(r.id) + '"' + (disabled ? ' disabled' : '') + titleAttr + '>' +
            iconSvg('pulse', 13) + label +
          '</button>' +
        '</div>' +
      '</li>';
    }

    function render() {
      var allRelays = relayRecords();
      var relays = activeRelayRecords();
      var c = { all: relays.length, ok: 0, fail: 0, idle: 0, missing: 0 };
      relays.forEach(function (r) { c[bucketOf(r)] += 1; });

      byId('probeStatOk').textContent = c.ok;
      byId('probeStatFail').textContent = c.fail;
      byId('probeStatIdle').textContent = c.idle;
      byId('probeStatOkSub').textContent = relays.length && c.ok ? '占全部 ' + Math.round(c.ok / relays.length * 100) + '%' : '暂无接通记录';

      var failRow = null;
      relays.forEach(function (r) { if (!failRow && bucketOf(r) === 'fail') failRow = r; });
      byId('probeStatFailSub').textContent = c.fail && failRow
        ? '最近：' + failRow.name + (failRow.probeHttp ? ' · HTTP ' + failRow.probeHttp : '')
        : '暂无失败记录';

      var idleSub = '等待首次检测';
      if (c.idle && c.missing) idleSub = '另 ' + c.missing + ' 个缺配置待补全';
      else if (!c.idle && c.missing) idleSub = c.missing + ' 个缺配置待补全';
      else if (!c.idle && !c.missing && relays.length) idleSub = '全部已检测';
      byId('probeStatIdleSub').textContent = idleSub;

      var okRows = relays.filter(function (r) { return bucketOf(r) === 'ok' && typeof r.probeLatencyMs === 'number'; });
      var avg = okRows.length ? Math.round(okRows.reduce(function (s, r) { return s + r.probeLatencyMs; }, 0) / okRows.length) : null;
      byId('probeStatLat').textContent = avg == null ? '—' : avg;
      byId('probeStatLatUnit').hidden = avg == null;
      byId('probeStatLatSub').textContent = okRows.length ? '基于 ' + okRows.length + ' 个可接通记录' : '暂无延迟数据';

      byId('probeCountLabel').textContent = '共 ' + relays.length + ' 个中转站';
      Array.prototype.forEach.call(els.tabs.querySelectorAll('.tab'), function (tab) {
        var key = tab.getAttribute('data-filter');
        var cnt = tab.querySelector('.count');
        if (cnt) cnt.textContent = c[key] == null ? 0 : c[key];
        var on = key === local.filter;
        tab.classList.toggle('is-active', on);
        tab.setAttribute('aria-pressed', on ? 'true' : 'false');
      });

      var testable = c.ok + c.fail + c.idle;
      els.runAllBtn.disabled = local.batchBusy || testable === 0;
      if (local.batchBusy) {
        els.runAllLabel.textContent = '检测中 ' + Math.min(local.batchDone + 1, local.batchTotal) + '/' + local.batchTotal + '…';
      } else {
        els.runAllLabel.textContent = '检测全部中转站';
      }
      els.retryFailBtn.disabled = local.batchBusy || c.fail === 0;

      var q = local.query.toLowerCase();
      var visible = relays.filter(function (r) {
        if (local.filter !== 'all' && bucketOf(r) !== local.filter) return false;
        if (!q) return true;
        var hay = [r.name, r.endpoint, r.keyMask, probeProtocolLabel(r.probeProtocol), r.probeMessage || '', PILL[bucketOf(r)]].join(' ').toLowerCase();
        return hay.indexOf(q) !== -1;
      });
      els.list.innerHTML = visible.map(rowHtml).join('');
      els.list.hidden = visible.length === 0;
      if (!visible.length) {
        els.empty.hidden = false;
        if (!allRelays.length) {
          els.emptyTitle.textContent = '还没有中转站记录';
          els.emptyText.textContent = '先在订阅明细中新增中转站记录（填写接入地址与 API 密钥），这里会自动读取，无需重复填写。';
          els.emptyBtn.textContent = '新增中转站记录';
          els.emptyBtn.setAttribute('data-probe-empty-action', 'add');
        } else if (!relays.length) {
          els.emptyTitle.textContent = '中转站全部已归档';
          els.emptyText.textContent = '已归档（已用完 / 已放弃 / 已过期）的记录不参与接通测试；如需继续检测，请先在订阅明细中恢复为进行中的状态。历史检测数据仍保留在下方看板。';
          els.emptyBtn.textContent = '前往订阅明细';
          els.emptyBtn.setAttribute('data-probe-empty-action', 'ledger');
        } else {
          els.emptyTitle.textContent = '没有匹配的中转站';
          els.emptyText.textContent = '换个关键词，或清除当前筛选条件。';
          els.emptyBtn.textContent = '清除筛选';
          els.emptyBtn.setAttribute('data-probe-empty-action', 'reset');
        }
      } else {
        els.empty.hidden = true;
      }

      var sig = recordSignature(relays);
      if (sig !== local.lastSig) {
        local.lastSig = sig;
        local.historyLoaded = false;
      }
      renderHistory(allRelays);
      if (!local.historyLoaded && !local.historyLoading && !pageEl.hidden &&
          typeof currentUser !== 'undefined' && currentUser) {
        fetchHistory();
      }
    }

    /* ---------- 历史接通性看板 ---------- */
    function tierOf(rate) {
      if (rate >= 90) return { key: 'stable', label: '稳定' };
      if (rate >= 70) return { key: 'good', label: '良好' };
      return { key: 'weak', label: '不稳定' };
    }
    function cellHtml(h) {
      var when = formatProbeTime(h.testedAt) || '—';
      var lat = h.latencyMs === null || h.latencyMs === undefined ? '' : ' · ' + h.latencyMs + ' ms';
      return '<i class="hcell ' + (h.ok ? 'ok' : 'fail') + '" title="' + escHtml(when + ' · ' + (h.ok ? '可接通' : '不可接通') + lat) + '"></i>';
    }
    function rangeLabel() {
      return local.historyRange === '7' ? '近 7 天' : local.historyRange === '30' ? '近 30 天' : '全部';
    }
    function renderHistory(relays) {
      var list = relays || relayRecords();
      var map = {};
      list.forEach(function (r) { map[r.id] = r; });
      var label = rangeLabel();

      if (!local.historyLoaded) {
        els.historySummary.textContent = label + ' · 读取中…';
        els.historyEmpty.hidden = false;
        els.historyEmpty.textContent = '正在读取历史接通记录…';
        els.historyList.hidden = true;
        els.historyList.innerHTML = '';
        els.historyChamp.hidden = true;
        return;
      }

      var stats = [];
      local.boards.forEach(function (b) {
        var rec = map[b.id];
        var total = Number(b.total) || 0;
        if (!rec || !total) return;
        var ok = Number(b.ok) || 0;
        stats.push({
          r: rec, board: b, total: total, ok: ok,
          rate: ok / total * 100,
          avg: b.avgLatencyMs == null ? 0 : Number(b.avgLatencyMs)
        });
      });
      stats.sort(function (a, b) {
        return (b.rate - a.rate) || (a.avg - b.avg) || String(a.r.name).localeCompare(String(b.r.name), 'zh-CN');
      });

      var totalTests = stats.reduce(function (s, x) { return s + x.total; }, 0);
      els.historySummary.textContent = stats.length
        ? label + ' · ' + stats.length + ' 个中转站有检测记录 · 共 ' + totalTests + ' 次检测'
        : label + (local.historyError ? ' · 读取失败' : ' · 暂无检测记录');
      /* 「最稳定」冠军只从非归档中转站中取；若只有归档记录有检测历史则不显示冠军 */
      var champPool = stats.filter(function (s) { return !isTerminalStatus(s.r.status); });
      if (champPool.length) {
        var top = champPool[0];
        els.historyChamp.hidden = false;
        els.champName.textContent = top.r.name;
        els.champRate.textContent = top.rate.toFixed(1) + '%';
      } else {
        els.historyChamp.hidden = true;
      }
      els.historyEmpty.hidden = stats.length > 0;
      els.historyList.hidden = stats.length === 0;
      if (!stats.length) {
        els.historyEmpty.textContent = local.historyError
          ? '读取历史接通记录失败，请检查网络或稍后点击上方时间范围重试。'
          : '该时间范围内还没有检测记录，跑一次「检测全部中转站」后这里会自动生成排名。';
      }

      els.historyList.innerHTML = stats.map(function (s, i) {
        var tier = tierOf(s.rate);
        var archived = isTerminalStatus(s.r.status);
        var statusLabel = (typeof STATUS !== 'undefined' && STATUS[s.r.status]) ? STATUS[s.r.status].label : '已归档';
        var archBadge = archived
          ? '<span class="hist-arch" title="已归档（' + escHtml(statusLabel) + '）· 不参与接通测试，仅保留历史检测数据">已归档</span>'
          : '';
        var recent = (Array.isArray(s.board.recent) ? s.board.recent : []).slice(-12);
        var strip = recent.map(cellHtml).join('');
        return '<li class="hist-row tier-' + tier.key + (archived ? ' is-archived' : '') + (!archived && i === 0 ? ' is-top' : '') + '" data-hist-id="' + escHtml(s.r.id) + '">' +
          '<span class="hist-rank" aria-hidden="true">' + (i + 1) + '</span>' +
          relayTileHtml(s.r, 'sm') +
          '<div class="hist-info">' +
            '<div class="hist-name-row">' +
              '<strong class="hist-name" title="' + escHtml(s.r.name) + '">' + escHtml(s.r.name) + '</strong>' +
              '<span class="hist-tier ' + tier.key + '">' + tier.label + '</span>' +
              archBadge +
            '</div>' +
            '<p class="hist-sub">均延迟 ' + escHtml(s.avg) + ' ms · ' + s.total + ' 次检测</p>' +
          '</div>' +
          '<div class="hist-meter">' +
            '<div class="hist-meter-top">' +
              '<span class="hist-rate">' + s.rate.toFixed(1) + '<small>%</small></span>' +
              '<span class="hist-frac">' + s.ok + ' / ' + s.total + ' 次接通</span>' +
            '</div>' +
            '<div class="hist-bar" role="img" aria-label="接通率 ' + s.rate.toFixed(1) + '%"><i style="transform:scaleX(' + (s.rate / 100).toFixed(4) + ')"></i></div>' +
          '</div>' +
          '<div class="hist-recent">' +
            '<span class="hist-recent-label">最近 ' + recent.length + ' 次</span>' +
            '<span class="hist-strip">' + strip + '</span>' +
          '</div>' +
        '</li>';
      }).join('');
    }

    function syncRangeButtons() {
      Array.prototype.forEach.call(els.historyRange.querySelectorAll('button[data-range]'), function (b) {
        var on = b.getAttribute('data-range') === local.historyRange;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }

    function fetchHistory() {
      if (typeof currentUser === 'undefined' || !currentUser) return Promise.resolve(false);
      var seq = ++local.historySeq;
      local.historyLoading = true;
      local.historyLoaded = false;
      local.historyError = false;
      local.boards = [];
      renderHistory();
      return NL.apiRequest('probe.php', { query: { range: local.historyRange } })
        .then(function (data) {
          if (seq !== local.historySeq) return false;
          local.boards = Array.isArray(data.boards) ? data.boards : [];
          local.historyLoaded = true;
          local.historyLoading = false;
          local.historyError = false;
          local.historyErrShown = false;
          local.lastSig = recordSignature();
          renderHistory();
          return true;
        })
        .catch(function (err) {
          if (seq === local.historySeq) {
            local.historyLoading = false;
            local.historyLoaded = true; /* 避免每次渲染反复重试同一失败请求 */
            local.historyError = true;
            local.boards = [];
            if (!local.historyErrShown) {
              local.historyErrShown = true;
              NL.showToast('读取历史接通记录失败：' + err.message, 'error');
            }
            renderHistory();
          }
          return false;
        });
    }

    /* ---------- 检测执行 ---------- */
    function runRecord(id, opts) {
      var o = opts || {};
      var rec = findRelay(id);
      if (!rec || isTerminalStatus(rec.status) || missingInfo(rec) || local.running[id]) return Promise.resolve(null);
      var prev = bucketOf(rec);
      local.running[id] = prev;
      render();
      return NL.apiRequest('probe.php', { body: { action: 'run', id: id } })
        .then(function (data) {
          delete local.running[id];
          updateRecordFromServer(data.record || null);
          if (typeof renderListOnly === 'function') renderListOnly();
          var result = data.result || {};
          if (!o.silent) {
            if (result.status === 'ok') {
              NL.showToast('「' + rec.name + '」已接通' + (result.latencyMs != null ? '（' + result.latencyMs + ' ms）' : ''), 'success');
            } else {
              NL.showToast('「' + rec.name + '」无法接通：' + (result.message || '未知错误'), 'error');
            }
          }
          return fetchHistory().then(function () {
            render();
            return result;
          });
        })
        .catch(function (err) {
          delete local.running[id];
          render();
          if (!o.silent) NL.showToast('检测「' + rec.name + '」失败：' + err.message, 'error');
          throw err;
        });
    }

    function runBatch(ids) {
      if (local.batchBusy) return;
      var targets = ids.filter(function (id) {
        var r = findRelay(id);
        return r && !isTerminalStatus(r.status) && !missingInfo(r) && !local.running[id];
      });
      if (!targets.length) return;
      local.batchBusy = true;
      local.batchDone = 0;
      local.batchTotal = targets.length;
      render();
      var requestErrors = 0;
      var chain = Promise.resolve();
      targets.forEach(function (id) {
        chain = chain.then(function () {
          var cur = findRelay(id);
          if (!cur || isTerminalStatus(cur.status)) {
            local.batchDone += 1;
            render();
            return;
          }
          return runRecord(id, { silent: true })
            .catch(function () { requestErrors += 1; })
            .then(function () {
              local.batchDone += 1;
              render();
            });
        });
      });
      chain.then(function () {
        local.batchBusy = false;
        render();
        var relays = activeRelayRecords();
        var ok = 0, fail = 0, idle = 0;
        relays.forEach(function (r) {
          var b = bucketOf(r);
          if (b === 'ok') ok += 1;
          else if (b === 'fail') fail += 1;
          else if (b === 'idle') idle += 1;
        });
        var msg = '检测完成：' + ok + ' 个可接通 · ' + fail + ' 个不可接通' +
          (idle ? ' · ' + idle + ' 个待检测' : '') +
          (requestErrors ? '（' + requestErrors + ' 条请求异常）' : '');
        NL.showToast(msg, requestErrors || fail ? 'info' : 'success');
      });
    }

    /* ---------- 事件 ---------- */
    els.tabs.addEventListener('click', function (event) {
      var tab = event.target.closest('.tab');
      if (!tab) return;
      local.filter = tab.getAttribute('data-filter') || 'all';
      render();
    });
    els.search.addEventListener('input', function () {
      local.query = els.search.value.trim();
      render();
    });
    els.list.addEventListener('click', function (event) {
      var btn = event.target.closest('[data-probe-run]');
      if (!btn || btn.disabled) return;
      runRecord(btn.getAttribute('data-probe-run'), { silent: false }).catch(function () { /* 已提示 */ });
    });
    els.emptyBtn.addEventListener('click', function () {
      var emptyAction = els.emptyBtn.getAttribute('data-probe-empty-action');
      if (emptyAction === 'add') {
        if (typeof openRecordDialog === 'function') openRecordDialog(null);
        return;
      }
      if (emptyAction === 'ledger') {
        if (NL.shell && typeof NL.shell.go === 'function') NL.shell.go('ledger');
        else window.location.hash = '#/ledger';
        return;
      }
      local.filter = 'all';
      local.query = '';
      els.search.value = '';
      render();
    });
    els.runAllBtn.addEventListener('click', function () {
      runBatch(activeRelayRecords().filter(function (r) { return !missingInfo(r); }).map(function (r) { return r.id; }));
    });
    els.retryFailBtn.addEventListener('click', function () {
      runBatch(activeRelayRecords().filter(function (r) { return bucketOf(r) === 'fail'; }).map(function (r) { return r.id; }));
    });
    els.historyRange.addEventListener('click', function (event) {
      var btn = event.target.closest('button[data-range]');
      if (!btn) return;
      var next = btn.getAttribute('data-range') || '30';
      if (next === local.historyRange) return;
      local.historyRange = next;
      syncRangeButtons();
      fetchHistory();
    });

    function onShow() {
      render();
      if (!local.historyLoading && typeof currentUser !== 'undefined' && currentUser) fetchHistory();
    }

    NL.probe = {
      render: render,
      onShow: onShow,
      refresh: onShow
    };
  });
})();
