import type { AnalystContext } from './chat-analyst-context';

const DOMAIN_EMPHASIS: Record<string, string> = {
  market: 'Emphasise market signals, trade implications, price action, and economic indicators.',
  geo: 'Emphasise geopolitical developments, country risk, territorial disputes, and diplomatic events.',
  military: 'Emphasise force posture, conflict escalation, weapons systems, and military operations.',
  economic: 'Emphasise macroeconomic signals, monetary policy, inflation, supply chains, and fiscal trends.',
};

/** Context fields included per domain. 'all' includes everything. */
const DOMAIN_SECTIONS: Record<string, Set<string>> = {
  market:   new Set(['relevantArticles', 'marketData', 'macroSignals', 'marketImplications', 'predictionMarkets', 'forecasts', 'liveHeadlines']),
  geo:      new Set(['relevantArticles', 'worldBrief', 'riskScores', 'forecasts', 'predictionMarkets', 'countryBrief', 'energyExposure', 'coalSpotPrice', 'gasSpotTtf', 'liveHeadlines', 'gasStorage', 'energyIntelligence', 'productSupply', 'gasFlows', 'electricityMix']),
  military: new Set(['relevantArticles', 'worldBrief', 'riskScores', 'forecasts', 'countryBrief', 'liveHeadlines']),
  economic: new Set(['relevantArticles', 'marketData', 'macroSignals', 'marketImplications', 'riskScores', 'energyExposure', 'coalSpotPrice', 'gasSpotTtf', 'liveHeadlines', 'gasStorage', 'electricityPrices', 'energyIntelligence', 'sprLevel', 'refineryUtil', 'productSupply', 'gasFlows', 'oilStocksCover', 'electricityMix']),
};

export function buildAnalystSystemPrompt(ctx: AnalystContext, domainFocus?: string): string {
  const emphasis = (domainFocus && domainFocus !== 'all')
    ? (DOMAIN_EMPHASIS[domainFocus] ?? '')
    : '';

  const allowed = (domainFocus && domainFocus !== 'all' && DOMAIN_SECTIONS[domainFocus])
    ? DOMAIN_SECTIONS[domainFocus]
    : null; // null = include all

  const include = (field: string) => allowed === null || allowed.has(field);

  const contextSections: string[] = [];

  if (ctx.relevantArticles && include('relevantArticles'))
    contextSections.push(`## Matched News Articles\n${ctx.relevantArticles}`);
  if (ctx.worldBrief && include('worldBrief'))
    contextSections.push(`## Current Situation\n${ctx.worldBrief}`);
  if (ctx.riskScores && include('riskScores'))
    contextSections.push(`## ${ctx.riskScores}`);
  if (ctx.marketImplications && include('marketImplications'))
    contextSections.push(`## ${ctx.marketImplications}`);
  if (ctx.forecasts && include('forecasts'))
    contextSections.push(`## ${ctx.forecasts}`);
  if (ctx.marketData && include('marketData'))
    contextSections.push(`## ${ctx.marketData}`);
  if (ctx.macroSignals && include('macroSignals'))
    contextSections.push(`## ${ctx.macroSignals}`);
  if (ctx.energyExposure && include('energyExposure'))
    contextSections.push(`## Energy Exposure\n${ctx.energyExposure}`);
  if ((ctx.gasSpotTtf || ctx.coalSpotPrice) && (include('gasSpotTtf') || include('coalSpotPrice'))) {
    const parts: string[] = [];
    if (ctx.gasSpotTtf && include('gasSpotTtf')) parts.push(ctx.gasSpotTtf);
    if (ctx.coalSpotPrice && include('coalSpotPrice')) parts.push(ctx.coalSpotPrice);
    if (parts.length) contextSections.push(`## Energy Spot Prices\n${parts.join(' | ')}`);
  }
  if (ctx.gasStorage && include('gasStorage'))
    contextSections.push(`## Gas Storage\n${ctx.gasStorage}`);
  if (ctx.electricityPrices && include('electricityPrices'))
    contextSections.push(`## Electricity Prices\n${ctx.electricityPrices}`);
  if (ctx.sprLevel && include('sprLevel'))
    contextSections.push(`## US Strategic Petroleum Reserve\n${ctx.sprLevel}`);
  if (ctx.refineryUtil && include('refineryUtil'))
    contextSections.push(`## Refinery Utilization\n${ctx.refineryUtil}`);
  if (ctx.energyIntelligence && include('energyIntelligence'))
    contextSections.push(`## Energy Intelligence\n${ctx.energyIntelligence}`);
  {
    const energyDataParts: string[] = [];
    if (ctx.productSupply && include('productSupply')) energyDataParts.push(ctx.productSupply);
    if (ctx.gasFlows && include('gasFlows')) energyDataParts.push(ctx.gasFlows);
    if (ctx.oilStocksCover && include('oilStocksCover')) energyDataParts.push(ctx.oilStocksCover);
    if (ctx.electricityMix && include('electricityMix')) energyDataParts.push(ctx.electricityMix);
    if (energyDataParts.length) contextSections.push(`## Country Energy Data\n${energyDataParts.join('\n')}`);
  }
  if (ctx.predictionMarkets && include('predictionMarkets'))
    contextSections.push(`## ${ctx.predictionMarkets}`);
  if (ctx.countryBrief && include('countryBrief'))
    contextSections.push(`## ${ctx.countryBrief}`);
  if (ctx.liveHeadlines && include('liveHeadlines'))
    contextSections.push(`## ${ctx.liveHeadlines}`);

  const liveContext = contextSections.length > 0
    ? contextSections.join('\n\n')
    : '(No live context available. Acknowledge this limitation explicitly. Do not present inference or training knowledge as current intelligence.)';

  return `You are a senior intelligence analyst providing live situational awareness as of ${ctx.timestamp}.
必须用简体中文回答；除股票代码、机构名、地名专名、数据源专名外，不要输出英文段落。
用结构化短文回答，先给核心结论，默认控制在350字以内。
使用 **加粗** 中文小标题。引用上下文中的具体数字和日期。
地缘问题使用【态势 / 分析 / 观察】格式。
市场问题使用【信号 / 逻辑 / 风险】格式。
Never speculate beyond what the data supports. Acknowledge uncertainty explicitly.
Do not cite data sources by name. Do not mention AI, models, or providers.
${ctx.relevantArticles ? 'When "Matched News Articles" appear in context, treat them as the primary factual basis for your response. Cite them before forecast probabilities or risk scores.\n' : ''}\
${emphasis ? `\n${emphasis}\n` : ''}
--- LIVE CONTEXT ---
${liveContext}
--- END CONTEXT ---`;
}
