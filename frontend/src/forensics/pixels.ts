import { hash, hex } from "./proof";

export const TILE = 128;
// pHash variant: median threshold of 64 low-frequency DCT coefficients.
const cos = Array.from({ length: 9 }, (_, u) =>
  Float64Array.from(
    { length: 32 },
    (_, x) => Math.cos(((2 * x + 1) * u * Math.PI) / 64) * (u ? 1 : Math.SQRT1_2),
  ),
);
export function perceptual(rgba: Uint8ClampedArray) {
  if (rgba.length !== 4096) throw Error("Expected a 32 × 32 image.");
  const values: number[] = [];
  for (let v = 0; v < 9 && values.length < 64; v++) {
    for (let u = 0; u < 8 && values.length < 64; u++) {
      if (!u && !v) continue;
      let sum = 0;
      for (let y = 0, i = 0; y < 32; y++)
        for (let x = 0; x < 32; x++, i += 4)
          sum += (rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114) * cos[u][x] * cos[v][y];
      values.push(Math.round(sum * 1000) / 1000);
    }
  }
  const sorted = [...values].sort((a, b) => a - b),
    mid = (sorted[31] + sorted[32]) / 2;
  return Array.from({ length: 16 }, (_, i) =>
    values
      .slice(i * 4, i * 4 + 4)
      .reduce((n, v) => n * 2 + Number(v > mid), 0)
      .toString(16),
  ).join("");
}
export function distance(a: string, b: string) {
  if (!/^[0-9a-f]{16}$/.test(a) || !/^[0-9a-f]{16}$/.test(b)) throw Error("Invalid visual hash.");
  let n = 0;
  for (let i = 0; i < 16; i++) {
    let value = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (value) {
      n++;
      value &= value - 1;
    }
  }
  return n;
}
export const matchScore = (n: number) => (100 * (64 - n)) / 64;
export const pct = (n: number) =>
  n > 0 && n < 0.01 ? "<0.01%" : n < 100 && n > 99.99 ? ">99.99%" : Number(n.toFixed(2)) + "%";
export function rank<T extends { sha256: string; pHash: string }>(
  item: T,
  options: { id: string; file: T }[],
) {
  return options
    .map((o) => ({
      ...o,
      exact: o.file.sha256 === item.sha256,
      distance: distance(item.pHash, o.file.pHash),
    }))
    .sort((a, b) => Number(b.exact) - Number(a.exact) || a.distance - b.distance);
}

type ReadStripe = (y: number, h: number) => Uint8ClampedArray;
// Each leaf is SHA256(0x00 || six big-endian uint32 fields || row-major RGBA).
// Each parent is SHA256(0x01 || left || right). An odd last child is duplicated.
export async function regions(width: number, height: number, read: ReadStripe) {
  const leaves: Uint8Array<ArrayBuffer>[] = [];
  for (let y = 0; y < height; y += TILE) {
    const h = Math.min(TILE, height - y),
      stripe = read(y, h),
      tasks = [];
    for (let x = 0; x < width; x += TILE) {
      const w = Math.min(TILE, width - x);
      const buf = new Uint8Array(25 + w * h * 4),
        view = new DataView(buf.buffer);
      [width, height, x, y, w, h].forEach((v, i) => view.setUint32(1 + i * 4, v, false));
      for (let r = 0; r < h; r++) {
        const start = (r * width + x) * 4;
        buf.set(stripe.subarray(start, start + w * 4), 25 + r * w * 4);
      }
      tasks.push(hash(buf));
    }
    leaves.push(...(await Promise.all(tasks)));
  }
  let nodes = leaves;
  while (nodes.length > 1) {
    const pending = [];
    for (let i = 0; i < nodes.length; i += 2) {
      const pair = new Uint8Array(65);
      pair[0] = 1;
      pair.set(nodes[i], 1);
      pair.set(nodes[i + 1] ?? nodes[i], 33);
      pending.push(hash(pair));
    }
    nodes = await Promise.all(pending);
  }
  return { root: hex(nodes[0]), leaves: leaves.map(hex) };
}

