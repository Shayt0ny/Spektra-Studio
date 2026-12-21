import { describe, expect, it } from 'vitest';
import { decodeInstantNotes, decodeInstantFraming, decodeInstantOutput, instantBorderPreview, INSTANT_PAPERS, INSTANT_PLACEMENT, instantKind, instantPhotoRect, constrainInstantPlacement, instantOutputPoint, instantSourcePoint, reorientInstantPlacement, zoomInstantAt, type InstantNotes } from './instantPaper';
import { GEOMETRY_DEFAULT } from './geometry';
import { decodeSidecar, encodeSidecar, newSidecar } from './sidecar';
import { historyEntry, encodeEditHistory, decodeEditHistory } from './editHistory';
const notes: InstantNotes = { mini:{allowImage:false,strokes:[{color:'gold',tip:'chisel',width:1.5,points:[[8,76,.8],[42,79,1]]}]} };
describe('per-photo instant handwriting', () => {
  it('keeps old output untouched and roundtrips independent border/detail options',()=>{
    const old=structuredClone(newSidecar());
    expect(decodeSidecar(encodeSidecar(old)).adjustments.instantOutput).toBeUndefined();
    const sc=structuredClone(old);sc.adjustments.enabled=false;
    sc.adjustments.instantOutput={mini:{border:false,resolution:800,mtf:false},polaroid600:{border:true,resolution:0,mtf:true}};
    expect(decodeSidecar(encodeSidecar(sc)).adjustments.instantOutput).toEqual(sc.adjustments.instantOutput);
    expect(decodeInstantOutput({mini:{mtf:true},polaroid600:{mtf:true}})).toEqual({mini:{border:true,resolution:0,mtf:false},polaroid600:{border:true,resolution:0,mtf:true}});
    for(const bad of [{resolution:1},{resolution:255},{resolution:4097},{resolution:600.5},{resolution:NaN},{border:0},{mtf:'true'}])expect(decodeInstantOutput({mini:bad})).toEqual({});
  });
  it('temporarily restores the complete paper for writing/framing without changing saved options',()=>{
    const settings={mini:{border:false,resolution:800,mtf:false},polaroid600:{border:false,resolution:1200,mtf:true}};
    const before=structuredClone(settings),preview=instantBorderPreview(settings,'mini');
    expect(preview).toEqual({...settings,mini:{...settings.mini,border:true}});
    expect(settings).toEqual(before);expect(preview.mini).not.toBe(settings.mini);
    expect(decodeInstantOutput({mini:{border:false,resolution:600,mtf:false,unknown:1},strange:{}})).toEqual({mini:{border:false,resolution:600,mtf:false}});
  });
  it('maps a borderless window to the complete output instead of leaving paper margins',()=>{
    const p=INSTANT_PAPERS.mini,photo={width:230,height:310};
    for(const point of [{x:0,y:0},{x:.5,y:.5},{x:1,y:1}]){
      const out=instantOutputPoint(p,GEOMETRY_DEFAULT,photo,INSTANT_PLACEMENT,point,false);
      expect(out.x).toBeCloseTo(point.x,10);expect(out.y).toBeCloseTo(point.y,10);
    }
  });
  it('retains per-paper framing through sidecar and rejects invalid coordinates/zoom/turns',()=>{
    const sc=structuredClone(newSidecar());sc.adjustments.instantFraming={mini:{x:.25,y:.6,zoom:2,turns:1,flipH:true},polaroid600:{...INSTANT_PLACEMENT,zoom:3}};
    expect(decodeSidecar(encodeSidecar(sc)).adjustments.instantFraming).toEqual(sc.adjustments.instantFraming);
    for(const bad of [{zoom:0},{zoom:9},{x:-1},{y:NaN},{turns:1.5},{flipH:1}])expect(decodeInstantFraming({mini:{...INSTANT_PLACEMENT,...bad}})).toEqual({});
  });
  it('constrains the selected region to cover the entire window at extreme positions',()=>{
    const p=INSTANT_PAPERS.mini;
    for(const turns of [0,1,2,3])for(const zoom of [1,2,8])for(const xy of [0,1]){
      const photo={width:600,height:400},f=constrainInstantPlacement(p,photo,{x:xy,y:xy,zoom,turns,flipH:true}),r=instantPhotoRect(p,photo,f);
      expect(r.x*p.width).toBeLessThanOrEqual(p.x+1e-9);expect(r.y*p.height).toBeLessThanOrEqual(p.y+1e-9);
      expect((r.x+r.width)*p.width).toBeGreaterThanOrEqual(p.x+p.imageWidth-1e-9);expect((r.y+r.height)*p.height).toBeGreaterThanOrEqual(p.y+p.imageHeight-1e-9);
    }
  });
  it('keeps crop/mask coordinates aligned through framing rotation, mirroring and zoom',()=>{
    const p=INSTANT_PAPERS.mini,g={...GEOMETRY_DEFAULT,quarterTurns:1,flipV:true,angle:4,crop:{x:.1,y:.2,width:.7,height:.6}},photo={width:1800,height:1200};
    for(const turns of [0,1,2,3])for(const flipH of [false,true])for(const border of [true,false]){
      const f={x:.35,y:.65,zoom:2,turns,flipH},source={x:.42,y:.38},out=instantOutputPoint(p,g,photo,f,source,border),back=instantSourcePoint(p,g,photo,f,out,border);
      expect(back.x).toBeCloseTo(source.x,10);expect(back.y).toBeCloseTo(source.y,10);
    }
  });
  it('zooms around the pointer and preserves the focused point on mirror/rotation',()=>{
    const p=INSTANT_PAPERS.mini,photo={width:600,height:400},f={...INSTANT_PLACEMENT,zoom:2,x:.4,y:.45},at={x:.7,y:.3};
    const card={x:(p.x+at.x*p.imageWidth)/p.width,y:(p.y+at.y*p.imageHeight)/p.height};
    const before=instantSourcePoint(p,GEOMETRY_DEFAULT,photo,f,card),next=zoomInstantAt(p,photo,f,3,at),after=instantSourcePoint(p,GEOMETRY_DEFAULT,photo,next,card);
    expect(after.x).toBeCloseTo(before.x,10);expect(after.y).toBeCloseTo(before.y,10);
    const center={x:(p.x+p.imageWidth/2)/p.width,y:(p.y+p.imageHeight/2)/p.height},focused=instantSourcePoint(p,GEOMETRY_DEFAULT,photo,f,center);
    const flipped=reorientInstantPlacement(p,photo,f);expect(flipped.flipH).toBe(true);
    for(const frame of [flipped,reorientInstantPlacement(p,photo,f,true)]){
      const selected=instantSourcePoint(p,GEOMETRY_DEFAULT,photo,frame,center);expect(selected.x).toBeCloseTo(focused.x,10);expect(selected.y).toBeCloseTo(focused.y,10);
    }
  });
  it('uses physical card and image sizes and identifies only integral studies', () => {
    expect(instantKind('research_instax_mini')).toBe('mini');expect(instantKind('kodak_portra_400')).toBeNull();
    expect(INSTANT_PAPERS.mini.width).toBe(54);expect(INSTANT_PAPERS.mini.height).toBe(86);
    expect(INSTANT_PAPERS.mini.imageHeight).toBe(62);expect(INSTANT_PAPERS.polaroid600.imageWidth).toBe(79.375);
  });
  it('projects landscape and portrait photo centres into the physical window without stretching', () => {
    const p=INSTANT_PAPERS.mini;
    for(const photo of [{width:600,height:400},{width:400,height:600}]){
      const r=instantPhotoRect(p,photo);
      expect((r.x+r.width/2)*p.width).toBeCloseTo(p.x+p.imageWidth/2);
      expect((r.y+r.height/2)*p.height).toBeCloseTo(p.y+p.imageHeight/2);
      expect(r.width*p.width/(r.height*p.height)).toBeCloseTo(photo.width/photo.height);
    }
  });
  it('roundtrips through sidecar and undo snapshots without sharing mutable points', () => {
    const sc=structuredClone(newSidecar());sc.adjustments.instantNotes=structuredClone(notes);
    expect(decodeSidecar(encodeSidecar(sc)).adjustments.instantNotes).toEqual(notes);
    const snapshot=structuredClone(historyEntry(sc,null));
    const encoded=encodeEditHistory(snapshot,[snapshot],[]);
    sc.adjustments.instantNotes.mini!.strokes[0]!.points[0]![0]=30;
    expect(decodeEditHistory(encoded,snapshot).undo[0]!.adjustments.instantNotes).toEqual(notes);
  });
  it.each([
    {...notes.mini,strokes:[{...notes.mini!.strokes[0],width:4}]},
    {...notes.mini,strokes:[{...notes.mini!.strokes[0],color:'red'}]},
    {...notes.mini,strokes:[{...notes.mini!.strokes[0],points:[[70,77,1]]}]},
    {...notes.mini,strokes:[{...notes.mini!.strokes[0],points:[[10,77,NaN]]}]},
    {...notes.mini,strokes:Array(129).fill(notes.mini!.strokes[0])},
    {...notes.mini,strokes:[{...notes.mini!.strokes[0],points:Array(2049).fill([10,77,1])}]},
  ])('drops invalid or excessive vector data', layer => {expect(decodeInstantNotes({mini:layer})).toEqual({});});
  it('retains formats independently and strips unknown fields', () => {
    expect(decodeInstantNotes({...notes,unknown:{},polaroid600:{allowImage:true,strokes:[],junk:1}})).toEqual({...notes,polaroid600:{allowImage:true,strokes:[]}});
  });
});

it('anchors the image actually visible after a crop or orientation change', () => {
  for (const p of Object.values(INSTANT_PAPERS)) {
    const photo = {width: 1800, height: 2700};
    const saved = {...INSTANT_PLACEMENT, x: .12, y: .85, zoom: 1.2};
    const visible = constrainInstantPlacement(p, photo, saved);
    expect(visible).not.toEqual(saved);
    const at = {x: .19, y: .64};
    const after = zoomInstantAt(p, photo, saved, 3, at);
    const beforePoint = instantSourcePoint(p, GEOMETRY_DEFAULT, photo, saved, at, false);
    const afterPoint = instantSourcePoint(p, GEOMETRY_DEFAULT, photo, after, at, false);
    expect(afterPoint.x).toBeCloseTo(beforePoint.x, 10);
    expect(afterPoint.y).toBeCloseTo(beforePoint.y, 10);
    expect(reorientInstantPlacement(p, photo, saved, true)).toEqual(reorientInstantPlacement(p, photo, visible, true));
  }
});
