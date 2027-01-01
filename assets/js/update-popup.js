/* =========================================================
   Nest台账 · update-popup.js
   登录后更新弹窗（K 轮）
   - 登录就绪后异步静默检查（先 GET status 读缓存；缓存缺失或超 900s TTL 才 POST check），
     不阻塞登录与首页渲染；失败一律静默
   - 有新版本或未读公告时弹窗：版本号、包大小、公告标题（按 level 映射）与正文纯文本
   - 「立即更新」在弹窗内走 prepare + apply 分阶段进度（下载中→验签→备份→覆盖→完成），
     完成后自动刷新；失败显示服务端中文错误并支持「重试」「关闭」
   - 关闭弹窗通过 POST popup_dismiss 记住当前版本号 / 公告 id（服务端 app_state），
     同版本同公告下次登录不再弹；新版本或新公告再弹；不写本机存储
   - Docker 模式只显示提示与「稍后再说」，不显示「立即更新」
   - 全部动态内容 textContent；事件全部 addEventListener；无 innerHTML / 内联事件
   ========================================================= */
(function () {
  'use strict';

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function (NL) {
    var loginGate = document.getElementById('loginGate');
    var userChip = document.getElementById('userChip');
    if (!NL || typeof NL.apiRequest !== 'function' || !loginGate || !userChip) {
      if (NL) NL.updatePopup = { refresh: function () {} };
      return;
    }
    if (document.getElementById('updatePopup')) return;

    var CACHE_TTL_SEC = 900;
    var STEP_NAMES = ['下载中', '验签', '备份', '覆盖', '完成'];

    var triggered = false;
    var silentBusy = false;
    var popupMode = 'bt';
    var flowState = 'idle';
    var dismissedState = { version: null, annId: null };
    var shownState = { hasVer: false, hasAnn: false, latestVersion: '', annId: '' };
    var currentData = null;
    var progressTimers = [];

    function make(tag, cls, text) {
      var node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text !== undefined && text !== null) node.textContent = text;
      return node;
    }
    function clearChildren(node) {
      while (node.firstChild) node.removeChild(node.firstChild);
    }
    function clearProgressTimers() {
      for (var i = 0; i < progressTimers.length; i += 1) {
        window.clearTimeout(progressTimers[i]);
      }
      progressTimers = [];
    }
    function formatSize(n) {
      if (typeof n !== 'number' || !isFinite(n) || n <= 0) return '';
      if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
      if (n >= 1024) return (n / 1024).toFixed(1) + ' KB';
      return Math.round(n) + ' B';
    }
    function annTitle(level) {
      if (level === 'critical') return '重要公告';
      if (level === 'warn') return '注意事项';
      return '系统公告';
    }
    function makeCloseIcon() {
      var ns = 'http://www.w3.org/2000/svg';
      var svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.9');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      svg.setAttribute('aria-hidden', 'true');
      var path = document.createElementNS(ns, 'path');
      path.setAttribute('d', 'M6 6l12 12M18 6 6 18');
      svg.appendChild(path);
      return svg;
    }

    /* ================= 弹窗 DOM（模块初始化构建一次，不写进 index.html） ================= */
    var dialog = make('dialog', 'modal modal-update-popup');
    dialog.id = 'updatePopup';
    dialog.setAttribute('aria-labelledby', 'updPopTitle');
    dialog.setAttribute('data-flow', 'idle');

    var head = make('header', 'modal-head');
    var headText = make('div', 'upd-pop-headtext');
    var eyebrow = make('p', 'modal-eyebrow', 'NEST UPDATE');
    var h2 = make('h2', '', '发现新版本');
    h2.id = 'updPopTitle';
    headText.appendChild(eyebrow);
    headText.appendChild(h2);
    var closeBtn = make('button', 'modal-close');
    closeBtn.type = 'button';
    closeBtn.id = 'updPopClose';
    closeBtn.setAttribute('aria-label', '关闭更新弹窗');
    closeBtn.appendChild(makeCloseIcon());
    head.appendChild(headText);
    head.appendChild(closeBtn);
    dialog.appendChild(head);

    var body = make('div', 'modal-body upd-pop-body');

    /* 版本区 */
    var verBlock = make('div', 'upd-pop-block upd-pop-verblock');
    verBlock.id = 'updPopVerBlock';
    var verRow = make('div', 'upd-pop-verrow');
    var verLabel = make('span', 'upd-pop-verlabel', '新版本');
    var verVal = make('strong', 'upd-pop-verval', '');
    verVal.id = 'updPopVer';
    var sizeVal = make('span', 'upd-pop-size', '');
    sizeVal.id = 'updPopSize';
    verRow.appendChild(verLabel);
    verRow.appendChild(verVal);
    verRow.appendChild(sizeVal);
    verBlock.appendChild(verRow);
    var dockerNote = make('p', 'upd-pop-docker', 'Docker 部署不支持容器内覆盖升级。请在宿主机包含 docker-compose.yml 的源码目录更新源码（如 git pull，先导出 MYSQL_ROOT_PASSWORD 与 MYSQL_PASSWORD 环境变量），再执行：docker compose build --pull && docker compose up -d');
    dockerNote.id = 'updPopDockerNote';
    dockerNote.hidden = true;
    verBlock.appendChild(dockerNote);
    body.appendChild(verBlock);

    /* 公告区 */
    var annBlock = make('div', 'upd-pop-block upd-pop-annblock');
    annBlock.id = 'updPopAnnBlock';
    var annTitleEl = make('div', 'upd-pop-anntitle', '系统公告');
    annTitleEl.id = 'updPopAnnTitle';
    var annTextEl = make('p', 'upd-pop-anntext', '');
    annTextEl.id = 'updPopAnnText';
    annBlock.appendChild(annTitleEl);
    annBlock.appendChild(annTextEl);
    body.appendChild(annBlock);

    /* 进度区（点击立即更新后显示） */
    var progressBox = make('div', 'upd-pop-progress');
    progressBox.id = 'updPopProgress';
    progressBox.hidden = true;
    var stepsList = make('ol', 'upd-pop-steps');
    stepsList.id = 'updPopSteps';
    stepsList.setAttribute('aria-label', '更新进度');
    var stepNodes = [];
    for (var si = 0; si < STEP_NAMES.length; si += 1) {
      var li = make('li', 'upd-pop-step');
      li.setAttribute('data-step', String(si + 1));
      var dot = make('span', 'upd-pop-stepdot');
      var stxt = make('span', 'upd-pop-steptext', STEP_NAMES[si]);
      li.appendChild(dot);
      li.appendChild(stxt);
      stepsList.appendChild(li);
      stepNodes.push(li);
    }
    progressBox.appendChild(stepsList);
    var statusEl = make('p', 'upd-pop-status', '');
    statusEl.id = 'updPopStatus';
    statusEl.setAttribute('role', 'status');
    statusEl.setAttribute('aria-live', 'polite');
    progressBox.appendChild(statusEl);
    var errorEl = make('div', 'upd-pop-error', '');
    errorEl.id = 'updPopError';
    errorEl.setAttribute('role', 'alert');
    errorEl.hidden = true;
    progressBox.appendChild(errorEl);
    body.appendChild(progressBox);

    dialog.appendChild(body);

    var foot = make('footer', 'modal-foot upd-pop-foot');
    var footHint = make('span', 'foot-hint', '');
    footHint.id = 'updPopHint';
    var laterBtn = make('button', 'btn btn-outline', '稍后再说');
    laterBtn.type = 'button';
    laterBtn.id = 'updPopLater';
    var retryBtn = make('button', 'btn btn-outline', '重试');
    retryBtn.type = 'button';
    retryBtn.id = 'updPopRetry';
    retryBtn.hidden = true;
    var nowBtn = make('button', 'btn btn-primary', '立即更新');
    nowBtn.type = 'button';
    nowBtn.id = 'updPopNow';
    foot.appendChild(footHint);
    foot.appendChild(laterBtn);
    foot.appendChild(retryBtn);
    foot.appendChild(nowBtn);
    dialog.appendChild(foot);

    document.body.appendChild(dialog);

    /* ================= 阶段与弹窗显示 ================= */
    function resetSteps() {
      for (var i = 0; i < stepNodes.length; i += 1) {
        stepNodes[i].classList.remove('is-active', 'is-done');
        stepNodes[i].removeAttribute('aria-current');
      }
    }
    function markStepDone(n) {
      var node = stepNodes[n - 1];
      if (!node) return;
      node.classList.remove('is-active');
      node.classList.add('is-done');
      node.removeAttribute('aria-current');
    }
    function setStepActive(n) {
      for (var i = 0; i < stepNodes.length; i += 1) {
        if (i + 1 < n && !stepNodes[i].classList.contains('is-done')) {
          stepNodes[i].classList.add('is-done');
          stepNodes[i].classList.remove('is-active');
        }
      }
      var cur = stepNodes[n - 1];
      if (!cur) return;
      cur.classList.add('is-active');
      cur.setAttribute('aria-current', 'step');
    }
    function setFlow(state) {
      flowState = state;
      dialog.setAttribute('data-flow', state);
    }

    function renderIdleButtons() {
      var canUpdate = popupMode === 'bt' && shownState.hasVer;
      nowBtn.hidden = !canUpdate;
      nowBtn.disabled = false;
      retryBtn.hidden = true;
      retryBtn.disabled = false;
      laterBtn.hidden = false;
      laterBtn.disabled = false;
      closeBtn.disabled = false;
    }

    function resetProgressView() {
      clearProgressTimers();
      resetSteps();
      statusEl.textContent = '';
      errorEl.textContent = '';
      errorEl.hidden = true;
      progressBox.hidden = true;
    }

    function renderPopup(data, hasVer, hasAnn) {
      currentData = data;
      popupMode = data.mode === 'docker' ? 'docker' : 'bt';
      shownState = {
        hasVer: hasVer,
        hasAnn: hasAnn,
        latestVersion: hasVer ? data.latestVersion : '',
        annId: hasAnn ? data.announcement.id : ''
      };

      h2.textContent = (hasVer && hasAnn) ? '发现新版本与公告' : (hasVer ? '发现新版本' : '有新公告');
      eyebrow.textContent = hasVer ? 'NEST UPDATE' : 'NEST NOTICE';

      verBlock.hidden = !hasVer;
      if (hasVer) {
        verVal.textContent = data.latestVersion || '';
        var sizeTxt = formatSize(data.packageSize);
        sizeVal.textContent = sizeTxt ? ('安装包 ' + sizeTxt) : '';
        sizeVal.hidden = sizeTxt === '';
        dockerNote.hidden = popupMode !== 'docker';
      } else {
        verVal.textContent = '';
        sizeVal.textContent = '';
        dockerNote.hidden = true;
      }

      annBlock.hidden = !hasAnn;
      if (hasAnn) {
        var ann = data.announcement;
        annTitleEl.textContent = annTitle(ann.level);
        annBlock.className = 'upd-pop-block upd-pop-annblock upd-ann-level-' + (ann.level === 'critical' || ann.level === 'warn' ? ann.level : 'info');
        annTextEl.textContent = ann.text || '';
      } else {
        annTitleEl.textContent = '';
        annTextEl.textContent = '';
        annBlock.className = 'upd-pop-block upd-pop-annblock';
      }

      footHint.textContent = '';
      resetProgressView();
      setFlow('idle');
      renderIdleButtons();
      if (!dialog.open) {
        try { dialog.showModal(); } catch (e) { dialog.setAttribute('open', ''); }
      }
    }

    /* ================= 关闭与关闭记忆 ================= */
    function sendDismiss() {
      var payload = {
        action: 'popup_dismiss',
        version: shownState.hasVer ? shownState.latestVersion : (dismissedState.version || ''),
        annId: shownState.hasAnn ? shownState.annId : (dismissedState.annId || '')
      };
      dismissedState = {
        version: payload.version || null,
        annId: payload.annId || null
      };
      NL.apiRequest('update.php', { body: payload, skipAuthRedirect: true }).catch(function () {
        /* 静默：写入失败不影响本次关闭，下次登录可能再次提示 */
      });
    }
    function closePopupHard() {
      clearProgressTimers();
      if (dialog.open) {
        try { dialog.close(); } catch (e) { dialog.removeAttribute('open'); }
      }
      setFlow('idle');
    }
    function closeByUser() {
      if (flowState === 'preparing' || flowState === 'applying') return;
      sendDismiss();
      closePopupHard();
    }

    /* ================= 弹窗内更新流程：prepare → apply ================= */
    function applyWithReauth() {
      return NL.apiRequest('update.php', { body: { action: 'apply' }, skipAuthRedirect: true }).catch(function (err) {
        if (err && err.code === 'reauth_required' && typeof window.requestReauth === 'function') {
          return window.requestReauth().then(function () {
            return NL.apiRequest('update.php', { body: { action: 'apply' }, skipAuthRedirect: true });
          });
        }
        throw err;
      });
    }

    function showFlowError(err) {
      clearProgressTimers();
      if (err && err.cancelled) {
        setFlow('idle');
        statusEl.textContent = '已取消验证，未执行覆盖。';
        errorEl.hidden = true;
        renderIdleButtons();
        return;
      }
      setFlow('error');
      var msg = (err && err.message) ? err.message : '更新失败，请稍后重试';
      errorEl.textContent = msg;
      errorEl.hidden = false;
      statusEl.textContent = '更新未完成';
      nowBtn.hidden = true;
      retryBtn.hidden = false;
      retryBtn.disabled = false;
      laterBtn.hidden = false;
      laterBtn.disabled = false;
      closeBtn.disabled = false;
    }

    function startUpdateFlow() {
      if (!currentData || popupMode !== 'bt' || !shownState.hasVer) return;
      if (flowState === 'preparing' || flowState === 'applying') return;
      resetProgressView();
      progressBox.hidden = false;
      setFlow('preparing');
      nowBtn.hidden = true;
      retryBtn.hidden = true;
      laterBtn.disabled = true;
      closeBtn.disabled = true;

      setStepActive(1);
      statusEl.textContent = '正在下载更新包…';
      /* 服务端 prepare 为单次同步请求（下载→验签→备份一次完成），按步骤文案顺序提示，不伪造百分比 */
      progressTimers.push(window.setTimeout(function () {
        if (flowState === 'preparing') {
          setStepActive(2);
          statusEl.textContent = '正在校验安装包签名与哈希…';
        }
      }, 700));
      progressTimers.push(window.setTimeout(function () {
        if (flowState === 'preparing') {
          setStepActive(3);
          statusEl.textContent = '正在备份原文件并暂存更新内容…';
        }
      }, 1400));

      NL.apiRequest('update.php', { body: { action: 'prepare' }, skipAuthRedirect: true })
        .then(function () {
          clearProgressTimers();
          markStepDone(1);
          markStepDone(2);
          markStepDone(3);
          setFlow('applying');
          setStepActive(4);
          statusEl.textContent = '正在覆盖文件并执行健康检查…';
          return applyWithReauth();
        })
        .then(function (data) {
          clearProgressTimers();
          setFlow('done');
          markStepDone(4);
          setStepActive(5);
          var toVer = (data && typeof data.toVersion === 'string') ? data.toVersion : '';
          markStepDone(5);
          statusEl.textContent = '已更新到 ' + (toVer || '新版本') + '，正在刷新页面…';
          nowBtn.hidden = true;
          retryBtn.hidden = true;
          laterBtn.hidden = true;
          closeBtn.disabled = true;
          progressTimers.push(window.setTimeout(function () { window.location.reload(); }, 800));
        })
        .catch(function (err) {
          showFlowError(err);
        });
    }

    /* ================= 事件 ================= */
    closeBtn.addEventListener('click', closeByUser);
    laterBtn.addEventListener('click', closeByUser);
    nowBtn.addEventListener('click', startUpdateFlow);
    retryBtn.addEventListener('click', startUpdateFlow);

    dialog.addEventListener('cancel', function (event) {
      if (flowState === 'preparing' || flowState === 'applying' || flowState === 'done') {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      closeByUser();
    });
    dialog.addEventListener('click', function (event) {
      if (event.target !== dialog) return;
      var rect = dialog.getBoundingClientRect();
      if (event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom) return;
      if (flowState === 'preparing' || flowState === 'applying' || flowState === 'done') return;
      closeByUser();
    });
    dialog.addEventListener('close', function () {
      if (flowState === 'preparing' || flowState === 'applying') {
        /* 程序性关闭（如登出）时清理定时器，避免残留 */
        clearProgressTimers();
      }
      setFlow('idle');
    });

    /* ================= 登录态检测与静默检查 ================= */
    function isAuthedReady() {
      return !!(loginGate && loginGate.hidden === true && userChip && userChip.textContent.trim() !== ''
        && !document.body.classList.contains('is-locked'));
    }

    function maybeShowPopup(data) {
      if (!data || dialog.open) return;
      var dis = (data.popupDismissed && typeof data.popupDismissed === 'object') ? data.popupDismissed : {};
      dismissedState = {
        version: (typeof dis.version === 'string' && dis.version !== '') ? dis.version : null,
        annId: (typeof dis.annId === 'string' && dis.annId !== '') ? dis.annId : null
      };
      var hasVer = data.updateAvailable === true
        && typeof data.latestVersion === 'string' && data.latestVersion !== ''
        && data.latestVersion !== dismissedState.version;
      var hasAnn = !!(data.announcement && typeof data.announcement.id === 'string' && data.announcement.id !== ''
        && data.announcement.id !== dismissedState.annId);
      if (!hasVer && !hasAnn) return;
      renderPopup(data, hasVer, hasAnn);
    }

    function runSilentCheck() {
      if (silentBusy || !isAuthedReady()) return;
      silentBusy = true;
      NL.apiRequest('update.php', { query: { action: 'status' }, skipAuthRedirect: true })
        .then(function (statusData) {
          if (!isAuthedReady()) return null;
          if (!statusData || typeof statusData !== 'object') return null;
          var canCheck = statusData.sourceConfigured === true && statusData.sodiumAvailable === true;
          var fetchedAt = (typeof statusData.checkedAt === 'number') ? statusData.checkedAt : 0;
          var nowSec = Math.floor(Date.now() / 1000);
          var stale = statusData.cached !== true || !fetchedAt || (nowSec - fetchedAt > CACHE_TTL_SEC);
          if (!canCheck || !stale) return statusData;
          return NL.apiRequest('update.php', { body: { action: 'check' }, skipAuthRedirect: true })
            .then(function (checkData) {
              return (checkData && typeof checkData === 'object') ? checkData : statusData;
            })
            .catch(function () {
              /* 静默：后台检查失败沿用本地缓存结果 */
              return statusData;
            });
        })
        .then(function (finalData) {
          silentBusy = false;
          if (!finalData || !isAuthedReady()) return;
          maybeShowPopup(finalData);
        })
        .catch(function () {
          silentBusy = false;
        });
    }

    function onAuthChange() {
      if (isAuthedReady()) {
        if (!triggered) {
          triggered = true;
          window.setTimeout(runSilentCheck, 0);
        }
        return;
      }
      triggered = false;
      silentBusy = false;
      if (dialog.open && flowState !== 'preparing' && flowState !== 'applying') {
        /* 登出/会话失效时直接收起弹窗，不写关闭记忆 */
        closePopupHard();
      }
    }

    if (typeof window.MutationObserver === 'function') {
      new window.MutationObserver(onAuthChange).observe(userChip, { childList: true, characterData: true, subtree: true });
      new window.MutationObserver(onAuthChange).observe(loginGate, { attributes: true, attributeFilter: ['hidden'] });
      new window.MutationObserver(onAuthChange).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }
    window.addEventListener('pageshow', function () { window.setTimeout(onAuthChange, 0); });
    window.setTimeout(onAuthChange, 0);

    NL.updatePopup = { refresh: runSilentCheck };
  });
})();
