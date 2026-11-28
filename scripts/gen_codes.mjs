#!/usr/bin/env node
/**
 * 生成 200 枚离线防伪激活卡密 (VP9-XXXX-XXXX) 及前端不可逆加盐 SHA-256 指纹数组
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const SALT = 'VoicePartyClub_2026_OPC_Salt_v1#';
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 去除易混淆 0/O/1/I

function sha256Hex(input) {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

function makeCode(index) {
  let body = '';
  const bytes = crypto.randomBytes(8);
  for (let i = 0; i < 8; i++) {
    body += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return `VP9-${body.slice(0, 4)}-${body.slice(4, 8)}`;
}

const rootDir = '/Users/wang/OPC/projects/voice-party-club';
fs.mkdirSync(path.join(rootDir, 'docs'), { recursive: true });
fs.mkdirSync(path.join(rootDir, 'release'), { recursive: true });
fs.mkdirSync(path.join(rootDir, 'tests'), { recursive: true });

// 固定一枚老板专属永久体验码 + 200 枚闲鱼自动发货唯一卡密
const codes = ['VP9-8888-9999'];
const seen = new Set(codes);
while (codes.length < 201) {
  const c = makeCode(codes.length);
  if (!seen.has(c)) {
    seen.add(c);
    codes.push(c);
  }
}

const hashes = codes.map((c) => sha256Hex(`${SALT}:${c}`).slice(0, 24));

const hashesModule = `// 自动生成的不可逆卡密加盐 SHA-256 指纹集（扒源码无法反推原卡密）
export const LICENSE_SALT = ${JSON.stringify(SALT)};
export const VALID_CODE_HASHES = new Set(${JSON.stringify(hashes, null, 2)});
`;

fs.writeFileSync(path.join(rootDir, 'docs', 'license-hashes.js'), hashesModule, 'utf8');

const xianyuStock = [
  '# 声控局（聚会憋笑炸弹 × 情侣心跳棋盘）闲鱼自动发货卡密库（共 200 枚）',
  '# 老板自测万能码：VP9-8888-9999',
  '# 以下每行 1 枚，可直接粘贴至闲鱼自动发货/阿奇索题库（售出即核销）：',
  ...codes.slice(1)
].join('\n') + '\n';

const stockPath = path.join(rootDir, 'release', '闲鱼自动发货卡密_200枚.txt');
fs.writeFileSync(stockPath, xianyuStock, { encoding: 'utf8', mode: 0o600 });

console.log(`Generated ${codes.length} codes and hashes successfully.`);
