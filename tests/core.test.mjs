import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import {
  sha256HexPure,
  verifyLicenseCode,
  computeVolumeDb,
  detectPitchHz,
  analyzeCoupleVoiceMatch,
  mapVoicePeakToDice
} from '../docs/core-logic.js';

test('sha256HexPure matches Node native crypto SHA-256 exactly', () => {
  const cases = ['', 'VP9-8888-9999', 'VoicePartyClub_2026_OPC_Salt_v1#:VP9-ABCD-EFGH'];
  for (const s of cases) {
    const expected = crypto.createHash('sha256').update(s, 'utf8').digest('hex');
    assert.equal(sha256HexPure(s), expected);
  }
});

test('verifyLicenseCode accepts generated stock codes and rejects weak/forged codes', () => {
  assert.equal(verifyLicenseCode('VP9-8888-9999').ok, false);
  assert.equal(verifyLicenseCode('VP9-0000-0000').ok, false);
  assert.equal(verifyLicenseCode('INVALID').ok, false);

  const stockRaw = fs.readFileSync('/Users/wang/OPC/projects/voice-party-club/release/闲鱼自动发货卡密_200枚.txt', 'utf8');
  const firstRealCode = stockRaw.split('\n').find((line) => line.startsWith('VP9-'));
  assert.ok(firstRealCode, 'should have stock code');
  assert.equal(verifyLicenseCode(firstRealCode).ok, true);
  assert.equal(verifyLicenseCode(firstRealCode.toLowerCase().replace(/-/g, '')).ok, true);
});

test('computeVolumeDb maps silence to 30dB and loud wave to >80dB', () => {
  const silence = new Float32Array(1024);
  assert.equal(computeVolumeDb(silence), 30);

  const loud = new Float32Array(1024).fill(0.5);
  assert.ok(computeVolumeDb(loud) >= 85);
});

test('detectPitchHz accurately distinguishes 140Hz male bass vs 360Hz falsetto', () => {
  const sr = 44100;
  const makeSine = (hz) => {
    const arr = new Float32Array(2048);
    for (let i = 0; i < arr.length; i++) {
      arr[i] = 0.25 * Math.sin((2 * Math.PI * hz * i) / sr);
    }
    return arr;
  };

  const bassHz = detectPitchHz(makeSine(140), sr);
  assert.ok(Math.abs(bassHz - 140) <= 4, `expected ~140Hz, got ${bassHz}`);

  const falsettoHz = detectPitchHz(makeSine(360), sr);
  assert.ok(Math.abs(falsettoHz - 360) <= 8, `expected ~360Hz, got ${falsettoHz}`);
});

test('analyzeCoupleVoiceMatch produces deterministic high harmony for complementary voices', () => {
  const report = analyzeCoupleVoiceMatch(
    { avgPitch: 150, avgDb: 64, steadiness: 0.85 },
    { avgPitch: 235, avgDb: 60, steadiness: 0.88 }
  );
  assert.ok(report.score >= 92 && report.score <= 99.5);
  assert.ok(report.tagA.length > 0 && report.tagB.length > 0);
  assert.ok(report.icebreaker.length > 10);
});

test('mapVoicePeakToDice scales 1..6 steps smoothly above noise floor', () => {
  assert.equal(mapVoicePeakToDice(42, 38), 1);
  assert.equal(mapVoicePeakToDice(58, 38), 3);
  assert.equal(mapVoicePeakToDice(85, 38), 6);
});
