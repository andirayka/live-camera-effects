// The demo, on a release build. Needs a booted emulator WITH AN EMULATED BACK CAMERA, Maestro, and
// an APK from `npm run build:apk`. Writes docs/evidence and docs/screenshots.
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  adb, APP, cameraClients, cameraCount, clearLog, difference, entries, find, launch, nodes, pullRaw, screenshot, tap, waitAndTap, waitFor,
} from './device.ts';
import type { Box, Entry, Node } from './device.ts';

const APK = process.env.APK ?? 'android/app/build/outputs/apk/release/app-release.apk';
const LOG = 'docs/evidence/verify-emulator.log';
/** Of 255 per colour channel. The photo is a JPEG at camera resolution, scaled up to the screen. */
const PHOTO_TOLERANCE = 2;
/** For the worst 60 pixel square. Scaling up blurs sharp edges, which gives up to about 14; a shift of 5 pixels gives over 20. */
const TILE_TOLERANCE = 18;

mkdirSync('docs/evidence', { recursive: true });
mkdirSync('docs/screenshots', { recursive: true });
mkdirSync('.verify', { recursive: true });
writeFileSync(LOG, '');
const log = (line: string) => {
  console.log(line);
  appendFileSync(LOG, line + '\n');
};
const results: Record<string, unknown> = {};
const save = (name: string, picture: Buffer = screenshot()) => writeFileSync(`docs/screenshots/${name}.png`, picture);

const lastScreen = () => entries('screen').at(-1)?.is as string | undefined;
const toScreen = (name: string) => waitFor(`the app to report "${name}"`, () => lastScreen() === name);

/** Waits for two counter readings at least `ms` of camera time apart, taken from now on. */
async function measure(ms: number) {
  const known = entries('stats').length;
  const pair = await waitFor(`${ms} ms of frames`, () => {
    const fresh = entries('stats').slice(known);
    const first = fresh[0];
    const last = fresh.at(-1);
    return first && last && last.sensorMs - first.sensorMs >= ms ? { fresh, first, last } : undefined;
  }, 30_000);
  const { fresh, first, last } = pair;
  const seconds = (last.sensorMs - first.sensorMs) / 1000;
  const delays = fresh.map((entry) => entry.delayMs as number);
  return {
    shownPerSecond: (last.shown - first.shown) / seconds,
    droppedPerSecond: (last.dropped - first.dropped) / seconds,
    // A busy emulator shows single frames anywhere from 20 to 200 ms late.
    delayMs: delays.reduce((sum, delay) => sum + delay, 0) / delays.length,
    leastDelayMs: Math.min(...delays),
    budgetMs: last.budgetMs as number,
  };
}

async function permission() {
  log('\n1. permission refused, refused permanently, then allowed in the settings');
  launch();
  await toScreen('askPermission');
  save('1-ask');
  await waitAndTap('ask-action');
  await waitAndTap('permission_deny_button');
  await waitFor('the question again', () => find('ask-action'));
  assert.equal(lastScreen(), 'askPermission', 'after one refusal the app may ask again');
  await waitAndTap('ask-action');
  await waitAndTap('permission_deny_and_dont_ask_again_button');
  await toScreen('openSettings');
  assert.ok(find('settings-action'));
  assert.deepEqual(cameraClients().filter((p) => p === APP), []);
  save('2-settings');
  adb('shell', 'pm', 'grant', APP, 'android.permission.CAMERA');
  adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
  await sleep(1000);
  launch();
  await toScreen('running');
  await waitFor('Android to list the app as a camera client', () => cameraClients().includes(APP));
  log('  PASS asked twice, then pointed to the settings, then opened the camera after the grant');
}

