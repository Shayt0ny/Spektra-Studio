#!/usr/bin/env python3
"""Real host proof/export contract; owned fixtures, standard library only."""
import argparse
from pathlib import Path
import struct
import tempfile

from host_smoke import Host, write_png


def good(host, method, params=None):
    header, pixels = host.call(method, params)
    assert header.get("ok"), (method, header)
    return header["result"], pixels


def tiff_pixels(path):
    data = path.read_bytes()
    assert data[:4] == b"II*\x00"
    at = struct.unpack_from("<I", data, 4)[0]
    fields = {}
    for i in range(struct.unpack_from("<H", data, at)[0]):
        tag, typ, count, value = struct.unpack_from("<HHII", data, at + 2 + i * 12)
        fields[tag] = (typ, count, value)
    def values(tag):
        typ,count,value=fields[tag];code={3:'H',4:'I'}[typ];size=struct.calcsize('<'+code)*count
        raw=struct.pack('<I',value)[:size] if size<=4 else data[value:value+size]
        return struct.unpack('<'+code*count,raw)
    assert values(259)==(1,)
    offsets,counts=values(273),values(279)
    assert len(offsets)==len(counts)
    assert all(offset+count<=len(data) for offset,count in zip(offsets,counts))
    return b''.join(data[offset:offset+count] for offset,count in zip(offsets,counts))


def recipe_limits(host, directory, source):
    # Measure the real UTF-8 envelope, including multi-byte characters.
    path = directory / "baseline.recipe"
    good(host, "write_recipe", {"path": str(path), "recipe": {"caption": "胶片"}})
    left = 8 * 1024 * 1024 - path.stat().st_size
    for delta in (-1, 0, 1):
        dest = directory / f"boundary-{delta}.recipe"
        recipe = {"caption": "胶片" + "x" * (left + delta)}
        reply, _ = host.call("write_recipe", {"path": str(dest), "recipe": recipe})
        if delta <= 0:
            assert reply["ok"] and dest.stat().st_size == 8 * 1024 * 1024 + delta
            saved, _ = good(host, "read_recipe", {"path": str(dest)})
            assert saved["sidecar"] == recipe
        else:
            assert not reply["ok"] and reply["error"]["code"] == "bad_request" and not dest.exists(), "unreadable recipe was saved"
    copy = directory / "copy.png"
    reply, _ = host.call("copy_original", {"source_path": str(source), "path": str(copy),
                                         "recipe": {"caption": "胶片" + "x" * left}})
    assert not reply["ok"] and reply["error"]["code"] == "bad_request"
    assert not copy.exists() and not Path(str(copy) + ".spektra-recipe.json").exists()


