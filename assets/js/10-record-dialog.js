/* =========================================================
   Nest台账 · 10-record-dialog.js
   （由 index.html 拆分；记录弹窗表单）
   ========================================================= */
'use strict';

  /* =======================================================
     Record dialog
     ======================================================= */
  function getRadioValue(name) {
    const el = recordForm.querySelector('input[name="' + name + '"]:checked');
    return el ? el.value : '';
  }
  function setRadioValue(name, value) {
    const list = recordForm.querySelectorAll('input[name="' + name + '"]');
    let found = false;
    list.forEach(function (el) { if (el.value === value) { el.checked = true; found = true; } });
    if (!found && list.length) list[0].checked = true;
  }
  function showError(input, message) {
    const field = input.closest('.field');
    if (!field) return;
    field.classList.add('has-error');
    input.setAttribute('aria-invalid', 'true');
    const errorEl = field.querySelector('.field-error');
    if (errorEl) { errorEl.textContent = message; errorEl.hidden = false; }
  }
  function clearError(input) {
    const field = input.closest('.field');
    if (!field) return;
    field.classList.remove('has-error');
    input.removeAttribute('aria-invalid');
    const errorEl = field.querySelector('.field-error');
    if (errorEl) { errorEl.hidden = true; errorEl.textContent = ''; }
  }
  function clearAllErrors() {
    [nameInput, endpointInput, siteInput, priceInput, quotaBalanceInput].forEach(clearError);
  }
  /* 校验失败：先切到字段所在步骤再聚焦（分步向导下字段可能在其他步骤） */
  function failField(input, message) {
    showError(input, message);
    if (window.NestLedgerWizard && typeof window.NestLedgerWizard.revealField === 'function') {
      window.NestLedgerWizard.revealField(input);
    }
    try { input.focus(); } catch (e) { /* 忽略 */ }
  }
  /* 官方服务选择器（自定义下拉：分组 + 厂商 logo + 选中勾 + 键盘导航） */
  function officialServiceOptionLogoHtml(svc, size) {
    const px = size || 18;
    if (!svc) return '<span class="service-opt-logo is-generic" aria-hidden="true">' + icon('verified', Math.max(14, Math.round(px * 0.85))) + '</span>';
    return '<span class="service-opt-logo" style="--brand:' + svc.color + ';--brand-soft:' + svc.soft + '" aria-hidden="true"><svg class="official-glyph" width="' + px + '" height="' + px + '" viewBox="0 0 24 24" aria-hidden="true"><use href="#li-' + svc.symbol + '"></use></svg></span>';
  }
  function populateOfficialServiceSelect() {
    let html = '<button type="button" class="service-opt is-sel" role="option" data-svc="" aria-selected="true">' +
      '<span class="service-opt-ico">' + officialServiceOptionLogoHtml(null, 16) + '</span>' +
      '<span class="service-opt-name">其他官方服务（手动填写）</span>' +
      '<span class="service-opt-ck">' + icon('check', 13) + '</span></button>';
    ['overseas', 'domestic'].forEach(function (region) {
      const items = OFFICIAL_SERVICES.filter(function (s) { return s.region === region; });
      if (!items.length) return;
      html += '<div class="service-group" role="presentation">' + (region === 'overseas' ? '海外官方服务' : '国内官方服务') + '</div>';
      items.forEach(function (svc) {
        html += '<button type="button" class="service-opt" role="option" data-svc="' + esc(svc.id) + '" aria-selected="false">' +
          '<span class="service-opt-ico">' + officialServiceOptionLogoHtml(svc, 16) + '</span>' +
          '<span class="service-opt-name">' + esc(svc.name) + '</span>' +
          '<span class="service-opt-ck">' + icon('check', 13) + '</span></button>';
      });
    });
    officialServiceMenu.innerHTML = html;
    if (officialServiceCount) officialServiceCount.textContent = '仅收录厂商官方直营 · ' + OFFICIAL_SERVICES.length + ' 项';
  }
  function closeOfficialServiceMenu() {
    if (officialServiceMenu) officialServiceMenu.hidden = true;
    if (officialServiceBtn) officialServiceBtn.setAttribute('aria-expanded', 'false');
  }
  function openOfficialServiceMenu() {
    if (!officialServiceMenu || !officialServiceBtn) return;
    officialServiceMenu.hidden = false;
    officialServiceBtn.setAttribute('aria-expanded', 'true');
    const cur = officialServiceMenu.querySelector('.service-opt.is-sel') || officialServiceMenu.querySelector('.service-opt');
    if (cur) {
      try { cur.scrollIntoView({ block: 'nearest' }); } catch (e) { /* 忽略 */ }
    }
  }
  function syncOfficialServiceButton() {
    const svc = getOfficialService(currentOfficialServiceId);
    if (officialServiceName) officialServiceName.textContent = svc ? svc.name : '其他官方服务（手动填写）';
    if (officialServiceMenu) {
      Array.prototype.slice.call(officialServiceMenu.querySelectorAll('.service-opt')).forEach(function (b) {
        const on = (b.getAttribute('data-svc') || '') === (svc ? svc.id : '');
        b.classList.toggle('is-sel', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
    }
  }
  function fillOfficialPlanSelect(service, selectedPlanId) {
    if (!service) {
      officialPlanSelect.innerHTML = '<option value="">先选择官方服务</option>';
      officialPlanSelect.disabled = true;
      officialPlanSelect.value = '';
      return;
    }
    const validId = selectedPlanId && getOfficialPlan(service, selectedPlanId) ? getOfficialPlan(service, selectedPlanId).id : '';
    let html = '';
    if (!validId) html += '<option value="">未指定（保留当前名称）</option>';
    html += service.plans.map(function (plan) {
      return '<option value="' + esc(plan.id) + '">' + esc(plan.name) + '</option>';
    }).join('');
    officialPlanSelect.innerHTML = html;
    officialPlanSelect.disabled = false;
    officialPlanSelect.value = validId || '';
  }
  function renderOfficialServiceMeta(service, plan) {
    if (!service) {
      serviceLogo.style.removeProperty('--brand');
      serviceLogo.style.removeProperty('--brand-soft');
      serviceLogo.innerHTML = icon('verified', 18);
      serviceRegion.hidden = true;
      serviceRegion.textContent = '';
      serviceRegion.className = 'region-badge';
      servicePriceNote.textContent = '未指定官方服务：图标显示为通用官方标记，可手动填写名称';
      serviceOfficialLink.hidden = true;
      serviceOfficialLink.setAttribute('href', '#');
      serviceNote.hidden = true;
      serviceNote.textContent = '';
      return;
    }
    serviceLogo.style.setProperty('--brand', service.color);
    serviceLogo.style.setProperty('--brand-soft', service.soft);
    serviceLogo.innerHTML = '<svg class="official-glyph" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><use href="#li-' + service.symbol + '"></use></svg>';
    const region = REGION_META[service.region];
    serviceRegion.hidden = false;
    serviceRegion.textContent = region.label;
    serviceRegion.className = 'region-badge ' + region.badge;
    servicePriceNote.textContent = service.vendor + ' · ' + (plan ? '官网参考价 ' + plan.price : '请选择套餐档位');
    serviceOfficialLink.hidden = false;
    serviceOfficialLink.href = service.url;
    serviceNote.hidden = false;
    serviceNote.textContent = (plan && plan.note ? plan.note + ' ' : '') + service.note;
  }
  function applyOfficialServiceSelection(serviceId) {
    const prev = getOfficialService(currentOfficialServiceId);
    const next = getOfficialService(serviceId);
    let plan = null;
    if (next) {
      const planId = next.defaultPlan || next.plans[0].id;
      fillOfficialPlanSelect(next, planId);
      plan = getOfficialPlan(next, planId);
    } else {
      fillOfficialPlanSelect(null, '');
    }
    renderOfficialServiceMeta(next, plan);
    if (next) {
      nameInput.value = officialAutoName(next, plan);
      clearError(nameInput);
      const currentEndpoint = endpointInput.value.trim();
      if (!currentEndpoint || (prev && currentEndpoint === prev.url) || currentEndpoint === lastAutoEndpoint) {
        endpointInput.value = next.url;
        lastAutoEndpoint = next.url;
        clearError(endpointInput);
      }
    }
    currentOfficialServiceId = next ? next.id : '';
    syncOfficialServiceButton();
    if (next && !isRelayCategory()) {
      usageTypeSelect.value = defaultOfficialUsageType(next.id);
    }
    closeOfficialServiceMenu();
    if (!isRelayCategory()) updateFormDynamics();
    else updateUsageFieldLabels();
    updateDirtyHint();
  }
  function isRelayCategory() { return (getRadioValue('category') || 'subscription') === 'relay'; }
  function handleOfficialPlanChange() {
    const service = getOfficialService(currentOfficialServiceId);
    if (!service) return;
    const plan = getOfficialPlan(service, officialPlanSelect.value);
    renderOfficialServiceMeta(service, plan);
    if (plan) {
      nameInput.value = officialAutoName(service, plan);
      clearError(nameInput);
    }
    updateDirtyHint();
  }
  if (officialServiceBtn && officialServiceMenu) {
    officialServiceBtn.addEventListener('click', function (event) {
      event.stopPropagation();
      if (officialServiceMenu.hidden) openOfficialServiceMenu();
      else closeOfficialServiceMenu();
    });
    officialServiceBtn.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
        if (event.key === 'Enter' || event.key === ' ') {
          /* 点击按钮仍走原生 click；这里只处理方向键 */
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (officialServiceMenu.hidden) openOfficialServiceMenu();
            const opts = Array.prototype.slice.call(officialServiceMenu.querySelectorAll('.service-opt'));
            const cur = officialServiceMenu.querySelector('.service-opt.is-sel') || opts[0];
            if (cur) cur.focus();
            return;
          }
          return;
        }
        event.preventDefault();
        if (officialServiceMenu.hidden) openOfficialServiceMenu();
        const opts = Array.prototype.slice.call(officialServiceMenu.querySelectorAll('.service-opt'));
        const cur = officialServiceMenu.querySelector('.service-opt.is-sel') || opts[0];
        if (cur) cur.focus();
      } else if (event.key === 'Escape') {
        closeOfficialServiceMenu();
      }
    });
    officialServiceMenu.addEventListener('click', function (event) {
      const btn = event.target && event.target.closest ? event.target.closest('.service-opt') : null;
      if (!btn) return;
      applyOfficialServiceSelection(btn.getAttribute('data-svc') || '');
    });
    officialServiceMenu.addEventListener('keydown', function (event) {
      const opts = Array.prototype.slice.call(officialServiceMenu.querySelectorAll('.service-opt'));
      if (!opts.length) return;
      const idx = opts.indexOf(document.activeElement);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        const next = opts[(idx + step + opts.length) % opts.length];
        if (next) next.focus();
      } else if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        const target = opts[event.key === 'Home' ? 0 : opts.length - 1];
        if (target) target.focus();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        closeOfficialServiceMenu();
        if (officialServiceBtn) officialServiceBtn.focus();
      } else if (event.key === 'Tab') {
        closeOfficialServiceMenu();
      }
    });
    document.addEventListener('click', function (event) {
      if (!officialServiceMenu || officialServiceMenu.hidden) return;
      if (officialServiceMenu.contains(event.target) || (officialServiceBtn && officialServiceBtn.contains(event.target))) return;
      closeOfficialServiceMenu();
    });
  }
  officialPlanSelect.addEventListener('change', handleOfficialPlanChange);

  function populateCurrencySelect() {
    currencySelect.innerHTML = CURRENCY_ORDER.map(function (code) {
      const meta = CURRENCIES[code];
      return '<option value="' + code + '" title="' + esc(meta.label + ' · 参考汇率 1 ' + code + ' ≈ ¥' + meta.rate) + '">' + esc(meta.symbol + ' ' + code) + '</option>';
    }).join('');
  }
  function populateUsageSelects() {
    renderUsageTypeOptions();
    renderFreeUnitOptions();
    sourceGroupSelect.innerHTML = '<option value="">未设置</option>' + SOURCE_GROUP_ORDER.map(function (key) {
      return '<option value="' + esc(key) + '">' + esc(SOURCE_GROUPS[key].label) + '</option>';
    }).join('');
  }
  /* 免费额度计量方式：图标介绍卡（按 Token / 按站内积分 / 按站内余额），保留 radio 语义 */
  function renderFreeUnitOptions() {
    if (!freeUnitSeg) return;
    const cur = freeUnitKey(getRadioValue('freeUnit') || 'CNY');
    freeUnitSeg.innerHTML = FREE_QUOTA_UNIT_ORDER.map(function (key) {
      const u = FREE_QUOTA_UNITS[key] || FREE_QUOTA_UNITS.CNY;
      const on = key === cur;
      return '<label class="free-unit-opt tb-' + esc(u.tone || 'teal') + (on ? ' is-on' : '') + '" data-freeunit="' + esc(key) + '">' +
        '<input type="radio" name="freeUnit" value="' + esc(key) + '"' + (on ? ' checked' : '') + '>' +
        '<span class="so-ico">' + icon(u.icon || 'wallet', 15) + '</span>' +
        '<span class="so-body"><strong>' + esc(u.modeLabel || u.label || key) + '</strong><small>' + esc(u.hint || '') + '</small></span>' +
      '</label>';
    }).join('');
    syncFreeUnitUI();
  }
  function syncFreeUnitUI() {
    if (!freeUnitSeg) return;
    const cur = freeUnitKey(getRadioValue('freeUnit') || 'CNY');
    Array.prototype.slice.call(freeUnitSeg.querySelectorAll('.free-unit-opt')).forEach(function (el) {
      el.classList.toggle('is-on', el.getAttribute('data-freeunit') === cur);
    });
    if (freeUnitHint) {
      const u = FREE_QUOTA_UNITS[cur] || FREE_QUOTA_UNITS.CNY;
      freeUnitHint.textContent = u.hint || '选择每日免费额度按 Token、站内积分还是站内余额记录；卡片、表格与详情按所选单位展示。';
    }
  }
  /* =======================================================
     中转站计费体系表单联动（付费方式 → 周期 → 额度形态 → 字段标签）
     ======================================================= */
  let relayShapeDraft = '';
  function getRelayModeFromForm() {
    const picked = getRadioValue('payMode');
    if (picked === 'payg' || picked === 'sub' || picked === 'free') return picked;
    const b = getRadioValue('billing');
    if (b === 'payg') return 'payg';
    if (b === 'free') return 'free';
    return 'sub';
  }
  function getRelayCycleFromForm() {
    const c = getRadioValue('cycle');
    if (c === 'weekly' || c === 'monthly' || c === 'yearly') return c;
    const b = getRadioValue('billing');
    return (b === 'weekly' || b === 'yearly') ? b : 'monthly';
  }
  function relayPayloadBilling() {
    const mode = getRelayModeFromForm();
    if (mode === 'payg') return 'payg';
    if (mode === 'free') return 'free';
    return getRelayCycleFromForm();
  }
  function syncRelayBillingRadios() {
    setRadioValue('billing', relayPayloadBilling());
  }
  function currentRelayShapeKey(mode) {
    const allowed = RELAY_MODE_SHAPES[mode] || [];
    if (!allowed.length) return '';
    const checked = getRadioValue('relayShape');
    const keys = allowed;
    const preferred = checked || relayShapeDraft;
    const shape = keys.indexOf(preferred) !== -1 ? preferred : keys[0];
    relayShapeDraft = shape;
    return shape;
  }
  function renderRelayModeOptions() {
    if (!modePick) return;
    const cur = getRelayModeFromForm();
    modePick.innerHTML = ['payg', 'sub', 'free'].map(function (key) {
      const m = RELAY_PAY_MODES[key];
      const on = key === cur;
      return '<label class="mode-opt tb-' + m.tone + (on ? ' is-on' : '') + '" data-mode="' + key + '">' +
        '<input type="radio" name="payMode" value="' + key + '"' + (on ? ' checked' : '') + '>' +
        '<span class="mo-ico">' + icon(m.icon, 15) + '</span>' +
        '<span class="mo-body"><strong>' + esc(m.label) + '</strong><small>' + esc(m.desc) + '</small></span>' +
      '</label>';
    }).join('');
  }
  function renderRelayShapeOptions(mode) {
    if (!shapePick) return '';
    const allowed = RELAY_MODE_SHAPES[mode] || [];
    if (!allowed.length) {
      shapePick.innerHTML = '';
      if (shapeHint) shapeHint.textContent = '';
      return '';
    }
    const shape = currentRelayShapeKey(mode);
    shapePick.innerHTML = allowed.map(function (key) {
      const s = RELAY_USAGE_TYPES[key];
      const on = key === shape;
      return '<label class="shape-opt tb-' + s.tone + (on ? ' is-on' : '') + '" data-shape="' + key + '">' +
        '<input type="radio" name="relayShape" value="' + key + '"' + (on ? ' checked' : '') + '>' +
        '<span class="so-ico">' + icon(s.icon, 15) + '</span>' +
        '<span class="so-body"><strong>' + esc(s.label) + '</strong><small>' + esc(s.hint) + '</small></span>' +
      '</label>';
    }).join('');
    if (shapeHint) shapeHint.textContent = shape ? RELAY_USAGE_TYPES[shape].hint : '';
    return shape;
  }
  function applyQuotaBalanceFieldUI(label, prefix, suffix, ph, hint, showUnitSeg) {
    if (!quotaBalanceLabel) return;
    if (quotaUnitSeg) quotaUnitSeg.hidden = !showUnitSeg;
    quotaBalanceLabel.textContent = label;
    if (quotaBalancePrefix) { quotaBalancePrefix.hidden = !prefix; quotaBalancePrefix.textContent = prefix; }
    if (quotaBalanceSuffix) { quotaBalanceSuffix.hidden = !suffix; quotaBalanceSuffix.textContent = suffix; }
    const moneyField = quotaBalanceInput.closest('.money-field');
    if (moneyField) {
      moneyField.classList.toggle('no-prefix', !prefix);
      moneyField.classList.toggle('has-suffix', !!suffix);
    }
    quotaBalanceInput.placeholder = ph;
    if (quotaBalanceHint) quotaBalanceHint.textContent = hint;
  }
  function updateQuotaBalanceField(shape, mode) {
    const isRelay = (getRadioValue('category') || 'subscription') === 'relay';
    const isFree = mode === 'free';
    /* 免费试用同样追踪额度（可手动更新），因此余额字段对全部中转站可见 */
    if (relayFields) relayFields.hidden = !isRelay;
    if (!isRelay || !quotaBalanceLabel) return;
    if (isFree) {
      const fm = FREE_QUOTA_UNITS[freeUnitKey(getRadioValue('freeUnit') || 'CNY')] || FREE_QUOTA_UNITS.CNY;
      let label = '站内余额（¥）';
      let hint = '当前站内余额（¥）；首次保存自动把当前额度记为基准，之后可在详情或卡片「更新额度」手动刷新';
      if (fm.key === 'token') {
        label = '剩余 Token';
        hint = '当前剩余 Token（可写 130000000 或 1.3亿）；首次保存自动记为基准，之后可在详情或卡片「更新额度」手动刷新';
      } else if (fm.key === 'credits') {
        label = '积分余额';
        hint = '当前积分余额；首次保存自动记为基准，之后可在详情或卡片「更新额度」手动刷新';
      }
      applyQuotaBalanceFieldUI(label, fm.trackPrefix, fm.trackSuffix, fm.key === 'token' ? '例如 130000000 或 1.3亿' : (fm.key === 'credits' ? '例如 12800' : '0.00'), hint, false);
      return;
    }
    const unit = getRadioValue('quotaUnit') === 'credits' ? 'credits' : 'CNY';
    const credits = shape === 'balance' && unit === 'credits';
    let label = '额度卡余额（¥）';
    let prefix = '¥';
    let suffix = '';
    let ph = '0.00';
    let hint = '留空时卡片显示「未填写」；首次保存会自动把当前额度记为基准';
    if (shape === 'balance') {
      label = credits ? '积分余额' : '账户余额（¥）';
      prefix = credits ? '' : '¥';
      suffix = credits ? '积分' : '';
      ph = credits ? '例如 12800' : '0.00';
      hint = credits ? '积分余额：卡片显示为「12,800 积分」；单位开关仅在余额型出现' : '账户余额（¥）：卡片显示为「¥326.40」；首次保存自动记为基准';
    } else if (shape === 'token') {
      label = '剩余 Token'; prefix = ''; suffix = 'Token'; ph = '例如 130000000 或 1.3亿';
      hint = '剩余 Token 数量（可写 130000000 或 1.3亿）；卡片显示「1.3亿 Token」+ 已用比例进度条';
    } else if (shape === 'percall') {
      label = '剩余次数'; prefix = ''; suffix = '次'; ph = '例如 1240';
      hint = '剩余可用次数；卡片右格显示「剩余次数」';
    } else if (shape === 'quota') {
      label = '周期剩余额度（¥）'; prefix = '¥'; suffix = ''; ph = '0.00';
      hint = '周期内剩余额度（¥）；卡片右格显示「周期剩余额度」';
    }
    applyQuotaBalanceFieldUI(label, prefix, suffix, ph, hint, shape === 'balance');
  }
  /* 用量类型选项：官方订阅仅窗口型 / 订阅额度型（中转站使用联动卡片，不再用下拉） */
  function renderUsageTypeOptions(category) {
    const cat = category || (getRadioValue('category') || 'subscription');
    const keys = cat === 'relay' ? [] : SUBSCRIPTION_USAGE_ORDER;
    const keep = usageTypeSelect.value;
    usageTypeSelect.innerHTML = '<option value="">未设置</option>' + keys.map(function (key) {
      return '<option value="' + esc(key) + '">' + esc(SUBSCRIPTION_USAGE_TYPES[key].label) + '</option>';
    }).join('');
    usageTypeSelect.value = keys.indexOf(keep) !== -1 ? keep : '';
  }
  function syncUsageParamBDateInput(useDate) {
    if (!usageParamB) return;
    const raw = String(usageParamB.value || '').trim();
    if (useDate) {
      const iso = normalizeDateValue(raw);
      if (!raw || iso) {
        usageParamB.type = 'date';
        if (iso) usageParamB.value = iso;
      } else {
        /* 旧数据是非日期文本时保留文本框，避免静默丢失原值 */
        usageParamB.type = 'text';
      }
      usageParamB.placeholder = '';
      return;
    }
    if (usageParamB.type === 'date') {
      const iso = normalizeDateValue(raw) || '';
      usageParamB.type = 'text';
      usageParamB.value = iso;
    }
    if (!usageParamB.placeholder) {
      const mode = getRelayModeFromForm();
      const shape = isRelayCategory() && mode !== 'free' ? currentRelayShapeKey(mode) : '';
      const ut = shape ? RELAY_USAGE_TYPES[shape] : null;
      usageParamB.placeholder = ut ? ut.b.ph : '选择额度形态后可填';
    }
  }
  function updateUsageFieldLabels() {
    const isRelay = (getRadioValue('category') || 'subscription') === 'relay';
    const sg = SOURCE_GROUPS[sourceGroupSelect.value] || null;
    if (!isRelay) {
      const ut = SUBSCRIPTION_USAGE_TYPES[usageTypeSelect.value] || null;
      usageParamALabel.textContent = '参数一';
      usageParamBLabel.textContent = '参数二';
      usageParamA.placeholder = '官方订阅无需填写参数';
      usageParamB.placeholder = '官方订阅无需填写参数';
      usageTypeHint.textContent = ut ? ut.hint : '官方订阅按计费形态分为窗口型、订阅额度型与余额制（DeepSeek）';
      syncUsageParamBDateInput(false);
    } else {
      const mode = getRelayModeFromForm();
      if (mode === 'free') {
        const fm = FREE_QUOTA_UNITS[freeUnitKey(getRadioValue('freeUnit') || 'CNY')] || FREE_QUOTA_UNITS.CNY;
        usageParamALabel.textContent = fm.paramLabel + '（选填）';
        usageParamA.placeholder = fm.ph;
        usageParamBLabel.textContent = '有效期至（选填）';
        usageParamB.placeholder = '';
        syncUsageParamBDateInput(true);
      } else {
        const shape = currentRelayShapeKey(mode);
        const ut = shape ? RELAY_USAGE_TYPES[shape] : null;
        usageParamALabel.textContent = ut ? ut.a.label : '参数一';
        usageParamBLabel.textContent = ut ? ut.b.label : '参数二';
        usageParamA.placeholder = ut ? ut.a.ph : '选择额度形态后可填';
        usageParamB.placeholder = ut ? ut.b.ph : '选择额度形态后可填';
        syncUsageParamBDateInput(shape === 'token');
      }
      usageTypeHint.textContent = '';
    }
    sourceGroupHint.textContent = sg ? sg.hint : '选填，决定价格与稳定性';
  }
  /* 编辑官方订阅记录时，切换用量类型会清空已有用量数据：先确认，可取消（取消回退类型、不提交不清空） */
  function editingSubscriptionUsageRecord() {
    if (!recordIdInput || !recordIdInput.value) return null;
    const idx = state.records.findIndex(function (r) { return r.id === recordIdInput.value; });
    if (idx < 0) return null;
    const rec = state.records[idx];
    return rec && rec.category === 'subscription' ? rec : null;
  }
  function officialUsageRecordHasData(rec) {
    if (!rec) return false;
    const fields = ['usageWin5Pct', 'usageWeekPct', 'usageTotal', 'usageUsed', 'usageBalance', 'addonBalance'];
    for (let i = 0; i < fields.length; i++) {
      const v = rec[fields[i]];
      if (v === null || v === undefined) continue;
      if (typeof v === 'string' && v.trim() === '') continue;
      return true;
    }
    return false;
  }
  function handleUsageTypeChange() {
    const editing = editingSubscriptionUsageRecord();
    const nextType = usageTypeSelect.value;
    const prevType = editing ? (editing.usageType || '') : '';
    if (editing && nextType !== prevType && officialUsageRecordHasData(editing) && typeof openConfirmAction === 'function') {
      openConfirmAction({
        title: '切换用量类型？',
        message: '切换用量类型将清空已有用量数据，且无法恢复。',
        confirmText: '切换并清空',
        onConfirm: function () { updateUsageFieldLabels(); },
        onCancel: function () { usageTypeSelect.value = prevType; }
      });
      return;
    }
    updateUsageFieldLabels();
  }
  usageTypeSelect.addEventListener('change', handleUsageTypeChange);
  sourceGroupSelect.addEventListener('change', updateUsageFieldLabels);

  function updatePriceHint() {
    const isRelay = (getRadioValue('category') || 'subscription') === 'relay';
    const code = normalizeCurrency(currencySelect.value);
    const meta = currencyMeta(code);
    if (isRelay) {
      const mode = getRelayModeFromForm();
      if (mode === 'free') {
        priceLabel.textContent = '参考充值金额（' + meta.symbol + '）';
        priceHint.textContent = '';
        return;
      }
      if (mode === 'payg') {
        priceLabel.textContent = '参考充值金额（' + meta.symbol + '）';
        let hint = '选填，仅作最近充值参考，不计入月均支出';
        if (code !== 'CNY') {
          const parsed = parsePriceInput(priceInput.value);
          if (parsed.ok && parsed.value !== null) hint += ' · 约 ¥' + formatNumber(cnyFrom(parsed.value, code), true) + '（1 ' + code + ' ≈ ¥' + meta.rate + '）';
          else hint += ' · 参考汇率 1 ' + code + ' ≈ ¥' + meta.rate;
        }
        priceHint.textContent = hint;
        return;
      }
      const cycleKey = getRelayCycleFromForm();
      const cycle = RELAY_CYCLES[cycleKey];
      priceLabel.textContent = cycle.label + '费用（' + meta.symbol + '）';
      const parsed = parsePriceInput(priceInput.value);
      const value = parsed.ok && parsed.value !== null ? parsed.value : null;
      let hint = cycle.label;
      if (value !== null) {
        const cny = cnyFrom(value, code);
        const monthly = cycleKey === 'weekly' ? cny * 52 / 12 : (cycleKey === 'yearly' ? cny / 12 : cny);
        hint += ' · 折合 ¥' + formatNumber(monthly, true) + ' / 月';
      } else {
        hint += cycleKey === 'weekly' ? ' · 按 52 周折算月均' : (cycleKey === 'yearly' ? ' · 按 12 个月折算月均' : ' · 原价直计月均');
      }
      if (code !== 'CNY') hint += '（1 ' + code + ' ≈ ¥' + meta.rate + '）';
      priceHint.textContent = hint;
      return;
    }
    const billingValue = getRadioValue('billing') || 'monthly';
    const yearly = billingValue === 'yearly';
    priceLabel.textContent = '订阅金额（' + meta.symbol + '）';
    let hint = yearly ? '选填，年付金额按 12 个月折算月均' : '选填，用于统计月均支出';
    if (code !== 'CNY') {
      const parsed = parsePriceInput(priceInput.value);
      if (parsed.ok && parsed.value !== null) {
        const cny = cnyFrom(parsed.value, code);
        const monthly = yearly ? cny / 12 : cny;
        hint += ' · 约 ¥' + formatNumber(monthly, true) + ' / 月（1 ' + code + ' ≈ ¥' + meta.rate + '）';
      } else {
        hint += ' · 参考汇率 1 ' + code + ' ≈ ¥' + meta.rate + '；可直接输入 $、€ 等符号自动识别';
      }
    }
    priceHint.textContent = hint;
  }
  function renderOfficialModelsPreview() {
    if (!officialModelsPreview) return;
    let svc = getOfficialService(currentOfficialServiceId);
    let autoDetected = false;
    if (!svc && !currentOfficialServiceId) {
      const detected = detectOfficialService(nameInput.value, endpointInput.value);
      const found = getOfficialService(detected);
      if (found) { svc = found; autoDetected = true; }
    }
    let list = [];
    let aside = '随官方服务自动匹配';
    let emptyText = '选择官方服务后自动带入该服务的官方模型；未指定时保留已有模型或留空';
    if (svc && svc.models && svc.models.length) {
      list = svc.models;
      aside = (autoDetected ? '按名称识别 · ' : '自动带入 ') + list.length + ' 个官方模型';
    } else if (officialFallbackModels.length) {
      list = officialFallbackModels;
      aside = '保留已有 ' + list.length + ' 个模型';
    } else if (svc) {
      aside = '该服务暂无官方模型';
      emptyText = '该官方服务暂未配置官方模型，保存后保留已有模型或留空';
    } else {
      aside = '未指定官方服务';
    }
    if (!list.length) {
      officialModelsPreview.innerHTML = '<span class="model-selected-empty">' + emptyText + '</span>';
    } else {
      officialModelsPreview.innerHTML = list.map(function (name) {
        return '<span class="model-chip is-static">' + modelIconHtml(name, 15) +
          '<span title="' + esc(name) + '">' + esc(name) + '</span></span>';
      }).join('');
    }
    if (officialModelsAside) officialModelsAside.textContent = aside;
  }
  function updateFormDynamics() {
    const category = getRadioValue('category') || 'subscription';
    const isRelay = category === 'relay';
    if (!isRelay && RELAY_ONLY_BILLINGS.indexOf(getRadioValue('billing')) !== -1) setRadioValue('billing', 'monthly');
    const mode = isRelay ? getRelayModeFromForm() : '';
    const free = isRelay ? mode === 'free' : getRadioValue('billing') === 'free';
    const officialBalance = !isRelay && usageTypeSelect.value === 'balance';
    if (billingField) billingField.hidden = isRelay || officialBalance;
    if (relayModeField) relayModeField.hidden = !isRelay;
    if (cycleField) cycleField.hidden = !(isRelay && mode === 'sub');
    if (relayShapeField) relayShapeField.hidden = !(isRelay && mode !== 'free');
    if (freeUnitField) freeUnitField.hidden = !(isRelay && mode === 'free');
    if (usageTypeField) usageTypeField.hidden = isRelay;
    relayUsageFields.hidden = !isRelay;
    if (isRelay) syncFreeUnitUI();
    /* 充值记录全类型可用（官方订阅 / 免费 / 中转站） */
    if (rechargeField) rechargeField.hidden = false;
    officialServiceField.hidden = isRelay;
    officialModelsField.hidden = isRelay;
    relayModelField.hidden = !isRelay;
    siteField.hidden = !isRelay;
    if (!isRelay) clearError(siteInput);
    /* 旧 billing 分段仅官方订阅使用；中转站走「付费方式」卡片 + 订阅周期 */
    relayOnlyBillingItems.forEach(function (el) { el.hidden = true; });
    if (billingSeg) billingSeg.classList.remove('is-five');
    if (billingLabelEl) billingLabelEl.textContent = '计费周期';
    if (nameText) nameText.textContent = isRelay ? '中转站名称' : '名称';
    nameInput.placeholder = isRelay ? '例如：松塔API 中转站' : '例如：Claude Pro / ChatGPT Plus';
    if (isRelay) {
      renderRelayModeOptions();
      const shape = renderRelayShapeOptions(mode);
      updateQuotaBalanceField(shape, mode);
      syncRelayBillingRadios();
    } else {
      renderUsageTypeOptions('subscription');
      if (relayFields) relayFields.hidden = true;
      if (quotaUnitSeg) quotaUnitSeg.hidden = true;
    }
    updateUsageFieldLabels();
    if (isRelay) renderSelectedModels(); else renderOfficialModelsPreview();
    const hidePrice = free || officialBalance;
    priceField.hidden = hidePrice;
    const priceGrid = priceField.parentElement;
    if (priceGrid) priceGrid.classList.toggle('is-free-billing', hidePrice);
    if (nextDateField) nextDateField.hidden = officialBalance;
    if (hidePrice) clearError(priceInput);
    updatePriceHint();
    nextDateLabel.textContent = '下次续费日';
    updateDirtyHint();
  }
  if (modePick) {
    modePick.addEventListener('change', function (event) {
      if (event.target && event.target.name === 'payMode') {
        relayShapeDraft = '';
        updateFormDynamics();
      }
    });
  }
  if (cycleSeg) {
    cycleSeg.addEventListener('change', function (event) {
      if (event.target && event.target.name === 'cycle') updateFormDynamics();
    });
  }
  if (shapePick) {
    shapePick.addEventListener('change', function (event) {
      if (event.target && event.target.name === 'relayShape') {
        relayShapeDraft = event.target.value;
        updateFormDynamics();
      }
    });
  }
  if (quotaUnitSeg) {
    quotaUnitSeg.addEventListener('change', function (event) {
      if (event.target && event.target.name === 'quotaUnit') updateFormDynamics();
    });
  }
  if (freeUnitSeg) {
    freeUnitSeg.addEventListener('change', function (event) {
      if (event.target && event.target.name === 'freeUnit') updateFormDynamics();
    });
  }
  currencySelect.addEventListener('change', function () {
    clearError(priceInput);
    updatePriceHint();
    updateDirtyHint();
  });

  /* 模型选择器 */
  function renderModelOptions(filterText) {
    const tokens = String(filterText || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = MODEL_OPTIONS.filter(function (opt) {
      return tokens.every(function (t) { return opt.hay.indexOf(t) !== -1; });
    });
    if (!list.length) {
      modelOptions.innerHTML = '<p class="model-empty">没有匹配的预设模型，可在下方手动输入</p>';
      return;
    }
    modelOptions.innerHTML = list.map(function (opt) {
      const meta = PROVIDERS[opt.provider];
      const checked = selectedModels.some(function (n) { return n.toLowerCase() === opt.name.toLowerCase(); });
      return '<label class="model-option" title="' + esc(meta.label + ' · ' + opt.name) + '">' +
        '<input type="checkbox" data-model-option="' + esc(opt.name) + '" value="' + esc(opt.name) + '"' + (checked ? ' checked' : '') + '>' +
        '<span class="model-option-body">' + modelIconHtml(opt.name, 16) +
          '<span class="model-option-name">' + esc(opt.name) + '</span>' +
          '<span class="model-option-check">' + icon('check', 10) + '</span>' +
        '</span></label>';
    }).join('');
  }
  function renderSelectedModels() {
    if (!selectedModels.length) {
      modelSelected.innerHTML = '<span class="model-selected-empty">尚未选择模型，可从下方预设中多选，或手动输入</span>';
    } else {
      modelSelected.innerHTML = selectedModels.map(function (name) {
        return '<span class="model-chip">' + modelIconHtml(name, 15) +
          '<span title="' + esc(name) + '">' + esc(name) + '</span>' +
          '<button type="button" class="model-chip-x" data-remove-model="' + esc(name) + '" aria-label="移除模型 ' + esc(name) + '">' + icon('x', 11) + '</button>' +
          '</span>';
      }).join('');
    }
    modelSelectedCount.textContent = String(selectedModels.length);
    const checks = modelOptions.querySelectorAll('input[data-model-option]');
    for (let i = 0; i < checks.length; i++) {
      const cb = checks[i];
      cb.checked = selectedModels.some(function (n) { return n.toLowerCase() === cb.value.toLowerCase(); });
    }
    updateDirtyHint();
  }
  function addSelectedModel(raw) {
    const name = String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!name) return false;
    if (selectedModels.some(function (n) { return n.toLowerCase() === name.toLowerCase(); })) return false;
    if (selectedModels.length >= MAX_MODELS) {
      showToast('最多添加 ' + MAX_MODELS + ' 个模型，请先移除不需要的模型', 'info');
      return false;
    }
    selectedModels.push(name);
    renderSelectedModels();
    return true;
  }
  function removeSelectedModel(name) {
    selectedModels = selectedModels.filter(function (n) { return n !== name; });
    renderSelectedModels();
  }
  function addCustomModelFromInput() {
    const raw = modelCustomInput.value.trim();
    if (!raw) { modelCustomInput.focus(); return; }
    const normalized = raw.replace(/\s+/g, ' ').slice(0, 60);
    const existed = selectedModels.some(function (n) { return n.toLowerCase() === normalized.toLowerCase(); });
    const added = addSelectedModel(raw);
    if (added || existed) modelCustomInput.value = '';
    else modelCustomInput.select();
    if (existed) showToast('「' + normalized + '」已经在已选模型中了', 'info');
    modelCustomInput.focus();
  }
  modelOptions.addEventListener('change', function (event) {
    const cb = event.target.closest('input[data-model-option]');
    if (!cb) return;
    if (cb.checked) {
      const ok = addSelectedModel(cb.dataset.modelOption);
      if (!ok) cb.checked = selectedModels.some(function (n) { return n.toLowerCase() === cb.value.toLowerCase(); });
    } else {
      removeSelectedModel(cb.dataset.modelOption);
    }
  });
  modelSelected.addEventListener('click', function (event) {
    const btn = event.target.closest('[data-remove-model]');
    if (!btn) return;
    removeSelectedModel(btn.dataset.removeModel);
  });
  modelSearchInput.addEventListener('input', function () { renderModelOptions(modelSearchInput.value); });
  modelSearchInput.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') event.preventDefault();
    if (event.key === 'Escape' && modelSearchInput.value) {
      event.preventDefault();
      event.stopPropagation();
      modelSearchInput.value = '';
      renderModelOptions('');
    }
  });
  modelCustomAddBtn.addEventListener('click', addCustomModelFromInput);
  modelCustomInput.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      addCustomModelFromInput();
    }
  });

  /* =======================================================
     标签编辑器（第 4 步；全类型通用，最多 5 个，每个 ≤16 字）
     ======================================================= */
  let formTags = [];
  function showTagError(message) {
    if (!tagError) return;
    tagError.textContent = message || '';
    tagError.hidden = !message;
  }
  function renderFormTags() {
    if (tagList) {
      tagList.innerHTML = formTags.length
        ? formTags.map(function (tag, idx) {
            return '<span class="tag-chip tg-' + (idx % 5) + ' tag-editable">' + esc(tag) +
              '<button type="button" class="tag-remove" data-remove-form-tag="' + esc(tag) + '" aria-label="移除标签 ' + esc(tag) + '" title="移除标签">' + icon('x', 10) + '</button></span>';
          }).join('')
        : '<span class="tag-empty">还没有标签</span>';
    }
    if (tagCountLabel) tagCountLabel.textContent = formTags.length + ' / ' + MAX_TAGS;
    if (tagAddBtn) tagAddBtn.disabled = formTags.length >= MAX_TAGS;
    if (tagInput) tagInput.disabled = formTags.length >= MAX_TAGS;
    updateDirtyHint();
  }
  function addFormTag(raw) {
    const value = String(raw == null ? '' : raw).trim().replace(/\s+/g, ' ').slice(0, MAX_TAG_LEN).trim();
    if (!value) { if (tagInput) tagInput.focus(); return false; }
    if (formTags.length >= MAX_TAGS) {
      showTagError('最多设置 ' + MAX_TAGS + ' 个标签，请先移除一个再添加');
      showToast('最多设置 ' + MAX_TAGS + ' 个标签', 'info');
      return false;
    }
    if (formTags.some(function (t) { return t.toLowerCase() === value.toLowerCase(); })) {
      showTagError('标签「' + value + '」已经存在');
      return false;
    }
    formTags.push(value);
    showTagError('');
    if (tagInput) tagInput.value = '';
    renderFormTags();
    if (tagInput) tagInput.focus();
    return true;
  }
  function removeFormTag(tag) {
    formTags = formTags.filter(function (t) { return t !== tag; });
    showTagError('');
    renderFormTags();
  }
  if (tagAddBtn) tagAddBtn.addEventListener('click', function () { addFormTag(tagInput ? tagInput.value : ''); });
  if (tagInput) {
    tagInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        addFormTag(tagInput.value);
      }
    });
    tagInput.addEventListener('input', function () { showTagError(''); });
  }
  if (tagList) {
    tagList.addEventListener('click', function (event) {
      const btn = event.target.closest('[data-remove-form-tag]');
      if (btn) removeFormTag(btn.getAttribute('data-remove-form-tag'));
    });
  }

  /* =======================================================
     历史充值记录（全类型：官方订阅 / 免费 / 中转站）
     ======================================================= */
  let rechargeSeq = 0;
  function nextRechargeId() {
    rechargeSeq += 1;
    return 'rc' + Date.now().toString(36) + rechargeSeq.toString(36);
  }
  function rechargeEditRowHtml(item) {
    const amountText = item.amount !== null && item.amount !== undefined ? String(item.amount) : '';
    return '<div class="recharge-item" data-recharge-row data-id="' + esc(item.id || '') + '">' +
      '<input class="input recharge-date" type="date" data-rf="date" value="' + esc(item.date || '') + '" aria-label="充值日期">' +
      '<div class="money-field money-relay recharge-amount"><span class="money-prefix" aria-hidden="true">¥</span>' +
        '<input class="input" type="text" inputmode="decimal" maxlength="12" data-rf="amount" value="' + esc(amountText) + '" placeholder="0.00" aria-label="充值金额"></div>' +
      '<input class="input recharge-note" type="text" maxlength="60" data-rf="note" value="' + esc(item.note || '') + '" placeholder="备注（选填，如 首次充值 / 补卡）" aria-label="充值备注">' +
      '<button type="button" class="icon-btn danger recharge-del" data-remove-recharge aria-label="删除这笔充值" title="删除这笔充值">' + icon('trash', 15) + '</button>' +
    '</div>';
  }
  const RECHARGE_EMPTY_HTML = '<p class="recharge-empty">还没有充值记录，点下方「添加一笔充值」开始记</p>';
  function updateRechargeTotal() {
    if (!rechargeTotalLabel) return;
    let total = 0;
    let count = 0;
    if (rechargeList) {
      rechargeList.querySelectorAll('[data-recharge-row]').forEach(function (row) {
        const parsed = parseMoneyInput(row.querySelector('[data-rf="amount"]').value);
        if (parsed.ok && parsed.value !== null) { total += parsed.value; count += 1; }
      });
    }
    rechargeTotalLabel.textContent = '¥' + formatNumber(roundMoney(total), false) + (count ? ' · ' + count + ' 笔' : '');
  }
  function renderRechargeRows(list) {
    if (!rechargeList) return;
    const rows = Array.isArray(list) ? list : [];
    rechargeList.innerHTML = rows.length ? rows.map(rechargeEditRowHtml).join('') : RECHARGE_EMPTY_HTML;
    updateRechargeTotal();
  }
  function appendRechargeRow() {
    if (!rechargeList) return;
    const empty = rechargeList.querySelector('.recharge-empty');
    if (empty) empty.remove();
    const holder = document.createElement('div');
    holder.innerHTML = rechargeEditRowHtml({ id: nextRechargeId(), date: '', amount: '', note: '' });
    const row = holder.firstElementChild;
    if (!row) return;
    rechargeList.appendChild(row);
    updateRechargeTotal();
    updateDirtyHint();
    const input = row.querySelector('[data-rf="amount"]');
    if (input) { try { input.focus(); } catch (e) { /* 忽略 */ } }
  }
  /* 收集（宽松，用于未保存快照） */
  function collectRechargesRaw() {
    if (!rechargeList) return [];
    const out = [];
    rechargeList.querySelectorAll('[data-recharge-row]').forEach(function (row) {
      const id = row.dataset.id || nextRechargeId();
      row.dataset.id = id;
      out.push({
        id: id,
        date: row.querySelector('[data-rf="date"]').value.trim(),
        amount: row.querySelector('[data-rf="amount"]').value.trim(),
        note: row.querySelector('[data-rf="note"]').value.trim()
      });
    });
    return out;
  }
  /* 收集并校验（提交用）；出错返回 null */
  function collectRechargesForSubmit() {
    if (!rechargeList) return [];
    const rows = rechargeList.querySelectorAll('[data-recharge-row]');
    const out = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const date = row.querySelector('[data-rf="date"]').value.trim();
      const amountInput = row.querySelector('[data-rf="amount"]');
      const amountRaw = amountInput.value.trim();
      const note = row.querySelector('[data-rf="note"]').value.trim().slice(0, 60);
      if (!date && !amountRaw && !note) continue; /* 整行空白忽略 */
      row.classList.remove('has-error');
      amountInput.removeAttribute('aria-invalid');
      if (!amountRaw) {
        row.classList.add('has-error');
        amountInput.setAttribute('aria-invalid', 'true');
        showToast('第 ' + (i + 1) + ' 笔充值还没填金额', 'error');
        amountInput.focus();
        return null;
      }
      const parsed = parseMoneyInput(amountRaw);
      if (!parsed.ok || parsed.value === null || parsed.value <= 0) {
        row.classList.add('has-error');
        amountInput.setAttribute('aria-invalid', 'true');
        showToast('第 ' + (i + 1) + ' 笔充值金额格式不正确（需大于 0，最多两位小数）', 'error');
        amountInput.focus();
        amountInput.select();
        return null;
      }
      out.push({ id: row.dataset.id || nextRechargeId(), date: date, amount: parsed.value, note: note });
    }
    return out;
  }
  if (rechargeList) {
    rechargeList.addEventListener('input', function (event) {
      const row = event.target.closest('[data-recharge-row]');
      if (row) {
        row.classList.remove('has-error');
        const amountEl = row.querySelector('[data-rf="amount"]');
        if (amountEl) amountEl.removeAttribute('aria-invalid');
      }
      updateRechargeTotal();
      updateDirtyHint();
    });
    rechargeList.addEventListener('click', function (event) {
      const del = event.target.closest('[data-remove-recharge]');
      if (!del) return;
      const row = del.closest('[data-recharge-row]');
      if (!row) return;
      row.remove();
      if (!rechargeList.querySelector('[data-recharge-row]')) rechargeList.innerHTML = RECHARGE_EMPTY_HTML;
      updateRechargeTotal();
      updateDirtyHint();
    });
  }
  if (rechargeAddBtn) rechargeAddBtn.addEventListener('click', appendRechargeRow);

  /* 未保存修改保护 */
  function serializeFormState() {
    return JSON.stringify({
      category: getRadioValue('category'),
      billing: getRadioValue('billing'),
      payMode: getRadioValue('payMode'),
      cycle: getRadioValue('cycle'),
      relayShape: getRadioValue('relayShape') || relayShapeDraft,
      quotaUnit: getRadioValue('quotaUnit'),
      freeUnit: getRadioValue('freeUnit'),
      quotaBase: quotaBaseInput ? quotaBaseInput.value : '',
      quotaUpdatedAt: quotaUpdatedAtInput ? quotaUpdatedAtInput.value : '',
      status: getRadioValue('status'),
      name: nameInput.value,
      endpoint: endpointInput.value,
      site: siteInput.value,
      apiKey: apiKeyInput.value,
      clearKey: clearKeyOnSave,
      price: priceInput.value,
      currency: currencySelect.value,
      quotaBalance: quotaBalanceInput.value,
      quotaNote: quotaNoteInput.value,
      usageType: usageTypeSelect.value,
      usageParamA: usageParamA.value,
      usageParamB: usageParamB.value,
      sourceGroup: sourceGroupSelect.value,
      recharges: collectRechargesRaw(),
      tags: formTags.slice(),
      faviconUrl: faviconUrlInput.value,
      protocol: protocolInput.value,
      modelsFetchedAt: modelsFetchedAtInput.value,
      nextDate: nextDateInput.value,
      note: noteInput.value,
      models: selectedModels,
      officialService: currentOfficialServiceId || '',
      officialPlan: officialPlanSelect.value
    });
  }
  function isRecordFormDirty() {
    return !!(recordDialog.open && formInitialSnapshot && serializeFormState() !== formInitialSnapshot);
  }
  function updateDirtyHint() {
    if (!recordDialog.open) return;
    const dirty = isRecordFormDirty();
    if (formFootHint.classList.contains('is-dirty') === dirty) return;
    formFootHint.classList.toggle('is-dirty', dirty);
    formFootHint.textContent = dirty ? '有未保存的修改 · 点击空白处不会关闭' : '提示：Ctrl / ⌘ + Enter 可快速保存';
  }
  function notifyDirtyBlocked() {
    const now = Date.now();
    if (now - lastDirtyToastAt < 2200) return;
    lastDirtyToastAt = now;
    showToast('有未保存的修改，点击空白处不会关闭；请先保存，或点击「取消」放弃修改', 'info');
  }

  function resetApiKeyToggle() {
    apiKeyInput.type = 'password';
    formEyeShow.hidden = false;
    formEyeHide.hidden = true;
    toggleApiKeyBtn.setAttribute('aria-label', '显示 API 密钥');
  }
  toggleApiKeyBtn.addEventListener('click', function () {
    const show = apiKeyInput.type === 'password';
    apiKeyInput.type = show ? 'text' : 'password';
    formEyeShow.hidden = show;
    formEyeHide.hidden = !show;
    toggleApiKeyBtn.setAttribute('aria-label', show ? '隐藏 API 密钥' : '显示 API 密钥');
  });

  function openRecordDialog(record) {
    closeOfficialServiceMenu();
    recordForm.reset();
    clearAllErrors();
    resetApiKeyToggle();
    /* 动态日期框可能在上一轮切为 date：先还原为 text 再回填任意文本参数，避免非法日期被浏览器清空 */
    if (usageParamB) {
      usageParamB.type = 'text';
      usageParamB.placeholder = '选择额度形态后可填';
    }
    const isEdit = !!record;
    recordModalEyebrow.textContent = isEdit ? 'EDIT RECORD' : 'NEW RECORD';
    recordModalTitle.textContent = isEdit ? '编辑记录' : '新增记录';
    saveRecordBtn.textContent = isEdit ? '保存修改' : '保存记录';
    recordIdInput.value = isEdit ? record.id : '';
    setRadioValue('category', isEdit ? record.category : (filters.category !== 'all' ? filters.category : 'subscription'));
    nameInput.value = isEdit ? record.name : '';
    endpointInput.value = isEdit ? record.endpoint : '';
    siteInput.value = isEdit ? (record.site || '') : '';
    apiKeyInput.value = '';
    clearKeyOnSave = false;
    setKeyTools(isEdit, isEdit && !!record.hasKey);
    setRadioValue('billing', isEdit ? record.billing : 'monthly');
    const editIsRelay = isEdit && record.category === 'relay';
    if (isEdit) {
      setRadioValue('payMode', editIsRelay ? relayPayModeOf(record) : 'sub');
      setRadioValue('cycle', editIsRelay ? relayCycleKey(record.billing) : 'monthly');
      setRadioValue('quotaUnit', editIsRelay && record.quotaUnit === 'credits' ? 'credits' : 'CNY');
      setRadioValue('freeUnit', editIsRelay ? normalizeQuotaUnitKey(record.quotaUnit) : 'CNY');
    } else {
      setRadioValue('payMode', 'sub');
      setRadioValue('cycle', 'monthly');
      setRadioValue('quotaUnit', 'CNY');
      setRadioValue('freeUnit', 'CNY');
    }
    relayShapeDraft = editIsRelay ? (record.usageType || '') : '';
    quotaBaseInput.value = editIsRelay && record.quotaBase !== null && record.quotaBase !== undefined ? String(record.quotaBase) : '';
    quotaUpdatedAtInput.value = editIsRelay ? (record.quotaUpdatedAt || '') : '';
    currencySelect.value = normalizeCurrency(isEdit ? record.currency : 'CNY');
    priceInput.value = isEdit && record.price !== null && record.price !== undefined ? String(record.price) : '';
    quotaBalanceInput.value = editIsRelay && record.quotaBalance !== null && record.quotaBalance !== undefined ? String(record.quotaBalance) : '';
    quotaNoteInput.value = editIsRelay ? (record.quotaNote || '') : '';
    renderUsageTypeOptions('subscription');
    usageTypeSelect.value = isEdit && record.category === 'subscription' ? (record.usageType || '') : '';
    usageParamA.value = isEdit && editIsRelay ? (record.usageParamA || '') : '';
    usageParamB.value = isEdit && editIsRelay ? (record.usageParamB || '') : '';
    sourceGroupSelect.value = isEdit ? (record.sourceGroup || '') : '';
    renderRechargeRows(isEdit ? (record.recharges || []) : []);
    formTags = isEdit ? normalizeTags(record.tags || []) : [];
    if (tagInput) tagInput.value = '';
    showTagError('');
    renderFormTags();
    faviconUrlInput.value = isEdit ? (record.faviconUrl || '') : '';
    protocolInput.value = isEdit ? (record.protocol || '') : '';
    modelsFetchedAtInput.value = isEdit && record.modelsFetchedAt ? record.modelsFetchedAt : '';
    nextDateInput.value = isEdit ? (record.nextDate || '') : '';
    setRadioValue('status', isEdit ? record.status : 'testing');
    noteInput.value = isEdit ? (record.note || '') : '';
    selectedModels = isEdit && record.category === 'relay' ? (record.models || []).slice(0, MAX_MODELS) : [];
    officialFallbackModels = isEdit && record.category === 'subscription' ? (record.models || []).slice(0, MAX_MODELS) : [];
    modelSearchInput.value = '';
    modelCustomInput.value = '';
    renderModelOptions('');
    renderSelectedModels();
    let serviceId = '';
    let planId = '';
    let serviceRecordEndpoint = '';
    if (isEdit && record.category === 'subscription') {
      serviceId = record.officialService || detectOfficialService(record.name, record.endpoint) || '';
      const svc = getOfficialService(serviceId);
      if (svc) {
        planId = record.officialPlan || detectOfficialPlanId(svc, record.name) || '';
        if (!getOfficialPlan(svc, planId)) planId = '';
      } else {
        serviceId = '';
      }
      serviceRecordEndpoint = isEdit ? record.endpoint : '';
    }
    currentOfficialServiceId = serviceId;
    syncOfficialServiceButton();
    const selectedService = getOfficialService(serviceId);
    fillOfficialPlanSelect(selectedService, planId);
    renderOfficialServiceMeta(selectedService, selectedService ? getOfficialPlan(selectedService, planId) : null);
    lastAutoEndpoint = selectedService && serviceRecordEndpoint && serviceRecordEndpoint.trim() === selectedService.url ? selectedService.url : '';
    updateFormDynamics();
    formInitialSnapshot = serializeFormState();
    if (window.NestLedgerWizard) window.NestLedgerWizard.show(1);
    openDialog(recordDialog);
    updateDirtyHint();
    requestAnimationFrame(function () {
      if (recordDialog.open) nameInput.focus({ preventScroll: true });
    });
  }

  /* =======================================================
     401 表单草稿入口（供 form-draft.js 调用）
     采集 / 回填 / 清理记录弹窗字段；API Key 不进入采集快照，由草稿模块单独保管并在恢复时立即删除
     ======================================================= */
  function captureRecordFormFields() {
    return {
      recordId: recordIdInput.value || '',
      category: getRadioValue('category'),
      billing: getRadioValue('billing'),
      payMode: getRadioValue('payMode'),
      cycle: getRadioValue('cycle'),
      relayShape: getRadioValue('relayShape') || relayShapeDraft,
      quotaUnit: getRadioValue('quotaUnit'),
      freeUnit: getRadioValue('freeUnit'),
      status: getRadioValue('status'),
      name: nameInput.value,
      endpoint: endpointInput.value,
      site: siteInput.value,
      price: priceInput.value,
      currency: currencySelect.value,
      nextDate: nextDateInput.value,
      quotaBalance: quotaBalanceInput.value,
      quotaNote: quotaNoteInput.value,
      quotaBase: quotaBaseInput.value,
      quotaUpdatedAt: quotaUpdatedAtInput.value,
      usageType: usageTypeSelect.value,
      usageParamA: usageParamA.value,
      usageParamB: usageParamB.value,
      sourceGroup: sourceGroupSelect.value,
      faviconUrl: faviconUrlInput.value,
      protocol: protocolInput.value,
      modelsFetchedAt: modelsFetchedAtInput.value,
      note: noteInput.value,
      models: selectedModels.slice(),
      officialService: currentOfficialServiceId || '',
      officialPlan: officialPlanSelect.value,
      officialFallbackModels: officialFallbackModels.slice(),
      tags: formTags.slice(),
      recharges: collectRechargesRaw(),
      clearKey: !!clearKeyOnSave,
      lastAutoEndpoint: lastAutoEndpoint
    };
  }

  function applyRecordFormFields(d) {
    if (!d || typeof d !== 'object') return false;
    /* 动态单选组可能残留旧 checked：先清空再按快照设基础选项，其余由 updateFormDynamics 按快照重建 */
    Array.prototype.slice.call(recordForm.querySelectorAll('input[name="payMode"], input[name="relayShape"]')).forEach(function (el) { el.checked = false; });
    setRadioValue('category', d.category || 'subscription');
    setRadioValue('billing', d.billing || 'monthly');
    setRadioValue('cycle', d.cycle || 'monthly');
    setRadioValue('quotaUnit', d.quotaUnit || 'CNY');
    setRadioValue('freeUnit', d.freeUnit || 'CNY');
    setRadioValue('status', d.status || 'testing');
    relayShapeDraft = d.relayShape || '';
    clearKeyOnSave = !!d.clearKey;
    lastAutoEndpoint = d.lastAutoEndpoint || '';
    currentOfficialServiceId = d.officialService || '';
    officialFallbackModels = Array.isArray(d.officialFallbackModels) ? d.officialFallbackModels.slice(0, MAX_MODELS) : [];
    selectedModels = Array.isArray(d.models) ? d.models.slice(0, MAX_MODELS) : [];
    nameInput.value = d.name || '';
    endpointInput.value = d.endpoint || '';
    siteInput.value = d.site || '';
    priceInput.value = d.price || '';
    if (d.currency) currencySelect.value = normalizeCurrency(d.currency);
    nextDateInput.value = d.nextDate || '';
    quotaBalanceInput.value = d.quotaBalance || '';
    quotaNoteInput.value = d.quotaNote || '';
    quotaBaseInput.value = d.quotaBase || '';
    quotaUpdatedAtInput.value = d.quotaUpdatedAt || '';
    sourceGroupSelect.value = d.sourceGroup || '';
    usageTypeSelect.value = d.usageType || '';
    usageParamA.value = d.usageParamA || '';
    if (usageParamB) {
      usageParamB.type = 'text';
      usageParamB.value = d.usageParamB || '';
    }
    faviconUrlInput.value = d.faviconUrl || '';
    protocolInput.value = d.protocol || '';
    modelsFetchedAtInput.value = d.modelsFetchedAt || '';
    noteInput.value = d.note || '';
    if (tagInput) tagInput.value = '';
    formTags = normalizeTags(Array.isArray(d.tags) ? d.tags : []);
    const service = getOfficialService(currentOfficialServiceId);
    const planId = d.officialPlan || '';
    syncOfficialServiceButton();
    fillOfficialPlanSelect(service, planId);
    renderOfficialServiceMeta(service, service && getOfficialPlan(service, planId) ? getOfficialPlan(service, planId) : null);
    renderModelOptions('');
    updateFormDynamics();
    if (isRelayCategory()) {
      renderModelOptions('');
      renderSelectedModels();
    }
    renderRechargeRows(Array.isArray(d.recharges) ? d.recharges : []);
    renderFormTags();
    showTagError('');
    if (sourceGroupSelect) sourceGroupSelect.value = d.sourceGroup || '';
    const rec = d.recordId ? state.records.find(function (r) { return r.id === d.recordId; }) : null;
    setKeyTools(!!d.recordId, !!(rec && rec.hasKey));
    return true;
  }

  function clearRecordFormFields() {
    recordForm.reset();
    clearAllErrors();
    resetApiKeyToggle();
    clearKeyOnSave = false;
    relayShapeDraft = '';
    lastAutoEndpoint = '';
    currentOfficialServiceId = '';
    officialFallbackModels = [];
    selectedModels = [];
    formTags = [];
    recordIdInput.value = '';
    if (apiKeyInput) apiKeyInput.value = '';
    if (modelSearchInput) modelSearchInput.value = '';
    if (modelCustomInput) modelCustomInput.value = '';
    if (tagInput) tagInput.value = '';
    if (tagList) tagList.innerHTML = '';
    if (modelSelected) modelSelected.innerHTML = '';
    if (rechargeList) rechargeList.innerHTML = '';
    if (officialModelsPreview) officialModelsPreview.innerHTML = '';
    if (quotaBaseInput) quotaBaseInput.value = '';
    if (quotaUpdatedAtInput) quotaUpdatedAtInput.value = '';
    if (rechargeTotalLabel) rechargeTotalLabel.textContent = '¥0';
    if (modelSelectedCount) modelSelectedCount.textContent = '0';
    if (tagCountLabel) tagCountLabel.textContent = '0 / ' + MAX_TAGS;
    formInitialSnapshot = '';
    if (formFootHint) {
      formFootHint.classList.remove('is-dirty');
      formFootHint.textContent = '提示：Ctrl / ⌘ + Enter 可快速保存';
    }
    showTagError('');
  }

  function syncRecordFormDraftBaseline() {
    formInitialSnapshot = serializeFormState();
    updateDirtyHint();
  }

  window.NestLedgerRecordDraftBridge = {
    capture: captureRecordFormFields,
    apply: applyRecordFormFields,
    clear: clearRecordFormFields,
    syncBaseline: syncRecordFormDraftBaseline
  };

  [nameInput, endpointInput, siteInput, priceInput, quotaBalanceInput].forEach(function (input) {
    input.addEventListener('input', function () { clearError(input); });
  });
  priceInput.addEventListener('input', function () {
    const detected = detectCurrencyInText(priceInput.value);
    if (detected && detected !== currencySelect.value) currencySelect.value = detected;
    updatePriceHint();
  });
  [nameInput, endpointInput].forEach(function (input) {
    input.addEventListener('input', function () {
      if (!isRelayCategory() && !currentOfficialServiceId) renderOfficialModelsPreview();
    });
  });
  recordForm.addEventListener('input', updateDirtyHint);
  recordForm.addEventListener('change', updateDirtyHint);
  recordForm.querySelectorAll('input[name="category"]').forEach(function (radio) {
    radio.addEventListener('change', function () {
      clearError(quotaBalanceInput);
      clearError(priceInput);
      updateFormDynamics();
    });
  });
  recordForm.querySelectorAll('input[name="billing"]').forEach(function (radio) {
    radio.addEventListener('change', updateFormDynamics);
  });
  recordForm.addEventListener('keydown', function (event) {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      recordForm.requestSubmit();
    }
  });

  recordForm.addEventListener('submit', function (event) {
    event.preventDefault();
    clearAllErrors();
    const category = getRadioValue('category') === 'relay' ? 'relay' : 'subscription';
    const isRelay = category === 'relay';
    let billing;
    if (isRelay) {
      billing = relayPayloadBilling();
    } else {
      billing = normalizeBilling(getRadioValue('billing'));
      if (RELAY_ONLY_BILLINGS.indexOf(billing) !== -1) billing = 'monthly';
    }
    const isFree = billing === 'free';
    const relayMode = isRelay ? getRelayModeFromForm() : '';
    const name = nameInput.value.trim().replace(/\s+/g, ' ');

    if (!name) {
      failField(nameInput, '请填写名称，例如「Claude Pro」或「松塔API 中转站」');
      return;
    }

    let endpoint = '';
    const endpointRaw = endpointInput.value.trim();
    if (endpointRaw) {
      const normalized = normalizeEndpoint(endpointRaw);
      if (normalized === null) {
        failField(endpointInput, '请输入有效的 http(s) 地址，例如 https://api.example.com/v1');
        return;
      }
      endpoint = normalized;
    }

    let site = '';
    if (isRelay) {
      const siteRaw = siteInput.value.trim();
      if (siteRaw) {
        const normalizedSite = normalizeEndpoint(siteRaw);
        if (normalizedSite === null) {
          failField(siteInput, '请输入有效的 http(s) 官网地址，例如 https://example.com');
          return;
        }
        site = normalizedSite;
      }
    }

    let priceValue = null;
    let currencyValue = normalizeCurrency(currencySelect.value);
    if (!isFree) {
      const priceParsed = parsePriceInput(priceInput.value);
      if (!priceParsed.ok) {
        failField(priceInput, '请输入不小于 0 的金额，最多两位小数');
        priceInput.select();
        return;
      }
      priceValue = priceParsed.value;
      if (priceParsed.currency) currencyValue = priceParsed.currency;
    }

    let quotaParsed = { ok: true, value: null };
    if (isRelay) {
      quotaParsed = parseQuotaInput(quotaBalanceInput.value);
      if (!quotaParsed.ok) {
        failField(quotaBalanceInput, '请输入有效的额度（≥ 0 的数字，Token 可写 1.3亿）');
        quotaBalanceInput.select();
        return;
      }
    }

    let rechargesValue = [];
    const collectedRecharges = collectRechargesForSubmit();
    if (collectedRecharges === null) return;
    rechargesValue = collectedRecharges;

    const existingIndex = recordIdInput.value
      ? state.records.findIndex(function (r) { return r.id === recordIdInput.value; })
      : -1;
    const existing = existingIndex >= 0 ? state.records[existingIndex] : null;
    const selectedOfficial = category === 'subscription' ? getOfficialService(currentOfficialServiceId) : null;
    let officialServiceValue = selectedOfficial ? selectedOfficial.id : '';
    let officialPlanValue = selectedOfficial && getOfficialPlan(selectedOfficial, officialPlanSelect.value) ? officialPlanSelect.value : '';
    if (category === 'subscription' && !officialServiceValue) {
      const detected = detectOfficialService(name, endpoint);
      const detectedService = getOfficialService(detected);
      if (detectedService) {
        officialServiceValue = detectedService.id;
        const detectedPlan = detectOfficialPlanId(detectedService, name);
        if (detectedPlan) officialPlanValue = detectedPlan;
      }
    }
    let modelsValue;
    if (category === 'subscription') {
      const svcForModels = getOfficialService(officialServiceValue);
      if (svcForModels && svcForModels.models && svcForModels.models.length) modelsValue = svcForModels.models.slice();
      else if (existing) modelsValue = existing.models.slice();
      else modelsValue = [];
    } else {
      modelsValue = selectedModels.slice();
    }
    const now = new Date().toISOString();
    /* 额度形态 / 单位 / 基准与更新时间（基准首次保存自动取当前额度；之后日常刷新走「更新额度」弹窗） */
    let usageTypeValue = '';
    let quotaUnitValue = 'CNY';
    if (isRelay) {
      if (isFree) {
        usageTypeValue = '';
        quotaUnitValue = normalizeQuotaUnitKey(getRadioValue('freeUnit'));
      } else {
        const allowedShapes = RELAY_MODE_SHAPES[relayMode] || [];
        const chosenShape = getRadioValue('relayShape') || relayShapeDraft;
        usageTypeValue = allowedShapes.indexOf(chosenShape) !== -1 ? chosenShape : (allowedShapes[0] || '');
        quotaUnitValue = usageTypeValue === 'balance' && getRadioValue('quotaUnit') === 'credits' ? 'credits' : 'CNY';
      }
    } else {
      usageTypeValue = usageTypeSelect.value || '';
      if (usageTypeValue === 'balance') {
        billing = 'prepaid';
        priceValue = null;
      }
    }
    let quotaBaseValue = null;
    let quotaUpdatedAtValue = null;
    if (isRelay && quotaParsed.value !== null) {
      const prevBase = normalizeQuotaNumber(quotaBaseInput.value);
      const prevBal = existing && existing.quotaBalance !== null && existing.quotaBalance !== undefined ? Number(existing.quotaBalance) : null;
      const balanceChanged = !existing || prevBal === null || Math.abs(prevBal - quotaParsed.value) > 0.0001;
      if (prevBase === null) {
        /* Token 额度型：参数「总额度」可解析时优先作为基准（总额度），否则取本次剩余；免费试用基准取本次剩余 */
        if (!isFree && usageTypeValue === 'token') {
          const parsedTotal = normalizeQuotaNumber(usageParamA.value);
          quotaBaseValue = parsedTotal !== null ? parsedTotal : quotaParsed.value;
        } else {
          quotaBaseValue = quotaParsed.value;
        }
        quotaUpdatedAtValue = now;
      } else {
        quotaBaseValue = prevBase;
        quotaUpdatedAtValue = balanceChanged ? now : (existing && existing.quotaUpdatedAt ? existing.quotaUpdatedAt : (quotaUpdatedAtInput.value || now));
      }
    }
    let usageFields = {
      usageUpdatedAt: null, usageWin5Pct: null, usageWeekPct: null,
      usageUnit: '', usageUnitLabel: '', usageTotal: null, usageUsed: null,
      usageResetCycle: '', addonBalance: null, usageBalance: null
    };
    if (!isRelay && existing && existing.category === 'subscription' && existing.usageType === usageTypeValue) {
      usageFields = {
        usageUpdatedAt: existing.usageUpdatedAt || null,
        usageWin5Pct: existing.usageWin5Pct === undefined ? null : existing.usageWin5Pct,
        usageWeekPct: existing.usageWeekPct === undefined ? null : existing.usageWeekPct,
        usageUnit: existing.usageType === 'quota' ? (existing.usageUnit || '') : '',
        usageUnitLabel: existing.usageType === 'quota' ? (existing.usageUnitLabel || '') : '',
        usageTotal: existing.usageType === 'quota' && existing.usageTotal !== undefined ? existing.usageTotal : null,
        usageUsed: existing.usageType === 'quota' && existing.usageUsed !== undefined ? existing.usageUsed : null,
        usageResetCycle: existing.usageType === 'quota' ? (existing.usageResetCycle || '') : '',
        addonBalance: existing.usageType === 'quota' && existing.addonBalance !== undefined ? existing.addonBalance : null,
        usageBalance: existing.usageType === 'balance' && existing.usageBalance !== undefined ? existing.usageBalance : null
      };
    }
    const record = {
      id: existing ? existing.id : makeId(),
      category: category,
      name: name.slice(0, 50),
      models: modelsValue,
      endpoint: endpoint.slice(0, 400),
      site: isRelay ? site.slice(0, 400) : '',
      apiKey: apiKeyInput.value.trim().slice(0, 500),
      billing: billing,
      price: isFree ? null : priceValue,
      currency: currencyValue,
      pinned: existing ? !!existing.pinned : false,
      quotaBalance: isRelay ? quotaParsed.value : null,
      quotaNote: isRelay ? quotaNoteInput.value.trim().slice(0, 80) : '',
      quotaUnit: isRelay ? quotaUnitValue : '',
      quotaBase: isRelay ? quotaBaseValue : null,
      quotaUpdatedAt: isRelay ? quotaUpdatedAtValue : null,
      usageType: usageTypeValue,
      usageParamA: isRelay ? usageParamA.value.trim().slice(0, 80) : '',
      usageParamB: isRelay ? usageParamB.value.trim().slice(0, 80) : '',
      usageUpdatedAt: isRelay ? null : usageFields.usageUpdatedAt,
      usageWin5Pct: isRelay ? null : usageFields.usageWin5Pct,
      usageWeekPct: isRelay ? null : usageFields.usageWeekPct,
      usageUnit: isRelay ? '' : usageFields.usageUnit,
      usageUnitLabel: isRelay ? '' : usageFields.usageUnitLabel,
      usageTotal: isRelay ? null : usageFields.usageTotal,
      usageUsed: isRelay ? null : usageFields.usageUsed,
      usageResetCycle: isRelay ? '' : usageFields.usageResetCycle,
      addonBalance: isRelay ? null : usageFields.addonBalance,
      usageBalance: isRelay ? null : usageFields.usageBalance,
      sourceGroup: isRelay ? sourceGroupSelect.value : '',
      recharges: rechargesValue,
      tags: normalizeTags(formTags),
      faviconUrl: isRelay ? faviconUrlInput.value : '',
      protocol: isRelay ? protocolInput.value : '',
      modelsFetchedAt: isRelay ? (modelsFetchedAtInput.value || null) : null,
      officialService: officialServiceValue,
      officialPlan: officialPlanValue,
      nextDate: normalizeDateValue(nextDateInput.value),
      status: normalizeStatus(getRadioValue('status')),
      note: noteInput.value.trim().slice(0, 200),
      sample: false,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now
    };

    const isNew = !existing;
    const payloadRecord = Object.assign({}, record);
    const typedKey = apiKeyInput.value.trim().slice(0, 500);
    let clearKey = false;
    if (isNew) {
      payloadRecord.apiKey = typedKey;
    } else if (clearKeyOnSave) {
      delete payloadRecord.apiKey;
      clearKey = true;
    } else if (typedKey !== '') {
      payloadRecord.apiKey = typedKey;
    } else {
      delete payloadRecord.apiKey; /* 留空 = 保持服务器上已保存的密钥 */
    }

    saveRecordBtn.disabled = true;
    setSyncState('busy');
    apiRequest('records.php', { body: { action: isNew ? 'create' : 'update', record: payloadRecord, clearKey: clearKey } })
      .then(function (res) {
        const saved = Object.assign({}, res.record, { apiKey: '' });
        if (isNew) state.records.unshift(saved);
        else state.records[existingIndex] = saved;
        revealedKeys.delete(saved.id);
        revealedPlain.delete(saved.id);

        closeDialog(recordDialog);
        ensureRecordVisible(saved);
        renderAll();
        setSyncState('ok');
        if (isNew) {
          requestAnimationFrame(function () {
            const el = document.querySelector('#ledger [data-record-id="' + saved.id + '"]');
            if (!el) return;
            el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
            if (!prefersReducedMotion() && typeof el.animate === 'function') {
              el.animate([
                { boxShadow: '0 0 0 0 rgba(28, 107, 80, .42), 0 8px 20px -18px rgba(23, 35, 28, .38)' },
                { boxShadow: '0 0 0 4px rgba(28, 107, 80, .34), 0 16px 30px -20px rgba(28, 107, 80, .45)', offset: .3 },
                { boxShadow: '0 0 0 0 rgba(28, 107, 80, 0), 0 8px 20px -18px rgba(23, 35, 28, .38)' }
              ], { duration: 1400, easing: 'ease-out' });
            }
          });
        }
        showToast(isNew ? '已新增「' + saved.name + '」' : '已保存「' + saved.name + '」的修改', 'success');
      })
      .catch(function (err) {
        setSyncState('error');
        showToast('保存失败：' + err.message, 'error');
      })
      .finally(function () { saveRecordBtn.disabled = false; });
  });
