/* =========================================================
   Nest-API · landing-deploy.js
   官网：开源部署 —— 按旧版「三步 + 深色面板」版式，顶部两个带 Logo 的页签切换教程
   插在 #lpRecon（数据存放与隐私）之后：
   - 左右两个页签：GitHub 部署 / Docker 部署；点击或方向键切换；
   - GitHub 页签：三步教程（三栏 + 可一键复制的命令）+ 底部深色自托管面板；
     Docker 页签：仅保留页签与面板骨架 + 占位说明（容器化部署规划中）；
   - 纯前端静态原型：不发起网络请求；命令文本仅复制到剪贴板。
   ========================================================= */
(function () {
  'use strict';

  var SVG_SPRITE =
    '<svg class="os-sprite" width="0" height="0" aria-hidden="true" focusable="false">' +
    '<symbol id="os-ic-docker" viewBox="0 0 24 24"><path fill="currentColor" d="M13.983 11.078h2.119a.186.186 0 00.186-.185V9.006a.186.186 0 00-.186-.186h-2.119a.185.185 0 00-.185.185v1.888c0 .102.083.185.185.185m-2.954-5.43h2.118a.186.186 0 00.186-.186V3.574a.186.186 0 00-.186-.185h-2.118a.185.185 0 00-.185.185v1.888c0 .102.082.185.185.185m0 2.716h2.118a.187.187 0 00.186-.186V6.29a.186.186 0 00-.186-.185h-2.118a.185.185 0 00-.185.185v1.887c0 .102.082.185.185.186m-2.93 0h2.12a.186.186 0 00.184-.186V6.29a.185.185 0 00-.185-.185H8.1a.185.185 0 00-.185.185v1.887c0 .102.083.185.185.186m-2.964 0h2.119a.186.186 0 00.185-.186V6.29a.185.185 0 00-.185-.185H5.136a.186.186 0 00-.186.185v1.887c0 .102.084.185.186.186m5.893 2.715h2.118a.186.186 0 00.186-.185V9.006a.186.186 0 00-.186-.186h-2.118a.185.185 0 00-.185.185v1.888c0 .102.082.185.185.185m-2.93 0h2.12a.185.185 0 00.184-.185V9.006a.185.185 0 00-.184-.186h-2.12a.185.185 0 00-.184.185v1.888c0 .102.083.185.185.185m-2.964 0h2.119a.185.185 0 00.185-.185V9.006a.185.185 0 00-.184-.186h-2.12a.186.186 0 00-.186.186v1.887c0 .102.084.185.186.185m-2.92 0h2.12a.185.185 0 00.184-.185V9.006a.185.185 0 00-.184-.186h-2.12a.185.185 0 00-.184.185v1.888c0 .102.082.185.185.185M23.763 9.89c-.065-.051-.672-.51-1.954-.51-.338.001-.676.03-1.01.087-.248-1.7-1.653-2.53-1.716-2.566l-.344-.199-.226.327c-.284.438-.49.922-.612 1.43-.23.97-.09 1.882.403 2.661-.595.332-1.55.413-1.744.42H.751a.751.751 0 00-.75.748 11.376 11.376 0 00.692 4.062c.545 1.428 1.355 2.48 2.41 3.124 1.18.723 3.1 1.137 5.275 1.137.983.003 1.963-.086 2.93-.266a12.248 12.248 0 003.823-1.389c.98-.567 1.86-1.288 2.61-2.136 1.252-1.418 1.998-2.997 2.553-4.4h.221c1.372 0 2.215-.549 2.68-1.009.309-.293.55-.65.707-1.046l.098-.288Z"/></symbol>' +
    '<symbol id="os-ic-copy" viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5.5 15V6.5a2 2 0 0 1 2-2H15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></symbol>' +
    '<symbol id="os-ic-check" viewBox="0 0 24 24"><path d="m5 12.5 4.3 4.3L19 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></symbol>' +
    '</svg>';

  function copyBtnHtml() {
    return '<button type="button" class="os-copy" aria-label="复制命令" title="复制">' +
      '<svg class="ic-copy" viewBox="0 0 24 24" aria-hidden="true"><use href="#os-ic-copy"/></svg>' +
      '<svg class="ic-check" viewBox="0 0 24 24" aria-hidden="true"><use href="#os-ic-check"/></svg>' +
      '</button>';
  }

  function codeHtml(lines) {
    var esc = String(lines).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return '<div class="os-code"><pre><code>' + esc + '</code></pre>' + copyBtnHtml() + '</div>';
  }

  function stepHtml(title, desc, cmd) {
    return '<div class="os-step">' +
      '<h3>' + title + '</h3>' +
      '<p>' + desc + '</p>' +
      (cmd ? codeHtml(cmd) : '') +
      '</div>';
  }

  function hostHtml(opts) {
    return '<div class="os-host">' +
      '<div class="os-host-copy">' +
      '<p class="sec-label light"><i aria-hidden="true"></i>开源 · 可自托管</p>' +
      '<h3>' + opts.title + '</h3>' +
      '<p class="os-host-lead">' + opts.lead + '</p>' +
      '<div class="os-host-cta">' +
      '<a class="btn btn-light" href="https://github.com/sl818/Nest-api" target="_blank" rel="noopener"><svg class="ico" aria-hidden="true"><use href="#lp-ic-github"/></svg>在 GitHub 查看源码</a>' +
      '<span class="os-repo">github.com/sl818/Nest-api</span>' +
      '</div>' +
      '</div>' +
      '<ul class="os-host-list">' +
      opts.items.map(function (it) {
        return '<li><svg class="ico" aria-hidden="true"><use href="#ic-check"/></svg>' + it + '</li>';
      }).join('') +
      '</ul>' +
      '</div>';
  }

  function githubPanelHtml() {
    return '' +
      '<div class="os-panel" id="osPanelGithub" role="tabpanel" aria-labelledby="osTabGithub" data-os-panel="github">' +
      '<div class="os-steps">' +
      stepHtml('拉取源码',
        '把源码拉进站点根目录，服务器备好 PHP 8+、MySQL 与 Nginx；后续更新直接 <code>git pull</code> 即可。',
        'git clone https://github.com/sl818/Nest-api.git') +
      stepHtml('填一份配置',
        '复制示例配置，填入数据库信息与一串至少 32 位的随机 <code>app_secret</code>；第二条命令可以直接生成。',
        'cp config.example.php config.php\nphp -r "echo bin2hex(random_bytes(32));"') +
      stepHtml('建账号，删入口',
        '先建一个空的 MySQL 库（数据表由安装向导自动创建）。在站点根创建 <code>install.token</code>，访问 <code>install/</code> 按四步向导完成安装；完成后立即删除 <code>install/</code> 与 <code>install.token</code>，并在 Nginx 追加 <code>location = /config.php</code>、<code>location = /install.token</code>、<code>location = /install.lock</code>、<code>location ^~ /install/</code> 的拒绝规则后重载 Nginx。',
        'rm -rf install && rm -f install.token') +
      '</div>' +
      hostHtml({
        title: '数据也可以只放在自己的服务器上。',
        lead: '云端实例之外，Nest-API 把整套代码开在 GitHub 上：自部署时数据存进你的 MySQL，没有遥测、没有外部脚本；密钥 AES-256-GCM 加密，所有写操作校验 CSRF。',
        items: [
          'PHP 8 + MySQL + Nginx，宝塔面板就能部署',
          '无 CDN、无外部字体、无统计脚本，不发一笔多余请求',
          '登录双维度限流 5 次 / 15 分钟，闲置 2 小时自动登出',
          '备份默认加密为 .nestbak，换机可合并或覆盖恢复'
        ]
      }) +
      '</div>';
  }

  function dockerPanelHtml() {
    return '' +
      '<div class="os-panel" id="osPanelDocker" role="tabpanel" aria-labelledby="osTabDocker" data-os-panel="docker" hidden>' +
      '<div class="os-placeholder">' +
      '<h3>容器化部署规划中</h3>' +
      '<p>容器化部署规划中，当前请使用 GitHub 部署。仓库暂不内置 Docker 部署文件，可切换至「GitHub 部署」页签按三步拉取源码安装。</p>' +
      '</div>' +
      '</div>';
  }

  var SECTION_HTML =
    '<section class="section lp-deploy" id="lpDeploy" aria-labelledby="lpDeployTitle">' +
    '  <div class="wrap">' +
    '    <header class="sec-head">' +
    '      <div>' +
    '        <h2 id="lpDeployTitle">三步，跑在自己的服务器上</h2>' +
    '      </div>' +
    '      <p class="sec-sub">使用 GitHub 拉取源码部署：先建一个空的 MySQL 库（数据表由安装向导自动创建）；只要 PHP 8+、MySQL 与 Nginx（宝塔即可），没有 Composer 依赖，也不需要 Node 或 Redis 常驻进程。</p>' +
    '    </header>' +
    SVG_SPRITE +
    '    <div class="os-shell" id="osDeploy" data-method="github">' +
    '      <div class="os-tabs" role="tablist" aria-label="选择部署方式">' +
    '        <button type="button" class="os-tab is-on" id="osTabGithub" role="tab" aria-selected="true" aria-controls="osPanelGithub" data-os-tab="github">' +
    '          <span class="os-tab-logo gh" aria-hidden="true"><svg viewBox="0 0 24 24"><use href="#lp-ic-github"/></svg></span>' +
    '          <span class="os-tab-text"><b>GitHub 部署</b><small>拉取源码 · 自己搭环境</small></span>' +
    '          <span class="os-tab-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><use href="#os-ic-check"/></svg></span>' +
    '        </button>' +
    '        <button type="button" class="os-tab" id="osTabDocker" role="tab" aria-selected="false" aria-controls="osPanelDocker" data-os-tab="docker" tabindex="-1">' +
    '          <span class="os-tab-logo docker" aria-hidden="true"><svg viewBox="0 0 24 24"><use href="#os-ic-docker"/></svg></span>' +
    '          <span class="os-tab-text"><b>Docker 部署</b><small>容器化部署规划中</small></span>' +
    '          <span class="os-tab-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><use href="#os-ic-check"/></svg></span>' +
    '        </button>' +
    '      </div>' +
    '      <div class="os-panels">' +
    githubPanelHtml() +
    dockerPanelHtml() +
    '      </div>' +
    '    </div>' +
    '  </div>' +
    '</section>';

  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }

  function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }

  function initDeploy() {
    var shell = document.getElementById('osDeploy');
    if (!shell) return;
    var tabs = Array.prototype.slice.call(shell.querySelectorAll('[data-os-tab]'));
    var panels = Array.prototype.slice.call(shell.querySelectorAll('[data-os-panel]'));
    if (!tabs.length || !panels.length) return;

    function activate(name, focus) {
      tabs.forEach(function (tab) {
        var on = tab.getAttribute('data-os-tab') === name;
        tab.classList.toggle('is-on', on);
        tab.setAttribute('aria-selected', on ? 'true' : 'false');
        tab.setAttribute('tabindex', on ? '0' : '-1');
        if (on && focus) tab.focus();
      });
      panels.forEach(function (panel) {
        panel.hidden = panel.getAttribute('data-os-panel') !== name;
      });
      shell.setAttribute('data-method', name);
    }

    tabs.forEach(function (tab, idx) {
      tab.addEventListener('click', function () {
        activate(tab.getAttribute('data-os-tab'), false);
      });
      tab.addEventListener('keydown', function (ev) {
        var next = -1;
        if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') next = (idx + 1) % tabs.length;
        else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') next = (idx - 1 + tabs.length) % tabs.length;
        else if (ev.key === 'Home') next = 0;
        else if (ev.key === 'End') next = tabs.length - 1;
        if (next < 0) return;
        ev.preventDefault();
        activate(tabs[next].getAttribute('data-os-tab'), true);
      });
    });

    /* 命令复制：读取 .os-code 里的 code 原文 */
    shell.addEventListener('click', function (ev) {
      var btn = ev.target instanceof Element ? ev.target.closest('.os-copy') : null;
      if (!btn || !shell.contains(btn)) return;
      var box = btn.closest('.os-code');
      var code = box ? box.querySelector('code') : null;
      if (!code) return;
      var text = code.textContent.replace(/\s+$/, '');
      copyText(text).then(function (ok) {
        btn.classList.remove('is-copied');
        void btn.offsetWidth;
        btn.classList.add('is-copied');
        btn.setAttribute('aria-label', ok ? '已复制' : '复制失败');
        btn.setAttribute('title', ok ? '已复制' : '复制失败');
        clearTimeout(btn._osTimer);
        btn._osTimer = setTimeout(function () {
          btn.classList.remove('is-copied');
          btn.setAttribute('aria-label', '复制命令');
          btn.setAttribute('title', '复制');
        }, 1500);
      });
    });
  }

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function () {
    try {
      var gate = document.getElementById('loginGate');
      if (!gate) return;
      var shell = gate.querySelector('.landing-shell');
      if (!shell || shell.querySelector('#lpDeploy')) return;
      var recon = shell.querySelector('#lpRecon');
      if (!recon) return;
      recon.insertAdjacentHTML('afterend', SECTION_HTML);
      initDeploy();
    } catch (err) {
      if (window.console && console.warn) console.warn('landing-deploy init failed', err);
    }
  });
})();
