import { describe, expect, it, vi } from 'vitest';

const R = new URL('../src/', import.meta.url).pathname;
describe('a link pasted into an open page', ()=>{
  it('link without a map place, on a page that follows the person',async()=>{ vi.resetModules(); const on:Record<string,()=>void>={};
    vi.stubGlobal('addEventListener',(k:string,f:()=>void)=>{on[k]=f;});vi.stubGlobal('requestAnimationFrame',()=>0);vi.stubGlobal('location',{hash:'#KCLE'});vi.stubGlobal('history',{replaceState(){}});vi.stubGlobal('fetch',async()=>new Response('',{status:404}));
    vi.doMock(R+'engine/client',()=>({engine:{setEnv:async()=>{},drop(){},cells:async()=>null,cacheInfo:async()=>null},engineEvents:{},national:{}}));vi.doMock(R+'national',()=>({startNational(){},refTime:()=>0}));
    const {useApp,boot}=await import(R+'state'); boot(); useApp.setState({me:[41,-83],follow:true,chase:true}); (globalThis as any).location.hash='#KFWS/v1/pREF_0.5'; on.hashchange(); const s=useApp.getState();  expect(s.station).toBe('KFWS'); expect(s.follow).toBe(false); });
});
