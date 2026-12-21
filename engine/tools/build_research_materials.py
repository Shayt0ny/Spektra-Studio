#!/usr/bin/env python3
"""Offline, standard-library-only builder for explicitly provisional materials.

Never run by the app or ordinary builds. Coarse chart readings are in physical
axis units below; interpolation is linear, not a fitted claim of extra precision.
No existing resource is written. See resources_research/NOTICE.md.
"""
from pathlib import Path
import bisect
import json
import math
from materials_ortho_velvia_delta import append_materials

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'engine/resources_research'
WL = list(range(380, 781, 5))


def sample(points, x):
    i = bisect.bisect_right([p[0] for p in points], x)
    if i == 0: return points[0][1]
    if i == len(points): return points[-1][1]
    a, b = points[i-1], points[i]
    return a[1] + (b[1]-a[1])*(x-a[0])/(b[0]-a[0])


def rows(curves, axis):
    return [[round(sample(c, x), 8) for c in curves] for x in axis]


def demix_reflection(dc, dyes):
    # H-D plots report filter-channel densities, not dye concentrations. Feeding
    # them straight into overlapping dye spectra would count cross-talk twice.
    # A narrow-band 640/550/440 nm densitometer is a DECLARED approximation.
    matrix=[list(dyes[WL.index(w)])+[float(i==j) for j in range(3)] for i,w in enumerate([640,550,440])]
    for c in range(3):
        scale=matrix[c][c]
        assert abs(scale)>1e-5
        matrix[c]=[v/scale for v in matrix[c]]
        for r in range(3):
            if r==c:continue
            factor=matrix[r][c];matrix[r]=[a-factor*b for a,b in zip(matrix[r],matrix[c])]
    inverse=[r[3:] for r in matrix]
    minimum=[min(r[c] for r in dc) for c in range(3)]
    return [[max(0,sum(inverse[c][j]*(r[j]-minimum[j]) for j in range(3))) for c in range(3)] for r in dc]


# Coarse readings of the manufacturer charts. Accuracy is limited by the
# plotted line width: approximately 0.05 D, 5-10 nm, 0.1 log sensitivity.
DX_CURVE = [(-3,.22),(-2.8,.25),(-2.6,.30),(-2.4,.39),(-2.2,.51),(-2,.64),
            (-1.8,.77),(-1.6,.90),(-1.4,1.03),(-1.2,1.16),(-1,1.29),(-.8,1.42),(-.6,1.55),(-.4,1.68)]
DX_SENS = [(380,2),(400,2),(425,2.08),(450,1.99),(475,1.78),(500,1.56),
           (525,1.59),(550,1.69),(575,1.66),(600,1.58),(625,1.59),(635,1.48),(645,.9),(655,.1),(670,-.9)]
PH_X = [0,.25,.5,.75,1,1.25,1.5,1.75,2,2.1,2.4,2.7,3]
PH_CURVES = [list(zip(PH_X,c)) for c in [
    [.50,.50,.51,.56,.64,.80,1.10,1.45,1.78,1.91,2.10,2.18,2.23],
    [.50,.51,.52,.58,.69,.91,1.30,1.65,2.06,2.21,2.52,2.67,2.80],
    [.90,.90,.91,.94,1.02,1.17,1.47,1.79,2.17,2.27,2.42,2.50,2.55]]]
PH_SENS = [
    [(550,0),(570,.7),(590,1.5),(610,1.65),(630,1.9),(650,2.5),(665,2.9),(675,3.6),(685,3.6),(690,2.7),(700,1.2),(725,.5),(750,.1),(760,0)],
    [(450,0),(465,.1),(475,.9),(490,1.7),(510,1.95),(525,2.6),(540,3.25),(550,4),(555,3.2),(560,1.7),(575,.9),(590,.1),(600,0)],
    [(360,0),(375,.5),(385,1.8),(400,2.3),(410,2.4),(430,2.2),(440,2.05),(450,2.1),(465,2),(480,1.7),(490,.8),(505,.4),(520,0)]]
