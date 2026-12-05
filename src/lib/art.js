// Deterministic, dependency-free "photograph" painter.
// Every asset in this demo library is drawn on a canvas from a seed, so the
// app ships with a full library without any binary fixtures.

export function prng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = (r, a, b) => a + r() * (b - a);
const pick = (r, arr) => arr[Math.floor(r() * arr.length) % arr.length];
const lerp = (a, b, t) => a + (b - a) * t;

function full(h) {
  const v = h.replace('#', '');
  return v.length === 3 ? v.split('').map((c) => c + c).join('') : v;
}
function rgb(hex) {
  const v = full(hex);
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16));
}
function mix(hex1, hex2, t) {
  const [r1, g1, b1] = rgb(hex1);
  const [r2, g2, b2] = rgb(hex2);
  const c = (a, b) => Math.round(lerp(a, b, t)).toString(16).padStart(2, '0');
  return `#${c(r1, r2)}${c(g1, g2)}${c(b1, b2)}`;
}
function shade(hex, t) {
  return t >= 0 ? mix(hex, '#ffffff', t) : mix(hex, '#000000', -t);
}
function hsl(h, s, l, a = 1) {
  return `hsla(${h}, ${s}%, ${l}%, ${a})`;
}

function sky(ctx, w, h, stops) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  stops.forEach(([o, c]) => g.addColorStop(o, c));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function glow(ctx, x, y, r, color, alpha = 1) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color.replace('ALPHA', String(alpha)));
  g.addColorStop(0.35, color.replace('ALPHA', String(alpha * 0.42)));
  g.addColorStop(1, color.replace('ALPHA', String(alpha * 0)));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

function mountainLayer(ctx, w, h, baseY, amp, color, r, peaks = 5) {
  ctx.beginPath();
  ctx.moveTo(-w * 0.05, h);
  ctx.lineTo(-w * 0.05, baseY);
  let x = -w * 0.05;
  const step = (w * 1.1) / peaks;
  while (x < w * 1.05) {
    const peakX = x + step * rand(r, 0.35, 0.75);
    const peakY = baseY - amp * rand(r, 0.55, 1);
    const nextX = x + step;
    ctx.lineTo(peakX, peakY);
    ctx.quadraticCurveTo(peakX + step * 0.2, baseY - amp * rand(r, 0.1, 0.4), nextX, baseY - amp * rand(r, 0, 0.18));
    x = nextX;
  }
  ctx.lineTo(w * 1.05, h);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function grain(ctx, w, h, amount, r) {
  const size = 96;
  const tiny = document.createElement('canvas');
  tiny.width = size; tiny.height = size;
  const tctx = tiny.getContext('2d');
  const data = tctx.createImageData(size, size);
  for (let i = 0; i < data.data.length; i += 4) {
    const v = 128 + (r() - 0.5) * 255;
    data.data[i] = data.data[i + 1] = data.data[i + 2] = v;
    data.data[i + 3] = Math.round(amount * 255);
  }
  tctx.putImageData(data, 0, 0);
  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  ctx.globalAlpha = 0.42;
  ctx.fillStyle = ctx.createPattern(tiny, 'repeat');
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

function vignette(ctx, w, h, strength = 0.26) {
  const g = ctx.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.82);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function bokeh(ctx, w, h, count, r, hues, alphaMax = 0.5) {
  for (let i = 0; i < count; i++) {
    const x = rand(r, -w * 0.1, w * 1.1);
    const y = rand(r, -h * 0.1, h * 1.1);
    const rad = rand(r, w * 0.02, w * 0.09);
    const hue = pick(r, hues);
    const g = ctx.createRadialGradient(x, y, rad * 0.2, x, y, rad);
    g.addColorStop(0, hsl(hue, 70, 72, rand(r, 0.18, alphaMax)));
    g.addColorStop(0.75, hsl(hue, 70, 60, rand(r, 0.08, alphaMax * 0.6)));
    g.addColorStop(1, hsl(hue, 70, 55, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fill();
  }
}

/* ---------------- scenes ---------------- */

function soft(ctx, px, fn) {
  const prev = ctx.filter;
  if (px) ctx.filter = `blur(${px}px)`;
  fn();
  ctx.filter = prev && prev !== 'none' ? prev : 'none';
}

function ridgePoints(r, w, baseY, amp, segs = 46, rough = 0.6) {
  const pts = [];
  let v = 0;
  let y = baseY;
  for (let i = 0; i <= segs; i++) {
    v += (r() - 0.5) * amp * 0.14 * rough;
    v *= 0.88;
    y = Math.max(baseY - amp, Math.min(baseY + amp * 0.06, y - v));
    pts.push([-w * 0.03 + (w * 1.06) * i / segs, y]);
  }
  return pts;
}

function fillRidge(ctx, pts, h, top, bottom) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], h);
  ctx.lineTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length - 1; i++) {
    const xc = (pts[i][0] + pts[i + 1][0]) / 2;
    const yc = (pts[i][1] + pts[i + 1][1]) / 2;
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], xc, yc);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last[0], last[1]);
  ctx.lineTo(last[0], h);
  ctx.closePath();
  const topY = pts.reduce((m, p) => Math.min(m, p[1]), h);
  const g = ctx.createLinearGradient(0, topY, 0, h);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fill();
}

function clouds(ctx, w, h, r, tone, count = 8, yRange = [0.05, 0.5], alpha = 0.3, blurPx = 8) {
  soft(ctx, blurPx, () => {
    for (let i = 0; i < count; i++) {
      const cx = rand(r, -w * 0.15, w * 1.15);
      const cy = h * rand(r, yRange[0], yRange[1]);
      const cw = w * rand(r, 0.12, 0.42);
      const ch = cw * rand(r, 0.12, 0.26);
      ctx.fillStyle = tone.replace('ALPHA', String(rand(r, alpha * 0.4, alpha)));
      ctx.beginPath();
      ctx.ellipse(cx, cy, cw / 2, ch / 2, rand(r, -0.1, 0.1), 0, 7);
      ctx.fill();
    }
  });
}

function paintMoment(ctx, w, h, r) {
  const variant = Math.floor(r() * 3);
  const skies = [
    ['#16233f', '#3d3a63', '#c4736c', '#f6c08a', '#ffe6c4'],
    ['#1d2b4d', '#5a4a6f', '#c98074', '#f6b381', '#ffe9cd'],
    ['#12334c', '#36647f', '#d18e74', '#f8cd97', '#fdf0d8'],
  ][variant];
  const horizon = h * rand(r, 0.52, 0.64);
  sky(ctx, w, h, [[0, skies[0]], [0.35, skies[1]], [0.62, skies[2]], [0.85, skies[3]], [1, skies[4]]]);
  clouds(ctx, w, h, r, 'rgba(255,214,178,ALPHA)', 7, [0.08, 0.42], 0.26, Math.max(4, w * 0.012));

  const sunX = rand(r, w * 0.18, w * 0.82);
  const sunY = horizon - h * rand(r, 0.02, 0.08);
  glow(ctx, sunX, sunY, Math.max(w, h) * 0.6, 'rgba(255,186,130,ALPHA)', 0.5);
  glow(ctx, sunX, sunY, Math.max(w, h) * 0.12, 'rgba(255,236,205,ALPHA)', 0.55);
  ctx.fillStyle = 'rgba(255,251,235,0.92)';
  ctx.beginPath(); ctx.arc(sunX, sunY, Math.min(w, h) * rand(r, 0.012, 0.02), 0, 7); ctx.fill();

  // aerial perspective: far ridges are hazier, lighter, softer
  const far = ridgePoints(r, w, horizon - h * 0.01, h * 0.26, 40, 0.45);
  soft(ctx, Math.max(3, w * 0.008), () => fillRidge(ctx, far, h, mix(skies[1], '#8b89a8', 0.35), mix(skies[2], '#6e6b8c', 0.5)));
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = skies[3];
  ctx.fillRect(0, horizon - h * 0.16, w, h * 0.16);
  ctx.restore();

  const mid = ridgePoints(r, w, horizon + h * 0.01, h * 0.18, 44, 0.7);
  soft(ctx, Math.max(1.5, w * 0.004), () => fillRidge(ctx, mid, h, mix(skies[1], '#4a4463', 0.75), mix(skies[2], '#3a3450', 0.85)));

  const near = ridgePoints(r, w, horizon + h * 0.03, h * 0.1, 48, 0.9);
  fillRidge(ctx, near, h, '#22243a', '#171a2b');

  // water
  const waterTop = horizon + h * 0.04;
  const g = ctx.createLinearGradient(0, waterTop, 0, h);
  g.addColorStop(0, mix(skies[3], '#3a3f5c', 0.45));
  g.addColorStop(0.35, '#2b3048');
  g.addColorStop(1, '#121725');
  ctx.fillStyle = g;
  ctx.fillRect(0, waterTop, w, h - waterTop);

  soft(ctx, 2, () => {
    const refl = ctx.createLinearGradient(0, waterTop, 0, h);
    refl.addColorStop(0, 'rgba(255,205,155,0.5)');
    refl.addColorStop(0.5, 'rgba(255,175,120,0.16)');
    refl.addColorStop(1, 'rgba(255,160,110,0)');
    ctx.fillStyle = refl;
    ctx.beginPath();
    ctx.moveTo(sunX - w * 0.022, waterTop);
    ctx.lineTo(sunX + w * 0.022, waterTop);
    ctx.lineTo(sunX + w * 0.085, h);
    ctx.lineTo(sunX - w * 0.085, h);
    ctx.closePath(); ctx.fill();
  });

  for (let i = 0; i < 80; i++) {
    const t = Math.pow(r(), 1.5);
    const y = waterTop + t * (h - waterTop);
    ctx.strokeStyle = `rgba(255,228,198,${rand(r, 0.03, 0.22) * (1 - t * 0.3)})`;
    ctx.lineWidth = 0.5 + t * 2;
    const cx = sunX + rand(r, -1, 1) * w * (0.02 + t * 0.13);
    const len = rand(r, w * 0.008, w * 0.05) * (0.4 + t);
    ctx.beginPath(); ctx.moveTo(cx - len / 2, y); ctx.lineTo(cx + len / 2, y); ctx.stroke();
  }
  vignette(ctx, w, h, 0.28);
}

