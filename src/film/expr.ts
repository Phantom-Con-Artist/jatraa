import { canonicalEase, easeAt } from './ease.ts';

/**
 * The small language for values that follow a rule: sin(t * 2) * 20, title.x + 40,
 * value + wiggle(2, 6). It can only calculate, and always gives the same answer for the same time.
 */
export interface Env {
  /** Seconds since the layer began, and since the film began. */
  t: number; T: number;
  /** What the keys, or the plain value, say. */
  value: unknown;
  /** The part or copy being worked out, how many there are, and how much it is in range. */
  i: number; n: number; w: number;
  /** Another layer's property, or one of the film's values when id is null. */
  ref(id: string | null, name: string): unknown;
  /** The same place at another moment. */
  shift(seconds: number): Env;
  sound(id: string, what: string): number;
  /** Remembers work that depends on everything before this moment, such as a spring that follows something. */
  memory<T>(key: string, make: () => T): T;
}
type Node = (env: Env) => unknown;
export interface Expression { (env: Env): unknown; refs: string[] }

const SIGNS = 'ABCDEFGHJKLMNPRSTUVXYZ0123456789#%&/<>+=';
const clamp = (x: number, a = 0, b = 1) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), x));
const mod = (x: number, m: number) => (m ? ((x % m) + m) % m : 0);

