"""Regression coverage for undefined EXIF and GPS measurements on phone JPEGs."""
import io
import json

import piexif
import pytest

from app.services.image_intelligence.metadata_values import safe_numbers
from .test_image_intelligence import _pixels, make_exif


def test_image_nonfinite_safety():
    assert safe_numbers({"v": (0, -1.2, None, float("nan"), float("inf"), -float("inf"))}) == {
        "v": [0, -1.2, None, None, None, None]
    }


@pytest.mark.parametrize("tag", ["GPSAltitude", "SubjectDistance", "ExposureTime", "GPSLatitude"])
async def test_image_with_undefined_measurement(client, tag):
    fields = piexif.load(make_exif())
    if tag == "GPSLatitude":
        fields["GPS"][piexif.GPSIFD.GPSLatitude] = ((0, 0), (0, 1), (0, 1))
    elif tag == "GPSAltitude":
        fields["GPS"][piexif.GPSIFD.GPSAltitude] = (0, 0)
    else:
        fields["Exif"][getattr(piexif.ExifIFD, tag)] = (0, 0)
    buf = io.BytesIO()
    _pixels().save(buf, "JPEG", exif=piexif.dump(fields))
    r = await client.post("/api/images/analyze", files={"file": ("phone.jpg", buf.getvalue(), "image/jpeg")})
    assert r.status_code == 200, r.text
    body = r.json()
    json.dumps(body, allow_nan=False)
    md = body["live_result"]["metadata"]
    assert md["exif"]["camera"]["Model"] == "X100"
    gps = md["gps"]
    if tag == "GPSLatitude":
        assert gps["status"] == "incomplete" and gps["latitude"] is None and gps["longitude"] is None
    else:
        assert gps["latitude"] == pytest.approx(12.582222, abs=0.00001)
        assert gps["longitude"] == pytest.approx(77.583333, abs=0.00001)
    if tag == "GPSAltitude":
        assert gps["altitude_m"] is None
    if tag in ("SubjectDistance", "ExposureTime"):
        assert md["exif"]["fields"][tag] is None
    history = await client.get("/api/assessments/" + body["assessment"]["id"])
    assert history.status_code == 200
    assert history.json()["result"]["metadata"]["gps"]["latitude"] is None


async def test_image_legacy_nan_never_reaches_history_response(client, app):
    from app.models.entities import Assessment
    from .test_image_intelligence import make_jpeg

    response = await client.post("/api/images/analyze", files={"file": ("phone.jpg", make_jpeg(), "image/jpeg")})
    aid = response.json()["assessment"]["id"]
    db = app.state.cr.db
    with db.session() as s:
        row = s.get(Assessment, aid).results[0]
        row.data = {**row.data, "old_measurement": float("nan")}
    history = await client.get("/api/assessments/" + aid)
    assert history.status_code == 200
    assert history.json()["result"]["old_measurement"] is None