function paintForest(ctx, w, h, r) {
  const warm = r() > 0.45;
  sky(ctx, w, h, warm
    ? [[0, '#d5e3c4'], [0.3, '#93ac74'], [0.65, '#48633f'], [1, '#14210f']]
    : [[0, '#c3d8d2'], [0.35, '#7d9b90'], [0.7, '#365349'], [1, '#0e1a16']]);
  glow(ctx, w * rand(r, 0.25, 0.75), h * 0.06, h * 1.1, 'rgba(255,246,208,ALPHA)', 0.4);

  // depth: far canopy, blurred
  soft(ctx, Math.max(4, w * 0.012), () => {
    for (let i = 0; i < 40; i++) {
      const x = rand(r, -w * 0.1, w * 1.1);
      const y = rand(r, -h * 0.1, h * 0.55);
      const rad = rand(r, w * 0.05, w * 0.16);
      ctx.fillStyle = `rgba(${warm ? '110,140,80' : '90,120,105'},${rand(r, 0.15, 0.4)})`;
      ctx.beginPath(); ctx.ellipse(x, y, rad, rad * 0.7, rand(r, 0, 3), 0, 7); ctx.fill();
    }
  });

  const trunk = (x, top, bottom, tw, alpha, lean, blurPx, dark) => {
    const paint = () => {
      ctx.globalAlpha = alpha;
      const g = ctx.createLinearGradient(x, 0, x + tw, 0);
      g.addColorStop(0, dark ? '#0d0b08' : '#2a211a');
      g.addColorStop(0.4, dark ? '#191410' : '#4a3928');
      g.addColorStop(0.78, dark ? '#2a221a' : '#7a5c3c');
      g.addColorStop(1, dark ? '#100d0a' : '#3a2b1e');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x, bottom);
      ctx.quadraticCurveTo(x + lean * 0.3, (top + bottom) / 2, x + lean, top);
      ctx.lineTo(x + lean + tw * 0.65, top);
      ctx.quadraticCurveTo(x + tw * 0.5 + lean * 0.3, (top + bottom) / 2, x + tw, bottom);
      ctx.closePath(); ctx.fill();
      // bark texture
      ctx.globalAlpha = alpha * 0.5;
      ctx.strokeStyle = dark ? 'rgba(80,68,54,0.5)' : 'rgba(20,14,10,0.5)';
      ctx.lineWidth = Math.max(0.5, tw * 0.06);
      for (let i = 0; i < 4; i++) {
        const bx = x + tw * rand(r, 0.15, 0.8);
        ctx.beginPath();
        ctx.moveTo(bx, top + rand(r, 0, h * 0.2));
        ctx.lineTo(bx + rand(r, -tw * 0.1, tw * 0.1), bottom - rand(r, 0, h * 0.2));
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };
    if (blurPx) soft(ctx, blurPx, paint); else paint();
  };

  // mid trees (irregular spacing, tapered, leaning)
  for (let i = 0; i < 5; i++) {
    const tw = rand(r, w * 0.016, w * 0.042);
    trunk(rand(r, -w * 0.15, w * 1.15), rand(r, -h * 0.35, h * 0.05), h * rand(r, 0.8, 1.05), tw, rand(r, 0.62, 0.92), rand(r, -w * 0.03, w * 0.03), 1.5, false);
  }
  // blurred leaf clusters at the canopy line
  soft(ctx, Math.max(3, w * 0.008), () => {
    for (let i = 0; i < 16; i++) {
      const lx = rand(r, -w * 0.05, w * 1.05);
      const ly = rand(r, -h * 0.05, h * 0.5);
      const lr = rand(r, w * 0.04, w * 0.14);
      ctx.fillStyle = `rgba(${warm ? '96,124,58' : '62,96,78'},${rand(r, 0.18, 0.42)})`;
      ctx.beginPath();
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2;
        ctx.lineTo(lx + Math.cos(a) * lr, ly + Math.sin(a) * lr * 0.7);
      }
      ctx.closePath(); ctx.fill();
    }
  });

  // fog bands
  for (let i = 0; i < 3; i++) {
    const g = ctx.createLinearGradient(0, h * (0.2 + i * 0.16), 0, h * (0.4 + i * 0.18));
    g.addColorStop(0, 'rgba(230,240,225,0)');
    g.addColorStop(0.5, `rgba(230,240,225,${0.1 + i * 0.04})`);
    g.addColorStop(1, 'rgba(230,240,225,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  // foreground out-of-focus trunk
  trunk(r() > 0.5 ? -w * rand(r, 0.02, 0.1) : w * rand(r, 0.92, 1), -h * 0.1, h * 1.1, w * rand(r, 0.04, 0.075), 0.85, 0, Math.max(4, w * 0.008), true);

  // canopy mass across the top (dark, irregular lower edge)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  const segs = 14;
  for (let i = 0; i <= segs; i++) {
    const x = (w * i) / segs;
    const y = h * (0.16 + rand(r, -0.1, 0.16));
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, 0);
  ctx.closePath();
  const canopyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.42);
  canopyGrad.addColorStop(0, warm ? 'rgba(46,64,32,0.92)' : 'rgba(30,52,44,0.92)');
  canopyGrad.addColorStop(1, 'rgba(20,32,20,0)');
  ctx.fillStyle = canopyGrad;
  ctx.fill();
  ctx.restore();

  // light shafts
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < 6; i++) {
    const x = rand(r, -w * 0.2, w);
    const g = ctx.createLinearGradient(x, 0, x + w * 0.22, h);
    g.addColorStop(0, `rgba(255,242,206,${rand(r, 0.08, 0.2)})`);
    g.addColorStop(1, 'rgba(255,242,206,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + w * rand(r, 0.02, 0.07), 0);
    ctx.lineTo(x + w * rand(r, 0.22, 0.44), h);
    ctx.lineTo(x + w * rand(r, 0.1, 0.26), h);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();

  const ground = ctx.createLinearGradient(0, h * 0.72, 0, h);
  ground.addColorStop(0, 'rgba(24,34,20,0)');
  ground.addColorStop(1, 'rgba(14,22,12,0.95)');
  ctx.fillStyle = ground;
  ctx.fillRect(0, h * 0.65, w, h * 0.35);
  for (let i = 0; i < 30; i++) {
    ctx.fillStyle = `rgba(${warm ? '150,170,90' : '90,130,100'},${rand(r, 0.1, 0.3)})`;
    const x = rand(r, 0, w);
    const y = h * rand(r, 0.86, 1);
    ctx.beginPath(); ctx.ellipse(x, y, rand(r, 2, 9), rand(r, 1, 3), rand(r, 0, 3), 0, 7); ctx.fill();
  }
  vignette(ctx, w, h, 0.36);
}

function paintCity(ctx, w, h, r) {
  const blueHour = r() > 0.4;
  const horizon = h * rand(r, 0.64, 0.76);
  sky(ctx, w, h, blueHour
    ? [[0, '#0c1730'], [0.45, '#27395e'], [0.78, '#8a6570'], [1, '#e6a374']]
    : [[0, '#070b18'], [0.5, '#161f3d'], [0.86, '#402f52'], [1, '#70545c']]);
  clouds(ctx, w, h, r, 'rgba(180,160,190,ALPHA)', 6, [0.1, 0.5], 0.16, 12);
  glow(ctx, w * rand(r, 0.15, 0.85), horizon - h * 0.04, w * 0.8, 'rgba(255,175,110,ALPHA)', 0.3);

  for (let i = 0; i < 26; i++) {
    ctx.fillStyle = `rgba(255,255,255,${rand(r, 0.12, 0.5)})`;
    const s = rand(r, 0.7, 1.5);
    ctx.fillRect(rand(r, 0, w), rand(r, 0, h * 0.38), s, s);
  }

  const drawSkyline = (minH, maxH, color, alpha, winChance, baseOff) => {
    let x = -w * 0.05;
    while (x < w * 1.05) {
      const bw = rand(r, w * 0.03, w * 0.1);
      const bh = h * rand(r, minH, maxH);
      const base = horizon + baseOff;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.fillRect(x, base - bh, bw, bh + h * 0.4);
      ctx.globalAlpha = 1;
      if (winChance > 0) {
        const cell = Math.max(3, bw / 7);
        for (let wy = base - bh + cell; wy < base + h * 0.02; wy += cell) {
          for (let wx = x + cell * 0.7; wx < x + bw - cell * 0.4; wx += cell) {
            if (r() > 1 - winChance) {
              ctx.fillStyle = r() > 0.3
                ? `rgba(255,203,128,${rand(r, 0.45, 0.9)})`
                : `rgba(168,212,255,${rand(r, 0.35, 0.7)})`;
              ctx.fillRect(wx, wy, Math.max(1, cell * 0.4), Math.max(1, cell * 0.5));
            }
          }
        }
      }
      x += bw + rand(r, 1, 4);
    }
  };

  soft(ctx, Math.max(3, w * 0.006), () => drawSkyline(0.14, 0.4, '#2a3450', 0.8, 0.25, h * 0.02));
  drawSkyline(0.24, 0.56, '#141a2c', 0.96, 0.5, h * 0.05);

  // street glow + reflections
  const g = ctx.createLinearGradient(0, horizon, 0, h);
  g.addColorStop(0, 'rgba(255,176,112,0.22)');
  g.addColorStop(0.5, 'rgba(255,150,100,0.08)');
  g.addColorStop(1, 'rgba(255,140,90,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, horizon + h * 0.1, w, h);
  soft(ctx, 6, () => bokeh(ctx, w, h, 18, r, [28, 40, 200], 0.5));
  vignette(ctx, w, h, 0.4);
}

function paintBeach(ctx, w, h, r) {
  const horizon = h * rand(r, 0.38, 0.5);
  sky(ctx, w, h, [[0, '#2b6b9c'], [0.5, '#78b1cc'], [0.82, '#ffe2ba'], [1, '#fff4dd']]);
  clouds(ctx, w, h, r, 'rgba(255,252,245,ALPHA)', 7, [0.08, 0.4], 0.3, 10);
  const sunX = w * rand(r, 0.15, 0.7);
  glow(ctx, sunX, horizon - h * 0.05, Math.max(w, h) * 0.55, 'rgba(255,212,150,ALPHA)', 0.45);
  glow(ctx, sunX, horizon - h * 0.04, h * 0.07, 'rgba(255,250,232,ALPHA)', 0.85);

  const sea = ctx.createLinearGradient(0, horizon, 0, h * 0.84);
  sea.addColorStop(0, '#69b0be');
  sea.addColorStop(0.3, '#3f93a8');
  sea.addColorStop(0.7, '#2b7d93');
  sea.addColorStop(1, '#84c3c7');
  ctx.fillStyle = sea;
  ctx.fillRect(0, horizon, w, h);

  for (let i = 0; i < 100; i++) {
    const t = Math.pow(r(), 1.4);
    const y = horizon + t * h * 0.46;
    ctx.strokeStyle = `rgba(255,255,255,${rand(r, 0.05, 0.36) * (0.4 + t)})`;
    ctx.lineWidth = 0.5 + t * 2;
    const x = rand(r, -w * 0.1, w);
    const len = rand(r, w * 0.02, w * 0.18);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + len * 0.5, y - 1.5, x + len, y + rand(r, -1, 1));
    ctx.stroke();
  }
  soft(ctx, 1.5, () => {
    for (let i = 0; i < 50; i++) {
      const y = horizon + Math.pow(r(), 1.7) * h * 0.4;
      ctx.fillStyle = `rgba(255,248,224,${rand(r, 0.2, 0.8)})`;
      ctx.fillRect(sunX + rand(r, -w * 0.1, w * 0.1), y, rand(r, 2, 10), rand(r, 1, 2));
    }
  });

  const shoreY = h * 0.82;
  ctx.beginPath();
  ctx.moveTo(0, shoreY + h * 0.04);
  ctx.bezierCurveTo(w * 0.3, shoreY - h * 0.06, w * 0.65, shoreY + h * 0.02, w, shoreY - h * 0.02);
  ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath();
  const sand = ctx.createLinearGradient(0, shoreY - h * 0.04, 0, h);
  sand.addColorStop(0, '#f0dcb6');
  sand.addColorStop(0.35, '#dcc09a');
  sand.addColorStop(1, '#b1906f');
  ctx.fillStyle = sand;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = h * 0.005;
  ctx.beginPath();
  ctx.moveTo(0, shoreY + h * 0.03);
  ctx.bezierCurveTo(w * 0.35, shoreY - h * 0.05, w * 0.6, shoreY + h * 0.015, w, shoreY - h * 0.03);
  ctx.stroke();
  const wet = ctx.createLinearGradient(0, h * 0.86, 0, h);
  wet.addColorStop(0, 'rgba(255,226,192,0.35)');
  wet.addColorStop(1, 'rgba(150,120,95,0)');
  ctx.fillStyle = wet;
  ctx.fillRect(0, h * 0.84, w, h * 0.16);
  vignette(ctx, w, h, 0.22);
}

function paintDesert(ctx, w, h, r) {
  const horizon = h * rand(r, 0.44, 0.54);
  sky(ctx, w, h, [[0, '#20325c'], [0.42, '#8a6880'], [0.72, '#eaa578'], [1, '#ffd2a0']]);
  clouds(ctx, w, h, r, 'rgba(255,206,170,ALPHA)', 5, [0.1, 0.42], 0.22, 10);
  glow(ctx, w * rand(r, 0.25, 0.75), horizon - h * 0.03, w * 0.5, 'rgba(255,190,130,ALPHA)', 0.45);

  for (let i = 0; i < 5; i++) {
    const y = h * (0.5 + i * 0.105);
    const pts = ridgePoints(r, w, y, h * 0.05, 26, 0.35);
    soft(ctx, i < 2 ? Math.max(2, w * 0.004) : 0, () => {
      fillRidge(ctx, pts, h, mix('#f8cd9a', '#c7865f', 0.15 + i * 0.2), mix('#a9674c', '#6a3b30', 0.1 + i * 0.16));
    });
    // wind ripples
    for (let k = 0; k < 14; k++) {
      const ry = y + h * rand(r, 0.01, 0.14);
      ctx.strokeStyle = `rgba(255,225,190,${rand(r, 0.03, 0.1)})`;
      ctx.lineWidth = rand(r, 0.4, 1.2);
      ctx.beginPath();
      const x0 = rand(r, -w * 0.05, w);
      ctx.moveTo(x0, ry);
      ctx.bezierCurveTo(x0 + w * 0.1, ry - h * 0.008, x0 + w * 0.2, ry + h * 0.008, x0 + w * 0.3, ry);
      ctx.stroke();
    }
  }
  vignette(ctx, w, h, 0.26);
}

function paintField(ctx, w, h, r) {
  const horizon = h * rand(r, 0.4, 0.54);
  sky(ctx, w, h, [[0, '#2f4c76'], [0.4, '#8fa0b6'], [0.72, '#ffd29c'], [1, '#fff0cf']]);
  clouds(ctx, w, h, r, 'rgba(255,226,196,ALPHA)', 6, [0.06, 0.4], 0.26, 12);
  const sunX = w * rand(r, 0.2, 0.8);
  glow(ctx, sunX, horizon - h * 0.02, w * 0.55, 'rgba(255,204,146,ALPHA)', 0.5);

  const hillColors = ['#9aa877', '#7d935c', '#5f7947', '#42552f', '#2f4025'];
  for (let i = 0; i < 5; i++) {
    const y = horizon + i * h * 0.08;
    const pts = ridgePoints(r, w, y, h * 0.03, 26, 0.3);
    soft(ctx, i < 2 ? 3 : 0, () => {
      fillRidge(ctx, pts, h, mix(hillColors[i], '#f6d29b', 0.3 - i * 0.05), mix(hillColors[Math.min(4, i + 1)], '#31401f', 0.35));
    });
  }
  if (r() > 0.4) {
    const tx = w * rand(r, 0.1, 0.9);
    const ty = horizon + h * rand(r, 0.03, 0.14);
    const th = h * rand(r, 0.09, 0.18);
    soft(ctx, 2, () => {
      ctx.fillStyle = 'rgba(36,38,24,0.9)';
      ctx.fillRect(tx, ty - th, Math.max(1.6, w * 0.004), th);
      ctx.beginPath();
      ctx.ellipse(tx + w * 0.002, ty - th, th * 0.48, th * 0.4, 0, 0, 7);
      ctx.fill();
    });
  }
  // flower bokeh in the foreground
  for (let i = 0; i < 80; i++) {
    const t = Math.pow(r(), 1.15);
    const y = horizon + h * 0.1 + t * h * 0.5;
    const s = 1 + t * 4.5;
    ctx.fillStyle = pick(r, ['rgba(255,238,168,0.9)', 'rgba(255,218,140,0.75)', 'rgba(252,248,214,0.7)', 'rgba(244,196,120,0.6)']);
    ctx.beginPath(); ctx.arc(rand(r, 0, w), y, s, 0, 7); ctx.fill();
  }
  soft(ctx, 5, () => {
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = `rgba(255,240,190,${rand(r, 0.05, 0.14)})`;
      ctx.beginPath();
      ctx.ellipse(rand(r, 0, w), h * rand(r, 0.8, 1.05), rand(r, 8, 30), rand(r, 6, 16), 0, 0, 7);
      ctx.fill();
    }
  });
  vignette(ctx, w, h, 0.24);
}