/** Blocks JavaScript once and returns what the UI thread counted, with two screenshots from inside the block. */
async function block(buttons: Node[]) {
  const known = entries('block').length;
  tap(find('block', buttons));
  // Pictures for about 3 seconds, each with its own times. Only those from inside the block count.
  const shots = adb('shell', 'for i in 1 2 3 4 5 6 7 8 9; do f=/data/local/tmp/lce-$i.raw; s=$(date +%s%3N); screencap $f; echo $f $s $(date +%s%3N); sleep 0.25; done')
    .trim().split('\n').map((line) => line.trim().split(' ')).map(([file, from, to]) => ({ file: file!, from: Number(from), to: Number(to) }));
  const report = await waitFor('the block report', () => entries('block')[known]);
  const start = report.at - report.blockedMs;
  const inside = shots.filter((s) => s.from >= start && s.to <= report.at);
  assert.ok(inside.length >= 2, `only ${inside.length} of ${shots.length} screenshots fell inside the block; the emulator may be too slow`);
  const pictures = [pullRaw(inside[0]!.file), pullRaw(inside.at(-1)!.file)] as const;
  adb('shell', 'rm /data/local/tmp/lce-*.raw');
  return { report, pictures };
}

/** The app logs twice a second from JavaScript. A blocked thread leaves a hole in that log. */
function assertJavaScriptStopped(report: Entry) {
  const during = entries('stats').filter((e) => e.at > report.at - report.blockedMs && e.at < report.at - 50);
  assert.equal(during.length, 0, 'JavaScript wrote to the log during the block, so it was not blocked');
  assert.ok(report.blockedMs >= 2000);
}

const frameRate = (r: Entry) => ((r.frames - 1) / (r.lastSensorMs - r.firstSensorMs)) * 1000;

async function blocking() {
  log('\n2. JavaScript blocked for 2 seconds');
  const buttons = nodes();
  const panel = find('panel', buttons).box;
  // Below the counters and the banner, above the buttons: only the camera picture.
  const picture: Box = { left: 0, right: panel.right, top: Math.round(panel.top * 0.55), bottom: panel.top };
  const before = await measure(3000);
  assert.ok(before.shownPerSecond > 3, `only ${before.shownPerSecond.toFixed(1)} frames a second before the block`);
  log(`  before: ${before.shownPerSecond.toFixed(1)} frames shown a second (emulator)`);

  const modes: Record<string, object> = {};
  for (const [driver, naive] of [['driver-react', true], ['driver-worklet', false]] as const) {
    tap(find(driver, buttons));
    await sleep(1500);
    const { report, pictures } = await block(buttons);
    assert.equal(report.naive, naive);
    assertJavaScriptStopped(report);
    const span = report.lastSensorMs - report.firstSensorMs;
    assert.ok(span > 1600, `frames came during only ${span.toFixed(0)} ms of the block`);
    assert.ok(frameRate(report) > before.shownPerSecond * 0.7, `the preview slowed to ${frameRate(report).toFixed(1)} a second`);
    const changed = difference(pictures[0], pictures[1], picture).mean;
    if (naive) {
      assert.ok(report.effectMoves <= 1, `React state must not move the effect while blocked, it moved ${report.effectMoves} times`);
    } else {
      assert.ok(report.effectMoves >= (report.frames - 1) * 0.9, `the effect moved in only ${report.effectMoves} of ${report.frames} frames`);
      assert.ok(changed > 1, `two screenshots from the block are the same (difference ${changed.toFixed(2)})`);
    }
    const { javascript, camera, ui } = report.threads;
    assert.equal(new Set([javascript, camera, ui]).size, 3, 'JavaScript, camera and UI must be three threads');
    modes[driver] = { frames: report.frames, effectMoves: report.effectMoves, perSecond: frameRate(report), screenshotDifference: changed, threads: report.threads };
    save(`3-block-${naive ? 'react-state' : 'ui-thread'}`, pictures[1]);
    log(`  PASS ${naive ? 'React state' : 'UI thread'}: ${report.frames} frames shown, the effect moved ${report.effectMoves} times`);
  }
  const after = await measure(3000);
  assert.ok(after.shownPerSecond > before.shownPerSecond * 0.7);
  log(`  after: ${after.shownPerSecond.toFixed(1)} frames shown a second (emulator)`);
  results.block = { before, modes, after };
}

