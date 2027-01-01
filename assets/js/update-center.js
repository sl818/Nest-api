/* =========================================================
   Nest台账 · update-center.js
   设置页「更新与公告」模块 + 全局公告横幅（H1：只读检查与公告）
   - 卡片挂载到 [data-page="account"] 的 #secSelfcheckZone / #notifyZone / .acc-grid 之后
   - 横幅插入 main.content 首位；未登录不显示，关闭写服务端（app_state），拉取失败静默
   - 只调用同源 api/update.php；不写本机存储、不拼未转义 HTML、事件全部 addEventListener
   ========================================================= */
(function () {
  'use strict';

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function (NL) {
    var accountPage = document.querySelector('[data-page="account"]');
    if (!accountPage || document.getElementById('updateCenterZone')) {
      NL.updateCenter = { refresh: function () {}, onShow: function () {} };
      return;
    }

    function make(tag, cls, text) {
      var node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text !== undefined && text !== null) node.textContent = text;
      return node;
    }
    function clearNode(node) {
      while (node.firstChild) node.removeChild(node.firstChild);
    }

    var loginGate = document.getElementById('loginGate');

    /* ================= 设置页卡片 ================= */
    var zone = make('section', 'panel upd-zone');
    zone.id = 'updateCenterZone';
    zone.setAttribute('aria-labelledby', 'updateCenterTitle');

    var head = make('div', 'panel-head upd-head');
    var h2 = make('h2', '', '更新与公告');
    h2.id = 'updateCenterTitle';
    head.appendChild(h2);
    var checkBtn = make('button', 'btn btn-ghost upd-check-btn', '检查更新');
    checkBtn.type = 'button';
    checkBtn.id = 'updateCheckBtn';
    head.appendChild(checkBtn);
    zone.appendChild(head);

    var meta = make('div', 'upd-meta');
    meta.appendChild(document.createTextNode('当前版本 '));
    var curVer = make('strong', '', '—');
    curVer.id = 'updateCurrentVer';
    meta.appendChild(curVer);
    var modeBadge = make('span', 'badge gray', '服务器版');
    modeBadge.id = 'updateModeBadge';
    meta.appendChild(modeBadge);
    zone.appendChild(meta);

    var dockerNote = make('p', 'upd-docker-note', 'Docker 部署不支持容器内覆盖升级。请在宿主机包含 docker-compose.yml 的目录先导出 MYSQL_ROOT_PASSWORD 与 MYSQL_PASSWORD 环境变量并更新源码（如 git pull），再执行：docker compose build --pull && docker compose up -d');
    dockerNote.id = 'updateDockerNote';
    dockerNote.hidden = true;
    zone.appendChild(dockerNote);

    var statusText = make('p', 'upd-status', '尚未检查更新');
    statusText.id = 'updateStatusText';
    statusText.setAttribute('role', 'status');
    statusText.setAttribute('aria-live', 'polite');
    zone.appendChild(statusText);

    var latestLine = make('div', 'upd-latest');
    latestLine.id = 'updateLatestLine';
    latestLine.hidden = true;
    var latestVer = make('span', 'upd-latest-ver', '');
    latestVer.id = 'updateLatestVer';
    latestLine.appendChild(latestVer);
    var pkgMeta = make('span', 'upd-package-meta', '');
    pkgMeta.id = 'updatePackageMeta';
    latestLine.appendChild(pkgMeta);
    zone.appendChild(latestLine);

    var pkgUrl = make('p', 'upd-package-url', '');
    pkgUrl.id = 'updatePackageUrl';
    pkgUrl.hidden = true;
    zone.appendChild(pkgUrl);

    var cardAnn = make('div', 'upd-card-ann');
    cardAnn.id = 'updateCardAnn';
    cardAnn.hidden = true;
    var cardAnnLabel = make('span', 'upd-card-ann-label', '公告');
    cardAnnLabel.id = 'updateCardAnnLabel';
    cardAnn.appendChild(cardAnnLabel);
    var cardAnnText = make('span', 'upd-card-ann-text', '');
    cardAnnText.id = 'updateCardAnnText';
    cardAnn.appendChild(cardAnnText);
    zone.appendChild(cardAnn);

    /* ---------- H2 执行区（下载准备 / 立即更新 / 回滚） ---------- */
    var actionsBox = make('div', 'upd-actions');
    actionsBox.id = 'updateActionsBox';
    actionsBox.hidden = true;
    var actionBtns = make('div', 'upd-action-btns');
    var prepareBtn = make('button', 'btn btn-primary upd-prepare-btn', '下载并准备更新');
    prepareBtn.id = 'updatePrepareBtn';
    prepareBtn.type = 'button';
    prepareBtn.hidden = true;
    var applyBtn = make('button', 'btn btn-primary upd-apply-btn', '立即更新');
    applyBtn.id = 'updateApplyBtn';
    applyBtn.type = 'button';
    applyBtn.hidden = true;
    var rollbackBtn = make('button', 'btn btn-ghost upd-rollback-btn', '回滚到上一版本');
    rollbackBtn.id = 'updateRollbackBtn';
    rollbackBtn.type = 'button';
    rollbackBtn.hidden = true;
    actionBtns.appendChild(prepareBtn);
    actionBtns.appendChild(applyBtn);
    actionBtns.appendChild(rollbackBtn);
    var stepNote = make('p', 'upd-step-note', '');
    stepNote.id = 'updateStepNote';
    actionsBox.appendChild(actionBtns);
    actionsBox.appendChild(stepNote);
    zone.appendChild(actionsBox);

    /* ---------- 挂载：位于 #secSelfcheckZone / #notifyZone / .acc-grid 之后 ---------- */
    var anchor = document.getElementById('secSelfcheckZone')
      || document.getElementById('notifyZone')
      || accountPage.querySelector('.acc-grid');
    if (anchor && anchor.parentNode) {
      anchor.parentNode.insertBefore(zone, anchor.nextSibling);
    } else {
      accountPage.appendChild(zone);
    }

    /* ================= 全局公告横幅 ================= */
    var bar = make('div', 'upd-announce upd-level-info');
    bar.id = 'updateAnnounceBar';
    bar.setAttribute('role', 'status');
    bar.hidden = true;
    var annText = make('span', 'upd-announce-text', '');
    annText.id = 'updateAnnounceText';
    bar.appendChild(annText);
    var annClose = make('button', 'upd-announce-close', '关闭');
    annClose.type = 'button';
    annClose.id = 'updateAnnounceClose';
    annClose.setAttribute('aria-label', '关闭公告');
    bar.appendChild(annClose);

    var contentEl = document.querySelector('main.content') || document.querySelector('.content');
    if (contentEl) {
      contentEl.insertBefore(bar, contentEl.firstChild);
    } else {
      document.body.appendChild(bar);
    }

    /* ================= 状态 ================= */
    var currentAnnId = '';
    var lastAnn = null;
    var lastFetchAt = 0;
    var checking = false;
    var payloadSeq = 0;
    var actionBusy = false;
    var actionView = {
      mode: 'bt',
      updateAvailable: false,
      latestVersion: '',
      preparedVersion: null,
      canRollback: false
    };

    function clearStepNoteCustom() {
      stepNote.removeAttribute('data-custom');
    }

    function setActionButtonsDisabled() {
      var dis = actionBusy || checking;
      prepareBtn.disabled = dis;
      applyBtn.disabled = dis;
      rollbackBtn.disabled = dis;
      checkBtn.disabled = dis;
    }

    /* 根据 actionView 渲染执行区（Docker 模式一律隐藏；默认提示不覆盖自定义结果文案） */
    function renderActionsState() {
      if (actionView.mode !== 'bt') {
        actionsBox.hidden = true;
        prepareBtn.hidden = true;
        applyBtn.hidden = true;
        rollbackBtn.hidden = true;
        setActionButtonsDisabled();
        return;
      }
      var showPrep = !actionView.preparedVersion && actionView.updateAvailable === true
        && typeof actionView.latestVersion === 'string' && actionView.latestVersion !== '';
      var showApply = typeof actionView.preparedVersion === 'string' && actionView.preparedVersion !== '';
      var showRb = actionView.canRollback === true && !showApply;
      if (!showPrep && !showApply && !showRb) {
        actionsBox.hidden = true;
        prepareBtn.hidden = true;
        applyBtn.hidden = true;
        rollbackBtn.hidden = true;
        setActionButtonsDisabled();
        return;
      }
      actionsBox.hidden = false;
      prepareBtn.hidden = !showPrep;
      applyBtn.hidden = !showApply;
      rollbackBtn.hidden = !showRb;
      applyBtn.textContent = showApply ? ('立即更新到 ' + actionView.preparedVersion) : '立即更新';
      if (stepNote.getAttribute('data-custom') !== '1') {
        if (showPrep) {
          stepNote.textContent = '下载准备阶段会先校验签名与安装包哈希并备份原文件，不会立即改动站点代码。';
        } else if (showApply) {
          stepNote.textContent = '已完成原文件备份。点击立即更新后将原子覆盖文件并自动检查，检查异常会自动回滚。';
        } else {
          stepNote.textContent = '当前存在可回滚的上一版本备份，如需恢复原版本可点击回滚。';
        }
      }
      setActionButtonsDisabled();
    }

    function requestReauthSafe() {
      if (typeof window.requestReauth === 'function') return window.requestReauth();
      return Promise.reject(new Error('再验证组件不可用，请刷新页面后重试'));
    }

    function postWithReauth(body) {
      return NL.apiRequest('update.php', { body: body }).catch(function (err) {
        if (!err || err.code !== 'reauth_required') throw err;
        return requestReauthSafe().then(function () {
          return NL.apiRequest('update.php', { body: body });
        });
      });
    }

    function gateOpen() {
      return !!(loginGate && !loginGate.hidden);
    }

    function hideCardAnn() {
      cardAnn.hidden = true;
      clearNode(cardAnnText);
    }

    function normalizeLevel(level) {
      return ['info', 'warn', 'critical'].indexOf(level) !== -1 ? level : 'info';
    }

    function clearAnnouncementState() {
      bar.hidden = true;
      bar.className = 'upd-announce upd-level-info';
      clearNode(annText);
      currentAnnId = '';
      lastAnn = null;
      lastFetchAt = 0;
      hideCardAnn();
    }

    /* 渲染公告：空文本 / 已过期 / 未登录一律不显示；任何内容只经 textContent 写入 */
    function renderAnnouncement(ann) {
      if (!ann || typeof ann.text !== 'string' || ann.text === '') {
        bar.hidden = true;
        hideCardAnn();
        return;
      }
      if (typeof ann.expires_at === 'string' && ann.expires_at !== '') {
        var expTs = Date.parse(ann.expires_at);
        if (!isNaN(expTs) && expTs <= Date.now()) {
          bar.hidden = true;
          hideCardAnn();
          return;
        }
      }
      var level = normalizeLevel(ann.level);
      bar.className = 'upd-announce upd-level-' + level;
      clearNode(annText);
      annText.textContent = ann.text;
      currentAnnId = typeof ann.id === 'string' ? ann.id : '';

      cardAnn.className = 'upd-card-ann upd-level-' + level;
      clearNode(cardAnnText);
      cardAnnText.textContent = ann.text;
      cardAnnLabel.textContent = level === 'critical' ? '重要公告' : (level === 'warn' ? '注意公告' : '公告');
      cardAnn.hidden = false;

      if (gateOpen()) {
        bar.hidden = true;
        cardAnn.hidden = true;
        return;
      }
      bar.hidden = false;
    }

    function applyMode(mode) {
      if (mode === 'docker') {
        modeBadge.textContent = 'Docker 版';
        dockerNote.hidden = false;
      } else {
        modeBadge.textContent = '服务器版';
        dockerNote.hidden = true;
      }
    }

    function applyVersionMode(data) {
      if (!data || typeof data !== 'object') return;
      if (typeof data.currentVersion === 'string' && data.currentVersion !== '') {
        curVer.textContent = data.currentVersion;
      }
      applyMode(data.mode);
      if (typeof data.mode === 'string') actionView.mode = data.mode;
      if (typeof data.updateAvailable === 'boolean') actionView.updateAvailable = data.updateAvailable;
      if (data.latestVersion === null || typeof data.latestVersion === 'string') {
        actionView.latestVersion = data.latestVersion || '';
      }
      if (Object.prototype.hasOwnProperty.call(data, 'preparedVersion')) {
        actionView.preparedVersion = (typeof data.preparedVersion === 'string' && data.preparedVersion !== '') ? data.preparedVersion : null;
      }
      if (typeof data.canRollback === 'boolean') actionView.canRollback = data.canRollback;
      clearStepNoteCustom();
      renderActionsState();
    }

    function renderLatestLine(data) {
      if (!data || !data.latestVersion || typeof data.latestVersion !== 'string') {
        latestLine.hidden = true;
        latestVer.textContent = '';
        pkgMeta.textContent = '';
        pkgUrl.hidden = true;
        pkgUrl.textContent = '';
        return;
      }
      latestLine.hidden = false;
      latestVer.textContent = '最新版本 ' + data.latestVersion;
      var metaBits = [];
      if (typeof data.packageSize === 'number' && isFinite(data.packageSize) && data.packageSize > 0) {
        metaBits.push('包大小 ' + (data.packageSize / 1048576).toFixed(2) + ' MB');
      }
      pkgMeta.textContent = metaBits.join(' · ');
      if (typeof data.packageUrl === 'string' && data.packageUrl !== '') {
        pkgUrl.hidden = false;
        pkgUrl.textContent = data.packageUrl;
      } else {
        pkgUrl.hidden = true;
        pkgUrl.textContent = '';
      }
    }

    /* ================= 被动拉取公告 ================= */
    function fetchPassiveAnnouncement(force) {
      if (gateOpen()) {
        bar.hidden = true;
        return;
      }
      var now = Date.now();
      if (!force && lastFetchAt > 0 && (now - lastFetchAt) < 60000) {
        renderAnnouncement(lastAnn);
        return;
      }
      lastFetchAt = now;
      NL.apiRequest('update.php', { query: { action: 'announcement' }, skipAuthRedirect: true }).then(function (data) {
        lastAnn = (data && data.announcement) ? data.announcement : null;
        lastFetchAt = Date.now();
        renderAnnouncement(lastAnn);
      }).catch(function () {
        lastAnn = null;
        bar.hidden = true;
      });
    }

    /* ================= 设置页静默状态刷新 ================= */
    function loadStatusQuietly() {
      if (gateOpen()) return;
      var seq = ++payloadSeq;
      NL.apiRequest('update.php', { query: { action: 'status' }, skipAuthRedirect: true }).then(function (data) {
        if (seq !== payloadSeq) return;
        if (!data || typeof data !== 'object') return;
        applyVersionMode(data);
        renderLatestLine(data);
        if (statusText.textContent === '尚未检查更新' && typeof data.latestVersion === 'string' && data.latestVersion !== '') {
          if (data.updateAvailable === true) {
            statusText.textContent = '发现新版本：' + data.latestVersion;
          } else {
            statusText.textContent = '当前已是最新版本（远端 ' + data.latestVersion + '）';
          }
        }
        if (data.announcement !== undefined) {
          if (data.announcement) {
            lastAnn = data.announcement;
          } else if (lastAnn && data.announcement === null) {
            lastAnn = null;
          }
          renderAnnouncement(data.announcement || null);
        }
      }).catch(function () { /* 静默：设置页状态刷新失败不打扰用户 */ });
    }

    /* ================= 手动检查更新 ================= */
    checkBtn.addEventListener('click', function () {
      if (checking || actionBusy) return;
      checking = true;
      payloadSeq += 1;
      checkBtn.disabled = true;
      checkBtn.setAttribute('aria-busy', 'true');
      setActionButtonsDisabled();
      statusText.textContent = '正在检查更新…';
      NL.apiRequest('update.php', { body: { action: 'check' } }).then(function (data) {
        applyVersionMode(data);
        renderLatestLine(data);
        var hasNew = data && data.updateAvailable === true && typeof data.latestVersion === 'string';
        if (hasNew) {
          var msg = '发现新版本：' + data.latestVersion;
          if (data.cooldown === true) {
            msg += '（冷却期内，显示最近一次结果）';
          }
          statusText.textContent = msg;
        } else if (data && typeof data.latestVersion === 'string' && data.latestVersion !== '') {
          statusText.textContent = '当前已是最新版本（远端 ' + data.latestVersion + '）';
        } else {
          statusText.textContent = '已检查，远端未返回可安装的新版本';
        }
        if (data && data.announcement) {
          lastAnn = data.announcement;
        } else {
          lastAnn = null;
        }
        renderAnnouncement(data && data.announcement ? data.announcement : null);
      }).catch(function (err) {
        var msg = (err && err.message) ? err.message : '检查更新失败，请稍后重试';
        statusText.textContent = msg;
        if (typeof NL.showToast === 'function') NL.showToast(msg);
      }).then(function () {
        checking = false;
        checkBtn.disabled = false;
        checkBtn.setAttribute('aria-busy', 'false');
        setActionButtonsDisabled();
      });
    });

    /* ================= H2 执行按钮：下载准备 / 立即更新 / 回滚 ================= */
    prepareBtn.addEventListener('click', function () {
      if (actionBusy || checking) return;
      actionBusy = true;
      clearStepNoteCustom();
      stepNote.setAttribute('data-custom', '1');
      stepNote.textContent = '正在下载安装包、验证签名并备份原文件…';
      setActionButtonsDisabled();
      NL.apiRequest('update.php', { body: { action: 'prepare' } }).then(function (data) {
        actionView.mode = (data && data.mode) ? data.mode : 'bt';
        actionView.preparedVersion = (data && (data.preparedVersion || data.toVersion)) ? (data.preparedVersion || data.toVersion) : null;
        actionView.updateAvailable = true;
        actionView.latestVersion = actionView.preparedVersion || actionView.latestVersion;
        stepNote.textContent = '准备完成：已下载校验并备份原文件，目标版本 ' + (actionView.preparedVersion || '')
          + '。请点击「立即更新到 ' + (actionView.preparedVersion || '') + '」执行覆盖。';
        renderActionsState();
      }).catch(function (err) {
        if (err && err.cancelled) return;
        var msg = (err && err.message) ? err.message : '下载准备失败，请稍后重试';
        stepNote.textContent = msg;
      }).then(function () {
        actionBusy = false;
        renderActionsState();
      });
    });

    applyBtn.addEventListener('click', function () {
      if (actionBusy || checking) return;
      actionBusy = true;
      clearStepNoteCustom();
      stepNote.setAttribute('data-custom', '1');
      stepNote.textContent = '正在执行更新与自动检查…';
      setActionButtonsDisabled();
      postWithReauth({ action: 'apply' }).then(function (data) {
        actionView.preparedVersion = null;
        actionView.canRollback = true;
        actionView.updateAvailable = false;
        stepNote.textContent = '已更新到 ' + ((data && data.toVersion) ? data.toVersion : '') + '，正在刷新页面…';
        window.setTimeout(function () { window.location.reload(); }, 600);
      }).catch(function (err) {
        if (err && err.cancelled) return;
        var msg = (err && err.message) ? err.message : '更新失败，请稍后重试';
        stepNote.textContent = msg;
        if (err && err.code === 'health_failed') {
          actionView.preparedVersion = null;
        }
        renderActionsState();
      }).then(function () {
        actionBusy = false;
        renderActionsState();
      });
    });

    rollbackBtn.addEventListener('click', function () {
      if (actionBusy || checking) return;
      actionBusy = true;
      clearStepNoteCustom();
      stepNote.setAttribute('data-custom', '1');
      stepNote.textContent = '正在从备份恢复原版本…';
      setActionButtonsDisabled();
      postWithReauth({ action: 'rollback' }).then(function (data) {
        stepNote.textContent = '已回滚到版本 ' + ((data && data.restoredVersion) ? data.restoredVersion : '') + '，正在刷新页面…';
        window.setTimeout(function () { window.location.reload(); }, 600);
      }).catch(function (err) {
        if (err && err.cancelled) return;
        var msg = (err && err.message) ? err.message : '回滚失败，请稍后重试';
        stepNote.textContent = msg;
        renderActionsState();
      }).then(function () {
        actionBusy = false;
        renderActionsState();
      });
    });

    /* ================= 关闭公告（写服务端） ================= */
    annClose.addEventListener('click', function () {
      if (annClose.disabled) return;
      var id = currentAnnId;
      if (!id) {
        bar.hidden = true;
        return;
      }
      annClose.disabled = true;
      NL.apiRequest('update.php', { body: { action: 'dismiss', id: id } }).then(function () {
        bar.hidden = true;
        hideCardAnn();
        currentAnnId = '';
        lastAnn = null;
        annClose.disabled = false;
      }).catch(function () {
        annClose.disabled = false;
        if (typeof NL.showToast === 'function') NL.showToast('关闭公告失败，请稍后重试');
      });
    });

    /* ================= 登录态与页面路由联动 ================= */
    if (loginGate && typeof window.MutationObserver === 'function') {
      var gateObserver = new window.MutationObserver(function () {
        if (loginGate.hidden) {
          lastFetchAt = 0;
          fetchPassiveAnnouncement(true);
        } else {
          clearAnnouncementState();
        }
      });
      gateObserver.observe(loginGate, { attributes: true, attributeFilter: ['hidden'] });
    }

    if (typeof window.MutationObserver === 'function') {
      var pageObserver = new window.MutationObserver(function () {
        if (!accountPage.hidden) loadStatusQuietly();
      });
      pageObserver.observe(accountPage, { attributes: true, attributeFilter: ['hidden'] });
    }

    window.addEventListener('hashchange', function () {
      if (window.location.hash === '#/account' && !accountPage.hidden) {
        loadStatusQuietly();
      }
    });
    window.addEventListener('pagehide', function () { /* 页面隐藏无需额外处理 */ });

    if (loginGate && loginGate.hidden) {
      fetchPassiveAnnouncement();
    } else if (!gateOpen() && !loginGate) {
      fetchPassiveAnnouncement();
    }
    if (!accountPage.hidden) loadStatusQuietly();

    NL.updateCenter = { refresh: loadStatusQuietly, onShow: loadStatusQuietly };
  });
})();
