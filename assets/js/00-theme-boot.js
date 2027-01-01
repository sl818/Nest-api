'use strict';
/* 首屏防闪：优先按缓存偏好（仅主题，不含业务数据）与系统偏好设置 data-theme，避免深色用户看到白屏闪一下。
   必须在 <head> 中同步执行且位于所有 CSS <link> 之前（不能加 defer / async），T5 由 index.html 内联脚本外置而来。 */
(function () {
  var p = 'system';
  try { p = window.localStorage.getItem('nest-theme') || 'system'; } catch (e) {}
  var dark = p === 'dark' || (p !== 'light' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
})();
