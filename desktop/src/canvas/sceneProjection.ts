import {useEffect,useState} from 'react';
import {outputPoint,sourcePoint,type Point} from '@shared/geometry';
import {instantKind,instantOutputPoint,instantSourcePoint,INSTANT_PAPERS,INSTANT_PLACEMENT} from '@shared/instantPaper';
import {edgeEffective} from '@shared/filmEdge';
import {useSession} from '../state/session';
import {host} from '../host/client';
/** Engine-owned gate corners include scan registration, orientation and film rebates. */
export function useSceneProjection(active:boolean){
  const sid=useSession(s=>s.engineSession),version=useSession(s=>s.imageVersion),geometry=useSession(s=>s.sidecar.geometry),native=useSession(s=>s.nativeSize);
  const edge=useSession(s=>edgeEffective(s.sidecar.params.filmEdge,s.gate,s.sidecar.noFilm));
  const kind=useSession(s=>!s.sidecar.noFilm?instantKind(s.sidecar.params.filmStock):null);
  const placement=useSession(s=>kind?s.sidecar.adjustments.instantFraming?.[kind]:undefined)??INSTANT_PLACEMENT;
  const border=useSession(s=>kind?s.sidecar.adjustments.instantOutput?.[kind]?.border:undefined)??true;
  const paper=kind?INSTANT_PAPERS[kind]:null;
  const [gate,setGate]=useState<{corners:number[];vertical:boolean}|null>(null);
  useEffect(()=>{let current=true;setGate(null);if(active&&edge&&sid)void host().overscanGeometry(sid).then(g=>{if(current&&g.valid&&g.gates?.[0]?.length===8)setGate({corners:g.gates[0],vertical:!!g.vertical});}).catch(()=>{});return()=>{current=false;};},[active,edge,sid,version]);
  const toOutput=(p:Point)=>{
    if(!native)return p;
    if(paper)return instantOutputPoint(paper,geometry,native,placement,p,border);
    const q=outputPoint(geometry,p,native);if(!edge||!gate)return q;
    const a=gate.corners,u=gate.vertical?q.y:q.x,v=gate.vertical?1-q.x:q.y;
    return{x:a[0]!+(a[2]!-a[0]!)*u+(a[6]!-a[0]!)*v,y:a[1]!+(a[3]!-a[1]!)*u+(a[7]!-a[1]!)*v};
  };
  const fromOutput=(p:Point)=>{
    if(!native)return p;if(paper)return instantSourcePoint(paper,geometry,native,placement,p,border);let q=p;
    if(edge&&gate){const a=gate.corners,xx=a[2]!-a[0]!,xy=a[3]!-a[1]!,yx=a[6]!-a[0]!,yy=a[7]!-a[1]!,det=xx*yy-xy*yx;
      const dx=p.x-a[0]!,dy=p.y-a[1]!,u=(dx*yy-dy*yx)/det,v=(dy*xx-dx*xy)/det;
      q=gate.vertical?{x:1-v,y:u}:{x:u,y:v};
    }return sourcePoint(geometry,q,native);
  };
  return{toOutput,fromOutput,ready:!edge||!!gate,native};
}