async function backpressure() {
  log('\n3. every frame takes 100 ms longer than the camera allows');
  const slow = find('slow');
  const normal = await measure(3000);
  tap(slow);
  await waitFor('slow readings', () => entries('stats').at(-1)?.slow === true);
  await sleep(1000);
  const early = await measure(3000);
  // Compared with `normal`, because a slow emulator drops most frames even without the extra work.
  assert.ok(early.leastDelayMs > normal.leastDelayMs + 30, `the extra work must delay every frame: at least ${normal.leastDelayMs}, then ${early.leastDelayMs} ms`);
  // The extra work comes after the mailbox, so a queue there would fall seconds behind and drop nothing.
  assert.ok(early.delayMs < 500, `frames are ${early.delayMs} ms late, so they are waiting in a queue`);
  assert.ok(early.shownPerSecond < normal.shownPerSecond * 0.9, 'fewer frames can be shown');
  assert.ok(early.droppedPerSecond > normal.droppedPerSecond + 1, 'the surplus must be dropped');
  const later = await measure(5000);
  save('4-slow');
  assert.ok(later.delayMs < 500 && later.delayMs < early.delayMs + 200, `delay grew from ${early.delayMs} to ${later.delayMs} ms`);
  tap(slow);
  await waitFor('normal readings', () => entries('stats').at(-1)?.slow === false);
  await sleep(1000);
  const recovered = await measure(3000);
  assert.ok(recovered.shownPerSecond > normal.shownPerSecond * 0.7);
  results.backpressure = { normal, early, later, recovered };
  log(`  PASS dropped ${early.droppedPerSecond.toFixed(1)} a second, delay stayed at ${later.delayMs.toFixed(0)} ms, then recovered`);
}

async function photo(name: string, effect: number) {
  const known = entries('photo').length;
  const all = nodes();
  tap(find(`effect-${effect}`, all));
  await sleep(700);
  tap(find('shutter', all));
  const saved = await waitFor('the saved photo', () => entries('photo')[known]);
  assert.ok(saved.bytes > 1000, `the app reported a file of ${saved.bytes} bytes`);
  const review = await waitFor('the review buttons', () => {
    const now = nodes();
    return now.some((n) => n.id === 'show-file') ? now : undefined;
  });
  await sleep(500);
  const held = screenshot();
  tap(find('show-file', review));
  await waitFor('the file on screen', () => find('saved-file'));
  await sleep(1000);
  const file = screenshot();

  const preview = find('preview', review).box;
  const panel = find('panel', review).box;
  const [width, height] = [preview.right - preview.left, preview.bottom - preview.top];
  assert.ok(Math.abs(saved.width - (saved.height * width) / height) <= 1, 'the photo must have the shape of the preview');
  const landscape = width > height;
  // Everything but the status bar and the buttons.
  const area: Box = {
    left: 0, top: Math.round(height * (landscape ? 0.12 : 0.06)),
    right: landscape ? panel.left : width, bottom: landscape ? Math.round(height * 0.94) : panel.top,
  };
  const { mean: match, worstTile } = difference(held, file, area);
  const mirrored = difference(held, file, area, true).mean;
  assert.ok(match <= PHOTO_TOLERANCE, `photo and preview differ by ${match.toFixed(2)} of 255 on average`);
  assert.ok(worstTile <= TILE_TOLERANCE, `photo and preview differ by ${worstTile.toFixed(2)} of 255 in one place`);
  // Without this, a flat grey picture would pass as well.
  assert.ok(mirrored > PHOTO_TOLERANCE, `the scene is too symmetric to prove anything: mirrored it differs by ${mirrored.toFixed(2)}`);
  save(`5-photo-${name}`, file);
  log(`  PASS ${name}: ${saved.width}x${saved.height}, difference ${match.toFixed(2)} (mirrored ${mirrored.toFixed(2)}), limit ${PHOTO_TOLERANCE} of 255; worst tile ${worstTile.toFixed(2)}, limit ${TILE_TOLERANCE}`);
  tap(find('close-photo', review));
  await measure(1000); // the preview must move again
  return { width: saved.width, height: saved.height, match, worstTile, mirrored };
}

