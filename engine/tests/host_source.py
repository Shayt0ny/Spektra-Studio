#!/usr/bin/env python3
"""Current decoded original and source-neutral wire regression; owned copies."""
import argparse
from pathlib import Path
import shutil
import tempfile

from host_smoke import Host, write_dng_without_preview, write_png
from host_proof import good


def source(host, sid, display="srgb", edge=512, format="rgba8"):
    reply, pixels = good(host, "render_source", {"session": sid, "display": display,
                                               "long_edge": edge, "generation": 19, "format": format})
    image = reply["image"]
    assert reply["generation"] == 19 and reply["source"] == "decoded"
    assert image["format"] == format, "source preview silently reduced precision"
    bpp = 8 if format == "rgba16" else 4
    assert image["row_bytes"] == image["width"] * bpp
    assert len(pixels) == image["width"] * image["height"] * bpp
    assert max(image["width"], image["height"]) <= edge
    assert image["color_space"] == ("sRGB" if display == "srgb" else "Display P3")
    return pixels


def exercise_dng_wb(host, folder, decoder):
    # The fixture is absent from LibRaw's camera table. Its sole ColorMatrix
    # and AsShotNeutral are sufficient for all three WB entry points.
    path = folder / "embedded-matrix.dng"
    write_dng_without_preview(path)
    probe, _ = good(host, "probe", {"path": str(path)})
    assert "as_shot" in probe["metadata"], "embedded DNG calibration ignored"
    for mode in ("compatible16", "headroom"):
        decode = {"raw_mode": mode, "raw_decoder": decoder}
        opened, _ = good(host, "open", {"path": str(path), "decode": decode})
        sid = opened["session"]
        assert opened["metadata"]["as_shot"] == probe["metadata"]["as_shot"]
        before = source(host, sid, format="rgba16")
        pick, _ = good(host, "pick_neutral", {"session": sid, "x": .5, "y": .5})
        assert 2000 <= pick["temperature_k"] <= 50000 and abs(pick["tint"]) <= 150
        changes = []
        for axis, stale in (("temperature_as_shot", {"temperature_k": 9600}), ("tint_as_shot", {"tint": -70})):
            wb = {"mode": "custom", "temperature_k": 4200, "tint": 15, axis: True}
            good(host, "redecode", {"session": sid, "decode": {**decode, "white_balance": wb}})
            changes.append(source(host, sid, format="rgba16"))
            good(host, "redecode", {"session": sid, "decode": {**decode, "white_balance": {**wb, **stale}}})
            assert source(host, sid, format="rgba16") == changes[-1], axis
        assert len({before, *changes}) == 3, "both white balance axes must independently affect the source"
        good(host, "redecode", {"session": sid, "decode": decode})
        assert source(host, sid, format="rgba16") == before
        good(host, "close", {"session": sid})
    print("embedded DNG white balance: probe, neutral pick, separate axes and exact reset passed")


