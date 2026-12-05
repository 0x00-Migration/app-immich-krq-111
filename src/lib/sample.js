/**
 * 「示例导入」：不经过系统的文件选择器，页面自己画一张照片、录一段视频，
 * 再交给真实的上传管线（prepare.js → /api/assets）。
 *
 * 为什么要这条路径：Dopame 的总管只能操作页面里的元素，点不动系统的文件
 * 选择器。有了这个按钮，核心功能「上传照片和视频」在没有人手的情况下也能
 * 走完一遍；顺带也让评测时不必准备素材。
 */

import { paintPhoto } from './art.js';

const stamp = () => new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);

function blobOf(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), type, quality));
}

/**
 * 按真实字节判断图片格式，不信 canvas 声明的类型。
 *
 * acde 的内嵌 webview 只有 PNG 编码器：toBlob(cb, 'image/jpeg') 仍然返回 PNG
 * （头 89 50 4e 47）。如果照请求的类型命名，上传的 .jpg 其实是 PNG，后端按文件头
 * 校验会直接拒绝——冷启动验收里就是这么炸的。这里读前几个字节再决定扩展名与
 * MIME，服务端的严格校验不用放松。
 */
async function sniffImageType(blob) {
  const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const at = (i) => head[i] ?? -1;
  if (at(0) === 0xff && at(1) === 0xd8) return { mime: 'image/jpeg', ext: 'jpg' };
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return { mime: 'image/png', ext: 'png' };
  if (at(0) === 0x52 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x46 && at(8) === 0x57) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  const declared = (blob.type || '').split(';')[0];
  return { mime: declared || 'application/octet-stream', ext: 'bin' };
}

/** 一张 1800px 宽的照片，和演示库同一套画法，看起来像真照片。 */
export async function makeSamplePhoto(seed = Date.now() % 100000) {
  const scenes = ['beach', 'forest', 'city', 'field', 'arch', 'moment'];
  const scene = scenes[seed % scenes.length];
  const canvas = paintPhoto({ scene, seed, ar: 3 / 2, grain: 0.045 }, 1800);
  const blob = await blobOf(canvas, 'image/jpeg', 0.92);
  if (!blob) throw new Error('示例照片生成失败');
  const kind = await sniffImageType(blob);
  return new File([blob], `sample-${scene}-${stamp()}.${kind.ext}`, {
    type: kind.mime,
    lastModified: Date.now(),
  });
}

/**
 * 一段 2.4 秒的短视频：canvas 上画移动的光带，用 MediaRecorder 录成 webm。
 * 浏览器不支持录制时返回 null，调用方只导入照片。
 */
export async function makeSampleVideo() {
  if (typeof MediaRecorder === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 540;
  const ctx = canvas.getContext('2d');
  if (!canvas.captureStream || !ctx) return null;

  const mime = ['video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm']
    .find((type) => MediaRecorder.isTypeSupported?.(type));
  if (!mime) return null;

  let stream;
  let recorder;
  try {
    stream = canvas.captureStream(24);
    recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 1_500_000 });
  } catch {
    stream?.getTracks?.().forEach((track) => track.stop());
    return null;
  }

  const chunks = [];
  recorder.ondataavailable = (event) => { if (event.data?.size) chunks.push(event.data); };
  const finished = new Promise((resolve) => { recorder.onstop = resolve; });
  recorder.start(120);

  const started = performance.now();
  await new Promise((resolve) => {
    const frame = () => {
      const t = (performance.now() - started) / 1000;
      drawGoldenHour(ctx, canvas.width, canvas.height, t);
      if (t < 2.4) requestAnimationFrame(frame);
      else resolve();
    };
    frame();
  });

  await new Promise((resolve) => setTimeout(resolve, 120));
  recorder.stop();
  await finished;
  stream.getTracks().forEach((track) => track.stop());

  const blob = new Blob(chunks, { type: 'video/webm' });
  if (!blob.size) return null;
  return new File([blob], `sample-goldenhour-${stamp()}.webm`, {
    type: 'video/webm',
    lastModified: Date.now(),
  });
}

function drawGoldenHour(ctx, w, h, t) {
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#1b2145');
  sky.addColorStop(0.45, '#8a4a63');
  sky.addColorStop(0.75, '#e08a54');
  sky.addColorStop(1, '#f6c56b');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // 太阳缓缓下落，海面上一道反光跟着飘
  const sunX = w * 0.62;
  const sunY = h * (0.34 + t * 0.05);
  const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, h * 0.42);
  glow.addColorStop(0, 'rgba(255,236,190,0.95)');
  glow.addColorStop(0.25, 'rgba(255,186,110,0.55)');
  glow.addColorStop(1, 'rgba(255,150,90,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#20223c';
  ctx.beginPath();
  ctx.moveTo(0, h * 0.74);
  ctx.lineTo(w * 0.18, h * 0.6);
  ctx.lineTo(w * 0.34, h * 0.72);
  ctx.lineTo(w * 0.52, h * 0.56);
  ctx.lineTo(w * 0.72, h * 0.71);
  ctx.lineTo(w, h * 0.63);
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(255,214,150,0.22)';
  for (let i = 0; i < 9; i += 1) {
    const y = h * 0.78 + i * 14;
    const width = (h * 0.16) * (1 - i / 11) * (0.75 + 0.25 * Math.sin(t * 3 + i));
    ctx.fillRect(sunX - width / 2, y, width, 4);
  }
}
