/** One JSON line per event in logcat, tag ReactNativeJS. scripts/verify-emulator.ts reads them. */
export function log(event: string, data: object = {}) {
  console.log(`LCE ${JSON.stringify({ event, ...data })}`);
}
