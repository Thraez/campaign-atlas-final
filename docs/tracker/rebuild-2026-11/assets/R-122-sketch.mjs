import { createRequire } from "node:module";
const sharp = createRequire("<repo>/package.json")("sharp");
const d = "<repo>/content/astrath-deeprealm/_atlas/images/chatgpt-image-may-4-2026-09_15_";
const K = 0.02,
  W = 4000,
  H = 3000;
const BASE = [17, 42, 56];
// left-out rectangles, as fractions: title, legend, compass
const T = [0.0, 0.0, 0.26, 0.205],
  L = [0.8, 0.0, 1, 0.225],
  C = [0.0, 0.79, 0.135, 1];
const P = [
  ["31-pm-4-", 100000, 0, 31250, 15625],
  ["32-pm-5-", 10000, 83000, 24700, 18544],
  ["32-pm-6-", 5000, 40000, 37116, 27842],
  ["30-pm-1-", 159276, 9457, 41756, 31322],
  ["30-pm-2-", 140000, 60000, 55050, 41294],
  ["31-pm-3-", 77981, 33482, 61930, 46458],
];
const box = (a, w, h, r) => {
  const o = new Float32Array(a.length),
    t = new Float32Array(a.length);
  r = Math.max(1, r | 0);
  const n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = -r; x <= r; x++) s += a[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      t[y * w + x] = s / n;
      s += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += t[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      o[y * w + x] = s / n;
      s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x];
    }
  }
  return o;
};
const blur = (a, w, h, s) => {
  const r = s * 0.98;
  return box(box(box(a, w, h, r), w, h, r), w, h, r);
};
const dist = (m, w, h) => {
  const D = new Float32Array(m.length);
  for (let i = 0; i < m.length; i++) D[i] = m[i] ? 0 : 1e9;
  const q = Math.SQRT2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let v = D[i];
      if (x) v = Math.min(v, D[i - 1] + 1);
      if (y) {
        v = Math.min(v, D[i - w] + 1);
        if (x) v = Math.min(v, D[i - w - 1] + q);
        if (x < w - 1) v = Math.min(v, D[i - w + 1] + q);
      }
      D[i] = v;
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let v = D[i];
      if (x < w - 1) v = Math.min(v, D[i + 1] + 1);
      if (y < h - 1) {
        v = Math.min(v, D[i + w] + 1);
        if (x) v = Math.min(v, D[i + w - 1] + q);
        if (x < w - 1) v = Math.min(v, D[i + w + 1] + q);
      }
      D[i] = v;
    }
  return D;
};
const sm = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
let sd = 99;
const rn = () => (sd = (sd * 16807) % 2147483647) / 2147483647 - 0.5;
const noise = (w, h, k) => {
  const a = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = rn();
  const b = blur(a, w, h, k);
  let m = 0;
  for (const v of b) m += v * v;
  m = Math.sqrt(m / b.length);
  for (let i = 0; i < b.length; i++) b[i] /= m;
  return b;
};
const maps = [];
const G = 10,
  gw = W / G,
  gh = H / G;
