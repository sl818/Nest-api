/* =========================================================
   Nest台账 · 11-backup.js
   （由 index.html 拆分；删除流程、导出与导入）
   ========================================================= */
'use strict';

  /* =======================================================
     Delete flow
     ======================================================= */
  /* =======================================================
     Confirm dialog（复用 confirmDialog：删除记录 / 覆盖导入 / 切换用量类型）
     ======================================================= */
  const confirmTitleEl = $('confirmTitle');
  const confirmBodyEl = confirmDialog ? confirmDialog.querySelector('.confirm-body') : null;
  const confirmDefaultMsgEl = confirmDialog ? confirmDialog.querySelector('.confirm-body p') : null;
  const confirmDefaultTitle = confirmTitleEl ? confirmTitleEl.textContent : '';
  const confirmDefaultBtnText = confirmDeleteBtn ? confirmDeleteBtn.textContent : '';
  let confirmActionTextEl = null;
  let pendingConfirmAction = null;

  function ensureConfirmActionText() {
    if (confirmActionTextEl || !confirmBodyEl) return confirmActionTextEl;
    confirmActionTextEl = document.createElement('p');
    confirmActionTextEl.id = 'confirmActionText';
    confirmActionTextEl.hidden = true;
    confirmBodyEl.appendChild(confirmActionTextEl);
    return confirmActionTextEl;
  }
  function restoreConfirmDialog() {
    if (confirmTitleEl) confirmTitleEl.textContent = confirmDefaultTitle;
    if (confirmDeleteBtn) confirmDeleteBtn.textContent = confirmDefaultBtnText;
    if (confirmDefaultMsgEl) confirmDefaultMsgEl.hidden = false;
    if (confirmActionTextEl) {
      confirmActionTextEl.hidden = true;
      confirmActionTextEl.textContent = '';
    }
  }
  /* 通用确认弹窗（不输密码）：确认 → onConfirm；取消 / Esc / 点遮罩 → onCancel */
  function openConfirmAction(options) {
    const opts = options || {};
    if (!confirmDialog || !confirmDeleteBtn) {
      if (typeof opts.onConfirm === 'function') opts.onConfirm();
      return;
    }
    const textEl = ensureConfirmActionText();
    pendingDeleteId = null;
    pendingConfirmAction = { onConfirm: opts.onConfirm || null, onCancel: opts.onCancel || null };
    if (confirmTitleEl) confirmTitleEl.textContent = opts.title || '请确认';
    if (confirmDeleteBtn) confirmDeleteBtn.textContent = opts.confirmText || '确认';
    if (confirmDefaultMsgEl) confirmDefaultMsgEl.hidden = true;
    if (textEl) {
      textEl.textContent = opts.message || '';
      textEl.hidden = false;
    }
    openDialog(confirmDialog);
  }

  function askDelete(record) {
    pendingConfirmAction = null;
    restoreConfirmDialog();
    pendingDeleteId = record.id;
    confirmName.textContent = record.name;
    openDialog(confirmDialog);
  }
  confirmDeleteBtn.addEventListener('click', function () {
    if (pendingConfirmAction) {
      const action = pendingConfirmAction;
      pendingConfirmAction = null;
      closeDialog(confirmDialog);
      restoreConfirmDialog();
      if (typeof action.onConfirm === 'function') action.onConfirm();
      return;
    }
    const id = pendingDeleteId;
    pendingDeleteId = null;
    closeDialog(confirmDialog);
    if (!id) return;
    const removed = state.records.find(function (r) { return r.id === id; });
    if (!removed) return;
    setSyncState('busy');
    apiRequest('records.php', { body: { action: 'delete', id: id } })
      .then(function () {
        const index = state.records.findIndex(function (r) { return r.id === id; });
        if (index >= 0) state.records.splice(index, 1);
        revealedKeys.delete(id);
        revealedPlain.delete(id);
        renderAll();
        setSyncState('ok');
        showToast('已删除「' + removed.name + '」', 'success');
      })
      .catch(function (err) {
        setSyncState('error');
        showToast('删除失败：' + err.message, 'error');
      });
  });
  confirmDialog.addEventListener('close', function () {
    pendingDeleteId = null;
    if (pendingConfirmAction) {
      const action = pendingConfirmAction;
      pendingConfirmAction = null;
      restoreConfirmDialog();
      if (typeof action.onCancel === 'function') action.onCancel();
      return;
    }
    restoreConfirmDialog();
  });

  /* =======================================================
     Export backup（POST + 当前登录密码二次验证；默认加密 .nestbak）
     ======================================================= */
  let exportSubmitting = false;

  function showExportError(message) {
    if (!exportError) return;
    exportError.hidden = !message;
    exportError.textContent = message || '';
  }

  /* 切换加密 / 明文：显隐对应区域并同步 required / disabled */
  function setExportFormat(format) {
    const isPlain = format === 'plain';
    if (exportPassWrap) exportPassWrap.hidden = isPlain;
    if (exportPlainWarn) exportPlainWarn.hidden = !isPlain;
    if (exportPass) {
      exportPass.disabled = isPlain;
      exportPass.required = !isPlain;
    }
    if (exportPass2) {
      exportPass2.disabled = isPlain;
      exportPass2.required = !isPlain;
    }
    if (exportAckPlain) exportAckPlain.disabled = !isPlain;
  }

  function currentExportFormat() {
    if (!exportForm) return 'encrypted';
    const picked = exportForm.querySelector('input[name="exportFormat"]:checked');
    return picked && picked.value === 'plain' ? 'plain' : 'encrypted';
  }

  function setExportSubmitting(flag) {
    exportSubmitting = flag;
    if (!exportSubmit) return;
    exportSubmit.disabled = flag;
    exportSubmit.textContent = flag ? '正在生成…' : '导出备份';
  }

  function openExportDialog() {
    if (!exportDialog || !exportForm) return;
    exportForm.reset();
    const enc = exportForm.querySelector('input[name="exportFormat"][value="encrypted"]');
    if (enc) enc.checked = true;
    setExportFormat('encrypted');
    showExportError('');
    setExportSubmitting(false);
    openDialog(exportDialog);
    setTimeout(function () {
      if (exportDialog.open && exportLoginPass) {
        try { exportLoginPass.focus({ preventScroll: true }); } catch (e) { exportLoginPass.focus(); }
      }
    }, 30);
  }

  /* 对外兼容入口（NestLedger.exportJson / 所有导出触发按钮统一打开导出弹窗） */
  function exportJson() {
    openExportDialog();
  }

  function downloadTextFile(filename, text) {
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1600);
  }

  function fallbackExportName(ext) {
    const now = new Date();
    return 'nest-ledger-backup-' + localDateString(now) + '-' + pad2(now.getHours()) + pad2(now.getMinutes()) + '.' + ext;
  }

  if (exportForm) {
    Array.prototype.forEach.call(exportForm.querySelectorAll('input[name="exportFormat"]'), function (radio) {
      radio.addEventListener('change', function () {
        if (!radio.checked) return;
        setExportFormat(radio.value === 'plain' ? 'plain' : 'encrypted');
        showExportError('');
      });
    });
    exportForm.addEventListener('submit', function (event) {
      event.preventDefault();
      if (exportSubmitting) return;
      const format = currentExportFormat();
      const password = exportLoginPass ? exportLoginPass.value : '';
      if (!password) {
        showExportError('请输入当前登录密码');
        if (exportLoginPass) exportLoginPass.focus();
        return;
      }
      const requestBody = { action: 'export', password: password, format: format };
      if (format === 'encrypted') {
        const pass1 = exportPass ? exportPass.value : '';
        const pass2 = exportPass2 ? exportPass2.value : '';
        const passLen = Array.from(pass1).length;
        if (passLen < 8) {
          showExportError('导出密码至少 8 个字符');
          if (exportPass) exportPass.focus();
          return;
        }
        if (passLen > 128) {
          showExportError('导出密码不能超过 128 个字符');
          if (exportPass) exportPass.focus();
          return;
        }
        if (pass1 !== pass2) {
          showExportError('两次输入的导出密码不一致');
          if (exportPass2) exportPass2.focus();
          return;
        }
        requestBody.passphrase = pass1;
      } else {
        if (!exportAckPlain || !exportAckPlain.checked) {
          showExportError('请先勾选确认已在安全环境中保存明文文件');
          return;
        }
        requestBody.ackPlain = true;
      }
      showExportError('');
      setExportSubmitting(true);
      setSyncState('busy');
      apiRequest('backup.php', { body: requestBody })
        .then(function (data) {
          setExportSubmitting(false);
          const isPlain = data.format === 'plain';
          const envelope = data.envelope || null;
          const payload = data.payload || null;
          const exportedAt = (envelope && envelope.exportedAt) || (payload && payload.exportedAt) || null;
          const count = envelope && typeof envelope.count === 'number'
            ? envelope.count
            : (payload && typeof payload.count === 'number' ? payload.count : state.records.length);
          const filename = data.filename || fallbackExportName(isPlain ? 'json' : 'nestbak');
          downloadTextFile(filename, JSON.stringify((isPlain ? payload : envelope) || {}, null, 2));
          exportForm.reset();
          setExportFormat('encrypted');
          closeDialog(exportDialog);
          state.lastExportAt = exportedAt || state.lastExportAt;
          renderFooter();
          if (window.NestLedger && window.NestLedger.shell && typeof window.NestLedger.shell.refresh === 'function') window.NestLedger.shell.refresh();
          setSyncState('ok');
          if (isPlain) {
            showToast('已导出 ' + count + ' 条记录；文件包含明文密钥，请妥善保管', 'success');
          } else {
            showToast('已导出加密备份（' + count + ' 条记录），请牢记导出密码', 'success');
          }
        })
        .catch(function (err) {
          setExportSubmitting(false);
          setSyncState('error');
          const message = (err && err.message) || '导出失败，请重试';
          if (exportDialog && exportDialog.open) {
            showExportError(message);
          } else if (!err || err.status !== 401) {
            showToast('导出失败：' + message, 'error');
          }
        });
    });
  }
  if (exportDialog) {
    /* 任何关闭方式（取消 / Esc / 点遮罩 / 401 清理）统一清空敏感输入与错误 */
    exportDialog.addEventListener('close', function () {
      setExportSubmitting(false);
      showExportError('');
      if (exportForm) exportForm.reset();
      setExportFormat('encrypted');
    });
  }
  if (exportBtn) exportBtn.addEventListener('click', openExportDialog);
  Array.prototype.forEach.call(document.querySelectorAll('[data-export-trigger]'), function (btn) {
    btn.addEventListener('click', openExportDialog);
  });

  /* =======================================================
     Import backup（.nestbak 加密包先解密；旧 .json / 数组直接预览）
     ======================================================= */
  function isEncryptedBackup(data) {
    return !!(data && typeof data === 'object' && !Array.isArray(data) && data.format === 'encrypted-backup');
  }

  function parseImportData(data) {
    if (isEncryptedBackup(data)) {
      throw new Error('这是加密备份文件（.nestbak），请输入导出密码后再导入');
    }
    let list;
    if (Array.isArray(data)) list = data;
    else if (data && typeof data === 'object' && Array.isArray(data.records)) list = data.records;
    else throw new Error('未找到记录列表（需要包含 records 数组）');
    if (!list.length) throw new Error('文件中没有可导入的记录');
    const used = new Set();
    const records = [];
    let skipped = 0;
    for (let i = 0; i < list.length; i++) {
      const rec = normalizeRecord(list[i], { usedIds: used, keepSample: false, forImport: true });
      if (rec) records.push(rec); else skipped += 1;
    }
    if (!records.length) throw new Error('文件中的记录缺少名称或格式不正确，无法导入');
    return {
      records: records,
      total: list.length,
      skipped: skipped,
      exportedAt: (!Array.isArray(data) && data && normalizeIsoDate(data.exportedAt)) || null
    };
  }

  function parseImportText(text, parsedData) {
    let data = parsedData;
    if (data === undefined) {
      try {
        data = JSON.parse(String(text || '').replace(/^\uFEFF/, ''));
      } catch (e) {
        throw new Error('文件不是有效的 JSON 格式');
      }
    }
    return parseImportData(data);
  }

  let importOpenedAt = 0; /* 仅作会话记录（打开导入弹窗时的毫秒时间戳），不参与覆盖禁用判定 */

  /* 覆盖导入强约束（口径定版 · 方案 A）：
     E = state.lastExportAt（为空 / 解析失败视为未导出）；M = max(records.updatedAt)（无有效值视为 0）
     - 未导出 → 禁用「请先导出备份，再执行覆盖导入」
     - M > E（导出后又改了数据）→ 禁用「导出之后数据已变更，请重新导出备份」
     - M <= E → 启用 */
  function importReplaceGuard() {
    const rawExport = state.lastExportAt;
    const exportMs = rawExport ? Date.parse(rawExport) : NaN;
    if (!rawExport || isNaN(exportMs)) {
      return { allowed: false, message: '请先导出备份，再执行覆盖导入' };
    }
    let latestMs = 0;
    (state.records || []).forEach(function (rec) {
      if (!rec || !rec.updatedAt) return;
      const ms = Date.parse(rec.updatedAt);
      if (!isNaN(ms) && ms > latestMs) latestMs = ms;
    });
    if (latestMs > exportMs) {
      return { allowed: false, message: '导出之后数据已变更，请重新导出备份' };
    }
    return { allowed: true, message: '' };
  }

  function applyImportReplaceGuard() {
    if (!importReplaceBtn) return;
    const guard = importReplaceGuard();
    const hint = $('importReplaceGuard');
    importReplaceBtn.disabled = !guard.allowed;
    importReplaceBtn.classList.toggle('is-locked', !guard.allowed);
    if (hint) {
      hint.hidden = guard.allowed;
      hint.textContent = guard.allowed ? '' : guard.message;
    }
    if (guard.allowed) importReplaceBtn.removeAttribute('aria-describedby');
    else importReplaceBtn.setAttribute('aria-describedby', 'importReplaceGuard');
  }

  function openImportDialog(parsed, file) {
    pendingImport = parsed;
    importOpenedAt = Date.now(); /* 仅作会话记录，不参与禁用判定 */
    importFileName.textContent = file.name;
    importFileMeta.textContent = formatBytes(file.size) + ' · ' + (parsed.exportedAt ? '导出于 ' + formatDateTime(parsed.exportedAt) : '未标注导出时间');
    const subCount = parsed.records.filter(function (r) { return r.category === 'subscription'; }).length;
    const relayCount = parsed.records.length - subCount;
    importStats.innerHTML = '' +
      '<span class="import-chip"><strong>' + parsed.records.length + '</strong> 条有效记录</span>' +
      '<span class="import-chip"><i class="dot"></i>官方订阅 ' + subCount + '</span>' +
      '<span class="import-chip"><i class="dot relay"></i>中转站 ' + relayCount + '</span>';
    if (parsed.skipped > 0) {
      importSkipped.hidden = false;
      importSkipped.textContent = '文件中共有 ' + parsed.total + ' 条数据，其中 ' + parsed.skipped + ' 条缺少名称或格式不正确，已跳过。';
    } else {
      importSkipped.hidden = true;
      importSkipped.textContent = '';
    }
    const existingCount = state.records.length;
    importExistingLabel.textContent = existingCount ? '共 ' + existingCount + ' 条记录' : '暂无记录';
    importMergeDesc.textContent = existingCount
      ? '保留现有记录；相同 ID 更新，其余追加。'
      : '当前台账为空，直接写入文件中的全部记录。';
    importReplaceDesc.textContent = existingCount
      ? '清空当前 ' + existingCount + ' 条记录，仅保留文件内容。'
      : '当前台账为空，写入文件中的全部记录。';
    applyImportReplaceGuard();
    openDialog(importDialog);
  }

  /* 加密备份解锁弹窗：输导出密码 → POST decrypt → 得到的明文 payload 走现有预览 / 合并 / 覆盖流程 */
  let pendingUnlock = null;
  let unlockSubmitting = false;

  function showUnlockError(message) {
    if (!unlockError) return;
    unlockError.hidden = !message;
    unlockError.textContent = message || '';
  }

  function setUnlockSubmitting(flag) {
    unlockSubmitting = flag;
    if (!unlockSubmit) return;
    unlockSubmit.disabled = flag;
    unlockSubmit.textContent = flag ? '正在解密…' : '解密并预览';
  }

  function openUnlockDialog(envelope, file) {
    if (!unlockDialog || !unlockForm) {
      showToast('导入失败：当前页面不支持加密备份', 'error');
      return;
    }
    pendingUnlock = { envelope: envelope, file: file };
    unlockForm.reset();
    showUnlockError('');
    setUnlockSubmitting(false);
    if (unlockFileName) unlockFileName.textContent = file.name;
    if (unlockFileMeta) {
      const meta = [formatBytes(file.size)];
      if (envelope.exportedAt && normalizeIsoDate(envelope.exportedAt)) meta.push('导出于 ' + formatDateTime(envelope.exportedAt));
      if (typeof envelope.count === 'number') meta.push(envelope.count + ' 条记录');
      unlockFileMeta.textContent = meta.join(' · ');
    }
    openDialog(unlockDialog);
    setTimeout(function () {
      if (unlockDialog.open && unlockPass) {
        try { unlockPass.focus({ preventScroll: true }); } catch (e) { unlockPass.focus(); }
      }
    }, 30);
  }

  if (unlockDialog) {
    /* 任何关闭方式统一丢弃待解密信封与密码输入（成功路径已在 close 前捕获当前对象） */
    unlockDialog.addEventListener('close', function () {
      pendingUnlock = null;
      setUnlockSubmitting(false);
      showUnlockError('');
      if (unlockForm) unlockForm.reset();
    });
  }
  if (unlockForm) {
    unlockForm.addEventListener('submit', function (event) {
      event.preventDefault();
      if (unlockSubmitting) return;
      const current = pendingUnlock;
      if (!current) return;
      const passphrase = unlockPass ? unlockPass.value : '';
      if (!passphrase) {
        showUnlockError('请输入导出密码');
        if (unlockPass) unlockPass.focus();
        return;
      }
      showUnlockError('');
      setUnlockSubmitting(true);
      apiRequest('backup.php', { body: { action: 'decrypt', passphrase: passphrase, envelope: current.envelope } })
        .then(function (data) {
          const payload = data && data.payload ? data.payload : null;
          if (!payload) throw new Error('导入失败，请检查文件内容后重试');
          let parsed;
          try {
            parsed = parseImportText('', payload);
          } catch (e) {
            throw new Error((e && e.message) || '文件中没有可导入的记录');
          }
          closeDialog(unlockDialog);
          openImportDialog(parsed, current.file);
        })
        .catch(function (err) {
          setUnlockSubmitting(false);
          if (err && err.status === 401) return; /* 会话失效：handleUnauthorized 已关闭弹窗并转入登录闸门 */
          if (!unlockDialog.open) return;
          if (unlockPass) unlockPass.value = '';
          showUnlockError((err && err.message) || '解密失败，请重试');
          if (unlockPass) {
            try { unlockPass.focus({ preventScroll: true }); } catch (e) { unlockPass.focus(); }
          }
        });
    });
  }

  function handleImportFile(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      importFileInput.value = '';
      showToast('导入失败：文件过大（上限 5 MB）', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = function () {
      try {
        let data;
        try {
          data = JSON.parse(String(reader.result || '').replace(/^\uFEFF/, ''));
        } catch (e) {
          throw new Error('文件不是有效的 JSON 格式');
        }
        if (isEncryptedBackup(data)) {
          openUnlockDialog(data, file);
          return;
        }
        const parsed = parseImportText('', data);
        openImportDialog(parsed, file);
      } catch (err) {
        showToast('导入失败：' + (err && err.message ? err.message : '无法读取该文件'), 'error');
      } finally {
        importFileInput.value = '';
      }
    };
    reader.onerror = function () {
      importFileInput.value = '';
      showToast('导入失败：无法读取该文件，请重试', 'error');
    };
    reader.readAsText(file, 'utf-8');
  }

  importBtn.addEventListener('click', function () {
    importFileInput.value = '';
    importFileInput.click();
  });
  importFileInput.addEventListener('change', function () {
    const file = importFileInput.files && importFileInput.files[0];
    if (!file) return;
    handleImportFile(file);
  });

  /* 拖拽区：点击走同一导入入口；拖入 .json / .nestbak 文件直接解析 */
  const dropZone = $('dropZone');
  if (dropZone) {
    dropZone.addEventListener('click', function () {
      importFileInput.value = '';
      importFileInput.click();
    });
    ['dragenter', 'dragover'].forEach(function (evt) {
      dropZone.addEventListener(evt, function (event) {
        event.preventDefault();
        event.stopPropagation();
        dropZone.classList.add('is-over');
      });
    });
    dropZone.addEventListener('dragleave', function (event) {
      event.preventDefault();
      if (event.target === dropZone) dropZone.classList.remove('is-over');
    });
    dropZone.addEventListener('drop', function (event) {
      event.preventDefault();
      event.stopPropagation();
      dropZone.classList.remove('is-over');
      const files = event.dataTransfer && event.dataTransfer.files;
      const file = files && files[0];
      if (!file) return;
      if (!/\.(json|nestbak)$/i.test(file.name) && file.type !== 'application/json') {
        showToast('导入失败：请选择 .json 或 .nestbak 备份文件', 'error');
        return;
      }
      handleImportFile(file);
    });
  }

  function runServerImport(mode) {
    const pending = pendingImport;
    if (!pending) return;
    closeDialog(importDialog);
    setSyncState('busy');
    apiRequest('backup.php', { body: { action: 'import', mode: mode, records: pending.records } })
      .then(function (res) {
        return loadFromServer().then(function () { return res; });
      })
      .then(function (res) {
        resetFilters(true);
        renderAll();
        setSyncState('ok');
        if (mode === 'replace') {
          showToast('已从备份恢复 ' + state.records.length + ' 条记录', 'success');
          return;
        }
        const parts = [];
        if (res.added) parts.push('新增 ' + res.added + ' 条');
        if (res.updated) parts.push('更新 ' + res.updated + ' 条');
        const detail = parts.length ? '（' + parts.join('，') + '）' : '';
        showToast('已合并导入 ' + pending.records.length + ' 条记录' + detail, 'success');
      })
      .catch(function (err) {
        setSyncState('error');
        showToast((err && err.message) || '导入失败，请检查文件内容后重试', 'error');
      });
  }
  importMergeBtn.addEventListener('click', function () { runServerImport('merge'); });
  importReplaceBtn.addEventListener('click', function () {
    if (!pendingImport) return;
    const guard = importReplaceGuard();
    if (!guard.allowed) {
      applyImportReplaceGuard();
      return;
    }
    openConfirmAction({
      title: '覆盖恢复当前台账？',
      message: '将清空当前 ' + state.records.length + ' 条记录，仅保留文件内容。此操作无法撤销。',
      confirmText: '确认覆盖',
      onConfirm: function () { runServerImport('replace'); }
    });
  });