MAX_DYES = [
    [(380,.15),(400,.13),(430,.03),(460,.03),(500,.05),(540,.18),(580,.52),(610,.88),(650,1),(675,.91),(700,.52),(730,.24),(750,.12),(780,.03)],
    [(380,.23),(400,.15),(430,.12),(460,.22),(500,.65),(530,.98),(550,.97),(575,.62),(600,.27),(625,.10),(650,.04),(700,.01),(780,0)],
    [(380,.65),(400,.85),(430,1),(450,.88),(475,.45),(500,.15),(525,.06),(550,.04),(600,.02),(650,.01),(780,0)]]
MAX_SENS = [
    [(600,0),(615,.04),(635,.22),(650,.38),(675,.53),(690,.57),(700,.6),(705,.57),(710,.40),(720,.25),(730,.17)],
    [(490,.16),(500,.4),(510,.52),(525,.57),(540,1.07),(550,.9),(560,.57),(575,.12),(590,0)],
    [(400,.15),(415,.5),(450,.58),(460,.65),(475,.95),(485,1.2),(490,1.08),(500,.5),(510,.15),(520,0)]]
IX_CURVES = [
    [(-3.5,2.35),(-3.2,2.33),(-3,2.27),(-2.8,2.12),(-2.6,1.8),(-2.4,1.36),(-2.2,.88),(-2,.55),(-1.8,.33),(-1.6,.23),(-1.4,.20),(-.75,.20)],
    [(-3.5,2.32),(-3.2,2.30),(-3,2.24),(-2.8,2.08),(-2.6,1.77),(-2.4,1.35),(-2.2,.87),(-2,.54),(-1.8,.33),(-1.6,.23),(-1.4,.20),(-.75,.20)],
    [(-3.5,2.12),(-3.2,2.11),(-3,2.06),(-2.8,1.95),(-2.6,1.70),(-2.4,1.33),(-2.2,.86),(-2,.54),(-1.8,.33),(-1.6,.23),(-1.4,.20),(-.75,.20)]]
IX_SENS = [
    [(575,-1.8),(590,-1.0),(610,-.25),(625,.25),(640,.50),(650,.55),(660,.4),(670,-.2),(680,-1.4)],
    [(490,-1.8),(500,-1.2),(515,-.5),(530,-.1),(550,.3),(565,.5),(575,.1),(585,-1),(595,-1.8)],
    [(385,-1.9),(400,-.7),(415,-.15),(435,-.05),(450,-.1),(465,0),(475,.1),(485,-.2),(495,-1.2),(510,-2.2)]]
IX_DYES = [
    # AF3-076E p.3, section 11, Spectral dye density curves. C/M/Y order.
    # C is drawn about 480-710 nm and Y about 385-560 nm. Outside those
    # intervals the points are explicit endpoint/tail assumptions, not readings.
    [(380,.17),(400,.17),(450,.18),(480,.18),(500,.19),(525,.24),(550,.36),(575,.53),(600,.76),(625,.92),(640,.99),(645,1),(660,.88),(680,.53),(700,.26),(710,.18),(780,0)],
    [(380,.26),(400,.29),(440,.35),(470,.5),(500,.73),(530,.94),(550,1),(570,.84),(590,.56),(610,.29),(630,.18),(700,.17),(780,.17)],
    [(380,.32),(385,.32),(400,.53),(410,.73),(420,.87),(430,.94),(440,.98),(450,1),(460,.99),(470,.97),(475,.95),(480,.92),(490,.82),(500,.69),(510,.53),(520,.40),(530,.29),(540,.23),(550,.20),(560,.18),(580,.17),(700,.17),(780,.17)]]
PO_X = [-3,-2.75,-2.5,-2.25,-2,-1.8,-1.6,-1.4,-1.2,-1,-.75,-.5,-.25,0]
PO_CURVES = [list(zip(PO_X,c)) for c in [
    [1.8,1.81,1.79,1.69,1.43,1.12,.76,.46,.29,.21,.17,.16,.15,.13],
    [1.95,1.95,1.91,1.79,1.46,1.10,.73,.44,.28,.20,.17,.16,.15,.14],
    [1.76,1.76,1.76,1.68,1.46,1.12,.73,.42,.25,.16,.12,.12,.11,.11]]]