def exercise(host, folder, raw, decoder='auto'):
    hello, _ = good(host, "hello")
    assert {"render_source", "pick_neutral"} <= set(hello["methods"])
    assert {"rgba8", "rgba16"} <= set(hello["source_formats"])
    png = folder / "普通图像.png"
    write_png(str(png), 96, 64)
    opened, _ = good(host, "open", {"path": str(png)})
    sid = opened["session"]
    before = source(host, sid)
    before16 = source(host, sid, format="rgba16")
    assert len(before16) == len(before) * 2
    for a, b, old in zip(before16[0::2], before16[1::2], before):
        assert abs(round((a + 256*b) / 257) - old) <= 1
    h, p = host.call("render_source", {"session":sid,"format":"rgba16f"})
    assert not h["ok"] and not p and h["error"]["code"] == "bad_request"
    legacy, legacy_pixels = good(host,"render_source",{"session":sid,"display":"srgb","long_edge":512})
    assert legacy["image"]["format"] == "rgba8" and legacy_pixels == before
    assert source(host, sid, "display-p3") != before
    good(host, "set_params", {"session": sid, "delta": {"exposure_compensation_ev": 2}})
    assert source(host, sid) == before, "film edits contaminated the original"
    h, p = host.call("pick_neutral", {"session": sid, "x": .5, "y": .5})
    assert not h["ok"] and not p and h["error"]["code"] == "unsupported"
    good(host, "close", {"session": sid})
    exercise_dng_wb(host, folder, decoder)
    if not raw:
        print("decoded source: PNG, display conversion and source/film isolation passed; real RAW not requested")
        return
    owned = folder / ("中性点原图" + raw.suffix)
    shutil.copyfile(raw, owned)
    for mode in ("compatible16", "headroom"):
        decode = {"raw_mode": mode, "raw_decoder": decoder}
        opened, _ = good(host, "open", {"path": str(owned), "decode": decode})
        sid = opened["session"]
        original = source(host, sid)
        original16 = source(host, sid, format="rgba16")
        assert len(original) <= 512 * 512 * 4
        for point in ((-.1,.5), (1.1,.5), (.5,-.1), (.5,1.1)):
            h,p = host.call("pick_neutral", {"session": sid, "x": point[0], "y": point[1]})
            assert not h["ok"] and not p
        found = None
        for y in (.3,.5,.7):
            for x in (.3,.5,.7):
                h,p = host.call("pick_neutral", {"session": sid, "x": x, "y": y})
                if h["ok"]:
                    assert not p
                    found = (x,y,h["result"])
                    break
            if found:
                break
        assert found, f"{mode}: no valid calibrated patch in fixture"
        x,y,wb = found
        # The target illuminant is independent of the current decode WB.
        custom = {**decode, "white_balance": {"mode": "custom", "temperature_k": 4500., "tint": 5.}}
        good(host, "redecode", {"session": sid, "decode": custom})
        changed = source(host, sid)
        assert changed != original, "decoded original did not reflect custom WB"
        assert source(host, sid, format="rgba16") != original16, "16-bit original ignored custom WB"
        cache_before, _ = good(host, "memory_report")
        picked, _ = good(host, "pick_neutral", {"session": sid, "x": x, "y": y})
        assert abs(picked["temperature_k"] - wb["temperature_k"]) / wb["temperature_k"] < .025
        assert abs(picked["tint"] - wb["tint"]) < 2
        assert source(host, sid) == changed, "neutral reference overwrote custom-WB source"
        cache_after, _ = good(host, "memory_report")
        assert cache_before['raw_decode_cache'] == cache_after['raw_decode_cache'], "neutral reference replaced or retained an editor RAW cache"
        # The WB-independent basis also precedes non-invertible RAW tone.
        toned = {**custom, "raw_tone": {"exposure": -.4, "contrast": 12}}
        good(host, "redecode", {"session": sid, "decode": toned})
        tone_before = source(host, sid, format="rgba16")
        picked, _ = good(host, "pick_neutral", {"session": sid, "x": x, "y": y})
        assert abs(picked["temperature_k"] - wb["temperature_k"]) / wb["temperature_k"] < .025
        assert abs(picked["tint"] - wb["tint"]) < 2
        assert source(host, sid, format="rgba16") == tone_before, "neutral reference changed RAW tone pixels"
        good(host, "redecode", {"session": sid, "decode": decode})
        assert source(host, sid) == original, "as-shot restore changed original pixels"
        assert source(host, sid, format="rgba16") == original16, "as-shot restore changed 16-bit original pixels"
        good(host, "close", {"session": sid})
    print("decoded source and neutral picker: PNG, both full RAW decode modes, custom WB, calibration invariance, bounds, source isolation and exact as-shot restoration passed")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", required=True)
    parser.add_argument("--resources", required=True)
    parser.add_argument("--raw", type=Path)
    parser.add_argument("--raw-decoder", choices=("auto", "libraw", "candidate"), default="auto")
    parser.add_argument("--cpu", action="store_true")
    args = parser.parse_args()
    host = Host([args.host,"--resources",args.resources] + (["--cpu"] if args.cpu else []))
    try:
        with tempfile.TemporaryDirectory(prefix="spektralab-source-") as tmp:
            exercise(host,Path(tmp),args.raw,args.raw_decoder)
    finally:
        if host.p.poll() is None:
            good(host,"shutdown")
            host.p.wait(timeout=20)


if __name__ == "__main__":
    main()
