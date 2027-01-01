/* =========================================================
   Nest台账 · 中转站官网图标模块（assets/js/favicon.js）
   - 表单：名称左侧的「获取网站图标」按钮（中转站可见）；官网失焦自动获取
   - 渲染：卡片 / 表格左侧用站点图标，失败时回退为首字母色块
   通过 window.NestLedgerModules 队列挂接，不向 index.html 内联脚本堆代码。
   ========================================================= */
(function (root) {
  'use strict';

  var queue = root.NestLedgerModules = root.NestLedgerModules || [];
  var relayFaviconErrorBound = false;

  queue.push(function (NL) {
    var doc = root.document;

    /* 站点图标加载失败回退：error 事件不冒泡，模块初始化时在 document 捕获阶段委托一次（替代内联 onerror，兼容 script-src 'self'） */
    if (!relayFaviconErrorBound) {
      relayFaviconErrorBound = true;
      doc.addEventListener('error', function (ev) {
        var target = ev && ev.target;
        if (!target || target.tagName !== 'IMG' || !target.classList || !target.classList.contains('relay-favicon')) return;
        var parent = target.parentNode;
        if (parent && parent.classList) parent.classList.add('is-broken');
      }, true);
    }

    var nameInput = doc.getElementById('nameInput');
    var siteInput = doc.getElementById('siteInput');
    var hidden = doc.getElementById('faviconUrlInput');
    var dialog = doc.getElementById('recordDialog');
    if (!nameInput || !siteInput || !hidden) return;

    /* ---------- 名称左侧按钮 ---------- */
    var row = doc.createElement('div');
    row.className = 'name-row';
    var btn = doc.createElement('button');
    btn.type = 'button';
    btn.id = 'nameFaviconBtn';
    btn.className = 'name-favicon-btn';
    btn.title = '获取网站图标';
    btn.setAttribute('aria-label', '获取网站图标');
    btn.innerHTML =
      '<span class="name-favicon-fallback" aria-hidden="true">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
          '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/>' +
          '<path d="M12 3.5c2.4 2.3 3.6 5.1 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.1-3.6-8.5s1.2-6.2 3.6-8.5Z"/>' +
        '</svg>' +
      '</span>' +
      '<img class="name-favicon-img" alt="" hidden>';
    nameInput.parentNode.insertBefore(row, nameInput);
    row.appendChild(btn);
    row.appendChild(nameInput);

    /* ---------- 名称右侧「一键获取」按钮（显式覆盖名称 + 图标，失败不清空已填内容） ---------- */
    var fetchBtn = doc.createElement('button');
    fetchBtn.type = 'button';
    fetchBtn.id = 'nameFetchBtn';
    fetchBtn.className = 'name-fetch-btn';
    fetchBtn.textContent = '一键获取';
    fetchBtn.setAttribute('aria-label', '一键获取网站图标与名称');
    row.appendChild(fetchBtn);

    var img = btn.querySelector('img');
    var fallback = btn.querySelector('.name-favicon-fallback');
    var lastFetchedFor = '';
    var lastAutoName = '';
    var skipSiteChange = false;
    var inFlight = 0;
    var requestSeq = 0;

    function isRelay() {
      var checked = doc.querySelector('#recordForm input[name="category"]:checked');
      return !!checked && checked.value === 'relay';
    }

    function updateBtn(forceReload) {
      var url = hidden.value || '';
      var relay = isRelay();
      btn.hidden = !relay;
      fetchBtn.hidden = !relay;
      if (!url) {
        img.hidden = true;
        img.removeAttribute('src');
        fallback.hidden = false;
        btn.classList.remove('is-broken');
        btn.title = '获取网站图标';
        return;
      }
      if (forceReload || img.getAttribute('src') !== url) img.src = url;
      img.hidden = false;
      fallback.hidden = true;
      btn.classList.remove('is-broken');
      btn.title = '重新获取网站图标';
    }

    img.addEventListener('error', function () {
      /* 图标加载失败：按钮内回退为占位图形；faviconUrl 仍保留，卡片侧还有首字母兜底 */
      img.hidden = true;
      fallback.hidden = false;
      btn.classList.add('is-broken');
    });
    img.addEventListener('load', function () {
      btn.classList.remove('is-broken');
    });

    function normalizeSiteName(raw) {
      return String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 50).trim();
    }

    /* 同步回填网站名称：仅当名称输入框为空，或仍是上次自动填入的值时覆盖；用户手填名称不覆盖 */
    function applyFetchedSiteName(raw) {
      var siteName = normalizeSiteName(raw);
      if (!siteName) return false;
      var cur = nameInput.value.trim();
      if (cur && cur !== lastAutoName) return false;
      if (cur === siteName) { lastAutoName = siteName; return false; }
      nameInput.value = siteName;
      lastAutoName = siteName;
      try { nameInput.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { /* 忽略 */ }
      if (typeof NL.updateDirtyHint === 'function') NL.updateDirtyHint();
      return true;
    }

    /* 一键获取显式回填：覆盖当前名称（仍可继续手改），并更新 lastAutoName */
    function applyExplicitSiteName(raw) {
      var siteName = normalizeSiteName(raw);
      if (!siteName) return '';
      nameInput.value = siteName;
      lastAutoName = siteName;
      try { nameInput.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { /* 忽略 */ }
      if (typeof NL.updateDirtyHint === 'function') NL.updateDirtyHint();
      return siteName;
    }

    /* 失败提示映射：给出可行动中文原因，不直接裸抛服务器原文 */
    function fetchErrorMessage(err) {
      var status = err && typeof err.status === 'number' ? err.status : 0;
      var code = err && err.code;
      var msg = String((err && err.message) || '');
      if (code === 'network') {
        if (/不在公网|内网|拒绝访问|不是公网|非公网|私有地址/.test(msg)) {
          return '该地址不是公网地址，无法获取：请填写可公开访问的官网';
        }
        return '无法访问该站点，请检查官网地址是否正确、站点是否可以公开访问';
      }
      if (status === 400 || /地址无效|请先填写中转站官网地址/.test(msg)) return '官网地址无效，请填写以 http:// 或 https:// 开头的地址';
      if (status === 0) return '无法连接服务器，请检查网络后重试';
      if (status === 422 || code === 'no_icon') return '未能从该站点解析到图标，请检查官网地址是否为站点首页';
      return '获取失败，请稍后重试';
    }

    function setBusy(busy) {
      var flag = busy ? 'true' : 'false';
      btn.disabled = !!busy;
      fetchBtn.disabled = !!busy;
      btn.setAttribute('aria-busy', flag);
      fetchBtn.setAttribute('aria-busy', flag);
    }

    function fetchIcon(mode) {
      var isExplicit = mode === 'explicit';
      var url = siteInput.value.trim();
      if (!url) {
        if (isExplicit) {
          NL.showToast('请先填写「中转站官网」再一键获取', 'info');
          siteInput.focus({ preventScroll: true });
        } else if (mode === 'left') {
          NL.showToast('请先填写「中转站官网」再获取图标', 'info');
          siteInput.focus({ preventScroll: true });
        }
        return;
      }
      if (isExplicit && !/^https?:\/\/[^\s/]+/i.test(url)) {
        NL.showToast('官网地址无效，请填写以 http:// 或 https:// 开头的地址', 'error');
        siteInput.focus({ preventScroll: true });
        return;
      }
      var seq = ++requestSeq;
      inFlight += 1;
      setBusy(true);
      NL.apiRequest('favicon.php', { body: { url: url } })
        .then(function (data) {
          if (seq !== requestSeq) return;
          hidden.value = data.iconUrl || '';
          lastFetchedFor = url;
          if (isExplicit) {
            var filled = applyExplicitSiteName(data.siteName);
            updateBtn(true);
            NL.updateDirtyHint();
            if (filled) {
              NL.showToast(
                data.verified
                  ? '已填入网站名称「' + filled + '」与图标'
                  : '已填入网站名称「' + filled + '」，但未确认到可用图标，已填入默认地址',
                data.verified ? 'success' : 'info'
              );
            } else {
              NL.showToast(
                data.verified ? '已获取网站图标，未解析到网站名称，当前名称保持不变' : '已填入默认图标，未解析到网站名称，当前名称保持不变',
                'info'
              );
            }
            return;
          }
          var nameFilled = applyFetchedSiteName(data.siteName);
          updateBtn(true);
          NL.updateDirtyHint();
          if (mode === 'left') {
            if (nameFilled) {
              NL.showToast(data.verified
                ? '已获取网站名称「' + nameInput.value.trim() + '」与图标'
                : '已填入网站名称「' + nameInput.value.trim() + '」，但未确认到可用图标，已填入默认地址', data.verified ? 'success' : 'info');
            } else {
              NL.showToast(data.verified ? '已获取网站图标' : '未确认到可用图标，已填入默认地址', data.verified ? 'success' : 'info');
            }
          }
        })
        .catch(function (err) {
          if (seq !== requestSeq) return;
          var reason = fetchErrorMessage(err);
          if (isExplicit) {
            NL.showToast(reason, 'error');
          } else if (mode === 'left') {
            NL.showToast('获取图标失败：' + reason, 'error');
          }
          /* 失败不清空 / 不改写名称、faviconUrlInput、左侧图标预览与 lastAutoName；自动路径保持静默 */
        })
        .finally(function () {
          inFlight = Math.max(0, inFlight - 1);
          if (inFlight === 0) setBusy(false);
        });
    }

    btn.addEventListener('click', function () { fetchIcon('left'); });

    /* 填完官网直接点右侧「一键获取」：先于失焦 change 置位，避免触发自动获取（竞争） */
    function armSkipSiteChange() {
      skipSiteChange = true;
      root.setTimeout(function () { skipSiteChange = false; }, 0);
    }
    fetchBtn.addEventListener('pointerdown', armSkipSiteChange);
    fetchBtn.addEventListener('mousedown', armSkipSiteChange);
    fetchBtn.addEventListener('touchstart', armSkipSiteChange, { passive: true });
    fetchBtn.addEventListener('click', function () {
      skipSiteChange = false;
      fetchIcon('explicit');
    });

    siteInput.addEventListener('change', function () {
      if (skipSiteChange) {
        skipSiteChange = false;
        return;
      }
      var url = siteInput.value.trim();
      if (url !== lastFetchedFor) {
        hidden.value = '';
        updateBtn(true);
      }
      if (url && isRelay()) fetchIcon('auto');
    });

    var form = doc.getElementById('recordForm');
    if (form) {
      form.addEventListener('change', function (event) {
        if (event.target && event.target.name === 'category') updateBtn(false);
      });
    }

    /* 弹窗打开时同步（编辑已有记录时显示已保存图标） */
    if (dialog && root.MutationObserver) {
      new root.MutationObserver(function () {
        if (!dialog.open) return;
        lastFetchedFor = siteInput.value.trim();
        lastAutoName = '';
        updateBtn(true);
      }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
    }

    /* ---------- 渲染钩子 ---------- */
    NL.favicon = {
      /**
       * 返回带站点图标的左侧方块；monogramHtml 为 index.html 生成的首字母回退。
       * 无图标时返回空串，由调用方直接使用 monogramHtml。
       */
      decorateTile: function (record, sizeClass, monogramHtml) {
        if (!record || !record.faviconUrl) return '';
        return '<span class="relay-tile' + (sizeClass ? ' ' + sizeClass : '') + '" aria-hidden="true">' +
          '<img class="relay-favicon" src="' + NL.esc(record.faviconUrl) + '" alt="" loading="lazy">' +
          monogramHtml + '</span>';
      }
    };
  });
})(window);
