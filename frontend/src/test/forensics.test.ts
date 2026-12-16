import { webcrypto } from "node:crypto";
import { File as NodeFile } from "node:buffer";
import { vi, afterAll } from "vitest";
vi.stubGlobal("crypto", webcrypto);
vi.stubGlobal("File", NodeFile);
afterAll(() => vi.unstubAllGlobals());
import { it, expect } from "vitest";
import { measure, perceptual, distance, rank, regions } from "../forensics/pixels";
import {
  certify,
  fileHash,
  newIdentity,
  readEvidence,
  validateRecord,
  sign,
  check,
  type Snapshot,
} from "../forensics/proof";
const sample: Snapshot = {
  name: "demo.png",
  sha256: "a".repeat(64),
  root: "0".repeat(64),
  bytes: 234,
  width: 13,
  height: 24,
  tiles: 1,
  pHash: "f".repeat(16),
};
it("recognises identical file bytes under a different name", async () => {
  const f = new File(["abc"], "1.png");
  expect(await fileHash(f)).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  expect(await fileHash(f)).toBe(await fileHash(new File(["abc"], "2.png")));
  expect(await fileHash(f)).not.toBe(await fileHash(new File(["abd"], "1.png")));
});
it("signs with a non-exportable private key and rejects altered references", async () => {
  const key = await newIdentity();
  const { seal, registration } = await certify(sample, "vault", key);
  expect(key.pair.privateKey.extractable).toBe(false);
  expect((await readEvidence(seal)).record).toEqual(registration);
  await expect(validateRecord({ ...seal, message: seal.message.replace("demo", "other") })).rejects.toThrow();
  await expect(validateRecord(seal, (await newIdentity()).publicKey)).rejects.toThrow();
  await expect(check({ ...seal, signature: "ff" })).rejects.toThrow();
});
it("checks the reference signature nested inside a signed comparison", async () => {
  const key = await newIdentity(),
    foreign = await newIdentity();
  const { seal } = await certify(sample, "session", key);
  const body = {
    schema: "cyberrecon.comparison.v1",
    reference: seal,
    examined: sample,
    checkedAt: new Date().toISOString(),
    comparison: { distance: 0, exact: true, conclusion: "Exact file match" },
  };
  const signed = await sign(body, key);
  expect((await readEvidence(signed)).agreement).toEqual(100);
  await expect(readEvidence(await sign(body, foreign))).rejects.toThrow();
  await expect(readEvidence({ ...signed, message: signed.message + " " })).rejects.toThrow();
});
it("orders exact matches ahead of visually identical files", () => {
  const items = [
    { id: "other", file: { ...sample, sha256: "b".repeat(64), pHash: "0".repeat(16) } },
    { id: "copy", file: { ...sample, sha256: "b".repeat(64) } },
    { id: "exact", file: sample },
  ];
  expect(rank(sample, items).map((x) => x.id)).toEqual(["exact", "copy", "other"]);
  expect(distance(items[0].file.pHash, sample.pHash)).toBe(64);
});
it("computes a stable DCT hash and detects a different pattern", () => {
  const a = new Uint8ClampedArray(4096);
  const b = a.slice();
  b.fill(255, 0, 1024);
  expect(perceptual(a)).toHaveLength(16);
  expect(perceptual(a.slice())).toBe(perceptual(a));
  expect(perceptual(a)).not.toBe(perceptual(b));
});
it("binds the last partial tile in an odd-sized Merkle tree", async () => {
  const img = new Uint8ClampedArray(257 * 4);
  const a = await regions(257, 1, () => img);
  img[1024] = 1;
  const b = await regions(257, 1, () => img);
  expect(a.leaves).toHaveLength(3);
  expect(b.leaves.slice(0, 2)).toEqual(a.leaves.slice(0, 2));
  expect(b.leaves[2]).not.toBe(a.leaves[2]);
  expect(b.root).not.toBe(a.root);
  expect((await regions(257, 1, () => img)).root).toBe(b.root);
});
it("binds the grid dimensions and tile coordinates", async () => {
  const a = await regions(256, 1, () => new Uint8ClampedArray(1024));
  expect(a.leaves[0]).not.toEqual(a.leaves[1]);
  const b = await regions(128, 2, () => new Uint8ClampedArray(1024));
  expect(b.root).not.toBe(a.root);
});
it("finds one pixel across the stripe boundary even below the display threshold", () => {
  const a = new Uint8ClampedArray(129 * 4),
    b = a.slice();
  b[512] = 1;
  const read = (x: Uint8ClampedArray) => (y: number, h: number) => x.slice(y * 4, (y + h) * 4);
  const filtered = measure(1, 129, read(a), read(b), 24, () => {});
  expect(filtered.altered).toEqual(1);
  expect(filtered.marked).toEqual(0);
  const all = measure(1, 129, read(a), read(b), 0, () => {});
  expect(all.areas[0]).toEqual({ x: 0, y: 128, w: 1, h: 1, count: 1 });
  expect(all.ssim).toBeLessThan(1);
});
it("reports identical SSIM and no false groups for an unchanged picture", () => {
  const a = new Uint8ClampedArray(9 * 11 * 4).fill(126);
  const score = measure(
    9,
    11,
    () => a,
    () => a,
    0,
    () => {},
  );
  expect(score.ssim).toBeCloseTo(1);
  expect(score.groupCount).toBe(0);
});