PO_SENS = [
    [(590,.2),(610,.9),(630,1.6),(645,1.95),(650,2.03),(660,1.6),(670,.5)],
    [(490,.1),(500,.8),(515,1.5),(530,1.66),(550,1.72),(570,1.88),(580,1.2),(590,.5)],
    [(380,1.4),(400,1.8),(410,1.35),(425,1.85),(435,1.9),(450,1.75),(470,1.75),(480,1.4),(490,1.3),(500,.8),(510,.45)]]

SOURCES = {
 'ortho80': ('https://www.ilfordphoto.com/amfile/file/download/file/1948/product/1650/', 'October 2019 pp.1/3; ID-11 stock 20 C 8 min, G .62; original PDF archived by 125px'),
 'velvia50': ('https://asset.fujifilm.com/www/us/files/2020-03/742f83fe2440fce58fbcc08f7370a7e6/AF3-0221E2Velvia50PIB.pdf', 'AF3-0221E2, March 2007 p.8; daylight, E-6/CR-56, Status A'),
 'delta3200': ('https://ilford.co.jp/photo/wp-content/uploads/2023/02/TDS_DELTA3200.pdf', 'November 2018 pp.1/5; DD-X 1+4 20 C plotted 9 min curve, not EI-3200 9.5 min'),
 'doublex': ('https://www.kodak.com/content/products-brochures/Film/DOUBLEX-Technical-Data-EN.pdf', 'H-1-5222, March 2022, pp.2-3; D-96 21 C, 6.5 min gamma .66'),
 'phoenix': ('https://www.harmanphoto.co.uk/amfile/file/download/file/1963/product/2143/', 'September 2024 first-generation Phoenix 200, pp.2-3; C-41'),
 'maxima': ('https://asset.fujifilm.com/www/co/files/2020-02/3c52ca90ea2aa254be14e75e06544dfd/Fujicolor_Crystal_Archive_Professional_Paper_Maxima_0419.pdf', 'AF3-0252E2, April 2019, pp.3-4; spectral curves and printer-specific density targets'),
 'instax': ('https://asset.fujifilm.com/www/ph/files/2020-12/5cc03b7f067001e7045d7c6d0f3070df/instax_mini_datasheet.pdf', 'Historical instax mini data sheet, p.3; 5500 K, 1/100 s, 25 C, read at 24 h'),
 'polaroid': ('https://125px.com/docs/film/polaroid/600plfds.pdf', 'Polaroid Corporation T-600 Film Family, pre-2008, pp.2/4; 21 C, approximately 3 min; archive mirror'),
}


def sensitivity(curves, linear=False):
    result=[]
    for w in WL:
        row=[]
        for curve in curves:
            v=sample(curve,w) if curve[0][0] <= w <= curve[-1][0] else (-10 if not linear else 1e-10)
            row.append(math.log10(max(v,1e-10)) if linear else v)
        result.append(row)
    return result


