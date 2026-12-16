import { useState } from "react";
import { FileCheck2 } from "lucide-react";
import { Button, Notice, Panel } from "../components/ui";
import { errMsg, fmtDate } from "../lib/format";
import { pct } from "./pixels";
import { fileHash, readEvidence } from "./proof";

type Info = Awaited<ReturnType<typeof readEvidence>>;
export default function Verify({ local, temporary }: { local?: string; temporary?: string }) {
  const [info, setInfo] = useState<Info>();
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [matched, setMatched] = useState(false);
  async function open(f?: File) {
    if (!f) return;
    setStatus("");
    setError("");
    setInfo(undefined);
    setBusy(true);
    try {
      if (f.size > 2000000) throw Error();
      const data = JSON.parse(await f.text());
      setInfo(await readEvidence(data));
    } catch {
      setError(
        "Could not verify this JSON. Choose an original CyberRecon signed comparison or reference certificate. A changed record will fail this check.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function verifyFile(f?: File) {
    if (!f || !info) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      if (f.size > 24 * 1024 * 1024) throw Error("Select a file up to 24 MB.");
      const digest = await fileHash(f);
      const names = [];
      if (digest === info.record.file.sha256) names.push("reference");
      if (digest === info.examined?.sha256) names.push("comparison");
      setMatched(names.length > 0);
      setStatus(
        f.name +
          (names.length
            ? " matches the signed " + names.join(" and ") + " file."
            : " differs from every file hash in the signed record."),
      );
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  const trusted = info && (info.fingerprint === local || info.fingerprint === temporary);
  return (
    <div className="space-y-4">
      <Panel title="Check a signed record">
        <p className="mb-4 text-sm text-muted">
          Choose a reference certificate or signed comparison JSON. CyberRecon checks its Ed25519 signature
          and lets you compare a file with the recorded SHA-256.
        </p>
        <label className="vf-file">
          <FileCheck2 size={18} />
          Choose signed JSON
          <input
            className="sr-only"
            aria-label="Choose signed JSON"
            type="file"
            accept=".json,application/json"
            disabled={busy}
            onChange={(e) => {
              void open(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      </Panel>
      {error && (
        <div role="alert" className="text-rose">
          {error}
        </div>
      )}
      {info && (
        <>
          <Notice
            tone={trusted ? "ok" : "warn"}
            title={trusted ? "Valid signature · recognised key" : "Valid signature · unfamiliar key"}
          >
            {trusted
              ? info.fingerprint === local
                ? "This signature matches this browser’s vault key."
                : "This signature matches the reference key in your open comparison."
              : "Check the fingerprint against an independently saved copy. Anyone can sign a record with their own key."}
          </Notice>
          <Panel
            title={info.examined ? "Signed comparison" : "Reference certificate"}
            action={
              <Button
                size="sm"
                onClick={() => {
                  setInfo(undefined);
                  setStatus("");
                  setError("");
                }}
              >
                Clear
              </Button>
            }
          >
            <div className="space-y-3">
              <p className="text-sm break-all">
                {info.record.id} · {info.record.storage} · Registered {fmtDate(info.record.registeredAt)}
              </p>
              <p className="vf-note">Signer fingerprint · SHA-256</p>
              <div className="vf-hash">{info.fingerprint}</div>
              <div className="grid gap-4 sm:grid-cols-2">
                {[info.record.file, info.examined].map(
                  (item, i) =>
                    item && (
                      <div className="min-w-0" key={i}>
                        <p className="mb-1 text-sm break-all">
                          {i ? "Comparison" : "Reference"} · {item.name}
                        </p>
                        <div className="vf-hash">{item.sha256}</div>
                      </div>
                    ),
                )}
              </div>
              {info.checkedAt && (
                <div className="vf-note">
                  <strong className="text-text">
                    {info.summary} · {pct(info.agreement!)} bit agreement
                  </strong>
                  <p>Reported comparison time · {fmtDate(info.checkedAt)}</p>
                </div>
              )}
              <label className="vf-file">
                Check an image against this record
                <input
                  className="sr-only"
                  aria-label="Check file bytes"
                  type="file"
                  accept=".mpo,image/jpeg,image/png,image/webp"
                  disabled={busy}
                  onChange={(e) => {
                    void verifyFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
              {status && (
                <div
                  role="status"
                  className={"text-sm break-words " + (matched ? "text-emerald" : "text-amber")}
                >
                  {status}
                </div>
              )}
            </div>
          </Panel>
        </>
      )}
      <p className="vf-note">
        Verification checks the signed message. It cannot establish what happened before registration or
        independently authenticate the computer clock.
      </p>
    </div>
  );
}
