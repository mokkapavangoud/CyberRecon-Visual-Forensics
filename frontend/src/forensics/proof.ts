// A signed message is an exact UTF-8 string. Its order and whitespace are significant.
export type Identity = { pair: CryptoKeyPair; publicKey: string; fingerprint: string };
export type Seal = { message: string; publicKey: string; signature: string };
export type Snapshot = {
  name: string;
  bytes: number;
  width: number;
  height: number;
  sha256: string;
  pHash: string;
  root: string;
  tiles: number;
};
export type Registration = {
  schema: "cyberrecon.reference.v1";
  id: string;
  registeredAt: string;
  storage: "vault" | "session" | "demo";
  file: Snapshot;
};
export type Certificate = { seal: Seal; registration: Registration };
const utf8 = new TextEncoder();
const domain = "CYBERRECON-SIGNED-V1\n";
export const hex = (bytes: Uint8Array) => Array.from(bytes, (x) => x.toString(16).padStart(2, "0")).join("");
function bytes(s: string, length: number) {
  if (typeof s !== "string" || s.length !== length * 2 || /[^0-9a-f]/.test(s))
    throw Error("Invalid key or signature.");
  return Uint8Array.from(s.match(/../g)!, (v) => parseInt(v, 16));
}
export async function hash(b: BufferSource) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", b));
}
export const fileHash = async (f: Blob) => hex(await hash(await f.arrayBuffer()));
export async function identity(pair: CryptoKeyPair): Promise<Identity> {
  const raw = await crypto.subtle.exportKey("raw", pair.publicKey);
  return { pair, publicKey: hex(new Uint8Array(raw)), fingerprint: hex(await hash(raw)) };
}
export async function newIdentity() {
  try {
    return await identity(
      (await crypto.subtle.generateKey("Ed25519", false, ["sign", "verify"])) as CryptoKeyPair,
    );
  } catch {
    throw Error("Open CyberRecon on localhost in an up-to-date Edge or Chrome with Ed25519 support.");
  }
}
export async function sign(payload: object, key: Identity): Promise<Seal> {
  const message = JSON.stringify(payload);
  const sig = await crypto.subtle.sign("Ed25519", key.pair.privateKey, utf8.encode(domain + message));
  const seal = { message, signature: hex(new Uint8Array(sig)), publicKey: key.publicKey };
  await check(seal, key.publicKey);
  return seal;
}
export async function check(seal: Seal, pinned?: string) {
  if (
    !seal ||
    typeof seal.message !== "string" ||
    seal.message.length > 1000000 ||
    (pinned !== undefined && pinned !== seal.publicKey)
  )
    throw Error("Unrecognised signing key or invalid record.");
  const raw = bytes(seal.publicKey, 32);
  const key = await crypto.subtle.importKey("raw", raw, "Ed25519", false, ["verify"]);
  if (
    !(await crypto.subtle.verify(
      "Ed25519",
      key,
      bytes(seal.signature, 64),
      utf8.encode(domain + seal.message),
    ))
  )
    throw Error("Signature check failed. The record cannot be trusted.");
  return { payload: JSON.parse(seal.message), fingerprint: hex(await hash(raw)) };
}
export async function certify(
  file: Snapshot,
  storage: Registration["storage"],
  key: Identity,
): Promise<Certificate> {
  const registration: Registration = {
    schema: "cyberrecon.reference.v1",
    id: "CR-" + crypto.randomUUID().toUpperCase(),
    registeredAt: new Date().toISOString(),
    storage,
    file,
  };
  return { seal: await sign(registration, key), registration };
}
function isSnapshot(x: Snapshot) {
  return (
    x &&
    typeof x.name === "string" &&
    x.name.length < 2048 &&
    Number.isSafeInteger(x.bytes) &&
    x.bytes > 0 &&
    x.bytes <= 24 * 1024 * 1024 &&
    Number.isSafeInteger(x.width) &&
    x.width > 0 &&
    Number.isSafeInteger(x.height) &&
    x.height > 0 &&
    /^[a-f0-9]{64}$/.test(x.sha256) &&
    /^[a-f0-9]{64}$/.test(x.root) &&
    /^[a-f0-9]{16}$/.test(x.pHash) &&
    Number.isSafeInteger(x.tiles) &&
    x.tiles > 0
  );
}
export async function validateRecord(seal: Seal, key?: string): Promise<Certificate> {
  const { payload: r } = await check(seal, key);
  if (
    r?.schema !== "cyberrecon.reference.v1" ||
    typeof r.id !== "string" ||
    !/^CR-[0-9A-F-]{36}$/.test(r.id) ||
    !["vault", "session", "demo"].includes(r.storage) ||
    !Number.isFinite(Date.parse(r.registeredAt)) ||
    !isSnapshot(r.file)
  )
    throw Error("Invalid registration.");
  return { registration: r, seal };
}
export async function readEvidence(seal: Seal) {
  const { payload: p, fingerprint } = await check(seal);
  if (p?.schema === "cyberrecon.reference.v1") {
    return {
      fingerprint,
      record: (await validateRecord(seal)).registration,
      examined: null,
      checkedAt: null,
    };
  }
  if (
    p?.schema !== "cyberrecon.comparison.v1" ||
    !isSnapshot(p.examined) ||
    typeof p.checkedAt !== "string" ||
    !Number.isFinite(Date.parse(p.checkedAt))
  )
    throw Error("Unsupported evidence report.");
  const { registration: record } = await validateRecord(p.reference, seal.publicKey);
  const c = p.comparison;
  if (
    !c ||
    !Number.isInteger(c.distance) ||
    c.distance < 0 ||
    c.distance > 64 ||
    typeof c.conclusion !== "string" ||
    c.conclusion.length > 120 ||
    typeof c.exact !== "boolean" ||
    c.exact !== (record.file.sha256 === p.examined.sha256)
  )
    throw Error("Invalid comparison data.");
  return {
    fingerprint,
    record,
    examined: p.examined as Snapshot,
    checkedAt: p.checkedAt as string,
    summary: c.conclusion as string,
    agreement: ((64 - c.distance) * 100) / 64,
  };
}