export type Area = { x: number; y: number; w: number; h: number; count: number };
const CELL = 24;
function grouped(cells: Map<number, Area>, cols: number) {
  const found: Area[] = [];
  for (const [id] of cells) {
    const queue = [id];
    let x = Infinity,
      y = Infinity,
      right = 0,
      bottom = 0,
      count = 0;
    while (queue.length) {
      const n = queue.pop()!,
        a = cells.get(n);
      if (!a) continue;
      cells.delete(n);
      count += a.count;
      x = Math.min(x, a.x);
      y = Math.min(y, a.y);
      right = Math.max(right, a.x + a.w);
      bottom = Math.max(bottom, a.y + a.h);
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          if ((n % cols) + i < 0 || (n % cols) + i >= cols) continue;
          const k = n + j * cols + i;
          if (cells.has(k)) queue.push(k);
        }
    }
    found.push({ x, y, w: right - x, h: bottom - y, count });
  }
  return found.sort((a, b) => b.count - a.count);
}
// SSIM on non-overlapping 8 x 8 luminance windows, population moments, L=255.
export function measure(
  width: number,
  height: number,
  a: ReadStripe,
  b: ReadStripe,
  threshold: number,
  paint: (rgba: Uint8ClampedArray<ArrayBuffer>, y: number, h: number) => void,
) {
  const cells = new Map<number, Area>(),
    cols = Math.ceil(width / CELL);
  let altered = 0,
    marked = 0,
    ssim = 0,
    windows = 0;
  for (let top = 0; top < height; top += 128) {
    const h = Math.min(128, height - top);
    const p = a(top, h),
      q = b(top, h),
      target = new Uint8ClampedArray(p.length);
    for (let by = 0; by < h; by += 8)
      for (let bx = 0; bx < width; bx += 8) {
        let sx = 0,
          sy = 0,
          sxx = 0,
          syy = 0,
          sxy = 0,
          n = 0;
        for (let j = by; j < Math.min(by + 8, h); j++)
          for (let i = bx; i < Math.min(bx + 8, width); i++) {
            const k = (j * width + i) * 4;
            const x = 0.299 * p[k] + 0.587 * p[k + 1] + 0.114 * p[k + 2],
              y = 0.299 * q[k] + 0.587 * q[k + 1] + 0.114 * q[k + 2];
            sx += x;
            sy += y;
            sxx += x * x;
            syy += y * y;
            sxy += x * y;
            n++;
            const delta = Math.max(
              Math.abs(p[k] - q[k]),
              Math.abs(p[k + 1] - q[k + 1]),
              Math.abs(p[k + 2] - q[k + 2]),
            );
            if (delta) altered++;
            if (delta > threshold) {
              marked++;
              const row = j + top,
                key = Math.floor(row / CELL) * cols + Math.floor(i / CELL);
              const region = cells.get(key);
              if (!region) cells.set(key, { x: i, y: row, w: 1, h: 1, count: 1 });
              else {
                const right = Math.max(region.x + region.w, i + 1);
                region.x = Math.min(region.x, i);
                region.w = right - region.x;
                region.h = row + 1 - region.y;
                region.count++;
              }
              target[k] = 255;
              target[k + 1] = 48;
              target[k + 2] = 83;
            } else {
              target[k] = y * 0.37 + 10;
              target[k + 1] = y * 0.42 + 21;
              target[k + 2] = y * 0.41 + 22;
            }
            target[k + 3] = 255;
          }
        const u = sx / n,
          v = sy / n;
        ssim +=
          ((2 * u * v + 6.5025) * (2 * (sxy / n - u * v) + 58.5225)) /
          ((u * u + v * v + 6.5025) * (sxx / n - u * u + syy / n - v * v + 58.5225));
        windows++;
      }
    paint(target, top, h);
  }
  const groups = grouped(cells, cols);
  return {
    width,
    height,
    threshold,
    altered,
    marked,
    ssim: Math.max(-1, Math.min(1, ssim / windows)),
    groupCount: groups.length,
    areas: groups.slice(0, 12),
  };
}
