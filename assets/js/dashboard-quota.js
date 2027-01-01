/* =========================================================
   Nest台账 · dashboard-quota.js
   工作台「额度总览」模块（2026-12-21）：
   - 原「额度卡余额」把不同计量单位的数直接相加；现按计量类型拆 5 桶：
     Token 额度 / 金额余额 / 积分余额 / 按次额度 / 周期额度
   - 仅统计未终结的中转站记录（使用中 / 待测 / 待使用 / 待充值）；
     已用完 / 已放弃 / 已过期不计入；未填余额的不进桶
   - 每桶：合计、已用 % 与基准（全部有基准时）、服务构成条、逐服务余额
     （按余额降序，默认前 3 个，可展开其余）；免费 / 待充值直接标注
   - 「按用量类型 / 按服务」两种视图，按服务视图逐条核对
   - 面板底部保留原 3 项摘要：累计充值 / 30 天内续费 / 记录总数（口径不变）
   纯前端派生自 state.records，不改接口与数据库。
   通过 NestLedgerModules 挂接，暴露 window.NestLedgerDashboardQuota / NL.dashboardQuota。
   ========================================================= */
(function () {
  'use strict';

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function (NL) {
    var host = document.getElementById('qoPanel');
    if (!host) return;
    if (host.getAttribute('data-qo-ready') === '1') return;
    host.setAttribute('data-qo-ready', '1');

    var esc = NL.esc;

    /* =====================================================
       常量与本地状态
       ===================================================== */
    var TYPE_ORDER = ['token', 'money', 'credits', 'percall', 'quota'];
    var TYPES = {
      token: { label: 'Token 额度', icon: 'token' },
      money: { label: '金额余额', icon: 'wallet' },
      credits: { label: '积分余额', icon: 'sparkle' },
      percall: { label: '按次额度', icon: 'clock' },
      quota: { label: '周期额度', icon: 'repeat' }
    };
    var ROW_LIMIT = 3;
    var RULES_TIP = '仅统计未终结的中转站记录（使用中 / 待测 / 待使用 / 待充值），已用完 / 已放弃 / 已过期不计入；'
      + '按计量单位分为 Token、金额、积分、按次、周期额度五类，不再混加；周期额度随周期重置、不结转，单独一桶。';
    var local = { view: 'type', expanded: {} };

    /* =====================================================
       格式化（Token 紧凑显示带千分位；金额 / 积分沿用全站口径）
       ===================================================== */
    function round4(n) { return Math.round((Number(n) + Number.EPSILON) * 10000) / 10000; }
    function trimNum(n) {
      var s = String(round4(n));
      return s.indexOf('.') === -1 ? s : s.replace(/\.?0+$/, '');
    }
    function commas(str) { return String(str).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
    function tokenCompact(n) {
      var v = Number(n) || 0;
      if (v >= 1e8) return commas(trimNum(v / 1e8)) + ' 亿';
      if (v >= 1e4) return commas(trimNum(v / 1e4)) + ' 万';
      return commas(trimNum(v));
    }
    function tokenParts(n) {
      var v = Number(n) || 0;
      if (v >= 1e8) return { num: commas(trimNum(v / 1e8)), unit: '亿 Token' };
      if (v >= 1e4) return { num: commas(trimNum(v / 1e4)), unit: '万 Token' };
      return { num: commas(trimNum(v)), unit: 'Token' };
    }

    /* =====================================================
       派生口径
       ===================================================== */
    /* 单条中转站记录归入哪个额度桶；非中转站 / 无形态返回 null */
    function bucketOf(r) {
      if (!r || r.category !== 'relay') return null;
      if (relayPayModeOf(r) === 'free') {
        var u = freeUnitKey(r.quotaUnit);
        if (u === 'token') return 'token';
        if (u === 'credits') return 'credits';
        return 'money';
      }
      if (r.usageType === 'token') return 'token';
      if (r.usageType === 'percall') return 'percall';
      if (r.usageType === 'quota') return 'quota';
      if (r.usageType === 'balance') return r.quotaUnit === 'credits' ? 'credits' : 'money';
      return null;
    }
    function rowValue(type, r) {
      var n = Number(r.quotaBalance) || 0;
      if (type === 'token') return tokenCompact(n);
      if (type === 'money') return '¥' + formatQuotaMoney(n);
      if (type === 'credits') return formatQuotaValue(n);
      if (type === 'percall') return formatQuotaValue(n) + ' 次';
      return '¥' + formatQuotaMoney(n);
    }
    function baseText(type, n) {
      if (type === 'token') return tokenCompact(n);
      if (type === 'money' || type === 'quota') return '¥' + formatQuotaMoney(n);
      if (type === 'percall') return formatQuotaValue(n) + ' 次';
      return formatQuotaValue(n);
    }
    function bigValueHtml(type, total) {
      if (type === 'token') {
        var b = tokenParts(total);
        return '<span class="qo-num">' + esc(b.num) + '</span><span class="qo-unit qo-gap">' + esc(b.unit) + '</span>';
      }
      if (type === 'money' || type === 'quota') return '<span class="qo-cur">¥</span><span class="qo-num">' + esc(formatQuotaMoney(total)) + '</span>';
      if (type === 'credits') return '<span class="qo-num">' + esc(formatQuotaValue(total)) + '</span><span class="qo-unit qo-gap">积分</span>';
      return '<span class="qo-num">' + esc(formatQuotaValue(total)) + '</span><span class="qo-unit qo-gap">次</span>';
    }
    function qsAmtHtml(type, r) {
      var n = Number(r.quotaBalance) || 0;
      if (type === 'token') return '<strong>' + esc(tokenCompact(n)) + '</strong><small>Token</small>';
      if (type === 'money' || type === 'quota') return '<strong>¥' + esc(formatQuotaMoney(n)) + '</strong>';
      if (type === 'credits') return '<strong>' + esc(formatQuotaValue(n)) + '</strong><small>积分</small>';
      return '<strong>' + esc(formatQuotaValue(n)) + '</strong><small>次</small>';
    }
    function modeLabel(r) {
      var mode = relayPayModeOf(r);
      if (mode === 'free') return '免费试用 · ' + freeUnitMetaOf(r).modeLabel;
      if (mode === 'payg') return '按量充值';
      var cycle = RELAY_CYCLES[relayCycleKey(r.billing)];
      return (cycle ? cycle.label : '周期订阅') + ' · ' + RELAY_PAY_MODES.sub.label;
    }

    /* =====================================================
       分桶卡片
       ===================================================== */
    function bucketNoteHtml(type, list) {
      var baseSum = 0, baseBalSum = 0, withBase = 0, missing = 0, low = 0;
      list.forEach(function (r) {
        if (r.status === 'low') low++;
        if (r.quotaBase != null && Number(r.quotaBase) > 0) {
          var b = Number(r.quotaBase);
          baseSum += b;
          baseBalSum += Math.max(0, Math.min(Number(r.quotaBalance) || 0, b));
          withBase++;
        } else {
          missing++;
        }
      });
      var parts = [];
      if (withBase > 0) {
        var pct = Math.round(Math.min(1, Math.max(0, (baseSum - baseBalSum) / baseSum)) * 100);
        if (!missing) parts.push('已用 ' + pct + '%');
        else parts.push('基准 ' + baseText(type, baseSum));
      }
      if (missing > 0) parts.push(missing + ' 项未设基准');
      var text = parts.join(' · ') || '未设基准';
      var html = esc(text);
      if (low > 0) html += ' · <span class="qo-warn">' + low + ' 个待充值</span>';
      return { text: text + (low ? ' · ' + low + ' 个待充值' : ''), html: html };
    }

    function svcRowHtml(type, r, idx) {
      var mini = '';
      if (relayPayModeOf(r) === 'free') mini += '<em class="qo-mini">免费</em>';
      if (r.status === 'low') mini += '<em class="qo-mini warn">待充值</em>';
      var op = [1, 0.74, 0.54, 0.4][Math.min(idx, 3)];
      var n = Number(r.quotaBalance) || 0;
      var tip = r.name + ' · ' + TYPES[type].label + ' · 剩余 ' + rowValue(type, r);
      if (r.quotaBase != null && Number(r.quotaBase) > 0) {
        var b = Number(r.quotaBase);
        var pct = Math.round(Math.min(1, Math.max(0, (b - Math.min(n, b)) / b)) * 100);
        tip += ' · 已用 ' + pct + '%';
      } else {
        tip += ' · 未设基准';
      }
      return '<div class="qo-svc-row" title="' + esc(tip) + '">' +
        '<i class="qo-dot" style="opacity:' + op + '" aria-hidden="true"></i>' +
        '<span class="qo-svc-main"><span class="qo-svc-name">' + esc(r.name) + '</span>' + mini + '</span>' +
        '<span class="qo-svc-val">' + esc(rowValue(type, r)) + '</span>' +
      '</div>';
    }

    function bucketCardHtml(type, list) {
      var meta = TYPES[type];
      var total = list.reduce(function (s, r) { return s + Math.max(0, Number(r.quotaBalance) || 0); }, 0);
      var note = bucketNoteHtml(type, list);
      var open = !!local.expanded[type];
      var shown = open ? list : list.slice(0, ROW_LIMIT);
      var rest = list.length - ROW_LIMIT;
      var segs = list.map(function (r, i) {
        var op = [1, 0.74, 0.54, 0.4][Math.min(i, 3)];
        return '<i style="flex:' + Math.max(0.001, Number(r.quotaBalance) || 0) + ' 1 0;opacity:' + op + '"></i>';
      }).join('');
      var rows = shown.map(function (r, i) { return svcRowHtml(type, r, i); }).join('');
      var more = rest > 0
        ? '<button type="button" class="qo-more' + (open ? ' is-open' : '') + '" data-more-btn="' + type + '" aria-expanded="' + (open ? 'true' : 'false') + '">' +
            (open ? '收起服务明细' : '展开其余 ' + rest + ' 个服务') + NL.icon('chev-d', 11) +
          '</button>'
        : '';
      return '<article class="qo-card" data-type="' + type + '" title="' + esc(meta.label + '：' + note.text) + '">' +
        '<div class="qo-card-head">' +
          '<span class="qo-card-ico" aria-hidden="true">' + NL.icon(meta.icon, 14) + '</span>' +
          '<span class="qo-card-label">' + esc(meta.label) + '</span>' +
          '<span class="qo-card-count">' + list.length + ' 个</span>' +
        '</div>' +
        '<div class="qo-val">' + bigValueHtml(type, total) + '</div>' +
        '<p class="qo-note">' + note.html + '</p>' +
        '<div class="qo-bar" aria-hidden="true">' + segs + '</div>' +
        '<div class="qo-svc">' + rows + more + '</div>' +
      '</article>';
    }

    /* =====================================================
       按服务视图
       ===================================================== */
    function qsRowHtml(r, type) {
      var st = STATUS[r.status] || STATUS.testing;
      var bal = Math.max(0, Number(r.quotaBalance) || 0);
      var meter;
      if (r.quotaBase != null && Number(r.quotaBase) > 0) {
        var b = Number(r.quotaBase);
        var pct = Math.round(Math.min(1, Math.max(0, (b - Math.min(bal, b)) / b)) * 100);
        meter = '<div class="meter" role="img" aria-label="已用 ' + pct + '%"><i style="width:' + pct + '%"></i></div>' +
          '<span class="qs-mmeta">基准 ' + esc(baseText(type, b)) + ' · 已用 ' + pct + '%</span>';
      } else {
        meter = '<span class="qs-nobase">未设基准</span>';
      }
      return '<div class="qs-row" data-type="' + type + '">' +
        '<div class="qs-svc"><span class="tile" style="background:' + esc(tileColorFor(r)) + '" aria-hidden="true">' + esc(monogramFor(r.name)) + '</span>' +
          '<span class="qs-nametxt"><strong>' + esc(r.name) + '</strong><small>' + esc(modeLabel(r)) + '</small></span></div>' +
        '<div class="qs-type"><span class="qs-typetag"><i aria-hidden="true"></i>' + esc(TYPES[type].label) + '</span></div>' +
        '<div class="qs-amt">' + qsAmtHtml(type, r) + '</div>' +
        '<div class="qs-metercell">' + meter + '</div>' +
        '<div class="qs-stat"><span class="status-pill st-' + esc(r.status) + '"><i class="dot" aria-hidden="true"></i>' + esc(st.label) + '</span></div>' +
      '</div>';
    }

    function emptyStateHtml(noRelay) {
      var chips = TYPE_ORDER.map(function (t) {
        return '<span class="qo-etype" data-type="' + t + '">' + esc(TYPES[t].label) + '</span>';
      }).join('');
      return '<div class="qo-empty">' +
        '<span class="qo-empty-ico" aria-hidden="true">' + NL.icon('layers', 22) + '</span>' +
        '<strong>' + (noRelay ? '还没有可统计的额度卡' : '暂无可统计的有效额度') + '</strong>' +
        '<p>' + (noRelay ? '新增中转站记录并填写余额或额度后，会按用量类型自动分桶统计，不再把它们相加成一个数字。' : '现有中转站记录尚未填写余额 / 额度，或均已用完、放弃、过期。') + '</p>' +
        '<div class="qo-etypes">' + chips + '</div>' +
        '<div class="qo-empty-acts">' +
          '<button type="button" class="btn btn-primary" data-quick="add">' + NL.icon('plus', 15) + '新增记录</button>' +
          '<button type="button" class="btn btn-ghost" data-quick="import">' + NL.icon('upload', 15) + '导入 JSON 备份</button>' +
        '</div>' +
      '</div>';
    }

    /* =====================================================
       底部 3 项摘要（累计充值 / 30 天内续费 / 记录总数，原口径）
       ===================================================== */
    function summaryStats(records) {
      var rs = rechargeSummary(records);
      var rechargeTotal = rs.total, rechargeCount = rs.count, latest = rs.latest;
      var today = startOfToday();
      var dueList = [];
      records.forEach(function (r) {
        if (isTerminalStatus(r.status)) return;
        var d = parseLocalDate(r.nextDate);
        if (!d) return;
        var diff = Math.round((d - today) / 86400000);
        if (diff < 0 || diff > 30) return;
        var hasPrice = r.price !== null && r.price !== undefined && r.billing !== 'free' && r.billing !== 'payg';
        dueList.push({
          diff: diff,
          amount: hasPrice ? cnyFrom(r.price, r.currency) : 0,
          month: d.getMonth() + 1,
          day: d.getDate()
        });
      });
      dueList.sort(function (a, b) { return a.diff - b.diff; });
      var dueTotal = dueList.reduce(function (sum, x) { return sum + x.amount; }, 0);
      var subCount = records.filter(function (r) { return r.category === 'subscription'; }).length;
      return {
        rechargeTotal: rechargeTotal,
        rechargeCount: rechargeCount,
        rechargeText: rechargeSummaryText(rs),
        latest: latest,
        dueCount: dueList.length,
        dueTotal: dueTotal,
        nearest: dueList[0] || null,
        total: records.length,
        subCount: subCount,
        relayCount: records.length - subCount
      };
    }

    function renderFoot(records) {
      var s = summaryStats(records);
      var rcSub = s.rechargeText || '暂无充值记录';
      var dueSub = s.dueCount
        ? '合计 ¥' + formatNumber(s.dueTotal, true) + ' · 最近 ' + s.nearest.month + '月' + s.nearest.day + '日'
        : '近 30 天没有续费';
      var totalSub = s.total ? '官方订阅 ' + s.subCount + ' · 中转站 ' + s.relayCount : '还没有记录';
      return '<div class="qo-foot">' +
        '<div class="qo-fitem" title="汇总全部记录「充值记录」里的充值金额；按量充值创建时填写的参考充值金额（该记录未记充值明细时）也计入">' +
          '<span class="qo-flabel">累计充值</span>' +
          '<div class="qo-fval"><span class="cur">¥</span>' + esc(formatNumber(s.rechargeTotal, true)) + '</div>' +
          '<span class="qo-fsub">' + esc(rcSub) + '</span>' +
        '</div>' +
        '<div class="qo-fitem" title="未结束的记录中续费日落在未来 30 天内的项数；合计按各记录当前周期金额折人民币（按量与免费不计）">' +
          '<span class="qo-flabel">30 天内续费</span>' +
          '<div class="qo-fval">' + s.dueCount + '<span class="un">项</span></div>' +
          '<span class="qo-fsub">' + esc(dueSub) + '</span>' +
        '</div>' +
        '<div class="qo-fitem" title="全部记录数，以及官方订阅与中转站的构成">' +
          '<span class="qo-flabel">记录总数</span>' +
          '<div class="qo-fval">' + s.total + '<span class="un">条</span></div>' +
          '<span class="qo-fsub">' + esc(totalSub) + '</span>' +
        '</div>' +
      '</div>';
    }

    /* =====================================================
       整面板渲染
       ===================================================== */
    function render() {
      var records = (state && Array.isArray(state.records)) ? state.records : [];
      var relays = records.filter(function (r) { return r.category === 'relay'; });
      var live = relays.filter(function (r) { return !isTerminalStatus(r.status); });
      var buckets = {};
      TYPE_ORDER.forEach(function (t) { buckets[t] = []; });
      live.forEach(function (r) {
        var t = bucketOf(r);
        if (!t) return;
        if (r.quotaBalance === null || r.quotaBalance === undefined || !isFinite(Number(r.quotaBalance))) return;
        buckets[t].push(r);
      });
      TYPE_ORDER.forEach(function (t) {
        buckets[t].sort(function (a, b) { return (Number(b.quotaBalance) || 0) - (Number(a.quotaBalance) || 0); });
      });
      var activeTypes = TYPE_ORDER.filter(function (t) { return buckets[t].length > 0; });
      var serviceTotal = activeTypes.reduce(function (n, t) { return n + buckets[t].length; }, 0);
      var excluded = relays.length - live.length;
      var sub;
      if (!relays.length) sub = '尚未添加中转站额度卡';
      else if (!serviceTotal) sub = relays.length + ' 个中转站 · 暂无可统计的有效额度';
      else sub = serviceTotal + ' 张有效额度卡' + (excluded > 0 ? '（' + excluded + ' 条已终结未计入）' : '') + ' · 按用量类型分 ' + activeTypes.length + ' 类统计';

      if (!serviceTotal) local.view = 'type';
      var view = local.view === 'service' && serviceTotal > 0 ? 'service' : 'type';

      var head = '<div class="qo-head">' +
        '<div class="qo-titlewrap">' +
          '<span class="qo-ico" aria-hidden="true">' + NL.icon('layers', 17) + '</span>' +
          '<div class="qo-title">' +
            '<h2>额度总览<span class="qo-info" role="img" tabindex="0" title="' + esc(RULES_TIP) + '" aria-label="统计口径说明">' + NL.icon('info', 13) + '</span></h2>' +
            '<p>' + esc(sub) + '</p>' +
          '</div>' +
        '</div>' +
        '<div class="qo-head-right">' +
          '<div class="seg qo-viewseg" role="group" aria-label="额度展示方式">' +
            '<button type="button" data-view-btn="type" class="' + (view === 'type' ? 'is-on' : '') + '" aria-pressed="' + (view === 'type') + '"' + (serviceTotal ? '' : ' disabled') + '>按用量类型</button>' +
            '<button type="button" data-view-btn="service" class="' + (view === 'service' ? 'is-on' : '') + '" aria-pressed="' + (view === 'service') + '"' + (serviceTotal ? '' : ' disabled') + '>按服务</button>' +
          '</div>' +
        '</div>' +
      '</div>';

      var body;
      if (!serviceTotal) {
        body = emptyStateHtml(!relays.length);
      } else if (view === 'service') {
        var rows = [];
        activeTypes.forEach(function (t) {
          buckets[t].forEach(function (r) { rows.push(qsRowHtml(r, t)); });
        });
        body = '<div class="qs-table" aria-label="按服务列出的额度卡">' +
          '<div class="qs-head"><span>服务</span><span>用量类型</span><span>当前剩余</span><span>基准与已用</span><span>状态</span></div>' +
          rows.join('') +
        '</div>';
      } else {
        var cards = activeTypes.map(function (t) { return bucketCardHtml(t, buckets[t]); }).join('');
        var missingTypes = TYPE_ORDER.filter(function (t) { return !buckets[t].length; });
        body = '<div class="qo-grid" data-count="' + activeTypes.length + '">' + cards + '</div>' +
          (missingTypes.length ? '<p class="qo-unused">暂未使用的类型：' + missingTypes.map(function (t) { return TYPES[t].label; }).join(' / ') + '</p>' : '');
      }

      host.innerHTML = head + body + renderFoot(records);
    }

    /* =====================================================
       交互：切换视图 / 展开服务明细（事件委托，重绘后不丢焦点）
       ===================================================== */
    function focusIn(sel) {
      var el = host.querySelector(sel);
      if (!el || typeof el.focus !== 'function') return;
      try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
    }

    host.addEventListener('click', function (event) {
      var viewBtn = event.target.closest('[data-view-btn]');
      if (viewBtn && host.contains(viewBtn) && !viewBtn.disabled) {
        var next = viewBtn.getAttribute('data-view-btn');
        if (!next || next === local.view) return;
        local.view = next;
        render();
        focusIn('[data-view-btn="' + next + '"]');
        return;
      }
      var moreBtn = event.target.closest('[data-more-btn]');
      if (moreBtn && host.contains(moreBtn)) {
        var type = moreBtn.getAttribute('data-more-btn');
        if (!type || !TYPES[type]) return;
        if (local.expanded[type]) delete local.expanded[type];
        else local.expanded[type] = true;
        render();
        focusIn('[data-more-btn="' + type + '"]');
      }
    });

    var api = { render: render };
    window.NestLedgerDashboardQuota = api;
    NL.dashboardQuota = api;

    render();
  });
})();
