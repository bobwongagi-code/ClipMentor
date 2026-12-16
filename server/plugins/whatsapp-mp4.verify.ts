import assert from 'node:assert/strict';
import { fitWhatsappBudget, whatsappVideoBitrate, WHATSAPP_TARGET_BYTES } from './whatsapp-mp4';

assert.equal(whatsappVideoBitrate(60), 3_946_000);
assert.equal(whatsappVideoBitrate(120), 1_909_000);
assert.throws(() => whatsappVideoBitrate(0));
const calls: number[] = [];
assert.equal(await fitWhatsappBudget(120, async bitrate => {
  calls.push(bitrate);
  return calls.length === 1 ? 31_700_000 : WHATSAPP_TARGET_BYTES;
}), WHATSAPP_TARGET_BYTES);
assert.deepEqual(calls, [1_909_000, 1_813_550]);
assert.equal(await fitWhatsappBudget(60, async () => WHATSAPP_TARGET_BYTES), WHATSAPP_TARGET_BYTES);
let attempts = 0;
await assert.rejects(fitWhatsappBudget(60, async () => { attempts++; return 32_000_001; }), /32 MB/);
assert.equal(attempts, 2);
const verified = 30_670_506;
const targets: number[] = [];
assert.equal(await fitWhatsappBudget(120, async bitrate => {
  targets.push(bitrate);
  return targets.length === 1 ? verified + 1 : verified;
}, verified), verified);
assert.deepEqual(targets, [whatsappVideoBitrate(120,verified), Math.floor(whatsappVideoBitrate(120,verified)*.95)]);
await assert.rejects(fitWhatsappBudget(120, async () => verified + 1, verified), /review_url_size_unverified/);
console.log('WhatsApp MP4 budget passed');
