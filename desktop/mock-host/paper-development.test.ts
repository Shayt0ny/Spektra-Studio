import {expect,it} from 'vitest';
import {MockHost} from './core';

it('advertises both paper fields, returns neutral defaults and accepts only bounded native values',async()=>{
  const host=new MockHost();
  const call=async(method:string,params:Record<string,unknown>={})=>host.handle({id:1,method,params});
  const hello=await call('hello');
  expect(hello.header.result).toMatchObject({capabilities:{backend:{paper_development:true}}});
  const schema=await call('params_schema');
  const fields=(schema.header.result as {fields:{name:string;default:unknown;live:boolean}[]}).fields;
  expect(fields).toHaveLength(156);
  expect(fields.find(f=>f.name==='print_contrast')).toMatchObject({default:1,live:false});
  expect(fields.find(f=>f.name==='developer_exhaustion')).toMatchObject({default:0,live:false});
  const opened=await call('open',{path:'/owned/a.tif'});
  const session=(opened.header.result as {session:string}).session;
  expect((await call('get_params',{session})).header.result).toMatchObject({params:{print_contrast:1,developer_exhaustion:0}});
  expect((await call('set_params',{session,delta:{print_contrast:1.3,developer_exhaustion:.4}})).header.result).toMatchObject({params:{print_contrast:1.3,developer_exhaustion:.4}});
  expect((await call('set_params',{session,delta:{print_contrast:2}})).header.ok).toBe(false);
  expect((await call('set_params',{session,delta:{developer_exhaustion:-.1}})).header.ok).toBe(false);
});
