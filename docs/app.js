import {
  computeVolumeDb,
  detectPitchHz,
  analyzeCoupleVoiceMatch,
  mapVoicePeakToDice,
  verifyLicenseCode
} from './core-logic.js';
import {
  BOMB_PROMPTS_FREE,
  BOMB_PROMPTS_PRO,
  PITCH_FALL_PUNISHMENTS,
  COUPLE_VOICE_SCRIPTS,
  BOARD_CELLS,
  BOARD_CARDS
} from './game-data.js';
import { renderCouplePosterDataUrl } from './poster.js';

const STORAGE_VIP_KEY = 'voiceclub_vip_unlocked_v1';
const STORAGE_CUSTOM_CARDS = 'voiceclub_custom_cards_v1';

const state = {
  isVip: localStorage.getItem(STORAGE_VIP_KEY) === '1',
  micActive: false,
  noiseFloorDb: 38,
  liveDb: 36,
  livePitch: 0,
  simDb: 36,
  simPitch: 180,
  holdFalsettoSim: false,

  // 憋笑炸弹
  bombTier: 'free',
  bombIndex: 0,
  bombArmed: false,
  bombRemainSec: 12.0,
  bombOverFrames: 0,
  bombPeakDb: 36,

  // 夹子音过桥
  pitchGoalHz: 260,
  bridgeRunning: false,
  birdY: 110,
  birdVy: 0,
  bridgeDist: 0,
  pillars: [],

  // 双人声纹鉴定
  scriptIndex: 0,
  sampleA: null,
  sampleB: null,

  // 心跳飞行棋
  boardTier: 'free',
  posA: 0,
  posB: 0,
  turn: 'A', // 'A' | 'B'
  rolling: false,
  whispering: false,
  whisperProgress: 0,
  customCards: JSON.parse(localStorage.getItem(STORAGE_CUSTOM_CARDS) || '[]')
};

// Web Audio 上下文与实时合成音效
let audioCtx = null;
let analyser = null;
let timeBuf = null;

function ensureAudioCtx() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  return audioCtx;
}

function playSynthSfx(type) {
  const ctx = ensureAudioCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.connect(gain);
  gain.connect(ctx.destination);

  if (type === 'tick') {
    osc.type = 'sine';
    osc.frequency.setValueAtTime(760, now);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.start(now);
    osc.stop(now + 0.065);
  } else if (type === 'boom') {
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.55);
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    osc.start(now);
    osc.stop(now + 0.6);
    if (navigator.vibrate) navigator.vibrate([180, 70, 240]);
  } else if (type === 'win') {
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(523.25, now);
    osc.frequency.setValueAtTime(659.25, now + 0.09);
    osc.frequency.setValueAtTime(783.99, now + 0.18);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.start(now);
    osc.stop(now + 0.38);
  }
}

async function enableRealMicrophone() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false
      }
    });
    const ctx = ensureAudioCtx();
    const src = ctx.createMediaStreamSource(stream);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    timeBuf = new Float32Array(analyser.fftSize);
    src.connect(analyser);
    state.micActive = true;
    document.getElementById('micDot').className = 'dot live';
    document.getElementById('micStatusLabel').textContent = '真麦克风实时监测中（出声即可互动）';
    document.getElementById('simDrawer').classList.remove('show');
  } catch (err) {
    state.micActive = false;
    document.getElementById('micDot').className = 'dot sim';
    document.getElementById('micStatusLabel').textContent = '未授麦克风权限 · 已启用下方触控模拟发声';
    document.getElementById('simDrawer').classList.add('show');
  }
}

// 1秒自动校准房间底噪
function calibrateNoiseFloor() {
  const samples = [];
  const timer = setInterval(() => {
    samples.push(state.liveDb);
    if (samples.length >= 12) {
      clearInterval(timer);
      const avg = Math.round(samples.reduce((a, b) => a + b, 0) / samples.length);
      state.noiseFloorDb = Math.max(30, Math.min(65, avg));
      document.getElementById('floorDbText').textContent = String(state.noiseFloorDb);
      const suggested = Math.min(86, state.noiseFloorDb + 22);
      document.getElementById('bombThresholdSlider').value = String(suggested);
      document.getElementById('bombThresholdLabel').textContent = `${suggested} dB`;
    }
  }, 60);
}

