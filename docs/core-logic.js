/**
 * 纯函数核心逻辑：声学分析（RMS分贝、自相关基频音高、声纹匹配计算）与离线卡密 SHA-256 校验
 * 同时支持浏览器 ES Module 与 Node 自动化单测调用
 */
import { LICENSE_SALT, VALID_CODE_HASHES } from './license-hashes.js';

/**
 * 纯 JS SHA-256 实现（兼容 HTTP 局域网手机访问、file:// 与 Node 环境，不依赖必须在 HTTPS 下运行的 crypto.subtle）
 */
export function sha256HexPure(ascii) {
  const rightRotate = (value, amount) => (value >>> amount) | (value << (32 - amount));
  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  let result = '';

  const words = [];
  const utf8 = unescape(encodeURIComponent(ascii));
  const asciiBitLength = utf8.length * 8;

  let hash = [];
  const k = [];
  let primeCounter = 0;

  const isComposite = {};
  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) {
        isComposite[i] = candidate;
      }
      hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
    }
  }

  let str = utf8 + '\x80';
  while ((str.length % 64) - 56) str += '\x00';
  for (let i = 0; i < str.length; i++) {
    const j = str.charCodeAt(i);
    words[i >> 2] |= j << (((3 - i) % 4) * 8);
  }
  words[words.length] = (asciiBitLength / maxWord) | 0;
  words[words.length] = asciiBitLength;

  for (let j = 0; j < words.length; ) {
    const w = words.slice(j, (j += 16));
    const oldHash = hash.slice(0);

    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const a = hash[0];
      const e = hash[4];
      const temp1 =
        hash[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0);
      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));

      hash = [(temp1 + temp2) | 0].concat(hash);
      hash[4] = (hash[4] + temp1) | 0;
      hash.pop();
    }

    for (let i = 0; i < 8; i++) {
      hash[i] = (hash[i] + oldHash[i]) | 0;
    }
  }

  for (let i = 0; i < 8; i++) {
    for (let j = 3; j + 1; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? '0' : '') + b.toString(16);
    }
  }
  return result;
}

export function normalizeCode(raw) {
  const cleaned = String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (cleaned.length === 11 && cleaned.startsWith('VP9')) {
    return `VP9-${cleaned.slice(3, 7)}-${cleaned.slice(7, 11)}`;
  }
  return String(raw || '').trim().toUpperCase();
}

export function verifyLicenseCode(rawCode) {
  const formatted = normalizeCode(rawCode);
  if (!/^VP9-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(formatted)) {
    return { ok: false, formatted, reason: '格式应为 VP9-XXXX-XXXX' };
  }
  const digest = sha256HexPure(`${LICENSE_SALT}:${formatted}`).slice(0, 24);
  if (VALID_CODE_HASHES.has(digest)) {
    return { ok: true, formatted };
  }
  return { ok: false, formatted, reason: '卡密无效或输入有误，请核对后重试' };
}

/**
 * 计算时域波形的伪声压级分贝 (30dB ~ 100dB 映射，贴合日常体验直觉)
 */
export function computeVolumeDb(floatTimeDomain) {
  if (!floatTimeDomain || floatTimeDomain.length === 0) return 30;
  let sumSq = 0;
  for (let i = 0; i < floatTimeDomain.length; i++) {
    const v = floatTimeDomain[i];
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / floatTimeDomain.length);
  if (rms < 0.0005) return 30;
  const rawDb = 20 * Math.log10(rms); // -66 ~ 0 dBFS
  const mapped = Math.round(98 + rawDb * 1.05);
  return Math.max(30, Math.min(100, mapped));
}

/**
 * 自相关算法 (Autocorrelation) 实时提取人声基频 Hz (80Hz ~ 850Hz)
 * 无效噪音或静音返回 0
 */
