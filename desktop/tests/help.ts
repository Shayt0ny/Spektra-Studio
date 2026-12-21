import {act} from 'react';
import {vi} from 'vitest';
// JSDOM has no layout observer. Browser layout is covered in help-layout.spec.
export function helpEnvironment(){vi.stubGlobal('ResizeObserver',class{observe(){}unobserve(){}disconnect(){}});}
export async function openHelp(scope:ParentNode,index=0){
  helpEnvironment();
  const button=scope.querySelectorAll<HTMLButtonElement>('.help-trigger')[index];
  if(!button)throw new Error('Missing help trigger');
  await act(async()=>button.dispatchEvent(new MouseEvent('click',{bubbles:true})));
  const bubble=document.querySelector('.help-bubble');if(!bubble)throw new Error('Help did not open');return bubble;
}
