/* =========================================================
   Nest-API · landing-perks-stack.js
   官网第六屏（重做）：这些小优化，把繁琐留给工具
   - 版式参考 Keepbay「隐私与安全」：左对齐标题 + 大号双栏卡片堆叠；
     往下滑后面的卡片会盖上来，前一张随滚动略微缩小并压暗（sticky + --cs / --cd）
   - 卡片内容（保留原「内置目录」三件事并新增小优化）：
     1 内置目录：官方厂商 / 套餐档位 + 模型目录与厂商图标
     2 中转站：贴官网识别标题与 Logo + 一键读取 /models（只收目录不耗额度）
     3 额度总览：按用量类型分 5 桶，不同单位不硬加（新增）
     4 更新额度：加额度 / 减额度两种口径，实时预览（新增，可点切换）
     5 自定义标签：最多 5 个、五色、可被搜索命中（新增）
     6 多币种自动折算：10 种币种按内置参考汇率折成 CNY，可点币种试算（新增）
   旧版三卡「内置目录」副本由 landing-perks.js 暴露的 window.NestLandingPerksCopy()
   在接通测试之后插入（#lpPerksCatalog）。
   ========================================================= */
(function () {
  'use strict';

  var IC_SEARCH = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m15.8 15.8 4 4"/></svg>';
  var IC_LINK = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l2.2-2.2a4.5 4.5 0 0 0-6.4-6.4L11 6.6"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-2.2 2.2a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"/></svg>';
  var IC_CHECK = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.3 4.3L19 7"/></svg>';
  var IC_PLUS = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5.5v13M5.5 12h13"/></svg>';
  var IC_MINUS = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5.5 12h13"/></svg>';
  var IC_REFRESH = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11.2A8 8 0 0 0 5.7 6.8L4 8.4"/><path d="M4 4.2v4.4h4.4"/><path d="M4 12.8a8 8 0 0 0 14.3 4.4l1.7-1.6"/><path d="M20 19.8v-4.4h-4.4"/></svg>';

  var SECTION_HTML =
    '<section class="section lp-stack" id="lpPerks" aria-labelledby="lpPerksTitle">' +
    '  <div class="wrap">' +
    '    <header class="sp-head">' +
    '      <h2 id="lpPerksTitle">这些小优化，把繁琐留给工具</h2>' +
    '      <p class="sp-lead">内置目录、贴官网自动识别之外，还有一批每天都会顺手用到的小地方：额度按类型分桶、加额度不冲淡已用、标签随手贴、外币自动折算成人民币。</p>' +
    '    </header>' +

    '    <div class="sp-cards" id="spCards">' +

    /* ---------- 1. 内置目录 ---------- */
    '      <article class="sp-card" style="--i:0" data-sp-card aria-labelledby="spT1">' +
    '        <div class="sp-text">' +
    '          <h3 id="spT1">内置目录，选完就自动填好</h3>' +
    '          <p><b>22 家官方厂商，79 个套餐档位</b>选 Claude、ChatGPT、Kimi 或 DeepSeek，档位、官网参考价、接入地址与默认用量类型一并带出，不用再去官网逐个翻。</p>' +
    '          <p><b>59 个模型、19 家厂商图标</b>常用模型目录中英文都能搜，千问、Claude、豆包都认；官方订阅自动带入模型，中转站可以多选，卡片和详情里也带着厂商图标。</p>' +
    '        </div>' +
    '        <div class="sp-vis sp-vis-catalog">' +
    '          <div class="sp-cat-panel">' +
    '            <div class="sp-cat-head"><span class="sp-cat-title">内置目录</span><span class="sp-cat-meta" id="spSvcMeta">22 家厂商 · 79 个套餐档位</span></div>' +
    '            <div class="sp-logo-wall" id="spVendorWall" aria-hidden="true"></div>' +
    '            <div class="sp-cat-sep"></div>' +
    '            <div class="sp-cat-search"><span class="sp-cat-q">' + IC_SEARCH + '搜索模型：Claude / 千问 / 豆包</span><em id="spModelMeta"></em></div>' +
    '            <div class="sp-mchips" id="spModelChips"></div>' +
    '          </div>' +
    '          <p class="sp-vis-cap">选官方服务自动带出档位与模型；常用模型自带厂商图标，中英文都能搜。</p>' +
    '        </div>' +
    '      </article>' +

    /* ---------- 2. 官网识别 + 获取模型 ---------- */
    '      <article class="sp-card" style="--i:1" data-sp-card aria-labelledby="spT2">' +
    '        <div class="sp-text">' +
    '          <h3 id="spT2">贴个官网，标题、Logo 和模型都省得填</h3>' +
    '          <p><b>自动识别标题与 Logo</b>新建中转站时粘贴官网地址，自动读取站点标题和图标，名称与图标直接带入；已经手填过的名称不会被覆盖。</p>' +
    '          <p><b>一键获取可用模型</b>点「从站方获取模型」读取站方模型清单，勾选要用的即可保存；只收目录，不发对话请求，不消耗额度。</p>' +
    '          <p><b>认不出的站也能兜底</b>识别不到标题时按域名生成名称，模型列表里没有的也可以手动补。</p>' +
    '        </div>' +
    '        <div class="sp-vis sp-vis-site">' +
    '          <div class="sp-site-panel">' +
    '            <div class="sp-site-head"><span class="sp-site-tag">新建中转站</span><b>读取官网信息</b></div>' +
    '            <div class="sp-site-url">' + IC_LINK + '<span>https://</span><b>wudao.example</b><em>获取信息</em></div>' +
    '            <div class="sp-site-result">' +
    '              <span class="sp-site-logo">雾</span>' +
    '              <div class="sp-site-info"><b>雾岛中转</b><small>wudao.example · 已带入名称与图标</small></div>' +
    '              <span class="sp-ok">' + IC_CHECK + '已识别</span>' +
    '            </div>' +
    '            <div class="sp-site-models-head"><b>可用模型</b><span>只读 /models · 已选 4 个</span></div>' +
    '            <div class="sp-site-models">' +
    '              <span class="sp-fchip is-on">' + modelIconHtml('Claude Sonnet 5.5', 14) + '<i>Claude Sonnet 5.5</i><em>' + IC_CHECK + '</em></span>' +
    '              <span class="sp-fchip is-on">' + modelIconHtml('GPT-6.2 Astra', 14) + '<i>GPT-6.2 Astra</i><em>' + IC_CHECK + '</em></span>' +
    '              <span class="sp-fchip is-on">' + modelIconHtml('Gemini 4 Neon', 14) + '<i>Gemini 4 Neon</i><em>' + IC_CHECK + '</em></span>' +
    '              <span class="sp-fchip">' + modelIconHtml('Claude Opus 5.5', 14) + '<i>Claude Opus 5.5</i><em>' + IC_CHECK + '</em></span>' +
    '              <span class="sp-fchip">' + modelIconHtml('Qwen-4-Max', 14) + '<i>Qwen-4-Max</i><em>' + IC_CHECK + '</em></span>' +
    '              <span class="sp-fchip is-on">' + modelIconHtml('DeepSeek V4.1 Flash (1214)', 14) + '<i>DeepSeek V4.1 Flash (1214)</i><em>' + IC_CHECK + '</em></span>' +
    '            </div>' +
    '          </div>' +
    '          <p class="sp-vis-cap">贴官网自动带出标题与图标；点一下从站方拉取模型清单，勾选即保存。</p>' +
    '        </div>' +
    '      </article>' +

    /* ---------- 3. 额度总览分桶 ---------- */
    '      <article class="sp-card" style="--i:2" data-sp-card aria-labelledby="spT3">' +
    '        <div class="sp-text">' +
    '          <h3 id="spT3">不同单位，不硬加在一起</h3>' +
    '          <p><b>额度总览按用量类型分桶</b>Token 额度、金额余额、积分余额、按次额度、周期额度各算各的，不再把上亿 Token 和几百块余额加成一个没有意义的数。</p>' +
    '          <p><b>可切「按服务」逐条核对</b>每桶看合计、基准与已用比例，明细按余额从高到低排列；已用完、已放弃、已过期和没填余额的记录不进桶。</p>' +
    '          <p><b>缺基准就照实标</b>有记录没设基准时，直接标注「N 项未设基准」，不拿残缺数据硬算已用比例。</p>' +
    '        </div>' +
    '        <div class="sp-vis sp-vis-buckets">' +
    '          <div class="sp-big"><span>5</span><small>类额度</small></div>' +
    '          <p class="sp-big-cap">Token、金额、积分、按次、周期各算各的，不把不同单位硬加成一个数。</p>' +
    '          <ul class="sp-buckets" aria-label="额度总览分桶示例">' +
    '            <li><i class="bk-dot bk-token"></i><span>Token 额度</span><em>2.07 亿</em></li>' +
    '            <li><i class="bk-dot bk-money"></i><span>金额余额</span><em>¥26.40</em></li>' +
    '            <li><i class="bk-dot bk-credits"></i><span>积分余额</span><em>62,420.50</em></li>' +
    '            <li><i class="bk-dot bk-percall"></i><span>按次额度</span><em>96 次</em></li>' +
    '            <li><i class="bk-dot bk-quota"></i><span>周期额度</span><em>¥18.60</em></li>' +
    '          </ul>' +
    '        </div>' +
    '      </article>' +

    /* ---------- 4. 加额度 / 减额度 ---------- */
    '      <article class="sp-card" style="--i:3" data-sp-card aria-labelledby="spT4">' +
    '        <div class="sp-text">' +
    '          <h3 id="spT4">领了赠额，不冲淡已经用掉的部分</h3>' +
    '          <p><b>加额度：剩余与基准一起加</b>活动赠送或额外领取时，把新增数量加进剩余和基准，之前已用的金额保持不变，已用比例自然回落。</p>' +
    '          <p><b>减额度：只改剩余，基准留底</b>日常消耗只更新当前剩余，基准不动，已用比例按最新剩余重算；到期或换卡可勾选重置基准。</p>' +
    '          <p><b>改完立刻预览</b>弹窗里实时显示更新后的剩余、基准与已用比例，确认前就能看到结果；保存后卡片、表格、详情同步刷新。</p>' +
    '        </div>' +
    '        <div class="sp-vis sp-vis-quota">' +
    '          <div class="sp-quota-panel" id="spQuotaDemo">' +
    '            <div class="sp-qd-head"><b>更新额度</b><span>雾岛中转 · 周期额度</span></div>' +
    '            <div class="sp-qd-modes" role="group" aria-label="额度更新方式">' +
    '              <button type="button" class="is-on" data-sp-qmode="add" aria-pressed="true">' + IC_PLUS + '<span>加额度<small>活动赠送</small></span></button>' +
    '              <button type="button" data-sp-qmode="reduce" aria-pressed="false">' + IC_MINUS + '<span>减额度<small>正常消耗</small></span></button>' +
    '            </div>' +
    '            <div class="sp-qd-input"><span data-sp-q-label>本次新增</span><b data-sp-q-val>+ ¥20.00</b></div>' +
    '            <div class="sp-qd-preview">' +
    '              <div class="sp-qd-row"><span>剩余</span><b>¥18.60</b><i>→</i><strong data-sp-q-remain>¥38.60</strong></div>' +
    '              <div class="sp-qd-row" data-sp-q-base-row><span>基准</span><b>¥30.00</b><i>→</i><strong data-sp-q-base>¥50.00</strong></div>' +
    '              <div class="sp-qd-used"><span>已用比例</span><b>38%</b><i>→</i><strong data-sp-q-used>23%</strong></div>' +
    '              <div class="sp-qd-meter"><i class="is-before"></i><i class="is-after" data-sp-q-bar></i></div>' +
    '            </div>' +
    '            <p class="sp-qd-note" data-sp-q-note>已用金额仍是 ¥11.40：剩余与基准一起 +¥20.00，已用比例自然回落。</p>' +
    '          </div>' +
    '          <p class="sp-vis-cap">点一下切换「加额度 / 减额度」，两种口径的差别一眼看清。</p>' +
    '        </div>' +
    '      </article>' +

    /* ---------- 5. 自定义标签 ---------- */
    '      <article class="sp-card" style="--i:4" data-sp-card aria-labelledby="spT5">' +
    '        <div class="sp-text">' +
    '          <h3 id="spT5">标签随你定，搜索也认它</h3>' +
    '          <p><b>最多 5 个，五色区分</b>每条记录可加最多 5 个自定义标签，每个 16 字以内，自动去重、不区分大小写；卡片、表格与详情都会高亮显示。</p>' +
    '          <p><b>搜索框直接搜标签</b>输入标签名也能命中对应记录，和名称、备注、模型一起参与搜索，找「主力」「待观察」不用翻列表。</p>' +
    '          <p><b>导出、导入原样保留</b>标签跟着 JSON 备份一起走，换设备或合并恢复后不会丢。</p>' +
    '        </div>' +
    '        <div class="sp-vis sp-vis-tags">' +
    '          <div class="sp-tag-panel">' +
    '            <div class="sp-tp-head"><span class="sp-tp-logo">松</span><div><b>松塔API</b><small>中转站 · 使用中</small></div></div>' +
    '            <div class="sp-tp-label"><span>标签</span><em>5 / 5</em></div>' +
    '            <div class="sp-tp-tags">' +
    '              <span class="sp-tag tg-0">主力<i>×</i></span>' +
    '              <span class="sp-tag tg-1">备用<i>×</i></span>' +
    '              <span class="sp-tag tg-2">待观察<i>×</i></span>' +
    '              <span class="sp-tag tg-3">团队共用<i>×</i></span>' +
    '              <span class="sp-tag tg-4">薅羊毛<i>×</i></span>' +
    '            </div>' +
    '            <div class="sp-tp-search">' + IC_SEARCH + '<span>搜索</span><b>备用</b><em>命中 2 条</em></div>' +
    '            <div class="sp-tp-results">' +
    '              <span><i>雾</i>雾岛中转<em>备用</em></span>' +
    '              <span><i>旧</i>旧渡口API<em>备用</em></span>' +
    '            </div>' +
    '          </div>' +
    '          <p class="sp-vis-cap">最多 5 个 · 每个 16 字以内；卡片、表格、详情与搜索都认它。</p>' +
    '        </div>' +
    '      </article>' +

    /* ---------- 6. 多币种自动折算（可点币种试算） ---------- */
    '      <article class="sp-card" style="--i:5" data-sp-card aria-labelledby="spT6">' +
    '        <div class="sp-text">' +
    '          <h3 id="spT6">10 种币种，自动折算成人民币</h3>' +
    '          <p><b>10 种币种，内置参考汇率</b>人民币、美元、欧元、英镑、日元、港币、新加坡元、加拿大元、澳大利亚元、韩元，按内置参考汇率折成 CNY，月均支出与年化自动合计。</p>' +
    '          <p><b>卡片上仍显示原币金额</b>卡片和详情保留你填的原币写法，比如 $20 / 月；折算只用于统计口径，不会把原币金额偷偷改成人民币。</p>' +
    '          <p><b>统计口径统一</b>月均成本、年化支出、30 天内续费与累计充值都先折成 CNY 再相加，多币种混在一起也能对得上账。</p>' +
    '        </div>' +
    '        <div class="sp-vis sp-vis-currency">' +
    '          <div class="sp-cur-panel" id="spCurDemo">' +
    '            <div class="sp-cur-head"><b>多币种折算</b><span>内置参考汇率 · 仅用于统计</span></div>' +
    '            <div class="sp-cur-chips" id="spCurChips" role="group" aria-label="选择币种看折算示例"></div>' +
    '            <div class="sp-cur-calc">' +
    '              <div class="sp-cur-from"><span>原币金额</span><b data-sp-cur-from>$20.00 / 月</b><small data-sp-cur-name>美元 · 参考汇率 7.10</small></div>' +
    '              <i class="sp-cur-arrow">→</i>' +
    '              <div class="sp-cur-to"><span>折算人民币</span><b data-sp-cur-to>¥142.00 / 月</b><small>只用于统计口径</small></div>' +
    '            </div>' +
    '            <div class="sp-cur-note">卡片与详情仍显示原币金额，不改成人民币</div>' +
    '          </div>' +
    '          <p class="sp-vis-cap">点一下币种看折算示例；汇率是内置参考值，只用于统计折算。</p>' +
    '        </div>' +
    '      </article>' +

    '    </div>' +
    '  </div>' +
    '</section>';

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function () {
    try {
      var gate = document.getElementById('loginGate');
      if (!gate) return;
      var shell = gate.querySelector('.landing-shell');
      if (!shell || shell.querySelector('#lpPerks')) return;
      var anchor = shell.querySelector('#lpRecon');
      if (!anchor) return;
      anchor.insertAdjacentHTML('beforebegin', SECTION_HTML);
      initStack(gate);
    } catch (err) {
      if (window.console && console.warn) console.warn('landing-perks-stack init failed', err);
    }
  });

  function initStack(gate) {
    function $(id) { return document.getElementById(id); }
    function esc(v) {
      return String(v == null ? '' : v).replace(/[&<>"']/g, function (ch) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
      });
    }

    /* ---------- 1. 内置目录：厂商 logo 墙 + 模型 chips（读真实配置数量） ---------- */
    var services = (typeof OFFICIAL_SERVICES !== 'undefined' && OFFICIAL_SERVICES) ? OFFICIAL_SERVICES : [];
    var models = (typeof MODEL_OPTIONS !== 'undefined' && MODEL_OPTIONS) ? MODEL_OPTIONS : [];
    var totalPlans = services.reduce(function (n, s) { return n + (s.plans ? s.plans.length : 0); }, 0);
    var svcMeta = $('spSvcMeta');
    if (svcMeta && services.length) svcMeta.textContent = services.length + ' 家厂商 · ' + totalPlans + ' 个套餐档位';
    var wall = $('spVendorWall');
    if (wall) {
      wall.innerHTML = services.map(function (svc) {
        return '<span class="sp-logo" title="' + esc(svc.name) + '" style="--brand:' + esc(svc.color || '#2F8A86') + ';--soft:' + esc(svc.soft || '#E8F3F1') + '">' +
          '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><use href="#li-' + esc(svc.symbol || 'sparkle') + '"></use></svg>' +
        '</span>';
      }).join('');
    }
    var providerCount = {};
    models.forEach(function (m) { if (m.provider) providerCount[m.provider] = 1; });
    var providerTotal = Object.keys(providerCount).length;
    var modelMeta = $('spModelMeta');
    if (modelMeta && models.length) modelMeta.textContent = models.length + ' 个模型 · ' + providerTotal + ' 家厂商图标';
    var chips = $('spModelChips');
    if (chips) {
      var wanted = ['anthropic', 'openai', 'google', 'deepseek', 'zhipu'];
      var picked = [];
      wanted.forEach(function (prov) {
        for (var i = 0; i < models.length; i++) {
          if (models[i].provider === prov) { picked.push(models[i].name); break; }
        }
      });
      if (picked.length < 5) {
        for (var j = 0; j < models.length && picked.length < 5; j++) {
          if (picked.indexOf(models[j].name) === -1) picked.push(models[j].name);
        }
      }
      chips.innerHTML = picked.map(function (name) {
        return '<span class="sp-mchip">' + modelIconHtml(name, 14) + '<span>' + esc(name) + '</span></span>';
      }).join('');
    }

    /* ---------- 4. 更新额度演示：加额度 / 减额度切换 ---------- */
    var demo = $('spQuotaDemo');
    if (demo) {
      var Q_DATA = {
        add: { label: '本次新增', val: '+ ¥20.00', remain: '¥38.60', base: '¥50.00', used: '23%', bar: '23%', note: '已用金额仍是 ¥11.40：剩余与基准一起 +¥20.00，已用比例自然回落。' },
        reduce: { label: '更新后剩余', val: '¥12.00', remain: '¥12.00', base: '¥30.00', used: '60%', bar: '60%', note: '只改当前剩余 ¥12.00，基准 ¥30.00 留底，已用比例按最新剩余重算。' }
      };
      function setMode(mode) {
        var d = Q_DATA[mode] || Q_DATA.add;
        Array.prototype.slice.call(demo.querySelectorAll('.sp-qd-modes button')).forEach(function (b) {
          var on = b.getAttribute('data-sp-qmode') === mode;
          b.classList.toggle('is-on', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        var set = function (sel, text) { var el = demo.querySelector(sel); if (el) el.textContent = text; };
        set('[data-sp-q-label]', d.label);
        set('[data-sp-q-val]', d.val);
        set('[data-sp-q-remain]', d.remain);
        set('[data-sp-q-base]', d.base);
        set('[data-sp-q-used]', d.used);
        set('[data-sp-q-note]', d.note);
        var bar = demo.querySelector('[data-sp-q-bar]');
        if (bar) bar.style.width = d.bar;
        demo.classList.toggle('is-reduce', mode === 'reduce');
      }
      demo.addEventListener('click', function (ev) {
        var btn = ev.target instanceof Element ? ev.target.closest('button[data-sp-qmode]') : null;
        if (!btn) return;
        setMode(btn.getAttribute('data-sp-qmode'));
      });
      setMode('add');
    }

    /* ---------- 6. 多币种折算演示：点币种切换示例 ---------- */
    var curDemo = $('spCurDemo');
    if (curDemo && typeof CURRENCIES !== 'undefined' && typeof CURRENCY_ORDER !== 'undefined') {
      var CUR_SAMPLE = { CNY: 20, USD: 20, EUR: 20, GBP: 20, JPY: 2000, HKD: 20, SGD: 20, CAD: 20, AUD: 20, KRW: 20000 };
      var curChips = $('spCurChips');
      var curCodes = CURRENCY_ORDER.filter(function (code) { return !!CURRENCIES[code]; });
      function fmtMoney(n) {
        var v = Math.round(Number(n) * 100) / 100;
        return (Number.isInteger(v) ? v.toFixed(2) : v.toFixed(2)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      }
      function renderCur(code) {
        var meta = CURRENCIES[code] || CURRENCIES.USD;
        var amt = CUR_SAMPLE[code] || 20;
        var cny = (typeof cnyFrom === 'function') ? cnyFrom(amt, code) : amt * (meta.rate || 1);
        var fromEl = curDemo.querySelector('[data-sp-cur-from]');
        var toEl = curDemo.querySelector('[data-sp-cur-to]');
        var nameEl = curDemo.querySelector('[data-sp-cur-name]');
        if (fromEl) fromEl.textContent = meta.symbol + fmtMoney(amt) + ' / 月';
        if (toEl) toEl.textContent = '¥' + (Math.round(cny * 100) / 100).toFixed(2) + ' / 月';
        if (nameEl) nameEl.textContent = meta.label + ' · 参考汇率 ' + (meta.rate >= 0.1 ? Number(meta.rate).toFixed(2) : String(meta.rate));
        if (curChips) {
          Array.prototype.slice.call(curChips.querySelectorAll('button[data-cur]')).forEach(function (b) {
            var on = b.getAttribute('data-cur') === code;
            b.classList.toggle('is-on', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
          });
        }
      }
      if (curChips) {
        curChips.innerHTML = curCodes.map(function (code) {
          var m = CURRENCIES[code];
          return '<button type="button" data-cur="' + esc(code) + '" title="' + esc(m.label) + '" aria-pressed="' + (code === 'USD' ? 'true' : 'false') + '"' + (code === 'USD' ? ' class="is-on"' : '') + '>' + esc(m.symbol) + '</button>';
        }).join('');
        curChips.addEventListener('click', function (ev) {
          var btn = ev.target instanceof Element ? ev.target.closest('button[data-cur]') : null;
          if (!btn) return;
          renderCur(btn.getAttribute('data-cur'));
        });
      }
      renderCur('USD');
    }

    /* ---------- 堆叠滚动：前一张随下一张盖上来略微缩小并压暗 ---------- */
    var cards = Array.prototype.slice.call(document.querySelectorAll('#lpPerks .sp-card'));
    if (!cards.length) return;
    var sectionEl = document.getElementById('lpPerks');
    var navEl = gate.querySelector('.nav');
    var mqReduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var mqShort = window.matchMedia ? window.matchMedia('(max-height: 640px)') : null;
    var raf = 0;
    function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
    function resetCards() {
      cards.forEach(function (c) {
        c.style.removeProperty('--cs');
        c.style.removeProperty('--cd');
      });
    }
    function updateCards() {
      raf = 0;
      if (!gate || !gate.clientWidth) return;
      if (sectionEl && navEl) {
        var nh = Math.round(navEl.getBoundingClientRect().height || 86) + 'px';
        if (sectionEl.style.getPropertyValue('--sp-nav') !== nh) sectionEl.style.setProperty('--sp-nav', nh);
      }
      if ((mqReduce && mqReduce.matches) || (mqShort && mqShort.matches)) { resetCards(); return; }
      for (var i = 0; i < cards.length - 1; i++) {
        var cur = cards[i];
        var next = cards[i + 1];
        var nr = next.getBoundingClientRect();
        var cr = cur.getBoundingClientRect();
        var stuckNext = parseFloat(window.getComputedStyle(next).top) || 110;
        var travel = Math.max(120, cr.height * 0.66);
        var p = clamp01((stuckNext + travel - nr.top) / travel);
        cur.style.setProperty('--cs', (1 - 0.042 * p).toFixed(4));
        cur.style.setProperty('--cd', (0.24 * p).toFixed(4));
      }
      var last = cards[cards.length - 1];
      if (last) { last.style.removeProperty('--cs'); last.style.removeProperty('--cd'); }
    }
    function schedule() {
      if (raf) return;
      raf = (window.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); })(updateCards);
    }
    gate.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    if (window.matchMedia) {
      ['(max-width: 900px)', '(prefers-reduced-motion: reduce)', '(max-height: 640px)'].forEach(function (q) {
        var m = window.matchMedia(q);
        if (m.addEventListener) m.addEventListener('change', schedule);
        else if (m.addListener) m.addListener(schedule);
      });
    }
    updateCards();
  }
})();
