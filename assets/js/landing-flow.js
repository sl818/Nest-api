/* ==========================================================================
   官网第三屏：新增订阅四步原型（按真实「新增记录」弹窗 1:1 复刻）
   - 插入在 了解功能(#lpPreview) 与 数据存放在哪(#lpRecon) 之间
   - 官方订阅 22 项 / 模型目录 / 图标 / 计费类型 / 标签全部取自 01-config.js
   - 外层步骤条：Animated step progress（400ms / cubic-bezier(0.22, 1, 0.36, 1)）
     进度线 transform-origin:left + scaleX；aria-current="step"；←→ / ↑↓ / Home / End
   - 内层弹窗保留真实四步标签页，与外层步骤条同步
   - 减少动态时关闭过渡；未执行脚本时仅展示第一步（hidden 兜底）
   ========================================================================== */
(function () {
  'use strict';

  /* ---------- 读取项目全局配置（01-config.js，经典脚本全局作用域） ---------- */
  var OFFICIAL = (typeof OFFICIAL_SERVICES !== 'undefined' && OFFICIAL_SERVICES) ? OFFICIAL_SERVICES : [];
  var MODEL_OPTS = (typeof MODEL_OPTIONS !== 'undefined' && MODEL_OPTIONS) ? MODEL_OPTIONS : [];
  var PROVIDERS_ = (typeof PROVIDERS !== 'undefined' && PROVIDERS) ? PROVIDERS : {};
  var PAY_MODES = (typeof RELAY_PAY_MODES !== 'undefined' && RELAY_PAY_MODES) ? RELAY_PAY_MODES : {};
  var CYCLES = (typeof RELAY_CYCLES !== 'undefined' && RELAY_CYCLES) ? RELAY_CYCLES : {};
  var SHAPES = (typeof RELAY_USAGE_TYPES !== 'undefined' && RELAY_USAGE_TYPES) ? RELAY_USAGE_TYPES : {};
  var MODE_SHAPES = (typeof RELAY_MODE_SHAPES !== 'undefined' && RELAY_MODE_SHAPES) ? RELAY_MODE_SHAPES : {};
  var SUB_TYPES = (typeof SUBSCRIPTION_USAGE_TYPES !== 'undefined' && SUBSCRIPTION_USAGE_TYPES) ? SUBSCRIPTION_USAGE_TYPES : {};
  var SUB_ORDER = (typeof SUBSCRIPTION_USAGE_ORDER !== 'undefined' && SUBSCRIPTION_USAGE_ORDER) ? SUBSCRIPTION_USAGE_ORDER : ['window', 'quota'];
  var WINDOW_SVCS = (typeof OFFICIAL_WINDOW_SERVICES !== 'undefined' && OFFICIAL_WINDOW_SERVICES) ? OFFICIAL_WINDOW_SERVICES : ['claude', 'chatgpt', 'codex'];
  var FREE_UNITS = (typeof FREE_QUOTA_UNITS !== 'undefined' && FREE_QUOTA_UNITS) ? FREE_QUOTA_UNITS : {};
  var FREE_UNIT_ORDER = (typeof FREE_QUOTA_UNIT_ORDER !== 'undefined' && FREE_QUOTA_UNIT_ORDER) ? FREE_QUOTA_UNIT_ORDER : ['token', 'credits', 'CNY'];
  var SOURCES = (typeof SOURCE_GROUPS !== 'undefined' && SOURCE_GROUPS) ? SOURCE_GROUPS : {};
  var SOURCE_ORDER = (typeof SOURCE_GROUP_ORDER !== 'undefined' && SOURCE_GROUP_ORDER) ? SOURCE_GROUP_ORDER : [];
  var CURRS = (typeof CURRENCIES !== 'undefined' && CURRENCIES) ? CURRENCIES : { CNY: { code: 'CNY', symbol: '¥', label: '人民币', rate: 1 } };
  var CURR_ORDER = (typeof CURRENCY_ORDER !== 'undefined' && CURRENCY_ORDER) ? CURRENCY_ORDER : ['CNY'];
  var STATUS_MAP = (typeof STATUS !== 'undefined' && STATUS) ? STATUS : { testing: { label: '待测' }, ready: { label: '待使用' }, active: { label: '使用中' }, used: { label: '已用完' }, abandoned: { label: '已放弃' }, expired: { label: '已过期' }, low: { label: '待充值' } };
  var LP_MAX_MODELS = (typeof MAX_MODELS !== 'undefined' && MAX_MODELS) ? MAX_MODELS : 24;
  var LP_MAX_TAGS = (typeof MAX_TAGS !== 'undefined' && MAX_TAGS) ? MAX_TAGS : 5;
  var LP_MAX_TAG_LEN = (typeof MAX_TAG_LEN !== 'undefined' && MAX_TAG_LEN) ? MAX_TAG_LEN : 16;

  var DEFAULT_TAGS = ['今日优先使用', '今日限流', '主力', '低价', '备用'];
  var GLOBE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.3 3.9 5.2 3.9 8.5s-1.3 6.2-3.9 8.5c-2.6-2.3-3.9-5.2-3.9-8.5S9.4 5.8 12 3.5Z"/></svg>';
  var CHECK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>';

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function ico(name, size) {
    try { if (typeof icon === 'function') return icon(name, size || 16); } catch (e) { /* ignore */ }
    return '';
  }
  function mIcon(name, size) {
    try { if (typeof modelIconHtml === 'function') return modelIconHtml(name, size || 15); } catch (e) { /* ignore */ }
    return '';
  }
  function getSvc(id) {
    if (!id) return null;
    for (var i = 0; i < OFFICIAL.length; i++) if (OFFICIAL[i].id === id) return OFFICIAL[i];
    return null;
  }
  function getPlan(svc, planId) {
    if (!svc) return null;
    var k = String(planId || '').toLowerCase();
    for (var i = 0; i < svc.plans.length; i++) if (String(svc.plans[i].id).toLowerCase() === k) return svc.plans[i];
    return null;
  }
  function autoName(svc, plan) {
    if (!svc) return '';
    if (typeof officialAutoName === 'function') { try { return officialAutoName(svc, plan); } catch (e) { /* 忽略 */ } }
    if (svc.id === 'deepseek') return svc.name.slice(0, 50);
    return (svc.name + (plan ? ' ' + plan.name : '')).trim().slice(0, 50);
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function fmt2(n) { return (Math.round(n * 100) / 100).toFixed(2); }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function svcLogoHtml(svc, size) {
    var px = size || 18;
    if (!svc) return '<span class="nr-svc-logo is-generic">' + ico('verified', Math.max(14, Math.round(px * 0.85))) + '</span>';
    return '<span class="nr-svc-logo" style="--brand:' + esc(svc.color) + ';--brand-soft:' + esc(svc.soft) + '"><svg class="official-glyph" width="' + px + '" height="' + px + '" viewBox="0 0 24 24" aria-hidden="true"><use href="#li-' + esc(svc.symbol) + '"></use></svg></span>';
  }

  /* ---------- 生成弹窗 HTML ---------- */
  function buildFlowHtml() {
    var menuHtml = '<button type="button" class="nr-svc-opt is-sel" role="option" data-svc="" aria-selected="true"><span class="nr-svc-opt-ico">' + svcLogoHtml(null) + '</span><span class="nr-svc-opt-name">其他官方服务（手动填写）</span><span class="nr-svc-opt-ck">' + ico('check', 13) + '</span></button>';
    [['overseas', '海外官方服务'], ['domestic', '国内官方服务']].forEach(function (pair) {
      var region = pair[0];
      var items = OFFICIAL.filter(function (s) { return s.region === region; });
      if (!items.length) return;
      menuHtml += '<div class="nr-svc-group" role="presentation">' + pair[1] + '</div>';
      items.forEach(function (s) {
        menuHtml += '<button type="button" class="nr-svc-opt" role="option" data-svc="' + esc(s.id) + '" aria-selected="false"><span class="nr-svc-opt-ico">' + svcLogoHtml(s, 16) + '</span><span class="nr-svc-opt-name">' + esc(s.name) + '</span><span class="nr-svc-opt-ck">' + ico('check', 13) + '</span></button>';
      });
    });

    var currHtml = CURR_ORDER.map(function (code) {
      var c = CURRS[code] || { symbol: code };
      return '<option value="' + esc(code) + '"' + (code === 'CNY' ? ' selected' : '') + '>' + esc(c.symbol) + ' ' + esc(code) + '</option>';
    }).join('');
    var srcHtml = '<option value="">未设置</option>' + SOURCE_ORDER.map(function (k) {
      var g = SOURCES[k]; return g ? '<option value="' + esc(k) + '">' + esc(g.label) + '</option>' : '';
    }).join('');
    var usageHtml = '<option value="">未设置</option>' + SUB_ORDER.map(function (k) {
      var u = SUB_TYPES[k]; return u ? '<option value="' + esc(k) + '">' + esc(u.label) + '</option>' : '';
    }).join('');
    var statusKeys = ['testing', 'ready', 'active', 'used', 'abandoned', 'expired', 'low'];
    var statusHtml = statusKeys.map(function (k) {
      var on = k === 'testing';
      return '<button type="button" class="nr-status st-' + k + (on ? ' is-on' : '') + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '" data-status="' + k + '"><i class="nr-status-dot" aria-hidden="true"></i><span>' + esc(STATUS_MAP[k] ? STATUS_MAP[k].label : k) + '</span><span class="nr-status-ck" aria-hidden="true">' + ico('check', 11) + '</span></button>';
    }).join('');
    var quickTagsHtml = DEFAULT_TAGS.map(function (t) {
      return '<button type="button" class="nr-quick-tag" data-tag="' + esc(t) + '">' + esc(t) + '</button>';
    }).join('');

    return `
<section class="section flow" id="lpFlow" aria-labelledby="lpFlowTitle">
  <div class="wrap">
    <header class="flow-head">
      <h2 id="lpFlowTitle">新增订阅，<span class="flow-nowrap">四步记清楚</span><span class="flow-badge">四步向导</span></h2>
      <p class="flow-lead">官方订阅和中转站共用一套新增记录流程：从基础信息到状态备注，四步填完，字段不会漏。</p>
    </header>

    <div class="flow-nav">
      <ol class="lp-steps" id="lpSteps" aria-label="新增订阅步骤">
        <span class="lp-steps-track" aria-hidden="true"></span>
        <span class="lp-steps-fill" aria-hidden="true"></span>
        <li class="lp-step is-active">
          <button type="button" class="lp-step-btn" aria-current="step" aria-controls="nrPanel0">
            <span class="lp-step-dot">1</span><span class="lp-step-label">基础信息</span>
          </button>
        </li>
        <li class="lp-step">
          <button type="button" class="lp-step-btn" aria-controls="nrPanel1">
            <span class="lp-step-dot">2</span><span class="lp-step-label">模型选择</span>
          </button>
        </li>
        <li class="lp-step">
          <button type="button" class="lp-step-btn" aria-controls="nrPanel2">
            <span class="lp-step-dot">3</span><span class="lp-step-label">费用与周期</span>
          </button>
        </li>
        <li class="lp-step">
          <button type="button" class="lp-step-btn" aria-controls="nrPanel3">
            <span class="lp-step-dot">4</span><span class="lp-step-label">状态与备注</span>
          </button>
        </li>
      </ol>
      <div class="flow-texts" aria-live="polite">
        <p class="is-on">记录类型与基础信息：官方订阅选厂商与套餐，中转站填名称与官网。</p>
        <p aria-hidden="true">模型选择：官方订阅随服务自动带入，中转站可从站方获取或在预设模型中勾选。</p>
        <p aria-hidden="true">费用与周期：付费方式、额度形态、金额与充值记录，两类记录各有对应字段。</p>
        <p aria-hidden="true">状态与备注：七种状态、标签与备注，保存后到期提醒与额度更新都跟着记录走。</p>
      </div>
    </div>

    <div class="flow-stage">
      <div class="flow-window">
        <div class="flow-window-bar" aria-hidden="true"><span>Nest-API · 新增记录</span></div>
        <div class="nr" id="lpNewRecord">
          <div class="nr-head">
            <div>
              <p class="nr-eyebrow">NEW RECORD</p>
              <h3>新增记录</h3>
            </div>
            <div class="nr-head-right">
              <span class="nr-count" id="nrCount">步骤 01 / 04</span>
              <span class="nr-close" aria-hidden="true"><svg class="ico"><use href="#ic-x"/></svg></span>
            </div>
          </div>

          <div class="nr-body">
            <nav class="nr-tabs" id="nrTabs" aria-label="填写步骤">
              <button type="button" class="nr-tab is-current" data-step="0" aria-current="step"><span class="nr-tab-no">1</span><span class="nr-tab-nm">基础信息</span></button>
              <button type="button" class="nr-tab" data-step="1"><span class="nr-tab-no">2</span><span class="nr-tab-nm">模型选择</span></button>
              <button type="button" class="nr-tab" data-step="2"><span class="nr-tab-no">3</span><span class="nr-tab-nm">费用与周期</span></button>
              <button type="button" class="nr-tab" data-step="3"><span class="nr-tab-no">4</span><span class="nr-tab-nm">状态与备注</span></button>
            </nav>

            <div class="nr-panels">
              <!-- 步骤 1：基础信息 -->
              <section class="nr-panel" id="nrPanel0" data-step="0" role="region" aria-label="基础信息">
                <div class="nr-title"><h4>基础信息</h4><span>记录类型、名称、官网、接入地址与 API 密钥</span></div>
                <div class="nr-field">
                  <span class="nr-label">记录类型</span>
                  <div class="nr-cats" role="radiogroup" aria-label="记录类型">
                    <button type="button" class="nr-cat" data-cat="subscription" role="radio" aria-checked="false">
                      <span class="nr-cat-ico sub">${ico('sparkle', 19)}</span>
                      <span class="nr-cat-txt"><b>官方订阅</b><small>ChatGPT、Claude、Gemini 等</small></span>
                      <span class="nr-cat-mark">${CHECK_SVG}</span>
                    </button>
                    <button type="button" class="nr-cat is-on" data-cat="relay" role="radio" aria-checked="true">
                      <span class="nr-cat-ico relay">${ico('server', 19)}</span>
                      <span class="nr-cat-txt"><b>中转站</b><small>API 聚合、额度卡与余额</small></span>
                      <span class="nr-cat-mark">${CHECK_SVG}</span>
                    </button>
                  </div>
                </div>

                <div class="nr-field nr-only-sub">
                  <div class="nr-label-row"><span class="nr-label">官方服务</span><span class="nr-sub" id="nrSvcCount">仅收录厂商官方直营 · ${OFFICIAL.length} 项</span></div>
                  <div class="nr-svc-row">
                    <div class="nr-svc-box">
                      <span class="nr-svc-logo-slot" id="nrSvcLogo">${svcLogoHtml(null)}</span>
                      <button type="button" class="nr-input nr-svc-btn" id="nrSvcBtn" aria-haspopup="listbox" aria-expanded="false">
                        <span class="nr-svc-btn-name" id="nrSvcName">其他官方服务（手动填写）</span>
                        <svg class="ico nr-svc-chev" aria-hidden="true"><use href="#ic-chev-d"/></svg>
                      </button>
                      <div class="nr-svc-menu" id="nrSvcMenu" role="listbox" aria-label="官方服务" hidden>${menuHtml}</div>
                    </div>
                    <span class="nr-selectwrap nr-plan-wrap">
                      <select class="nr-input nr-select" id="nrPlanSel" aria-label="官方套餐档位" disabled><option value="">先选择官方服务</option></select>
                      <svg class="ico" aria-hidden="true"><use href="#ic-chev-d"/></svg>
                    </span>
                  </div>
                  <div class="nr-svc-meta">
                    <span class="nr-region" id="nrSvcRegion" hidden></span>
                    <span class="nr-price-note" id="nrSvcPrice">未指定官方服务：图标显示为通用官方标记，可手动填写名称</span>
                    <a class="nr-svc-link" id="nrSvcLink" href="#" target="_blank" rel="noopener noreferrer" hidden>官网 <svg class="ico" aria-hidden="true"><use href="#ic-open"/></svg></a>
                  </div>
                  <p class="nr-svc-note" id="nrSvcNote" hidden></p>
                  <p class="nr-help">只列出厂商官方直营订阅；选择服务会自动带入名称与官网地址，金额请按实际扣款折算为人民币填写。</p>
                </div>

                <div class="nr-field" id="nrNameField">
                  <div class="nr-label-row"><span class="nr-label" id="nrNameLabel">名称<span class="nr-req">必填</span></span><span class="nr-sub" id="nrNameStatus" hidden></span></div>
                  <div class="nr-name-row">
                    <span class="nr-site-tile" id="nrSiteTile" hidden aria-hidden="true">${GLOBE_SVG}</span>
                    <input class="nr-input" id="nrNameInput" type="text" maxlength="50" placeholder="例如：Claude Pro / ChatGPT Plus" autocomplete="off">
                    <button type="button" class="nr-fetch-btn" id="nrFetchBtn" aria-label="一键获取网站图标与名称（演示）">一键获取</button>
                  </div>
                </div>

                <div class="nr-field" id="nrSiteField" hidden>
                  <label class="nr-label" for="nrSiteInput">中转站官网</label>
                  <input class="nr-input nr-mono" id="nrSiteInput" type="text" inputmode="url" maxlength="400" placeholder="https://example.com" autocomplete="off" spellcheck="false">
                  <p class="nr-help">选填，用于卡片名称右侧的「快捷访问」与名称左侧图标；填写后自动获取网站图标与网站名称（名称仅在为空或仍为上次自动填入时带入）；也可点右侧「一键获取」重新获取并回填名称（仍可手动修改，失败不会清空已填内容）；未填写时快捷访问改为打开接入地址</p>
                </div>

                <label class="nr-field">
                  <span class="nr-label" for="nrEndpointInput">接入地址</span>
                  <input class="nr-input nr-mono" id="nrEndpointInput" type="text" inputmode="url" maxlength="400" placeholder="https://api.example.com/v1" autocomplete="off" spellcheck="false">
                </label>

                <div class="nr-field">
                  <label class="nr-label" for="nrApiKeyInput">API 密钥</label>
                  <span class="nr-keywrap">
                    <input class="nr-input nr-mono" id="nrApiKeyInput" type="password" maxlength="500" placeholder="sk-..." autocomplete="new-password" spellcheck="false" autocapitalize="off">
                    <button type="button" class="nr-eye" id="nrEyeBtn" aria-label="显示 API 密钥" title="显示 / 隐藏密钥">
                      <span class="nr-eye-show" aria-hidden="true">${ico('eye', 17)}</span>
                      <span class="nr-eye-hide" aria-hidden="true" hidden>${ico('eyeOff', 17)}</span>
                    </button>
                  </span>
                  <p class="nr-help">保存在服务器数据库并加密存储；卡片中默认脱敏显示，仅在「显示 / 复制」时按需取回明文</p>
                </div>
              </section>

              <!-- 步骤 2：模型选择 -->
              <section class="nr-panel" id="nrPanel1" data-step="1" role="region" aria-label="模型选择" hidden>
                <div class="nr-title"><h4>模型选择</h4><span>中转站可从站方自动获取模型，也可以手动勾选或输入；官方订阅随所选服务自动带入</span></div>

                <div class="nr-field nr-only-sub">
                  <div class="nr-label-row"><span class="nr-label">官方模型</span><span class="nr-sub" id="nrOfficialModelsAside">随官方服务自动匹配</span></div>
                  <div class="nr-model-selected is-readonly" id="nrOfficialModels" aria-live="polite"><span class="nr-selected-empty">选择官方服务后自动带入该服务的官方模型；未指定时保留已有模型或留空</span></div>
                  <p class="nr-help">官方订阅无需手动选择模型：选定官方服务后自动带入该厂商当前官方模型；未指定官方服务时保留已有模型或留空。</p>
                </div>

                <div class="nr-field nr-only-relay">
                  <div class="nr-label-row nr-model-head">
                    <span class="nr-label">可选模型 <span class="nr-sub nr-model-count">已选 <strong id="nrModelCount">0</strong> / ${LP_MAX_MODELS}</span></span>
                    <button type="button" class="nr-btn-outline nr-fetch-btn" id="nrFetchModels">${ico('sync', 14)}从站方获取模型</button>
                  </div>
                  <div class="nr-model-body">
                    <div class="nr-model-selected" id="nrModelSelected" aria-live="polite"><span class="nr-selected-empty">尚未选择模型，可从下方预设中多选，或手动输入</span></div>
                    <div class="nr-model-picker">
                      <div class="nr-model-search">
                        ${ico('search', 14)}
                        <input type="search" id="nrModelSearch" placeholder="搜索模型或厂商，如 Claude、GPT、Kimi" autocomplete="off" spellcheck="false" aria-label="搜索可选模型">
                      </div>
                      <div class="nr-model-options" id="nrModelOptions" role="group" aria-label="预设模型列表"></div>
                      <div class="nr-model-custom">
                        <input class="nr-input" id="nrModelCustom" type="text" maxlength="60" placeholder="没有找到？手动输入模型名后添加" autocomplete="off" aria-label="自定义模型名称">
                        <button type="button" class="nr-btn-outline" id="nrModelAddBtn">添加</button>
                      </div>
                    </div>
                    <p class="nr-help">仅中转站需要选择模型：预设参考 ModelDial 编程能力榜（2026-12 快照），可多选或手动输入其他模型；图标来自 LobeHub Icons</p>
                  </div>
                </div>
              </section>

              <!-- 步骤 3：费用与周期 -->
              <section class="nr-panel" id="nrPanel2" data-step="2" role="region" aria-label="费用与周期" hidden>
                <div class="nr-title"><h4>费用与周期</h4><span>付费方式 → 周期 / 额度形态 → 金额与参数</span></div>

                <div class="nr-field nr-only-sub">
                  <span class="nr-label">计费周期</span>
                  <div class="nr-seg" id="nrBillingSeg" role="group" aria-label="计费周期">
                    <button type="button" class="nr-seg-item is-on" data-billing="monthly" aria-pressed="true">月付</button>
                    <button type="button" class="nr-seg-item" data-billing="yearly" aria-pressed="false">年付</button>
                    <button type="button" class="nr-seg-item" data-billing="free" aria-pressed="false">免费</button>
                  </div>
                </div>

                <div class="nr-grid-mode" id="nrModeRow">
                <div class="nr-field nr-only-relay" id="nrModeField">
                  <span class="nr-label">付费方式</span>
                  <div class="nr-modes" id="nrModes" role="group" aria-label="付费方式"></div>
                </div>

                <div class="nr-field nr-only-relay" id="nrCycleField">
                  <span class="nr-label">订阅周期</span>
                  <div class="nr-seg nr-seg-3" id="nrCycleSeg" role="group" aria-label="订阅周期">
                    <button type="button" class="nr-seg-item" data-cycle="weekly" aria-pressed="false">周卡</button>
                    <button type="button" class="nr-seg-item is-on" data-cycle="monthly" aria-pressed="true">月卡</button>
                    <button type="button" class="nr-seg-item" data-cycle="yearly" aria-pressed="false">年卡</button>
                  </div>
                  <p class="nr-help">周卡按 52 周、年卡按 12 个月折算月均；月卡原价直计</p>
                </div>
                </div>

                <div class="nr-grid2" id="nrPriceRow">
                  <div class="nr-field" id="nrPriceField">
                    <span class="nr-label" id="nrPriceLabel">订阅金额（¥）</span>
                    <div class="nr-money">
                      <select class="nr-curr" id="nrCurrency" aria-label="付款币种" title="选择付款币种">${currHtml}</select>
                      <span class="nr-curr-caret" aria-hidden="true"><svg class="ico"><use href="#ic-chev-d"/></svg></span>
                      <input class="nr-input" id="nrPrice" type="text" inputmode="decimal" maxlength="16" placeholder="0.00" autocomplete="off">
                    </div>
                    <p class="nr-help" id="nrPriceHint">选填，用于统计月均支出</p>
                  </div>
                  <div class="nr-field" id="nrNextField">
                    <label class="nr-label" for="nrNextDate">下次续费日</label>
                    <input class="nr-input" id="nrNextDate" type="date">
                    <p class="nr-help">选填，7 天内到期会在卡片上提醒</p>
                  </div>
                </div>

                <div class="nr-field nr-only-relay" id="nrShapeField">
                  <span class="nr-label">额度形态</span>
                  <div class="nr-shapes" id="nrShapes" role="group" aria-label="额度形态"></div>
                  <p class="nr-help" id="nrShapeHint"></p>
                </div>

                <div class="nr-field nr-only-relay" id="nrFreeUnitField" hidden>
                  <span class="nr-label">免费额度计量方式</span>
                  <div class="nr-shapes nr-freeunits" id="nrFreeUnits" role="group" aria-label="免费额度计量方式"></div>
                  <p class="nr-help" id="nrFreeUnitHint"></p>
                </div>

                <div class="nr-field nr-only-sub" id="nrUsageTypeField">
                  <label class="nr-label" for="nrUsageType">用量类型</label>
                  <span class="nr-selectwrap">
                    <select class="nr-input nr-select" id="nrUsageType">${usageHtml}</select>
                    <svg class="ico" aria-hidden="true"><use href="#ic-chev-d"/></svg>
                  </span>
                  <p class="nr-help" id="nrUsageHint">官方订阅通常归窗口型或订阅额度型</p>
                </div>

                <div class="nr-grid2 nr-only-relay" id="nrRelayFields">
                  <div class="nr-field">
                    <div class="nr-label-row"><span class="nr-label" id="nrQuotaLabel">额度卡余额（¥）</span><span class="nr-units" id="nrQuotaUnitSeg" role="group" aria-label="余额单位" hidden><button type="button" class="nr-unit is-on" data-unit="CNY" aria-pressed="true">¥ 人民币</button><button type="button" class="nr-unit" data-unit="credits" aria-pressed="false">积分</button></span></div>
                    <div class="nr-money nr-money-quota" id="nrQuotaMoney">
                      <span class="nr-qprefix" id="nrQuotaPrefix" aria-hidden="true">¥</span>
                      <input class="nr-input" id="nrQuotaBalance" type="text" inputmode="decimal" maxlength="16" placeholder="0.00" autocomplete="off">
                      <span class="nr-qsuffix" id="nrQuotaSuffix" hidden></span>
                    </div>
                    <p class="nr-help" id="nrQuotaHint">留空时卡片显示「未填写」；首次保存会自动把当前额度记为基准</p>
                  </div>
                  <div class="nr-field">
                    <label class="nr-label" for="nrQuotaNote">额度备注</label>
                    <input class="nr-input" id="nrQuotaNote" type="text" maxlength="80" placeholder="例如：额度卡 #R1-8842 · 9 折批次" autocomplete="off">
                    <p class="nr-help">选填，可记录卡号、批次、倍率或特殊说明</p>
                  </div>
                </div>

                <div class="nr-grid3 nr-only-relay" id="nrRelayUsage">
                  <div class="nr-field">
                    <label class="nr-label" for="nrSourceGroup">货源分组</label>
                    <span class="nr-selectwrap">
                      <select class="nr-input nr-select" id="nrSourceGroup">${srcHtml}</select>
                      <svg class="ico" aria-hidden="true"><use href="#ic-chev-d"/></svg>
                    </span>
                    <p class="nr-help" id="nrSourceHint">选填，决定价格与稳定性</p>
                  </div>
                  <div class="nr-field">
                    <label class="nr-label" id="nrParamALabel" for="nrParamA">参数一</label>
                    <input class="nr-input" id="nrParamA" type="text" maxlength="80" placeholder="选择额度形态后可填" autocomplete="off">
                  </div>
                  <div class="nr-field">
                    <label class="nr-label" id="nrParamBLabel" for="nrParamB">参数二</label>
                    <input class="nr-input" id="nrParamB" type="text" maxlength="80" placeholder="选择额度形态后可填" autocomplete="off">
                  </div>
                </div>

                <div class="nr-field" id="nrRechargeField">
                  <div class="nr-label-row"><span class="nr-label">历史充值记录</span><span class="nr-sub">累计 <strong id="nrRechargeTotal">¥0</strong></span></div>
                  <div class="nr-recharge-list" id="nrRechargeList" hidden></div>
                  <p class="nr-recharge-empty" id="nrRechargeEmpty">还没有充值记录，点下方「添加一笔充值」开始记</p>
                  <div class="nr-recharge-addrow"><button type="button" class="nr-btn-outline nr-recharge-add" id="nrRechargeAdd">${ico('plus', 14)}添加一笔充值</button></div>
                  <p class="nr-help">记录每次充值 / 买卡 / 补卡金额（¥），用于统计累计充值；官方订阅、免费与中转站都支持，详情里也可点「记一笔充值」快速添加</p>
                </div>
              </section>

              <!-- 步骤 4：状态与备注 -->
              <section class="nr-panel" id="nrPanel3" data-step="3" role="region" aria-label="状态与备注" hidden>
                <div class="nr-title"><h4>状态与备注</h4><span>当前状态与备忘</span></div>

                <div class="nr-field">
                  <span class="nr-label" id="nrStatusLabel">当前状态</span>
                  <div class="nr-statuses" id="nrStatuses" role="radiogroup" aria-labelledby="nrStatusLabel">${statusHtml}</div>
                </div>

                <div class="nr-field">
                  <div class="nr-label-row"><span class="nr-label" id="nrTagLabel">标签</span><span class="nr-sub"><span id="nrTagCount">0</span> / ${LP_MAX_TAGS}</span></div>
                  <div class="nr-tag-editor">
                    <div class="nr-tag-list" id="nrTagList" aria-live="polite"></div>
                    <div class="nr-tag-quick-row"><span class="nr-tag-quick-label">默认标签</span>${quickTagsHtml}</div>
                    <div class="nr-tag-add">
                      <input class="nr-input" id="nrTagInput" type="text" maxlength="${LP_MAX_TAG_LEN}" placeholder="输入标签后回车，如：先用这个、模型限流" autocomplete="off" aria-labelledby="nrTagLabel">
                      <button type="button" class="nr-btn-outline" id="nrTagAddBtn">添加</button>
                    </div>
                  </div>
                  <p class="nr-help">最多 ${LP_MAX_TAGS} 个标签（每个最多 ${LP_MAX_TAG_LEN} 字），用于短期高亮备注，不改变记录状态；详情顶部可随时新增或删除。</p>
                </div>

                <div class="nr-field">
                  <label class="nr-label" for="nrNoteInput">备注</label>
                  <textarea class="nr-input nr-textarea" id="nrNoteInput" rows="2" maxlength="200" placeholder="选填，例如账号、使用场景或注意事项"></textarea>
                </div>
              </section>
            </div>
          </div>

          <div class="nr-foot">
            <p class="nr-foot-hint" id="nrFootHint" aria-live="polite">提示：Ctrl / ⌘ + Enter 可快速保存</p>
            <div class="nr-foot-btns">
              <button type="button" class="nr-btn" id="nrCancel">取消</button>
              <button type="button" class="nr-btn" id="nrPrev" hidden>上一步</button>
              <button type="button" class="nr-btn nr-btn-primary" id="nrNext">下一步</button>
              <button type="button" class="nr-btn nr-btn-primary" id="nrSave" hidden>保存记录</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</section>`;
  }

  /* ---------- 初始化原型交互 ---------- */
  function initFlow(gate, shell) {
    var root = shell.querySelector('#lpFlow');
    if (!root) return;
    var q = function (s) { return root.querySelector(s); };
    var qa = function (s) { return Array.prototype.slice.call(root.querySelectorAll(s)); };
    var stepsWrap = q('#lpSteps');
    var nr = q('#lpNewRecord');
    if (!stepsWrap || !nr) return;

    var stepEls = Array.prototype.slice.call(stepsWrap.querySelectorAll('.lp-step'));
    var stepBtns = stepEls.map(function (li) { return li.querySelector('.lp-step-btn'); });
    var fill = stepsWrap.querySelector('.lp-steps-fill');
    var texts = Array.prototype.slice.call(root.querySelectorAll('.flow-texts p'));
    var tabs = qa('#nrTabs .nr-tab');
    var panels = [0, 1, 2, 3].map(function (i) { return q('#nrPanel' + i); });
    var panelsWrap = q('.nr-panels');
    var countEl = q('#nrCount');
    var prevBtn = q('#nrPrev');
    var nextBtn = q('#nrNext');
    var saveBtn = q('#nrSave');
    var cancelBtn = q('#nrCancel');
    var hint = q('#nrFootHint');
    var hintDefault = hint ? hint.textContent : '';
    var reduceQuery = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

    if (panelsWrap) panelsWrap.classList.add('is-stacked');
    panels.forEach(function (p, i) {
      if (!p) return;
      p.removeAttribute('hidden');
      p.classList.toggle('is-off', i !== 0);
      p.setAttribute('aria-hidden', i === 0 ? 'false' : 'true');
    });

    var S = {
      step: 0,
      cat: 'relay',
      svcId: '',
      planId: '',
      autoName: '',
      lastAutoEndpoint: '',
      usageType: '',
      billing: 'monthly',
      relayMode: 'sub',
      relayCycle: 'monthly',
      relayShape: 'quota',
      quotaUnit: 'CNY',
      freeUnit: 'CNY',
      currency: 'CNY',
      models: [],
      tags: [],
      status: 'testing',
      recharges: [],
      dirty: false,
      savedTimer: 0,
      fetchTimer: 0
    };

    stepsWrap.style.setProperty('--stp-duration', '400ms');
    stepsWrap.style.setProperty('--stp-easing', 'cubic-bezier(0.22, 1, 0.36, 1)');
    stepsWrap.style.setProperty('--stp-inset', (50 / stepEls.length).toFixed(2) + '%');

    /* 元素引用 */
    var nameInput = q('#nrNameInput'), nameLabel = q('#nrNameLabel'), nameStatus = q('#nrNameStatus'), nameFetchBtn = q('#nrFetchBtn');
    var siteInput = q('#nrSiteInput'), siteField = q('#nrSiteField'), siteTile = q('#nrSiteTile');
    var endpointInput = q('#nrEndpointInput'), apiKeyInput = q('#nrApiKeyInput'), eyeBtn = q('#nrEyeBtn');
    var svcBtn = q('#nrSvcBtn'), svcName = q('#nrSvcName'), svcMenu = q('#nrSvcMenu'), svcLogo = q('#nrSvcLogo');
    var planSel = q('#nrPlanSel'), svcRegion = q('#nrSvcRegion'), svcPrice = q('#nrSvcPrice'), svcLink = q('#nrSvcLink'), svcNote = q('#nrSvcNote');
    var officialModels = q('#nrOfficialModels'), officialModelsAside = q('#nrOfficialModelsAside');
    var modelSelected = q('#nrModelSelected'), modelCount = q('#nrModelCount'), modelOptions = q('#nrModelOptions'), modelSearch = q('#nrModelSearch'), modelCustom = q('#nrModelCustom'), modelAddBtn = q('#nrModelAddBtn'), fetchBtn = q('#nrFetchModels');
    var modeRow = q('#nrModeRow'), billingSeg = q('#nrBillingSeg'), billingField = billingSeg ? billingSeg.closest('.nr-field') : null, modeBox = q('#nrModes'), cycleField = q('#nrCycleField'), cycleSeg = q('#nrCycleSeg'), shapeField = q('#nrShapeField'), shapeBox = q('#nrShapes'), shapeHint = q('#nrShapeHint'), freeUnitField = q('#nrFreeUnitField'), freeUnitBox = q('#nrFreeUnits'), freeUnitHint = q('#nrFreeUnitHint');
    var priceField = q('#nrPriceField'), priceRow = q('#nrPriceRow'), priceLabel = q('#nrPriceLabel'), priceInput = q('#nrPrice'), priceHint = q('#nrPriceHint'), currSel = q('#nrCurrency');
    var usageTypeSel = q('#nrUsageType'), usageHint = q('#nrUsageHint');
    var quotaLabel = q('#nrQuotaLabel'), quotaUnitSeg = q('#nrQuotaUnitSeg'), quotaMoney = q('#nrQuotaMoney'), quotaPrefix = q('#nrQuotaPrefix'), quotaSuffix = q('#nrQuotaSuffix'), quotaInput = q('#nrQuotaBalance'), quotaHint = q('#nrQuotaHint');
    var sourceGroup = q('#nrSourceGroup'), sourceHint = q('#nrSourceHint'), paramALabel = q('#nrParamALabel'), paramA = q('#nrParamA'), paramBLabel = q('#nrParamBLabel'), paramB = q('#nrParamB');
    var rechargeList = q('#nrRechargeList'), rechargeEmpty = q('#nrRechargeEmpty'), rechargeTotal = q('#nrRechargeTotal'), rechargeAdd = q('#nrRechargeAdd');
    var tagList = q('#nrTagList'), tagCount = q('#nrTagCount'), tagInput = q('#nrTagInput'), tagAddBtn = q('#nrTagAddBtn'), noteInput = q('#nrNoteInput');
    var statuses = qa('.nr-status');
    var quickTags = qa('.nr-quick-tag');

    function markDirty() {
      S.dirty = true;
      if (!hint || S.savedTimer) return;
      hint.textContent = '有未保存的修改 · 点击空白处不会关闭';
      hint.classList.add('is-dirty');
      hint.classList.remove('is-ok');
    }
    function clearDirtyHint() {
      S.dirty = false;
      if (!hint) return;
      hint.textContent = hintDefault;
      hint.classList.remove('is-dirty', 'is-ok');
    }
    function setFootButtons() {
      if (prevBtn) prevBtn.hidden = S.step === 0;
      if (nextBtn) nextBtn.hidden = S.step === 3;
      if (saveBtn) saveBtn.hidden = S.step !== 3;
    }

    /* ---------- 步骤切换（外层步骤条 + 内层标签页 + 面板） ---------- */
    function applySteps(idx, immediate) {
      S.step = Math.max(0, Math.min(stepEls.length - 1, idx));
      var ratio = stepEls.length > 1 ? S.step / (stepEls.length - 1) : 0;
      var reduce = !!(reduceQuery && reduceQuery.matches);
      var skip = immediate || reduce;
      if (fill) {
        if (skip) fill.style.transition = 'none';
        fill.style.transform = 'scaleX(' + ratio + ')';
        if (skip) {
          void fill.getBoundingClientRect();
          if (!reduce) fill.style.transition = '';
        }
      }
      stepEls.forEach(function (el, i) {
        el.classList.toggle('is-done', i < S.step);
        el.classList.toggle('is-active', i === S.step);
        var b = stepBtns[i];
        if (b) {
          if (i === S.step) b.setAttribute('aria-current', 'step');
          else b.removeAttribute('aria-current');
        }
      });
      tabs.forEach(function (t, i) {
        t.classList.toggle('is-done', i < S.step);
        t.classList.toggle('is-current', i === S.step);
        if (i === S.step) t.setAttribute('aria-current', 'step');
        else t.removeAttribute('aria-current');
      });
      texts.forEach(function (t, i) {
        var on = i === S.step;
        t.classList.toggle('is-on', on);
        if (on) t.removeAttribute('aria-hidden');
        else t.setAttribute('aria-hidden', 'true');
      });
      panels.forEach(function (p, i) {
        if (!p) return;
        var off = i !== S.step;
        p.classList.toggle('is-off', off);
        p.setAttribute('aria-hidden', off ? 'true' : 'false');
        if (off) p.scrollTop = 0;
      });
      if (countEl) countEl.textContent = '步骤 ' + pad2(S.step + 1) + ' / ' + pad2(stepEls.length);
      setFootButtons();
    }
    function go(idx) {
      var next = Math.max(0, Math.min(stepEls.length - 1, idx));
      if (next === S.step) return;
      applySteps(next, false);
    }
    stepBtns.forEach(function (btn, i) {
      btn.addEventListener('click', function () { go(i); });
      btn.addEventListener('keydown', function (ev) {
        var next = null;
        if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') next = Math.min(stepEls.length - 1, i + 1);
        else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') next = Math.max(0, i - 1);
        else if (ev.key === 'Home') next = 0;
        else if (ev.key === 'End') next = stepEls.length - 1;
        if (next === null) return;
        ev.preventDefault();
        go(next);
        if (stepBtns[next]) stepBtns[next].focus();
      });
    });
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { go(i); });
      t.addEventListener('keydown', function (ev) {
        if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
        ev.preventDefault();
        var next = ev.key === 'ArrowRight' ? Math.min(stepEls.length - 1, i + 1) : Math.max(0, i - 1);
        go(next);
        if (tabs[next]) tabs[next].focus();
      });
    });
    if (prevBtn) prevBtn.addEventListener('click', function () { go(S.step - 1); });
    if (nextBtn) nextBtn.addEventListener('click', function () { go(S.step + 1); });
    if (saveBtn) saveBtn.addEventListener('click', function () {
      if (S.savedTimer) { clearTimeout(S.savedTimer); S.savedTimer = 0; }
      S.savedTimer = setTimeout(function () {
        S.savedTimer = 0;
        if (saveBtn) { saveBtn.textContent = '保存记录'; saveBtn.disabled = false; }
        clearDirtyHint();
      }, 1900);
      if (hint) {
        hint.textContent = '演示完成：记录已记入台账（原型展示，不会真正保存）';
        hint.classList.remove('is-dirty');
        hint.classList.add('is-ok');
      }
      saveBtn.textContent = '已保存';
      saveBtn.disabled = true;
    });
    if (cancelBtn) cancelBtn.addEventListener('click', function () {
      if (!hint) return;
      hint.textContent = '原型展示：取消不会关闭窗口';
      hint.classList.remove('is-dirty', 'is-ok');
      setTimeout(function () { if (hint && !S.savedTimer) { if (S.dirty) markDirty(); else clearDirtyHint(); } }, 1600);
    });
    nr.addEventListener('input', function (e) {
      var id = e.target && e.target.id;
      if (id === 'nrFootHint' || id === 'nrModelSearch' || id === 'nrModelCustom' || id === 'nrTagInput') return;
      markDirty();
    });
    nr.addEventListener('change', function (e) {
      if (e.target && e.target.id === 'nrModelSearch') return;
      markDirty();
    });
    nr.addEventListener('keydown', function (ev) {
      if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
        ev.preventDefault();
        if (S.step < stepEls.length - 1) go(S.step + 1);
        else if (saveBtn && !saveBtn.disabled) saveBtn.click();
      }
    });

    /* ---------- 记录类型切换 ---------- */
    var catBtns = qa('.nr-cat');
    function syncCategory() {
      var isRelay = S.cat === 'relay';
      nr.classList.toggle('is-relay', isRelay);
      catBtns.forEach(function (b) {
        var on = b.getAttribute('data-cat') === S.cat;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-checked', on ? 'true' : 'false');
      });
      if (nameLabel) nameLabel.innerHTML = (isRelay ? '中转站名称' : '名称') + '<span class="nr-req">必填</span>';
      if (nameInput) nameInput.placeholder = isRelay ? '例如：松塔API 中转站' : '例如：Claude Pro / ChatGPT Plus';
      if (siteField) siteField.hidden = !isRelay;
      if (siteTile) siteTile.hidden = !isRelay;
      if (nameFetchBtn) nameFetchBtn.hidden = !isRelay;
      if (nameStatus) nameStatus.hidden = true;
      updateForm();
    }
    catBtns.forEach(function (b) {
      b.addEventListener('click', function () {
        var c = b.getAttribute('data-cat');
        if (!c || c === S.cat) return;
        S.cat = c;
        syncCategory();
        markDirty();
      });
    });

    /* ---------- 官方服务选择器（自定义列表带图标） ---------- */
    function closeSvcMenu() {
      if (svcMenu) svcMenu.hidden = true;
      if (svcBtn) svcBtn.setAttribute('aria-expanded', 'false');
    }
    function updateSvcMenuMarks() {
      qa('.nr-svc-opt').forEach(function (b) {
        var on = (b.getAttribute('data-svc') || '') === S.svcId;
        b.classList.toggle('is-sel', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
    }
    function fillPlanSelect(svc, selectedId) {
      if (!planSel) return;
      if (!svc) {
        planSel.innerHTML = '<option value="">先选择官方服务</option>';
        planSel.disabled = true;
        planSel.value = '';
        return;
      }
      var valid = getPlan(svc, selectedId);
      var pid = valid ? valid.id : '';
      var html = '';
      if (!pid) html += '<option value="">未指定（保留当前名称）</option>';
      html += svc.plans.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join('');
      planSel.innerHTML = html;
      planSel.disabled = false;
      planSel.value = pid;
    }
    function renderSvcMeta(svc, plan) {
      if (!svc) {
        if (svcRegion) { svcRegion.hidden = true; svcRegion.textContent = ''; svcRegion.className = 'nr-region'; }
        if (svcPrice) svcPrice.textContent = '未指定官方服务：图标显示为通用官方标记，可手动填写名称';
        if (svcLink) { svcLink.hidden = true; svcLink.setAttribute('href', '#'); }
        if (svcNote) { svcNote.hidden = true; svcNote.textContent = ''; }
        return;
      }
      if (svcRegion) {
        svcRegion.hidden = false;
        svcRegion.textContent = svc.region === 'overseas' ? '海外' : '国内';
        svcRegion.className = 'nr-region ' + (svc.region === 'overseas' ? 'is-overseas' : 'is-domestic');
      }
      var isBalanceSvc = svc.id === 'deepseek' || (svc.plans.length === 1 && svc.plans[0].id === 'balance');
      if (svcPrice) svcPrice.textContent = svc.vendor + ' · ' + (plan ? ((isBalanceSvc ? '计费方式 ' : '官网参考价 ') + plan.price) : '请选择套餐档位');
      if (svcLink) { svcLink.hidden = false; svcLink.setAttribute('href', svc.url || '#'); }
      if (svcNote) {
        svcNote.hidden = false;
        svcNote.textContent = ((plan && plan.note) ? plan.note + ' ' : '') + svc.note;
      }
    }
    function renderOfficialModels() {
      if (!officialModels) return;
      var svc = getSvc(S.svcId);
      var list = (svc && svc.models) ? svc.models : [];
      if (!svc) {
        officialModels.innerHTML = '<span class="nr-selected-empty">选择官方服务后自动带入该服务的官方模型；未指定时保留已有模型或留空</span>';
        if (officialModelsAside) officialModelsAside.textContent = '未指定官方服务';
      } else if (!list.length) {
        officialModels.innerHTML = '<span class="nr-selected-empty">该官方服务暂未配置官方模型，保存后保留已有模型或留空</span>';
        if (officialModelsAside) officialModelsAside.textContent = '该服务暂无官方模型';
      } else {
        officialModels.innerHTML = list.map(function (name) {
          return '<span class="nr-chip is-static">' + mIcon(name, 15) + '<span title="' + esc(name) + '">' + esc(name) + '</span></span>';
        }).join('');
        if (officialModelsAside) officialModelsAside.textContent = '自动带入 ' + list.length + ' 个官方模型';
      }
    }
    function applyService(svc) {
      var prevAuto = S.autoName;
      S.svcId = svc ? svc.id : '';
      S.planId = '';
      if (svcName) svcName.textContent = svc ? svc.name : '其他官方服务（手动填写）';
      if (svcLogo) svcLogo.innerHTML = svcLogoHtml(svc, 18);
      updateSvcMenuMarks();
      if (svc) {
        var plan = getPlan(svc, svc.defaultPlan) || svc.plans[0];
        S.planId = plan ? plan.id : '';
        fillPlanSelect(svc, S.planId);
        renderSvcMeta(svc, plan);
        if (!nameInput.value.trim() || nameInput.value.trim() === prevAuto) {
          var an = autoName(svc, plan);
          nameInput.value = an;
          S.autoName = an;
        } else {
          S.autoName = '';
        }
        var ep = endpointInput.value.trim();
        if (!ep || ep === S.lastAutoEndpoint) {
          endpointInput.value = svc.url || '';
          S.lastAutoEndpoint = svc.url || '';
        }
        S.usageType = (typeof defaultOfficialUsageType === 'function') ? defaultOfficialUsageType(svc.id) : (WINDOW_SVCS.indexOf(svc.id) !== -1 ? 'window' : 'quota');
        if (usageTypeSel) usageTypeSel.value = S.usageType;
      } else {
        fillPlanSelect(null, '');
        renderSvcMeta(null, null);
        if (!nameInput.value.trim() || nameInput.value.trim() === prevAuto) {
          nameInput.value = '';
          S.autoName = '';
        }
      }
      closeSvcMenu();
      updateForm();
    }
    if (svcBtn) {
      svcBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (!svcMenu) return;
        var willOpen = svcMenu.hidden;
        svcMenu.hidden = !willOpen;
        svcBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        if (willOpen) {
          var cur = svcMenu.querySelector('.nr-svc-opt.is-sel') || svcMenu.querySelector('.nr-svc-opt');
          if (cur) { try { cur.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
        }
      });
      svcBtn.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape') closeSvcMenu();
      });
    }
    if (svcMenu) {
      svcMenu.addEventListener('click', function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest('.nr-svc-opt') : null;
        if (!btn) return;
        applyService(getSvc(btn.getAttribute('data-svc') || ''));
        markDirty();
      });
    }
    document.addEventListener('click', function (ev) {
      if (!svcMenu || svcMenu.hidden) return;
      if (svcMenu.contains(ev.target) || (svcBtn && svcBtn.contains(ev.target))) return;
      closeSvcMenu();
    });
    if (planSel) {
      planSel.addEventListener('change', function () {
        var svc = getSvc(S.svcId);
        if (!svc) return;
        S.planId = planSel.value || '';
        var plan = getPlan(svc, S.planId);
        renderSvcMeta(svc, plan);
        if (!nameInput.value.trim() || nameInput.value.trim() === S.autoName) {
          var an = autoName(svc, plan);
          nameInput.value = an;
          S.autoName = an;
        }
      });
    }
    if (usageTypeSel) {
      usageTypeSel.addEventListener('change', function () {
        S.usageType = usageTypeSel.value || '';
        updateForm();
      });
    }

    /* ---------- 中转站官网：填写后自动获取名称与图标（演示） ---------- */
    function deriveSiteName(url) {
      try {
        var u = new URL(url);
        var host = u.hostname.replace(/^www\./, '');
        var first = host.split('.')[0] || host;
        return first.charAt(0).toUpperCase() + first.slice(1) + ' 中转站';
      } catch (e) { return ''; }
    }
    if (siteInput) {
      siteInput.addEventListener('change', function () {
        if (S.cat !== 'relay') return;
        var raw = siteInput.value.trim();
        if (!/^https?:\/\/[^\s/]+/i.test(raw)) {
          if (nameStatus) nameStatus.hidden = true;
          return;
        }
        var derived = deriveSiteName(raw);
        if (derived && (!nameInput.value.trim() || nameInput.value.trim() === S.autoName)) {
          nameInput.value = derived;
          S.autoName = derived;
        }
        if (siteTile) siteTile.classList.add('is-fetched');
        if (nameStatus && derived) {
          nameStatus.textContent = '已自动获取图标与名称（演示）';
          nameStatus.hidden = false;
        }
      });
      siteInput.addEventListener('input', function () {
        if (nameStatus && !siteInput.value.trim()) nameStatus.hidden = true;
      });
    }
    /* 一键获取（演示）：本地派生站点名称并显式覆盖名称输入框，可继续手改；不发起真实请求 */
    if (nameFetchBtn) {
      nameFetchBtn.addEventListener('click', function () {
        if (S.cat !== 'relay') return;
        var raw = siteInput ? siteInput.value.trim() : '';
        if (!raw) {
          if (nameStatus) {
            nameStatus.hidden = false;
            nameStatus.textContent = '请先填写中转站官网，再一键获取（演示）';
          }
          if (siteInput) siteInput.focus({ preventScroll: true });
          return;
        }
        if (!/^https?:\/\/[^\s/]+/i.test(raw)) {
          if (nameStatus) {
            nameStatus.hidden = false;
            nameStatus.textContent = '请输入有效的 http(s) 官网地址（演示）';
          }
          return;
        }
        var derived = deriveSiteName(raw);
        if (!derived) {
          if (nameStatus) {
            nameStatus.hidden = false;
            nameStatus.textContent = '请输入有效的 http(s) 官网地址（演示）';
          }
          return;
        }
        if (nameInput) nameInput.value = derived;
        S.autoName = derived;
        if (siteTile) siteTile.classList.add('is-fetched');
        if (nameStatus) {
          nameStatus.hidden = false;
          nameStatus.textContent = '已获取图标与名称（演示）';
        }
        markDirty();
      });
    }
    if (eyeBtn) {
      eyeBtn.addEventListener('click', function () {
        var show = apiKeyInput.type === 'password';
        apiKeyInput.type = show ? 'text' : 'password';
        eyeBtn.setAttribute('aria-label', show ? '隐藏 API 密钥' : '显示 API 密钥');
        var es = eyeBtn.querySelector('.nr-eye-show'), eh = eyeBtn.querySelector('.nr-eye-hide');
        if (es) es.hidden = show;
        if (eh) eh.hidden = !show;
      });
    }

    /* ---------- 模型选择器（中转站） ---------- */
    function isSelectedModel(name) {
      var key = String(name || '').toLowerCase();
      return S.models.some(function (n) { return n.toLowerCase() === key; });
    }
    function renderModelOptions(filter) {
      if (!modelOptions) return;
      var tokens = String(filter || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
      var list = MODEL_OPTS.filter(function (opt) {
        return tokens.every(function (t) { return opt.hay.indexOf(t) !== -1 || opt.name.toLowerCase().indexOf(t) !== -1; });
      });
      if (!list.length) {
        modelOptions.innerHTML = '<p class="nr-model-empty">没有匹配的预设模型，可在下方手动输入</p>';
        return;
      }
      modelOptions.innerHTML = list.map(function (opt) {
        var meta = PROVIDERS_[opt.provider] || { label: opt.provider };
        var checked = isSelectedModel(opt.name);
        return '<label class="nr-mopt" title="' + esc(meta.label + ' · ' + opt.name) + '">' +
          '<input type="checkbox" data-model="' + esc(opt.name) + '" value="' + esc(opt.name) + '"' + (checked ? ' checked' : '') + '>' +
          '<span class="nr-mopt-body">' + mIcon(opt.name, 16) +
            '<span class="nr-mopt-name">' + esc(opt.name) + '</span>' +
            '<span class="nr-mopt-check">' + ico('check', 10) + '</span>' +
          '</span></label>';
      }).join('');
    }
    function renderSelectedModels() {
      if (modelSelected) {
        if (!S.models.length) {
          modelSelected.innerHTML = '<span class="nr-selected-empty">尚未选择模型，可从下方预设中多选，或手动输入</span>';
        } else {
          modelSelected.innerHTML = S.models.map(function (name) {
            return '<span class="nr-chip"><span class="nr-chip-ico">' + mIcon(name, 15) + '</span>' +
              '<span title="' + esc(name) + '">' + esc(name) + '</span>' +
              '<button type="button" class="nr-chip-x" data-remove-model="' + esc(name) + '" aria-label="移除模型 ' + esc(name) + '">' + ico('x', 11) + '</button></span>';
          }).join('');
        }
      }
      if (modelCount) modelCount.textContent = String(S.models.length);
      if (modelOptions) {
        qa('#nrModelOptions input[data-model]').forEach(function (cb) {
          cb.checked = isSelectedModel(cb.value);
        });
      }
    }
    function addModel(raw) {
      var name = String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 60);
      if (!name) return false;
      if (isSelectedModel(name) || S.models.length >= LP_MAX_MODELS) return false;
      S.models.push(name);
      renderSelectedModels();
      return true;
    }
    function removeModel(name) {
      var key = String(name || '').toLowerCase();
      S.models = S.models.filter(function (n) { return n.toLowerCase() !== key; });
      renderSelectedModels();
    }
    if (modelOptions) {
      renderModelOptions('');
      modelOptions.addEventListener('change', function (ev) {
        var cb = ev.target;
        if (!cb || cb.type !== 'checkbox' || !cb.getAttribute('data-model')) return;
        if (cb.checked) { if (!addModel(cb.value)) cb.checked = false; }
        else removeModel(cb.value);
        renderSelectedModels();
        markDirty();
      });
    }
    if (modelSelected) {
      modelSelected.addEventListener('click', function (ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest('[data-remove-model]') : null;
        if (!b) return;
        removeModel(b.getAttribute('data-remove-model'));
        markDirty();
      });
    }
    if (modelSearch) {
      modelSearch.addEventListener('input', function () { renderModelOptions(modelSearch.value); });
    }
    function addCustomModel() {
      if (!modelCustom) return;
      if (addModel(modelCustom.value)) {
        modelCustom.value = '';
        markDirty();
      }
    }
    if (modelAddBtn) modelAddBtn.addEventListener('click', addCustomModel);
    if (modelCustom) modelCustom.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); addCustomModel(); }
    });
    if (fetchBtn) {
      fetchBtn.addEventListener('click', function () {
        var got = 0;
        ['Claude Sonnet 5.5', 'GPT-6.2 Sol', 'Gemini 4 Neon', 'DeepSeek V4.1 Flash (1214)'].forEach(function (n) {
          if (addModel(n)) got++;
        });
        if (S.fetchTimer) clearTimeout(S.fetchTimer);
        fetchBtn.classList.add('is-ok');
        fetchBtn.innerHTML = got ? ico('check', 14) + '已获取 ' + got + ' 个模型' : ico('check', 14) + '已是最新模型列表';
        fetchBtn.disabled = true;
        S.fetchTimer = setTimeout(function () {
          S.fetchTimer = 0;
          fetchBtn.disabled = false;
          fetchBtn.classList.remove('is-ok');
          fetchBtn.innerHTML = ico('sync', 14) + '从站方获取模型';
        }, 1800);
        renderModelOptions(modelSearch ? modelSearch.value : '');
        markDirty();
      });
    }

    /* ---------- 费用与周期联动 ---------- */
    function quotaUnit() { return S.quotaUnit === 'credits' ? 'credits' : 'CNY'; }
    function setQuotaUI(label, prefix, suffix, ph, h, showUnitSeg) {
      if (quotaLabel) quotaLabel.textContent = label;
      if (quotaUnitSeg) quotaUnitSeg.hidden = !showUnitSeg;
      if (quotaPrefix) { quotaPrefix.hidden = !prefix; quotaPrefix.textContent = prefix || ''; }
      if (quotaSuffix) { quotaSuffix.hidden = !suffix; quotaSuffix.textContent = suffix || ''; }
      if (quotaMoney) {
        quotaMoney.classList.toggle('no-prefix', !prefix);
        quotaMoney.classList.toggle('has-suffix', !!suffix);
      }
      if (quotaInput) quotaInput.placeholder = ph;
      if (quotaHint) quotaHint.textContent = h;
    }
    function updateQuotaField() {
      var mode = S.relayMode;
      if (mode === 'free') {
        var fm = FREE_UNITS[S.freeUnit] || FREE_UNITS.CNY || { key: 'CNY', trackPrefix: '¥', trackSuffix: '' };
        if (fm.key === 'token') setQuotaUI('剩余 Token', '', 'Token', '例如 130000000 或 1.3亿', '当前剩余 Token（可写 130000000 或 1.3亿）；首次保存自动记为基准，之后可在详情或卡片「更新额度」手动刷新', false);
        else if (fm.key === 'credits') setQuotaUI('积分余额', '', '积分', '例如 12800', '当前积分余额；首次保存自动记为基准，之后可在详情或卡片「更新额度」手动刷新', false);
        else setQuotaUI('站内余额（¥）', '¥', '', '0.00', '当前站内余额（¥）；首次保存自动把当前额度记为基准，之后可在详情或卡片「更新额度」手动刷新', false);
        return;
      }
      var shape = S.relayShape;
      var credits = shape === 'balance' && quotaUnit() === 'credits';
      if (shape === 'balance') {
        if (credits) setQuotaUI('积分余额', '', '积分', '例如 12800', '积分余额：卡片显示为「12,800 积分」；单位开关仅在余额型出现', true);
        else setQuotaUI('账户余额（¥）', '¥', '', '0.00', '账户余额（¥）：卡片显示为「¥326.40」；首次保存自动记为基准', true);
      } else if (shape === 'token') {
        setQuotaUI('剩余 Token', '', 'Token', '例如 130000000 或 1.3亿', '剩余 Token 数量（可写 130000000 或 1.3亿）；卡片显示「1.3亿 Token」+ 已用比例进度条', false);
      } else if (shape === 'percall') {
        setQuotaUI('剩余次数', '', '次', '例如 1240', '剩余可用次数；卡片右格显示「剩余次数」', false);
      } else {
        setQuotaUI('周期剩余额度（¥）', '¥', '', '0.00', '周期内剩余额度（¥）；卡片右格显示「周期剩余额度」', false);
      }
    }
    function updateParams() {
      if (S.cat !== 'relay') return;
      if (S.relayMode === 'free') {
        var fm = FREE_UNITS[S.freeUnit] || FREE_UNITS.CNY || { paramLabel: '每日免费额度', ph: '例如 $2 / 天' };
        if (paramALabel) paramALabel.textContent = fm.paramLabel + '（选填）';
        if (paramA) paramA.placeholder = fm.ph || '';
        if (paramBLabel) paramBLabel.textContent = '有效期至（选填）';
        if (paramB) paramB.placeholder = '';
      } else {
        var ut = SHAPES[S.relayShape] || null;
        if (paramALabel) paramALabel.textContent = ut ? ut.a.label : '参数一';
        if (paramBLabel) paramBLabel.textContent = ut ? ut.b.label : '参数二';
        if (paramA) paramA.placeholder = ut ? ut.a.ph : '选择额度形态后可填';
        if (paramB) paramB.placeholder = ut ? ut.b.ph : '选择额度形态后可填';
      }
      var sg = SOURCES[sourceGroup ? sourceGroup.value : ''] || null;
      if (sourceHint) sourceHint.textContent = sg ? sg.hint : '选填，决定价格与稳定性';
    }
    function renderModes() {
      if (!modeBox) return;
      modeBox.innerHTML = ['payg', 'sub', 'free'].map(function (key) {
        var m = PAY_MODES[key];
        if (!m) return '';
        var on = key === S.relayMode;
        return '<button type="button" class="nr-mode tb-' + esc(m.tone) + (on ? ' is-on' : '') + '" data-mode="' + esc(key) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
          '<span class="nr-mode-ico">' + ico(m.icon, 15) + '</span>' +
          '<span class="nr-mode-txt"><strong>' + esc(m.label) + '</strong><small>' + esc(m.desc) + '</small></span>' +
          '<span class="nr-mode-dot" aria-hidden="true"></span></button>';
      }).join('');
    }
    function renderShapes() {
      if (!shapeBox) return;
      var allowed = MODE_SHAPES[S.relayMode] || [];
      if (!allowed.length) {
        shapeBox.innerHTML = '';
        if (shapeHint) shapeHint.textContent = '';
        return;
      }
      if (allowed.indexOf(S.relayShape) === -1) S.relayShape = allowed[0];
      shapeBox.innerHTML = allowed.map(function (key) {
        var s = SHAPES[key];
        if (!s) return '';
        var on = key === S.relayShape;
        return '<button type="button" class="nr-shape tb-' + esc(s.tone) + (on ? ' is-on' : '') + '" data-shape="' + esc(key) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
          '<span class="nr-shape-ico">' + ico(s.icon, 15) + '</span>' +
          '<span class="nr-shape-txt"><strong>' + esc(s.label) + '</strong><small>' + esc(s.hint) + '</small></span>' +
          '<span class="nr-shape-dot" aria-hidden="true"></span></button>';
      }).join('');
      if (shapeHint) shapeHint.textContent = SHAPES[S.relayShape] ? SHAPES[S.relayShape].hint : '';
    }
    function renderFreeUnits() {
      if (!freeUnitBox) return;
      freeUnitBox.innerHTML = FREE_UNIT_ORDER.map(function (key) {
        var u = FREE_UNITS[key];
        if (!u) return '';
        var on = key === S.freeUnit;
        return '<button type="button" class="nr-shape tb-' + esc(u.tone || 'teal') + (on ? ' is-on' : '') + '" data-freeunit="' + esc(key) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
          '<span class="nr-shape-ico">' + ico(u.icon || 'wallet', 15) + '</span>' +
          '<span class="nr-shape-txt"><strong>' + esc(u.modeLabel || u.label || key) + '</strong><small>' + esc(u.hint || '') + '</small></span>' +
          '<span class="nr-shape-dot" aria-hidden="true"></span></button>';
      }).join('');
      var cur = FREE_UNITS[S.freeUnit] || FREE_UNITS.CNY;
      if (freeUnitHint) freeUnitHint.textContent = cur ? (cur.hint || '') : '';
    }
    function updatePriceHint() {
      if (!priceHint || !priceLabel) return;
      var cur = CURRS[S.currency] || CURRS.CNY;
      var raw = priceInput ? String(priceInput.value || '').replace(/[^0-9.]/g, '') : '';
      var val = parseFloat(raw);
      var isRelay = S.cat === 'relay';
      if (isRelay) {
        if (S.relayMode === 'free') {
          priceLabel.textContent = '参考充值金额（' + cur.symbol + '）';
          priceHint.textContent = '';
          return;
        }
        if (S.relayMode === 'payg') {
          priceLabel.textContent = '参考充值金额（' + cur.symbol + '）';
          var hint = '选填，仅作最近充值参考，不计入月均支出';
          if (cur.code !== 'CNY') {
            if (isFinite(val)) hint += ' · 约 ¥' + fmt2(val * cur.rate) + '（1 ' + cur.code + ' ≈ ¥' + cur.rate + '）';
            else hint += ' · 参考汇率 1 ' + cur.code + ' ≈ ¥' + cur.rate;
          }
          priceHint.textContent = hint;
          return;
        }
        var cyc = CYCLES[S.relayCycle] || { label: '月卡' };
        priceLabel.textContent = cyc.label + '费用（' + cur.symbol + '）';
        var h = cyc.label;
        if (isFinite(val)) {
          var cny = val * cur.rate;
          var monthly = S.relayCycle === 'weekly' ? cny * 52 / 12 : (S.relayCycle === 'yearly' ? cny / 12 : cny);
          h += ' · 折合 ¥' + fmt2(monthly) + ' / 月';
        } else {
          h += S.relayCycle === 'weekly' ? ' · 按 52 周折算月均' : (S.relayCycle === 'yearly' ? ' · 按 12 个月折算月均' : ' · 原价直计月均');
        }
        if (cur.code !== 'CNY') h += '（1 ' + cur.code + ' ≈ ¥' + cur.rate + '）';
        priceHint.textContent = h;
        return;
      }
      if (S.billing === 'free') {
        priceLabel.textContent = '订阅金额（' + cur.symbol + '）';
        priceHint.textContent = '免费记录无需填写金额';
        return;
      }
      var yearly = S.billing === 'yearly';
      priceLabel.textContent = '订阅金额（' + cur.symbol + '）';
      var ph = yearly ? '选填，年付金额按 12 个月折算月均' : '选填，用于统计月均支出';
      if (cur.code !== 'CNY') {
        if (isFinite(val)) ph += ' · 约 ¥' + fmt2((val * cur.rate) / (yearly ? 12 : 1)) + ' / 月（1 ' + cur.code + ' ≈ ¥' + cur.rate + '）';
        else ph += ' · 参考汇率 1 ' + cur.code + ' ≈ ¥' + cur.rate + '；可直接输入 $、€ 等符号自动识别';
      }
      priceHint.textContent = ph;
    }
    function updateForm() {
      var isRelay = S.cat === 'relay';
      if (cycleField) cycleField.hidden = !(isRelay && S.relayMode === 'sub');
      if (modeRow) modeRow.classList.toggle('is-single', !(isRelay && S.relayMode === 'sub'));
      if (shapeField) shapeField.hidden = !(isRelay && S.relayMode !== 'free');
      if (freeUnitField) freeUnitField.hidden = !(isRelay && S.relayMode === 'free');
      var free = isRelay ? S.relayMode === 'free' : S.billing === 'free';
      var officialBalance = !isRelay && S.usageType === 'balance';
      if (billingField) billingField.hidden = officialBalance;
      if (priceField) priceField.hidden = officialBalance || free;
      if (priceRow) {
        priceRow.hidden = officialBalance;
        priceRow.classList.toggle('is-single', free);
      }
      if (isRelay) {
        renderModes();
        renderShapes();
        renderFreeUnits();
        updateQuotaField();
        updateParams();
      } else {
        var ut = SUB_TYPES[S.usageType] || null;
        if (usageHint) usageHint.textContent = ut ? ut.hint : '官方订阅按计费形态分为窗口型、订阅额度型与余额制（DeepSeek）';
        renderOfficialModels();
      }
      if (quotaUnitSeg) {
        qa('#nrQuotaUnitSeg .nr-unit').forEach(function (b) {
          var on = b.getAttribute('data-unit') === quotaUnit();
          b.classList.toggle('is-on', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      }
      updatePriceHint();
    }
    if (billingSeg) {
      billingSeg.addEventListener('click', function (ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest('[data-billing]') : null;
        if (!b) return;
        S.billing = b.getAttribute('data-billing') || 'monthly';
        qa('#nrBillingSeg [data-billing]').forEach(function (x) {
          var on = x === b; x.classList.toggle('is-on', on); x.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        updateForm(); markDirty();
      });
    }
    if (modeBox) {
      modeBox.addEventListener('click', function (ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest('[data-mode]') : null;
        if (!b) return;
        S.relayMode = b.getAttribute('data-mode') || 'sub';
        updateForm(); markDirty();
      });
    }
    if (cycleSeg) {
      cycleSeg.addEventListener('click', function (ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest('[data-cycle]') : null;
        if (!b) return;
        S.relayCycle = b.getAttribute('data-cycle') || 'monthly';
        qa('#nrCycleSeg [data-cycle]').forEach(function (x) {
          var on = x === b; x.classList.toggle('is-on', on); x.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        updateForm(); markDirty();
      });
    }
    if (shapeBox) {
      shapeBox.addEventListener('click', function (ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest('[data-shape]') : null;
        if (!b) return;
        S.relayShape = b.getAttribute('data-shape') || '';
        updateForm(); markDirty();
      });
    }
    if (freeUnitBox) {
      freeUnitBox.addEventListener('click', function (ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest('[data-freeunit]') : null;
        if (!b) return;
        S.freeUnit = b.getAttribute('data-freeunit') || 'CNY';
        updateForm(); markDirty();
      });
    }
    if (quotaUnitSeg) {
      quotaUnitSeg.addEventListener('click', function (ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest('[data-unit]') : null;
        if (!b) return;
        S.quotaUnit = b.getAttribute('data-unit') || 'CNY';
        updateForm(); markDirty();
      });
    }
    if (currSel) currSel.addEventListener('change', function () {
      S.currency = currSel.value || 'CNY'; updatePriceHint(); markDirty();
    });
    if (priceInput) priceInput.addEventListener('input', updatePriceHint);
    if (sourceGroup) sourceGroup.addEventListener('change', function () { updateParams(); markDirty(); });
    if (paramA) paramA.addEventListener('input', markDirty);
    if (paramB) paramB.addEventListener('input', markDirty);

    /* ---------- 历史充值记录（演示可增删） ---------- */
    function calcRechargeTotal() {
      return S.recharges.reduce(function (sum, r) { var v = parseFloat(String(r.amount || '').replace(/[^0-9.]/g, '')); return sum + (isFinite(v) ? v : 0); }, 0);
    }
    function renderRecharges() {
      if (!rechargeList) return;
      var total = calcRechargeTotal();
      if (rechargeTotal) rechargeTotal.textContent = '¥' + (total ? fmt2(total).replace(/\.00$/, '') : '0');
      if (rechargeEmpty) rechargeEmpty.hidden = S.recharges.length > 0;
      rechargeList.hidden = S.recharges.length === 0;
      rechargeList.innerHTML = S.recharges.map(function (r, i) {
        return '<div class="nr-recharge-item" data-ri="' + i + '">' +
          '<input class="nr-input nr-r-date" type="date" value="' + esc(r.date) + '" aria-label="充值日期">' +
          '<span class="nr-money nr-r-money"><span class="nr-qprefix">¥</span><input class="nr-input nr-r-amount" type="text" inputmode="decimal" value="' + esc(r.amount) + '" placeholder="0.00" aria-label="充值金额"></span>' +
          '<input class="nr-input nr-r-note" type="text" maxlength="60" value="' + esc(r.note) + '" placeholder="备注（选填）" aria-label="充值备注">' +
          '<button type="button" class="nr-r-del" data-del-recharge="' + i + '" aria-label="删除这条充值">' + ico('trash', 14) + '</button>' +
          '</div>';
      }).join('');
    }
    if (rechargeAdd) {
      rechargeAdd.addEventListener('click', function () {
        if (S.recharges.length >= 60) return;
        S.recharges.push({ date: todayISO(), amount: '50.00', note: '示例充值' });
        renderRecharges(); markDirty();
      });
    }
    if (rechargeList) {
      rechargeList.addEventListener('click', function (ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest('[data-del-recharge]') : null;
        if (!b) return;
        S.recharges.splice(Number(b.getAttribute('data-del-recharge')), 1);
        renderRecharges(); markDirty();
      });
      rechargeList.addEventListener('input', function (ev) {
        var row = ev.target && ev.target.closest ? ev.target.closest('.nr-recharge-item') : null;
        if (!row) return;
        var i = Number(row.getAttribute('data-ri'));
        if (!S.recharges[i]) return;
        if (ev.target.classList.contains('nr-r-date')) S.recharges[i].date = ev.target.value;
        else if (ev.target.classList.contains('nr-r-amount')) {
          S.recharges[i].amount = ev.target.value;
          var total = calcRechargeTotal();
          if (rechargeTotal) rechargeTotal.textContent = '¥' + (total ? fmt2(total).replace(/\.00$/, '') : '0');
        } else if (ev.target.classList.contains('nr-r-note')) S.recharges[i].note = ev.target.value;
      });
    }

    /* ---------- 状态 / 标签 ---------- */
    statuses.forEach(function (b) {
      b.addEventListener('click', function () {
        S.status = b.getAttribute('data-status') || 'testing';
        statuses.forEach(function (x) {
          var on = x === b; x.classList.toggle('is-on', on); x.setAttribute('aria-checked', on ? 'true' : 'false');
        });
        markDirty();
      });
    });
    function renderTags() {
      if (tagList) {
        tagList.innerHTML = S.tags.length
          ? S.tags.map(function (t, i) {
              return '<span class="nr-tag-chip tg-' + ((i + 1) % 5) + '"><span>' + esc(t) + '</span><button type="button" class="nr-tag-x" data-del-tag="' + esc(t) + '" aria-label="移除标签 ' + esc(t) + '">' + ico('x', 10) + '</button></span>';
            }).join('')
          : '<span class="nr-selected-empty">还没有标签，点下方默认标签或输入后回车添加</span>';
      }
      if (tagCount) tagCount.textContent = String(S.tags.length);
      quickTags.forEach(function (b) {
        var on = S.tags.indexOf(b.getAttribute('data-tag')) !== -1;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      if (tagInput) tagInput.disabled = S.tags.length >= LP_MAX_TAGS;
      if (tagAddBtn) tagAddBtn.disabled = S.tags.length >= LP_MAX_TAGS;
    }
    function addTag(raw) {
      var t = String(raw || '').trim().slice(0, LP_MAX_TAG_LEN);
      if (!t || S.tags.length >= LP_MAX_TAGS) return false;
      if (S.tags.indexOf(t) !== -1) return false;
      S.tags.push(t);
      renderTags();
      return true;
    }
    function removeTag(t) {
      S.tags = S.tags.filter(function (x) { return x !== t; });
      renderTags();
    }
    if (tagList) tagList.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('[data-del-tag]') : null;
      if (!b) return;
      removeTag(b.getAttribute('data-del-tag')); markDirty();
    });
    quickTags.forEach(function (b) {
      b.addEventListener('click', function () {
        var t = b.getAttribute('data-tag');
        if (S.tags.indexOf(t) !== -1) removeTag(t); else addTag(t);
        markDirty();
      });
    });
    function addTagFromInput() {
      if (!tagInput) return;
      if (addTag(tagInput.value)) { tagInput.value = ''; markDirty(); }
    }
    if (tagAddBtn) tagAddBtn.addEventListener('click', addTagFromInput);
    if (tagInput) {
      tagInput.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); addTagFromInput(); }
      });
    }
    if (noteInput) noteInput.addEventListener('input', markDirty);

    /* ---------- 初始化状态 ---------- */
    renderModes();
    renderShapes();
    renderOfficialModels();
    renderModelOptions('');
    renderSelectedModels();
    renderTags();
    renderRecharges();
    if (currSel) S.currency = currSel.value || 'CNY';
    syncCategory();
    updateForm();
    applySteps(0, true);
  }

  /* ---------- 与 landing.js 一致的滚动淡入上移（仅作用于本屏三个子块） ---------- */
  function initFlowReveal(gate, shell) {
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || typeof IntersectionObserver !== 'function') return;
    var els = Array.prototype.slice.call(shell.querySelectorAll('#lpFlow .flow-head, #lpFlow .flow-nav, #lpFlow .flow-stage'));
    if (!els.length) return;
    function keyframes(el) {
      var base = getComputedStyle(el).translate;
      var parts = [], depth = 0, str = base === 'none' ? '' : base;
      for (var i = 0; i < str.length; i++) {
        var ch = str.charAt(i);
        if (ch === ' ' && depth === 0) { parts.push(''); continue; }
        if (ch === '(') depth += 1;
        if (ch === ')') depth -= 1;
        if (!parts.length) parts.push('');
        parts[parts.length - 1] += ch;
      }
      var x = parts[0] || '0px', y = parts[1] || '0px', z = parts[2] || '';
      return [
        { opacity: 0, translate: (x + ' calc(' + y + ' + 30px) ' + z).trim() },
        { opacity: 1, translate: (x + ' ' + y + ' ' + z).trim() }
      ];
    }
    var opts = { duration: 800, easing: 'cubic-bezier(0.33, 1, 0.68, 1)', fill: 'both' };
    function play(el) { if (typeof el.animate !== 'function') return; try { el.animate(keyframes(el), opts); } catch (e) {} }
    var armed = new Map();
    function arm(el) { try { var a = el.animate(keyframes(el), opts); a.pause(); armed.set(el, a); } catch (e) {} }
    function release(el, doPlay) {
      var a = armed.get(el);
      if (!a) { if (doPlay) play(el); return; }
      armed.delete(el);
      try { if (doPlay) a.play(); else a.cancel(); } catch (e) {}
    }
    var io;
    try {
      io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          var el = entry.target, rootTop = entry.rootBounds ? entry.rootBounds.top : 0;
          if (entry.isIntersecting) { io.unobserve(el); release(el, true); return; }
          if (entry.boundingClientRect.bottom <= rootTop) { io.unobserve(el); release(el, false); }
        });
      }, { root: gate, threshold: 0, rootMargin: '0px 0px 40px 0px' });
    } catch (e) {
      armed.forEach(function (a) { try { a.cancel(); } catch (err) {} });
      return;
    }
    var view = gate.getBoundingClientRect();
    els.forEach(function (el) {
      var r = el.getBoundingClientRect();
      if (r.bottom <= view.top) return;
      if (r.top < view.bottom) { play(el); return; }
      arm(el); io.observe(el);
    });
  }

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function () {
    try {
      var gate = document.getElementById('loginGate');
      if (!gate) return;
      var shell = gate.querySelector('.landing-shell');
      if (!shell || shell.querySelector('#lpFlow')) return;
      var anchor = shell.querySelector('#lpRecon');
      if (!anchor) return;
      anchor.insertAdjacentHTML('beforebegin', buildFlowHtml());
      initFlow(gate, shell);
      initFlowReveal(gate, shell);
    } catch (err) {
      if (window.console && console.warn) console.warn('landing-flow init failed', err);
    }
  });
})();