// 权限与 VIP 界面刷新
function syncVipUi() {
  const vipBtn = document.getElementById('openPaywallBtn');
  const ownerStatus = document.getElementById('ownerStatusText');
  const ownerToggle = document.getElementById('ownerToggleBtn');

  if (state.isVip) {
    vipBtn.textContent = '👑 已解锁微醺满血版';
    vipBtn.classList.add('unlocked');
    ownerStatus.textContent = '👑 老板预览栏：当前为【已付费满血VIP】视角';
    ownerToggle.textContent = '切回免费访客视角';
  } else {
    vipBtn.textContent = '🔒 解锁微醺全套';
    vipBtn.classList.remove('unlocked');
    ownerStatus.textContent = '👀 老板预览栏：当前为【普通免费访客】视角';
    ownerToggle.textContent = '一键切换满血VIP';
  }

  document.querySelector('[data-bombtier="pro"]').textContent = state.isVip ? '💀 社死修罗场' : '💀 社死修罗场 🔒';
  document.querySelector('[data-boardtier="tipsy"]').textContent = state.isVip ? '🍷 微醺拉扯' : '🍷 微醺拉扯 🔒';
  document.querySelector('[data-boardtier="hot"]').textContent = state.isVip ? '🔥 热恋心跳' : '🔥 热恋心跳 🔒';
}

function openPaywall() {
  document.getElementById('paywallModal').classList.add('show');
}

function closePaywall() {
  document.getElementById('paywallModal').classList.remove('show');
}

// ---------------- 玩法 1：憋笑分贝炸弹 ----------------
function currentBombPool() {
  return state.bombTier === 'pro' ? BOMB_PROMPTS_PRO : BOMB_PROMPTS_FREE;
}

function renderBombCard() {
  const pool = currentBombPool();
  const item = pool[state.bombIndex % pool.length];
  document.getElementById('bombTag').textContent = item.tag;
  document.getElementById('bombTaskText').textContent = item.task;
  document.getElementById('bombPunishBanner').classList.remove('show');
}

let bombTickTimer = null;
function toggleBombArm() {
  const btn = document.getElementById('armBombBtn');
  const orb = document.getElementById('bombOrb');
  if (state.bombArmed) {
    state.bombArmed = false;
    clearInterval(bombTickTimer);
    orb.classList.remove('armed');
    orb.style.transform = 'scale(1)';
    document.getElementById('bombEmoji').textContent = '💣';
    document.getElementById('bombTimerText').textContent = '12.0s';
    btn.textContent = '🔥 点燃引信 (谁笑炸谁)';
    return;
  }

  ensureAudioCtx();
  state.bombArmed = true;
  state.bombRemainSec = 12.0;
  state.bombOverFrames = 0;
  state.bombPeakDb = state.liveDb;
  document.getElementById('bombPunishBanner').classList.remove('show');
  orb.classList.add('armed');
  document.getElementById('bombEmoji').textContent = '🧨';
  btn.textContent = '⏹ 停止倒计时';

  let lastWholeSec = 12;
  bombTickTimer = setInterval(() => {
    if (!state.bombArmed) return;
    state.bombRemainSec = Math.max(0, Number((state.bombRemainSec - 0.1).toFixed(1)));
    document.getElementById('bombTimerText').textContent = `${state.bombRemainSec.toFixed(1)}s`;
    const whole = Math.ceil(state.bombRemainSec);
    if (whole < lastWholeSec) {
      lastWholeSec = whole;
      playSynthSfx('tick');
    }
    if (state.bombRemainSec <= 0) {
      clearInterval(bombTickTimer);
      state.bombArmed = false;
      orb.classList.remove('armed');
      orb.style.transform = 'scale(1)';
      document.getElementById('bombEmoji').textContent = '🛡️';
      btn.textContent = '🔥 再来一局';
      const banner = document.getElementById('bombPunishBanner');
      banner.textContent = `🎉 全员忍者神龟！12 秒最高仅 ${state.bombPeakDb} dB，无人笑场引爆，换下一题继续加码！`;
      banner.classList.add('show');
      playSynthSfx('win');
    }
  }, 100);
}

