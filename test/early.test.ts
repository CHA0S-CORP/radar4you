import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const Z=(s:string)=>Date.parse(`2026-06-02T${s}:00Z`);
let n=0, server:(u:URL)=>unknown;
beforeEach(()=>{vi.resetModules();vi.useFakeTimers({toFake:['Date']});n=0;vi.stubGlobal('fetch',async(u:string)=>{n++;const r=server(new URL(u));return new Response(typeof r==='string'?r:JSON.stringify(r));});});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
const poly={type:'Polygon',coordinates:[[[-98,34],[-96,34],[-96,36],[-98,36],[-98,34]]]};
const R = new URL('../src/', import.meta.url).pathname;
describe('answers fetched before their time was over', ()=>{
  // a server that honors start and end, like api.weather.gov
  const warn={properties:{id:'w',event:'Tornado Warning',sent:new Date(Z('17:20')).toISOString(),ends:new Date(Z('18:20')).toISOString(),messageType:'Alert',parameters:{}},geometry:poly};
  const nws=(u:URL)=>({features:Date.now()>=Z('17:20')&&u.searchParams.get('event')!.includes('Tornado')&&Z('17:20')<=Date.parse(u.searchParams.get('end')!)&&Z('17:20')>=Date.parse(u.searchParams.get('start')!)?[warn]:[]});
  it('warnings: block asked early, later time asked after it ended',async()=>{ server=nws; const H=await import(R+'data/hazards');
    vi.setSystemTime(Z('15:30')); await H.pastHazards(Z('15:20')); vi.setSystemTime(Z('17:40')); const inside=(await H.pastHazards(Z('17:30'))).list.length; // block still open: refreshed
     expect(inside).toBe(1); });
  it('warnings: after the block closed',async()=>{ server=nws; const H=await import(R+'data/hazards'); vi.setSystemTime(Z('15:30')); await H.pastHazards(Z('15:20'));
    vi.setSystemTime(Z('18:05')); const a=await H.pastHazards(Z('17:30')); vi.setSystemTime(Z('23:30')); const b=await H.pastHazards(Z('17:30')); const k=n; vi.setSystemTime(Z('23:45')); await H.pastHazards(Z('17:30')); 
     expect.soft(a.list.length).toBe(1); expect.soft(b.list.length).toBe(1); expect.soft(n-k).toBe(0); });
  it('app state says ok',async()=>{ server=(u)=>u.hostname==='api.weather.gov'?nws(u):{features:[]};
    vi.doMock(R+'engine/client',()=>({engine:{setEnv:async()=>{},drop(){},cells:async()=>null,cacheInfo:async()=>null},engineEvents:{},national:{}})); vi.doMock(R+'national',()=>({startNational(){},refTime:()=>0}));
    const {useApp,refreshHazards}=await import(R+'state'); const go=async(end:string)=>{useApp.setState({mode:'archive',index:0,frames:[{id:'a'+end,time:Z(end)-3e5,state:'ready',got:0,total:0,rev:0,info:{time:Z(end)-3e5,end:Z(end)}}] as never});await refreshHazards();};
    vi.setSystemTime(Z('15:30')); await go('15:20'); vi.setSystemTime(Z('18:05')); await go('17:30'); const s=useApp.getState();  expect(s.hazards.length).toBe(1); });
  it('discussions, obs',async()=>{ const S=await import(R+'data/spc'),O=await import(R+'data/obs');
    server=(u)=>u.pathname.includes('mcd')?{features:Date.now()>=Z('16:40')?[{properties:{issue:'2026-06-02T16:40:00Z',expire:'2026-06-02T18:40:00Z',num:9,year:2026,product_id:'202606021640-KWNS-ACUS11-SWOMCD',watch_confidence:80},geometry:poly}]:[]}:'station,valid,lon,lat,tmpf,dwpf,drct,sknt,gust,mslp,alti,wxcodes\n'+['16:53','17:53'].filter(x=>Date.now()>=Z(x)).map(x=>`OKC,2026-06-02 ${x},-97.6,35.4,70,55,180,10,,1010,29.9,`).join('\n');
    vi.setSystemTime(Z('15:30')); await S.discussionsAt(Z('15:20')); vi.setSystemTime(Z('18:15')); const d=await S.discussionsAt(Z('17:30')); 
    vi.setSystemTime(Z('17:05')); const v={w:-98,s:35,e:-97,n:36}; await O.obsIn(v,Z('17:04')); vi.setSystemTime(Z('18:20')); const o=await O.obsIn(v,Z('17:58'));  expect.soft(d.list.length).toBe(1); expect.soft(o.list[0].t).toBe(Z('17:53')); });
});
