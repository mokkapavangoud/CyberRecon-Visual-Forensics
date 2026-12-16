import { ExternalLink, MapPin } from "lucide-react";
import { KV, Mono, Notice, Panel } from "../components/ui";

type Point = {
  present: boolean; redacted?: boolean; latitude?: number | null; longitude?: number | null;
  altitude_m?: number | null; timestamp?: string | null; accuracy_m?: number | null;
  source?: string; status?: string; conflict?: boolean; direction?: string;
  fields?: string[]; raw_tags?: Record<string, unknown>;
  nearby?: {status: string; name?: string; region?: string; country?: string; distance_km?: number};
};

function dms(value: number, positive: string, negative: string) {
  const ticks = Math.round(Math.abs(value) * 360000);
  return [Math.floor(ticks / 360000) + "°", Math.floor(ticks / 6000) % 60 + "′",
    ((ticks % 6000) / 100).toFixed(2) + "″", value < 0 ? negative : positive].join(" ");
}

function Position({ gps }: { gps: Point }) {
  const { latitude: lat, longitude: lon, nearby } = gps;
  if (!gps.present) return (
    <Notice title="No GPS metadata is embedded in the fields we could read.">
      Camera model and time can be present without GPS. Enable location in your camera settings, take a new photo and copy the original by USB. A text watermark alone cannot provide a GPS fix.
    </Notice>
  );
  if (gps.status === "incomplete" || gps.status === "unreadable") return (
    <Notice tone="warn" title={gps.status === "unreadable" ? "GPS section could not be read" : "Incomplete GPS data"}>
      A valid latitude and longitude pair could not be read. Check the original file. No location was assumed.
    </Notice>
  );
  if (gps.redacted) return (
    <Notice title="GPS data present · coordinates withheld">
      This saved record hides the location. Analyse the original file again and view the immediate result.
    </Notice>
  );
  if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)
      || Math.abs(lat) > 90 || Math.abs(lon) > 180) return (
    <Notice tone="warn" title="Incomplete GPS data">The file has GPS tags but no usable coordinate pair.</Notice>
  );
  const zero = lat === 0 && lon === 0;
  return (
    <>
      {zero ? <Notice tone="warn" title="Possible placeholder">Both values are zero. Verify the position before relying on it.</Notice>
       : nearby?.status === "found" ? (
        <div className="rounded-lg border border-emerald/30 bg-emerald/5 p-3">
          <p className="text-xs font-medium text-emerald">Nearby place · estimate</p>
          <p className="mt-1 font-display text-xl font-semibold">{[nearby.name, nearby.region, nearby.country].filter(Boolean).join(", ")}</p>
          <p className="mt-1 text-xs text-muted">About {nearby.distance_km} km from the nearest listed centre. Offline GeoNames lookup. This is not a verified address.</p>
        </div>
       ) : nearby && <p className="text-sm text-muted">{nearby.status === "none" ? "No indexed town or city within 25 km." : "Offline place index unavailable."}</p>}
      {gps.conflict && <Notice tone="warn" title="Location tags disagree">The EXIF and XMP locations differ. The EXIF reading is shown.</Notice>}
      <KV rows={[
        ["Latitude", <Mono key="lat">{lat}</Mono>], ["Longitude", <Mono key="lon">{lon}</Mono>],
        ["DMS coordinates", <Mono key="dms">{dms(lat, "N", "S")} · {dms(lon, "E", "W")}</Mono>],
        ["Coordinate source", gps.source], ["Altitude", gps.altitude_m == null ? null : gps.altitude_m + " m"],
        ["Horizontal error", gps.accuracy_m == null ? null : gps.accuracy_m + " m"],
        ["Camera direction", gps.direction], ["GPS date / time", gps.timestamp],
      ]} />
      {!zero && <div className="space-y-2">
        <p className="text-xs text-muted">Opening a map sends these coordinates to a third party. No map loads automatically.</p>
        <div className="flex flex-wrap gap-4">
          {[["Google Maps", "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(lat + "," + lon)],
            ["OpenStreetMap", "https://www.openstreetmap.org/?mlat=" + lat + "&mlon=" + lon + "#map=16/" + lat + "/" + lon]].map(([name, href]) =>
            <a key={name} className="inline-flex items-center gap-1 text-sm text-cyan hover:underline" href={href} target="_blank" rel="noopener noreferrer">
              <MapPin className="size-4" aria-hidden />Open in {name}<ExternalLink className="size-3.5" aria-hidden />
            </a>)}
        </div>
      </div>}
    </>
  );
}

export function TagList({ title, fields }: { title: string; fields?: Record<string, unknown> }) {
  const items = Object.entries(fields ?? {});
  if (!items.length) return null;
  return <details className="min-w-0 rounded-lg border border-line bg-canvas p-3">
    <summary className="cursor-pointer text-sm font-medium">{title} ({items.length})</summary>
    <dl className="mt-3 space-y-2">
      {items.map(([k, v]) => <div key={k} className="border-t border-line pt-2">
        <dt className="break-all text-xs text-muted">{k}</dt>
        <dd><Mono>{v == null ? "Unavailable" : typeof v === "string" ? v : JSON.stringify(v)}</Mono></dd>
      </div>)}
    </dl>
  </details>;
}

export function PhotoLocation({ gps }: { gps: Point }) {
  return <Panel title="Location (GPS)" className="min-w-0">
    <div className="space-y-4">
      <Position gps={gps} />
      {gps.present && !gps.redacted && <TagList title="GPS tags" fields={gps.raw_tags} />}
      {!gps.redacted && !gps.raw_tags && !!gps.fields?.length && <p className="break-words text-xs text-muted">Available tags · {gps.fields.join(", ")}</p>}
    </div>
  </Panel>;
}
