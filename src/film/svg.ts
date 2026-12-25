import { EditError } from './check-value.ts';
import { formatColor, parseColor } from './color.ts';
import { formatPath, parsePath, pathBounds, transformPath, type Matrix, type Path } from './path.ts';

/** Turns an SVG picture into layers: every element becomes a shape that can move by itself. */
interface Element { tag: string; attributes: Record<string, string>; children: Element[]; text: string }

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const plain = (text: string) => text.replace(/&(#x?[\da-f]+|\w+);/gi, (all, name: string) => (name.startsWith('#') ? String.fromCodePoint(parseInt(name.slice(name[1] === 'x' ? 2 : 1), name[1] === 'x' ? 16 : 10) || 32) : ENTITIES[name] ?? all));

export function parseXml(source: string): Element {
  const root: Element = { tag: '', attributes: {}, children: [], text: '' };
  const open = [root];
  const token = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<\/\s*([\w:-]+)\s*>|<([\w:-]+)((?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (const m of source.matchAll(token)) {
    const top = open.at(-1)!;
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2]) { if (open.length > 1) open.pop(); }
    else if (m[3]) {
      const attributes = Object.fromEntries([...m[4]!.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((a) => [a[1]!, plain(a[2] ?? a[3] ?? '')]));
      const element: Element = { tag: m[3].replace(/^svg:/, ''), attributes, children: [], text: '' };
      top.children.push(element);
      if (!m[5]) open.push(element);
    } else if (m[6]) top.text += plain(m[6]);
  }
  return root;
}

const times = (a: Matrix, b: Matrix): Matrix => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];

function readTransform(text: string | undefined): Matrix {
  let m: Matrix = [1, 0, 0, 1, 0, 0];
  for (const [, name, list] of (text ?? '').matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const n = list!.split(/[\s,]+/).filter(Boolean).map(Number);
    const rad = ((n[0] ?? 0) * Math.PI) / 180;
    const step: Matrix = name === 'matrix' ? (n as Matrix) : name === 'translate' ? [1, 0, 0, 1, n[0] ?? 0, n[1] ?? 0] : name === 'scale' ? [n[0] ?? 1, 0, 0, n[1] ?? n[0] ?? 1, 0, 0]
      : name === 'rotate' ? times(times([1, 0, 0, 1, n[1] ?? 0, n[2] ?? 0], [Math.cos(rad), Math.sin(rad), -Math.sin(rad), Math.cos(rad), 0, 0]), [1, 0, 0, 1, -(n[1] ?? 0), -(n[2] ?? 0)])
        : name === 'skewX' ? [1, 0, Math.tan(rad), 1, 0, 0] : name === 'skewY' ? [1, Math.tan(rad), 0, 1, 0, 0] : [1, 0, 0, 1, 0, 0];
    m = times(m, step);
  }
  return m;
}

const INHERITED = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'fill-rule', 'fill-opacity', 'stroke-opacity', 'color'];
type Style = Record<string, string>;
const declarations = (text: string | undefined): Style => Object.fromEntries((text ?? '').split(';').map((d) => d.split(':').map((s) => s.trim())).filter((d) => d.length === 2 && d[0]) as Array<[string, string]>);

const NAMED: Record<string, string> = { red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', orange: '#ffa500', gray: '#808080', grey: '#808080', purple: '#800080', pink: '#ffc0cb', brown: '#a52a2a', navy: '#000080', teal: '#008080', gold: '#ffd700', silver: '#c0c0c0', maroon: '#800000', olive: '#808000', lime: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', tan: '#d2b48c', beige: '#f5f5dc', ivory: '#fffff0', coral: '#ff7f50', salmon: '#fa8072', crimson: '#dc143c', indigo: '#4b0082' };

export function layersFromSvg(source: string, given: Record<string, unknown>, name: (type: string, properties: Record<string, unknown>) => string, taken: { has(id: string): boolean } = new Set()): Record<string, unknown> {
  const svg = parseXml(source).children.find((e) => e.tag === 'svg');
  if (!svg) throw new EditError('This is not an SVG picture');
  const classes: Record<string, Style> = {};
  const byId = new Map<string, Element>();
  const scan = (e: Element) => {
    if (e.attributes.id) byId.set(e.attributes.id, e);
    if (e.tag === 'style') for (const [, selectors, body] of e.text.matchAll(/([^{}]+)\{([^}]*)\}/g)) for (const s of selectors!.split(',')) { const key = s.trim().replace(/^\./, ''); classes[key] = { ...classes[key], ...declarations(body) }; }
    e.children.forEach(scan);
  };
  scan(svg);
  const number = (e: Element, key: string, rest = 0) => { const n = parseFloat(e.attributes[key] ?? ''); return Number.isFinite(n) ? n : rest; };
  const view = svg.attributes.viewBox?.trim().split(/[\s,]+/).map(Number);
  const [vx, vy, vw, vh] = view?.length === 4 ? (view as [number, number, number, number]) : [0, 0, number(svg, 'width', 300), number(svg, 'height', 150)];
  const { id: wanted, type: _, svg: __, width, height, fit: ___, src: ____, ...rest } = given;
  const by = typeof width === 'number' ? width / vw : typeof height === 'number' ? height / vh : number(svg, 'width', vw) / vw;
  const id = typeof wanted === 'string' ? wanted : name('art', {});
  const used = new Set<string>([id]);
  const free = (name: string) => !used.has(name) && !taken.has(name);
  /** Parts keep the names they have in the SVG, unless another layer has one already. */
  const nameOf = (e: Element, kind: string) => { const own = (e.attributes.id ?? '').replace(/[^\w-]+/g, '_').replace(/^[^A-Za-z]+/, ''); const base = own && free(own) ? own : `${id}_${own || kind}`; let next = base; for (let n = 2; !free(next); n++) next = `${base}${n}`; used.add(next); return next; };
  let skipped = 0;

  const paint = (value: string | undefined, share: number, style: Style): unknown => {
    if (!value || value === 'none' || value === 'transparent') return '#00000000';
    const url = /^url\(\s*["']?#([^)"']+)["']?\s*\)/.exec(value)?.[1];
    if (url) {
      let g = byId.get(url);
      if (!g) return '#00000000';
      const linked = byId.get((g.attributes.href ?? g.attributes['xlink:href'] ?? '').slice(1));
      const stops = (g.children.some((c) => c.tag === 'stop') ? g : linked ?? g).children.filter((c) => c.tag === 'stop').slice(0, 8).map((s) => {
        const own = { ...s.attributes, ...declarations(s.attributes.style), ...(classes[s.attributes.class ?? ''] ?? {}) };
        const at = own.offset ?? '0';
        const c = parseColor(NAMED[own['stop-color'] ?? ''] ?? own['stop-color'] ?? '#000000') ?? [0, 0, 0, 1];
        return [Number((parseFloat(at) / (at.endsWith('%') ? 100 : 1)).toFixed(4)), formatColor([c[0], c[1], c[2], c[3] * Number(own['stop-opacity'] ?? 1) * share])];
      });
      if (stops.length < 2) return stops[0]?.[1] ?? '#00000000';
      if (g.tag === 'radialGradient') return { gradient: 'radial', x: 0.5, y: 0.5, radius: 0.5, stops };
      const share_ = (key: string, d: number) => { const v = g!.attributes[key] ?? linked?.attributes[key]; return v === undefined ? d : parseFloat(v) / (v.endsWith('%') ? 100 : 1); };
      const angle = (Math.atan2(share_('y2', 0) - share_('y1', 0), share_('x2', 1) - share_('x1', 0)) * 180) / Math.PI;
      return { gradient: 'linear', angle: Number(angle.toFixed(2)), stops };
    }
    const c = parseColor(value === 'currentColor' ? style.color ?? '#000000' : NAMED[value] ?? value);
    return c ? formatColor([c[0], c[1], c[2], c[3] * share]) : '#000000';
  };

  const outline = (e: Element): Path | null => {
    const n = (k: string) => number(e, k);
    switch (e.tag) {
      case 'path': return parsePath(e.attributes.d ?? '');
      case 'rect': { const [x, y, w, h] = [n('x'), n('y'), n('width'), n('height')]; const rx = Math.min(w / 2, number(e, 'rx', n('ry'))); const ry = Math.min(h / 2, number(e, 'ry', rx)); return w && h ? parsePath(rx ? `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z` : `M${x} ${y}h${w}v${h}h${-w}Z`) : []; }
      case 'circle': case 'ellipse': { const [cx, cy] = [n('cx'), n('cy')]; const [a, b] = e.tag === 'circle' ? [n('r'), n('r')] : [n('rx'), n('ry')]; return a && b ? parsePath(`M${cx} ${cy - b}A${a} ${b} 0 0 1 ${cx + a} ${cy}A${a} ${b} 0 0 1 ${cx} ${cy + b}A${a} ${b} 0 0 1 ${cx - a} ${cy}A${a} ${b} 0 0 1 ${cx} ${cy - b}Z`) : []; }
      case 'line': return parsePath(`M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}`);
      case 'polyline': case 'polygon': return parsePath(`M${(e.attributes.points ?? '').trim()}${e.tag === 'polygon' ? 'Z' : ''}`);
      default: return null;
    }
  };

  interface Made { layer: Record<string, unknown>; box: [number, number, number, number] }
  const round = (n: number) => Number(n.toFixed(2));
  const convert = (e: Element, matrix: Matrix, inherited: Style): Made | null => {
    if (['defs', 'style', 'title', 'desc', 'metadata', 'linearGradient', 'radialGradient', 'clipPath', 'mask', 'symbol', 'filter'].includes(e.tag)) return null;
    const own = { ...e.attributes, ...Object.assign({}, ...(e.attributes.class ?? '').split(/\s+/).map((c) => classes[c] ?? {})), ...(e.attributes.id ? classes[`#${e.attributes.id}`] ?? {} : {}), ...declarations(e.attributes.style) } as Style;
    if (own.display === 'none' || own.visibility === 'hidden') return null;
    const style: Style = { ...inherited };
    for (const key of INHERITED) if (own[key] !== undefined && own[key] !== 'inherit') style[key] = own[key]!;
    const m = times(matrix, readTransform(own.transform));
    const opacity = own.opacity === undefined ? 1 : Number(own.opacity);
    const shared = opacity < 1 ? { opacity } : {};
    if (e.tag === 'use') { const target = byId.get((own.href ?? own['xlink:href'] ?? '').slice(1)); return target ? convert({ ...target, tag: target.tag === 'symbol' ? 'g' : target.tag }, times(m, [1, 0, 0, 1, number(e, 'x'), number(e, 'y')]), style) : null; }
    if (['g', 'svg', 'a'].includes(e.tag)) {
      const inside = e.children.map((c) => convert(c, m, style)).filter((c) => c !== null);
      if (!inside.length) return null;
      if (inside.length === 1 && !e.attributes.id) return { ...inside[0]!, layer: { ...inside[0]!.layer, ...(opacity < 1 ? { opacity: opacity * ((inside[0]!.layer.opacity as number) ?? 1) } : {}) } };
      const box = inside.reduce((b, { box: c }) => [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[2]), Math.max(b[3], c[3])] as Made['box'], [Infinity, Infinity, -Infinity, -Infinity] as Made['box']);
      const [cx, cy] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
      return { box, layer: { id: nameOf(e, 'group'), type: 'group', x: round(cx), y: round(cy), ...shared, layers: inside.map(({ layer }) => ({ ...layer, x: round((layer.x as number) - cx), y: round((layer.y as number) - cy) })) } };
    }
    const path = outline(e);
    if (!path) { skipped++; return null; }
    if (!path.length) return null;
    const moved = transformPath(path, m);
    const box = pathBounds(moved);
    const [cx, cy] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    const line = parseFloat(style['stroke-width'] ?? '1') * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
    const stroke = e.tag === 'line' || style.stroke ? paint(style.stroke, Number(style['stroke-opacity'] ?? 1), style) : '#00000000';
    return {
      box: [...box],
      layer: {
        id: nameOf(e, e.tag), type: 'shape', shape: 'path', path: formatPath(transformPath(moved, [1, 0, 0, 1, -cx, -cy])), x: round(cx), y: round(cy),
        fill: e.tag === 'line' ? '#00000000' : paint(style.fill ?? '#000000', Number(style['fill-opacity'] ?? 1), style),
        ...(stroke !== '#00000000' && line > 0 ? { stroke, strokeWidth: round(line), cap: style['stroke-linecap'] ?? 'butt', join: ['round', 'miter', 'bevel'].includes(style['stroke-linejoin'] ?? '') ? style['stroke-linejoin'] : 'miter' } : {}),
        ...(style['fill-rule'] === 'evenodd' ? { rule: 'evenodd' } : {}), ...shared,
      },
    };
  };
  const toGroup: Matrix = [by, 0, 0, by, -(vx + vw / 2) * by, -(vy + vh / 2) * by];
  const layers = svg.children.map((e) => convert(e, toGroup, {})).filter((e) => e !== null).map((e) => e.layer);
  if (!layers.length) throw new EditError(`This SVG has no shapes that can become layers${skipped ? '. Text and pictures inside an SVG cannot; add them as layers of their own' : ''}`);
  return { id, type: 'group', ...rest, ...(skipped && !rest.note ? { note: `${skipped} text or picture elements of the SVG were left out` } : {}), layers };
}