function explodeBomb() {
  clearInterval(bombTickTimer);
  state.bombArmed = false;
  playSynthSfx('boom');
  document.body.classList.add('bomb-flash');
  setTimeout(() => document.body.classList.remove('bomb-flash'), 1100);

  const orb = document.getElementById('bombOrb');
  orb.classList.remove('armed');
  orb.style.transform = 'scale(1.18)';
  setTimeout(() => { orb.style.transform = 'scale(1)'; }, 300);
  document.getElementById('bombEmoji').textContent = '💥';
  document.getElementById('bombTimerText').textContent = `${state.bombPeakDb}dB!`;
  document.getElementById('armBombBtn').textContent = '🔥 重新装填炸弹';

  const item = currentBombPool()[state.bombIndex % currentBombPool().length];
  const banner = document.getElementById('bombPunishBanner');
  banner.innerHTML = `<strong>💥 抓获笑喷破功者（峰值 ${state.bombPeakDb} dB）！</strong><br/>${item.punish}`;
  banner.classList.add('show');
}

// ---------------- 玩法 2：猛男夹子音过桥 (Canvas 60fps) ----------------
function resetBridgeGame() {
  state.birdY = 92;
  state.birdVy = 0;
  state.bridgeDist = 0;
  state.pillars = [
    { x: 30, w: 120, topY: 145 },
    { x: 195, w: 95, topY: 135 },
    { x: 335, w: 95, topY: 120 },
    { x: 475, w: 105, topY: 140 }
  ];
}

