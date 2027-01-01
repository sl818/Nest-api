/* =========================================================
   Nest台账 · 中转站模型目录模块（assets/js/models.js）
   - 「从站方获取模型」按钮：请求服务端代理读取站方 /models（密钥不出服务器）
   - 独立弹窗：搜索、勾选、保留失效勾选，保存到当前记录的模型选择
   目录为站方挂出的列表，未实测；不发送对话请求、不消耗对话额度。
   ========================================================= */
(function (root) {
  'use strict';

  var queue = root.NestLedgerModules = root.NestLedgerModules || [];

  queue.push(function (NL) {
    var doc = root.document;
    var field = doc.getElementById('relayModelField');
    var recordId = doc.getElementById('recordId');
    var endpointInput = doc.getElementById('endpointInput');
    var apiKeyInput = doc.getElementById('apiKeyInput');
    var protocolInput = doc.getElementById('protocolInput');
    var fetchedAtInput = doc.getElementById('modelsFetchedAtInput');
    if (!field || !recordId) return;

    var PROTOCOL_LABEL = { openai: 'OpenAI 兼容', anthropic: 'Anthropic 兼容', gemini: 'Gemini 兼容', unknown: '未知协议' };
    var state = { models: [], protocol: '', fetchedAt: '' };

    /* ---------- 按钮 ---------- */
    var btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-outline models-fetch-btn';
    btn.id = 'fetchModelsBtn';
    btn.textContent = '从站方获取模型';
    var head = field.querySelector('.field-head');
    if (head) {
      var toggle = head.querySelector('.model-toggle');
      if (toggle) head.insertBefore(btn, toggle);
      else head.appendChild(btn);
    } else {
      field.insertBefore(btn, field.firstChild);
    }

    /* ---------- 弹窗 ---------- */
    var dlg = doc.createElement('dialog');
    dlg.id = 'modelsDialog';
    dlg.className = 'modal modal-models';
    dlg.setAttribute('aria-labelledby', 'modelsDialogTitle');
    dlg.innerHTML =
      '<div class="modal-form">' +
        '<header class="modal-head">' +
          '<div>' +
            '<p class="modal-eyebrow">MODEL CATALOG</p>' +
            '<h2 id="modelsDialogTitle">站方模型目录</h2>' +
          '</div>' +
          '<button type="button" class="modal-close" data-close-models aria-label="关闭弹窗">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>' +
          '</button>' +
        '</header>' +
        '<div class="modal-body">' +
          '<div class="models-status" id="modelsStatus"></div>' +
          '<div class="models-search"><input class="input" id="modelsSearchInput" type="search" placeholder="搜索模型名称" autocomplete="off" spellcheck="false"></div>' +
          '<div class="models-list" id="modelsList"></div>' +
        '</div>' +
        '<footer class="modal-foot">' +
          '<div class="models-foot-actions">' +
            '<button type="button" class="btn btn-ghost" id="modelsSelectAll">全选</button>' +
            '<button type="button" class="btn btn-ghost" id="modelsClearAll">清空</button>' +
            '<span class="spacer"></span>' +
            '<button type="button" class="btn btn-ghost" data-close-models>取消</button>' +
            '<button type="button" class="btn btn-primary" id="modelsApply">保存所选</button>' +
          '</div>' +
        '</footer>' +
      '</div>';
    doc.body.appendChild(dlg);

    var statusEl = dlg.querySelector('#modelsStatus');
    var listEl = dlg.querySelector('#modelsList');
    var searchInput = dlg.querySelector('#modelsSearchInput');
    var applyBtn = dlg.querySelector('#modelsApply');

    function closeDialog() {
      if (dlg.open) dlg.close();
    }
    dlg.addEventListener('close', function () {
      if (!doc.querySelector('dialog[open]')) doc.body.classList.remove('modal-open');
    });
    Array.prototype.forEach.call(dlg.querySelectorAll('[data-close-models]'), function (el) {
      el.addEventListener('click', closeDialog);
    });

    function currentSelection() {
      return NL.getSelectedModels();
    }

    function formatFetchedAt(iso) {
      if (!iso) return '';
      var d = new Date(iso);
      if (isNaN(d.getTime())) return '';
      var p = function (n) { return (n < 10 ? '0' : '') + n; };
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
    }

    function renderStatus() {
      var parts = [];
      parts.push('<span class="tag is-proto">' + NL.esc(PROTOCOL_LABEL[state.protocol] || PROTOCOL_LABEL.unknown) + '</span>');
      parts.push('<strong>' + state.models.length + '</strong> 个模型');
      parts.push('<span class="tag">目录列表，未实测</span>');
      if (state.fetchedAt) parts.push('<span>获取于 ' + NL.esc(formatFetchedAt(state.fetchedAt)) + '</span>');
      statusEl.innerHTML = parts.join('');
    }

    function renderList() {
      var keyword = searchInput.value.trim().toLowerCase();
      var selected = currentSelection();
      var inList = {};
      state.models.forEach(function (m) { inList[m] = true; });
      var stale = selected.filter(function (m) { return !inList[m]; });

      var html = '';
      var shown = 0;
      state.models.forEach(function (name) {
        if (keyword && name.toLowerCase().indexOf(keyword) === -1) return;
        shown += 1;
        var checked = selected.indexOf(name) !== -1 ? ' checked' : '';
        html += '<label class="models-item">' +
          '<input type="checkbox" data-name="' + NL.esc(name) + '"' + checked + '>' +
          NL.modelIconHtml(name, 15) +
          '<span class="name" title="' + NL.esc(name) + '">' + NL.esc(name) + '</span>' +
          '</label>';
      });
      if (!state.models.length) {
        html += '<p class="models-empty">站方目录为空</p>';
      } else if (!shown) {
        html += '<p class="models-empty">没有匹配的模型</p>';
      }
      if (stale.length) {
        html += '<p class="models-group-title">已选但不在新目录（保留）</p>';
        stale.forEach(function (name) {
          if (keyword && name.toLowerCase().indexOf(keyword) === -1) return;
          html += '<label class="models-item is-stale">' +
            '<input type="checkbox" data-name="' + NL.esc(name) + '" checked>' +
            NL.modelIconHtml(name, 15) +
            '<span class="name" title="' + NL.esc(name) + '">' + NL.esc(name) + '</span>' +
            '<span class="stale-tag">已不在目录</span>' +
            '</label>';
        });
      }
      listEl.innerHTML = html;
    }

    searchInput.addEventListener('input', renderList);

    function setAll(flag) {
      Array.prototype.forEach.call(listEl.querySelectorAll('input[type="checkbox"]'), function (box) {
        box.checked = !!flag;
      });
    }
    dlg.querySelector('#modelsSelectAll').addEventListener('click', function () { setAll(true); });
    dlg.querySelector('#modelsClearAll').addEventListener('click', function () { setAll(false); });

    applyBtn.addEventListener('click', function () {
      var picked = [];
      Array.prototype.forEach.call(listEl.querySelectorAll('input[type="checkbox"]:checked'), function (box) {
        var name = box.getAttribute('data-name');
        if (name && picked.indexOf(name) === -1) picked.push(name);
      });
      var max = NL.maxModels || 24;
      if (picked.length > max) {
        picked = picked.slice(0, max);
        NL.showToast('最多保留 ' + max + ' 个模型，已截断', 'info');
      }
      NL.setSelectedModels(picked);
      if (protocolInput) protocolInput.value = state.protocol || '';
      if (fetchedAtInput) fetchedAtInput.value = state.fetchedAt || '';
      closeDialog();
      NL.showToast('已载入 ' + picked.length + ' 个模型（目录列表，未实测）', 'success');
    });

    /* ---------- 获取 ---------- */
    btn.addEventListener('click', function () {
      var id = recordId.value;
      var key = apiKeyInput ? apiKeyInput.value.trim() : '';
      var endpoint = endpointInput ? endpointInput.value.trim() : '';
      var record = id ? NL.getRecord(id) : null;
      var endpointChanged = !!(record && record.endpoint && record.endpoint !== endpoint);

      var payload = { action: 'fetch' };
      if (id && !key && !endpointChanged) {
        payload.id = id;
      } else {
        if (!endpoint) {
          NL.showToast('请先填写接入地址', 'info');
          return;
        }
        if (!key) {
          NL.showToast(endpointChanged ? '接入地址已修改，请填写密钥后再获取，或先保存记录' : '请先填写 API 密钥', 'info');
          return;
        }
        payload.endpoint = endpoint;
        payload.apiKey = key;
      }

      btn.disabled = true;
      btn.textContent = '获取中…';
      NL.apiRequest('models.php', { body: payload })
        .then(function (data) {
          state = { models: data.models || [], protocol: data.protocol || 'unknown', fetchedAt: data.fetchedAt || '' };
          searchInput.value = '';
          renderStatus();
          renderList();
          NL.openDialog(dlg);
        })
        .catch(function (err) {
          NL.showToast('获取模型失败：' + err.message, 'error');
        })
        .finally(function () {
          btn.disabled = false;
          btn.textContent = '从站方获取模型';
        });
    });
  });
})(window);
