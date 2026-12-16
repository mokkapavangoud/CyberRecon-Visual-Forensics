import { readPicture, sheet, inspect } from "../visual/engine";
import { fileHash, type Snapshot, type Registration, certify, newIdentity } from "./proof";
import { distance, matchScore, measure, perceptual, regions } from "./pixels";
import type { Registered } from "./vault";

export type Picture = { file: File; canvas: HTMLCanvasElement; meta: Snapshot; leaves: string[] };
export type Reference = Picture & Registered;
const stripe = (canvas: HTMLCanvasElement) => {
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  return (y: number, h: number) => ctx.getImageData(0, y, canvas.width, h).data;
};
export function resize(canvas: HTMLCanvasElement, w: number, h: number) {
  const ctx = sheet(w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(canvas, 0, 0, w, h);
  return ctx.canvas;
}
export async function sample(name: "reference.png" | "changed.png" | "resized.jpg") {
  const res = await fetch("/forensics/" + name, { credentials: "omit" });
  if (!res.ok) throw Error("Could not load the receipt. Check the update files.");
  const blob = await res.blob();
  return new File([blob], name, { type: blob.type });
}
export async function read(file: File): Promise<Picture> {
  if (!crypto.subtle) throw Error("Open CyberRecon at localhost so your browser can use local cryptography.");
  const canvas = await readPicture(file);
  const { width, height } = canvas;
  if (width * height > 20000000) {
    canvas.width = 1;
    throw Error(
      "Forensic comparisons support images up to 20 megapixels. Keep your original safely and choose a smaller file.",
    );
  }
  const sha256 = await fileHash(file);
  const pHash = perceptual(stripe(resize(canvas, 32, 32))(0, 32));
  const { root, leaves } = await regions(width, height, stripe(canvas));
  return {
    file,
    canvas,
    leaves,
    meta: { name: file.name, bytes: file.size, width, height, sha256, root, pHash, tiles: leaves.length },
  };
}
export async function makeReference(pic: Picture, storage: Exclude<Registration["storage"], "vault">) {
  const key = await newIdentity();
  return { ...pic, key, cert: await certify(pic.meta, storage, key) };
}
export function compare(ref: Picture, test: Picture, threshold = 24) {
  const { width: w, height: h } = ref.meta;
  const a = ref.canvas;
  const sameSize = w === test.meta.width && h === test.meta.height;
  const aspectGap = Math.abs((w * test.meta.height) / (h * test.meta.width) - 1);
  const d = distance(ref.meta.pHash, test.meta.pHash);
  const changedTiles = sameSize
    ? ref.leaves.reduce((n, v, i) => n + (v !== test.leaves[i] ? 1 : 0), 0)
    : null;
  const base = {
    exact: ref.meta.sha256 === test.meta.sha256,
    sameSize,
    changedTiles,
    distance: d,
    score: matchScore(d),
  };
  if (!sameSize && aspectGap > 0.01) return { ...base, metrics: null, heat: null, aligned: null };
  // Scaling matches the two extents. Do not infer alignment across a crop or rotation.
  const aligned = sameSize ? test.canvas : resize(test.canvas, w, h);
  const ctx = sheet(w, h);
  const metrics = measure(w, h, stripe(a), stripe(aligned), threshold, (buf, y, rows) =>
    ctx.putImageData(new ImageData(buf, w, rows), 0, y),
  );
  return { ...base, metrics, heat: ctx.canvas, aligned };
}
export type Result = ReturnType<typeof compare>;
export function findings(c: Result) {
  if (c.exact)
    return {
      title: "Exact file match",
      note: "The SHA-256 values match. The file has the same bytes as the reference.",
      tone: "ok",
    };
  if (!c.metrics)
    return {
      title: "Different proportions",
      note: "The file hashes differ. Cropping, rotation or different layouts can prevent a reliable pixel comparison.",
      tone: "warn",
    };
  if (c.changedTiles === 0)
    return {
      title: "Same rendered pixels",
      note: "The file bytes differ. Metadata, encoding or additional frames could account for this.",
      tone: "info",
    };
  if (!c.sameSize)
    return {
      title: "Resized for comparison",
      note: "The dimensions and file hashes differ. Resampling or compression can change pixels throughout the image.",
      tone: "warn",
    };
  if (c.distance > 18)
    return {
      title: "Different visual fingerprints",
      note: "Confirm you chose the right reference. A different layout or source can produce many differences.",
      tone: "warn",
    };
  if (!c.metrics.marked)
    return {
      title: "Subtle pixel changes",
      note: "The file and some pixels differ. Use All differences to see the smallest changes.",
      tone: "info",
    };
  return {
    title: "Visible differences found",
    note: "Inspect the highlighted areas. Editing, rendering and compression can all change pixels.",
    tone: "warn",
  };
}
export type TextResult = { before: string; after: string; confidenceA: number; confidenceB: number };
export function changedText(a: string, b: string) {
  const x = a.trim().split(/\s+/),
    y = b.trim().split(/\s+/);
  let start = 0,
    end = 0;
  while (start < Math.min(x.length, y.length) && x[start] === y[start]) start++;
  while (end < Math.min(x.length, y.length) - start && x[x.length - 1 - end] === y[y.length - 1 - end]) end++;
  return {
    before: x
      .slice(start, x.length - end)
      .join(" ")
      .slice(0, 350),
    after: y
      .slice(start, y.length - end)
      .join(" ")
      .slice(0, 350),
  };
}
export async function compareText(a: Picture, b: Picture, signal: AbortSignal, label: (s: string) => void) {
  const first = await inspect(a.canvas, signal, (_, s) => label("Reference · " + s));
  signal.throwIfAborted();
  const last = await inspect(b.canvas, signal, (_, s) => label("Comparison · " + s));
  signal.throwIfAborted();
  if (!first.words || !last.words)
    throw Error("The English reader found too little text. Review the two pictures visually.");
  return {
    ...changedText(first.text, last.text),
    confidenceA: first.confidence,
    confidenceB: last.confidence,
  };
}
