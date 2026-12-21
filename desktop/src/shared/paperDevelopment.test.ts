import {describe,expect,it} from 'vitest';
import schema from '../../mock-host/schema-fields.json';
import stockData from '../../../modern_UI/Spektrafilm/Spektrafilm/Resources/StockCatalog.json';
import {ALL_FEATURES,FILM_PARAMS_DEFAULT,decodeFilmParams,delta,featureGate,fullDelta} from './params';
import {StockCatalog} from './stocks';
import {newSidecar,decodeSidecar,encodeSidecar} from './sidecar';
import {applyClip} from './clipboard';
import {applyStyle,captureStyle,decodeStyle} from './styles';

const catalog=new StockCatalog(stockData.stocks);
const settings={printContrast:1.3,developerExhaustion:.4};
const neutral={print_contrast:1,developer_exhaustion:0};
describe('paper development settings',()=>{
  it('defaults old recipes to the original response and bounds imported values',()=>{
    expect(decodeFilmParams({})).toMatchObject({printContrast:1,developerExhaustion:0});
    expect(decodeFilmParams({printContrast:99,developerExhaustion:-1})).toMatchObject({printContrast:1.6,developerExhaustion:0});
    expect(decodeFilmParams({printContrast:NaN,developerExhaustion:Infinity})).toMatchObject({printContrast:1,developerExhaustion:0});
  });
  it('sends both controls on the print layer under the exact native schema',()=>{
    const p={...FILM_PARAMS_DEFAULT,...settings};
    expect(delta(p,FILM_PARAMS_DEFAULT,ALL_FEATURES,catalog)).toEqual({delta:{print_contrast:1.3,developer_exhaustion:.4},layers:new Set(['print'])});
    expect(schema.find(f=>f.name==='print_contrast')).toMatchObject({path:'print_render.density_curves_morph.gamma_factor',default:1,range:[.6,1.6],layer:'print',live:false,type:'float'});
    expect(schema.find(f=>f.name==='developer_exhaustion')).toMatchObject({path:'print_render.density_curves_morph.developer_exhaustion',default:0,range:[0,1],layer:'print',live:false,type:'float'});
  });
  it('does not send unknown keys to older hosts without explicit support',()=>{
    const p={...FILM_PARAMS_DEFAULT,...settings};
    expect(fullDelta(p,featureGate([]),catalog)).not.toHaveProperty('print_contrast');
    expect(fullDelta(p,featureGate([]),catalog)).not.toHaveProperty('developer_exhaustion');
    expect(fullDelta(p,featureGate([],false,false,[],true),catalog)).toMatchObject({print_contrast:1.3,developer_exhaustion:.4});
  });
  it('bypasses saved preferences in incompatible stages, then restores them with print effects',()=>{
    const p={...FILM_PARAMS_DEFAULT,...settings};
    for(const change of [{printEffects:false},{scanFilm:true},{digitalIntermediate:true},{divereInversion:true},{printStock:'future_unknown_paper'},
      {filmStock:'fujifilm_provia_100f'}]){
      expect(fullDelta({...p,...change},ALL_FEATURES,catalog),JSON.stringify(change)).toMatchObject(neutral);
    }
    expect(fullDelta(p,ALL_FEATURES,catalog)).toMatchObject({print_contrast:1.3,developer_exhaustion:.4});
    expect(p).toMatchObject(settings);
    const silver={...p,filmStock:'kodak_tri_x_400',printStock:'ilford_multigrade_iv_rc',paperGrade:4.5};
    const a=fullDelta(silver,ALL_FEATURES,catalog),b=fullDelta({...silver,printContrast:1,developerExhaustion:0},ALL_FEATURES,catalog);
    for(const key of ['print_exposure','y_filter_neutral','m_filter_neutral'])expect(a[key]).toBe(b[key]);
  });
  it('round-trips recipes and the print-effects group without changing materials, exposure or decode',()=>{
    const source=structuredClone(newSidecar());Object.assign(source.params,settings);
    const saved=decodeSidecar(JSON.parse(JSON.stringify(encodeSidecar(source))));
    expect(saved.params).toMatchObject(settings);
    const target=structuredClone(newSidecar());target.params.exposureCompensationEV=1.25;target.params.paperGrade=4.5;target.decode.temperature=4200;
    const clip=applyClip({groups:['printEffects'],settings:saved,sourceName:'paper'},target);
    const style=applyStyle(captureStyle(saved,'Paper development',['effects']),target);
    for(const out of [clip,style]){
      expect(out.params).toMatchObject({...settings,exposureCompensationEV:1.25,paperGrade:4.5,filmStock:target.params.filmStock,printStock:target.params.printStock});
      expect(out.decode).toEqual(target.decode);expect(out.adjustments).toEqual(target.adjustments);
    }
    expect(applyClip({groups:['filmAndPaper'],settings:saved,sourceName:'paper'},target).params).toMatchObject({printContrast:1,developerExhaustion:0});
    const preset=captureStyle(saved,'Paper development',['effects']);
    expect(()=>decodeStyle({...preset,settings:{params:{printContrast:2}}})).toThrow('printContrast');
    expect(()=>decodeStyle({...preset,settings:{params:{developerExhaustion:-.1}}})).toThrow('developerExhaustion');
  });
});
