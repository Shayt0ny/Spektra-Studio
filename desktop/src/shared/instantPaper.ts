import { outputPoint, outputSize, sourcePoint, type Geometry, type Point, type Size } from './geometry';
export type InstantKind = 'mini' | 'polaroid600';
export interface InstantPlacement { x: number; y: number; zoom: number; turns: number; flipH: boolean }
export type InstantFraming = Partial<Record<InstantKind, InstantPlacement>>;
export const INSTANT_PLACEMENT: InstantPlacement = {x:.5,y:.5,zoom:1,turns:0,flipH:false};
/** Output presentation only; it never changes measured film/paper response. */
export interface InstantOutputOptions { border: boolean; resolution: number; mtf: boolean }
export type InstantOutput = Partial<Record<InstantKind, InstantOutputOptions>>;
export const INSTANT_OUTPUT_DEFAULT: InstantOutputOptions = {border:true,resolution:0,mtf:false};
export type InkColor = 'gold' | 'silver' | 'black';
export type PenTip = 'fine' | 'paint' | 'chisel';
export type InkPoint = [xMM: number, yMM: number, pressure: number];
export interface InkStroke { color: InkColor; tip: PenTip; width: number; points: InkPoint[] }
export interface InstantLayer { allowImage: boolean; strokes: InkStroke[] }
export type InstantNotes = Partial<Record<InstantKind, InstantLayer>>;
export interface PaperShape { width: number; height: number; x: number; y: number; imageWidth: number; imageHeight: number }
export const INSTANT_PAPERS: Record<InstantKind, PaperShape> = {
  // Overall/window sizes are published. Top placement (~7 mm) follows the
  // manufacturer's front-on product illustration, not a measured tolerance.
  mini: { width: 54, height: 86, x: 4, y: 7, imageWidth: 46, imageHeight: 62 },
  polaroid600: { width: 88.9, height: 107.95, x: 4.7625, y: 4.7625, imageWidth: 79.375, imageHeight: 79.375 },
};
export function instantKind(stock: string): InstantKind | null {
  return stock === 'research_instax_mini' ? 'mini' : stock === 'research_polaroid_600_legacy' ? 'polaroid600' : null;
}
export const INK_COLORS: Record<InkColor, string> = { gold: '#b88833', silver: '#a3abb3', black: '#060707' };
export const EMPTY_INSTANT_LAYER: InstantLayer = { allowImage: false, strokes: [] };
export function decodeInstantOutput(raw: unknown): InstantOutput {
  const result: InstantOutput={};if(!raw||typeof raw!=='object'||Array.isArray(raw))return result;
  for(const kind of ['mini','polaroid600'] as const){
    const row=(raw as Record<string,unknown>)[kind];if(!row||typeof row!=='object'||Array.isArray(row))continue;
    const value={...INSTANT_OUTPUT_DEFAULT,...row} as InstantOutputOptions;
    if(typeof value.border!=='boolean'||typeof value.mtf!=='boolean'||!Number.isInteger(value.resolution)||
      value.resolution!==0&&(value.resolution<256||value.resolution>4096))continue;
    result[kind]={border:value.border,resolution:value.resolution,mtf:kind==='polaroid600'&&value.mtf};
  }return result;
}
/** Dialogs edit physical paper coordinates even when the final border is hidden. */
export function instantBorderPreview(output: InstantOutput | undefined, kind: InstantKind): InstantOutput {
  return {...output,[kind]:{...INSTANT_OUTPUT_DEFAULT,...output?.[kind],border:true}};
}
export function inInstantImage(p: PaperShape, x: number, y: number) {
  return x >= p.x && y >= p.y && x < p.x + p.imageWidth && y < p.y + p.imageHeight;
}
export function decodeInstantFraming(raw: unknown): InstantFraming {
  const result: InstantFraming={};if(!raw||typeof raw!=='object'||Array.isArray(raw))return result;
  for(const kind of ['mini','polaroid600'] as const){
    const row=(raw as Record<string,unknown>)[kind];if(!row||typeof row!=='object'||Array.isArray(row))continue;
    const value={...INSTANT_PLACEMENT,...row} as InstantPlacement;
    if(![value.x,value.y,value.zoom,value.turns].every(Number.isFinite)||value.x<0||value.x>1||value.y<0||value.y>1||value.zoom<1||value.zoom>8||!Number.isInteger(value.turns)||value.turns<0||value.turns>3||typeof value.flipH!=='boolean')continue;
    result[kind]={x:value.x,y:value.y,zoom:value.zoom,turns:value.turns,flipH:value.flipH};
  }return result;
}
export const instantRotatedSize=(photo:Size,f:InstantPlacement):Size=>f.turns%2?{width:photo.height,height:photo.width}:photo;
/** Clamp the selected region to cover the image window, never expose a gap. */
export function constrainInstantPlacement(p:PaperShape,photo:Size,value:InstantPlacement):InstantPlacement{
  const rotated=instantRotatedSize(photo,value),zoom=Math.max(1,Math.min(8,value.zoom));
  const scale=Math.max(p.imageWidth/rotated.width,p.imageHeight/rotated.height)*zoom;
  const x=Math.min(.5,p.imageWidth/(2*rotated.width*scale)),y=Math.min(.5,p.imageHeight/(2*rotated.height*scale));
  return {...value,zoom,x:Math.max(x,Math.min(1-x,value.x)),y:Math.max(y,Math.min(1-y,value.y))};
}
/** Full cropped/rotated photograph projected behind the selected window. */
export function instantPhotoRect(p: PaperShape, photo: Size, value=INSTANT_PLACEMENT) {
  const f=constrainInstantPlacement(p,photo,value),rotated=instantRotatedSize(photo,f);
  const scale=Math.max(p.imageWidth/rotated.width,p.imageHeight/rotated.height)*f.zoom;
  const width=rotated.width*scale/p.width,height=rotated.height*scale/p.height;
  return {x:(p.x+p.imageWidth/2)/p.width-f.x*width,y:(p.y+p.imageHeight/2)/p.height-f.y*height,width,height};
}
function orient(p:Point,f:InstantPlacement,inverse=false):Point{
  let q={x:p.x,y:p.y};if(inverse&&f.flipH)q.x=1-q.x;
  const turns=inverse?(4-f.turns)%4:f.turns;
  for(let i=0;i<turns;i++)q={x:1-q.y,y:q.x};
  if(!inverse&&f.flipH)q.x=1-q.x;return q;
}
export function reorientInstantPlacement(p:PaperShape,photo:Size,f:InstantPlacement,rotate=false):InstantPlacement{
  f=constrainInstantPlacement(p,photo,f);
  const point=orient(f,f,true),next={...f,turns:rotate?(f.turns+1)%4:f.turns,flipH:rotate?f.flipH:!f.flipH};
  return constrainInstantPlacement(p,photo,{...next,...orient(point,next)});
}
export function zoomInstantAt(p:PaperShape,photo:Size,f:InstantPlacement,zoom:number,windowPoint:Point={x:.5,y:.5}):InstantPlacement{
  // A saved centre can fall outside a new crop. Anchor to the displayed pixels.
  f=constrainInstantPlacement(p,photo,f);
  const a=instantPhotoRect(p,photo,f),next={...f,zoom:Math.max(1,Math.min(8,zoom))},b=instantPhotoRect(p,photo,next);
  const dx=(windowPoint.x-.5)*p.imageWidth/p.width,dy=(windowPoint.y-.5)*p.imageHeight/p.height;
  return constrainInstantPlacement(p,photo,{...next,x:f.x+dx/a.width-dx/b.width,y:f.y+dy/a.height-dy/b.height});
}
export function instantOutputPoint(p:PaperShape,g:Geometry,photo:Size,f:InstantPlacement,source:Point,border=true):Point{
  const rect=instantPhotoRect(p,outputSize(g,photo),f),q=orient(outputPoint(g,source,photo),f);
  const card={x:rect.x+q.x*rect.width,y:rect.y+q.y*rect.height};
  return border?card:{x:(card.x*p.width-p.x)/p.imageWidth,y:(card.y*p.height-p.y)/p.imageHeight};
}
export function instantSourcePoint(p:PaperShape,g:Geometry,photo:Size,f:InstantPlacement,output:Point,border=true):Point{
  const card=border?output:{x:(p.x+output.x*p.imageWidth)/p.width,y:(p.y+output.y*p.imageHeight)/p.height};
  const rect=instantPhotoRect(p,outputSize(g,photo),f),q=orient({x:(card.x-rect.x)/rect.width,y:(card.y-rect.y)/rect.height},f,true);
  return sourcePoint(g,q,photo);
}
/** Cached interactive preview; the native renderer owns saved paper/ink. */
export function drawInstantPhoto(ctx:CanvasRenderingContext2D,image:CanvasImageSource,size:Size,p:PaperShape,value:InstantPlacement,scale:number){
  const f=constrainInstantPlacement(p,size,value),rect=instantPhotoRect(p,size,f),rotated=instantRotatedSize(size,f);
  ctx.save();ctx.scale(scale,scale);ctx.beginPath();ctx.roundRect(p.x,p.y,p.imageWidth,p.imageHeight,p.width<60?.16:.22);ctx.clip();
  ctx.translate((rect.x+rect.width/2)*p.width,(rect.y+rect.height/2)*p.height);
  const k=rect.width*p.width/rotated.width;ctx.scale(k,k);if(f.flipH)ctx.scale(-1,1);ctx.rotate(f.turns*Math.PI/2);
  ctx.drawImage(image,-size.width/2,-size.height/2,size.width,size.height);ctx.restore();
}
/** Bounded vector payload, in physical millimetres. Never retain opaque input. */
export function decodeInstantNotes(raw: unknown): InstantNotes {
  const result: InstantNotes = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  for (const kind of ['mini', 'polaroid600'] as const) {
    const layer = (raw as Record<string, unknown>)[kind];
    if (!layer || typeof layer !== 'object' || Array.isArray(layer)) continue;
    const value = layer as Partial<InstantLayer>, paper = INSTANT_PAPERS[kind];
    if (!Array.isArray(value.strokes) || value.strokes.length > 128) continue;
    let count = 0, travel = 0, valid = true;
    const strokes: InkStroke[] = [];
    for (const s of value.strokes) {
      if (!s || !['gold', 'silver', 'black'].includes(s.color) || !['fine', 'paint', 'chisel'].includes(s.tip) ||
        !Number.isFinite(s.width) || s.width < .2 || s.width > 3 || !Array.isArray(s.points) || !s.points.length || s.points.length > 2048) { valid = false; break; }
      const points: InkPoint[] = [];
      for (const p of s.points) {
        if (!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite) || p[0] < 0 || p[0] > paper.width || p[1] < 0 || p[1] > paper.height || p[2] < .1 || p[2] > 1) { valid = false; break; }
        const last = points.at(-1);if (last) travel += Math.hypot(p[0] - last[0], p[1] - last[1]);
        points.push([p[0], p[1], p[2]]);if (++count > 8192 || travel > 5000) { valid = false; break; }
      }
      if (!valid) break;strokes.push({ color: s.color, tip: s.tip, width: s.width, points });
    }
    if (valid) result[kind] = { allowImage: value.allowImage === true, strokes };
  }
  return result;
}

