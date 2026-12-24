import type { Plugin } from 'vite';

const LAYER_ORDER = '@layer theme, vendor, legacy, base, components, utilities;\n';

function wrapWithLayer(code: string, layer: 'vendor' | 'legacy'): string {
  const charsetMatches: string[] = [];
  const stripped = code.replace(/@charset\s+[^;]+;/gi, match => {
    charsetMatches.push(match);
    return '';
  });
  const header = charsetMatches.length ? `${charsetMatches.join('\n')}\n` : '';
  return `${header}${LAYER_ORDER}@layer ${layer} {\n${stripped}\n}\n`;
}

/**
 * Wraps legacy CSS files in `@layer legacy` and Leaflet CSS in `@layer vendor`
 * so Tailwind v4 utilities always take precedence over unlayered element rules
 * during the incremental migration (Dot 1 -> Dot 6). Removed in Dot 7.
 */
export function legacyCssLayerPlugin(): Plugin {
  return {
    name: 'smarttravel-legacy-css-layer',
    enforce: 'pre',
    transform(code, id) {
      const cleanId = id.split('?', 1)[0].replace(/\\/g, '/');
      if (!cleanId.endsWith('.css')) return null;
      if (cleanId.includes('/@fontsource/')) return null;
      if (cleanId.endsWith('/src/shared/styles/theme.css')) return null;
      if (cleanId.includes('/leaflet/dist/leaflet.css') || cleanId.includes('/leaflet.markercluster/dist/')) {
        return { code: wrapWithLayer(code, 'vendor'), map: null };
      }
      if (/\/frontend\/src\/.*\.css$/i.test(cleanId)) {
        return { code: wrapWithLayer(code, 'legacy'), map: null };
      }
      return null;
    },
  };
}
