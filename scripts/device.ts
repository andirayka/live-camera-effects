// What the emulator check needs from adb and Maestro.
import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { PNG } from 'pngjs';

export const APP = 'com.andirayka.livecameraeffects';
const DEVICE = process.env.DEVICE ?? process.env.ANDROID_SERIAL ?? 'emulator-5554';
const BIG = 64 * 1024 * 1024;

export const adb = (...args: string[]) =>
  execFileSync('adb', ['-s', DEVICE, ...args], { encoding: 'utf8', maxBuffer: BIG, stdio: ['ignore', 'pipe', 'pipe'] });
export const screenshot = () => execFileSync('adb', ['-s', DEVICE, 'exec-out', 'screencap', '-p'], { maxBuffer: BIG });
/** Reads what `screencap` writes without -p: 16 bytes of header, then RGBA. Much faster on the device than PNG. */
export function pullRaw(path: string) {
  const raw = pull(path);
  const picture = new PNG({ width: raw.readUInt32LE(0), height: raw.readUInt32LE(4) });
  raw.copy(picture.data, 0, 16);
  return PNG.sync.write(picture);
}
export const pull = (path: string) => execFileSync('adb', ['-s', DEVICE, 'exec-out', 'cat', path], { maxBuffer: BIG });
export const launch = () => adb('shell', 'am', 'start', '-W', '-n', `${APP}/.MainActivity`);

export async function waitFor<T>(what: string, probe: () => T | undefined | false | null, ms = 20_000): Promise<T> {
  const end = Date.now() + ms;
  let last = '';
  for (;;) {
    try {
      const found = probe();
      if (found) return found;
    } catch (error) {
      last = `: ${(error as Error).message}`;
    }
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}${last}`);
    await sleep(300);
  }
}

// ---- the screen ----

export type Box = { left: number; top: number; right: number; bottom: number };
export type Node = { id: string; text: string; box: Box };

const box = (bounds: string): Box => {
  const [left, top, right, bottom] = bounds.match(/-?\d+/g)!.map(Number);
  return { left: left!, top: top!, right: right!, bottom: bottom! };
};

/**
 * Everything on screen. uiautomator gives up while the counters keep changing, so this uses
 * Maestro's reader, which does not wait for a still screen.
 */
export function nodes(): Node[] {
  const output = execFileSync('maestro', ['--device', DEVICE, 'hierarchy'], { encoding: 'utf8', maxBuffer: BIG, stdio: ['ignore', 'pipe', 'pipe'] });
  const found: Node[] = [];
  type Raw = { attributes?: Record<string, string>; children?: Raw[] };
  const visit = (node: Raw) => {
    const a = node.attributes ?? {};
    if (a.bounds) found.push({ id: a['resource-id'] ?? '', text: a.text || a.accessibilityText || '', box: box(a.bounds) });
    node.children?.forEach(visit);
  };
  visit(JSON.parse(output.slice(output.indexOf('{'))) as Raw);
  return found;
}

export function find(id: string, all = nodes()): Node {
  const node = all.find((n) => n.id === id || n.id.endsWith(`:id/${id}`));
  if (!node) throw new Error(`no "${id}" on screen; found ${all.map((n) => n.id).filter(Boolean).join(', ')}`);
  return node;
}

export function tap({ box: b }: Node) {
  adb('shell', 'input', 'tap', String(Math.round((b.left + b.right) / 2)), String(Math.round((b.top + b.bottom) / 2)));
}

export const waitAndTap = async (id: string) => tap(await waitFor(id, () => find(id)));

// ---- the app's log ----

export type Entry = { at: number; event: string; [key: string]: any };

/** The app's JSON lines since the last clearLog(), with the device's clock in ms. */
export function entries(event?: string): Entry[] {
  return adb('logcat', '-d', '-v', 'epoch', '-s', 'ReactNativeJS:V').split('\n').flatMap((line) => {
    const match = line.match(/^\s*(\d+\.\d+).*?LCE (\{.*\})/);
    if (!match) return [];
    const entry = { ...JSON.parse(match[2]!), at: Number(match[1]) * 1000 } as Entry;
    return !event || entry.event === event ? [entry] : [];
  });
}
export const clearLog = () => adb('logcat', '-c');

// ---- the camera service ----

/** Packages that hold a camera open now, according to Android and not according to the app. */
export function cameraClients(): string[] {
  const dump = adb('shell', 'dumpsys', 'media.camera');
  const active = dump.match(/Active Camera Clients:\s*\[([\s\S]*?)\n\s*\]/)?.[1] ?? dump.match(/Active Camera Clients:([\s\S]*?)Allowed user/)?.[1];
  if (active === undefined) throw new Error('could not read the active camera clients');
  return [...active.matchAll(/Client Package Name: ([\w.]+)/g)].map((m) => m[1]!);
}
export const cameraCount = () => Number(adb('shell', 'dumpsys', 'media.camera').match(/Number of camera devices: (\d+)/)?.[1] ?? 0);

// ---- pictures ----

const TILE = 60;
/** What is left over at the end belongs to the last full tile: a sliver of two pixels proves nothing. */
const tileOf = (at: number, from: number, to: number) => Math.min(Math.floor((at - from) / TILE), Math.max(0, Math.floor((to - from) / TILE) - 1));

/**
 * Mean difference per colour channel, 0 to 255, inside `area`, and the same for its worst square of
 * 60 pixels, where a local fault is not averaged away. `flip` compares with a mirror image.
 */
export function difference(a: Buffer, b: Buffer, area: Box, flip = false): { mean: number; worstTile: number } {
  const [p, q] = [PNG.sync.read(a), PNG.sync.read(b)];
  if (p.width !== q.width || p.height !== q.height) throw new Error('the pictures differ in size');
  const tiles = new Map<string, { total: number; count: number }>();
  for (let y = area.top; y < area.bottom; y += 2) {
    for (let x = area.left; x < area.right; x += 2) {
      const i = (y * p.width + x) * 4;
      const j = (y * q.width + (flip ? area.left + area.right - 1 - x : x)) * 4;
      const key = `${tileOf(x, area.left, area.right)},${tileOf(y, area.top, area.bottom)}`;
      const tile = tiles.get(key) ?? { total: 0, count: 0 };
      for (let c = 0; c < 3; c++) tile.total += Math.abs(p.data[i + c]! - q.data[j + c]!);
      tile.count += 3;
      tiles.set(key, tile);
    }
  }
  const all = [...tiles.values()];
  const sum = (key: 'total' | 'count') => all.reduce((n, tile) => n + tile[key], 0);
  return { mean: sum('total') / sum('count'), worstTile: Math.max(...all.map((t) => t.total / t.count)) };
}
