/* =========================================================
   Nest台账 · 12-init.js
   （由 index.html 拆分；初始化与模块装配）
   ========================================================= */
'use strict';

  /* =======================================================
     Initialisation
     ======================================================= */
  addBtn.addEventListener('click', function () { openRecordDialog(null); });
  function updateScrollState() {
    if (!topbar) return;
    const doc = document.documentElement;
    const max = doc.scrollHeight - window.innerHeight;
    const progress = max > 8 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
    topbar.style.setProperty('--scroll-progress', progress.toFixed(4));
    topbar.classList.toggle('is-scrolled', window.scrollY > 6);
  }
  let scrollRaf = 0;
  window.addEventListener('scroll', function () {
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(function () { scrollRaf = 0; updateScrollState(); });
  }, { passive: true });
  let resizeRaf = 0;
  window.addEventListener('resize', function () {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(function () { resizeRaf = 0; moveTabInk(); });
  });

  /* 对外命名空间：供 assets/js 下的独立功能模块挂接，避免继续往本文件堆代码 */
  window.NestLedger = {
    version: 1,
    apiRequest: apiRequest,
    showToast: showToast,
    esc: esc,
    icon: icon,
    modelIconHtml: modelIconHtml,
    openDialog: openDialog,
    closeDialog: closeDialog,
    renderAll: renderAll,
    renderListOnly: renderListOnly,
    renderSummary: renderSummary,
    updateDirtyHint: updateDirtyHint,
    localMigration: maybeOfferLocalMigration,
    exportJson: exportJson,
    openDetail: function (id) {
      if (window.NestLedgerDetail) window.NestLedgerDetail.open(id);
    },
    closeDetail: function () {
      if (window.NestLedgerDetail) window.NestLedgerDetail.close();
    },
    maxModels: MAX_MODELS,
    getRecord: function (id) { return state.records.find(function (r) { return r.id === id; }); },
    getSelectedModels: function () { return selectedModels.slice(); },
    setSelectedModels: function (list) {
      selectedModels = (list || []).slice(0, MAX_MODELS);
      renderSelectedModels();
      updateDirtyHint();
    }
  };
  (window.NestLedgerModules || []).forEach(function (register) {
    try { register(window.NestLedger); } catch (e) { console.error('[NestLedger] 模块加载失败：', e); }
  });

  populateOfficialServiceSelect();
  populateCurrencySelect();
  populateUsageSelects();
  updateTodayLabel();
  renderAll();
  requestAnimationFrame(moveTabInk);
  boot();
