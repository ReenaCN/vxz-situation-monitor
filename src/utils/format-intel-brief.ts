import { escapeHtml } from '@/utils/sanitize';

const SECTION_HEADERS = ['SITUATION NOW', 'WHAT THIS MEANS FOR', 'KEY RISKS', 'OUTLOOK', 'WATCH ITEMS'];
const ZH_SECTION_HEADER_MAP: Record<string, string> = {
  'SITUATION NOW': '当前态势',
  'WHAT THIS MEANS FOR': '对该国意味着什么',
  'KEY RISKS': '关键风险',
  'OUTLOOK': '未来展望',
  'WATCH ITEMS': '观察重点',
};

/**
 * Converts structured LLM intel brief text into HTML.
 * Handles the 5-section format (SITUATION NOW / WHAT THIS MEANS FOR / KEY RISKS / OUTLOOK / WATCH ITEMS).
 * Falls back gracefully to paragraph rendering for older prose-format responses.
 *
 * @param text         Raw brief text from LLM
 * @param citationOpts Optional citation link config for source references like [1], [2]
 */
export function formatIntelBrief(
  text: string,
  citationOpts?: { count: number; hrefPrefix: string },
  opts?: { lang?: string },
): string {
  const lang = opts?.lang ?? 'en';
  const escaped = escapeHtml(text);
  const lines = escaped.split('\n');
  const out: string[] = [];
  let inSection = false;

  for (const line of lines) {
    const trimmed = line.trim();
    const isHeader = SECTION_HEADERS.some(h => trimmed.toUpperCase().startsWith(h));

    if (isHeader) {
      if (inSection) out.push('</div>');
      const displayHeader = lang === 'zh'
        ? (Object.entries(ZH_SECTION_HEADER_MAP).find(([key]) => trimmed.toUpperCase().startsWith(key))?.[1] ?? trimmed)
        : trimmed;
      out.push(`<div class="brief-section"><div class="brief-section-header">${displayHeader}</div>`);
      inSection = true;
    } else if (trimmed.startsWith('•') || trimmed.startsWith('-')) {
      out.push(`<div class="brief-bullet">${trimmed.replace(/^[•-]\s*/, '')}</div>`);
    } else if (trimmed.startsWith('NEXT ')) {
      const colonIdx = trimmed.indexOf(':');
      if (colonIdx !== -1) {
        const label = trimmed.slice(0, colonIdx);
        const body = trimmed.slice(colonIdx + 1).trim();
        const zhLabel = lang === 'zh'
          ? label.replace('NEXT 24H', '未来24小时').replace('NEXT 48H', '未来48小时').replace('NEXT 72H', '未来72小时')
          : label;
        out.push(`<div class="brief-outlook-row"><strong class="brief-outlook-label">${zhLabel}:</strong> ${body}</div>`);
      } else {
        out.push(`<div class="brief-para">${trimmed}</div>`);
      }
    } else if (trimmed) {
      out.push(`<div class="brief-para">${trimmed.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')}</div>`);
    }
  }

  if (inSection) out.push('</div>');
  let html = out.join('') || `<p>${escaped.replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br>')}</p>`;

  if (citationOpts && citationOpts.count > 0) {
    const { count, hrefPrefix } = citationOpts;
    html = html.replace(/\[(\d{1,2})\]/g, (_match, numStr) => {
      const n = parseInt(numStr, 10);
      return n >= 1 && n <= count
        ? `<a href="${hrefPrefix}${n}" class="cb-citation">[${n}]</a>`
        : `[${numStr}]`;
    });
  }

  return html;
}
