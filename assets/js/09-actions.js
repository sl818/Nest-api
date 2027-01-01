/* =========================================================
   Nest台账 · 09-actions.js
   （由 index.html 拆分；复制工具、网格交互、工具栏事件、示例横幅）
   ========================================================= */
'use strict';

  /* =======================================================
     Copy utilities
     ======================================================= */
  function legacyCopy(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }
  function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }
  function flashCopyButton(btn) {
    if (!btn || !btn.isConnected) return;
    if (!btn.classList.contains('is-copied')) btn.dataset.origIcon = btn.innerHTML;
    clearTimeout(btn._copyTimer);
    btn.classList.add('is-copied');
    btn.innerHTML = icon('check', 15);
    if (!prefersReducedMotion() && typeof btn.animate === 'function') {
      btn.animate(
        [{ transform: 'scale(1)' }, { transform: 'scale(1.22)' }, { transform: 'scale(1)' }],
        { duration: 320, easing: 'ease-out' }
      );
    }
    btn._copyTimer = setTimeout(function () {
      btn.classList.remove('is-copied');
      if (btn.dataset.origIcon != null) {
        btn.innerHTML = btn.dataset.origIcon;
        delete btn.dataset.origIcon;
      }
    }, 1000);
  }
  function handleCopy(text, okMessage, btn) {
    if (!text) { showToast('没有可复制的内容', 'info'); return; }
    copyText(text).then(function (ok) {
      if (ok) {
        showToast(okMessage, 'success');
        flashCopyButton(btn);
      } else {
        showToast('复制失败，请手动选中文本后复制', 'error');
      }
    });
  }

  /* =======================================================
     Grid interactions
     ======================================================= */
  function handleRecordAction(event) {
    const btn = event.target.closest('[data-action]');
    if (!btn) return;
    const id = btn.dataset.id;
    const action = btn.dataset.action;
    const record = state.records.find(function (r) { return r.id === id; });
    if (!record) return;
    if (action === 'copy-endpoint') {
      handleCopy(record.endpoint, '已复制「' + record.name + '」的接入地址', btn);
    } else if (action === 'copy-key') {
      copyKeyFromServer(record, btn);
    } else if (action === 'toggle-key') {
      toggleKeyVisibility(record.id, btn);
    } else if (action === 'pin') {
      togglePin(record);
    } else if (action === 'quota-edit') {
      if (window.NestLedgerRelayType && typeof window.NestLedgerRelayType.openQuota === 'function') {
        window.NestLedgerRelayType.openQuota(record.id);
      }
    } else if (action === 'usage-edit') {
      if (window.NestLedgerOfficialUsage && typeof window.NestLedgerOfficialUsage.openUsage === 'function') {
        window.NestLedgerOfficialUsage.openUsage(record.id);
      }
    } else if (action === 'recharge-add') {
      if (window.NestLedgerRecordExtras && typeof window.NestLedgerRecordExtras.openRecharge === 'function') {
        window.NestLedgerRecordExtras.openRecharge(record.id);
      }
    } else if (action === 'tags-edit') {
      if (window.NestLedgerRecordExtras && typeof window.NestLedgerRecordExtras.openTags === 'function') {
        window.NestLedgerRecordExtras.openTags(record.id);
      }
    } else if (action === 'edit') {
      openRecordDialog(record);
    } else if (action === 'detail') {
      if (window.NestLedgerDetail) window.NestLedgerDetail.open(record.id);
    } else if (action === 'delete') {
      askDelete(record);
    }
  }
  function togglePin(record) {
    const next = !record.pinned;
    setSyncState('busy');
    apiRequest('records.php', { body: { action: 'pin', id: record.id, pinned: next } })
      .then(function (res) {
        const index = state.records.findIndex(function (r) { return r.id === record.id; });
        if (index >= 0) state.records[index] = Object.assign({}, res.record, { apiKey: '' });
        renderAll();
        setSyncState('ok');
        if (next) {
          const id = record.id;
          requestAnimationFrame(function () {
            const el = document.querySelector('#ledger [data-record-id="' + id + '"]');
            if (el) el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
          });
        }
        showToast(next ? '已置顶「' + res.record.name + '」' : '已取消置顶「' + res.record.name + '」', 'success');
      })
      .catch(function (err) {
        setSyncState('error');
        showToast('操作失败：' + err.message, 'error');
      });
  }
  recordGrid.addEventListener('click', handleRecordAction);
  recordTableBody.addEventListener('click', handleRecordAction);

  function copyKeyFromServer(record, btn) {
    if (!record.hasKey) return;
    fetchPlainKey(record.id)
      .then(function (plain) { handleCopy(plain, '已复制「' + record.name + '」的 API 密钥', btn); })
      .catch(function (err) {
        if (err && err.cancelled) return;
        showToast('获取密钥失败：' + err.message, 'error');
      });
  }
  function applyKeyVisibility(id, btn, willReveal, plain) {
    const holder = btn.closest('[data-record-id]');
    if (!holder) return;
    const record = state.records.find(function (r) { return r.id === id; });
    const valueEl = holder.querySelector('.key-value');
    if (valueEl) {
      valueEl.textContent = willReveal ? plain : ((record && record.keyMask) || '••••');
      valueEl.classList.toggle('is-revealed', willReveal);
      if (!prefersReducedMotion() && typeof valueEl.animate === 'function') {
        valueEl.animate([{ opacity: .25 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
      }
    }
    btn.innerHTML = icon(willReveal ? 'eyeOff' : 'eye', 14);
    btn.setAttribute('aria-pressed', willReveal ? 'true' : 'false');
    btn.setAttribute('aria-label', (willReveal ? '隐藏' : '显示') + ' API 密钥');
    btn.title = willReveal ? '隐藏密钥' : '显示密钥';
  }
  function toggleKeyVisibility(id, btn) {
    const record = state.records.find(function (r) { return r.id === id; });
    if (!record || !record.hasKey) return;
    if (revealedKeys.has(id)) {
      revealedKeys.delete(id);
      revealedPlain.delete(id); /* 隐藏后立即丢弃内存中的明文 */
      applyKeyVisibility(id, btn, false, '');
      return;
    }
    fetchPlainKey(id)
      .then(function (plain) {
        revealedKeys.add(id);
        applyKeyVisibility(id, btn, true, plain);
      })
      .catch(function (err) {
        if (err && err.cancelled) return;
        showToast('获取密钥失败：' + err.message, 'error');
      });
  }

  emptyState.addEventListener('click', function (event) {
    const btn = event.target.closest('[data-empty-action]');
    if (!btn) return;
    const action = btn.dataset.emptyAction;
    if (action === 'add') openRecordDialog(null);
    else if (action === 'seed') {
      resetFilters(false);
      const samples = buildSampleRecords();
      setSyncState('busy');
      apiRequest('backup.php', { body: { action: 'import', mode: 'merge', records: samples } })
        .then(function () { return loadFromServer(); })
        .then(function () {
          renderAll();
          setSyncState('ok');
          showToast('已载入 ' + samples.length + ' 条示例记录，可随时编辑、删除或清空示例', 'success');
        })
        .catch(function (err) {
          setSyncState('error');
          showToast('载入示例失败：' + err.message, 'error');
        });
    } else if (action === 'clear-filters') {
      resetFilters(false);
      renderAll();
      searchInput.focus({ preventScroll: true });
    }
  });

  /* =======================================================
     Toolbar events
     ======================================================= */
  categoryTabs.addEventListener('click', function (event) {
    const btn = event.target.closest('.tab');
    if (!btn) return;
    const cat = btn.dataset.category;
    if (filters.category === cat) return;
    filters.category = cat;
    renderAll();
  });
  statusChips.addEventListener('click', function (event) {
    const btn = event.target.closest('.chip');
    if (!btn) return;
    const key = btn.dataset.status;
    if (filters.status === key) return;
    filters.status = key;
    renderAll();
  });
  searchInput.addEventListener('input', function () {
    filters.query = searchInput.value;
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(renderListOnly, 110);
  });
  searchInput.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && searchInput.value) {
      event.preventDefault();
      searchInput.value = '';
      filters.query = '';
      renderAll();
    }
  });
  sortSelect.addEventListener('change', function () {
    filters.sort = sortSelect.value;
    renderListOnly();
  });
  viewSwitch.addEventListener('click', function (event) {
    const btn = event.target.closest('.view-btn');
    if (!btn) return;
    const mode = btn.dataset.view === 'table' ? 'table' : 'card';
    if (state.view === mode) return;
    state.view = mode;
    renderViewSwitch();
    renderRecords(null, true);
    apiRequest('records.php', { body: { action: 'view', view: mode } }).catch(function () { /* 偏好保存失败不打断使用 */ });
  });
  clearFiltersBtn.addEventListener('click', function () {
    resetFilters(false);
    renderAll();
  });

  document.addEventListener('keydown', function (event) {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
    const t = event.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if (document.querySelector('dialog[open]')) return;
    const onLedger = /^#\/ledger/.test(window.location.hash || '');
    const target = onLedger ? searchInput : ($('sideSearch') || searchInput);
    event.preventDefault();
    target.focus();
    if (target.select) target.select();
  });

  /* =======================================================
     Sample banner actions
     ======================================================= */
  keepSampleBtn.addEventListener('click', function () {
    setSyncState('busy');
    apiRequest('records.php', { body: { action: 'sample-keep' } })
      .then(function () { return loadFromServer(); })
      .then(function () {
        renderAll();
        setSyncState('ok');
        showToast('示例记录已转为正式记录，可以继续编辑使用', 'success');
      })
      .catch(function (err) {
        setSyncState('error');
        showToast('操作失败：' + err.message, 'error');
      });
  });
  clearSampleBtn.addEventListener('click', function () {
    setSyncState('busy');
    apiRequest('records.php', { body: { action: 'sample-clear' } })
      .then(function () { return loadFromServer(); })
      .then(function () {
        resetFilters(false);
        renderAll();
        setSyncState('ok');
        showToast(state.records.length
          ? '已移除示例记录，保留了你自己的 ' + state.records.length + ' 条记录'
          : '已清空示例数据，可以开始记录自己的台账了', 'success');
      })
      .catch(function (err) {
        setSyncState('error');
        showToast('操作失败：' + err.message, 'error');
      });
  });
