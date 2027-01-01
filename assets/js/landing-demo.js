/* =========================================================
   Nest-API · landing-demo.js
   官网第四屏：官方订阅 V2 可交互卡片原型（Claude 窗口型 / Cursor 订阅额度型 / DeepSeek 余额制）
   移植自官方订阅 V2 预览页 preview-official.html：
   - 三张 .record-card 卡片（复用应用卡片 / 用量块样式）
   - 点卡片打开详情弹窗（只能点「关闭」退出，Esc / 空白不关闭）
   - 「更新用量 / 更新额度 / 更新余额」弹窗，保存后卡片与已开详情即时刷新
   - 详情内「记一笔充值」，余额制可同步把当前余额加上充值金额，累计已用比例重算
   纯前端演示：示例数据均为虚构，不调用接口、不写 localStorage。
   模块注入位置：在 #lpRecon（第五屏滚动文字高亮）之前插入第四屏 #lpDemo。
   ========================================================= */
(function () {
  'use strict';

  var SECTION_HTML =
    '<section class="section lp-demo" id="lpDemo" aria-labelledby="lpDemoTitle">' +
    '  <div class="wrap">' +
    '    <header class="lp-demo-head">' +
    '      <h2 id="lpDemoTitle">官方订阅，按真实计费形态分开记</h2>' +
    '      <p class="lp-demo-lead">窗口型只记两个百分比，订阅额度型记单位、已用、总量与重置周期，余额制只记余额、按累计入账算已用。点卡片看详情，「更新用量 / 额度 / 余额」可现场改数。</p>' +
    '      <div class="lp-view-switch" role="group" aria-label="切换展示方式">' +
    '        <button type="button" class="lp-vbtn is-on" data-lp-view="card" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/></svg><span>卡片</span></button>' +
    '        <button type="button" class="lp-vbtn" data-lp-view="table" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M3.5 9.5h17M3.5 15h17M9.5 4v16"/></svg><span>表格</span></button>' +
    '      </div>' +
    '    </header>' +
    '    <div class="lp-demo-grid" id="lpDemoGrid"></div>' +
    '    <div class="lp-table-wrap" id="lpDemoTableWrap" hidden>' +
    '      <p class="lp-table-hint">左右滑动表格可查看全部列</p>' +
    '      <div class="lp-table-scroll">' +
    '        <table class="lp-table" aria-label="官方订阅表格">' +
    '          <colgroup><col style="width:18%"><col style="width:17%"><col style="width:12%"><col style="width:21%"><col style="width:16%"><col style="width:8%"><col style="width:8%"></colgroup>' +
    '          <thead><tr><th scope="col">名称</th><th scope="col">模型</th><th scope="col">计费方式</th><th scope="col">额度与形态</th><th scope="col">接入信息</th><th scope="col">状态</th><th scope="col">续费日</th></tr></thead>' +
    '          <tbody id="lpDemoTableBody"></tbody>' +
    '        </table>' +
    '      </div>' +
    '    </div>' +
    '    <p class="lp-demo-note"><span>演示数据均为虚构，更新仅保存在当前页面</span><button type="button" class="lp-demo-reset" id="lpDemoReset">重置示例数据</button></p>' +
    '  </div>' +
    '</section>';

  var DIALOGS_HTML =
    '<dialog class="modal modal-quota modal-official-usage" id="lpUsageDialog" aria-labelledby="lpUsageTitle">' +
    '  <div class="qd-shell">' +
    '    <div class="qd-head">' +
    '      <div>' +
    '        <p class="modal-eyebrow" id="lpUsageEyebrow">手动记录</p>' +
    '        <h2 id="lpUsageTitle">更新用量</h2>' +
    '        <p class="qd-sub" id="lpUsageSub"></p>' +
    '      </div>' +
    '      <button type="button" class="modal-close" data-close-dialog aria-label="关闭"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>' +
    '    </div>' +
    '    <div class="qd-body">' +
    '      <div class="of-form-grid" id="lpFldWindow">' +
    '        <label class="field"><span class="field-label">5 小时窗已用（%）</span><input class="input" id="lpWin5" type="number" inputmode="decimal" min="0" max="100" step="any" placeholder="留空表示暂不记录"></label>' +
    '        <label class="field"><span class="field-label">每周窗已用（%）</span><input class="input" id="lpWeek" type="number" inputmode="decimal" min="0" max="100" step="any" placeholder="留空表示暂不记录"></label>' +
    '      </div>' +
    '      <div class="of-form-grid" id="lpFldQuota" hidden>' +
    '        <label class="field"><span class="field-label">计量单位</span><select class="input" id="lpUnit"><option value="requests">按次（次数）</option><option value="points">积分</option><option value="credits">Credits</option><option value="tokens">Token</option><option value="money">金额（¥）</option><option value="custom">自定义单位</option></select></label>' +
    '        <label class="field"><span class="field-label">重置周期</span><select class="input" id="lpReset"><option value="daily">每日重置</option><option value="weekly">每周重置</option><option value="monthly">每月重置</option><option value="billing_cycle">随订阅周期重置</option></select></label>' +
    '        <label class="field" id="lpCustomField" hidden><span class="field-label">自定义单位名</span><input class="input" id="lpCustomLabel" type="text" maxlength="12" placeholder="例如 AFP" autocomplete="off"></label>' +
    '        <label class="field"><span class="field-label">已用</span><input class="input" id="lpUsed" type="number" inputmode="decimal" min="0" step="any" placeholder="0"></label>' +
    '        <label class="field"><span class="field-label">总量</span><input class="input" id="lpTotal" type="number" inputmode="decimal" min="0" step="any" placeholder="0"></label>' +
    '        <label class="field"><span class="field-label">加油包余额（选填，¥）</span><input class="input" id="lpAddon" type="text" inputmode="decimal" maxlength="12" placeholder="例如 12.50" autocomplete="off"></label>' +
    '      </div>' +
    '      <div class="of-form-grid" id="lpFldBalance" hidden>' +
    '        <label class="field"><span class="field-label">当前余额（¥）</span><input class="input" id="lpBal" type="text" inputmode="decimal" maxlength="14" placeholder="0.00" autocomplete="off"></label>' +
    '      </div>' +
    '      <div class="qd-preview" id="lpBalPreview" hidden></div>' +
    '      <p class="qd-tip" id="lpUsageTip"></p>' +
    '      <p class="of-err" id="lpUsageErr" hidden></p>' +
    '    </div>' +
    '    <div class="qd-foot">' +
    '      <button type="button" class="btn btn-outline" data-close-dialog>取消</button>' +
    '      <button type="button" class="btn btn-primary" id="lpUsageSave">保存</button>' +
    '    </div>' +
    '  </div>' +
    '</dialog>' +
    '<dialog class="modal modal-quota" id="lpRechargeDialog" aria-labelledby="lpRcTitle">' +
    '  <div class="qd-shell">' +
    '    <div class="qd-head">' +
    '      <div>' +
    '        <p class="modal-eyebrow">RECHARGE · 记一笔充值</p>' +
    '        <h2 id="lpRcTitle">记一笔充值</h2>' +
    '        <p class="qd-sub" id="lpRcSub"></p>' +
    '      </div>' +
    '      <button type="button" class="modal-close" data-close-dialog aria-label="关闭"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>' +
    '    </div>' +
    '    <div class="qd-body">' +
    '      <div class="of-form-grid">' +
    '        <label class="field"><span class="field-label">金额（¥）</span><input class="input" id="lpRcAmount" type="text" inputmode="decimal" maxlength="12" placeholder="0.00" autocomplete="off"></label>' +
    '        <label class="field"><span class="field-label">日期</span><input class="input" id="lpRcDate" type="date"></label>' +
    '        <label class="field of-form-full"><span class="field-label">备注（选填）</span><input class="input" id="lpRcNote" type="text" maxlength="60" placeholder="例如：月付续费 / 充值余额 / 活动赠送" autocomplete="off"></label>' +
    '      </div>' +
    '      <label class="qd-check" id="lpRcSyncField" hidden><input type="checkbox" id="lpRcSyncBal" checked><span id="lpRcSyncText">充值后把当前余额也加上这笔金额</span></label>' +
    '      <p class="qd-tip" id="lpRcTip"></p>' +
    '      <p class="of-err" id="lpRcErr" hidden></p>' +
    '    </div>' +
    '    <div class="qd-foot">' +
    '      <button type="button" class="btn btn-outline" data-close-dialog>取消</button>' +
    '      <button type="button" class="btn btn-primary" id="lpRcSave">保存充值</button>' +
    '    </div>' +
    '  </div>' +
    '</dialog>' +
    '<dialog class="modal modal-detail" id="lpDemoDetail" aria-labelledby="lpDetailTitle">' +
    '  <div class="detail-shell">' +
    '    <header class="detail-head" id="lpDetailHead"></header>' +
    '    <div class="detail-body" id="lpDetailBody"></div>' +
    '    <footer class="detail-foot">' +
    '      <span class="detail-foot-note">详情仅通过「关闭」按钮退出：点击空白处或按 Esc 不会关闭</span>' +
    '      <div class="foot-actions"><button type="button" class="btn btn-primary" data-close-detail>关闭</button></div>' +
    '    </footer>' +
    '  </div>' +
    '</dialog>';



  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function () {
    try {
      var gate = document.getElementById('loginGate');
      if (!gate) return;
      if (document.getElementById('lpDemo')) return;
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
      if (!document.getElementById('lpUsageDialog')) {
        var tmp = document.createElement('div');
        tmp.innerHTML = DIALOGS_HTML;
        while (tmp.firstChild) document.body.appendChild(tmp.firstChild);
      }
      initDemo();
    } catch (err) {
      if (window.console && console.warn) console.warn('landing-demo init failed', err);
    }
  });

  function initDemo() {
    var ICONS = {
        plus: '<path d="M12 5v14M5 12h14"/>',
        check: '<path d="m5 12.5 4.2 4.2L19 7"/>',
        copy: '<rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15"/>',
        eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
        external: '<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M18 13.5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4.5"/>',
        pencil: '<path d="M4 20h4l10.5-10.5a2.12 2.12 0 0 0-3-3L5 17v3Z"/><path d="m13.5 6.5 3 3"/>',
        trash: '<path d="M4 7h16"/><path d="M9 7V5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5v2"/><path d="m6 7 1 12a2 2 0 0 0 2 1.8h6A2 2 0 0 0 17 19l1-12"/><path d="M10 11v5M14 11v5"/>',
        calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
        detail: '<rect x="4" y="3.5" width="16" height="17" rx="2.6"/><path d="M8 8.5h8M8 12h8M8 15.5h5"/>',
        pin: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
        clock: '<circle cx="12" cy="12" r="8.2"/><path d="M12 7.8V12l2.7 1.7"/>',
        layers: '<path d="M12 3.5 3 8l9 4.6L21 8l-9-4.5Z"/><path d="m3 12.1 9 4.5 9-4.5"/><path d="m3 16.1 9 4.5 9-4.5"/>',
        repeat: '<path d="M20 11.2A8 8 0 0 0 5.7 6.8L4 8.4"/><path d="M4 4.2v4.4h4.4"/><path d="M4 12.8a8 8 0 0 0 14.3 4.4l1.7-1.6"/><path d="M20 19.8v-4.4h-4.4"/>',
        wallet: '<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6.5A2.5 2.5 0 0 1 4 17.5v-10Z"/><path d="M4 8h13"/><path d="M16 12h4v4h-4a2 2 0 0 1 0-4Z"/>',
        info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.8h.01"/>',
        sparkle: '<path d="M12 3.5 13.7 9l5.3 1.8-5.3 1.8L12 18l-1.7-5.4L5 10.8 10.3 9 12 3.5Z"/><path d="M19 3v3M17.5 4.5h3"/><path d="M5 17.5v3M3.5 19h3"/>',
        tag: '<path d="M20.4 13.1 13.1 20.4a2 2 0 0 1-2.8 0L3.6 13.7V4.6a1 1 0 0 1 1-1h9.1l6.7 6.8a2 2 0 0 1 0 2.7Z"/><circle cx="8" cy="8" r="1.2"/>'
      };
      function ic(name, size) {
        var s = size || 14;
        return '<svg class="ico" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
      }
      function esc(v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
          return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
      }
      function fmtMoney(n) { return Number(n).toFixed(2); }
      function fmtTrim(n) {
        var v = Math.round(Number(n) * 100) / 100;
        return String(v);
      }
      function fmtNum(n) {
        var v = Number(n);
        if (!isFinite(v)) return '0';
        if (v >= 1e8) return fmtTrim(v / 1e8) + '亿';
        return Number(v).toLocaleString('zh-CN');
      }
      function pad2(n) { return n < 10 ? '0' + n : '' + n; }
      function todayISO() {
        var d = new Date();
        return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
      }

      var SERVICES = {
        claude: { vendor: 'Anthropic', name: 'Claude', symbol: 'claude', color: '#C15F3C', soft: '#F8E9E1', url: 'https://claude.ai' },
        chatgpt: { vendor: 'OpenAI', name: 'ChatGPT', symbol: 'openai', color: '#0F8F72', soft: '#E2F2EC', url: 'https://chatgpt.com' },
        cursor: { vendor: 'Anysphere', name: 'Cursor', symbol: 'cursor', color: '#1E2B24', soft: '#ECEAE4', url: 'https://cursor.com' },
        'github-copilot': { vendor: 'GitHub', name: 'GitHub Copilot', symbol: 'githubcopilot', color: '#1E2B24', soft: '#E8EDF3', url: 'https://github.com/features/copilot' },
        deepseek: { vendor: 'DeepSeek', name: 'DeepSeek', symbol: 'deepseek', color: '#4D6BFE', soft: '#E7ECFF', url: 'https://platform.deepseek.com' },
        zhipu: { vendor: '智谱 AI', name: 'GLM Coding Plan', symbol: 'zhipu', color: '#2F54EB', soft: '#E8ECFD', url: 'https://bigmodel.cn/glm-coding' }
      };
      var STATUS_LABEL = { active: '使用中', ready: '待使用', testing: '待测', low: '待充值', used: '已用完', abandoned: '已放弃', expired: '已过期' };
      var USAGE_META = {
        window: { label: '窗口型', tone: 'tb-cyan', icon: 'clock', note: '5 小时窗 + 每周窗', hint: '按 5 小时窗 + 每周窗限速；官方页面只显示已用百分比，没有绝对总量。' },
        quota: { label: '订阅额度型', tone: 'tb-blue', icon: 'layers', note: '周期额度 · 随订阅周期重置', hint: '按周期发放额度（每月、每周或每日），用完不结转。' },
        balance: { label: '余额制', tone: 'tb-teal', icon: 'wallet', note: '预充余额 · 按量扣费 · 不过期', hint: '预充余额、按量扣费；没有窗口也没有周期额度，只记当前余额。' }
      };
      var UNITS = {
        requests: { name: '按次（次数）', chip: '次数', suffix: '次' },
        points: { name: '积分', chip: '积分', suffix: '积分' },
        credits: { name: 'Credits', chip: 'Credits', suffix: 'Credits' },
        tokens: { name: 'Token', chip: 'Token', suffix: 'Token' },
        money: { name: '金额（¥）', chip: '金额 ¥', suffix: '元', prefix: '¥' },
        custom: { name: '自定义单位', chip: '自定义', suffix: '' }
      };
      var RESET_TEXT = {
        daily: '每日重置',
        weekly: '每周重置',
        monthly: '每月重置',
        billing_cycle: '随订阅周期重置'
      };

      var INITIAL = [
        {
          id: 'claude', name: 'Claude Pro', svc: 'claude', plan: 'Pro', billing: 'monthly', cycleLabel: '月付',
          price: 150, nextText: '12月27日 · 2026', daysLeft: 5, cyclePct: 83, status: 'active', pinned: true,
          models: ['Claude Opus 5.5', 'Claude Sonnet 5.5', 'Claude Fable 5.2'], endpoint: 'https://claude.ai',
          key: 'sk-ant-••••••••7f3c', recharges: [{ date: '2026-11-27', amount: 150, note: '月付续费' }], tags: ['主力', '日常'],
          note: '个人常用，网页端与桌面端共享。', created: '2026-11-07 10:12', updated: '2026-12-22 14:20',
          usageType: 'window',
          usage: { win5: 38, week: 62, updatedAt: '今天 14:20', stale: false }
        },
        {
          id: 'chatgpt', name: 'ChatGPT Plus', svc: 'chatgpt', plan: 'Plus', billing: 'monthly', cycleLabel: '月付',
          price: 148, nextText: '12月31日 · 2026', daysLeft: 9, cyclePct: 71, status: 'active', pinned: false,
          models: ['GPT-6.3 Astra', 'GPT-6.2 Sol'], endpoint: 'https://chatgpt.com',
          key: '', recharges: [], tags: ['备用'],
          note: '按月续费，主要用来处理长文档。', created: '2026-11-19 09:30', updated: '2026-12-13 22:05',
          usageType: 'window',
          usage: { win5: 72, week: 85, updatedAt: '9 天前', stale: true }
        },
        {
          id: 'cursor', name: 'Cursor Pro', svc: 'cursor', plan: 'Pro', billing: 'monthly', cycleLabel: '月付',
          price: 140, nextText: '1月8日 · 2027', daysLeft: 17, cyclePct: 45, status: 'active', pinned: false,
          models: ['Composer 2', 'Claude Opus 5.5', 'GPT-6.2 Sol'], endpoint: 'https://cursor.com',
          key: 'cur-••••••••d3', recharges: [], tags: ['写代码'],
          note: '写代码主力，按量超出需要留意。', created: '2026-10-20 15:40', updated: '2026-12-22 09:10',
          usageType: 'quota',
          usage: { unit: 'money', unitLabel: '', total: 140, used: 54, resetCycle: 'billing_cycle', addonBalance: null, updatedAt: '今天 09:10', stale: false }
        },
        {
          id: 'copilot', name: 'GitHub Copilot Pro', svc: 'github-copilot', plan: 'Pro', billing: 'yearly', cycleLabel: '年付',
          price: 680, nextText: '12月22日 · 2027', daysLeft: 365, cyclePct: 0, status: 'ready', pinned: false,
          models: ['GPT-6.2 Astra', 'Claude Sonnet 5.5', 'Gemini 4 Carbon'], endpoint: 'https://github.com/features/copilot',
          key: '', recharges: [], tags: [],
          note: '年付已购，准备用来做代码补全。', created: '2026-12-02 11:00', updated: '2026-12-22 10:00',
          usageType: 'quota',
          usage: { unit: 'requests', unitLabel: '', total: 300, used: 0, resetCycle: 'monthly', addonBalance: null, updatedAt: '今天 10:00', stale: false }
        },
        {
          id: 'deepseek', name: 'DeepSeek', svc: 'deepseek', plan: '余额制', billing: 'prepaid', cycleLabel: '',
          price: null, nextText: '', daysLeft: null, cyclePct: 0, status: 'active', pinned: false,
          models: ['DeepSeek V4.1 Flash (1214)', 'DeepSeek V4 Pro', 'DeepSeek V4 Flash'], endpoint: 'https://api.deepseek.com',
          key: 'sk-ds-••••••••9c2e', recharges: [{ date: '2026-12-18', amount: 100, note: '充值余额' }], tags: ['余额'],
          note: 'API 余额，按量扣费，无月费。', created: '2026-12-01 18:20', updated: '2026-12-22 10:05',
          usageType: 'balance',
          usage: { balance: 86.4, updatedAt: '今天 10:05', stale: false }
        },
        {
          id: 'zhipu', name: 'GLM Coding Plan', svc: 'zhipu', plan: 'Lite', billing: 'monthly', cycleLabel: '月付',
          price: 118, nextText: '1月9日 · 2027', daysLeft: 18, cyclePct: 42, status: 'active', pinned: false,
          models: ['GLM-5.4', 'GLM-5.3', 'GLM-5.3-Flash'], endpoint: 'https://bigmodel.cn/glm-coding',
          key: '', recharges: [], tags: ['写代码'],
          note: '写代码辅助，每周积分重置。', created: '2026-11-15 14:05', updated: '2026-12-22 08:40',
          usageType: 'quota',
          usage: { unit: 'points', unitLabel: '', total: 10000, used: 4200, resetCycle: 'weekly', addonBalance: null, updatedAt: '今天 08:40', stale: false }
        }
      ];
      function freshState() {
        return JSON.parse(JSON.stringify(INITIAL.filter(function (r) {
          return r.id === 'claude' || r.id === 'cursor' || r.id === 'deepseek';
        })));
      }
      var state = freshState();

      function providerOf(name) {
        var s = String(name || '').toLowerCase();
        if (/claude|opus|sonnet|haiku|fable/.test(s)) return 'claude';
        if (/deepseek/.test(s)) return 'deepseek';
        if (/glm|zhipu/.test(s)) return 'zhipu';
        if (/gemini|gemma/.test(s)) return 'gemini';
        if (/composer/.test(s)) return 'cursor';
        if (/gpt|codex|openai/.test(s)) return 'openai';
        return 'openai';
      }
      function modelIconSvg(name, size) {
        var p = providerOf(name);
        return '<svg class="model-icon mi-' + p + '" width="' + (size || 14) + '" height="' + (size || 14) + '" viewBox="0 0 24 24" aria-hidden="true"><use href="#li-' + p + '"></use></svg>';
      }
      function modelTags(r) {
        var shown = r.models.slice(0, 2);
        var more = r.models.length - shown.length;
        var html = shown.map(function (n) {
          return '<span class="model-tag" title="' + esc(n) + '">' + modelIconSvg(n, 14) +
            '<span class="model-tag-text">' + esc(n) + '</span></span>';
        }).join('');
        if (more > 0) html += '<span class="model-tag more">+' + more + '</span>';
        return html;
      }
      function tagsHtml(tags) {
        if (!tags || !tags.length) return '';
        return '<div class="card-tags">' + tags.map(function (t, i) {
          return '<span class="tag-chip tg-' + (i % 5) + '">' + esc(t) + '</span>';
        }).join('') + '</div>';
      }
      function rechargeStats(r) {
        var list = Array.isArray(r.recharges) ? r.recharges.slice() : [];
        list.sort(function (a, b) { return String(a.date || '').localeCompare(String(b.date || '')); });
        var total = 0;
        list.forEach(function (x) { total += Number(x.amount) || 0; });
        return { list: list, count: list.length, total: Math.round(total * 100) / 100, latest: list.length ? list[list.length - 1] : null };
      }
      function monthlyOf(r) {
        if (r.billing === 'prepaid') return null;
        return r.price / (r.billing === 'yearly' ? 12 : 1);
      }

      /* ---------- 数值 / 单位助手（周期额度型用） ---------- */
      function unitSuffix(u) {
        var unit = u.unit || 'requests';
        if (unit === 'custom') return (u.unitLabel || '').trim() || '单位';
        return (UNITS[unit] && UNITS[unit].suffix) || '';
      }
      function unitChipText(u) {
        var unit = u.unit || 'requests';
        if (unit === 'custom') return (u.unitLabel || '').trim() || '自定义';
        return (UNITS[unit] && UNITS[unit].chip) || unit;
      }
      function quotaAmt(v, u) {
        if (u.unit === 'money') return '¥' + fmtMoney(v);
        return fmtNum(v) + ' ' + unitSuffix(u);
      }
      function quotaBigHtml(v, u) {
        if (u.unit === 'money') return '<span class="cur">¥</span>' + fmtMoney(v);
        return fmtNum(v) + '<span class="un">' + esc(unitSuffix(u)) + '</span>';
      }

      /* ---------- 健康签 ---------- */
      function pctTag(pct) {
        if (pct <= 0) return '<span class="qtag q-unused">未使用</span>';
        if (pct >= 100) return '<span class="qtag q-empty">已用尽</span>';
        if (pct >= 80) return '<span class="qtag q-low">快用完</span>';
        return '<span class="qtag q-using">已用 ' + Math.round(pct) + '%</span>';
      }
      function pctWarnTag(pct) {
        if (pct >= 100) return '<span class="qtag q-empty">已用尽</span>';
        if (pct >= 80) return '<span class="qtag q-low">快用完</span>';
        return '';
      }
      function balanceTag(used, total) {
        var pct = total > 0 ? used / total * 100 : 0;
        if (used <= 0) return { pct: 0, html: '<span class="qtag q-unused">未使用</span>' };
        if (pct >= 99.5) return { pct: 100, html: '<span class="qtag q-empty">余额用尽</span>' };
        if (pct >= 80) return { pct: Math.round(pct), html: '<span class="qtag q-low">余额偏低</span>' };
        return { pct: Math.round(pct), html: '<span class="qtag q-using">已用 ' + Math.round(pct) + '%</span>' };
      }

      /* ---------- 卡片分块 ---------- */
      function feeCellHtml(r) {
        if (r.billing === 'prepaid') {
          return '<span class="nlabel">当前计费</span>' +
            '<div class="nval is-text">按量扣费</div>' +
            '<p class="nsub">余额制 · 按实际用量扣费</p>';
        }
        if (r.billing === 'yearly') {
          return '<span class="nlabel">当前计费</span>' +
            '<div class="nval"><span class="cur">¥</span>' + esc(r.price) + '<span class="un">/年</span></div>' +
            '<p class="nsub">年付 · 折合 ¥' + fmtMoney(r.price / 12) + '/月</p>';
        }
        return '<span class="nlabel">当前计费</span>' +
          '<div class="nval"><span class="cur">¥</span>' + esc(r.price) + '</div>' +
          '<p class="nsub">月付 · 原价直计</p>';
      }
      function monthlyCellHtml(r, variant) {
        if (r.billing === 'prepaid') {
          return '<span class="nlabel">折算月均</span>' +
            '<div class="nval is-text">不计入月均</div>' +
            '<p class="nsub">余额制 · 不按月收费</p>';
        }
        var m = monthlyOf(r);
        var baseSub = r.status !== 'active'
          ? '未计入月均（' + (STATUS_LABEL[r.status] || r.status) + '）'
          : (r.billing === 'yearly' ? '年付按 12 个月摊' : '月付 · 原价直计');
        if (variant === 'now') {
          return '<span class="nlabel">折算月均</span>' +
            '<div class="nval is-money"><span class="cur">¥</span>' + fmtMoney(m) + '</div>' +
            '<p class="nsub">' + esc(baseSub) + '</p>';
        }
        return '<span class="nlabel">折算月均</span>' +
          '<div class="nval is-money"><span class="cur">¥</span>' + fmtMoney(m) + '</div>' +
          '<p class="nsub">续费周期已过 ' + r.cyclePct + '%</p>' +
          '<div class="meter of-cycle" role="img" aria-label="续费周期已过 ' + r.cyclePct + '%"><i style="width:' + r.cyclePct + '%"></i></div>';
      }
      function usageRowHtml(r, variant) {
        var meta = USAGE_META[r.usageType] || USAGE_META.window;
        if (variant === 'now') {
          return '<div class="arow usage-row">' +
            '<span class="access-label alabel">用量</span>' +
            '<span class="access-value aval is-usage ov-usage"><span class="usage-badge ut-' + esc(r.usageType) + '">' + esc(meta.label) + '</span></span>' +
          '</div>';
        }
        return '<div class="arow usage-row of-usage-row">' +
          '<span class="access-label alabel">用量形态</span>' +
          '<span class="access-value aval is-usage ov-usage">' +
            '<span class="shape-badge ' + meta.tone + '" title="' + esc(meta.hint) + '">' + ic(meta.icon, 11) + esc(meta.label) + '</span>' +
            '<span class="of-usage-note" title="' + esc(meta.hint) + '">' + esc(meta.note) + '</span>' +
          '</span>' +
        '</div>';
      }
      function rechargeRowHtml(r) {
        var rc = rechargeStats(r);
        if (!rc.count) return '';
        var latest = rc.latest && rc.latest.amount != null
          ? ' · 最近 ¥' + fmtMoney(rc.latest.amount).replace(/\.00$/, '') + (rc.latest.date ? '（' + String(rc.latest.date).slice(5) + '）' : '')
          : '';
        return '<div class="arow recharge-row" title="历史充值共 ' + rc.count + ' 笔">' +
          '<span class="access-label alabel">累计充值</span>' +
          '<span class="access-value aval is-strong"><strong>¥' + fmtMoney(rc.total).replace(/\.00$/, '') + '</strong> · ' + rc.count + ' 笔' + esc(latest) + '</span>' +
        '</div>';
      }
      function keyRowHtml(r) {
        var val, actions;
        if (r.key) {
          val = '<span class="access-value aval mono key-value">' + esc(r.key) + '</span>';
          actions = '<span class="access-actions aact">' +
            '<button type="button" class="icon-btn mini ib" title="复制 API 密钥" aria-label="复制 API 密钥">' + ic('copy', 15) + '</button>' +
            '<button type="button" class="icon-btn mini ib" title="显示密钥" aria-label="显示 API 密钥">' + ic('eye', 15) + '</button>' +
          '</span>';
        } else {
          val = '<span class="access-value aval is-empty">未设置密钥</span>';
          actions = '';
        }
        return '<div class="access-row arow"><span class="access-label alabel">API 密钥</span>' + val + actions + '</div>';
      }
      function usageBtnLabel(r) {
        if (r.usageType === 'balance') return '更新余额';
        if (r.usageType === 'quota') return '更新额度';
        return '更新用量';
      }
      function usageTitleText(r) {
        if (r.usageType === 'balance') return '余额';
        if (r.usageType === 'quota') return '周期额度';
        return '用量窗口';
      }

      /* ---------- V2：手动用量块（窗口型 / 订阅额度型 / 余额制各自独立） ---------- */
      function usageBlockHtml(r) {
        var u = r.usage || {};
        var meta = USAGE_META[r.usageType] || USAGE_META.window;
        var head = '<div class="of-usage-head">' +
          '<span class="of-usage-title">' + ic(meta.icon, 12) + esc(usageTitleText(r)) +
            (r.usageType === 'quota' ? '<span class="of-unit-chip" title="计量单位">' + esc(unitChipText(u)) + '</span>' : '') +
          '</span>' +
          '<button type="button" class="quota-btn" data-update="usage" data-id="' + esc(r.id) + '">' + ic('repeat', 12) + esc(usageBtnLabel(r)) + '</button>' +
        '</div>';
        var foot = u.stale
          ? '手动记录 · ' + esc(u.updatedAt || '') + '更新 · 建议重新查看'
          : '手动记录 · ' + (u.updatedAt === '刚刚' ? '刚刚更新' : '更新于' + esc(u.updatedAt || '未记录'));

        if (r.usageType === 'window') {
          var w5 = (u.win5 === null || u.win5 === undefined) ? null : Number(u.win5);
          var wk = (u.week === null || u.week === undefined) ? null : Number(u.week);
          if (w5 === null && wk === null) {
            return '<div class="of-usage">' + head +
              '<div class="of-usage-empty">' + ic('info', 13) + '<span>尚未记录用量：点「更新用量」，把官方页面上的两个百分比填进来。</span></div>' +
            '</div>';
          }
          function winRow(name, val) {
            if (val === null) {
              return '<div class="of-win"><div class="of-win-top"><span class="of-win-name">' + esc(name) + '</span><span class="of-win-missing">未记录</span></div></div>';
            }
            var p = Math.max(0, Math.min(100, Math.round(val)));
            return '<div class="of-win">' +
              '<div class="of-win-top"><span class="of-win-name">' + esc(name) + '</span>' +
                '<span class="of-win-right">' + pctWarnTag(p) + '<span class="of-win-val">已用 ' + fmtTrim(val) + '%</span></span></div>' +
              '<div class="meter" role="img" aria-label="' + esc(name) + '已用 ' + fmtTrim(val) + '%"><i style="width:' + p + '%"></i></div>' +
            '</div>';
          }
          return '<div class="of-usage">' + head +
            winRow('5 小时窗', w5) + winRow('每周窗', wk) +
            '<p class="of-usage-foot' + (u.stale ? ' is-stale' : '') + '">' + foot + '</p>' +
          '</div>';
        }

        if (r.usageType === 'balance') {
          if (u.balance === null || u.balance === undefined) {
            return '<div class="of-usage">' + head +
              '<div class="of-usage-empty">' + ic('info', 13) + '<span>尚未记录余额：点「更新余额」填写当前可用余额。</span></div>' +
            '</div>';
          }
          var bal = Math.max(0, Number(u.balance));
          var brc = rechargeStats(r);
          var bTotal = brc.total;
          var bHtml = '<div class="of-usage">' + head;
          var bMeta;
          if (bTotal > 0 && bal <= bTotal) {
            var bUsed = Math.round((bTotal - bal) * 100) / 100;
            var bt = balanceTag(bUsed, bTotal);
            bHtml += '<div class="of-qrow"><div class="nval is-money of-qval">' + quotaBigHtml(bal, { unit: 'money' }) + '</div>' + bt.html + '</div>' +
              '<div class="meter of-qmeter" role="img" aria-label="已用 ' + bt.pct + '%"><i style="width:' + bt.pct + '%"></i></div>';
            bMeta = '累计入账 ' + quotaAmt(bTotal, { unit: 'money' }) + ' · 已用 ' + quotaAmt(bUsed, { unit: 'money' }) + ' · 余额不过期';
          } else if (bTotal > 0) {
            bHtml += '<div class="of-qrow"><div class="nval is-money of-qval">' + quotaBigHtml(bal, { unit: 'money' }) + '</div></div>';
            bMeta = '累计入账 ' + quotaAmt(bTotal, { unit: 'money' }) + ' · 入账小于当前余额，补记充值或赠送后自动计算已用比例';
          } else {
            bHtml += '<div class="of-qrow"><div class="nval is-money of-qval">' + quotaBigHtml(bal, { unit: 'money' }) + '</div></div>';
            bMeta = '还没有充值记录 · 记一笔充值后自动计算已用比例';
          }
          return bHtml +
            '<p class="of-usage-meta">' + esc(bMeta) + '</p>' +
            '<p class="of-usage-foot' + (u.stale ? ' is-stale' : '') + '">' + foot + '</p>' +
          '</div>';
        }

        /* quota */
        if (u.total === null || u.total === undefined || u.used === null || u.used === undefined || !(u.total > 0)) {
          return '<div class="of-usage">' + head +
            '<div class="of-usage-empty">' + ic('info', 13) + '<span>尚未记录额度：点「更新额度」填写已用与总量。</span></div>' +
          '</div>';
        }
        var total = Number(u.total), used = Number(u.used);
        var pct = Math.max(0, Math.min(100, Math.round(used / total * 100)));
        var remaining = Math.max(0, total - used);
        var parts = ['总额 ' + quotaAmt(total, u), RESET_TEXT[u.resetCycle] || '每月重置'];
        if (u.addonBalance !== null && u.addonBalance !== undefined) parts.push('加油包 ¥' + fmtMoney(u.addonBalance));
        return '<div class="of-usage">' + head +
          '<div class="of-qrow"><div class="nval of-qval' + (u.unit === 'money' ? ' is-money' : '') + '">' + quotaBigHtml(remaining, u) + '</div>' + pctTag(pct) + '</div>' +
          '<div class="meter of-qmeter" role="img" aria-label="已用 ' + pct + '%"><i style="width:' + pct + '%"></i></div>' +
          '<p class="of-usage-meta">' + esc(parts.join(' · ')) + '</p>' +
          '<p class="of-usage-foot' + (u.stale ? ' is-stale' : '') + '">' + foot + '</p>' +
        '</div>';
      }

      function cardHtml(r, variant) {
        var svc = SERVICES[r.svc] || { vendor: '', name: '', symbol: '', color: '#1E2B24', soft: '#EEF1F4' };
        var terminal = r.status === 'abandoned' || r.status === 'used' || r.status === 'expired';
        var soon = r.daysLeft !== null && r.daysLeft !== undefined && r.daysLeft <= 7;
        var sub = '<p class="csub of-sub"><i aria-hidden="true"></i><span>官方订阅 <em>· ' + esc(svc.vendor) + '</em></span>';
        if (variant !== 'now') {
          var chips = '';
          if (r.plan) chips += '<span class="mode-chip tb-teal">' + esc(r.plan) + '</span>';
          if (r.cycleLabel) chips += '<span class="mode-chip ' + (r.billing === 'free' ? 'tb-amber' : 'tb-blue') + '">' + esc(r.cycleLabel) + '</span>';
          if (chips) sub += '<span class="of-sub-chips">' + chips + '</span>';
        }
        sub += '</p>';
        var logo = '<span class="official-logo" style="--brand:' + esc(svc.color) + ';--brand-soft:' + esc(svc.soft) + '" aria-hidden="true">' +
          '<svg class="official-glyph" width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><use href="#li-' + esc(svc.symbol) + '"></use></svg></span>';
        var usageBlock = variant === 'v2' ? usageBlockHtml(r) : '';
        var renewalHtml;
        if (r.billing === 'prepaid' || !r.nextText) {
          renewalHtml = '<div class="renewal is-none">' + ic('calendar', 15) + '<span class="renewal-date">无续费日</span></div>';
        } else {
          var tagTxt = r.daysLeft >= 60 ? ('约 ' + Math.round(r.daysLeft / 30) + ' 个月后') : (r.daysLeft + ' 天后');
          renewalHtml = '<div class="renewal' + (soon ? ' is-soon' : '') + '">' + ic('calendar', 15) +
            '<span class="renewal-date">' + esc(r.nextText) + '</span>' +
            '<span class="renewal-tag">' + esc(tagTxt) + '</span>' +
          '</div>';
        }
        return '<article class="record-card st-' + esc(r.status) + (terminal ? ' is-terminal' : '') + (r.pinned ? ' is-pinned' : '') + '" data-id="' + esc(r.id) + '" tabindex="0" role="button" aria-label="查看 ' + esc(r.name) + ' 详情">' +
          '<header class="chead">' +
            logo +
            '<div class="identity">' +
              '<div class="titlerow"><h3 class="ctitle" title="' + esc(r.name) + '">' + esc(r.name) + '</h3>' + (r.pinned ? '<span class="pin-tag">' + ic('pin', 10) + '置顶</span>' : '') + '</div>' +
              sub +
              tagsHtml(r.tags) +
            '</div>' +
            '<span class="status-pill st-' + esc(r.status) + '"><i class="dot" aria-hidden="true"></i>' + esc(STATUS_LABEL[r.status] || r.status) + '</span>' +
          '</header>' +
          '<div class="models">' + modelTags(r) + '</div>' +
          '<div class="band">' +
            '<div class="num">' + feeCellHtml(r) + '</div>' +
            '<div class="num">' + monthlyCellHtml(r, variant) + '</div>' +
          '</div>' +
          usageBlock +
          '<div class="access-block">' +
            usageRowHtml(r, variant) +
            rechargeRowHtml(r) +
            '<div class="access-row arow"><span class="access-label alabel">官网</span>' +
              '<span class="access-value aval mono" title="' + esc(r.endpoint) + '">' + esc(r.endpoint) + '</span>' +
              '<span class="access-actions aact">' +
                '<button type="button" class="icon-btn mini ib" title="复制地址" aria-label="复制地址">' + ic('copy', 15) + '</button>' +
                '<a class="icon-btn mini ib" href="' + esc(r.endpoint) + '" target="_blank" rel="noopener noreferrer" title="在新标签页打开" aria-label="在新标签页打开">' + ic('external', 15) + '</a>' +
              '</span>' +
            '</div>' +
            keyRowHtml(r) +
          '</div>' +
          '<footer class="card-foot">' +
            renewalHtml +
            '<div class="card-actions">' +
              '<button type="button" class="icon-btn pin-btn ib' + (r.pinned ? ' is-on' : '') + '" title="置顶" aria-label="置顶">' + ic('pin', 16) + '</button>' +
              '<button type="button" class="icon-btn ib" title="查看详情" aria-label="查看详情">' + ic('detail', 16) + '</button>' +
              '<button type="button" class="icon-btn ib" title="编辑" aria-label="编辑">' + ic('pencil', 16) + '</button>' +
              '<button type="button" class="icon-btn ib danger is-del" title="删除" aria-label="删除">' + ic('trash', 16) + '</button>' +
            '</div>' +
          '</footer>' +
        '</article>';
      }

      /* ---------- 详情弹窗（单击卡片打开） ---------- */
      var detailDialog = document.getElementById('lpDemoDetail');
      var detailHead = document.getElementById('lpDetailHead');
      var detailBody = document.getElementById('lpDetailBody');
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
      function detailHtml(r) {
        var svc = SERVICES[r.svc] || { vendor: '', name: '', symbol: '', color: '#1E2B24', soft: '#EEF1F4', url: '' };
        var meta = USAGE_META[r.usageType] || USAGE_META.window;
        var terminal = r.status === 'abandoned' || r.status === 'used' || r.status === 'expired';
        var soon = r.daysLeft !== null && r.daysLeft !== undefined && r.daysLeft <= 7;
        var rc = rechargeStats(r);
        var m = monthlyOf(r);

        var head = '<div class="detail-identity">' +
          '<span class="official-logo" style="--brand:' + esc(svc.color) + ';--brand-soft:' + esc(svc.soft) + '" aria-hidden="true">' +
            '<svg class="official-glyph" width="30" height="30" viewBox="0 0 24 24" aria-hidden="true"><use href="#li-' + esc(svc.symbol) + '"></use></svg></span>' +
          '<div class="detail-title-wrap">' +
            '<p class="modal-eyebrow">RECORD DETAIL</p>' +
            '<h2 class="detail-title" id="lpDetailTitle">' + esc(r.name) + '</h2>' +
            '<div class="detail-meta">' +
              '<span class="card-cat cat-sub">' + ic('sparkle', 12) + '官方订阅</span>' +
              (r.pinned ? '<span class="pin-tag">' + ic('pin', 10) + '置顶</span>' : '') +
              '<span class="status-pill st-' + esc(r.status) + '"><i class="dot" aria-hidden="true"></i>' + esc(STATUS_LABEL[r.status] || r.status) + '</span>' +
              (r.billing === 'prepaid' || !r.nextText
                ? '<span class="detail-renewal is-none">' + ic('calendar', 13) + '<span>无续费日</span></span>'
                : '<span class="detail-renewal' + (soon ? ' is-soon' : '') + '">' + ic('calendar', 13) + '<span>' + esc(r.nextText) + '</span><span class="renewal-tag">' + (r.daysLeft >= 60 ? ('约 ' + Math.round(r.daysLeft / 30) + ' 个月后') : (r.daysLeft + ' 天后')) + '</span></span>') +
            '</div>' +
            '<div class="detail-tags">' + (r.tags || []).map(function (t, i) { return '<span class="tag-chip tg-' + (i % 5) + '">' + esc(t) + '</span>'; }).join('') + '</div>' +
          '</div>' +
        '</div>' +
        '<button type="button" class="modal-close" data-close-detail aria-label="关闭详情">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>' +
        '</button>';

        var modelCardBody = '<div class="detail-models">' + r.models.map(function (n) {
          return '<span class="detail-model" title="' + esc(n) + '">' + modelIconSvg(n, 16) + '<span>' + esc(n) + '</span></span>';
        }).join('') + '</div>';

        var accessBody =
          '<div class="detail-access-row">' +
            '<span class="detail-access-label">接入地址</span>' +
            '<span class="detail-access-val mono" title="' + esc(r.endpoint) + '">' + esc(r.endpoint) + '</span>' +
            '<span class="access-actions">' +
              '<button type="button" class="icon-btn mini" title="复制接入地址" aria-label="复制接入地址">' + ic('copy', 14) + '</button>' +
              '<a class="icon-btn mini" href="' + esc(r.endpoint) + '" target="_blank" rel="noopener noreferrer" title="在新标签页打开" aria-label="在新标签页打开">' + ic('external', 14) + '</a>' +
            '</span>' +
          '</div>' +
          '<div class="detail-access-row">' +
            '<span class="detail-access-label">API 密钥</span>' +
            (r.key
              ? '<span class="detail-access-val mono key-value">' + esc(r.key) + '</span>' +
                '<span class="access-actions">' +
                  '<button type="button" class="icon-btn mini" title="复制 API 密钥" aria-label="复制 API 密钥">' + ic('copy', 14) + '</button>' +
                  '<button type="button" class="icon-btn mini" title="显示密钥" aria-label="显示 API 密钥">' + ic('eye', 14) + '</button>' +
                '</span>'
              : '<span class="detail-access-val is-empty">未填写</span>') +
          '</div>';

        var metaFacts = '';
        metaFacts += fact('下次续费日', (r.billing === 'prepaid' || !r.nextText) ? '未设置' : (esc(r.nextText) + ' <span class="renewal-tag">' + (r.daysLeft >= 60 ? ('约 ' + Math.round(r.daysLeft / 30) + ' 个月后') : (r.daysLeft + ' 天后')) + '</span>'));
        metaFacts += fact('折合月均', m === null ? '不计入月均（余额制）' : ('¥' + fmtMoney(m) + ' / 月'));
        if (r.price !== null && r.price !== undefined) metaFacts += fact('付款金额', esc('¥' + fmtMoney(r.price).replace(/\.00$/, '') + ' · ' + r.cycleLabel));
        metaFacts += fact('当前状态', esc(STATUS_LABEL[r.status] || r.status));
        metaFacts += fact('创建时间', esc(r.created || '—'));
        metaFacts += fact('更新时间', esc(r.updated || '—'));

        var payFacts = '';
        payFacts += fact('官方服务', esc(svc.name) + ' <small class="detail-fact-hint">' + esc(svc.vendor) + '</small>');
        payFacts += fact('套餐档位', esc(r.plan || '—'));
        payFacts += fact('计费周期', r.billing === 'prepaid' ? '余额制（按量扣费）' : esc(r.cycleLabel) + (r.billing === 'yearly' ? '（折合 ¥' + fmtMoney(m) + '/月）' : ''));
        payFacts += fact('当前计费', r.billing === 'prepaid' ? '按量扣费' : ('¥' + fmtMoney(r.price).replace(/\.00$/, '') + (r.billing === 'yearly' ? ' / 年' : ' / 月')));
        payFacts += fact('折算月均', m === null ? '不计入月均' : ('¥' + fmtMoney(m) + ' / 月'));
        payFacts += fact('用量形态', '<span class="shape-badge ' + meta.tone + '">' + ic(meta.icon, 11) + esc(meta.label) + '</span>');
        payFacts += fact('类型说明', '<small class="detail-fact-hint" style="margin-top:0">' + esc(meta.hint) + '</small>', true);

        var payCard = '<section class="detail-card">' +
          '<h3 class="detail-card-title"><span>计费与费用</span>' +
            '<span class="of-detail-tools"><small>BILLING</small>' +
              '<button type="button" class="quota-btn" data-recharge="' + esc(r.id) + '" title="记一笔充值">' + ic('plus', 12) + '记一笔充值</button>' +
            '</span>' +
          '</h3>' +
          '<dl class="detail-facts">' + payFacts + '</dl>' +
          usageBlockHtml(r) +
        '</section>';

        var rcBody;
        if (rc.count) {
          rcBody = '<ul class="detail-recharges">' + rc.list.slice().reverse().map(function (item) {
            return '<li class="detail-recharge">' +
              '<span class="rc-date">' + esc(item.date || '未记日期') + '</span>' +
              (item.note ? '<span class="rc-note" title="' + esc(item.note) + '">' + esc(item.note) + '</span>' : '<span class="rc-note rc-note-empty">—</span>') +
              '<strong class="rc-amount">¥' + fmtMoney(item.amount).replace(/\.00$/, '') + '</strong>' +
            '</li>';
          }).join('') + '</ul>' +
          '<div class="detail-recharge-total"><span>共 ' + rc.count + ' 笔</span><span>合计 <strong>¥' + fmtMoney(rc.total).replace(/\.00$/, '') + '</strong></span></div>';
        } else {
          rcBody = '<p class="detail-empty">暂无充值记录；可点上方「记一笔充值」快速记录。</p>';
        }

        var noteBody = r.note ? '<p class="detail-note">' + esc(r.note) + '</p>' : '<p class="detail-empty">未填写备注</p>';

        return {
          head: head,
          body: '<div class="detail-grid">' +
            '<div class="detail-col">' +
              infoCard('可用模型', r.models.length + ' 个', modelCardBody) +
              infoCard('接入信息', 'ACCESS', accessBody) +
              infoCard('记录信息', 'INFO', '<dl class="detail-facts">' + metaFacts + '</dl>') +
            '</div>' +
            '<div class="detail-col">' +
              payCard +
              infoCard('充值记录', rc.count ? ('累计 ¥' + fmtMoney(rc.total).replace(/\.00$/, '') + ' · ' + rc.count + ' 笔') : 'RECHARGES', rcBody) +
              infoCard('备注', 'NOTE', noteBody) +
            '</div>' +
          '</div>'
        };
      }
      function renderDetail(r) {
        var d = detailHtml(r);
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

      function render() {
        var grid = document.getElementById('lpDemoGrid');
        if (grid) grid.innerHTML = state.map(function (r) { return cardHtml(r, 'v2'); }).join('');
        var tbody = document.getElementById('lpDemoTableBody');
        if (tbody) tbody.innerHTML = state.map(function (r) { return tableRowHtml(r); }).join('');
        try { document.dispatchEvent(new CustomEvent('lp-demo-rendered')); } catch (e) { /* ignore */ }
      }

      /* ---------- 表格视图行（与卡片同数据源，随更新 / 充值 / 重置同步） ---------- */
      function tableModelCellHtml(models) {
        if (!models || !models.length) return '<span class="lp-tdash">—</span>';
        var shown = models.slice(0, 2);
        var more = models.length - shown.length;
        return '<div class="lp-tmodels">' + shown.map(function (n) {
          return '<span class="lp-mtag" title="' + esc(n) + '">' + modelIconSvg(n, 12) + '<span>' + esc(n) + '</span></span>';
        }).join('') + (more > 0 ? '<span class="lp-mtag more">+' + more + '</span>' : '') + '</div>';
      }
      function tableFeeHtml(r) {
        if (r.billing === 'prepaid') {
          return '<div class="lp-tmain">按量扣费</div><div class="lp-tsub">余额制 · 不计入月均</div>';
        }
        var hasPrice = r.price !== null && r.price !== undefined;
        var per = r.billing === 'yearly' ? ' / 年' : ' / 月';
        var main = hasPrice ? '¥' + fmtTrim(r.price) + '<small>' + per + '</small>' : '未填写';
        var sub;
        if (!hasPrice) sub = '金额未填写';
        else if (r.billing === 'yearly') sub = '年付 · 折合 ¥' + fmtMoney(r.price / 12) + '/月';
        else sub = '月付 · 原价直计';
        return '<div class="lp-tmain">' + main + '</div><div class="lp-tsub">' + esc(sub) + '</div>';
      }
      function tableUsageHtml(r) {
        var u = r.usage || {};
        var meta = USAGE_META[r.usageType] || USAGE_META.window;
        var badge = '<span class="shape-badge ' + meta.tone + ' ut-' + r.usageType + '" title="' + esc(meta.hint) + '">' + ic(meta.icon, 11) + esc(meta.label) + '</span>';
        if (r.usageType === 'window') {
          var w5 = (u.win5 === null || u.win5 === undefined) ? null : Number(u.win5);
          var wk = (u.week === null || u.week === undefined) ? null : Number(u.week);
          var main = (w5 === null && wk === null)
            ? '尚未记录用量'
            : ('5 小时窗 ' + (w5 === null ? '未记录' : fmtTrim(w5) + '%') + ' · 每周窗 ' + (wk === null ? '未记录' : fmtTrim(wk) + '%'));
          var sub = u.stale
            ? ('手动记录 · ' + (u.updatedAt || '') + ' · 建议重新查看')
            : ('手动记录 · ' + (u.updatedAt === '刚刚' ? '刚刚更新' : '更新于' + (u.updatedAt || '未记录')));
          return '<div class="lp-usage-cell"><div class="lp-usage-top">' + badge + '</div><div class="lp-tmain">' + esc(main) + '</div><div class="lp-tsub">' + esc(sub) + '</div></div>';
        }
        if (r.usageType === 'quota') {
          if (u.total === null || u.total === undefined || u.used === null || u.used === undefined || !(u.total > 0)) {
            return '<div class="lp-usage-cell"><div class="lp-usage-top">' + badge + '</div><div class="lp-tmain">尚未记录额度</div><div class="lp-tsub">点「更新额度」填写已用与总量</div></div>';
          }
          var total = Number(u.total);
          var used = Number(u.used);
          var pct = Math.max(0, Math.min(100, Math.round(used / total * 100)));
          var remaining = Math.max(0, total - used);
          var qMain = '剩余 ' + quotaAmt(remaining, u) + ' · 已用 ' + pct + '%';
          var parts = ['总量 ' + quotaAmt(total, u), RESET_TEXT[u.resetCycle] || '每月重置'];
          if (u.addonBalance !== null && u.addonBalance !== undefined) parts.push('加油包 ¥' + fmtMoney(u.addonBalance));
          var qSub = parts.join(' · ');
          return '<div class="lp-usage-cell"><div class="lp-usage-top">' + badge + '</div><div class="lp-tmain">' + esc(qMain) + '</div><div class="lp-tsub" title="' + esc(qSub) + '">' + esc(qSub) + '</div></div>';
        }
        var balVal = (u.balance === null || u.balance === undefined) ? null : Number(u.balance);
        if (balVal === null) {
          return '<div class="lp-usage-cell"><div class="lp-usage-top">' + badge + '</div><div class="lp-tmain">尚未记录余额</div><div class="lp-tsub">点「更新余额」填写当前可用余额</div></div>';
        }
        var rc = rechargeStats(r);
        var bTotal = rc.total;
        var bMain, bSub;
        if (bTotal > 0 && balVal <= bTotal) {
          var usedB = Math.round((bTotal - balVal) * 100) / 100;
          var pctB = Math.round(usedB / bTotal * 100);
          bMain = '余额 ¥' + fmtMoney(balVal) + ' · 已用 ' + pctB + '%';
          bSub = '累计入账 ¥' + fmtTrim(bTotal) + ' · 已用 ¥' + fmtTrim(usedB) + ' · 余额不过期';
        } else if (bTotal > 0) {
          bMain = '余额 ¥' + fmtMoney(balVal);
          bSub = '累计入账 ¥' + fmtTrim(bTotal) + ' · 入账小于余额，补记充值后计算已用';
        } else {
          bMain = '余额 ¥' + fmtMoney(balVal);
          bSub = '还没有充值记录 · 余额不过期';
        }
        return '<div class="lp-usage-cell"><div class="lp-usage-top">' + badge + '</div><div class="lp-tmain">' + esc(bMain) + '</div><div class="lp-tsub" title="' + esc(bSub) + '">' + esc(bSub) + '</div></div>';
      }
      function tableRenewalHtml(r) {
        if (r.billing === 'prepaid' || !r.nextText) return '<div class="lp-tmain">无续费日</div>';
        var tagTxt = r.daysLeft >= 60 ? ('约 ' + Math.round(r.daysLeft / 30) + ' 个月后') : (r.daysLeft + ' 天后');
        return '<div class="lp-tmain">' + esc(r.nextText) + '</div><div class="lp-tsub">' + esc(tagTxt) + '</div>';
      }
      function tableRowHtml(r) {
        var svc = SERVICES[r.svc] || { vendor: '', symbol: '', color: '#1E2B24', soft: '#EEF1F4' };
        var logo = '<span class="lp-tlogo" style="--brand:' + esc(svc.color) + ';--brand-soft:' + esc(svc.soft) + '" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><use href="#li-' + esc(svc.symbol) + '"></use></svg></span>';
        var keyText = r.key ? r.key : '未设置密钥';
        var endpointText = String(r.endpoint || '').replace(/^https?:\/\//, '');
        return '<tr tabindex="0" data-id="' + esc(r.id) + '" aria-label="查看 ' + esc(r.name) + ' 详情">' +
          '<td><div class="lp-tname">' + logo + '<div class="lp-tname-text"><strong title="' + esc(r.name) + '">' + esc(r.name) + '</strong><small>官方订阅 · ' + esc(svc.vendor) + '</small></div></div></td>' +
          '<td>' + tableModelCellHtml(r.models || []) + '</td>' +
          '<td>' + tableFeeHtml(r) + '</td>' +
          '<td>' + tableUsageHtml(r) + '</td>' +
          '<td><span class="lp-mono" title="' + esc(r.endpoint) + '">' + esc(endpointText) + '</span><span class="lp-mono is-faint" title="' + esc(keyText) + '">' + esc(keyText) + '</span></td>' +
          '<td><span class="status-pill st-' + esc(r.status) + '"><i class="dot" aria-hidden="true"></i>' + esc(STATUS_LABEL[r.status] || r.status) + '</span></td>' +
          '<td>' + tableRenewalHtml(r) + '</td>' +
        '</tr>';
      }

      /* ---------- 卡片 / 表格视图切换 ---------- */
      var viewMode = 'card';
      var viewSwitchEl = document.querySelector('#lpDemo .lp-view-switch');
      var demoGridEl = document.getElementById('lpDemoGrid');
      var demoTableWrapEl = document.getElementById('lpDemoTableWrap');
      var demoTableBodyEl = document.getElementById('lpDemoTableBody');
      function setDemoView(mode) {
        viewMode = mode === 'table' ? 'table' : 'card';
        if (viewSwitchEl) {
          Array.prototype.slice.call(viewSwitchEl.querySelectorAll('.lp-vbtn')).forEach(function (b) {
            var on = b.getAttribute('data-lp-view') === viewMode;
            b.classList.toggle('is-on', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
          });
        }
        if (demoGridEl) demoGridEl.hidden = viewMode === 'table';
        if (demoTableWrapEl) demoTableWrapEl.hidden = viewMode !== 'table';
        render();
      }
      if (viewSwitchEl) {
        viewSwitchEl.addEventListener('click', function (ev) {
          var btn = ev.target instanceof Element ? ev.target.closest('.lp-vbtn') : null;
          if (!btn) return;
          var mode = btn.getAttribute('data-lp-view');
          if (mode && mode !== viewMode) setDemoView(mode);
        });
      }
      if (demoTableBodyEl) {
        demoTableBodyEl.addEventListener('click', function (ev) {
          var tr = ev.target instanceof Element ? ev.target.closest('tr[data-id]') : null;
          if (tr) openDetail(tr.getAttribute('data-id'));
        });
        demoTableBodyEl.addEventListener('keydown', function (ev) {
          if ((ev.key === 'Enter' || ev.key === ' ') && ev.target instanceof Element && ev.target.matches('tr[data-id]')) {
            ev.preventDefault();
            openDetail(ev.target.getAttribute('data-id'));
          }
        });
      }

      /* ---------- 手动更新弹窗（三类字段各自显示） ---------- */
      var usageDialog = document.getElementById('lpUsageDialog');
      var usageEyebrow = document.getElementById('lpUsageEyebrow');
      var usageTitle = document.getElementById('lpUsageTitle');
      var usageSub = document.getElementById('lpUsageSub');
      var usageTip = document.getElementById('lpUsageTip');
      var usageErr = document.getElementById('lpUsageErr');
      var usageSave = document.getElementById('lpUsageSave');
      var fldWindow = document.getElementById('lpFldWindow');
      var fldQuota = document.getElementById('lpFldQuota');
      var fldBalance = document.getElementById('lpFldBalance');
      var wWin5 = document.getElementById('lpWin5');
      var wWeek = document.getElementById('lpWeek');
      var qUnit = document.getElementById('lpUnit');
      var qReset = document.getElementById('lpReset');
      var qCustomField = document.getElementById('lpCustomField');
      var qCustomLabel = document.getElementById('lpCustomLabel');
      var qUsed = document.getElementById('lpUsed');
      var qTotal = document.getElementById('lpTotal');
      var qAddon = document.getElementById('lpAddon');
      var bBal = document.getElementById('lpBal');
      var balPreview = document.getElementById('lpBalPreview');
      var activeId = null;

      function demoGateOpen() {
        var g = document.getElementById('loginGate');
        return !!(g && !g.hidden && g.classList.contains('is-landing'));
      }
      function findRec(id) {
        for (var i = 0; i < state.length; i++) if (state[i].id === id) return state[i];
        return null;
      }
      function syncCustomField() {
        qCustomField.hidden = qUnit.value !== 'custom';
      }
      function safeNum(v) {
        var raw = String(v == null ? '' : v).trim().replace(/[^0-9.]/g, '');
        if (raw === '') return null;
        var n = Number(raw);
        return isFinite(n) ? n : null;
      }
      function balancePreviewHtml(r, val) {
        var rc = rechargeStats(r);
        var total = rc.total;
        if (!(total > 0)) return '<span class="qd-preview-empty">还没有充值记录：保存后只显示余额；在详情里「记一笔充值」后会自动计算已用比例。</span>';
        if (val === null) return '<span class="qd-pv-item">累计入账 <b>' + quotaAmt(total, { unit: 'money' }) + '</b></span><span class="qd-preview-empty">输入当前余额后预览已用</span>';
        if (val > total) return '<span class="qd-pv-item">累计入账 <b>' + quotaAmt(total, { unit: 'money' }) + '</b></span><span class="qd-pv-warn">当前余额大于累计入账（可能漏记充值或赠送），补记后自动计算已用比例。</span>';
        var used = Math.round((total - val) * 100) / 100;
        var pct = Math.round(used / total * 100);
        return '<span class="qd-pv-item">累计入账 <b>' + quotaAmt(total, { unit: 'money' }) + '</b></span>' +
          '<span class="qd-pv-item">已用 <b>' + quotaAmt(used, { unit: 'money' }) + '</b></span>' +
          '<span class="qd-pv-state">已用 ' + pct + '%</span>';
      }
      function updateBalPreview(r) {
        var v = safeNum(bBal.value);
        var html = balancePreviewHtml(r, v);
        balPreview.innerHTML = html;
        balPreview.classList.toggle('is-warn', /qd-pv-warn/.test(html));
        balPreview.hidden = false;
      }
      bBal.addEventListener('input', function () {
        var r = findRec(activeId);
        if (r && r.usageType === 'balance' && !fldBalance.hidden) updateBalPreview(r);
      });
      function openUsageDialog(r) {
        activeId = r.id;
        var u = r.usage || {};
        usageErr.hidden = true;
        fldWindow.hidden = true; fldQuota.hidden = true; fldBalance.hidden = true;
        balPreview.hidden = true;
        if (r.usageType === 'window') {
          usageEyebrow.textContent = '窗口型 · 手动记录';
          usageTitle.textContent = '更新用量 · ' + r.name;
          usageSub.textContent = '打开官方 Usage 页面，把看到的两个窗口已用百分比填进来；暂时看不到的窗口可以先留空。';
          usageTip.textContent = '例如 Claude：Settings › Usage；ChatGPT / Codex：Settings › Usage 或 /status。官方只显示百分比，不显示绝对总量。数据只保存在台账，不连接官方账号。';
          usageSave.textContent = '保存用量';
          wWin5.value = (u.win5 === null || u.win5 === undefined) ? '' : u.win5;
          wWeek.value = (u.week === null || u.week === undefined) ? '' : u.week;
          fldWindow.hidden = false;
        } else if (r.usageType === 'quota') {
          usageEyebrow.textContent = '订阅额度型 · 手动记录';
          usageTitle.textContent = '更新额度 · ' + r.name;
          usageSub.textContent = '按官方发额口径填写：先选单位和重置周期，再填已用与总量；额外买了加油包可以顺手记上余额。';
          usageTip.textContent = '单位与重置周期以官方说明为准（如 Copilot 每月次数 / Credits、GLM 每周积分、Gemini 每日次数）。数据只保存在台账，不连接官方账号。';
          usageSave.textContent = '保存额度';
          qUnit.value = u.unit || 'requests';
          qReset.value = u.resetCycle || 'monthly';
          qCustomLabel.value = u.unitLabel || '';
          qCustomField.hidden = qUnit.value !== 'custom';
          qUsed.value = (u.used === null || u.used === undefined) ? '' : u.used;
          qTotal.value = (u.total === null || u.total === undefined) ? '' : u.total;
          qAddon.value = (u.addonBalance === null || u.addonBalance === undefined) ? '' : fmtMoney(u.addonBalance).replace(/\.00$/, '');
          fldQuota.hidden = false;
        } else {
          usageEyebrow.textContent = '余额制 · 手动记录';
          usageTitle.textContent = '更新余额 · ' + r.name;
          usageSub.textContent = '打开 DeepSeek 开放平台控制台，把看到的可用余额填进来。';
          usageTip.textContent = '余额制只有余额，没有窗口也没有周期额度；余额不过期，按实际用量扣费。数据只保存在台账，不连接官方账号。';
          usageSave.textContent = '保存余额';
          bBal.value = (u.balance === null || u.balance === undefined) ? '' : fmtMoney(u.balance).replace(/\.00$/, '');
          fldBalance.hidden = false;
          updateBalPreview(r);
        }
        usageDialog.showModal();
      }
      function closeDialog() { if (usageDialog.open) usageDialog.close(); }

      document.addEventListener('click', function (ev) {
        if (!demoGateOpen()) return;
        var t = ev.target instanceof Element ? ev.target : null;
        if (!t) return;
        var rcb = t.closest('[data-recharge]');
        if (rcb) {
          var rr = findRec(rcb.getAttribute('data-recharge'));
          if (rr) openRechargeDialog(rr);
          return;
        }
        var upd = t.closest('[data-update]');
        if (upd) {
          var r0 = findRec(upd.getAttribute('data-id'));
          if (r0) openUsageDialog(r0);
          return;
        }
        if (t.closest('[data-close-detail]')) { closeDetail(); return; }
        if (t.closest('[data-close-dialog]')) { closeDialog(); closeRecharge(); return; }
        if (t === usageDialog) { closeDialog(); return; }
        if (t === rechargeDialog) { closeRecharge(); return; }
        var card = t.closest('.record-card');
        if (card) {
          openDetail(card.getAttribute('data-id'));
          return;
        }
      });
      qUnit.addEventListener('change', syncCustomField);

      detailDialog.addEventListener('cancel', function (ev) { ev.preventDefault(); });
      usageDialog.addEventListener('click', function (ev) { if (ev.target === usageDialog) closeDialog(); });

      usageSave.addEventListener('click', function () {
        var r = findRec(activeId);
        if (!r) return;
        function fail(msg) { usageErr.textContent = msg; usageErr.hidden = false; }
        var u = r.usage || (r.usage = {});
        if (r.usageType === 'window') {
          var raw5 = String(wWin5.value).trim();
          var rawW = String(wWeek.value).trim();
          var v5 = raw5 === '' ? null : Number(raw5);
          var vw = rawW === '' ? null : Number(rawW);
          if (raw5 !== '' && (!isFinite(v5) || v5 < 0 || v5 > 100)) return fail('5 小时窗已用请填 0 到 100 之间的数字，或留空。');
          if (rawW !== '' && (!isFinite(vw) || vw < 0 || vw > 100)) return fail('每周窗已用请填 0 到 100 之间的数字，或留空。');
          if (v5 === null && vw === null) return fail('两个窗口至少填一个已用百分比。');
          u.win5 = v5 === null ? null : Math.round(v5 * 10) / 10;
          u.week = vw === null ? null : Math.round(vw * 10) / 10;
        } else if (r.usageType === 'quota') {
          var unit = qUnit.value;
          var unitLabel = unit === 'custom' ? String(qCustomLabel.value || '').trim() : '';
          if (unit === 'custom' && !unitLabel) return fail('自定义单位需要填写单位名（例如 AFP，最多 12 个字）。');
          var rawUsed = String(qUsed.value).trim();
          var rawTotal = String(qTotal.value).trim();
          var used = Number(rawUsed), total = Number(rawTotal);
          if (rawUsed === '' || !isFinite(used) || used < 0) return fail('请填写有效的已用（不小于 0 的数字）。');
          if (rawTotal === '' || !isFinite(total) || total <= 0) return fail('请填写有效的总量（大于 0 的数字）。');
          var rawAddon = String(qAddon.value || '').trim().replace(/[^0-9.]/g, '');
          var addon = null;
          if (rawAddon !== '') {
            addon = Number(rawAddon);
            if (!isFinite(addon) || addon < 0) return fail('加油包余额请填不小于 0 的数字，或留空。');
            addon = Math.round(addon * 100) / 100;
          }
          u.unit = unit;
          u.unitLabel = unitLabel;
          u.used = Math.round(used * 10000) / 10000;
          u.total = Math.round(total * 10000) / 10000;
          u.resetCycle = qReset.value || 'monthly';
          u.addonBalance = addon;
        } else {
          var rawBal = String(bBal.value).trim().replace(/[^0-9.]/g, '');
          if (rawBal === '') return fail('请填写当前余额（不小于 0 的数字）。');
          var bal = Number(rawBal);
          if (!isFinite(bal) || bal < 0) return fail('请填写有效的当前余额（不小于 0 的数字）。');
          u.balance = Math.round(bal * 100) / 100;
        }
        u.updatedAt = '刚刚';
        u.stale = false;
        closeDialog();
        render();
        refreshDetailIfOpen(r.id);
      });

      /* ---------- 记一笔充值（余额制可同步加余额） ---------- */
      var rechargeDialog = document.getElementById('lpRechargeDialog');
      var rcTitle = document.getElementById('lpRcTitle');
      var rcSub = document.getElementById('lpRcSub');
      var rcAmount = document.getElementById('lpRcAmount');
      var rcDate = document.getElementById('lpRcDate');
      var rcNote = document.getElementById('lpRcNote');
      var rcSyncField = document.getElementById('lpRcSyncField');
      var rcSyncBal = document.getElementById('lpRcSyncBal');
      var rcSyncText = document.getElementById('lpRcSyncText');
      var rcTip = document.getElementById('lpRcTip');
      var rcErr = document.getElementById('lpRcErr');
      var activeRcId = null;

      function updateRcSyncText(r) {
        var amt = safeNum(rcAmount.value) || 0;
        var cur = (r.usage && r.usage.balance != null) ? Number(r.usage.balance) : 0;
        rcSyncText.textContent = '充值后把当前余额也加上这笔金额（¥' + fmtMoney(cur) + ' → ¥' + fmtMoney(cur + amt) + '），已用比例自动重算';
      }
      function openRechargeDialog(r) {
        activeRcId = r.id;
        var isBal = r.usageType === 'balance';
        rcTitle.textContent = '记一笔充值 · ' + r.name;
        rcSub.textContent = isBal ? '余额制：这笔充值会计入累计入账，用来计算累计已用比例。' : '记录每次充值 / 买卡 / 补卡金额，用于统计累计充值。';
        rcAmount.value = '';
        rcDate.value = todayISO();
        rcNote.value = '';
        rcErr.hidden = true;
        rcSyncBal.checked = true;
        rcSyncField.hidden = !isBal;
        rcTip.textContent = isBal
          ? '余额制的已用比例 =（累计入账 − 当前余额）÷ 累计入账；勾选下面一项会同步把当前余额加上这笔金额。赠送也可记一笔并在备注写「赠送」。'
          : '记录每次充值 / 买卡 / 补卡金额（¥），用于统计累计充值。';
        if (isBal) updateRcSyncText(r);
        rechargeDialog.showModal();
        rcAmount.focus();
      }
      function closeRecharge() { if (rechargeDialog.open) rechargeDialog.close(); }
      rcAmount.addEventListener('input', function () {
        var r = findRec(activeRcId);
        if (r && r.usageType === 'balance') updateRcSyncText(r);
      });
      document.getElementById('lpRcSave').addEventListener('click', function () {
        var r = findRec(activeRcId);
        if (!r) return;
        function fail(msg) { rcErr.textContent = msg; rcErr.hidden = false; }
        var raw = String(rcAmount.value).trim().replace(/[^0-9.]/g, '');
        var amt = Number(raw);
        if (raw === '' || !isFinite(amt) || amt <= 0) return fail('请填写大于 0 的充值金额。');
        amt = Math.round(amt * 100) / 100;
        var date = String(rcDate.value || '').trim() || todayISO();
        var note = String(rcNote.value || '').trim().slice(0, 60);
        if (!Array.isArray(r.recharges)) r.recharges = [];
        r.recharges.push({ date: date, amount: amt, note: note });
        if (r.usageType === 'balance' && rcSyncBal.checked) {
          var u = r.usage || (r.usage = {});
          var cur = (u.balance === null || u.balance === undefined) ? 0 : Number(u.balance);
          u.balance = Math.round((cur + amt) * 100) / 100;
          u.updatedAt = '刚刚';
          u.stale = false;
        }
        closeRecharge();
        render();
        refreshDetailIfOpen(r.id);
      });

      /* ---------- 重置示例数据 / 生命周期 ---------- */
      function resetDemo() {
        state = freshState();
        closeDialog();
        closeRecharge();
        closeDetail();
        render();
      }
      var demoResetBtn = document.getElementById('lpDemoReset');
      if (demoResetBtn) demoResetBtn.addEventListener('click', resetDemo);
      var landingApi = window.NestLedgerLanding;
      if (landingApi && typeof landingApi.onGateHidden === 'function' && !landingApi.__lpDemoHooked) {
        var origGateHidden = landingApi.onGateHidden;
        landingApi.onGateHidden = function () {
          closeDialog();
          closeRecharge();
          closeDetail();
          return origGateHidden.apply(this, arguments);
        };
        landingApi.__lpDemoHooked = true;
      }

      document.addEventListener('keydown', function (ev) {
        if (!demoGateOpen()) return;
        if ((ev.key === 'Enter' || ev.key === ' ') && ev.target instanceof Element && ev.target.classList.contains('record-card')) {
          ev.preventDefault();
          openDetail(ev.target.getAttribute('data-id'));
        }
      });

      render();

  }
})();
