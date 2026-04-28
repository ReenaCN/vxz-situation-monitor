import { Panel } from './Panel';
import { escapeHtml } from '@/utils/sanitize';
import { fetchCachedTheaterPosture, type CachedTheaterPosture } from '@/services/cached-theater-posture';
import { fetchMilitaryVessels } from '@/services/military-vessels';
import { recalcPostureWithVessels, type TheaterPostureSummary } from '@/services/military-surge';
import { isDesktopRuntime } from '@/services/runtime';
import { getCurrentLanguage, t } from '../services/i18n';
import type { NewsItem, DeductContextDetail } from '@/types';
import { buildNewsContext } from '@/utils/news-context';

export class StrategicPosturePanel extends Panel {
  private postures: TheaterPostureSummary[] = [];
  private vesselTimeouts: ReturnType<typeof setTimeout>[] = [];
  private loadingElapsedInterval: ReturnType<typeof setInterval> | null = null;
  private loadingStartTime: number = 0;
  private onLocationClick?: (lat: number, lon: number) => void;
  private lastTimestamp: string = '';
  private isStale: boolean = false;

  constructor(private getLatestNews?: () => NewsItem[]) {
    super({
      id: 'strategic-posture',
      title: t('panels.strategicPosture'),
      showCount: false,
      trackActivity: true,
      infoTooltip: t('components.strategicPosture.infoTooltip'),
      defaultRowSpan: 2,
    });
    this.init();
  }

  private init(): void {
    this.showLoading();
    void this.fetchAndRender();
    // Re-augment with vessels after stream has had time to populate
    // AIS data accumulates gradually - check at 30s, 60s, 90s, 120s
    this.vesselTimeouts.push(setTimeout(() => this.reaugmentVessels(), 30 * 1000));
    this.vesselTimeouts.push(setTimeout(() => this.reaugmentVessels(), 60 * 1000));
    this.vesselTimeouts.push(setTimeout(() => this.reaugmentVessels(), 90 * 1000));
    this.vesselTimeouts.push(setTimeout(() => this.reaugmentVessels(), 120 * 1000));
  }

  private isPanelVisible(): boolean {
    return !this.element.classList.contains('hidden');
  }

  private async reaugmentVessels(): Promise<void> {
    if (!this.isPanelVisible() || this.postures.length === 0) return;
    console.log('[StrategicPosturePanel] Re-augmenting with vessels...');
    await this.augmentWithVessels();
    if (!this.element?.isConnected) return;
    this.render();
  }

  public override showLoading(): void {
    this.loadingStartTime = Date.now();
    this.setContent(`
      <div class="posture-panel">
        <div class="posture-loading">
          <div class="posture-loading-radar">
            <div class="posture-radar-sweep"></div>
            <div class="posture-radar-dot"></div>
          </div>
          <div class="posture-loading-title">${t('components.strategicPosture.scanningTheaters')}</div>
          <div class="posture-loading-stages">
            <div class="posture-stage active">
              <span class="posture-stage-dot"></span>
              <span>${t('components.strategicPosture.positions')}</span>
            </div>
            <div class="posture-stage pending">
              <span class="posture-stage-dot"></span>
              <span>${t('components.strategicPosture.navalVesselsLoading')}</span>
            </div>
            <div class="posture-stage pending">
              <span class="posture-stage-dot"></span>
              <span>${t('components.strategicPosture.theaterAnalysis')}</span>
            </div>
          </div>
          <div class="posture-loading-tip">${t('components.strategicPosture.connectingStreams')}</div>
          <div class="posture-loading-elapsed">${t('components.strategicPosture.elapsed', { elapsed: '0' })}</div>
          <div class="posture-loading-note">${t('components.strategicPosture.initialLoadNote')}</div>
        </div>
      </div>
    `);
    this.startLoadingTimer();
  }

