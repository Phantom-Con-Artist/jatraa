import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

/**
 * Fetches the separate programs Jatraa works with into vendor/, each in the version it was tested
 * with and only if its checksum is right. Usage: node scripts/tools.ts [name …]
 */
interface Parcel { url: string; sha256: string }
interface Tool { about: string; version: string; parcels: Partial<Record<string, Parcel>>; /** Where a file of the parcel goes, or null to leave it out. */ place(path: string): string | null }

const PYPI = 'https://files.pythonhosted.org/packages/';
/** The packages were made for Python, but the programs in them run by themselves. */
const fromWheel = (inside: string, programs: string[]) => (path: string): string | null => {
  if (/\.dist-info\/licenses\/[^/]+$/.test(path)) return `licenses/${basename(path)}`;
  if (!path.startsWith(`${inside}/`)) return null;
  const own = path.slice(inside.length + 1);
  if (/^bin\/[^/]+$/.test(own)) return programs.includes(basename(own).replace(/\.exe$/, '')) || own.endsWith('.dll') ? own : null;
  return /^(lib\/)?lib[^/]+\.(so|dylib)[.\d]*$|^(lib\/)?[^/]+\.\d*[.\d]*dylib$|^(lib\/)?[^/]+\.dll$/.test(own) ? own : null;
};

const TOOLS: Record<string, Tool> = {
  ocio: {
    about: 'OpenColorIO: camera colour spaces, ACES views, LUTs', version: '2.6.0', place: fromWheel('PyOpenColorIO', ['ociobakelut', 'ociochecklut', 'ocioconvert']),
    parcels: {
      'linux-x64': { url: `${PYPI}da/9f/eff43cf566cf9107a4bbc88bdd4cd47d18b1821129c7f62357257b258069/opencolorio-2.6.0-cp313-cp313-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl`, sha256: '06d1375e3125045ae83cdb66bd83ab6d8f187ed243cde35a1417c6a3eb161901' },
      'linux-arm64': { url: `${PYPI}ae/7a/07da8ddc4b3b012f9c5f6bc363af0f6a48effddd516082a31def6ccd3beb/opencolorio-2.6.0-cp313-cp313-manylinux2014_aarch64.manylinux_2_17_aarch64.whl`, sha256: '69e08ecdd57f3eaaacd1007784b9f420f743143b01cb5b104baf682b8577940c' },
      'darwin-arm64': { url: `${PYPI}fe/65/f0b8ae047ac1a20508a5df5508ad8e59e691260aaf5aaa601111d71488a0/opencolorio-2.6.0-cp313-cp313-macosx_11_0_arm64.whl`, sha256: 'b9981290081e818860de7726aa2163e59e3ec24c125e69aa3102070cbb8595ca' },
      'darwin-x64': { url: `${PYPI}f3/fb/8c73a9eb5d1e7f2ab9d29b6fe003710c921042031a8081d72adba8fcac39/opencolorio-2.6.0-cp313-cp313-macosx_10_15_x86_64.whl`, sha256: '63100c633ad868e674ef9f69d3985345561744e052fc1229e5a6fd97351bf7f5' },
      'win32-x64': { url: `${PYPI}01/6e/c87279e5082f70740579e187904ab38e14baec768503d4fda90873d42d66/opencolorio-2.6.0-cp313-cp313-win_amd64.whl`, sha256: '9f389e858b7cb075a4fa6a0ab893b2cecd0267ac582d6d9992c755d69209a80c' },
    },
  },
  oiio: {
    about: 'OpenImageIO: EXR, DPX, TIFF and HDR pictures', version: '3.2.3.0', place: fromWheel('OpenImageIO', ['oiiotool', 'idiff']),
    parcels: {
      'linux-x64': { url: `${PYPI}15/81/c342979001c6fcbf598a61dc1838d89381279209d991e941e18d26985131/openimageio-3.2.3.0-cp313-cp313-manylinux_2_28_x86_64.whl`, sha256: '8ae287086aeb591553f2c5ec4d7f37585de22ed1672abc92a868f19a53f55f7c' },
      'linux-arm64': { url: `${PYPI}5d/84/e331e685d723f5102456eb92942a3e913ccf1ac416fd6accf4bf535afddc/openimageio-3.2.3.0-cp313-cp313-manylinux_2_28_aarch64.whl`, sha256: 'd00702ecf1c95d55636f72a0b1fbfc8734b588922592a8aed4fae9e43e13fba4' },
      'darwin-arm64': { url: `${PYPI}cb/c9/336ab7a3f3f53a8c7149d6fac6db617c65d0f693915101125de892e54597/openimageio-3.2.3.0-cp313-cp313-macosx_11_0_arm64.whl`, sha256: 'f17cfb8ccd33949ac8caf8416a5266167ecc67254eb243fca20abbbf9a09ac56' },
      'darwin-x64': { url: `${PYPI}9e/d0/f031dff4c4f274e0713e8dba4d09848e86c5b423fc643d005fe9693dbc22/openimageio-3.2.3.0-cp313-cp313-macosx_10_15_x86_64.whl`, sha256: '73e12d97d4122e9e426a94cce34719977a77ef706a5ce7d4d4bdf8a128170d49' },
      'win32-x64': { url: `${PYPI}9d/77/e5041529330a744d1419fa49659609f12410a8732de1464b09bf5f1ddb87/openimageio-3.2.3.0-cp313-cp313-win_amd64.whl`, sha256: 'd88f29485d0f8c6326d2a50c4df28b70379bd5bb5f493db29d17152f76093308' },
    },
  },
};