function paintPortrait(ctx, w, h, r) {
  // A backlit person seen from behind: the classic travel-photo silhouette.
  const tone = Math.floor(r() * 3);
  const bg = [
    ['#33565e', '#a8c8ba', '#f7dcb4'],
    ['#43303c', '#b07a7e', '#ffdcb2'],
    ['#21314d', '#5d7ba4', '#ffd0a0'],
  ][tone];
  sky(ctx, w, h, [[0, bg[0]], [0.45, bg[1]], [1, shade(bg[2], -0.12)]]);
  soft(ctx, 7, () => bokeh(ctx, w, h, 36, r, [tone === 0 ? 150 : 28, 42, 12], 0.55));

  const cx = w * rand(r, 0.42, 0.6);
  const headR = Math.min(w, h) * rand(r, 0.17, 0.205);
  const headY = h * rand(r, 0.36, 0.45);
  const facing = r() > 0.5 ? 1 : -1;
  const hairColor = pick(r, ['#1d1512', '#2c1c14', '#16161e', '#3a2418']);
  const cloth = pick(r, ['#3d4857', '#5a4a3c', '#2b3340', '#4a3d33']);

  // torso
  ctx.beginPath();
  ctx.moveTo(cx - headR * 2.9, h);
  ctx.bezierCurveTo(cx - headR * 2.2, h - headR * 1.55, cx - headR * 1.12, headY + headR * 1.4, cx - headR * 0.5, headY + headR * 1.1);
  ctx.lineTo(cx + headR * 0.5, headY + headR * 1.1);
  ctx.bezierCurveTo(cx + headR * 1.12, headY + headR * 1.4, cx + headR * 2.2, h - headR * 1.55, cx + headR * 2.9, h);
  ctx.closePath();
  const clothGrad = ctx.createLinearGradient(0, headY + headR, 0, h);
  clothGrad.addColorStop(0, shade(cloth, 0.16));
  clothGrad.addColorStop(0.55, cloth);
  clothGrad.addColorStop(1, shade(cloth, -0.42));
  ctx.fillStyle = clothGrad;
  ctx.fill();
  // collar
  ctx.strokeStyle = 'rgba(0,0,0,0.2)';
  ctx.lineWidth = Math.max(1, headR * 0.05);
  ctx.beginPath();
  ctx.moveTo(cx - headR * 0.55, headY + headR * 1.16);
  ctx.quadraticCurveTo(cx, headY + headR * 1.42, cx + headR * 0.55, headY + headR * 1.16);
  ctx.stroke();

  // neck
  ctx.fillStyle = shade('#7a5240', -0.35);
  ctx.fillRect(cx - headR * 0.3, headY + headR * 0.75, headR * 0.6, headR * 0.42);

  // head (hair covers everything, back view)
  ctx.fillStyle = hairColor;
  ctx.beginPath();
  ctx.ellipse(cx, headY, headR * 0.86, headR * 1.02, 0, 0, 7);
  ctx.fill();
  // hair texture / strands
  ctx.strokeStyle = 'rgba(255,235,210,0.1)';
  ctx.lineWidth = Math.max(0.6, headR * 0.035);
  for (let i = 0; i < 9; i++) {
    const sx = cx + rand(r, -headR * 0.7, headR * 0.7);
    ctx.beginPath();
    ctx.moveTo(sx, headY - headR * 0.95);
    ctx.quadraticCurveTo(sx + rand(r, -headR * 0.2, headR * 0.2), headY, sx + rand(r, -headR * 0.3, headR * 0.3), headY + headR * (0.6 + rand(r, 0, 0.35)));
    ctx.stroke();
  }
  if (r() > 0.55) {
    // long hair falling on the shoulders
    ctx.fillStyle = hairColor;
    ctx.beginPath();
    ctx.moveTo(cx - headR * 0.8, headY + headR * 0.1);
    ctx.quadraticCurveTo(cx - headR * 1.15, headY + headR * 0.95, cx - headR * 0.9, headY + headR * 1.35);
    ctx.quadraticCurveTo(cx - headR * 0.55, headY + headR * 0.7, cx - headR * 0.4, headY + headR * 0.2);
    ctx.closePath();
    ctx.moveTo(cx + headR * 0.8, headY + headR * 0.1);
    ctx.quadraticCurveTo(cx + headR * 1.15, headY + headR * 0.95, cx + headR * 0.9, headY + headR * 1.35);
    ctx.quadraticCurveTo(cx + headR * 0.55, headY + headR * 0.7, cx + headR * 0.4, headY + headR * 0.2);
    ctx.closePath();
    ctx.fill();
  }

  // rim light
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  glow(ctx, cx + facing * headR * 0.8, headY - headR * 0.2, headR * 1.6, 'rgba(255,222,172,ALPHA)', 0.4);
  glow(ctx, cx + facing * headR * 1.6, headY + headR * 1.2, headR * 2.2, 'rgba(255,220,170,ALPHA)', 0.16);
  ctx.restore();

  soft(ctx, Math.max(3, headR * 0.16), () => {
    glow(ctx, cx, h + headR * 0.2, headR * 5, 'rgba(0,0,0,ALPHA)', 0.24);
  });
  vignette(ctx, w, h, 0.3);
}