def check_srgb_tiff(path, fmt, rgba):
    raw = tiff_pixels(path)
    codes = raw if fmt == "tiff8" else bytes((v * 255 + 32767) // 65535 for (v,) in struct.iter_unpack("<H", raw))
    assert codes == bytes(v for i, v in enumerate(rgba) if i % 4 != 3), "proof differs from saved file codes"
    return len(codes)


def exercise_raw(host, directory, source, index):
    """Optional real RAW through live materials, soft proof and saved pixels."""
    params = dict(film_stock="kodak_portra_400", print_stock="kodak_portra_endura", auto_exposure=False,
                  minilab_active=True, grain_active=False, glare_active=False, halation_active=False)
    decode = dict(raw_decoder="libraw", white_balance=dict(mode="custom", temperature_k=4700, tint=8))
    opened, _ = good(host, "open", dict(path=str(source), params=params, decode=decode))
    sid = opened["session"]
    try:
        request = dict(session=sid, params=params, adjustments=dict(exposure=.4, saturation=10),
                       geometry=dict(quarterTurns=1, crop=dict(x=.1, y=.1, width=.8, height=.8)),
                       film_strength=.85, display="srgb", generation=43, stochastic_seed=12345)
        before, _ = good(host, "get_params", dict(session=sid))
        for edge in (96, 192):
            tiles = []
            for stock in [params, dict(params, film_stock="kodak_ektar_100"), dict(params, print_stock="fujifilm_crystal_archive_typeii")]:
                view, pixels = good(host, "render_style_preview", dict(request, params=stock, long_edge=edge))
                assert 0 < max(view["image"]["width"], view["image"]["height"]) <= edge
                tiles.append(pixels)
            assert len(set(tiles)) == 3, f"expected distinct film and paper tiles at {edge}px"
        assert good(host, "get_params", dict(session=sid))[0] == before
        export = dict(request, source_path=str(source), decode=decode, long_edge=512, proof_long_edge=512,
                      color_space="sRGB", format="tiff16")
        proof, pixels = good(host, "render_proof", export)
        dest = directory / f"proof-{index}.tif"
        written, _ = good(host, "export_frame", dict(export, path=str(dest)))
        assert (proof["file_width"], proof["file_height"]) == (written["width"], written["height"])
        samples = check_srgb_tiff(dest, "tiff16", pixels)
        assert samples == written["width"] * written["height"] * 3
        assert good(host, "get_params", dict(session=sid))[0] == before
        print(f"PASS {opened['metadata']['model']} {written['width']}x{written['height']}: "
              f"3 distinct tiles at each of 96/192 px, {samples} matching sRGB display codes", flush=True)
        exercise_raw_cards(host, directory, index, export)
    finally:
        good(host, "close", dict(session=sid))


def exercise_raw_cards(host, directory, index, export):
    """Check both physical formats through the immersive tile, proof and file writer."""
    sid = export["session"]
    for film, kind, aspect, y in [
        ("research_instax_mini", "mini", 54 / 86, 76),
        ("research_polaroid_600_legacy", "polaroid600", 88.9 / 107.95, 96),
    ]:
        params = dict(export["params"], film_stock=film, scan_film=True, minilab_active=False,
                      dir_couplers_active=False, scanner_unsharp_amount=0,
                      scanner_white_correction=False, scanner_black_correction=False)
        good(host, "set_params", dict(session=sid, delta=params))
        stroke = dict(color="gold", tip="paint", width=1.1, points=[[8, y, .8], [40, y+1, .8]])
        adjustments = dict(enabled=False,
            instantFraming={kind: dict(x=.58, y=.45, zoom=1.6, turns=1, flipH=True)},
            instantOutput={kind: dict(border=True, resolution=600, mtf=kind == "polaroid600")},
            instantNotes={kind: dict(allowImage=False, strokes=[stroke])})
        request = dict(session=sid, params=params, adjustments=adjustments, geometry=export["geometry"],
                       film_strength=1.0, display="srgb", stochastic_seed=12345, generation=44)
        tile, _ = good(host, "render_style_preview", dict(request, long_edge=192))
        w, h = tile["image"]["width"], tile["image"]["height"]
        assert 0 < max(w, h) <= 192 and abs(w - aspect * h) <= 1, (kind, w, h)
        dest = directory / f"proof-{index}-{kind}.tif"
        job = dict(export, **request)
        proof, pixels = good(host, "render_proof", job)
        saved, _ = good(host, "export_frame", dict(job, path=str(dest)))
        w, h = saved["width"], saved["height"]
        assert (w, h) == (proof["file_width"], proof["file_height"]) and abs(w - aspect * h) <= 1
        samples = check_srgb_tiff(dest, "tiff16", pixels)
        assert samples == w * h * 3
        print(f"PASS {kind} {w}x{h} with framing and ink, {samples} matching sRGB display codes", flush=True)


def exercise(host, directory):
    source = directory / "source.png"
    write_png(str(source), 96, 64)
    recipe_limits(host, directory, source)
    hello, _ = good(host, "hello")
    assert "render_proof" in hello["methods"]
    spaces = ["sRGB", "display-p3", "prophoto", "adobe-rgb", "rec2020"]
    assert hello["export_spaces"] == spaces
    params = {"auto_exposure": False, "grain_active": False, "halation_active": False, "glare_active": False}
    opened, _ = good(host, "open", {"path": str(source), "params": params})
    sid = opened["session"]
    view = {"session": sid, "tier": "full", "display": "srgb", "generation": 1}
    _, before = good(host, "render_view", view)
    base = {"session": sid, "params": params, "source_path": str(source),
            "adjustments": {"saturation": 24, "exposure": 0.4},
            "geometry": {"quarterTurns": 1, "crop": {"x": 0.1, "y": 0.1, "width": 0.8, "height": 0.8}},
            "long_edge": 53, "proof_long_edge": 128, "display": "srgb", "generation": 42}
    for space in spaces:
        for fmt in ("tiff8", "tiff16"):
            request = {**base, "color_space": space, "format": fmt}
            files_before = set(directory.iterdir())
            proof, rgba = good(host, "render_proof", request)
            assert files_before == set(directory.iterdir()), "proof wrote a file"
            w, h = proof["file_width"], proof["file_height"]
            assert max(w, h) == 53 and proof["generation"] == 42
            assert proof["image"]["width"] == w and proof["image"]["height"] == h
            assert proof["image"]["color_space"] == "sRGB" and len(rgba) == w * h * 4
            assert proof["print_cached"] and proof["stats"]["pixels"] == w * h
            assert not proof["compression_simulated"]
            assert proof["bit_depth"] == (16 if fmt == "tiff16" else 8)
            for key in ("moved_fraction", "outside_fraction", "clipped_fraction"):
                assert 0 <= proof["stats"][key] <= 1
            path = directory / f"{space}-{fmt}.tif"
            written, payload = good(host, "export_frame", {**request, "path": str(path)})
            assert not payload and written["width"] == w and written["height"] == h
            if space == "sRGB":
                check_srgb_tiff(path, fmt, rgba)
            small, thumb = good(host, "render_proof", {**request, "proof_long_edge": 17, "generation": 43})
            assert max(small["image"]["width"], small["image"]["height"]) == 17
            assert small["stats"] == proof["stats"], "statistics used preview-sized pixels"
            assert len(thumb) <= 17 * 17 * 4
    _, after = good(host, "render_view", view)
    assert before == after, "proof/export changed editor film result"
    for bad in ({"proof_long_edge": 0}, {"proof_long_edge": 1.5}, {"proof_long_edge": 4097},
                {"display": "prophoto"}, {"color_space": "unknown"}):
        header, payload = host.call("render_proof", {**base, "format": "png", "color_space": "sRGB", **bad})
        assert not header.get("ok") and not payload
    good(host, "cancel", {"session": sid, "progress_id": "proof-cancelled-before-start"})
    header, payload = host.call("render_proof", {**base, "progress_id": "proof-cancelled-before-start"})
    assert header.get("error", {}).get("code") == "cancelled" and not payload
    private = {**base, "format": "png", "color_space": "sRGB", "proof_long_edge": 13}
    del private["session"]
    small, pixels = good(host, "render_proof", private)
    assert pixels and max(small["image"]["width"], small["image"]["height"]) == 13
    report, _ = good(host, "memory_report")
    assert len(report["persistent"]["sessions"]) == 1, "private proof leaked a session"
    _, restored = good(host, "render_view", view)
    assert restored == before, "private proof lost the suspended editor cache"
    assert hello["tiff_options"] == ["lzw", "preview-page"]
    for compression in ("none", "lzw"):
        path = directory / f"preview-{compression}.tif"
        result, payload = good(host, "export_frame", {**base, "format": "tiff16", "path": str(path),
            "tiff_compression": compression, "embed_preview": True})
        assert not payload
        data = path.read_bytes()
        offset = struct.unpack_from("<I", data, 4)[0]
        for page in range(2):
            assert offset and offset % 2 == 0
            count = struct.unpack_from("<H", data, offset)[0]
            tags = {struct.unpack_from("<HHII", data, offset + 2 + i * 12)[0]:
                    struct.unpack_from("<HHII", data, offset + 2 + i * 12)[3] for i in range(count)}
            assert tags[259] == (5 if compression == "lzw" else 1)
            assert tags[256] == result["width"] and tags[257] == result["height"]
            assert 34675 in tags
            if page == 1: assert tags[254] == 1
            offset = struct.unpack_from("<I", data, offset + 2 + count * 12)[0]
        assert not offset
    for bad in ({"tiff_compression": "zip"}, {"embed_preview": 1}, {"format": "jpeg", "embed_preview": True}):
        result, payload = host.call("export_frame", {**base, "format": "tiff16", "path": str(directory / "invalid.tif"), **bad})
        assert not result.get("ok") and result["error"]["code"] == "bad_request" and not payload
    good(host, "close", {"session": sid})
    print("proof host: five output spaces, 8/16-bit saved-file equality, full-file stats, bounded display payload, cancellation, validation and private-session cleanup passed", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", required=True)
    parser.add_argument("--resources", required=True)
    parser.add_argument("--raw", type=Path, action="append", default=[], help="Optional local RAW fixture, repeat for multiple files")
    args = parser.parse_args()
    host = Host([args.host, "--resources", args.resources])
    try:
        with tempfile.TemporaryDirectory(prefix="spektralab-proof-") as directory:
            exercise(host, Path(directory))
            for i, raw in enumerate(args.raw):
                exercise_raw(host, Path(directory), raw.resolve(strict=True), i)
    finally:
        if host.p.poll() is None:
            try:
                good(host, "shutdown")
            finally:
                host.p.wait(timeout=20)


if __name__ == "__main__":
    main()
