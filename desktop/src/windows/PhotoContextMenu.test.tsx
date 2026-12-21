// @vitest-environment jsdom
import React,{act,type ReactNode} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const fake=vi.hoisted(()=>({state:{batchExporting:false,picked:[] as string[]},remove:vi.fn(),reveal:vi.fn(),init:vi.fn()}));
vi.mock('../state/session',()=>({sessionStore:{getState:()=>fake.state},useSession:(select:(s:typeof fake.state)=>unknown)=>select(fake.state),removePhotosFromView:fake.remove}));
vi.mock('../lighttable/library',()=>({useLibrary:(select:(s:unknown)=>unknown)=>select({photos:{}}),libraryStore:{getState:()=>({init:fake.init})}}));
vi.mock('../platform',()=>({platform:()=>({reveal:fake.reveal})}));
vi.mock('../i18n',()=>({tz:(en:string)=>en}));
vi.mock('@radix-ui/react-context-menu',()=>{
  const Box=({children}:{children:ReactNode})=><>{children}</>;
  const Item=({children,onSelect,...rest}:{children:ReactNode;onSelect?:()=>void;disabled?:boolean})=><button {...rest} onClick={onSelect}>{children}</button>;
  return {Root:Box,Trigger:Box,Portal:Box,Content:Box,Label:Box,Sub:Box,SubTrigger:Item,SubContent:Box,Item,Separator:()=>null};
});
vi.mock('@radix-ui/react-dialog',()=>({Root:({children,open}:{children:ReactNode;open:boolean})=>open?<>{children}</>:null,Portal:({children}:{children:ReactNode})=><>{children}</>,Overlay:()=>null,Content:({children}:{children:ReactNode})=><>{children}</>,Title:({children}:{children:ReactNode})=><>{children}</>}));
import {PhotoContextMenu} from './PhotoContextMenu';
let root:Root,div:HTMLDivElement;
const file={path:'C:/owned/one.raw',name:'one.raw',size:10,mtime_ms:1};
beforeEach(()=>{vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.clearAllMocks();fake.state={batchExporting:false,picked:[]};fake.remove.mockResolvedValue(undefined);div=document.createElement('div');document.body.append(div);root=createRoot(div);});
afterEach(async()=>{await act(async()=>root.unmount());div.remove();vi.unstubAllGlobals();});
const render=async(readOnly=false)=>act(async()=>root.render(<PhotoContextMenu file={file} readOnly={readOnly}><span>photo</span></PhotoContextMenu>));
const removeButton=()=>div.querySelector<HTMLButtonElement>('[data-testid="remove-photos-from-view"]')!;
it('removes the clicked photo alone or its existing multi-selection while retaining source-file semantics',async()=>{
  fake.state.picked=['C:/owned/other.raw'];await render();
  expect(removeButton().textContent).toContain('keep original');
  await act(async()=>removeButton().click());expect(fake.remove).toHaveBeenLastCalledWith([file.path]);
  fake.state.picked=[file.path,'C:/owned/two.raw'];await render();
  await act(async()=>removeButton().click());expect(fake.remove).toHaveBeenLastCalledWith(fake.state.picked);
  expect(fake.reveal).not.toHaveBeenCalled();expect(fake.init).not.toHaveBeenCalled();
});
it('disables software removal in readonly and export-busy views',async()=>{
  await render(true);expect(removeButton().disabled).toBe(true);await act(async()=>removeButton().click());
  fake.state.batchExporting=true;await render();expect(removeButton().disabled).toBe(true);await act(async()=>removeButton().click());
  expect(fake.remove).not.toHaveBeenCalled();
});