function paintMacro(ctx, w, h, r) {
  const hue = pick(r, [350, 20, 300, 45, 160]);
  sky(ctx, w, h, [[0, hsl(hue, 34, 12)], [0.6, hsl(hue, 44, 22)], [1, hsl(hue, 46, 10)]]);
  soft(ctx, 8, () => bokeh(ctx, w, h, 26, r, [hue, hue + 20, hue - 30], 0.5));

  const cx = w * rand(r, 0.4, 0.6);
  const cy = h * rand(r, 0.44, 0.58);
  const rad = Math.min(w, h) * rand(r, 0.28, 0.38);
  const petals = 6 + Math.floor(r() * 4);
  for (let i = 0; i < petals; i++) {
    const a = (i / petals) * Math.PI * 2 + rand(r, -0.12, 0.12);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(a);
    const g = ctx.createLinearGradient(0, 0, rad, 0);
    g.addColorStop(0, hsl(hue - 12, 62, 46, 0.96));
    g.addColorStop(0.45, hsl(hue, 74, 60, 0.94));
    g.addColorStop(0.85, hsl(hue + 14, 82, 74, 0.8));
    g.addColorStop(1, hsl(hue + 18, 85, 84, 0.5));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(rad * 0.58, 0, rad * 0.64, rad * 0.32, 0, 0, 7);
    ctx.fill();
    ctx.strokeStyle = hsl(hue, 34, 26, 0.16);
    ctx.lineWidth = Math.max(0.6, rad * 0.018);
    for (let v = 0; v < 3; v++) {
      ctx.beginPath();
      ctx.moveTo(rad * 0.12, rand(r, -rad * 0.1, rad * 0.1));
      ctx.quadraticCurveTo(rad * 0.5, rand(r, -rad * 0.2, rad * 0.2), rad * 1.1, rand(r, -rad * 0.08, rad * 0.08));
      ctx.stroke();
    }
    ctx.restore();
  }
  const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad * 0.44);
  core.addColorStop(0, hsl(46, 88, 74));
  core.addColorStop(0.65, hsl(hue, 62, 42));
  core.addColorStop(1, hsl(hue, 52, 24));
  ctx.fillStyle = core;
  ctx.beginPath(); ctx.arc(cx, cy, rad * 0.38, 0, 7); ctx.fill();
  for (let i = 0; i < 34; i++) {
    ctx.fillStyle = 'rgba(255,242,196,0.45)';
    ctx.beginPath();
    ctx.arc(cx + rand(r, -rad * 0.32, rad * 0.32), cy + rand(r, -rad * 0.32, rad * 0.32), rand(r, 0.6, 1.6), 0, 7);
    ctx.fill();
  }
  soft(ctx, 3, () => glow(ctx, cx - rad * 0.35, cy - rad * 0.45, rad * 1.3, 'rgba(255,238,205,ALPHA)', 0.18));
  vignette(ctx, w, h, 0.4);
}

