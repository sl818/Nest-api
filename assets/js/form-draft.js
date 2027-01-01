/* =========================================================
   Nest台账 · form-draft.js
   记录表单 401 草稿保留模块（仅内存 · TTL 10 分钟）
   - 会话过期（HTTP 401）关闭记录弹窗前采集未保存表单
   - API Key 以独立键保存在草稿对象中，恢复时只回填输入框并立即 delete，不留副本
   - 登录闸门期间草稿不参与任何渲染，只提供显式「放弃草稿」入口
   - 仅处理记录弹窗（recordDialog），不涉及导入 / 导出 / 解锁 / 确认 / 再验证弹窗
   通过 NestLedgerModules 挂接，暴露 window.NestLedgerFormDraft / NL.formDraft。
   ========================================================= */
(function () {
  'use strict';

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function (NL) {
    var TTL_MS = 10 * 60 * 1000;
    var draft = null; /* 仅内存：{ savedAt, recordId, fields, apiKey? } */
    var expiryTimer = 0;
    var discardBtn = null;
    var lastRestore = null;

    function nowMs() { return Date.now(); }
    function hasOwn(obj, key) { return !!obj && Object.prototype.hasOwnProperty.call(obj, key); }

    /* 彻底擦除草稿对象上的所有键（含 API Key 与字段副本） */
    function wipeDraft(target) {
      if (!target) return;
      if (hasOwn(target, 'apiKey')) delete target.apiKey;
      if (target.fields && typeof target.fields === 'object') {
        Object.keys(target.fields).forEach(function (k) { delete target.fields[k]; });
      }
      Object.keys(target).forEach(function (k) { delete target[k]; });
    }

    function isExpired(item) {
      return !item || (nowMs() - item.savedAt) >= TTL_MS;
    }

    function hideDiscardButton() {
      if (discardBtn) discardBtn.hidden = true;
    }

    function ensureDiscardButton() {
      if (discardBtn && document.body.contains(discardBtn)) return discardBtn;
      var gate = document.getElementById('loginGate');
      if (!gate) return null;
      var card = gate.querySelector('.login-card') || gate;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'draftDiscardBtn';
      btn.className = 'draft-discard-btn';
      btn.hidden = true;
      btn.textContent = '放弃草稿';
      btn.setAttribute('aria-label', '放弃未保存的表单草稿');
      btn.addEventListener('click', function () { discardDraft(true); });
      var foot = card.querySelector('#loginFoot');
      if (foot && foot.parentNode === card) card.insertBefore(btn, foot);
      else card.appendChild(btn);
      discardBtn = btn;
      return btn;
    }

    function showDiscardButton() {
      var btn = ensureDiscardButton();
      if (btn) btn.hidden = false;
    }

    function stopExpiryTimer() {
      if (expiryTimer) {
        clearTimeout(expiryTimer);
        expiryTimer = 0;
      }
    }

    function scheduleExpiry() {
      stopExpiryTimer();
      expiryTimer = setTimeout(function () {
        expiryTimer = 0;
        if (draft && isExpired(draft)) {
          wipeDraft(draft);
          draft = null;
          hideDiscardButton();
        }
      }, TTL_MS + 50);
    }

    /* 清空草稿与计时器；showFeedback 为 true 时给出轻提示 */
    function discardDraft(showFeedback) {
      var had = !!draft;
      stopExpiryTimer();
      if (draft) {
        wipeDraft(draft);
        draft = null;
      }
      hideDiscardButton();
      if (had && showFeedback && NL && typeof NL.showToast === 'function') {
        NL.showToast('已放弃表单草稿', 'info');
      }
      return had;
    }

    /* 401 保存钩子：由 handleUnauthorized() 在关闭记录弹窗前调用 */
    function captureOnUnauthorized() {
      if (!recordDialog || !recordDialog.open) return false;
      if (typeof isRecordFormDirty !== 'function' || !isRecordFormDirty()) return false;
      var bridge = window.NestLedgerRecordDraftBridge;
      if (!bridge || typeof bridge.capture !== 'function') return false;
      var fields = null;
      try { fields = bridge.capture(); } catch (e) { return false; }
      if (!fields || typeof fields !== 'object') return false;
      var keyInput = document.getElementById('apiKeyInput');
      var keyValue = keyInput ? keyInput.value : '';
      discardDraft(false);
      draft = {
        savedAt: nowMs(),
        recordId: fields.recordId || '',
        fields: fields
      };
      if (keyValue !== '') draft.apiKey = keyValue;
      keyValue = '';
      if (typeof bridge.clear === 'function') {
        try { bridge.clear(); } catch (e) { /* 清理 DOM 失败不影响已保存草稿 */ }
      }
      lastRestore = null;
      scheduleExpiry();
      showDiscardButton();
      return true;
    }

    /* 登录成功钩子：仅在草稿存在且未过期时恢复；恢复后草稿对象不再保留 API Key 键 */
    function restoreAfterLogin() {
      var current = draft;
      draft = null;
      stopExpiryTimer();
      hideDiscardButton();
      if (!current) return false;
      if (isExpired(current)) {
        wipeDraft(current);
        if (NL && typeof NL.showToast === 'function') {
          NL.showToast('未保存的表单草稿已超过 10 分钟，已丢弃', 'info');
        }
        return false;
      }
      var bridge = window.NestLedgerRecordDraftBridge;
      if (!bridge || typeof bridge.apply !== 'function') {
        wipeDraft(current);
        return false;
      }
      var hadKey = hasOwn(current, 'apiKey');
      try {
        var record = null;
        if (current.recordId) {
          record = NL && typeof NL.getRecord === 'function' ? NL.getRecord(current.recordId) : null;
          if (!record) {
            wipeDraft(current);
            if (NL && typeof NL.showToast === 'function') {
              NL.showToast('该记录已不存在，草稿已丢弃', 'info');
            }
            return false;
          }
        }
        openRecordDialog(record);
        bridge.apply(current.fields || {});
        if (hadKey) {
          apiKeyInput.value = current.apiKey;
          delete current.apiKey;
        }
        lastRestore = {
          at: nowMs(),
          recordId: current.recordId || '',
          hadKey: hadKey,
          keyPresentAfterRestore: hasOwn(current, 'apiKey'),
          remainingKeys: Object.keys(current)
        };
        if (typeof bridge.syncBaseline === 'function') bridge.syncBaseline();
        else updateDirtyHint();
        wipeDraft(current);
        if (NL && typeof NL.showToast === 'function') {
          NL.showToast('已恢复未保存的表单草稿', 'info');
        }
        return true;
      } catch (e) {
        if (hasOwn(current, 'apiKey')) delete current.apiKey;
        wipeDraft(current);
        if (recordDialog && recordDialog.open) closeDialog(recordDialog);
        if (NL && typeof NL.showToast === 'function') {
          NL.showToast('恢复表单草稿失败，草稿已丢弃', 'error');
        }
        return false;
      }
    }

    /* 诊断信息（仅元数据，绝不包含字段值 / API Key 明文） */
    function debugState() {
      return {
        ttlMs: TTL_MS,
        active: !!draft,
        keys: draft ? Object.keys(draft) : [],
        fieldKeys: draft && draft.fields ? Object.keys(draft.fields) : [],
        hasKeyField: !!(draft && hasOwn(draft, 'apiKey')),
        savedAt: draft ? draft.savedAt : 0,
        lastRestore: lastRestore ? {
          at: lastRestore.at,
          recordId: lastRestore.recordId,
          hadKey: lastRestore.hadKey,
          keyPresentAfterRestore: lastRestore.keyPresentAfterRestore,
          remainingKeys: lastRestore.remainingKeys.slice()
        } : null
      };
    }

    var api = {
      ttlMs: TTL_MS,
      captureOnUnauthorized: captureOnUnauthorized,
      restoreAfterLogin: restoreAfterLogin,
      discard: function () { return discardDraft(true); },
      debugState: debugState
    };
    window.NestLedgerFormDraft = api;
    if (NL) NL.formDraft = api;
    ensureDiscardButton();
  });
})();