def profile(sid,name,source,curves,anchor,sens,dyes,base,stage='filming',mono=False,positive=False,notes=None,proxy=None):
    # Film shoulder beyond the published Double-X chart is explicitly an assumption.
    axis=[-6+i*12/255 for i in range(256)]
    dc=rows(curves,[x+anchor for x in axis]);mins=[min(r[c] for r in dc) for c in range(3)]
    if positive:
        dc=demix_reflection(dc,dyes);mins=[0]*3
    data={'wavelengths':WL,'log_sensitivity':sens,'channel_density':dyes,'base_density':base,
          'log_exposure':axis,'density_curves':dc}
    if stage=='printing':
        models=json.loads((OUT/'paper_models.json').read_text())
        data['density_curves_model']=models[sid]['model']
    if stage=='filming': data['density_curves_layers']=[[[max(0,r[c]-mins[c])/3 for c in range(3)] for _ in range(3)] for r in dc]
    target='ilford_multigrade_iv_rc' if mono else 'kodak_portra_endura'
    doc={'metadata':{'version':'research-2026-11-03','status':'test-unofficial','created_by':'Shayt0ny','datasource':SOURCES[source][1],
          'source_url':SOURCES[source][0],'license':'CC BY-SA 4.0' if proxy else 'CC0-1.0 (new numerical chart readings; source documents retain their copyright)',
          'limitations':notes,'proxy':proxy,'reading_precision':'approx. 0.05 density, 5-10 nm and 0.1 log sensitivity; not instrument measurements',
          'curve_anchor':anchor,'tails':'constant endpoints outside chart range; not measured latitude',
          'grain':'equal thirds sublayer decomposition is assumed; no stock-specific spatial grain calibration'},
         'info':{'stock':sid,'name':name,'type':'positive' if positive else 'negative','support':'paper' if stage=='printing' else 'film',
           'stage':stage,'use':'cine' if source=='doublex' else 'still','antihalation':'weak','target_print':target,
           'channel_model':'bw' if mono else 'color','reference_illuminant':'D55','viewing_illuminant':'D50'},'data':data}
    if proxy:
        doc['metadata']['original_proxy_metadata']=json.loads((ROOT/'engine/resources/profiles'/f"{proxy['stock']}.json").read_text())['metadata']
        doc['metadata']['attribution']='Derived in part from spektrafilm profile data, Copyright (c) 2026 Andrea Volpato, CC BY-SA 4.0. Changes: named proxy arrays combined with new provisional chart readings; no upstream file altered.'
        doc['metadata']['upstream']='https://github.com/andreavolpato/spektrafilm'
        doc['metadata']['license_url']='https://creativecommons.org/licenses/by-sa/4.0/'
    if positive:
        doc['metadata']['density_demixing']='ASSUMED narrow-band 640/550/440 nm densitometer; H-D densities demixed into nonnegative dye concentrations, avoiding double-counted spectral overlap. Not a measured Status A instrument fit.'
    sources=OUT/'sources.json'
    if sources.exists():doc['metadata']['source_document_sha256']=json.loads(sources.read_text())[source]['sha256']
    (OUT/'profiles'/f'{sid}.json').write_text(json.dumps(doc,separators=(',',':'),allow_nan=True)+'\n')
    return {'id':sid,'name':name,'stage':stage,'use':doc['info']['use'],'type':doc['info']['type'],
            'targetPrint':target,'monochrome':mono,'hasPreviewLUT':False,'pairedFilm':None,'cover':None,'research':True,
            'researchNotes':notes,'sourceURL':SOURCES[source][0],'createdBy':'Shayt0ny'}


def instant_colour_provenance(doc, source):
    """Record the limited evidence behind the two effective reflection studies."""
    doc['info']['support']='integral_reflection'
    doc['metadata']['dye_colour_provenance']={
        'source_url':SOURCES['instax'][0],
        'source_document_sha256':json.loads((OUT/'sources.json').read_text())['instax']['sha256'],
        'page':3,'section':'11. Spectral dye density curves',
        'ordinate':'Spectral Reflection Density','channel_order':['cyan','magenta','yellow'],
        'reading_precision':'coarse printed-chart readings, approximately 0.05 D and 5-10 nm; not measured samples',
        'drawn_support_nm':{'cyan':[480,710],'magenta':[440,630],'yellow':[385,560]},
        'revision':'2026-11-03 C/Y trace correction; M retained at prior coarse chart precision',
        'outside_drawn_support':'assumed spectral tails/endpoint holds, not manufacturer measurements',
        'polaroid_proxy':source=='polaroid',
        'not_recovered':['Polaroid dye spectra','paper-white reflectance spectrum','colourimetric calibration','manufacturer densitometer band integrals']}
    doc['metadata']['base_density_assumption']='Flat neutral effective base density: 0.20 for Instax mini, 0.13 for T-600. Not a measured paper-white spectrum or a border colour.'