function paintAurora(ctx, w, h, r) {
  sky(ctx, w, h, [[0, '#02060f'], [0.5, '#061425'], [1, '#0b1c2a']]);
  for (let i = 0; i < 170; i++) {
    const s = rand(r, 0.5, 1.4);
    ctx.fillStyle = `rgba(255,255,255,${rand(r, 0.2, 0.95)})`;
    ctx.fillRect(rand(r, 0, w), rand(r, 0, h * 0.72), s, s);
  }
  for (let i = 0; i < 6; i++) {
    const x0 = rand(r, -w * 0.15, w * 0.85);
    const g = ctx.createLinearGradient(x0, 0, x0 + w * 0.22, h);
    g.addColorStop(0, 'rgba(92,240,180,0)');
    g.addColorStop(0.26, `rgba(96,238,178,${rand(r, 0.14, 0.32)})`);
    g.addColorStop(0.56, `rgba(120,196,255,${rand(r, 0.08, 0.2)})`);
    g.addColorStop(1, 'rgba(40,80,110,0)');
    ctx.fillStyle = g;
    soft(ctx, 1.6, () => {
      ctx.beginPath();
      ctx.moveTo(x0, 0);
      ctx.bezierCurveTo(x0 + w * 0.3, h * 0.35, x0 - w * 0.15, h * 0.6, x0 + w * 0.22, h * 0.92);
      ctx.lineTo(x0 + w * 0.38, h * 0.92);
      ctx.bezierCurveTo(x0 + w * 0.02, h * 0.62, x0 + w * 0.46, h * 0.36, x0 + w * 0.26, 0);
      ctx.closePath(); ctx.fill();
    });
  }
  // vertical striations give the curtains their characteristic texture
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < 60; i++) {
    const x = rand(r, 0, w);
    const top = rand(r, 0, h * 0.25);
    const len = rand(r, h * 0.2, h * 0.75);
    const g = ctx.createLinearGradient(0, top, 0, top + len);
    g.addColorStop(0, 'rgba(120,255,200,0)');
    g.addColorStop(0.45, `rgba(120,255,200,${rand(r, 0.04, 0.16)})`);
    g.addColorStop(1, 'rgba(120,255,200,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, top, rand(r, 0.8, 2.4), len);
  }
  ctx.restore();

  const ridge = h * 0.82;
  const pts = ridgePoints(r, w, ridge, h * 0.07, 30, 0.5);
  fillRidge(ctx, pts, h, '#142130', '#060a10');
  // snow caps catching the aurora light
  ctx.fillStyle = 'rgba(150,220,205,0.18)';
  for (let i = 0; i < 22; i++) {
    const x = rand(r, 0, w);
    const y = ridge - rand(r, 0, h * 0.05);
    ctx.beginPath(); ctx.ellipse(x, y, rand(r, 4, 22), rand(r, 2, 7), rand(r, -0.3, 0.3), 0, 7); ctx.fill();
  }
  ctx.fillStyle = 'rgba(110,190,180,0.1)';
  ctx.fillRect(0, ridge, w, h - ridge);
  vignette(ctx, w, h, 0.32);
}

