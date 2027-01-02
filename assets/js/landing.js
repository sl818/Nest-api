/* =========================================================
   Nest-API · landing.js
   登录闸门落地页（雾光台账 v2）：官网首屏 → 界面预览 → 对账 → 能力 → 安全与部署 → FAQ → 收尾 CTA → 页脚
   独立模块：往 #loginGate 注入 .landing-shell，并把现有 .login-card 原元素移入登录弹窗 <dialog> 复用；
   登录仍由 08-account.js 与现有 #loginForm 处理，不改接口 / 数据 / 登录逻辑，也不往 index.html 堆内容。
   ========================================================= */
(function () {
  'use strict';

  /* ---------- 图标：复用 index.html 已有 ic-* symbol，缺的 4 个同风格内联 ---------- */
  var ICON_USE = {
    search: 'ic-search', sun: 'ic-sun', moon: 'ic-moon', menu: 'ic-menu', bell: 'ic-bell',
    arrow: 'ic-arrow-r', check: 'ic-check', lock: 'ic-lock', copy: 'ic-copy', eye: 'ic-eye',
    external: 'ic-open', pin: 'ic-pin', info: 'ic-info', pencil: 'ic-edit', trash: 'ic-trash',
    wallet: 'ic-wallet', pulse: 'ic-pulse', clock: 'ic-clock', list: 'ic-list', upload: 'ic-upload',
    shield: 'ic-shield', 'chev-down': 'ic-chev-d', close: 'ic-x',
    github: 'lp-ic-github', user: 'lp-ic-user', layout: 'lp-ic-layout', chip: 'lp-ic-chip'
  };
  var SPRITE = '<svg class="lp-sprite" aria-hidden="true">' +
    '<symbol id="lp-ic-github" viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="M12 2C6.48 2 2 6.58 2 12.26c0 4.53 2.87 8.37 6.84 9.73.5.1.68-.22.68-.49 0-.24-.01-.87-.01-1.71-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.62.07-.62 1 .07 1.53 1.05 1.53 1.05.89 1.56 2.34 1.11 2.91.85.09-.66.35-1.11.63-1.37-2.22-.26-4.55-1.14-4.55-5.07 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.7 0 0 .84-.28 2.75 1.05a9.38 9.38 0 0 1 5 0c1.91-1.33 2.75-1.05 2.75-1.05.55 1.4.2 2.44.1 2.7.64.72 1.03 1.63 1.03 2.75 0 3.94-2.34 4.8-4.57 5.05.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.82 0 .27.18.6.69.49A10.02 10.02 0 0 0 22 12.26C22 6.58 17.52 2 12 2Z"/></symbol>' +
    '<symbol id="lp-ic-user" viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20c.7-3.6 3.7-5.5 7.5-5.5s6.8 1.9 7.5 5.5"/></symbol>' +
    '<symbol id="lp-ic-layout" viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/></symbol>' +
    '<symbol id="lp-ic-chip" viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="2"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/></symbol>' +
  '</svg>';

  function ico(name, cls) {
    var id = ICON_USE[name] || ('ic-' + name);
    return '<svg class="ico' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#' + id + '"/></svg>';
  }

  var BRAND_LOGO = '<img class="brand-logo" src="assets/img/nest-logo.svg?v=20270102a" alt="">';
  var BRAND_MARK = BRAND_LOGO;

  /* ---------- 页面结构（首屏：居中大标题 + 胶囊按钮 + 真实界面截图；演示数据均为虚构） ---------- */
  var LANDING_HTML =
    '' +
    '  <!-- ===================== 顶栏（叠在首屏上） ===================== -->' +
    '  <header class="nav" id="lpTop">' +
    '    <div class="nav-in">' +
    '      <a class="brand" href="#lpTop" aria-label="Nest-API 首页" data-lp-scroll>' +
    '        ' + BRAND_LOGO +
    '        <span class="brand-text"><strong>Nest-API</strong><em>NEST LEDGER</em></span>' +
    '      </a>' +
    '      <nav class="nav-links" aria-label="页面导航">' +
    '        <a href="#lpPreview" data-lp-scroll>产品界面</a>' +
    '        <a href="#lpRecon" data-lp-scroll>安全</a>' +
    '        <a href="#lpDeploy" data-lp-scroll>开源部署</a>' +
    '        <a href="#lpFaq" data-lp-scroll>常见问题</a>' +
    '      </nav>' +
    '      <div class="nav-actions">' +
    '        <button class="icon-btn" id="lpTheme" type="button" aria-label="切换深色模式" title="切换深浅色">' +
    '          <svg class="ico ic-sun" aria-hidden="true"><use href="#ic-sun"/></svg>' +
    '          <svg class="ico ic-moon" aria-hidden="true"><use href="#ic-moon"/></svg>' +
    '        </button>' +
    '        <a class="nav-gh" href="https://github.com/sl818/Nest-api" target="_blank" rel="noopener" aria-label="在 GitHub 查看源码">' +
    '          <svg class="ico" aria-hidden="true"><use href="#lp-ic-github"/></svg><span>GitHub</span>' +
    '        </a>' +
    '        <button type="button" class="btn btn-sm btn-primary nav-login" id="lpLoginBtn" data-open-login>登录</button>' +
    '        <button class="icon-btn nav-menu-btn" id="lpMenuBtn" type="button" aria-label="打开页面目录" aria-expanded="false" aria-controls="lpMenu">' +
    '          <svg class="ico ic-open" aria-hidden="true"><use href="#ic-menu"/></svg>' +
    '          <svg class="ico ic-close" aria-hidden="true"><use href="#ic-x"/></svg>' +
    '        </button>' +
    '      </div>' +
    '    </div>' +
    '    <nav class="nav-menu" id="lpMenu" hidden aria-label="页面目录">' +
    '      <a href="#lpPreview" data-lp-scroll>产品界面</a>' +
    '      <a href="#lpRecon" data-lp-scroll>安全</a>' +
    '      <a href="#lpDeploy" data-lp-scroll>开源部署</a>' +
    '      <a href="#lpFaq" data-lp-scroll>常见问题</a>' +
    '    </nav>' +
    '  </header>' +
    '' +
    '  <!-- ===================== 首屏 ===================== -->' +
    '  <section class="hero" aria-labelledby="lpHeroTitle">' +
    '    <div class="hero-art" aria-hidden="true"></div>' +
    '    <div class="hero-center">' +
    '      <p class="eyebrow"><i aria-hidden="true"></i>云端实例 · 可自托管 · AI 订阅与 API 中转站台账</p>' +
    '      <h1 id="lpHeroTitle">你的 AI 订阅，总是散在各处？<br><em>Nest-API</em> 一本账全管清</h1>' +
    '      <p class="hero-desc"><span>官方订阅、中转站额度、到期时间、连通状态，全记在一处。</span><span>月付年付、按量套餐、余额 Token 次数，哪个快到期、哪个站还活着，一眼看清。</span></p>' +
    '      <div class="hero-cta">' +
    '        <button type="button" class="btn-hero btn-hero-primary" data-open-login>登录云端台账<svg class="ico" aria-hidden="true"><use href="#ic-arrow-r"/></svg></button>' +
    '        <a class="btn-hero btn-hero-ghost" href="#lpDeploy" data-lp-scroll><svg class="ico" aria-hidden="true"><use href="#ic-shield"/></svg>自托管部署</a>' +
    '      </div>' +
    '      <p class="hero-links"><span>继续了解：</span><a href="#lpPreview" data-lp-scroll>界面预览</a><i aria-hidden="true">·</i><a href="#lpRecon" data-lp-scroll>安全</a><i aria-hidden="true">·</i><a href="#lpFaq" data-lp-scroll>常见问题</a></p>' +
    '    </div>' +
    '' +
    '    <div class="hero-visual" id="lpHeroVisual">' +
    '      <figure class="hero-window">' +
    '        <div class="hero-window-bar" aria-hidden="true">' +
    '          <span class="hero-dots"><i></i><i></i><i></i></span>' +
    '          <span class="hero-url"><svg class="ico" aria-hidden="true"><use href="#ic-lock"/></svg>localhost:8767/#/dashboard</span>' +
    '          <span class="hero-window-tag">云端实例</span>' +
    '        </div>' +
    '        <div class="hero-window-body">' +
    '          <img class="hero-shot shot-light" src="assets/img/landing/hero-desk-light.webp" width="1760" height="1149" alt="Nest-API 工作台界面：额度总览按 Token 额度、金额余额、积分余额三类展示（演示数据均为虚构）" fetchpriority="high" decoding="async">' +
    '          <img class="hero-shot shot-dark" src="assets/img/landing/hero-desk-dark.webp" width="1760" height="1149" alt="" aria-hidden="true" decoding="async">' +
    '        </div>' +
    '      </figure>' +
    '      <figure class="hero-phone" aria-hidden="true">' +
    '        <div class="hero-phone-frame">' +
    '          <img class="hero-shot shot-light" src="assets/img/landing/hero-phone-light.webp" width="600" height="1298" alt="" decoding="async">' +
    '          <img class="hero-shot shot-dark" src="assets/img/landing/hero-phone-dark.webp" width="600" height="1298" alt="" decoding="async">' +
    '        </div>' +
    '      </figure>' +
    '    </div>' +
    '' +
    '    <div class="hero-foot">' +
    '      <span class="hero-note"><i aria-hidden="true"></i>界面演示数据均为虚构</span>' +
    '    </div>' +
    '  </section>' +
    '' +
    '  <!-- ===================== 第二页：了解功能（横向卡片滚动） ===================== -->' +
    '  <section class="section hl" id="lpPreview" aria-labelledby="lpHlTitle">' +
    '    <div class="wrap hl-head">' +
    '      <h2 id="lpHlTitle">了解功能</h2>' +
    '    </div>' +
    '    <div class="hl-carousel">' +
    '      <ul class="hl-track" id="hlTrack" tabindex="0" aria-label="功能亮点，可左右滑动">' +
    '        <li class="hl-card" data-hl-card data-shot="dashboard">' +
    '          <button type="button" class="hl-shot hl-shot-zoom" data-shot="dashboard" data-zoom="dashboard" aria-label="放大查看工作台总览完整截图">' +
    '            <img class="shot-light" draggable="false" src="assets/img/landing/hl-dashboard-light.webp" width="1760" height="1100" alt="Nest-API 工作台界面：额度总览按 Token 额度、金额余额、积分余额分桶展示（演示数据均为虚构）" loading="lazy" decoding="async">' +
    '            <img class="shot-dark" draggable="false" src="assets/img/landing/hl-dashboard-dark.webp" width="1760" height="1100" alt="" aria-hidden="true" loading="lazy" decoding="async">' +
    '            <span class="hl-zoom-hint" aria-hidden="true">点击放大</span>' +
    '          </button>' +
    '          <div class="hl-cap">' +
    '            <h3>工作台总览</h3>' +
    '            <p>月均支出、使用中与待处理一屏看完；最近更新、看板与通知铃，只提醒真要处理的事。</p>' +
    '          </div>' +
    '        </li>' +
    '        <li class="hl-card" data-hl-card data-shot="ledger" data-hl-view="card">' +
    '          <button type="button" class="hl-shot hl-shot-zoom" data-shot="ledger" data-zoom="ledger" data-view="card" aria-label="放大查看订阅明细完整截图">' +
    '            <img class="shot-light" draggable="false" src="assets/img/landing/hl-ledger-light.webp" width="1760" height="1100" alt="Nest-API 订阅明细界面（卡片视图）：全部订阅与中转站卡片，展示额度使用比例、额度更新时间与接通测试（演示数据均为虚构）" loading="lazy" decoding="async">' +
    '            <img class="shot-dark" draggable="false" src="assets/img/landing/hl-ledger-dark.webp" width="1760" height="1100" alt="" aria-hidden="true" loading="lazy" decoding="async">' +
    '            <span class="hl-zoom-hint" aria-hidden="true">点击放大</span>' +
    '          </button>' +
    '          <div class="hl-cap">' +
    '            <div class="hl-cap-head">' +
    '              <h3>订阅明细</h3>' +
    '              <div class="hl-view-switch" role="group" aria-label="切换订阅明细截图视图">' +
    '                <button type="button" class="hl-view-btn is-on" data-hl-view="card" aria-pressed="true">卡片</button>' +
    '                <button type="button" class="hl-view-btn" data-hl-view="table" aria-pressed="false">表格</button>' +
    '              </div>' +
    '            </div>' +
    '            <p>每条订阅与中转站一张卡：额度已用比例、额度更新时间、接通延迟和标签逐项列清，卡片与表格随时切换。</p>' +
    '          </div>' +
    '        </li>' +
    '        <li class="hl-card" data-hl-card data-shot="detail">' +
    '          <button type="button" class="hl-shot hl-shot-zoom" data-shot="detail" data-zoom="detail" aria-label="放大查看记录详情完整截图">' +
    '            <img class="shot-light" draggable="false" src="assets/img/landing/hl-detail-light.webp" width="1760" height="1100" alt="Nest-API 记录详情弹窗：北风API 的可用模型、接入信息（脱敏密钥）、计费与费用、额度更新、充值记录与标签（演示数据均为虚构）" loading="lazy" decoding="async">' +
    '            <img class="shot-dark" draggable="false" src="assets/img/landing/hl-detail-dark.webp" width="1760" height="1100" alt="" aria-hidden="true" loading="lazy" decoding="async">' +
    '            <span class="hl-zoom-hint" aria-hidden="true">点击放大</span>' +
    '          </button>' +
    '          <div class="hl-cap">' +
    '            <h3>详情与密钥</h3>' +
    '            <p>计费链路、额度更新、充值记录与标签收进详情；密钥加密保存，列表只露脱敏串。</p>' +
    '          </div>' +
    '        </li>' +
    '        <li class="hl-card" data-hl-card data-shot="probe">' +
    '          <button type="button" class="hl-shot hl-shot-zoom" data-shot="probe" data-zoom="probe" aria-label="放大查看接通测试完整截图">' +
    '            <img class="shot-light" draggable="false" src="assets/img/landing/hl-probe-light.webp" width="1760" height="1100" alt="Nest-API 接通测试界面：可接通、不可接通、待检测与平均延迟概览，以及中转站探活列表（演示数据均为虚构）" loading="lazy" decoding="async">' +
    '            <img class="shot-dark" draggable="false" src="assets/img/landing/hl-probe-dark.webp" width="1760" height="1100" alt="" aria-hidden="true" loading="lazy" decoding="async">' +
    '            <span class="hl-zoom-hint" aria-hidden="true">点击放大</span>' +
    '          </button>' +
    '          <div class="hl-cap">' +
    '            <h3>接通测试</h3>' +
    '            <p>读取已登记的中转站，只请求 /models 探活；接通率、延迟与历史看板一眼看清。</p>' +
    '          </div>' +
    '        </li>' +
    '        <li class="hl-card" data-hl-card data-shot="calendar">' +
    '          <button type="button" class="hl-shot hl-shot-zoom" data-shot="calendar" data-zoom="calendar" aria-label="放大查看订阅日历完整截图">' +
    '            <img class="shot-light" draggable="false" src="assets/img/landing/hl-calendar-light.webp" width="1760" height="1100" alt="Nest-API 订阅日历界面：2026 年 12 月月历，展示订阅新增与到期安排、7 天内到期提醒与当天明细（演示数据均为虚构）" loading="lazy" decoding="async">' +
    '            <img class="shot-dark" draggable="false" src="assets/img/landing/hl-calendar-dark.webp" width="1760" height="1100" alt="" aria-hidden="true" loading="lazy" decoding="async">' +
    '            <span class="hl-zoom-hint" aria-hidden="true">点击放大</span>' +
    '          </button>' +
    '          <div class="hl-cap">' +
    '            <h3>订阅日历</h3>' +
    '            <p>新增与到期日落在同一张月历上，7 天内要续费的记录高亮提醒，点日期看当天明细。</p>' +
    '          </div>' +
    '        </li>' +
    '        <li class="hl-card" data-hl-card data-shot="importAccount">' +
    '          <button type="button" class="hl-shot hl-shot-zoom" data-shot="importAccount" data-zoom="importAccount" aria-label="放大查看导入与账户完整截图">' +
    '            <img class="shot-light" draggable="false" src="assets/img/landing/hl-import-account-light.webp" width="1760" height="1100" alt="Nest-API 导入与导出、账户与安全合并展示：加密备份 .nestbak 与 JSON 导入导出、合并/覆盖恢复，以及账号、密码、AES-256-GCM 加密存储与数据备份（演示数据均为虚构）" loading="lazy" decoding="async">' +
    '            <img class="shot-dark" draggable="false" src="assets/img/landing/hl-import-account-dark.webp" width="1760" height="1100" alt="" aria-hidden="true" loading="lazy" decoding="async">' +
    '            <span class="hl-zoom-hint" aria-hidden="true">点击放大</span>' +
    '          </button>' +
    '          <div class="hl-cap">' +
    '            <h3>导入与账户</h3>' +
    '            <p>加密备份 .nestbak 与 JSON 的导入导出、合并/覆盖恢复，连同账号、密码与登录保护，合在一处管理。</p>' +
    '          </div>' +
    '        </li>' +
    '      </ul>' +
    '      <div class="hl-controls">' +
    '        <button type="button" class="hl-arrow is-prev" id="hlPrev" aria-label="上一张">' +
    '          <svg class="ico" aria-hidden="true"><use href="#ic-arrow-r"/></svg>' +
    '        </button>' +
    '        <div class="hl-dots" id="hlDots" role="group" aria-label="选择亮点"></div>' +
    '        <button type="button" class="hl-arrow" id="hlNext" aria-label="下一张">' +
    '          <svg class="ico" aria-hidden="true"><use href="#ic-arrow-r"/></svg>' +
    '        </button>' +
    '      </div>' +
    '    </div>' +
    '  </section>' +
    '' +
    '  <!-- ===================== 第五屏：数据与隐私（滚动驱动文字逐句点亮；第四屏 #lpDemo 由 landing-demo.js 注入） ===================== -->' +
    '  <section class="lp-lit" id="lpRecon" aria-label="安全与数据保护">' +
    '    <div class="lp-lit-stage">' +
    '      <div class="lp-lit-wrap">' +
    '        <p class="lp-lit-phrase" id="lpLitPhrase"><span class="on">安全不是选项，是默认开启。</span><span>密钥加密落库，列表只露脱敏串。</span><span>看明文先验密码，只留在内存里。</span><span>加密密钥移出站点目录，不进备份与仓库。</span><span>登录双维度限流，写操作全验令牌。</span><span>备份默认加密，解开先要导出密码。</span><span>全站 HTTPS，浏览器只跑同源脚本。</span><span>关键操作写审计，不记密码与密钥。</span></p>' +
    '      </div>' +
    '    </div>' +
    '  </section>' +
    '' +
    '  <!-- ===================== 常见问题 ===================== -->' +
    '  <section class="section" id="lpFaq" aria-labelledby="lpFaqTitle">' +
    '    <div class="wrap faq-grid">' +
    '      <div class="faq-head">' +
    '        <h2 id="lpFaqTitle">开始前，你可能想知道</h2>' +
    '        <p>更多问题或建议，欢迎到 <a href="https://github.com/sl818/Nest-api" target="_blank" rel="noopener">GitHub</a> 提 Issue。</p>' +
    '      </div>' +
    '      <div class="faq-list">' +
    '        <details class="faq-item" open>' +
    '          <summary>会上传我的订阅信息吗？<svg class="ico faq-chev" aria-hidden="true"><use href="#ic-chev-d"/></svg></summary>' +
    '          <div class="faq-a">不会把你的订阅信息上传到任何第三方平台。所有记录只保存在当前实例服务器的 MySQL 数据库里：官方订阅完全由你手动填写，不登录官方账号、不自动抓取；识别官网图标、拉取模型目录和接通测试，也只在你主动操作时由服务器直连对应站点，不经过第三方中转。使用自托管部署时，数据就完全留在你自己的机器上。</div>' +
    '        </details>' +
    '        <details class="faq-item">' +
    '          <summary>支持多用户、多人一起使用吗？<svg class="ico faq-chev" aria-hidden="true"><use href="#ic-chev-d"/></svg></summary>' +
    '          <div class="faq-a">不能。Nest-API 是单用户台账：全站只有一个管理员账号，所有记录、额度和密钥都在同一本账里，没有成员、角色或数据隔离，多人登录同一个实例会互相看到、改到对方的数据。如果需要多人各自记账，建议每人单独部署一个实例，数据库和密钥互不相通。</div>' +
    '        </details>' +
    '        <details class="faq-item">' +
    '          <summary>支持哪些官方订阅和中转站？<svg class="ico faq-chev" aria-hidden="true"><use href="#ic-chev-d"/></svg></summary>' +
    '          <div class="faq-a">内置 22 项官方订阅服务目录（Claude、ChatGPT、Gemini、Grok、GitHub Copilot、Cursor、DeepSeek、Kimi、GLM Coding Plan、千问等），选择服务会自动带出当前模型与官网；中转站不设白名单，自由登记名称、官网与接入地址，按 8 种用量形态记录。</div>' +
    '        </details>' +
    '        <details class="faq-item">' +
    '          <summary>API 密钥是怎么保存的？<svg class="ico faq-chev" aria-hidden="true"><use href="#ic-chev-d"/></svg></summary>' +
    '          <div class="faq-a">密钥在服务端用 AES-256-GCM 加密后入库，加密主密钥推荐放在环境变量 NEST_APP_SECRET 或站点根外的密钥文件里，不进仓库；列表接口只返回脱敏串。查看或复制明文前需近期验证过登录密码（10 分钟内的新鲜会话），明文只留在当前页面内存、不写浏览器本地存储，查看与导出都会写入不含密码和密钥的审计日志。</div>' +
    '        </details>' +
    '        <details class="faq-item">' +
    '          <summary>自己部署难吗？要装什么？<svg class="ico faq-chev" aria-hidden="true"><use href="#ic-chev-d"/></svg></summary>' +
    '          <div class="faq-a">只需要 PHP 8+、MySQL 与 Nginx（宝塔面板即可），没有 Composer 依赖，也不需要 Node 或 Redis。先在宝塔建一个空的 MySQL 库；在站点根创建 <code>install.token</code>，访问 <code>install/</code> 按四步向导完成安装（环境检查 → 数据库 → 管理员 → 完成），然后删除 <code>install/</code> 与 <code>install.token</code>，并在 Nginx 追加 <code>location = /config.php { deny all; return 404; }</code>、<code>location ^~ /install/ { deny all; return 404; }</code> 等拒绝规则后执行 <code>nginx -t &amp;&amp; nginx -s reload</code>，就结束了。</div>' +
    '        </details>' +
    '        <details class="faq-item">' +
    '          <summary>数据怎么备份？换服务器怎么迁移？<svg class="ico faq-chev" aria-hidden="true"><use href="#ic-chev-d"/></svg></summary>' +
    '          <div class="faq-a">在「导入与导出」页导出前需再次输入当前登录密码：默认生成加密的 <code>.nestbak</code>（PBKDF2-SHA256 派生密钥 + AES-256-GCM，用至少 8 位导出密码加密），也可选兼容旧流程的明文 <code>.json</code>。导入时可选合并或覆盖写入，<code>.nestbak</code> 先输导出密码解锁。自部署换机把代码、配置 / 密钥文件与 MySQL 库一起迁走即可；无论哪种备份都含密钥信息，请妥善保管，切勿放到公开仓库。</div>' +
    '        </details>' +
    '        <details class="faq-item">' +
    '          <summary>升级会覆盖我的配置吗？<svg class="ico faq-chev" aria-hidden="true"><use href="#ic-chev-d"/></svg></summary>' +
    '          <div class="faq-a">不会。更新包不含 <code>config.php</code> 与 <code>install/</code>，解压覆盖代码文件即可；新增字段由程序启动时自动补齐，无需手工执行 SQL。</div>' +
    '        </details>' +
    '      </div>' +
    '    </div>' +
    '  </section>' +
    '' +
    '  <!-- ===================== 收尾 CTA ===================== -->' +
    '  <div class="last-screen">' +
    '  <section class="cta-final" aria-labelledby="lpCtaTitle">' +
    '    <div class="wrap">' +
    '      <div class="cta-card" data-spotlight>' +
    '        <span class="beam" aria-hidden="true"><i></i></span>' +
    '        <h2 id="lpCtaTitle">下一笔订阅，记进账里。</h2>' +
    '        <p>登录云端台账，或把 Nest-API 部署到自己的服务器上。</p>' +
    '        <div class="cta-btns">' +
    '          <a class="btn btn-primary btn-lg" href="#lpDeploy" data-lp-scroll>查看开源部署方式<svg class="ico" aria-hidden="true"><use href="#ic-arrow-r"/></svg></a>' +
    '          <a class="btn btn-ghost btn-lg" href="https://github.com/sl818/Nest-api" target="_blank" rel="noopener"><svg class="ico" aria-hidden="true"><use href="#lp-ic-github"/></svg>在 GitHub 查看源码</a>' +
    '        </div>' +
    '        <p class="cta-login"><button type="button" class="link-btn" data-open-login>已有账号？登录台账<svg class="ico" aria-hidden="true"><use href="#ic-arrow-r"/></svg></button></p>' +
    '        <p class="cta-note">云端实例登录即用 · 开源可自托管 · 无遥测</p>' +
    '      </div>' +
    '    </div>' +
    '  </section>' +
    '' +
    '  <!-- ===================== 页脚 ===================== -->' +
    '  <footer class="foot">' +
    '    <div class="wrap">' +
    '      <div class="foot-in">' +
    '        <a class="foot-brand" href="#lpTop" data-lp-scroll aria-label="Nest-API 回到首页顶部">' +
    '          ' + BRAND_LOGO +
    '          <div>' +
    '            <strong>Nest-API</strong>' +
    '            <p>把 AI 订阅与 API 中转站，收进一本安全的账。云端实例登录即用，也完整开源、可自托管。</p>' +
    '          </div>' +
    '        </a>' +
    '        <nav class="foot-col" aria-label="页面">' +
    '          <h4>页面</h4>' +
    '          <ul>' +
    '            <li><a href="#lpPreview" data-lp-scroll>产品界面</a></li>' +
    '            <li><a href="#lpRecon" data-lp-scroll>安全</a></li>' +
    '            <li><a href="#lpFaq" data-lp-scroll>常见问题</a></li>' +
    '          </ul>' +
    '        </nav>' +
    '        <nav class="foot-col" aria-label="资源">' +
    '          <h4>资源</h4>' +
    '          <ul>' +
    '            <li><a href="#lpDeploy" data-lp-scroll>开源部署</a></li>' +
    '            <li><a href="https://github.com/sl818/Nest-api" target="_blank" rel="noopener">GitHub 源码</a></li>' +
    '            <li><button type="button" class="foot-link" data-open-login>登录台账</button></li>' +
    '          </ul>' +
    '        </nav>' +
    '      </div>' +
    '      <div class="foot-bottom">' +
    '        <span>© 2026 Nest-API · NEST LEDGER · 用 PHP 与 MySQL 写的一本台账</span>' +
    '        <span>模型与品牌图标：LobeHub Icons（MIT）· 演示数据均为假数据</span>' +
    '      </div>' +
    '    </div>' +
    '  </footer>' +
    '  </div>' +
    '';

  function buildShell() {
    var shell = document.createElement('div');
    shell.className = 'landing-shell page';
    shell.innerHTML = SPRITE + LANDING_HTML;
    return shell;
  }

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function (NL) {
    var gate = document.getElementById('loginGate');
    if (!gate || gate.querySelector('.landing-shell')) return;
    var card = gate.querySelector('.login-card');
    if (!card) return;
    /* 登录外壳（左品牌栏 + 右登录卡；移动端仅卡片）：整体移入 <dialog>，原 ID / 事件 / 08-account.js 全保留 */
    var shellBox = gate.querySelector('.login-shell') || card;

    var shell = buildShell();
    gate.appendChild(shell);
    gate.classList.add('is-landing');

    /* ---------- 登录弹窗：.login-shell 整体移入 <dialog>，关闭按钮浮于右上 ---------- */
    var dialog = document.createElement('dialog');
    dialog.id = 'landingLogin';
    dialog.className = 'lp-login-dialog';
    dialog.setAttribute('aria-labelledby', 'loginTitle');
    var cardWrap = document.createElement('div');
    cardWrap.className = 'lp-login-cardwrap';
    cardWrap.innerHTML = '<button type="button" class="lp-login-close" id="lpLoginClose" aria-label="关闭登录窗口">' + ico('close') + '</button>';
    cardWrap.appendChild(shellBox);
    dialog.appendChild(cardWrap);
    gate.appendChild(dialog);

    var lastFocus = null;
    function openLogin() {
      lastFocus = document.activeElement;
      if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); }
      else dialog.setAttribute('open', '');
      setTimeout(function () { var u = document.getElementById('loginUser'); if (u) u.focus(); }, 30);
    }
    function closeLogin() {
      if (typeof dialog.close === 'function') { if (dialog.open) dialog.close(); }
      else if (dialog.hasAttribute('open')) dialog.removeAttribute('open');
    }
    dialog.addEventListener('close', function () {
      if (lastFocus && lastFocus !== document.body && document.contains(lastFocus) && typeof lastFocus.focus === 'function') {
        try { lastFocus.focus({ preventScroll: true }); } catch (e) { lastFocus.focus(); }
      }
    });
    dialog.addEventListener('click', function (e) { if (e.target === dialog) closeLogin(); });

    /* ---------- 图片放大预览：完整界面长图（工作台 / 订阅明细卡片·表格，点遮罩 / 关闭按钮 / Esc 关闭，焦点归还图片按钮） ---------- */
    var LEDGER_SHOTS = {
      card: {
        thumbLight: 'assets/img/landing/hl-ledger-light.webp',
        thumbDark: 'assets/img/landing/hl-ledger-dark.webp',
        thumbAlt: 'Nest-API 订阅明细界面（卡片视图）：全部订阅与中转站卡片，展示额度使用比例、额度更新时间与接通测试（演示数据均为虚构）',
        title: '订阅明细 · 卡片视图 · 完整界面截图',
        light: 'assets/img/landing/hl-ledger-full-light.webp',
        dark: 'assets/img/landing/hl-ledger-full-dark.webp',
        w: 1600, h: 3560,
        alt: 'Nest-API 订阅明细完整界面截图（卡片视图）：全部订阅与中转站卡片、额度使用与接通测试（演示数据均为虚构）'
      },
      table: {
        thumbLight: 'assets/img/landing/hl-ledger-table-light.webp',
        thumbDark: 'assets/img/landing/hl-ledger-table-dark.webp',
        thumbAlt: 'Nest-API 订阅明细界面（表格视图）：名称、模型、计费方式、额度与形态、接入信息逐列对比（演示数据均为虚构）',
        title: '订阅明细 · 表格视图 · 完整界面截图',
        light: 'assets/img/landing/hl-ledger-table-full-light.webp',
        dark: 'assets/img/landing/hl-ledger-table-full-dark.webp',
        w: 1600, h: 2267,
        alt: 'Nest-API 订阅明细完整界面截图（表格视图）：名称、模型、计费方式、额度与形态、接入信息逐列对比（演示数据均为虚构）'
      }
    };
    var ledgerShotView = 'card';
    var ZOOM_SHOTS = {
      dashboard: {
        title: '工作台总览 · 完整界面截图',
        light: 'assets/img/landing/hl-dashboard-full-light.webp',
        dark: 'assets/img/landing/hl-dashboard-full-dark.webp',
        w: 1600, h: 1868,
        alt: 'Nest-API 工作台完整界面截图：月均支出、额度总览、最近更新与台账看板（演示数据均为虚构）'
      },
      probe: {
        title: '接通测试 · 完整界面截图',
        light: 'assets/img/landing/hl-probe-full-light.webp',
        dark: 'assets/img/landing/hl-probe-full-dark.webp',
        w: 1600, h: 2790,
        alt: 'Nest-API 接通测试完整界面截图：接通概览、中转站接通状态与历史接通性看板（演示数据均为虚构）'
      },
      calendar: {
        title: '订阅日历 · 完整界面截图',
        light: 'assets/img/landing/hl-calendar-full-light.webp',
        dark: 'assets/img/landing/hl-calendar-full-dark.webp',
        w: 1600, h: 1667,
        alt: 'Nest-API 订阅日历完整界面截图：月历、当天明细与本月概览（演示数据均为虚构）'
      },
      detail: {
        title: '详情与密钥 · 完整界面截图',
        light: 'assets/img/landing/hl-detail-full-light.webp',
        dark: 'assets/img/landing/hl-detail-full-dark.webp',
        w: 1600, h: 1000,
        alt: 'Nest-API 记录详情完整界面截图：可用模型、接入信息与脱敏密钥、计费链路、额度更新、充值记录和标签（演示数据均为虚构）'
      },
      importAccount: {
        title: '导入与账户 · 完整界面截图',
        light: 'assets/img/landing/hl-import-account-full-light.webp',
        dark: 'assets/img/landing/hl-import-account-full-dark.webp',
        w: 1600, h: 1000,
        alt: 'Nest-API 导入与导出、账户与安全合并展示：加密备份与 JSON 导入导出、账号信息、外观与数据备份（演示数据均为虚构）'
      }
    };
    var lightbox = document.createElement('dialog');
    lightbox.id = 'hlLightbox';
    lightbox.className = 'hl-lightbox';
    lightbox.setAttribute('aria-label', '图片预览');
    lightbox.innerHTML =
      '<div class="hl-lightbox-bar">' +
        '<span class="hl-lightbox-title">工作台总览 · 完整界面截图</span>' +
        '<button type="button" class="hl-lightbox-close" id="hlLightboxClose" aria-label="关闭图片">' + ico('close') + '</button>' +
      '</div>' +
      '<div class="hl-lightbox-body">' +
        '<img class="shot-light" src="assets/img/landing/hl-dashboard-full-light.webp" width="1600" height="1868" alt="Nest-API 工作台完整界面截图：月均支出、额度总览、最近更新与台账看板（演示数据均为虚构）" loading="lazy" decoding="async">' +
        '<img class="shot-dark" src="assets/img/landing/hl-dashboard-full-dark.webp" width="1600" height="1868" alt="" aria-hidden="true" loading="lazy" decoding="async">' +
      '</div>' +
      '<p class="hl-lightbox-hint">滚轮查看完整截图 · 按 Esc 关闭</p>';
    shell.appendChild(lightbox);
    function applyLightboxShot(key) {
      var shot;
      if (key === 'ledger') {
        var lv = LEDGER_SHOTS[ledgerShotView] || LEDGER_SHOTS.card;
        shot = { title: lv.title, light: lv.light, dark: lv.dark, w: lv.w, h: lv.h, alt: lv.alt };
      } else {
        shot = ZOOM_SHOTS[key] || ZOOM_SHOTS.dashboard;
      }
      var titleEl = lightbox.querySelector('.hl-lightbox-title');
      if (titleEl) titleEl.textContent = shot.title;
      var lightImg = lightbox.querySelector('.hl-lightbox-body .shot-light');
      var darkImg = lightbox.querySelector('.hl-lightbox-body .shot-dark');
      if (lightImg) { lightImg.src = shot.light; lightImg.width = shot.w; lightImg.height = shot.h; lightImg.alt = shot.alt; }
      if (darkImg) { darkImg.src = shot.dark; darkImg.width = shot.w; darkImg.height = shot.h; }
      lightbox.setAttribute('data-zoom', key || 'dashboard');
    }
    /* 订阅明细：卡片 / 表格视图切换（缩略图与放大长图同步） */
    function applyLedgerView(view) {
      var v = view === 'table' ? 'table' : 'card';
      ledgerShotView = v;
      var lv = LEDGER_SHOTS[v];
      var zoomBtn = shell.querySelector('.hl-card[data-shot="ledger"] .hl-shot-zoom');
      if (zoomBtn) {
        var li = zoomBtn.querySelector('.shot-light');
        var di = zoomBtn.querySelector('.shot-dark');
        if (li) { li.src = lv.thumbLight; li.alt = lv.thumbAlt; }
        if (di) di.src = lv.thumbDark;
        zoomBtn.setAttribute('data-view', v);
      }
      var card = shell.querySelector('.hl-card[data-shot="ledger"]');
      if (card) card.setAttribute('data-hl-view', v);
      var groups = shell.querySelectorAll('.hl-view-switch');
      Array.prototype.forEach.call(groups, function (g) {
        var btns = g.querySelectorAll('.hl-view-btn');
        Array.prototype.forEach.call(btns, function (b) {
          var on = b.getAttribute('data-hl-view') === v;
          b.classList.toggle('is-on', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      });
    }
    var viewSign = shell.querySelector('.hl-view-switch');
    if (viewSign) {
      viewSign.addEventListener('click', function (e) {
        var b = e.target && e.target.closest ? e.target.closest('.hl-view-btn') : null;
        if (!b || !viewSign.contains(b)) return;
        e.preventDefault();
        var ledgerCard = shell.querySelector('.hl-card[data-shot="ledger"]');
        if (ledgerCard && !ledgerCard.classList.contains('is-on') && typeof highlightGoTo === 'function') {
          e.stopPropagation();
          highlightGoTo(highlightIndex(ledgerCard));
          return;
        }
        applyLedgerView(b.getAttribute('data-hl-view'));
      });
    }
    applyLedgerView('card');
    var lbTrigger = null;
    function openLightbox(trigger) {
      applyLightboxShot(trigger && trigger.getAttribute('data-zoom'));
      lbTrigger = trigger || null;
      gate.classList.add('hl-lb-open');
      if (typeof lightbox.showModal === 'function') { if (!lightbox.open) lightbox.showModal(); }
      else lightbox.setAttribute('open', '');
    }
    function closeLightbox() {
      if (typeof lightbox.close === 'function') { if (lightbox.open) lightbox.close(); }
      else { lightbox.removeAttribute('open'); gate.classList.remove('hl-lb-open'); }
    }
    lightbox.addEventListener('close', function () {
      gate.classList.remove('hl-lb-open');
      var t = lbTrigger; lbTrigger = null;
      if (t && document.contains(t) && typeof t.focus === 'function') {
        try { t.focus({ preventScroll: true }); } catch (e) { t.focus(); }
      }
    });
    lightbox.addEventListener('click', function (e) { if (e.target === lightbox) closeLightbox(); });
    var lbClose = lightbox.querySelector('#hlLightboxClose');
    if (lbClose) lbClose.addEventListener('click', closeLightbox);
    var highlightGoTo = null;
    function highlightIndex(card) {
      return Array.prototype.indexOf.call(shell.querySelectorAll('#hlTrack .hl-card'), card);
    }
    var zoomBtns = shell.querySelectorAll('.hl-shot-zoom');
    Array.prototype.forEach.call(zoomBtns, function (btn) {
      btn.addEventListener('click', function (e) {
        var card = btn.closest ? btn.closest('.hl-card') : null;
        /* 只有当前居中的卡片点图才放大；点两侧卡片先把该卡片滑到中间 */
        if (card && !card.classList.contains('is-on') && typeof highlightGoTo === 'function') {
          e.preventDefault();
          e.stopPropagation();
          highlightGoTo(highlightIndex(card));
          return;
        }
        openLightbox(btn);
      });
    });

    /* ---------- 顶栏：移动端目录菜单（浮层卡片） ---------- */
    var navEl = shell.querySelector('.nav');
    function onGateScroll() { if (navEl) navEl.classList.toggle('is-scrolled', gate.scrollTop > 8); }
    gate.addEventListener('scroll', onGateScroll, { passive: true });
    onGateScroll();

    var menuBtn = shell.querySelector('#lpMenuBtn');
    var menu = shell.querySelector('#lpMenu');
    function setMenu(open) {
      if (!menu || !menuBtn) return;
      menu.hidden = !open;
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      menuBtn.setAttribute('aria-label', open ? '关闭页面目录' : '打开页面目录');
    }
    function closeMenu() { setMenu(false); }
    if (menuBtn && menu) {
      menuBtn.addEventListener('click', function (e) { e.stopPropagation(); setMenu(menu.hidden); });
      document.addEventListener('click', function (e) {
        if (!menu.hidden && !menu.contains(e.target) && !menuBtn.contains(e.target)) setMenu(false);
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && !menu.hidden) { setMenu(false); menuBtn.focus(); }
      });
      window.addEventListener('resize', function () { if (window.innerWidth > 980 && !menu.hidden) setMenu(false); });
    }

    /* ---------- 锚点滚动（#loginGate 自身是滚动容器，不走 window 也不改 hash 路由） ---------- */
    function scrollToTarget(target, instant) {
      var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      var behavior = (reduce || instant) ? 'auto' : 'smooth';
      /* 回到首页顶部：#lpTop 在吸顶导航上，吸顶后它的 top 一直是 0，必须直接滚到滚动容器顶部 0 */
      if (!target || target === navEl || target.id === 'lpTop') {
        topReset(behavior);
        return;
      }
      var navH = navEl ? navEl.getBoundingClientRect().height : 0;
      var targetTop = target.getBoundingClientRect().top - gate.getBoundingClientRect().top + gate.scrollTop;
      var top = targetTop - navH - 12;
      /* 安全屏锚点直达：落在逐句点亮完成后的行程段（p≥0.85 全亮，且 sticky 舞台仍完整可见） */
      if (target.id === 'lpRecon') {
        var stageH = Math.max(1, window.innerHeight - navH);
        var run = Math.max(1, target.offsetHeight - stageH);
        top = targetTop - navH + Math.round(run * 0.9);
      }
      top = Math.max(0, Math.round(top));
      if (typeof gate.scrollTo === 'function') gate.scrollTo({ top: top, behavior: behavior });
      else gate.scrollTop = top;
    }
    function topReset(behavior) {
      if (typeof gate.scrollTo === 'function') gate.scrollTo({ top: 0, left: 0, behavior: behavior });
      else { gate.scrollTop = 0; gate.scrollLeft = 0; }
      if (window.scrollY > 0) window.scrollTo(0, 0);
    }

    /* ---------- 事件委托：关闭 / 打开登录 / 锚点 ---------- */
    gate.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#lpLoginClose')) { e.preventDefault(); closeLogin(); return; }
      var openBtn = t.closest('[data-open-login]');
      if (openBtn) { e.preventDefault(); closeMenu(); openLogin(); return; }
      var link = t.closest('[data-lp-scroll]');
      if (link) {
        e.preventDefault();
        var sel = link.getAttribute('href');
        var target = (sel && sel.length > 1 && shell.querySelector(sel)) || null;
        closeMenu();
        if (dialog.open) closeLogin();
        scrollToTarget(target);
      }
    });

    /* ---------- 主题：统一走 NL.theme（缓存 nest-theme；登录后以 app_state.theme 为准） ---------- */
    function syncThemeUi() {
      var dark = document.documentElement.getAttribute('data-theme') === 'dark';
      var btn = shell.querySelector('#lpTheme');
      if (btn) {
        var label = dark ? '切换到浅色模式' : '切换到深色模式';
        btn.setAttribute('aria-label', label);
        btn.setAttribute('title', label);
        btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
      }
    }
    var themeBtn = shell.querySelector('#lpTheme');
    if (themeBtn) {
      themeBtn.addEventListener('click', function () {
        /* 统一走 NL.theme（主题圆形扩散换肤已在 theme.js 全局实现，这里传入触发按钮） */
        if (window.NestLedger && window.NestLedger.theme && typeof window.NestLedger.theme.toggle === 'function') {
          window.NestLedger.theme.toggle(themeBtn);
          return;
        }
        var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', next);
        try { window.localStorage.setItem('nest-theme', next); } catch (e) { /* 忽略 */ }
        syncThemeUi();
      });
      document.addEventListener('nestthemechange', syncThemeUi);
      syncThemeUi();
    }

    /* ---------- 滚动淡入上移（原生 IntersectionObserver + WAAPI；#loginGate 自身是滚动容器） ---------- */
    var revealInited = false;
    function revealKeyframes(el) {
      /* 保留元素已有的 translate（如居中位移），只在它的基础上向下 30px 起步 */
      var base = getComputedStyle(el).translate;
      var parts = [];
      var depth = 0;
      var baseStr = base === 'none' ? '' : base;
      for (var i = 0; i < baseStr.length; i++) {
        var ch = baseStr.charAt(i);
        if (ch === ' ' && depth === 0) { parts.push(''); continue; }
        if (ch === '(') depth += 1;
        if (ch === ')') depth -= 1;
        if (!parts.length) parts.push('');
        parts[parts.length - 1] += ch;
      }
      var x = parts[0] || '0px';
      var y = parts[1] || '0px';
      var z = parts[2] || '';
      return [
        { opacity: 0, translate: (x + ' calc(' + y + ' + 30px) ' + z).trim() },
        { opacity: 1, translate: (x + ' ' + y + ' ' + z).trim() }
      ];
    }
    function revealOptions() {
      return { duration: 800, easing: 'cubic-bezier(0.33, 1, 0.68, 1)', fill: 'both' };
    }
    function fadeInUp(el) {
      if (!el || typeof el.animate !== 'function') return null;
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
      return el.animate(revealKeyframes(el), revealOptions());
    }
    function initScrollReveal() {
      if (revealInited) return;
      revealInited = true;
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      if (typeof IntersectionObserver !== 'function') return;
      var els = Array.prototype.slice.call(shell.querySelectorAll(
        '.hl-head, .hl-track, .hl-controls, ' +
        '.lp-story .st-head, ' +
        '.lp-stack .sp-head, ' +
        '.lp-probe .lpp-head, .lp-probe .lpp-frame, ' +
        '.lp-tools .lt-head, .lp-tools .lt-panel, ' +
        '#lpDeploy .sec-head, #lpDeploy .os-tabs, #lpDeploy .os-panels, ' +
        '#lpFaq .faq-head, #lpFaq .faq-item, ' +
        '.cta-final .cta-card, .foot .foot-in'
      ));
      if (!els.length) return;
      /* 视口外的元素先由脚本用「暂停动画」预藏（不写 CSS，脚本失败 / 不支持时内容照常可见），
         进入视口再播放；滚动较快、观察器比画面晚到时，元素也不会先露一下再突然消失造成抖动 */
      var armed = new Map();
      function arm(el) {
        if (typeof el.animate !== 'function') return;
        try {
          var anim = el.animate(revealKeyframes(el), revealOptions());
          anim.pause();
          armed.set(el, anim);
        } catch (err) { /* 创建失败则保持可见 */ }
      }
      function release(el, play) {
        var anim = armed.get(el);
        if (!anim) { if (play) fadeInUp(el); return; }
        armed.delete(el);
        if (play) anim.play();
        else anim.cancel(); /* 被跳过的元素取消隐藏，滚回去时内容可见 */
      }
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          var el = entry.target;
          var rootTop = entry.rootBounds ? entry.rootBounds.top : 0;
          if (entry.isIntersecting) {
            io.unobserve(el);
            release(el, true);
            return;
          }
          /* 已经越过视口上方（点锚点 / 拖滚动条直接跳下去）：别让元素留在隐藏状态 */
          if (entry.boundingClientRect.bottom <= rootTop) {
            io.unobserve(el);
            release(el, false);
          }
        });
      }, { root: gate, threshold: 0, rootMargin: '0px 0px 40px 0px' });
      var view = gate.getBoundingClientRect();
      els.forEach(function (el) {
        var r = el.getBoundingClientRect();
        if (r.bottom <= view.top) return;
        if (r.top < view.bottom) { fadeInUp(el); return; }
        arm(el);
        io.observe(el);
      });
    }

    /* ---------- 第二页：了解功能（6 卡横排轨道：12px 间距 + 首尾居中留白 + CSS scroll-snap；鼠标拖动跟手、松手按最近卡 260ms 贝塞尔吸附；触屏原生滚动吸附；减少动态直达终态） ---------- */
    (function initHighlights() {
      var track = shell.querySelector('#hlTrack');
      if (!track) return;
      var cards = Array.prototype.slice.call(track.querySelectorAll('.hl-card'));
      if (!cards.length) return;
      var dotsWrap = shell.querySelector('#hlDots');
      var prevBtn = shell.querySelector('#hlPrev');
      var nextBtn = shell.querySelector('#hlNext');
      var dots = [];
      var active = 0;
      var raf = 0;
      var scrollLock = null;
      var snapRaf = 0;
      var snapSeq = 0;
      /* 与 CSS --hl-snap-dur / --hl-snap-ease 同一组参数：260ms、cubic-bezier(0.22, 1, 0.36, 1) */
      var HL_SNAP_MS = 260;
      var HL_SNAP_EASE = [0.22, 1, 0.36, 1];
      function prefersReduce() {
        return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      }
      /* 三次贝塞尔缓动求值：对 x(t)=u 二分反求参数 t 再取 y(t)（x1/x2 在 [0,1] 单调，精确到 1e-6） */
      function bezierEase(u) {
        if (u <= 0) return 0;
        if (u >= 1) return 1;
        var x1 = HL_SNAP_EASE[0], y1 = HL_SNAP_EASE[1], x2 = HL_SNAP_EASE[2], y2 = HL_SNAP_EASE[3];
        var lo = 0, hi = 1, t = u, i, mt, x;
        for (i = 0; i < 24; i++) {
          mt = 1 - t;
          x = 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t;
          if (Math.abs(x - u) < 1e-5) break;
          if (x < u) lo = t; else hi = t;
          t = (lo + hi) / 2;
        }
        var u1 = 1 - t;
        return 3 * u1 * u1 * t * y1 + 3 * u1 * t * t * y2 + t * t * t;
      }
      function padLeft() { return parseFloat(getComputedStyle(track).paddingLeft) || 0; }
      function gapSize() {
        var cs = getComputedStyle(track);
        return parseFloat(cs.columnGap || cs.gap) || 0;
      }
      function maxScroll() { return Math.max(0, track.scrollWidth - track.clientWidth); }
      function step() { return cards[0].getBoundingClientRect().width + gapSize(); }
      function targetLeft(i) {
        i = Math.max(0, Math.min(cards.length - 1, i));
        var left;
        if (i === 0) left = 0;
        else if (i === cards.length - 1) left = maxScroll();
        else left = cards[i].getBoundingClientRect().left - track.getBoundingClientRect().left + track.scrollLeft - padLeft();
        return Math.max(0, Math.min(maxScroll(), Math.round(left)));
      }
      function nearestIndex(left) {
        var n = cards.length;
        if (left <= 0) return 0;
        if (left >= maxScroll() - 0.5) return n - 1;
        var s = step();
        if (!s) return 0;
        return Math.max(0, Math.min(n - 1, Math.round(left / s)));
      }
      function syncControls() {
        dots.forEach(function (d, i) {
          var on = i === active;
          d.classList.toggle('is-on', on);
          if (on) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current');
        });
        cards.forEach(function (c, i) { c.classList.toggle('is-on', i === active); });
        if (prevBtn) prevBtn.disabled = active === 0;
        if (nextBtn) nextBtn.disabled = active === cards.length - 1;
      }
      function setActive(i) {
        i = Math.max(0, Math.min(cards.length - 1, i));
        if (i === active) { syncControls(); return; }
        active = i;
        syncControls();
      }
      /* 统一吸附动画：箭头 / 圆点 / 非激活卡 / 拖动松手共用。
         正常以 rAF 260ms 按 cubic-bezier(0.22,1,0.36,1) 从当前 scrollLeft 插值；reduce 直达终态；
         动画期间 .is-snapping 关闭浏览器 snap 防抢跑，并锁圆点；新动画会取消旧 rAF 并从当前位置接手 */
      function animateSnapTo(i, fromOverride) {
        i = Math.max(0, Math.min(cards.length - 1, i));
        snapSeq += 1;
        if (snapRaf) { cancelAnimationFrame(snapRaf); snapRaf = 0; }
        var from = typeof fromOverride === 'number' ? fromOverride : track.scrollLeft;
        var to = targetLeft(i);
        var reduce = prefersReduce();
        scrollLock = i;
        if (reduce || typeof requestAnimationFrame !== 'function' || Math.abs(to - from) <= 0.5) {
          track.classList.remove('is-snapping');
          track.scrollLeft = to;
          scrollLock = null;
          setActive(i);
          return;
        }
        track.classList.add('is-snapping');
        setActive(i);
        var seq = snapSeq;
        var start = 0;
        function frame(ts) {
          if (seq !== snapSeq) return;
          if (!start) start = ts;
          var elapsed = ts - start;
          var k = elapsed / HL_SNAP_MS;
          if (k < 0) k = 0;
          if (k > 1) k = 1;
          var pos = from + (to - from) * bezierEase(k);
          if (k >= 1 || Math.abs(to - pos) <= 0.5) {
            snapRaf = 0;
            track.scrollLeft = to;
            track.classList.remove('is-snapping');
            scrollLock = null;
            setActive(i);
            return;
          }
          track.scrollLeft = pos;
          snapRaf = requestAnimationFrame(frame);
        }
        snapRaf = requestAnimationFrame(frame);
      }
      function detectActive() {
        if (scrollLock !== null) return scrollLock;
        return nearestIndex(track.scrollLeft);
      }
      if (dotsWrap) {
        cards.forEach(function (card, i) {
          var b = document.createElement('button');
          b.type = 'button';
          b.className = 'hl-dot';
          var t = card.querySelector('h3');
          b.setAttribute('aria-label', '第 ' + (i + 1) + ' 张：' + (t ? t.textContent : '功能亮点'));
          b.addEventListener('click', function () { animateSnapTo(i); });
          dotsWrap.appendChild(b);
          dots.push(b);
        });
      }
      if (prevBtn) prevBtn.addEventListener('click', function () { animateSnapTo(active - 1); });
      if (nextBtn) nextBtn.addEventListener('click', function () { animateSnapTo(active + 1); });
      track.addEventListener('scroll', function () {
        if (raf) return;
        raf = requestAnimationFrame(function () {
          raf = 0;
          if (drag && drag.started) return; /* 拖动跟手期间不更新激活卡，松手后统一按最近卡吸附 */
          setActive(detectActive());
        });
      }, { passive: true });
      track.addEventListener('scrollend', function () {
        if (snapRaf || (drag && drag.started)) return; /* 自定义吸附动画中由帧循环收尾；拖动跟手期间不更新激活 */
        scrollLock = null;
        setActive(detectActive());
      });
      track.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowLeft') { e.preventDefault(); animateSnapTo(active - 1); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); animateSnapTo(active + 1); }
      });
      window.addEventListener('resize', function () {
        if (raf) cancelAnimationFrame(raf);
        raf = requestAnimationFrame(function () {
          raf = 0;
          if (snapRaf) return;
          setActive(detectActive());
        });
      });
      /* 鼠标拖拽（触屏 / 笔不接管，走原生滚动与 CSS snap）：拖过 4px 才进入拖拽并捕获指针；
         拖动中 scrollLeft 跟手且不写最终激活；松手按当前滚动位置最近一张做 260ms 吸附；
         单纯点击（<4px）不拦截，图片按钮可正常点开放大 */
      var drag = null;
      var suppressClick = false;
      track.addEventListener('dragstart', function (e) { e.preventDefault(); });
      track.addEventListener('pointerdown', function (e) {
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        drag = { x: e.clientX, left: track.scrollLeft, pointerId: e.pointerId, started: false };
      });
      window.addEventListener('pointermove', function (e) {
        if (!drag) return;
        if (e.pointerId !== undefined && drag.pointerId !== undefined && e.pointerId !== drag.pointerId) return;
        var dx = e.clientX - drag.x;
        if (!drag.started) {
          if (Math.abs(dx) < 4) return;
          drag.started = true;
          if (snapRaf || track.classList.contains('is-snapping')) {
            /* 吸附动画中再次拖动：取消旧动画，从当前滚动位置接手 */
            snapSeq += 1;
            if (snapRaf) { cancelAnimationFrame(snapRaf); snapRaf = 0; }
            scrollLock = null;
            drag.left = track.scrollLeft + dx;
          }
          track.classList.add('is-dragging');
          try { track.setPointerCapture(drag.pointerId); } catch (err) { /* 忽略 */ }
        }
        track.scrollLeft = Math.max(0, Math.min(maxScroll(), drag.left - dx));
      });
      function endDrag(e) {
        if (!drag) return;
        if (e && e.pointerId !== undefined && drag.pointerId !== undefined && e.pointerId !== drag.pointerId) return;
        var d = drag;
        drag = null;
        if (!d.started) return;
        suppressClick = true;
        setTimeout(function () { suppressClick = false; }, 120);
        /* 先读当前滚动位置与最近卡索引；保持 .is-dragging（snap 关闭）直到吸附动画接管，避免中途被浏览器弹回 */
        var left = track.scrollLeft;
        var target = nearestIndex(left);
        animateSnapTo(target, left);
        track.classList.remove('is-dragging');
        try { if (track.hasPointerCapture && track.hasPointerCapture(d.pointerId)) track.releasePointerCapture(d.pointerId); } catch (err) { /* 忽略 */ }
      }
      track.addEventListener('click', function (e) {
        if (suppressClick) { e.preventDefault(); e.stopPropagation(); }
      }, true);
      window.addEventListener('pointerup', function (e) { endDrag(e); });
      window.addEventListener('pointercancel', function (e) { endDrag(e); });
      /* 供放大按钮 / 视图切换按钮调用：点两侧卡片时先滑到它 */
      highlightGoTo = function (i) { animateSnapTo(i); };
      cards.forEach(function (card, i) {
        card.addEventListener('click', function (e) {
          if (suppressClick) return;
          if (i === active) return;
          animateSnapTo(i);
        });
      });
      track.classList.add('is-enhanced');
      setActive(0);
    })();

    /* ---------- 第四屏：滚动驱动文字逐句点亮（参考 Keepbay .sx-pin.lit 的滚动行程 + sticky 舞台） ---------- */
    var litSpans = Array.prototype.slice.call(shell.querySelectorAll('#lpRecon.lp-lit .lp-lit-phrase span'));
    var litRaf = 0;
    var litReduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    function updateLitPhrase() {
      litRaf = 0;
      if (!litSpans.length) return;
      var count;
      var reduce = litReduce && litReduce.matches;
      /* 仅减少动态 / 极矮屏静态全亮；桌面与手机都随滚动逐句点亮 */
      if (reduce || window.innerHeight <= 640) {
        count = litSpans.length;
      } else {
        var sec = shell.querySelector('#lpRecon.lp-lit');
        if (!sec) return;
        var navH = navEl ? navEl.getBoundingClientRect().height : 0;
        var rect = sec.getBoundingClientRect();
        var denom = Math.max(1, sec.offsetHeight - (window.innerHeight - navH));
        var p = Math.min(1, Math.max(0, (navH - rect.top) / denom));
        var t = Math.min(1, Math.max(0, (p - 0.05) / 0.80));
        count = Math.max(1, Math.ceil(t * litSpans.length));
      }
      for (var i = 0; i < litSpans.length; i++) {
        litSpans[i].classList.toggle('on', i < count);
      }
    }
    function scheduleLitPhrase() {
      if (!litRaf) litRaf = requestAnimationFrame(updateLitPhrase);
    }
    if (litSpans.length) {
      gate.addEventListener('scroll', scheduleLitPhrase, { passive: true });
      window.addEventListener('resize', scheduleLitPhrase);
      if (litReduce && litReduce.addEventListener) litReduce.addEventListener('change', scheduleLitPhrase);
      updateLitPhrase();
    }

    /* ---------- 与 08-account.js 的登录闸门生命周期对接（过期 / 未初始化 / 连接失败才自动弹登录框） ---------- */
    function onGateShown(hasMessage, needsSetup) {
      /* 登出 / 回到官网：把内存里保留的落地页原样挂回登录框之前（事件与状态不丢） */
      if (shell.parentNode !== gate) {
        var dlg = document.getElementById('landingLogin');
        gate.insertBefore(shell, dlg && dlg.parentNode === gate ? dlg : null);
      }
      if (hasMessage || needsSetup) openLogin();
      else { closeLogin(); gate.scrollTop = 0; }
      initScrollReveal();
      scheduleLitPhrase();
      try { document.dispatchEvent(new CustomEvent('lp-shell-restored')); } catch (e) { /* 忽略 */ }
    }
    function onGateHidden() {
      closeLogin();
      closeMenu();
      /* 登录进入主程序后整棵摘除落地页 DOM，避免演示卡片污染主程序与测试的全局 .record-card 选择器 */
      if (shell.parentNode === gate) gate.removeChild(shell);
    }
    window.NestLedgerLanding = {
      openLogin: openLogin,
      closeLogin: closeLogin,
      onGateShown: onGateShown,
      onGateHidden: onGateHidden
    };
  });
})();
