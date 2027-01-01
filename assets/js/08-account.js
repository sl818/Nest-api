/* =========================================================
   Nest台账 · 08-account.js
   （由 index.html 拆分；登录闸门、账号、密钥工具、本地数据迁移）
   ========================================================= */
'use strict';

  /* =======================================================
     登录闸门、账号与密钥工具
     ======================================================= */
  /* 展示版本号（来自 01-config.js APP_VERSION），避免 HTML 与常量两处维护 */
  (function () {
    const versionText = document.getElementById('appVersionText');
    const versionBadge = document.getElementById('appVersionBadge');
    if (versionText) versionText.textContent = APP_VERSION;
    if (versionBadge) versionBadge.title = '当前部署版本 ' + APP_VERSION;
    if (loginVer) loginVer.textContent = APP_VERSION;
  })();
  function setAppInert(flag) {
    document.querySelectorAll('.side, .topbar, .content').forEach(function (el) {
      if ('inert' in el) el.inert = !!flag;
    });
  }
  /* 登录弹窗动效（O4）：密码眼睛揭开 / 收回 520ms、提交文字 / 转圈 / 勾 300ms 固定尺寸 */
  let loginBusy = false;
  let loginRevealTimer = null;
  let loginShakeTimer = null;
  let loginMascotBound = false;
  const LOGIN_SUCCESS_HOLD_MS = 480;
  function loginPrefersReducedMotion() {
    try {
      return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) { return false; }
  }
  function clearLoginReveal() {
    if (loginRevealTimer) { clearTimeout(loginRevealTimer); loginRevealTimer = null; }
    if (loginPassField) loginPassField.classList.remove('is-revealing');
  }
  /* 密码圆点层：仅按长度生成掩码圆点，不保存、不复制密码明文 */
  function syncLoginPassDots() {
    if (!loginPassDots || !loginPass) return;
    var n = loginPass.value.length;
    loginPassDots.textContent = n ? new Array(Math.min(n, 40) + 1).join('•') : '';
  }
  /* 错误提示轻抖（减少动态时不播放） */
  function shakeLoginCard() {
    if (!loginCard || loginPrefersReducedMotion()) return;
    loginCard.classList.remove('is-shake');
    void loginCard.offsetWidth;
    loginCard.classList.add('is-shake');
    if (loginShakeTimer) clearTimeout(loginShakeTimer);
    loginShakeTimer = setTimeout(function () { loginCard.classList.remove('is-shake'); }, 420);
  }
  /* 角色插画（珊瑚云朵）：视线跟随指针；减少动态时停止并归位 */
  function loginMascotReset() {
    if (!loginMascot) return;
    loginMascot.style.setProperty('--mx', '0px');
    loginMascot.style.setProperty('--my', '0px');
  }
  function loginMascotTrack(event) {
    if (!loginMascot || loginPrefersReducedMotion()) return;
    var r = loginMascot.getBoundingClientRect();
    if (!r.width || !r.height) return;
    var dx = event.clientX - (r.left + r.width / 2);
    var dy = event.clientY - (r.top + r.height / 2);
    var dist = Math.sqrt(dx * dx + dy * dy) || 1;
    var k = Math.min(1, dist / 240);
    loginMascot.style.setProperty('--mx', (dx / dist * 2.8 * k).toFixed(2) + 'px');
    loginMascot.style.setProperty('--my', (dy / dist * 2.0 * k).toFixed(2) + 'px');
  }
  if (loginMascot && !loginMascotBound) {
    loginMascotBound = true;
    window.addEventListener('pointermove', loginMascotTrack, { passive: true });
    try {
      var loginReduceMq = window.matchMedia('(prefers-reduced-motion: reduce)');
      if (loginReduceMq.addEventListener) loginReduceMq.addEventListener('change', function () { if (loginPrefersReducedMotion()) loginMascotReset(); });
    } catch (e) { /* 监听失败不影响登录 */ }
  }
  if (loginPass) loginPass.addEventListener('input', syncLoginPassDots);
  /* 复位密码为遮罩态（不改输入值）；提交开始 / 成功隐藏 / 闸门显隐 / 弹窗关闭时调用 */
  function resetLoginPassVisibility() {
    clearLoginReveal();
    if (loginPass && loginPass.type !== 'password') loginPass.type = 'password';
    if (loginPassToggle) {
      loginPassToggle.classList.remove('is-on');
      loginPassToggle.setAttribute('aria-pressed', 'false');
      loginPassToggle.setAttribute('aria-label', '显示密码');
      loginPassToggle.setAttribute('title', '显示密码');
    }
    if (loginMascot) loginMascot.classList.remove('is-closed');
  }
  function resetLoginSubmit() {
    if (!loginSubmit) return;
    loginSubmit.disabled = false;
    loginSubmit.classList.remove('is-busy');
    loginSubmit.classList.remove('is-success');
    loginSubmit.setAttribute('aria-busy', 'false');
    if (loginMascot) loginMascot.classList.remove('is-happy');
  }
  function readLoginPassSelection() {
    try {
      return {
        start: loginPass.selectionStart,
        end: loginPass.selectionEnd,
        dir: loginPass.selectionDirection || 'none'
      };
    } catch (e) {
      const len = (loginPass.value || '').length;
      return { start: len, end: len, dir: 'none' };
    }
  }
  function restoreLoginPassSelection(sel) {
    try { loginPass.focus({ preventScroll: true }); } catch (e) { try { loginPass.focus(); } catch (e2) { /* 忽略 */ } }
    if (!sel) return;
    const len = (loginPass.value || '').length;
    let start = typeof sel.start === 'number' ? Math.min(Math.max(sel.start, 0), len) : len;
    let end = typeof sel.end === 'number' ? Math.min(Math.max(sel.end, 0), len) : len;
    if (start > end) { const tmp = start; start = end; end = tmp; }
    try {
      if (typeof loginPass.setSelectionRange === 'function') {
        loginPass.setSelectionRange(start, end, sel.dir || 'none');
      }
    } catch (e) { /* 忽略 */ }
  }
  function toggleLoginPassVisibility() {
    if (!loginPass || !loginPassToggle) return;
    const show = loginPass.type === 'password';
    const sel = readLoginPassSelection();
    if (show) {
      syncLoginPassDots();
      loginPass.type = 'text';
      if (!loginPrefersReducedMotion() && loginPassField) {
        loginPassField.classList.remove('is-revealing');
        /* 强制重排以便快速反复切换时重新播放揭开动画 */
        void loginPassField.offsetWidth;
        loginPassField.classList.add('is-revealing');
        if (loginRevealTimer) clearTimeout(loginRevealTimer);
        loginRevealTimer = setTimeout(clearLoginReveal, 620);
      } else {
        clearLoginReveal();
      }
    } else {
      clearLoginReveal();
      loginPass.type = 'password';
    }
    loginPassToggle.classList.toggle('is-on', show);
    loginPassToggle.setAttribute('aria-pressed', show ? 'true' : 'false');
    const label = show ? '隐藏密码' : '显示密码';
    loginPassToggle.setAttribute('aria-label', label);
    loginPassToggle.setAttribute('title', label);
    if (loginMascot) loginMascot.classList.toggle('is-closed', show);
    restoreLoginPassSelection(sel);
  }
  function showLoginGate(message, showSetupHint) {
    if (!loginGate) return;
    loginGate.hidden = false;
    document.body.classList.add('is-locked');
    setAppInert(true);
    resetLoginPassVisibility();
    resetLoginSubmit();
    loginBusy = false;
    if (loginFoot) loginFoot.hidden = !showSetupHint;
    if (loginError) {
      loginError.hidden = !message;
      loginError.textContent = message || '';
    }
    if (message) shakeLoginCard();
    setTimeout(function () { if (loginUser) loginUser.focus({ preventScroll: true }); }, 30);
    /* 落地页模块接管：过期 / 未初始化 / 连接失败时自动弹登录框；普通未登录只展示官网 */
    if (window.NestLedgerLanding && typeof window.NestLedgerLanding.onGateShown === 'function') {
      window.NestLedgerLanding.onGateShown(!!message, !!showSetupHint);
    }
  }
  function hideLoginGate() {
    if (loginGate) loginGate.hidden = true;
    document.body.classList.remove('is-locked');
    setAppInert(false);
    resetLoginPassVisibility();
    resetLoginSubmit();
    loginBusy = false;
    if (loginPass) loginPass.value = '';
    syncLoginPassDots();
    loginMascotReset();
    if (loginError) loginError.hidden = true;
    if (userChip && currentUser) userChip.textContent = currentUser.username;
    if (window.NestLedgerLanding && typeof window.NestLedgerLanding.onGateHidden === 'function') {
      window.NestLedgerLanding.onGateHidden();
    }
  }
  if (loginPassField) {
    loginPassField.addEventListener('animationend', function (event) {
      if (event.animationName === 'loginPassReveal') clearLoginReveal();
    });
  }
  if (loginPassToggle && loginPass) {
    /* 按下眼睛不抢走密码框焦点，保持光标与选区 */
    loginPassToggle.addEventListener('mousedown', function (event) { event.preventDefault(); });
    loginPassToggle.addEventListener('click', toggleLoginPassVisibility);
  }
  if (loginForm) {
    loginForm.addEventListener('submit', function (event) {
      event.preventDefault();
      if (loginBusy) return;
      /* 提交开始（含校验失败与真实请求）先把密码复位为遮罩态，不改输入值 */
      resetLoginPassVisibility();
      const username = loginUser.value.trim();
      const password = loginPass.value;
      if (!username || !password) {
        resetLoginSubmit();
        loginError.hidden = false;
        loginError.textContent = '请输入用户名和密码';
        shakeLoginCard();
        return;
      }
      loginBusy = true;
      loginError.hidden = true;
      loginError.textContent = '';
      loginSubmit.disabled = true;
      loginSubmit.setAttribute('aria-busy', 'true');
      loginSubmit.classList.remove('is-success');
      loginSubmit.classList.add('is-busy');
      apiRequest('auth.php', { body: { action: 'login', username: username, password: password }, skipAuthRedirect: true })
        .then(function (data) {
          csrfToken = data.csrf || '';
          currentUser = data.user || null;
          return loadFromServer();
        })
        .then(function () {
          /* 成功：先切勾并保持 ≥400ms，再渲染并隐藏登录闸门 */
          loginSubmit.classList.remove('is-busy');
          loginSubmit.classList.add('is-success');
          loginSubmit.setAttribute('aria-busy', 'false');
          if (loginMascot) loginMascot.classList.add('is-happy');
          setTimeout(function () {
            loginBusy = false;
            resetLoginSubmit();
            renderAll();
            hideLoginGate();
            setSyncState('ok');
            /* 重新登录成功后恢复 401 时保留的记录表单草稿（仅在草稿存在且未过期时生效） */
            if (window.NestLedgerFormDraft && typeof window.NestLedgerFormDraft.restoreAfterLogin === 'function') {
              try { window.NestLedgerFormDraft.restoreAfterLogin(); } catch (e) { /* 草稿模块异常不影响登录 */ }
            }
            maybeOfferLocalMigration();
          }, LOGIN_SUCCESS_HOLD_MS);
        }, function (err) {
          /* 失败原位提示并保留用户名与密码输入值（密码保持遮罩态） */
          loginBusy = false;
          resetLoginSubmit();
          resetLoginPassVisibility();
          loginError.hidden = false;
          loginError.textContent = (err && err.message) || '登录失败';
          shakeLoginCard();
        });
    });
  }
  /* 落地页登录弹窗关闭（不冒泡，需捕获阶段）后复位密码为遮罩态，重新打开默认仍是遮罩 */
  document.addEventListener('close', function (event) {
    if (event.target && event.target.id === 'landingLogin') resetLoginPassVisibility();
  }, true);

  if (logoutBtn) {
    logoutBtn.addEventListener('click', function () {
      apiRequest('auth.php', { body: { action: 'logout' } }).catch(function () {
        if (typeof showToast === 'function') showToast('退出登录请求失败，服务器会话可能仍有效，请重试', 'error');
      }).finally(function () {
        currentUser = null;
        csrfToken = '';
        state.records = [];
        revealedKeys.clear();
        revealedPlain.clear();
        renderAll();
        showLoginGate('');
      });
    });
  }
  if (passwordBtn && passwordForm) {
    passwordBtn.addEventListener('click', function () {
      passwordForm.reset();
      passwordError.hidden = true;
      openDialog(passwordDialog);
    });
    passwordForm.addEventListener('submit', function (event) {
      event.preventDefault();
      const next = passwordNext.value;
      if (next.length < 10) {
        passwordError.hidden = false;
        passwordError.textContent = '新密码至少 10 位';
        return;
      }
      const nextBytes = typeof TextEncoder !== 'undefined'
        ? new TextEncoder().encode(next).length
        : encodeURIComponent(next).replace(/%[0-9A-F]{2}/g, 'x').length;
      if (nextBytes > 72) {
        passwordError.hidden = false;
        passwordError.textContent = '新密码不能超过 72 字节（bcrypt 只校验前 72 字节；中文字符按 3 字节计）';
        return;
      }
      if (next !== passwordConfirm.value) {
        passwordError.hidden = false;
        passwordError.textContent = '两次输入的新密码不一致';
        return;
      }
      apiRequest('auth.php', { body: { action: 'password', current: passwordCurrent.value, next: next } })
        .then(function (data) {
          if (data.csrf) csrfToken = data.csrf;
          closeDialog(passwordDialog);
          showToast('密码已更新，其他设备需重新登录', 'success');
        })
        .catch(function (err) {
          passwordError.hidden = false;
          passwordError.textContent = err.message || '修改失败';
        });
    });
  }

  /* =======================================================
     再验证弹窗：敏感操作前重新输入当前登录密码
     ======================================================= */
  let reauthAwaiting = null;
  let reauthSubmitting = false;

  function finishReauthCancelled() {
    const cur = reauthAwaiting;
    if (!cur || cur.done) return;
    cur.done = true;
    reauthAwaiting = null;
    const err = new Error('已取消再验证');
    err.cancelled = true;
    cur.reject(err);
  }

  /* 返回 Promise：成功 resolve(true)；取消（按钮 / Esc / 点遮罩）reject 带 cancelled:true 的 Error */
  function requestReauth() {
    if (!reauthDialog || !reauthForm || !reauthInput || !reauthSubmit) {
      return Promise.reject(new Error('缺少再验证弹窗'));
    }
    if (reauthAwaiting) return reauthAwaiting.promise;
    reauthForm.reset();
    reauthInput.type = 'password';
    reauthInput.disabled = false;
    reauthError.hidden = true;
    reauthError.textContent = '';
    reauthSubmit.disabled = reauthSubmitting;
    let resolveFn;
    let rejectFn;
    const promise = new Promise(function (resolve, reject) {
      resolveFn = resolve;
      rejectFn = reject;
    });
    reauthAwaiting = { promise: promise, resolve: resolveFn, reject: rejectFn, done: false };
    openDialog(reauthDialog);
    setTimeout(function () {
      if (reauthDialog.open && document.activeElement !== reauthInput) {
        try { reauthInput.focus({ preventScroll: true }); } catch (e) { reauthInput.focus(); }
      }
    }, 30);
    return promise;
  }

  if (reauthDialog) {
    /* 任何关闭方式（取消按钮 / Esc / 点遮罩 / 401 清理）统一在这里取消等待中的 Promise */
    reauthDialog.addEventListener('close', function () {
      finishReauthCancelled();
    });
    if (reauthForm) {
      reauthForm.addEventListener('submit', function (event) {
        event.preventDefault();
        const cur = reauthAwaiting;
        if (!cur || cur.done || reauthSubmitting) return;
        const password = reauthInput.value;
        if (!password) {
          reauthError.hidden = false;
          reauthError.textContent = '请输入当前登录密码';
          return;
        }
        reauthSubmitting = true;
        reauthSubmit.disabled = true;
        reauthError.hidden = true;
        reauthError.textContent = '';
        apiRequest('auth.php', { body: { action: 'reauth', password: password }, skipAuthRedirect: true })
          .then(function () {
            reauthSubmitting = false;
            reauthSubmit.disabled = false;
            reauthInput.value = '';
            const waiting = reauthAwaiting;
            if (waiting && !waiting.done) {
              waiting.done = true;
              reauthAwaiting = null;
              waiting.resolve(true);
            }
            closeDialog(reauthDialog);
          })
          .catch(function (err) {
            reauthSubmitting = false;
            reauthSubmit.disabled = false;
            reauthInput.value = '';
            if (err && err.status === 401) {
              /* 会话已失效：按取消处理并转入登录闸门，不显示在弹窗里 */
              finishReauthCancelled();
              closeDialog(reauthDialog);
              handleUnauthorized();
              return;
            }
            if (!reauthAwaiting || !reauthDialog.open) return;
            reauthError.hidden = false;
            reauthError.textContent = (err && err.message) || '验证失败，请重试';
            try { reauthInput.focus({ preventScroll: true }); } catch (e) { reauthInput.focus(); }
          });
      });
    }
  }

  function setKeyTools(isEdit, hasSavedKey) {
    if (!apiKeyTools) return;
    const show = isEdit && !!hasSavedKey;
    apiKeyTools.hidden = !show;
    if (!show) {
      clearKeyOnSave = false;
      apiKeyInput.disabled = false;
      apiKeyInput.placeholder = 'sk-...';
      return;
    }
    apiKeyNote.textContent = clearKeyOnSave ? '保存后将清除已保存的密钥' : '已保存密钥 · 留空表示不修改';
    apiKeyInput.placeholder = clearKeyOnSave ? '保存后将清除已保存的密钥' : '留空表示保持已保存的密钥';
    apiKeyInput.disabled = clearKeyOnSave;
    clearKeyBtn.textContent = clearKeyOnSave ? '取消清除' : '清除已保存密钥';
  }
  if (loadKeyBtn) {
    loadKeyBtn.addEventListener('click', function () {
      const id = recordIdInput.value;
      if (!id) return;
      loadKeyBtn.disabled = true;
      fetchPlainKey(id)
        .then(function (plain) {
          apiKeyInput.value = plain;
          apiKeyInput.type = 'text';
          formEyeShow.hidden = true;
          formEyeHide.hidden = false;
          updateDirtyHint();
          showToast('已载入当前密钥，保存后生效', 'info');
        })
        .catch(function (err) {
          if (err && err.cancelled) return;
          showToast('载入密钥失败：' + err.message, 'error');
        })
        .finally(function () { loadKeyBtn.disabled = false; });
    });
  }
  if (clearKeyBtn) {
    clearKeyBtn.addEventListener('click', function () {
      const record = state.records.find(function (r) { return r.id === recordIdInput.value; });
      clearKeyOnSave = !clearKeyOnSave;
      if (clearKeyOnSave) apiKeyInput.value = '';
      setKeyTools(true, record ? record.hasKey : false);
      updateDirtyHint();
    });
  }

  /* 一次性迁移：把本机浏览器里的旧台账导入服务器 */
  function maybeOfferLocalMigration() {
    let raw = null;
    try { raw = window.localStorage.getItem(STORAGE_KEY); } catch (e) { return; }
    if (!raw) return;
    let list = null;
    try {
      const data = JSON.parse(raw);
      list = Array.isArray(data) ? data : (data && Array.isArray(data.records) ? data.records : null);
    } catch (e) { return; }
    if (!list || !list.length) return;
    if (state.records.length > 0) {
      showToast('本机浏览器仍有旧的本地台账（' + list.length + ' 条），服务器已有数据，未自动导入', 'info');
      return;
    }
    const ok = window.confirm('检测到本机浏览器中有 ' + list.length + ' 条旧的本地台账记录。\n\n是否导入到服务器？选择「取消」则不导入（页面不再使用本地数据）。');
    if (!ok) {
      showToast('未导入本机旧数据；如需清理可在浏览器设置中清除站点数据', 'info');
      return;
    }
    const used = new Set(state.records.map(function (r) { return r.id; }));
    const records = [];
    list.forEach(function (item) {
      const rec = normalizeRecord(item, { usedIds: used, keepSample: true });
      if (rec) records.push(rec);
    });
    if (!records.length) {
      showToast('本机旧数据格式无法识别，未导入', 'error');
      return;
    }
    setSyncState('busy');
    apiRequest('backup.php', { body: { action: 'import', mode: 'merge', records: records } })
      .then(function () {
        try { window.localStorage.removeItem(STORAGE_KEY); } catch (e) { /* 忽略 */ }
        return loadFromServer();
      })
      .then(function () {
        renderAll();
        setSyncState('ok');
        showToast('已导入 ' + records.length + ' 条本机记录到服务器，并清除本机副本', 'success');
      })
      .catch(function (err) {
        setSyncState('error');
        showToast('导入本机数据失败：' + err.message, 'error');
      });
  }
