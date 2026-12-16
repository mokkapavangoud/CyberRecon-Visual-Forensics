"""The camera may name a multi-picture JPEG .jpg. Use only its primary picture."""
import hashlib
import io
import json

from PIL import Image
import piexif
import pytest

from app.services.image_intelligence.inspector import inspect_image, ImageValidationError
from app.services.image_intelligence.sanitizer import sanitize_image
from .test_image_intelligence import make_exif, _pixels, LIMITS


def make_mpo(gps=True, invalid_altitude=False):
    meta = piexif.load(make_exif(gps=gps))
    if invalid_altitude:
        meta["GPS"][piexif.GPSIFD.GPSAltitude] = (0, 0)
    extra = _pixels(12, 16)
    extra.encoderinfo = {"exif": make_exif(gps=True)}
    buf = io.BytesIO()
    _pixels().save(buf, "MPO", save_all=True, append_images=[extra], exif=piexif.dump(meta))
    return buf.getvalue()


@pytest.mark.parametrize("name", ["cyberpic.jpg", "PHONE.JPEG", "two.mpo"])
async def test_image_mpo_api(client, name):
    data = make_mpo(invalid_altitude=True)
    response = await client.post("/api/images/analyze", files={"file": (name, data, "image/jpeg")})
    assert response.status_code == 200, response.text
    body = response.json()
    json.dumps(body, allow_nan=False)
    live = body["live_result"]
    f = live["file"]
    assert f["detected_format"] == "MPO" and f["extension_matches_content"]
    assert f["frames"] == 2 and not f["animated"]
    assert (f["width"],f["height"]) == (64,48) and f["picture_number"] == 1
    assert f["sha256"] == hashlib.sha256(data).hexdigest()
    assert live["metadata"]["exif"]["camera"]["Model"] == "X100"
    gps = live["metadata"]["gps"]
    assert gps["latitude"] == pytest.approx(12.582222,abs=1e-5)
    assert gps["longitude"] == pytest.approx(77.583333,abs=1e-5)
    assert gps["altitude_m"] is None
    stored = body["assessment"]["result"]["metadata"]["gps"]
    assert stored["redacted"] and stored["latitude"] is None and "nearby" not in stored


def test_image_mpo_ignore_gps_in_secondary():
    data = make_mpo(gps=False)
    with Image.open(io.BytesIO(data)) as container:
        container.seek(1)
        assert container.getexif().get_ifd(34853).get(2)
    r = inspect_image(data, "two.jpg", **LIMITS)
    assert not r["metadata"]["gps"]["present"]


def test_image_mpo_preserve_file_and_enforce_limits():
    data = make_mpo()
    with pytest.raises(ImageValidationError) as ex:
        sanitize_image(data, "two.jpg", **LIMITS)
    assert ex.value.code == "mpo_sanitize_unsupported"
    for key,code in [("max_pixels","image_too_large"),("max_bytes","file_too_large")]:
        with pytest.raises(ImageValidationError) as ex:
            inspect_image(data, "two.jpg", **{**LIMITS, key:100})
        assert ex.value.code == code