/** The files of a zip archive, which a wheel is. */
function* unzip(bytes: Buffer): Generator<{ path: string; body: () => Buffer }> {
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end < 0) throw new Error('This is not a zip file');
  let at = bytes.readUInt32LE(end + 16);
  for (let n = bytes.readUInt16LE(end + 10); n > 0; n--) {
    if (bytes.readUInt32LE(at) !== 0x02014b50) throw new Error('The zip file is damaged');
    const [method, packed, size, name, extra, comment, start] = [bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 20), bytes.readUInt32LE(at + 24), bytes.readUInt16LE(at + 28), bytes.readUInt16LE(at + 30), bytes.readUInt16LE(at + 32), bytes.readUInt32LE(at + 42)];
    const path = bytes.toString('utf8', at + 46, at + 46 + name);
    yield { path, body: () => {
      const data = start + 30 + bytes.readUInt16LE(start + 26) + bytes.readUInt16LE(start + 28);
      const body = bytes.subarray(data, data + packed);
      const out = method === 0 ? body : inflateRawSync(body);
      if (out.length !== size) throw new Error(`${path} came out wrong`);
      return out;
    } };
    at += 46 + name + extra + comment;
  }
}

const vendor = fileURLToPath(new URL('../vendor/', import.meta.url));
const system = `${process.platform}-${process.arch}`;

async function bring(name: string, { about, version, parcels, place }: Tool) {
  const home = join(vendor, name);
  const label = join(home, 'version.txt');
  if (existsSync(label) && readFileSync(label, 'utf8').trim() === version) { console.log(`${name} ${version} is here`); return; }
  const parcel = parcels[system];
  if (!parcel) { console.log(`${name}: there is no package for ${system}. Install it yourself: ${about}`); return; }
  process.stdout.write(`${name} ${version}: ${about} … `);
  const response = await fetch(parcel.url);
  if (!response.ok) throw new Error(`${parcel.url} answered ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const sum = createHash('sha256').update(bytes).digest('hex');
  if (sum !== parcel.sha256) throw new Error(`${name} has the wrong checksum ${sum}. Nothing was installed`);
  mkdirSync(vendor, { recursive: true });
  const work = mkdtempSync(join(vendor, `.${name}-`));
  let count = 0;
  for (const { path, body } of unzip(bytes)) {
    const target = place(path);
    if (!target || target.includes('..')) continue;
    const file = join(work, target);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, body());
    if (target.startsWith('bin/')) chmodSync(file, 0o755);
    count++;
  }
  writeFileSync(join(work, 'version.txt'), `${version}\n`);
  if (existsSync(home)) { const old = `${work}-old`; renameSync(home, old); renameSync(work, home); rmSync(old, { recursive: true, force: true }); } else renameSync(work, home);
  console.log(`${count} files, ${(bytes.length / 1e6).toFixed(1)} MB`);
}

const wanted = process.argv.slice(2);
for (const name of wanted) if (!TOOLS[name]) throw new Error(`There is no tool "${name}". There are ${Object.keys(TOOLS).join(', ')}`);
for (const [name, tool] of Object.entries(TOOLS)) if (!wanted.length || wanted.includes(name)) await bring(name, tool);