export function detectPitchHz(buf, sampleRate = 44100) {
  if (!buf || buf.length < 512) return 0;
  let sumSq = 0;
  for (let i = 0; i < buf.length; i++) sumSq += buf[i] * buf[i];
  const rms = Math.sqrt(sumSq / buf.length);
  if (rms < 0.012) return 0; // 声音太轻不计音高，防止底噪乱飘

  const minLag = Math.floor(sampleRate / 850);
  const maxLag = Math.min(buf.length - 2, Math.floor(sampleRate / 75));

  // 裁剪首尾低于阈值的区段提高精度
  let r1 = 0;
  let r2 = buf.length - 1;
  const thres = 0.2 * rms;
  for (let i = 0; i < buf.length / 2; i++) {
    if (Math.abs(buf[i]) > thres) {
      r1 = i;
      break;
    }
  }
  for (let i = 1; i < buf.length / 2; i++) {
    if (Math.abs(buf[buf.length - i]) > thres) {
      r2 = buf.length - i;
      break;
    }
  }
  const trimmed = buf.slice(r1, r2);
  if (trimmed.length <= maxLag) return 0;

  let bestLag = -1;
  let bestCorr = 0;
  const zeroLag = trimmed.reduce((acc, v) => acc + v * v, 0) || 1;

  // 先跳过初始下降段
  let foundDip = false;
  let prevCorr = 1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    for (let i = 0; i < trimmed.length - lag; i++) {
      corr += trimmed[i] * trimmed[i + lag];
    }
    const normCorr = corr / zeroLag;
    if (!foundDip && normCorr < prevCorr && normCorr < 0.5) {
      foundDip = true;
    }
    if (foundDip && normCorr > bestCorr && normCorr > 0.52) {
      bestCorr = normCorr;
      bestLag = lag;
    }
    prevCorr = normCorr;
  }

  if (bestLag <= 0) return 0;
  const hz = Math.round(sampleRate / bestLag);
  if (hz < 75 || hz > 850) return 0;
  return hz;
}

/**
 * 根据双人 3 秒声纹特征计算 CP 声线鉴定结果（确定性声学特征映射，绝不瞎掷纯随机数糊弄）
 */
export function analyzeCoupleVoiceMatch(sampleA, sampleB) {
  const pitchA = sampleA.avgPitch || 175;
  const pitchB = sampleB.avgPitch || 235;
  const energyA = sampleA.avgDb || 62;
  const energyB = sampleB.avgDb || 58;
  const steadinessA = sampleA.steadiness ?? 0.78;
  const steadinessB = sampleB.steadiness ?? 0.82;

  const describeVoice = (pitch, db) => {
    if (pitch < 145) return db > 66 ? '侵略感低音炮' : '微醺大提琴低音';
    if (pitch < 195) return db > 66 ? '阳光少年感朗音' : '温柔晚风暖嗓';
    if (pitch < 255) return db > 66 ? '元气气泡水清音' : '清冷月光质感音';
    return db > 66 ? '高甜多巴胺夹子音' : '奶呼呼耳畔棉花糖音';
  };

  const tagA = describeVoice(pitchA, energyA);
  const tagB = describeVoice(pitchB, energyB);

  // 频率差在 45~115Hz（男女经典互补五度/八度）或同频共振 (<20Hz) 时得分最高
  const diffHz = Math.abs(pitchA - pitchB);
  let harmonyScore = 84;
  if (diffHz >= 40 && diffHz <= 130) {
    harmonyScore = 91 + (1 - Math.abs(diffHz - 78) / 78) * 6.8;
  } else if (diffHz < 25) {
    harmonyScore = 89 + (25 - diffHz) * 0.25;
  } else {
    harmonyScore = 85 + ((diffHz % 11) * 0.7);
  }
  const energyBalance = Math.max(0, 3.2 - Math.abs(energyA - energyB) * 0.12);
  const steadyBonus = ((steadinessA + steadinessB) / 2) * 1.8;
  const finalScore = Math.min(99.4, Math.max(82.5, Number((harmonyScore + energyBalance * 0.4 + steadyBonus * 0.5).toFixed(1))));

  const verdicts = [
    {
      min: 94,
      title: '天选声线锁死 · 耳膜级多巴胺共振',
      icebreaker: '双方闭上眼，由低音方凑近对方耳边 15cm 用气声慢速数「3、2、1」，谁先耳朵红或笑场谁请下一杯奶茶/果酒。'
    },
    {
      min: 89,
      title: '反差张力拉满 · 越聊越上头型 CP',
      icebreaker: '两人对视 8 秒不准移开视线，用刚才录音声调的「反差夹子音」互相夸对方今天穿搭最好看的一个细节。'
    },
    {
      min: 0,
      title: '欢喜冤家频率 · 互怼破冰默契局',
      icebreaker: '石头剪刀布一局定胜负，输的人必须模仿赢家刚才说话的语气重复一遍：「听你的都听你的！」'
    }
  ];

  const picked = verdicts.find((v) => finalScore >= v.min) || verdicts[verdicts.length - 1];
  return {
    score: finalScore,
    tagA,
    tagB,
    pitchA: Math.round(pitchA),
    pitchB: Math.round(pitchB),
    diffHz: Math.round(diffHz),
    title: picked.title,
    icebreaker: picked.icebreaker
  };
}

/**
 * 吹气/喊声映射棋盘步数 (1 ~ 6 步)
 */
export function mapVoicePeakToDice(peakDb, noiseFloorDb = 38) {
  const delta = Math.max(0, peakDb - noiseFloorDb);
  if (delta < 10) return 1;
  if (delta < 17) return 2;
  if (delta < 24) return 3;
  if (delta < 31) return 4;
  if (delta < 39) return 5;
  return 6;
}