/** 0 to 1, the same for the same numbers on every computer. */
export function rand(...parts: number[]): number {
  let h = 0x9e3779b9;
  for (const part of parts) {
    const whole = Math.floor(part);
    h = Math.imul(h ^ (whole | 0), 0x85ebca6b);
    h = Math.imul(h ^ Math.round((part - whole) * 1e6) ^ (h >>> 13), 0xc2b2ae35);
    h ^= h >>> 16;
  }
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Smooth and random, -1 to 1. */
export function noise(x: number, seed = 0): number {
  const cell = Math.floor(x);
  const r = x - cell;
  const s = r * r * r * (r * (r * 6 - 15) + 10);
  const a = rand(cell, seed) * 2 - 1;
  return a + (rand(cell + 1, seed) * 2 - 1 - a) * s;
}

/** Hand-like movement: slow drift with smaller, faster movement on top. */
export const wiggle = (seconds: number, hz: number, amount: number, seed = 0) => (amount * (noise(seconds * hz, seed) + noise(seconds * hz * 2.03, seed + 17) * 0.5 + noise(seconds * hz * 4.01, seed + 31) * 0.25)) / 1.25;

const num = (value: unknown): number => (typeof value === 'number' ? value : typeof value === 'boolean' ? Number(value) : Number(value) || 0);
const math = (f: (...n: number[]) => number): ((args: Node[]) => Node) => (args) => (env) => f(...args.map((a) => num(a(env))));

const STEP = 1 / 240;
/** A spring tied to a moving point. It is worked out in small equal steps from the start, so any moment can be asked for in any order. */
function follow(target: Node, hz: Node, damping: Node, key: string): Node {
  return (env) => {
    const states = env.memory(`follow:${key}:${env.i}`, () => ({ x: [num(target(env.shift(-env.T)))], v: [0], g: [] as number[] }));
    const omega = 2 * Math.PI * Math.max(0.01, num(hz(env)));
    const zeta = Math.max(0, num(damping(env)));
    const last = Math.max(0, env.T / STEP);
    const goal = (n: number) => (states.g[n] ??= num(target(env.shift(n * STEP - env.T))));
    while (states.x.length <= last + 1) {
      const n = states.x.length - 1;
      // Two half steps keep stiff springs steady.
      let [x, v] = [states.x[n]!, states.v[n]!];
      for (const part of [0.25, 0.75]) { const g = goal(n) + (goal(n + 1) - goal(n)) * part; v += (omega * omega * (g - x) - 2 * zeta * omega * v) * (STEP / 2); x += v * (STEP / 2); }
      states.x.push(x);
      states.v.push(v);
    }
    const at = Math.floor(last);
    return states.x[at]! + (states.x[at + 1]! - states.x[at]!) * (last - at);
  };
}

const text = (node: Node, env: Env) => String(node(env));
const softly = (a: number, b: number, x: number) => { const p = clamp((x - a) / (b - a || 1e-9)); return p * p * (3 - 2 * p); };
const FUNCTIONS: Record<string, { args: [number, number]; about: string; make(args: Node[], source: string): Node }> = {
  ...Object.fromEntries(([
    ['sin', Math.sin, 1], ['cos', Math.cos, 1], ['tan', Math.tan, 1], ['atan2', Math.atan2, 2], ['abs', Math.abs, 1], ['floor', Math.floor, 1], ['ceil', Math.ceil, 1], ['round', Math.round, 1],
    ['sqrt', (x: number) => Math.sqrt(Math.max(0, x)), 1], ['pow', (a: number, b: number) => a ** b, 2], ['exp', Math.exp, 1], ['log', (x: number) => Math.log(Math.max(1e-12, x)), 1], ['sign', Math.sign, 1], ['hypot', Math.hypot, 2], ['mod', mod, 2],
    ['mix', (a: number, b: number, p: number) => a + (b - a) * p, 3], ['pingpong', (x: number, m: number) => m - Math.abs(mod(x, 2 * m) - m), 2],
  ] as Array<[string, (...n: number[]) => number, number]>).map(([name, f, count]) => [name, { args: [count, count], about: '', make: math(f) }])),
  min: { args: [1, 9], about: '', make: math(Math.min) },
  max: { args: [1, 9], about: '', make: math(Math.max) },
  clamp: { args: [1, 3], about: 'clamp(x, low, high)', make: math(clamp) },
  smoothstep: { args: [3, 3], about: '', make: math(softly) },
  smooth: { args: [3, 3], about: 'smooth(from, to, x) rises softly from 0 to 1; smoothstep is the same', make: math(softly) },
  map: { args: [5, 6], about: 'map(x, a, b, c, d, ease) moves x from a..b to c..d', make: (args) => (env) => { const [x, a, b, c, d] = args.slice(0, 5).map((n) => num(n(env))) as [number, number, number, number, number]; const p = clamp((x - a) / (b - a || 1e-9)); return c + (d - c) * easeAt(args[5] ? canonicalEase(text(args[5], env)) ?? 'linear' : 'linear', p); } },
  ease: { args: [2, 2], about: "ease('expo.out', x)", make: ([name, x]) => (env) => easeAt(canonicalEase(text(name!, env)) ?? 'linear', clamp(num(x!(env)))) },
  rand: { args: [1, 3], about: 'rand(seed), 0 to 1', make: math(rand) },
  noise: { args: [1, 2], about: 'noise(x, seed), smooth, -1 to 1', make: math(noise) },
  wiggle: { args: [2, 3], about: 'wiggle(times per second, amount, seed)', make: (args) => (env) => wiggle(env.T, num(args[0]!(env)), num(args[1]!(env)), args[2] ? num(args[2](env)) : 0) },
  at: { args: [2, 2], about: 'at(ball.x, -0.1) is ball.x a tenth of a second ago', make: ([what, seconds]) => (env) => what!(env.shift(num(seconds!(env)))) },
  follow: { args: [1, 3], about: 'follow(ball.x, 2.5, 0.5) trails behind on a spring: turns per second, damping', make: ([what, hz, damping], source) => follow(what!, hz ?? (() => 2.5), damping ?? (() => 0.5), source) },
  level: { args: [1, 2], about: "level('music', 'low') is how loud a sound is now, 0 to 1; low, mid, high or all", make: ([id, band]) => (env) => env.sound(text(id!, env), band ? text(band, env) : 'all') },
  beat: { args: [1, 2], about: "beat('music') jumps to 1 on each beat and falls to 0", make: ([id, fall]) => (env) => env.sound(text(id!, env), `beat:${fall ? num(fall(env)) : 0.25}`) },
  fixed: { args: [2, 2], about: 'fixed(x, 1) writes one decimal', make: ([x, d]) => (env) => num(x!(env)).toFixed(clamp(Math.round(num(d!(env))), 0, 9)) },
  comma: { args: [1, 1], about: 'comma(12500) writes 12,500', make: ([x]) => (env) => Math.round(num(x!(env))).toLocaleString('en-US') },
  scramble: { args: [2, 3], about: "scramble('LAUNCH', t / 0.8) shows random signs that turn into the words from the left as the number goes from 0 to 1", make: ([word, share, seed]) => (env) => {
    const [whole, p, start] = [text(word!, env), num(share!(env)), seed ? num(seed(env)) : 0];
    const tick = Math.floor(env.t * 15 + 1e-6); // changes too fast to read, slow enough to see
    return [...whole].map((c, i) => { const at = (i + 0.6) / Math.max(1, whole.length); return /\s/.test(c) || p >= at ? c : p < at - 0.45 ? '' : SIGNS[Math.floor(rand(i, tick, start) * SIGNS.length)]!; }).join('');
  } },
  pad: { args: [2, 2], about: 'pad(7, 2) writes 07', make: ([x, n]) => (env) => String(Math.round(num(x!(env)))).padStart(num(n!(env)), '0') },
};

export const FUNCTION_NOTES = Object.values(FUNCTIONS).map((f) => f.about).filter(Boolean);

const TOKEN = /\s*(?:(\d+\.?\d*(?:e[-+]?\d+)?|\.\d+)|([$A-Za-z_][\w$]*(?:\.[A-Za-z_][\w]*)*)|'([^']*)'|"([^"]*)"|(\*\*|[<>=!]=|&&|\|\||[-+*/%^()<>?:,!]))/y;
type Token = { kind: 'number' | 'name' | 'text' | 'sign'; text: string; at: number } | { kind: 'end'; text: ''; at: number };

