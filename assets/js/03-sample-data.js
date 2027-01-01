/* =========================================================
   Nest台账 · 03-sample-data.js
   （由 index.html 拆分；示例数据）
   ========================================================= */
'use strict';

  /* =======================================================
     Sample data
     ======================================================= */
  function buildSampleRecords() {
    const now = new Date().toISOString();
    const isoDaysAgo = function (days) { return new Date(Date.now() - days * 86400000).toISOString(); };
    const base = {
      quotaBalance: null, quotaNote: '', sample: true, createdAt: now, updatedAt: now
    };
    const list = [
      Object.assign({}, base, {
        id: 'sample-claude', category: 'subscription', name: 'Claude Pro', createdAt: isoDaysAgo(46),
        models: ['Claude Fable 5.2', 'Claude Sonnet 5.5'], endpoint: 'https://claude.ai',
        apiKey: 'demo-key-not-real-01', billing: 'monthly', price: 150,
        officialService: 'claude', officialPlan: 'pro', usageType: 'window',
        nextDate: dateOffsetISO(3), status: 'active', note: '个人常用，网页端与桌面端共享。'
      }),
      Object.assign({}, base, {
        id: 'sample-chatgpt', category: 'subscription', name: 'ChatGPT Plus', createdAt: isoDaysAgo(33),
        models: ['GPT-6.3 Astra', 'GPT-6.2 Sol'], endpoint: 'https://chatgpt.com',
        apiKey: 'demo-key-not-real-02', billing: 'monthly', price: 148,
        officialService: 'chatgpt', officialPlan: 'plus', usageType: 'window',
        nextDate: dateOffsetISO(9), status: 'active', note: '按月续费，主要用来处理长文档。'
      }),
      Object.assign({}, base, {
        id: 'sample-copilot', category: 'subscription', name: 'GitHub Copilot Pro', createdAt: isoDaysAgo(19),
        models: ['GPT-6.2 Astra', 'Claude Sonnet 5.5'], endpoint: 'https://github.com/features/copilot',
        apiKey: '', billing: 'yearly', price: 680,
        officialService: 'github-copilot', officialPlan: 'pro', usageType: 'quota',
        nextDate: dateOffsetISO(68), status: 'ready', note: '年付已购，尚未开始使用；准备用来替换旧方案。'
      }),
      Object.assign({}, base, {
        id: 'sample-cursor', category: 'subscription', name: 'Cursor Pro', createdAt: isoDaysAgo(64),
        models: ['Composer 2', 'Claude Opus 5.5', 'GPT-6.2 Sol'], endpoint: 'https://cursor.com',
        apiKey: 'demo-key-not-real-03', billing: 'yearly', price: 1188,
        officialService: 'cursor', officialPlan: 'pro', usageType: 'quota',
        nextDate: dateOffsetISO(142), status: 'abandoned', note: '已放弃续费，等新额度政策明确后再评估。'
      }),
      Object.assign({}, base, {
        id: 'sample-relay-1', category: 'relay', name: '松塔API', createdAt: isoDaysAgo(41),
        models: ['Claude Sonnet 5.5', 'GPT-6.2 Sol', 'Gemini 4 Neon'], endpoint: 'https://api.songta.example.com/v1',
        site: 'https://www.songta.example.com',
        usageType: 'balance', quotaUnit: 'CNY', usageParamA: '1.2x', usageParamB: '¥1=$1', sourceGroup: 'official',
        apiKey: 'demo-key-not-real-04', billing: 'payg', price: null,
        quotaBalance: 326.40, quotaBase: 500, quotaUpdatedAt: isoDaysAgo(2), quotaNote: '额度卡 #R1-8842 · 9 折批次',
        recharges: [
          { id: 'rc-sample-relay-1-1', date: '2026-10-18', amount: 200, note: '首次充值 · 9 折批次' },
          { id: 'rc-sample-relay-1-2', date: '2026-11-26', amount: 100, note: '补卡' }
        ],
        nextDate: dateOffsetISO(16), status: 'active', note: '主力中转，晚高峰偶有波动。'
      }),
      Object.assign({}, base, {
        id: 'sample-relay-2', category: 'relay', name: '雾岛中转', createdAt: isoDaysAgo(12),
        models: ['Gemini 4 Carbon', 'DeepSeek V4.1 Flash (1214)'], endpoint: 'https://api.wudao.example.com/v1',
        site: 'https://www.wudao.example.com',
        usageType: 'quota', usageParamA: '每周 $30', usageParamB: '每周窗', sourceGroup: 'pool',
        apiKey: 'demo-key-not-real-05', billing: 'monthly', price: 49,
        quotaBalance: 18.60, quotaBase: 30, quotaUpdatedAt: isoDaysAgo(2), quotaNote: '额度卡 #R2-2048',
        nextDate: dateOffsetISO(2), status: 'low', note: '余额低于 ¥20 时提醒自己补卡。'
      }),
      Object.assign({}, base, {
        id: 'sample-relay-3', category: 'relay', name: '小满API', createdAt: isoDaysAgo(0),
        models: ['Grok 4.7', 'Qwen-4-Max'], endpoint: 'https://api.xiaoman.example.com/v1',
        site: 'https://www.xiaoman.example.com',
        usageType: '', usageParamA: '$2 / 天', usageParamB: '2027-01-31', sourceGroup: 'reverse',
        apiKey: 'demo-key-not-real-06', billing: 'free', price: null,
        quotaBalance: 100, quotaNote: '体验额度卡 #R3-0316',
        nextDate: '', status: 'testing', note: '先测延迟与稳定性，再决定是否长期使用。'
      }),
      Object.assign({}, base, {
        id: 'sample-kimi', category: 'subscription', name: 'Kimi Pro', createdAt: isoDaysAgo(78),
        models: ['Kimi K3.1 Pro', 'Claude Sonnet 5.5'], endpoint: 'https://www.kimi.com',
        apiKey: '', billing: 'yearly', price: 1908,
        officialService: 'kimi', officialPlan: 'pro', usageType: 'quota',
        nextDate: dateOffsetISO(-20), status: 'expired', note: '已过期，不再续费；此前主要用于长文档与 Kimi Code。'
      })
    ];
    return list.map(function (r) {
      const normalized = normalizeRecord(r, { keepSample: true, usedIds: new Set() });
      normalized.sample = true;
      return normalized;
    });
  }
