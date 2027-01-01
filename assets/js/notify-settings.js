/* =========================================================
   Nest台账 · notify-settings.js
   设置页「到期通知」模块（N1：规则 + 三渠道配置骨架）
   - 挂载到 [data-page="account"] 的 .acc-grid 之后 #notifyZone
   - 读写 api/notify-settings.php（get / save / rotate）
   - 不写本机存储、不直接拼未转义 HTML、事件全部 addEventListener
   ========================================================= */
(function () {
  'use strict';

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function (NL) {
    var accountPage = document.querySelector('[data-page="account"]');
    var grid = accountPage ? accountPage.querySelector('.acc-grid') : null;
    if (!accountPage || !grid || document.getElementById('notifyZone')) {
      NL.notifySettings = { onShow: function () {} };
      return;
    }

    function make(tag, cls, text) {
      var node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text !== undefined && text !== null) node.textContent = text;
      return node;
    }
    function field(labelText, control, wrapCls) {
      var wrap = make('div', 'ntf-fld' + (wrapCls ? ' ' + wrapCls : ''));
      var lab = make('label', 'ntf-label', labelText);
      var id = control.getAttribute('id');
      if (id) lab.setAttribute('for', id);
      wrap.appendChild(lab);
      wrap.appendChild(control);
      return wrap;
    }
    function input(attrs) {
      var node = document.createElement('input');
      Object.keys(attrs).forEach(function (k) {
        if (k === 'className') node.className = attrs[k];
        else if (k === 'disabled') node.disabled = !!attrs[k];
        else node.setAttribute(k, String(attrs[k]));
      });
      return node;
    }
    function button(id, cls, text) {
      var b = make('button', cls, text);
      b.type = 'button';
      b.id = id;
      return b;
    }

    var zone = make('div', 'ntf-zone');
    zone.id = 'notifyZone';

    /* ---------- 标题区 ---------- */
    var intro = make('div', 'ntf-intro');
    intro.appendChild(make('h2', '', '到期通知'));
    intro.appendChild(make('p', '', '只提醒快到期（提前 7/3 天）与今天到期，帮助及时使用剩余额度。三个渠道默认全部关闭，配置好后再手动开启。'));
    zone.appendChild(intro);

    /* ---------- 规则卡 ---------- */
    var rulePanel = make('section', 'panel ntf-panel');
    rulePanel.setAttribute('aria-labelledby', 'ntfRuleTitle');
    var ruleHead = make('div', 'panel-head');
    var ruleH2 = make('h2', '', '提醒档位与时间');
    ruleH2.id = 'ntfRuleTitle';
    ruleHead.appendChild(ruleH2);
    ruleHead.appendChild(make('small', '', '按所选时区的自然日计算，默认 09:00 发送，不在夜间推送'));
    rulePanel.appendChild(ruleHead);

    var ruleGrid = make('div', 'ntf-rule-grid');
    var ruleBlock1 = make('div', 'ntf-rule-block');
    ruleBlock1.appendChild(make('span', 'ntf-label', '提醒档位（可分别勾选，默认全开）'));
    var checks = make('div', 'ntf-checks');
    checks.setAttribute('role', 'group');
    checks.setAttribute('aria-label', '提醒档位');
    [['ntfRuleD7', '提前 7 天（快到期）'], ['ntfRuleD3', '提前 3 天（快到期）'], ['ntfRuleD0', '到期当天']].forEach(function (pair) {
      var lab = make('label', 'ntf-check');
      lab.setAttribute('for', pair[0]);
      var cb = input({ id: pair[0], type: 'checkbox', className: 'ntf-cb' });
      lab.appendChild(cb);
      lab.appendChild(make('span', '', pair[1]));
      checks.appendChild(lab);
    });
    ruleBlock1.appendChild(checks);
    ruleGrid.appendChild(ruleBlock1);

    var ruleBlock2 = make('div', 'ntf-rule-block');
    var timeInput = input({ id: 'ntfSendTime', type: 'time', className: 'ntf-ctl ntf-mono', value: '09:00' });
    ruleBlock2.appendChild(field('每天发送时刻', timeInput));
    ruleGrid.appendChild(ruleBlock2);

    var ruleBlock3 = make('div', 'ntf-rule-block');
    var tzSel = document.createElement('select');
    tzSel.id = 'ntfTz';
    tzSel.className = 'ntf-ctl';
    [['Asia/Shanghai', '北京时间（Asia/Shanghai）'], ['Asia/Tokyo', 'Asia/Tokyo'], ['Asia/Singapore', 'Asia/Singapore'], ['Europe/London', 'Europe/London'], ['Europe/Berlin', 'Europe/Berlin'], ['America/New_York', 'America/New_York'], ['America/Los_Angeles', 'America/Los_Angeles'], ['UTC', 'UTC']].forEach(function (pair) {
      var o = document.createElement('option');
      o.value = pair[0];
      o.textContent = pair[1];
      tzSel.appendChild(o);
    });
    tzSel.value = 'Asia/Shanghai';
    ruleBlock3.appendChild(field('时区', tzSel));
    ruleGrid.appendChild(ruleBlock3);
    rulePanel.appendChild(ruleGrid);

    var timeHint = make('p', 'ntf-hint', '发送时刻晚于 09:00 时，请把计划任务改到该时刻之后，或改为每小时执行一次（命令不变）');
    timeHint.id = 'ntfTimeHint';
    timeHint.hidden = true;
    rulePanel.appendChild(timeHint);

    var ruleActions = make('div', 'ntf-actions');
    var ruleSave = button('ntfRuleSave', 'btn btn-primary ntf-btn', '保存规则');
    ruleSave.setAttribute('aria-busy', 'false');
    ruleActions.appendChild(ruleSave);
    rulePanel.appendChild(ruleActions);
    zone.appendChild(rulePanel);

    /* ---------- 渠道卡 ---------- */
    var chPanel = make('section', 'panel ntf-panel');
    chPanel.setAttribute('aria-labelledby', 'ntfChTitle');
    var chHead = make('div', 'panel-head');
    var chH2 = make('h2', '', '通知渠道');
    chH2.id = 'ntfChTitle';
    chHead.appendChild(chH2);
    chHead.appendChild(make('small', '', '三个渠道默认全部关闭，配置好后再手动开启'));
    chPanel.appendChild(chHead);

    var chList = make('div', 'ntf-ch-list');
    function chTop(name, desc, switchId, switchLabel) {
      var top = make('div', 'ntf-ch-top');
      var titleBox = make('div', 'ntf-ch-title');
      titleBox.appendChild(make('h3', '', name));
      titleBox.appendChild(make('p', '', desc));
      top.appendChild(titleBox);
      var sw = button(switchId, 'ntf-switch', '');
      sw.setAttribute('role', 'switch');
      sw.setAttribute('aria-checked', 'false');
      sw.setAttribute('aria-label', switchLabel);
      top.appendChild(sw);
      return top;
    }

    /* ICS 子卡 */
    var icsCard = make('article', 'ntf-ch');
    icsCard.setAttribute('data-channel', 'ics');
    icsCard.appendChild(chTop('ICS 日历订阅', '订阅链接加到手机或电脑日历后，到期事件会按日提醒；服务器不需要主动发消息。', 'ntfSwitchIcs', 'ICS 日历订阅开关'));
    var icsBody = make('div', 'ntf-ch-body');
    icsBody.appendChild(make('p', 'ntf-warn', '拿到链接的人能看到订阅名和到期日，别外发'));
    var icsUrl = input({ id: 'ntfIcsUrl', type: 'text', readonly: 'readonly', className: 'ntf-ctl ntf-mono', spellcheck: 'false' });
    icsBody.appendChild(field('日历订阅链接（含令牌，请勿外发）', icsUrl));
    var icsBtns = make('div', 'ntf-btn-row');
    var icsCopy = button('ntfIcsCopy', 'btn btn-ghost ntf-btn', '复制链接');
    var icsRotate = button('ntfIcsRotate', 'btn btn-danger ntf-btn', '重置链接');
    icsBtns.appendChild(icsCopy);
    icsBtns.appendChild(icsRotate);
    icsBody.appendChild(icsBtns);
    var icsDirectUrl = input({ id: 'ntfIcsDirectUrl', type: 'text', readonly: 'readonly', className: 'ntf-ctl ntf-mono', spellcheck: 'false' });
    icsBody.appendChild(field('备用直连地址（用于日历订阅，免配置重写规则）', icsDirectUrl));
    var icsHelp = make('div', 'ntf-ics-help');
    icsHelp.id = 'ntfIcsHelp';
    icsHelp.appendChild(make('p', 'ntf-ics-note', '订阅方法：在系统日历 App 中选择「添加订阅日历」或「通过链接订阅」，粘贴上方「日历订阅链接」。日历 App 按自身周期自动同步，事件提醒由日历系统弹出，服务器无需在线。'));
    icsHelp.appendChild(make('p', 'ntf-ics-note', '开关与提醒：开启「ICS 日历订阅」开关后日历输出到期事件（关闭时链接仍有效，但返回不含事件的空日历）。上方勾选的提前档位决定日历自带提醒闹钟，时刻均为当日 09:00（按所设时区）。'));
    icsHelp.appendChild(make('p', 'ntf-ics-note', '打不开怎么办：若主订阅链接 404，通常是站点 Nginx 还没加 /calendar.ics 重写规则。可在宝塔站点配置文件 server {} 内加入下方规则后重载 Nginx；未配置前也可直接使用上方备用直连地址。'));
    var icsNginxCode = make('code', 'ntf-ics-code', 'location = /calendar.ics { rewrite ^ /api/calendar-ics.php last; }');
    icsNginxCode.id = 'ntfIcsNginxCode';
    icsHelp.appendChild(icsNginxCode);
    var icsNginxRow = make('div', 'ntf-btn-row');
    var icsNginxCopy = button('ntfIcsNginxCopy', 'btn btn-ghost ntf-btn', '复制 Nginx 规则');
    icsNginxRow.appendChild(icsNginxCopy);
    icsHelp.appendChild(icsNginxRow);
    icsBody.appendChild(icsHelp);
    icsCard.appendChild(icsBody);
    chList.appendChild(icsCard);

    /* Server酱 Max 子卡 */
    var scCard = make('article', 'ntf-ch');
    scCard.setAttribute('data-channel', 'scmax');
    scCard.appendChild(chTop('Server酱 Max', '仅支持 Server酱 Max（SendKey 以 scx- 开头），不支持旧版 Turbo / Server酱³。', 'ntfSwitchScmax', 'Server酱 Max 开关'));
    var scBody = make('div', 'ntf-ch-body');
    var scPwWrap = make('div', 'ntf-pw-wrap');
    var scmaxKey = input({ id: 'ntfScmaxKey', type: 'password', autocomplete: 'off', spellcheck: 'false', className: 'ntf-ctl ntf-mono', placeholder: 'scx-<uid>-<24 位字符>' });
    var scmaxEye = button('ntfScmaxKeyToggle', 'ntf-eye', '显示');
    scmaxEye.setAttribute('aria-pressed', 'false');
    scmaxEye.setAttribute('aria-label', '显示 SendKey');
    scPwWrap.appendChild(scmaxKey);
    scPwWrap.appendChild(scmaxEye);
    scBody.appendChild(field('SendKey（加密保存，保存后仅显示头尾，留空表示保留原值）', scPwWrap));
    var scStatus = make('div', 'ntf-status-line');
    scStatus.appendChild(make('span', '', '保存状态：'));
    var scmaxMasked = make('span', 'ntf-mono', '未配置 SendKey');
    scmaxMasked.id = 'ntfScmaxMasked';
    scStatus.appendChild(scmaxMasked);
    scBody.appendChild(scStatus);
    var scBtns = make('div', 'ntf-btn-row');
    var scmaxSave = button('ntfScmaxSave', 'btn btn-ghost ntf-btn', '保存 SendKey');
    scmaxSave.setAttribute('aria-busy', 'false');
    var scmaxTest = button('ntfScmaxTest', 'btn btn-primary ntf-btn', '测试发送');
    scBtns.appendChild(scmaxSave);
    scBtns.appendChild(scmaxTest);
    scBody.appendChild(scBtns);
    var scmaxLast = make('div', 'ntf-last-status', '暂无发送记录');
    scmaxLast.id = 'ntfScmaxLast';
    scBody.appendChild(scmaxLast);
    scCard.appendChild(scBody);
    chList.appendChild(scCard);

    /* 邮箱（SMTP）子卡 */
    var mailCard = make('article', 'ntf-ch');
    mailCard.setAttribute('data-channel', 'mail');
    mailCard.appendChild(chTop('邮箱（SMTP）', '填写收件邮箱与自己的 SMTP 发信信息，不预设任何服务商。SMTP 密码与 SendKey 同级加密保存，不会写入日志。', 'ntfSwitchMail', '邮箱通知开关'));
    var mailBody = make('div', 'ntf-ch-body');
    var mailGrid = make('div', 'ntf-mail-grid');
    var mailTo = input({ id: 'ntfMailTo', type: 'email', autocomplete: 'off', className: 'ntf-ctl', placeholder: 'you@example.com' });
    mailGrid.appendChild(field('收件邮箱', mailTo, 'span2'));
    var mailHost = input({ id: 'ntfMailHost', type: 'text', autocomplete: 'off', spellcheck: 'false', className: 'ntf-ctl ntf-mono', placeholder: 'smtp.example.com' });
    mailGrid.appendChild(field('SMTP 主机', mailHost));
    var mailPort = input({ id: 'ntfMailPort', type: 'number', min: '1', max: '65535', step: '1', inputmode: 'numeric', autocomplete: 'off', className: 'ntf-ctl ntf-mono', value: '465' });
    mailGrid.appendChild(field('端口', mailPort));
    var mailSecure = document.createElement('select');
    mailSecure.id = 'ntfMailSecure';
    mailSecure.className = 'ntf-ctl';
    [['ssl', 'SSL/TLS（常见 465）'], ['starttls', 'STARTTLS（常见 587）'], ['none', '不加密（常见 25，谨慎使用）']].forEach(function (pair) {
      var o = document.createElement('option');
      o.value = pair[0];
      o.textContent = pair[1];
      mailSecure.appendChild(o);
    });
    mailSecure.value = 'ssl';
    mailGrid.appendChild(field('加密方式', mailSecure));
    var mailUser = input({ id: 'ntfMailUser', type: 'text', autocomplete: 'off', className: 'ntf-ctl', placeholder: 'you@example.com' });
    mailGrid.appendChild(field('SMTP 用户名（选填）', mailUser));
    var mailPwWrap = make('div', 'ntf-pw-wrap');
    var mailPass = input({ id: 'ntfMailPass', type: 'password', autocomplete: 'off', className: 'ntf-ctl', placeholder: '留空表示保留原密码' });
    var mailPassEye = button('ntfMailPassToggle', 'ntf-eye', '显示');
    mailPassEye.setAttribute('aria-pressed', 'false');
    mailPassEye.setAttribute('aria-label', '显示 SMTP 密码');
    mailPwWrap.appendChild(mailPass);
    mailPwWrap.appendChild(mailPassEye);
    mailGrid.appendChild(field('SMTP 密码 / 授权码（加密保存，留空表示保留原密码）', mailPwWrap, 'span2'));
    var mailFrom = input({ id: 'ntfMailFrom', type: 'email', autocomplete: 'off', className: 'ntf-ctl', placeholder: 'noreply@example.com' });
    mailGrid.appendChild(field('发件人邮箱', mailFrom));
    mailBody.appendChild(mailGrid);

    var mailStatus = make('div', 'ntf-status-line');
    var mailMasked = make('span', 'ntf-mono', '未设置 SMTP 密码');
    mailMasked.id = 'ntfMailMasked';
    mailStatus.appendChild(mailMasked);
    mailBody.appendChild(mailStatus);

    var details = document.createElement('details');
    details.className = 'ntf-examples';
    var summary = document.createElement('summary');
    summary.textContent = '常见 SMTP 填法示例';
    details.appendChild(summary);
    var exBody = make('div', 'ntf-examples-body');
    [
      'QQ 邮箱：smtp.qq.com:465 ssl（密码处填授权码）',
      '网易邮箱：smtp.163.com:465 ssl',
      '阿里云企业邮：smtp.qiye.aliyun.com:465 ssl',
      'Gmail：smtp.gmail.com:587 starttls（需应用专用密码）',
      '仅为示例，不预设服务商。'
    ].forEach(function (line) { exBody.appendChild(make('p', '', line)); });
    details.appendChild(exBody);
    mailBody.appendChild(details);

    var mailBtns = make('div', 'ntf-btn-row');
    var mailSave = button('ntfMailSave', 'btn btn-ghost ntf-btn', '保存邮箱配置');
    mailSave.setAttribute('aria-busy', 'false');
    var mailTest = button('ntfMailTest', 'btn btn-primary ntf-btn', '测试发送');
    mailBtns.appendChild(mailSave);
    mailBtns.appendChild(mailTest);
    mailBody.appendChild(mailBtns);
    var mailLast = make('div', 'ntf-last-status', '暂无发送记录');
    mailLast.id = 'ntfMailLast';
    mailBody.appendChild(mailLast);
    mailCard.appendChild(mailBody);
    chList.appendChild(mailCard);

    chPanel.appendChild(chList);
    zone.appendChild(chPanel);

    /* ---------- 自动触发方式卡（N3） ---------- */
    var autoPanel = make('section', 'panel ntf-auto-panel');
    autoPanel.id = 'ntfAutoPanel';
    autoPanel.setAttribute('aria-label', '自动触发方式');
    var autoHead = make('div', 'panel-head');
    autoHead.appendChild(make('h2', '', '自动触发方式'));
    autoPanel.appendChild(autoHead);
    autoPanel.appendChild(make('p', 'ntf-auto-desc', '主路用服务器计划任务定时执行命令；Web 触发链接仅作备用兜底，不在打开网页时顺便发送。'));
    var autoGrid = make('div', 'ntf-auto-grid');

    var cliBlock = make('div', 'ntf-auto-block');
    cliBlock.appendChild(make('h3', 'ntf-auto-title', '主路：服务器计划任务（CLI 命令，无需登录）'));
    var cliCommand = input({ id: 'ntfCliCommand', type: 'text', readonly: 'readonly', className: 'ntf-ctl ntf-mono', spellcheck: 'false' });
    cliBlock.appendChild(cliCommand);
    var cliBtns = make('div', 'ntf-btn-row');
    var cliCopy = button('ntfCliCopy', 'btn btn-ghost ntf-btn', '复制命令');
    cliBtns.appendChild(cliCopy);
    cliBlock.appendChild(cliBtns);
    var cliSteps = document.createElement('ol');
    cliSteps.className = 'ntf-steps';
    [
      '登录宝塔面板，打开左侧「计划任务」。',
      '任务类型选择「Shell 脚本」，名称可填「Nest台账到期通知」。',
      '执行周期选择每天，执行时间设为 09:00（与上方发送时刻保持一致；若发送时刻晚于 09:00，请同步改晚计划任务时间或改为每小时执行一次）。',
      '脚本内容粘贴上面复制的命令后保存。若提示找不到 php，改用 PHP CLI 绝对路径（例如 /www/server/php/83/bin/php 加命令中的 notify.php 路径）。',
      '建议先在终端手动执行一次该命令，确认输出 NEST_NOTIFY 摘要且退出码为 0。'
    ].forEach(function (step) {
      cliSteps.appendChild(make('li', '', step));
    });
    cliBlock.appendChild(cliSteps);
    var autoTimeHint = make('p', 'ntf-auto-warn', '发送时刻晚于 09:00：请把宝塔计划任务执行时间改到发送时刻之后，或改为每小时执行一次（命令不变）。');
    autoTimeHint.id = 'ntfAutoTimeHint';
    autoTimeHint.hidden = true;
    cliBlock.appendChild(autoTimeHint);
    var siteUrlNote = make('p', 'ntf-note', '推送正文「直达链接」优先取服务器 config.php 的 site_url（示例 https://nest.example.com，子目录部署写 https://nest.example.com/nest，可带或不带末尾斜杠）；未配置时 Web 触发用当前访问域名与子目录，纯命令行（计划任务）不附直达链接，不会发出打不开的相对路径。建议在服务器 config.php 配置 site_url 为你的完整站点网址（该键非密钥，不影响加密配置）。');
    siteUrlNote.id = 'ntfSiteUrlNote';
    cliBlock.appendChild(siteUrlNote);
    autoGrid.appendChild(cliBlock);

    var webBlock = make('div', 'ntf-auto-block');
    webBlock.appendChild(make('h3', 'ntf-auto-title', '备用兜底：Web 触发链接（token 鉴权）'));
    webBlock.appendChild(make('p', 'ntf-auto-warn', '拿到这个链接的人都能触发一次通知检查，别外发（与日历订阅 token 相互独立，可单独重置）'));
    var triggerUrl = input({ id: 'ntfTriggerUrl', type: 'text', readonly: 'readonly', className: 'ntf-ctl ntf-mono', spellcheck: 'false' });
    webBlock.appendChild(triggerUrl);
    var trigBtns = make('div', 'ntf-btn-row');
    var trigCopy = button('ntfTriggerCopy', 'btn btn-ghost ntf-btn', '复制触发链接');
    var trigRotate = button('ntfTriggerRotate', 'btn btn-danger ntf-btn', '重置触发链接');
    trigBtns.appendChild(trigCopy);
    trigBtns.appendChild(trigRotate);
    webBlock.appendChild(trigBtns);
    autoGrid.appendChild(webBlock);
    autoPanel.appendChild(autoGrid);
    zone.appendChild(autoPanel);

    /* ---------- 最近发送卡（N3） ---------- */
    var logsPanel = make('section', 'panel ntf-logs-panel');
    logsPanel.id = 'ntfLogsPanel';
    logsPanel.setAttribute('aria-label', '最近发送');
    var logsHead = make('div', 'ntf-logs-head');
    logsHead.appendChild(make('h2', '', '最近发送'));
    var logsRefresh = button('ntfLogsRefresh', 'btn btn-ghost ntf-btn', '刷新状态');
    logsRefresh.setAttribute('aria-busy', 'false');
    logsHead.appendChild(logsRefresh);
    logsPanel.appendChild(logsHead);
    var logsList = make('div', 'ntf-logs-list');
    logsList.id = 'ntfLogsList';
    logsList.appendChild(make('p', 'ntf-empty', '暂无发送记录'));
    logsPanel.appendChild(logsList);
    zone.appendChild(logsPanel);

    grid.parentNode.insertBefore(zone, grid.nextSibling);

    /* ---------- 元素引用 ---------- */
    function byId(id) { return document.getElementById(id); }
    var elRuleD7 = byId('ntfRuleD7');
    var elRuleD3 = byId('ntfRuleD3');
    var elRuleD0 = byId('ntfRuleD0');
    var elSendTime = byId('ntfSendTime');
    var elTz = byId('ntfTz');
    var elHint = byId('ntfTimeHint');
    var elRuleSave = byId('ntfRuleSave');
    var elSwIcs = byId('ntfSwitchIcs');
    var elSwScmax = byId('ntfSwitchScmax');
    var elSwMail = byId('ntfSwitchMail');
    var elIcsUrl = byId('ntfIcsUrl');
    var elIcsDirectUrl = byId('ntfIcsDirectUrl');
    var elIcsCopy = byId('ntfIcsCopy');
    var elIcsRotate = byId('ntfIcsRotate');
    var elScmaxMasked = byId('ntfScmaxMasked');
    var elScmaxKey = byId('ntfScmaxKey');
    var elScmaxEye = byId('ntfScmaxKeyToggle');
    var elScmaxSave = byId('ntfScmaxSave');
    var elScmaxTest = byId('ntfScmaxTest');
    var elMailTo = byId('ntfMailTo');
    var elMailHost = byId('ntfMailHost');
    var elMailPort = byId('ntfMailPort');
    var elMailSecure = byId('ntfMailSecure');
    var elMailUser = byId('ntfMailUser');
    var elMailFrom = byId('ntfMailFrom');
    var elMailPass = byId('ntfMailPass');
    var elMailPassEye = byId('ntfMailPassToggle');
    var elMailMasked = byId('ntfMailMasked');
    var elMailSave = byId('ntfMailSave');
    var elMailTest = byId('ntfMailTest');
    var elScmaxLast = byId('ntfScmaxLast');
    var elMailLast = byId('ntfMailLast');
    var elAutoPanel = byId('ntfAutoPanel');
    var elCliCommand = byId('ntfCliCommand');
    var elCliCopy = byId('ntfCliCopy');
    var elAutoTimeHint = byId('ntfAutoTimeHint');
    var elSiteUrlNote = byId('ntfSiteUrlNote');
    var elTriggerUrl = byId('ntfTriggerUrl');
    var elTriggerCopy = byId('ntfTriggerCopy');
    var elTriggerRotate = byId('ntfTriggerRotate');
    var elLogsPanel = byId('ntfLogsPanel');
    var elLogsList = byId('ntfLogsList');
    var elLogsRefresh = byId('ntfLogsRefresh');

    /* ---------- 私有状态 ---------- */
    var lastData = null;
    var dirty = false;
    var inflightGet = null;
    var saving = {};
    var rotateArmed = false;
    var rotateTimer = null;
    var testingChannels = { scmax: false, mail: false };
    var triggerRotateArmed = false;
    var triggerRotateTimer = null;
    var logsRefreshing = false;

    function toastError(err, fallback) {
      if (err && err.status === 401) return;
      NL.showToast((err && err.message) || fallback || '操作失败');
    }

    function setSwitch(btn, on) {
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
      btn.classList.toggle('is-on', !!on);
    }
    function applySwitches(ch) {
      setSwitch(elSwIcs, !!(ch && ch.ics));
      setSwitch(elSwScmax, !!(ch && ch.scmax));
      setSwitch(elSwMail, !!(ch && ch.mail));
    }

    function ensureTzOption(tz) {
      var found = false;
      for (var i = 0; i < elTz.options.length; i++) {
        if (elTz.options[i].value === tz) { found = true; break; }
      }
      if (!found) {
        var o = document.createElement('option');
        o.value = tz;
        o.textContent = tz;
        elTz.appendChild(o);
      }
    }

    function updateTimeHint() {
      elHint.hidden = !(String(elSendTime.value || '') > '09:00');
      var elA = byId('ntfAutoTimeHint');
      if (elA) elA.hidden = !(String(elSendTime.value || '') > '09:00');
    }

    function formatLogTime(str) {
      var s = String(str || '');
      var d = new Date(s);
      if (isNaN(d.getTime())) return s;
      function p2(n) { return (n < 10 ? '0' : '') + n; }
      return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds());
    }

    function icsAbs(urlVal, pathVal) {
      var u = typeof urlVal === 'string' ? urlVal : '';
      if (/^https?:\/\//i.test(u)) return u;
      var p = (typeof pathVal === 'string' && pathVal !== '') ? pathVal : u;
      try {
        return new URL(p, window.location.href).href;
      } catch (e) {
        return p;
      }
    }

    function renderFromData(d, force) {
      if (!d || typeof d !== 'object') return;
      lastData = d;
      var settings = d.settings || {};
      applySwitches(settings.channels || {});
      if (!dirty || force) {
        var levels = settings.levels || {};
        elRuleD7.checked = !!levels.d7;
        elRuleD3.checked = !!levels.d3;
        elRuleD0.checked = !!levels.d0;
        elSendTime.value = (typeof settings.sendTime === 'string' && settings.sendTime !== '') ? settings.sendTime : '09:00';
        var tz = (typeof settings.tz === 'string' && settings.tz !== '') ? settings.tz : 'Asia/Shanghai';
        ensureTzOption(tz);
        elTz.value = tz;
        updateTimeHint();
        var smtp = d.smtp || {};
        elMailTo.value = typeof smtp.to === 'string' ? smtp.to : '';
        elMailHost.value = typeof smtp.host === 'string' ? smtp.host : '';
        elMailPort.value = (smtp.port !== undefined && smtp.port !== null && smtp.port !== '') ? String(smtp.port) : '465';
        var sec = (smtp.secure === 'starttls' || smtp.secure === 'none') ? smtp.secure : 'ssl';
        elMailSecure.value = sec;
        elMailUser.value = typeof smtp.user === 'string' ? smtp.user : '';
        elMailFrom.value = typeof smtp.from === 'string' ? smtp.from : '';
        dirty = false;
      }
      var ics = d.ics || {};
      elIcsUrl.value = icsAbs(ics.url, ics.path);
      elIcsDirectUrl.value = icsAbs(ics.directUrl, ics.directPath);
      var sc = d.scmax || {};
      var scMasked = typeof sc.masked === 'string' ? sc.masked : '';
      elScmaxMasked.textContent = (sc.configured || scMasked !== '') ? ('已保存：' + scMasked) : '未配置 SendKey';
      var sm = d.smtp || {};
      var smMasked = typeof sm.masked === 'string' ? sm.masked : '';
      elMailMasked.textContent = smMasked !== '' ? ('已保存密码：' + smMasked) : '未设置 SMTP 密码';
      renderStatusAndLogs(d);
    }

    function renderStatusAndLogs(d) {
      if (!d || typeof d !== 'object') d = {};
      var status = (d.status && typeof d.status === 'object') ? d.status : {};
      [[status.scmax, elScmaxLast], [status.smtp, elMailLast]].forEach(function (pair) {
        var st = pair[0];
        var el = pair[1];
        if (!el) return;
        el.classList.remove('is-ok', 'is-fail');
        if (!st || typeof st !== 'object') {
          el.textContent = '暂无发送记录';
          return;
        }
        if (st.ok) {
          el.textContent = '最近成功 ' + formatLogTime(st.at);
          el.classList.add('is-ok');
        } else {
          el.textContent = '最近失败：' + String(st.message || '发送失败');
          el.classList.add('is-fail');
        }
      });
      if (elCliCommand) {
        elCliCommand.value = (d.cli && typeof d.cli.command === 'string') ? d.cli.command : '';
      }
      if (elTriggerUrl) {
        elTriggerUrl.value = d.trigger ? icsAbs(d.trigger.url, d.trigger.path) : '';
      }
      if (!elLogsList) return;
      while (elLogsList.firstChild) elLogsList.removeChild(elLogsList.firstChild);
      if (!Array.isArray(d.lastLogs) || !d.lastLogs.length) {
        elLogsList.appendChild(make('p', 'ntf-empty', '暂无发送记录（发送测试或正式提醒后会显示在这里）'));
        return;
      }
      d.lastLogs.slice(0, 8).forEach(function (item) {
        var row = make('div', 'ntf-log-row');
        row.dataset.channel = String(item.channel || '');
        row.appendChild(make('span', 'ntf-log-time', formatLogTime(item.created_at)));
        row.appendChild(make('span', 'ntf-log-ch', item.channel === 'mail' ? '邮箱' : 'Server酱 Max'));
        var kindText = item.kind === 'test' ? '测试' : (item.kind === 'backfill' ? '补提醒' : '提醒');
        if (item.kind !== 'test' && item.level) {
          kindText += ' · ' + String(item.level);
        }
        row.appendChild(make('span', 'ntf-log-kind', kindText));
        row.appendChild(make('span', 'ntf-log-name', String(item.record_name || '')));
        var okFlag = Number(item.ok) === 1;
        row.appendChild(make('span', 'ntf-log-badge ' + (okFlag ? 'is-ok' : 'is-fail'), okFlag ? '成功' : '失败'));
        row.appendChild(make('span', 'ntf-log-msg', String(item.message || '')));
        elLogsList.appendChild(row);
      });
    }

    var fetchRetryTimer = null;
    var fetchRetryLeft = 0;
    function scheduleFetchRetry() {
      if (fetchRetryTimer || fetchRetryLeft <= 0) return;
      fetchRetryLeft -= 1;
      fetchRetryTimer = setTimeout(function () {
        fetchRetryTimer = null;
        var gate = document.getElementById('loginGate');
        if (gate && !gate.hidden) return;
        if (accountPage.hidden) return;
        fetchSettings(true);
      }, 600);
    }

    function fetchSettings(isRetry) {
      if (inflightGet) return inflightGet;
      if (!isRetry) fetchRetryLeft = 20;
      var p = NL.apiRequest('notify-settings.php', { query: { action: 'get' }, skipAuthRedirect: true })
        .then(function (data) {
          var gateNow = document.getElementById('loginGate');
          if (gateNow && !gateNow.hidden) {
            scheduleFetchRetry();
            return;
          }
          renderFromData(data, false);
        })
        .catch(function (err) {
          if (err && err.status === 401) {
            scheduleFetchRetry();
            return;
          }
          toastError(err, '读取通知设置失败');
        })
        .then(function () { inflightGet = null; }, function () { inflightGet = null; });
      inflightGet = p;
      return p;
    }

    function onShow() {
      var gate = document.getElementById('loginGate');
      if (gate && !gate.hidden) return;
      if (accountPage.hidden) return;
      fetchSettings();
    }

    function resetEye(inputEl, eyeBtn, labelName) {
      inputEl.type = 'password';
      eyeBtn.setAttribute('aria-pressed', 'false');
      eyeBtn.setAttribute('aria-label', '显示 ' + labelName);
      eyeBtn.textContent = '显示';
    }
    function bindEye(inputEl, eyeBtn, labelName) {
      eyeBtn.addEventListener('click', function () {
        var show = inputEl.type === 'password';
        inputEl.type = show ? 'text' : 'password';
        eyeBtn.setAttribute('aria-pressed', show ? 'true' : 'false');
        eyeBtn.setAttribute('aria-label', (show ? '隐藏 ' : '显示 ') + labelName);
        eyeBtn.textContent = show ? '隐藏' : '显示';
      });
    }
    bindEye(elScmaxKey, elScmaxEye, 'SendKey');
    bindEye(elMailPass, elMailPassEye, 'SMTP 密码');

    function markDirty() { dirty = true; }
    [elRuleD7, elRuleD3, elRuleD0, elSendTime, elTz, elScmaxKey, elMailTo, elMailHost, elMailPort, elMailSecure, elMailUser, elMailFrom, elMailPass].forEach(function (node) {
      node.addEventListener('input', function () {
        markDirty();
        if (node === elSendTime) updateTimeHint();
      });
      node.addEventListener('change', function () {
        markDirty();
        if (node === elSendTime) updateTimeHint();
      });
    });

    function runBusy(btn, key, task) {
      if (saving[key]) return;
      saving[key] = true;
      btn.disabled = true;
      btn.setAttribute('aria-busy', 'true');
      var finish = function () {
        saving[key] = false;
        btn.disabled = false;
        btn.setAttribute('aria-busy', 'false');
      };
      var p;
      try {
        p = task();
      } catch (e) {
        p = Promise.reject(e);
      }
      Promise.resolve(p).then(finish, finish);
    }

    /* ---------- 保存规则 ---------- */
    elRuleSave.addEventListener('click', function () {
      runBusy(elRuleSave, 'rule', function () {
        return NL.apiRequest('notify-settings.php', {
          body: {
            action: 'save',
            settings: {
              levels: { d7: elRuleD7.checked, d3: elRuleD3.checked, d0: elRuleD0.checked },
              sendTime: elSendTime.value,
              tz: elTz.value
            }
          }
        }).then(function (resp) {
          renderFromData(resp, true);
          NL.showToast('提醒规则已保存');
        }).catch(function (err) {
          toastError(err, '保存提醒规则失败');
        });
      });
    });

    /* ---------- 渠道开关（只提交 channels，不夹带草稿） ---------- */
    function bindSwitch(which, btn) {
      btn.addEventListener('click', function () {
        if (btn.disabled) return;
        var cur = {
          ics: elSwIcs.getAttribute('aria-checked') === 'true',
          scmax: elSwScmax.getAttribute('aria-checked') === 'true',
          mail: elSwMail.getAttribute('aria-checked') === 'true'
        };
        var prev = !!cur[which];
        var next = !prev;
        cur[which] = next;
        applySwitches(cur);
        btn.disabled = true;
        NL.apiRequest('notify-settings.php', { body: { action: 'save', settings: { channels: cur } } })
          .then(function (resp) {
            var ch = (resp && resp.settings && resp.settings.channels) ? resp.settings.channels : cur;
            applySwitches(ch);
            if (lastData) {
              lastData.settings = lastData.settings || {};
              lastData.settings.channels = { ics: !!ch.ics, scmax: !!ch.scmax, mail: !!ch.mail };
            }
          })
          .catch(function (err) {
            var rollback = { ics: cur.ics, scmax: cur.scmax, mail: cur.mail };
            rollback[which] = prev;
            applySwitches(rollback);
            toastError(err, '保存渠道开关失败');
          })
          .then(function () { btn.disabled = false; }, function () { btn.disabled = false; });
      });
    }
    bindSwitch('ics', elSwIcs);
    bindSwitch('scmax', elSwScmax);
    bindSwitch('mail', elSwMail);

    /* ---------- 保存 SendKey ---------- */
    elScmaxSave.addEventListener('click', function () {
      var val = String(elScmaxKey.value || '').trim();
      if (!val) {
        NL.showToast('请输入新的 SendKey（留空表示保留原值）');
        return;
      }
      runBusy(elScmaxSave, 'scmax', function () {
        return NL.apiRequest('notify-settings.php', { body: { action: 'save', scmaxKey: val } })
          .then(function (resp) {
            elScmaxKey.value = '';
            resetEye(elScmaxKey, elScmaxEye, 'SendKey');
            renderFromData(resp, true);
            NL.showToast('SendKey 已加密保存');
          })
          .catch(function (err) {
            toastError(err, '保存 SendKey 失败');
          });
      });
    });

    /* ---------- 保存邮箱配置 ---------- */
    elMailSave.addEventListener('click', function () {
      runBusy(elMailSave, 'mail', function () {
        var portRaw = String(elMailPort.value || '').trim();
        var portToSend = (portRaw !== '' && /^\d+$/.test(portRaw)) ? Number(portRaw) : portRaw;
        return NL.apiRequest('notify-settings.php', {
          body: {
            action: 'save',
            smtp: {
              to: elMailTo.value,
              host: elMailHost.value,
              port: portToSend,
              secure: elMailSecure.value,
              user: elMailUser.value,
              from: elMailFrom.value
            },
            smtpPass: elMailPass.value
          }
        }).then(function (resp) {
          elMailPass.value = '';
          resetEye(elMailPass, elMailPassEye, 'SMTP 密码');
          renderFromData(resp, true);
          NL.showToast('邮箱配置已保存');
        }).catch(function (err) {
          toastError(err, '保存邮箱配置失败');
        });
      });
    });

    /* ---------- 复制订阅链接 ---------- */
    function fallbackCopy(text) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', 'readonly');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      var ok = false;
      try {
        ta.select();
        ok = document.execCommand('copy');
      } catch (e) {
        ok = false;
      }
      if (ta.parentNode) ta.parentNode.removeChild(ta);
      return !!ok;
    }
    function copyText(text) {
      return new Promise(function (resolve) {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(text).then(function () { resolve(true); }, function () { resolve(fallbackCopy(text)); });
        } else {
          resolve(fallbackCopy(text));
        }
      });
    }
    elIcsCopy.addEventListener('click', function () {
      var url = String(elIcsUrl.value || '');
      if (!url) return;
      copyText(url).then(function (ok) {
        NL.showToast(ok ? '已复制日历订阅链接' : '复制失败，请手动选中链接复制');
      });
    });
    icsNginxCopy.addEventListener('click', function () {
      copyText('location = /calendar.ics { rewrite ^ /api/calendar-ics.php last; }').then(function (ok) {
        NL.showToast(ok ? '已复制 Nginx 规则' : '复制失败，请手动复制规则');
      });
    });

    /* ---------- 重置订阅链接（二次确认，不使用原生确认框） ---------- */
    function resetRotate() {
      rotateArmed = false;
      if (rotateTimer) {
        clearTimeout(rotateTimer);
        rotateTimer = null;
      }
      elIcsRotate.classList.remove('is-confirm');
      elIcsRotate.textContent = '重置链接';
    }
    elIcsRotate.addEventListener('click', function () {
      if (saving.rotate) return;
      if (!rotateArmed) {
        rotateArmed = true;
        elIcsRotate.classList.add('is-confirm');
        elIcsRotate.textContent = '确认重置（旧链接立即失效）';
        rotateTimer = setTimeout(function () { resetRotate(); }, 5000);
        return;
      }
      resetRotate();
      runBusy(elIcsRotate, 'rotate', function () {
        return NL.apiRequest('notify-settings.php', { body: { action: 'rotate', which: 'ics' } })
          .then(function () {
            return fetchSettings();
          })
          .then(function () {
            NL.showToast('已重置日历订阅链接，旧链接已失效');
          })
          .catch(function (err) {
            toastError(err, '重置链接失败');
          });
      });
    });

    /* ---------- 测试发送（N3，busy 防重；失败后静默刷新状态） ---------- */
    function bindChannelTest(btn, channel) {
      btn.addEventListener('click', function () {
        if (!btn || testingChannels[channel]) return;
        testingChannels[channel] = true;
        btn.disabled = true;
        btn.setAttribute('aria-busy', 'true');
        btn.textContent = '发送中';
        var finish = function () {
          testingChannels[channel] = false;
          btn.disabled = false;
          btn.setAttribute('aria-busy', 'false');
          btn.textContent = '测试发送';
        };
        NL.apiRequest('notify-settings.php', { body: { action: 'test', channel: channel } })
          .then(function (resp) {
            renderFromData(resp, false);
            NL.showToast(channel === 'scmax' ? 'Server酱 Max 测试消息已发送，请查收' : '测试邮件已发送，请查收');
          })
          .catch(function (err) {
            toastError(err, '测试发送失败');
            NL.apiRequest('notify-settings.php', { body: { action: 'get' } })
              .then(function (d2) { renderFromData(d2, false); }, function (e2) { toastError(e2, '刷新状态失败'); });
          })
          .then(finish, finish);
      });
    }
    bindChannelTest(elScmaxTest, 'scmax');
    bindChannelTest(elMailTest, 'mail');

    /* ---------- 自动触发卡：复制与触发链接重置（独立二次确认） ---------- */
    elCliCopy.addEventListener('click', function () {
      var cmd = String(elCliCommand.value || '');
      if (!cmd) return;
      copyText(cmd).then(function (ok) {
        NL.showToast(ok ? '已复制计划任务命令' : '复制失败，请手动选中命令复制');
      });
    });
    elTriggerCopy.addEventListener('click', function () {
      var url = String(elTriggerUrl.value || '');
      if (!url) return;
      copyText(url).then(function (ok) {
        NL.showToast(ok ? '已复制触发链接' : '复制失败，请手动选中链接复制');
      });
    });
    function resetTriggerRotate() {
      triggerRotateArmed = false;
      if (triggerRotateTimer) {
        clearTimeout(triggerRotateTimer);
        triggerRotateTimer = null;
      }
      elTriggerRotate.classList.remove('is-confirm');
      elTriggerRotate.textContent = '重置触发链接';
    }
    elTriggerRotate.addEventListener('click', function () {
      if (elTriggerRotate.disabled) return;
      if (!triggerRotateArmed) {
        triggerRotateArmed = true;
        elTriggerRotate.classList.add('is-confirm');
        elTriggerRotate.textContent = '确认重置（旧触发链接立即失效）';
        triggerRotateTimer = setTimeout(function () { resetTriggerRotate(); }, 5000);
        return;
      }
      resetTriggerRotate();
      elTriggerRotate.disabled = true;
      NL.apiRequest('notify-settings.php', { body: { action: 'rotate', which: 'trigger' } })
        .then(function (resp) {
          /* rotate 返回局部 { ok, which, path, url }，不可传给 renderFromData */
          if (!resp || typeof resp !== 'object' || typeof resp.path !== 'string') {
            throw new Error('重置触发链接失败');
          }
          elTriggerUrl.value = icsAbs(resp.url, resp.path);
          if (lastData) {
            lastData.trigger = { path: resp.path, url: resp.url };
          }
          NL.showToast('已重置触发链接，旧链接已失效');
        })
        .catch(function (err) {
          toastError(err, '重置触发链接失败');
        })
        .then(function () { elTriggerRotate.disabled = false; }, function () { elTriggerRotate.disabled = false; });
    });

    /* ---------- 最近发送：刷新状态（复用 fetchSettings，dirty 草稿不丢） ---------- */
    elLogsRefresh.addEventListener('click', function () {
      if (logsRefreshing) return;
      logsRefreshing = true;
      elLogsRefresh.disabled = true;
      elLogsRefresh.setAttribute('aria-busy', 'true');
      var finish = function () {
        logsRefreshing = false;
        elLogsRefresh.disabled = false;
        elLogsRefresh.setAttribute('aria-busy', 'false');
      };
      Promise.resolve(fetchSettings()).then(finish, finish);
    });

    /* ---------- 登出 / 401：立即清理本地敏感状态 ---------- */
    function resetSensitive() {
      lastData = null;
      dirty = false;
      elScmaxKey.value = '';
      resetEye(elScmaxKey, elScmaxEye, 'SendKey');
      elMailPass.value = '';
      resetEye(elMailPass, elMailPassEye, 'SMTP 密码');
      applySwitches({ ics: false, scmax: false, mail: false });
      elScmaxMasked.textContent = '未配置 SendKey';
      elMailMasked.textContent = '未设置 SMTP 密码';
      elIcsUrl.value = '';
      elIcsDirectUrl.value = '';
      resetRotate();
      elTriggerUrl.value = '';
      elScmaxLast.textContent = '暂无发送记录';
      elScmaxLast.classList.remove('is-ok', 'is-fail');
      elMailLast.textContent = '暂无发送记录';
      elMailLast.classList.remove('is-ok', 'is-fail');
      while (elLogsList.firstChild) elLogsList.removeChild(elLogsList.firstChild);
      elLogsList.appendChild(make('p', 'ntf-empty', '暂无发送记录'));
      resetTriggerRotate();
    }

    /* ---------- 自动拉取时机 ---------- */
    window.addEventListener('hashchange', function () {
      if (window.location.hash === '#/account') onShow();
    });
    var gateEl = document.getElementById('loginGate');
    if (gateEl && typeof window.MutationObserver === 'function') {
      var gateObserver = new window.MutationObserver(function () {
        if (!gateEl.hidden) {
          resetSensitive();
          return;
        }
        setTimeout(function () {
          if (gateEl.hidden) onShow();
        }, 350);
      });
      gateObserver.observe(gateEl, { attributes: true, attributeFilter: ['hidden'] });
    }

    NL.notifySettings = { onShow: onShow };
    /* shell 初始路由可能早于本模块注册执行、且刷新时闸门初始即 hidden 不产生属性变更，补一次兜底检查 */
    setTimeout(function () { onShow(); }, 0);
  });
})();