function tokens(source: string): Token[] {
  const found: Token[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.length) {
    const at = TOKEN.lastIndex;
    const m = TOKEN.exec(source);
    if (!m) { if (!source.slice(at).trim()) break; throw new Error(`"${source.slice(at).trim()[0]}" is not expected here: ${source}`); }
    if (m[1] !== undefined) found.push({ kind: 'number', text: m[1], at });
    else if (m[2] !== undefined) found.push({ kind: 'name', text: m[2], at });
    else if (m[3] !== undefined || m[4] !== undefined) found.push({ kind: 'text', text: m[3] ?? m[4]!, at });
    else found.push({ kind: 'sign', text: m[5]!, at });
  }
  return [...found, { kind: 'end', text: '', at: source.length }];
}

const BINARY: Array<Record<string, (a: number, b: number) => number | boolean>> = [
  { '||': (a, b) => !!a || !!b }, { '&&': (a, b) => !!a && !!b }, { '==': (a, b) => a === b, '!=': (a, b) => a !== b },
  { '<': (a, b) => a < b, '>': (a, b) => a > b, '<=': (a, b) => a <= b, '>=': (a, b) => a >= b },
  { '+': (a, b) => a + b, '-': (a, b) => a - b }, { '*': (a, b) => a * b, '/': (a, b) => (b ? a / b : 0), '%': mod },
];

const known = new Map<string, Expression>();

