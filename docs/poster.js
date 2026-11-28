/**
 * Canvas 渲染 1080×1440 (3:4 小红书高清规格)《双人声纹共鸣鉴定书》海报
 */
export function renderCouplePosterDataUrl(result, isPro = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1440;
  const ctx = canvas.getContext('2d');

  // 1. 丝绒渐变夜色背景
  const bg = ctx.createLinearGradient(0, 0, 1080, 1440);
  bg.addColorStop(0, '#130826');
  bg.addColorStop(0.52, '#220b3b');
  bg.addColorStop(1, '#0b0618');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1440);

  // 霓虹光晕球
  const glowA = ctx.createRadialGradient(220, 260, 20, 220, 260, 420);
  glowA.addColorStop(0, 'rgba(255, 46, 147, 0.36)');
  glowA.addColorStop(1, 'rgba(255, 46, 147, 0)');
  ctx.fillStyle = glowA;
  ctx.fillRect(0, 0, 1080, 1440);

  const glowB = ctx.createRadialGradient(860, 980, 20, 860, 980, 460);
  glowB.addColorStop(0, 'rgba(0, 242, 254, 0.28)');
  glowB.addColorStop(1, 'rgba(0, 242, 254, 0)');
  ctx.fillStyle = glowB;
  ctx.fillRect(0, 0, 1080, 1440);

  // 外框线
  ctx.strokeStyle = isPro ? 'rgba(255, 190, 59, 0.78)' : 'rgba(255, 126, 196, 0.45)';
  ctx.lineWidth = 4;
  roundRect(ctx, 52, 52, 976, 1336, 40);
  ctx.stroke();

  // 顶部标题胶囊
  ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
  roundRect(ctx, 310, 108, 460, 58, 29);
  ctx.fill();
  ctx.fillStyle = isPro ? '#ffbe3b' : '#ff99cc';
  ctx.font = 'bold 28px "PingFang SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(isPro ? '👑 声控局 · 高定微醺声纹证书' : '🎙️ 声控局 · 双人声纹心动鉴定', 540, 147);

  // 核心契合度大字
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 46px "PingFang SC", sans-serif';
  ctx.fillText('双人声线多巴胺契合指数', 540, 250);

  ctx.fillStyle = '#ffbe3b';
  ctx.font = '900 156px -apple-system, "PingFang SC", sans-serif';
  ctx.fillText(`${result.score}%`, 540, 415);

  ctx.fillStyle = '#ff7ec4';
  ctx.font = 'bold 38px "PingFang SC", sans-serif';
  ctx.fillText(result.title, 540, 485);

  // 双轨声波艺术图谱
  ctx.fillStyle = 'rgba(9, 5, 22, 0.68)';
  roundRect(ctx, 100, 540, 880, 230, 28);
  ctx.fill();

  drawWaveTrack(ctx, 140, 620, 800, '#ff2e93', result.pitchA);
  drawWaveTrack(ctx, 140, 695, 800, '#00f2fe', result.pitchB);

  // 左右角色声线卡片
  drawRoleCard(ctx, 100, 810, 420, 200, '🔴 红方声线档案', result.tagA, `平均基频 ${result.pitchA} Hz`, '#ff2e93');
  drawRoleCard(ctx, 560, 810, 420, 200, '🔵 蓝方声线档案', result.tagB, `平均基频 ${result.pitchB} Hz`, '#00f2fe');

  // 专属破冰升温任务框
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  roundRect(ctx, 100, 1050, 880, 215, 28);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 190, 59, 0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#ffbe3b';
  ctx.font = 'bold 30px "PingFang SC", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('🔥 今晚专属声控破冰挑战：', 140, 1108);

  ctx.fillStyle = '#f6f2ff';
  ctx.font = '500 30px "PingFang SC", sans-serif';
  wrapText(ctx, result.icebreaker, 140, 1162, 800, 44);

  // 底部引流防切边说明
  ctx.fillStyle = '#a89cc8';
  ctx.font = '24px "PingFang SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('搜「声控局 · 憋笑炸弹与心动棋盘」测你们的声音默契度', 540, 1335);

  return canvas.toDataURL('image/png');
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawWaveTrack(ctx, startX, centerY, width, color, seedHz) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 5;
  ctx.beginPath();
  const bars = 48;
  const step = width / bars;
  for (let i = 0; i <= bars; i++) {
    const x = startX + i * step;
    const amp = 12 + Math.abs(Math.sin(i * 0.45 + seedHz * 0.07)) * 34;
    ctx.moveTo(x, centerY - amp);
    ctx.lineTo(x, centerY + amp);
  }
  ctx.stroke();
}

function drawRoleCard(ctx, x, y, w, h, title, tag, sub, accent) {
  ctx.fillStyle = 'rgba(18, 12, 38, 0.85)';
  roundRect(ctx, x, y, w, h, 24);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = accent;
  ctx.font = 'bold 26px "PingFang SC", sans-serif';
  ctx.fillText(title, x + 28, y + 52);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px "PingFang SC", sans-serif';
  ctx.fillText(tag, x + 28, y + 115);

  ctx.fillStyle = '#b7accf';
  ctx.font = '24px "PingFang SC", sans-serif';
  ctx.fillText(sub, x + 28, y + 162);
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
  let line = '';
  let curY = y;
  for (let i = 0; i < text.length; i++) {
    const testLine = line + text[i];
    if (ctx.measureText(testLine).width > maxWidth && line.length > 0) {
      ctx.fillText(line, x, curY);
      line = text[i];
      curY += lineHeight;
    } else {
      line = testLine;
    }
  }
  if (line) ctx.fillText(line, x, curY);
}
