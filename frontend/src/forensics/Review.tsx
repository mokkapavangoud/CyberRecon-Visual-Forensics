import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, FileCheck2, FileText, ScanText, ShieldCheck } from "lucide-react";
import { Button, Panel, cx, Notice } from "../components/ui";
import { download, errMsg, fmtDate } from "../lib/format";
import { png } from "../visual/engine";
import {
  compareText,
  findings,
  type Picture,
  type Reference,
  type Result,
  type TextResult,
} from "./analysis";
import { TILE, pct, type Area } from "./pixels";
import { printable, saveJSON, signedAnalysis } from "./report";

export function Painted({
  image,
  label,
  crop,
  max = 1500,
}: {
  image: HTMLCanvasElement;
  label: string;
  crop?: Area;
  max?: number;
}) {
  const el = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = el.current!;
    const { width: w, height: h } = image;
    const padX = crop ? Math.max(90, crop.w * 1.45) : 0,
      padY = crop ? Math.max(24, crop.h * 1.05) : 0;
    const left = crop ? Math.max(0, crop.x - padX) : 0,
      top = crop ? Math.max(0, crop.y - padY) : 0;
    const width = crop ? Math.min(w, crop.x + crop.w + padX) - left : w,
      height = crop ? Math.min(h, crop.y + crop.h + padY) - top : h;
    const s = Math.min(1, max / Math.max(width, height));
    c.width = Math.max(1, Math.round(width * s));
    c.height = Math.max(1, Math.round(height * s));
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, left, top, width, height, 0, 0, c.width, c.height);
  }, [image, crop, max]);
  return <canvas className="vf-image" ref={el} role="img" aria-label={label} />;
}

export function RecordInfo({ item }: { item: Reference }) {
  const r = item.cert.registration;
  return (
    <details className="vf-details">
      <summary>
        <ShieldCheck size={16} /> Signed reference · {r.id.slice(0, 11)} <span>Details</span>
      </summary>
      <div className="space-y-3 p-4 pt-1">
        <p className="text-sm">
          {r.storage === "vault"
            ? "Registered in this browser"
            : r.storage === "demo"
              ? "Training reference"
              : "Temporary reference"}{" "}
          · {fmtDate(r.registeredAt)}
        </p>
        <Code title="Evidence ID" value={r.id} />
        <Code title="Ed25519 public key fingerprint · SHA-256" value={item.key.fingerprint} />
        <Code title="Signature" value={item.cert.seal.signature} />
        <p className="vf-note">
          The signature binds this registration to its key. Time comes from the computer clock. Keep a
          separate copy of the key fingerprint if you want to check it later.
        </p>
        <Button size="sm" onClick={() => saveJSON(item.cert.seal, r.id.slice(0, 11) + "-reference")}>
          <FileCheck2 size={15} />
          Save reference certificate
        </Button>
      </div>
    </details>
  );
}
function Code({ title, value }: { title: string; value: string }) {
  return (
    <div>
      <div className="vf-note mb-1">{title}</div>
      <div className="vf-hash">{value}</div>
    </div>
  );
}
export function Hashes({ item }: { item: Picture }) {
  return (
    <div className="min-w-0 space-y-3">
      <strong className="block truncate">{item.meta.name}</strong>
      <Code title="File SHA-256" value={item.meta.sha256} />
      <Code title="Image DNA · 64-bit pHash" value={item.meta.pHash} />
      <Code title={"Merkle root · " + item.meta.tiles + " tiles"} value={item.meta.root} />
    </div>
  );
}
function pair(a: HTMLCanvasElement, b: HTMLCanvasElement, crop?: Area) {
  return (
    <div className="grid grid-cols-2 gap-3">
      {[a, b].map((image, i) => (
        <figure className="min-w-0" key={i}>
          <figcaption className="mb-2 text-xs font-semibold text-muted">
            {i ? "Comparison" : "Reference"}
          </figcaption>
          <Painted
            image={image}
            crop={crop}
            label={(i ? "Comparison" : "Reference") + (crop ? " detail" : "")}
          />
        </figure>
      ))}
    </div>
  );
}
function TileMap({ a, b }: { a: Reference; b: Picture }) {
  const host = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const out = host.current!,
      scale = Math.min(1, 1500 / Math.max(a.meta.width, a.meta.height));
    out.width = Math.max(1, Math.round(a.meta.width * scale));
    out.height = Math.max(1, Math.round(a.meta.height * scale));
    const ctx = out.getContext("2d")!,
      cols = Math.ceil(a.meta.width / TILE);
    ctx.drawImage(b.canvas, 0, 0, out.width, out.height);
    a.leaves.forEach((val, i) => {
      const differs = val !== b.leaves[i],
        left = (i % cols) * TILE * scale,
        top = Math.floor(i / cols) * TILE * scale;
      ctx.fillStyle = differs ? "rgba(239,41,78,.48)" : "rgba(5,28,23,.32)";
      ctx.fillRect(left, top, TILE * scale, TILE * scale);
      ctx.strokeStyle = differs ? "#ff385c" : "rgba(27,68,56,.35)";
      ctx.lineWidth = differs ? 2 : 1;
      ctx.strokeRect(left, top, TILE * scale, TILE * scale);
    });
  }, [a, b]);
  return (
    <canvas
      className="vf-image"
      ref={host}
      role="img"
      aria-label="Changed 128 pixel tiles highlighted in red"
    />
  );
}
function Metric({
  title,
  value,
  note,
  alert = false,
}: {
  title: string;
  value: string;
  note: string;
  alert?: boolean;
}) {
  return (
    <div>
      <div className="vf-note">{title}</div>
      <strong className={alert ? "text-amber" : "text-text"}>{value}</strong>
      <p className="vf-note">{note}</p>
    </div>
  );
}

