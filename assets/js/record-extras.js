/* =========================================================
   Nest台账 · record-extras.js
   记录扩展模块：
   - 记一笔充值小弹窗（所有类型：官方订阅 / 免费 / 中转站）
   - 编辑标签小弹窗（所有类型；最多 5 个标签，每个 ≤16 字）
   通过 NestLedgerModules 挂接，暴露 window.NestLedgerRecordExtras / NL.recordExtras。
   ========================================================= */
(function () {
  'use strict';

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function (NL) {
    if (document.getElementById('rechargeDialog')) return;
    var esc = NL.esc;

    /* =====================================================
       1. 记一笔充值弹窗
       ===================================================== */
    var rechargeDialog = document.createElement('dialog');
    rechargeDialog.id = 'rechargeDialog';
    rechargeDialog.className = 'modal modal-recharge';
    rechargeDialog.setAttribute('aria-labelledby', 'rechargeDialogTitle');
    rechargeDialog.innerHTML =
      '<div class="rx-shell">' +
        '<header class="rx-head">' +
          '<div>' +
            '<p class="modal-eyebrow">ADD RECHARGE</p>' +
            '<h2 id="rechargeDialogTitle">记一笔充值</h2>' +
            '<p class="rx-sub" id="rechargeDialogSub"></p>' +
          '</div>' +
          '<button type="button" class="modal-close" data-close-dialog aria-label="关闭记一笔充值弹窗">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>' +
          '</button>' +
        '</header>' +
        '<div class="rx-body">' +
          '<div class="rx-meta" id="rechargeDialogMeta"></div>' +
          '<div class="field">' +
            '<label for="rechargeDialogAmount">充值金额（¥）</label>' +
            '<div class="money-field money-relay">' +
              '<span class="money-prefix" aria-hidden="true">¥</span>' +
              '<input class="input" id="rechargeDialogAmount" type="text" inputmode="decimal" maxlength="12" placeholder="0.00" autocomplete="off">' +
            '</div>' +
            '<p class="field-hint" id="rechargeDialogHint">支持最多两位小数；只记一笔充值，不会自动改动当前剩余额度。</p>' +
          '</div>' +
          '<div class="rx-grid">' +
            '<div class="field">' +
              '<label for="rechargeDialogDate">充值日期（选填）</label>' +
              '<input class="input" id="rechargeDialogDate" type="date">' +
            '</div>' +
            '<div class="field">' +
              '<label for="rechargeDialogNote">备注（选填）</label>' +
              '<input class="input" id="rechargeDialogNote" type="text" maxlength="60" placeholder="例如：充值激活 / 解除并发限制" autocomplete="off">' +
            '</div>' +
          '</div>' +
          '<label class="qd-check" id="rechargeSyncField" hidden><input type="checkbox" id="rechargeSyncBal" checked><span id="rechargeSyncText">充值后把当前余额也加上这笔金额</span></label>' +
          '<p class="qd-tip" id="rechargeSyncHint" hidden>余额制的已用比例 =（累计入账 − 当前余额）÷ 累计入账；勾选后会同步把当前余额加上这笔金额，赠送也可记一笔并在备注写「赠送」。</p>' +
          '<p class="field-error" id="rechargeDialogError" hidden></p>' +
        '</div>' +
        '<footer class="rx-foot">' +
          '<button type="button" class="btn btn-outline" data-close-dialog>取消</button>' +
          '<button type="button" class="btn btn-primary" id="rechargeDialogSave">保存充值</button>' +
        '</footer>' +
      '</div>';
    document.body.appendChild(rechargeDialog);

    var rSubEl = rechargeDialog.querySelector('#rechargeDialogSub');
    var rMetaEl = rechargeDialog.querySelector('#rechargeDialogMeta');
    var rAmountEl = rechargeDialog.querySelector('#rechargeDialogAmount');
    var rDateEl = rechargeDialog.querySelector('#rechargeDialogDate');
    var rNoteEl = rechargeDialog.querySelector('#rechargeDialogNote');
    var rHintEl = rechargeDialog.querySelector('#rechargeDialogHint');
    var rSyncField = rechargeDialog.querySelector('#rechargeSyncField');
    var rSyncBal = rechargeDialog.querySelector('#rechargeSyncBal');
    var rSyncText = rechargeDialog.querySelector('#rechargeSyncText');
    var rSyncHint = rechargeDialog.querySelector('#rechargeSyncHint');
    var rErrorEl = rechargeDialog.querySelector('#rechargeDialogError');
    var rSaveBtn = rechargeDialog.querySelector('#rechargeDialogSave');
    var rechargeId = null;
    var rechargeSaving = false;

    function showRechargeError(message) {
      if (!rErrorEl) return;
      rErrorEl.textContent = message || '';
      rErrorEl.hidden = !message;
      if (rAmountEl) rAmountEl.setAttribute('aria-invalid', message ? 'true' : 'false');
      var field = rAmountEl && rAmountEl.closest('.field');
      if (field) field.classList.toggle('has-error', !!message);
    }
    function setRechargeSaving(flag) {
      rechargeSaving = flag;
      if (rSaveBtn) {
        rSaveBtn.disabled = flag;
        rSaveBtn.textContent = flag ? '保存中…' : '保存充值';
      }
    }
    function isBalanceSub(record) {
      return !!record && record.category === 'subscription' && record.usageType === 'balance';
    }
    function updateRechargeSyncText(record) {
      if (!rSyncText) return;
      var cur = (record && record.usageBalance !== null && record.usageBalance !== undefined) ? Number(record.usageBalance) : 0;
      var parsed = rAmountEl ? parseMoneyInput(rAmountEl.value) : { ok: false, value: null };
      var amt = parsed.ok && parsed.value !== null ? parsed.value : 0;
      rSyncText.textContent = '充值后把当前余额也加上这笔金额（¥' + formatNumber(cur, true) + ' → ¥' + formatNumber(cur + amt, true) + '），已用比例自动重算';
    }
    function openRecharge(id) {
      var record = NL.getRecord ? NL.getRecord(id) : null;
      if (!record) return;
      rechargeId = record.id;
      var cat = CATEGORY[record.category] || CATEGORY.subscription;
      var isBal = isBalanceSub(record);
      if (rSubEl) rSubEl.textContent = record.name + ' · ' + cat.cardLabel + (record.billing === 'free' ? ' · 免费试用' : (isBal ? ' · 余额制' : ''));
      var rc = rechargeStats(record);
      if (rMetaEl) {
        var metaBase = rc.count
          ? '<span>已记 <b>' + rc.count + ' 笔</b> · 累计 <b>¥' + esc(formatNumber(rc.total, true)) + '</b></span>'
          : '<span>尚未记录充值</span>';
        if (isBal) {
          var curBal = (record.usageBalance !== null && record.usageBalance !== undefined) ? '¥' + formatNumber(record.usageBalance, true) : '未填写';
          metaBase += '<span>当前余额 <b>' + esc(curBal) + '</b></span>';
        } else {
          metaBase += '<span>保存后计入看板「累计充值」</span>';
        }
        rMetaEl.innerHTML = metaBase;
      }
      if (rAmountEl) rAmountEl.value = '';
      if (rDateEl) rDateEl.value = typeof localDateString === 'function' ? localDateString(new Date()) : '';
      if (rNoteEl) rNoteEl.value = '';
      if (rSyncField) rSyncField.hidden = !isBal;
      if (rSyncBal) rSyncBal.checked = true;
      if (rSyncHint) rSyncHint.hidden = !isBal;
      if (rHintEl) rHintEl.textContent = isBal
        ? '支持最多两位小数；余额制可同时把当前余额加上这笔金额，已用比例按累计入账自动重算。'
        : '支持最多两位小数；只记一笔充值，不会自动改动当前剩余额度。';
      if (isBal) updateRechargeSyncText(record);
      showRechargeError('');
      setRechargeSaving(false);
      if (NL.openDialog) NL.openDialog(rechargeDialog);
      else if (!rechargeDialog.open) rechargeDialog.showModal();
      requestAnimationFrame(function () {
        if (!rechargeDialog.open) return;
        try { rAmountEl.focus(); } catch (e) { /* 忽略 */ }
      });
    }
    function submitRecharge() {
      if (rechargeSaving || !rechargeId) return;
      var record = NL.getRecord ? NL.getRecord(rechargeId) : null;
      if (!record) { rechargeDialog.close(); return; }
      var parsed = parseMoneyInput(rAmountEl ? rAmountEl.value : '');
      if (!parsed.ok || parsed.value === null || parsed.value <= 0) {
        showRechargeError('请输入大于 0 的充值金额（最多两位小数，上限 99,999,999.99）');
        try { rAmountEl.focus(); rAmountEl.select(); } catch (e) { /* 忽略 */ }
        return;
      }
      var date = rDateEl ? rDateEl.value.trim() : '';
      if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        showRechargeError('充值日期格式应为 YYYY-MM-DD');
        try { rDateEl.focus(); } catch (e) { /* 忽略 */ }
        return;
      }
      var note = rNoteEl ? rNoteEl.value.trim().slice(0, 60) : '';
      var isBal = isBalanceSub(record);
      var syncBalance = isBal && !!(rSyncBal && rSyncBal.checked);
      showRechargeError('');
      setRechargeSaving(true);
      var id = rechargeId;
      NL.apiRequest('records.php', { body: { action: 'recharge', id: id, amount: parsed.value, date: date, note: note, syncBalance: syncBalance } })
        .then(function (res) {
          var saved = res.record;
          var list = state.records || [];
          var idx = list.findIndex(function (r) { return r.id === saved.id; });
          if (idx >= 0) list[idx] = saved;
          NL.renderAll();
          var detailDialog = document.getElementById('detailDialog');
          if (detailDialog && detailDialog.open && window.NestLedgerDetail) window.NestLedgerDetail.open(saved.id);
          setRechargeSaving(false);
          rechargeDialog.close();
          var item = res.recharge || (saved.recharges && saved.recharges[saved.recharges.length - 1]);
          var amountText = item ? formatNumber(item.amount, false) : formatNumber(parsed.value, false);
          NL.showToast('已记「' + saved.name + '」充值 ¥' + amountText, 'success');
        })
        .catch(function (err) {
          setRechargeSaving(false);
          showRechargeError('保存失败：' + err.message);
          NL.showToast('记充值失败：' + err.message, 'error');
        });
    }
    if (rSaveBtn) rSaveBtn.addEventListener('click', submitRecharge);
    if (rAmountEl) {
      rAmountEl.addEventListener('input', function () {
        showRechargeError('');
        var record = NL.getRecord ? NL.getRecord(rechargeId) : null;
        if (isBalanceSub(record)) updateRechargeSyncText(record);
      });
      rAmountEl.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') { event.preventDefault(); submitRecharge(); }
      });
    }
    if (rNoteEl) {
      rNoteEl.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') { event.preventDefault(); submitRecharge(); }
      });
    }
    rechargeDialog.addEventListener('close', function () {
      rechargeId = null;
      setRechargeSaving(false);
      showRechargeError('');
    });

    /* =====================================================
       2. 编辑标签弹窗
       ===================================================== */
    var tagDialog = document.createElement('dialog');
    tagDialog.id = 'tagDialog';
    tagDialog.className = 'modal modal-tags';
    tagDialog.setAttribute('aria-labelledby', 'tagDialogTitle');
    tagDialog.innerHTML =
      '<div class="rx-shell">' +
        '<header class="rx-head">' +
          '<div>' +
            '<p class="modal-eyebrow">EDIT TAGS</p>' +
            '<h2 id="tagDialogTitle">编辑标签</h2>' +
            '<p class="rx-sub" id="tagDialogSub"></p>' +
          '</div>' +
          '<button type="button" class="modal-close" data-close-dialog aria-label="关闭编辑标签弹窗">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>' +
          '</button>' +
        '</header>' +
        '<div class="rx-body">' +
          '<div class="tag-editor tag-dialog-panel">' +
            '<div class="field-head">' +
              '<span class="field-label">已设置标签</span>' +
              '<span class="field-aside" id="tagDialogCount">0 / 5</span>' +
            '</div>' +
            '<div class="tag-editor-list" id="tagDialogList" aria-live="polite"></div>' +
            '<div class="tag-editor-add">' +
              '<input class="input" id="tagDialogInput" type="text" maxlength="16" placeholder="输入标签后回车，如：先用这个、模型限流" autocomplete="off">' +
              '<button type="button" class="btn btn-outline" id="tagDialogAdd">添加</button>' +
            '</div>' +
            '<p class="field-hint">最多 5 个标签，每个最多 16 字；标签只做短期高亮备注，不改变记录状态（待测 / 使用中 / 待充值等）。</p>' +
            '<p class="field-error" id="tagDialogError" hidden></p>' +
          '</div>' +
        '</div>' +
        '<footer class="rx-foot">' +
          '<button type="button" class="btn btn-outline" data-close-dialog>取消</button>' +
          '<button type="button" class="btn btn-primary" id="tagDialogSave">保存标签</button>' +
        '</footer>' +
      '</div>';
    document.body.appendChild(tagDialog);

    var tSubEl = tagDialog.querySelector('#tagDialogSub');
    var tCountEl = tagDialog.querySelector('#tagDialogCount');
    var tListEl = tagDialog.querySelector('#tagDialogList');
    var tInputEl = tagDialog.querySelector('#tagDialogInput');
    var tAddBtn = tagDialog.querySelector('#tagDialogAdd');
    var tErrorEl = tagDialog.querySelector('#tagDialogError');
    var tSaveBtn = tagDialog.querySelector('#tagDialogSave');
    var tagId = null;
    var dialogTags = [];
    var tagSaving = false;

    function showTagDialogError(message) {
      if (!tErrorEl) return;
      tErrorEl.textContent = message || '';
      tErrorEl.hidden = !message;
    }
    function setTagSaving(flag) {
      tagSaving = flag;
      if (tSaveBtn) {
        tSaveBtn.disabled = flag;
        tSaveBtn.textContent = flag ? '保存中…' : '保存标签';
      }
    }
    function renderTagDialog() {
      if (tListEl) {
        tListEl.innerHTML = dialogTags.length
          ? dialogTags.map(function (tag, idx) {
              return '<span class="tag-chip tg-' + (idx % 5) + ' tag-editable">' + esc(tag) +
                '<button type="button" class="tag-remove" data-remove-dialog-tag="' + esc(tag) + '" aria-label="移除标签 ' + esc(tag) + '" title="移除标签">' + icon('x', 10) + '</button></span>';
            }).join('')
          : '<span class="tag-empty">还没有标签</span>';
      }
      if (tCountEl) tCountEl.textContent = dialogTags.length + ' / ' + MAX_TAGS;
      if (tAddBtn) tAddBtn.disabled = dialogTags.length >= MAX_TAGS;
      if (tInputEl) tInputEl.disabled = dialogTags.length >= MAX_TAGS;
    }
    function addDialogTag(raw) {
      var value = String(raw == null ? '' : raw).trim().replace(/\s+/g, ' ').slice(0, MAX_TAG_LEN).trim();
      if (!value) { if (tInputEl) tInputEl.focus(); return false; }
      if (dialogTags.length >= MAX_TAGS) {
        showTagDialogError('最多设置 ' + MAX_TAGS + ' 个标签，请先移除一个再添加');
        NL.showToast('最多设置 ' + MAX_TAGS + ' 个标签', 'info');
        return false;
      }
      if (dialogTags.some(function (t) { return t.toLowerCase() === value.toLowerCase(); })) {
        showTagDialogError('标签「' + value + '」已经存在');
        return false;
      }
      dialogTags.push(value);
      showTagDialogError('');
      if (tInputEl) tInputEl.value = '';
      renderTagDialog();
      if (tInputEl) tInputEl.focus();
      return true;
    }
    function openTags(id) {
      var record = NL.getRecord ? NL.getRecord(id) : null;
      if (!record) return;
      tagId = record.id;
      var cat = CATEGORY[record.category] || CATEGORY.subscription;
      if (tSubEl) tSubEl.textContent = record.name + ' · ' + cat.cardLabel;
      dialogTags = normalizeTags(record.tags || []);
      if (tInputEl) tInputEl.value = '';
      showTagDialogError('');
      setTagSaving(false);
      renderTagDialog();
      if (NL.openDialog) NL.openDialog(tagDialog);
      else if (!tagDialog.open) tagDialog.showModal();
      requestAnimationFrame(function () {
        if (!tagDialog.open) return;
        try { tInputEl.focus(); } catch (e) { /* 忽略 */ }
      });
    }
    function submitTags() {
      if (tagSaving || !tagId) return;
      var record = NL.getRecord ? NL.getRecord(tagId) : null;
      if (!record) { tagDialog.close(); return; }
      showTagDialogError('');
      setTagSaving(true);
      var id = tagId;
      NL.apiRequest('records.php', { body: { action: 'tags', id: id, tags: dialogTags.slice() } })
        .then(function (res) {
          var saved = res.record;
          var list = state.records || [];
          var idx = list.findIndex(function (r) { return r.id === saved.id; });
          if (idx >= 0) list[idx] = saved;
          NL.renderAll();
          var detailDialog = document.getElementById('detailDialog');
          if (detailDialog && detailDialog.open && window.NestLedgerDetail) window.NestLedgerDetail.open(saved.id);
          setTagSaving(false);
          tagDialog.close();
          NL.showToast('已更新「' + saved.name + '」的标签', 'success');
        })
        .catch(function (err) {
          setTagSaving(false);
          showTagDialogError('保存失败：' + err.message);
          NL.showToast('保存标签失败：' + err.message, 'error');
        });
    }
    if (tSaveBtn) tSaveBtn.addEventListener('click', submitTags);
    if (tAddBtn) tAddBtn.addEventListener('click', function () { addDialogTag(tInputEl ? tInputEl.value : ''); });
    if (tInputEl) {
      tInputEl.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') { event.preventDefault(); addDialogTag(tInputEl.value); }
      });
      tInputEl.addEventListener('input', function () { showTagDialogError(''); });
    }
    if (tListEl) {
      tListEl.addEventListener('click', function (event) {
        var btn = event.target.closest('[data-remove-dialog-tag]');
        if (!btn) return;
        var tag = btn.getAttribute('data-remove-dialog-tag');
        dialogTags = dialogTags.filter(function (t) { return t !== tag; });
        showTagDialogError('');
        renderTagDialog();
      });
    }
    tagDialog.addEventListener('close', function () {
      tagId = null;
      setTagSaving(false);
      showTagDialogError('');
    });

    window.NestLedgerRecordExtras = { openRecharge: openRecharge, openTags: openTags };
    if (NL && typeof NL === 'object') {
      NL.recordExtras = { openRecharge: openRecharge, openTags: openTags };
    }
  });
})();