function paintArch(ctx, w, h, r) {
  const warm = r() > 0.32;
  const wallBase = warm ? '#241b14' : '#141a20';
  const winX = w * rand(r, 0.30, 0.44);
  const winY = h * rand(r, 0.07, 0.15);
  const winW = w * rand(r, 0.36, 0.45);
  const winH = h * rand(r, 0.48, 0.58);
  const cx = winX + winW / 2;
  const cy = winY + winH / 2;
  const bezel = Math.max(2, w * 0.013);
  const floorY = h * rand(r, 0.72, 0.78);

  /* ---- wall ---- */
  const wall = ctx.createLinearGradient(0, 0, 0, h);
  wall.addColorStop(0, shade(wallBase, -0.16));
  wall.addColorStop(0.55, wallBase);
  wall.addColorStop(1, shade(wallBase, -0.42));
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, w, h);

  const wallLight = ctx.createRadialGradient(cx, cy, Math.min(winW, winH) * 0.1, cx, cy, Math.max(w, h) * 0.92);
  wallLight.addColorStop(0, warm ? 'rgba(206,158,104,0.60)' : 'rgba(150,176,198,0.52)');
  wallLight.addColorStop(0.4, warm ? 'rgba(126,90,60,0.30)' : 'rgba(88,106,124,0.26)');
  wallLight.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = wallLight;
  ctx.fillRect(0, 0, w, h);

  // plaster mottling
  soft(ctx, Math.max(3, w * 0.006), () => {
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = `rgba(255,236,208,${rand(r, 0.012, 0.045)})`;
      ctx.beginPath();
      ctx.ellipse(rand(r, 0, w), rand(r, 0, h * 0.9), rand(r, w * 0.03, w * 0.16), rand(r, h * 0.02, h * 0.1), rand(r, 0, 3), 0, 7);
      ctx.fill();
    }
  });

  /* ---- window reveal (wall thickness) ---- */
  const rev = Math.max(3, w * 0.022);
  ctx.fillStyle = shade(wallBase, -0.3);
  ctx.beginPath();
  ctx.moveTo(winX - bezel, winY - bezel);
  ctx.lineTo(winX - bezel - rev * 0.5, winY - bezel - rev * 0.4);
  ctx.lineTo(winX + winW + bezel + rev * 0.5, winY - bezel - rev * 0.4);
  ctx.lineTo(winX + winW + bezel, winY - bezel);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = shade(wallBase, -0.5);
  ctx.beginPath();
  ctx.moveTo(winX - bezel, winY - bezel);
  ctx.lineTo(winX - bezel - rev * 0.5, winY - bezel - rev * 0.4);
  ctx.lineTo(winX - bezel - rev * 0.5, winY + winH + bezel + rev * 0.5);
  ctx.lineTo(winX - bezel, winY + winH + bezel);
  ctx.closePath();
  ctx.fill();

  /* ---- view through the glass ---- */
  ctx.save();
  ctx.beginPath();
  ctx.rect(winX, winY, winW, winH);
  ctx.clip();

  const out1 = warm ? '#c98f52' : '#8fa8bd';
  const out2 = warm ? '#f7d9a4' : '#d7e6f2';
  const out3 = warm ? '#fff1d4' : '#f4fbff';
  const g2 = ctx.createLinearGradient(winX, winY, winX + winW * 0.3, winY + winH);
  g2.addColorStop(0, out3);
  g2.addColorStop(0.45, out2);
  g2.addColorStop(1, out1);
  ctx.fillStyle = g2;
  ctx.fillRect(winX, winY, winW, winH);

  // distant rooftops / tree line, washed by the exposure
  soft(ctx, Math.max(4, w * 0.012), () => {
    ctx.fillStyle = warm ? 'rgba(120,78,44,0.30)' : 'rgba(78,98,116,0.28)';
    let bx = winX - winW * 0.05;
    while (bx < winX + winW * 1.05) {
      const bw = winW * rand(r, 0.06, 0.16);
      const bh = winH * rand(r, 0.10, 0.30);
      ctx.fillRect(bx, winY + winH * 0.62 - bh, bw, bh + winH * 0.4);
      bx += bw * rand(r, 1.05, 1.6);
    }
    for (let i = 0; i < 9; i++) {
      const tx = winX + rand(r, -winW * 0.05, winW * 1.05);
      const ty = winY + winH * rand(r, 0.55, 0.9);
      ctx.fillStyle = warm ? 'rgba(96,74,42,0.34)' : 'rgba(70,90,80,0.30)';
      ctx.beginPath();
      ctx.ellipse(tx, ty, winW * rand(r, 0.05, 0.14), winH * rand(r, 0.05, 0.14), 0, 0, 7);
      ctx.fill();
    }
  });

  // blown highlights
  soft(ctx, Math.max(10, w * 0.035), () => {
    glow(ctx, cx + winW * rand(r, -0.2, 0.2), winY + winH * rand(r, 0.2, 0.45), Math.max(winW, winH) * 0.85, 'rgba(255,250,238,ALPHA)', 0.7);
  });
  const veil = ctx.createLinearGradient(winX, winY, winX, winY + winH);
  veil.addColorStop(0, 'rgba(255,255,252,0.55)');
  veil.addColorStop(0.5, 'rgba(255,255,250,0.34)');
  veil.addColorStop(1, 'rgba(255,252,242,0.12)');
  ctx.fillStyle = veil;
  ctx.fillRect(winX, winY, winW, winH);
  ctx.restore();

  /* ---- mullions + frame ---- */
  ctx.fillStyle = 'rgba(22,17,13,0.94)';
  ctx.fillRect(winX - bezel, winY - bezel, winW + bezel * 2, bezel);
  ctx.fillRect(winX - bezel, winY + winH, winW + bezel * 2, bezel);
  ctx.fillRect(winX - bezel, winY - bezel, bezel, winH + bezel * 2);
  ctx.fillRect(winX + winW, winY - bezel, bezel, winH + bezel * 2);

  const mull = Math.max(2, winW * 0.023);
  const bars = r() > 0.42
    ? [[cx - mull / 2, winY, mull, winH], [winX, winY + winH * 0.44, winW, mull]]
    : [[cx - mull / 2, winY, mull, winH]];
  for (const [bx, by, bw, bh] of bars) {
    ctx.fillStyle = 'rgba(26,20,15,0.9)';
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = 'rgba(255,246,224,0.20)';
    ctx.fillRect(bx, by, Math.max(1, bw * 0.16), bh);
  }

  /* ---- sill ---- */
  const sillH = Math.max(4, h * 0.016);
  const sillX = winX - bezel - rev * 0.4;
  const sillW = winW + (bezel + rev * 0.4) * 2;
  soft(ctx, Math.max(3, w * 0.008), () => {
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.fillRect(sillX + w * 0.006, winY + winH + bezel + sillH * 0.6, sillW, sillH * 2.4);
  });
  const sillFace = ctx.createLinearGradient(0, winY + winH + bezel, 0, winY + winH + bezel + sillH * 2);
  sillFace.addColorStop(0, warm ? '#8d7358' : '#5e6c78');
  sillFace.addColorStop(1, warm ? '#4a3a2b' : '#2c343d');
  ctx.fillStyle = sillFace;
  ctx.fillRect(sillX, winY + winH + bezel, sillW, sillH * 1.6);
  ctx.fillStyle = warm ? 'rgba(255,238,210,0.17)' : 'rgba(224,240,255,0.15)';
  ctx.fillRect(sillX, winY + winH + bezel, sillW, Math.max(1, sillH * 0.26));

  /* ---- sheer curtains ---- */
  const curtainSides = r();
  const panels = curtainSides > 0.72 ? [-1, 1] : [curtainSides > 0.34 ? -1 : 1];
  for (const side of panels) {
    const cw = winW * rand(r, 0.16, 0.30);
    const x0 = side < 0 ? winX - bezel - cw * rand(r, 0.55, 0.9) : winX + winW + bezel - cw * rand(r, 0.1, 0.45);
    const topY = winY - bezel - rev * rand(r, 0.4, 1.2);
    const botY = h * rand(r, 0.80, 0.90);
    const n = 14;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const fold = Math.sin(t * Math.PI * 5 + rand(r, 0, 0.3)) * 0.5 + 0.5;
      const xa = x0 + cw * t;
      const xb = x0 + cw * (i + 1) / n;
      const driftA = Math.sin(t * Math.PI * 1.4) * cw * 0.05;
      const driftB = Math.sin(((i + 1) / n) * Math.PI * 1.4) * cw * 0.05;
      const g = ctx.createLinearGradient(xa, 0, xb, 0);
      const a = 0.06 + fold * 0.20;
      const base = warm ? '244,226,198' : '216,230,240';
      g.addColorStop(0, `rgba(${base},${a * 0.6})`);
      g.addColorStop(0.5, `rgba(${base},${a})`);
      g.addColorStop(1, `rgba(${base},${a * 0.6})`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(xa, topY);
      ctx.lineTo(xb, topY);
      ctx.lineTo(xb + driftB, botY);
      ctx.lineTo(xa + driftA, botY);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = warm ? 'rgba(228,208,180,0.10)' : 'rgba(198,214,226,0.10)';
    ctx.fillRect(Math.min(x0, x0 + cw) - cw * 0.02, botY - h * 0.01, cw + cw * 0.05, h * 0.012);
  }

  /* ---- floor ---- */
  const floor = ctx.createLinearGradient(0, floorY, 0, h);
  floor.addColorStop(0, warm ? 'rgba(74,55,40,0.92)' : 'rgba(42,50,58,0.92)');
  floor.addColorStop(1, 'rgba(12,10,9,0.99)');
  ctx.fillStyle = floor;
  ctx.fillRect(0, floorY, w, h - floorY);

  const vx = cx;
  const vy = winY + winH * 0.55;
  // floorboards: alternating plank tone, dark joints — nothing glows
  let px = -w * 0.45;
  while (px < w * 1.45) {
    const spread = 0.42 + rand(r, -0.12, 0.1);
    const gx = vx + (px - vx) * (1 + spread);
    const nextPx = px + w * rand(r, 0.055, 0.115);
    const nextGx = vx + (nextPx - vx) * (1 + spread);
    const tone = rand(r, 0, 1);
    if (tone > 0.46) {
      ctx.fillStyle = tone > 0.78
        ? `rgba(255,236,200,${rand(r, 0.012, 0.028)})`
        : `rgba(0,0,0,${rand(r, 0.05, 0.14)})`;
      ctx.beginPath();
      ctx.moveTo(px, floorY);
      ctx.lineTo(nextPx, floorY);
      ctx.lineTo(nextGx, h);
      ctx.lineTo(gx, h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = Math.max(1, w * 0.0016);
    ctx.beginPath();
    ctx.moveTo(px, floorY);
    ctx.lineTo(gx, h);
    ctx.stroke();
    px = nextPx;
  }
  // receding cross joints, wider apart as they come closer
  for (let i = 1; i < 7; i++) {
    const t = Math.pow(i / 7, 1.9);
    const y = floorY + (h - floorY) * t;
    ctx.strokeStyle = `rgba(0,0,0,${0.08 + t * 0.2})`;
    ctx.lineWidth = Math.max(1, w * (0.0012 + t * 0.0018));
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y + (h - floorY) * 0.004);
    ctx.stroke();
  }

  // ambient occlusion where wall meets floor
  const ao = ctx.createLinearGradient(0, floorY - h * 0.02, 0, floorY + h * 0.05);
  ao.addColorStop(0, 'rgba(0,0,0,0)');
  ao.addColorStop(0.6, 'rgba(0,0,0,0.35)');
  ao.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = ao;
  ctx.fillRect(0, floorY - h * 0.02, w, h * 0.07);

  /* ---- shaft of light + pool on the floor ---- */
  soft(ctx, Math.max(12, w * 0.045), () => {
    const shaft = ctx.createLinearGradient(0, winY + winH, 0, h);
    shaft.addColorStop(0, warm ? 'rgba(255,231,180,0.14)' : 'rgba(226,240,255,0.13)');
    shaft.addColorStop(1, warm ? 'rgba(255,220,168,0.02)' : 'rgba(214,232,248,0.02)');
    ctx.fillStyle = shaft;
    ctx.beginPath();
    ctx.moveTo(winX, winY + winH);
    ctx.lineTo(winX + winW, winY + winH);
    ctx.lineTo(winX + winW + w * 0.06, h);
    ctx.lineTo(winX - w * 0.04, h);
    ctx.closePath();
    ctx.fill();
  });
  soft(ctx, Math.max(18, w * 0.06), () => {
    const pool = ctx.createLinearGradient(0, floorY, 0, h);
    pool.addColorStop(0, warm ? 'rgba(255,229,184,0.20)' : 'rgba(222,240,255,0.16)');
    pool.addColorStop(0.5, warm ? 'rgba(255,226,180,0.09)' : 'rgba(220,238,255,0.07)');
    pool.addColorStop(1, warm ? 'rgba(255,220,170,0.02)' : 'rgba(216,236,252,0.02)');
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.moveTo(winX + winW * 0.1, floorY + h * 0.02);
    ctx.lineTo(winX + winW * 0.94, floorY + h * 0.01);
    ctx.lineTo(winX + winW * 1.18, h);
    ctx.lineTo(winX + w * 0.02, h);
    ctx.closePath();
    ctx.fill();
  });

  /* ---- props ---- */
  const ink = 'rgba(10,9,8,0.86)';
  const rim = warm ? 'rgba(255,232,192,0.30)' : 'rgba(226,242,255,0.28)';

  // framed print on the wall
  if (r() > 0.32) {
    const aw = winW * rand(r, 0.24, 0.36);
    const ah = aw * rand(r, 0.76, 1.18);
    let ax = r() > 0.5 ? winX - bezel - aw - winW * rand(r, 0.1, 0.24) : winX + winW + bezel + winW * rand(r, 0.1, 0.24);
    if (ax + aw > w * 0.955) ax = winX - bezel - aw - winW * 0.12;
    if (ax > w * 0.03 && ax + ah < h) {
      const ay = h * rand(r, 0.1, 0.26);
      soft(ctx, Math.max(3, w * 0.008), () => {
        ctx.fillStyle = 'rgba(0,0,0,0.42)';
        ctx.fillRect(ax + aw * 0.05, ay + ah * 0.05, aw, ah);
      });
      ctx.fillStyle = 'rgba(34,27,21,0.95)';
      ctx.fillRect(ax, ay, aw, ah);
      const matte = Math.min(aw, ah) * 0.1;
      ctx.fillStyle = 'rgba(232,224,208,0.42)';
      ctx.fillRect(ax + matte, ay + matte, aw - matte * 2, ah - matte * 2);
      const ix = ax + matte * 1.9;
      const iy = ay + matte * 1.9;
      const iw = aw - matte * 3.8;
      const ih = ah - matte * 3.8;
      const art = ctx.createLinearGradient(0, iy, 0, iy + ih);
      art.addColorStop(0, warm ? 'rgba(176,152,116,0.8)' : 'rgba(132,150,164,0.8)');
      art.addColorStop(0.52, warm ? 'rgba(214,180,138,0.72)' : 'rgba(186,200,212,0.7)');
      art.addColorStop(1, warm ? 'rgba(96,72,52,0.8)' : 'rgba(78,94,106,0.8)');
      ctx.fillStyle = art;
      ctx.fillRect(ix, iy, iw, ih);
      // a simple printed landscape inside the frame: sun, horizon, ridge
      ctx.fillStyle = warm ? 'rgba(255,244,214,0.75)' : 'rgba(244,250,255,0.7)';
      ctx.beginPath();
      ctx.arc(ix + iw * rand(r, 0.32, 0.62), iy + ih * rand(r, 0.22, 0.36), Math.min(iw, ih) * 0.085, 0, 7);
      ctx.fill();
      const ridgeBase = iy + ih * rand(r, 0.56, 0.66);
      ctx.beginPath();
      ctx.moveTo(ix, ridgeBase);
      ctx.lineTo(ix + iw * 0.22, ridgeBase - ih * rand(r, 0.06, 0.16));
      ctx.lineTo(ix + iw * 0.44, ridgeBase);
      ctx.lineTo(ix + iw * 0.63, ridgeBase - ih * rand(r, 0.04, 0.12));
      ctx.lineTo(ix + iw, ridgeBase + ih * 0.04);
      ctx.lineTo(ix + iw, iy + ih);
      ctx.lineTo(ix, iy + ih);
      ctx.closePath();
      ctx.fillStyle = warm ? 'rgba(58,44,32,0.65)' : 'rgba(40,50,58,0.6)';
      ctx.fill();
      soft(ctx, Math.max(1, w * 0.003), () => {
        ctx.fillStyle = warm ? 'rgba(255,238,204,0.24)' : 'rgba(226,240,252,0.2)';
        ctx.fillRect(ix, iy + ih * 0.42, iw, ih * 0.1);
      });
      ctx.fillStyle = 'rgba(255,244,220,0.16)';
      ctx.fillRect(ax, ay, aw, Math.max(1, ah * 0.006));
    }
  }

  // chair silhouette
  if (r() > 0.42) {
    const cw2 = w * rand(r, 0.12, 0.17);
    const chx = w * rand(r, 0.1, 0.3) + cw2 / 2;
    const cbase = floorY + h * rand(r, 0.14, 0.2);
    const seatY = cbase - h * rand(r, 0.14, 0.17);
    const backY = seatY - h * rand(r, 0.15, 0.19);
    const tilt = cw2 * 0.1;
    soft(ctx, Math.max(6, w * 0.02), () => {
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.beginPath();
      ctx.ellipse(chx + cw2 * 0.06, cbase + h * 0.004, cw2 * 0.62, h * 0.022, 0, 0, 7);
      ctx.fill();
    });
    ctx.fillStyle = ink;
    // legs (slightly splayed, back pair shorter for perspective)
    ctx.beginPath();
    ctx.moveTo(chx - cw2 * 0.46, seatY);
    ctx.lineTo(chx - cw2 * 0.40, seatY);
    ctx.lineTo(chx - cw2 * 0.50, cbase);
    ctx.lineTo(chx - cw2 * 0.57, cbase);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(chx + cw2 * 0.40, seatY - tilt);
    ctx.lineTo(chx + cw2 * 0.46, seatY - tilt);
    ctx.lineTo(chx + cw2 * 0.54, cbase - h * 0.02);
    ctx.lineTo(chx + cw2 * 0.47, cbase - h * 0.02);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(chx - cw2 * 0.06, seatY - tilt * 0.5);
    ctx.lineTo(chx - cw2 * 0.01, seatY - tilt * 0.5);
    ctx.lineTo(chx - cw2 * 0.08, cbase - h * 0.03);
    ctx.lineTo(chx - cw2 * 0.13, cbase - h * 0.03);
    ctx.closePath(); ctx.fill();
    // back posts
    ctx.beginPath();
    ctx.moveTo(chx - cw2 * 0.46, seatY);
    ctx.lineTo(chx - cw2 * 0.40, seatY);
    ctx.lineTo(chx - cw2 * 0.36, backY);
    ctx.lineTo(chx - cw2 * 0.44, backY);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(chx + cw2 * 0.40, seatY - tilt);
    ctx.lineTo(chx + cw2 * 0.46, seatY - tilt);
    ctx.lineTo(chx + cw2 * 0.44, backY - tilt);
    ctx.lineTo(chx + cw2 * 0.37, backY - tilt);
    ctx.closePath(); ctx.fill();
    // back slats, following the same perspective tilt as the posts
    for (let i = 0; i < 2; i++) {
      const ry = backY + i * h * 0.048;
      const rh = i === 0 ? h * 0.016 : h * 0.014;
      ctx.beginPath();
      ctx.moveTo(chx - cw2 * 0.44, ry);
      ctx.lineTo(chx + cw2 * 0.44, ry - tilt);
      ctx.lineTo(chx + cw2 * 0.44, ry - tilt + rh);
      ctx.lineTo(chx - cw2 * 0.44, ry + rh);
      ctx.closePath();
      ctx.fill();
    }
    // seat slab
    ctx.beginPath();
    ctx.moveTo(chx - cw2 * 0.48, seatY);
    ctx.lineTo(chx + cw2 * 0.48, seatY - tilt);
    ctx.lineTo(chx + cw2 * 0.44, seatY - tilt + h * 0.018);
    ctx.lineTo(chx - cw2 * 0.52, seatY + h * 0.018);
    ctx.closePath(); ctx.fill();
    // rim light from the window
    ctx.strokeStyle = rim;
    ctx.lineWidth = Math.max(1, w * 0.0016);
    ctx.beginPath();
    ctx.moveTo(chx - cw2 * 0.44, backY);
    ctx.lineTo(chx + cw2 * 0.44, backY - tilt);
    ctx.moveTo(chx + cw2 * 0.44, backY - tilt);
    ctx.lineTo(chx + cw2 * 0.44, seatY - tilt);
    ctx.stroke();
  }

  // pendant lamp
  if (r() > 0.66) {
    const lx = r() > 0.5 ? w * rand(r, 0.08, Math.max(0.12, winX - w * 0.08)) : w * rand(r, Math.min(0.9, winX + winW + w * 0.08), 0.94);
    const ly = h * rand(r, 0.16, 0.24);
    ctx.strokeStyle = 'rgba(18,15,12,0.55)';
    ctx.lineWidth = Math.max(1, w * 0.0018);
    ctx.beginPath(); ctx.moveTo(lx, 0); ctx.lineTo(lx, ly - h * 0.03); ctx.stroke();
    soft(ctx, Math.max(4, w * 0.014), () => {
      glow(ctx, lx, ly + h * 0.03, w * 0.1, 'rgba(255,214,158,ALPHA)', 0.22);
    });
    ctx.fillStyle = 'rgba(26,20,15,0.9)';
    ctx.beginPath();
    ctx.moveTo(lx - w * 0.036, ly);
    ctx.lineTo(lx + w * 0.036, ly);
    ctx.lineTo(lx + w * 0.014, ly - h * 0.035);
    ctx.lineTo(lx - w * 0.014, ly - h * 0.035);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,224,176,0.34)';
    ctx.fillRect(lx - w * 0.034, ly, w * 0.068, Math.max(1, h * 0.004));
  }

  // potted plant
  if (r() > 0.36) {
    const px = r() > 0.5 ? w * rand(r, 0.74, 0.92) : w * rand(r, 0.05, 0.2);
    const pbase = floorY + h * rand(r, 0.13, 0.19);
    const potR = w * rand(r, 0.032, 0.046);
    const potH = h * rand(r, 0.06, 0.085);
    soft(ctx, Math.max(6, w * 0.02), () => {
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath();
      ctx.ellipse(px + potR * 0.3, pbase, potR * 1.5, h * 0.016, 0, 0, 7);
      ctx.fill();
    });
    const pot = ctx.createLinearGradient(px - potR, 0, px + potR, 0);
    pot.addColorStop(0, 'rgba(10,9,8,0.92)');
    pot.addColorStop(0.7, 'rgba(26,22,18,0.92)');
    pot.addColorStop(1, 'rgba(48,40,32,0.9)');
    ctx.fillStyle = pot;
    ctx.beginPath();
    ctx.moveTo(px - potR, pbase - potH);
    ctx.lineTo(px + potR, pbase - potH);
    ctx.lineTo(px + potR * 0.74, pbase);
    ctx.lineTo(px - potR * 0.74, pbase);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath();
    ctx.ellipse(px, pbase - potH, potR, potH * 0.22, 0, 0, 7);
    ctx.fill();

    const stemY = pbase - potH * 1.02;
    const leaves = 8 + Math.floor(r() * 5);
    for (let i = 0; i < leaves; i++) {
      const a = -Math.PI / 2 + rand(r, -1.15, 1.15);
      const len = Math.min(w, h) * rand(r, 0.11, 0.30);
      const tipX = px + Math.cos(a) * len;
      const tipY = stemY + Math.sin(a) * len;
      const midX = px + Math.cos(a) * len * 0.5 + Math.cos(a + 1.57) * len * rand(r, -0.1, 0.1);
      const midY = stemY + Math.sin(a) * len * 0.5;
      const wdt = len * rand(r, 0.10, 0.19);
      const nx = Math.cos(a + Math.PI / 2);
      const ny = Math.sin(a + Math.PI / 2);
      const lg = ctx.createLinearGradient(px, stemY, tipX, tipY);
      lg.addColorStop(0, 'rgba(9,13,9,0.94)');
      lg.addColorStop(1, `rgba(34,48,28,${rand(r, 0.7, 0.9)})`);
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.moveTo(px + nx * wdt * 0.12, stemY + ny * wdt * 0.12);
      ctx.quadraticCurveTo(midX + nx * wdt * 0.5, midY + ny * wdt * 0.5, tipX, tipY);
      ctx.quadraticCurveTo(midX - nx * wdt * 0.5, midY - ny * wdt * 0.5, px - nx * wdt * 0.12, stemY - ny * wdt * 0.12);
      ctx.closePath();
      ctx.fill();
      if (r() > 0.55) {
        ctx.strokeStyle = rim;
        ctx.lineWidth = Math.max(0.8, w * 0.0012);
        ctx.beginPath();
        ctx.moveTo(px + nx * wdt * 0.12, stemY);
        ctx.quadraticCurveTo(midX + nx * wdt * 0.5, midY + ny * wdt * 0.5, tipX, tipY);
        ctx.stroke();
      }
    }
  }

  /* ---- dust motes, only where the light actually falls ---- */
  for (let i = 0; i < 42; i++) {
    const t = r();
    const dx = winX - winW * 0.06 + rand(r, 0, winW * 1.18);
    const dy = winY + winH * 0.1 + t * (floorY - winY - winH * 0.1);
    ctx.fillStyle = `rgba(255,246,226,${rand(r, 0.08, 0.4) * (1 - t * 0.5)})`;
    ctx.beginPath(); ctx.arc(dx, dy, rand(r, 0.4, 1.7), 0, 7); ctx.fill();
  }

  // soft flare from the window
  soft(ctx, Math.max(16, w * 0.06), () => {
    glow(ctx, cx, cy, Math.max(w, h) * 0.55, 'rgba(255,244,224,ALPHA)', 0.12);
  });

  vignette(ctx, w, h, 0.44);
}

