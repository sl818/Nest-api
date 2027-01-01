/* =========================================================
   Nest台账 · 04-state.js
   （由 index.html 拆分；状态与云端 API 客户端）
   ========================================================= */
'use strict';

  /* =======================================================
     State & persistence
     ======================================================= */
  const state = {
    records: [],
    lastExportAt: null,
    view: 'card',
    theme: 'system'
  };
  const filters = {
    category: 'all',
    status: 'all',
    query: '',
    sort: 'default',
    pinned: false,
    kpi: '',
    tag: ''
  };
  const revealedKeys = new Set();
  const revealedPlain = new Map(); /* id -> 明文密钥，仅存在于内存，隐藏或退出即丢弃 */
  let syncState = 'ok'; /* ok | busy | error */
  let pendingImport = null;
  let pendingDeleteId = null;
  let toastTimer = null;
  let searchDebounce = 0;
  let selectedModels = [];
  let formInitialSnapshot = '';
  let lastDirtyToastAt = 0;
  let currentOfficialServiceId = '';
  let officialFallbackModels = [];
  let lastAutoEndpoint = '';

  /* =======================================================
     云端 API 客户端（记录与 API 密钥全部保存在服务器）
     ======================================================= */
  const API_BASE = 'api/';
  let csrfToken = '';
  let currentUser = null;
  let clearKeyOnSave = false;

  function setSyncState(next) {
    if (syncState === next) return;
    syncState = next;
    renderFooter();
  }

  async function apiRequest(file, options) {
    const opts = options || {};
    const method = opts.body ? 'POST' : 'GET';
    const headers = { 'Accept': 'application/json' };
    let body;
    if (opts.body) {
      headers['Content-Type'] = 'application/json';
      headers['X-CSRF-Token'] = csrfToken;
      body = JSON.stringify(opts.body);
    }
    let url = API_BASE + file;
    if (opts.query) {
      const qs = new URLSearchParams(opts.query).toString();
      if (qs) url += (url.indexOf('?') === -1 ? '?' : '&') + qs;
    }
    let res;
    try {
      res = await fetch(url, { method: method, headers: headers, body: body, credentials: 'same-origin', cache: 'no-store' });
    } catch (e) {
      const err = new Error('无法连接服务器，请检查网络或服务状态');
      err.status = 0;
      throw err;
    }
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok || !data || data.ok === false) {
      const err = new Error((data && data.error) || ('请求失败（HTTP ' + res.status + '）'));
      err.status = res.status;
      err.code = data && data.code;
      if (res.status === 401 && !opts.skipAuthRedirect) handleUnauthorized();
      throw err;
    }
    return data;
  }

  function handleUnauthorized() {
    /* 401 先保存记录表单草稿（仅在记录弹窗打开且有未保存修改时生效；模块缺失则照旧行为） */
    if (window.NestLedgerFormDraft && typeof window.NestLedgerFormDraft.captureOnUnauthorized === 'function') {
      try { window.NestLedgerFormDraft.captureOnUnauthorized(); } catch (e) { /* 草稿模块异常不影响 401 处理 */ }
    }
    currentUser = null;
    csrfToken = '';
    state.records = [];
    revealedKeys.clear();
    revealedPlain.clear();
    [recordDialog, importDialog, exportDialog, unlockDialog, confirmDialog, reauthDialog].forEach(function (d) { if (d) closeDialog(d); });
    if (!document.querySelector('dialog[open]')) document.body.classList.remove('modal-open');
    renderAll();
    showLoginGate('登录已过期，请重新登录');
  }

  function applyServerRecords(list) {
    state.records = (list || []).map(function (r) {
      return Object.assign({}, r, { apiKey: '' });
    });
    revealedKeys.clear();
    revealedPlain.clear();
  }

  async function loadFromServer() {
    const data = await apiRequest('records.php');
    applyServerRecords(data.records);
    const meta = data.meta || {};
    state.view = meta.view === 'table' ? 'table' : 'card';
    state.theme = meta.theme === 'light' || meta.theme === 'dark' ? meta.theme : 'system';
    state.lastExportAt = meta.lastExportAt || null;
    if (window.NestLedger && window.NestLedger.theme && typeof window.NestLedger.theme.syncFromServer === 'function') {
      window.NestLedger.theme.syncFromServer(state.theme);
    }
    return data;
  }

  /* 取回明文密钥：新鲜会话过期（403 reauth_required）时先弹再验证，成功后自动重试一次；
     用户取消再验证抛 cancelled:true 的 Error，调用方静默忽略 */
  async function fetchPlainKey(id) {
    if (revealedPlain.has(id)) return revealedPlain.get(id);
    let data;
    try {
      data = await apiRequest('records.php', { body: { action: 'reveal', id: id } });
    } catch (err) {
      if (!err || err.code !== 'reauth_required') throw err;
      await requestReauth();
      data = await apiRequest('records.php', { body: { action: 'reveal', id: id } });
    }
    revealedPlain.set(id, data.apiKey);
    return data.apiKey;
  }

  async function boot() {
    setSyncState('busy');
    let session;
    try {
      session = await apiRequest('auth.php', { query: { action: 'session' }, skipAuthRedirect: true });
    } catch (err) {
      showLoginGate('无法连接服务器：' + err.message);
      return;
    }
    if (session.needsSetup) {
      showLoginGate('系统尚未初始化：请先通过 install/ 安装向导创建管理员账号', true);
      return;
    }
    if (!session.authenticated) {
      showLoginGate('');
      return;
    }
    csrfToken = session.csrf || '';
    currentUser = session.user || null;
    try {
      await loadFromServer();
    } catch (err) {
      showLoginGate('读取台账失败：' + err.message);
      return;
    }
    renderAll();
    hideLoginGate();
    setSyncState('ok');
    updateScrollState();
    maybeOfferLocalMigration();
  }
