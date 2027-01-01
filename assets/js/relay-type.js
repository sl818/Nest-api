/* =========================================================
   Nest台账 · relay-type.js
   中转站计费体系模块：手动「更新额度」小弹窗
   - 支持两种更新方式：
     减额度（reduce）：填写当前剩余，默认保持基准（已用比例按新剩余重算），可勾选重置基准
     加额度（add）：活动赠送 / 额外领取，填本次新增数量，剩余与基准同时增加，之前已用额度保持不变
   - 额度数值支持最多四位小数（10.0003）；Token 支持 1.3亿 / 100万 写法
   - 卡片 / 详情通过 data-action="quota-edit" 打开；保存后全站同步重算额度状态
   通过 NestLedgerModules 挂接，暴露 window.NestLedgerRelayType / NL.relayType。
   ========================================================= */
(function () {
  'use strict';

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function (NL) {
    if (document.getElementById('quotaDialog')) return;
    var esc = NL.esc;

    var dialog = document.createElement('dialog');
    dialog.id = 'quotaDialog';
    dialog.className = 'modal modal-quota';
    dialog.setAttribute('aria-labelledby', 'quotaDialogTitle');
    dialog.innerHTML =
      '<div class="qd-shell">' +
        '<header class="qd-head">' +
          '<div>' +
            '<p class="modal-eyebrow">UPDATE QUOTA</p>' +
            '<h2 id="quotaDialogTitle">更新额度</h2>' +
            '<p class="qd-sub" id="quotaDialogSub"></p>' +
          '</div>' +
          '<button type="button" class="modal-close" data-close-dialog aria-label="关闭更新额度弹窗">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>' +
          '</button>' +
        '</header>' +
        '<div class="qd-body">' +
          '<div class="qd-modes" id="quotaDialogModes" role="radiogroup" aria-label="更新方式">' +
            '<label class="qd-mode" data-mode="reduce">' +
              '<input type="radio" name="quotaMode" value="reduce" checked>' +
              '<span class="qd-mode-ico">' + icon('minus', 13) + '</span>' +
              '<span class="qd-mode-body"><strong>减额度</strong><small>正常消耗 · 更新当前剩余</small></span>' +
            '</label>' +
            '<label class="qd-mode" data-mode="add">' +
              '<input type="radio" name="quotaMode" value="add">' +
              '<span class="qd-mode-ico">' + icon('plus', 13) + '</span>' +
              '<span class="qd-mode-body"><strong>加额度</strong><small>活动赠送 · 额外领取</small></span>' +
            '</label>' +
          '</div>' +
          '<div class="qd-meta" id="quotaDialogMeta"></div>' +
          '<div class="field">' +
            '<div class="field-head">' +
              '<label for="quotaDialogInput" id="quotaDialogLabel">当前剩余额度</label>' +
              '<span class="field-aside" id="quotaDialogModeTag">减额度</span>' +
            '</div>' +
            '<div class="money-field quota-dialog-money" id="quotaDialogMoney">' +
              '<span class="money-prefix" id="quotaDialogPrefix" aria-hidden="true">¥</span>' +
              '<input class="input" id="quotaDialogInput" type="text" inputmode="decimal" maxlength="16" placeholder="0.00" autocomplete="off">' +
              '<span class="quota-suffix" id="quotaDialogSuffix" hidden></span>' +
            '</div>' +
            '<p class="field-hint" id="quotaDialogHint">填最新查到的额度后点「保存更新」，卡片、表格与详情会同步重算进度条与状态签。</p>' +
            '<p class="field-error" id="quotaDialogError" hidden></p>' +
          '</div>' +
          '<div class="qd-preview" id="quotaDialogPreview" aria-live="polite"></div>' +
          '<label class="qd-check" id="quotaDialogResetWrap">' +
            '<input type="checkbox" id="quotaDialogReset">' +
            '<span id="quotaDialogResetText">刚充值 / 开新卡：把基准重置为本次剩余（标记未使用 0%）</span>' +
          '</label>' +
          '<p class="qd-tip">已用比例 =（基准 − 剩余）÷ 基准；已用 ≥ 80% 标「快用完」，剩余归零标「已用尽」。中转站（含免费试用）均可手动更新额度。</p>' +
        '</div>' +
        '<footer class="qd-foot">' +
          '<button type="button" class="btn btn-outline" data-close-dialog>取消</button>' +
          '<button type="button" class="btn btn-primary" id="quotaDialogSave">保存更新</button>' +
        '</footer>' +
      '</div>';
    document.body.appendChild(dialog);

    var subEl = dialog.querySelector('#quotaDialogSub');
    var metaEl = dialog.querySelector('#quotaDialogMeta');
    var modesEl = dialog.querySelector('#quotaDialogModes');
    var labelEl = dialog.querySelector('#quotaDialogLabel');
    var modeTagEl = dialog.querySelector('#quotaDialogModeTag');
    var moneyEl = dialog.querySelector('#quotaDialogMoney');
    var prefixEl = dialog.querySelector('#quotaDialogPrefix');
    var suffixEl = dialog.querySelector('#quotaDialogSuffix');
    var inputEl = dialog.querySelector('#quotaDialogInput');
    var hintEl = dialog.querySelector('#quotaDialogHint');
    var errorEl = dialog.querySelector('#quotaDialogError');
    var previewEl = dialog.querySelector('#quotaDialogPreview');
    var resetEl = dialog.querySelector('#quotaDialogReset');
    var resetTextEl = dialog.querySelector('#quotaDialogResetText');
    var saveBtn = dialog.querySelector('#quotaDialogSave');

    var currentId = null;
    var saving = false;

    function showDialogError(message) {
      if (!errorEl) return;
      errorEl.textContent = message;
      errorEl.hidden = !message;
      inputEl.setAttribute('aria-invalid', message ? 'true' : 'false');
      if (message) {
        var field = inputEl.closest('.field');
        if (field) field.classList.add('has-error');
      }
    }
    function clearDialogError() {
      if (!errorEl) return;
      errorEl.textContent = '';
      errorEl.hidden = true;
      inputEl.removeAttribute('aria-invalid');
      var field = inputEl.closest('.field');
      if (field) field.classList.remove('has-error');
    }
    function setSaving(state) {
      saving = state;
      if (saveBtn) {
        saveBtn.disabled = state;
        saveBtn.textContent = state ? '保存中…' : '保存更新';
      }
    }
    function getQuotaMode() {
      var checked = dialog.querySelector('input[name="quotaMode"]:checked');
      return checked && checked.value === 'add' ? 'add' : 'reduce';
    }
    function setQuotaMode(mode) {
      Array.prototype.slice.call(dialog.querySelectorAll('input[name="quotaMode"]')).forEach(function (radio) {
        radio.checked = radio.value === mode;
      });
    }
    function inputTextOf(record) {
      var cur = record && record.quotaBalance;
      if (cur === null || cur === undefined) return '';
      return String(cur);
    }
    function previewPct(balance, base) {
      if (base === null || base === undefined || base <= 0 || balance === null || balance === undefined) return '';
      if (balance <= 0) return '已用 100%';
      if (balance >= base) return '已用 0%';
      var pct = Math.round(Math.max(0, Math.min(1, (base - balance) / base)) * 100);
      return '已用 ' + pct + '%';
    }
    function updateQuotaPreview(record) {
      if (!previewEl) return;
      if (!record) { previewEl.innerHTML = ''; return; }
      var mode = getQuotaMode();
      var parsed = parseQuotaInput(inputEl.value);
      var oldBal = record.quotaBalance === null || record.quotaBalance === undefined ? null : Number(record.quotaBalance);
      var oldBase = record.quotaBase === null || record.quotaBase === undefined ? null : Number(record.quotaBase);
      var reset = !!(resetEl && resetEl.checked);
      var fmt = function (v) { return formatQuotaAmount(record, v); };
      if (!parsed.ok || parsed.value === null) {
        previewEl.classList.remove('is-warn');
        previewEl.innerHTML = '<span class="qd-preview-empty">' + (mode === 'add' ? '输入本次新增额度后预览剩余与基准变化' : '输入当前剩余额度后预览已用比例') + '</span>';
        return;
      }
      if (mode === 'add') {
        if (parsed.value <= 0) {
          previewEl.classList.add('is-warn');
          previewEl.innerHTML = '<span class="qd-preview-empty">新增额度需大于 0</span>';
          return;
        }
        var newBal = roundQuotaNumber((oldBal === null ? 0 : oldBal) + parsed.value);
        var baseStart = oldBase === null ? (oldBal === null ? 0 : oldBal) : oldBase;
        var newBase = reset ? newBal : roundQuotaNumber(baseStart + parsed.value);
        previewEl.classList.remove('is-warn');
        var usedTxt = oldBase !== null && oldBase > 0 && oldBal !== null ? Math.max(0, oldBase - oldBal) : null;
        var addState = reset
          ? '已用 0%（重置基准）'
          : ((usedTxt !== null ? '已用 ' + fmt(usedTxt) + ' 不变' : '已用额度不变') + ' · 新比例 ' + previewPct(newBal, newBase).replace(/^已用\s*/, ''));
        previewEl.innerHTML =
          '<span class="qd-pv-item">剩余 <b>' + esc(oldBal === null ? '未填写' : fmt(oldBal)) + ' → ' + esc(fmt(newBal)) + '</b></span>' +
          '<span class="qd-pv-item">基准 <b>' + esc(oldBase === null ? '未设置' : fmt(oldBase)) + ' → ' + esc(fmt(newBase)) + '</b></span>' +
          '<span class="qd-pv-state">' + esc(addState) + '</span>';
        return;
      }
      var newBal2 = parsed.value;
      var newBase2 = (reset || oldBase === null || oldBase <= 0) ? newBal2 : oldBase;
      var warn = !reset && oldBase !== null && oldBase > 0 && newBal2 > oldBase;
      previewEl.classList.toggle('is-warn', warn);
      previewEl.innerHTML =
        '<span class="qd-pv-item">剩余 <b>' + esc(oldBal === null ? '未填写' : fmt(oldBal)) + ' → ' + esc(fmt(newBal2)) + '</b></span>' +
        '<span class="qd-pv-item">基准 <b>' + esc(oldBase === null ? '未设置' : fmt(oldBase)) + ' → ' + esc(fmt(newBase2)) + '</b></span>' +
        '<span class="qd-pv-state">' + esc(reset ? '已用 0%（重置基准）' : previewPct(newBal2, newBase2)) + '</span>' +
        (warn ? '<span class="qd-pv-warn">当前剩余高于基准：若为活动赠送 / 充值到账，建议改用「加额度」或勾选重置基准。</span>' : '');
    }
    function updateModeUI(record) {
      var mode = getQuotaMode();
      var isAdd = mode === 'add';
      var parts = quotaDisplayParts(record) || { label: '额度卡余额', prefix: '¥', suffix: '', valueText: '' };
      dialog.classList.toggle('is-add', isAdd);
      Array.prototype.slice.call(dialog.querySelectorAll('.qd-mode')).forEach(function (el) {
        el.classList.toggle('is-on', el.getAttribute('data-mode') === mode);
      });
      if (labelEl) labelEl.textContent = isAdd ? '本次新增额度' : ('当前' + parts.label);
      if (modeTagEl) modeTagEl.textContent = isAdd ? '加额度' : '减额度';
      if (prefixEl) {
        prefixEl.textContent = parts.prefix || '¥';
        prefixEl.hidden = !parts.prefix;
      }
      if (suffixEl) {
        suffixEl.textContent = parts.suffix || '';
        suffixEl.hidden = !parts.suffix;
      }
      if (moneyEl) {
        moneyEl.classList.toggle('no-prefix', !parts.prefix);
        moneyEl.classList.toggle('has-suffix', !!parts.suffix);
      }
      if (inputEl) {
        const tokenMode = quotaUsesToken(record);
        const percallMode = record.usageType === 'percall';
        inputEl.placeholder = isAdd
          ? (tokenMode ? '例如 100万' : (percallMode ? '例如 100' : '0.0000'))
          : (tokenMode ? '例如 130000000 或 1.3亿' : (percallMode ? '例如 1240' : '0.0000'));
      }
      if (hintEl) {
        if (isAdd) {
          hintEl.textContent = '活动 / 赠送到账：剩余与基准同时增加本次数量，之前已用额度保持不变；支持最多四位小数，Token 可写 1.3亿。';
        } else if (record.quotaBase === null || record.quotaBase === undefined) {
          hintEl.textContent = '这条记录还没有基准额度：保存时会把本次填写的剩余额度自动记为基准（未使用 0%）；支持最多四位小数。';
        } else {
          hintEl.textContent = '填最新查到的' + parts.label + '，基准保持不变（已用比例按最新剩余重算）；支持最多四位小数。';
        }
      }
      if (resetTextEl) {
        resetTextEl.textContent = isAdd
          ? '重置基准为更新后剩余（已用归 0，不保留旧进度）'
          : '刚充值 / 开新卡：把基准重置为本次剩余（标记未使用 0%）';
      }
      updateQuotaPreview(record);
    }
    function fillDialog(record) {
      var parts = quotaDisplayParts(record) || { label: '额度卡余额', prefix: '¥', suffix: '', valueText: '' };
      var shapeMeta = usageTypeMeta('relay', record.usageType);
      var shapeText = shapeMeta ? shapeMeta.label : (relayPayModeOf(record) === 'free' ? ('免费试用 · ' + freeUnitMetaOf(record).modeLabel) : '未设置形态');
      var unitName = parts.suffix || (parts.prefix === '¥' ? '¥' : '');
      var subtitle = record.name + ' · ' + shapeText;
      if (unitName) subtitle += '（' + unitName + '）';
      if (subEl) subEl.textContent = subtitle;
      var baseLabel = (record.usageType === 'token' && relayPayModeOf(record) !== 'free') ? '总额度' : '基准额度';
      var baseText = record.quotaBase !== null && record.quotaBase !== undefined
        ? formatQuotaAmount(record, record.quotaBase)
        : '未设置（首次保存自动取本次剩余）';
      var upd = quotaUpdatedInfo(record.quotaUpdatedAt);
      if (metaEl) {
        metaEl.innerHTML =
          '<span>' + esc(baseLabel) + ' <b>' + esc(baseText) + '</b></span>' +
          '<span>上次更新 <b title="' + esc(upd.title) + '">' + esc(upd.text) + '</b></span>';
      }
      setQuotaMode('reduce');
      if (inputEl) inputEl.value = inputTextOf(record);
      if (resetEl) resetEl.checked = false;
      clearDialogError();
      updateModeUI(record);
    }

    function openQuota(id) {
      var record = NL.getRecord ? NL.getRecord(id) : null;
      if (!record || record.category !== 'relay') return;
      currentId = record.id;
      fillDialog(record);
      if (NL.openDialog) NL.openDialog(dialog);
      else if (!dialog.open) dialog.showModal();
      requestAnimationFrame(function () {
        if (!dialog.open) return;
        try { inputEl.focus(); inputEl.select(); } catch (e) { /* 忽略 */ }
      });
    }

    function submitQuota() {
      if (saving || !currentId) return;
      var record = NL.getRecord ? NL.getRecord(currentId) : null;
      if (!record) { dialog.close(); return; }
      var mode = getQuotaMode();
      var parsed = parseQuotaInput(inputEl.value);
      if (mode === 'add') {
        if (!parsed.ok || parsed.value === null || parsed.value <= 0) {
          showDialogError('请输入大于 0 的新增额度（支持最多四位小数，Token 可写 1.3亿）');
          try { inputEl.focus(); inputEl.select(); } catch (e) { /* 忽略 */ }
          return;
        }
      } else if (!parsed.ok || parsed.value === null) {
        showDialogError('请输入有效的剩余额度（≥ 0，支持最多四位小数，Token 可写 1.3亿）');
        try { inputEl.focus(); inputEl.select(); } catch (e) { /* 忽略 */ }
        return;
      }
      clearDialogError();
      setSaving(true);
      var id = currentId;
      var resetBase = !!(resetEl && resetEl.checked);
      var payload = mode === 'add'
        ? { action: 'quota', id: id, mode: 'add', amount: parsed.value, resetBase: resetBase }
        : { action: 'quota', id: id, mode: 'reduce', quotaBalance: parsed.value, resetBase: resetBase };
      NL.apiRequest('records.php', { body: payload })
        .then(function (res) {
          var saved = res.record;
          var list = state.records || [];
          var idx = list.findIndex(function (r) { return r.id === saved.id; });
          if (idx >= 0) list[idx] = saved;
          NL.renderAll();
          var detailDialog = document.getElementById('detailDialog');
          if (detailDialog && detailDialog.open && window.NestLedgerDetail) window.NestLedgerDetail.open(saved.id);
          setSaving(false);
          dialog.close();
          NL.showToast((mode === 'add' ? '已增加「' : '已更新「') + saved.name + '」' + (mode === 'add' ? '额度，当前剩余 ' : '的额度为 ') + formatQuotaAmount(saved, saved.quotaBalance), 'success');
        })
        .catch(function (err) {
          setSaving(false);
          showDialogError('保存失败：' + err.message);
          NL.showToast('更新额度失败：' + err.message, 'error');
        });
    }

    if (saveBtn) saveBtn.addEventListener('click', submitQuota);
    if (modesEl) {
      modesEl.addEventListener('change', function (event) {
        if (!event.target || event.target.name !== 'quotaMode') return;
        var record = NL.getRecord ? NL.getRecord(currentId) : null;
        if (inputEl) inputEl.value = event.target.value === 'add' ? '' : inputTextOf(record);
        clearDialogError();
        updateModeUI(record);
        requestAnimationFrame(function () {
          try { inputEl.focus(); inputEl.select(); } catch (e) { /* 忽略 */ }
        });
      });
    }
    if (inputEl) {
      inputEl.addEventListener('input', function () {
        clearDialogError();
        var record = NL.getRecord ? NL.getRecord(currentId) : null;
        updateQuotaPreview(record);
      });
      inputEl.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') {
          event.preventDefault();
          submitQuota();
        }
      });
    }
    if (resetEl) {
      resetEl.addEventListener('change', function () {
        var record = NL.getRecord ? NL.getRecord(currentId) : null;
        updateQuotaPreview(record);
      });
    }
    dialog.addEventListener('close', function () {
      currentId = null;
      setSaving(false);
      clearDialogError();
    });

    window.NestLedgerRelayType = { openQuota: openQuota, dialog: dialog };
    if (NL && typeof NL === 'object') {
      NL.relayType = { openQuota: openQuota };
    }
  });
})();
