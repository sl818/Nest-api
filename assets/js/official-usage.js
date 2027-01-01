/* =========================================================
   Nest台账 · official-usage.js
   官方订阅 V2 手动用量模块：「更新用量 / 更新额度 / 更新余额」小弹窗
   - 窗口型：5 小时窗已用 % + 每周窗已用 %（可留空其一）
   - 订阅额度型：计量单位 / 自定义单位名 / 已用 / 总量 / 重置周期 / 加油包余额
   - 余额制：当前余额（已用比例由充值记录累计入账推导，不单独存百分比）
   只做手动记录，不登录官方账号、不抓取；保存后卡片 / 表格 / 详情同步刷新。
   通过 NestLedgerModules 挂接，暴露 window.NestLedgerOfficialUsage / NL.officialUsage。
   ========================================================= */
(function () {
  'use strict';

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function (NL) {
    if (document.getElementById('usageDialog')) return;
    var esc = NL.esc;

    var dialog = document.createElement('dialog');
    dialog.id = 'usageDialog';
    dialog.className = 'modal modal-quota modal-official-usage';
    dialog.setAttribute('aria-labelledby', 'usageDialogTitle');
    var unitOptions = SUB_USAGE_UNIT_ORDER.map(function (key) {
      var u = SUB_USAGE_UNITS[key];
      return '<option value="' + esc(key) + '">' + esc(u.label) + '</option>';
    }).join('');
    var resetOptions = SUB_USAGE_RESET_ORDER.map(function (key) {
      var c = SUB_USAGE_RESET_CYCLES[key];
      return '<option value="' + esc(key) + '">' + esc(c.label) + '</option>';
    }).join('');
    dialog.innerHTML =
      '<div class="qd-shell">' +
        '<header class="qd-head">' +
          '<div>' +
            '<p class="modal-eyebrow" id="usageDialogEyebrow">手动记录</p>' +
            '<h2 id="usageDialogTitle">更新用量</h2>' +
            '<p class="qd-sub" id="usageDialogSub"></p>' +
          '</div>' +
          '<button type="button" class="modal-close" data-close-dialog aria-label="关闭用量弹窗">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>' +
          '</button>' +
        '</header>' +
        '<div class="qd-body">' +
          '<div class="of-form-grid" id="usageFldWindow">' +
            '<label class="field">' +
              '<span class="field-label">5 小时窗已用（%）</span>' +
              '<input class="input" id="usageWin5" type="number" inputmode="decimal" min="0" max="100" step="any" placeholder="留空表示暂不记录" autocomplete="off">' +
            '</label>' +
            '<label class="field">' +
              '<span class="field-label">每周窗已用（%）</span>' +
              '<input class="input" id="usageWeek" type="number" inputmode="decimal" min="0" max="100" step="any" placeholder="留空表示暂不记录" autocomplete="off">' +
            '</label>' +
          '</div>' +
          '<div class="of-form-grid" id="usageFldQuota" hidden>' +
            '<label class="field">' +
              '<span class="field-label">计量单位</span>' +
              '<select class="input" id="usageUnit">' + unitOptions + '</select>' +
            '</label>' +
            '<label class="field">' +
              '<span class="field-label">重置周期</span>' +
              '<select class="input" id="usageReset">' + resetOptions + '</select>' +
            '</label>' +
            '<label class="field" id="usageCustomField" hidden>' +
              '<span class="field-label">自定义单位名</span>' +
              '<input class="input" id="usageCustomLabel" type="text" maxlength="12" placeholder="例如 AFP" autocomplete="off">' +
            '</label>' +
            '<label class="field">' +
              '<span class="field-label">已用</span>' +
              '<input class="input" id="usageUsed" type="text" inputmode="decimal" maxlength="18" placeholder="0" autocomplete="off">' +
            '</label>' +
            '<label class="field">' +
              '<span class="field-label">总量</span>' +
              '<input class="input" id="usageTotal" type="text" inputmode="decimal" maxlength="18" placeholder="0" autocomplete="off">' +
            '</label>' +
            '<label class="field">' +
              '<span class="field-label">加油包余额（选填，¥）</span>' +
              '<input class="input" id="usageAddon" type="text" inputmode="decimal" maxlength="12" placeholder="例如 12.50" autocomplete="off">' +
            '</label>' +
          '</div>' +
          '<div class="of-form-grid" id="usageFldBalance" hidden>' +
            '<label class="field of-form-full">' +
              '<span class="field-label">当前余额（¥）</span>' +
              '<input class="input" id="usageBalanceInput" type="text" inputmode="decimal" maxlength="14" placeholder="0.00" autocomplete="off">' +
            '</label>' +
          '</div>' +
          '<div class="qd-preview" id="usageBalPreview" hidden></div>' +
          '<p class="qd-tip" id="usageDialogTip"></p>' +
          '<p class="field-error" id="usageDialogError" hidden></p>' +
        '</div>' +
        '<footer class="qd-foot">' +
          '<button type="button" class="btn btn-outline" data-close-dialog>取消</button>' +
          '<button type="button" class="btn btn-primary" id="usageDialogSave">保存</button>' +
        '</footer>' +
      '</div>';
    document.body.appendChild(dialog);

    var subEl = dialog.querySelector('#usageDialogSub');
    var eyebrowEl = dialog.querySelector('#usageDialogEyebrow');
    var titleEl = dialog.querySelector('#usageDialogTitle');
    var tipEl = dialog.querySelector('#usageDialogTip');
    var errorEl = dialog.querySelector('#usageDialogError');
    var saveBtn = dialog.querySelector('#usageDialogSave');
    var fldWindow = dialog.querySelector('#usageFldWindow');
    var fldQuota = dialog.querySelector('#usageFldQuota');
    var fldBalance = dialog.querySelector('#usageFldBalance');
    var customField = dialog.querySelector('#usageCustomField');
    var win5El = dialog.querySelector('#usageWin5');
    var weekEl = dialog.querySelector('#usageWeek');
    var unitEl = dialog.querySelector('#usageUnit');
    var resetEl = dialog.querySelector('#usageReset');
    var customLabelEl = dialog.querySelector('#usageCustomLabel');
    var usedEl = dialog.querySelector('#usageUsed');
    var totalEl = dialog.querySelector('#usageTotal');
    var addonEl = dialog.querySelector('#usageAddon');
    var balEl = dialog.querySelector('#usageBalanceInput');
    var balPreviewEl = dialog.querySelector('#usageBalPreview');

    var currentId = null;
    var saving = false;

    function showError(message) {
      errorEl.textContent = message || '';
      errorEl.hidden = !message;
    }
    function clearError() { showError(''); }
    function setSaving(flag) {
      saving = flag;
      saveBtn.disabled = flag;
      saveBtn.textContent = flag ? '保存中…' : saveLabel(currentId);
    }
    function saveLabel(id) {
      var r = NL.getRecord ? NL.getRecord(id) : null;
      if (!r) return '保存';
      if (r.usageType === 'balance') return '保存余额';
      if (r.usageType === 'quota') return '保存额度';
      return '保存用量';
    }
    function syncCustomField() { customField.hidden = unitEl.value !== 'custom'; }

    function balancePreviewHtml(r, val) {
      var rc = rechargeStats(r);
      var total = rc.total;
      if (!(total > 0)) {
        return '<span class="qd-preview-empty">还没有充值记录：保存后只显示余额；在详情里「记一笔充值」后会自动计算已用比例。</span>';
      }
      if (val === null) {
        return '<span class="qd-pv-item">累计入账 <b>¥' + esc(formatQuotaMoney(total)) + '</b></span><span class="qd-preview-empty">输入当前余额后预览已用</span>';
      }
      if (val > total) {
        return '<span class="qd-pv-item">累计入账 <b>¥' + esc(formatQuotaMoney(total)) + '</b></span><span class="qd-pv-warn">当前余额大于累计入账（可能漏记充值或赠送），补记后自动计算已用比例。</span>';
      }
      var used = Math.max(0, roundQuotaNumber(total - val));
      var pct = Math.round(used / total * 100);
      return '<span class="qd-pv-item">累计入账 <b>¥' + esc(formatQuotaMoney(total)) + '</b></span>' +
        '<span class="qd-pv-item">已用 <b>¥' + esc(formatQuotaMoney(used)) + '</b></span>' +
        '<span class="qd-pv-state">已用 ' + pct + '%</span>';
    }
    function updateBalPreview(r) {
      if (!balPreviewEl) return;
      var parsed = parseMoneyInput(balEl.value);
      var val = parsed.ok ? parsed.value : null;
      var html = balancePreviewHtml(r, val);
      balPreviewEl.innerHTML = html;
      balPreviewEl.classList.toggle('is-warn', /qd-pv-warn/.test(html));
      balPreviewEl.hidden = false;
    }
    balEl.addEventListener('input', function () {
      clearError();
      var r = NL.getRecord ? NL.getRecord(currentId) : null;
      if (r && r.category === 'subscription' && r.usageType === 'balance' && !fldBalance.hidden) updateBalPreview(r);
    });

    function openUsage(id) {
      var record = NL.getRecord ? NL.getRecord(id) : null;
      if (!record || record.category !== 'subscription') return;
      if (!usageTypeMeta('subscription', record.usageType)) {
        NL.showToast('请先编辑记录，选择用量类型（窗口型 / 订阅额度型 / 余额制）', 'info');
        return;
      }
      currentId = record.id;
      clearError();
      fldWindow.hidden = true;
      fldQuota.hidden = true;
      fldBalance.hidden = true;
      balPreviewEl.hidden = true;
      balPreviewEl.innerHTML = '';
      if (record.usageType === 'window') {
        eyebrowEl.textContent = '窗口型 · 手动记录';
        titleEl.textContent = '更新用量 · ' + record.name;
        subEl.textContent = '打开官方 Usage 页面，把看到的两个窗口已用百分比填进来；暂时看不到的窗口可以先留空。';
        tipEl.textContent = '例如 Claude：Settings › Usage；ChatGPT / Codex：Settings › Usage 或 /status。官方只显示百分比，不显示绝对总量。数据只保存在台账，不连接官方账号。';
        saveBtn.textContent = '保存用量';
        win5El.value = (record.usageWin5Pct === null || record.usageWin5Pct === undefined) ? '' : record.usageWin5Pct;
        weekEl.value = (record.usageWeekPct === null || record.usageWeekPct === undefined) ? '' : record.usageWeekPct;
        fldWindow.hidden = false;
      } else if (record.usageType === 'quota') {
        eyebrowEl.textContent = '订阅额度型 · 手动记录';
        titleEl.textContent = '更新额度 · ' + record.name;
        subEl.textContent = '按官方发额口径填写：先选单位和重置周期，再填已用与总量；额外买了加油包可以顺手记上余额。';
        tipEl.textContent = '单位与重置周期以官方说明为准（如 Copilot 每月次数 / Credits、GLM 每周积分、Gemini 每日次数）。数据只保存在台账，不连接官方账号。';
        saveBtn.textContent = '保存额度';
        unitEl.value = normalizeUsageUnitKey(record.usageUnit) || 'requests';
        resetEl.value = normalizeUsageResetCycle(record.usageResetCycle) || 'monthly';
        customLabelEl.value = record.usageUnitLabel || '';
        syncCustomField();
        usedEl.value = (record.usageUsed === null || record.usageUsed === undefined) ? '' : trimQuotaText(record.usageUsed);
        totalEl.value = (record.usageTotal === null || record.usageTotal === undefined) ? '' : trimQuotaText(record.usageTotal);
        addonEl.value = (record.addonBalance === null || record.addonBalance === undefined) ? '' : String(record.addonBalance);
        fldQuota.hidden = false;
      } else {
        eyebrowEl.textContent = '余额制 · 手动记录';
        titleEl.textContent = '更新余额 · ' + record.name;
        subEl.textContent = '打开 DeepSeek 开放平台控制台，把看到的可用余额填进来。';
        tipEl.textContent = '余额制只有余额，没有窗口也没有周期额度；余额不过期，按实际用量扣费。数据只保存在台账，不连接官方账号。';
        saveBtn.textContent = '保存余额';
        balEl.value = (record.usageBalance === null || record.usageBalance === undefined) ? '' : String(record.usageBalance);
        fldBalance.hidden = false;
        updateBalPreview(record);
      }
      if (NL.openDialog) NL.openDialog(dialog);
      else if (!dialog.open) dialog.showModal();
      requestAnimationFrame(function () {
        if (!dialog.open) return;
        var first = record.usageType === 'window' ? win5El : (record.usageType === 'quota' ? usedEl : balEl);
        try { first.focus(); first.select(); } catch (e) { /* 忽略 */ }
      });
    }

    function submitUsage() {
      if (saving || !currentId) return;
      var record = NL.getRecord ? NL.getRecord(currentId) : null;
      if (!record) { dialog.close(); return; }
      var payload = { action: 'usage', id: record.id, usageType: record.usageType };
      if (record.usageType === 'window') {
        var raw5 = String(win5El.value == null ? '' : win5El.value).trim();
        var rawW = String(weekEl.value == null ? '' : weekEl.value).trim();
        var v5 = raw5 === '' ? null : Number(raw5);
        var vw = rawW === '' ? null : Number(rawW);
        if (raw5 !== '' && (!isFinite(v5) || v5 < 0 || v5 > 100)) { showError('5 小时窗已用请填 0 到 100 之间的数字，或留空。'); try { win5El.focus(); win5El.select(); } catch (e) {} return; }
        if (rawW !== '' && (!isFinite(vw) || vw < 0 || vw > 100)) { showError('每周窗已用请填 0 到 100 之间的数字，或留空。'); try { weekEl.focus(); weekEl.select(); } catch (e) {} return; }
        if (v5 === null && vw === null) { showError('两个窗口至少填一个已用百分比。'); try { win5El.focus(); } catch (e) {} return; }
        payload.win5Pct = v5 === null ? null : Math.round(v5 * 100) / 100;
        payload.weekPct = vw === null ? null : Math.round(vw * 100) / 100;
      } else if (record.usageType === 'quota') {
        var unit = unitEl.value;
        var unitLabel = unit === 'custom' ? String(customLabelEl.value || '').trim().slice(0, 12) : '';
        if (unit === 'custom' && !unitLabel) { showError('自定义单位需要填写单位名（例如 AFP，最多 12 个字）。'); try { customLabelEl.focus(); } catch (e) {} return; }
        var rawUsed = String(usedEl.value == null ? '' : usedEl.value).trim();
        var rawTotal = String(totalEl.value == null ? '' : totalEl.value).trim();
        var pUsed = rawUsed === '' ? { ok: false, value: null } : parseQuotaInput(rawUsed);
        var pTotal = rawTotal === '' ? { ok: false, value: null } : parseQuotaInput(rawTotal);
        if (!pUsed.ok || pUsed.value === null || pUsed.value < 0) { showError('请填写有效的已用数量（不小于 0 的数字，可写 1万 / 1.2亿）。'); try { usedEl.focus(); usedEl.select(); } catch (e) {} return; }
        if (!pTotal.ok || pTotal.value === null || pTotal.value <= 0) { showError('请填写有效的总量（大于 0 的数字，可写 1万 / 1.2亿）。'); try { totalEl.focus(); totalEl.select(); } catch (e) {} return; }
        var addonParsed = parseMoneyInput(addonEl.value);
        if (!addonParsed.ok) { showError('加油包余额请填不小于 0 的金额（最多两位小数），或留空。'); try { addonEl.focus(); addonEl.select(); } catch (e) {} return; }
        payload.unit = unit;
        payload.unitLabel = unitLabel;
        payload.used = pUsed.value;
        payload.total = pTotal.value;
        payload.resetCycle = resetEl.value || 'monthly';
        payload.addonBalance = addonParsed.value;
      } else {
        var pBal = parseMoneyInput(balEl.value);
        if (!pBal.ok || pBal.value === null) { showError('请填写有效的当前余额（不小于 0 的金额，最多两位小数）。'); try { balEl.focus(); balEl.select(); } catch (e) {} return; }
        payload.balance = pBal.value;
      }
      clearError();
      setSaving(true);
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
          var what = saved.usageType === 'balance' ? '余额' : (saved.usageType === 'quota' ? '额度' : '用量');
          NL.showToast('已更新「' + saved.name + '」的' + what, 'success');
        })
        .catch(function (err) {
          setSaving(false);
          showError('保存失败：' + err.message);
          NL.showToast('更新用量失败：' + err.message, 'error');
        });
    }

    unitEl.addEventListener('change', function () { syncCustomField(); clearError(); });
    [win5El, weekEl, customLabelEl, usedEl, totalEl, addonEl, balEl].forEach(function (el) {
      el.addEventListener('input', clearError);
    });
    saveBtn.addEventListener('click', submitUsage);
    dialog.addEventListener('click', function (event) {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', function () {
      currentId = null;
      saving = false;
      clearError();
    });

    window.NestLedgerOfficialUsage = { openUsage: openUsage, dialog: dialog };
    if (NL && typeof NL === 'object') {
      NL.officialUsage = { openUsage: openUsage };
    }
  });
})();
