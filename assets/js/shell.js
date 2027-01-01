/* =========================================================
   Nest台账 · shell.js
   外壳与路由模块：哈希路由（工作台 / 订阅明细 / 导入与导出 / 设置）、
   侧栏高亮与分类跳转、面包屑、移动抽屉、侧栏搜索（⌘K / Ctrl+K）、
   通知铃（待充值 + 30 天内续费）。
   通过 NestLedgerModules 挂接，暴露 window.NestLedger.shell。
   ========================================================= */
(function () {
  'use strict';

  var PAGES = { dashboard: '工作台', calendar: '订阅日历', ledger: '订阅明细', probe: '接通测试', 'import': '导入与导出', account: '设置' };
  var current = 'dashboard';
  var api = null;
  var bound = false;
  var notifOpen = false;

  function el(id) { return document.getElementById(id); }
  function navFromHash() {
    var raw = String(window.location.hash || '').replace(/^#\/?/, '').split('?')[0];
    return PAGES[raw] ? raw : 'dashboard';
  }
  function closeNav() {
    document.body.classList.remove('nav-open');
    var mb = el('menuBtn');
    if (mb) mb.setAttribute('aria-expanded', 'false');
  }
  function toggleNav() {
    var on = !document.body.classList.contains('nav-open');
    document.body.classList.toggle('nav-open', on);
    var mb = el('menuBtn');
    if (mb) mb.setAttribute('aria-expanded', on ? 'true' : 'false');
  }
  function closeNotif() {
    notifOpen = false;
    var pop = el('notifPop');
    if (pop) pop.hidden = true;
    var bell = el('bellBtn');
    if (bell) bell.setAttribute('aria-expanded', 'false');
  }
  function toggleNotif() {
    notifOpen = !notifOpen;
    var pop = el('notifPop');
    if (pop) pop.hidden = !notifOpen;
    var bell = el('bellBtn');
    if (bell) bell.setAttribute('aria-expanded', notifOpen ? 'true' : 'false');
    if (notifOpen) buildNotif();
  }

  /* ---------- 通知：真实数据（待充值记录 + 未来 0–30 天内续费） ---------- */
  function computeNotifications() {
    var list = [];
    var records = (state && Array.isArray(state.records)) ? state.records : [];
    records.forEach(function (r) {
      if (r.status !== 'low') return;
      var sub = (r.quotaBalance !== null && r.quotaBalance !== undefined)
        ? '当前额度 ' + formatQuotaAmount(r, r.quotaBalance)
        : '按量 / 额度扣费';
      list.push({ id: r.id, title: r.name + ' 标记为待充值', sub: sub, ico: 'alert', tone: '', order: 0 });
    });
    var today = startOfToday();
    records.forEach(function (r) {
      if (isTerminalStatus(r.status)) return;
      var d = parseLocalDate(r.nextDate);
      if (!d) return;
      var diff = Math.round((d - today) / 86400000);
      if (diff < 0 || diff > 30) return;
      var cur = currencyMeta(r.currency);
      var cycle = BILLING[r.billing] || BILLING.monthly;
      var priceTxt = (r.price !== null && r.price !== undefined && r.billing !== 'free' && r.billing !== 'payg')
        ? cur.symbol + formatNumber(r.price, false)
        : '';
      var title = diff === 0 ? r.name + ' 今天续费' : r.name + ' 将在 ' + diff + ' 天后续费';
      list.push({
        id: r.id,
        title: title,
        sub: r.nextDate + ' · ' + cycle.label + (priceTxt ? ' ' + priceTxt : ''),
        ico: 'cal', tone: 'teal', order: diff + 1
      });
    });
    list.sort(function (a, b) { return a.order - b.order; });
    return list;
  }
  function buildNotif() {
    var host = el('notifList');
    if (host) {
      var list = computeNotifications();
      if (!list.length) {
        host.innerHTML = '<p class="notif-empty">暂无提醒</p>';
      } else {
        host.innerHTML = list.slice(0, 8).map(function (n) {
          return '<button type="button" class="notif-row" data-notif-id="' + api.esc(n.id) + '">' +
            '<span class="n-ico ' + (n.tone || '') + '" aria-hidden="true"><svg class="ico"><use href="#ic-' + n.ico + '"/></svg></span>' +
            '<span><strong>' + api.esc(n.title) + '</strong><small>' + api.esc(n.sub) + '</small></span>' +
          '</button>';
        }).join('');
      }
    }
    var dot = el('bellDot');
    if (dot) dot.hidden = computeNotifications().length === 0;
    var bell = el('bellBtn');
    if (bell) {
      var n = computeNotifications().length;
      bell.setAttribute('aria-label', n ? '通知（' + n + ' 条提醒）' : '通知');
    }
  }

  /* ---------- 侧栏计数 / 用户 / 页面副标题 / 导入页概览 ---------- */
  function refreshCounts() {
    var records = (state && Array.isArray(state.records)) ? state.records : [];
    var sub = 0, relay = 0, pinned = 0;
    records.forEach(function (r) {
      if (r.category === 'subscription') sub += 1; else relay += 1;
      if (r.pinned) pinned += 1;
    });
    var map = { subscription: sub, relay: relay, pinned: pinned };
    Array.prototype.forEach.call(document.querySelectorAll('[data-cat-count]'), function (node) {
      node.textContent = String(map[node.getAttribute('data-cat-count')] || 0);
    });
  }
  function refreshUser() {
    var name = (typeof currentUser !== 'undefined' && currentUser && currentUser.username) ? currentUser.username : '';
    var initial = name ? name.slice(0, 1).toUpperCase() : 'N';
    var chip = el('userChip');
    if (chip) chip.textContent = name;
    var sa = el('sideAvatar');
    if (sa) sa.textContent = initial;
    var aa = el('accountAvatar');
    if (aa) aa.textContent = initial;
    var an = el('accountUserName');
    if (an) an.textContent = name || '—';
  }
  function refreshLedgerSub() {
    var node = el('ledgerSub');
    if (!node) return;
    var records = (state && Array.isArray(state.records)) ? state.records : [];
    var monthly = monthlySpendingTotal(records);
    var sub = records.filter(function (r) { return r.category === 'subscription'; }).length;
    node.textContent = records.length + ' 条记录 · 月均 ¥' + moneyFixed(monthly) + ' · 官方订阅 ' + sub + ' · 中转站 ' + (records.length - sub);
  }
  function refreshImportMeta() {
    var records = (state && Array.isArray(state.records)) ? state.records : [];
    var sub = records.filter(function (r) { return r.category === 'subscription'; }).length;
    var ov = el('importOverview');
    if (ov) ov.textContent = records.length
      ? '共 ' + records.length + ' 条记录 · 官方订阅 ' + sub + ' · 中转站 ' + (records.length - sub)
      : '还没有记录';
    var ec = el('exportCount');
    if (ec) ec.textContent = records.length ? records.length + ' 条记录' : '';
    var le = el('importLastExport');
    if (le) le.textContent = state.lastExportAt ? '上次导出：' + formatBackupTime(state.lastExportAt) : '尚未导出过备份';
    var li = el('localImportBtn');
    if (li) {
      var hasLocal = false;
      try { hasLocal = !!window.localStorage.getItem(STORAGE_KEY); } catch (e) { hasLocal = false; }
      li.hidden = !hasLocal;
    }
  }
  function refreshSyncCard() {
    var card = document.querySelector('.sync-card');
    if (!card) return;
    var title = el('syncTitle');
    var sub = el('syncSub');
    var st = (typeof syncState !== 'undefined') ? syncState : 'ok';
    card.classList.toggle('is-error', st === 'error');
    card.classList.toggle('is-busy', st === 'busy');
    if (title) title.textContent = st === 'error' ? '同步失败' : (st === 'busy' ? '正在同步…' : '所有更改已同步');
    if (sub) sub.textContent = st === 'error' ? '请检查网络或服务状态后重试' : '数据保存在服务器 · 密钥加密存储';
  }
  function refresh() {
    refreshCounts();
    refreshUser();
    refreshLedgerSub();
    refreshImportMeta();
    refreshSyncCard();
    buildNotif();
    if (window.NestLedger && window.NestLedger.sidebarTags && typeof window.NestLedger.sidebarTags.render === 'function') {
      window.NestLedger.sidebarTags.render();
    }
  }

  /* ---------- 页面切换 ---------- */
  function show(page) {
    if (!PAGES[page]) page = 'dashboard';
    current = page;
    Array.prototype.forEach.call(document.querySelectorAll('[data-page]'), function (sec) {
      sec.hidden = sec.getAttribute('data-page') !== page;
    });
    Array.prototype.forEach.call(document.querySelectorAll('.nav-item[data-nav]'), function (a) {
      var on = a.getAttribute('data-nav') === page;
      a.classList.toggle('is-on', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    var now = el('crumbNow');
    if (now) now.textContent = PAGES[page];
    var home = page === 'dashboard';
    var root = el('crumbRoot');
    var sep = el('crumbSep');
    if (root) root.toggleAttribute('hidden', home);
    if (sep) sep.toggleAttribute('hidden', home);
    document.title = home ? 'Nest-API · 工作台' : 'Nest-API · ' + PAGES[page];
    closeNav();
    closeNotif();
    window.scrollTo(0, 0);
    if (page === 'ledger') {
      requestAnimationFrame(function () { if (typeof moveTabInk === 'function') moveTabInk(); });
    }
    if (page === 'calendar' && window.NestLedger && window.NestLedger.calendar && typeof window.NestLedger.calendar.onShow === 'function') {
      window.NestLedger.calendar.onShow();
    }
    if (page === 'probe' && window.NestLedger && window.NestLedger.probe && typeof window.NestLedger.probe.onShow === 'function') {
      window.NestLedger.probe.onShow();
    }
    if (page === 'account' && window.NestLedger && window.NestLedger.notifySettings && typeof window.NestLedger.notifySettings.onShow === 'function') {
      window.NestLedger.notifySettings.onShow();
    }
    refresh();
  }
  function go(page) {
    var target = PAGES[page] ? page : 'dashboard';
    var hash = '#/' + target;
    if (window.location.hash === hash) { show(target); return; }
    window.location.hash = hash;
  }

  /* ---------- 侧栏搜索与分类跳转 ---------- */
  function searchFromSidebar(q) {
    var query = String(q == null ? '' : q).trim();
    filters.category = 'all';
    filters.status = 'all';
    filters.pinned = false;
    filters.kpi = '';
    filters.tag = '';
    filters.query = query;
    var si = el('searchInput');
    if (si) si.value = query;
    renderAll();
    go('ledger');
  }
  function jumpCategory(cat) {
    filters.category = 'all';
    filters.status = 'all';
    filters.query = '';
    filters.pinned = false;
    filters.kpi = '';
    filters.tag = '';
    if (cat === 'pinned') filters.pinned = true;
    else if (cat === 'subscription' || cat === 'relay') filters.category = cat;
    var si = el('searchInput');
    if (si) si.value = '';
    renderAll();
    go('ledger');
  }
  /* 工作台 KPI 卡片点击：跳到订阅明细并只显示计入该 KPI 的记录（可多条） */
  function jumpKpi(kind) {
    if (kind !== 'monthly' && kind !== 'recharge' && kind !== 'active' && kind !== 'pending') return;
    var records = (state && Array.isArray(state.records)) ? state.records : [];
    var matched = records.filter(function (r) { return matchesKpiFilter(r, kind); });
    if (!matched.length) {
      var emptyMsg = kind === 'monthly' ? '暂无可计入月均支出的记录'
        : (kind === 'recharge' ? '暂无充值记录可查看' : (kind === 'active' ? '暂无使用中的记录' : '没有待处理事项'));
      showToast(emptyMsg, 'info');
      return;
    }
    filters.category = 'all';
    filters.status = 'all';
    filters.query = '';
    filters.pinned = false;
    filters.kpi = kind;
    filters.tag = '';
    var si = el('searchInput');
    if (si) si.value = '';
    renderAll();
    go('ledger');
  }
  /* 侧栏标签分类：单选筛选（点同标签取消），与主搜索 / 状态 / 类型 AND 叠加 */
  function jumpTag(tag) {
    var value = String(tag == null ? '' : tag).trim();
    if (!value) return;
    filters.category = 'all';
    filters.status = 'all';
    filters.query = '';
    filters.pinned = false;
    filters.kpi = '';
    var si = el('searchInput');
    if (si) si.value = '';
    filters.tag = (filters.tag === value) ? '' : value;
    renderAll();
    go('ledger');
  }

  function bind() {
    if (bound) return;
    bound = true;
    window.addEventListener('hashchange', function () { show(navFromHash()); });

    var menuBtn = el('menuBtn');
    if (menuBtn) menuBtn.addEventListener('click', toggleNav);
    var scrim = el('scrim');
    if (scrim) scrim.addEventListener('click', closeNav);

    var bell = el('bellBtn');
    if (bell) bell.addEventListener('click', function (event) { event.stopPropagation(); toggleNotif(); });
    var notifList = el('notifList');
    if (notifList) {
      notifList.addEventListener('click', function (event) {
        var row = event.target.closest('[data-notif-id]');
        if (!row) return;
        var id = row.getAttribute('data-notif-id');
        closeNotif();
        go('ledger');
        if (api && typeof api.openDetail === 'function') api.openDetail(id);
      });
    }
    document.addEventListener('click', function (event) {
      if (!notifOpen) return;
      if (event.target.closest('#notifPop') || event.target.closest('#bellBtn')) return;
      closeNotif();
    });

    var sideSearch = el('sideSearch');
    if (sideSearch) {
      sideSearch.addEventListener('keydown', function (event) {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        searchFromSidebar(sideSearch.value);
      });
    }
    document.addEventListener('keydown', function (event) {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && String(event.key).toLowerCase() === 'k') {
        if (document.querySelector('dialog[open]')) return;
        var target = sideSearch || el('searchInput');
        if (!target) return;
        event.preventDefault();
        if (document.body.classList.contains('nav-open') === false && window.innerWidth <= 1080 && target === sideSearch) {
          document.body.classList.add('nav-open');
          if (menuBtn) menuBtn.setAttribute('aria-expanded', 'true');
        }
        target.focus();
        if (target.select) target.select();
        return;
      }
      if (event.key === 'Escape') {
        if (document.body.classList.contains('nav-open')) closeNav();
        if (notifOpen) closeNotif();
      }
    });

    Array.prototype.forEach.call(document.querySelectorAll('.nav-cat'), function (a) {
      a.addEventListener('click', function (event) {
        event.preventDefault();
        jumpCategory(a.getAttribute('data-cat'));
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-kpi-action]'), function (card) {
      var kpiKind = card.getAttribute('data-kpi-action');
      card.addEventListener('click', function () { jumpKpi(kpiKind); });
      card.addEventListener('keydown', function (event) {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        jumpKpi(kpiKind);
      });
    });
    var quickAdd = el('quickAdd');
    if (quickAdd) quickAdd.addEventListener('click', function () { openRecordDialog(null); });

    var quickGo = el('quickGo');
    var quickInput = el('quickInput');
    if (quickGo && quickInput) {
      quickGo.addEventListener('click', function () { searchFromSidebar(quickInput.value); });
      quickInput.addEventListener('keydown', function (event) {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        searchFromSidebar(quickInput.value);
      });
    }

    document.addEventListener('click', function (event) {
      var goBtn = event.target.closest('[data-go]');
      if (goBtn) { go(goBtn.getAttribute('data-go')); return; }
      var quick = event.target.closest('[data-quick]');
      if (quick) {
        var kind = quick.getAttribute('data-quick');
        if (kind === 'add') openRecordDialog(null);
        else if (kind === 'import') go('import');
        else if (kind === 'ledger') go('ledger');
        return;
      }
      var exp = event.target.closest('[data-export-trigger]');
      if (exp) {
        var eb = el('exportBtn');
        if (eb) eb.click();
      }
    });
    var localImportBtn = el('localImportBtn');
    if (localImportBtn) {
      localImportBtn.addEventListener('click', function () {
        if (api && typeof api.localMigration === 'function') api.localMigration();
      });
    }
  }

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function (NL) {
    api = NL;
    bind();
    show(navFromHash());
    NL.shell = {
      PAGES: PAGES,
      go: go,
      show: show,
      jumpKpi: jumpKpi,
      jumpTag: jumpTag,
      refresh: refresh,
      current: function () { return current; },
      notifications: computeNotifications
    };
  });
})();