const fr = [0, 1, 2, 3].map(() => new Float32Array(gw * gh));
for (const [f, ux, uy, uw, uh] of P) {
  const w = Math.round(uw * K),
    h = Math.round(uh * K),
    X = Math.round(ux * K),
    Y = Math.round(uy * K);
  const px = await sharp(d + f + ".webp")
    .resize(w, h, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer();
  const n = w * h;
  const ch = [0, 1, 2].map((c) => {
    const a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = px[i * 3 + c];
    return a;
  });
  const s = w / 1000;
  const bl = ch.map((a) => blur(a, w, h, Math.max(1, 2.2 * s)));
  // out: the frame and the left-out plates. e: how far inside what stays.
  const out = new Uint8Array(n);
  const tr = 0.047;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = x / w,
        v = y / h;
      const hit =
        u < tr ||
        u > 1 - tr ||
        v < tr * 1.25 ||
        v > 1 - tr * 1.25 ||
        [T, L, C].some((r) => u >= r[0] && u <= r[2] && v >= r[1] && v <= r[3]);
      out[y * w + x] = hit ? 1 : 0;
    }
  const e = dist(out, w, h);
  const n1 = noise(w, h, 9 * s),
    n2 = noise(w, h, 2.5 * s);
  const cut = new Float32Array(n);
  for (let i = 0; i < n; i++) cut[i] = e[i] - 13 * s - n1[i] * 8 * s - n2[i] * 3 * s;
  // land: not blue enough, in pieces that are large enough
  const raw = new Uint8Array(n);
  for (let i = 0; i < n; i++) raw[i] = !out[i] && bl[2][i] - bl[0][i] < 9 ? 1 : 0;
  const lab = new Int32Array(n),
    land = new Uint8Array(n);
  let id = 0;
  for (let i = 0; i < n; i++)
    if (raw[i] && !lab[i]) {
      id++;
      const st = [i],
        all = [];
      lab[i] = id;
      while (st.length) {
        const j = st.pop();
        all.push(j);
        const x = j % w;
        for (const k of [x ? j - 1 : -1, x < w - 1 ? j + 1 : -1, j - w, j + w])
          if (k >= 0 && k < n && raw[k] && !lab[k]) {
            lab[k] = id;
            st.push(k);
          }
      }
      if (all.length > 160 * s * s && !(all.length < 500 * s * s && all.some((j) => e[j] < 2)))
        for (const j of all) land[j] = 1;
    }
  const D = dist(land, w, h);
  const Dr = dist(raw, w, h);
  const al = new Float32Array(n);
  const near = 10 * s,
    far = 52 * s;
  for (let i = 0; i < n; i++) {
    const seaA = sm(3 * s, 75 * s, e[i] + n1[i] * 6 * s);
    const landA = sm(-1.5 * s, 1.5 * s, cut[i]);
    const nl = 1 - sm(2 * s, 16 * s, D[i]);
    al[i] = seaA * (1 - nl) + Math.min(landA, 1) * nl;
  }
  const coast = new Uint8Array(n);
  for (let i = 0; i < n; i++) coast[i] = land[i] && cut[i] > 0 ? 1 : 0;
  const Dc = dist(coast, w, h);
  const glow = new Float32Array(n);
  for (let i = 0; i < n; i++)
    glow[i] =
      Math.exp(-Dc[i] / (11 * s)) *
      0.62 *
      sm(0, 10 * s, Math.min(i % w, w - 1 - (i % w), (i / w) | 0, h - 1 - ((i / w) | 0)));
  for (let i = 0; i < n; i++) {
    const sea = !land[i] && !out[i] && D[i] > 22 * s && Dr[i] > 7 * s && e[i] > 9 * s;
    if (!sea) continue;
    const gx = ((X + (i % w)) / G) | 0,
      gy = ((Y + ((i / w) | 0)) / G) | 0;
    if (gx >= gw || gy >= gh) continue;
    const g = gy * gw + gx;
    for (let c = 0; c < 3; c++) fr[c][g] += ch[c][i];
    fr[3][g]++;
  }
  maps.push({ glow, px, al, w, h, X, Y });
  console.log(f, w, h, "land", (land.reduce((a, b) => a + b) / n).toFixed(2));
}
// sea colour flows out of the maps: wide and narrow blurs together, and the base far away
for (let g = 0; g < gw * gh; g++) for (let c = 0; c < 4; c++) fr[c][g] /= G * G;
{
  let q = 0;
  const m = [0, 0, 0];
  for (let g = 0; g < gw * gh; g++) {
    q += fr[3][g];
    for (let c = 0; c < 3; c++) m[c] += fr[c][g];
  }
  for (let c = 0; c < 3; c++) BASE[c] = m[c] / q;
  console.log("base", BASE.map(Math.round));
}
const num = [0, 1, 2].map((c) => new Float32Array(gw * gh).fill(BASE[c] * 0.004)),
  den = new Float32Array(gw * gh).fill(0.004);
for (const [sg, a] of [
  [2, 1],
  [7, 0.3],
  [18, 0.12],
  [40, 0.05],
]) {
  const b = fr.map((x) => blur(x, gw, gh, sg));
  for (let g = 0; g < den.length; g++) {
    den[g] += b[3][g] * a;
    for (let c = 0; c < 3; c++) num[c][g] += b[c][g] * a;
  }
}
const tint = Buffer.alloc(gw * gh * 3);
for (let g = 0; g < den.length; g++)
  for (let c = 0; c < 3; c++) tint[g * 3 + c] = Math.round(num[c][g] / den[g]);
const sea = await sharp(tint, { raw: { width: gw, height: gh, channels: 3 } })
  .blur(1.5)
  .resize(W, H, { kernel: "cubic" })
  .raw()
  .toBuffer();
// water texture: soft noise at three sizes, brighter or darker only
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
const wh = (k) => {
  const a = new Float32Array(W * H);
  for (let i = 0; i < a.length; i++) a[i] = rnd();
  return blur(a, W, H, k);
};
const tex = new Float32Array(W * H);
for (const [k, a] of [
  [1, 9],
  [4, 22],
  [60, 420],
]) {
  const b = wh(k);
  for (let i = 0; i < tex.length; i++) tex[i] += b[i] * a * 0.42;
}
const o = Buffer.alloc(W * H * 3);
for (let i = 0; i < W * H; i++)
  for (let c = 0; c < 3; c++)
    o[i * 3 + c] = Math.max(0, Math.min(255, sea[i * 3 + c] * (1 + tex[i] * 0.05) + tex[i] * 0.6));
for (const m of maps)
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++) {
      const gx = m.X + x,
        gy = m.Y + y;
      if (gx < 0 || gy < 0 || gx >= W || gy >= H) continue;
      const i = y * m.w + x,
        j = gy * W + gx,
        a = m.al[i],
        gl = m.glow[i];
      if (gl > 0.01 && a < 1) {
        const GC = [74, 122, 134];
        for (let c = 0; c < 3; c++) o[j * 3 + c] = o[j * 3 + c] * (1 - gl * 0.6) + GC[c] * gl * 0.6;
      }
      if (a > 0)
        for (let c = 0; c < 3; c++) o[j * 3 + c] = o[j * 3 + c] * (1 - a) + m.px[i * 3 + c] * a;
    }
await sharp(o, { raw: { width: W, height: H, channels: 3 } })
  .png()
  .toFile("after3.png");
for (const n of ["after3"])
  await sharp(n + ".png")
    .resize(1600)
    .png()
    .toFile(n + "-s.png");
