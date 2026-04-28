import { toApiUrl } from '@/services/runtime';

export interface TransmissionNode {
  node: string;
  impactType: string;
  logic: string;
}

export interface MarketImplicationCard {
  ticker: string;
  name: string;
  direction: string;
  timeframe: string;
  confidence: string;
  title: string;
  narrative: string;
  riskCaveat: string;
  driver: string;
  transmissionChain?: TransmissionNode[];
}

export interface MarketImplicationsData {
  cards: MarketImplicationCard[];
  degraded: boolean;
  emptyReason: string;
  generatedAt: string;
  postureAssessedAt?: string;
}

export function normalizeCard(raw: Record<string, unknown>): MarketImplicationCard {
  const chain = Array.isArray(raw.transmissionChain)
    ? (raw.transmissionChain as Array<Record<string, unknown>>).map(n => ({
        node: String(n.node ?? ''),
        impactType: String(n.impactType ?? ''),
        logic: String(n.logic ?? ''),
      }))
    : Array.isArray(raw.transmission_chain)
      ? (raw.transmission_chain as Array<Record<string, unknown>>).map(n => ({
          node: String(n.node ?? ''),
          impactType: String(n.impact_type ?? ''),
          logic: String(n.logic ?? ''),
        }))
      : [];
  return {
    ticker: String(raw.ticker ?? ''),
    name: String(raw.name ?? ''),
    direction: String(raw.direction ?? ''),
    timeframe: String(raw.timeframe ?? ''),
    confidence: String(raw.confidence ?? ''),
    title: String(raw.title ?? ''),
    narrative: String(raw.narrative ?? ''),
    riskCaveat: String(raw.riskCaveat ?? raw.risk_caveat ?? ''),
    driver: String(raw.driver ?? ''),
    transmissionChain: chain,
  };
}


function pickArray(obj: unknown, key: string): Array<Record<string, unknown>> {
  if (!obj || typeof obj !== 'object') return [];
  const v = (obj as Record<string, unknown>)[key];
  return Array.isArray(v) ? v as Array<Record<string, unknown>> : [];
}

function postureLevelRank(level: string): number {
  const l = level.toLowerCase();
  if (l === 'critical') return 3;
  if (l === 'elevated' || l === 'high') return 2;
  return 1;
}

function postureLevelZh(level: string): string {
  const l = level.toLowerCase();
  if (l === 'critical') return '危险/危急';
  if (l === 'elevated' || l === 'high') return '升高';
  return '正常';
}

function cnTheaterName(name: string): string {
  const n = name || '';
  const map: Record<string, string> = {
    'Iran': '伊朗', 'IRAN': '伊朗', 'iran-theater': '伊朗战区',
    'Taiwan': '台湾', 'TAIWAN': '台湾', 'taiwan-theater': '台湾战区',
    'Baltic': '波罗的海', 'BALTIC': '波罗的海', 'baltic-theater': '波罗的海战区',
    'Black Sea': '黑海', 'BLACK SEA': '黑海', 'blacksea-theater': '黑海战区',
    'Korea': '朝鲜半岛', 'KOREA': '朝鲜半岛', 'korea-theater': '朝鲜半岛',
    'SCS': '南海', 'south-china-sea': '南海',
    'E.Med': '东地中海', 'E.MED': '东地中海', 'east-med-theater': '东地中海',
    'Gaza': '加沙', 'GAZA': '加沙', 'israel-gaza-theater': '以色列-加沙',
    'Red Sea': '红海', 'RED SEA': '红海', 'yemen-redsea-theater': '也门-红海',
  };
  return map[n] || n;
}

async function fetchLiveTheaterPosture(): Promise<{ theaters: Array<Record<string, unknown>>; assessedAt: string } | null> {
  try {
    const resp = await fetch(toApiUrl('/api/military/v1/get-theater-posture'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ theater: '' }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) return null;
    const raw = await resp.json() as { theaters?: Array<Record<string, unknown>> };
    const theaters = Array.isArray(raw.theaters) ? raw.theaters : [];
    const latest = Math.max(0, ...theaters.map(t => Number(t.assessedAt) || 0));
    return { theaters, assessedAt: latest > 0 ? new Date(latest).toISOString() : new Date().toISOString() };
  } catch {
    return null;
  }
}

