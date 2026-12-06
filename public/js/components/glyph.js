import { svg } from '../dom.js';

const shapes = {
  'field-notebook': [['rect', { x: 38, y: 8, width: 46, height: 64, rx: 3 }], ['path', { d: 'M48 8v64M58 24h18M58 34h18M58 44h18M58 54h10' }]],
  'ledger-notebook': [['rect', { x: 28, y: 8, width: 64, height: 64, rx: 3 }], ['path', { d: 'M40 8v64M50 22h32M50 32h32M50 42h32M50 52h32M50 62h20' }]],
  'sticky-slips': [['rect', { x: 36, y: 26, width: 38, height: 38 }], ['path', { d: 'M42 20h38v38M48 14h38v38' }]],
  'brass-pen': [['path', { d: 'M26 66l6-14L76 8l8 8-44 44zM32 52l8 8M70 14l8 8' }]],
  'steel-rollerball': [['path', { d: 'M24 68l4-10 46-46 8 8-46 46zM28 58l8 8M60 22l10 10M20 72l8-2' }]],
  'graphite-pencils': [['path', { d: 'M30 70L22 40h16zM60 70L52 40h16zM90 70L82 40h16zM22 40V12h16v28M52 40V12h16v28M82 40V12h16v28' }]],
  'felt-desk-mat': [['rect', { x: 12, y: 22, width: 96, height: 40, rx: 3 }], ['rect', { x: 18, y: 28, width: 84, height: 28, rx: 2, 'stroke-dasharray': '4 3' }]],
  'walnut-monitor-riser': [['rect', { x: 18, y: 20, width: 84, height: 12, rx: 2 }], ['path', { d: 'M26 32v28h12V32M82 32v28h12V32' }]],
  'cable-weights': [['circle', { cx: 32, cy: 40, r: 12 }], ['circle', { cx: 56, cy: 40, r: 12 }], ['circle', { cx: 80, cy: 40, r: 12 }], ['path', { d: 'M8 40h12M92 40h20' }]],
  'waxed-canvas-pouch': [['rect', { x: 20, y: 24, width: 80, height: 38, rx: 10 }], ['path', { d: 'M20 36h80M84 36v8' }]],
  'canvas-tote': [['path', { d: 'M30 28h60l6 42H24z' }], ['path', { d: 'M46 28C46 6 74 6 74 28' }]],
  'leather-card-sleeve': [['rect', { x: 34, y: 14, width: 52, height: 48, rx: 4 }], ['path', { d: 'M34 30h52M44 14v10M76 14v10' }]],
};

/** Line drawings stand in for photography; one per product, drawn in the ink colour. */
export function glyph(slug) {
  const drawing = shapes[slug] ?? shapes['field-notebook'];
  return svg(
    'svg',
    { viewBox: '0 0 120 80', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    drawing.map(([tag, attrs]) => svg(tag, attrs)),
  );
}
