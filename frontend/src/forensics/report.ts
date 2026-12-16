import { findings, resize, type TextResult, type Reference, type Picture, type Result } from "./analysis";
import { sign, type Seal } from "./proof";
import { pct } from "./pixels";
import { download } from "../lib/format";

export function saveJSON(s: Seal, id: string) {
  download(new Blob([JSON.stringify(s, null, 2)], { type: "application/json" }), id + ".json");
}
export async function signedAnalysis(ref: Reference, pic: Picture, r: Result, ocr?: TextResult) {
  const { metrics, exact, sameSize, changedTiles, distance, score } = r;
  return sign(
    {
      schema: "cyberrecon.comparison.v1",
      reference: ref.cert.seal,
      examined: pic.meta,
      checkedAt: new Date().toISOString(),
      comparison: {
        exact,
        sameSize,
        changedTiles,
        distance,
        score,
        metrics,
        ocr,
        conclusion: findings(r).title,
      },
      method:
        "File SHA-256, DCT hash bit agreement (64 bits), 128 px RGBA tiles, SHA-256 Merkle tree. Pixel differences use max RGB channel delta. SSIM uses 8 px luminance windows. Only similarly proportioned images are scaled to the reference. Up to 12 largest groups shown.",
      scope: "Local observation of two files. No claim about capture date, authorship or fraudulent intent.",
    },
    ref.key,
  );
}
const esc = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
function thumb(c: HTMLCanvasElement) {
  const scale = Math.min(1, 880 / c.width, 780 / c.height);
  return resize(
    c,
    Math.max(1, Math.round(c.width * scale)),
    Math.max(1, Math.round(c.height * scale)),
  ).toDataURL("image/png");
}
export function printable(
  ref: Reference,
  pic: Picture,
  r: Result,
  includePictures: boolean,
  ocr?: TextResult,
) {
  const m = r.metrics,
    rec = ref.cert.registration;
  const row = (title: string, value: string) =>
    "<tr><th>" + esc(title) + "</th><td>" + esc(value) + "</td></tr>";
  const block = (title: string, p: Picture) =>
    "<section><h2>" +
    title +
    "</h2><table>" +
    row("File", p.meta.name) +
    row("Dimensions", p.meta.width + " × " + p.meta.height + " px · " + p.file.size + " bytes") +
    row("SHA-256", p.meta.sha256) +
    row("Visual hash", p.meta.pHash) +
    row("Merkle root", p.meta.root) +
    "</table></section>";
  const img = (label: string, c: HTMLCanvasElement) =>
    '<figure><img alt="' + label + '" src="' + thumb(c) + '"><figcaption>' + label + "</figcaption></figure>";
  const pictures = includePictures
    ? '<div class="strip">' +
      img("Reference", ref.canvas) +
      img("Comparison", pic.canvas) +
      (r.heat ? img("Highlight map", r.heat) : "") +
      "</div>"
    : "";
  const html =
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'"><title>CyberRecon · Visual forensics</title><style>' +
    "body{font:14px/1.45 Arial,sans-serif;color:#18302d;max-width:970px;margin:30px auto;padding:0 20px}header{border-bottom:3px solid #16795d;padding-bottom:12px}b,h2{color:#11684e}h1,h2{margin:10px 0 6px}h2{font-size:18px}small{color:#425951}section,figure,.strip,tr{break-inside:avoid}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{padding:5px 8px;text-align:left;border-bottom:1px solid #c7d7d2;vertical-align:top;overflow-wrap:anywhere}th{width:23%}td{font:12px/1.4 monospace}.strip{display:flex;gap:12px;margin:1em 0}figure{margin:0;flex:1;min-width:0}img{width:100%;height:175px;object-fit:contain}figcaption{font-size:12px;text-align:center}p{overflow-wrap:anywhere}@page{margin:14mm}@media print{body{margin:0;padding:0;font-size:11px}td{font-size:10px}img{height:120px}}</style></head><body>" +
    "<header><b>CYBERRECON / VISUAL FORENSICS</b><h1>" +
    findings(r).title +
    "</h1>" +
    esc(findings(r).note) +
    "</header>" +
    "<p>" +
    esc(rec.id) +
    " · " +
    rec.storage.toUpperCase() +
    " · Report generated " +
    new Date().toISOString() +
    "</p>" +
    "<table>" +
    row("File integrity", r.exact ? "Same SHA-256" : "Different SHA-256") +
    row("Visual similarity", pct(r.score) + " bit agreement · " + r.distance + " of 64 bits differ") +
    row(
      "Changed tiles",
      r.changedTiles == null ? "Different dimensions" : r.changedTiles + " of " + ref.meta.tiles,
    ) +
    (m
      ? row(
          "Pixel comparison",
          (r.sameSize ? "Original grid" : "Scaled to reference") + " · " + m.width + " × " + m.height,
        ) +
        row(
          "Changed pixels",
          m.altered +
            " with any difference · " +
            m.marked +
            " above " +
            m.threshold +
            " / 255 (" +
            pct((m.marked * 100) / (m.width * m.height)) +
            ")",
        ) +
        row("SSIM", m.ssim.toFixed(6)) +
        row("Region groups", String(m.groupCount))
      : "") +
    (ocr
      ? row("OCR before", ocr.before || "No distinct text") +
        row("OCR after", ocr.after || "No distinct text") +
        row("Mean OCR confidence", ocr.confidenceA + "% and " + ocr.confidenceB + "%. Confirm by eye.")
      : "") +
    "</table>" +
    pictures +
    block("Reference", ref) +
    block("Comparison", pic) +
    "<section><h2>Registration</h2><table>" +
    row("Registered UTC", rec.registeredAt) +
    row("Ed25519 signer SHA-256", ref.key.fingerprint) +
    row("Reference signature", ref.cert.seal.signature) +
    "</table></section>" +
    (m && m.areas.length
      ? "<h2>Largest changed areas</h2><table>" +
        m.areas
          .map((a, i) =>
            row(
              "Area " + (i + 1),
              "x " + a.x + ", y " + a.y + " · " + a.w + " × " + a.h + " pixels · " + a.count + " marked",
            ),
          )
          .join("") +
        "</table>"
      : "") +
    "<p><small>Visual similarity reports DCT hash bit agreement. It is not a probability. A 128 px tile grid uses rendered RGBA on white. SSIM averages 8 × 8 luminance windows. The map marks pixels above the selected maximum RGB channel threshold. Adjacent 24 px cells form groups. Coordinates start at the top left. Up to 12 groups are listed.</small></p>" +
    "<p><small>Times come from the device clock. The reference signature covers the registration only. Use the signed JSON to verify the comparison. The printable page can be edited. No claim about original capture, authorship, payment or intent.</small></p></body></html>";
  download(new Blob([html], { type: "text/html;charset=utf-8" }), rec.id.slice(0, 11) + "-report.html");
}