/** Reads an expression. Throws an error that says what is wrong with it. */
export function compile(source: string): Expression {
  const cached = known.get(source);
  if (cached) return cached;
  const list = tokens(source);
  const refs = new Set<string>();
  let i = 0;
  const is = (text: string) => list[i]!.kind === 'sign' && list[i]!.text === text;
  const take = (text: string) => { if (!is(text)) throw new Error(`${list[i]!.kind === 'end' ? 'The end' : `"${list[i]!.text}"`} came where "${text}" was expected: ${source}`); i++; };

  const binary = (level: number): Node => {
    if (level === BINARY.length) return unary();
    let left = binary(level + 1);
    for (;;) {
      const token = list[i]!;
      const operate = token.kind === 'sign' ? BINARY[level]![token.text] : undefined;
      if (!operate) return left;
      i++;
      const [a, b] = [left, binary(level + 1)];
      left = (env) => operate(num(a(env)), num(b(env)));
    }
  };
  const unary = (): Node => {
    if (is('-')) { i++; const a = unary(); return (env) => -num(a(env)); }
    if (is('+')) { i++; return unary(); }
    if (is('!')) { i++; const a = unary(); return (env) => !num(a(env)); }
    const base = atom();
    if (is('^') || is('**')) { i++; const power = unary(); return (env) => num(base(env)) ** num(power(env)); }
    return base;
  };
  const ternary = (): Node => {
    const test = binary(0);
    if (!is('?')) return test;
    i++;
    const yes = ternary();
    take(':');
    const no = ternary();
    return (env) => (num(test(env)) ? yes(env) : no(env));
  };
  const atom = (): Node => {
    const token = list[i++]!;
    if (token.kind === 'number') { const n = Number(token.text); return () => n; }
    if (token.kind === 'text') return () => token.text;
    if (token.kind === 'sign' && token.text === '(') { const inner = ternary(); take(')'); return inner; }
    if (token.kind !== 'name') throw new Error(`${token.kind === 'end' ? 'It ends too early' : `"${token.text}" is not expected here`}: ${source}`);
    const name = token.text;
    if (is('(')) {
      const made = Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name]! : null;
      if (!made) throw new Error(`There is no function ${name}. Known: ${Object.keys(FUNCTIONS).join(', ')}`);
      const from = token.at;
      i++;
      const args: Node[] = [];
      while (!is(')')) { args.push(ternary()); if (!is(')')) take(','); }
      take(')');
      if (args.length < made.args[0] || args.length > made.args[1]) throw new Error(`${name} takes ${made.args[0] === made.args[1] ? made.args[0] : `${made.args[0]} to ${made.args[1]}`} values, not ${args.length}: ${source}`);
      return made.make(args, `${source}#${from}`);
    }
    switch (name) {
      case 't': return (env) => env.t;
      case 'T': return (env) => env.T;
      case 'value': return (env) => env.value;
      case 'i': return (env) => env.i;
      case 'n': return (env) => env.n;
      case 'w': return (env) => env.w;
      case 'pi': return () => Math.PI;
      case 'tau': return () => 2 * Math.PI;
      case 'true': return () => 1;
      case 'false': return () => 0;
    }
    if (name.startsWith('$')) { refs.add(name); const value = name.slice(1); return (env) => env.ref(null, value); }
    const dot = name.indexOf('.');
    if (dot > 0) { refs.add(name); const [id, property] = [name.slice(0, dot), name.slice(dot + 1)]; return (env) => env.ref(id, property); }
    refs.add(`$${name}`); // a film value by its plain name
    return (env) => env.ref(null, name);
  };

  const root = ternary();
  if (list[i]!.kind !== 'end') throw new Error(`"${list[i]!.text}" is not expected here: ${source}`);
  const expression: Expression = Object.assign((env: Env) => root(env), { refs: [...refs] });
  known.set(source, expression);
  return expression;
}

/** The same rule for something that begins so many seconds later: its t counts on from there. A rule that has been moved before gets a new number instead of one more. */
export function laterRule(source: string, seconds: number): string {
  if (Math.abs(seconds) < 1e-6) return source;
  let list: Token[];
  try { list = tokens(source); } catch { return source; }
  const sign = (i: number, ...texts: string[]) => list[i]?.kind === 'sign' && texts.includes(list[i]!.text);
  const start = ({ at }: Token) => at + /^\s*/.exec(source.slice(at))![0].length;
  let [made, done] = ['', 0];
  for (const [i, token] of list.entries()) {
    if (token.kind !== 'name' || token.text !== 't' || sign(i + 1, '(')) continue;
    const known = sign(i - 1, '(', ',') && sign(i + 1, '+', '-') && list[i + 2]!.kind === 'number' && sign(i + 3, ')', ',');
    const by = Number((seconds + (known ? Number(list[i + 2]!.text) * (sign(i + 1, '-') ? -1 : 1) : 0)).toFixed(6));
    const words = by ? `t ${by < 0 ? '-' : '+'} ${Math.abs(by)}` : 't';
    made += source.slice(done, start(token)) + (known || !by ? words : `(${words})`);
    done = known ? start(list[i + 2]!) + list[i + 2]!.text.length : start(token) + 1;
  }
  return made + source.slice(done);
}
/** The same for text with rules in it. */
export const laterText = (template: string, seconds: number): string => template.replace(/\{([^{}]+)\}/g, (_, source: string) => `{${laterRule(source, seconds)}}`);

/** Text with {expressions} in it. */
export function fillIn(template: string, env: Env): string {
  return template.includes('{') ? template.replace(/\{([^{}]+)\}/g, (_, source: string) => { const v = compile(source)(env); return typeof v === 'number' ? String(Number(v.toFixed(3))) : String(v); }) : template;
}