export function Review({
  a,
  b,
  r,
  threshold,
  disabled,
}: {
  a: Reference;
  b: Picture;
  r: Result;
  threshold: (n: number) => void;
  disabled: boolean;
}) {
  const [mode, setMode] = useState(r.metrics && r.metrics.marked ? "Heatmap" : "Side by side");
  const [split, setSplit] = useState(62);
  const [focus, setFocus] = useState(0);
  const [include, setInclude] = useState(false);
  const [ocr, setOCR] = useState<TextResult>();
  const [reading, setReading] = useState("");
  const [error, setError] = useState("");
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  const m = r.metrics,
    area = m?.areas[focus] ?? m?.areas[0];
  const summary = findings(r);
  const id = a.cert.registration.id.slice(0, 11);
  async function extract() {
    const control = new AbortController();
    running.current = control;
    setReading("Reading text");
    setError("");
    const timeout = setTimeout(() => {
      control.abort();
      setReading("");
      setError("Text reading timed out. The integrity results are still available.");
    }, 120000);
    try {
      const o = await compareText(a, b, control.signal, (s) => {
        if (!control.signal.aborted) setReading(s);
      });
      if (!control.signal.aborted) setOCR(o);
    } catch (e) {
      if (!control.signal.aborted) setError(errMsg(e));
    } finally {
      clearTimeout(timeout);
      if (!control.signal.aborted) setReading("");
      running.current = null;
    }
  }
  async function save(which: "heat" | "html" | "json") {
    setError("");
    try {
      if (which === "heat" && r.heat) download(await png(r.heat), id + "-heatmap.png");
      if (which === "html") printable(a, b, r, include, ocr);
      if (which === "json") saveJSON(await signedAnalysis(a, b, r, ocr), id + "-comparison");
    } catch (e) {
      setError(errMsg(e));
    }
  }
  const modes = m ? ["Heatmap", "Swipe", "Side by side", ...(r.sameSize ? ["Tiles"] : [])] : ["Side by side"];
  return (
    <div className="space-y-4">
      <div className="vf-stats">
        <Metric
          title="File integrity"
          value={r.exact ? "Exact match" : "Different"}
          note="SHA-256"
          alert={!r.exact}
        />
        <Metric title="Image DNA" value={pct(r.score)} note={r.distance + " of 64 bits differ"} />
        <Metric
          title="Structural similarity"
          value={m ? m.ssim.toFixed(4) : "Unavailable"}
          note={m ? (r.sameSize ? "SSIM · original size" : "SSIM · scaled") : "Different proportions"}
        />
        <Metric
          title="Changed tiles"
          value={r.changedTiles === null ? "N/A" : r.changedTiles + " / " + a.meta.tiles}
          note="128 × 128 px grid"
        />
      </div>
      <div className="vf-layout">
        <Panel
          title="Inspect changes"
          className="min-w-0"
          pad={false}
          action={
            <div className="vf-switch">
              {modes.map((k) => (
                <button key={k} aria-pressed={mode === k} onClick={() => setMode(k)}>
                  {k}
                </button>
              ))}
            </div>
          }
        >
          <div className="vf-stage">
            {mode === "Side by side" && pair(a.canvas, b.canvas)}
            {mode === "Heatmap" && r.heat && <Painted image={r.heat} label="Pixel difference heatmap" />}
            {mode === "Tiles" && <TileMap a={a} b={b} />}
            {mode === "Swipe" && r.aligned && (
              <div
                className="relative mx-auto"
                style={{ maxWidth: (a.meta.width / a.meta.height) * 52 + "vh" }}
              >
                <Painted image={r.aligned} label="Comparison under slider" />
                <div className="absolute inset-0" style={{ clipPath: "inset(0 " + (100 - split) + "% 0 0)" }}>
                  <Painted image={a.canvas} label="Reference under slider" />
                </div>
                <div
                  className="absolute inset-y-0 w-[3px] bg-emerald shadow-lg"
                  style={{ left: split + "%" }}
                />
                <input
                  aria-label="Reveal reference from left"
                  type="range"
                  className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
                  value={split}
                  min={0}
                  max={100}
                  onChange={(e) => setSplit(+e.target.value)}
                />
              </div>
            )}
          </div>
          <div className="p-4 space-y-3">
            {mode === "Swipe" && (
              <div className="flex items-center gap-3 vf-note">
                Reference
                <input
                  type="range"
                  min={0}
                  max={100}
                  aria-label="Comparison slider"
                  className="min-w-0 flex-1 accent-emerald"
                  value={split}
                  onChange={(e) => setSplit(+e.target.value)}
                />
                Comparison
              </div>
            )}
            {mode === "Tiles" && (
              <p className="vf-note">
                Red tiles have different rendered pixel hashes. This grid includes even a one-level colour
                change.
              </p>
            )}
            {m && (
              <>
                <div className="flex flex-wrap gap-2 items-center justify-between">
                  <span className="vf-note">Heatmap sensitivity</span>
                  <div className="vf-switch">
                    {[
                      [0, "All differences"],
                      [24, "Balanced"],
                      [60, "Large only"],
                    ].map(([v, t]) => (
                      <button
                        key={v}
                        disabled={disabled}
                        aria-pressed={m.threshold === v}
                        onClick={() => {
                          setFocus(0);
                          setMode("Heatmap");
                          threshold(Number(v));
                        }}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="vf-note">
                  <b className="text-rose">
                    {m.marked.toLocaleString()} pixels ({pct((m.marked * 100) / (m.width * m.height))})
                  </b>{" "}
                  marked in pink where any RGB channel differs by more than {m.threshold} of 255.{" "}
                  {m.altered.toLocaleString()} pixels differ at any level.
                </p>
                {!r.sameSize && (
                  <p className="text-xs text-amber">
                    Comparison scaled to {m.width} × {m.height} for the map and SSIM. File hashes use the
                    original files.
                  </p>
                )}
              </>
            )}
          </div>
        </Panel>
        <div className="space-y-3 min-w-0">
          <Notice tone={summary.tone as "ok" | "warn" | "info"} title={summary.title}>
            {summary.note}
          </Notice>
          {m && area && r.aligned && (
            <Panel
              title="Changed areas"
              action={
                <span className="vf-note">
                  {m.groupCount} {m.groupCount === 1 ? "group" : "groups"}
                </span>
              }
            >
              <div className="vf-crops">{pair(a.canvas, r.aligned, area)}</div>
              <div className="mt-3 space-y-1 max-h-36 overflow-auto">
                {m.areas.map((item, i) => (
                  <button
                    key={i}
                    className={cx("vf-area", item === area && "selected")}
                    aria-pressed={item === area}
                    onClick={() => setFocus(i)}
                  >
                    #{i + 1} · x {item.x}, y {item.y}
                    <span>
                      {item.w} × {item.h} px
                    </span>
                  </button>
                ))}
              </div>
              <div className="mt-2 vf-note">Up to 12 largest groups. Select one to inspect it above.</div>
            </Panel>
          )}
          <Panel title="Text changes">
            {ocr ? (
              <div className="space-y-2 text-sm break-words">
                {ocr.before || ocr.after ? (
                  <>
                    <p className="vf-note">Reference</p>
                    <div className="vf-transcript">{ocr.before || "—"}</div>
                    <p className="vf-note">Comparison</p>
                    <div className="vf-transcript">{ocr.after || "—"}</div>
                  </>
                ) : (
                  <p>No text differences recognised.</p>
                )}
                <p className="vf-note">
                  Mean confidence {ocr.confidenceA}% and {ocr.confidenceB}%. Verify by eye. The reader shows
                  the differing span, up to 350 characters per side.
                </p>
                <Button size="sm" onClick={() => setOCR(undefined)}>
                  Remove from report
                </Button>
              </div>
            ) : (
              <>
                <p className="mb-3 vf-note">
                  Read visible English text on both images. Recognised changes will appear in the reports.
                </p>
                {reading ? (
                  <>
                    <p role="status" className="text-sm text-emerald">
                      {reading}
                    </p>
                    <Button
                      size="sm"
                      onClick={() => {
                        running.current?.abort();
                        setReading("");
                      }}
                    >
                      Cancel
                    </Button>
                  </>
                ) : (
                  <Button size="sm" disabled={disabled} onClick={() => void extract()}>
                    <ScanText size={16} />
                    Check text changes
                  </Button>
                )}
              </>
            )}
          </Panel>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-rose">
          {error}
        </p>
      )}
      <details className="vf-details">
        <summary>
          File fingerprints &amp; method<span>Details</span>
        </summary>
        <div className="space-y-4 px-4 pb-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Hashes item={a} />
            <Hashes item={b} />
          </div>
          <p className="vf-note">
            Image DNA shows how many bits agree between two 64-bit perceptual hashes. Similar layouts can
            score highly. A score of 100% does not prove two files are identical. SSIM compares brightness and
            contrast in 8 × 8 windows. The grid hashes decoded pixels on a white background. Only the main
            frame is displayed. Groups connect neighbouring 24 px cells. No rotation or crop correction is
            applied.
          </p>
        </div>
      </details>
      <RecordInfo item={a} />
      <Panel title="Forensic report">
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={!!reading || disabled} onClick={() => void save("html")}>
            <FileText size={16} />
            Printable report
          </Button>
          <Button disabled={!!reading || disabled} onClick={() => void save("json")}>
            <FileCheck2 size={16} />
            Signed JSON
          </Button>
          {r.heat && (
            <Button disabled={disabled} onClick={() => void save("heat")}>
              <ArrowDownToLine size={16} />
              Heatmap PNG
            </Button>
          )}
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="accent-emerald"
            checked={include}
            onChange={(e) => setInclude(e.target.checked)}
          />
          Include image previews in the printable report
        </label>
        <p className="mt-2 vf-note">
          Open the HTML file and press Ctrl+P to save a PDF. Both reports contain filenames, hashes and any
          selected OCR text. Use Verify report to check the signed JSON. The PNG contains visible image
          details.
        </p>
      </Panel>
    </div>
  );
}
