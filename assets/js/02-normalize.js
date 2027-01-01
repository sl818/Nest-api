/* =========================================================
   Nest台账 · 02-normalize.js
   （由 index.html 拆分；数据归一化、金额与日期格式化）
   ========================================================= */
'use strict';

  /* =======================================================
     Data normalisation
     ======================================================= */
  function firstDefined() {
    for (let i = 0; i < arguments.length; i++) {
      const v = arguments[i];
      if (v !== undefined && v !== null && v !== '') return v;
    }
    return undefined;
  }
  /* 纯空白整理（不截断长度；超长字段交服务端 nest_str() 按字符上限截断，前端仅做上限提示） */
  function plainText(value) {
    return String(value == null ? '' : value).trim();
  }
  function normalizeCategory(v) {
    const s = String(v == null ? '' : v).trim().toLowerCase();
    if (['relay', '中转站', '中转', 'api 中转站', 'api中转站', 'relay_station', 'relay-station'].indexOf(s) !== -1) return 'relay';
    return 'subscription';
  }
  function normalizeStatus(v) {
    const s = String(v == null ? '' : v).trim().toLowerCase();
    const map = {
      testing: 'testing', '待测': 'testing', '测试': 'testing',
      ready: 'ready', '待使用': 'ready', '待启用': 'ready', '待激活': 'ready', '未使用': 'ready', '待开通': 'ready', pending: 'ready', unused: 'ready',
      active: 'active', using: 'active', '使用中': 'active', '进行中': 'active',
      used: 'used', used_up: 'used', exhausted: 'used', '已用完': 'used', '用完': 'used',
      abandoned: 'abandoned', abandon: 'abandoned', '已放弃': 'abandoned', '放弃': 'abandoned', '已暂停': 'abandoned', '暂停': 'abandoned', '暂缓': 'abandoned', paused: 'abandoned', '已结束': 'abandoned', '结束': 'abandoned', ended: 'abandoned', '弃选': 'abandoned', rejected: 'abandoned',
      expired: 'expired', '已过期': 'expired', '过期': 'expired',
      low: 'low', '待充值': 'low', '待续费': 'low'
    };
    return map[s] || 'testing';
  }
  function normalizeBilling(v) {
    const s = String(v == null ? '' : v).trim().toLowerCase();
    const map = {
      yearly: 'yearly', year: 'yearly', annual: 'yearly', '年付': 'yearly', '年': 'yearly',
      monthly: 'monthly', month: 'monthly', '月付': 'monthly', '月': 'monthly',
      free: 'free', '免费': 'free', '免费版': 'free', '免费周期': 'free', '0元': 'free',
      weekly: 'weekly', week: 'weekly', '周付': 'weekly', '周': 'weekly', '周卡': 'weekly',
      payg: 'payg', '按量': 'payg', '按量计费': 'payg', '按次': 'payg', '无周期': 'payg', '充值': 'payg',
      prepaid: 'prepaid', balance: 'prepaid', '余额制': 'prepaid', '余额计费': 'prepaid'
    };
    return map[s] || 'monthly';
  }
  function normalizeEndpoint(raw) {
    let s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    if (/\s/.test(s)) return null;
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s;
    try {
      const u = new URL(s);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      if (!u.hostname) return null;
      return s;
    } catch (e) { return null; }
  }
  function roundMoney(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }
  function normalizeMoneyValue(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') {
      if (!Number.isFinite(v) || v < 0) return null;
      return Math.min(99999999.99, roundMoney(v));
    }
    const s = String(v).trim().replace(/[¥￥,\s]/g, '');
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    const n = Number(s);
    if (!Number.isFinite(n) || n < 0) return null;
    return Math.min(99999999.99, roundMoney(n));
  }
  function parseMoneyInput(raw) {
    const s = String(raw == null ? '' : raw).trim().replace(/[¥￥,\s]/g, '');
    if (!s) return { ok: true, value: null };
    if (!/^\d+(\.\d{1,2})?$/.test(s)) return { ok: false, value: null };
    const n = Number(s);
    if (!Number.isFinite(n) || n > 99999999.99) return { ok: false, value: null };
    return { ok: true, value: roundMoney(n) };
  }
  function normalizeCurrency(value) {
    const raw = String(value == null ? '' : value).trim();
    if (!raw) return 'CNY';
    const up = raw.toUpperCase();
    if (CURRENCIES[up]) return up;
    const map = {
      '¥': 'CNY', '￥': 'CNY', 'RMB': 'CNY', '元': 'CNY', '人民币': 'CNY', 'CNY¥': 'CNY',
      '$': 'USD', 'US$': 'USD', '美元': 'USD', 'USD$': 'USD',
      '€': 'EUR', '欧元': 'EUR',
      '£': 'GBP', '英镑': 'GBP',
      'JPY': 'JPY', 'JP¥': 'JPY', '日元': 'JPY',
      'HK$': 'HKD', '港币': 'HKD', '港元': 'HKD',
      'S$': 'SGD', 'SG$': 'SGD', '新元': 'SGD', '新加坡元': 'SGD',
      'C$': 'CAD', 'CA$': 'CAD', '加元': 'CAD', '加拿大元': 'CAD',
      'A$': 'AUD', 'AU$': 'AUD', '澳元': 'AUD', '澳大利亚元': 'AUD',
      '₩': 'KRW', '韩元': 'KRW'
    };
    return map[raw] || map[up] || 'CNY';
  }
  function currencyMeta(code) {
    return CURRENCIES[normalizeCurrency(code)] || CURRENCIES.CNY;
  }
  function cnyFrom(amount, currency) {
    const n = Number(amount);
    if (!Number.isFinite(n)) return 0;
    return n * currencyMeta(currency).rate;
  }
  function detectCurrencyInText(raw) {
    const s = String(raw == null ? '' : raw);
    if (!s) return null;
    if (/HK\$|HKD|港币|港元/i.test(s)) return 'HKD';
    if (/US\$|USD|美元/i.test(s)) return 'USD';
    if (/SG\$|S\$|SGD|新加坡元|新元/i.test(s)) return 'SGD';
    if (/CA\$|C\$|CAD|加拿大元|加元/i.test(s)) return 'CAD';
    if (/AU\$|A\$|AUD|澳大利亚元|澳元/i.test(s)) return 'AUD';
    if (/JP¥|JPY|日元/i.test(s)) return 'JPY';
    if (/EUR|欧元|€/i.test(s)) return 'EUR';
    if (/GBP|英镑|£/i.test(s)) return 'GBP';
    if (/KRW|韩元|₩/i.test(s)) return 'KRW';
    if (/CN¥|CNY|RMB|人民币|元|¥|￥/i.test(s)) return 'CNY';
    if (/\$/.test(s)) return 'USD';
    return null;
  }
  /* 解析付款输入：接受纯数字，也接受 $20 / 20 USD / HK$ 88 / 150元 等写法 */
  function parsePriceInput(raw) {
    const text = String(raw == null ? '' : raw);
    const detected = detectCurrencyInText(text);
    const s = text
      .replace(/US\$|HK\$|SG\$|S\$|CA\$|C\$|AU\$|A\$|CN¥|JP¥/gi, '')
      .replace(/CNY|RMB|USD|EUR|GBP|JPY|HKD|SGD|CAD|AUD|KRW/gi, '')
      .replace(/人民币|新加坡元|加拿大元|澳大利亚元|美元|欧元|英镑|日元|港币|港元|新元|加元|澳元|韩元|元/g, '')
      .replace(/[¥￥$€£₩,，\s]/g, '');
    if (!s) return { ok: true, value: null, currency: detected };
    if (!/^\d+(\.\d{1,2})?$/.test(s)) return { ok: false, value: null, currency: detected };
    const n = Number(s);
    if (!Number.isFinite(n) || n > 99999999.99) return { ok: false, value: null, currency: detected };
    return { ok: true, value: roundMoney(n), currency: detected };
  }
  function normalizeDateValue(v) {
    if (v === null || v === undefined || v === '') return '';
    const m = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/.exec(String(v).trim());
    if (!m) return '';
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (y < 1970 || y > 2100) return '';
    const dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return '';
    return y + '-' + pad2(mo) + '-' + pad2(d);
  }
  function splitModels(input) {
    const arr = Array.isArray(input) ? input : String(input == null ? '' : input).split(/[,，、;；\n]+/);
    const out = [];
    const seen = new Set();
    for (let i = 0; i < arr.length; i++) {
      const item = String(arr[i] == null ? '' : arr[i]).trim().replace(/\s+/g, ' ');
      if (!item) continue;
      const key = item.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
      if (out.length >= 24) break;
    }
    return out;
  }
  function normalizeIsoDate(v) {
    if (!v) return null;
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }
  /* =======================================================
     中转站计费体系辅助（2026-12-21 重构）
     付费方式由 billing 推导；额度形态为 usageType；额度数值常用 quotaBalance / quotaBase
     ======================================================= */
  const QUOTA_MAX_VALUE = 9999999999.9999;
  /* 额度支持最多四位小数（中转站常见 10.0003） */
  function roundQuotaNumber(n) { return Math.round((Number(n) + Number.EPSILON) * 10000) / 10000; }
  function normalizeQuotaUnitKey(value) { return freeUnitKey(value); }
  /* 解析额度数值：支持 130000000 / 1.3亿 / 2万 / 12,800 / 10.0003 / 5000 Credits 等写法 */
  function parseQuotaInput(raw) {
    if (raw === null || raw === undefined || raw === '') return { ok: true, value: null };
    if (typeof raw === 'number') {
      if (!Number.isFinite(raw) || raw < 0 || raw > QUOTA_MAX_VALUE) return { ok: false, value: null };
      return { ok: true, value: roundQuotaNumber(raw) };
    }
    let s = String(raw).trim();
    if (!s) return { ok: true, value: null };
    s = s.replace(/[,\s，]/g, '').replace(/^[¥￥$€£₩]+/, '');
    let mult = 1;
    let numPart = '';
    const unitMatch = /^(\d+(?:\.\d+)?)(亿|万|[kKmMwW])(?:[a-zA-Z\u4e00-\u9fa5]*)$/.exec(s);
    if (unitMatch) {
      numPart = unitMatch[1];
      const unit = unitMatch[2];
      if (unit === '亿') mult = 100000000;
      else if (unit === '万' || unit.toLowerCase() === 'w') mult = 10000;
      else if (unit.toLowerCase() === 'k') mult = 1000;
      else if (unit.toLowerCase() === 'm') mult = 1000000;
    } else {
      const plain = /^(\d+(?:\.\d+)?)[a-zA-Z\u4e00-\u9fa5%]+$/.exec(s);
      if (plain) numPart = plain[1];
      else if (/^\d+(?:\.\d+)?$/.test(s)) numPart = s;
      else return { ok: false, value: null };
    }
    const n = roundQuotaNumber(Number(numPart) * mult);
    if (!Number.isFinite(n) || n < 0 || n > QUOTA_MAX_VALUE) return { ok: false, value: null };
    return { ok: true, value: n };
  }
  function normalizeQuotaNumber(v) {
    const parsed = parseQuotaInput(v);
    return parsed.ok ? parsed.value : null;
  }
  function trimQuotaText(n) {
    const s = String(roundQuotaNumber(n));
    return s.indexOf('.') === -1 ? s : s.replace(/\.?0+$/, '');
  }
  /* Token 数量：亿 / 万 紧凑显示；其他形态在调用处用 formatQuotaValue */
  function formatQuotaCompact(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return '0';
    const abs = Math.abs(v);
    if (abs >= 100000000) return trimQuotaText(v / 100000000) + '亿';
    if (abs >= 10000) return trimQuotaText(v / 10000) + '万';
    return trimQuotaText(v);
  }
  /* 余额 / 次数 / 积分：整数不带小数，非整数至少两位、最多四位（10.0003 原样展示） */
  function formatQuotaValue(n) {
    const v = roundQuotaNumber(n);
    if (!Number.isFinite(v)) return '0';
    const isInt = Math.abs(v - Math.round(v)) < 0.00001;
    return v.toLocaleString('zh-CN', { minimumFractionDigits: isInt ? 0 : 2, maximumFractionDigits: 4 });
  }
  function formatQuotaMoney(n) {
    const v = roundQuotaNumber(n);
    if (!Number.isFinite(v)) return '0.00';
    return v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  }
  function normalizeRelayUsageKey(value) {
    const raw = String(value == null ? '' : value).trim();
    if (!raw) return '';
    const compact = raw.toLowerCase().replace(/\s+/g, '');
    const map = {
      balance: 'balance', '余额型': 'balance',
      token: 'token', 'token额度型': 'token',
      percall: 'percall', '按次型': 'percall',
      quota: 'quota', '周期额度型': 'quota', '订阅额度型': 'quota',
      credits: 'credits', '积分型': 'credits',
      window: 'window', '窗口型': 'window',
      ratelimit: 'ratelimit', '包月限速型': 'ratelimit',
      trial: 'trial', '兑换/试用型': 'trial', '兑换试用型': 'trial', '兑换型': 'trial', '试用型': 'trial',
      custom: 'custom', '自定义': 'custom'
    };
    return map[compact] || '';
  }
  function normalizeSubscriptionUsageKey(value) {
    const compact = String(value == null ? '' : value).trim().toLowerCase().replace(/\s+/g, '');
    if (!compact) return '';
    if (compact === 'window' || compact === '窗口型' || compact === '窗口') return 'window';
    if (compact === 'quota' || compact === '订阅额度型' || compact === '订阅额度' || compact === '周期额度型') return 'quota';
    if (compact === 'balance' || compact === 'prepaid' || compact === '余额制' || compact === '余额') return 'balance';
    return '';
  }
  /* 官方订阅 V2 手动用量字段归一（窗口型百分比 / 订阅额度型单位与总量 / 余额） */
  function normalizeUsagePct(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    if (!Number.isFinite(n)) return null;
    return Math.max(0, Math.min(100, Math.round(n * 100) / 100));
  }
  function normalizeUsageUnitKey(value) {
    const compact = String(value == null ? '' : value).trim().toLowerCase().replace(/\s+/g, '');
    if (!compact) return '';
    if (compact === 'requests' || compact === 'request' || compact === '次' || compact === '次数' || compact === '按次') return 'requests';
    if (compact === 'points' || compact === 'point' || compact === '积分') return 'points';
    if (compact === 'credits' || compact === 'credit') return 'credits';
    if (compact === 'tokens' || compact === 'token') return 'tokens';
    if (compact === 'money' || compact === 'cny' || compact === '金额' || compact === '元' || compact === '余额') return 'money';
    if (compact === 'custom' || compact === '自定义' || compact === '自定义单位') return 'custom';
    return '';
  }
  function normalizeUsageResetCycle(value) {
    const compact = String(value == null ? '' : value).trim().toLowerCase().replace(/\s+/g, '');
    if (!compact) return '';
    if (compact === 'daily' || compact === '每日' || compact === '每日重置') return 'daily';
    if (compact === 'weekly' || compact === '每周' || compact === '每周重置') return 'weekly';
    if (compact === 'monthly' || compact === '每月' || compact === '每月重置') return 'monthly';
    if (compact === 'billing_cycle' || compact === 'billingcycle' || compact === '随订阅周期' || compact === '随订阅周期重置' || compact === '订阅周期') return 'billing_cycle';
    return '';
  }
  function normalizeUsageNumber(value) {
    const n = normalizeQuotaNumber(value);
    if (n === null || n < 0) return null;
    return n;
  }
  function joinQuotaNote(base, add) {
    const a = String(base || '').trim();
    const b = String(add || '').trim();
    if (!b) return a;
    if (!a) return b;
    if (a.indexOf(b) !== -1) return a;
    return a + ' · ' + b;
  }
  /* 旧用量类型 → 新计费体系（前端归一化与后端 nest_migrate_relay_fields 保持同口径） */
  function migrateRelayUsageFields(fields) {
    const f = fields || {};
    let billing = f.billing || 'monthly';
    let key = f.usageType || '';
    let paramA = String(f.usageParamA || '');
    let paramB = String(f.usageParamB || '');
    let note = String(f.quotaNote || '');
    let unit = normalizeQuotaUnitKey(f.quotaUnit);
    let base = f.quotaBase === undefined ? null : f.quotaBase;
    let price = f.price === undefined ? null : f.price;

    if (key === 'credits') { /* 积分型 → 余额型 + 单位积分 */
      key = 'balance';
      unit = 'credits';
      if (base === null || base === undefined) {
        const parsedBase = normalizeQuotaNumber(paramA);
        if (parsedBase !== null) base = parsedBase;
        else if (paramA) note = joinQuotaNote(note, '积分总量 ' + paramA);
      }
      if (paramB) note = joinQuotaNote(note, '重置周期 ' + paramB);
      paramA = '';
      paramB = '';
    } else if (key === 'window') { /* 窗口型 → 周期额度型 + 重置节奏 */
      key = 'quota';
      if (paramB) note = joinQuotaNote(note, '原每周窗额度 ' + paramB);
      paramB = '5 小时窗 / 每周窗';
    } else if (key === 'ratelimit') { /* 包月限速型 → 周期额度型 + 备注 */
      const bits = [];
      if (paramA) bits.push('并发 ' + paramA);
      if (paramB) bits.push('RPM ' + paramB);
      note = joinQuotaNote(note, '原包月限速型' + (bits.length ? '：' + bits.join(' / ') : ''));
      key = 'quota';
      paramA = '不限量';
      paramB = '随卡周期';
    } else if (key === 'custom') { /* 自定义 → 备注承载 */
      const bits = [];
      if (paramA) bits.push(paramA);
      if (paramB) bits.push(paramB);
      note = joinQuotaNote(note, '原自定义' + (bits.length ? '：' + bits.join(' / ') : ''));
      key = '';
      paramA = '';
      paramB = '';
    } else if (key === 'trial') { /* 兑换 / 试用型 → 免费试用（无形态） */
      const freeQuota = paramB;
      const freeExpire = paramA;
      billing = 'free';
      price = null;
      key = '';
      paramA = freeQuota;
      paramB = freeExpire;
    }

    if (billing === 'free') {
      key = '';
      /* 免费试用保留计量方式：按 Token / 站内积分 / 站内余额 */
      unit = normalizeQuotaUnitKey(unit);
    } else if (key === 'balance' || key === 'percall') {
      if (billing !== 'payg') billing = 'payg'; /* 余额 / 按次只能按量充值 */
    } else if (key === 'quota') {
      if (billing !== 'weekly' && billing !== 'monthly' && billing !== 'yearly') billing = 'monthly';
    } else if (key === 'token') {
      if (billing !== 'payg' && billing !== 'weekly' && billing !== 'monthly' && billing !== 'yearly') billing = 'payg';
    } else {
      key = '';
    }
    if (billing !== 'free' && (key !== 'balance' || unit === 'token')) unit = 'CNY';
    return { billing: billing, usageType: key, quotaUnit: unit, quotaBase: base, quotaNote: note, usageParamA: paramA, usageParamB: paramB, price: price };
  }
  function quotaUsesToken(record) {
    if (!record || record.category !== 'relay') return false;
    if (record.billing === 'free') return freeUnitKey(record.quotaUnit) === 'token';
    return record.usageType === 'token';
  }
  /* 标签（短期高亮备注，全类型通用）：数组或逗号分隔文本 → 去重、最多 5 个、每个 ≤16 字 */
  function normalizeTags(raw) {
    let list = raw;
    if (typeof raw === 'string') list = raw.split(/[,，、\n\r]+/);
    if (!Array.isArray(list)) return [];
    const out = [];
    const seen = new Set();
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (item === null || item === undefined || typeof item === 'object' || typeof item === 'boolean') continue;
      const tag = String(item).trim().replace(/\s+/g, ' ').slice(0, MAX_TAG_LEN).trim();
      if (!tag) continue;
      const key = tag.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(tag);
      if (out.length >= MAX_TAGS) break;
    }
    return out;
  }
  function tagChipHtml(tag, index) {
    return '<span class="tag-chip tg-' + ((index || 0) % 5) + '" title="标签：' + esc(tag) + '">' + esc(tag) + '</span>';
  }
  function tagsRowHtml(record, className) {
    const tags = Array.isArray(record && record.tags) ? record.tags : [];
    if (!tags.length) return '';
    return '<div class="' + (className || 'tag-row') + '">' + tags.map(tagChipHtml).join('') + '</div>';
  }
  function quotaDisplayParts(record) {
    if (!record || record.category !== 'relay') return null;
    const cur = record.quotaBalance;
    const has = cur !== null && cur !== undefined;
    /* 免费试用：按所选计量方式显示当前剩余（Token / 积分 / 站内余额），支持手动更新额度 */
    if (record.billing === 'free') {
      const meta = freeUnitMetaOf(record);
      const valueText = has ? (meta.key === 'token' ? formatQuotaCompact(cur) : formatQuotaValue(cur)) : '';
      return { label: meta.trackLabel, prefix: meta.trackPrefix, suffix: meta.trackSuffix, valueText: valueText };
    }
    const shape = record.usageType;
    if (shape === 'balance') {
      const credits = record.quotaUnit === 'credits';
      return { label: credits ? '积分余额' : '账户余额', prefix: credits ? '' : '¥', suffix: credits ? '积分' : '', valueText: has ? formatQuotaValue(cur) : '' };
    }
    if (shape === 'token') return { label: '剩余 Token', prefix: '', suffix: 'Token', valueText: has ? formatQuotaCompact(cur) : '' };
    if (shape === 'percall') return { label: '剩余次数', prefix: '', suffix: '次', valueText: has ? formatQuotaValue(cur) : '' };
    if (shape === 'quota') return { label: '周期剩余额度', prefix: '¥', suffix: '', valueText: has ? formatQuotaValue(cur) : '' };
    return { label: '额度卡余额', prefix: '¥', suffix: '', valueText: has ? formatQuotaValue(cur) : '' };
  }
  function formatQuotaAmount(record, value) {
    if (value === null || value === undefined) return '';
    if (record && record.category === 'relay' && record.billing === 'free') {
      const meta = freeUnitMetaOf(record);
      if (meta.key === 'token') return formatQuotaCompact(value) + ' Token';
      if (meta.key === 'credits') return formatQuotaValue(value) + ' 积分';
      return '¥' + formatQuotaMoney(value);
    }
    const shape = record && record.usageType;
    if (shape === 'token') return formatQuotaCompact(value) + ' Token';
    if (shape === 'balance' && record.quotaUnit === 'credits') return formatQuotaValue(value) + ' 积分';
    if (shape === 'percall') return formatQuotaValue(value) + ' 次';
    return '¥' + formatQuotaMoney(value);
  }
  /* 免费试用计量展示：按所选方式（Token / 站内积分 / 站内余额）补全标签与默认单位 */
  function freeQuotaDisplayParts(record) {
    const meta = freeUnitMetaOf(record);
    const raw = String(record && record.usageParamA || '').trim();
    if (!raw) return { label: meta.cardLabel, prefix: '', valueText: '', suffix: '', raw: raw, meta: meta, hasValue: false };
    const parts = splitQuotaText(raw);
    if (!parts.ok) return { label: meta.cardLabel, prefix: '', valueText: raw, suffix: '', raw: raw, meta: meta, hasValue: true };
    let prefix = parts.prefix || '';
    let suffix = parts.suffix || '';
    if (meta.key === 'token') {
      if (!suffix) suffix = 'Token';
      else if (!/token/i.test(suffix)) suffix += ' Token';
    } else if (meta.key === 'credits') {
      if (!suffix) suffix = '积分';
      else if (!/积分|credits?/i.test(suffix)) suffix += ' 积分';
    }
    return { label: meta.cardLabel, prefix: prefix, valueText: parts.value, suffix: suffix, raw: raw, meta: meta, hasValue: true };
  }
  /* 额度健康状态：已用 =（基准 − 剩余）÷ 基准；≥80% 快用完，剩余 ≤0 已用尽，0% 未使用（免费试用同样追踪） */
  function quotaHealth(record) {
    if (!record || record.category !== 'relay') return null;
    const cur = record.quotaBalance;
    const base = record.quotaBase;
    const hasCur = cur !== null && cur !== undefined;
    const hasBase = base !== null && base !== undefined && base > 0;
    if (!hasCur) return { trackable: true, hasBase: hasBase, hasValue: false, key: 'none', label: '', pct: 0, pctText: '' };
    if (cur <= 0) return { trackable: true, hasBase: hasBase, hasValue: true, key: 'empty', label: '已用尽', pct: 100, pctText: '已用 100%' };
    if (!hasBase) return { trackable: true, hasBase: false, hasValue: true, key: 'unknown', label: '', pct: 0, pctText: '' };
    if (cur >= base) return { trackable: true, hasBase: true, hasValue: true, key: 'unused', label: '未使用', pct: 0, pctText: '已用 0%' };
    const pct = Math.round(Math.max(0, Math.min(1, (base - cur) / base)) * 100);
    if (pct <= 0) return { trackable: true, hasBase: true, hasValue: true, key: 'unused', label: '未使用', pct: 0, pctText: '已用 0%' };
    if (pct >= QUOTA_LOW_THRESHOLD) return { trackable: true, hasBase: true, hasValue: true, key: 'low', label: '快用完', pct: pct, pctText: '已用 ' + pct + '%' };
    return { trackable: true, hasBase: true, hasValue: true, key: 'using', label: '已用 ' + pct + '%', pct: pct, pctText: '已用 ' + pct + '%' };
  }
  /* 最新额度更新时间文案：今天更新 · 刚刚 / 昨天更新 · 1 天前 / MM-DD 更新 · N 天前 */
  function quotaUpdatedInfo(iso) {
    const d = iso ? new Date(iso) : null;
    if (!d || isNaN(d.getTime())) return { text: '未更新', short: '未更新', title: '尚未手动更新额度', stale: false, days: null };
    const today = startOfToday();
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const diff = Math.round((day - today) / 86400000);
    const md = pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    const full = formatDateTime(iso);
    if (diff === 0) return { text: '今天更新 · 刚刚', short: '今天更新', title: '今天手动更新额度：' + full, stale: false, days: 0 };
    if (diff === -1) return { text: '昨天更新 · 1 天前', short: '昨天更新', title: '昨天手动更新额度：' + full, stale: false, days: 1 };
    if (diff < -1) {
      const days = Math.abs(diff);
      const stale = days >= 7;
      return { text: md + ' 更新 · ' + days + ' 天前' + (stale ? ' · 久未更新' : ''), short: md + ' 更新', title: '上次手动更新额度：' + full + '（' + days + ' 天前）', stale: stale, days: days };
    }
    return { text: md + ' 更新', short: md + ' 更新', title: '额度更新时间：' + full, stale: false, days: 0 };
  }
  /* 把「$2 / 天」「每周 $30」这类文本拆成 前缀 / 数值 / 单位（卡片与详情展示用） */
  function splitQuotaText(raw) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return { prefix: '', value: '', suffix: '', ok: false };
    const m = /^([¥￥$€£₩]?)\s*(\d[\d,]*(?:\.\d+)?)\s*(.*)$/.exec(s);
    if (!m) return { prefix: '', value: s, suffix: '', ok: false };
    return { prefix: m[1] || '', value: m[2], suffix: (m[3] || '').trim(), ok: true };
  }
  /* 充值记录（仅中转站）：[{id, date:'YYYY-MM-DD', amount, note}]，按时间序列保存 */
  function normalizeRecharges(raw) {
    const list = Array.isArray(raw) ? raw : [];
    const out = [];
    const seen = new Set();
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!item || typeof item !== 'object') continue;
      const amount = normalizeMoneyValue(item.amount);
      if (amount === null || amount <= 0) continue;
      const dateRaw = firstDefined(item.date, item.at, item['日期']);
      const date = dateRaw ? (normalizeDateValue(dateRaw) || '') : '';
      const note = String(item.note == null ? '' : item.note).trim();
      let rid = String(item.id == null ? '' : item.id).trim();
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(rid) || seen.has(rid)) rid = 'rc' + Math.random().toString(36).slice(2, 10);
      seen.add(rid);
      out.push({ id: rid, date: date, amount: amount, note: note });
      if (out.length >= 60) break;
    }
    return out;
  }
  /* 按量充值创建记录时填写的「参考充值金额」：仅在该记录没有任何充值记录明细时作为累计充值兜底，避免重复计入 */
  function referenceRechargeOf(record) {
    if (!record || record.category !== 'relay') return 0;
    if (Array.isArray(record.recharges) && record.recharges.length) return 0;
    if (relayPayModeOf(record) !== 'payg') return 0;
    if (record.price === null || record.price === undefined) return 0;
    const amount = cnyFrom(record.price, record.currency);
    if (!Number.isFinite(amount) || amount <= 0) return 0;
    return roundMoney(amount);
  }
  /* 累计充值汇总（全部记录）：明细充值记录合计 + 无明细记录的按量参考充值金额 */
  function rechargeSummary(records) {
    let total = 0;
    let count = 0;
    let refCount = 0;
    let refTotal = 0;
    let latest = null;
    (Array.isArray(records) ? records : []).forEach(function (r) {
      if (!r) return;
      const list = Array.isArray(r.recharges) ? r.recharges : [];
      list.forEach(function (item) {
        if (!item) return;
        const amount = Number(item.amount);
        if (!isFinite(amount) || amount <= 0) return;
        total += amount;
        count += 1;
        if (!latest || String(item.date || '') >= String(latest.date || '')) latest = item;
      });
      const ref = referenceRechargeOf(r);
      if (ref > 0) {
        total += ref;
        refTotal += ref;
        refCount += 1;
        if (!latest) latest = { amount: ref, date: '', note: '', ref: true };
      }
    });
    return { total: roundMoney(total), count: count, refCount: refCount, refTotal: roundMoney(refTotal), latest: latest };
  }
  function rechargeSummaryText(s) {
    if (!s || (!s.count && !s.refCount)) return '暂无充值记录';
    const parts = [];
    if (s.count) parts.push(s.count + ' 笔充值');
    if (s.refCount) parts.push(s.refCount + ' 笔参考充值');
    if (s.latest && s.latest.amount !== null && s.latest.amount !== undefined) {
      parts.push('最近 ¥' + formatNumber(s.latest.amount, true) + (s.latest.date ? '（' + String(s.latest.date).slice(5) + '）' : ''));
    }
    return parts.join(' · ');
  }
  /* 记录是否对累计充值有贡献（明细充值或按量参考充值兜底），与「累计充值」KPI 口径一致 */
  function hasRechargeContribution(record) {
    if (!record) return false;
    const list = Array.isArray(record.recharges) ? record.recharges : [];
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!item) continue;
      const amount = Number(item.amount);
      if (isFinite(amount) && amount > 0) return true;
    }
    return referenceRechargeOf(record) > 0;
  }
  /* 点击工作台 KPI 跳转台账时使用的口径筛选：monthly = 月均支出相关，recharge = 累计充值相关，
     active = 使用中（active），pending = 待处理（testing + ready + low，与 renderSummary 一致） */
  function matchesKpiFilter(record, key) {
    if (key === 'monthly') return isMonthlySpendRecord(record);
    if (key === 'recharge') return hasRechargeContribution(record);
    if (key === 'active') return !!record && record.status === 'active';
    if (key === 'pending') return !!record && (record.status === 'testing' || record.status === 'ready' || record.status === 'low');
    return true;
  }
  function normalizeRecord(raw, opts) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const o = opts || {};
    const nameRaw = firstDefined(raw.name, raw.title, raw.service, raw['名称']);
    const name = String(nameRaw == null ? '' : nameRaw).trim().replace(/\s+/g, ' ');
    if (!name) return null;
    const category = normalizeCategory(firstDefined(raw.category, raw.type, raw['类型'], raw['分类']));
    const status = normalizeStatus(firstDefined(raw.status, raw['状态']));
    let billing = normalizeBilling(firstDefined(raw.billing, raw.billingCycle, raw.cycle, raw['计费周期']));
    if (category !== 'relay' && RELAY_ONLY_BILLINGS.indexOf(billing) !== -1) billing = 'monthly';
    const endpoint = normalizeEndpoint(firstDefined(raw.endpoint, raw.url, raw.baseUrl, raw.base_url, raw.address, raw['接入地址'])) || '';
    const siteRawValue = firstDefined(raw.site, raw.website, raw.homepage, raw.relaySite, raw.relay_site, raw.officialSite, raw['中转站官网'], raw['官网'], raw['站点']);
    const site = category === 'relay' ? (normalizeEndpoint(siteRawValue) || '') : '';
    const apiKey = String(firstDefined(raw.apiKey, raw.api_key, raw.key, raw.token, raw['API 密钥'], raw['密钥']) == null ? '' : firstDefined(raw.apiKey, raw.api_key, raw.key, raw.token, raw['API 密钥'], raw['密钥'])).trim();
    const currencyField = firstDefined(raw.currency, raw.cur, raw.priceCurrency, raw.billCurrency, raw['币种'], raw['货币'], raw['付款币种']);
    let currency = normalizeCurrency(currencyField);
    const priceRaw = firstDefined(raw.price, raw.amount, raw.cost, raw['金额']);
    let price;
    if (typeof priceRaw === 'string') {
      const parsedPrice = parsePriceInput(priceRaw);
      if (parsedPrice.ok && parsedPrice.currency) {
        price = parsedPrice.value;
        if (currencyField === undefined || currencyField === null || currencyField === '') currency = parsedPrice.currency;
      } else {
        price = normalizeMoneyValue(priceRaw);
      }
    } else {
      price = normalizeMoneyValue(priceRaw);
    }
    if (billing === 'free') price = null;
    const pinRaw = firstDefined(raw.pinned, raw.pin, raw.top, raw.sticky, raw['置顶'], raw['置顶标记']);
    const pinned = pinRaw === true || pinRaw === 1 || (typeof pinRaw === 'string' && /^(true|1|yes|y|on|是|置顶|pinned)$/i.test(pinRaw.trim()));
    const quotaBalance = normalizeQuotaNumber(firstDefined(raw.quotaBalance, raw.quota_balance, raw.quota, raw.balance, raw['额度卡余额'], raw['额度卡']));
    let quotaNote = String(firstDefined(raw.quotaNote, raw.quota_note, raw.cardNote, raw['额度卡备注']) == null ? '' : firstDefined(raw.quotaNote, raw.quota_note, raw.cardNote, raw['额度卡备注'])).trim();
    let quotaUnit = normalizeQuotaUnitKey(firstDefined(raw.quotaUnit, raw.quota_unit, raw['额度单位']));
    let quotaBase = normalizeQuotaNumber(firstDefined(raw.quotaBase, raw.quota_base, raw['基准额度'], raw['总额度']));
    let quotaUpdatedAt = normalizeIsoDate(firstDefined(raw.quotaUpdatedAt, raw.quota_updated_at, raw['额度更新时间']));
    let usageType = category === 'relay'
      ? normalizeRelayUsageKey(firstDefined(raw.usageType, raw.usage_type, raw['用量类型']))
      : normalizeSubscriptionUsageKey(firstDefined(raw.usageType, raw.usage_type, raw['用量类型']));
    let usageParamA = category === 'relay' ? plainText(firstDefined(raw.usageParamA, raw.usage_param_a, raw['类型参数一'])) : '';
    let usageParamB = category === 'relay' ? plainText(firstDefined(raw.usageParamB, raw.usage_param_b, raw['类型参数二'])) : '';
    let usageUpdatedAt = null;
    let usageWin5Pct = null;
    let usageWeekPct = null;
    let usageUnit = '';
    let usageUnitLabel = '';
    let usageTotal = null;
    let usageUsed = null;
    let usageResetCycle = '';
    let addonBalance = null;
    let usageBalance = null;
    if (category === 'subscription') {
      if (usageType === 'balance') {
        billing = 'prepaid';
        price = null;
      } else if (billing === 'prepaid') {
        billing = 'monthly';
      }
      usageUpdatedAt = normalizeIsoDate(firstDefined(raw.usageUpdatedAt, raw.usage_updated_at));
      if (usageType === 'window') {
        usageWin5Pct = normalizeUsagePct(firstDefined(raw.usageWin5Pct, raw.usage_win5_pct));
        usageWeekPct = normalizeUsagePct(firstDefined(raw.usageWeekPct, raw.usage_week_pct));
      } else if (usageType === 'quota') {
        usageUnit = normalizeUsageUnitKey(firstDefined(raw.usageUnit, raw.usage_unit)) || 'requests';
        usageUnitLabel = usageUnit === 'custom' ? plainText(firstDefined(raw.usageUnitLabel, raw.usage_unit_label)) : '';
        usageTotal = normalizeUsageNumber(firstDefined(raw.usageTotal, raw.usage_total));
        usageUsed = normalizeUsageNumber(firstDefined(raw.usageUsed, raw.usage_used));
        usageResetCycle = normalizeUsageResetCycle(firstDefined(raw.usageResetCycle, raw.usage_reset_cycle)) || 'monthly';
        addonBalance = normalizeUsageNumber(firstDefined(raw.addonBalance, raw.addon_balance));
      } else if (usageType === 'balance') {
        usageBalance = normalizeUsageNumber(firstDefined(raw.usageBalance, raw.usage_balance));
      }
    }
    if (category === 'relay') {
      /* 旧用量类型迁移到新计费体系（credits/window/ratelimit/trial/custom），并统一付费方式 */
      const migrated = migrateRelayUsageFields({
        billing: billing, price: price, usageType: usageType, quotaUnit: quotaUnit, quotaBase: quotaBase,
        quotaNote: quotaNote, usageParamA: usageParamA, usageParamB: usageParamB
      });
      billing = migrated.billing;
      if (billing === 'prepaid') billing = 'monthly';
      price = migrated.price;
      usageType = migrated.usageType;
      quotaUnit = migrated.quotaUnit;
      quotaBase = migrated.quotaBase === null || migrated.quotaBase === undefined ? null : normalizeQuotaNumber(migrated.quotaBase);
      quotaNote = String(migrated.quotaNote || '');
      usageParamA = String(migrated.usageParamA || '');
      usageParamB = String(migrated.usageParamB || '');
    }
    const nextDate = normalizeDateValue(firstDefined(raw.nextDate, raw.next_date, raw.renewDate, raw.expireDate, raw.dueDate, raw['下次续费日'], raw['到期日']));
    const note = String(firstDefined(raw.note, raw.notes, raw.memo, raw['备注']) == null ? '' : firstDefined(raw.note, raw.notes, raw.memo, raw['备注'])).trim();
    let officialService = '';
    let officialPlan = '';
    let models = splitModels(firstDefined(raw.models, raw.model, raw['模型']));
    if (category === 'subscription') {
      officialService = normalizeOfficialServiceId(firstDefined(raw.officialService, raw.official_service, raw.serviceId, raw['官方服务']));
      if (!officialService) officialService = detectOfficialService(name, endpoint);
      const svc = getOfficialService(officialService);
      if (svc) {
        const planRaw = firstDefined(raw.officialPlan, raw.official_plan, raw.plan, raw['套餐档位'], raw['套餐']);
        officialPlan = normalizeOfficialPlanId(svc, planRaw);
        if (!officialPlan) officialPlan = detectOfficialPlanId(svc, [name, planRaw].filter(Boolean).join(' '));
        /* 官方订阅不手选模型：统一使用该官方服务的官方模型 */
        if (svc.models && svc.models.length) models = svc.models.slice();
      } else {
        officialService = '';
      }
    }
    const used = o.usedIds || new Set();
    let id = String(raw.id == null ? '' : raw.id).trim();
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(id) || used.has(id)) id = makeId();
    used.add(id);
    const now = new Date().toISOString();
    const createdAt = normalizeIsoDate(raw.createdAt) || now;
    const updatedAt = normalizeIsoDate(raw.updatedAt) || createdAt;
    /* 最近一次接通测试结果（服务端维护，仅中转站；前端只读展示，不随表单提交） */
    const probeNum = function (v, min, max) {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      if (!Number.isFinite(n)) return null;
      return Math.min(max, Math.max(min, Math.round(n)));
    };
    const probeProtoRaw = String(raw.probeProtocol == null ? '' : raw.probeProtocol).trim().toLowerCase();
    return {
      id: id,
      category: category,
      name: name,
      models: models,
      endpoint: endpoint,
      site: site,
      apiKey: apiKey,
      billing: billing,
      price: price,
      currency: currency,
      pinned: pinned,
      quotaBalance: category === 'relay' ? quotaBalance : null,
      quotaNote: category === 'relay' ? quotaNote : '',
      quotaUnit: category === 'relay' ? quotaUnit : '',
      quotaBase: category === 'relay' ? quotaBase : null,
      quotaUpdatedAt: category === 'relay' ? quotaUpdatedAt : null,
      usageType: usageType,
      usageParamA: category === 'relay' ? usageParamA : '',
      usageParamB: category === 'relay' ? usageParamB : '',
      usageUpdatedAt: category === 'subscription' ? usageUpdatedAt : null,
      usageWin5Pct: category === 'subscription' ? usageWin5Pct : null,
      usageWeekPct: category === 'subscription' ? usageWeekPct : null,
      usageUnit: category === 'subscription' ? usageUnit : '',
      usageUnitLabel: category === 'subscription' ? usageUnitLabel : '',
      usageTotal: category === 'subscription' ? usageTotal : null,
      usageUsed: category === 'subscription' ? usageUsed : null,
      usageResetCycle: category === 'subscription' ? usageResetCycle : '',
      addonBalance: category === 'subscription' ? addonBalance : null,
      usageBalance: category === 'subscription' ? usageBalance : null,
      sourceGroup: category === 'relay' ? normalizeEnumKey(firstDefined(raw.sourceGroup, raw.source_group, raw['货源分组']), SOURCE_GROUPS) : '',
      recharges: normalizeRecharges(firstDefined(raw.recharges, raw.rechargeHistory, raw['充值记录'])),
      tags: normalizeTags(firstDefined(raw.tags, raw.tagList, raw.tag_list, raw['标签'])),
      faviconUrl: category === 'relay' ? (normalizeEndpoint(firstDefined(raw.faviconUrl, raw.favicon_url, raw['图标'])) || '') : '',
      protocol: category === 'relay' ? normalizeEnumKey(firstDefined(raw.protocol, raw['协议']), { openai: 1, anthropic: 1, gemini: 1, unknown: 1 }) : '',
      modelsFetchedAt: category === 'relay' ? (normalizeIsoDate(firstDefined(raw.modelsFetchedAt, raw.models_fetched_at)) || null) : null,
      probeStatus: category === 'relay' && (raw.probeStatus === 'ok' || raw.probeStatus === 'fail') ? raw.probeStatus : '',
      probeHttp: category === 'relay' ? probeNum(raw.probeHttp, 0, 99999) : null,
      probeLatencyMs: category === 'relay' ? probeNum(raw.probeLatencyMs, 0, 3600000) : null,
      probeProtocol: category === 'relay' && (probeProtoRaw === 'openai' || probeProtoRaw === 'anthropic' || probeProtoRaw === 'gemini') ? probeProtoRaw : '',
      probeModels: category === 'relay' ? probeNum(raw.probeModels, 0, 100000) : null,
      probeMessage: category === 'relay' ? String(raw.probeMessage == null ? '' : raw.probeMessage).trim() : '',
      probeTestedAt: category === 'relay' ? normalizeIsoDate(raw.probeTestedAt) : null,
      officialService: officialService,
      officialPlan: officialPlan,
      nextDate: nextDate,
      status: status,
      note: note,
      sample: o.keepSample === true && raw.sample === true,
      createdAt: createdAt,
      updatedAt: updatedAt
    };
  }

  /* 接通测试：最近一次结果文案 / 延迟 / 时间（卡片、详情、接通测试页共用） */
  function probeProtocolLabel(code) {
    if (code === 'openai') return 'OpenAI 兼容';
    if (code === 'anthropic') return 'Anthropic 兼容';
    if (code === 'gemini') return 'Gemini 兼容';
    return '';
  }
  function formatProbeTime(iso) {
    const d = iso ? new Date(iso) : null;
    if (!d || isNaN(d.getTime())) return '';
    return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function probeResultText(r) {
    if (!r || r.category !== 'relay') return '';
    if (r.probeStatus === 'ok') {
      const proto = probeProtocolLabel(r.probeProtocol);
      return '已接通 · 读取到 ' + (r.probeModels == null ? 0 : r.probeModels) + ' 个模型' + (proto ? ' · ' + proto : '');
    }
    if (r.probeStatus === 'fail') return r.probeMessage || '无法接通';
    return '尚未检测';
  }
  function probeMetaText(r) {
    if (!r || r.category !== 'relay') return '';
    if (r.probeStatus !== 'ok' && r.probeStatus !== 'fail') return '';
    const parts = [];
    parts.push(r.probeHttp === null || r.probeHttp === undefined || r.probeHttp === 0 ? '无响应' : 'HTTP ' + r.probeHttp);
    if (r.probeLatencyMs !== null && r.probeLatencyMs !== undefined) parts.push('延迟 ' + r.probeLatencyMs + ' ms');
    const t = formatProbeTime(r.probeTestedAt);
    if (t) parts.push('检测于 ' + t);
    return parts.join(' · ');
  }
  function probePillLabel(r) {
    if (!r || r.category !== 'relay') return '';
    if (r.probeStatus === 'ok') return '可接通';
    if (r.probeStatus === 'fail') return '不可接通';
    return '';
  }
  function maskKey(key) {
    const s = String(key || '');
    if (!s) return '';
    if (s.length <= 4) return '•'.repeat(Math.max(4, s.length));
    if (s.length <= 8) return '••••••••';
    if (s.length <= 12) return s.slice(0, 2) + '••••••' + s.slice(-2);
    const prefixLen = Math.min(5, Math.max(2, Math.floor(s.length * 0.18)));
    return s.slice(0, prefixLen) + '••••••••••' + s.slice(-4);
  }

  /* =======================================================
     Money & date formatting
     ======================================================= */
  function formatNumber(n, forceDecimals) {
    const num = Number.isFinite(Number(n)) ? Number(n) : 0;
    const hasCents = Math.abs(num - Math.round(num)) > 0.004;
    const decimals = forceDecimals ? 2 : (hasCents ? 2 : 0);
    return num.toLocaleString('zh-CN', { minimumFractionDigits: decimals, maximumFractionDigits: 2 });
  }
  function moneyFixed(n) { return formatNumber(n, true); }
  function moneySmart(n) { return formatNumber(n, false); }
  function monthlyCost(record) {
    if (record.billing === 'free' || record.billing === 'payg' || record.billing === 'prepaid') return 0; /* 按量 / 免费 / 余额制不计入月均支出 */
    if (record.category === 'subscription' && record.usageType === 'balance') return 0;
    const price = cnyFrom(record.price, record.currency);
    if (record.billing === 'yearly') return price / 12;
    if (record.billing === 'weekly') return price * 52 / 12;
    return price;
  }
  /* 月均支出：统计全部未结束记录（使用中 / 待测 / 待使用 / 待充值），免费 / 按量 / 余额制由 monthlyCost 计 0；
     此处同时作为点击「月均支出」KPI 跳转时的口径筛选 */
  function isMonthlySpendRecord(record) {
    if (!record || isTerminalStatus(record.status)) return false;
    return monthlyCost(record) > 0;
  }
  function monthlySpendingTotal(records) {
    return (Array.isArray(records) ? records : []).reduce(function (sum, r) {
      if (!isMonthlySpendRecord(r)) return sum;
      return sum + monthlyCost(r);
    }, 0);
  }
  function formatDateTime(iso) {
    const d = iso ? new Date(iso) : null;
    if (!d || isNaN(d.getTime())) return '';
    return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function formatBackupTime(iso) {
    const d = iso ? new Date(iso) : null;
    if (!d || isNaN(d.getTime())) return '';
    const now = new Date();
    const time = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) return '今天 ' + time;
    const date = (d.getFullYear() === now.getFullYear() ? '' : d.getFullYear() + '年') + (d.getMonth() + 1) + '月' + d.getDate() + '日';
    return date + ' ' + time;
  }
  function formatBytes(bytes) {
    if (!Number.isFinite(bytes)) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1).replace(/\.0$/, '') + ' KB';
    return (bytes / 1024 / 1024).toFixed(2).replace(/\.00$/, '') + ' MB';
  }

  /* =======================================================
     B4 前后端截断口径统一
     前端不再按 slice 静默截断字段（超长交服务端 nest_str() 按字符截断，避免 emoji 被 UTF-16 截半）；
     输入时在字段下方提示上限，提交前若仍有超长内容则提示将被服务端截断
     ======================================================= */
  const RECORD_FIELD_LIMITS = {
    name: 50,
    model: 80,
    endpoint: 400,
    site: 400,
    apiKey: 500,
    quotaNote: 80,
    usageParamA: 80,
    usageParamB: 80,
    note: 200,
    rechargeNote: 60,
    tag: 16,
    usageUnitLabel: 12
  };
  function charLength(value) {
    return Array.from(String(value == null ? '' : value)).length;
  }
  /* 按字符计数（与后端 mb_strlen / mb_substr 同口径）列出超长字段说明 */
  function recordLimitWarnings(fields) {
    const f = fields || {};
    const out = [];
    function check(label, value, max) {
      if (value === undefined || value === null || value === '') return;
      if (charLength(value) > max) out.push(label + '（上限 ' + max + ' 字）');
    }
    check('名称', f.name, RECORD_FIELD_LIMITS.name);
    const models = Array.isArray(f.models) ? f.models : [];
    for (let i = 0; i < models.length; i++) {
      if (charLength(models[i]) > RECORD_FIELD_LIMITS.model) {
        out.push('模型名（上限 ' + RECORD_FIELD_LIMITS.model + ' 字）');
        break;
      }
    }
    check('接入地址', f.endpoint, RECORD_FIELD_LIMITS.endpoint);
    check('中转站官网', f.site, RECORD_FIELD_LIMITS.site);
    check('API 密钥', f.apiKey, RECORD_FIELD_LIMITS.apiKey);
    check('额度备注', f.quotaNote, RECORD_FIELD_LIMITS.quotaNote);
    check('类型参数一', f.usageParamA, RECORD_FIELD_LIMITS.usageParamA);
    check('类型参数二', f.usageParamB, RECORD_FIELD_LIMITS.usageParamB);
    check('备注', f.note, RECORD_FIELD_LIMITS.note);
    const recharges = Array.isArray(f.recharges) ? f.recharges : [];
    for (let i = 0; i < recharges.length; i++) {
      if (recharges[i] && charLength(recharges[i].note) > RECORD_FIELD_LIMITS.rechargeNote) {
        out.push('充值备注（上限 ' + RECORD_FIELD_LIMITS.rechargeNote + ' 字）');
        break;
      }
    }
    return out;
  }
  (function initRecordLimitHints() {
    if (typeof document === 'undefined') return;
    const FIELD_NAMES = {
      nameInput: '名称', siteInput: '中转站官网', endpointInput: '接入地址', apiKeyInput: 'API 密钥',
      quotaNoteInput: '额度备注', usageParamA: '类型参数一', usageParamB: '类型参数二',
      noteInput: '备注', modelCustomInput: '模型名', tagInput: '标签', rechargeNote: '充值备注'
    };
    function maxOf(el) {
      const m = el && el.getAttribute ? el.getAttribute('maxlength') : null;
      const n = Number(m);
      return isFinite(n) && n > 0 ? Math.floor(n) : 0;
    }
    function labelOf(el) {
      if (!el) return '该字段';
      if (el.id && FIELD_NAMES[el.id]) return FIELD_NAMES[el.id];
      if (el.classList && el.classList.contains('recharge-note')) return '充值备注';
      const aria = el.getAttribute('aria-label');
      return aria || '该字段';
    }
    function hintNodeFor(el, create) {
      const field = el && el.closest ? el.closest('.field') : null;
      if (!field) return null;
      let hint = field.querySelector('[data-limit-hint]');
      if (!hint && create) {
        hint = document.createElement('p');
        hint.className = 'field-hint';
        hint.setAttribute('data-limit-hint', '');
        hint.hidden = true;
        field.appendChild(hint);
      }
      return hint;
    }
    function paintHint(el) {
      const max = maxOf(el);
      if (!max) return;
      const hint = hintNodeFor(el, true);
      if (!hint) return;
      const len = charLength(el.value);
      const label = labelOf(el);
      if (len > max) {
        hint.hidden = false;
        hint.textContent = label + '已超出上限（最多 ' + max + ' 字），保存后服务端将截断为 ' + max + ' 字';
      } else if (len >= max) {
        hint.hidden = false;
        hint.textContent = label + '已达上限（最多 ' + max + ' 字）';
      } else if (len >= max - 10) {
        hint.hidden = false;
        hint.textContent = label + '最多 ' + max + ' 字，已输入 ' + len + ' 字';
      } else {
        hint.hidden = true;
        hint.textContent = '';
      }
    }
    function hideHint(el) {
      const hint = hintNodeFor(el, false);
      if (hint) { hint.hidden = true; hint.textContent = ''; }
    }
    function isRecordField(el) {
      return !!(el && el.closest && el.closest('#recordForm') && maxOf(el));
    }
    function collectSubmitWarnings(form) {
      const val = function (id) {
        const n = form.querySelector('#' + id);
        return n ? n.value.trim() : '';
      };
      const nameNode = form.querySelector('#nameInput');
      const fields = {
        name: nameNode ? nameNode.value.trim().replace(/\s+/g, ' ') : '',
        endpoint: val('endpointInput'),
        site: val('siteInput'),
        apiKey: val('apiKeyInput'),
        quotaNote: val('quotaNoteInput'),
        usageParamA: val('usageParamA'),
        usageParamB: val('usageParamB'),
        note: val('noteInput'),
        models: [],
        recharges: []
      };
      form.querySelectorAll('#modelSelected [data-remove-model]').forEach(function (btn) {
        fields.models.push(btn.getAttribute('data-remove-model') || '');
      });
      form.querySelectorAll('[data-recharge-row] [data-rf="note"]').forEach(function (input) {
        fields.recharges.push({ note: input.value.trim() });
      });
      return recordLimitWarnings(fields);
    }
    document.addEventListener('focusin', function (event) {
      if (isRecordField(event.target)) paintHint(event.target);
    });
    document.addEventListener('input', function (event) {
      if (isRecordField(event.target)) paintHint(event.target);
    }, true);
    document.addEventListener('focusout', function (event) {
      if (isRecordField(event.target)) hideHint(event.target);
    });
    document.addEventListener('submit', function (event) {
      const form = event.target;
      /* 表单内含 <input name="id">，HTMLFormElement 的具名属性会遮蔽 form.id（返回该 INPUT 元素），
         必须用 getAttribute('id') 判断，否则本监听永远提前 return，超长提交提示失效。 */
      if (!form || typeof form.getAttribute !== 'function' || form.getAttribute('id') !== 'recordForm') return;
      const warnings = collectSubmitWarnings(form);
      if (warnings.length && typeof showToast === 'function') {
        showToast('以下内容超过上限，保存后服务端将截断：' + warnings.join('、'), 'info');
      }
    }, true);
  })();