async function photos() {
  log('\n4. the saved file against the preview, both read from the screen');
  const found: Record<string, object> = {};
  for (const [effect, name] of ['thermal', 'edge-glow', 'lens'].entries()) found[name] = await photo(name, effect);
  adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0');
  adb('shell', 'settings', 'put', 'system', 'user_rotation', '1');
  await sleep(3000);
  found['landscape'] = await photo('landscape', 1);
  adb('shell', 'settings', 'put', 'system', 'user_rotation', '0');
  await sleep(3000);
  if (nodes().some((n) => n.id === 'flip')) {
    await waitAndTap('flip');
    await measure(1000);
    found['front'] = await photo('front', 1);
    await waitAndTap('flip');
    await measure(1000);
  } else {
    log('  NOT TESTED: this emulator has no front camera, so mirroring is covered by unit tests only');
  }
  results.photos = found;
}

async function lifecycle() {
  log('\n5. background, and a camera used by another app');
  const last = entries('stats').at(-1)!;
  adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
  await waitFor('the app to give the camera back', () => !cameraClients().includes(APP));
  log('  PASS in the background Android no longer lists the app as a camera client');

  adb('shell', 'am', 'start', '-W', '-a', 'android.media.action.STILL_IMAGE_CAMERA');
  const other = await waitFor('another app to open the camera', () => cameraClients().find((p) => p !== APP));
  launch();
  await toScreen('running');
  await waitFor('the camera to come back', () => cameraClients().includes(APP));
  const back = await measure(2000);
  assert.ok(back.shownPerSecond > 3);
  const now = entries('stats').at(-1)!;
  const away = (now.sensorMs - last.sensorMs) / now.budgetMs;
  assert.ok(now.dropped - last.dropped < away / 2, 'the time away must not be counted as dropped frames');
  log(`  PASS ${other} used the camera in between; the preview came back at ${back.shownPerSecond.toFixed(1)} a second (emulator)`);
  results.lifecycle = { other, back };
}

async function run() {
  const prop = (name: string) => adb('shell', 'getprop', name).trim();
  const version = (name: string) => JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf8')).version;
  const packages = ['expo', 'react-native', 'react-native-vision-camera', '@shopify/react-native-skia', 'react-native-worklets', 'react-native-reanimated'];
  results.environment = {
    date: new Date().toISOString(),
    device: `${prop('ro.product.model')} (emulator: ${prop('ro.kernel.qemu') === '1'})`,
    screen: adb('shell', 'wm', 'size').trim(),
    apiLevel: Number(prop('ro.build.version.sdk')),
    build: 'release APK, arm64-v8a',
    versions: Object.fromEntries(packages.map((n) => [n, version(n)])),
  };
  log(JSON.stringify(results.environment));
  assert.ok(cameraCount() > 0, 'This emulator has no camera. Its AVD needs hw.camera.back = emulated or virtualscene.');
  adb('install', '-r', APK);
  adb('shell', 'pm', 'clear', APP);
  adb('logcat', '-G', '4M');
  clearLog();

  await permission();
  await blocking();
  await backpressure();
  await photos();
  await lifecycle();
  const failures = entries('camera').filter((e) => e.is === 'failed');
  assert.deepEqual(failures, [], 'the app reported a camera failure');
  log('\nALL CHECKS PASSED');
}

const rotation = ['accelerometer_rotation', 'user_rotation'].map((key) => [key, adb('shell', 'settings', 'get', 'system', key).trim()] as const);
try {
  await run();
  writeFileSync('docs/evidence/verify-results.json', JSON.stringify(results, null, 2) + '\n');
} catch (error) {
  log(`FAILED: ${(error as Error).stack}`);
  try {
    writeFileSync('.verify/failure.png', screenshot());
    writeFileSync('.verify/logcat.txt', adb('logcat', '-d'));
  } catch { /* the device is gone; the first error is the one that matters */ }
  process.exitCode = 1;
} finally {
  for (const [key, value] of rotation) if (value !== 'null') adb('shell', 'settings', 'put', 'system', key, value);
  if (!process.env.KEEP_APP) adb('uninstall', APP);
}
