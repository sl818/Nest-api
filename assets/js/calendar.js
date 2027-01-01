/* =========================================================
   Nest台账 · calendar.js
   订阅日历模块：月历视图展示每条记录的新增日期（createdAt）
   与到期日（nextDate），选中日期查看当天明细，右侧为本月概览。
   通过 NestLedgerModules 挂接，暴露 window.NestLedger.calendar。
   ========================================================= */
(function () {
  'use strict';

  var api = null;
  var bound = false;
  var pageEl = null;
  var viewYear = 0;
  var viewMonth = 0; /* 0-11 */
  var selectedDate = '';
  var focusDate = '';
  var category = 'all'; /* all | subscription | relay */

  var MAX_CELL_EVENTS = 2;
  var WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  var WEEKDAYS_SHORT = ['一', '二', '三', '四', '五', '六', '日'];

  function el(id) { return document.getElementById(id); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function ymd(y, m, d) { return y + '-' + pad(m + 1) + '-' + pad(d); }
  function todayStr() { return localDateString(new Date()); }
  function weekdayIndex(dateStr) {
    var d = parseLocalDate(dateStr);
    return d ? (d.getDay() + 6) % 7 : 0;
  }
  function weekdayLabel(dateStr) {
    return WEEKDAYS[weekdayIndex(dateStr)] || '';
  }
  function dateDiffFromToday(dateStr) {
    var d = parseLocalDate(dateStr);
    if (!d) return NaN;
    return Math.round((d - startOfToday()) / 86400000);
  }
  function catLabel(r) {
    var c = r && r.category === 'relay' ? 'relay' : 'subscription';
    return (typeof CATEGORY !== 'undefined' && CATEGORY[c] && CATEGORY[c].label)
      ? CATEGORY[c].label : (c === 'relay' ? '中转站' : '官方订阅');
  }
  function statusLabel(r) {
    return (typeof STATUS !== 'undefined' && STATUS[r.status]) ? STATUS[r.status].label : '待测';
  }

  /* ---------- 事件整理 ---------- */
  function addEvent(map, key, record, kind) {
    if (!map[key]) map[key] = [];
    map[key].push({ date: key, kind: kind, record: record });
  }
  function compareEvents(a, b) {
    if (a.kind !== b.kind) return a.kind === 'due' ? -1 : 1;
    if (a.kind === 'added') {
      var ta = a.record.createdAt ? new Date(a.record.createdAt).getTime() : 0;
      var tb = b.record.createdAt ? new Date(b.record.createdAt).getTime() : 0;
      if (ta !== tb) return ta - tb;
    } else {
      var xa = isTerminalStatus(a.record.status) ? 1 : 0;
      var xb = isTerminalStatus(b.record.status) ? 1 : 0;
      if (xa !== xb) return xa - xb;
    }
    return String(a.record.name || '').localeCompare(String(b.record.name || ''), 'zh-CN');
  }
  function buildEvents() {
    var map = {};
    var records = (state && Array.isArray(state.records)) ? state.records : [];
    records.forEach(function (r) {
      if (!r) return;
      if (category !== 'all' && r.category !== category) return;
      if (r.createdAt) {
        var cd = new Date(r.createdAt);
        if (!isNaN(cd.getTime())) addEvent(map, localDateString(cd), r, 'added');
      }
      if (r.nextDate) {
        var nd = parseLocalDate(r.nextDate);
        if (nd) addEvent(map, localDateString(nd), r, 'due');
      }
    });
    Object.keys(map).forEach(function (key) { map[key].sort(compareEvents); });
    return map;
  }

  /* ---------- 日历格子 ---------- */
  function calendarDays(y, m) {
    var first = new Date(y, m, 1);
    var offset = (first.getDay() + 6) % 7; /* 周一开头 */
    var total = new Date(y, m + 1, 0).getDate();
    var prevTotal = new Date(y, m, 0).getDate();
    var pm = m === 0 ? 11 : m - 1;
    var py = m === 0 ? y - 1 : y;
    var nm = m === 11 ? 0 : m + 1;
    var ny = m === 11 ? y + 1 : y;
    var cells = [];
    for (var i = offset - 1; i >= 0; i--) {
      var pd = prevTotal - i;
      cells.push({ date: ymd(py, pm, pd), day: pd, inMonth: false });
    }
    for (var d = 1; d <= total; d++) cells.push({ date: ymd(y, m, d), day: d, inMonth: true });
    var nextDay = 1;
    while (cells.length < 35 || cells.length % 7 !== 0) {
      cells.push({ date: ymd(ny, nm, nextDay), day: nextDay, inMonth: false });
      nextDay++;
    }
    return cells;
  }
  function dueTone(ev) {
    if (isTerminalStatus(ev.record.status)) return 'is-ended';
    var diff = dateDiffFromToday(ev.date);
    if (!isFinite(diff)) return '';
    if (diff < 0) return 'is-overdue';
    if (diff === 0) return 'is-today';
    if (diff <= 7) return 'is-soon';
    return '';
  }
  function eventChipHtml(ev) {
    var r = ev.record;
    var catCls = r.category === 'relay' ? 'cat-relay' : 'cat-sub';
    var kindCls = ev.kind === 'due' ? 'ev-due' : 'ev-added';
    var tone = ev.kind === 'due' ? dueTone(ev) : '';
    var title = ev.kind === 'due'
      ? '到期：' + r.name + ' · ' + catLabel(r) + ' · ' + statusLabel(r)
      : '新增：' + r.name + ' · ' + catLabel(r);
    return '<span class="cal-ev ' + kindCls + ' ' + catCls + (tone ? ' ' + tone : '') + '" title="' + api.esc(title) + '">' +
      '<i class="ev-kind" aria-hidden="true">' + (ev.kind === 'due' ? '到' : '新') + '</i>' +
      '<span class="ev-name">' + api.esc(r.name) + '</span>' +
    '</span>';
  }
  function cellHtml(cell, eventsMap, today, focusKey) {
    var events = eventsMap[cell.date] || [];
    var classes = ['cal-cell'];
    if (!cell.inMonth) classes.push('is-outside');
    if (cell.date === today) classes.push('is-today');
    if (cell.date === selectedDate) classes.push('is-selected');
    if (events.length) classes.push('has-events');
    var addedCount = 0, dueCount = 0;
    events.forEach(function (ev) { if (ev.kind === 'due') dueCount++; else addedCount++; });
    var d = parseLocalDate(cell.date);
    var aria = (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + weekdayLabel(cell.date) +
      (cell.date === today ? '（今天）' : '');
    if (addedCount || dueCount) {
      var bits = [];
      if (addedCount) bits.push('新增 ' + addedCount + ' 项');
      if (dueCount) bits.push('到期 ' + dueCount + ' 项');
      aria += '，' + bits.join('，');
    } else {
      aria += '，无安排';
    }
    var shown = events.slice(0, MAX_CELL_EVENTS);
    var extra = events.length - shown.length;
    var chips = shown.map(eventChipHtml).join('');
    if (extra > 0) chips += '<span class="cal-more" aria-hidden="true">+' + extra + '</span>';
    return '<button type="button" class="' + classes.join(' ') + '" data-cal-date="' + cell.date + '"' +
      ' aria-pressed="' + (cell.date === selectedDate ? 'true' : 'false') + '"' +
      (cell.date === today ? ' aria-current="date"' : '') +
      ' tabindex="' + (cell.date === focusKey ? '0' : '-1') + '"' +
      ' aria-label="' + api.esc(aria) + '">' +
      '<span class="cal-cell-top"><span class="cal-daynum">' + cell.day + '</span>' +
        (cell.date === today ? '<span class="cal-today-mark">今天</span>' : '') +
      '</span>' +
      '<span class="cal-events">' + chips + '</span>' +
    '</button>';
  }

  /* ---------- 当天明细 ---------- */
  function dayRowHtml(ev) {
    var r = ev.record;
    var isRelay = r.category === 'relay';
    var tile = isRelay ? relayTileHtml(r, 'sm') : officialLogoTileHtml(r, 'sm');
    var metaBits = [];
    if (ev.kind === 'added') {
      var cd = r.createdAt ? new Date(r.createdAt) : null;
      if (cd && !isNaN(cd.getTime())) metaBits.push('新增于 ' + pad(cd.getHours()) + ':' + pad(cd.getMinutes()));
      metaBits.push(catLabel(r));
      metaBits.push(statusLabel(r));
    } else {
      metaBits.push('到期续费');
      metaBits.push(catLabel(r));
      metaBits.push(statusLabel(r));
    }
    var tone = ev.kind === 'due' ? dueTone(ev) : '';
    var urgent = ev.kind === 'due' && (tone === 'is-overdue' || tone === 'is-today' || tone === 'is-soon');
    var ended = ev.kind === 'due' && tone === 'is-ended';
    var tagCls = 'cal-kind-tag ' + (ev.kind === 'due' ? 'is-due' : 'is-added') +
      (ev.kind === 'added' ? (isRelay ? ' cat-relay' : ' cat-sub') : '') +
      (urgent ? ' is-urgent' : '') + (ended ? ' is-ended' : '');
    return '<button type="button" class="cal-row" data-record-id="' + api.esc(r.id) + '" aria-label="查看 ' + api.esc(r.name) + ' 详情">' +
      tile +
      '<span class="cal-row-main"><strong>' + api.esc(r.name) + '</strong><small>' + api.esc(metaBits.join(' · ')) + '</small></span>' +
      '<span class="' + tagCls + '">' + (ev.kind === 'due' ? '到期' : '新增') + '</span>' +
    '</button>';
  }
  function dayEmptyHtml() {
    return '<div class="cal-empty">' +
      '<span class="cal-empty-ico" aria-hidden="true"><svg class="ico"><use href="#ic-cal"/></svg></span>' +
      '<strong>这一天没有新增或到期安排</strong>' +
      '<p>点击日历中的其他日期，或切换到有事件的月份查看。</p>' +
    '</div>';
  }

  /* ---------- 本月概览 ---------- */
  function monthOverview(eventsMap, y, m) {
    var totalDays = new Date(y, m + 1, 0).getDate();
    var addedSub = 0, addedRelay = 0, dueLive = 0, dueEnded = 0;
    var dueList = [];
    for (var d = 1; d <= totalDays; d++) {
      var key = ymd(y, m, d);
      var list = eventsMap[key];
      if (!list) continue;
      for (var i = 0; i < list.length; i++) {
        var ev = list[i];
        if (ev.kind === 'added') {
          if (ev.record.category === 'relay') addedRelay++; else addedSub++;
        } else {
          if (isTerminalStatus(ev.record.status)) dueEnded++; else dueLive++;
          dueList.push(ev);
        }
      }
    }
    return {
      added: addedSub + addedRelay, addedSub: addedSub, addedRelay: addedRelay,
      due: dueLive + dueEnded, dueLive: dueLive, dueEnded: dueEnded,
      dueList: dueList
    };
  }
  function upcomingSummary() {
    var records = (state && Array.isArray(state.records)) ? state.records : [];
    var count = 0, todayCount = 0, nearest = -1;
    var base = startOfToday();
    records.forEach(function (r) {
      if (!r || isTerminalStatus(r.status)) return;
      if (category !== 'all' && r.category !== category) return;
      if (!r.nextDate) return;
      var nd = parseLocalDate(r.nextDate);
      if (!nd) return;
      var diff = Math.round((nd - base) / 86400000);
      if (diff < 0 || diff > 7) return;
      count++;
      if (diff === 0) todayCount++;
      if (nearest === -1 || diff < nearest) nearest = diff;
    });
    return { count: count, today: todayCount, nearest: nearest };
  }
  function statHtml(label, value, unit, sub, tone) {
    return '<div class="cal-stat' + (tone ? ' tone-' + tone : '') + '">' +
      '<span class="cal-stat-label">' + api.esc(label) + '</span>' +
      '<span class="cal-stat-val">' + value + '<small>' + api.esc(unit) + '</small></span>' +
      '<span class="cal-stat-sub">' + api.esc(sub) + '</span>' +
    '</div>';
  }
  function dueWhenLabel(dateStr, status) {
    if (isTerminalStatus(status)) return '已结束';
    var diff = dateDiffFromToday(dateStr);
    if (!isFinite(diff)) return '';
    if (diff < 0) return '逾期 ' + Math.abs(diff) + ' 天';
    if (diff === 0) return '今天';
    if (diff === 1) return '明天';
    return diff + ' 天后';
  }
  function miniRowHtml(ev) {
    var r = ev.record;
    var d = parseLocalDate(ev.date);
    var terminal = isTerminalStatus(r.status);
    var diff = dateDiffFromToday(ev.date);
    var soon = !terminal && isFinite(diff) && diff <= 7;
    var when = dueWhenLabel(ev.date, r.status);
    return '<button type="button" class="cal-mini-row' + (soon ? ' is-soon' : '') + '" data-record-id="' + api.esc(r.id) + '" aria-label="查看 ' + api.esc(r.name) + ' 详情">' +
      '<span class="cal-mini-date"><strong>' + (d.getMonth() + 1) + '/' + d.getDate() + '</strong><small>' + WEEKDAYS_SHORT[weekdayIndex(ev.date)] + '</small></span>' +
      '<span class="cal-mini-main"><strong>' + api.esc(r.name) + '</strong><small>' + api.esc(catLabel(r) + ' · ' + statusLabel(r)) + '</small></span>' +
      '<span class="cal-mini-when">' + api.esc(when) + '</span>' +
    '</button>';
  }

  /* ---------- 选日期 / 切月 ---------- */
  function pickDateForMonth(y, m, eventsMap) {
    var today = todayStr();
    var td = parseLocalDate(today);
    if (td && td.getFullYear() === y && td.getMonth() === m) return today;
    var total = new Date(y, m + 1, 0).getDate();
    for (var d = 1; d <= total; d++) {
      var key = ymd(y, m, d);
      if (eventsMap[key] && eventsMap[key].length) return key;
    }
    return ymd(y, m, 1);
  }
  function normalizeMonth(y, m) {
    var d = new Date(y, m, 1);
    return { y: d.getFullYear(), m: d.getMonth() };
  }
  function gotoMonth(y, m) {
    var nm = normalizeMonth(y, m);
    viewYear = nm.y;
    viewMonth = nm.m;
    selectedDate = pickDateForMonth(viewYear, viewMonth, buildEvents());
    focusDate = selectedDate;
    render();
    focusCell(selectedDate, true);
  }
  function selectDate(dateStr, opts) {
    var d = parseLocalDate(dateStr);
    if (!d) return;
    selectedDate = dateStr;
    focusDate = dateStr;
    viewYear = d.getFullYear();
    viewMonth = d.getMonth();
    render();
    if (opts && opts.focus) focusCell(dateStr, opts.preventScroll !== false);
  }
  function focusCell(dateStr, preventScroll) {
    var grid = el('calGrid');
    if (!grid) return;
    var cell = grid.querySelector('.cal-cell[data-cal-date="' + dateStr + '"]');
    if (!cell) return;
    try { cell.focus({ preventScroll: preventScroll !== false }); } catch (e) { cell.focus(); }
  }
  function shiftDateString(dateStr, days) {
    var d = parseLocalDate(dateStr);
    if (!d) return dateStr;
    return localDateString(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 12));
  }
  function shiftMonthString(dateStr, delta) {
    var d = parseLocalDate(dateStr);
    if (!d) return dateStr;
    var y = d.getFullYear();
    var m = d.getMonth() + delta;
    var last = new Date(y, m + 1, 0).getDate();
    var day = Math.min(d.getDate(), last);
    return localDateString(new Date(y, m, day, 12));
  }

  /* ---------- 组装与渲染 ---------- */
  function ensureShell() {
    if (!pageEl || pageEl.getAttribute('data-cal-ready') === '1') return;
    pageEl.setAttribute('data-cal-ready', '1');
    pageEl.innerHTML =
      '<div class="page-head">' +
        '<div>' +
          '<h1>订阅日历</h1>' +
          '<p>按月查看每条记录的新增日期与到期续费日，点击日期查看当天明细。</p>' +
        '</div>' +
        '<span class="date-chip"><svg class="ico"><use href="#ic-cal"/></svg><span id="calTodayLabel"></span></span>' +
      '</div>' +
      '<section class="panel cal-panel" aria-label="月历">' +
        '<div class="cal-toolbar">' +
          '<div class="cal-nav">' +
            '<button type="button" class="cal-nav-btn" data-cal-nav="prev" aria-label="上个月" title="上个月"><svg class="ico cal-ico-prev"><use href="#ic-chev-r"/></svg></button>' +
            '<h2 class="cal-month" id="calMonthTitle"></h2>' +
            '<button type="button" class="cal-nav-btn" data-cal-nav="next" aria-label="下个月" title="下个月"><svg class="ico"><use href="#ic-chev-r"/></svg></button>' +
            '<button type="button" class="cal-back-today" data-cal-nav="today" id="calBackToday">回到今天</button>' +
          '</div>' +
          '<div class="seg cal-filter" id="calFilter" role="group" aria-label="按记录类型筛选">' +
            '<button type="button" data-cal-cat="all" class="is-on" aria-pressed="true">全部</button>' +
            '<button type="button" data-cal-cat="subscription" aria-pressed="false">官方订阅</button>' +
            '<button type="button" data-cal-cat="relay" aria-pressed="false">中转站</button>' +
          '</div>' +
        '</div>' +
        '<div class="cal-weekdays" aria-hidden="true">' +
          '<span>周一</span><span>周二</span><span>周三</span><span>周四</span><span>周五</span>' +
          '<span class="is-weekend">周六</span><span class="is-weekend">周日</span>' +
        '</div>' +
        '<div class="cal-grid" id="calGrid" role="group" aria-label="月历格子"></div>' +
        '<div class="cal-legend" aria-label="图例">' +
          '<span class="cal-lg"><i class="ev-kind lg-added cat-sub" aria-hidden="true">新</i>官方订阅新增</span>' +
          '<span class="cal-lg"><i class="ev-kind lg-added cat-relay" aria-hidden="true">新</i>中转站新增</span>' +
          '<span class="cal-lg"><i class="ev-kind lg-due" aria-hidden="true">到</i>到期续费</span>' +
          '<span class="cal-lg"><i class="ev-kind lg-urgent" aria-hidden="true">到</i>7 天内到期 / 已逾期</span>' +
          '<span class="cal-lg"><i class="ev-kind lg-ended" aria-hidden="true">到</i>已结束记录</span>' +
        '</div>' +
      '</section>' +
      '<div class="cal-detail-grid">' +
        '<section class="panel cal-day-panel" aria-label="选中日期明细">' +
          '<div class="panel-head">' +
            '<h2 id="calDayTitle"></h2>' +
            '<span class="cal-day-flags" id="calDayFlags"></span>' +
          '</div>' +
          '<div class="cal-list" id="calDayList"></div>' +
        '</section>' +
        '<section class="panel cal-month-panel" aria-label="本月概览">' +
          '<div class="panel-head"><h2>本月概览</h2><small id="calMonthSub"></small></div>' +
          '<div class="cal-stats" id="calStats"></div>' +
          '<h3 class="cal-subhead">本月到期一览</h3>' +
          '<div class="cal-month-due" id="calMonthDue"></div>' +
        '</section>' +
      '</div>';
  }

  function render() {
    ensureShell();
    if (!pageEl) return;
    var today = todayStr();
    var now = new Date();
    if (!selectedDate || !parseLocalDate(selectedDate)) selectedDate = today;
    var eventsMap = buildEvents();
    var cells = calendarDays(viewYear, viewMonth);
    var hasFocusCell = cells.some(function (c) { return c.date === focusDate; });
    if (!hasFocusCell) focusDate = selectedDate;
    if (!cells.some(function (c) { return c.date === focusDate; })) focusDate = today;

    var todayChip = el('calTodayLabel');
    if (todayChip) todayChip.textContent = (now.getMonth() + 1) + '月' + now.getDate() + '日 ' + weekdayLabel(today);

    var title = el('calMonthTitle');
    if (title) title.textContent = viewYear + '年' + (viewMonth + 1) + '月';
    var backBtn = el('calBackToday');
    if (backBtn) {
      var onCurrent = viewYear === now.getFullYear() && viewMonth === now.getMonth() && selectedDate === today;
      backBtn.classList.toggle('is-current', onCurrent);
    }

    Array.prototype.forEach.call(pageEl.querySelectorAll('[data-cal-cat]'), function (btn) {
      var on = btn.getAttribute('data-cal-cat') === category;
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    var grid = el('calGrid');
    if (grid) {
      grid.setAttribute('aria-label', viewYear + '年' + (viewMonth + 1) + '月 日历');
      grid.innerHTML = cells.map(function (cell) { return cellHtml(cell, eventsMap, today, focusDate); }).join('');
    }

    /* 选中日明细 */
    var sel = parseLocalDate(selectedDate);
    var dayTitle = el('calDayTitle');
    if (dayTitle && sel) {
      var yearPrefix = sel.getFullYear() !== now.getFullYear() ? sel.getFullYear() + '年' : '';
      dayTitle.textContent = yearPrefix + (sel.getMonth() + 1) + '月' + sel.getDate() + '日 · ' + weekdayLabel(selectedDate);
    }
    var dayEvents = eventsMap[selectedDate] || [];
    var flags = el('calDayFlags');
    if (flags) {
      var flagHtml = '';
      if (selectedDate === today) flagHtml += '<span class="cal-day-flag is-today">今天</span>';
      if (dayEvents.length) flagHtml += '<span class="cal-day-flag">' + dayEvents.length + ' 项安排</span>';
      flags.innerHTML = flagHtml;
    }
    var dayList = el('calDayList');
    if (dayList) {
      dayList.innerHTML = dayEvents.length ? dayEvents.map(dayRowHtml).join('') : dayEmptyHtml();
    }

    /* 本月概览 */
    var monthSub = el('calMonthSub');
    if (monthSub) monthSub.textContent = viewYear + '年' + (viewMonth + 1) + '月';
    var ov = monthOverview(eventsMap, viewYear, viewMonth);
    var up = upcomingSummary();
    var stats = el('calStats');
    if (stats) {
      stats.innerHTML =
        statHtml('本月新增', String(ov.added), '项', '官方 ' + ov.addedSub + ' · 中转 ' + ov.addedRelay, ov.added ? 'teal' : '') +
        statHtml('本月到期', String(ov.due), '项', '未结束 ' + ov.dueLive + ' · 已结束 ' + ov.dueEnded, ov.dueLive ? 'amber' : '') +
        statHtml('7 天内到期', String(up.count), '项', up.count ? (up.today ? '含今天 ' + up.today + ' 项' : '最近 ' + up.nearest + ' 天后') : '近期没有到期', up.count ? 'coral' : '');
    }
    var dueHost = el('calMonthDue');
    if (dueHost) {
      dueHost.innerHTML = ov.dueList.length
        ? ov.dueList.map(miniRowHtml).join('')
        : '<p class="cal-empty-inline">本月没有到期安排</p>';
    }
  }

  function onShow() {
    if (!pageEl) return;
    /* 跨天或数据变化后回到日历页时，保证今天与默认选中是最新的 */
    var today = todayStr();
    if (!selectedDate) selectedDate = today;
    render();
  }

  /* ---------- 交互 ---------- */
  function onClick(event) {
    var target = event.target;
    if (!target || !target.closest) return;
    var nav = target.closest('[data-cal-nav]');
    if (nav && pageEl.contains(nav)) {
      var action = nav.getAttribute('data-cal-nav');
      if (action === 'prev') gotoMonth(viewYear, viewMonth - 1);
      else if (action === 'next') gotoMonth(viewYear, viewMonth + 1);
      else if (action === 'today') {
        var now = new Date();
        gotoMonth(now.getFullYear(), now.getMonth());
      }
      return;
    }
    var catBtn = target.closest('[data-cal-cat]');
    if (catBtn && pageEl.contains(catBtn)) {
      var next = catBtn.getAttribute('data-cal-cat');
      var nextCat = (next === 'subscription' || next === 'relay') ? next : 'all';
      if (nextCat !== category) {
        category = nextCat;
        render();
      }
      return;
    }
    var cell = target.closest('[data-cal-date]');
    if (cell && pageEl.contains(cell)) {
      selectDate(cell.getAttribute('data-cal-date'), { focus: true, preventScroll: true });
      return;
    }
    var row = target.closest('[data-record-id]');
    if (row && pageEl.contains(row)) {
      var rid = row.getAttribute('data-record-id');
      if (rid && api && typeof api.openDetail === 'function') api.openDetail(rid);
    }
  }
  function onKeydown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    var target = event.target;
    if (!target || !target.closest) return;
    var cell = target.closest('[data-cal-date]');
    if (!cell || !pageEl.contains(cell)) return;
    var cur = cell.getAttribute('data-cal-date');
    var next = '';
    if (event.key === 'ArrowLeft') next = shiftDateString(cur, -1);
    else if (event.key === 'ArrowRight') next = shiftDateString(cur, 1);
    else if (event.key === 'ArrowUp') next = shiftDateString(cur, -7);
    else if (event.key === 'ArrowDown') next = shiftDateString(cur, 7);
    else if (event.key === 'Home') next = shiftDateString(cur, -weekdayIndex(cur));
    else if (event.key === 'End') next = shiftDateString(cur, 6 - weekdayIndex(cur));
    else if (event.key === 'PageUp') next = shiftMonthString(cur, -1);
    else if (event.key === 'PageDown') next = shiftMonthString(cur, 1);
    else return;
    event.preventDefault();
    selectDate(next, { focus: true, preventScroll: false });
  }
  function bind() {
    if (bound || !pageEl) return;
    bound = true;
    pageEl.addEventListener('click', onClick);
    pageEl.addEventListener('keydown', onKeydown);
  }

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function (NL) {
    api = NL;
    pageEl = document.querySelector('.page[data-page="calendar"]');
    if (!pageEl) return;
    var now = new Date();
    viewYear = now.getFullYear();
    viewMonth = now.getMonth();
    selectedDate = todayStr();
    focusDate = selectedDate;
    ensureShell();
    bind();
    render();
    NL.calendar = { render: render, onShow: onShow };
  });
})();