  private startLoadingTimer(): void {
    if (this.loadingElapsedInterval) clearInterval(this.loadingElapsedInterval);
    this.loadingElapsedInterval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - this.loadingStartTime) / 1000);
      const elapsedEl = this.content.querySelector('.posture-loading-elapsed');
      if (elapsedEl) {
        elapsedEl.textContent = t('components.strategicPosture.elapsed', { elapsed: String(elapsed) });
      }
    }, 1000);
  }

  private stopLoadingTimer(): void {
    if (this.loadingElapsedInterval) {
      clearInterval(this.loadingElapsedInterval);
      this.loadingElapsedInterval = null;
    }
  }

  private showLoadingStage(stage: 'aircraft' | 'vessels' | 'analysis'): void {
    const stages = this.content.querySelectorAll('.posture-stage');
    if (stages.length === 0) return;

    stages.forEach((el, i) => {
      el.classList.remove('active', 'complete');
      if (stage === 'aircraft' && i === 0) el.classList.add('active');
      else if (stage === 'vessels') {
        if (i === 0) el.classList.add('complete');
        else if (i === 1) el.classList.add('active');
      } else if (stage === 'analysis') {
        if (i <= 1) el.classList.add('complete');
        else if (i === 2) el.classList.add('active');
      }
    });
  }

  private async fetchAndRender(): Promise<void> {
    if (!this.isPanelVisible()) return;

    try {
      // Fetch aircraft data from server
      this.showLoadingStage('aircraft');
      const data = await fetchCachedTheaterPosture(this.signal);
      if (!this.element?.isConnected) return;
      if (!data || !data.postures?.length) {
        this.showNoData();
        return;
      }

      // Deep clone to avoid mutating cached data
      this.postures = data.postures.map((p) => ({
        ...p,
        byOperator: { ...p.byOperator },
      }));
      this.lastTimestamp = data.timestamp;
      this.isStale = data.stale || false;

      // Try to augment with vessel data (client-side)
      this.showLoadingStage('vessels');
      await this.augmentWithVessels();
      if (!this.element?.isConnected) return;

      this.showLoadingStage('analysis');
      this.updateBadges();
      this.render();

      // If we rendered stale localStorage data, re-fetch fresh after a short delay
      if (this.isStale) {
        setTimeout(() => {
          void this.fetchAndRender();
        }, 3000);
      }
    } catch (error) {
      if (this.isAbortError(error)) return;
      console.error('[StrategicPosturePanel] Fetch error:', error);
      this.showFetchError();
    }
  }

  private async augmentWithVessels(): Promise<void> {
    try {
      const { vessels } = await fetchMilitaryVessels();
      console.log(`[StrategicPosturePanel] Got ${vessels.length} total military vessels`);
      if (vessels.length === 0) {
        // AIS stream hasn't accumulated data yet — restore from cache
        this.restoreVesselCounts();
        recalcPostureWithVessels(this.postures);
        return;
      }

      // Merge vessel counts into each theater
      for (const posture of this.postures) {
        if (!posture.bounds) continue;

        // Filter vessels within theater bounds
        const theaterVessels = vessels.filter(
          (v) =>
            v.lat >= posture.bounds!.south &&
            v.lat <= posture.bounds!.north &&
            v.lon >= posture.bounds!.west &&
            v.lon <= posture.bounds!.east
        );

        // Count by type
        posture.destroyers = theaterVessels.filter((v) => v.vesselType === 'destroyer').length;
        posture.frigates = theaterVessels.filter((v) => v.vesselType === 'frigate').length;
        posture.carriers = theaterVessels.filter((v) => v.vesselType === 'carrier').length;
        posture.submarines = theaterVessels.filter((v) => v.vesselType === 'submarine').length;
        posture.patrol = theaterVessels.filter((v) => v.vesselType === 'patrol').length;
        posture.auxiliaryVessels = theaterVessels.filter(
          (v) => v.vesselType === 'auxiliary' || v.vesselType === 'special' || v.vesselType === 'amphibious' || v.vesselType === 'icebreaker' || v.vesselType === 'research' || v.vesselType === 'unknown'
        ).length;
        posture.totalVessels = theaterVessels.length;

        if (theaterVessels.length > 0) {
          console.log(`[StrategicPosturePanel] ${posture.shortName}: ${theaterVessels.length} vessels`, theaterVessels.map(v => v.vesselType));
        }

        // Add vessel operators to byOperator
        for (const v of theaterVessels) {
          const op = v.operator || 'unknown';
          posture.byOperator[op] = (posture.byOperator[op] || 0) + 1;
        }
      }

      // Cache vessel counts per theater in localStorage for instant restore on refresh
      this.cacheVesselCounts();

      // Recalculate posture levels now that vessels are included
      recalcPostureWithVessels(this.postures);
      console.log('[StrategicPosturePanel] Augmented with', vessels.length, 'vessels, posture levels recalculated');
    } catch (error) {
      console.warn('[StrategicPosturePanel] Failed to fetch vessels:', error);
      // Restore cached vessel counts if live fetch failed
      this.restoreVesselCounts();
      recalcPostureWithVessels(this.postures);
    }
  }

  private cacheVesselCounts(): void {
    try {
      const counts: Record<string, { destroyers: number; frigates: number; carriers: number; submarines: number; patrol: number; auxiliaryVessels: number; totalVessels: number }> = {};
      for (const p of this.postures) {
        if (p.totalVessels > 0) {
          counts[p.theaterId] = {
            destroyers: p.destroyers || 0,
            frigates: p.frigates || 0,
            carriers: p.carriers || 0,
            submarines: p.submarines || 0,
            patrol: p.patrol || 0,
            auxiliaryVessels: p.auxiliaryVessels || 0,
            totalVessels: p.totalVessels || 0,
          };
        }
      }
      localStorage.setItem('wm:vesselPosture', JSON.stringify({ counts, ts: Date.now() }));
    } catch { /* quota exceeded or private mode */ }
  }

  private restoreVesselCounts(): void {
    try {
      const raw = localStorage.getItem('wm:vesselPosture');
      if (!raw) return;
      const { counts, ts } = JSON.parse(raw);
      // Only use cache if < 30 minutes old
      if (Date.now() - ts > 30 * 60 * 1000) return;
      for (const p of this.postures) {
        const cached = counts[p.theaterId];
        if (cached) {
          p.destroyers = cached.destroyers;
          p.frigates = cached.frigates;
          p.carriers = cached.carriers;
          p.submarines = cached.submarines;
          p.patrol = cached.patrol;
          p.auxiliaryVessels = cached.auxiliaryVessels;
          p.totalVessels = cached.totalVessels;
        }
      }
      console.log('[StrategicPosturePanel] Restored cached vessel counts');
    } catch { /* parse error */ }
  }

  public updatePostures(data: CachedTheaterPosture): void {
    if (!data || !data.postures?.length) {
      this.showNoData();
      return;
    }
    // Deep clone to avoid mutating cached data
    this.postures = data.postures.map((p) => ({
      ...p,
      byOperator: { ...p.byOperator },
    }));
    this.lastTimestamp = data.timestamp;
    this.isStale = data.stale || false;
    this.augmentWithVessels().then(() => {
      if (!this.element?.isConnected) return;
      this.updateBadges();
      this.render();
    });
  }

  private updateBadges(): void {
    const hasCritical = this.postures.some((p) => p.postureLevel === 'critical');
    const hasElevated = this.postures.some((p) => p.postureLevel === 'elevated');
    if (hasCritical) {
      this.setNewBadge(1, true);
    } else if (hasElevated) {
      this.setNewBadge(1, false);
    } else {
      this.clearNewBadge();
    }
  }

  public async refresh(): Promise<void> {
    return this.fetchAndRender();
  }

  private showNoData(): void {
    this.stopLoadingTimer();
    this.setContent(`
      <div class="posture-panel">
        <div class="posture-no-data">
          <div class="posture-no-data-icon pulse">📡</div>
          <div class="posture-no-data-title">${t('components.strategicPosture.acquiringData')}</div>
          <div class="posture-no-data-desc">
            ${t('components.strategicPosture.acquiringDesc')}
          </div>
          <div class="posture-data-sources">
            <div class="posture-source">
              <span class="posture-source-icon connecting">✈️</span>
              <span>${t('components.strategicPosture.openSkyAdsb')}</span>
            </div>
            <div class="posture-source">
              <span class="posture-source-icon waiting">🚢</span>
              <span>${t('components.strategicPosture.aisVesselStream')}</span>
            </div>
          </div>
          <button class="posture-retry-btn" data-panel-retry>↻ ${t('components.strategicPosture.retryNow')}</button>
        </div>
      </div>
    `);
    this.setRetryCallback(() => this.refresh());
  }

  private showFetchError(): void {
    this.stopLoadingTimer();
    this.setContent(`
      <div class="posture-panel">
        <div class="posture-no-data">
          <div class="posture-no-data-icon">⚠️</div>
          <div class="posture-no-data-title">${t('components.strategicPosture.feedRateLimited')}</div>
          <div class="posture-no-data-desc">
            ${t('components.strategicPosture.rateLimitedDesc')}
          </div>
          <div class="posture-error-hint">
            <strong>${t('components.strategicPosture.rateLimitedTip')}</strong>
          </div>
          <button class="posture-retry-btn" data-panel-retry>↻ ${t('components.strategicPosture.tryAgain')}</button>
        </div>
      </div>
    `);
    this.setRetryCallback(() => this.refresh());
  }

  private getPostureBadge(level: string): string {
    switch (level) {
      case 'critical':
        return `<span class="posture-badge posture-critical">${t('components.strategicPosture.badges.critical')}</span>`;
      case 'elevated':
        return `<span class="posture-badge posture-elevated">${t('components.strategicPosture.badges.elevated')}</span>`;
      default:
        return `<span class="posture-badge posture-normal">${t('components.strategicPosture.badges.normal')}</span>`;
    }
  }

  private getTrendIcon(trend: string, change: number): string {
    switch (trend) {
      case 'increasing':
        return `<span class="posture-trend trend-up">↗ +${change}%</span>`;
      case 'decreasing':
        return `<span class="posture-trend trend-down">↘ ${change}%</span>`;
      default:
        return `<span class="posture-trend trend-stable">→ ${t('components.strategicPosture.trendStable')}</span>`;
    }
  }

  private theaterDisplayName(p: TheaterPostureSummary): string {
    const key = `components.strategicPosture.theaters.${p.theaterId}`;
    const translated = t(key);
    return translated !== key ? translated : p.theaterName;
  }

  private isZh(): boolean {
    return getCurrentLanguage() === 'zh';
  }

  private localizeTheaterName(name: string): string {
    const map: Record<string, string> = {
      'Iran': '伊朗', 'IRAN': '伊朗',
      'Taiwan': '台湾', 'TAIWAN': '台湾',
      'Baltic': '波罗的海', 'BALTIC': '波罗的海',
      'Black Sea': '黑海', 'BLACK SEA': '黑海',
      'Korea': '朝鲜半岛', 'KOREA': '朝鲜半岛',
      'SCS': '南海',
      'E.Med': '东地中海', 'E.MED': '东地中海',
      'Gaza': '加沙', 'GAZA': '加沙',
      'Red Sea': '红海', 'RED SEA': '红海',
    };
    return this.isZh() ? (map[name] || name) : name;
  }

  private buildTheaterDetail(p: TheaterPostureSummary): string {
    const aircraft = p.totalAircraft || 0;
    const vessels = p.totalVessels || 0;
    const target = p.targetNation || (this.isZh() ? '未明确' : 'Unknown');
    if (this.isZh()) {
      const focus = this.localizeTheaterName(p.shortName || p.theaterName);
      const effectiveLevel = this.visualPostureLevel(p);
      const level: Record<string, string> = { critical: '危险', elevated: '升高', normal: '正常' };
      const strikeText = p.strikeCapable ? '具备持续打击/支援作战条件，需要重点观察加油机、预警机与战斗机组合是否继续增加。' : '尚未形成明显持续打击组合，但仍需观察侦察、运输和海上力量变化。';
      return `<div class="posture-detail-grid">
        <div><strong>态势判断：</strong>${focus}当前处于“${level[effectiveLevel] || effectiveLevel}”状态，观测到约 ${aircraft} 架军机与 ${vessels} 艘相关舰艇。</div>
        <div><strong>力量结构：</strong>战斗机 ${p.fighters || 0}、轰炸机 ${p.bombers || 0}、加油机 ${p.tankers || 0}、预警机 ${p.awacs || 0}、侦察机 ${p.reconnaissance || 0}、无人机 ${p.drones || 0}；航母 ${p.carriers || 0}、驱逐舰 ${p.destroyers || 0}、护卫舰 ${p.frigates || 0}、潜艇 ${p.submarines || 0}。</div>
        <div><strong>战略含义：</strong>${strikeText}</div>
        <div><strong>观察重点：</strong>目标/焦点：${escapeHtml(target)}；趋势：${p.trend || 'stable'}${typeof p.changePercent === 'number' ? `（${p.changePercent}%）` : ''}。若未来24—72小时内空中加油、预警和海军部署同步上升，说明战区压力正在累积。</div>
      </div>`;
    }
    const level: Record<string, string> = { critical: 'Critical', elevated: 'Elevated', normal: 'Normal' };
    return `<div class="posture-detail-grid">
      <div><strong>Assessment:</strong> ${escapeHtml(p.shortName || p.theaterName)} is currently ${level[p.postureLevel] || p.postureLevel}, with about ${aircraft} aircraft and ${vessels} naval vessels observed.</div>
      <div><strong>Force mix:</strong> ${p.fighters || 0} fighters, ${p.bombers || 0} bombers, ${p.tankers || 0} tankers, ${p.awacs || 0} AWACS, ${p.reconnaissance || 0} recon, ${p.drones || 0} drones; ${p.carriers || 0} carriers, ${p.destroyers || 0} destroyers, ${p.frigates || 0} frigates, ${p.submarines || 0} submarines.</div>
      <div><strong>Implication:</strong> ${p.strikeCapable ? 'Strike-capable support pattern detected; monitor tanker, AWACS and fighter clustering.' : 'No clear sustained strike package yet; monitor ISR, transport and naval changes.'}</div>
      <div><strong>Watch:</strong> Focus/target: ${escapeHtml(target)}; trend: ${p.trend || 'stable'}${typeof p.changePercent === 'number' ? ` (${p.changePercent}%)` : ''}.</div>
    </div>`;
  }

  private shouldShowAsAlert(p: TheaterPostureSummary): boolean {
    return p.postureLevel !== 'normal' || p.totalAircraft > 0 || p.totalVessels > 0 || !!p.targetNation;
  }

  private visualPostureLevel(p: TheaterPostureSummary): 'normal' | 'elevated' | 'critical' {
    if (!this.isZh()) return p.postureLevel;
    if (p.postureLevel !== 'normal') return p.postureLevel;
    return this.shouldShowAsAlert(p) ? 'critical' : 'normal';
  }

  private getVisualPostureBadge(p: TheaterPostureSummary): string {
    const level = this.visualPostureLevel(p);
    if (this.isZh() && level === 'critical') {
      return `<span class="posture-badge posture-critical">危险</span>`;
    }
    return this.getPostureBadge(level);
  }

  private renderTheater(p: TheaterPostureSummary): string {
    const isExpanded = this.isZh() ? this.shouldShowAsAlert(p) : p.postureLevel !== 'normal';
    const displayName = this.localizeTheaterName(this.theaterDisplayName(p));

    if (!isExpanded) {
      // Compact single-line view for normal theaters
      const chips: string[] = [];
      if (p.totalAircraft > 0) chips.push(`<span class="posture-chip air">✈️ ${p.totalAircraft}</span>`);
      if (p.totalVessels > 0) chips.push(`<span class="posture-chip naval">⚓ ${p.totalVessels}</span>`);

      return `
        <div class="posture-theater posture-compact" data-lat="${p.centerLat}" data-lon="${p.centerLon}" title="${t('components.strategicPosture.clickToView', { name: escapeHtml(displayName) })}">
          <span class="posture-name">${escapeHtml(this.localizeTheaterName(p.shortName))}</span>
          <div class="posture-chips">${chips.join('')}</div>
          ${this.getVisualPostureBadge(p)}
        </div>
        <details class="posture-theater-detail posture-theater-detail-compact">
          <summary>${this.isZh() ? '查看详细' : 'View details'}</summary>
          ${this.buildTheaterDetail(p)}
        </details>
      `;
    }

    // Build compact stat chips for expanded view
    const airChips: string[] = [];
    if (p.fighters > 0) airChips.push(`<span class="posture-stat" title="${t('components.strategicPosture.units.fighters')}">✈️ ${p.fighters}</span>`);
    if (p.tankers > 0) airChips.push(`<span class="posture-stat" title="${t('components.strategicPosture.units.tankers')}">⛽ ${p.tankers}</span>`);
    if (p.awacs > 0) airChips.push(`<span class="posture-stat" title="${t('components.strategicPosture.units.awacs')}">📡 ${p.awacs}</span>`);
    if (p.reconnaissance > 0) airChips.push(`<span class="posture-stat" title="${t('components.strategicPosture.units.recon')}">🔍 ${p.reconnaissance}</span>`);
    if (p.transport > 0) airChips.push(`<span class="posture-stat" title="${t('components.strategicPosture.units.transport')}">📦 ${p.transport}</span>`);
    if (p.bombers > 0) airChips.push(`<span class="posture-stat" title="${t('components.strategicPosture.units.bombers')}">💣 ${p.bombers}</span>`);
    if (p.drones > 0) airChips.push(`<span class="posture-stat" title="${t('components.strategicPosture.units.drones')}">🛸 ${p.drones}</span>`);
    // Fallback: show total aircraft if no typed breakdown available
    if (airChips.length === 0 && p.totalAircraft > 0) {
      airChips.push(`<span class="posture-stat" title="${t('components.strategicPosture.units.aircraft')}">✈️ ${p.totalAircraft}</span>`);
    }

    const navalChips: string[] = [];
    if (p.carriers > 0) navalChips.push(`<span class="posture-stat carrier" title="${t('components.strategicPosture.units.carriers')}">🚢 ${p.carriers}</span>`);
    if (p.destroyers > 0) navalChips.push(`<span class="posture-stat" title="${t('components.strategicPosture.units.destroyers')}">⚓ ${p.destroyers}</span>`);
    if (p.frigates > 0) navalChips.push(`<span class="posture-stat" title="${t('components.strategicPosture.units.frigates')}">🛥️ ${p.frigates}</span>`);
    if (p.submarines > 0) navalChips.push(`<span class="posture-stat" title="${t('components.strategicPosture.units.submarines')}">🦈 ${p.submarines}</span>`);
    if (p.patrol > 0) navalChips.push(`<span class="posture-stat" title="${t('components.strategicPosture.units.patrol')}">🚤 ${p.patrol}</span>`);
    if (p.auxiliaryVessels > 0) navalChips.push(`<span class="posture-stat" title="${t('components.strategicPosture.units.auxiliary')}">⚓ ${p.auxiliaryVessels}</span>`);
    // Fallback: show total vessels if no typed breakdown available
    if (navalChips.length === 0 && p.totalVessels > 0) {
      navalChips.push(`<span class="posture-stat" title="${t('components.strategicPosture.units.navalVessels')}">⚓ ${p.totalVessels}</span>`);
    }

    const hasAir = airChips.length > 0;
    const hasNaval = navalChips.length > 0;

    return `
      <div class="posture-theater posture-expanded ${this.visualPostureLevel(p)}" data-lat="${p.centerLat}" data-lon="${p.centerLon}" title="${t('components.strategicPosture.clickToViewMap')}">
        <div class="posture-theater-header">
          <span class="posture-name">${escapeHtml(displayName)}</span>
          ${this.getVisualPostureBadge(p)}
        </div>

        <div class="posture-forces">
          ${hasAir ? `<div class="posture-force-row"><span class="posture-domain">${this.isZh() ? '空域' : t('components.strategicPosture.domains.air')}</span><div class="posture-stats">${airChips.join('')}</div></div>` : ''}
          ${hasNaval ? `<div class="posture-force-row"><span class="posture-domain">${this.isZh() ? '海域' : t('components.strategicPosture.domains.sea')}</span><div class="posture-stats">${navalChips.join('')}</div></div>` : ''}
        </div>

        <div class="posture-footer">
          ${p.strikeCapable ? `<span class="posture-strike">⚡ ${t('components.strategicPosture.strike')}</span>` : ''}
          ${this.getTrendIcon(p.trend, p.changePercent)}
          ${p.targetNation ? `<span class="posture-focus">→ ${escapeHtml(this.localizeTheaterName(p.targetNation))}</span>` : ''}
          ${isDesktopRuntime() ? `<button class="posture-deduce-btn" title="${this.isZh() ? 'AI推演态势' : 'Deduce Situation with AI'}" style="background: none; border: none; cursor: pointer; opacity: 0.7; font-size: 1.1em; transition: opacity 0.2s; margin-left: auto;" data-theater='${escapeHtml(JSON.stringify(p))}'>\u{1F9E0}</button>` : ''}
        </div>
        <details class="posture-theater-detail">
          <summary>${this.isZh() ? '查看详细' : 'View details'}</summary>
          ${this.buildTheaterDetail(p)}
        </details>
      </div>
    `;
  }

  private render(): void {
    this.stopLoadingTimer();
    const sorted = [...this.postures].sort((a, b) => {
      const order: Record<string, number> = { critical: 0, elevated: 1, normal: 2 };
      return (order[this.visualPostureLevel(a)] ?? 2) - (order[this.visualPostureLevel(b)] ?? 2);
    });

    const updatedTime = this.lastTimestamp
      ? new Date(this.lastTimestamp).toLocaleTimeString()
      : new Date().toLocaleTimeString();

    const staleWarning = this.isStale
      ? `<div class="posture-stale-warning">⚠️ ${t('components.strategicPosture.staleWarning')}</div>`
      : '';

    const html = `
      <div class="posture-panel">
        ${staleWarning}

        <details class="posture-emoji-key">
          <summary>💡 ${this.isZh() ? '图标说明' : t('components.strategicPosture.emojiKeyLabel')}</summary>
          <div class="posture-emoji-key-body">
            <div class="posture-emoji-key-section">${this.isZh() ? '空中资产' : t('components.strategicPosture.emojiKeyAir')}</div>
            <div class="posture-emoji-key-item"><span>✈️</span><span>${t('components.strategicPosture.units.fighters')}</span></div>
            <div class="posture-emoji-key-item"><span>⛽</span><span>${t('components.strategicPosture.units.tankers')}</span></div>
            <div class="posture-emoji-key-item"><span>📡</span><span>${t('components.strategicPosture.units.awacs')}</span></div>
            <div class="posture-emoji-key-item"><span>🔍</span><span>${t('components.strategicPosture.units.recon')}</span></div>
            <div class="posture-emoji-key-item"><span>📦</span><span>${t('components.strategicPosture.units.transport')}</span></div>
            <div class="posture-emoji-key-item"><span>💣</span><span>${t('components.strategicPosture.units.bombers')}</span></div>
            <div class="posture-emoji-key-item"><span>🛸</span><span>${t('components.strategicPosture.units.drones')}</span></div>
            <div class="posture-emoji-key-section">${this.isZh() ? '海上资产' : t('components.strategicPosture.emojiKeyNaval')}</div>
            <div class="posture-emoji-key-item"><span>🚢</span><span>${t('components.strategicPosture.units.carriers')}</span></div>
            <div class="posture-emoji-key-item"><span>⚓</span><span>${t('components.strategicPosture.units.destroyers')}</span></div>
            <div class="posture-emoji-key-item"><span>🛥️</span><span>${t('components.strategicPosture.units.frigates')}</span></div>
            <div class="posture-emoji-key-item"><span>🦈</span><span>${t('components.strategicPosture.units.submarines')}</span></div>
            <div class="posture-emoji-key-item"><span>🚤</span><span>${t('components.strategicPosture.units.patrol')}</span></div>
            <div class="posture-emoji-key-item"><span>⚓</span><span>${t('components.strategicPosture.units.auxiliary')}</span></div>
          </div>
        </details>

        ${sorted.map((p) => this.renderTheater(p)).join('')}

        <div class="posture-footer">
          <span class="posture-updated">${this.isStale ? '⚠️ ' : ''}${t('components.strategicPosture.updated')} ${updatedTime}</span>
          <button class="posture-refresh-btn" title="${t('components.strategicPosture.refresh')}" aria-label="${t('components.strategicPosture.refresh')}">↻</button>
        </div>
      </div>
    `;

    this.setContent(html);
    this.attachEventListeners();
  }

  private attachEventListeners(): void {
    this.content.querySelector('.posture-refresh-btn')?.addEventListener('click', () => {
      this.refresh();
    });

    const theaters = this.content.querySelectorAll('.posture-theater');
    theaters.forEach((el) => {
      el.addEventListener('click', (e) => {
        // Prevent click if we clicked the deduce button specifically
        if ((e.target as HTMLElement).closest('.posture-deduce-btn')) {
          return;
        }

        const lat = parseFloat((el as HTMLElement).dataset.lat || '0');
        const lon = parseFloat((el as HTMLElement).dataset.lon || '0');
        console.log('[StrategicPosturePanel] Theater clicked:', {
          lat,
          lon,
          dataLat: (el as HTMLElement).dataset.lat,
          dataLon: (el as HTMLElement).dataset.lon,
          element: (el as HTMLElement).textContent?.slice(0, 30),
          hasHandler: !!this.onLocationClick,
        });
        if (this.onLocationClick && !Number.isNaN(lat) && !Number.isNaN(lon)) {
          console.log('[StrategicPosturePanel] Calling onLocationClick with:', lat, lon);
          this.onLocationClick(lat, lon);
        } else {
          console.warn('[StrategicPosturePanel] No handler or invalid coords!', {
            hasHandler: !!this.onLocationClick,
            lat,
            lon,
          });
        }
      });
    });

    const deduceBtns = this.content.querySelectorAll('.posture-deduce-btn');
    deduceBtns.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        try {
          const theaterDataStr = (btn as HTMLElement).dataset.theater;
          if (!theaterDataStr) return;

          const p = JSON.parse(theaterDataStr);
          const query = getCurrentLanguage() === 'zh'
            ? `请用中文详细推演 ${p.shortName} 战区当前军事态势的战略影响、升级风险、市场/航运外溢和未来24—72小时观察点。`
            : `What is the expected strategic impact of the current military posture in the ${p.shortName} theater?`;
          let geoContext = getCurrentLanguage() === 'zh'
            ? `战区：${p.shortName}（${p.theaterName}）。军事资产：${p.totalAircraft} 架军机、${p.totalVessels} 艘海军舰艇。戒备级别：${p.postureLevel}。资产细分：${p.fighters} 架战斗机、${p.bombers} 架轰炸机、${p.carriers} 艘航母、${p.submarines} 艘潜艇。焦点/目标：${p.targetNation || '未知'}。请输出中文，并给出详细分层判断。`
            : `Theater: ${p.shortName} (${p.theaterName}). Military Assets: ${p.totalAircraft} aircraft, ${p.totalVessels} naval vessels. Readiness Level: ${p.postureLevel}. Assets breakdown: ${p.fighters} fighters, ${p.bombers} bombers, ${p.carriers} carriers, ${p.submarines} submarines. Focus/Target: ${p.targetNation || 'Unknown'}.`;

          if (this.getLatestNews) {
            const newsCtx = buildNewsContext(this.getLatestNews);
            if (newsCtx) geoContext += `\n\n${newsCtx}`;
          }

          const detail: DeductContextDetail = { query, geoContext, autoSubmit: true };
          document.dispatchEvent(new CustomEvent('wm:deduct-context', { detail }));
        } catch (err) {
          console.error('[StrategicPosturePanel] Failed to dispatch deduction event', err);
        }
      });
    });
  }

  public setLocationClickHandler(handler: (lat: number, lon: number) => void): void {
    console.log('[StrategicPosturePanel] setLocationClickHandler called, handler:', typeof handler);
    this.onLocationClick = handler;
    // Verify it's stored
    console.log('[StrategicPosturePanel] Handler stored, onLocationClick now:', typeof this.onLocationClick);
  }

  public getPostures(): TheaterPostureSummary[] {
    return this.postures;
  }

  public override show(): void {
    const wasHidden = this.element.classList.contains('hidden');
    super.show();
    if (wasHidden) {
      void this.fetchAndRender();
    }
  }

  public destroy(): void {
    this.stopLoadingTimer();
    this.vesselTimeouts.forEach(t => clearTimeout(t));
    this.vesselTimeouts = [];
    super.destroy();
  }
}
