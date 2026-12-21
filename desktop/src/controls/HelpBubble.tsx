import * as Tooltip from '@radix-ui/react-tooltip';
import {createContext, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode} from 'react';
import {tz} from '../i18n';

/** Portaled help never contributes to the rail's width or height. Hover and
 * keyboard focus preview it; click/tap pins it until Escape or an outside tap. */
export function HelpBubble({children,label=tz('Help','说明'),'data-testid':testId}: {children:ReactNode;label?:string;'data-testid'?:string}) {
  const [open,setOpen]=useState(false),[pinned,setPinned]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null),content=useRef<HTMLDivElement>(null);
  const close=()=>{setPinned(false);setOpen(false);};
  useEffect(()=>{
    if(!pinned)return;
    const outside=(event:PointerEvent)=>{if(!trigger.current?.contains(event.target as Node)&&!content.current?.contains(event.target as Node)){setPinned(false);setOpen(false);}};
    document.addEventListener('pointerdown',outside,true);
    return()=>document.removeEventListener('pointerdown',outside,true);
  },[pinned]);
  return <Tooltip.Provider delayDuration={250}><Tooltip.Root open={open} onOpenChange={value=>{if(!pinned)setOpen(value);}}>
    <Tooltip.Trigger asChild><button ref={trigger} type="button" className="help-trigger" aria-label={label} aria-expanded={open} data-testid={testId}
      onClick={()=>{setPinned(!pinned);setOpen(!pinned);}}><span aria-hidden="true">i</span></button></Tooltip.Trigger>
    <Tooltip.Portal><Tooltip.Content ref={content} className="help-bubble" side="right" align="start" sideOffset={8} collisionPadding={12} onEscapeKeyDown={close}>
      {children}<Tooltip.Arrow className="help-arrow"/>
    </Tooltip.Content></Tooltip.Portal>
  </Tooltip.Root></Tooltip.Provider>;
}

class Notes {
  values=new Map<string,ReactNode>();
  snapshot:ReactNode[]=[];
  listeners=new Set<()=>void>();
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener);};};
  read=()=>this.snapshot;
  set(id:string,value?:ReactNode){if(value===undefined)this.values.delete(id);else this.values.set(id,value);this.snapshot=[...this.values.values()];this.listeners.forEach(fn=>fn());}
}
const HelpContext=createContext<Notes|null>(null);
export function SectionHelpProvider({children}:{children:ReactNode}){
  const notes=useMemo(()=>new Notes(),[]);
  return <HelpContext.Provider value={notes}>{children}</HelpContext.Provider>;
}
/** A semantic explanatory note, including notes inside nested controls.
 * Only the header subscribes to the registry: registering a note cannot
 * rerender the control and create a registration/render loop. */
export function HelpNote({children,'data-testid':testId}:{children:ReactNode;'data-testid'?:string}){
  const notes=useContext(HelpContext),id=useId();
  useLayoutEffect(()=>{if(!notes)return;notes.set(id,<div key={id} data-testid={testId}>{children}</div>);return()=>notes.set(id);},[notes,id,children,testId]);
  return notes?null:<HelpBubble data-testid={testId}>{children}</HelpBubble>;
}
export function SectionHelp({title,reason}:{title:string;reason?:ReactNode}){
  const notes=useContext(HelpContext)!;
  const content=useSyncExternalStore(notes.subscribe,notes.read,notes.read);
  return <span className="section-help-slot">{(!!content.length||!!reason)&&<HelpBubble label={`${title} · ${tz('Help','说明')}`}>
    {reason&&<div>{reason}</div>}{content}
  </HelpBubble>}</span>;
}