const PAINTERS = {
  moment: paintMoment, forest: paintForest, city: paintCity, beach: paintBeach,
  desert: paintDesert, field: paintField, portrait: paintPortrait, macro: paintMacro,
  aurora: paintAurora, arch: paintArch,
};

/**
 * Paint one asset into a fresh canvas.
 * @param {object} photo asset record (uses .scene, .seed, .ar)
 * @param {number} width target width in px
 */
export function paintPhoto(photo, width) {
  const h = Math.round(width / photo.ar);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const r = prng(photo.seed);
  const painter = PAINTERS[photo.scene] || paintMoment;
  painter(ctx, width, h, r);
  grain(ctx, width, h, photo.grain ?? 0.05, r);
  return canvas;
}

export function paintFace(person, size = 160) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const r = prng(person.seed * 13 + 7);
  const palettes = [
    { bg: ['#2a4a48', '#78a89a'], skin: '#e8bd9b', hair: '#241a17', cloth: '#2f4348' },
    { bg: ['#3b2a34', '#a9777c'], skin: '#d6a17f', hair: '#3a2418', cloth: '#4a3a46' },
    { bg: ['#28374f', '#6f8bb0'], skin: '#f0cbaa', hair: '#1a1a22', cloth: '#33465e' },
    { bg: ['#4a4034', '#bda07a'], skin: '#b98263', hair: '#4a3020', cloth: '#5a4a3a' },
    { bg: ['#243a34', '#6c9a86'], skin: '#c98f6f', hair: '#1b1b26', cloth: '#3a4a42' },
  ];
  const p = palettes[person.seed % palettes.length];
  const bg = ctx.createLinearGradient(0, 0, size, size);
  bg.addColorStop(0, p.bg[0]);
  bg.addColorStop(1, p.bg[1]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);
  bokeh(ctx, size, size, 14, r, [30, 45, 12, 200], 0.42);

  const cx = size * (0.47 + (person.seed % 4) * 0.02);
  const headR = size * (0.3 + (person.seed % 3) * 0.018);
  const headY = size * 0.47;

  const cloth = ctx.createLinearGradient(0, headY + headR, 0, size);
  cloth.addColorStop(0, shade(p.cloth, 0.12));
  cloth.addColorStop(1, shade(p.cloth, -0.45));
  ctx.fillStyle = cloth;
  ctx.beginPath();
  ctx.moveTo(cx - headR * 3, size);
  ctx.bezierCurveTo(cx - headR * 1.9, size - headR * 2.1, cx - headR, headY + headR * 1.5, cx, headY + headR * 1.45);
  ctx.bezierCurveTo(cx + headR, headY + headR * 1.5, cx + headR * 1.9, size - headR * 2.1, cx + headR * 3, size);
  ctx.closePath(); ctx.fill();

  ctx.fillStyle = shade(p.skin, -0.3);
  ctx.fillRect(cx - headR * 0.4, headY + headR * 0.55, headR * 0.8, headR * 1.15);

  const face = ctx.createRadialGradient(cx - headR * 0.4, headY - headR * 0.45, headR * 0.1, cx, headY, headR * 1.3);
  face.addColorStop(0, shade(p.skin, 0.2));
  face.addColorStop(0.58, p.skin);
  face.addColorStop(1, shade(p.skin, -0.38));
  ctx.fillStyle = face;
  ctx.beginPath();
  ctx.ellipse(cx, headY, headR * 0.85, headR * 1.05, 0, 0, 7);
  ctx.fill();

  const style = person.seed % 4;
  ctx.fillStyle = p.hair;
  if (style === 0) {
    ctx.beginPath();
    ctx.ellipse(cx, headY - headR * 0.46, headR * 0.94, headR * 0.8, 0, Math.PI * 1.02, Math.PI * 1.98);
    ctx.fill();
  } else if (style === 1) {
    ctx.beginPath();
    ctx.ellipse(cx, headY - headR * 0.32, headR * 0.96, headR * 0.72, 0, Math.PI * 0.98, Math.PI * 2.02);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx, headY - headR * 1.0, headR * 0.4, headR * 0.33, 0, 0, 7);
    ctx.fill();
  } else if (style === 2) {
    ctx.beginPath();
    ctx.ellipse(cx - headR * 0.88, headY + headR * 0.28, headR * 0.28, headR * 1.0, 0.06, 0, 7);
    ctx.ellipse(cx + headR * 0.88, headY + headR * 0.28, headR * 0.28, headR * 1.0, -0.06, 0, 7);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx, headY - headR * 0.5, headR * 0.96, headR * 0.78, 0, Math.PI * 1.0, Math.PI * 2);
    ctx.fill();
  } else {
    for (let i = 0; i < 8; i++) {
      ctx.beginPath();
      ctx.ellipse(cx + rand(r, -headR * 0.85, headR * 0.85), headY - headR * rand(r, 0.45, 1.0), headR * rand(r, 0.2, 0.32), headR * rand(r, 0.2, 0.3), rand(r, 0, 3), 0, 7);
      ctx.fill();
    }
  }

  const eyeY = headY;
  ctx.fillStyle = 'rgba(30,20,22,0.62)';
  ctx.beginPath(); ctx.ellipse(cx - headR * 0.33, eyeY, headR * 0.105, headR * 0.055, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(cx + headR * 0.33, eyeY, headR * 0.105, headR * 0.055, 0, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.beginPath(); ctx.arc(cx - headR * 0.31, eyeY - headR * 0.02, headR * 0.022, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(cx + headR * 0.35, eyeY - headR * 0.02, headR * 0.022, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(120,60,55,0.55)';
  ctx.lineWidth = size * 0.012;
  ctx.beginPath(); ctx.arc(cx, headY + headR * 0.16, headR * 0.2, 0.35, Math.PI - 0.35); ctx.stroke();

  // brows + soft shading
  ctx.fillStyle = 'rgba(40,28,24,0.35)';
  ctx.beginPath(); ctx.ellipse(cx - headR * 0.34, eyeY - headR * 0.17, headR * 0.15, headR * 0.035, -0.12, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(cx + headR * 0.34, eyeY - headR * 0.17, headR * 0.15, headR * 0.035, 0.12, 0, 7); ctx.fill();
  soft(ctx, size * 0.012, () => {
    ctx.fillStyle = 'rgba(255,235,215,0.18)';
    ctx.beginPath(); ctx.ellipse(cx - headR * 0.28, headY + headR * 0.3, headR * 0.3, headR * 0.2, 0, 0, 7); ctx.fill();
  });

  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  glow(ctx, cx + headR * 0.75, headY - headR * 0.35, headR * 1.4, 'rgba(255,230,190,ALPHA)', 0.3);
  ctx.restore();
  grain(ctx, size, size, 0.045, r);
  vignette(ctx, size, size, 0.3);
  return canvas;
}

/* abstract "map" thumbnail: stylised coastline blobs, no political boundaries */
export function paintMap(canvas, lat, lng) {
  const w = canvas.width = Math.round((canvas.clientWidth || 350) * 2);
  const h = canvas.height = Math.round((canvas.clientHeight || 132) * 2);
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#0d1421');
  g.addColorStop(1, '#18202f');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(120,150,200,0.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += w / 16) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  for (let y = 0; y < h; y += h / 8) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  const r = prng(Math.round(Math.abs(lat * 97 + lng * 13)) + 7);
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = `rgba(78,104,132,${0.28 + r() * 0.22})`;
    ctx.beginPath();
    const cx = r() * w, cy = r() * h;
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const rr = (0.04 + r() * 0.1) * Math.min(w, h);
      ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.65);
    }
    ctx.closePath(); ctx.fill();
  }
  const px = ((lng + 180) / 360) * w;
  const py = ((90 - lat) / 180) * h;
  const pulse = ctx.createRadialGradient(px, py, 0, px, py, Math.min(w, h) * 0.5);
  pulse.addColorStop(0, 'rgba(91,110,245,0.3)');
  pulse.addColorStop(1, 'rgba(91,110,245,0)');
  ctx.fillStyle = pulse; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#5b6ef5';
  ctx.beginPath(); ctx.arc(px, py, 5, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.92)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(px, py, 5, 0, 7); ctx.stroke();
}
