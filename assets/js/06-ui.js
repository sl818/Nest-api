/* =========================================================
   Nest台账 · 06-ui.js
   （由 index.html 拆分；轻提示、弹窗壳、汇总与页脚渲染、动效、筛选排序）
   ========================================================= */
'use strict';

  /* =======================================================
     Toast & dialog helpers
     ======================================================= */
  /* 提示层：优先用 Popover API 进入 top layer（压在 showModal 弹窗之上）；
     每次显示先关再开，确保在最新打开的弹窗之后入栈 */
  if (toastRegion && typeof toastRegion.showPopover === 'function') {
    toastRegion.setAttribute('popover', 'manual');
  }
  function showToastLayer() {
    if (!toastRegion || typeof toastRegion.showPopover !== 'function') return;
    try {
      if (toastRegion.matches(':popover-open')) toastRegion.hidePopover();
      toastRegion.showPopover();
    } catch (e) { /* 忽略：退回普通 fixed 定位 */ }
  }
  function hideToastLayerIfEmpty() {
    if (!toastRegion || toastRegion.childElementCount) return;
    if (typeof toastRegion.hidePopover !== 'function') return;
    try {
      if (toastRegion.matches(':popover-open')) toastRegion.hidePopover();
    } catch (e) { /* 忽略 */ }
  }
  function showToast(message, type) {
    const kind = type || 'success';
    clearTimeout(toastTimer);
    toastRegion.innerHTML = '';
    const el = document.createElement('div');
    el.className = 'toast toast-' + kind;
    const ico = kind === 'error' ? 'alert' : (kind === 'info' ? 'info' : 'check');
    el.innerHTML = icon(ico, 16) + '<span>' + esc(message) + '</span>';
    toastRegion.appendChild(el);
    showToastLayer();
    requestAnimationFrame(function () { el.classList.add('is-visible'); });
    toastTimer = setTimeout(function () {
      el.classList.remove('is-visible');
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
        hideToastLayerIfEmpty();
      }, 280);
    }, kind === 'error' ? 4600 : 3300);
  }
  function openDialog(dialog) {
    document.body.classList.add('modal-open');
    if (!dialog.open) dialog.showModal();
  }
  function closeDialog(dialog) { if (dialog.open) dialog.close(); }
  [recordDialog, importDialog, exportDialog, unlockDialog, confirmDialog, passwordDialog, reauthDialog].forEach(function (dialog) {
    dialog.addEventListener('close', function () {
      if (!document.querySelector('dialog[open]')) document.body.classList.remove('modal-open');
      if (dialog === importDialog) pendingImport = null;
      if (dialog === recordDialog) {
        formInitialSnapshot = '';
        formFootHint.classList.remove('is-dirty');
        formFootHint.textContent = '提示：Ctrl / ⌘ + Enter 可快速保存';
      }
    });
    dialog.addEventListener('click', function (event) {
      if (event.target !== dialog) return;
      if (dialog === recordDialog && isRecordFormDirty()) {
        notifyDirtyBlocked();
        return;
      }
      dialog.close();
    });
    if (dialog === recordDialog) {
      dialog.addEventListener('cancel', function (event) {
        if (isRecordFormDirty()) {
          event.preventDefault();
          notifyDirtyBlocked();
        }
      });
    }
  });
  /* 动态注入的弹窗（额度 / 用量 / 充值 / 标签等）关闭后同样清理滚动锁：
     close 事件不冒泡，用捕获监听；还有其它弹窗打开时保留 modal-open */
  document.addEventListener('close', function (event) {
    const target = event.target;
    if (!target || target.tagName !== 'DIALOG') return;
    if (!document.querySelector('dialog[open]')) document.body.classList.remove('modal-open');
  }, true);
  document.addEventListener('click', function (event) {
    const closer = event.target.closest('[data-close-dialog]');
    if (closer) {
      const dialog = closer.closest('dialog');
      if (dialog) dialog.close();
    }
  });

  /* =======================================================
     Summary, tabs, chips, footer
     ======================================================= */
  function updateTodayLabel() {
    const d = new Date();
    const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    if (todayLabel) todayLabel.textContent = (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + weekdays[d.getDay()];
  }

  /* =======================================================
     Motion helpers (all GPU-friendly, respect reduced motion)
     ======================================================= */
  function bumpNumber(el, nextText) {
    if (!el) return;
    const text = String(nextText);
    if (el.textContent === text) return;
    el.textContent = text;
    if (prefersReducedMotion() || typeof el.animate !== 'function') return;
    el.animate(
      [{ transform: 'translateY(-1px) scale(1.045)', opacity: .45 }, { transform: 'none', opacity: 1 }],
      { duration: 300, easing: 'cubic-bezier(.2, .8, .24, 1)' }
    );
  }
  function animateInItems(container, selector, step, maxCount, offsetY) {
    if (prefersReducedMotion() || !container) return;
    const items = container.querySelectorAll(selector);
    const limit = Math.min(items.length, maxCount || 10);
    const y = offsetY == null ? 10 : offsetY;
    for (let i = 0; i < limit; i++) {
      const el = items[i];
      if (typeof el.animate !== 'function') return;
      el.animate(
        [{ opacity: 0, transform: 'translateY(' + y + 'px)' }, { opacity: 1, transform: 'none' }],
        { duration: 320, delay: i * (step || 20), easing: 'cubic-bezier(.2, .75, .25, 1)', fill: 'backwards' }
      );
    }
  }

  function renderSummary() {
    const records = state.records;
    const active = records.filter(function (r) { return r.status === 'active'; });
    const activeMonthly = active.filter(function (r) { return r.billing === 'monthly'; });
    const activeYearly = active.filter(function (r) { return r.billing === 'yearly'; });
    const activeFree = active.filter(function (r) { return r.billing === 'free'; });
    const openRecords = records.filter(function (r) { return !isTerminalStatus(r.status); });
    const monthly = monthlySpendingTotal(records);
    const recharge = rechargeSummary(records);
    const lowCount = records.filter(function (r) { return r.status === 'low'; }).length;
    const testingCount = records.filter(function (r) { return r.status === 'testing'; }).length;
    const readyCount = records.filter(function (r) { return r.status === 'ready'; }).length;
    const pending = lowCount + testingCount + readyCount;

    bumpNumber(statMonthlyValue, moneyFixed(monthly));
    statMonthlySub.textContent = openRecords.length
      ? '未结束记录折算 · 年化 ¥' + moneyFixed(monthly * 12)
      : '暂无使用中的付费项';

    bumpNumber(statRechargeValue, moneyFixed(recharge.total));
    statRechargeSub.textContent = rechargeSummaryText(recharge);

    bumpNumber(statActiveValue, String(active.length));
    statActiveSub.textContent = active.length
      ? '月付 ' + activeMonthly.length + ' 项 · 年付 ' + activeYearly.length + ' 项' + (activeFree.length ? ' · 免费 ' + activeFree.length + ' 项' : '')
      : '暂无使用中的记录';

    bumpNumber(statPendingValue, String(pending));
    if (pending) {
      const parts = [];
      if (testingCount) parts.push('待测 ' + testingCount);
      if (readyCount) parts.push('待使用 ' + readyCount);
      if (lowCount) parts.push('待充值 ' + lowCount);
      statPendingSub.textContent = parts.join(' · ');
    } else {
      statPendingSub.textContent = '没有待处理事项';
    }

    /* 额度总览（分桶 + 逐服务 + 底部 3 项摘要）由独立模块 dashboard-quota.js 渲染 */
    if (window.NestLedger && window.NestLedger.dashboardQuota && typeof window.NestLedger.dashboardQuota.render === 'function') {
      window.NestLedger.dashboardQuota.render();
    }
  }

  function renderViewSwitch() {
    viewButtons.forEach(function (btn) {
      const active = btn.dataset.view === state.view;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function moveTabInk() {
    if (!tabInk) return;
    const active = categoryTabs.querySelector('.tab.is-active');
    if (!active) { tabInk.style.opacity = '0'; return; }
    const wrapRect = categoryTabs.getBoundingClientRect();
    const rect = active.getBoundingClientRect();
    const cs = window.getComputedStyle(active);
    const padL = parseFloat(cs.paddingLeft) || 0;
    const padR = parseFloat(cs.paddingRight) || 0;
    const width = Math.max(0, rect.width - padL - padR);
    if (!width) { tabInk.style.opacity = '0'; return; }
    tabInk.style.width = width.toFixed(1) + 'px';
    tabInk.style.transform = 'translateX(' + (rect.left - wrapRect.left + categoryTabs.scrollLeft + padL).toFixed(1) + 'px)';
    tabInk.style.opacity = '1';
  }

  function renderTabs() {
    const counts = { all: state.records.length, subscription: 0, relay: 0 };
    state.records.forEach(function (r) { counts[r.category] += 1; });
    tabButtons.forEach(function (btn) {
      const key = btn.dataset.category;
      const active = filters.category === key;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      const counter = btn.querySelector('[data-tab-count]');
      if (counter) counter.textContent = String(counts[key]);
    });
    moveTabInk();
  }

  function renderChips() {
    const scoped = filters.category === 'all'
      ? state.records
      : state.records.filter(function (r) { return r.category === filters.category; });
    const counts = { all: scoped.length };
    FILTER_STATUSES.forEach(function (key) { if (key !== 'all') counts[key] = 0; });
    scoped.forEach(function (r) { if (counts[r.status] !== undefined) counts[r.status] += 1; });
    chipButtons.forEach(function (btn) {
      const key = btn.dataset.status;
      const active = filters.status === key;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      const counter = btn.querySelector('[data-count]');
      if (counter) counter.textContent = String(counts[key] || 0);
    });
  }

  function renderFooter() {
    var badgeText = syncState === 'error' ? '同步失败' : (syncState === 'busy' ? '同步中…' : '云端已连接');
    if (localBadge) {
      localBadge.classList.toggle('is-error', syncState === 'error');
      localBadge.classList.toggle('is-busy', syncState === 'busy');
      localBadgeText.textContent = badgeText;
      localBadge.title = syncState === 'error'
        ? '最近一次与服务器的同步失败，请检查网络后重试'
        : '记录保存在服务器数据库中，API 密钥加密存储';
    }
    const sideSub = $('sideUserSub');
    if (sideSub) sideSub.textContent = badgeText;
    if (state.lastExportAt) {
      backupState.className = 'backup-state is-backed';
      backupState.innerHTML = icon('check', 13) + '<span>上次备份：' + esc(formatBackupTime(state.lastExportAt)) + '</span>';
    } else {
      backupState.className = 'backup-state';
      backupState.innerHTML = icon('info', 13) + '<span>尚未导出备份</span>';
    }
  }

  function renderSampleBanner() {
    const hasSample = state.records.some(function (r) { return r.sample; });
    sampleBanner.hidden = !hasSample;
  }

  /* =======================================================
     Filtering & sorting
     ======================================================= */
  function recordHaystack(r) {
    const svc = r.category === 'subscription' ? getOfficialService(r.officialService) : null;
    const plan = svc && r.officialPlan ? getOfficialPlan(svc, r.officialPlan) : null;
    const utMeta = usageTypeMeta(r.category, r.usageType);
    const payMode = r.category === 'relay' ? RELAY_PAY_MODES[relayPayModeOf(r)] : null;
    const cycle = r.category === 'relay' ? RELAY_CYCLES[relayCycleKey(r.billing)] : null;
    const freeUnit = r.category === 'relay' && relayPayModeOf(r) === 'free' ? freeUnitMetaOf(r) : null;
    return [
      r.name,
      (r.models || []).join(' '),
      r.endpoint,
      r.site,
      r.quotaNote,
      r.note,
      (Array.isArray(r.tags) ? r.tags : []).join(' '),
      utMeta ? utMeta.label : '',
      r.category === 'subscription' ? [r.usageUnitLabel, subUsageUnitMeta(r).chip].filter(Boolean).join(' ') : '',
      payMode ? payMode.label : '',
      cycle ? cycle.label : '',
      freeUnit ? (freeUnit.modeLabel + ' ' + freeUnit.paramLabel + ' ' + freeUnit.label) : '',
      r.usageParamA,
      r.usageParamB,
      SOURCE_GROUPS[r.sourceGroup] ? SOURCE_GROUPS[r.sourceGroup].label : '',
      STATUS[r.status] ? STATUS[r.status].label : '',
      CATEGORY[r.category] ? CATEGORY[r.category].label : '',
      svc ? (svc.name + ' ' + svc.vendor + ' ' + REGION_META[svc.region].label) : '',
      plan ? plan.name : ''
    ].join(' ').toLowerCase();
  }
  function matchesQuery(record, query) {
    const tokens = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) return true;
    const hay = recordHaystack(record);
    return tokens.every(function (t) { return hay.indexOf(t) !== -1; });
  }
  function hasActiveFilters() {
    return !!filters.kpi || !!filters.tag || filters.category !== 'all' || filters.status !== 'all' || filters.query.trim() !== '' || !!filters.pinned;
  }
  function getVisibleRecords() {
    let list = state.records.filter(function (r) {
      if (filters.kpi && !matchesKpiFilter(r, filters.kpi)) return false;
      if (filters.pinned && !r.pinned) return false;
      if (filters.category !== 'all' && r.category !== filters.category) return false;
      if (filters.status !== 'all' && r.status !== filters.status) return false;
      if (filters.tag && !(Array.isArray(r.tags) && r.tags.some(function (t) { return String(t).toLowerCase() === String(filters.tag).toLowerCase(); }))) return false;
      return matchesQuery(r, filters.query);
    });
    const pinFirst = function (a, b) { return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0); };
    if (filters.sort === 'renewal') {
      list = list.slice().sort(function (a, b) {
        const pin = pinFirst(a, b);
        if (pin) return pin;
        if (a.nextDate && b.nextDate) return a.nextDate < b.nextDate ? -1 : (a.nextDate > b.nextDate ? 1 : 0);
        if (a.nextDate) return -1;
        if (b.nextDate) return 1;
        return 0;
      });
    } else if (filters.sort === 'cost') {
      list = list.slice().sort(function (a, b) { return pinFirst(a, b) || (monthlyCost(b) - monthlyCost(a)); });
    } else if (filters.sort === 'name') {
      list = list.slice().sort(function (a, b) { return pinFirst(a, b) || a.name.localeCompare(b.name, 'zh-CN'); });
    } else {
      list = list.slice().sort(pinFirst);
    }
    return list;
  }
  function resetFilters(includeSort) {
    filters.category = 'all';
    filters.status = 'all';
    filters.query = '';
    filters.pinned = false;
    filters.kpi = '';
    filters.tag = '';
    if (includeSort) filters.sort = 'default';
    searchInput.value = '';
    sortSelect.value = filters.sort;
  }
  function ensureRecordVisible(record) {
    let changed = false;
    if (filters.kpi && !matchesKpiFilter(record, filters.kpi)) { filters.kpi = ''; changed = true; }
    if (filters.tag && !(Array.isArray(record.tags) && record.tags.some(function (t) { return String(t).toLowerCase() === String(filters.tag).toLowerCase(); }))) { filters.tag = ''; changed = true; }
    if (filters.pinned && !record.pinned) { filters.pinned = false; changed = true; }
    if (filters.category !== 'all' && filters.category !== record.category) { filters.category = 'all'; changed = true; }
    if (filters.status !== 'all' && filters.status !== record.status) { filters.status = 'all'; changed = true; }
    if (filters.query.trim() && !matchesQuery(record, filters.query)) { filters.query = ''; searchInput.value = ''; changed = true; }
    return changed;
  }
