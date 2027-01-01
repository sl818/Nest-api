/* =========================================================
   Nest台账 · 07-render.js
   （由 index.html 拆分；卡片与表格渲染）
   ========================================================= */
'use strict';

  /* =======================================================
     Card rendering
     ======================================================= */
  function monogramFor(name) {
    const clean = String(name || '').trim().replace(/^[\s"'“”‘’（(【\[]+/, '');
    const latin = clean.match(/^[A-Za-z0-9]+/);
    if (latin) return latin[0].slice(0, 2).toUpperCase();
    const cjk = clean.match(/[\u3400-\u9fff]/);
    return cjk ? cjk[0] : 'AI';
  }
  function tileColorFor(record) {
    const s = String(record.name || '') + String(record.id || '');
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return TILE_COLORS[h % TILE_COLORS.length];
  }
  function renewalInfo(r) {
    if (r.category === 'subscription' && (r.billing === 'prepaid' || r.usageType === 'balance')) {
      return { cls: 'is-none', main: '无续费日', tag: '' };
    }
    if (!r.nextDate) {
      return { cls: 'is-none', main: isTerminalStatus(r.status) ? '未设置到期日' : '未设置续费日', tag: '' };
    }
    const d = parseLocalDate(r.nextDate);
    if (!d) return { cls: 'is-none', main: '未设置续费日', tag: '' };
    const today = startOfToday();
    const diff = Math.round((d - today) / 86400000);
    const dateLabel = (d.getMonth() + 1) + '月' + d.getDate() + '日' + (d.getFullYear() !== today.getFullYear() ? ' · ' + d.getFullYear() : '');
    const inactive = isTerminalStatus(r.status);
    if (inactive) {
      return { cls: 'is-normal', main: dateLabel + ' 到期', tag: '' };
    }
    if (diff < 0) {
      return { cls: 'is-overdue', main: dateLabel + ' 续费', tag: (diff === -1 ? '逾期 1 天' : '逾期 ' + Math.abs(diff) + ' 天') };
    }
    if (diff === 0) return { cls: 'is-soon', main: '今天续费', tag: '就是今天' };
    if (diff <= 7) return { cls: 'is-soon', main: dateLabel + ' 续费', tag: diff + ' 天后' };
    return { cls: 'is-normal', main: dateLabel + ' 续费', tag: diff + ' 天后' };
  }
  function priceLengthClass(text) {
    return String(text).length > 9 ? ' is-long' : '';
  }
  function cycleBadgeClass(r) {
    if (r.billing === 'free') return ' is-free';
    if (r.billing === 'yearly') return ' is-yearly';
    if (r.billing === 'weekly') return ' is-weekly';
    if (r.billing === 'payg') return ' is-payg';
    return '';
  }
  function modelTagsHtml(models, max, sizeClass) {
    if (!models.length) return '';
    const shown = models.slice(0, max);
    const extra = models.length - shown.length;
    const iconSize = sizeClass === 'sm' ? 13 : 14;
    return shown.map(function (m) {
      return '<span class="model-tag' + (sizeClass ? ' ' + sizeClass : '') + '" title="' + esc(m) + '">' + modelIconHtml(m, iconSize) + '<span class="model-tag-text">' + esc(m) + '</span></span>';
    }).join('') + (extra > 0 ? '<span class="model-tag more" title="' + esc(models.slice(max).join('、')) + '">+' + extra + '</span>' : '');
  }
  function relayPayChipHtml(r, small) {
    if (r.category !== 'relay') return '';
    const modeKey = relayPayModeOf(r);
    const mode = RELAY_PAY_MODES[modeKey] || RELAY_PAY_MODES.payg;
    const cycle = modeKey === 'sub' ? RELAY_CYCLES[relayCycleKey(r.billing)] : null;
    const label = mode.label + (cycle ? ' · ' + cycle.label : '');
    return '<span class="mode-chip tb-' + mode.tone + (small ? ' sm' : '') + '" title="' + esc(label) + '">' + icon(mode.icon, 11) + esc(label) + '</span>';
  }
  function relayShapeBadgeHtml(r) {
    const ut = usageTypeMeta('relay', r.usageType);
    if (!ut) return '';
    return '<span class="shape-badge tb-' + ut.tone + '" title="' + esc(ut.hint) + '">' + icon(ut.icon, 11) + esc(ut.label) + '</span>';
  }
  function relayUnitChipHtml(r) {
    if (r.category !== 'relay') return '';
    if (relayPayModeOf(r) === 'free') {
      const fm = freeUnitMetaOf(r);
      return '<span class="unit-chip" title="免费额度计量方式：' + esc(fm.modeLabel) + '">' + esc(fm.short) + '</span>';
    }
    if (r.usageType !== 'balance' || r.quotaUnit !== 'credits') return '';
    return '<span class="unit-chip" title="余额单位：积分">积分</span>';
  }
  function quotaTagHtml(health) {
    if (!health || !health.label) return '';
    return '<span class="qtag q-' + esc(health.key) + '">' + esc(health.label) + '</span>';
  }
  function relayQuotaSubText(r) {
    const group = SOURCE_GROUPS[r.sourceGroup] ? SOURCE_GROUPS[r.sourceGroup].label : '';
    const note = r.quotaNote || '';
    const parts = [group, note].filter(Boolean);
    if (r.billing === 'free' && r.usageParamA) {
      parts.unshift('每日 ' + r.usageParamA);
    }
    return parts.join(' · ');
  }
  function usageParts(r) {
    if (r.category !== 'relay') {
      /* 官方订阅：只有「窗口型 / 订阅额度型」两个标签，无参数与货源分组 */
      const subType = usageTypeMeta('subscription', r.usageType);
      return subType
        ? { type: subType, typeKey: r.usageType, group: null, groupKey: '', params: [] }
        : { type: null, typeKey: '', group: null, groupKey: '', params: [] };
    }
    const ut = usageTypeMeta('relay', r.usageType) || null;
    const sg = SOURCE_GROUPS[r.sourceGroup] || null;
    const params = [];
    if (ut) {
      if (r.usageParamA) params.push({ label: ut.a.label, value: r.usageParamA });
      if (r.usageParamB) params.push({ label: ut.b.label, value: r.usageParamB });
    } else if (relayPayModeOf(r) === 'free') {
      const fm = freeUnitMetaOf(r);
      if (r.usageParamA) params.push({ label: fm.paramLabel, value: r.usageParamA });
      if (r.usageParamB) params.push({ label: '有效期至', value: r.usageParamB });
    }
    return { type: ut, typeKey: r.usageType || '', group: sg, groupKey: r.sourceGroup || '', params: params };
  }
  function usageRowHtml(r) {
    const u = usageParts(r);
    if (!u.type && !u.group) return '';
    const chips = [];
    if (u.type) {
      chips.push('<span class="usage-badge ut-' + esc(u.typeKey) + '" title="' + esc(u.type.hint) + '">' + esc(u.type.label) + '</span>');
      u.params.forEach(function (item) {
        chips.push('<span class="usage-param" title="' + esc(item.label + '：' + item.value) + '"><em>' + esc(item.label) + '</em>' + esc(item.value) + '</span>');
      });
    }
    if (u.group) chips.push('<span class="source-tag sg-' + esc(u.groupKey) + '" title="' + esc(u.group.hint) + '">' + esc(u.group.label) + '</span>');
    return '<div class="usage-row">' + chips.join('') + '</div>';
  }
  function usageLineText(r) {
    const u = usageParts(r);
    const parts = [];
    if (r.category === 'relay') {
      const mode = RELAY_PAY_MODES[relayPayModeOf(r)];
      if (mode) parts.push(mode.label);
    }
    if (u.type) {
      parts.push(u.type.label);
      u.params.forEach(function (item) { parts.push(item.label + ' ' + item.value); });
    } else if (u.params.length) {
      u.params.forEach(function (item) { parts.push(item.label + ' ' + item.value); });
    }
    if (u.group) parts.push(u.group.label);
    return parts.join(' · ');
  }

  /* 充值记录汇总（仅中转站）：累计金额 / 笔数 / 最近一笔 */
  function rechargeStats(r) {
    const list = Array.isArray(r.recharges) ? r.recharges : [];
    let total = 0;
    let latest = null;
    list.forEach(function (item) {
      if (!item) return;
      const amount = Number(item.amount);
      if (isFinite(amount) && amount > 0) total += amount;
      if (!latest || String(item.date || '') >= String(latest.date || '')) latest = item;
    });
    return { list: list, count: list.length, total: roundMoney(total), latest: latest };
  }
  function cellRechargeHtml(r) {
    const rc = rechargeStats(r);
    if (rc.count) {
      return '<div class="cell-recharge" title="历史充值 ' + rc.count + ' 笔，累计 ¥' + esc(formatNumber(rc.total, true)) + '">累计充值 ¥' + esc(formatNumber(rc.total, false)) + ' · ' + rc.count + ' 笔</div>';
    }
    const refAmt = referenceRechargeOf(r);
    if (refAmt > 0) {
      return '<div class="cell-recharge" title="按量充值创建记录时填写的参考充值金额">累计充值 ¥' + esc(formatNumber(refAmt, false)) + ' · 参考充值</div>';
    }
    return '';
  }

  /* 中转站左侧主指标：随用量类型换标签；无余额时用类型参数兜底 */
  function relayFeeSummary(r) {
    const modeKey = relayPayModeOf(r);
    const cur = currencyMeta(r.currency);
    const hasPrice = r.price !== null && r.price !== undefined;
    const m = monthlyCost(r);
    if (modeKey === 'free') return { text: '不按月收费 · ' + freeUnitMetaOf(r).modeLabel, title: '免费试用：不按月收费，每日免费额度与手动更新的当前剩余分开记录，支持更新额度' };
    if (modeKey === 'payg') {
      const text = hasPrice ? '最近充值 ' + cur.symbol + formatNumber(r.price, false) + ' · 不计入月均' : '先充后用 · 不计入月均';
      return { text: text, title: '按量充值：先充后用、按用量扣费，不计入月均支出' };
    }
    const cycle = RELAY_CYCLES[relayCycleKey(r.billing)] || RELAY_CYCLES.monthly;
    if (!hasPrice) return { text: cycle.label + ' · 金额未填写', title: '尚未填写' + cycle.label + '费用，暂不计入月均' };
    const priceTxt = cur.symbol + formatNumber(r.price, false);
    if (r.billing === 'monthly' && cur.code === 'CNY') {
      return { text: '¥' + formatNumber(m, true) + ' / 月 · 原价直计', title: '月付 ' + priceTxt + '，原价直计月均' };
    }
    if (r.billing === 'weekly') return { text: priceTxt + ' / 周 · 折合 ¥' + formatNumber(m, true) + ' / 月', title: '周卡 ' + priceTxt + '，按 52 周折算 ¥' + formatNumber(m, true) + ' / 月' };
    if (r.billing === 'yearly') return { text: priceTxt + ' / 年 · 折合 ¥' + formatNumber(m, true) + ' / 月', title: '年卡 ' + priceTxt + '，按 12 个月折算 ¥' + formatNumber(m, true) + ' / 月' };
    return { text: priceTxt + ' / 月 · 折合 ¥' + formatNumber(m, true), title: '月卡 ' + priceTxt + '，按参考汇率折合 ¥' + formatNumber(m, true) + ' / 月' };
  }
  function planPanelHtml(r) {
    const cycle = BILLING[r.billing] || BILLING.monthly;
    const badgeCls = cycleBadgeClass(r);
    const isFree = r.billing === 'free';
    const cur = currencyMeta(r.currency);
    const isForeign = cur.code !== 'CNY';
    if (r.category === 'relay') {
      const modeKey = relayPayModeOf(r);
      const parts = quotaDisplayParts(r) || { label: '额度卡余额', prefix: '¥', suffix: '', valueText: '' };
      const health = quotaHealth(r);
      const ut = usageTypeMeta('relay', r.usageType);
      const fee = relayFeeSummary(r);
      const hasQuota = r.quotaBalance !== null && r.quotaBalance !== undefined;
      let priceHtml;
      if (hasQuota) {
        priceHtml = '<div class="plan-price">' + (parts.prefix ? '<span class="plan-currency">' + esc(parts.prefix) + '</span>' : '') +
          esc(parts.valueText) + (parts.suffix ? '<span class="plan-unit">' + esc(parts.suffix) + '</span>' : '') + '</div>';
      } else {
        priceHtml = '<div class="plan-price plan-empty">未填写</div>';
      }
      const tagHtml = health && (health.hasBase || health.key === 'empty') ? quotaTagHtml(health) : '';
      const basePrefix = (r.usageType === 'token' && modeKey !== 'free') ? '总额度 ' : '基准 ';
      let meterHtml = '';
      let metaHtml = '';
      if (health && health.trackable && health.hasBase) {
        meterHtml = '<div class="meter" role="img" aria-label="' + esc(health.pctText) + '"><i style="width:' + health.pct + '%"></i></div>';
        metaHtml = '<p class="meter-meta"><span>' + esc(basePrefix + formatQuotaAmount(r, r.quotaBase)) + '</span><span>' + esc(health.pctText) + '</span></p>';
      }
      return '' +
        '<div class="plan-panel plan-relay' + (modeKey === 'free' ? ' plan-free' : '') + (r.usageType ? ' ut-' + esc(r.usageType) : '') + '">' +
          '<div class="plan-main">' +
            '<span class="panel-label">' + icon(ut ? ut.icon : (modeKey === 'free' ? 'gift' : 'wallet'), 13) + esc(parts.label) + tagHtml + '</span>' +
            priceHtml + meterHtml + metaHtml +
            (r.quotaNote ? '<span class="quota-note" title="' + esc(r.quotaNote) + '">' + esc(r.quotaNote) + '</span>' : '') +
          '</div>' +
          '<div class="plan-side">' +
            relayPayChipHtml(r, false) +
            '<span class="plan-equiv" title="' + esc(fee.title) + '">' + esc(fee.text) + '</span>' +
          '</div>' +
        '</div>';
    }
    if (r.billing === 'prepaid' || r.usageType === 'balance') {
      return '' +
        '<div class="plan-panel plan-sub">' +
          '<div class="plan-main">' +
            '<span class="panel-label">当前计费</span>' +
            '<div class="plan-price is-free">按量扣费</div>' +
          '</div>' +
          '<div class="plan-side">' +
            '<span class="cycle-badge is-free">余额制</span>' +
            '<span class="plan-equiv">不计入月均 · 按实际用量扣费</span>' +
          '</div>' +
        '</div>';
    }
    const hasPrice = r.price !== null && r.price !== undefined;
    const priceText = hasPrice ? formatNumber(r.price, false) : '';
    let mainHtml;
    let sideText;
    let priceCls = '';
    if (isFree) {
      mainHtml = '免费';
      sideText = '无需付费';
      priceCls = ' is-free';
    } else if (!hasPrice) {
      mainHtml = '未填写';
      sideText = '金额未填写';
      priceCls = ' plan-empty';
    } else {
      mainHtml = '<span class="plan-currency">' + esc(cur.symbol) + '</span>' + esc(priceText) + '<span class="plan-per">/ ' + cycle.per + '</span>';
      if (r.billing === 'yearly') {
        sideText = '折合 ¥' + formatNumber(monthlyCost(r), true) + ' / 月';
        priceCls = priceLengthClass(cur.symbol + priceText);
      } else if (isForeign) {
        sideText = '折合 ¥' + formatNumber(monthlyCost(r), true) + ' / 月';
        priceCls = priceLengthClass(cur.symbol + priceText);
      } else {
        sideText = '每月固定扣费';
      }
    }
    return '' +
      '<div class="plan-panel plan-sub">' +
        '<div class="plan-main">' +
          '<span class="panel-label">订阅费用</span>' +
          '<div class="plan-price' + priceCls + '">' + mainHtml + '</div>' +
        '</div>' +
        '<div class="plan-side">' +
          '<span class="cycle-badge' + badgeCls + '">' + cycle.label + '</span>' +
          '<span class="plan-equiv" title="' + esc(sideText) + '">' + esc(sideText) + '</span>' +
        '</div>' +
      '</div>';
  }
  function relayTileHtml(r, sizeClass) {
    const mono = '<span class="monogram' + (sizeClass ? ' ' + sizeClass : '') + '" style="--tile:' + tileColorFor(r) + '" aria-hidden="true">' + esc(monogramFor(r.name)) + '</span>';
    const NL = window.NestLedger;
    if (NL && NL.favicon && typeof NL.favicon.decorateTile === 'function') {
      const decorated = NL.favicon.decorateTile(r, sizeClass || '', mono);
      if (decorated) return decorated;
    }
    return mono;
  }

  /* =======================================================
     卡片 v2：抬头 → 模型 → 双栏数字带 → 明细分录行 → 页脚
     （计算口径全部沿用 relayFeeMeta / relayBalanceView / rechargeStats / usageParts）
     ======================================================= */
  /* =======================================================
     官方订阅 V2：手动用量（窗口型 / 订阅额度型 / 余额制）
     ======================================================= */
  function renewalCycleInfo(r) {
    if (!r.nextDate || r.billing === 'free' || r.billing === 'prepaid') return null;
    const next = parseLocalDate(r.nextDate);
    if (!next) return null;
    let start;
    if (r.billing === 'yearly') start = new Date(next.getFullYear() - 1, next.getMonth(), next.getDate());
    else if (r.billing === 'monthly') start = new Date(next.getFullYear(), next.getMonth() - 1, next.getDate());
    else if (r.billing === 'weekly') start = new Date(next.getTime() - 7 * 86400000);
    else return null;
    const total = next.getTime() - start.getTime();
    if (!(total > 0)) return null;
    const pct = Math.max(0, Math.min(100, Math.round((Date.now() - start.getTime()) / total * 100)));
    return { pct: pct };
  }
  function subUsageUnitMeta(r) {
    if (r && r.category === 'subscription' && r.usageType === 'balance') {
      const mu = SUB_USAGE_UNITS.money;
      return { key: 'money', label: mu.label, chip: mu.chip, suffix: mu.suffix };
    }
    const key = normalizeUsageUnitKey(r && r.usageUnit) || 'requests';
    const u = SUB_USAGE_UNITS[key] || SUB_USAGE_UNITS.requests;
    if (key === 'custom') {
      const label = String((r && r.usageUnitLabel) || '').trim();
      return { key: key, label: '自定义单位', chip: label || '自定义', suffix: label || '单位' };
    }
    return { key: key, label: u.label, chip: u.chip, suffix: u.suffix };
  }
  function subUsageAmtText(v, r) {
    if (v === null || v === undefined) return '';
    const meta = subUsageUnitMeta(r);
    if (meta.key === 'money') return '¥' + formatQuotaMoney(v);
    return formatQuotaValue(v) + ' ' + meta.suffix;
  }
  function subUsageBigHtml(v, r) {
    const meta = subUsageUnitMeta(r);
    if (meta.key === 'money') return '<span class="cur">¥</span>' + esc(formatQuotaMoney(v));
    return esc(formatQuotaValue(v)) + '<span class="un">' + esc(meta.suffix) + '</span>';
  }
  function subUsageTagHtml(pct) {
    if (pct <= 0) return '<span class="qtag q-unused">未使用</span>';
    if (pct >= 100) return '<span class="qtag q-empty">已用尽</span>';
    if (pct >= 80) return '<span class="qtag q-low">快用完</span>';
    return '<span class="qtag q-using">已用 ' + Math.round(pct) + '%</span>';
  }
  function subWinWarnTag(pct) {
    if (pct >= 100) return '<span class="qtag q-empty">已用尽</span>';
    if (pct >= 80) return '<span class="qtag q-low">快用完</span>';
    return '';
  }
  function subBalanceTag(used, total) {
    const pct = total > 0 ? used / total * 100 : 0;
    if (used <= 0) return { pct: 0, html: '<span class="qtag q-unused">未使用</span>' };
    if (pct >= 99.5) return { pct: 100, html: '<span class="qtag q-empty">余额用尽</span>' };
    if (pct >= 80) return { pct: Math.round(Math.min(100, pct)), html: '<span class="qtag q-low">余额偏低</span>' };
    return { pct: Math.round(pct), html: '<span class="qtag q-using">已用 ' + Math.round(pct) + '%</span>' };
  }
  function subUsageFootHtml(r) {
    if (!r.usageUpdatedAt) return '<p class="of-usage-foot">尚未手动记录 · 点右上角按钮填写</p>';
    const info = quotaUpdatedInfo(r.usageUpdatedAt);
    return '<p class="of-usage-foot' + (info.stale ? ' is-stale' : '') + '" title="' + esc(info.title) + '">手动记录 · ' + esc(info.text) + (info.stale ? ' · 建议重新查看' : '') + '</p>';
  }
  function subUsageBtnLabel(r) {
    if (r.usageType === 'balance') return '更新余额';
    if (r.usageType === 'quota') return '更新额度';
    return '更新用量';
  }
  function subUsageTitleText(r) {
    if (r.usageType === 'balance') return '余额';
    if (r.usageType === 'quota') return '周期额度';
    return '用量窗口';
  }
  function officialUsageBlockHtml(r) {
    if (!r || r.category !== 'subscription') return '';
    const meta = usageTypeMeta('subscription', r.usageType);
    if (!meta) return '';
    const unitMeta = r.usageType === 'quota' ? subUsageUnitMeta(r) : null;
    const head = '<div class="of-usage-head">' +
      '<span class="of-usage-title">' + icon(meta.icon, 12) + esc(subUsageTitleText(r)) +
        (unitMeta ? '<span class="of-unit-chip" title="计量单位：' + esc(unitMeta.label) + '">' + esc(unitMeta.chip) + '</span>' : '') +
      '</span>' +
      '<button type="button" class="quota-btn" data-action="usage-edit" data-id="' + esc(r.id) + '" aria-label="' + esc(subUsageBtnLabel(r)) + ' ' + esc(r.name) + '" title="手动' + esc(subUsageBtnLabel(r)) + '">' + icon('repeat', 12) + esc(subUsageBtnLabel(r)) + '</button>' +
    '</div>';
    if (r.usageType === 'window') {
      const w5 = r.usageWin5Pct === undefined ? null : r.usageWin5Pct;
      const wk = r.usageWeekPct === undefined ? null : r.usageWeekPct;
      if (w5 === null && wk === null) {
        return '<div class="of-usage">' + head +
          '<div class="of-usage-empty">' + icon('info', 13) + '<span>尚未记录用量：点「更新用量」，把官方页面上的两个百分比填进来。</span></div>' +
        '</div>';
      }
      function winRow(name, val) {
        if (val === null || val === undefined) {
          return '<div class="of-win"><div class="of-win-top"><span class="of-win-name">' + esc(name) + '</span><span class="of-win-missing">未记录</span></div></div>';
        }
        const num = Number(val);
        const p = Math.max(0, Math.min(100, Math.round(num)));
        const txt = trimQuotaText(Math.max(0, Math.min(100, num)));
        return '<div class="of-win">' +
          '<div class="of-win-top"><span class="of-win-name">' + esc(name) + '</span>' +
            '<span class="of-win-right">' + subWinWarnTag(p) + '<span class="of-win-val">已用 ' + esc(txt) + '%</span></span></div>' +
          '<div class="meter" role="img" aria-label="' + esc(name) + '已用 ' + esc(txt) + '%"><i style="width:' + p + '%"></i></div>' +
        '</div>';
      }
      return '<div class="of-usage">' + head + winRow('5 小时窗', w5) + winRow('每周窗', wk) + subUsageFootHtml(r) + '</div>';
    }
    if (r.usageType === 'balance') {
      if (r.usageBalance === null || r.usageBalance === undefined) {
        return '<div class="of-usage">' + head +
          '<div class="of-usage-empty">' + icon('info', 13) + '<span>尚未记录余额：点「更新余额」填写当前可用余额。</span></div>' +
        '</div>';
      }
      const bal = Math.max(0, Number(r.usageBalance));
      const rc = rechargeStats(r);
      const bTotal = rc.total;
      let body = '';
      let bMeta;
      if (bTotal > 0 && bal <= bTotal) {
        const bUsed = Math.round((bTotal - bal) * 100) / 100;
        const bt = subBalanceTag(bUsed, bTotal);
        body = '<div class="of-qrow"><div class="nval is-money of-qval">' + subUsageBigHtml(bal, r) + '</div>' + bt.html + '</div>' +
          '<div class="meter of-qmeter" role="img" aria-label="已用 ' + bt.pct + '%"><i style="width:' + bt.pct + '%"></i></div>';
        bMeta = '累计入账 ' + subUsageAmtText(bTotal, r) + ' · 已用 ' + subUsageAmtText(bUsed, r) + ' · 余额不过期';
      } else if (bTotal > 0) {
        body = '<div class="of-qrow"><div class="nval is-money of-qval">' + subUsageBigHtml(bal, r) + '</div></div>';
        bMeta = '累计入账 ' + subUsageAmtText(bTotal, r) + ' · 入账小于当前余额，补记充值或赠送后自动计算已用比例';
      } else {
        body = '<div class="of-qrow"><div class="nval is-money of-qval">' + subUsageBigHtml(bal, r) + '</div></div>';
        bMeta = '还没有充值记录 · 记一笔充值后自动计算已用比例';
      }
      return '<div class="of-usage">' + head + body +
        '<p class="of-usage-meta">' + esc(bMeta) + '</p>' + subUsageFootHtml(r) + '</div>';
    }
    /* quota */
    const total = r.usageTotal === undefined ? null : r.usageTotal;
    const used = r.usageUsed === undefined ? null : r.usageUsed;
    if (total === null || used === null || !(total > 0)) {
      return '<div class="of-usage">' + head +
        '<div class="of-usage-empty">' + icon('info', 13) + '<span>尚未记录额度：点「更新额度」填写已用与总量。</span></div>' +
      '</div>';
    }
    const pct = Math.max(0, Math.min(100, Math.round(used / total * 100)));
    const remaining = Math.max(0, total - used);
    const resetMeta = SUB_USAGE_RESET_CYCLES[r.usageResetCycle] || SUB_USAGE_RESET_CYCLES.monthly;
    const parts = ['总额 ' + subUsageAmtText(total, r), resetMeta.label];
    if (r.addonBalance !== null && r.addonBalance !== undefined) parts.push('加油包 ¥' + formatQuotaMoney(r.addonBalance));
    return '<div class="of-usage">' + head +
      '<div class="of-qrow"><div class="nval of-qval' + (unitMeta.key === 'money' ? ' is-money' : '') + '">' + subUsageBigHtml(remaining, r) + '</div>' + subUsageTagHtml(pct) + '</div>' +
      '<div class="meter of-qmeter" role="img" aria-label="已用 ' + pct + '%"><i style="width:' + pct + '%"></i></div>' +
      '<p class="of-usage-meta">' + esc(parts.join(' · ')) + '</p>' + subUsageFootHtml(r) + '</div>';
  }

  function cardFeeCell(r) {
    const isRelay = r.category === 'relay';
    const cur = currencyMeta(r.currency);
    const hasPrice = r.price !== null && r.price !== undefined;
    const isForeign = cur.code !== 'CNY';
    const m = monthlyCost(r);
    const cycle = BILLING[r.billing] || BILLING.monthly;
    if (isRelay) {
      const modeKey = relayPayModeOf(r);
      if (modeKey === 'payg') {
        const sub = hasPrice ? '最近充值 ' + cur.symbol + formatNumber(r.price, false) + ' · 不计入月均' : '先充后用 · 不计入月均';
        return { label: '当前计费', isText: true, text: '按量充值', sub: sub, title: '按量充值：先充后用、按用量扣费，不计入月均支出' };
      }
      if (modeKey === 'free') {
        return { label: '当前计费', isText: true, text: '免费试用', sub: '不按月收费 · 每日额度', title: '免费试用：不按月收费，每日免费额度与手动更新的当前剩余分开记录，支持更新额度' };
      }
      const cycleMeta = RELAY_CYCLES[relayCycleKey(r.billing)] || RELAY_CYCLES.monthly;
      if (!hasPrice) {
        return { label: '月均成本', isText: true, text: '金额未填写', sub: cycleMeta.label + ' · 暂不计入月均', title: '尚未填写' + cycleMeta.label + '费用，暂不计入月均支出' };
      }
      let sub;
      if (r.billing === 'yearly') sub = '年卡 · 折合 ¥' + formatNumber(m, true) + ' / 月';
      else if (r.billing === 'weekly') sub = '周卡 · 折合 ¥' + formatNumber(m, true) + ' / 月';
      else if (isForeign) sub = '月卡 · 折合 ¥' + formatNumber(m, true) + ' / 月';
      else sub = '月卡 · 原价直计';
      return {
        label: '月均成本',
        html: '<span class="cur">¥</span>' + esc(formatNumber(m, true)),
        sub: sub,
        title: cycleMeta.label + '：折合 ¥' + formatNumber(m, true) + ' / 月'
      };
    }
    if (r.billing === 'free') {
      return { label: '月均成本', isText: true, text: '免费', sub: '无需付费', title: '免费记录，不计入月均支出' };
    }
    if (r.billing === 'prepaid' || r.usageType === 'balance') {
      return { label: '当前计费', isText: true, text: '按量扣费', sub: '余额制 · 按实际用量扣费', title: '余额制：预充余额、按实际用量扣费，不计入月均' };
    }
    if (!hasPrice) {
      return { label: '当前计费', isText: true, text: '金额未填写', sub: cycle.label + ' · 暂不计入月均', title: '尚未填写' + cycle.label + '金额' };
    }
    const priceTxt = formatNumber(r.price, false);
    if (r.billing === 'yearly') {
      return {
        label: '当前计费', html: '<span class="cur">' + esc(cur.symbol) + '</span>' + esc(priceTxt) + '<span class="un">/年</span>',
        sub: '年付 · 折合 ¥' + formatNumber(m, true) + '/月',
        title: '年付 ' + cur.symbol + priceTxt + '，按 12 个月折算 ¥' + formatNumber(m, true) + ' / 月'
      };
    }
    if (isForeign) {
      return {
        label: '当前计费',
        html: '<span class="cur">' + esc(cur.symbol) + '</span>' + esc(priceTxt) + '<span class="un">/月</span>',
        sub: '月付 · 折合 ¥' + formatNumber(m, true),
        title: '月付 ' + cur.symbol + priceTxt + '，按参考汇率折合 ¥' + formatNumber(m, true) + ' / 月'
      };
    }
    return {
      label: '当前计费',
      html: '<span class="cur">' + esc(cur.symbol) + '</span>' + esc(priceTxt),
      sub: '月付 · 原价直计',
      title: '按月固定收费 ' + cur.symbol + priceTxt + ' / 月'
    };
  }

  /* 卡片右格（中转站，含免费试用）：余额 / 积分 / Token / 次数 / 周期额度 / 免费余额 */
  function cardBalanceCell(r) {
    const parts = quotaDisplayParts(r) || { label: '额度卡余额', prefix: '¥', suffix: '', valueText: '' };
    const health = quotaHealth(r);
    const hasQuota = r.quotaBalance !== null && r.quotaBalance !== undefined;
    const tagHtml = health && (health.hasBase || health.key === 'empty') ? quotaTagHtml(health) : '';
    if (hasQuota) {
      let afterHtml = '';
      if (health && health.trackable && health.hasBase) {
        const basePrefix = (r.usageType === 'token' && r.billing !== 'free') ? '总额度 ' : '基准 ';
        afterHtml = '<div class="meter" role="img" aria-label="' + esc(health.pctText) + '"><i style="width:' + health.pct + '%"></i></div>' +
          '<p class="meter-meta"><span>' + esc(basePrefix + formatQuotaAmount(r, r.quotaBase)) + '</span><span>' + esc(health.pctText) + '</span></p>';
      }
      const html = (parts.prefix ? '<span class="cur">' + esc(parts.prefix) + '</span>' : '') +
        esc(parts.valueText) + (parts.suffix ? '<span class="un">' + esc(parts.suffix) + '</span>' : '');
      return {
        label: parts.label,
        tagHtml: tagHtml,
        html: html,
        money: !!parts.prefix,
        afterHtml: afterHtml,
        sub: relayQuotaSubText(r),
        title: parts.label + '：' + formatQuotaAmount(r, r.quotaBalance) + (health && health.hasBase ? ' · ' + health.pctText : '')
      };
    }
    return {
      label: parts.label,
      tagHtml: tagHtml,
      isEmpty: true,
      text: '未填写',
      sub: relayQuotaSubText(r),
      title: '尚未填写剩余额度 / 余额；可点「更新额度」手动记录当前剩余'
    };
  }

  /* 卡片右格（官方订阅）：折算月均 */
  function cardMonthlyCell(r) {
    const m = monthlyCost(r);
    const isFree = r.billing === 'free';
    const isBalance = r.billing === 'prepaid' || r.usageType === 'balance';
    const hasPrice = r.price !== null && r.price !== undefined;
    const st = STATUS[r.status] || STATUS.testing;
    if (isFree) return { label: '折算月均', isText: true, text: '免费', sub: '免费 · 不计入月均', title: '免费记录，无月均支出' };
    if (isBalance) return { label: '折算月均', isText: true, text: '不计入月均', sub: '余额制 · 不按月收费', title: '余额制不按月收费，不计入月均支出' };
    let sub;
    if (!hasPrice) sub = '未填写金额';
    else if (isTerminalStatus(r.status)) sub = '终态 · 不计入月均支出';
    else if (r.status !== 'active') sub = st.label + ' · 已计入月均';
    else if (r.billing === 'yearly') sub = '年付按 12 个月摊';
    else if (currencyMeta(r.currency).code !== 'CNY') sub = '月付 · 按参考汇率折算';
    else sub = '月付 · 原价直计';
    let extraHtml = '';
    const cycleInfo = renewalCycleInfo(r);
    if (cycleInfo && !isTerminalStatus(r.status)) {
      sub = '续费周期已过 ' + cycleInfo.pct + '%';
      extraHtml = '<div class="meter of-cycle" role="img" aria-label="续费周期已过 ' + cycleInfo.pct + '%"><i style="width:' + cycleInfo.pct + '%"></i></div>';
    }
    if (!hasPrice) return { label: '折算月均', isEmpty: true, text: '未填写', sub: sub, extraHtml: extraHtml, title: '尚未填写金额' };
    return {
      label: '折算月均',
      html: '<span class="cur">¥</span>' + esc(formatNumber(m, true)),
      money: true,
      sub: sub,
      extraHtml: extraHtml,
      title: '折合 ¥' + formatNumber(m, true) + ' / 月'
    };
  }
  function cardNumHtml(cell) {
    const label = '<span class="nlabel">' + esc(cell.label) +
      (cell.tagHtml || (cell.tag ? '<span class="ntag' + (cell.tag.warn ? ' warn' : '') + '">' + esc(cell.tag.text) + '</span>' : '')) +
      '</span>';
    let val;
    if (cell.isText) val = '<div class="nval is-text" title="' + esc(cell.title || cell.text) + '">' + esc(cell.text) + '</div>';
    else if (cell.isEmpty) val = '<div class="nval is-empty" title="' + esc(cell.title || '') + '">' + esc(cell.text) + '</div>';
    else val = '<div class="nval' + (cell.money ? ' is-money' : '') + '" title="' + esc(cell.title || '') + '">' + cell.html + '</div>';
    return '<div class="num">' + label + val + (cell.afterHtml || '') +
      (cell.sub ? '<p class="nsub" title="' + esc(cell.sub) + '">' + esc(cell.sub) + '</p>' : '') +
      (cell.extraHtml || '') +
    '</div>';
  }
  function cardUsageRowHtml(r) {
    if (r.category !== 'relay') {
      const u = usageParts(r);
      if (!u.type) return '';
      return '<div class="arow usage-row of-usage-row">' +
        '<span class="access-label alabel">用量形态</span>' +
        '<span class="access-value aval is-usage ov-usage">' +
          '<span class="shape-badge ' + esc(u.type.tone || 'tb-teal') + ' ut-' + esc(u.typeKey) + '" title="' + esc(u.type.hint) + '">' + icon(u.type.icon || 'clock', 11) + esc(u.type.label) + '</span>' +
          '<span class="of-usage-note" title="' + esc(u.type.hint) + '">' + esc(u.type.note || '') + '</span>' +
        '</span>' +
      '</div>';
    }
    const u = usageParts(r);
    const chunks = [relayPayChipHtml(r, false)];
    if (u.type) chunks.push(relayShapeBadgeHtml(r));
    const unitChip = relayUnitChipHtml(r);
    if (unitChip) chunks.push(unitChip);
    u.params.forEach(function (item, idx) {
      if (idx === 1) chunks.push('<i class="row-dot" aria-hidden="true">·</i>');
      chunks.push('<span class="usage-param" title="' + esc(item.label + '：' + item.value) + '"><em>' + esc(item.label) + '</em> ' + esc(item.value) + '</span>');
    });
    if (u.group) chunks.push('<span class="source-tag sg-' + esc(u.groupKey) + '" title="' + esc(u.group.hint) + '">' + esc(u.group.label) + '</span>');
    return '<div class="arow usage-row">' +
      '<span class="access-label alabel">计费形态</span>' +
      '<span class="access-value aval is-usage">' + chunks.join('') + '</span>' +
    '</div>';
  }
  /* 额度更新行（全部中转站，含免费试用）：上次手动更新时间 + 更新按钮 */
  function cardQuotaUpdateRowHtml(r) {
    if (r.category !== 'relay') return '';
    const info = quotaUpdatedInfo(r.quotaUpdatedAt);
    return '<div class="arow quota-update-row">' +
      '<span class="access-label alabel">额度更新</span>' +
      '<span class="access-value aval quota-fresh' + (info.stale ? ' is-stale' : '') + '" title="' + esc(info.title) + '">' + esc(info.text) + '</span>' +
      '<button type="button" class="quota-btn" data-action="quota-edit" data-id="' + esc(r.id) + '" aria-label="更新 ' + esc(r.name) + ' 的额度" title="手动更新额度">' + icon('repeat', 12) + '更新额度</button>' +
    '</div>';
  }
  function cardRechargeRowHtml(r) {
    const rc = rechargeStats(r);
    const refAmt = rc.count ? 0 : referenceRechargeOf(r);
    if (!rc.count && !refAmt) return '';
    let meta;
    if (rc.count) {
      const latest = rc.latest && rc.latest.amount != null
        ? ' · 最近 ¥' + formatNumber(rc.latest.amount, false) + (rc.latest.date ? '（' + String(rc.latest.date).slice(5) + '）' : '')
        : '';
      meta = ' · ' + rc.count + ' 笔' + latest;
    } else {
      meta = ' · 参考充值（创建时填写）';
    }
    const total = rc.count ? rc.total : refAmt;
    return '<div class="arow recharge-row" title="' + (rc.count ? '历史充值共 ' + rc.count + ' 笔' : '按量充值创建记录时填写的参考充值金额') + '">' +
      '<span class="access-label alabel">累计充值</span>' +
      '<span class="access-value aval is-strong" title="累计充值 ¥' + esc(formatNumber(total, true)) + (rc.count ? ' · ' + rc.count + ' 笔' : '') + '">' +
        '<strong>¥' + esc(formatNumber(total, false)) + '</strong>' + esc(meta) +
      '</span>' +
    '</div>';
  }
  /* 最近一次接通测试（仅中转站且检测过；未检测不占位） */
  function cardProbeRowHtml(r) {
    if (r.category !== 'relay') return '';
    const label = probePillLabel(r);
    if (!label) return '';
    return '<div class="arow probe-card-row" title="最近一次接通测试">' +
      '<span class="access-label alabel">接通测试</span>' +
      '<span class="access-value aval probe-card-val">' +
        '<span class="probe-pill ' + (r.probeStatus === 'ok' ? 'ok' : 'fail') + '"><i aria-hidden="true"></i>' + esc(label) + '</span>' +
        '<span class="probe-card-text" title="' + esc(probeResultText(r)) + '">' + esc(probeResultText(r)) + '</span>' +
        '<span class="probe-card-meta">' + esc(probeMetaText(r)) + '</span>' +
      '</span>' +
    '</div>';
  }
  function recordCardHtml(r, index) {
    const st = STATUS[r.status] || STATUS.testing;
    const isRelay = r.category === 'relay';
    const titleAttr = esc(r.name);
    const models = Array.isArray(r.models) ? r.models : [];
    const hasKey = !!r.hasKey;
    const revealed = hasKey && revealedKeys.has(r.id) && revealedPlain.has(r.id);
    const renewal = renewalInfo(r);
    const svc = !isRelay ? getOfficialService(r.officialService) : null;
    let subHtml = isRelay
      ? 'API 中转站'
      : '官方订阅' + (svc ? ' <em>· ' + esc(svc.vendor) + '</em>' : '');
    let officialChipsHtml = '';
    if (!isRelay) {
      const plan = svc && r.officialPlan ? getOfficialPlan(svc, r.officialPlan) : null;
      const isBal = r.billing === 'prepaid' || r.usageType === 'balance';
      const billingLabel = (BILLING[r.billing] || BILLING.monthly).label;
      let chips = '';
      if (plan && plan.name && !(isBal && plan.name === '余额制')) chips += '<span class="mode-chip tb-teal">' + esc(plan.name) + '</span>';
      if (isBal) chips += '<span class="mode-chip tb-teal">余额制</span>';
      else chips += '<span class="mode-chip ' + (r.billing === 'free' ? 'tb-amber' : 'tb-blue') + '">' + esc(billingLabel) + '</span>';
      if (chips) officialChipsHtml = '<span class="of-sub-chips">' + chips + '</span>';
    }
    const modelHtml = models.length
      ? modelTagsHtml(models, 2, '')
      : '<span class="models-empty">未填写模型</span>';

    /* 中转站快捷访问：优先打开「中转站官网」，未填写时回退到接入地址 */
    const visitUrl = isRelay ? (r.site || r.endpoint || '') : '';
    const visitBtnHtml = visitUrl
      ? '<a class="icon-btn mini quick-visit visit" href="' + esc(visitUrl) + '" target="_blank" rel="noopener noreferrer" aria-label="' + (r.site ? '访问「' + titleAttr + '」官网' : '打开「' + titleAttr + '」接入地址') + '" title="' + (r.site ? '访问中转站官网' : '打开接入地址（未填写官网）') + '">' + icon('external', 14) + '</a>'
      : '';
    const pinTagHtml = r.pinned ? '<span class="pin-tag">' + icon('pin', 10) + '置顶</span>' : '';

    /* 接入地址行：复制在最左；官方订阅带「打开」；中转站快捷访问在名称右侧 */
    let endpointActions = '';
    if (r.endpoint) {
      endpointActions = '<span class="access-actions aact">' +
        '<button type="button" class="icon-btn mini ib" data-action="copy-endpoint" data-id="' + esc(r.id) + '" aria-label="复制接入地址" title="复制接入地址">' + icon('copy', 15) + '</button>' +
        (isRelay ? '' : '<a class="icon-btn mini ib" href="' + esc(r.endpoint) + '" target="_blank" rel="noopener noreferrer" aria-label="在新标签页打开接入地址" title="在新标签页打开">' + icon('external', 15) + '</a>') +
      '</span>';
    }
    let keyActions = '';
    let keyHtml;
    if (hasKey) {
      keyHtml = '<span class="access-value aval mono key-value' + (revealed ? ' is-revealed' : '') + '">' + esc(revealed ? revealedPlain.get(r.id) : (r.keyMask || '••••')) + '</span>';
      /* 统一顺序：复制在最左，显示 / 隐藏（眼睛）在右 */
      keyActions = '<span class="access-actions aact">' +
        '<button type="button" class="icon-btn mini ib" data-action="copy-key" data-id="' + esc(r.id) + '" aria-label="复制 API 密钥" title="复制 API 密钥">' + icon('copy', 15) + '</button>' +
        '<button type="button" class="icon-btn mini ib" data-action="toggle-key" data-id="' + esc(r.id) + '" aria-label="' + (revealed ? '隐藏' : '显示') + ' API 密钥" aria-pressed="' + (revealed ? 'true' : 'false') + '" title="' + (revealed ? '隐藏密钥' : '显示密钥') + '">' + icon(revealed ? 'eyeOff' : 'eye', 15) + '</button>' +
      '</span>';
    } else {
      keyHtml = '<span class="access-value aval is-empty">未设置密钥</span>';
    }

    const feeCell = cardFeeCell(r);
    const sideCell = isRelay ? cardBalanceCell(r) : cardMonthlyCell(r);
    const identityTile = isRelay ? relayTileHtml(r, '') : officialLogoTileHtml(r, '');
    return '' +
      '<article class="record-card st-' + esc(r.status) + (isTerminalStatus(r.status) ? ' is-terminal' : '') + (r.pinned ? ' is-pinned' : '') + '" data-id="' + esc(r.id) + '" data-record-id="' + esc(r.id) + '" data-status="' + esc(r.status) + '" data-category="' + esc(r.category) + '"' + (r.pinned ? ' data-pinned="1"' : '') + (isRelay ? ' style="--tile:' + tileColorFor(r) + '"' : '') + '>' +
        '<header class="chead card-head">' +
          identityTile +
          '<div class="identity card-identity">' +
            '<div class="titlerow card-title-row">' +
              '<h3 class="ctitle card-title" title="' + titleAttr + '">' + esc(r.name) + '</h3>' +
              visitBtnHtml +
              pinTagHtml +
            '</div>' +
            '<p class="csub' + (isRelay ? ' relay' : ' of-sub') + '"><i aria-hidden="true"></i><span>' + subHtml + '</span>' + (isRelay ? relayPayChipHtml(r, true) : officialChipsHtml) + '</p>' +
            tagsRowHtml(r, 'card-tags') +
          '</div>' +
          '<span class="status-pill st-' + esc(r.status) + '"><i class="dot" aria-hidden="true"></i>' + st.label + '</span>' +
        '</header>' +
        '<div class="models models-row">' + modelHtml + '</div>' +
        '<div class="band">' + cardNumHtml(feeCell) + cardNumHtml(sideCell) + '</div>' +
        (isRelay ? '' : officialUsageBlockHtml(r)) +
        '<div class="access-block rows">' +
          cardUsageRowHtml(r) +
          cardQuotaUpdateRowHtml(r) +
          cardRechargeRowHtml(r) +
          cardProbeRowHtml(r) +
          '<div class="access-row arow">' +
            '<span class="access-label alabel">' + (isRelay ? '接入地址' : '官网') + '</span>' +
            (r.endpoint
              ? '<span class="access-value aval mono" title="' + esc(r.endpoint) + '">' + esc(r.endpoint) + '</span>'
              : '<span class="access-value aval is-empty">未填写</span>') +
            endpointActions +
          '</div>' +
          '<div class="access-row arow">' +
            '<span class="access-label alabel">API 密钥</span>' +
            keyHtml +
            keyActions +
          '</div>' +
        '</div>' +
        '<footer class="card-foot bfoot">' +
          '<div class="renewal ' + renewal.cls + '">' + icon('calendar', 15) +
            '<span class="renewal-date">' + esc(renewal.main) + '</span>' +
            (renewal.tag ? '<span class="renewal-tag">' + esc(renewal.tag) + '</span>' : '') +
          '</div>' +
          '<div class="card-actions cacts">' +
            '<button type="button" class="icon-btn pin-btn ib' + (r.pinned ? ' is-on' : '') + '" data-action="pin" data-id="' + esc(r.id) + '" aria-label="' + (r.pinned ? '取消置顶 ' : '置顶 ') + titleAttr + '" aria-pressed="' + (r.pinned ? 'true' : 'false') + '" title="' + (r.pinned ? '取消置顶' : '置顶') + '">' + icon('pin', 16) + '</button>' +
            '<button type="button" class="icon-btn ib" data-action="detail" data-id="' + esc(r.id) + '" aria-label="查看 ' + titleAttr + ' 详情" title="查看详情">' + icon('detail', 16) + '</button>' +
            '<button type="button" class="icon-btn ib" data-action="edit" data-id="' + esc(r.id) + '" aria-label="编辑 ' + titleAttr + '" title="编辑">' + icon('pencil', 16) + '</button>' +
            '<button type="button" class="icon-btn ib danger is-del" data-action="delete" data-id="' + esc(r.id) + '" aria-label="删除 ' + titleAttr + '" title="删除">' + icon('trash', 16) + '</button>' +
          '</div>' +
        '</footer>' +
      '</article>';
  }
  function relayShapeLineText(r) {
    const modeKey = relayPayModeOf(r);
    const u = usageParts(r);
    const parts = [];
    if (modeKey === 'free') {
      const fm = freeUnitMetaOf(r);
      parts.push('免费试用');
      parts.push(fm.modeLabel);
      if (r.usageParamA) parts.push('每日 ' + r.usageParamA);
      if (r.usageParamB) parts.push('至 ' + r.usageParamB);
      if (u.group) parts.push(u.group.label);
      return parts.join(' · ');
    }
    if (u.type) {
      parts.push(u.type.label);
      if (r.usageType === 'balance' && r.quotaUnit === 'credits') parts.push('单位积分');
      u.params.forEach(function (p) { parts.push(p.label + ' ' + p.value); });
    }
    if (u.group) parts.push(u.group.label);
    return parts.join(' · ');
  }
  function tableQuotaCellHtml(r) {
    if (r.category !== 'relay') {
      const meta = usageTypeMeta('subscription', r.usageType);
      if (!meta) return '<span class="t-dash">—</span>';
      const badge = '<span class="shape-badge ' + esc(meta.tone || 'tb-teal') + ' ut-' + esc(r.usageType) + '" title="' + esc(meta.hint) + '">' + icon(meta.icon || 'clock', 11) + esc(meta.label) + '</span>';
      const upd = r.usageUpdatedAt ? quotaUpdatedInfo(r.usageUpdatedAt) : null;
      const updHtml = upd ? '<div class="cell-meter-meta"><span>' + esc(upd.short) + '</span></div>' : '';
      if (r.usageType === 'window') {
        const w5 = r.usageWin5Pct === undefined ? null : r.usageWin5Pct;
        const wk = r.usageWeekPct === undefined ? null : r.usageWeekPct;
        let lines;
        if (w5 === null && wk === null) {
          lines = '<div class="cell-quota-note">尚未记录用量</div>';
        } else {
          lines = '<div class="of-cell-win"><span>5 小时窗</span><b>' + (w5 === null ? '未记录' : '已用 ' + esc(trimQuotaText(w5)) + '%') + '</b></div>' +
            '<div class="of-cell-win"><span>每周窗</span><b>' + (wk === null ? '未记录' : '已用 ' + esc(trimQuotaText(wk)) + '%') + '</b></div>';
        }
        return '<div class="cell-shape">' + badge + '</div>' + lines + updHtml;
      }
      if (r.usageType === 'balance') {
        if (r.usageBalance === null || r.usageBalance === undefined) {
          return '<div class="cell-shape">' + badge + '</div><div class="quota-balance is-empty">未填写</div>';
        }
        const bal = Math.max(0, Number(r.usageBalance));
        const rc = rechargeStats(r);
        const bTotal = rc.total;
        let tag = '';
        let meter = '';
        let metaText;
        if (bTotal > 0 && bal <= bTotal) {
          const bUsed = Math.round((bTotal - bal) * 100) / 100;
          const bt = subBalanceTag(bUsed, bTotal);
          tag = bt.html;
          meter = '<div class="cell-meter" role="img" aria-label="已用 ' + bt.pct + '%"><i style="width:' + bt.pct + '%"></i></div>';
          metaText = '累计入账 ¥' + formatQuotaMoney(bTotal) + ' · 已用 ¥' + formatQuotaMoney(bUsed);
        } else if (bTotal > 0) {
          metaText = '累计入账 ¥' + formatQuotaMoney(bTotal) + ' · 补记充值后计算已用';
        } else {
          metaText = '记一笔充值后自动计算已用比例';
        }
        return '<div class="cell-shape">' + badge + tag + '</div>' +
          '<div class="quota-balance"><span class="cur">¥</span>' + esc(formatQuotaMoney(bal)) + '</div>' +
          meter + '<div class="cell-quota-note">' + esc(metaText) + '</div>' + updHtml;
      }
      /* quota */
      const total = r.usageTotal === undefined ? null : r.usageTotal;
      const used = r.usageUsed === undefined ? null : r.usageUsed;
      const unitMeta = subUsageUnitMeta(r);
      const unitChip = '<span class="unit-chip">' + esc(unitMeta.chip) + '</span>';
      if (total === null || used === null || !(total > 0)) {
        return '<div class="cell-shape">' + badge + unitChip + '</div><div class="quota-balance is-empty">未记录</div>';
      }
      const pct = Math.max(0, Math.min(100, Math.round(used / total * 100)));
      const remaining = Math.max(0, total - used);
      const resetMeta = SUB_USAGE_RESET_CYCLES[r.usageResetCycle] || SUB_USAGE_RESET_CYCLES.monthly;
      let noteText = '总额 ' + subUsageAmtText(total, r) + ' · ' + resetMeta.label;
      if (r.addonBalance !== null && r.addonBalance !== undefined) noteText += ' · 加油包 ¥' + formatQuotaMoney(r.addonBalance);
      return '<div class="cell-shape">' + badge + unitChip + subUsageTagHtml(pct) + '</div>' +
        '<div class="quota-balance' + (unitMeta.key === 'money' ? '' : ' no-cur') + '">' +
          (unitMeta.key === 'money' ? '<span class="cur">¥</span>' + esc(formatQuotaMoney(remaining)) : esc(formatQuotaValue(remaining)) + '<span class="quota-unit"> ' + esc(unitMeta.suffix) + '</span>') +
        '</div>' +
        '<div class="cell-meter" role="img" aria-label="已用 ' + pct + '%"><i style="width:' + pct + '%"></i></div>' +
        '<div class="cell-quota-note">' + esc(noteText) + '</div>' + updHtml;
    }
    const modeKey = relayPayModeOf(r);
    const parts = quotaDisplayParts(r) || { label: '额度卡余额', prefix: '¥', suffix: '', valueText: '' };
    const health = quotaHealth(r);
    const shapeHtml = relayShapeBadgeHtml(r);
    const unitChip = relayUnitChipHtml(r);
    const tagHtml = health && (health.hasBase || health.key === 'empty') ? quotaTagHtml(health) : '';
    const shapeRow = (shapeHtml || unitChip || tagHtml)
      ? '<div class="cell-shape">' + shapeHtml + unitChip + tagHtml + '</div>'
      : '';
    const hasQuota = r.quotaBalance !== null && r.quotaBalance !== undefined;
    let quotaHtml;
    if (hasQuota) {
      quotaHtml = '<div class="quota-balance">' + (parts.prefix ? '<span class="cur">' + esc(parts.prefix) + '</span>' : '') +
        esc(parts.valueText) + (parts.suffix ? '<span class="quota-unit"> ' + esc(parts.suffix) + '</span>' : '') + '</div>';
    } else {
      quotaHtml = '<div class="quota-balance is-empty">未填写</div>';
    }
    let meterHtml = '';
    if (health && health.trackable && health.hasBase) {
      const upd = r.quotaUpdatedAt ? quotaUpdatedInfo(r.quotaUpdatedAt) : null;
      const basePrefix = (r.usageType === 'token' && modeKey !== 'free') ? '总额度 ' : '基准 ';
      meterHtml = '<div class="cell-meter" role="img" aria-label="' + esc(health.pctText) + '"><i style="width:' + health.pct + '%"></i></div>' +
        '<div class="cell-meter-meta"><span>' + esc(basePrefix + formatQuotaAmount(r, r.quotaBase)) + '</span>' +
        (upd ? '<span>' + esc(upd.short) + '</span>' : '') + '</div>';
    }
    let noteText = r.quotaNote || '';
    if (r.billing === 'free' && r.usageParamB) {
      noteText = ('有效期至 ' + r.usageParamB) + (noteText ? ' · ' + noteText : '');
    } else if (r.usageType === 'token' && r.usageParamB) {
      noteText = ('到期日 ' + r.usageParamB) + (noteText ? ' · ' + noteText : '');
    }
    return shapeRow + quotaHtml + meterHtml +
      (noteText ? '<div class="cell-quota-note" title="' + esc(noteText) + '">' + esc(noteText) + '</div>' : '') +
      cellRechargeHtml(r);
  }
  function recordTableRowHtml(r) {
    const st = STATUS[r.status] || STATUS.testing;
    const isRelay = r.category === 'relay';
    const cat = isRelay ? CATEGORY.relay : CATEGORY.subscription;
    const titleAttr = esc(r.name);
    const models = Array.isArray(r.models) ? r.models : [];
    const hasKey = !!r.hasKey;
    const revealed = hasKey && revealedKeys.has(r.id) && revealedPlain.has(r.id);
    const renewal = renewalInfo(r);
    const cycle = BILLING[r.billing] || BILLING.monthly;

    const modelCell = models.length ? modelTagsHtml(models, 2, 'sm') : '<span class="t-dash">—</span>';

    const cur = currencyMeta(r.currency);
    const isForeign = cur.code !== 'CNY';
    let planMain;
    let planSub;
    let planTitle = '';
    let usageLine = '';
    if (isRelay) {
      const modeKey = relayPayModeOf(r);
      const relayCycle = RELAY_CYCLES[relayCycleKey(r.billing)] || RELAY_CYCLES.monthly;
      usageLine = relayShapeLineText(r);
      if (modeKey === 'payg') {
        planMain = '<div class="t-main is-free">按量充值</div>';
        if (r.price !== null && r.price !== undefined) planSub = '不计月均 · 最近充值 ' + cur.symbol + formatNumber(r.price, false);
        else if (r.usageType === 'balance' && r.quotaUnit === 'credits') planSub = '积分计费 · 不计月均';
        else planSub = '先充后用 · 不计月均';
        planTitle = '按量充值：先充后用、按用量扣费，不计入月均支出';
      } else if (modeKey === 'free') {
        planMain = '<div class="t-main is-free">免费试用</div>';
        planSub = '不按月收费' + (r.usageParamA ? ' · ' + freeUnitMetaOf(r).modeLabel + ' 每日 ' + r.usageParamA : '');
        planTitle = '免费试用：不按月收费，每日免费额度与手动更新的当前剩余分开记录，支持更新额度';
      } else if (r.price === null || r.price === undefined) {
        planMain = '<div class="t-main is-empty">金额未填写</div>';
        planSub = relayCycle.label + ' · 周期订阅';
      } else {
        planMain = '<div class="t-main">' + esc(cur.symbol) + esc(formatNumber(r.price, false)) + '<small>/ ' + relayCycle.per + '</small></div>';
        planSub = relayCycle.label + ' · 周期订阅';
        planTitle = relayCycle.label + ' · 周期订阅 · 折合 ¥' + formatNumber(monthlyCost(r), true) + ' / 月';
      }
    } else {
      usageLine = usageLineText(r);
      if (r.billing === 'free') {
        planMain = '<div class="t-main is-free">免费</div>';
        planSub = '无需付费';
      } else if (r.billing === 'prepaid' || r.usageType === 'balance') {
        planMain = '<div class="t-main is-free">按量扣费</div>';
        planSub = '余额制 · 不计入月均';
      } else if (r.price === null || r.price === undefined) {
        planMain = '<div class="t-main is-empty">金额未填写</div>';
        planSub = cycle.label;
      } else {
        planMain = '<div class="t-main">' + esc(cur.symbol) + esc(formatNumber(r.price, false)) + '<small>/ ' + cycle.per + '</small></div>';
        if (r.billing === 'yearly') planSub = '折合 ¥' + formatNumber(monthlyCost(r), true) + '/月';
        else if (isForeign) planSub = '约 ¥' + formatNumber(monthlyCost(r), true) + '/月';
        else planSub = '月付 · 固定月费';
        if (isForeign) planTitle = cur.code + ' · 按参考汇率折合 ¥' + formatNumber(monthlyCost(r), true) + '/月';
      }
    }

    const quotaHtml = tableQuotaCellHtml(r);

    let endpointButtons = '';
    if (r.endpoint) {
      endpointButtons = '' +
        '<button type="button" class="icon-btn mini" data-action="copy-endpoint" data-id="' + esc(r.id) + '" aria-label="复制接入地址" title="复制接入地址">' + icon('copy', 14) + '</button>' +
        (isRelay ? '' : '<a class="icon-btn mini" href="' + esc(r.endpoint) + '" target="_blank" rel="noopener noreferrer" aria-label="在新标签页打开接入地址" title="在新标签页打开">' + icon('external', 14) + '</a>');
    }
    let keyButtons = '';
    let keyValHtml;
    if (hasKey) {
      keyValHtml = '<span class="ta-val mono key-value' + (revealed ? ' is-revealed' : '') + '">' + esc(revealed ? revealedPlain.get(r.id) : (r.keyMask || '••••')) + '</span>';
      keyButtons = '' +
        '<button type="button" class="icon-btn mini" data-action="copy-key" data-id="' + esc(r.id) + '" aria-label="复制 API 密钥" title="复制 API 密钥">' + icon('copy', 14) + '</button>' +
        '<button type="button" class="icon-btn mini" data-action="toggle-key" data-id="' + esc(r.id) + '" aria-label="' + (revealed ? '隐藏' : '显示') + ' API 密钥" aria-pressed="' + (revealed ? 'true' : 'false') + '" title="' + (revealed ? '隐藏密钥' : '显示密钥') + '">' + icon(revealed ? 'eyeOff' : 'eye', 14) + '</button>';
    } else {
      keyValHtml = '<span class="ta-val is-empty">未填写</span>';
    }

    const visitUrl = isRelay ? (r.site || r.endpoint || '') : '';
    const visitBtnHtml = visitUrl
      ? '<a class="icon-btn mini quick-visit" href="' + esc(visitUrl) + '" target="_blank" rel="noopener noreferrer" aria-label="' + (r.site ? '访问「' + titleAttr + '」官网' : '打开「' + titleAttr + '」接入地址') + '" title="' + (r.site ? '访问中转站官网' : '打开接入地址（未填写官网）') + '">' + icon('external', 13) + '</a>'
      : '';

    return '' +
      '<tr class="st-' + esc(r.status) + (isTerminalStatus(r.status) ? ' is-terminal' : '') + (r.pinned ? ' is-pinned' : '') + '"' + (r.pinned ? ' data-pinned="1"' : '') + ' data-id="' + esc(r.id) + '" data-record-id="' + esc(r.id) + '" data-status="' + esc(r.status) + '" data-category="' + esc(r.category) + '">' +
        '<td>' +
          '<div class="cell-name">' +
            (isRelay ? relayTileHtml(r, 'sm') : officialLogoTileHtml(r, 'sm')) +
            '<div class="cell-name-text">' +
              '<div class="cell-title-row">' +
                '<strong title="' + titleAttr + '">' + esc(r.name) + '</strong>' +
                visitBtnHtml +
              '</div>' +
              '<div class="cell-meta">' +
                '<span class="' + (isRelay ? 'cat-relay' : 'cat-sub') + '">' + icon(isRelay ? 'server' : 'sparkle', 11) + cat.cardLabel + '</span>' +
                (r.pinned ? '<span class="pin-tag">' + icon('pin', 10) + '置顶</span>' : '') +
              '</div>' +
              tagsRowHtml(r, 'cell-tags') +
            '</div>' +
          '</div>' +
        '</td>' +
        '<td><div class="cell-models">' + modelCell + '</div></td>' +
        '<td><div class="td-plan">' + planMain + '<div class="cell-sub" title="' + esc(planTitle || planSub) + '">' + esc(planSub) + '</div>' +
          (usageLine ? '<div class="cell-usage" title="' + esc(usageLine) + '">' + esc(usageLine) + '</div>' : '') +
          (isRelay ? '' : cellRechargeHtml(r)) + '</div></td>' +
        '<td>' + quotaHtml + '</td>' +
        '<td>' +
          '<div class="table-access">' +
            '<div class="ta-row">' +
              '<span class="ta-label">地址</span>' +
              (r.endpoint ? '<span class="ta-val mono" title="' + esc(r.endpoint) + '">' + esc(r.endpoint) + '</span>' : '<span class="ta-val is-empty">未填写</span>') +
              endpointButtons +
            '</div>' +
            '<div class="ta-row">' +
              '<span class="ta-label">密钥</span>' +
              keyValHtml +
              keyButtons +
            '</div>' +
          '</div>' +
        '</td>' +
        '<td><span class="status-pill st-' + esc(r.status) + '"><i class="dot" aria-hidden="true"></i>' + st.label + '</span></td>' +
        '<td>' +
          '<div class="t-renewal ' + renewal.cls + '">' +
            '<span class="t-renewal-main">' + icon('calendar', 13) + esc(renewal.main) + '</span>' +
            (renewal.tag ? '<span class="renewal-tag">' + esc(renewal.tag) + '</span>' : '') +
          '</div>' +
        '</td>' +
        '<td class="td-actions">' +
          '<div class="cell-actions">' +
            '<button type="button" class="icon-btn" data-action="detail" data-id="' + esc(r.id) + '" aria-label="查看 ' + titleAttr + ' 详情" title="查看详情">' + icon('detail', 15) + '</button>' +
            '<button type="button" class="icon-btn pin-btn' + (r.pinned ? ' is-on' : '') + '" data-action="pin" data-id="' + esc(r.id) + '" aria-label="' + (r.pinned ? '取消置顶 ' : '置顶 ') + titleAttr + '" aria-pressed="' + (r.pinned ? 'true' : 'false') + '" title="' + (r.pinned ? '取消置顶' : '置顶') + '">' + icon('pin', 15) + '</button>' +
            '<button type="button" class="icon-btn" data-action="edit" data-id="' + esc(r.id) + '" aria-label="编辑 ' + titleAttr + '" title="编辑">' + icon('pencil', 15) + '</button>' +
            '<button type="button" class="icon-btn danger" data-action="delete" data-id="' + esc(r.id) + '" aria-label="删除 ' + titleAttr + '" title="删除">' + icon('trash', 15) + '</button>' +
          '</div>' +
        '</td>' +
      '</tr>';
  }
  function renderEmpty(mode) {
    let html = '';
    if (mode === 'blank') {
      html = '' +
        '<div class="empty-art" aria-hidden="true">' +
          '<span class="sheet back"></span><span class="sheet mid"></span>' +
          '<div class="sheet front"><span class="mono-box">AI</span><span class="line long"></span><span class="line short"></span></div>' +
          '<span class="empty-badge">' + icon('plus', 17) + '</span>' +
        '</div>' +
        '<h2>台账还是空的</h2>' +
        '<p>添加第一条官方订阅或中转站记录，把模型、接入地址、API 密钥和费用周期收进同一本账。也可以先载入一组示例看看效果。</p>' +
        '<div class="empty-actions">' +
          '<button type="button" class="btn btn-primary" data-empty-action="add">' + icon('plus', 16) + '新增第一条记录</button>' +
          '<button type="button" class="btn btn-outline" data-empty-action="seed">载入示例数据</button>' +
        '</div>';
    } else {
      html = '' +
        '<div class="empty-art" aria-hidden="true">' +
          '<span class="sheet back"></span><span class="sheet mid"></span>' +
          '<div class="sheet front"><span class="mono-box">?</span><span class="line long"></span><span class="line short"></span></div>' +
          '<span class="empty-badge">' + icon('search', 17) + '</span>' +
        '</div>' +
        '<h2>没有符合条件的记录</h2>' +
        '<p>当前筛选条件下没有匹配项。可以换一个关键词，或者清除分类与状态筛选后再看看。</p>' +
        '<div class="empty-actions">' +
          '<button type="button" class="btn btn-primary" data-empty-action="clear-filters">清除全部筛选</button>' +
        '</div>';
    }
    emptyState.innerHTML = html;
    emptyState.hidden = false;
  }

  function renderResultSummary(visibleCount) {
    const total = state.records.length;
    if (filters.kpi) {
      const kpiLabels = { monthly: '月均支出相关', recharge: '累计充值相关', active: '使用中', pending: '待处理' };
      const label = kpiLabels[filters.kpi] || '筛选结果';
      resultSummary.textContent = label + ' ' + visibleCount + ' / ' + total + ' 条';
    } else if (hasActiveFilters()) {
      resultSummary.textContent = '筛选结果 ' + visibleCount + ' / ' + total + ' 条';
    } else {
      resultSummary.textContent = '共 ' + total + ' 条记录';
    }
  }

  function renderRecords(visibleList, animate) {
    const visible = visibleList || getVisibleRecords();
    renderResultSummary(visible.length);
    if (state.records.length === 0) {
      recordGrid.hidden = true;
      recordGrid.innerHTML = '';
      tableView.hidden = true;
      recordTableBody.innerHTML = '';
      renderEmpty('blank');
      return;
    }
    if (visible.length === 0) {
      recordGrid.hidden = true;
      recordGrid.innerHTML = '';
      tableView.hidden = true;
      recordTableBody.innerHTML = '';
      renderEmpty('no-match');
      return;
    }
    emptyState.hidden = true;
    emptyState.innerHTML = '';
    if (state.view === 'table') {
      recordGrid.hidden = true;
      recordGrid.innerHTML = '';
      tableView.hidden = false;
      recordTableBody.innerHTML = visible.map(recordTableRowHtml).join('');
      if (animate) animateInItems(recordTableBody, 'tr', 16, 10, 6);
    } else {
      tableView.hidden = true;
      recordTableBody.innerHTML = '';
      recordGrid.hidden = false;
      recordGrid.innerHTML = visible.map(recordCardHtml).join('');
      if (animate) animateInItems(recordGrid, '.record-card', 22, 9, 10);
    }
  }

  function renderClearButton() {
    clearFiltersBtn.hidden = !hasActiveFilters();
  }

  function renderListOnly() {
    const visible = getVisibleRecords();
    renderResultSummary(visible.length);
    renderClearButton();
    renderRecords(visible);
  }

  function renderAll() {
    renderSummary();
    renderTabs();
    renderChips();
    renderViewSwitch();
    renderSampleBanner();
    renderFooter();
    renderClearButton();
    renderRecords(null, true);
    if (window.NestLedger && window.NestLedger.dashboard && typeof window.NestLedger.dashboard.render === 'function') {
      window.NestLedger.dashboard.render();
    }
    if (window.NestLedger && window.NestLedger.calendar && typeof window.NestLedger.calendar.render === 'function') {
      window.NestLedger.calendar.render();
    }
    if (window.NestLedger && window.NestLedger.probe && typeof window.NestLedger.probe.render === 'function') {
      window.NestLedger.probe.render();
    }
    if (window.NestLedger && window.NestLedger.shell && typeof window.NestLedger.shell.refresh === 'function') {
      window.NestLedger.shell.refresh();
    }
  }
