"""Test-only colour QA for the native 65^3 density -> XYZ experiment.

Requires the independent oracle environment's numpy/colour, never shipped.
Thresholds screen this finite fixture set; passing is not universal parity.
"""
import argparse
import json
import sys
from pathlib import Path
import numpy as np
import colour

parser = argparse.ArgumentParser()
parser.add_argument('directory', type=Path)
args = parser.parse_args()
report = json.loads((args.directory / 'native-report.json').read_text())
w, h = report['width'], report['height']
space = colour.RGB_COLOURSPACES['sRGB']
passed = True
for row in report['rows']:
    name = row['case']
    exact = np.fromfile(args.directory / (name + '-exact.f64'), dtype='<f8').reshape(h, w, 3)
    approx = np.fromfile(args.directory / (name + '-lut.f64'), dtype='<f8').reshape(h, w, 3)
    assert np.isfinite(exact).all() and np.isfinite(approx).all()
    # Compare the final visible sRGB result, retaining a separate unbounded
    # linear residual so clipping cannot hide large underlying errors.
    def lab(rgb):
        return colour.XYZ_to_Lab(np.clip(rgb, 0, 1) @ space.matrix_RGB_to_XYZ.T, space.whitepoint)
    delta = colour.delta_E(lab(exact), lab(approx), method='CIE 2000')
    encode = lambda rgb: colour.cctf_encoding(np.clip(rgb, 0, 1), function='sRGB')
    codes = np.abs(np.rint(encode(exact) * 65535) - np.rint(encode(approx) * 65535))
    row.update(de00_mean=float(delta.mean()), de00_p99=float(np.percentile(delta, 99)),
               de00_max=float(delta.max()), ramp_de00_max=float(delta[-16:-1].max()),
               max_linear_error=float(np.abs(exact - approx).max()),
               codes16_p99=float(np.percentile(codes, 99)), codes16_max=int(codes.max()),
               warm_print_speedup=row['exact_print_ms'] / (row['lookup_ms'] + row['remainder_ms']))
    row['quality_passed'] = row['de00_mean'] <= .1 and row['de00_p99'] <= .5 and row['de00_max'] <= 1 and row['ramp_de00_max'] <= .15
    passed = passed and row['quality_passed']
    print(json.dumps(row), flush=True)
report.update(quality_passed=passed, production_enabled=False,
              limits=dict(de00_mean=.1, de00_p99=.5, de00_max=1, ramp_de00_max=.15),
              scope='synthetic bounded negative densities; fixed glare; unchanged native gamut/spatial/output stages')
(args.directory / 'quality-report.json').write_text(json.dumps(report, indent=2))
print(json.dumps(dict(quality_passed=passed, production_enabled=False)), flush=True)
sys.exit(0 if passed else 1)
