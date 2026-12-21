// @vitest-environment jsdom
import React,{act}from'react';import{createRoot,type Root}from'react-dom/client';
import{afterEach,beforeEach,it,expect,vi}from'vitest';
const fake=vi.hoisted(()=>({enabled:true,last:0,busy:false,check:vi.fn(),paths:vi.fn(),open:vi.fn(),set:vi.fn()}));
vi.mock('../state/settings',()=>({useSettings:(fn:(s:unknown)=>unknown)=>fn({autoCheckUpdates:fake.enabled}),settingsStore:{getState:()=>({updateLastChecked:fake.last,set:fake.set})}}));
vi.mock('../state/session',()=>({useSession:(fn:(s:unknown)=>unknown)=>fn({batchExporting:fake.busy,hostState:{phase:'ready'}})}));
vi.mock('../lighttable/review',()=>({useLighttable:(fn:(s:unknown)=>unknown)=>fn({open:false})}));
vi.mock('../state/tutorial',()=>({useTutorial:(fn:(s:unknown)=>unknown)=>fn({open:false})}));
vi.mock('../host/transport',()=>({inTauri:()=>true}));
vi.mock('../platform',()=>({platform:()=>({appPaths:fake.paths,openUrl:fake.open})}));
vi.mock('../i18n',()=>({tz:(s:string)=>s}));
vi.mock('./updateCheck',()=>({checkWindowsUpdate:fake.check}));
import{UpdateNotice,automaticUpdateDue}from'./UpdateNotice';
let root:Root,div:HTMLDivElement;
const release={kind:'available',version:'1.0.14-win.1',asset:'Spektra-Studio-1.0.14-win.1-Windows-x64.zip',url:'https://github.com/Shayt0ny/Spektra-Studio/releases/tag/v1.0.14',downloadUrl:'https://github.com/Shayt0ny/Spektra-Studio/releases/download/v1.0.14/Spektra-Studio-1.0.14-win.1-Windows-x64.zip'};
beforeEach(()=>{vi.useFakeTimers();vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.clearAllMocks();fake.enabled=true;fake.last=0;fake.busy=false;fake.paths.mockResolvedValue({os:'windows',version:'1.0.13-win.1'});fake.check.mockResolvedValue(release);fake.open.mockResolvedValue(undefined);div=document.createElement('div');document.body.append(div);root=createRoot(div);});
afterEach(async()=>{await act(async()=>root.unmount());div.remove();vi.clearAllTimers();vi.useRealTimers();vi.unstubAllGlobals();});
async function mount(){await act(async()=>root.render(<UpdateNotice/>));}
async function check(){await act(async()=>vi.advanceTimersByTimeAsync(20000));await act(async()=>vi.advanceTimersByTimeAsync(500));}
it('delays a quiet check, shows a new Windows version and opens only the selected ZIP link',async()=>{
  await mount();expect(fake.check).not.toHaveBeenCalled();await check();
  expect(fake.check).toHaveBeenCalledWith('1.0.13-win.1');expect(document.querySelector('[data-update-notice]')).not.toBeNull();expect(fake.open).not.toHaveBeenCalled();
  const download=[...document.querySelectorAll('button')].find(b=>b.textContent==='Download Windows ZIP')!;await act(async()=>download.click());expect(fake.open).toHaveBeenCalledWith(release.downloadUrl);
});
it('never checks while disabled and respects the daily limit',async()=>{
  fake.enabled=false;await mount();await check();expect(fake.check).not.toHaveBeenCalled();
  fake.enabled=true;fake.last=Date.now()-1000;await mount();await check();expect(fake.check).not.toHaveBeenCalled();expect(automaticUpdateDue(Date.now(),Date.now()-86400001)).toBe(true);
});
it('defers the popup during batch work and hides network failures',async()=>{
  fake.busy=true;await mount();await check();expect(fake.check).toHaveBeenCalledOnce();expect(document.querySelector('[data-update-notice]')).toBeNull();
  fake.busy=false;await mount();await act(async()=>vi.advanceTimersByTimeAsync(500));expect(document.querySelector('[data-update-notice]')).not.toBeNull();
});
it('does not treat a failed request as an available update',async()=>{
  fake.check.mockResolvedValue({kind:'failed',reason:'offline'});await mount();await check();expect(document.querySelector('[data-update-notice]')).toBeNull();expect(fake.open).not.toHaveBeenCalled();
});