/** Fast writing-page preview; the native renderer creates the final ink. */
export function drawInstantInk(ctx: CanvasRenderingContext2D, layer: InstantLayer, paper: PaperShape, scale: number) {
  ctx.save();ctx.scale(scale, scale);
  if (!layer.allowImage) {ctx.beginPath();ctx.rect(0, 0, paper.width, paper.height);ctx.rect(paper.x, paper.y, paper.imageWidth, paper.imageHeight);ctx.clip('evenodd');}
  for (const stroke of layer.strokes) {
    ctx.strokeStyle = INK_COLORS[stroke.color];ctx.fillStyle = ctx.strokeStyle;ctx.lineCap = 'round';ctx.lineJoin = 'round';
    const points = stroke.points;
    for (let i = 0; i < points.length; i++) {
      const a = points[i ? i - 1 : 0]!, b = points[i]!;
      const width = stroke.width * (.55 + .45 * b[2]);
      ctx.lineWidth = stroke.tip === 'chisel' ? width * (.35 + .65 * Math.abs(Math.sin(Math.atan2(b[1]-a[1],b[0]-a[0]) - Math.PI/4))) : width;
      if (i === 0) { ctx.beginPath();ctx.ellipse(b[0], b[1], width/2, width/(stroke.tip === 'chisel' ? 5.7 : 2), Math.PI/4, 0, Math.PI*2);ctx.fill(); }
      else {ctx.beginPath();ctx.moveTo(a[0], a[1]);ctx.lineTo(b[0], b[1]);ctx.stroke();}
    }
  }
  ctx.restore();
}
