/* =========================================================
   Nest-API · landing-tools.js
   官网第五屏（新）：日历与备份 —— 到期不靠记，换机不丢账
   插在 #lpProbe（接通测试）之后：
   - 左：订阅日历可交互原型
     新增日（createdAt）与到期日（nextDate）落在同一张月历；
     切月 / 回到今天 / 全部·官方订阅·中转站筛选；点日期看当天明细；
     7 天内到期高亮，已结束弱化；同日到期排在新增前，单格最多 2 条 +「+N」。
   - 右：导入导出可交互原型
     导出 JSON 备份（模拟生成文件名与记录数）；选择备份文件后合并导入 / 覆盖恢复，
     显示差异预览、执行状态与当前台账条数；可重置演示。
   全部为虚构数据，纯前端本地模拟，不发起任何网络请求。
   ========================================================= */
(function () {
  'use strict';

  var IC_PREV = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14.5 6-6 6 6 6"/></svg>';
  var IC_NEXT = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9.5 6 6 6-6 6"/></svg>';
  var IC_CAL = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/></svg>';
  var IC_FILE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9l-6-6Z"/><path d="M13 3v6h6"/><path d="M9 14h6M9 17h4"/></svg>';
  var IC_DOWN = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m0 0 4-4m-4 4-4-4"/><path d="M5 19.5h14"/></svg>';
  var IC_MERGE = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M6 8.5v3A6.5 6.5 0 0 0 12.5 18h3"/></svg>';
  var IC_REPLACE = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5"/><path d="M20 4v4.5h-4.5"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15.5"/><path d="M4 20v-4.5h4.5"/></svg>';
  var IC_CHECK = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.3 4.3L19 7"/></svg>';
  var IC_SPIN = '<svg class="lt-spin" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66"/></svg>';

  var SECTION_HTML =
    '<section class="section lp-tools" id="lpTools" aria-labelledby="lpToolsTitle">' +
    '  <div class="wrap">' +
    '    <header class="lt-head">' +
    '      <h2 id="lpToolsTitle">日历与备份，到期不靠记，换机不丢账</h2>' +
    '      <p class="lt-lead">新增日和到期日落在同一张月历上，7 天内要续费的记录一眼挑出；整本台账装进一个加密备份，换设备时按条合并或整本覆盖都能恢复。</p>' +
    '    </header>' +
    '    <div class="lt-grid">' +

    /* ---------- 左：订阅日历 ---------- */
    '      <article class="lt-panel lt-cal" aria-labelledby="ltCalTitle">' +
    '        <div class="lt-cal-bar">' +
    '          <div class="lt-cal-nav">' +
    '            <span class="lt-panel-ico teal" aria-hidden="true">' + IC_CAL + '</span>' +
    '            <button type="button" class="lt-arrow" id="ltCalPrev" aria-label="上个月" title="上个月">' + IC_PREV + '</button>' +
    '            <h3 class="lt-month" id="ltCalTitle">—</h3>' +
    '            <button type="button" class="lt-arrow" id="ltCalNext" aria-label="下个月" title="下个月">' + IC_NEXT + '</button>' +
    '            <button type="button" class="lt-today-btn" id="ltCalToday">回到今天</button>' +
    '          </div>' +
    '          <div class="lt-seg" id="ltCalFilter" role="group" aria-label="按记录类型筛选">' +
    '            <button type="button" data-cat="all" class="is-on" aria-pressed="true">全部</button>' +
    '            <button type="button" data-cat="subscription" aria-pressed="false">官方订阅</button>' +
    '            <button type="button" data-cat="relay" aria-pressed="false">中转站</button>' +
    '          </div>' +
    '        </div>' +
    '        <div class="lt-weekdays" aria-hidden="true"><span>周一</span><span>周二</span><span>周三</span><span>周四</span><span>周五</span><span>周六</span><span>周日</span></div>' +
    '        <div class="lt-cal-grid" id="ltCalGrid" role="group" aria-label="订阅日历月历"></div>' +
    '        <div class="lt-legend" aria-label="图例">' +
    '          <span><i class="lt-lg is-added cat-sub">新</i>官方新增</span>' +
    '          <span><i class="lt-lg is-added cat-relay">新</i>中转站新增</span>' +
    '          <span><i class="lt-lg is-due">到</i>到期续费</span>' +
    '          <span><i class="lt-lg is-due is-soon">到</i>7 天内到期</span>' +
    '          <span><i class="lt-lg is-due is-ended">到</i>已结束</span>' +
    '        </div>' +
    '        <div class="lt-cal-bottom">' +
    '          <section class="lt-subpanel lt-day" id="ltDayPanel" aria-live="polite"></section>' +
    '          <section class="lt-subpanel lt-over" id="ltMonthPanel" aria-live="polite"></section>' +
    '        </div>' +
    '      </article>' +

    /* ---------- 右：导入与导出 ---------- */
    '      <article class="lt-panel lt-bak" aria-labelledby="ltBakTitle">' +
    '        <div class="lt-bak-head">' +
    '          <span class="lt-panel-ico blue" aria-hidden="true">' + IC_FILE + '</span>' +
    '          <div><h3 id="ltBakTitle">导入与导出</h3><p>加密备份 .nestbak · 换机恢复与合并都靠它</p></div>' +
    '          <span class="lt-pill">备份</span>' +
    '        </div>' +

    '        <section class="lt-bak-block lt-export" aria-label="导出加密备份">' +
    '          <div class="lt-block-head"><b>导出整本台账</b><span>记录、充值、标签、用量与额度</span></div>' +
    '          <button type="button" class="lt-btn lt-btn-export" id="ltExportBtn">' + IC_DOWN + '<span>导出加密备份</span></button>' +
    '          <p class="lt-export-status" id="ltExportStatus">尚未导出 · 当前 12 条记录</p>' +
    '          <pre class="lt-file-preview" id="ltFilePreview"></pre>' +
    '        </section>' +

    '        <section class="lt-bak-block lt-import" aria-label="从备份恢复">' +
    '          <div class="lt-block-head"><b>从备份恢复</b><span id="ltLedgerNow">当前台账 12 条记录</span></div>' +
    '          <div class="lt-imp-file">' +
    '            <span class="lt-imp-ico" aria-hidden="true">' + IC_FILE + '</span>' +
    '            <div><b>nest-ledger-1221.nestbak</b><small>14 条记录 · 官方 5 · 中转站 9 · 加密备份</small></div>' +
    '          </div>' +
    '          <div class="lt-imp-modes" role="group" aria-label="导入方式">' +
    '            <button type="button" class="lt-imp-opt is-on" data-imp="merge" aria-pressed="true">' +
    '              <span class="lt-imp-opt-ico">' + IC_MERGE + '</span>' +
    '              <span><strong>合并导入</strong><small>保留现有记录；相同 ID 更新，其余追加</small></span>' +
    '              <em>' + IC_CHECK + '</em>' +
    '            </button>' +
    '            <button type="button" class="lt-imp-opt is-danger" data-imp="replace" aria-pressed="false">' +
    '              <span class="lt-imp-opt-ico">' + IC_REPLACE + '</span>' +
    '              <span><strong>覆盖恢复</strong><small>清空当前记录，仅保留文件中的内容</small></span>' +
    '              <em>' + IC_CHECK + '</em>' +
    '            </button>' +
    '          </div>' +
    '          <p class="lt-imp-preview" id="ltImpPreview">将更新 9 条、追加 2 条，保留 3 条不变</p>' +
    '          <div class="lt-imp-actions">' +
    '            <button type="button" class="lt-btn lt-btn-imp" id="ltImpApply">合并导入</button>' +
    '            <button type="button" class="lt-btn lt-btn-ghost" id="ltBakReset">重置演示</button>' +
    '          </div>' +
    '          <p class="lt-imp-result" id="ltImpResult" hidden role="status"></p>' +
    '        </section>' +
    '        <p class="lt-bak-note">演示数据均为虚构；真实导出需验证当前登录密码，默认生成 .nestbak 加密备份（用导出密码解锁），明文 .json 仅作兼容选项。</p>' +
    '      </article>' +
    '    </div>' +
    '  </div>' +
    '</section>';

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function () {
    try {
      var gate = document.getElementById('loginGate');
      if (!gate) return;
      var shell = gate.querySelector('.landing-shell');
      if (!shell || shell.querySelector('#lpTools')) return;
      var probe = shell.querySelector('#lpProbe');
      if (!probe) return;
      probe.insertAdjacentHTML('afterend', SECTION_HTML);
      initCalendar();
      initBackup();
    } catch (err) {
      if (window.console && console.warn) console.warn('landing-tools init failed', err);
    }
  });

  /* =====================================================
     1. 订阅日历
     ===================================================== */
  function initCalendar() {
    var grid = document.getElementById('ltCalGrid');
    if (!grid) return;
    var monthEl = document.getElementById('ltCalTitle');
    var filterEl = document.getElementById('ltCalFilter');
    var dayPanel = document.getElementById('ltDayPanel');
    var monthPanel = document.getElementById('ltMonthPanel');

    var WEEK_W = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    var STATUS_LABEL = { active: '使用中', ready: '待使用', testing: '待测', used: '已用完', abandoned: '已放弃', expired: '已过期' };
    var TERMINAL = { used: 1, abandoned: 1, expired: 1 };

    var base = new Date();
    base.setHours(12, 0, 0, 0);
    function shift(offset) {
      return new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset, 12, 0, 0, 0);
    }
    function ymd(d) {
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    function parse(str) {
      var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || ''));
      if (!m) return null;
      return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
    }
    function diffDays(str) {
      var d = parse(str);
      if (!d) return NaN;
      return Math.round((d - base) / 86400000);
    }
    var todayStr = ymd(base);

    var RAW = [
      { name: 'Claude Pro', category: 'subscription', meta: '官方订阅 · 月付', status: 'active', created: -16, due: 5 },
      { name: 'ChatGPT Plus', category: 'subscription', meta: '官方订阅 · 月付', status: 'active', created: -9, due: 8 },
      { name: 'Cursor Pro', category: 'subscription', meta: '官方订阅 · 月付', status: 'active', created: -4, due: 15 },
      { name: 'DeepSeek', category: 'subscription', meta: '官方订阅 · 余额制', status: 'active', created: -8, due: null },
      { name: '松塔API', category: 'relay', meta: '中转站 · 按量充值', status: 'active', created: -12, due: 18 },
      { name: '雾岛中转', category: 'relay', meta: '中转站 · 周期订阅', status: 'active', created: -5, due: 2 },
      { name: '小满API', category: 'relay', meta: '中转站 · 免费试用', status: 'active', created: -3, due: 3 },
      { name: '石桥API', category: 'relay', meta: '中转站 · 周期订阅', status: 'ready', created: 0, due: 11 },
      { name: '青柠API', category: 'relay', meta: '中转站 · 按量充值', status: 'testing', created: 0, due: 9 },
      { name: '旧渡口API', category: 'relay', meta: '中转站 · 按量充值', status: 'active', created: -22, due: 0 },
      { name: '北风API', category: 'relay', meta: '中转站 · 周期订阅', status: 'expired', created: -19, due: -2 }
    ];
    var RECORDS = RAW.map(function (r, idx) {
      return {
        id: 'lt-' + idx, name: r.name, category: r.category, meta: r.meta, status: r.status,
        created: ymd(shift(r.created)),
        due: r.due === null ? null : ymd(shift(r.due))
      };
    });

    var view = { y: base.getFullYear(), m: base.getMonth() };
    var category = 'all';
    var selected = todayStr;

    function isTerminal(r) { return !!TERMINAL[r.status]; }
    function catLabel(c) { return c === 'relay' ? '中转站' : '官方订阅'; }
    function statusLabel(s) { return STATUS_LABEL[s] || '待测'; }
    function inCat(r) { return category === 'all' || r.category === category; }
    function eventsForMonth(y, m) {
      var map = {};
      RECORDS.forEach(function (r) {
        if (!inCat(r)) return;
        var cd = parse(r.created);
        if (cd && cd.getFullYear() === y && cd.getMonth() === m) {
          (map[r.created] = map[r.created] || []).push({ kind: 'added', date: r.created, record: r });
        }
        if (r.due) {
          var dd = parse(r.due);
          if (dd && dd.getFullYear() === y && dd.getMonth() === m) {
            (map[r.due] = map[r.due] || []).push({ kind: 'due', date: r.due, record: r });
          }
        }
      });
      Object.keys(map).forEach(function (k) {
        map[k].sort(function (a, b) {
          if (a.kind !== b.kind) return a.kind === 'due' ? -1 : 1;
          if (a.kind === 'due' && isTerminal(a.record) !== isTerminal(b.record)) return isTerminal(a.record) ? 1 : -1;
          return a.record.name.localeCompare(b.record.name, 'zh');
        });
      });
      return map;
    }
    function dueTone(ev) {
      if (isTerminal(ev.record)) return ' is-ended';
      var d = diffDays(ev.date);
      return (isFinite(d) && d <= 7) ? ' is-soon' : '';
    }
    function eventHtml(ev, withName) {
      var r = ev.record;
      var cls = ev.kind === 'due' ? ('is-due cat-' + (r.category === 'relay' ? 'relay' : 'sub') + dueTone(ev)) : ('is-added cat-' + (r.category === 'relay' ? 'relay' : 'sub'));
      var tag = ev.kind === 'due' ? '到' : '新';
      return '<span class="lt-ev ' + cls + '"><i>' + tag + '</i>' + (withName ? '<em>' + esc(r.name) + '</em>' : '') + '</span>';
    }
    function dueWhen(dateStr, status) {
      if (isTerminal({ status: status })) return '已结束';
      var d = diffDays(dateStr);
      if (!isFinite(d)) return '';
      if (d < 0) return '逾期 ' + Math.abs(d) + ' 天';
      if (d === 0) return '今天';
      if (d === 1) return '明天';
      return d + ' 天后';
    }
    function cellAria(d, events) {
      var parts = [d.getMonth() + 1 + ' 月 ' + d.getDate() + ' 日'];
      if (ymd(d) === todayStr) parts.push('今天');
      if (events && events.length) {
        parts.push(events.length + ' 项：' + events.map(function (ev) { return (ev.kind === 'due' ? '到期 ' : '新增 ') + ev.record.name; }).join('、'));
      }
      return parts.join('，');
    }
    function pickDate(y, m, map) {
      var td = parse(todayStr);
      if (td.getFullYear() === y && td.getMonth() === m) return todayStr;
      var total = new Date(y, m + 1, 0).getDate();
      for (var d = 1; d <= total; d++) {
        var k = y + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
        if (map[k] && map[k].length) return k;
      }
      return y + '-' + String(m + 1).padStart(2, '0') + '-01';
    }
    function renderDayPanel() {
      if (!dayPanel) return;
      var d = parse(selected);
      if (!d) return;
      var map = eventsForMonth(d.getFullYear(), d.getMonth());
      var evs = (map[selected] || []).slice();
      var isToday = selected === todayStr;
      var head = '<div class="lt-sub-head"><b>' + (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日</b><small>' + WEEK_W[d.getDay()] + (isToday ? ' · 今天' : '') + '</small><em>' + evs.length + ' 项安排</em></div>';
      if (!evs.length) {
        dayPanel.innerHTML = head + '<div class="lt-day-empty">这一天没有新增或到期安排</div>';
        return;
      }
      var rows = evs.map(function (ev) {
        var r = ev.record;
        var tagCls = ev.kind === 'due' ? ('is-due' + dueTone(ev)) : ('is-added cat-' + (r.category === 'relay' ? 'relay' : 'sub'));
        var right = ev.kind === 'due' ? dueWhen(ev.date, r.status) : '新增';
        var meta = ev.kind === 'due' ? (catLabel(r.category) + ' · ' + statusLabel(r.status)) : r.meta;
        return '<div class="lt-day-row"><span class="lt-kind ' + tagCls + '">' + (ev.kind === 'due' ? '到期' : '新增') + '</span>' +
          '<div class="lt-day-main"><b>' + esc(r.name) + '</b><small>' + esc(meta) + '</small></div>' +
          '<i>' + esc(right) + '</i></div>';
      }).join('');
      dayPanel.innerHTML = head + '<div class="lt-day-list">' + rows + '</div>';
    }
    function renderMonthPanel() {
      if (!monthPanel) return;
      var map = eventsForMonth(view.y, view.m);
      var days = new Date(view.y, view.m + 1, 0).getDate();
      var addedSub = 0, addedRelay = 0, dueLive = 0, dueEnded = 0;
      var liveDue = [];
      for (var day = 1; day <= days; day++) {
        var key = view.y + '-' + String(view.m + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0');
        var list = map[key] || [];
        list.forEach(function (ev) {
          if (ev.kind === 'added') { if (ev.record.category === 'relay') addedRelay++; else addedSub++; }
          else if (isTerminal(ev.record)) dueEnded++;
          else { dueLive++; liveDue.push(ev); }
        });
      }
      liveDue.sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : a.record.name.localeCompare(b.record.name, 'zh')); });
      var soon = 0, todayCount = 0, nearest = -1;
      RECORDS.forEach(function (r) {
        if (!inCat(r) || !r.due || isTerminal(r)) return;
        var diff = diffDays(r.due);
        if (diff < 0 || diff > 7) return;
        soon++;
        if (diff === 0) todayCount++;
        if (nearest === -1 || diff < nearest) nearest = diff;
      });
      var soonSub = soon === 0 ? '近期无到期' : (todayCount > 0 ? '含今天 ' + todayCount + ' 项' : '最近 ' + nearest + ' 天后');
      var nextLine = liveDue.length
        ? '<div class="lt-over-next"><span>最近到期</span><b>' + esc(liveDue[0].record.name) + '</b><em>' + esc(dueWhen(liveDue[0].date, liveDue[0].record.status)) + '</em></div>'
        : '<div class="lt-over-next is-empty"><span>本月暂无未结束的到期</span></div>';
      monthPanel.innerHTML =
        '<div class="lt-sub-head"><b>本月概览</b><small>' + view.y + ' 年 ' + (view.m + 1) + ' 月</small></div>' +
        '<div class="lt-over-rows">' +
          '<div class="lt-over-row"><span>本月新增</span><b>' + (addedSub + addedRelay) + '<small>条</small></b><em>官方 ' + addedSub + ' · 中转站 ' + addedRelay + '</em></div>' +
          '<div class="lt-over-row"><span>本月到期</span><b>' + (dueLive + dueEnded) + '<small>条</small></b><em>未结束 ' + dueLive + ' · 已结束 ' + dueEnded + '</em></div>' +
          '<div class="lt-over-row is-soon"><span>7 天内到期</span><b>' + soon + '<small>条</small></b><em>' + soonSub + '</em></div>' +
        '</div>' + nextLine;
    }
    function renderCalendar() {
      if (monthEl) monthEl.textContent = view.y + ' 年 ' + (view.m + 1) + ' 月';
      var map = eventsForMonth(view.y, view.m);
      var first = new Date(view.y, view.m, 1, 12);
      var offset = (first.getDay() + 6) % 7;
      var daysInMonth = new Date(view.y, view.m + 1, 0).getDate();
      var totalCells = Math.ceil((offset + daysInMonth) / 7) * 7;
      var html = '';
      for (var i = 0; i < totalCells; i++) {
        var d = new Date(view.y, view.m, 1 - offset + i, 12);
        var key = ymd(d);
        var inMonth = d.getMonth() === view.m;
        var evs = map[key] || [];
        var shown = evs.slice(0, 2);
        var extra = evs.length - shown.length;
        var cls = 'lt-cell' + (inMonth ? '' : ' is-out') + (key === todayStr ? ' is-today' : '') + (key === selected ? ' is-sel' : '');
        html += '<button type="button" class="' + cls + '" data-date="' + key + '" aria-pressed="' + (key === selected ? 'true' : 'false') + '" aria-label="' + esc(cellAria(d, evs)) + '">' +
          '<span class="lt-cell-top"><span class="lt-daynum">' + d.getDate() + '</span>' + (key === todayStr ? '<span class="lt-today-mark">今天</span>' : '') + '</span>' +
          '<span class="lt-events">' + shown.map(function (ev) { return eventHtml(ev, true); }).join('') + (extra > 0 ? '<span class="lt-more">+' + extra + '</span>' : '') + '</span>' +
        '</button>';
      }
      grid.innerHTML = html;
      renderDayPanel();
      renderMonthPanel();
    }
    function selectDate(key, opts) {
      var d = parse(key);
      if (!d) return;
      selected = key;
      if (d.getFullYear() !== view.y || d.getMonth() !== view.m) { view.y = d.getFullYear(); view.m = d.getMonth(); }
      renderCalendar();
      if (opts && opts.focus) {
        var cell = grid.querySelector('.lt-cell[data-date="' + key + '"]');
        if (cell) { try { cell.focus({ preventScroll: true }); } catch (e) { cell.focus(); } }
      }
    }
    function goMonth(delta) {
      var d = new Date(view.y, view.m + delta, 1, 12);
      view.y = d.getFullYear(); view.m = d.getMonth();
      selected = pickDate(view.y, view.m, eventsForMonth(view.y, view.m));
      renderCalendar();
    }
    function goToday() {
      view.y = base.getFullYear(); view.m = base.getMonth();
      selected = todayStr;
      renderCalendar();
    }

    grid.addEventListener('click', function (ev) {
      var cell = ev.target instanceof Element ? ev.target.closest('.lt-cell[data-date]') : null;
      if (!cell) return;
      selectDate(cell.getAttribute('data-date'));
    });
    grid.addEventListener('keydown', function (ev) {
      var cell = ev.target instanceof Element ? ev.target.closest('.lt-cell[data-date]') : null;
      if (!cell) return;
      var delta = null;
      if (ev.key === 'ArrowLeft') delta = -1;
      else if (ev.key === 'ArrowRight') delta = 1;
      else if (ev.key === 'ArrowUp') delta = -7;
      else if (ev.key === 'ArrowDown') delta = 7;
      if (delta === null) return;
      ev.preventDefault();
      var d = parse(cell.getAttribute('data-date'));
      if (!d) return;
      var next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta, 12);
      selectDate(ymd(next), { focus: true });
    });
    var prev = document.getElementById('ltCalPrev');
    var next = document.getElementById('ltCalNext');
    var todayBtn = document.getElementById('ltCalToday');
    if (prev) prev.addEventListener('click', function () { goMonth(-1); });
    if (next) next.addEventListener('click', function () { goMonth(1); });
    if (todayBtn) todayBtn.addEventListener('click', goToday);
    if (filterEl) {
      filterEl.addEventListener('click', function (ev) {
        var btn = ev.target instanceof Element ? ev.target.closest('button[data-cat]') : null;
        if (!btn) return;
        var cat = btn.getAttribute('data-cat');
        if (!cat || cat === category) return;
        category = cat;
        Array.prototype.slice.call(filterEl.querySelectorAll('button[data-cat]')).forEach(function (b) {
          var on = b === btn;
          b.classList.toggle('is-on', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        renderCalendar();
      });
    }
    renderCalendar();
  }

  /* =====================================================
     2. 导入与导出
     ===================================================== */
  function initBackup() {
    var exportBtn = document.getElementById('ltExportBtn');
    if (!exportBtn) return;
    var exportStatus = document.getElementById('ltExportStatus');
    var filePreview = document.getElementById('ltFilePreview');
    var ledgerNow = document.getElementById('ltLedgerNow');
    var impOptions = document.querySelectorAll('.lt-imp-opt');
    var impPreview = document.getElementById('ltImpPreview');
    var impApply = document.getElementById('ltImpApply');
    var impResult = document.getElementById('ltImpResult');
    var bakReset = document.getElementById('ltBakReset');

    var BASE_LEDGER = 12;
    var BACKUP_COUNT = 14;
    var DIFF = { updated: 9, added: 2, kept: 3 };
    var state = { ledger: BASE_LEDGER, mode: 'merge', applied: false, busy: false, exportTimer: 0, importTimer: 0 };
    var base = new Date();
    function pad(n) { return String(n).padStart(2, '0'); }
    var todayLabel = base.getFullYear() + '-' + pad(base.getMonth() + 1) + '-' + pad(base.getDate());
    function clockLabel() { return pad(base.getHours()) + ':' + pad(base.getMinutes()); }

    function exportFileName() { return 'nest-ledger-backup-' + todayLabel + '.nestbak'; }
    function previewText() {
      return [
        'Nest-API 加密备份（演示）',
        '文件名：' + exportFileName(),
        '加密：AES-256-GCM · 导出密码解锁',
        '包含：' + state.ledger + ' 条记录 · 充值 · 标签 · 额度（已加密）',
        '导出前需验证当前登录密码'
      ].join('\n');
    }
    function renderLedger() {
      if (ledgerNow) ledgerNow.textContent = '当前台账 ' + state.ledger + ' 条记录';
      if (exportStatus && !state.busy && !state.appliedExportText) exportStatus.textContent = '尚未导出 · 当前 ' + state.ledger + ' 条记录';
      if (filePreview) filePreview.textContent = previewText();
    }
    function renderImportPreview() {
      if (!impPreview || !impApply) return;
      if (state.mode === 'merge') {
        impPreview.textContent = '将更新 ' + DIFF.updated + ' 条、追加 ' + DIFF.added + ' 条，保留 ' + DIFF.kept + ' 条不变';
        impPreview.classList.remove('is-danger');
        impApply.textContent = state.applied ? '已合并恢复' : '合并导入';
        impApply.classList.remove('is-danger');
      } else {
        impPreview.textContent = '将清空当前 ' + state.ledger + ' 条，仅保留文件中的 ' + BACKUP_COUNT + ' 条（不可撤销）';
        impPreview.classList.add('is-danger');
        impApply.textContent = state.applied ? '已覆盖恢复' : '覆盖恢复';
        impApply.classList.add('is-danger');
      }
      Array.prototype.slice.call(impOptions).forEach(function (b) {
        var on = b.getAttribute('data-imp') === state.mode;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    function setImportResult(text, tone) {
      if (!impResult) return;
      if (!text) { impResult.hidden = true; impResult.textContent = ''; return; }
      impResult.hidden = false;
      impResult.textContent = text;
      impResult.className = 'lt-imp-result' + (tone ? ' is-' + tone : '');
    }
    function applyImport() {
      if (state.busy || state.applied) return;
      state.busy = true;
      impApply.disabled = true;
      impApply.innerHTML = IC_SPIN + '<span>' + (state.mode === 'replace' ? '覆盖中…' : '恢复中…') + '</span>';
      setImportResult('', '');
      clearTimeout(state.importTimer);
      state.importTimer = setTimeout(function () {
        state.busy = false;
        state.applied = true;
        state.ledger = BACKUP_COUNT;
        impApply.disabled = true;
        impApply.textContent = state.mode === 'replace' ? '已覆盖恢复' : '已合并恢复';
        /* 台账变了，之前的导出文件已不是最新：导出状态回到「尚未导出」 */
        state.appliedExportText = '';
        if (exportBtn) {
          exportBtn.disabled = false;
          exportBtn.innerHTML = IC_DOWN + '<span>导出加密备份</span>';
        }
        renderLedger();
        renderImportPreview();
        if (state.mode === 'replace') {
          setImportResult('已覆盖恢复：清空原 ' + BASE_LEDGER + ' 条，写入 ' + BACKUP_COUNT + ' 条记录', 'ok');
        } else {
          setImportResult('已合并导入：更新 ' + DIFF.updated + ' 条、追加 ' + DIFF.added + ' 条，现有 ' + state.ledger + ' 条记录', 'ok');
        }
        try { impApply.blur(); } catch (e) { /* ignore */ }
      }, 520);
    }
    function resetBackup() {
      clearTimeout(state.exportTimer);
      clearTimeout(state.importTimer);
      state.ledger = BASE_LEDGER;
      state.mode = 'merge';
      state.applied = false;
      state.busy = false;
      state.appliedExportText = '';
      exportBtn.disabled = false;
      exportBtn.innerHTML = IC_DOWN + '<span>导出加密备份</span>';
      impApply.disabled = false;
      setImportResult('', '');
      renderLedger();
      renderImportPreview();
    }

    exportBtn.addEventListener('click', function () {
      if (state.busy) return;
      state.busy = true;
      exportBtn.disabled = true;
      exportBtn.innerHTML = IC_SPIN + '<span>正在生成…</span>';
      clearTimeout(state.exportTimer);
      state.exportTimer = setTimeout(function () {
        state.busy = false;
        state.appliedExportText = '已导出 ' + exportFileName() + ' · ' + state.ledger + ' 条记录 · 刚刚';
        exportBtn.disabled = false;
        exportBtn.innerHTML = IC_DOWN + '<span>再次导出</span>';
        if (exportStatus) exportStatus.textContent = state.appliedExportText;
        if (filePreview) filePreview.textContent = previewText();
      }, 420);
    });

    Array.prototype.slice.call(impOptions).forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (state.busy) return;
        var mode = btn.getAttribute('data-imp');
        if (!mode || mode === state.mode) return;
        state.mode = mode;
        state.applied = false;
        impApply.disabled = false;
        setImportResult('', '');
        renderImportPreview();
      });
    });
    if (impApply) impApply.addEventListener('click', applyImport);
    if (bakReset) bakReset.addEventListener('click', resetBackup);

    state.exportTimer = 0;
    renderLedger();
    renderImportPreview();
  }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
})();