def main():
    (OUT/'profiles').mkdir(parents=True,exist_ok=True)
    existing=ROOT/'engine/resources/profiles'
    vision=json.loads((existing/'kodak_vision3_250d.json').read_text())['data']
    ca=json.loads((existing/'fujifilm_crystal_archive_typeii.json').read_text())['data']
    silver=[[1/3]*3 for _ in WL]
    entries=[]
    # Exposure origin is a declared calibration convention, not a recovered
    # camera/lab exposure measurement. Neutral sensitivity scales are calibrated
    # separately with the engine's own Hanatos probe (stored in calibration.json).
    entries.append(profile('research_double_x_5222','Kodak Double-X 5222 · D-96', 'doublex', [DX_CURVE]*3,
        math.log10(.8/250)+1,sensitivity([DX_SENS]*3),silver,[.22]*81,mono=True,
        notes=['D-96 gamma .66 tone/spectral study; shoulder and grain uncalibrated.', 'D-96 γ0.66 阶调／光谱研究；肩部与颗粒未标定。']))
    entries.append(profile('research_phoenix_200_gen1','HARMAN Phoenix 200 · Gen 1','phoenix',PH_CURVES,1.5,
        sensitivity(PH_SENS),vision['channel_density'],vision['base_density'],
        notes=['First generation. Wedge interpretation, exposure origin and Vision3 dye/base proxy require calibration.', '第一代；楔形光谱解释、曝光原点及借用的 Vision3 染料／片基仍需标定。'],
        proxy={'stock':'kodak_vision3_250d','fields':['channel_density','base_density'],'license':'CC BY-SA 4.0; spektrafilm baked resources, original attribution retained'}))
    # The public Maxima bulletin has no H-D curves. Retain a named, unmodified
    # Type II proxy; never present these curves as Maxima measurements.
    maxcurves=[list(zip(ca['log_exposure'],[r[c] for r in ca['density_curves']])) for c in range(3)]
    entries.append(profile('research_fujicolor_maxima','Fujicolor Maxima · spectral study','maxima',maxcurves,0,
        sensitivity(MAX_SENS,True),rows(MAX_DYES,WL),[0]*81,stage='printing',
        notes=['Measured-chart spectral shapes; Type II H-D proxy. Digital exposure, white and print balance uncalibrated; not a calibrated Maxima emulation.', '光谱形状取自图表，曝光曲线借用 Type II；数字曝光、纸白与印相平衡未标定，并非已标定 Maxima 模拟。'],
        proxy={'stock':'fujifilm_crystal_archive_typeii','fields':['density_curves','log_exposure','density_curves_model'],'license':'CC BY-SA 4.0; spektrafilm baked resources, original attribution retained'}))
    instant_dyes=rows(IX_DYES,WL)
    for sid,name,src,curves,anchor,sens in [
        ('research_instax_mini','Instax mini · historical validation','instax',IX_CURVES,-2.45,IX_SENS),
        ('research_polaroid_600_legacy','Polaroid T-600 · pre-2008 validation','polaroid',PO_CURVES,-1.7,PO_SENS)]:
        entry=profile(sid,name,src,curves,anchor,sensitivity(sens),instant_dyes,[.2 if src=='instax' else .13]*81,positive=True,
            notes=['Historical effective reflection-density prototype; not current film or chemical diffusion simulation. Spectral cross-talk/base are approximate.' + (' Instax dye shapes are a named proxy, not Polaroid measurements.' if src=='polaroid' else ''),
                   '历史材料有效反射密度验证，并非现售配方或药剂扩散模拟；染料串扰／纸白近似。'+('染料形状借用 Instax，并非宝丽来实测。' if src=='polaroid' else '')])
        entry['instant']=True;entry['formats']=[];entries.append(entry)
        path=OUT/'profiles'/f'{sid}.json';doc=json.loads(path.read_text())
        instant_colour_provenance(doc,src)
        path.write_text(json.dumps(doc,separators=(',',':'),allow_nan=True)+'\n')
    append_materials(entries,profile,sensitivity,rows,silver,WL,OUT,sample)
    calibration=OUT/'calibration.json'
    if calibration.exists():
        gains=json.loads(calibration.read_text())
        for entry in entries:
            sid=entry['id']
            if sid not in gains: continue
            p=OUT/'profiles'/f'{sid}.json';doc=json.loads(p.read_text())
            for row in doc['data']['log_sensitivity']:
                for c in range(3):row[c]-=math.log10(gains[sid][c])
            doc['metadata']['neutral_probe_gain']=gains[sid]
            p.write_text(json.dumps(doc,separators=(',',':'),allow_nan=True)+'\n')
    (OUT/'catalog.json').write_text(json.dumps({'stocks':entries},indent=2,ensure_ascii=False)+'\n',encoding='utf-8')
    print(f'wrote {len(entries)} provisional materials; no existing profiles changed')


if __name__=='__main__':main()
