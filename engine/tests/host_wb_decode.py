"""Synthetic grey cards for both LibRaw decode scales, independent of private RAWs."""
from fractions import Fraction
from pathlib import Path
import struct
import subprocess
import sys
import tempfile

from host_smoke import write_dng_without_preview

D65_XYZ = (.3127 / .3290, 1, (1 - .3127 - .3290) / .3290)
D65_WB = (6503.707, 9.770)  # Robertson temperature and tint of the same white
IDENTITY = (1, 0, 0, 0, 1, 0, 0, 0, 1)
UNITY = (1, 1, 1)
CC = (75/128, 0, 0, 0, 1, 0, 0, 0, 74/128)
AB = (1.25, 1, .8)
# The standard controls use sRGB primaries as a synthetic camera.
CM = (3.2404542, -1.5371385, -.4985314, -.9692660, 1.8760108, .0415560,
      .0556434, -.2040259, 1.0572252)
# Published camera 0 metadata, not a photograph. See L1daye/Thyme108-RAW
# 76725d8, ThymeDngWriter.java, tags 50721-50724. PR #9 supplies the shot neutral.
MI_D65 = tuple(v / 128 for v in (94, -16, -11, -35, 142, 18, -2, 28, 52))
MI_A = tuple(v / 128 for v in (142, -47, 0, -47, 158, 61, -1, 14, 98))
MI_MODEL = "M2102J2SC"


def multiply(matrix, v):
    return [sum(matrix[3*r+c] * v[c] for c in range(3)) for r in range(3)]


def rationals(values, signed=True):
    fmt = "<ii" if signed else "<II"
    fractions = (Fraction(v).limit_denominator(1_000_000) for v in values)
    return (10 if signed else 5, len(values),
            b"".join(struct.pack(fmt, f.numerator, f.denominator) for f in fractions))


def write_card(path, *, cm=CM, warm=CM, cc=CC, warm_cc=IDENTITY, ab=UNITY,
               model=None, brand="Xiaomi", reference=False, neutral=None,
               reverse=False, w=128, h=96):
    tags = {50721: rationals(cm), 50722: rationals(warm), 50723: rationals(cc),
            50724: rationals(warm_cc), 50779: (3, 1, struct.pack("<H", 17))}
    if reverse:
        tags[50778] = tags[50779]
        tags[50779] = (3, 1, struct.pack("<H", 21))
        tags[50721], tags[50722] = tags[50722], tags[50721]
        tags[50723], tags[50724] = tags[50724], tags[50723]
    if model:
        for key, text in [(271, "Xiaomi"), (272, model), (50708, model + "-Xiaomi-" + brand)]:
            data = text.encode("ascii") + b"\0"
            tags[key] = (2, len(data), data)
    if ab != UNITY:
        tags[50727] = rationals(ab, signed=False)
    if neutral is None:
        rgb = multiply(cm, D65_XYZ)
        if not reference:
            rgb = [a*b for a, b in zip(ab, multiply(cc, rgb))]
        neutral = [v / rgb[1] for v in rgb]
    tags[50728] = rationals(neutral, signed=False)
    r, g, b = (round(v * 14000) for v in neutral)
    rows = (struct.pack("<HH", r, g) * (w//2) + struct.pack("<HH", g, b) * (w//2))
    write_dng_without_preview(path, w, h, extra_tags=tags, pixels=rows * (h//2))


def run(exe, folder):
    args = [str(exe)]
    def add(name, wb=D65_WB, **kwargs):
        path = folder / (name + ".dng")
        write_card(path, **kwargs)
        args.extend([path.name, str(wb[0]), str(wb[1])])

    for name, cc, ab in [("identity", IDENTITY, UNITY), ("cc", CC, UNITY),
                         ("ab", IDENTITY, AB), ("cc-ab", CC, AB)]:
        add(name, cc=cc, warm_cc=cc, ab=ab)

    mi = dict(cm=MI_D65, warm=MI_A, model=MI_MODEL)
    add("mi10s-daylight", **mi, reference=True)
    add("mi10s-reported", (5332.648, 3.435), **mi, neutral=(540/1024, 1, 610/1024))
    # Other affected main-camera tags from public DNGs. Test D65,
    # shot-neutral interpolation, and the distinct brand suffixes.
    for model, brand, day, a, red, blue, shot, wb in [
        ("Mi Note 10", "Xiaomi", (97,-17,-12,-43,150,17,-6,30,54), (146,-49,-6,-55,168,57,-3,15,102),
         73, 74, (528,627), (5627.639,7.402)),
        ("MI 9", "Xiaomi", (200,-95,-31,-124,240,5,5,-17,89), (323,-224,-57,-137,279,-1,7,-17,151),
         70, 76, (542,522), (4403.061,10.166)),
        ("Redmi K30 Pro", "Redmi", (95,-17,-13,-50,157,17,-10,32,58), (139,-48,-11,-62,177,54,-4,16,101),
         71, 82, (548,587), (4675.911,-1.020)),
        ("M2010J19CG", "POCO", (86,2,-15,-57,175,6,-27,73,42), (117,-10,-21,-72,199,21,-17,47,78),
         76, 81, (565,663), (5264.520,24.603)),
    ]:
        profile = dict(model=model, brand=brand, cm=tuple(v/128 for v in day),
                       warm=tuple(v/128 for v in a), cc=(red/128,0,0,0,1,0,0,0,blue/128))
        add(model + "-daylight", **profile, reference=True)
        add(model + "-reported", wb, **profile, neutral=(shot[0]/1024, 1, shot[1]/1024))
    # Unseen model, new matrices and scales, in both illuminant orders.
    unseen = dict(cm=(95/128, *MI_D65[1:]), warm=(*MI_A[:-1], 97/128),
                  cc=(77/128, *CC[1:-1], 72/128), model="Synthetic camera")
    for reverse in (False, True):
        add(f"unseen-{reverse}", **unseen, reverse=reverse, reference=True)
        add(f"unseen-standard-{reverse}", **unseen, reverse=reverse)
    # A compliant file can have exactly the same model and calibration.
    add("mi10s-standard", **mi)
    add("non-xiaomi", cm=MI_D65, warm=MI_A)
    add("cross-channel", **mi, cc=(CC[0], 1/128, *CC[2:]))
    add("other-model", cm=MI_D65, warm=MI_A, model=MI_MODEL + "X")
    add("other-profile", model=MI_MODEL)
    add("other-calibration", **mi, cc=(73/128, *CC[1:]))
    add("other-balance", **mi, ab=AB)
    return subprocess.run(args, cwd=folder, check=False).returncode


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="spk-wb-") as tmp:
        sys.exit(run(Path(sys.argv[1]).resolve(), Path(tmp)))
