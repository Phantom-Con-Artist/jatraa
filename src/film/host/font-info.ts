import { brotliDecompressSync, inflateSync } from 'node:zlib';

export interface FontInfo { family: string; weight: string; style: string }

const TAGS = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill'];

/** The tables of a font file by name, whether it is packed as woff2, woff, or not at all. */
function tables(font: Buffer): (name: string) => Buffer | null {
  const kind = font.toString('latin1', 0, 4);
  if (kind === 'wOF2') {
    let at = 48;
    const number = () => { let n = 0; for (let i = 0; i < 5; i++) { const b = font[at++]!; n = n * 128 + (b & 127); if (!(b & 128)) break; } return n; };
    const list: Array<[string, number]> = [];
    for (let i = 0; i < font.readUInt16BE(12); i++) {
      const flags = font[at++]!;
      let tag = TAGS[flags & 63];
      if ((flags & 63) === 63) { tag = font.toString('latin1', at, at + 4); at += 4; }
      const whole = number();
      const changed = tag === 'glyf' || tag === 'loca' ? flags >> 6 === 0 : flags >> 6 !== 0;
      list.push([tag!, changed ? number() : whole]);
    }
    const data = brotliDecompressSync(font.subarray(at, at + font.readUInt32BE(20)));
    const places = new Map<string, Buffer>();
    let from = 0;
    for (const [tag, size] of list) { places.set(tag, data.subarray(from, from + size)); from += size; }
    return (name) => places.get(name) ?? null;
  }
  if (kind === 'wOFF') {
    return (name) => {
      for (let i = 0; i < font.readUInt16BE(12); i++) {
        const at = 44 + i * 20;
        if (font.toString('latin1', at, at + 4) !== name) continue;
        const [offset, packed, whole] = [font.readUInt32BE(at + 4), font.readUInt32BE(at + 8), font.readUInt32BE(at + 12)];
        const part = font.subarray(offset, offset + packed);
        return packed < whole ? inflateSync(part) : part;
      }
      return null;
    };
  }
  const start = kind === 'ttcf' ? font.readUInt32BE(12) : 0;
  return (name) => {
    for (let i = 0; i < font.readUInt16BE(start + 4); i++) {
      const at = start + 12 + i * 16;
      if (font.toString('latin1', at, at + 4) === name) return font.subarray(font.readUInt32BE(at + 8), font.readUInt32BE(at + 8) + font.readUInt32BE(at + 12));
    }
    return null;
  };
}

/** What a font file says about itself, for loading it under its own name. */
export function fontInfo(font: Buffer): FontInfo {
  const table = tables(font);
  const name = table('name');
  if (!name) throw new Error('this font has no name');
  const names = new Map<number, string>();
  for (let i = 0; i < name.readUInt16BE(2); i++) {
    const at = 6 + i * 12;
    const [platform, , language, id, size, offset] = [0, 2, 4, 6, 8, 10].map((k) => name.readUInt16BE(at + k)) as [number, number, number, number, number, number];
    const bytes = name.subarray(name.readUInt16BE(4) + offset, name.readUInt16BE(4) + offset + size);
    const text = platform === 1 ? bytes.toString('latin1') : Buffer.from(bytes).swap16().toString('utf16le');
    if (!names.has(id) || (platform === 3 && language === 0x409)) names.set(id, text);
  }
  const os2 = table('OS/2');
  const fvar = table('fvar');
  let weight = String(os2 ? os2.readUInt16BE(4) : 400);
  if (fvar) for (let i = 0; i < fvar.readUInt16BE(8); i++) { const at = fvar.readUInt16BE(4) + i * fvar.readUInt16BE(10); if (fvar.toString('latin1', at, at + 4) === 'wght') weight = `${Math.round(fvar.readInt32BE(at + 4) / 65536)} ${Math.round(fvar.readInt32BE(at + 12) / 65536)}`; }
  const slanted = os2 ? (os2.readUInt16BE(62) & 1) === 1 : /italic|oblique/i.test(names.get(17) ?? names.get(2) ?? '');
  return { family: names.get(16) ?? names.get(1) ?? 'Unnamed', weight, style: slanted ? 'italic' : 'normal' };
}
