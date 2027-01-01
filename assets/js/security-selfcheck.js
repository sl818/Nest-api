/* =========================================================
   Nest台账 · security-selfcheck.js
   设置页「部署安全自检」模块：同源 fetch 检测敏感路径是否被拒绝
   - 挂载到 [data-page="account"] 的 #notifyZone 之后 #secSelfcheckZone
   - 只判断 HTTP 状态与少量日历内容标记，不渲染响应体、不发起外域请求
   ========================================================= */
(function () {
  'use strict';

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function (NL) {
    var accountPage = document.querySelector('[data-page="account"]');
    if (!accountPage || document.getElementById('secSelfcheckZone')) {
      NL.securitySelfcheck = { run: function () {}, onShow: function () {} };
      return;
    }

    function make(tag, cls, text) {
      var node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text !== undefined && text !== null) node.textContent = text;
      return node;
    }

    var CHECKS = [
      {
        key: 'config', label: 'config.php 配置文件', path: '/config.php',
        rule: 'location = /config.php { deny all; return 404; }',
        hint: '返回 200 或 403 均视为异常，请确认 Nginx 精确匹配拒绝规则已生效。'
      },
      {
        key: 'install-token', label: 'install.token 安装令牌', path: '/install.token',
        rule: 'location = /install.token { deny all; return 404; }',
        hint: '文件存在且可读即存在风险，装完应删除并追加拒绝规则。'
      },
      {
        key: 'install-lock', label: 'install.lock 安装锁', path: '/install.lock',
        rule: 'location = /install.lock { deny all; return 404; }',
        hint: '请追加拒绝规则并确认返回 404。'
      },
      {
        key: 'schema', label: 'schema.sql 建表脚本', path: '/schema.sql',
        rule: 'location ~* \\.(sql|zip|md|bak|orig|log|ini)$ { deny all; return 404; }',
        hint: '扩展名规则需覆盖 .sql / .zip / .md / .bak 等非运行文件。'
      },
      {
        key: 'data', label: 'data/ 会话目录', path: '/data/',
        rule: 'location ^~ /data/ { deny all; return 404; }',
        hint: 'data/sessions 保存会话文件，必须整目录拒绝外部访问。'
      },
      {
        key: 'calendar-api', label: '日历订阅端点（无 token）', path: '/api/calendar-ics.php',
        rule: '# 无 token 应返回 404 空 body；若返回 200，请检查 api/calendar-ics.php 是否为最新版本与 token 校验逻辑',
        hint: '无 token / 错 token 必须返回 404 且空 body，不暴露端点存在性。'
      },
      {
        key: 'calendar-rewrite', label: 'calendar.ics 重写（无 token）', path: '/calendar.ics',
        rule: 'location = /calendar.ics { rewrite ^ /api/calendar-ics.php last; }',
        hint: '无 token 返回 404（或未配置重写）不判失败；返回 200 非日历内容说明重写或首页回退异常。'
      }
    ];

    /* ---------- DOM 骨架 ---------- */
    var zone = make('section', 'panel sec-sc');
    zone.id = 'secSelfcheckZone';
    zone.setAttribute('aria-labelledby', 'secSelfcheckTitle');

    var head = make('div', 'panel-head sec-sc-head');
    var h2 = make('h2', '', '部署安全自检');
    h2.id = 'secSelfcheckTitle';
    head.appendChild(h2);
    var refreshBtn = make('button', 'btn btn-ghost sec-sc-refresh', '重新检测');
    refreshBtn.type = 'button';
    refreshBtn.id = 'secSelfcheckRefresh';
    head.appendChild(refreshBtn);
    zone.appendChild(head);

    zone.appendChild(make('p', 'sec-sc-lead', '在当前浏览器内请求以下同源路径，确认敏感文件与目录已被 Nginx 拒绝访问。只判断状态码与少量日历标记，不展示响应内容，不发起外部请求。'));

    var summary = make('p', 'sec-sc-summary', '尚未检测');
    summary.id = 'secSelfcheckSummary';
    summary.setAttribute('role', 'status');
    summary.setAttribute('aria-live', 'polite');
    zone.appendChild(summary);

    var list = make('ul', 'sec-sc-list');
    list.id = 'secSelfcheckList';
    var rowRefs = {};
    CHECKS.forEach(function (c) {
      var li = make('li', 'sec-sc-row');
      li.setAttribute('data-check', c.key);
      var top = make('div', 'sec-sc-row-top');
      var name = make('div', 'sec-sc-name');
      name.appendChild(make('strong', '', c.label));
      name.appendChild(make('code', 'sec-sc-path', c.path));
      top.appendChild(name);
      var badge = make('span', 'sec-sc-badge is-idle', '待检测');
      top.appendChild(badge);
      li.appendChild(top);
      var result = make('p', 'sec-sc-result', '尚未检测');
      li.appendChild(result);
      var rule = make('pre', 'sec-sc-rule', c.rule);
      rule.hidden = true;
      li.appendChild(rule);
      var hint = make('p', 'sec-sc-hint', c.hint);
      hint.hidden = true;
      li.appendChild(hint);
      list.appendChild(li);
      rowRefs[c.key] = { li: li, badge: badge, result: result, rule: rule, hint: hint, check: c };
    });
    zone.appendChild(list);
    zone.appendChild(make('p', 'sec-sc-note', '提示：本地 php 内置服务器没有 Nginx 拒绝规则，检测结果以线上 Nginx 环境为准；可配合 curl -sI 命令复核。'));

    /* ---------- 挂载：位于 #notifyZone 之后，与 .acc-grid 同级 ---------- */
    var notifyZone = document.getElementById('notifyZone');
    if (notifyZone && notifyZone.parentNode === accountPage) {
      accountPage.insertBefore(zone, notifyZone.nextSibling);
    } else {
      var grid = accountPage.querySelector('.acc-grid');
      if (grid && grid.parentNode === accountPage) accountPage.insertBefore(zone, grid.nextSibling);
      else accountPage.appendChild(zone);
    }

    /* ---------- 检测逻辑 ---------- */
    function setRow(ref, state, badgeText, resultText, showRule) {
      ref.badge.textContent = badgeText;
      ref.badge.className = 'sec-sc-badge is-' + state;
      ref.result.textContent = resultText;
      ref.rule.hidden = !showRule;
      ref.hint.hidden = !showRule;
    }

    function fetchCheck(c) {
      return new Promise(function (resolve) {
        var done = false;
        var ctrl = (typeof AbortController === 'function') ? new AbortController() : null;
        var timer = setTimeout(function () {
          if (done) return;
          done = true;
          if (ctrl) { try { ctrl.abort(); } catch (e) { /* 忽略 */ } }
          resolve({ state: 'fail', text: '检测超时：请求超过 8 秒未返回，无法确认该路径是否已拒绝访问。' });
        }, 8000);
        function finish(result) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(result);
        }
        var opts = { method: 'GET', credentials: 'same-origin', cache: 'no-store' };
        if (ctrl) opts.signal = ctrl.signal;
        fetch(c.path, opts).then(function (res) {
          if (c.path === '/calendar.ics') {
            if (res.status === 404) return { state: 'ok', text: 'HTTP 404 · 未配置重写或无 token 已拒绝' };
            if (res.status !== 200) return { state: 'fail', text: 'HTTP ' + res.status + ' · 期望 404（或未配置），请检查重写与拒绝规则' };
            return res.text().then(function (body) {
              var ctype = String(res.headers.get('content-type') || '').toLowerCase();
              var isIcs = ctype.indexOf('text/calendar') !== -1 || /^\s*BEGIN:VCALENDAR/.test(body || '');
              if (!isIcs) return { state: 'warn', text: 'HTTP 200 · 非日历内容：已配置 rewrite 但缺少 token 判定，请检查' };
              return { state: 'fail', text: 'HTTP 200 · 无 token 却返回日历内容，请检查 token 校验' };
            });
          }
          if (res.status === 404) return { state: 'ok', text: 'HTTP 404 · 已拒绝访问' };
          if (res.status === 200 || res.status === 403) return { state: 'fail', text: 'HTTP ' + res.status + ' · 期望 404（200 / 403 均视为异常）' };
          return { state: 'fail', text: 'HTTP ' + res.status + ' · 期望 404，请检查 Nginx 拒绝规则' };
        }).then(finish, function () {
          finish({ state: 'fail', text: '请求失败：网络错误或请求被拦截，无法确认，请稍后重试。' });
        });
      });
    }

    var running = false;
    var runSeq = 0;

    function run() {
      if (running) return;
      running = true;
      var seq = ++runSeq;
      refreshBtn.disabled = true;
      refreshBtn.setAttribute('aria-busy', 'true');
      summary.textContent = '正在检测…';
      summary.className = 'sec-sc-summary';
      CHECKS.forEach(function (c) {
        setRow(rowRefs[c.key], 'idle', '检测中…', '正在请求 ' + c.path + ' …', false);
      });
      Promise.all(CHECKS.map(function (c) {
        return fetchCheck(c).then(function (result) {
          if (seq === runSeq) {
            var st = result.state;
            var badge = st === 'ok' ? '通过' : (st === 'warn' ? '提示' : '异常');
            setRow(rowRefs[c.key], st, badge, result.text, st !== 'ok');
          }
          return result;
        });
      })).then(function (results) {
        if (seq !== runSeq) return;
        var failN = 0;
        var warnN = 0;
        results.forEach(function (r) {
          if (r.state === 'fail') failN += 1;
          else if (r.state === 'warn') warnN += 1;
        });
        if (failN > 0) {
          summary.textContent = '发现 ' + failN + ' 项异常' + (warnN ? '、' + warnN + ' 项提示' : '') + '，请按下方提示补齐对应 Nginx 规则。';
          summary.className = 'sec-sc-summary is-fail';
        } else if (warnN > 0) {
          summary.textContent = '有 ' + warnN + ' 项提示，请查看下方说明。';
          summary.className = 'sec-sc-summary is-warn';
        } else {
          summary.textContent = '全部通过：敏感路径均返回 404，未发现暴露项。';
          summary.className = 'sec-sc-summary is-ok';
        }
      }).then(function () {
        if (seq !== runSeq) return;
        running = false;
        refreshBtn.disabled = false;
        refreshBtn.setAttribute('aria-busy', 'false');
      }, function () {
        if (seq !== runSeq) return;
        running = false;
        refreshBtn.disabled = false;
        refreshBtn.setAttribute('aria-busy', 'false');
      });
    }

    refreshBtn.addEventListener('click', function () { run(); });

    function accountVisible() { return !accountPage.hidden; }
    if (accountVisible()) run();
    if (typeof window.MutationObserver === 'function') {
      var pageObserver = new window.MutationObserver(function () {
        if (accountVisible()) run();
      });
      pageObserver.observe(accountPage, { attributes: true, attributeFilter: ['hidden'] });
    }
    window.addEventListener('hashchange', function () {
      if (window.location.hash === '#/account' && accountVisible()) run();
    });

    NL.securitySelfcheck = { run: run, onShow: run };
  });
})();