function buildPostureDrivenImplications(posture: { theaters: Array<Record<string, unknown>>; assessedAt: string } | null): MarketImplicationsData | null {
  if (!posture || posture.theaters.length === 0) return null;
  const enriched = posture.theaters.map(t => {
    const level = String(t.postureLevel ?? t.level ?? 'normal');
    const activeFlights = Number(t.activeFlights ?? t.totalAircraft ?? 0) || 0;
    const navalVessels = Number(t.navalVessels ?? t.totalVessels ?? 0) || 0;
    const strikeCapable = Boolean(t.strikeCapable);
    const score = postureLevelRank(level) * 100 + activeFlights * 5 + navalVessels * 3 + (strikeCapable ? 40 : 0);
    return { raw: t, level, activeFlights, navalVessels, strikeCapable, score };
  }).sort((a, b) => b.score - a.score);

  const hot = enriched.filter(x => x.level !== 'normal' || x.activeFlights > 0 || x.navalVessels > 0).slice(0, 4);
  if (hot.length === 0) return null;
  const top = hot[0]!;
  const topName = cnTheaterName(String(top.raw.shortName ?? top.raw.theaterName ?? top.raw.theater ?? '重点战区'));
  const levelText = postureLevelZh(top.level);
  const hotSummary = hot.map(x => `${cnTheaterName(String(x.raw.shortName ?? x.raw.theaterName ?? x.raw.theater ?? '战区'))}${postureLevelZh(x.level)}(${x.activeFlights}架/${x.navalVessels}舰)`).join('、');

  const cards: MarketImplicationCard[] = [
    {
      ticker: 'CL / BZ / LNG',
      name: '能源与航运风险溢价',
      direction: top.level === 'normal' ? 'HEDGE' : 'LONG',
      timeframe: '24H-2W',
      confidence: top.level === 'critical' || top.strikeCapable ? 'HIGH' : 'MEDIUM',
      title: `${topName}态势${levelText}，能源与航运风险溢价不能按“正常”处理`,
      narrative: `VXZ实时态势：${hotSummary}。当AI战略态势已显示危险/升高时，点评必须按事件风险定价：原油、LNG、油轮运费、保险费率和相关能源股更容易出现上行风险溢价，而不是给出“市场正常”的静态结论。`,
      riskCaveat: '若下一轮公开源军机/舰艇活动快速回落，且官方降温，风险溢价会回吐。',
      driver: `${topName} ${levelText}；军机${top.activeFlights}架，舰艇${top.navalVessels}艘`,
      transmissionChain: [
        { node: '战区态势', impactType: 'risk', logic: '军机/舰艇活动和危险等级上升，代表区域风险溢价抬升。' },
        { node: '航运/能源', impactType: 'pricing', logic: '冲突外溢首先反映在航线安全、保险和能源供应预期上。' },
        { node: '通胀与风险资产', impactType: 'macro', logic: '能源冲击会影响通胀预期，并压制高贝塔资产风险偏好。' },
      ],
    },
    {
      ticker: 'XAU / USD / VIX',
      name: '避险资产组合',
      direction: 'LONG',
      timeframe: '24H-1M',
      confidence: hot.length >= 2 ? 'HIGH' : 'MEDIUM',
      title: '多战区有活动时，避险点评应优先于“正常波动”叙事',
      narrative: `当前不是单一静态宏观行情，而是 ${hot.length} 个战区存在可观测活动。黄金、美元流动性和波动率保护更适合用作组合保险；权益仓位应避免无保护加杠杆。`,
      riskCaveat: '如果风险新闻没有二次确认，避险交易可能短线拥挤后回撤。',
      driver: `实时战区：${hotSummary}`,
      transmissionChain: [
        { node: '多战区信号', impactType: 'sentiment', logic: '多个热点同步出现会提高尾部风险感知。' },
        { node: '避险资金', impactType: 'flow', logic: '资金通常流向黄金、美元和波动率保护。' },
      ],
    },
    {
      ticker: 'SPY / QQQ / TLT',
      name: '权益与利率敞口',
      direction: 'HEDGE',
      timeframe: '1W-1M',
      confidence: 'MEDIUM',
      title: '权益仓位应从进攻转为带保护观察',
      narrative: `AI战略态势与点评已同步：${topName}为${levelText}。这不等于立刻看空全部市场，但意味着权益贝塔、半导体/高久期资产和长久期债券都应关注风险新闻对实际利率、美元和波动率的传导。`,
      riskCaveat: '若冲突未升级且经济数据改善，保护性仓位会拖累收益。',
      driver: `${topName}实时态势${levelText}`,
      transmissionChain: [
        { node: '事件风险', impactType: 'volatility', logic: '事件风险会提高隐含波动率。' },
        { node: '权益估值', impactType: 'discount', logic: '波动率和风险溢价上升会压缩估值。' },
      ],
    },
  ];

  return { cards, degraded: false, emptyReason: '', generatedAt: new Date().toISOString(), postureAssessedAt: posture.assessedAt };
}

