/* =========================================================
   Nest台账 · detail.js
   记录详情大卡片：单击卡片 / 表格行或用「详情」按钮打开，展示全部模型、
   计费与用量、接入信息、备注与时间。
   未修改时点击空白处 / Esc 自动关闭；有未保存修改时拦截并右上角提示，需点「关闭」。
   独立功能模块：通过 NestLedgerModules 挂接。
   ========================================================= */
(function () {
  'use strict';

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function (NL) {
    if (document.getElementById('detailDialog')) return;

    /* ---------- 构建弹窗壳（只一次） ---------- */
    var dialog = document.createElement('dialog');
    dialog.id = 'detailDialog';
    dialog.className = 'modal modal-detail';
    dialog.setAttribute('aria-labelledby', 'detailTitle');
    dialog.innerHTML =
      '<div class="detail-shell">' +
        '<header class="detail-head" id="detailHead"></header>' +
        '<div class="detail-body" id="detailBody" data-record-id=""></div>' +
        '<footer class="detail-foot">' +
          '<span class="detail-foot-note" id="detailFootNote">未修改时点击空白处或按 Esc 可关闭；有未保存修改时必须点击「关闭」</span>' +
          '<div class="foot-actions">' +
            '<button type="button" class="btn btn-outline" id="detailEditBtn">编辑记录</button>' +
            '<button type="button" class="btn btn-primary" id="detailCloseBtn" data-close-dialog>关闭</button>' +
          '</div>' +
        '</footer>' +
      '</div>';
    document.body.appendChild(dialog);

    var headEl = dialog.querySelector('#detailHead');
    var bodyEl = dialog.querySelector('#detailBody');
    var editBtn = dialog.querySelector('#detailEditBtn');
    var footNoteEl = dialog.querySelector('#detailFootNote');
    var currentId = null;
    var detailDirty = false;
    var lastDirtyToastAt = 0;

    /* ---------- 未保存修改守卫 ---------- */
    function isDetailDirty() { return !!detailDirty; }
    function updateDetailFootNote() {
      if (!footNoteEl) return;
      footNoteEl.classList.toggle('is-dirty', detailDirty);
      footNoteEl.textContent = detailDirty
        ? '有未保存的修改 · 点击空白处或按 Esc 不会关闭，请点击「关闭」'
        : '未修改时点击空白处或按 Esc 可关闭；有未保存修改时必须点击「关闭」';
    }
    function setDetailDirty(flag) {
      detailDirty = !!flag;
      updateDetailFootNote();
    }
    function notifyDetailDirtyBlocked() {
      var now = Date.now();
      if (now - lastDirtyToastAt < 2200) return;
      lastDirtyToastAt = now;
      showToast('有未保存的修改，点击空白处或按 Esc 不会关闭；请先保存，或点击「关闭」', 'info');
    }

    /* ---------- 小工具 ---------- */
    function fact(label, valueHtml, wide) {
      if (valueHtml === '' || valueHtml === null || valueHtml === undefined) return '';
      return '<div class="detail-fact' + (wide ? ' is-wide' : '') + '"><dt>' + esc(label) + '</dt><dd>' + valueHtml + '</dd></div>';
    }
    function copyBtn(action, label, size) {
      return '<button type="button" class="icon-btn mini" data-action="' + action + '" data-id="' + esc(currentId) + '" aria-label="' + esc(label) + '" title="' + esc(label) + '">' + icon('copy', size || 14) + '</button>';
    }
    function infoCard(title, en, bodyHtml) {
      return '<section class="detail-card">' +
        '<h3 class="detail-card-title"><span>' + esc(title) + '</span><small>' + esc(en) + '</small></h3>' +
        bodyHtml +
      '</section>';
    }

    /* ---------- 渲染 ---------- */
    function renderDetail(r) {
      var isRelay = r.category === 'relay';
      var st = STATUS[r.status] || STATUS.testing;
      var cat = isRelay ? CATEGORY.relay : CATEGORY.subscription;
      var models = Array.isArray(r.models) ? r.models : [];
      var renewal = renewalInfo(r);
      var revealed = !!r.hasKey && revealedKeys.has(r.id) && revealedPlain.has(r.id);
      var cur = currencyMeta(r.currency);
      var monthly = monthlyCost(r);
      var usage = usageParts(r);
      var svc = !isRelay ? getOfficialService(r.officialService) : null;
      var plan = svc && r.officialPlan ? getOfficialPlan(svc, r.officialPlan) : null;
      var officialHeaderChips = '';
      if (!isRelay) {
        var isBalRec = r.billing === 'prepaid' || r.usageType === 'balance';
        var dChips = '';
        if (plan && plan.name && !(isBalRec && plan.name === '余额制')) dChips += '<span class="mode-chip tb-teal">' + esc(plan.name) + '</span>';
        if (isBalRec) dChips += '<span class="mode-chip tb-teal">余额制</span>';
        else dChips += '<span class="mode-chip ' + (r.billing === 'free' ? 'tb-amber' : 'tb-blue') + '">' + esc((BILLING[r.billing] || BILLING.monthly).label) + '</span>';
        officialHeaderChips = dChips;
      }

      /* 头部 */
      var tile = isRelay ? relayTileHtml(r, '') : officialLogoTileHtml(r, '');
      headEl.innerHTML =
        '<div class="detail-identity">' +
          tile +
          '<div class="detail-title-wrap">' +
            '<p class="modal-eyebrow">RECORD DETAIL</p>' +
            '<h2 class="detail-title" id="detailTitle">' + esc(r.name) + '</h2>' +
            '<div class="detail-meta">' +
              '<span class="card-cat ' + (isRelay ? 'cat-relay' : 'cat-sub') + '">' + icon(isRelay ? 'server' : 'sparkle', 12) + cat.cardLabel + '</span>' +
              officialHeaderChips + 
              (r.pinned ? '<span class="pin-tag">' + icon('pin', 10) + '置顶</span>' : '') +
              '<span class="status-pill st-' + esc(r.status) + '"><i class="dot" aria-hidden="true"></i>' + st.label + '</span>' +
              '<span class="detail-renewal ' + renewal.cls + '">' + icon('calendar', 13) +
                '<span>' + esc(renewal.main) + '</span>' +
                (renewal.tag ? '<span class="renewal-tag">' + esc(renewal.tag) + '</span>' : '') +
              '</span>' +
            '</div>' +
            '<div class="detail-tags" id="detailTags">' +
              (r.tags && r.tags.length ? r.tags.map(tagChipHtml).join('') : '') +
              '<button type="button" class="tag-edit-btn" data-action="tags-edit" data-id="' + esc(r.id) + '" aria-label="编辑 ' + esc(r.name) + ' 的标签" title="新增或删除标签">' +
                icon('tag', 12) + (r.tags && r.tags.length ? '编辑标签' : '添加标签') +
              '</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<button type="button" class="modal-close" data-close-dialog aria-label="关闭详情">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>' +
        '</button>';

      /* 模型（全量，不截断） */
      var modelsHtml = models.length
        ? models.map(function (name) {
            return '<span class="detail-model" title="' + esc(name) + '">' + modelIconHtml(name, 16) + '<span>' + esc(name) + '</span></span>';
          }).join('')
        : '<span class="detail-empty">未填写模型</span>';

      /* 计费与用量 */
      var modeKey = isRelay ? relayPayModeOf(r) : '';
      var modeMeta = isRelay ? RELAY_PAY_MODES[modeKey] : null;
      var cycleMeta = isRelay ? RELAY_CYCLES[relayCycleKey(r.billing)] : null;
      var quotaToolHtml = '<span class="detail-card-tools"><small>BILLING</small>' +
        '<button type="button" class="quota-btn" data-action="recharge-add" data-id="' + esc(r.id) + '" aria-label="为 ' + esc(r.name) + ' 记一笔充值" title="记一笔充值">' + icon('plus', 12) + '记一笔充值</button>' +
        (isRelay ? '<button type="button" class="quota-btn" data-action="quota-edit" data-id="' + esc(r.id) + '" aria-label="更新 ' + esc(r.name) + ' 的额度" title="手动更新额度">' + icon('repeat', 12) + '更新额度</button>' : '') +
      '</span>';
      var usageFacts = '';
      if (!isRelay) {
        if (usage.type) {
          usageFacts += fact('用量形态', '<span class="shape-badge ' + esc(usage.type.tone || 'tb-teal') + ' ut-' + esc(usage.typeKey) + '">' + icon(usage.type.icon || 'clock', 11) + esc(usage.type.label) + '</span>' +
            ' <small class="detail-fact-hint">' + esc(usage.type.hint) + '</small>', true);
        }
        if (r.billing === 'prepaid' || r.usageType === 'balance') {
          usageFacts += fact('计费方式', '余额制（按量扣费）');
        }
        usageFacts = fact('官方服务', svc ? esc(svc.name) + (svc.url ? ' <a class="detail-inline-link" href="' + esc(svc.url) + '" target="_blank" rel="noopener noreferrer">官网 ↗</a>' : '') : '未指定（手动记录）') +
          (plan ? fact('套餐档位', esc(plan.name)) : '') + usageFacts;
      } else {
        usage.params.forEach(function (p) {
          usageFacts += fact(p.label, esc(p.value));
        });
        if (usage.group) {
          usageFacts += fact('货源分组', esc(usage.group.label) + ' <small class="detail-fact-hint">' + esc(usage.group.hint) + '</small>');
        }
        if (r.quotaBase !== null && r.quotaBase !== undefined && !(r.usageType === 'token' && r.usageParamA && modeKey !== 'free')) {
          var baseTitle = (r.usageType === 'token' && modeKey !== 'free') ? '总额度' : '基准额度';
          usageFacts += fact(baseTitle, esc(formatQuotaAmount(r, r.quotaBase)));
        }
        if (r.quotaUpdatedAt) {
          var updInfo = quotaUpdatedInfo(r.quotaUpdatedAt);
          usageFacts += fact('上次额度更新', esc(formatDateTime(r.quotaUpdatedAt) || '') + ' <small class="detail-fact-hint">' + esc(updInfo.text) + '</small>');
        }
        if (usage.type) {
          usageFacts += fact('类型说明', '<small class="detail-fact-hint" style="margin-top:0">' + esc(usage.type.hint) + '</small>', true);
        } else if (modeKey === 'free') {
          var freeMeta = freeUnitMetaOf(r);
          usageFacts += fact('类型说明', '<small class="detail-fact-hint" style="margin-top:0">免费试用（' + esc(freeMeta.modeLabel) + '）：不按月收费，记录每日免费额度与有效期；可手动更新当前剩余并追踪已用比例。</small>', true);
        }
      }
      /* 三段式链路：付费方式 → 额度形态 → 重置节奏 / 关键参数 */
      var typePipeHtml = '';
      if (isRelay) {
        var cell3Label = '额度形态';
        var cell3Val = '未设置';
        if (modeKey === 'free') {
          var freePipeMeta = freeUnitMetaOf(r);
          cell3Label = '计量方式';
          cell3Val = freePipeMeta.modeLabel;
        } else if (r.usageType === 'quota') {
          cell3Label = '重置节奏';
          cell3Val = r.usageParamB || '随卡周期';
        } else if (r.usageType === 'token') {
          cell3Label = '到期日';
          cell3Val = r.usageParamB || '未设置';
        } else if (r.usageType === 'percall') {
          cell3Label = '单次上限';
          cell3Val = r.usageParamB || '未设置';
        } else if (r.usageType === 'balance') {
          cell3Label = '余额单位';
          cell3Val = r.quotaUnit === 'credits' ? '积分' : '人民币 ¥';
        }
        typePipeHtml = '<div class="type-pipe">' +
          '<span class="pipe-cell"><em>付费方式</em><b>' + esc(modeMeta ? modeMeta.label : '') +
            (modeKey === 'sub' && cycleMeta ? '<small>' + esc(cycleMeta.label) + '</small>' : '') + '</b></span>' +
          '<span class="pipe-arrow" aria-hidden="true">' + icon('arrow', 13) + '</span>' +
          '<span class="pipe-cell"><em>额度形态</em><b>' + esc(usage.type ? usage.type.label : '不选形态') + '</b></span>' +
          '<span class="pipe-arrow" aria-hidden="true">' + icon('arrow', 13) + '</span>' +
          '<span class="pipe-cell"><em>' + esc(cell3Label) + '</em><b>' + esc(cell3Val) + '</b></span>' +
        '</div>';
      }
      var planCard = '<section class="detail-card">' +
        '<h3 class="detail-card-title"><span>计费与费用</span>' + quotaToolHtml + '</h3>' +
        planPanelHtml(r) + typePipeHtml +
        (usageFacts ? '<dl class="detail-facts detail-facts-usage">' + usageFacts + '</dl>' : '') +
        (isRelay ? '' : officialUsageBlockHtml(r)) +
      '</section>';

      /* 充值记录（全类型）：看这条记录一共充了多少钱 */
      var rc = rechargeStats(r);
      var rechargesHtml = rc.count
        ? '<ul class="detail-recharges">' + rc.list.slice().sort(function (a, b) {
            return String(b.date || '').localeCompare(String(a.date || ''));
          }).map(function (item) {
            return '<li class="detail-recharge">' +
              '<span class="rc-date">' + esc(item.date || '未记日期') + '</span>' +
              (item.note ? '<span class="rc-note" title="' + esc(item.note) + '">' + esc(item.note) + '</span>' : '<span class="rc-note rc-note-empty">—</span>') +
              '<strong class="rc-amount">¥' + esc(formatNumber(item.amount, false)) + '</strong>' +
            '</li>';
          }).join('') + '</ul>' +
          '<div class="detail-recharge-total"><span>共 ' + rc.count + ' 笔</span><span>合计 <strong>¥' + esc(formatNumber(rc.total, true)) + '</strong></span></div>'
        : '<p class="detail-empty">' + (referenceRechargeOf(r) > 0
            ? '暂无明细充值记录；创建时填写的参考充值 ¥' + esc(formatNumber(referenceRechargeOf(r), true)) + ' 已计入工作台「累计充值」，可点上方「记一笔充值」补充日期与备注。'
            : '暂无充值记录；可点上方「记一笔充值」快速记录，或编辑记录在第 3 步「历史充值记录」中补记。') + '</p>';
      var rechargeCard = infoCard('充值记录', rc.count ? '累计 ¥' + formatNumber(rc.total, false) + ' · ' + rc.count + ' 笔' : 'RECHARGES', rechargesHtml);

      /* 备注 */
      var noteCard = infoCard('备注', 'NOTE',
        r.note ? '<p class="detail-note">' + esc(r.note) + '</p>' : '<p class="detail-empty">未填写备注</p>');

      /* 模型卡 */
      var modelCard = infoCard('可用模型', models.length ? models.length + ' 个' : 'COUNT', '<div class="detail-models">' + modelsHtml + '</div>');

      /* 接入信息 */
      var accessRows = '';
      accessRows +=
        '<div class="detail-access-row">' +
          '<span class="detail-access-label">接入地址</span>' +
          (r.endpoint
            ? '<span class="detail-access-val mono" title="' + esc(r.endpoint) + '">' + esc(r.endpoint) + '</span>' +
              '<span class="access-actions">' + copyBtn('copy-endpoint', '复制接入地址') +
                '<a class="icon-btn mini" href="' + esc(r.endpoint) + '" target="_blank" rel="noopener noreferrer" aria-label="在新标签页打开接入地址" title="在新标签页打开">' + icon('external', 14) + '</a>' +
              '</span>'
            : '<span class="detail-access-val is-empty">未填写</span>') +
        '</div>';
      if (isRelay) {
        accessRows +=
          '<div class="detail-access-row">' +
            '<span class="detail-access-label">中转站官网</span>' +
            (r.site
              ? '<span class="detail-access-val mono" title="' + esc(r.site) + '">' + esc(r.site) + '</span>' +
                '<span class="access-actions">' + copyBtn('copy-site', '复制中转站官网') +
                  '<a class="icon-btn mini" href="' + esc(r.site) + '" target="_blank" rel="noopener noreferrer" aria-label="打开中转站官网" title="打开中转站官网">' + icon('external', 14) + '</a>' +
                '</span>'
              : '<span class="detail-access-val is-empty">未填写</span>') +
          '</div>';
      }
      accessRows +=
        '<div class="detail-access-row">' +
          '<span class="detail-access-label">API 密钥</span>' +
          (r.hasKey
            ? '<span class="detail-access-val mono key-value' + (revealed ? ' is-revealed' : '') + '">' + esc(revealed ? revealedPlain.get(r.id) : (r.keyMask || '••••')) + '</span>' +
              '<span class="access-actions">' +
                '<button type="button" class="icon-btn mini" data-action="copy-key" data-id="' + esc(r.id) + '" aria-label="复制 API 密钥" title="复制 API 密钥">' + icon('copy', 14) + '</button>' +
                '<button type="button" class="icon-btn mini" data-action="toggle-key" data-id="' + esc(r.id) + '" aria-label="' + (revealed ? '隐藏' : '显示') + ' API 密钥" aria-pressed="' + (revealed ? 'true' : 'false') + '" title="' + (revealed ? '隐藏密钥' : '显示密钥') + '">' + icon(revealed ? 'eyeOff' : 'eye', 14) + '</button>' +
              '</span>'
            : '<span class="detail-access-val is-empty">未填写</span>') +
        '</div>';
      var accessCard = infoCard('接入信息', 'ACCESS', accessRows);

      /* 记录信息 */
      var monthlyText = monthly > 0
        ? '¥' + formatNumber(monthly, true) + ' / 月'
        : ((r.billing === 'payg' || r.billing === 'prepaid' || r.usageType === 'balance') ? '按量计费，不计入月均' : (r.billing === 'free' ? '无月费，不计入月均' : '未填写金额'));
      var metaFacts = '';
      metaFacts += fact('下次续费日', r.nextDate
        ? esc(r.nextDate) + (renewal.tag ? ' <span class="renewal-tag">' + esc(renewal.tag) + '</span>' : '')
        : '未设置');
      metaFacts += fact('折合月均', esc(monthlyText));
      if (r.price !== null && r.price !== undefined && r.billing !== 'free') {
        metaFacts += fact('付款金额', esc(cur.symbol + formatNumber(r.price, false) + ' · ' + (BILLING[r.billing] || BILLING.monthly).label));
      }
      if (isRelay && r.quotaBalance !== null && r.quotaBalance !== undefined) {
        metaFacts += fact('当前额度', esc(formatQuotaAmount(r, r.quotaBalance)));
      }
      if (isRelay && r.quotaNote) {
        metaFacts += fact('额度备注', esc(r.quotaNote), true);
      }
      if (isRelay && (r.probeStatus === 'ok' || r.probeStatus === 'fail')) {
        metaFacts += fact('最近接通测试',
          '<span class="detail-probe">' +
            '<span class="probe-pill ' + (r.probeStatus === 'ok' ? 'ok' : 'fail') + '"><i aria-hidden="true"></i>' + esc(probePillLabel(r)) + '</span>' +
            '<span class="detail-probe-text">' + esc(probeResultText(r)) + '</span>' +
            '<span class="detail-probe-meta">' + esc(probeMetaText(r)) + '</span>' +
          '</span>', true);
      }
      metaFacts += fact('创建时间', esc(formatDateTime(r.createdAt) || '—'));
      metaFacts += fact('更新时间', esc(formatDateTime(r.updatedAt) || '—'));
      var metaCard = infoCard('记录信息', 'INFO', '<dl class="detail-facts">' + metaFacts + '</dl>');

      /* 组装：左列主要信息（模型 + 接入 + 记录信息）；右列 计费 + 充值 + 备注 */
      bodyEl.setAttribute('data-record-id', r.id);
      bodyEl.innerHTML =
        '<div class="detail-grid">' +
          '<div class="detail-col detail-col-main">' + modelCard + accessCard + metaCard + '</div>' +
          '<div class="detail-col detail-col-side">' + planCard + rechargeCard + noteCard + '</div>' +
        '</div>';
      bodyEl.scrollTop = 0;
      currentId = r.id;
    }

    /* ---------- 打开 / 关闭 ---------- */
    function openDetail(id) {
      var record = state && state.records ? state.records.find(function (r) { return r.id === id; }) : null;
      if (!record) return;
      currentId = record.id;
      setDetailDirty(false);
      renderDetail(record);
      if (!dialog.open) {
        if (NL && typeof NL.openDialog === 'function') NL.openDialog(dialog);
        else { document.body.classList.add('modal-open'); dialog.showModal(); }
      }
    }
    function closeDetail() {
      if (dialog.open) dialog.close();
    }

    /* 未修改：Esc / 点空白处自动关闭；有未保存修改：拦截并右上角 toast，需点「关闭」 */
    dialog.addEventListener('cancel', function (event) {
      if (isDetailDirty()) {
        event.preventDefault();
        notifyDetailDirtyBlocked();
      }
    });
    dialog.addEventListener('close', function () {
      currentId = null;
      setDetailDirty(false);
      if (!document.querySelector('dialog[open]')) document.body.classList.remove('modal-open');
    });
    dialog.addEventListener('click', function (event) {
      if (event.target === dialog) {
        if (isDetailDirty()) { notifyDetailDirtyBlocked(); return; }
        closeDetail();
        return;
      }
      if (event.target.closest('[data-action]')) {
        handleRecordAction(event);
        return;
      }
      if (event.target.closest('#detailEditBtn')) {
        var id = currentId;
        var record = state.records.find(function (r) { return r.id === id; });
        closeDetail();
        if (record) openRecordDialog(record);
      }
    });

    /* ---------- 卡片 / 表格单击打开 ---------- */
    function bindClick(container) {
      if (!container) return;
      container.addEventListener('click', function (event) {
        if (event.target.closest('a, button, input, select, textarea, label, [data-action]')) return;
        var holder = event.target.closest('[data-record-id]');
        if (!holder) return;
        var sel = window.getSelection ? String(window.getSelection()) : '';
        if (sel) return; /* 正在选中文本时不打扰 */
        openDetail(holder.getAttribute('data-record-id'));
      });
    }
    bindClick(document.getElementById('recordGrid'));
    bindClick(document.getElementById('recordTableBody'));

    window.NestLedgerDetail = { open: openDetail, close: closeDetail, setDirty: setDetailDirty, isDirty: isDetailDirty };
    if (NL && typeof NL === 'object') {
      NL.detail = window.NestLedgerDetail;
    }

    /* 复制中转站官网（详情里新增的动作） */
    dialog.addEventListener('click', function (event) {
      var btn = event.target.closest('[data-action="copy-site"]');
      if (!btn) return;
      var record = state.records.find(function (r) { return r.id === btn.dataset.id; });
      if (record && record.site) handleCopy(record.site, '已复制「' + record.name + '」的中转站官网', btn);
    });
  });
})();