function stepBridgeCanvas() {
  const canvas = document.getElementById('bridgeCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;

  ctx.fillStyle = '#0a0618';
  ctx.fillRect(0, 0, W, H);

  // 目标音高引导带
  ctx.strokeStyle = 'rgba(255, 46, 147, 0.25)';
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(0, 68);
  ctx.lineTo(W, 68);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(255, 126, 196, 0.72)';
  ctx.font = '11px sans-serif';
  ctx.fillText(`✨ 夹子音浮空线 (> ${state.pitchGoalHz} Hz 往上飞)`, 12, 60);

  const effectivePitch = state.holdFalsettoSim ? state.pitchGoalHz + 75 : state.livePitch;
  const effectiveDb = state.holdFalsettoSim ? 72 : state.liveDb;
  const isFalsetto = effectivePitch >= state.pitchGoalHz && effectiveDb >= state.noiseFloorDb + 6;

  if (state.bridgeRunning) {
    state.bridgeDist += 2.2;
    if (isFalsetto) {
      state.birdVy = Math.max(-3.6, state.birdVy - 0.42);
    } else {
      state.birdVy = Math.min(4.2, state.birdVy + 0.22);
    }
    state.birdY = Math.max(24, state.birdY + state.birdVy);

    // 移动浮桥墩
    for (const p of state.pillars) {
      p.x -= 2.1;
      // 站在桥墩表面不掉下去
      if (78 >= p.x && 62 <= p.x + p.w && state.birdY + 14 >= p.topY && state.birdY + 14 <= p.topY + 16 && state.birdVy >= 0) {
        state.birdY = p.topY - 14;
        state.birdVy = 0;
      }
    }
    if (state.pillars[0].x + state.pillars[0].w < -10) {
      state.pillars.shift();
      const last = state.pillars[state.pillars.length - 1];
      state.pillars.push({
        x: last.x + last.w + 42 + Math.random() * 28,
        w: 82 + Math.random() * 34,
        topY: 112 + Math.random() * 44
      });
    }

    if (state.birdY > H - 12) {
      state.bridgeRunning = false;
      playSynthSfx('boom');
      const punish = PITCH_FALL_PUNISHMENTS[Math.floor(Math.random() * PITCH_FALL_PUNISHMENTS.length)];
      const banner = document.getElementById('bridgePunishBanner');
      banner.innerHTML = `<strong>💦 坚持了 ${Math.round(state.bridgeDist / 12)} 米掉进深渊！</strong><br/>${punish}`;
      banner.classList.add('show');
      document.getElementById('startBridgeBtn').textContent = '🔄 不服重来一局';
    } else if (state.bridgeDist >= 600) {
      state.bridgeRunning = false;
      playSynthSfx('win');
      const banner = document.getElementById('bridgePunishBanner');
      banner.innerHTML = `<strong>👑 天赋异禀夹子音王者！成功飞越 50 米深渊！</strong><br/>可指定在场任意一位损友替你接受大冒险或喝一杯！`;
      banner.classList.add('show');
      document.getElementById('startBridgeBtn').textContent = '🚀 再秀一把';
    }
  }

  // 绘制霓虹浮桥
  for (const p of state.pillars) {
    const grad = ctx.createLinearGradient(p.x, p.topY, p.x, H);
    grad.addColorStop(0, '#00f2fe');
    grad.addColorStop(1, 'rgba(157, 78, 221, 0.15)');
    ctx.fillStyle = grad;
    ctx.fillRect(p.x, p.topY, p.w, H - p.topY);
  }

  // 绘制声控小火烈鸟主角
  ctx.save();
  ctx.translate(70, state.birdY);
  ctx.fillStyle = isFalsetto ? '#ff2e93' : '#ffbe3b';
  ctx.beginPath();
  ctx.arc(0, 0, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = '18px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(isFalsetto ? '🦩' : '🐥', 0, 1);
  if (isFalsetto) {
    ctx.fillStyle = '#ff99cc';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('夹住啦~♡', 0, -22);
  }
  ctx.restore();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText(`进度: ${Math.min(50, Math.round(state.bridgeDist / 12))} / 50m`, W - 108, 24);
}

// ---------------- 玩法 3：双人声纹默契鉴定 ----------------
function renderCpScript() {
  const s = COUPLE_VOICE_SCRIPTS[state.scriptIndex % COUPLE_VOICE_SCRIPTS.length];
  document.getElementById('cpSceneTag').textContent = s.scene;
  document.getElementById('cpLineA').textContent = s.lineA;
  document.getElementById('cpLineB').textContent = s.lineB;
}

function recordVoiceSample(role) {
  ensureAudioCtx();
  const btn = document.getElementById(role === 'A' ? 'recBtnA' : 'recBtnB');
  const stat = document.getElementById(role === 'A' ? 'recStatA' : 'recStatB');
  const card = document.getElementById(role === 'A' ? 'recCardA' : 'recCardB');

  btn.disabled = true;
  const pitches = [];
  const dbs = [];
  let remain = 2.5;
  stat.textContent = `🎙️ 正在采集声纹 (${remain.toFixed(1)}s)...`;

  const timer = setInterval(() => {
    remain = Math.max(0, Number((remain - 0.1).toFixed(1)));
    stat.textContent = `🎙️ 正在采集声纹 (${remain.toFixed(1)}s)...`;
    const p = state.livePitch > 0 ? state.livePitch : (role === 'A' ? 168 + (Math.random() * 24 - 12) : 242 + (Math.random() * 28 - 14));
    const d = state.liveDb > 38 ? state.liveDb : (role === 'A' ? 63 : 59);
    pitches.push(p);
    dbs.push(d);

    if (remain <= 0) {
      clearInterval(timer);
      const avgPitch = Math.round(pitches.reduce((a, b) => a + b, 0) / pitches.length);
      const avgDb = Math.round(dbs.reduce((a, b) => a + b, 0) / dbs.length);
      const variance = pitches.reduce((acc, v) => acc + Math.abs(v - avgPitch), 0) / pitches.length;
      const steadiness = Math.max(0.55, Math.min(0.98, 1 - variance / 120));

      const sample = { avgPitch, avgDb, steadiness };
      if (role === 'A') state.sampleA = sample;
      else state.sampleB = sample;

      card.classList.add('done');
      stat.textContent = `✅ 已采集: 均值 ${avgPitch}Hz / ${avgDb}dB`;
      btn.textContent = '🔄 重新录 2.5 秒';
      btn.disabled = false;
      playSynthSfx('tick');
    }
  }, 100);
}

function generateCoupleReport() {
  const sA = state.sampleA || { avgPitch: 166, avgDb: 64, steadiness: 0.84 };
  const sB = state.sampleB || { avgPitch: 244, avgDb: 60, steadiness: 0.88 };
  const res = analyzeCoupleVoiceMatch(sA, sB);

  document.getElementById('cpScoreText').textContent = `${res.score}%`;
  document.getElementById('cpTitleText').textContent = res.title;
  document.getElementById('cpTagsText').textContent = `🔴 ${res.tagA} (${res.pitchA}Hz)  ×  🔵 ${res.tagB} (${res.pitchB}Hz)`;
  document.getElementById('cpIcebreakerText').textContent = `🔥 破冰指令：${res.icebreaker}`;

  const dataUrl = renderCouplePosterDataUrl(res, state.isVip);
  const img = document.getElementById('cpPosterImg');
  img.src = dataUrl;
  img.classList.add('show');
  document.getElementById('downloadPosterLink').href = dataUrl;
  document.getElementById('cpResultBox').classList.add('show');
  playSynthSfx('win');
}

// ---------------- 玩法 4：悄悄话心跳飞行棋 (16格环绕布局) ----------------
const RING_COORDS = [
  [1, 1], [1, 2], [1, 3], [1, 4], [1, 5],
  [2, 5], [3, 5], [4, 5],
  [5, 5], [5, 4], [5, 3], [5, 2], [5, 1],
  [4, 1], [3, 1], [2, 1]
];

function renderBoardCells() {
  const grid = document.getElementById('boardGrid');
  grid.querySelectorAll('.board-cell').forEach((el) => el.remove());

  BOARD_CELLS.forEach((cell, idx) => {
    const [row, col] = RING_COORDS[idx];
    const div = document.createElement('div');
    div.className = 'board-cell' +
      (cell.type === 'whisper' ? ' whisper-cell' : '') +
      (cell.type === 'crown' ? ' crown-cell' : '');
    div.style.gridRow = String(row);
    div.style.gridColumn = String(col);

    const tokens = [];
    if (state.posA === idx) tokens.push('<span class="player-token token-a">红</span>');
    if (state.posB === idx) tokens.push('<span class="player-token token-b">蓝</span>');

    div.innerHTML = `
      <div class="token-wrap">${tokens.join('')}</div>
      <span class="cell-icon">${cell.icon}</span>
      <span class="cell-name">${cell.label}</span>
    `;
    grid.appendChild(div);
  });

  const turnEl = document.getElementById('boardTurnText');
  turnEl.textContent = state.turn === 'A' ? '🔴 红方回合' : '🔵 蓝方回合';
  turnEl.style.color = state.turn === 'A' ? '#ff7ec4' : '#7ee8ff';
}

function drawBoardTaskCard() {
  const basePool = BOARD_CARDS[state.boardTier] || BOARD_CARDS.free;
  const merged = state.boardTier !== 'free' || state.isVip ? [...basePool, ...state.customCards] : basePool;
  return merged[Math.floor(Math.random() * merged.length)];
}

function triggerWhisperChallenge(playerLabel, onDone) {
  state.whispering = true;
  state.whisperProgress = 0;
  const meter = document.getElementById('whisperMeter');
  const fill = document.getElementById('whisperFill');
  const hint = document.getElementById('boardCenterHint');
  const btn = document.getElementById('voiceRollBtn');

  btn.disabled = true;
  meter.classList.add('show');
  fill.style.width = '0%';
  hint.innerHTML = `🤫 <strong>${playerLabel}踩中耳语格！</strong>5秒内对着手机用<strong>温柔轻声 (42~65dB)</strong>说句悄悄话蓄满进度条（大喊会爆掉）！`;

  let elapsed = 0;
  const timer = setInterval(() => {
    elapsed += 0.1;
    const db = state.liveDb;
    if (db >= 41 && db <= 68) {
      state.whisperProgress = Math.min(100, state.whisperProgress + 5.2);
    } else if (db > 74) {
      state.whisperProgress = Math.max(0, state.whisperProgress - 12);
    }
    fill.style.width = `${state.whisperProgress}%`;

    if (state.whisperProgress >= 100 || elapsed >= 5.0) {
      clearInterval(timer);
      state.whispering = false;
      meter.classList.remove('show');
      btn.disabled = false;
      onDone(state.whisperProgress >= 100);
    }
  }, 100);
}

function voiceRollDice() {
  if (state.rolling || state.whispering) return;
  ensureAudioCtx();
  state.rolling = true;
  const btn = document.getElementById('voiceRollBtn');
  const banner = document.getElementById('boardEventBanner');
  btn.disabled = true;

  let peak = state.liveDb;
  let elapsed = 0;
  btn.textContent = '🎙️ 正在听你的声音力度...';

  const sampleTimer = setInterval(() => {
    elapsed += 0.1;
    if (state.liveDb > peak) peak = state.liveDb;
    if (elapsed >= 1.1) {
      clearInterval(sampleTimer);
      // 若用户完全静音未开麦，给一个带轻微波动的趣味步数并提示可调模拟滑块
      const steps = peak <= state.noiseFloorDb + 3
        ? (Math.floor(Math.random() * 4) + 1)
        : mapVoicePeakToDice(peak, state.noiseFloorDb);

      const roleName = state.turn === 'A' ? '🔴 红方' : '🔵 蓝方';
      const curPos = state.turn === 'A' ? state.posA : state.posB;
      let nextPos = (curPos + steps) % BOARD_CELLS.length;
      if (curPos + steps >= BOARD_CELLS.length - 1) {
        nextPos = BOARD_CELLS.length - 1;
      }

      if (state.turn === 'A') state.posA = nextPos;
      else state.posB = nextPos;
      renderBoardCells();
      playSynthSfx('tick');

      const landed = BOARD_CELLS[nextPos];
      const finishTurn = () => {
        if (nextPos === BOARD_CELLS.length - 1) {
          playSynthSfx('win');
          banner.innerHTML = `👑 <strong>${roleName}率先抵达心跳终点！</strong><br/>赢家特权：可向对方提出一个今晚必须兑现的微醺心愿（不越界健康底线），棋盘已重置可再战一局！`;
          state.posA = 0;
          state.posB = 0;
        }
        state.turn = state.turn === 'A' ? 'B' : 'A';
        renderBoardCells();
        state.rolling = false;
        btn.disabled = false;
        btn.textContent = '🎙️ 发声 1.2 秒掷骰子';
        document.getElementById('boardCenterHint').innerHTML = '对着手机<strong>吹一口气 / 喊一声</strong>掷出声控骰子（轻声走1-2步，大声冲5-6步）';
      };

      if (landed.type === 'whisper') {
        triggerWhisperChallenge(roleName, (passed) => {
          if (passed) {
            playSynthSfx('win');
            banner.innerHTML = `💓 <strong>${roleName}掷出 ${steps} 步 · 耳语蓄力成功！</strong>温柔值拉满，免除惩罚并额外奖励前进 1 格！`;
            if (state.turn === 'A') state.posA = Math.min(15, state.posA + 1);
            else state.posB = Math.min(15, state.posB + 1);
          } else {
            playSynthSfx('boom');
            banner.innerHTML = `💥 <strong>${roleName}耳语挑战破功！</strong>触发升温惩罚：<br/>${drawBoardTaskCard()}`;
          }
          finishTurn();
        });
        return;
      }

      if (landed.type === 'boost') {
        if (state.turn === 'A') state.posA = Math.min(15, state.posA + 2);
        else state.posB = Math.min(15, state.posB + 2);
        banner.innerHTML = `🚀 <strong>${roleName}声控掷出 ${steps} 步（峰值 ${peak}dB）</strong>，踩中顺风推进格再 +2 步！`;
      } else if (landed.type === 'back') {
        if (state.turn === 'A') state.posA = Math.max(0, state.posA - 1);
        else state.posB = Math.max(0, state.posB - 1);
        banner.innerHTML = `🌀 <strong>${roleName}掷出 ${steps} 步</strong>，心跳太快害羞后退 1 格，并抽一张互动卡：<br/>${drawBoardTaskCard()}`;
      } else if (landed.type === 'swap') {
        const tmp = state.posA;
        state.posA = state.posB;
        state.posB = tmp;
        banner.innerHTML = `🔄 <strong>${roleName}掷出 ${steps} 步踩中灵魂互换！</strong>红蓝双方棋子位置当场对调！`;
      } else if (landed.type === 'pitch') {
        banner.innerHTML = `🦩 <strong>${roleName}掷出 ${steps} 步踩中【${landed.label}】！</strong><br/>必须用夹子音/撒娇语气念出下面这张卡，否则自罚一口：<br/>${drawBoardTaskCard()}`;
      } else {
        banner.innerHTML = `🎲 <strong>${roleName}声控掷出 ${steps} 步（峰值 ${peak}dB）· 落入【${landed.label}】</strong><br/>${drawBoardTaskCard()}`;
      }

      finishTurn();
    }
  }, 100);
}

// ---------------- 主循环：60fps 声学仪表与动画刷新 ----------------
function mainLoop() {
  if (state.micActive && analyser && timeBuf) {
    analyser.getFloatTimeDomainData(timeBuf);
    state.liveDb = computeVolumeDb(timeBuf);
    state.livePitch = detectPitchHz(timeBuf, audioCtx ? audioCtx.sampleRate : 44100);
  } else {
    state.liveDb = state.simDb;
    state.livePitch = state.simDb > state.noiseFloorDb + 4 ? state.simPitch : 0;
  }

  // 更新顶部 HUD
  document.getElementById('liveDbText').textContent = `${state.liveDb} dB`;
  const dbPct = Math.max(4, Math.min(100, ((state.liveDb - 30) / 68) * 100));
  document.getElementById('dbMeterFill').style.width = `${dbPct}%`;

  const pitchEl = document.getElementById('livePitchText');
  const tagEl = document.getElementById('voiceTypeTag');
  if (state.livePitch > 0) {
    pitchEl.textContent = `${state.livePitch} Hz`;
    tagEl.textContent = state.livePitch >= 260 ? '🦩夹子高音' : state.livePitch < 155 ? '🍷磁性低音' : '💬日常声线';
    const pitchPct = Math.max(8, Math.min(100, ((state.livePitch - 80) / 480) * 100));
    document.getElementById('pitchMeterFill').style.width = `${pitchPct}%`;
  } else {
    pitchEl.textContent = '-- Hz';
    tagEl.textContent = '待发声';
    document.getElementById('pitchMeterFill').style.width = '6%';
  }

  // 憋笑炸弹实时监测
  if (state.bombArmed) {
    const threshold = Number(document.getElementById('bombThresholdSlider').value);
    if (state.liveDb > state.bombPeakDb) state.bombPeakDb = state.liveDb;
    const scale = 1 + Math.max(0, (state.liveDb - state.noiseFloorDb) / 140);
    document.getElementById('bombOrb').style.transform = `scale(${scale.toFixed(2)})`;

    if (state.liveDb >= threshold) {
      state.bombOverFrames += 1;
      if (state.bombOverFrames >= 6) { // 约 0.1s 持续超标防单帧电流杂音误判
        explodeBomb();
      }
    } else {
      state.bombOverFrames = Math.max(0, state.bombOverFrames - 1);
    }
  }

  // 夹子音过桥画面绘制
  stepBridgeCanvas();

  requestAnimationFrame(mainLoop);
}

// ---------------- 事件绑定初始化 ----------------
function initEvents() {
  // 老板预览切换栏（支持 ?clean=1 隐藏老板栏直接对外发布）
  if (new URLSearchParams(window.location.search).get('clean') === '1') {
    document.getElementById('ownerBar').style.display = 'none';
  }
  document.getElementById('ownerToggleBtn').addEventListener('click', () => {
    state.isVip = !state.isVip;
    localStorage.setItem(STORAGE_VIP_KEY, state.isVip ? '1' : '0');
    syncVipUi();
  });

  document.getElementById('openPaywallBtn').addEventListener('click', openPaywall);
  document.getElementById('closePaywallBtn').addEventListener('click', closePaywall);
  document.getElementById('paywallModal').addEventListener('click', (e) => {
    if (e.target.id === 'paywallModal') closePaywall();
  });

  document.getElementById('verifyCodeBtn').addEventListener('click', () => {
    const raw = document.getElementById('licenseInput').value;
    const check = verifyLicenseCode(raw);
    const msg = document.getElementById('licenseMsg');
    if (check.ok) {
      state.isVip = true;
      localStorage.setItem(STORAGE_VIP_KEY, '1');
      syncVipUi();
      msg.style.color = '#18e299';
      msg.textContent = `🎉 激活成功 (${check.formatted})！全部高阶微醺与社死题库已永久解锁！`;
      playSynthSfx('win');
      setTimeout(closePaywall, 800);
    } else {
      msg.style.color = '#ff6b8b';
      msg.textContent = `❌ ${check.reason}`;
    }
  });

  // 麦克风与模拟器控制
  document.getElementById('enableMicBtn').addEventListener('click', enableRealMicrophone);
  document.getElementById('calibrateBtn').addEventListener('click', calibrateNoiseFloor);
  document.getElementById('toggleSimBtn').addEventListener('click', () => {
    document.getElementById('simDrawer').classList.toggle('show');
  });

  const simDbSlider = document.getElementById('simDbSlider');
  const simPitchSlider = document.getElementById('simPitchSlider');
  simDbSlider.addEventListener('input', () => { state.simDb = Number(simDbSlider.value); });
  simPitchSlider.addEventListener('input', () => { state.simPitch = Number(simPitchSlider.value); });

  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.micActive = false;
      document.getElementById('micDot').className = 'dot sim';
      const p = btn.dataset.preset;
      if (p === 'quiet') { state.simDb = 35; state.simPitch = 160; }
      if (p === 'whisper') { state.simDb = 49; state.simPitch = 195; }
      if (p === 'laugh') { state.simDb = 79; state.simPitch = 230; }
      if (p === 'falsetto') { state.simDb = 72; state.simPitch = 365; }
      simDbSlider.value = String(state.simDb);
      simPitchSlider.value = String(state.simPitch);
    });
  });

  // 四大玩法 Tab 切换
  document.querySelectorAll('.mode-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.mode-tab').forEach((t) => t.classList.remove('active'));
      document.querySelectorAll('.mode-panel').forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(`panel-${tab.dataset.mode}`).classList.add('active');
    });
  });

  // 玩法 1：憋笑炸弹
  document.querySelectorAll('[data-bombtier]').forEach((pill) => {
    pill.addEventListener('click', () => {
      const tier = pill.dataset.bombtier;
      if (tier === 'pro' && !state.isVip) {
        openPaywall();
        return;
      }
      document.querySelectorAll('[data-bombtier]').forEach((el) => el.classList.remove('active'));
      pill.classList.add('active');
      state.bombTier = tier;
      state.bombIndex = 0;
      renderBombCard();
    });
  });

  document.getElementById('bombThresholdSlider').addEventListener('input', (e) => {
    document.getElementById('bombThresholdLabel').textContent = `${e.target.value} dB`;
  });
  document.getElementById('nextBombCardBtn').addEventListener('click', () => {
    state.bombIndex += 1;
    renderBombCard();
  });
  document.getElementById('armBombBtn').addEventListener('click', toggleBombArm);

  // 玩法 2：夹子音过桥
  document.querySelectorAll('[data-pitchgoal]').forEach((pill) => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('[data-pitchgoal]').forEach((el) => el.classList.remove('active'));
      pill.classList.add('active');
      state.pitchGoalHz = Number(pill.dataset.pitchgoal);
    });
  });
  document.getElementById('startBridgeBtn').addEventListener('click', () => {
    ensureAudioCtx();
    resetBridgeGame();
    document.getElementById('bridgePunishBanner').classList.remove('show');
    state.bridgeRunning = true;
    document.getElementById('startBridgeBtn').textContent = '🦩 保持夹子音飞行中...';
  });

  const holdBtn = document.getElementById('holdFalsettoSimBtn');
  const setHold = (v) => { state.holdFalsettoSim = v; };
  holdBtn.addEventListener('mousedown', () => setHold(true));
  holdBtn.addEventListener('mouseup', () => setHold(false));
  holdBtn.addEventListener('mouseleave', () => setHold(false));
  holdBtn.addEventListener('touchstart', (e) => { e.preventDefault(); setHold(true); });
  holdBtn.addEventListener('touchend', () => setHold(false));

  // 玩法 3：双人声纹鉴定
  document.getElementById('switchScriptBtn').addEventListener('click', () => {
    state.scriptIndex += 1;
    renderCpScript();
  });
  document.getElementById('recBtnA').addEventListener('click', () => recordVoiceSample('A'));
  document.getElementById('recBtnB').addEventListener('click', () => recordVoiceSample('B'));
  document.getElementById('analyzeCpBtn').addEventListener('click', generateCoupleReport);

  // 玩法 4：悄悄话心跳棋盘
  document.querySelectorAll('[data-boardtier]').forEach((pill) => {
    pill.addEventListener('click', () => {
      const tier = pill.dataset.boardtier;
      if (tier !== 'free' && !state.isVip) {
        openPaywall();
        return;
      }
      document.querySelectorAll('[data-boardtier]').forEach((el) => el.classList.remove('active'));
      pill.classList.add('active');
      state.boardTier = tier;
    });
  });
  document.getElementById('voiceRollBtn').addEventListener('click', voiceRollDice);
  document.getElementById('addCustomCardBtn').addEventListener('click', () => {
    if (!state.isVip) {
      openPaywall();
      return;
    }
    const input = document.getElementById('customCardInput');
    const val = input.value.trim();
    if (!val) return;
    state.customCards.push(`✨【专属定制】${val}`);
    localStorage.setItem(STORAGE_CUSTOM_CARDS, JSON.stringify(state.customCards));
    input.value = '';
    document.getElementById('boardEventBanner').innerHTML = `✅ 已把专属惩罚「${val}」塞进棋盘题库！`;
    playSynthSfx('win');
  });
}

// 启动
syncVipUi();
renderBombCard();
resetBridgeGame();
renderCpScript();
renderBoardCells();
initEvents();
requestAnimationFrame(mainLoop);
