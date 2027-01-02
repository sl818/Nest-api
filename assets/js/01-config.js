/* =========================================================
   Nest台账 · 01-config.js
   （由 index.html 拆分；常量、图标集、官方服务目录、模型目录）
   ========================================================= */
'use strict';

  /* =======================================================
     Constants & helpers
     ======================================================= */
  const STORAGE_KEY = 'model-ledger:v1';
  /* 展示版本号（V主.次）：显示在「设置」页，用于确认更新包是否已正确部署（防漏传）。
  // 当前 V0.52（登录后更新弹窗「稍后再说」不再记死关闭：每次刷新/重新登录仍弹，升完新版或公告过期才不弹；V0.51 audit_logs 90 天概率清理与异常事件告警经现有通知渠道推送；V0.50 备份解密 decrypt 失败计入登录双维度限流并可锁定；V0.49 起登录后更新弹窗、jsDelivr 双源更新与多源包下载回退；V0.47 起提供热更新与公告、Ed25519 验签）。
     资源缓存刷新仍使用 index.html 中的 ?v=YYYYMMDDx 版本串，两者独立维护。 */
  const APP_VERSION = 'V0.52';
  /* 统一为 7 种状态：待测、待使用、使用中、已用完、已放弃、已过期、待充值；后三种终态置灰 */
  const STATUS = {
    testing:   { label: '待测' },
    ready:     { label: '待使用' },
    active:    { label: '使用中' },
    used:      { label: '已用完' },
    abandoned: { label: '已放弃' },
    expired:   { label: '已过期' },
    low:       { label: '待充值' }
  };
  const FILTER_STATUSES = ['all', 'testing', 'ready', 'active', 'used', 'abandoned', 'expired', 'low'];
  const TERMINAL_STATUSES = { used: true, abandoned: true, expired: true };
  function isTerminalStatus(status) { return TERMINAL_STATUSES[status] === true; }
  const BILLING = {
    monthly: { label: '月付', per: '月' },
    yearly:  { label: '年付', per: '年' },
    weekly:  { label: '周付', per: '周' },
    payg:    { label: '按量', per: '' },
    free:    { label: '免费', per: '' },
    prepaid: { label: '余额制', per: '' }
  };
  /* 周付 / 按量仅适用于中转站 */
  const RELAY_ONLY_BILLINGS = ['weekly', 'payg'];
  /* =======================================================
     中转站计费体系（2026-12-21 重构）
     两层结构：
       1) 付费方式（由 billing 推导）：payg 按量充值 | sub 周期订阅（周卡/月卡/年卡）| free 免费试用
       2) 额度形态（usageType）：balance 余额型 | token Token 额度型 | percall 按次型 | quota 周期额度型
     官方订阅仍沿用两档口径：window 窗口型 / quota 订阅额度型（各自独立标签）
     ======================================================= */
  const RELAY_PAY_MODES = {
    payg: { key: 'payg', label: '按量充值', tone: 'teal', icon: 'bolt', desc: '先充后用，不按月收费' },
    sub:  { key: 'sub',  label: '周期订阅', tone: 'blue', icon: 'calendar', desc: '周 / 月 / 年固定付费' },
    free: { key: 'free', label: '免费试用', tone: 'amber', icon: 'gift', desc: '免费额度 / 体验金 / 兑换码' }
  };
  const RELAY_CYCLES = {
    weekly:  { key: 'weekly',  label: '周卡', per: '周', factor: 52 / 12 },
    monthly: { key: 'monthly', label: '月卡', per: '月', factor: 1 },
    yearly:  { key: 'yearly',  label: '年卡', per: '年', factor: 1 / 12 }
  };
  const RELAY_USAGE_TYPES = {
    balance: {
      label: '余额型', tone: 'teal', icon: 'wallet',
      hint: '预存余额 / 积分，按用量扣费、余额不过期；卡片右格显示「账户余额」或「积分余额」，单位可切 ¥ 或积分。',
      a: { label: '倍率', ph: '例如 1.2x' }, b: { label: '充值比例', ph: '例如 ¥1=$1' }
    },
    token: {
      label: 'Token 额度型', tone: 'cyan', icon: 'token',
      hint: '按 Token 数量计（赠送额度 / Token 包）：右格显示剩余 Token 与已用进度条；参数为总额度与到期日。',
      a: { label: '总额度', ph: '例如 2 亿' }, b: { label: '到期日', ph: '例如 2027-01-20' }
    },
    percall: {
      label: '按次型', tone: 'violet', icon: 'clock',
      hint: '按请求次数扣费，单次有隐含上下文上限；卡片右格显示「剩余次数」。',
      a: { label: '单价 / 次', ph: '例如 ¥0.10' }, b: { label: '单次上限（选填）', ph: '例如 200K 上下文' }
    },
    quota: {
      label: '周期额度型', tone: 'blue', icon: 'layers',
      hint: '周卡 / 月卡 / 年卡给周期额度上限，用完不结转；「重置节奏」可填随卡周期、5 小时窗或每周窗。',
      a: { label: '周期额度', ph: '例如 每周 $30' }, b: { label: '重置节奏', ph: '例如 每周窗' }
    }
  };
  /* 记录标签（2026-12-21）：短期高亮备注，最多 5 个、每个最多 16 字 */
  const MAX_TAGS = 5;
  const MAX_TAG_LEN = 16;
  const RELAY_USAGE_ORDER = ['balance', 'token', 'percall', 'quota'];
  /* 付费方式 → 可选额度形态（表单联动与校验共用） */
  const RELAY_MODE_SHAPES = {
    payg: ['balance', 'token', 'percall'],
    sub: ['quota', 'token'],
    free: []
  };
  /* 官方订阅的用量类型 / 计费形态（2026-12-23 V2）：窗口型 / 订阅额度型 / 余额制 */
  const SUBSCRIPTION_USAGE_TYPES = {
    window: {
      label: '窗口型', tone: 'tb-cyan', icon: 'clock',
      note: '5 小时窗 + 每周窗',
      hint: '按 5 小时窗 + 每周窗限速；官方页面只显示已用百分比，没有绝对总量。'
    },
    quota: {
      label: '订阅额度型', tone: 'tb-blue', icon: 'layers',
      note: '周期额度 · 随订阅周期重置',
      hint: '按周期发放额度（每月、每周或每日），用完不结转；记录单位、已用、总量与重置周期。'
    },
    balance: {
      label: '余额制', tone: 'tb-teal', icon: 'wallet',
      note: '预充余额 · 按量扣费 · 不过期',
      hint: '预充余额、按量扣费；没有窗口也没有周期额度，只记当前余额，已用比例按累计入账推导。'
    }
  };
  const SUBSCRIPTION_USAGE_ORDER = ['window', 'quota', 'balance'];
  /* 订阅额度型的计量单位与重置周期 */
  const SUB_USAGE_UNITS = {
    requests: { key: 'requests', label: '按次（次数）', chip: '次数', suffix: '次' },
    points:   { key: 'points', label: '积分', chip: '积分', suffix: '积分' },
    credits:  { key: 'credits', label: 'Credits', chip: 'Credits', suffix: 'Credits' },
    tokens:   { key: 'tokens', label: 'Token', chip: 'Token', suffix: 'Token' },
    money:    { key: 'money', label: '金额（¥）', chip: '金额 ¥', suffix: '元' },
    custom:   { key: 'custom', label: '自定义单位', chip: '自定义', suffix: '' }
  };
  const SUB_USAGE_UNIT_ORDER = ['requests', 'points', 'credits', 'tokens', 'money', 'custom'];
  const SUB_USAGE_RESET_CYCLES = {
    daily: { key: 'daily', label: '每日重置' },
    weekly: { key: 'weekly', label: '每周重置' },
    monthly: { key: 'monthly', label: '每月重置' },
    billing_cycle: { key: 'billing_cycle', label: '随订阅周期重置' }
  };
  const SUB_USAGE_RESET_ORDER = ['daily', 'weekly', 'monthly', 'billing_cycle'];
  /* 选择官方服务时默认带出的用量类型：对话订阅多为窗口型，余额制仅 DeepSeek，其余默认订阅额度型（可手动修改） */
  const OFFICIAL_WINDOW_SERVICES = ['claude', 'chatgpt', 'codex'];
  const OFFICIAL_BALANCE_SERVICES = ['deepseek'];
  function defaultOfficialUsageType(serviceId) {
    const id = String(serviceId == null ? '' : serviceId).trim().toLowerCase();
    if (OFFICIAL_BALANCE_SERVICES.indexOf(id) !== -1) return 'balance';
    if (OFFICIAL_WINDOW_SERVICES.indexOf(id) !== -1) return 'window';
    return 'quota';
  }
  const QUOTA_UNITS = {
    CNY: { key: 'CNY', label: '¥', name: '人民币' },
    credits: { key: 'credits', label: '积分', name: '积分' }
  };
  /* 免费试用额度计量方式（2026-12-21）：按 Token / 站内积分 / 站内余额 计；存 quotaUnit（token|credits|CNY） */
  const FREE_QUOTA_UNITS = {
    token: {
      key: 'token', label: 'Token', modeLabel: '按 Token', short: 'Token',
      tone: 'cyan', icon: 'token',
      hint: '按 Token 数量计（每日赠送 Token）：右格显示「剩余 Token」与已用进度条；参数为每日免费 Token 与有效期至。',
      paramLabel: '每日免费 Token', cardLabel: '每日免费 Token', panelLabel: '每日免费 Token',
      trackLabel: '剩余 Token', trackPrefix: '', trackSuffix: 'Token',
      ph: '例如 100万 Token / 天'
    },
    credits: {
      key: 'credits', label: '站内积分', modeLabel: '按站内积分', short: '积分',
      tone: 'violet', icon: 'credit',
      hint: '按站内积分计数（每日赠送积分）：右格显示「积分余额」与已用进度条；参数为每日免费积分与有效期至。',
      paramLabel: '每日免费积分', cardLabel: '每日免费积分', panelLabel: '每日免费积分',
      trackLabel: '积分余额', trackPrefix: '', trackSuffix: '积分',
      ph: '例如 1000 积分 / 天'
    },
    CNY: {
      key: 'CNY', label: '站内余额', modeLabel: '按站内余额', short: '余额',
      tone: 'teal', icon: 'wallet',
      hint: '按站内余额计（每日赠送额度，¥）：右格显示「站内余额」与已用进度条；参数为每日免费额度与有效期至。',
      paramLabel: '每日免费额度', cardLabel: '每日免费额度', panelLabel: '每日免费额度',
      trackLabel: '站内余额', trackPrefix: '¥', trackSuffix: '',
      ph: '例如 $2 / 天'
    }
  };
  const FREE_QUOTA_UNIT_ORDER = ['token', 'credits', 'CNY'];
  function freeUnitKey(value) {
    const raw = String(value == null ? '' : value).trim();
    const low = raw.toLowerCase();
    if (low === 'token') return 'token';
    if (low === 'credits' || raw === '积分') return 'credits';
    return 'CNY';
  }
  function freeUnitMetaOf(record) {
    return FREE_QUOTA_UNITS[freeUnitKey(record && record.quotaUnit)] || FREE_QUOTA_UNITS.CNY;
  }
  const QUOTA_LOW_THRESHOLD = 80; /* 已用 ≥ 80% 标「快用完」 */
  function usageTypeMeta(category, key) {
    const dict = category === 'relay' ? RELAY_USAGE_TYPES : SUBSCRIPTION_USAGE_TYPES;
    return dict[key] || null;
  }
  function relayPayModeOf(record) {
    if (!record) return '';
    if (record.billing === 'free') return 'free';
    if (record.billing === 'payg') return 'payg';
    return 'sub';
  }
  function relayCycleKey(billing) {
    if (billing === 'weekly') return 'weekly';
    if (billing === 'yearly') return 'yearly';
    return 'monthly';
  }
  /* 中转站货源分组 */
  const SOURCE_GROUPS = {
    official: { label: '官转直连', hint: '官方 API 转发，倍率约 1.1–1.5x，最稳' },
    pool:     { label: '号池', hint: 'Max / Pro / Plus 订阅切片，约 0.3–0.7x' },
    cloud:    { label: '云渠道', hint: 'Vertex / Bedrock' },
    ide:      { label: 'IDE 额度', hint: 'Kiro、反重力（Antigravity）等提取' },
    reverse:  { label: '逆向', hint: '网页版逆向，最便宜最不稳' },
    client:   { label: '客户端专属', hint: '仅 Claude Code / Codex 客户端可用' },
    agg:      { label: '聚合', hint: 'OpenRouter、AIHubMix 等明示路由' },
    custom:   { label: '自定义', hint: '其他货源' }
  };
  const SOURCE_GROUP_ORDER = ['official', 'pool', 'cloud', 'ide', 'reverse', 'client', 'agg', 'custom'];
  function normalizeEnumKey(value, dict) {
    const raw = String(value == null ? '' : value).trim();
    if (!raw) return '';
    const lower = raw.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(dict, lower)) return lower;
    for (const key in dict) {
      if (dict[key].label === raw) return key;
    }
    return '';
  }
  function cleanText(value, max) {
    return String(value == null ? '' : value).trim().slice(0, max);
  }
  /* 付款币种与内置参考汇率（rate = 1 单位外币折合人民币，仅用于统计折算） */
  const CURRENCIES = {
    CNY: { code: 'CNY', symbol: '¥',   label: '人民币',   rate: 1 },
    USD: { code: 'USD', symbol: '$',   label: '美元',     rate: 7.10 },
    EUR: { code: 'EUR', symbol: '€',   label: '欧元',     rate: 7.70 },
    GBP: { code: 'GBP', symbol: '£',   label: '英镑',     rate: 9.00 },
    JPY: { code: 'JPY', symbol: 'JP¥', label: '日元',     rate: 0.046 },
    HKD: { code: 'HKD', symbol: 'HK$', label: '港币',     rate: 0.91 },
    SGD: { code: 'SGD', symbol: 'S$',  label: '新加坡元', rate: 5.25 },
    CAD: { code: 'CAD', symbol: 'C$',  label: '加拿大元', rate: 5.10 },
    AUD: { code: 'AUD', symbol: 'A$',  label: '澳大利亚元', rate: 4.65 },
    KRW: { code: 'KRW', symbol: '₩',   label: '韩元',     rate: 0.0051 }
  };
  const CURRENCY_ORDER = ['CNY', 'USD', 'EUR', 'GBP', 'JPY', 'HKD', 'SGD', 'CAD', 'AUD', 'KRW'];
  const CATEGORY = {
    subscription: { label: '官方订阅', cardLabel: '官方订阅' },
    relay:        { label: '中转站', cardLabel: 'API 中转站' }
  };
  const TILE_COLORS = ['#1E5B47', '#2A4D8F', '#A54B2B', '#7C5B22', '#57407A', '#2D5C68'];

  /* 模型图标：内联自 @lobehub/icons-static-svg（LobeHub Icons，MIT） */
  const PROVIDERS = {
    openai:     { label: 'OpenAI',     icon: 'openai',        color: '#1E2B24' },
    anthropic:  { label: 'Anthropic',  icon: 'claude',        color: '#C15F3C' },
    google:     { label: 'Google',     icon: 'gemini',        color: '#3B78E7' },
    xai:        { label: 'xAI',        icon: 'grok',          color: '#1E2B24' },
    deepseek:   { label: 'DeepSeek',   icon: 'deepseek',      color: '#4D6BFE' },
    moonshot:   { label: '月之暗面',   icon: 'kimi',          color: '#1E2B24' },
    zhipu:      { label: '智谱',       icon: 'zhipu',         color: '#2C5BE0' },
    alibaba:    { label: '阿里云',     icon: 'qwen',          color: '#5B4BD6' },
    minimax:    { label: 'MiniMax',    icon: 'minimax',       color: '#D6408E' },
    bytedance:  { label: '字节跳动',   icon: 'doubao',        color: '#2B6FF2' },
    tencent:    { label: '腾讯',       icon: 'hunyuan',       color: '#1D6FE0' },
    baidu:      { label: '百度',       icon: 'wenxin',        color: '#2B4FE0' },
    stepfun:    { label: '阶跃星辰',   icon: 'stepfun',       color: '#2D6CDF' },
    '01ai':     { label: '零一万物',   icon: 'yi',            color: '#2D6CDF' },
    mistral:    { label: 'Mistral',    icon: 'mistral',       color: '#E0622B' },
    perplexity: { label: 'Perplexity', icon: 'perplexity',    color: '#1F8A8A' },
    cursor:     { label: 'Cursor',     icon: 'cursor',        color: '#1E2B24' },
    copilot:    { label: 'GitHub Copilot', icon: 'githubcopilot', color: '#1E2B24' },
    meta:       { label: 'Meta',       icon: 'meta',          color: '#0866FF' },
    xiaomi:     { label: '小米',       icon: 'xiaomimimo',    color: '#FF6900' },
    amazon:     { label: 'Amazon',     icon: 'aws',           color: '#232F3E' },
    nvidia:     { label: 'NVIDIA',     icon: 'nvidia',        color: '#76B900' },
    longcat:    { label: '美团 LongCat', icon: 'longcat',     color: '#D8920E' },
    antling:    { label: '蚂蚁 Ling',  icon: 'ling',          color: '#1677FF' },
    iflytek:    { label: '科大讯飞',    icon: 'spark',         color: '#2A80E2' }
  };
  /* 预设模型：按 ModelDial 编程能力榜（2026-12-14 数据快照）整理，仅收录可明确归属厂商的当前在测模型 */
  const MODEL_CATALOG = [
    { provider: 'openai',    names: ['GPT-6.3 Astra', 'GPT-6.2 Astra', 'GPT-6.2 Sol', 'GPT-6.1 Sol', 'GPT-6.1 Terra', 'GPT-6 Astra', 'GPT-6 Sol', 'GPT-6 Luna', 'GPT-5.6 Sol', 'GPT-5.6 Terra', 'GPT-5.6 Luna'] },
    { provider: 'anthropic', names: ['Claude Fable 5.2', 'Claude Fable 5.1', 'Claude Opus 5.5', 'Claude Opus 5', 'Claude Opus 4.8', 'Claude Sonnet 5.5', 'Claude Haiku 5.5'] },
    { provider: 'google',    names: ['Gemini 4 Neon', 'Gemini 4 Carbon', 'Gemini 4 Hydrogen', 'Gemini 4 Argon', 'Gemini 3.8 Flash', 'Gemini 3.7 Flash'] },
    { provider: 'xai',       names: ['Grok 4.7', 'Grok 4.6'] },
    { provider: 'deepseek',  names: ['DeepSeek V4.1 Flash (1214)', 'DeepSeek V4.1 Flash (1017)', 'DeepSeek V4 Pro', 'DeepSeek V4 Flash'] },
    { provider: 'moonshot',  names: ['Kimi K3.1 Pro', 'Kimi K3', 'Kimi K2.8 (Coding)'] },
    { provider: 'zhipu',     names: ['GLM-5.4', 'GLM-5.3', 'GLM-5.3-Flash'] },
    { provider: 'alibaba',   names: ['Qwen-4-Max', 'Qwen3.8-Max', 'Qwen3.8-Flash', 'Qwen4-35B-A3B'] },
    { provider: 'minimax',   names: ['MiniMax M4', 'MiniMax M3.1 Flash', 'MiniMax M3'] },
    { provider: 'bytedance', names: ['Doubao Seed 2.1 Pro', 'Doubao Seed 2.1 Pro (260915)'] },
    { provider: 'tencent',   names: ['HY4', 'HY4-flash'] },
    { provider: 'baidu',     names: ['ERNIE 5.5 Flash Preview'] },
    { provider: 'stepfun',   names: ['Step-5', 'Step-5 Preview'] },
    { provider: 'meta',      names: ['Muse Ember 1.1', 'Muse Wonder', 'Muse Spark 1.3'] },
    { provider: 'xiaomi',    names: ['MiMo-V2.6-Pro', 'MiMo-V2.6-Flash'] },
    { provider: 'amazon',    names: ['Amazon Ergo'] },
    { provider: 'nvidia',    names: ['NVIDIA Nemotron 3 Ultra (550B-A55B)'] },
    { provider: 'longcat',   names: ['LongCat-2.5'] },
    { provider: 'antling',   names: ['Ling-3.2-Flash'] }
  ];
  const MODEL_OPTIONS = [];
  MODEL_CATALOG.forEach(function (group) {
    group.names.forEach(function (name) {
      MODEL_OPTIONS.push({
        name: name,
        provider: group.provider,
        hay: (name + ' ' + PROVIDERS[group.provider].label + ' ' + group.provider).toLowerCase()
      });
    });
  });
  const MAX_MODELS = 24;

  /* =======================================================
     官方直营订阅服务目录（截至 2026-12-15 官网口径）
     仅收录模型/产品厂商官方直营订阅；价格随地区、税费与促销变化，以官网结算页为准。
     ======================================================= */
  const REGION_META = {
    overseas: { label: '海外', badge: 'is-overseas' },
    domestic: { label: '国内', badge: 'is-domestic' }
  };
  const OFFICIAL_SERVICES = [
    /* ---------------- 海外官方服务 ---------------- */
    {
      id: 'claude', name: 'Claude', vendor: 'Anthropic', region: 'overseas',
      symbol: 'claude', color: '#C15F3C', soft: '#F8E9E1', url: 'https://claude.ai', defaultPlan: 'pro',
      aliases: ['anthropic', 'claude code'],
      models: ['Claude Fable 5.2', 'Claude Opus 5.5', 'Claude Sonnet 5.5'],
      note: 'Pro 起含 Claude Code；Max 与 Ultra 含更高用量及 API 额度。价格随地区与税费变化，以官网结算页为准。',
      plans: [
        { id: 'pro', name: 'Pro', price: 'US$20/月（年付折合 US$17/月）', aliases: ['pro'] },
        { id: 'max', name: 'Max', price: 'US$100/月起（5× Pro，含每月 US$100 API 额度）', aliases: ['max', 'max 5x', '5x'] },
        { id: 'ultra', name: 'Ultra', price: 'US$200/月（原 Max 20x；10× Pro，含每月 US$200 API 额度）', aliases: ['ultra', 'max 20x', '20x'] }
      ]
    },
    {
      id: 'chatgpt', name: 'ChatGPT', vendor: 'OpenAI', region: 'overseas',
      symbol: 'openai', color: '#0F8F72', soft: '#E2F2EC', url: 'https://chatgpt.com/pricing', defaultPlan: 'plus',
      aliases: ['openai', 'chat gpt'],
      models: ['GPT-6.3 Astra', 'GPT-6.2 Sol', 'GPT-6.2 Astra'],
      note: 'Free 档可用 GPT 文本对话；Codex 已并入 ChatGPT 付费档位，Plus 起额度更充足。美元价未含税。',
      plans: [
        { id: 'go', name: 'Go', price: 'US$8/月（额度更高，可能含广告）', aliases: ['go'] },
        { id: 'plus', name: 'Plus', price: 'US$20/月', aliases: ['plus'] },
        { id: 'pro-100', name: 'Pro 100', price: 'US$100/月', aliases: ['pro 100', 'pro'] },
        { id: 'pro-200', name: 'Pro 200', price: 'US$200/月', aliases: ['pro 200'] },
        { id: 'pro-500', name: 'Pro 500', price: 'US$500/月', aliases: ['pro 500'] },
        { id: 'business', name: 'Business', price: 'US$25/席/月（年付 US$20/席/月，2 席起）', aliases: ['business', 'team', 'teams'] }
      ]
    },
    {
      id: 'codex', name: 'Codex', vendor: 'OpenAI', region: 'overseas',
      symbol: 'codex', color: '#1E2B24', soft: '#E9EEEA', url: 'https://openai.com/codex/', defaultPlan: 'plus',
      aliases: ['openai codex', 'codex cli'],
      models: ['GPT-6.3 Astra', 'GPT-6.2 Astra', 'GPT-6 Sol'],
      note: 'Codex 随 ChatGPT 付费套餐提供，没有单独订阅；Plus 起可用，Pro 按用量分三档，Business 按席位计费。',
      plans: [
        { id: 'plus', name: 'Plus', price: '随 ChatGPT Plus：US$20/月', aliases: ['plus'] },
        { id: 'pro-100', name: 'Pro 100', price: '随 ChatGPT Pro 100：US$100/月', aliases: ['pro 100', 'pro'] },
        { id: 'pro-200', name: 'Pro 200', price: '随 ChatGPT Pro 200：US$200/月', aliases: ['pro 200'] },
        { id: 'pro-500', name: 'Pro 500', price: '随 ChatGPT Pro 500：US$500/月', aliases: ['pro 500'] },
        { id: 'business', name: 'Business', price: '随 ChatGPT Business：US$25/席/月（年付 US$20）', aliases: ['business', 'team', 'teams'] }
      ]
    },
    {
      id: 'gemini', name: 'Gemini', vendor: 'Google', region: 'overseas',
      symbol: 'gemini', color: '#3B78E7', soft: '#E7EEFC', url: 'https://gemini.google/subscriptions/', defaultPlan: 'pro',
      aliases: ['google ai', 'google one ai', 'gemini advanced'],
      models: ['Gemini 4 Neon', 'Gemini 4 Carbon', 'Gemini 4 Hydrogen'],
      note: '原 Gemini Advanced 已升级为 Google AI 计划；Plus / Pro / Ultra 5x / Ultra 20x 四档，Pro 起含 Gemini 高阶模型与更大存储。',
      plans: [
        { id: 'plus', name: 'Plus', price: 'US$4.99/月（2× 免费用量、400 GB 存储）', aliases: ['plus'] },
        { id: 'pro', name: 'Pro', price: 'US$19.99/月（4× 免费用量、5 TB 存储）', aliases: ['pro', 'advanced'] },
        { id: 'ultra-5x', name: 'Ultra 5x', price: 'US$99.99/月（5× Pro 用量、20 TB）', aliases: ['ultra 5x', 'ultra', '5x'] },
        { id: 'ultra-20x', name: 'Ultra 20x', price: 'US$199.99/月（20× Pro 用量、30 TB）', aliases: ['ultra 20x', '20x'] }
      ]
    },
    {
      id: 'grok', name: 'Grok', vendor: 'xAI', region: 'overseas',
      symbol: 'grok', color: '#1E2B24', soft: '#ECEAE4', url: 'https://grok.com/pricing', defaultPlan: 'premium',
      aliases: ['xai', 'x premium', 'supergrok', 'the x subscription', 'x subscription'],
      models: ['Grok 4.7', 'Grok 4.6'],
      note: '2026-10 起新自助订阅统一为 The X Subscription（含 Grok Chat / Grok Build / Cursor 等权益）；原 SuperGrok 订阅可继续续费。',
      plans: [
        { id: 'plus', name: 'Plus', price: 'US$8/月（年付 US$80）', aliases: ['plus'] },
        { id: 'premium', name: 'Premium', price: 'US$30/月（年付 US$300，4× Plus 用量）', aliases: ['premium', 'supergrok'] },
        { id: 'super', name: 'Super', price: 'US$100/月（年付 US$1,000，15× Plus 用量）', aliases: ['super'] },
        { id: 'ultra', name: 'Ultra', price: 'US$200/月（年付 US$2,000，50× Plus 用量）', aliases: ['ultra'] }
      ]
    },
    {
      id: 'github-copilot', name: 'GitHub Copilot', vendor: 'GitHub', region: 'overseas',
      symbol: 'githubcopilot', color: '#1E2B24', soft: '#E8EDF3', url: 'https://github.com/features/copilot/plans', defaultPlan: 'pro',
      aliases: ['copilot', 'github', 'copilot pro'],
      models: ['GPT-6.2 Astra', 'Claude Sonnet 5.5', 'Gemini 4 Carbon'],
      note: 'Free 档每月 2,000 次补全；Pro 起含云端 Agent、代码审查与第三方 Agent（Claude Code、Codex），按月度 AI Credits 计量。',
      plans: [
        { id: 'pro', name: 'Pro', price: 'US$10/月（含 US$15 月度 Credits）', aliases: ['pro'] },
        { id: 'pro-plus', name: 'Pro+', price: 'US$39/月（含 US$70 月度 Credits、Opus 等高级模型）', aliases: ['pro+', 'pro plus', 'proplus'] },
        { id: 'max', name: 'Max', price: 'US$100/月（含 US$200 月度 Credits）', aliases: ['max'] },
        { id: 'business', name: 'Business', price: 'US$19/席/月（1,900 Credits/人/月）', aliases: ['business'] },
        { id: 'enterprise', name: 'Enterprise', price: 'US$39/席/月（3,900 Credits/人/月）', aliases: ['enterprise'] }
      ]
    },
    {
      id: 'cursor', name: 'Cursor', vendor: 'Anysphere', region: 'overseas',
      symbol: 'cursor', color: '#1E2B24', soft: '#ECEAE4', url: 'https://cursor.com/pricing', defaultPlan: 'pro',
      aliases: ['cursor pro', 'cursor ai'],
      models: ['Composer 2', 'Claude Opus 5.5', 'GPT-6.2 Sol'],
      note: '2026-10 起新用户可选购 The X Subscription 合并档（Plus US$8 / Premium US$30 / Super US$100 / Ultra US$200）；原 Cursor 独立套餐对存续订阅继续有效。',
      plans: [
        { id: 'pro', name: 'Pro', price: 'US$20/月（原独立套餐，存续可续）', aliases: ['pro'] },
        { id: 'pro-plus', name: 'Pro+', price: 'US$60/月', aliases: ['pro+', 'pro plus', 'proplus'] },
        { id: 'ultra', name: 'Ultra', price: 'US$200/月', aliases: ['ultra'] },
        { id: 'teams', name: 'Teams', price: 'US$40/席/月', aliases: ['teams', 'team'] }
      ]
    },
    {
      id: 'perplexity', name: 'Perplexity', vendor: 'Perplexity', region: 'overseas',
      symbol: 'perplexity', color: '#1F8A8A', soft: '#E3F2F1', url: 'https://www.perplexity.ai/pro', defaultPlan: 'pro',
      aliases: ['perplexity pro', 'perplexity max'],
      models: ['Sonar', 'Claude Sonnet 5.5'],
      note: 'Pro 起可用 GPT、Gemini、Claude 等前沿模型并无限使用 Quick 搜索；Max 提高周限额并开放更高阶模型。',
      plans: [
        { id: 'pro', name: 'Pro', price: 'US$20/月（年付折合 US$17/月）', aliases: ['pro'] },
        { id: 'max', name: 'Max', price: 'US$200/月（年付折合 US$167/月）', aliases: ['max'] },
        { id: 'education-pro', name: 'Education Pro', price: 'US$10/月（需教育认证）', aliases: ['education pro', 'education', 'edu'] }
      ]
    },
    {
      id: 'microsoft-copilot', name: 'Microsoft Copilot', vendor: 'Microsoft', region: 'overseas',
      symbol: 'copilot', color: '#2B7BF3', soft: '#E6F0FE', url: 'https://www.microsoft.com/microsoft-copilot', defaultPlan: 'premium',
      aliases: ['microsoft 365 copilot', 'm365 copilot', '微软 copilot'],
      models: ['GPT-6.3 Astra', 'Claude Sonnet 5.5', 'Gemini 4 Carbon'],
      note: 'Copilot 权益随 Microsoft 365 个人 / 家庭 / 企业订阅或独立 Copilot 订阅提供；Business / M365 Copilot 价格与可用功能以微软官网为准。',
      plans: [
        { id: 'personal', name: 'Personal', price: 'US$9.99/月（Microsoft 365 Personal）', aliases: ['personal', '个人版'] },
        { id: 'family', name: 'Family', price: 'US$12.99/月（Microsoft 365 Family，最多 6 人）', aliases: ['family', '家庭版'] },
        { id: 'premium', name: 'Premium', price: 'US$19.99/月（Microsoft 365 Premium）', aliases: ['premium', 'pro', '专业版'] },
        { id: 'business', name: 'Business', price: '约 US$18–21/席/月（需搭配 Microsoft 365）', aliases: ['business'] },
        { id: 'm365-copilot', name: 'M365 Copilot', price: 'US$30/席/月（需 Microsoft 365 基础订阅）', aliases: ['m365 copilot', 'microsoft 365 copilot', 'enterprise'] }
      ]
    },
    {
      id: 'devin', name: 'Devin', vendor: 'Cognition', region: 'overseas',
      symbol: 'devin', color: '#3F5BC9', soft: '#E9EDFA', url: 'https://devin.ai/', defaultPlan: 'pro',
      aliases: ['cognition', 'devin ai'],
      models: ['Claude Sonnet 5.5', 'GPT-6.2 Sol'],
      note: 'Cognition 官方 AI 软件工程师订阅；Free 档可用但额度有限，Pro / Max 提供更高并发与用量。价格以官网为准。',
      plans: [
        { id: 'pro', name: 'Pro', price: 'US$20/月', aliases: ['pro'] },
        { id: 'max', name: 'Max', price: 'US$200/月', aliases: ['max'] }
      ]
    },
    {
      id: 'replit', name: 'Replit', vendor: 'Replit', region: 'overseas',
      symbol: 'replit', color: '#E05A00', soft: '#FCEBDF', url: 'https://replit.com/pricing', defaultPlan: 'core',
      aliases: ['replit agent', 'replit core'],
      models: ['Claude Sonnet 5.5', 'GPT-6.2 Sol'],
      note: 'Replit 官方 AI 开发与 Agent 订阅；Core 为个人主力档，Teams / Enterprise 按席位计费，价格以官网为准。',
      plans: [
        { id: 'core', name: 'Core', price: 'US$20/月', aliases: ['core'] },
        { id: 'teams', name: 'Teams', price: '按席位计费，官网询价', aliases: ['teams', 'team'] }
      ]
    },
    {
      id: 'lovable', name: 'Lovable', vendor: 'Lovable', region: 'overseas',
      symbol: 'lovable', color: '#E5487A', soft: '#FBE7EE', url: 'https://lovable.dev/pricing', defaultPlan: 'pro',
      aliases: ['lovable ai', 'lovable dev'],
      models: ['Claude Sonnet 5.5', 'GPT-6.2 Sol'],
      note: 'Lovable 官方 AI 应用构建订阅；Free 档提供有限额度，Pro 提升月度额度，企业方案以官网为准。',
      plans: [
        { id: 'pro', name: 'Pro', price: 'US$25/月', aliases: ['pro'] }
      ]
    },
    /* ---------------- 国内官方服务 ---------------- */
    {
      id: 'kimi', name: 'Kimi', vendor: '月之暗面', region: 'domestic',
      symbol: 'kimi', color: '#1E2B24', soft: '#ECEFF2', url: 'https://www.kimi.com/membership/pricing', defaultPlan: 'pro',
      aliases: ['moonshot', '月之暗面', 'kimi code', 'kimi pro'],
      models: ['Kimi K3.1 Pro', 'Kimi K3', 'Kimi K2.8 (Coding)'],
      note: '2026-10 起新会员五档：Plus 起含 Kimi Code，Pro 起含目标模式与专属 Kimi Claw，Ultra 为 28× Agent 额度。旧档 Andante 等仍可续费。',
      plans: [
        { id: 'go', name: 'Go', price: '¥49/月（连续包年折合 ¥39/月）', aliases: ['go'] },
        { id: 'plus', name: 'Plus', price: '¥99/月（连续包年折合 ¥79/月）', aliases: ['plus'] },
        { id: 'pro', name: 'Pro', price: '¥199/月（连续包年折合 ¥159/月）', aliases: ['pro'] },
        { id: 'max', name: 'Max', price: '¥699/月（连续包年折合 ¥559/月）', aliases: ['max'] },
        { id: 'ultra', name: 'Ultra', price: '¥1,399/月（连续包年折合 ¥1,119/月）', aliases: ['ultra'] }
      ]
    },
    {
      id: 'minimax', name: 'MiniMax', vendor: 'MiniMax', region: 'domestic',
      symbol: 'minimax', color: '#D63384', soft: '#FBE7F1', url: 'https://platform.minimaxi.com', defaultPlan: 'explore',
      aliases: ['minimax m plan', '海螺', 'minimaxi'],
      models: ['MiniMax M4', 'MiniMax M3.1 Flash', 'MiniMax M3'],
      note: 'M Plan 将 MiniMax M4、M3.1 Flash、H3 图片/视频与音频纳入同一订阅；按月支付，年付更优惠，Scale 为 33× 用量。',
      plans: [
        { id: 'go', name: 'Go', price: '¥49/月（年付折合 ¥40.83/月，1× 用量）', aliases: ['go'] },
        { id: 'explore', name: 'Explore', price: '¥119/月（年付折合 ¥99.17/月，3× 用量）', aliases: ['explore'] },
        { id: 'build', name: 'Build', price: '¥469/月（年付折合 ¥390.83/月，12× 用量）', aliases: ['build'] },
        { id: 'scale', name: 'Scale', price: '¥1,299/月（年付折合 ¥1,082.5/月，33× 用量）', aliases: ['scale'] }
      ]
    },
    {
      id: 'zhipu', name: 'GLM Coding Plan', vendor: '智谱 AI', region: 'domestic',
      symbol: 'zhipu', color: '#2F54EB', soft: '#E8ECFD', url: 'https://bigmodel.cn/glm-coding', defaultPlan: 'pro',
      aliases: ['zhipu', '智谱', 'glm', 'z.ai', 'glm coding'],
      models: ['GLM-5.4', 'GLM-5.3', 'GLM-5.3-Flash'],
      note: '2026-07 起改为积分制：Lite 每周 10,000 积分，Pro 6×、Max 14×；2026-07 前老套餐可继续续费，海外站 Z.ai 为 US$18 / US$80 / US$168。',
      plans: [
        { id: 'lite', name: 'Lite', price: '¥118/月（连续包季/包年更低）', aliases: ['lite'] },
        { id: 'pro', name: 'Pro', price: '¥538/月（6× Lite 额度）', aliases: ['pro'] },
        { id: 'max', name: 'Max', price: '¥1,078/月（14× Lite 额度）', aliases: ['max'] }
      ]
    },
    {
      id: 'qwen', name: '千问', vendor: '阿里云', region: 'domestic',
      symbol: 'qwen', color: '#615CED', soft: '#ECEAFE', url: 'https://www.qianwenai.com', defaultPlan: 'assistant-elite',
      aliases: ['qwen', '通义', '通义千问', '千问办公', 'qwenwork'],
      models: ['Qwen-4-Max', 'Qwen3.8-Max', 'Qwen3.8-Flash'],
      note: '含千问 App 办公助理专业会员（3 档）与千问办公个人版（3 档）；海外 Token Plan（US$6–43/月）及企业版以官网为准。',
      plans: [
        { id: 'assistant-senior', name: '办公助理·高级会员', price: '¥19/月（连续包年 ¥200）', aliases: ['办公助理·高级', '助理高级', '高级会员'] },
        { id: 'assistant-elite', name: '办公助理·精英会员', price: '¥49/月（连续包年 ¥568）', aliases: ['办公助理·精英', '助理精英', '精英会员'] },
        { id: 'assistant-flagship', name: '办公助理·旗舰会员', price: '¥128/月（连续包年 ¥1,499）', aliases: ['办公助理·旗舰', '助理旗舰', '旗舰会员'] },
        { id: 'work-basic', name: '千问办公·个人基础版', price: '¥28/月（连续包月 ¥22/月）', aliases: ['个人基础版', '办公基础版', '基础版'] },
        { id: 'work-standard', name: '千问办公·个人标准版', price: '¥78/月', aliases: ['个人标准版', '办公标准版', '标准版'] },
        { id: 'work-premium', name: '千问办公·个人高级版', price: '¥158/月', aliases: ['个人高级版', '办公高级版', '高级版'] }
      ]
    },
    {
      id: 'doubao', name: '豆包专业版', vendor: '字节跳动', region: 'domestic',
      symbol: 'doubao', color: '#2B6FF2', soft: '#E6EFFE', url: 'https://www.doubao.com', defaultPlan: 'standard',
      aliases: ['doubao', '豆包', '豆包 pro'],
      models: ['Doubao Seed 2.1 Pro'],
      note: '连续包年分别为 ¥688 / ¥2,048 / ¥5,088；单月价 ¥80 / ¥240 / ¥599；在校大学生认证后标准套餐 ¥38/月，免费版继续保留。',
      plans: [
        { id: 'standard', name: '标准套餐', price: '¥68/月（连续包月；单月 ¥80）', aliases: ['标准套餐', '标准'] },
        { id: 'plus', name: '加强套餐', price: '¥200/月（连续包月；单月 ¥240，4× 标准额度）', aliases: ['加强套餐', '加强'] },
        { id: 'premium', name: '高级套餐', price: '¥500/月（连续包月；单月 ¥599，10× 标准额度）', aliases: ['高级套餐', '高级'] }
      ]
    },
    {
      id: 'hunyuan', name: '腾讯混元 Token Plan', vendor: '腾讯云', region: 'domestic',
      symbol: 'hunyuan', color: '#1D6FE0', soft: '#E6F0FD', url: 'https://cloud.tencent.com/product/hunyuan', defaultPlan: 'standard',
      aliases: ['hunyuan', '混元', 'tencent hunyuan', '腾讯混元'],
      models: ['HY4', 'HY4-flash'],
      note: '开发者 API 订阅（Lite / Standard / Pro / Max 按月度积分计）；腾讯元宝个人版目前免费、无付费会员档。',
      plans: [
        { id: 'lite', name: 'Lite', price: '¥28/月 · 560 月度积分', aliases: ['lite'] },
        { id: 'standard', name: 'Standard', price: '¥78/月 · 1,560 月度积分', aliases: ['standard'] },
        { id: 'pro', name: 'Pro', price: '¥238/月 · 4,760 月度积分', aliases: ['pro'] },
        { id: 'max', name: 'Max', price: '¥468/月 · 9,360 月度积分', aliases: ['max'] }
      ]
    },
    {
      id: 'wenxin-comate', name: '文心快码 Comate', vendor: '百度', region: 'domestic',
      symbol: 'wenxin', color: '#2B4FE0', soft: '#E8ECFD', url: 'https://comate.baidu.com', defaultPlan: 'personal-pro',
      aliases: ['comate', '文心快码', '文心', 'baidu comate', 'baidu'],
      models: ['ERNIE 5.5 Flash Preview'],
      note: '百度官方编程订阅（个人专业版 / 个人旗舰版）；文心助手与文心 App 目前免费、无个人会员订阅。',
      plans: [
        { id: 'personal-pro', name: '个人专业版', price: '¥199/月（季付 ¥589 / 年付 ¥2,199）', aliases: ['个人专业版', '专业版', 'pro'] },
        { id: 'personal-flagship', name: '个人旗舰版', price: '¥219/月（季付 ¥649 / 年付 ¥2,199）', aliases: ['个人旗舰版', '旗舰版', 'flagship'] }
      ]
    },
    {
      id: 'spark', name: '讯飞星火', vendor: '科大讯飞', region: 'domestic',
      symbol: 'spark', color: '#2A80E2', soft: '#E7F1FC', url: 'https://xinghuo.xfyun.cn', defaultPlan: 'app-monthly',
      aliases: ['iflytek', '星火', '讯飞', 'spark'],
      models: ['Spark 4.0 Ultra'],
      note: 'App 会员连续包月 ¥15（一次性包月 ¥19，连续包季 ¥36/季）；另有 Token Plan 标准 ¥200 / 高级 ¥600 / 尊享 ¥2,000 每月。',
      plans: [
        { id: 'app-monthly', name: 'App 会员·连续包月', price: '¥15/月（一次性包月 ¥19）', aliases: ['app 会员', '连续包月', '会员'] },
        { id: 'coding-efficient', name: 'Coding Plan·高效版', price: '¥199/月（连续包季折合 ¥179.33/月）', aliases: ['高效版', 'coding 高效'] },
        { id: 'coding-fast', name: 'Coding Plan·速通版', price: '¥999/月', aliases: ['速通版', 'coding 速通'] }
      ]
    },
    {
      id: 'stepfun', name: '阶跃星辰 Step Plan', vendor: '阶跃星辰', region: 'domestic',
      symbol: 'stepfun', color: '#2D6CDF', soft: '#E8F0FD', url: 'https://platform.stepfun.com/step-plan', defaultPlan: 'plus',
      aliases: ['stepfun', 'step plan', '阶跃', '跃问'],
      models: ['Step-5', 'Step-5 Preview'],
      note: '2026-11-20 起在售 Plus / Pro / Max；Mini 已停新购但老订阅可续。C 端“阶跃 AI / 跃问”会员以 App 内购买页为准。',
      plans: [
        { id: 'mini', name: 'Mini', price: '¥49/月（已停新购，老订阅可续）', aliases: ['mini'] },
        { id: 'plus', name: 'Plus', price: '¥99/月（季付 ¥269 / 年付 ¥936）', aliases: ['plus'] },
        { id: 'pro', name: 'Pro', price: '¥199/月（季付 ¥539 / 年付 ¥1,860）', aliases: ['pro'] },
        { id: 'max', name: 'Max', price: '¥399/月（季付 ¥1,129 / 年付 ¥4,266）', aliases: ['max'] }
      ]
    },
    {
      id: 'deepseek', name: 'DeepSeek', vendor: 'DeepSeek', region: 'domestic',
      symbol: 'deepseek', color: '#4D6BFE', soft: '#E7ECFF', url: 'https://platform.deepseek.com', defaultPlan: 'balance',
      aliases: ['深度求索', 'deepseek 开放平台', 'deepseek api'],
      models: ['DeepSeek V4.1 Flash (1214)', 'DeepSeek V4.1 Flash (1017)', 'DeepSeek V4 Pro', 'DeepSeek V4 Flash'],
      note: '官方 API 预充余额制：按实际用量扣费，没有月付 / 年付订阅档位，余额不过期。',
      plans: [
        { id: 'balance', name: '余额制', price: '预充余额，按实际用量扣费', aliases: ['balance', '余额制', '余额', '按量', 'payg'] }
      ]
    }
  ];
  const OFFICIAL_SERVICE_BY_ID = {};
  OFFICIAL_SERVICES.forEach(function (svc) { OFFICIAL_SERVICE_BY_ID[svc.id] = svc; });
  function getOfficialService(id) {
    return OFFICIAL_SERVICE_BY_ID[String(id == null ? '' : id).trim().toLowerCase()] || null;
  }
  function getOfficialPlan(service, planId) {
    if (!service) return null;
    const key = String(planId == null ? '' : planId).trim().toLowerCase();
    if (!key) return null;
    for (let i = 0; i < service.plans.length; i++) {
      if (service.plans[i].id.toLowerCase() === key) return service.plans[i];
    }
    return null;
  }
  function officialAutoName(service, plan) {
    if (!service) return '';
    if (service.id === 'deepseek') return service.name.slice(0, 50);
    return (service.name + (plan ? ' ' + plan.name : '')).trim().slice(0, 50);
  }
  function normalizeOfficialServiceId(value) {
    const s = String(value == null ? '' : value).trim().toLowerCase();
    if (!s) return '';
    if (OFFICIAL_SERVICE_BY_ID[s]) return s;
    for (let i = 0; i < OFFICIAL_SERVICES.length; i++) {
      const svc = OFFICIAL_SERVICES[i];
      if (svc.name.toLowerCase() === s || (svc.aliases || []).indexOf(s) !== -1) return svc.id;
    }
    return '';
  }
  function normalizeOfficialPlanId(service, value) {
    if (!service) return '';
    const s = String(value == null ? '' : value).trim().toLowerCase();
    if (!s) return '';
    const direct = getOfficialPlan(service, s);
    if (direct) return direct.id;
    for (let i = 0; i < service.plans.length; i++) {
      const plan = service.plans[i];
      if (plan.name.toLowerCase() === s || (plan.aliases || []).indexOf(s) !== -1) return plan.id;
    }
    return '';
  }
  function detectOfficialService(name, endpoint) {
    const text = String(name == null ? '' : name).toLowerCase();
    if (text) {
      const rules = [
        ['codex', /(^|[^a-z])codex([^a-z]|$)/],
        ['chatgpt', /chatgpt|openai|(^|[^a-z])gpt([^a-z]|$)/],
        ['claude', /claude|anthropic/],
        ['gemini', /gemini|google\s*ai|google\s*one|gemma/],
        ['grok', /grok|xai|(^|[^a-z])x\s*subscription/],
        ['microsoft-copilot', /microsoft\s*(365\s*)?copilot|m365\s*copilot|微软\s*copilot/],
        ['github-copilot', /github\s*copilot|(^|[^a-z])copilot([^a-z]|$)/],
        ['cursor', /cursor/],
        ['perplexity', /perplexity/],
        ['devin', /devin/],
        ['replit', /replit/],
        ['lovable', /lovable/],
        ['kimi', /kimi|moonshot|月之暗面/],
        ['deepseek', /deepseek|深度求索/],
        ['minimax', /minimax|minimaxi|海螺/],
        ['zhipu', /glm|zhipu|智谱|(^|[^a-z])z\.ai([^a-z]|$)/],
        ['qwen', /qwen|通义|千问/],
        ['doubao', /doubao|豆包/],
        ['hunyuan', /hunyuan|混元/],
        ['wenxin-comate', /comate|文心|wenxin/],
        ['spark', /iflytek|星火|讯飞|(^|[^a-z])spark([^a-z]|$)/],
        ['stepfun', /stepfun|step\s*plan|阶跃/]
      ];
      for (let i = 0; i < rules.length; i++) {
        if (rules[i][1].test(text)) return rules[i][0];
      }
    }
    const ep = String(endpoint == null ? '' : endpoint).toLowerCase();
    if (ep) {
      const erules = [
        ['codex', /openai\.com\/codex|chatgpt\.com\/codex/],
        ['chatgpt', /chatgpt\.com|openai\.com/],
        ['claude', /claude\.ai|anthropic\.com/],
        ['gemini', /gemini\.google|one\.google\.com|google\.com\/ai/],
        ['grok', /grok\.com|x\.ai/],
        ['github-copilot', /github\.com\/features\/copilot/],
        ['microsoft-copilot', /microsoft\.com\/.*copilot/],
        ['cursor', /cursor\.com/],
        ['perplexity', /perplexity\.ai/],
        ['devin', /devin\.ai/],
        ['replit', /replit\.com/],
        ['lovable', /lovable\.dev/],
        ['kimi', /kimi\.com|moonshot\.cn/],
        ['deepseek', /deepseek\.com/],
        ['minimax', /minimax|minimaxi/],
        ['zhipu', /bigmodel\.cn|z\.ai/],
        ['qwen', /qianwenai\.com|tongyi\.aliyun\.com|qwen\.ai/],
        ['doubao', /doubao\.com/],
        ['hunyuan', /cloud\.tencent\.com|hunyuan\.tencent/],
        ['wenxin-comate', /comate\.baidu\.com|wenxin\.baidu\.com|yiyan\.baidu\.com/],
        ['spark', /xfyun\.cn|xinghuo/],
        ['stepfun', /stepfun\.com/]
      ];
      for (let i = 0; i < erules.length; i++) {
        if (erules[i][1].test(ep)) return erules[i][0];
      }
    }
    return '';
  }
  function detectOfficialPlanId(service, text) {
    if (!service) return '';
    const raw = String(text == null ? '' : text).toLowerCase();
    if (!raw) return '';
    const candidates = [];
    service.plans.forEach(function (plan) {
      [plan.id, plan.name].concat(plan.aliases || []).forEach(function (alias) {
        const a = String(alias == null ? '' : alias).trim().toLowerCase();
        if (a) candidates.push({ id: plan.id, alias: a });
      });
    });
    candidates.sort(function (a, b) { return b.alias.length - a.alias.length; });
    const padded = ' ' + raw + ' ';
    for (let i = 0; i < candidates.length; i++) {
      const a = candidates[i].alias;
      if (/^[\x20-\x7e]+$/.test(a)) {
        const escaped = a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp('(^|[^a-z0-9])' + escaped + '([^a-z0-9]|$)', 'i');
        if (re.test(padded)) return candidates[i].id;
      } else if (raw.indexOf(a) !== -1) {
        return candidates[i].id;
      }
    }
    return '';
  }
  function officialIconHtml(service, size) {
    const px = size || 24;
    if (!service) return icon('verified', Math.max(12, Math.round(px * 0.7)));
    return '<svg class="official-glyph" width="' + px + '" height="' + px + '" viewBox="0 0 24 24" aria-hidden="true"><use href="#li-' + service.symbol + '"></use></svg>';
  }
  function officialLogoTileHtml(record, sizeClass) {
    const service = getOfficialService(record.officialService);
    const cls = 'official-logo' + (sizeClass ? ' ' + sizeClass : '');
    if (!service) {
      return '<span class="' + cls + ' is-fallback" aria-hidden="true">' + icon('verified', sizeClass === 'sm' ? 18 : 22) + '</span>';
    }
    const px = sizeClass === 'sm' ? 20 : 26;
    return '<span class="' + cls + '" style="--brand:' + service.color + ';--brand-soft:' + service.soft + '" aria-hidden="true">' + officialIconHtml(service, px) + '</span>';
  }

  const ICONS = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    check: '<path d="m5 12.5 4.2 4.2L19 7"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M4 4l16 16"/><path d="M10.6 6.1c.5-.1.9-.1 1.4-.1 6 0 9.5 6 9.5 6a16 16 0 0 1-2.4 3.2M6.3 7.6A15.6 15.6 0 0 0 2.5 12s3.5 6.5 9.5 6.5c1.5 0 2.8-.3 4-.8"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    external: '<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M18 13.5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4.5"/>',
    pencil: '<path d="M4 20h4l10.5-10.5a2.12 2.12 0 0 0-3-3L5 17v3Z"/><path d="m13.5 6.5 3 3"/>',
    trash: '<path d="M4 7h16"/><path d="M9 7V5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5v2"/><path d="m6 7 1 12a2 2 0 0 0 2 1.8h6A2 2 0 0 0 17 19l1-12"/><path d="M10 11v5M14 11v5"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
    sparkle: '<path d="M12 3.5 13.7 9l5.3 1.8-5.3 1.8L12 18l-1.7-5.4L5 10.8 10.3 9 12 3.5Z"/><path d="M19 3v3M17.5 4.5h3"/><path d="M5 17.5v3M3.5 19h3"/>',
    server: '<rect x="4" y="4" width="16" height="6.5" rx="2"/><rect x="4" y="13.5" width="16" height="6.5" rx="2"/><path d="M8 7.25h.01M8 16.75h.01M12 7.25h4M12 16.75h4"/>',
    wallet: '<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6.5A2.5 2.5 0 0 1 4 17.5v-10Z"/><path d="M4 8h13"/><path d="M16 12h4v4h-4a2 2 0 0 1 0-4Z"/>',
    alert: '<path d="M12 3.8 21.3 19.5a1 1 0 0 1-.9 1.5H3.6a1 1 0 0 1-.9-1.5L12 3.8Z"/><path d="M12 9.5v4.5M12 17.2h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.8h.01"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>',
    verified: '<path d="M12 3l2.3 1.7 2.8-.2.9 2.7 2.3 1.6-1 2.7 1 2.7-2.3 1.6-.9 2.7-2.8-.2L12 21l-2.3-1.7-2.8.2-.9-2.7-2.3-1.6 1-2.7-1-2.7 2.3-1.6.9-2.7 2.8.2L12 3Z"/><path d="m8.7 12.2 2.2 2.2 4.5-4.6"/>',
    detail: '<rect x="4" y="3.5" width="16" height="17" rx="2.6"/><path d="M8 8.5h8M8 12h8M8 15.5h5"/>',
    pin: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
    pulse: '<path d="M3 12h3.8l2.4-6 4.4 12 2.4-6H21"/>',
    sync: '<path d="M20 11a8 8 0 0 0-14.3-4.3L4 8.5"/><path d="M4 4v4.5h4.5"/><path d="M4 13a8 8 0 0 0 14.3 4.3L20 15.5"/><path d="M20 20v-4.5h-4.5"/>',
    clock: '<circle cx="12" cy="12" r="8.2"/><path d="M12 7.8V12l2.7 1.7"/>',
    lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.6"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
    bolt: '<path d="M13 2.8 4.6 13.6h6.2L10.4 21.2 19.4 10.2h-6.1L13 2.8Z"/>',
    gift: '<rect x="3.8" y="8.6" width="16.4" height="4.4" rx="1.6"/><path d="M5.2 13v4.9A2.1 2.1 0 0 0 7.3 20h9.4a2.1 2.1 0 0 0 2.1-2.1V13"/><path d="M12 8.6V20"/><path d="M12 8.6c-2.6 0-4.4-.9-4.4-2.4a1.8 1.8 0 0 1 3.3-1c.7.9 1.1 2.2 1.1 3.4Zm0 0c2.6 0 4.4-.9 4.4-2.4a1.8 1.8 0 0 0-3.3-1c-.7.9-1.1 2.2-1.1 3.4Z"/>',
    layers: '<path d="M12 3.5 3 8l9 4.6L21 8l-9-4.5Z"/><path d="m3 12.1 9 4.5 9-4.5"/><path d="m3 16.1 9 4.5 9-4.5"/>',
    repeat: '<path d="M20 11.2A8 8 0 0 0 5.7 6.8L4 8.4"/><path d="M4 4.2v4.4h4.4"/><path d="M4 12.8a8 8 0 0 0 14.3 4.4l1.7-1.6"/><path d="M20 19.8v-4.4h-4.4"/>',
    token: '<circle cx="12" cy="12" r="8.2"/><path d="M9.4 9.4h5.2M12 9.4v5.4M9.4 14.8h5.2"/>',
    credit: '<circle cx="12" cy="12" r="8.2"/><path d="m12 7.4 1.4 2.85 3.15.46-2.28 2.22.54 3.14L12 14.6l-2.81 1.47.54-3.14-2.28-2.22 3.15-.46L12 7.4Z"/>',
    arrow: '<path d="M4.5 12h14"/><path d="m13 6.5 5.5 5.5-5.5 5.5"/>',
    tag: '<path d="M20.4 13.1 13.1 20.4a2 2 0 0 1-2.8 0L3.6 13.7V4.6a1 1 0 0 1 1-1h9.1l6.7 6.8a2 2 0 0 1 0 2.7Z"/><circle cx="8" cy="8" r="1.2"/>'
  };

  function icon(name, size) {
    const s = size || 16;
    return '<svg class="ico" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }

  function identifyProvider(name) {
    const s = String(name || '').trim().toLowerCase();
    if (!s) return null;
    if (/claude|anthropic|sonnet|opus|haiku/.test(s)) return 'anthropic';
    if (/gpt|openai|chatgpt|codex|(^|[^a-z])o[134]([^0-9]|$)/.test(s)) return 'openai';
    if (/gemini|gemma|google/.test(s)) return 'google';
    if (/grok|xai/.test(s)) return 'xai';
    if (/deepseek/.test(s)) return 'deepseek';
    if (/kimi|moonshot/.test(s)) return 'moonshot';
    if (/glm|zhipu|chatglm|智谱|zai/.test(s)) return 'zhipu';
    if (/qwen|qwq|通义|千问/.test(s)) return 'alibaba';
    if (/minimax|abab/.test(s)) return 'minimax';
    if (/doubao|seed|豆包/.test(s)) return 'bytedance';
    if (/hunyuan|混元|hy4/.test(s)) return 'tencent';
    if (/ernie|wenxin|文心/.test(s)) return 'baidu';
    if (/mimo|xiaomi|小米/.test(s)) return 'xiaomi';
    if (/(^|[^a-z])muse([^a-z]|$)|meta|llama/.test(s)) return 'meta';
    if (/nemotron|nvidia/.test(s)) return 'nvidia';
    if (/longcat|美团/.test(s)) return 'longcat';
    if (/spark|星火|讯飞|iflytek/.test(s)) return 'iflytek';
    if (/^(ling([^a-z]|$)|ant[- ]?ling)/.test(s)) return 'antling';
    if (/amazon|aws|(^|[^a-z])ergo([^a-z]|$)/.test(s)) return 'amazon';
    if (/step/.test(s)) return 'stepfun';
    if (/^(yi($|[-_ ])|yi-|零一)/.test(s)) return '01ai';
    if (/mistral|codestral|devstral/.test(s)) return 'mistral';
    if (/sonar|perplexity/.test(s)) return 'perplexity';
    if (/composer|cursor/.test(s)) return 'cursor';
    if (/copilot/.test(s)) return 'copilot';
    return null;
  }
  function modelMetaFor(name) {
    const key = String(name || '').trim().toLowerCase();
    if (!key) return null;
    for (let i = 0; i < MODEL_OPTIONS.length; i++) {
      if (MODEL_OPTIONS[i].name.toLowerCase() === key) return { provider: MODEL_OPTIONS[i].provider, providerLabel: PROVIDERS[MODEL_OPTIONS[i].provider].label, icon: PROVIDERS[MODEL_OPTIONS[i].provider].icon, color: PROVIDERS[MODEL_OPTIONS[i].provider].color };
    }
    const prov = identifyProvider(name);
    if (!prov) return null;
    const meta = PROVIDERS[prov];
    return { provider: prov, providerLabel: meta.label, icon: meta.icon, color: meta.color };
  }
  function modelIconHtml(name, size) {
    const px = size || 14;
    const meta = modelMetaFor(name);
    if (!meta) {
      return '<span class="model-icon model-icon-fallback" style="width:' + px + 'px;height:' + px + 'px" aria-hidden="true">' + icon('sparkle', Math.max(8, Math.round(px * 0.62))) + '</span>';
    }
    return '<svg class="model-icon" width="' + px + '" height="' + px + '" viewBox="0 0 24 24" style="color:' + meta.color + '" aria-hidden="true"><use href="#li-' + meta.icon + '"></use></svg>';
  }

  const ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) { return ESCAPE_MAP[ch]; });
  }

  function $(id) { return document.getElementById(id); }

  function pad2(n) { return String(n).padStart(2, '0'); }
  function localDateString(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function dateOffsetISO(days) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + days);
    return localDateString(d);
  }
  function parseLocalDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) return null;
    return d;
  }
  function startOfToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function makeId() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') return 'rec_' + window.crypto.randomUUID();
    } catch (e) { /* fall through */ }
    return 'rec_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
  }
  function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
