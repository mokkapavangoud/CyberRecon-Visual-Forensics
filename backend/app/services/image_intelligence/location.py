"""Read primary photo coordinates and find nearby places locally, without network calls."""
from __future__ import annotations

import gzip
import math
import re
from bisect import bisect_left, bisect_right
from datetime import date
from functools import lru_cache
from pathlib import Path

from lxml import etree

_XMP = "{http://ns.adobe.com/exif/1.0/}"
_RADIUS_KM = 25


@lru_cache(maxsize=1)
def _places():
    # Only the public reference data is cached, never a user's coordinates.
    with gzip.open(Path(__file__).with_name("places.tsv.gz"), "rt", encoding="utf-8") as f:
        return [(float(lat), float(lon), name, region, country)
                for line in f for lat, lon, name, region, country in [line.rstrip("\n").split("\t")]]


def nearby(lat, lon):
    """Nearest indexed place centre within 25 km. This is not a boundary lookup."""
    try:
        rows = _places()
    except (OSError, EOFError, ValueError):
        return {"status": "unavailable"}
    margin = math.degrees(_RADIUS_KM / 6371.0)
    lo = bisect_left(rows, lat - margin, key=lambda row: row[0])
    hi = bisect_right(rows, lat + margin, key=lambda row: row[0])
    closest, best = None, _RADIUS_KM
    cos_lat = math.cos(math.radians(lat))
    for y, x, name, region, country in rows[lo:hi]:
        h = (math.sin(math.radians(y - lat) / 2) ** 2 +
             cos_lat * math.cos(math.radians(y)) * math.sin(math.radians(x - lon) / 2) ** 2)
        if h > 0.000004:  # Skip points well beyond the 25 km radius.
            continue
        km = 12742 * math.asin(math.sqrt(max(0, h)))
        if km <= best:
            closest = {"status": "found", "name": name, "region": region, "country": country,
                       "distance_km": round(km, 2)}
            best = km
    return closest or {"status": "none"}


def number(value):
    try:
        f = float(value)
        return f if math.isfinite(f) else None
    except (OverflowError, TypeError, ValueError, ZeroDivisionError):
        return None


def text(value):
    if isinstance(value, bytes):
        value = value.decode("ascii", "replace")
    return str(value).strip(" \t\n\r\0").upper() if value is not None else ""


def degrees(dms, ref, axis):
    if not isinstance(dms, (tuple, list)) or len(dms) != 3:
        return None
    ref = text(ref)
    if ref not in tuple(axis):
        return None
    d, m, s = map(number, dms)
    if None in (d, m, s) or d < 0 or not 0 <= m < 60 or not 0 <= s < 60:
        return None
    value = d + m / 60 + s / 3600
    if value > (90 if axis == "NS" else 180):
        return None
    return round(-value if ref in ("S", "W") else value, 7)


def _xmp_angle(value, axis):
    # Adobe GPSCoordinate uses degrees,minutes[,seconds] and a hemisphere.
    s = text(value)
    if not s or len(s) > 64:
        return None
    if s[-1] in tuple(axis):
        parts = [v.strip() for v in s[:-1].split(",")]
        if len(parts) not in (1, 2, 3) or any(not re.fullmatch(r"\d+(?:\.\d+)?", v) for v in parts):
            return None
        return degrees(parts + [0] * (3 - len(parts)), s[-1], axis)
    if re.fullmatch(r"[+-]?\d+(?:\.\d+)?", s):
        f = float(s)
        if abs(f) <= (90 if axis == "NS" else 180):
            return round(f, 7)
    return None


def xmp_gps(packet):
    """Read only EXIF namespace keys in a bounded XMP block. No DTD or external resources."""
    if not packet or len(packet) > 1_048_576:
        return {}
    if isinstance(packet, str):
        packet = packet.encode("utf8", "replace")
    if b"<!DOCTYPE" in packet or b"<!ENTITY" in packet:
        return {}
    try:
        parser = etree.XMLParser(load_dtd=False, no_network=True, resolve_entities=False,
                                 recover=False, huge_tree=False)
        doc = etree.fromstring(packet, parser)
    except (ValueError, TypeError, etree.XMLSyntaxError):
        return {}
    if doc.getroottree().docinfo.doctype:
        return {}
    # Never join coordinates from different RDF descriptions.
    partial = {}
    for node in doc.iter():
        block = {}
        for field in ("GPSLatitude", "GPSLongitude"):
            value = node.get(_XMP + field) or node.findtext(_XMP + field)
            if value:
                block[field] = value[:80]
        if len(block) == 2:
            return block
        if block:
            partial = block
    return partial


def timestamp(tags):
    day, clock = None, None
    try:
        day = date.fromisoformat(text(tags.get("GPSDateStamp")).replace(":", "-")).isoformat()
    except ValueError:
        pass
    t = tags.get("GPSTimeStamp")
    if isinstance(t, (tuple, list)) and len(t) == 3:
        h, m, s = map(number, t)
        if (None not in (h, m, s) and h.is_integer() and m.is_integer()
                and 0 <= h < 24 and 0 <= m < 60 and 0 <= s < 60):
            clock = f"{int(h):02}:{int(m):02}:{int(s):02} UTC"
    return " ".join(v for v in (day, clock) if v) or None


def read_location(tags, packet=None, *, unreadable=False):
    result = {"present": bool(tags) or unreadable, "latitude": None, "longitude": None,
              "altitude_m": None, "timestamp": timestamp(tags), "fields": sorted(tags)[:40],
              "redacted": False, "status": "absent", "source": "EXIF" if tags or unreadable else None}
    lat = degrees(tags.get("GPSLatitude"), tags.get("GPSLatitudeRef"), "NS")
    lon = degrees(tags.get("GPSLongitude"), tags.get("GPSLongitudeRef"), "EW")
    xmp = xmp_gps(packet)
    if xmp:
        result["present"] = True
        result["fields"].extend("XMP " + field for field in xmp)
        xlat = _xmp_angle(xmp.get("GPSLatitude"), "NS")
        xlon = _xmp_angle(xmp.get("GPSLongitude"), "EW")
        if lat is None or lon is None:
            if not tags or None not in (xlat, xlon):
                result["source"] = "XMP"
                lat, lon = xlat, xlon
        elif None not in (xlat, xlon) and (abs(lat - xlat) > 0.00001 or abs(lon - xlon) > 0.00001):
            result["conflict"] = True
    if not result["present"]:
        return result
    if lat is None or lon is None:
        result["status"] = "unreadable" if unreadable else "incomplete"
        return result
    result.update(latitude=lat, longitude=lon, status="valid")
    if lat == 0 and lon == 0:
        result["status"] = "zero_pair"
    else:
        result["nearby"] = nearby(lat, lon)
    if result["source"] == "EXIF":
        alt = number(tags.get("GPSAltitude"))
        ref = tags.get("GPSAltitudeRef")
        if alt is not None and alt >= 0 and ref in (0, 1, b"\0", b"\1"):
            result["altitude_m"] = round(-alt if ref in (1, b"\1") else alt, 2)
        error = number(tags.get("GPSHPositioningError"))
        if error is not None and error >= 0:
            result["accuracy_m"] = round(error, 2)
        bearing = number(tags.get("GPSImgDirection"))
        if bearing is not None and 0 <= bearing < 360:
            kind = {"T": "true", "M": "magnetic"}.get(text(tags.get("GPSImgDirectionRef")), "unspecified")
            result["direction"] = f"{bearing:.2f}° ({kind})"
    return result