function firstNumber(items: Array<Record<string, unknown>>, keys: string[]): number | null {
  for (const item of items) {
    for (const key of keys) {
      const raw = item[key];
      const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw.replace(/[%,$]/g, '')) : NaN;
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

async function buildVxzPrivateFallback(): Promise<MarketImplicationsData | null> {
  const postureDriven = buildPostureDrivenImplications(await fetchLiveTheaterPosture());
  if (postureDriven) return postureDriven;
  try {
    const bootstrapUrl = new URL(toApiUrl('/api/infrastructure/v1/get-bootstrap-data'));
    bootstrapUrl.searchParams.set('keys', 'marketQuotes,commodityQuotes,macroSignals,predictions,riskScores,forecasts,gdeltIntel,shippingStress,fearGreedIndex');
    const resp = await fetch(bootstrapUrl.toString(), { signal: AbortSignal.timeout(12_000) });
    const raw = await resp.json().catch(() => null) as { data?: Record<string, unknown> } | null;
    const data = raw?.data ?? {};

    const marketQuotes = pickArray(data.marketQuotes, 'quotes');
    const commodityQuotes = pickArray(data.commodityQuotes, 'quotes');
    const macroSignals = pickArray(data.macroSignals, 'signals');
    const predictions = [
      ...pickArray(data.predictions, 'geopolitical'),
      ...pickArray(data.predictions, 'finance'),
      ...pickArray(data.predictions, 'tech'),
    ];
    const forecasts = pickArray(data.forecasts, 'predictions');
    const riskScores = pickArray(data.riskScores, 'scores');

    const vix = firstNumber(marketQuotes, ['vix', 'changePercent', 'changePct', 'percentChange']);
    const oil = commodityQuotes.find(q => /oil|brent|wti/i.test(String(q.symbol ?? q.name ?? '')));
    const gold = commodityQuotes.find(q => /gold|xau/i.test(String(q.symbol ?? q.name ?? '')));
    const topRisk = riskScores[0];
    const topPrediction = predictions[0] ?? forecasts[0];
    const macro = macroSignals[0];

    const cards: MarketImplicationCard[] = [
      {
        ticker: oil ? 'CL / BZ' : 'ENERGY',
        name: '能源综合体',
        direction: 'HEDGE',
        timeframe: '1W-1M',
        confidence: topRisk ? 'MEDIUM' : 'LOW',
        title: '地缘风险继续支撑能源波动率',
        narrative: `VXZ私有模型： ${(topRisk?.country ?? topRisk?.name ?? 'regional conflict')} 风险与实时扰动信号意味着原油、天然气、油轮与能源股存在非对称上行尾部风险。宜用期权或分批敞口，避免裸方向重仓。`,
        riskCaveat: '若航运/安全新闻降温且库存数据明显转空，此判断失效。',
        driver: String(topRisk?.label ?? topRisk?.risk ?? topRisk?.country ?? 'conflict / chokepoint risk'),
        transmissionChain: [
          { node: '冲突风险', impactType: 'shock', logic: '地缘不确定性上升会提高供应中断概率与风险溢价。' },
          { node: '能源价格', impactType: 'pricing', logic: '原油与天然气最先吸收供应链和航运风险溢价。' },
          { node: '通胀预期', impactType: 'macro', logic: '能源传导可能拖慢通胀回落，并维持利率波动。' },
        ],
      },
      {
        ticker: gold ? 'XAU / GLD' : 'GOLD',
        name: '避险贵金属',
        direction: 'LONG',
        timeframe: '2W-3M',
        confidence: 'MEDIUM',
        title: '黄金仍是对冲政策与冲突冲击的更干净工具',
        narrative: `VXZ私有模型： ${macro ? String(macro.title ?? macro.name ?? 'macro stress') : 'macro uncertainty'} 叠加地缘事件风险，支持持有黄金对冲权益回撤与汇率波动。`,
        riskCaveat: '实际利率快速上行或美元走强，短期会压制该交易。',
        driver: String(macro?.title ?? macro?.name ?? 'policy uncertainty / real-yield volatility'),
        transmissionChain: [
          { node: '政策不确定性', impactType: 'macro', logic: '央行路径不确定会提升非主权价值储藏需求。' },
          { node: '避险资金流', impactType: 'flow', logic: '地缘压力下组合对冲资金会轮入黄金。' },
        ],
      },
      {
        ticker: 'SPY / QQQ',
        name: '美股贝塔',
        direction: (vix ?? 0) > 1 ? 'HEDGE' : 'LONG',
        timeframe: '1W-1M',
        confidence: 'MEDIUM',
        title: '权益仓位应搭配下行保护',
        narrative: `VXZ私有模型： 实时市场与预测输入显示贝塔仍可能震荡上行，但事件风险聚集时应优先使用领口/看跌保护，而非无保护加杠杆。`,
        riskCaveat: '若市场宽度扩张且波动率压缩，对冲会拖累相对收益。',
        driver: String(topPrediction?.title ?? topPrediction?.question ?? 'forecast-cycle risk repricing'),
        transmissionChain: [
          { node: '新闻风险', impactType: 'sentiment', logic: '风险新闻通常先冲击高久期权益估值，再传导到基本面。' },
          { node: '波动率', impactType: 'hedging', logic: '隐含波动率上升会提高凸性下行保护价值。' },
        ],
      },
      {
        ticker: 'USD / TLT',
        name: '利率与美元对冲',
        direction: 'HEDGE',
        timeframe: '1M-3M',
        confidence: 'LOW',
        title: '宏观信号明朗前保留利率/美元对冲',
        narrative: 'VXZ私有模型： cross-asset signals are mixed; a barbell of 美元流动性 and duration protection is preferable to a single macro bet until inflation and growth data converge.',
        riskCaveat: '若软着陆交易同步升温，防御性对冲可能走弱。',
        driver: '增长/通胀信号混杂',
        transmissionChain: [
          { node: '宏观不确定性', impactType: 'regime', logic: '增长与通胀信号冲突会让单因子交易更脆弱。' },
          { node: '美元流动性', impactType: 'defense', logic: '美元敞口可缓冲全球压力与融资冲击。' },
        ],
      },
    ];

    return {
      cards,
      degraded: false,
      emptyReason: '',
      generatedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

// Cache keyed by frameworkId ('' = no framework). Avoids 100 users × 1 API call
// when all have the same framework selected — server serves from its own Redis key.
const cache = new Map<string, { data: MarketImplicationsData; cachedAt: number }>();
const CACHE_TTL = 60 * 1000;

export function getCachedMarketImplications(): MarketImplicationsData | null {
  return cache.get('')?.data ?? null;
}

export async function fetchMarketImplications(frameworkId = ''): Promise<MarketImplicationsData | null> {
  const now = Date.now();
  const cached = cache.get(frameworkId);
  if (cached && !cached.data.degraded && now - cached.cachedAt < CACHE_TTL) return cached.data;

  // VXZ private build: market commentary must follow the current AI Strategic Posture first.
  // The upstream/open-source market-implications cache can be stale and previously said "normal"
  // while the posture panel was already dangerous.
  const postureDriven = buildPostureDrivenImplications(await fetchLiveTheaterPosture());
  if (postureDriven) {
    cache.set(frameworkId, { data: postureDriven, cachedAt: now });
    return postureDriven;
  }

  try {
    const url = new URL(toApiUrl('/api/intelligence/v1/list-market-implications'));
    if (frameworkId) url.searchParams.set('frameworkId', frameworkId);
    const resp = await fetch(url.toString(), {
      signal: AbortSignal.timeout(15_000),
    });
    if (!resp.ok) return await buildVxzPrivateFallback() ?? cached?.data ?? null;

    const raw = (await resp.json()) as { cards?: unknown[]; degraded?: boolean; emptyReason?: string; generatedAt?: string };
    if (!Array.isArray(raw.cards)) return await buildVxzPrivateFallback() ?? cached?.data ?? null;

    const data: MarketImplicationsData = {
      cards: raw.cards.map(c => normalizeCard(c as Record<string, unknown>)),
      degraded: raw.degraded ?? false,
      emptyReason: raw.emptyReason ?? '',
      generatedAt: raw.generatedAt ?? '',
    };
    cache.set(frameworkId, { data, cachedAt: now });
    return data;
  } catch {
    return await buildVxzPrivateFallback() ?? cached?.data ?? null;
  }
}
