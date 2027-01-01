/* =========================================================
   Nest台账 · sidebar-tags.js
   侧栏「标签」分类模块（O3）：
   - 汇总全部记录的 tags（小写去重合并，保留首次出现的写法），按包含该标签的记录数降序 → 首次出现顺序排序
   - 点击标签经 NL.shell.jumpTag 单选筛选（再点同标签取消），与主搜索 / 状态 chip / 类型 tab AND 叠加
   - 标签数 > 6 时收起前 6 项 + 展开 / 收起按钮；激活标签不在前 6 时替换第 6 项保持可见；展开状态仅内存
   - 无标签时整区隐藏（不显示空标题）；不写本地存储、不发网络请求、不使用内联事件
   通过 NestLedgerModules 挂接，暴露 NL.sidebarTags = { render }。
   ========================================================= */
(function () {
  'use strict';

  window.NestLedgerModules = window.NestLedgerModules || [];
  window.NestLedgerModules.push(function (NL) {
    var PREVIEW = 6;
    var expanded = false;
    var bound = false;
    var sideTags = null;
    var listEl = null;
    var toggleEl = null;

    function activeTag() {
      return (typeof filters !== 'undefined' && filters && typeof filters.tag === 'string') ? filters.tag : '';
    }

    /* 汇总：records 顺序 + 记录内 tags 顺序 → 首次出现序；同一记录内重复写法只计一次 */
    function collectTags() {
      var records = (typeof state !== 'undefined' && state && Array.isArray(state.records)) ? state.records : [];
      var map = Object.create(null);
      var order = 0;
      records.forEach(function (r) {
        var tags = (r && Array.isArray(r.tags)) ? r.tags : [];
        var seen = Object.create(null);
        tags.forEach(function (raw) {
          var label = String(raw == null ? '' : raw).trim();
          if (!label) return;
          var key = label.toLowerCase();
          if (seen[key]) return;
          seen[key] = true;
          if (!map[key]) map[key] = { label: label, count: 0, order: order++ };
          map[key].count += 1;
        });
      });
      var list = Object.keys(map).map(function (k) { return map[k]; });
      list.sort(function (a, b) { return (b.count - a.count) || (a.order - b.order); });
      return list;
    }

    /* 单项 DOM 全部用 createElement / textContent，标签文本天然转义，不拼接 HTML */
    function buildItem(tag, index, active) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nav-item side-tag-item' + (active ? ' is-on' : '');
      btn.setAttribute('data-side-tag', tag.label);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      var dot = document.createElement('i');
      dot.className = 'side-tag-dot tg-' + (index % 5);
      dot.setAttribute('aria-hidden', 'true');
      var name = document.createElement('span');
      name.className = 'side-tag-name';
      name.textContent = tag.label;
      name.title = tag.label;
      var count = document.createElement('span');
      count.className = 'nav-count';
      count.textContent = String(tag.count);
      btn.appendChild(dot);
      btn.appendChild(name);
      btn.appendChild(count);
      return btn;
    }

    /* 仅重建标签区 DOM：不调用 renderAll、不派发循环事件 */
    function render() {
      if (!sideTags || !listEl || !toggleEl) return;
      var tags = collectTags();
      if (!tags.length) {
        sideTags.hidden = true;
        listEl.textContent = '';
        toggleEl.hidden = true;
        toggleEl.setAttribute('aria-expanded', 'false');
        toggleEl.textContent = '';
        return;
      }
      sideTags.hidden = false;
      var activeKey = String(activeTag() || '').toLowerCase();
      var activeIndex = -1;
      for (var i = 0; i < tags.length; i++) {
        if (activeKey && tags[i].label.toLowerCase() === activeKey) { activeIndex = i; break; }
      }
      var collapsible = tags.length > PREVIEW;
      var showCount = tags.length;
      if (collapsible && !expanded) {
        showCount = PREVIEW;
        if (activeIndex >= PREVIEW) showCount = PREVIEW - 1;
      }
      var frag = document.createDocumentFragment();
      for (var k = 0; k < showCount; k++) {
        frag.appendChild(buildItem(tags[k], k, k === activeIndex));
      }
      /* 收起态且激活标签在前 6 项之外：用激活标签替换第 6 项，仍显示 6 项并保持选中 */
      if (collapsible && !expanded && activeIndex >= PREVIEW) {
        frag.appendChild(buildItem(tags[activeIndex], activeIndex, true));
      }
      listEl.textContent = '';
      listEl.appendChild(frag);
      if (collapsible) {
        toggleEl.hidden = false;
        toggleEl.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        toggleEl.textContent = expanded ? '收起标签' : '展开全部标签（+' + (tags.length - PREVIEW) + '）';
      } else {
        toggleEl.hidden = true;
        toggleEl.setAttribute('aria-expanded', 'false');
        toggleEl.textContent = '';
      }
    }

    function bind() {
      if (bound) return;
      bound = true;
      listEl.addEventListener('click', function (event) {
        var btn = (event.target && event.target.closest) ? event.target.closest('.side-tag-item') : null;
        if (!btn || !listEl.contains(btn)) return;
        var tag = btn.getAttribute('data-side-tag') || '';
        if (window.NestLedger && window.NestLedger.shell && typeof window.NestLedger.shell.jumpTag === 'function') {
          window.NestLedger.shell.jumpTag(tag);
        }
      });
      toggleEl.addEventListener('click', function () {
        expanded = !expanded;
        render();
      });
    }

    function mount() {
      if (document.getElementById('sideTags')) return;
      var nav = document.querySelector('.side .side-nav');
      if (!nav) return;
      sideTags = document.createElement('div');
      sideTags.id = 'sideTags';
      sideTags.className = 'side-tags';
      sideTags.hidden = true;
      var title = document.createElement('p');
      title.className = 'nav-label';
      title.textContent = '标签';
      listEl = document.createElement('div');
      listEl.id = 'sideTagList';
      listEl.className = 'side-tags-list';
      toggleEl = document.createElement('button');
      toggleEl.type = 'button';
      toggleEl.id = 'sideTagsToggle';
      toggleEl.className = 'side-tags-toggle';
      toggleEl.setAttribute('aria-expanded', 'false');
      toggleEl.hidden = true;
      sideTags.appendChild(title);
      sideTags.appendChild(listEl);
      sideTags.appendChild(toggleEl);
      nav.appendChild(sideTags);
      bind();
    }

    mount();
    render();
    if (NL && typeof NL === 'object') NL.sidebarTags = { render: render };
  });
})();
