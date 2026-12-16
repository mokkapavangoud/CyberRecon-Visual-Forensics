from app.services.image_intelligence.location import read_location, nearby
from app.services.image_intelligence.analyzer import redact_for_storage
from app.services.image_intelligence.inspector import extract_gps
from PIL import Image
import pytest

TAGS = dict(GPSLatitude=(17,23,2.58), GPSLatitudeRef="N", GPSLongitude=(78,27,22.896), GPSLongitudeRef="E")
XMP = b'<r xmlns:e="http://ns.adobe.com/exif/1.0/" e:GPSLatitude="17,23.043N" e:GPSLongitude="78,27.3816E"/>'

def test_local_place():
    gps = read_location(dict(TAGS, GPSDateStamp="2026:12:15", GPSTimeStamp=(8,4,3), GPSAltitude=12, GPSAltitudeRef=1, GPSHPositioningError=8))
    assert (gps["latitude"], gps["longitude"]) == (17.38405,78.45636)
    assert gps["nearby"]["name"] == "Hyderabad" and gps["nearby"]["region"] == "Telangana"
    assert gps["timestamp"] == "2026-12-15 08:04:03 UTC" and gps["altitude_m"] == -12 and gps["accuracy_m"] == 8
    assert nearby(1,-1)["status"] == "none"

def test_west_south():
    gps = read_location(dict(TAGS, GPSLatitudeRef=b"S", GPSLongitudeRef=b"W"))
    assert (gps["latitude"], gps["longitude"]) == (-17.38405,-78.45636)

@pytest.mark.parametrize("changes", [dict(GPSLatitudeRef=None),dict(GPSLongitudeRef="N"),dict(GPSLatitude=(17,61,5)),
    dict(GPSLatitude=(91,0,0)),dict(GPSLongitude=(180,0,1)),dict(GPSLatitude=(0,float("nan"),0))])
def test_invalid_pair(changes):
    gps = read_location({**TAGS,**changes})
    assert gps["latitude"] is gps["longitude"] is None and gps["status"]=="incomplete"

def test_xmp():
    im = Image.new("RGB", (1,1))
    im.info["xmp"] = XMP
    gps = extract_gps(im)
    assert gps["nearby"]["name"] == "Hyderabad" and gps["source"] == "XMP"
    assert not read_location({},b"<!DOCTYPE r>"+XMP)["present"]
    assert not read_location({},b"<broken")["present"]
    assert read_location(TAGS,XMP.replace(b"17,",b"12,"))["conflict"]

def test_privacy():
    gps=read_location(TAGS)
    gps["raw_tags"]=TAGS
    data={"metadata":{"gps":gps}}
    copy=redact_for_storage(data,persist_gps=False)
    assert not any(s in str(copy) for s in ("Hyderabad","Telangana","17.38405","raw_tags","nearby"))
    assert data["metadata"]["gps"]["raw_tags"] == TAGS
    assert read_location(dict(TAGS,GPSLatitude=(0,0,0),GPSLongitude=(0,0,0)))["status"]=="zero_pair"
