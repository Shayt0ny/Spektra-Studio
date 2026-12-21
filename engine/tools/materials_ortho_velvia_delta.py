"""Coarse readings of three distinct manufacturer sheets; offline data only.

The ILFORD wedge ordinate is ASSUMED logarithmic, as in the existing HP5
product study. Source-lamp correction is not recovered. These assumptions are
recorded rather than concealed by a colour preset. No existing arrays borrowed.
"""
import json

ORTHO = [(0,.065),(.5,.07),(1,.08),(1.25,.10),(1.5,.15),(1.75,.25),
         (2,.38),(2.25,.52),(2.5,.68),(2.75,.85),(3,1.01),(3.25,1.17),
         (3.5,1.31),(3.75,1.41),(4,1.49)]
ORTHO_S = [(355,0),(365,.30),(380,.68),(400,.92),(420,.97),(450,.97),
           (475,.94),(490,.86),(510,.80),(530,.95),(540,.98),(550,.85),
           (555,.65),(560,.30),(565,-1),(570,-10)]
DELTA = [(0,.29),(.25,.30),(.5,.32),(.75,.38),(1,.52),(1.25,.68),
         (1.5,.84),(1.75,.99),(2,1.13),(2.25,1.26),(2.5,1.38),
         (2.75,1.49),(3,1.60),(3.25,1.70),(3.5,1.79),(3.75,1.87),
         (4,1.94),(4.25,2.00)]
DELTA_S = [(355,0),(370,.30),(380,.60),(400,.78),(425,.87),(450,.89),
           (475,.83),(500,.82),(525,.91),(550,.97),(575,.97),(600,.95),
           (625,.95),(650,.96),(665,.90),(675,.55),(685,.15),(695,-10)]
VX = [-2.8,-2.5,-2.25,-2,-1.75,-1.5,-1.25,-1,-.75,-.5,-.25,0,.25,.5,1.1]
VELVIA = [list(zip(VX,y)) for y in [
 [3.34,3.33,3.32,3.27,3.05,2.53,2.01,1.53,1.08,.73,.45,.24,.12,.07,.07],
 [3.70,3.69,3.66,3.58,3.16,2.54,2.00,1.50,1.04,.69,.42,.22,.11,.06,.06],
 [3.81,3.79,3.74,3.64,3.23,2.60,2.04,1.51,1.06,.71,.44,.23,.11,.06,.06]]]
VELVIA_S = [
 [(578,-.8),(585,-.5),(595,-.22),(610,-.14),(625,.02),(640,.43),
  (650,.55),(660,.48),(665,.10),(675,-.18),(685,-.38),(692,-.62)],
 [(485,-.72),(495,-.40),(510,-.06),(525,.23),(540,.55),(550,.48),
  (560,.44),(575,.46),(580,.22),(585,-.25),(590,-.75)],
 [(388,-.55),(395,.15),(405,.52),(415,.56),(435,.50),(450,.57),
  (460,.38),(475,-.03),(485,-.48),(493,-.78)]]
# Processed-film spectral diffuse density, C/M/Y ordering. Approximate
# 380..720 nm chart readings; the longer-wave tails are explicit assumptions.
VELVIA_DYES = [
 [(380,.25),(390,.14),(400,.11),(425,.06),(450,.05),(475,.05),
  (500,.06),(525,.13),(550,.24),(575,.40),(600,.60),(625,.83),
  (650,.98),(660,1),(675,.97),(700,.80),(720,.61),(750,.35),(780,.16)],
 [(380,.35),(390,.16),(400,.10),(425,.17),(440,.19),(450,.18),
  (475,.30),(500,.58),(515,.80),(530,.96),(545,1),(560,.91),
  (575,.69),(590,.43),(610,.19),(630,.08),(650,.04),(675,.02),
  (700,.01),(720,0),(780,0)],
 [(380,.55),(390,.46),(400,.53),(415,.72),(430,.94),(445,1),
  (460,.91),(475,.66),(500,.35),(525,.18),(550,.09),(575,.04),
  (600,.01),(625,0),(780,0)]]



def append_materials(entries, profile, sensitivity, rows, silver, wl, out, sample):
    for sid,name,source,curve,sens in [
        ('research_ilford_ortho_plus_80','Ilford Ortho Plus 80 · ID-11 8 min','ortho80',ORTHO,ORTHO_S),
        ('research_ilford_delta_3200','Ilford Delta 3200 · DD-X 9 min','delta3200',DELTA,DELTA_S)]:
        base=curve[0][1]
        anchor=sample([(d,x) for x,d in curve],base+.1)+1
        ortho=source=='ortho80'
        note=['ID-11 stock, 20 C, 8 min (G .62). Relative wedge axis/source correction assumed; no red sensitivity. Grain, shoulder and base spectrum uncalibrated.',
              'ID-11 原液 20℃ 8 分钟（G0.62）；楔形光谱轴与光源解释为假设，无红光感应。颗粒、肩部及片基光谱未标定。'] if ortho else [
              'DD-X 1+4, 20 C, plotted 9 min curve; not the recommended 9.5 min EI-3200 process. ISO 1000 differs from EI 3200. Wedge, grain and base spectrum uncalibrated.',
              'DD-X 1+4、20℃ 图示 9 分钟曲线，非 EI3200 推荐的 9.5 分钟工艺；ISO1000 与 EI3200 不同。楔形光谱、颗粒及片基光谱未标定。']
        entry=profile(sid,name,source,[curve]*3,anchor,sensitivity([sens]*3),silver,[base]*len(wl),mono=True,notes=note)
        entries.append(entry)
        p=out/'profiles'/f'{sid}.json';doc=json.loads(p.read_text())
        doc['info']['densitometer']='diffuse_visual'
        doc['metadata']['wedge_assumption']='2850 K wedge ordinate treated as log sensitivity as drawn, without source correction; not an absolute spectral measurement. Outside plotted band sensitivity is negligible.'
        doc['metadata']['exposure_origin']='Relative chart: one log exposure above D=base+0.1; not a recovered ISO exposure or push-process speed.'
        p.write_text(json.dumps(doc,separators=(',',':'))+'\n')
    sid='research_fujifilm_velvia_50'
    entry=profile(sid,'Fujichrome Velvia 50 · E-6','velvia50',VELVIA,-1.0,
        sensitivity(VELVIA_S),rows(VELVIA_DYES,wl),[.06]*len(wl),positive=True,
        notes=['RVP50 E-6/CR-56 chart readings, independent of Velvia 100. Status-A to dye demixing is narrow-band approximate; neutral base, unmeasured spectral tails and grain remain assumptions.',
               'RVP50 E-6／CR-56 独立图表读数，非 Velvia100 改名；Status A 到染料解混为窄带近似，中性片基、光谱尾部及颗粒仍是假设。'])
    # Requested catalogue order: Ortho Plus 80, Velvia 50, Delta 3200.
    entries.insert(len(entries)-1,entry)
    p=out/'profiles'/f'{sid}.json';doc=json.loads(p.read_text())
    doc['info']['densitometer']='status_A'
    doc['metadata']['density_domain']='Transmission density of processed RVP50 reversal film, NOT an integral-reflection receiving layer.'
    doc['metadata']['density_demixing']='ASSUMED narrow-band 640/550/440 nm transmission densitometer inversion of Status-A chart readings; not fitted Status-A band integrals. Flat Dmin .06 base and out-of-chart spectral tails are assumptions.'
    p.write_text(json.dumps(doc,separators=(',',':'))+'\n')
