"""Native CPU f64 vs a fixed, external upstream Python checkout.

Test-only dependency: the product never loads Python. Synthetic float32 input
is shared at the public import boundary; every physical intermediate is f64.
Run with SPEKTRAFILM_NATIVE_CPU64=1, an explicit engine DLL and stage directory.
"""
from pathlib import Path
from dataclasses import replace
import argparse, json, os, sys
import numpy as np

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--reference',type=Path,required=True)
    ap.add_argument('--library',type=Path,required=True)
    ap.add_argument('--resources',type=Path,required=True)
    ap.add_argument('--output',type=Path,required=True)
    ap.add_argument('--size',type=int,default=24)
    ap.add_argument('--case',action='append')
    args=ap.parse_args()
    sys.path.insert(0,str(args.reference/'src'))
    from spektrafilm.runtime.params_builder import init_params,digest_params
    from spektrafilm.runtime.pipeline import SimulationPipeline
    from spektrafilm.runtime.topology import Tap
    from spk_ctypes import Engine
    args.output.mkdir(parents=True,exist_ok=True)
    os.environ['SPEKTRAFILM_NATIVE_CPU64']='1'
    rng=np.random.default_rng(72)
    frame=rng.uniform(0,1,(args.size,round(args.size*4/3),3)).astype(np.float32)
    frame[:8,:8]=[0,1,0];frame[8:16,:8]=np.linspace(0,1,8)[None,:,None]
    base=dict(auto_exposure=False,grain_active=False,glare_active=False,halation_active=False,
              dir_couplers_active=False,scanner_black_correction=False,scanner_white_correction=False,
              scanner_unsharp_amount=0,input_color_space='sRGB',output_color_space='ProPhoto RGB')
    cases={'bare':{},'couplers':{'dir_couplers_active':True},'exposure':{'exposure_compensation_ev':1.3},
           'paper_exposure':{'print_exposure':1.31},'filters':{'m_filter_shift':.43,'y_filter_shift':-.28},
           'gold':{'film_stock':'kodak_gold_200'},'5219':{'film_stock':'kodak_vision3_500t','print_stock':'kodak_2383'},
           'gamma':{'density_curve_gamma':1.33},'preflash':{'preflash_exposure':.3},
           'halation':{'halation_active':True},'lens_blur':{'lens_blur_um':50},
           'scanner_blur':{'scanner_lens_blur':3.2},'scanner_correction':{'scanner_black_correction':True,'scanner_white_correction':True},
           'auto_exposure':{'auto_exposure':True},'encoded_input':{'input_cctf_decoding':True},'srgb':{'output_color_space':'sRGB'},
           'paper_contrast':{'print_contrast':1.3},'developer_exhaustion':{'developer_exhaustion':.65},
           'paper_chemistry':{'print_contrast':.8,'developer_exhaustion':.8}}
    rows=[]
    with Engine(library=args.library,resources=args.resources) as engine:
        schema={f['name']:f['path'] for f in engine.params_schema()['fields']}
        assert engine.capabilities()['backend']['working_precision']=='float64'
        for case,delta in cases.items():
            if args.case and case not in args.case:continue
            directory=args.output/case;directory.mkdir(exist_ok=True)
            stage_dir=Path(os.environ['SPEKTRAFILM_STAGE_DUMP_DIR'])
            before=set(stage_dir.glob('*.f64'))
            with engine.open(frame,{**base,**delta}) as session:
                rgba,_=session.render('full')
                resolved=session.reply['params']
            fresh=set(stage_dir.glob('*.f64'))-before
            assert len(fresh)>=7, 'must compare newly exported stages, never stale files'
            for file in fresh:
                (directory/file.name).write_bytes(file.read_bytes())
            params=init_params(film_profile=resolved['film_stock'],print_profile=resolved['print_stock'])
            # Map through the live wire's own paths. Product-only extensions
            # remain at their disabled defaults; no duplicate reference schema.
            for name,value in resolved.items():
                path=schema.get(name,'').split('.')
                if name in ('film_stock','print_stock') or not path[0]:continue
                target=params
                try:
                    for part in path[:-1]:target=getattr(target,part)
                    if path[-1].isdigit():
                        continue # unsharp tuple supplied explicitly below
                    if hasattr(target,path[-1]):setattr(target,path[-1],value)
                except AttributeError:pass
            # The upstream chemistry spec is frozen; generic setattr above
            # cannot change it. Rebuild explicitly from resolved wire values.
            contrast=resolved.get('print_contrast',1.0)
            exhaustion=resolved.get('developer_exhaustion',0.0)
            params.print_render.density_curves_morph=replace(params.print_render.density_curves_morph,
                gamma_factor=contrast,developer_exhaustion=exhaustion,
                active=contrast!=1.0 or exhaustion>0.0)
            params.scanner.unsharp_mask=(0.,0.)
            params=digest_params(params)
            pipe=SimulationPipeline(params)
            state={Tap.RGB_IN:frame}
            for node in pipe._topology:node.fire(state)
            taps={'film-log-exposure':state[Tap.LOG_E_FILM],'negative-cmy-density':state[Tap.CMY_FILM],'paper-cmy-density':state[Tap.CMY_PRINT],'output-encoded-rgb':state[Tap.RGB_OUT]}
            from spektrafilm.model.illuminants import standard_illuminant
            from spektrafilm.config import STANDARD_OBSERVER_CMFS
            import colour
            xyz=10**pipe._scanning_stage.cmy_to_log_xyz(state[Tap.CMY_PRINT])
            taps['scan-xyz']=xyz
            light=standard_illuminant(params.print.info.viewing_illuminant)
            cmfs=STANDARD_OBSERVER_CMFS.values
            white=np.einsum('k,kl->l',light,cmfs)/np.sum(light*cmfs[:,1])
            corrected=pipe._color_reference_service.black_white_xyz_correction(xyz)
            taps['working-linear-rgb-before-gamut']=colour.XYZ_to_RGB(corrected,colourspace=params.io.output_color_space,apply_cctf_encoding=False,illuminant=colour.XYZ_to_xy(white))
            taps['working-linear-rgb-after-gamut']=pipe._scanning_stage._density_to_rgb(state[Tap.CMY_PRINT],use_lut=False)
            metrics={}
            for stem,wanted in taps.items():
                files=list(directory.glob(f'*-{stem}-*.f64'))
                if not files:continue
                file=max(files,key=lambda f:int(f.name.split('-')[0]))
                actual=np.fromfile(file,dtype='<f8').reshape(frame.shape)
                wanted=np.asarray(wanted,np.float64)
                error=np.abs(actual-wanted)
                metrics[stem]={'max':float(np.nanmax(error)),'mean':float(np.nanmean(error))}
            assert len(metrics)>=3, 'stage export did not run; an empty comparison is not a pass'
            wanted=np.asarray(state[Tap.RGB_OUT],np.float64)
            codes=np.floor(np.clip(wanted,0,1)*65535+.5).astype(np.uint16)
            diff=np.abs(rgba[:,:,:3].astype(int)-codes.astype(int))
            rows.append({'case':case,'stages':metrics,'maxCodes':int(diff.max()),'meanCodes':float(diff.mean())})
            print(json.dumps(rows[-1]),flush=True)
    (args.output/'reference-report.json').write_text(json.dumps(rows,indent=2))
    return 0 if all(r['maxCodes']<=1 and all(s['max']<1e-10 for s in r['stages'].values()) for r in rows) else 1
if __name__=='__main__':sys.exit(main())
