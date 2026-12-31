import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const T=Date.parse('2026-05-10T20:10:00Z'), M=60000;
const R = new URL('../src/', import.meta.url).pathname;
describe('outlooks and airport weather through a loop', ()=>{
  let app:any,spc:any,obs:any; const st=()=>app.getState(), put=(p:any)=>app.setState(p), O=(i:number)=>({id:'1.'+i,day:1,issued:i,begins:i,ends:i+864e5,areas:[]}), nap=(ms:number)=>vi.advanceTimersByTimeAsync(ms);
  beforeEach(async()=>{ vi.resetModules();vi.useFakeTimers(); const {create}=await import('zustand'); app=create(()=>({layers:{outlook:false,discussions:false,obs:false},outlookDay:1,mode:'archive',index:9,frames:[],viewRev:0,playing:false,drill:false,lesson:null,making:null,now:T,view:T,outlook:null,discussions:[],obs:[],spcNote:'',obsNote:''}));
    spc={askSpcAgain(){},outlookAt:vi.fn(async(t:number)=>({outlook:O(t>=T-10*M?T-10*M:T-300*M),missing:[]})),discussionsAt:vi.fn(async()=>({list:[],missing:[]}))};obs={askObsAgain(){},obsIn:vi.fn(async()=>({list:[1],missing:[],wide:false}))};
    vi.doMock(R+'state',()=>({useApp:app}));vi.doMock(R+'render/overlay',()=>({hazardTime:(s:any)=>s.view}));vi.doMock(R+'maps',()=>({maps:[{getBounds:()=>({getWest:()=>-98,getEast:()=>-97,getSouth:()=>35,getNorth:()=>36})}]}));vi.doMock(R+'data/spc',()=>spc);vi.doMock(R+'data/obs',()=>obs);
    (await import(R+'surface')).startSurface(); });
  afterEach(()=>vi.useRealTimers());
  const on=()=>put({layers:{outlook:true,discussions:true,obs:true}}), loop=async(n:number)=>{for(let i=0;i<n;i++){put({index:i%10,view:T-(9-i%10)*6*M});await nap(250);}};
  it('switched on during a loop, then stopped',async()=>{ put({playing:true});on();await loop(24); const said=st().spcNote; put({playing:false});await nap(1000);expect.soft(said).not.toBe('');expect.soft(st().spcNote).toBe('');expect(st().outlook).not.toBeNull(); });
  it('loop stopped on the very frame it was loaded for',async()=>{ on();await nap(1000);put({playing:true});await loop(10);put({playing:false});await nap(1000);expect(st().spcNote).toBe('');expect(st().obsNote).toBe(''); });
  it('older outlook frame in the loop',async()=>{ on();await nap(1000);put({playing:true});await loop(1); });
  it('slow load says so; old note does not survive a jump',async()=>{ spc.outlookAt.mockResolvedValueOnce({outlook:null,missing:[]});put({layers:{outlook:true}});await nap(1000);spc.outlookAt.mockReturnValue(new Promise(()=>{}));put({view:T+864e5,index:1});await nap(5000);expect(st().spcNote).toMatch(/Loading/); });
  it('making an animation (GIF or video)',async()=>{ on();await nap(1000);put({playing:false,making:0});const seen:string[]=[];for(let i=0;i<10;i++){put({index:i,view:T-(9-i)*6*M});await nap(300);seen.push(st().outlook?'drawn':'gone');}put({making:null,index:9});await nap(1000);expect.soft(st().outlook).not.toBeNull();expect(seen).not.toContain('gone'); });
});
