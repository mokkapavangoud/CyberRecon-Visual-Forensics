import {
  certify,
  identity,
  newIdentity,
  validateRecord,
  fileHash,
  type Certificate,
  type Identity,
  type Snapshot,
  type Seal,
} from "./proof";

const STORE = "CyberRecon.VisualForensics.v1";
export type Row = { id: string; cert?: Certificate };
function connect(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(STORE, 1);
    req.onupgradeneeded = () => {
      for (const name of ["identity", "seals", "originals"]) req.result.createObjectStore(name);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(Error("Close other CyberRecon tabs and retry."));
  });
}
async function transaction<T>(
  stores: string[],
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction, set: (v: T) => void) => void,
): Promise<T> {
  const db = await connect();
  try {
    return await new Promise<T>((ok, fail) => {
      let result: T;
      const tx = db.transaction(stores, mode);
      tx.oncomplete = () => ok(result);
      tx.onabort = () => fail(tx.error ?? Error("Vault operation interrupted."));
      try {
        work(tx, (x) => {
          result = x;
        });
      } catch (e) {
        tx.abort();
        fail(e);
      }
    });
  } finally {
    db.close();
  }
}
async function storedKey(fresh?: CryptoKeyPair) {
  return transaction<CryptoKeyPair | undefined>(["identity"], fresh ? "readwrite" : "readonly", (tx, set) => {
    const st = tx.objectStore("identity");
    const req = st.get("signing");
    req.onsuccess = () => {
      if (req.result) set(req.result);
      else if (fresh) {
        st.add(fresh, "signing");
        set(fresh);
      }
    };
  });
}
async function getKey(create = false) {
  const old = await storedKey();
  if (old) return identity(old);
  if (create) {
    const fresh = await newIdentity();
    return identity((await storedKey(fresh.pair))!);
  }
}
export async function listVault() {
  const key = await getKey();
  const entries = await transaction<{ id: string; seal: Seal }[]>(["seals"], "readonly", (tx, set) => {
    const out: { id: string; seal: Seal }[] = [];
    const req = tx.objectStore("seals").openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (c) {
        out.push({ id: String(c.key), seal: c.value });
        c.continue();
      } else set(out);
    };
  });
  const rows: Row[] = await Promise.all(
    entries.map(async ({ id, seal }) => {
      try {
        if (!key) throw Error();
        const cert = await validateRecord(seal, key.publicKey);
        if (cert.registration.id !== id || cert.registration.storage !== "vault") throw Error();
        return { id, cert };
      } catch {
        return { id };
      }
    }),
  );
  rows.sort((a, b) =>
    (b.cert?.registration.registeredAt ?? "").localeCompare(a.cert?.registration.registeredAt ?? ""),
  );
  return { rows, key };
}
export async function storeReference(blob: Blob, meta: Snapshot) {
  const copy = new Blob([await blob.arrayBuffer()], { type: blob.type });
  if ((await fileHash(copy)) !== meta.sha256)
    throw Error("The original changed during registration. Please choose it again.");
  const key = (await getKey(true))!;
  const cert = await certify(meta, "vault", key);
  const id = cert.registration.id;
  await transaction(["seals", "originals"], "readwrite", (tx) => {
    tx.objectStore("seals").add(cert.seal, id);
    tx.objectStore("originals").add(copy, id);
  });
  return { id, key, cert };
}
export async function retrieve(id: string) {
  const key = await getKey();
  if (!key) throw Error("This browser has no signing key for the reference.");
  const entry = await transaction<{ seal: Seal; blob: Blob }>(
    ["seals", "originals"],
    "readonly",
    (tx, set) => {
      const a = tx.objectStore("seals").get(id);
      const b = tx.objectStore("originals").get(id);
      b.onsuccess = () => set({ seal: a.result, blob: b.result });
    },
  );
  const cert = await validateRecord(entry.seal, key.publicKey);
  const r = cert.registration;
  if (r.id !== id || r.storage !== "vault" || !entry.blob || (await fileHash(entry.blob)) !== r.file.sha256)
    throw Error(
      "Vault integrity check failed. The stored file is missing or differs from its signed record.",
    );
  return { key, cert, blob: entry.blob };
}
export async function removeReference(id: string) {
  await transaction(["seals", "originals"], "readwrite", (tx) => {
    tx.objectStore("seals").delete(id);
    tx.objectStore("originals").delete(id);
  });
}
export function vaultMessage(e: unknown) {
  if (e instanceof DOMException && e.name === "QuotaExceededError")
    return "The vault is full. Free up browser storage or use a one-time comparison.";
  return e instanceof Error ? e.message : "Browser storage unavailable. Use a one-time comparison instead.";
}
export type Registered = { key: Identity; cert: Certificate };
