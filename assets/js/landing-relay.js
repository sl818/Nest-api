/* =========================================================
   Nest-API · landing-relay.js
   官网第五屏：中转站三种付费方式可交互卡片原型
   - 按量充值 → Token 额度型（松塔API）
   - 周期订阅 → 周期额度型（雾岛中转）
   - 免费试用 → 按站内积分（小满API）
   复用应用渲染（recordCardHtml / planPanelHtml / quota 助手）保证卡片 1:1；
   点卡片打开详情（只能点「关闭」退出，Esc / 空白不关闭）；
   「更新额度」弹窗支持减额度 / 加额度 / 重置基准，保存后卡片与详情即时刷新；
   详情内「记一笔充值」可记一笔并刷新累计充值。
   纯前端演示：示例数据均为虚构，不调用接口、不写 localStorage。
   模块注入位置：在 #lpRecon（滚动文字高亮）之前插入 #lpRelay（位于 #lpDemo 之后）。
   ========================================================= */
(function () {
  'use strict';

  var SECTION_HTML =
    '<section class="section lp-demo lp-relay" id="lpRelay" aria-labelledby="lpRelayTitle">' +
    '  <div class="wrap">' +
    '    <header class="lp-demo-head">' +
    '      <h2 id="lpRelayTitle">中转站，三种付费方式各记各的</h2>' +
    '      <p class="lp-demo-lead">按量充值记 Token 额度，周期订阅记周期额度，免费试用按积分记每日免费额度。三种都能手动更新额度、算已用比例；点卡片看详情，「更新额度」可现场改数。</p>' +
    '      <div class="lp-view-switch" role="group" aria-label="切换展示方式">' +
    '        <button type="button" class="lp-vbtn is-on" data-lp-view="card" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/></svg><span>卡片</span></button>' +
    '        <button type="button" class="lp-vbtn" data-lp-view="table" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M3.5 9.5h17M3.5 15h17M9.5 4v16"/></svg><span>表格</span></button>' +
    '      </div>' +
    '    </header>' +
    '    <div class="lp-demo-grid" id="lpRelayGrid"></div>' +
    '    <div class="lp-table-wrap" id="lpRelayTableWrap" hidden>' +
    '      <p class="lp-table-hint">左右滑动表格可查看全部列</p>' +
    '      <div class="lp-table-scroll">' +
    '        <table class="lp-table" aria-label="中转站订阅表格">' +
    '          <colgroup><col style="width:18%"><col style="width:17%"><col style="width:13%"><col style="width:20%"><col style="width:16%"><col style="width:8%"><col style="width:8%"></colgroup>' +
    '          <thead><tr><th scope="col">名称</th><th scope="col">模型</th><th scope="col">计费方式</th><th scope="col">额度与形态</th><th scope="col">接入信息</th><th scope="col">状态</th><th scope="col">续费日</th></tr></thead>' +
    '          <tbody id="lpRelayTableBody"></tbody>' +
    '        </table>' +
    '      </div>' +
    '    </div>' +
    '    <p class="lp-demo-note"><span>演示数据均为虚构，更新仅保存在当前页面</span><button type="button" class="lp-demo-reset" id="lpRelayReset">重置示例数据</button></p>' +
    '  </div>' +
    '</section>';

  var DIALOGS_HTML =
    '<dialog class="modal modal-quota" id="lpRelayQuotaDialog" aria-labelledby="lprQuotaTitle">' +
    '  <div class="qd-shell">' +
    '    <div class="qd-head">' +
    '      <div>' +
    '        <p class="modal-eyebrow">UPDATE QUOTA</p>' +
    '        <h2 id="lprQuotaTitle">更新额度</h2>' +
    '        <p class="qd-sub" id="lprQuotaSub"></p>' +
    '      </div>' +
    '      <button type="button" class="modal-close" data-lpr-close aria-label="关闭更新额度弹窗"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>' +
    '    </div>' +
    '    <div class="qd-body">' +
    '      <div class="qd-modes" id="lprQuotaModes" role="radiogroup" aria-label="更新方式">' +
    '        <label class="qd-mode" data-mode="reduce">' +
    '          <input type="radio" name="lprQuotaMode" value="reduce" checked>' +
    '          <span class="qd-mode-ico" id="lprModeIcoReduce"></span>' +
    '          <span class="qd-mode-body"><strong>减额度</strong><small>正常消耗 · 更新当前剩余</small></span>' +
    '        </label>' +
    '        <label class="qd-mode" data-mode="add">' +
    '          <input type="radio" name="lprQuotaMode" value="add">' +
    '          <span class="qd-mode-ico" id="lprModeIcoAdd"></span>' +
    '          <span class="qd-mode-body"><strong>加额度</strong><small>活动赠送 · 额外领取</small></span>' +
    '        </label>' +
    '      </div>' +
    '      <div class="qd-meta" id="lprQuotaMeta"></div>' +
    '      <div class="field">' +
    '        <div class="field-head">' +
    '          <label for="lprQuotaInput" id="lprQuotaLabel">当前剩余额度</label>' +
    '          <span class="field-aside" id="lprQuotaModeTag">减额度</span>' +
    '        </div>' +
    '        <div class="money-field quota-dialog-money" id="lprQuotaMoney">' +
    '          <span class="money-prefix" id="lprQuotaPrefix" aria-hidden="true">¥</span>' +
    '          <input class="input" id="lprQuotaInput" type="text" inputmode="decimal" maxlength="16" placeholder="0.00" autocomplete="off">' +
    '          <span class="quota-suffix" id="lprQuotaSuffix" hidden></span>' +
    '        </div>' +
    '        <p class="field-hint" id="lprQuotaHint">填最新查到的额度后点「保存更新」，卡片、表格与详情会同步重算进度条与状态签。</p>' +
    '        <p class="field-error" id="lprQuotaError" hidden></p>' +
    '      </div>' +
    '      <div class="qd-preview" id="lprQuotaPreview" aria-live="polite"></div>' +
    '      <label class="qd-check" id="lprQuotaResetWrap">' +
    '        <input type="checkbox" id="lprQuotaReset">' +
    '        <span id="lprQuotaResetText">刚充值 / 开新卡：把基准重置为本次剩余（标记未使用 0%）</span>' +
    '      </label>' +
    '      <p class="qd-tip">已用比例 =（基准 − 剩余）÷ 基准；已用 ≥ 80% 标「快用完」，剩余归零标「已用尽」。中转站（含免费试用）均可手动更新额度。</p>' +
    '    </div>' +
    '    <div class="qd-foot">' +
    '      <button type="button" class="btn btn-outline" data-lpr-close>取消</button>' +
    '      <button type="button" class="btn btn-primary" id="lprQuotaSave">保存更新</button>' +
    '    </div>' +
    '  </div>' +
    '</dialog>' +
    '<dialog class="modal modal-quota" id="lpRelayRechargeDialog" aria-labelledby="lprRcTitle">' +
    '  <div class="qd-shell">' +
    '    <div class="qd-head">' +
    '      <div>' +
    '        <p class="modal-eyebrow">RECHARGE · 记一笔充值</p>' +
    '        <h2 id="lprRcTitle">记一笔充值</h2>' +
    '        <p class="qd-sub" id="lprRcSub"></p>' +
    '      </div>' +
    '      <button type="button" class="modal-close" data-lpr-close aria-label="关闭"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>' +
    '    </div>' +
    '    <div class="qd-body">' +
    '      <div class="of-form-grid">' +
    '        <label class="field"><span class="field-label">金额（¥）</span><input class="input" id="lprRcAmount" type="text" inputmode="decimal" maxlength="12" placeholder="0.00" autocomplete="off"></label>' +
    '        <label class="field"><span class="field-label">日期</span><input class="input" id="lprRcDate" type="date"></label>' +
    '        <label class="field of-form-full"><span class="field-label">备注（选填）</span><input class="input" id="lprRcNote" type="text" maxlength="60" placeholder="例如：买 Token 包 / 月卡续费 / 补卡" autocomplete="off"></label>' +
    '      </div>' +
    '      <p class="qd-tip" id="lprRcTip"></p>' +
    '      <p class="of-err" id="lprRcErr" hidden></p>' +
    '    </div>' +
    '    <div class="qd-foot">' +
    '      <button type="button" class="btn btn-outline" data-lpr-close>取消</button>' +
    '      <button type="button" class="btn btn-primary" id="lprRcSave">保存充值</button>' +
    '    </div>' +
    '  </div>' +
    '</dialog>' +
    '<dialog class="modal modal-detail" id="lpRelayDetail" aria-labelledby="lpRelayDetailTitle">' +
    '  <div class="detail-shell">' +
    '    <header class="detail-head" id="lpRelayDetailHead"></header>' +
    '    <div class="detail-body" id="lpRelayDetailBody"></div>' +
    '    <footer class="detail-foot">' +
    '      <span class="detail-foot-note">详情仅通过「关闭」按钮退出：点击空白处或按 Esc 不会关闭</span>' +
    '      <div class="foot-actions"><button type="button" class="btn btn-primary" data-lpr-close-detail>关闭</button></div>' +
    '    </footer>' +
    '  </div>' +
    '</dialog>';

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function () {
    try {
      var gate = document.getElementById('loginGate');
      if (!gate) return;
      if (document.getElementById('lpRelay')) return;
      /* 旧版三卡页面已归档并从当前预览移除：示例数据 / 卡片模板 / 弹窗保留在隐藏挂载区，供粘性分屏叙事复用 */
      var dock = document.getElementById('lpLegacyDock');
      if (!dock) {
        dock = document.createElement('div');
        dock.id = 'lpLegacyDock';
        dock.hidden = true;
        dock.style.display = 'none';
        var host = gate.querySelector('.landing-shell') || document.body;
        host.appendChild(dock);
      }
      dock.insertAdjacentHTML('beforeend', SECTION_HTML);
      if (!document.getElementById('lpRelayQuotaDialog')) {
        var tmp = document.createElement('div');
        tmp.innerHTML = DIALOGS_HTML;
        while (tmp.firstChild) document.body.appendChild(tmp.firstChild);
      }
      initRelayDemo();
    } catch (err) {
      if (window.console && console.warn) console.warn('landing-relay init failed', err);
    }
  });

  function initRelayDemo() {
    var DAY = 86400000;
    var HOUR = 3600000;
    function pad2(n) { return n < 10 ? '0' + n : '' + n; }
    function dateOffsetISO(days) {
      var d = new Date();
      d.setDate(d.getDate() + days);
      return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    }
    function isoAgo(ms) { return new Date(Date.now() - ms).toISOString(); }
    function todayISO() {
      var d = new Date();
      return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    }

    /* ---------- 三张虚构中转站记录：按量 Token / 周期额度 / 免费积分 ---------- */
    function buildRaw() {
      return [
        {
          id: 'lp-relay-payg', category: 'relay', name: '松塔API',
          models: ['Claude Sonnet 5.5', 'GPT-6.2 Astra', 'Gemini 4 Neon'],
          endpoint: 'https://api.songta.example/v1', site: 'https://songta.example',
          apiKey: 'sk-demo-st-9a7c4e2f18b64d0ea5c3', keyMask: 'sk-st-••••••••7f2c', hasKey: true,
          billing: 'payg', price: null,
          usageType: 'token', usageParamA: '2 亿', usageParamB: '2027-01-20',
          sourceGroup: 'official', quotaUnit: 'CNY',
          quotaBalance: 132000000, quotaBase: 200000000,
          quotaUpdatedAt: isoAgo(2 * HOUR), quotaNote: 'Token 包 #ST-2088',
          nextDate: '', status: 'active', pinned: false,
          tags: ['主力', '低价'], recharges: [],
          note: '按量充值的 Token 包，用多少扣多少。',
          createdAt: isoAgo(41 * DAY), updatedAt: isoAgo(2 * HOUR)
        },
        {
          id: 'lp-relay-sub', category: 'relay', name: '雾岛中转',
          models: ['Claude Opus 5.5', 'Gemini 4 Neon'],
          endpoint: 'https://api.wudao.example/v1', site: 'https://wudao.example',
          apiKey: 'sk-demo-wd-4e1b7c9d2f6a4c08b3e5', keyMask: 'sk-wd-••••••••2b9e', hasKey: true,
          billing: 'monthly', price: 49, currency: 'CNY',
          usageType: 'quota', usageParamA: '每周 $30', usageParamB: '每周窗',
          sourceGroup: 'pool', quotaUnit: 'CNY',
          quotaBalance: 18.6, quotaBase: 30,
          quotaUpdatedAt: isoAgo(1 * DAY), quotaNote: '额度卡 #WD-2048',
          nextDate: dateOffsetISO(5), status: 'active', pinned: false,
          tags: ['写代码', '备用'], recharges: [],
          note: '月卡每周给周期额度，用完不结转；月底续费。',
          createdAt: isoAgo(28 * DAY), updatedAt: isoAgo(1 * DAY)
        },
        {
          id: 'lp-relay-free', category: 'relay', name: '小满API',
          models: ['Grok 4.7', 'Qwen-4-Max'],
          endpoint: 'https://api.xiaoman.example/v1', site: 'https://xiaoman.example',
          apiKey: 'sk-demo-xm-6c2d8e1f4a9b3d07c5e1', keyMask: 'sk-xm-••••••••c41a', hasKey: true,
          billing: 'free', price: null,
          usageType: '', usageParamA: '8000 积分 / 天', usageParamB: dateOffsetISO(8),
          quotaUnit: 'credits', sourceGroup: 'official',
          quotaBalance: 6400, quotaBase: 8000,
          quotaUpdatedAt: isoAgo(2 * DAY), quotaNote: '体验积分卡 #XM-0316',
          nextDate: dateOffsetISO(8), status: 'active', pinned: false,
          tags: ['体验'], recharges: [],
          note: '每日赠送 8000 积分，先试用看看稳定性。',
          createdAt: isoAgo(6 * DAY), updatedAt: isoAgo(2 * DAY)
        }
      ];
    }
    function freshState() {
      var ids = new Set();
      return buildRaw().map(function (x) {
        var r = normalizeRecord(x, { usedIds: ids });
        if (!r) return null;
        r.hasKey = !!x.hasKey;
        r.keyMask = x.keyMask || '';
        return r;
      }).filter(Boolean);
    }
    var state = freshState();
    function findRec(id) {
      for (var i = 0; i < state.length; i++) if (state[i].id === id) return state[i];
      return null;
    }

    var grid = document.getElementById('lpRelayGrid');
    function render() {
      if (grid) {
        grid.innerHTML = state.map(function (r, i) { return recordCardHtml(r, i); }).join('');
        Array.prototype.slice.call(grid.querySelectorAll('.record-card')).forEach(function (card) {
          card.setAttribute('tabindex', '0');
          card.setAttribute('role', 'button');
          card.setAttribute('aria-label', '查看 ' + (card.querySelector('.ctitle') ? card.querySelector('.ctitle').textContent : '') + ' 详情');
        });
      }
      var tableBody = document.getElementById('lpRelayTableBody');
      if (tableBody) tableBody.innerHTML = state.map(relayTableRowHtml).join('');
      try { document.dispatchEvent(new CustomEvent('lp-relay-rendered')); } catch (e) { /* ignore */ }
    }

    /* ---------- 表格视图行（与卡片同数据源，随更新额度 / 充值 / 重置同步） ---------- */
    var RELAY_TILE_PAIRS = [
      ['#2F8A86', '#15524E'], ['#5A4A86', '#2F2550'], ['#C27A45', '#77401F'],
      ['#4C6FD4', '#273F8E'], ['#B1556A', '#6B2C3D'], ['#3E8E63', '#1F5538'], ['#4A8A8A', '#245454']
    ];
    function relayTableTileHtml(r) {
      var id = String(r.id || '');
      var h = 0;
      for (var i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
      var pair = RELAY_TILE_PAIRS[h % RELAY_TILE_PAIRS.length];
      var mono = String(r.name || '').trim().charAt(0) || '中';
      return '<span class="lp-ttile" style="--tile-a:' + pair[0] + ';--tile-b:' + pair[1] + '" aria-hidden="true">' + esc(mono) + '</span>';
    }
    function relayTableModelCellHtml(models) {
      if (!models || !models.length) return '<span class="lp-tdash">—</span>';
      var shown = models.slice(0, 2);
      var more = models.length - shown.length;
      return '<div class="lp-tmodels">' + shown.map(function (n) {
        return '<span class="lp-mtag" title="' + esc(n) + '">' + modelIconHtml(n, 12) + '<span>' + esc(n) + '</span></span>';
      }).join('') + (more > 0 ? '<span class="lp-mtag more">+' + more + '</span>' : '') + '</div>';
    }
    function relayTableFeeHtml(r) {
      var modeKey = relayPayModeOf(r);
      var sg = SOURCE_GROUPS[r.sourceGroup] ? SOURCE_GROUPS[r.sourceGroup].label : '';
      var sgSuffix = sg ? ' · ' + esc(sg) : '';
      if (modeKey === 'payg') {
        return '<div class="lp-tmain">按量充值</div><div class="lp-tsub">先充后用 · 不计入月均' + sgSuffix + '</div>';
      }
      if (modeKey === 'free') {
        var fm = freeUnitMetaOf(r);
        return '<div class="lp-tmain">免费试用</div><div class="lp-tsub">不按月收费 · ' + esc(fm.modeLabel) + sgSuffix + '</div>';
      }
      var cycle = RELAY_CYCLES[relayCycleKey(r.billing)] || RELAY_CYCLES.monthly;
      var hasPrice = r.price !== null && r.price !== undefined;
      var main = hasPrice ? '¥' + formatNumber(r.price, false) + '<small> / ' + esc(cycle.per) + '</small>' : '未填写';
      var sub = esc(cycle.label) + ' · 周期订阅' + sgSuffix;
      return '<div class="lp-tmain">' + main + '</div><div class="lp-tsub">' + sub + '</div>';
    }
    function relayTableUsageHtml(r) {
      var modeKey = relayPayModeOf(r);
      var ut = usageTypeMeta('relay', r.usageType);
      var badgeHtml = '';
      if (ut) {
        badgeHtml = '<span class="shape-badge tb-' + esc(ut.tone) + ' ut-' + esc(r.usageType) + '" title="' + esc(ut.hint) + '">' + icon(ut.icon, 11) + esc(ut.label) + '</span>';
      } else if (modeKey === 'free') {
        var fm = freeUnitMetaOf(r);
        badgeHtml = '<span class="shape-badge tb-violet" title="免费试用计量方式：' + esc(fm.modeLabel) + '">' + icon(fm.icon || 'gift', 11) + esc(fm.modeLabel) + '</span>';
      }
      var chip = relayUnitChipHtml ? relayUnitChipHtml(r) : '';
      var parts = quotaDisplayParts(r) || { label: '额度卡余额', prefix: '¥', suffix: '', valueText: '' };
      var health = quotaHealth(r);
      var hasQ = r.quotaBalance !== null && r.quotaBalance !== undefined;
      var main = hasQ ? (esc(parts.label) + ' ' + esc(formatQuotaAmount(r, r.quotaBalance))) : '未填写额度';
      var subs = [];
      if (r.quotaBase !== null && r.quotaBase !== undefined) {
        subs.push(((r.usageType === 'token' && modeKey !== 'free') ? '总额度 ' : '基准 ') + formatQuotaAmount(r, r.quotaBase));
      }
      if (health && hasQ) {
        if (health.hasBase) subs.push(health.pctText);
        else if (!subs.length) subs.push('未设基准');
      }
      var sub = subs.join(' · ') || '支持手动更新额度';
      return '<div class="lp-usage-cell"><div class="lp-usage-top">' + badgeHtml + chip + '</div>' +
        '<div class="lp-tmain">' + main + '</div>' +
        '<div class="lp-tsub" title="' + esc(sub) + '">' + esc(sub) + '</div></div>';
    }
    function relayTableRowHtml(r) {
      var st = STATUS[r.status] || STATUS.testing;
      var renewal = renewalInfo(r);
      var endpointText = String(r.endpoint || '').replace(/^https?:\/\//, '');
      var keyText = r.hasKey ? (r.keyMask || '••••') : '未设置密钥';
      var renSub = renewal.tag ? '<div class="lp-tsub">' + esc(renewal.tag) + '</div>' : '';
      return '<tr tabindex="0" data-id="' + esc(r.id) + '" aria-label="查看 ' + esc(r.name) + ' 详情">' +
        '<td><div class="lp-tname">' + relayTableTileHtml(r) + '<div class="lp-tname-text"><strong title="' + esc(r.name) + '">' + esc(r.name) + '</strong><small>API 中转站</small></div></div></td>' +
        '<td>' + relayTableModelCellHtml(r.models || []) + '</td>' +
        '<td>' + relayTableFeeHtml(r) + '</td>' +
        '<td>' + relayTableUsageHtml(r) + '</td>' +
        '<td><span class="lp-mono" title="' + esc(r.endpoint) + '">' + esc(endpointText) + '</span><span class="lp-mono is-faint" title="' + esc(keyText) + '">' + esc(keyText) + '</span></td>' +
        '<td><span class="status-pill st-' + esc(r.status) + '"><i class="dot" aria-hidden="true"></i>' + esc(st.label || r.status) + '</span></td>' +
        '<td><div class="lp-tmain">' + esc(renewal.main || '—') + '</div>' + renSub + '</td>' +
      '</tr>';
    }

    /* ---------- 卡片 / 表格视图切换 ---------- */
    var viewMode = 'card';
    var viewSwitchEl = document.querySelector('#lpRelay .lp-view-switch');
    var tableWrapEl = document.getElementById('lpRelayTableWrap');
    var tableBodyEl = document.getElementById('lpRelayTableBody');
    function setRelayView(mode) {
      viewMode = mode === 'table' ? 'table' : 'card';
      if (viewSwitchEl) {
        Array.prototype.slice.call(viewSwitchEl.querySelectorAll('.lp-vbtn')).forEach(function (b) {
          var on = b.getAttribute('data-lp-view') === viewMode;
          b.classList.toggle('is-on', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      }
      if (grid) grid.hidden = viewMode === 'table';
      if (tableWrapEl) tableWrapEl.hidden = viewMode !== 'table';
      render();
    }
    if (viewSwitchEl) {
      viewSwitchEl.addEventListener('click', function (ev) {
        var btn = ev.target instanceof Element ? ev.target.closest('.lp-vbtn') : null;
        if (!btn) return;
        var mode = btn.getAttribute('data-lp-view');
        if (mode && mode !== viewMode) setRelayView(mode);
      });
    }
    if (tableBodyEl) {
      tableBodyEl.addEventListener('click', function (ev) {
        var tr = ev.target instanceof Element ? ev.target.closest('tr[data-id]') : null;
        if (tr) openDetail(tr.getAttribute('data-id'));
      });
      tableBodyEl.addEventListener('keydown', function (ev) {
        if ((ev.key === 'Enter' || ev.key === ' ') && ev.target instanceof Element && ev.target.matches('tr[data-id]')) {
          ev.preventDefault();
          openDetail(ev.target.getAttribute('data-id'));
        }
      });
    }

    /* ---------- 详情弹窗 ---------- */
    var detailDialog = document.getElementById('lpRelayDetail');
    var detailHead = document.getElementById('lpRelayDetailHead');
    var detailBody = document.getElementById('lpRelayDetailBody');
    var currentDetailId = null;

    function fact(label, valueHtml, wide) {
      if (valueHtml === '' || valueHtml === null || valueHtml === undefined) return '';
      return '<div class="detail-fact' + (wide ? ' is-wide' : '') + '"><dt>' + esc(label) + '</dt><dd>' + valueHtml + '</dd></div>';
    }
    function infoCard(title, en, bodyHtml) {
      return '<section class="detail-card">' +
        '<h3 class="detail-card-title"><span>' + esc(title) + '</span><small>' + esc(en) + '</small></h3>' +
        bodyHtml +
      '</section>';
    }
    function relayDetailHtml(r) {
      var st = STATUS[r.status] || STATUS.testing;
      var renewal = renewalInfo(r);
      var cur = currencyMeta(r.currency);
      var monthly = monthlyCost(r);
      var usage = usageParts(r);
      var modeKey = relayPayModeOf(r);
      var modeMeta = RELAY_PAY_MODES[modeKey] || RELAY_PAY_MODES.payg;
      var cycleMeta = modeKey === 'sub' ? RELAY_CYCLES[relayCycleKey(r.billing)] : null;

      var head = '<div class="detail-identity">' +
        relayTileHtml(r, '') +
        '<div class="detail-title-wrap">' +
          '<p class="modal-eyebrow">RECORD DETAIL</p>' +
          '<h2 class="detail-title" id="lpRelayDetailTitle">' + esc(r.name) + '</h2>' +
          '<div class="detail-meta">' +
            '<span class="card-cat cat-relay">' + icon('server', 12) + 'API 中转站</span>' +
            (r.pinned ? '<span class="pin-tag">' + icon('pin', 10) + '置顶</span>' : '') +
            '<span class="status-pill st-' + esc(r.status) + '"><i class="dot" aria-hidden="true"></i>' + esc(st.label) + '</span>' +
            '<span class="detail-renewal ' + renewal.cls + '">' + icon('calendar', 13) +
              '<span>' + esc(renewal.main) + '</span>' +
              (renewal.tag ? '<span class="renewal-tag">' + esc(renewal.tag) + '</span>' : '') +
            '</span>' +
          '</div>' +
          '<div class="detail-tags">' + (r.tags && r.tags.length ? r.tags.map(tagChipHtml).join('') : '') + '</div>' +
        '</div>' +
      '</div>' +
      '<button type="button" class="modal-close" data-lpr-close-detail aria-label="关闭详情">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>' +
      '</button>';

      var models = Array.isArray(r.models) ? r.models : [];
      var modelCardBody = models.length
        ? '<div class="detail-models">' + models.map(function (name) {
            return '<span class="detail-model" title="' + esc(name) + '">' + modelIconHtml(name, 16) + '<span>' + esc(name) + '</span></span>';
          }).join('') + '</div>'
        : '<span class="detail-empty">未填写模型</span>';

      var accessBody =
        '<div class="detail-access-row">' +
          '<span class="detail-access-label">接入地址</span>' +
          '<span class="detail-access-val mono" title="' + esc(r.endpoint) + '">' + esc(r.endpoint) + '</span>' +
          '<span class="access-actions">' +
            '<button type="button" class="icon-btn mini" aria-label="复制接入地址" title="复制接入地址">' + icon('copy', 14) + '</button>' +
            '<a class="icon-btn mini" href="' + esc(r.endpoint) + '" target="_blank" rel="noopener noreferrer" aria-label="在新标签页打开接入地址" title="在新标签页打开">' + icon('external', 14) + '</a>' +
          '</span>' +
        '</div>' +
        '<div class="detail-access-row">' +
          '<span class="detail-access-label">中转站官网</span>' +
          (r.site
            ? '<span class="detail-access-val mono" title="' + esc(r.site) + '">' + esc(r.site) + '</span>' +
              '<span class="access-actions">' +
                '<button type="button" class="icon-btn mini" aria-label="复制中转站官网" title="复制中转站官网">' + icon('copy', 14) + '</button>' +
                '<a class="icon-btn mini" href="' + esc(r.site) + '" target="_blank" rel="noopener noreferrer" aria-label="打开中转站官网" title="打开中转站官网">' + icon('external', 14) + '</a>' +
              '</span>'
            : '<span class="detail-access-val is-empty">未填写</span>') +
        '</div>' +
        '<div class="detail-access-row">' +
          '<span class="detail-access-label">API 密钥</span>' +
          (r.hasKey
            ? '<span class="detail-access-val mono key-value">' + esc(r.keyMask || '••••') + '</span>' +
              '<span class="access-actions">' +
                '<button type="button" class="icon-btn mini" aria-label="复制 API 密钥" title="复制 API 密钥">' + icon('copy', 14) + '</button>' +
                '<button type="button" class="icon-btn mini" aria-label="显示 API 密钥" title="显示密钥">' + icon('eye', 14) + '</button>' +
              '</span>'
            : '<span class="detail-access-val is-empty">未填写</span>') +
        '</div>';

      var monthlyText = monthly > 0
        ? '¥' + formatNumber(monthly, true) + ' / 月'
        : (r.billing === 'payg' ? '按量计费，不计入月均' : (r.billing === 'free' ? '无月费，不计入月均' : '未填写金额'));
      var metaFacts = '';
      metaFacts += fact('下次续费日', r.nextDate
        ? esc(r.nextDate) + (renewal.tag ? ' <span class="renewal-tag">' + esc(renewal.tag) + '</span>' : '')
        : '未设置');
      metaFacts += fact('折合月均', esc(monthlyText));
      if (r.price !== null && r.price !== undefined && r.billing !== 'free') {
        metaFacts += fact('付款金额', esc(cur.symbol + formatNumber(r.price, false) + ' · ' + (BILLING[r.billing] || BILLING.monthly).label));
      }
      if (r.quotaBalance !== null && r.quotaBalance !== undefined) {
        metaFacts += fact('当前额度', esc(formatQuotaAmount(r, r.quotaBalance)));
      }
      if (r.quotaNote) metaFacts += fact('额度备注', esc(r.quotaNote), true);
      metaFacts += fact('创建时间', esc(formatDateTime(r.createdAt) || '—'));
      metaFacts += fact('更新时间', esc(formatDateTime(r.updatedAt) || '—'));

      var quotaToolHtml = '<span class="of-detail-tools"><small>BILLING</small>' +
        '<button type="button" class="quota-btn" data-lpr-recharge="' + esc(r.id) + '" aria-label="为 ' + esc(r.name) + ' 记一笔充值" title="记一笔充值">' + icon('plus', 12) + '记一笔充值</button>' +
        '<button type="button" class="quota-btn" data-lpr-quota="' + esc(r.id) + '" aria-label="更新 ' + esc(r.name) + ' 的额度" title="手动更新额度">' + icon('repeat', 12) + '更新额度</button>' +
      '</span>';

      var usageFacts = '';
      usage.params.forEach(function (p) { usageFacts += fact(p.label, esc(p.value)); });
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

      var cell3Label = '额度形态';
      var cell3Val = '未设置';
      if (modeKey === 'free') {
        cell3Label = '计量方式';
        cell3Val = freeUnitMetaOf(r).modeLabel;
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
      var typePipeHtml = '<div class="type-pipe">' +
        '<span class="pipe-cell"><em>付费方式</em><b>' + esc(modeMeta.label) +
          (modeKey === 'sub' && cycleMeta ? '<small>' + esc(cycleMeta.label) + '</small>' : '') + '</b></span>' +
        '<span class="pipe-arrow" aria-hidden="true">' + icon('arrow', 13) + '</span>' +
        '<span class="pipe-cell"><em>额度形态</em><b>' + esc(usage.type ? usage.type.label : '不选形态') + '</b></span>' +
        '<span class="pipe-arrow" aria-hidden="true">' + icon('arrow', 13) + '</span>' +
        '<span class="pipe-cell"><em>' + esc(cell3Label) + '</em><b>' + esc(cell3Val) + '</b></span>' +
      '</div>';

      var planCard = '<section class="detail-card">' +
        '<h3 class="detail-card-title"><span>计费与费用</span>' + quotaToolHtml + '</h3>' +
        planPanelHtml(r) + typePipeHtml +
        (usageFacts ? '<dl class="detail-facts detail-facts-usage">' + usageFacts + '</dl>' : '') +
      '</section>';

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
        : '<p class="detail-empty">暂无充值记录；可点上方「记一笔充值」快速记录。</p>';
      var rechargeCard = infoCard('充值记录', rc.count ? '累计 ¥' + formatNumber(rc.total, false) + ' · ' + rc.count + ' 笔' : 'RECHARGES', rechargesHtml);

      var noteCard = infoCard('备注', 'NOTE',
        r.note ? '<p class="detail-note">' + esc(r.note) + '</p>' : '<p class="detail-empty">未填写备注</p>');

      return {
        head: head,
        body: '<div class="detail-grid">' +
          '<div class="detail-col detail-col-main">' +
            infoCard('可用模型', models.length + ' 个', modelCardBody) +
            infoCard('接入信息', 'ACCESS', accessBody) +
            infoCard('记录信息', 'INFO', '<dl class="detail-facts">' + metaFacts + '</dl>') +
          '</div>' +
          '<div class="detail-col detail-col-side">' +
            planCard + rechargeCard + noteCard +
          '</div>' +
        '</div>'
      };
    }
    function renderDetail(r) {
      var d = relayDetailHtml(r);
      detailHead.innerHTML = d.head;
      detailBody.innerHTML = d.body;
      detailBody.scrollTop = 0;
    }
    function openDetail(id) {
      var r = findRec(id);
      if (!r) return;
      currentDetailId = id;
      renderDetail(r);
      if (!detailDialog.open) detailDialog.showModal();
    }
    function closeDetail() {
      if (detailDialog.open) detailDialog.close();
      currentDetailId = null;
    }
    function refreshDetailIfOpen(id) {
      if (detailDialog.open && currentDetailId === id) {
        var r = findRec(id);
        if (r) renderDetail(r);
      }
    }

    /* ---------- 更新额度弹窗（减额度 / 加额度 / 重置基准） ---------- */
    var quotaDialog = document.getElementById('lpRelayQuotaDialog');
    var qSub = document.getElementById('lprQuotaSub');
    var qMeta = document.getElementById('lprQuotaMeta');
    var qModes = document.getElementById('lprQuotaModes');
    var qLabel = document.getElementById('lprQuotaLabel');
    var qModeTag = document.getElementById('lprQuotaModeTag');
    var qMoney = document.getElementById('lprQuotaMoney');
    var qPrefix = document.getElementById('lprQuotaPrefix');
    var qSuffix = document.getElementById('lprQuotaSuffix');
    var qInput = document.getElementById('lprQuotaInput');
    var qHint = document.getElementById('lprQuotaHint');
    var qError = document.getElementById('lprQuotaError');
    var qPreview = document.getElementById('lprQuotaPreview');
    var qReset = document.getElementById('lprQuotaReset');
    var qResetText = document.getElementById('lprQuotaResetText');
    var qSave = document.getElementById('lprQuotaSave');
    document.getElementById('lprModeIcoReduce').innerHTML = icon('minus', 13);
    document.getElementById('lprModeIcoAdd').innerHTML = icon('plus', 13);
    var activeQuotaId = null;

    function getQuotaMode() {
      var checked = quotaDialog.querySelector('input[name="lprQuotaMode"]:checked');
      return checked && checked.value === 'add' ? 'add' : 'reduce';
    }
    function setQuotaMode(mode) {
      Array.prototype.slice.call(quotaDialog.querySelectorAll('input[name="lprQuotaMode"]')).forEach(function (radio) {
        radio.checked = radio.value === mode;
      });
    }
    function showQuotaError(message) {
      qError.textContent = message || '';
      qError.hidden = !message;
      qInput.setAttribute('aria-invalid', message ? 'true' : 'false');
      var field = qInput.closest('.field');
      if (field) field.classList.toggle('has-error', !!message);
    }
    function previewPct(balance, base) {
      if (base === null || base === undefined || base <= 0 || balance === null || balance === undefined) return '';
      if (balance <= 0) return '已用 100%';
      if (balance >= base) return '已用 0%';
      var pct = Math.round(Math.max(0, Math.min(1, (base - balance) / base)) * 100);
      return '已用 ' + pct + '%';
    }
    function updateQuotaPreview(record) {
      if (!record) { qPreview.innerHTML = ''; return; }
      var mode = getQuotaMode();
      var parsed = parseQuotaInput(qInput.value);
      var oldBal = record.quotaBalance === null || record.quotaBalance === undefined ? null : Number(record.quotaBalance);
      var oldBase = record.quotaBase === null || record.quotaBase === undefined ? null : Number(record.quotaBase);
      var reset = !!(qReset && qReset.checked);
      var fmt = function (v) { return formatQuotaAmount(record, v); };
      if (!parsed.ok || parsed.value === null) {
        qPreview.classList.remove('is-warn');
        qPreview.innerHTML = '<span class="qd-preview-empty">' + (mode === 'add' ? '输入本次新增额度后预览剩余与基准变化' : '输入当前剩余额度后预览已用比例') + '</span>';
        return;
      }
      if (mode === 'add') {
        if (parsed.value <= 0) {
          qPreview.classList.add('is-warn');
          qPreview.innerHTML = '<span class="qd-preview-empty">新增额度需大于 0</span>';
          return;
        }
        var newBal = roundQuotaNumber((oldBal === null ? 0 : oldBal) + parsed.value);
        var baseStart = oldBase === null ? (oldBal === null ? 0 : oldBal) : oldBase;
        var newBase = reset ? newBal : roundQuotaNumber(baseStart + parsed.value);
        qPreview.classList.remove('is-warn');
        var usedTxt = oldBase !== null && oldBase > 0 && oldBal !== null ? Math.max(0, oldBase - oldBal) : null;
        var addState = reset
          ? '已用 0%（重置基准）'
          : ((usedTxt !== null ? '已用 ' + fmt(usedTxt) + ' 不变' : '已用额度不变') + ' · 新比例 ' + previewPct(newBal, newBase).replace(/^已用\s*/, ''));
        qPreview.innerHTML =
          '<span class="qd-pv-item">剩余 <b>' + esc(oldBal === null ? '未填写' : fmt(oldBal)) + ' → ' + esc(fmt(newBal)) + '</b></span>' +
          '<span class="qd-pv-item">基准 <b>' + esc(oldBase === null ? '未设置' : fmt(oldBase)) + ' → ' + esc(fmt(newBase)) + '</b></span>' +
          '<span class="qd-pv-state">' + esc(addState) + '</span>';
        return;
      }
      var newBal2 = parsed.value;
      var newBase2 = (reset || oldBase === null || oldBase <= 0) ? newBal2 : oldBase;
      var warn = !reset && oldBase !== null && oldBase > 0 && newBal2 > oldBase;
      qPreview.classList.toggle('is-warn', warn);
      qPreview.innerHTML =
        '<span class="qd-pv-item">剩余 <b>' + esc(oldBal === null ? '未填写' : fmt(oldBal)) + ' → ' + esc(fmt(newBal2)) + '</b></span>' +
        '<span class="qd-pv-item">基准 <b>' + esc(oldBase === null ? '未设置' : fmt(oldBase)) + ' → ' + esc(fmt(newBase2)) + '</b></span>' +
        '<span class="qd-pv-state">' + esc(reset ? '已用 0%（重置基准）' : previewPct(newBal2, newBase2)) + '</span>' +
        (warn ? '<span class="qd-pv-warn">当前剩余高于基准：若为活动赠送 / 充值到账，建议改用「加额度」或勾选重置基准。</span>' : '');
    }
    function updateQuotaModeUI(record) {
      if (!record) return;
      var mode = getQuotaMode();
      var isAdd = mode === 'add';
      var parts = quotaDisplayParts(record) || { label: '额度卡余额', prefix: '¥', suffix: '', valueText: '' };
      quotaDialog.classList.toggle('is-add', isAdd);
      Array.prototype.slice.call(quotaDialog.querySelectorAll('.qd-mode')).forEach(function (el) {
        el.classList.toggle('is-on', el.getAttribute('data-mode') === mode);
      });
      qLabel.textContent = isAdd ? '本次新增额度' : ('当前' + parts.label);
      qModeTag.textContent = isAdd ? '加额度' : '减额度';
      qPrefix.textContent = parts.prefix || '¥';
      qPrefix.hidden = !parts.prefix;
      qSuffix.textContent = parts.suffix || '';
      qSuffix.hidden = !parts.suffix;
      qMoney.classList.toggle('no-prefix', !parts.prefix);
      qMoney.classList.toggle('has-suffix', !!parts.suffix);
      var tokenMode = quotaUsesToken(record);
      qInput.placeholder = isAdd
        ? (tokenMode ? '例如 100万' : '0.0000')
        : (tokenMode ? '例如 130000000 或 1.3亿' : '0.0000');
      if (isAdd) {
        qHint.textContent = '活动 / 赠送到账：剩余与基准同时增加本次数量，之前已用额度保持不变；支持最多四位小数，Token 可写 1.3亿。';
      } else if (record.quotaBase === null || record.quotaBase === undefined) {
        qHint.textContent = '这条记录还没有基准额度：保存时会把本次填写的剩余额度自动记为基准（未使用 0%）；支持最多四位小数。';
      } else {
        qHint.textContent = '填最新查到的' + parts.label + '，基准保持不变（已用比例按最新剩余重算）；支持最多四位小数。';
      }
      qResetText.textContent = isAdd
        ? '重置基准为更新后剩余（已用归 0，不保留旧进度）'
        : '刚充值 / 开新卡：把基准重置为本次剩余（标记未使用 0%）';
      updateQuotaPreview(record);
    }
    function openQuota(record) {
      if (!record) return;
      activeQuotaId = record.id;
      var parts = quotaDisplayParts(record) || { label: '额度卡余额', prefix: '¥', suffix: '', valueText: '' };
      var shapeMeta = usageTypeMeta('relay', record.usageType);
      var shapeText = shapeMeta ? shapeMeta.label : (relayPayModeOf(record) === 'free' ? ('免费试用 · ' + freeUnitMetaOf(record).modeLabel) : '未设置形态');
      var unitName = parts.suffix || (parts.prefix === '¥' ? '¥' : '');
      var subtitle = record.name + ' · ' + shapeText;
      if (unitName) subtitle += '（' + unitName + '）';
      qSub.textContent = subtitle;
      var baseLabel = (record.usageType === 'token' && relayPayModeOf(record) !== 'free') ? '总额度' : '基准额度';
      var baseText = record.quotaBase !== null && record.quotaBase !== undefined
        ? formatQuotaAmount(record, record.quotaBase)
        : '未设置（首次保存自动取本次剩余）';
      var upd = quotaUpdatedInfo(record.quotaUpdatedAt);
      qMeta.innerHTML =
        '<span>' + esc(baseLabel) + ' <b>' + esc(baseText) + '</b></span>' +
        '<span>上次更新 <b title="' + esc(upd.title) + '">' + esc(upd.text) + '</b></span>';
      setQuotaMode('reduce');
      qInput.value = record.quotaBalance === null || record.quotaBalance === undefined ? '' : String(record.quotaBalance);
      qReset.checked = false;
      showQuotaError('');
      updateQuotaModeUI(record);
      quotaDialog.showModal();
      requestAnimationFrame(function () {
        if (!quotaDialog.open) return;
        try { qInput.focus(); qInput.select(); } catch (e) { /* 忽略 */ }
      });
    }
    function closeQuota() { if (quotaDialog.open) quotaDialog.close(); }
    function submitQuota() {
      var record = findRec(activeQuotaId);
      if (!record) { closeQuota(); return; }
      var mode = getQuotaMode();
      var parsed = parseQuotaInput(qInput.value);
      if (mode === 'add') {
        if (!parsed.ok || parsed.value === null || parsed.value <= 0) {
          showQuotaError('请输入大于 0 的新增额度（支持最多四位小数，Token 可写 1.3亿）');
          try { qInput.focus(); qInput.select(); } catch (e) { /* 忽略 */ }
          return;
        }
      } else if (!parsed.ok || parsed.value === null) {
        showQuotaError('请输入有效的剩余额度（≥ 0，支持最多四位小数，Token 可写 1.3亿）');
        try { qInput.focus(); qInput.select(); } catch (e) { /* 忽略 */ }
        return;
      }
      var oldBal = record.quotaBalance === null || record.quotaBalance === undefined ? null : Number(record.quotaBalance);
      var oldBase = record.quotaBase === null || record.quotaBase === undefined ? null : Number(record.quotaBase);
      var reset = !!qReset.checked;
      if (mode === 'add') {
        var newBal = roundQuotaNumber((oldBal === null ? 0 : oldBal) + parsed.value);
        var baseStart = oldBase === null ? (oldBal === null ? 0 : oldBal) : oldBase;
        record.quotaBase = reset ? newBal : roundQuotaNumber(baseStart + parsed.value);
        record.quotaBalance = newBal;
      } else {
        var newBal2 = parsed.value;
        record.quotaBalance = newBal2;
        record.quotaBase = (reset || oldBase === null || oldBase <= 0) ? newBal2 : oldBase;
      }
      var now = new Date().toISOString();
      record.quotaUpdatedAt = now;
      record.updatedAt = now;
      quotaDialog.close();
      render();
      refreshDetailIfOpen(record.id);
    }
    qInput.addEventListener('input', function () {
      showQuotaError('');
      updateQuotaPreview(findRec(activeQuotaId));
    });
    qInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') { event.preventDefault(); submitQuota(); }
    });
    qReset.addEventListener('change', function () { updateQuotaPreview(findRec(activeQuotaId)); });
    qModes.addEventListener('change', function (event) {
      if (!event.target || event.target.name !== 'lprQuotaMode') return;
      var record = findRec(activeQuotaId);
      if (!record) return;
      qInput.value = event.target.value === 'add' ? '' : (record.quotaBalance === null || record.quotaBalance === undefined ? '' : String(record.quotaBalance));
      showQuotaError('');
      updateQuotaModeUI(record);
      requestAnimationFrame(function () {
        try { qInput.focus(); qInput.select(); } catch (e) { /* 忽略 */ }
      });
    });
    qSave.addEventListener('click', submitQuota);
    quotaDialog.addEventListener('click', function (event) { if (event.target === quotaDialog) closeQuota(); });

    /* ---------- 记一笔充值 ---------- */
    var rcDialog = document.getElementById('lpRelayRechargeDialog');
    var rcTitle = document.getElementById('lprRcTitle');
    var rcSub = document.getElementById('lprRcSub');
    var rcAmount = document.getElementById('lprRcAmount');
    var rcDate = document.getElementById('lprRcDate');
    var rcNote = document.getElementById('lprRcNote');
    var rcTip = document.getElementById('lprRcTip');
    var rcErr = document.getElementById('lprRcErr');
    var rcSave = document.getElementById('lprRcSave');
    var activeRcId = null;
    function openRecharge(record) {
      if (!record) return;
      activeRcId = record.id;
      var modeKey = relayPayModeOf(record);
      rcTitle.textContent = '记一笔充值 · ' + record.name;
      rcSub.textContent = record.name + ' · ' + (RELAY_PAY_MODES[modeKey] || RELAY_PAY_MODES.payg).label;
      rcAmount.value = '';
      rcDate.value = todayISO();
      rcNote.value = '';
      rcErr.hidden = true;
      rcTip.textContent = '记录每次充值 / 买卡 / 补卡金额，用于统计累计充值；只记充值，不会自动改动当前剩余额度。';
      rcDialog.showModal();
      rcAmount.focus();
    }
    function closeRecharge() { if (rcDialog.open) rcDialog.close(); }
    function submitRecharge() {
      var record = findRec(activeRcId);
      if (!record) { closeRecharge(); return; }
      var raw = String(rcAmount.value).trim().replace(/[^0-9.]/g, '');
      var amount = Number(raw);
      if (raw === '' || !isFinite(amount) || amount <= 0) {
        rcErr.textContent = '请填写大于 0 的充值金额。';
        rcErr.hidden = false;
        return;
      }
      amount = Math.round(amount * 100) / 100;
      var date = String(rcDate.value || '').trim() || todayISO();
      var note = String(rcNote.value || '').trim().slice(0, 60);
      if (!Array.isArray(record.recharges)) record.recharges = [];
      record.recharges.push({ id: 'rc' + Math.random().toString(36).slice(2, 10), date: date, amount: amount, note: note });
      var now = new Date().toISOString();
      record.updatedAt = now;
      rcDialog.close();
      render();
      refreshDetailIfOpen(record.id);
    }
    rcSave.addEventListener('click', submitRecharge);
    rcAmount.addEventListener('input', function () { rcErr.hidden = true; });
    rcDialog.addEventListener('click', function (event) { if (event.target === rcDialog) closeRecharge(); });

    /* ---------- 重置示例 / 生命周期 ---------- */
    function relayGateOpen() {
      var g = document.getElementById('loginGate');
      return !!(g && !g.hidden && g.classList.contains('is-landing'));
    }
    function resetDemo() {
      state = freshState();
      closeQuota();
      closeRecharge();
      closeDetail();
      render();
    }
    var resetBtn = document.getElementById('lpRelayReset');
    if (resetBtn) resetBtn.addEventListener('click', resetDemo);
    var landingApi = window.NestLedgerLanding;
    if (landingApi && typeof landingApi.onGateHidden === 'function' && !landingApi.__lpRelayHooked) {
      var origGateHidden = landingApi.onGateHidden;
      landingApi.onGateHidden = function () {
        closeQuota();
        closeRecharge();
        closeDetail();
        return origGateHidden.apply(this, arguments);
      };
      landingApi.__lpRelayHooked = true;
    }

    /* ---------- 事件委托 ---------- */
    document.addEventListener('click', function (ev) {
      if (!relayGateOpen()) return;
      var t = ev.target instanceof Element ? ev.target : null;
      if (!t) return;
      if (t.closest('#lpRelayQuotaDialog')) {
        if (t.closest('[data-lpr-close]')) closeQuota();
        return;
      }
      if (t.closest('#lpRelayRechargeDialog')) {
        if (t.closest('[data-lpr-close]')) closeRecharge();
        return;
      }
      if (t.closest('#lpRelayDetail')) {
        if (t.closest('[data-lpr-close-detail]')) { closeDetail(); return; }
        var dq = t.closest('[data-lpr-quota]');
        if (dq) { openQuota(findRec(dq.getAttribute('data-lpr-quota'))); return; }
        var dr = t.closest('[data-lpr-recharge]');
        if (dr) { openRecharge(findRec(dr.getAttribute('data-lpr-recharge'))); return; }
        return;
      }
      var qbtn = t.closest('#lpRelay .quota-btn[data-action="quota-edit"], #lpStory .quota-btn[data-action="quota-edit"]');
      if (qbtn) {
        openQuota(findRec(qbtn.getAttribute('data-id')));
        return;
      }
      var card = t.closest('#lpRelay .record-card, #lpStory .record-card');
      if (card) {
        if (t.closest('a')) ev.preventDefault();
        openDetail(card.getAttribute('data-id'));
        return;
      }
    });
    detailDialog.addEventListener('cancel', function (ev) { ev.preventDefault(); });
    if (grid) {
      grid.addEventListener('keydown', function (ev) {
        if ((ev.key === 'Enter' || ev.key === ' ') && ev.target instanceof Element && ev.target.classList.contains('record-card')) {
          ev.preventDefault();
          openDetail(ev.target.getAttribute('data-id'));
        }
      });
    }
    /* 粘性分屏叙事（#lpStory）里的中转站卡片：回车 / 空格同样打开详情 */
    document.addEventListener('keydown', function (ev) {
      if (!relayGateOpen()) return;
      if ((ev.key === 'Enter' || ev.key === ' ') && ev.target instanceof Element && ev.target.classList.contains('record-card') && ev.target.closest('#lpStory')) {
        ev.preventDefault();
        openDetail(ev.target.getAttribute('data-id'));
      }
    });

    render();
  }
})();
