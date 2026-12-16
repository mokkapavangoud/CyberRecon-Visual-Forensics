import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Archive,
  Check,
  FileLock2,
  Fingerprint,
  ImagePlus,
  LockKeyhole,
  Play,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { Button, Panel, Notice, cx, inputCls } from "../components/ui";
import { download, fmtBytes, fmtDate } from "../lib/format";
import { useMode } from "../lib/mode";
import { PageHead } from "../pages/ModulePage";
import Screenshots from "../visual/Screenshots";
import { compare, makeReference, read, sample, type Picture, type Reference, type Result } from "./analysis";
import { listVault, removeReference, retrieve, storeReference, vaultMessage, type Row } from "./vault";
import { type Snapshot } from "./proof";
import { matchScore, pct, rank } from "./pixels";
import { saveJSON } from "./report";
import { Hashes, Painted, RecordInfo, Review } from "./Review";
import Verify from "./Verify";
import "./forensics.css";

type Tab = "Investigate" | "Evidence vault" | "Verify report" | "Screenshot tools";
const accepted = ".mpo,image/jpeg,image/png,image/webp";
const turn = () => new Promise((resolve) => setTimeout(resolve, 24));
type Sample = "changed.png" | "reference.png" | "resized.jpg";
function InputBox({
  first,
  pic,
  locked,
  sampleOnly,
  onFile,
  clear,
}: {
  first: boolean;
  pic?: Picture;
  locked: boolean;
  sampleOnly: boolean;
  onFile: (f: File) => void;
  clear: () => void;
}) {
  const [over, setOver] = useState(false);
  const text = first ? "Reference" : "Comparison";
  return (
    <div
      className={cx("vf-input", pic && "filled", over && "over")}
      onDragOver={(e) => {
        e.preventDefault();
        if (!sampleOnly && !locked) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file && !locked && !sampleOnly) onFile(file);
      }}
    >
      <label className={cx("vf-picker", sampleOnly && "readonly")}>
        {pic ? (
          <div className="vf-thumb">
            <Painted label={text + " thumbnail"} image={pic.canvas} max={180} />
          </div>
        ) : (
          <div className="vf-symbol">{first ? <FileLock2 size={24} /> : <ImagePlus size={24} />}</div>
        )}
        <div className="min-w-0">
          <div className="vf-kicker">{first ? "01   /   Reference" : "02   /   Comparison"}</div>
          <div className="truncate font-semibold text-base">
            {pic ? pic.meta.name : first ? "Choose an original" : "Choose a file to verify"}
          </div>
          <p className="vf-note">
            {pic
              ? pic.meta.width +
                " × " +
                pic.meta.height +
                " · " +
                fmtBytes(pic.file.size) +
                (sampleOnly ? "" : " · Replace")
              : sampleOnly
                ? "Run the receipt demo"
                : first
                  ? "Drop a file or open a vault entry"
                  : "Drop a file to start the check"}
          </p>
        </div>
        {!sampleOnly && (
          <input
            type="file"
            className="sr-only"
            aria-label={text + " image"}
            accept={accepted}
            disabled={locked}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onFile(f);
              e.target.value = "";
            }}
          />
        )}
      </label>
      {pic && !sampleOnly && (
        <Button
          variant="ghost"
          size="sm"
          aria-label={"Clear " + text.toLowerCase()}
          disabled={locked}
          onClick={clear}
        >
          <X size={15} />
        </Button>
      )}
    </div>
  );
}
function Vault({
  rows,
  busy,
  open,
  remove,
  refresh,
  fingerprint,
}: {
  rows: Row[];
  busy: boolean;
  open: (id: string) => void;
  remove: (id: string) => void;
  refresh: () => void;
  fingerprint?: string;
}) {
  const [filter, setFilter] = useState("");
  const [pending, setPending] = useState("");
  const shown = rows.filter((r) =>
    (r.id + " " + (r.cert?.registration.file.name ?? "")).toLowerCase().includes(filter.toLowerCase()),
  );
  return (
    <div className="space-y-4">
      <Panel
        title="Registered originals"
        action={
          <Button disabled={busy} onClick={refresh} size="sm">
            <RefreshCw size={15} />
            Refresh
          </Button>
        }
      >
        <p className="vf-note">
          Only files you register are stored. The list checks each signed record. Opening a reference also
          rechecks the original file bytes.
        </p>
        {rows.length > 0 && (
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className={cx(inputCls, "mt-4")}
            placeholder="Search filename or evidence ID"
            aria-label="Search vault"
          />
        )}
        {!shown.length && (
          <div className="py-8 text-center text-muted">
            {rows.length
              ? "No matching evidence."
              : "Choose an original under Investigate and select Register original."}
          </div>
        )}
        {shown.map(({ id, cert }) => {
          const r = cert?.registration;
          return (
            <div className="flex flex-wrap items-center gap-3 border-b border-line py-4" key={id}>
              <div className="min-w-0 flex-1 basis-60">
                <div className="font-semibold break-all">{r?.file.name || "Unverified record"}</div>
                <div className="vf-note break-all">{id}</div>
                {r ? (
                  <div className="mt-1 text-xs text-emerald">
                    Signature verified · {fmtDate(r.registeredAt)} · {fmtBytes(r.file.bytes)}
                  </div>
                ) : (
                  <p className="text-sm text-rose">Signature or key mismatch. Excluded from search.</p>
                )}
              </div>
              {cert && (
                <>
                  <Button size="sm" disabled={busy} onClick={() => open(id)}>
                    Open &amp; verify
                  </Button>
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() => saveJSON(cert.seal, id.slice(0, 11) + "-reference")}
                  >
                    Certificate
                  </Button>
                </>
              )}
              {pending === id ? (
                <div className="flex flex-wrap gap-1 items-center">
                  <span className="text-sm">Delete local copy?</span>
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setPending("");
                      remove(id);
                    }}
                  >
                    Delete
                  </Button>
                  <Button size="sm" onClick={() => setPending("")}>
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={"Remove " + id}
                  disabled={busy}
                  onClick={() => setPending(id)}
                >
                  <Trash2 size={16} />
                </Button>
              )}
            </div>
          );
        })}
      </Panel>
      {fingerprint && (
        <Panel title="Vault signing key">
          <p className="mb-2 vf-note">
            Ed25519 public key fingerprint · SHA-256. Save it separately to check signatures outside this
            browser.
          </p>
          <div className="vf-hash">{fingerprint}</div>
          <Button
            size="sm"
            className="mt-3"
            onClick={() =>
              download(
                new Blob(["CyberRecon Ed25519 public key SHA-256\n" + fingerprint + "\n"], {
                  type: "text/plain",
                }),
                "vault-fingerprint.txt",
              )
            }
          >
            Save fingerprint
          </Button>
        </Panel>
      )}
      <p className="vf-note">
        This vault uses local browser storage at {location.origin}. Originals are stored unencrypted in this
        browser profile. Clearing site data can erase them and the signing key. Keep your own backups and
        certificates.
      </p>
    </div>
  );
}
export default function Forensics() {
  const { mode } = useMode();
  return <Workspace key={mode} training={mode === "demo"} />;
}
function Workspace({ training }: { training: boolean }) {
  const [params] = useSearchParams(),
    target = params.get("target");
  const [tab, setTab] = useState<Tab>(target ? "Screenshot tools" : "Investigate");
  const [a, setA] = useState<Reference>(),
    [b, setB] = useState<Picture>(),
    [r, setR] = useState<Result>();
  const [rows, setRows] = useState<Row[]>([]),
    [fingerprint, setFingerprint] = useState("");
  const [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [warning, setWarning] = useState("");
  const [confirm, setConfirm] = useState(false),
    [demo, setDemo] = useState<Sample>();
  const [message, setMessage] = useState("");
  const running = useRef(false);
  const active = useRef(true);
  const reload = async () => {
    if (training) return;
    try {
      const state = await listVault();
      if (active.current) {
        setRows(state.rows);
        setFingerprint(state.key?.fingerprint ?? "");
        setWarning("");
      }
    } catch {
      if (active.current) {
        setRows([]);
        setFingerprint("");
        setWarning(
          "Local storage is unavailable. One-time comparisons still work. Check site storage permissions to use the vault.",
        );
      }
    }
  };
  useEffect(() => {
    active.current = true;
    void reload();
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (target) setTab("Screenshot tools");
  }, [target]);
  function go(t: Tab) {
    setError("");
    setMessage("");
    setConfirm(false);
    setTab(t);
  }
  async function run(label: string, fn: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setError("");
    setMessage("");
    setBusy(label);
    setConfirm(false);
    try {
      await fn();
    } catch (e) {
      setError(vaultMessage(e));
    } finally {
      running.current = false;
      setBusy("");
    }
  }
  async function assign(left?: Reference, right?: Picture, chosen?: Sample) {
    let result: Result | undefined;
    if (left && right) {
      setBusy("Comparing image fingerprints and pixels");
      await turn();
      result = compare(left, right);
    }
    setR(result);
    setA(left);
    setB(right);
    setDemo(chosen);
    setConfirm(false);
  }
  function pick(first: boolean, file: File) {
    void run("Hashing file and building the tile grid", async () => {
      const pic = await read(file);
      if (first) await assign(await makeReference(pic, "session"), b);
      else await assign(a, pic);
    });
  }
  function tryDemo(which: Sample = "changed.png") {
    void run("Signing the fictional reference and comparing the files", async () => {
      const ref =
        demo && a?.cert.registration.storage === "demo"
          ? a
          : await makeReference(await read(await sample("reference.png")), "demo");
      await assign(ref, await read(await sample(which)), which);
    });
  }
  function open(id: string) {
    void run("Checking signature and original bytes", async () => {
      const reg = await retrieve(id);
      const meta = reg.cert.registration.file;
      const pic = await read(new File([reg.blob], meta.name, { type: reg.blob.type }));
      if (pic.meta.sha256 !== meta.sha256 || pic.meta.root !== meta.root || pic.meta.pHash !== meta.pHash)
        throw Error(
          "Rendered fingerprint differs from the signed reference. Check the original in the browser used for registration.",
        );
      await assign({ ...pic, ...reg }, demo ? undefined : b);
      go("Investigate");
      setMessage("Verified the signature, stored file and rendered tile hashes.");
    });
  }
  function register() {
    if (!a || training || a.cert.registration.storage !== "session") return;
    void run("Signing and saving the reference", async () => {
      const reg = await storeReference(a.file, a.meta);
      setA({ ...a, ...reg });
      setMessage("Original registered. Save its certificate from Signed reference below.");
      await reload();
    });
  }
  function remove(id: string) {
    void run("Removing the local reference", async () => {
      await removeReference(id);
      if (a?.cert.registration.id === id) {
        setA(undefined);
        setR(undefined);
        setDemo(undefined);
      }
      setMessage("The local vault copy was removed.");
      await reload();
    });
  }
  function reset() {
    setA(undefined);
    setB(undefined);
    setR(undefined);
    setDemo(undefined);
    setError("");
    setMessage("");
    setConfirm(false);
  }
  const locked = !!busy;
  const available = rows.flatMap((row) =>
    row.cert ? [{ id: row.id, file: row.cert.registration.file }] : [],
  );
  const matches = b && !demo ? rank<Snapshot>(b.meta, available).slice(0, 5) : [];
  const tabs: Tab[] = training
    ? ["Investigate", "Screenshot tools"]
    : ["Investigate", "Evidence vault", "Verify report", "Screenshot tools"];
  return (
    <div className="vf space-y-4">
      <PageHead
        title="Visual Forensics"
        lede="Find similar images, verify original files and see exactly which pixels changed."
        action={
          tab === "Investigate" && (a || b) ? (
            <Button size="sm" disabled={locked} onClick={reset}>
              New comparison
            </Button>
          ) : undefined
        }
      />
      <div className="vf-tabs">
        {tabs.map((t) => (
          <button key={t} aria-pressed={tab === t} disabled={locked} onClick={() => go(t)}>
            {t}
            {t === "Evidence vault" && <span>{rows.length}</span>}
          </button>
        ))}
      </div>
      {tab !== "Screenshot tools" && warning && <Notice tone="warn">{warning}</Notice>}
      {busy && (
        <div className="vf-progress" role="status">
          <RefreshCw size={16} className="animate-spin" />
          {busy}…
        </div>
      )}
      {error && (
        <div role="alert">
          <Notice tone="warn" title="Check could not finish">
            {error}
            {r ? " Previous results are still displayed." : ""}
          </Notice>
        </div>
      )}
      {message && (
        <div role="status">
          <Notice tone="ok">{message}</Notice>
        </div>
      )}
      {tab === "Screenshot tools" && <Screenshots />}
      {tab === "Evidence vault" && (
        <Vault
          rows={rows}
          fingerprint={fingerprint}
          busy={locked}
          remove={remove}
          open={open}
          refresh={() => void run("Checking vault", reload)}
        />
      )}
      {tab === "Verify report" && <Verify local={fingerprint} temporary={a?.key.fingerprint} />}
      {tab === "Investigate" && (
        <>
          {!a && !b && (
            <div className="vf-hero">
              <div className="min-w-0">
                <div className="vf-kicker">
                  <Fingerprint size={17} /> Interactive case · 01
                </div>
                <h2>One extra zero</h2>
                <p>
                  Can you spot the changed amount? Compare two fictional receipts, then try a compressed copy
                  of the original.
                </p>
                <Button variant="primary" disabled={locked} onClick={() => tryDemo()}>
                  <Play size={16} />
                  Run receipt demo
                </Button>
              </div>
              <div className="vf-example" aria-hidden="true">
                <img src="/forensics/reference.png" alt="" />
                <img src="/forensics/changed.png" alt="" />
                <i />
              </div>
            </div>
          )}
          {demo && (
            <div className="vf-demo">
              <div className="vf-kicker">Training case · temporary key</div>
              <div className="vf-switch">
                {(
                  [
                    ["reference.png", "Identical copy"],
                    ["changed.png", "Edited amount"],
                    ["resized.jpg", "Resized JPEG"],
                  ] as const
                ).map(([s, label]) => (
                  <button key={s} aria-pressed={demo === s} disabled={locked} onClick={() => tryDemo(s)}>
                    {label}
                  </button>
                ))}
              </div>
              <Button variant="ghost" size="sm" disabled={locked} onClick={reset}>
                Exit case
              </Button>
            </div>
          )}
          {(!training || demo) && (
            <div className="grid gap-3 sm:grid-cols-2">
              <InputBox
                first
                locked={locked}
                pic={a}
                sampleOnly={training || !!demo}
                onFile={(f) => pick(true, f)}
                clear={() => void run("Clearing", async () => assign(undefined, b))}
              />
              <InputBox
                first={false}
                locked={locked}
                pic={b}
                sampleOnly={training || !!demo}
                onFile={(f) => pick(false, f)}
                clear={() => void run("Clearing", async () => assign(a, undefined))}
              />
            </div>
          )}
          {!demo && !training && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="vf-note inline-flex items-center gap-2">
                <LockKeyhole size={14} />
                {a?.cert.registration.storage === "vault"
                  ? "Verified vault reference · Comparison stays in memory"
                  : "Local review · JPEG, MPO, PNG or WebP · 24 MB / 20 MP each"}
              </p>
              {a?.cert.registration.storage === "session" && !confirm && (
                <Button size="sm" disabled={locked || !!warning} onClick={() => setConfirm(true)}>
                  <Archive size={15} />
                  Register original
                </Button>
              )}
              {!a && !!available.length && (
                <Button size="sm" disabled={locked} onClick={() => go("Evidence vault")}>
                  Choose from vault
                </Button>
              )}
            </div>
          )}
          {confirm && a && (
            <Panel title="Store this original in the Evidence Vault?">
              <p className="mb-3 text-sm text-muted">
                This saves the full file, including metadata, in this browser profile at {location.origin}. It
                is unencrypted. The signing key stays here. Keep the original separately as browser data can
                be cleared.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" disabled={locked} onClick={register}>
                  <Check size={16} />
                  Save and sign
                </Button>
                <Button onClick={() => setConfirm(false)}>Cancel</Button>
              </div>
            </Panel>
          )}
          {matches.length > 0 && (
            <details className="vf-details" open={!a}>
              <summary>
                <Fingerprint size={17} />
                Image DNA · closest vault records<span>{matches.length} shown</span>
              </summary>
              <div className="px-4 pb-4">
                <p className="mb-2 vf-note">
                  Sorted by exact SHA-256, then fewest differing perceptual hash bits. The closest file may
                  still be unrelated. Open it to recheck its stored bytes.
                </p>
                {matches.map((o) => (
                  <button key={o.id} disabled={locked} onClick={() => open(o.id)} className="vf-match">
                    <span className="min-w-0 truncate">
                      {o.file.name}
                      <span className="ml-2 text-xs text-muted">{o.id.slice(0, 11)}</span>
                    </span>
                    <b>{o.exact ? "Exact hash" : pct(matchScore(o.distance)) + " bit agreement"}</b>
                  </button>
                ))}
              </div>
            </details>
          )}
          {a && b && r ? (
            <Review
              key={a.cert.registration.id + b.meta.sha256 + b.file.name}
              a={a}
              b={b}
              r={r}
              disabled={locked}
              threshold={(n) =>
                void run("Updating heatmap", async () => {
                  await turn();
                  setR(compare(a, b, n));
                })
              }
            />
          ) : a || b ? (
            <div className="space-y-3">
              <Panel title={a ? "Reference ready" : "Comparison file ready"}>
                <div className="grid items-center gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
                  <div className="vf-stage">
                    <Painted image={(a || b)!.canvas} label="Selected image" />
                  </div>
                  <div className="min-w-0 space-y-4">
                    <Hashes item={(a || b)!} />
                    <Notice tone="info">
                      {a
                        ? "Choose a comparison file above. The integrity check will start automatically."
                        : "Select an original or a vault entry to compare. A single file cannot establish what changed."}
                    </Notice>
                  </div>
                </div>
              </Panel>
              {a && <RecordInfo item={a} />}
            </div>
          ) : (
            <div className="vf-guide">
              <div>
                <ShieldCheck />
                <h3>Verify the file</h3>
                <p>Check SHA-256 and the signature on a registered reference.</p>
              </div>
              <div>
                <Fingerprint />
                <h3>Find similar images</h3>
                <p>Choose a comparison image to search the vault by visual fingerprint.</p>
              </div>
              <div>
                <Archive />
                <h3>Keep control</h3>
                <p>Nothing is saved to the vault until you select Register original and confirm.</p>
              </div>
            </div>
          )}
          <p className="vf-note">
            This checks files against a reference. A signature cannot establish whether a screenshot was
            genuine before registration or whether a payment occurred.
          </p>
        </>
      )}
    </div>
  );
}
