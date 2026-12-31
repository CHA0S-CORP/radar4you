/** Shaders and light for the "Real" view: the echo dressed as cloud, lit by the sun where it really was. */
type V3 = [number, number, number];

/* Shared: box units are x,y in -1..1 and z in 0..u_z; "km" is unstretched kilometres. */
const COMMON = `
const float FALLMAX=8.*.3; /* the full extinction would hide the storm behind its own rain from every side, so it is thinned evenly */
uniform highp sampler3D u_c,u_c0,u_n; uniform vec3 u_mv; uniform float u_z,u_half,u_top,u_base; uniform vec4 u_cut; uniform vec3 u_lb; /* box units covered by one km towards the light */
vec3 tc(vec3 p){ return vec3(p.xy*.5+.5,p.z/u_z); }
/* Between two scans: the last one moves on along the storm's track while it turns into the new one. u_mv: the whole way, and how much of it is done. 1 when nothing moves.
   R cloud, G extinction in what falls (as a root), B its kind: 0 snow, .5 rain, 1 hail, A liquid water in the column (VIL). */
vec4 C(vec3 k){ if(u_mv.z>=1.) return textureLod(u_c,k,0.); return mix(textureLod(u_c0,k-vec3(u_mv.xy*u_mv.z,0.),0.),textureLod(u_c,k+vec3(u_mv.xy*(1.-u_mv.z),0.),0.),u_mv.z); }
vec3 kmOf(vec3 p){ return vec3(p.xy*u_half,p.z/u_z*u_top); }
/* Cloud water, 0..1. s is the soft echo envelope; noise eats into its thin parts so edges billow while cores stay solid.
   Thin echo keeps only part of the noise: otherwise just the noise peaks survive and it breaks into rows of identical specks.
   lod is the footprint of one sample in the fine noise, so far cloud blurs instead of shimmering.
   Noise is only looked up where it can still change the answer: the early ways out below give exactly what the whole sum would. */
float icy(float z){ return smoothstep(7.5,11.,z); }
float cloud(vec3 km,float s,float lod,bool fine){
  /* below the base, or an envelope so thin that even the strongest noise leaves nothing of it */
  if(s<=.004||km.z<u_base-.8) return 0.;
  float ice=icy(km.z); if(ice<=0.&&s<.23) return 0.; vec4 n=textureLod(u_n,km/vec3(13.,13.,11.),max(0.,lod-1.7)); float hi=.5, mi=.5, k=smoothstep(.12,.5,s);
  /* The fine billows shift e by no more than this. They do not matter in solid cloud, in clear gaps, or in the ice sheet, which has none */
  bool look=fine; if(fine){ if(ice>=1.) look=s>.8; else if(ice<=0.){ float e0=(1.-n.r)*.8-.06, e1=e0+.12+.4*(1.-.35*s); if(s-mix(max(e0,.46),e0,k)+.1<=0.) return 0.; look=!(km.z>u_base+1.&&s-mix(max(e1,.46),e1,k)+.1>=.126); } }
  if(look){ hi=textureLod(u_n,(km+vec3(n.b,n.r,n.a)*1.3)/vec3(4.1,4.1,3.7),lod).g; if(lod<2.5) mi=mix(textureLod(u_n,(km.yzx+vec3(n.a,n.b,n.r)*.5)/1.37,lod+1.6).g,.5,smoothstep(1.2,2.5,lod)); }
  float b=smoothstep(u_base-.2,u_base+.35,km.z+(n.r-.5)*.9+(hi-.5)*.25);
  float e=(1.-n.r)*.8+(1.-hi)*.4*(1.-.35*s)+(.5-mi)*.1, d=s-mix(max(e,.46),e,k)+.1, body=clamp(d*8.,0.,1.);
  /* Ice aloft: no billows, a smooth sheet that thins out into streaks at its rim */
  if(ice>0.){ vec3 w=vec3(km.x*.8+km.y*.6+(n.b-.5)*3.,(km.y*.8-km.x*.6)*.2,km.z*.55); float fib=textureLod(u_n,w.yxz/vec3(2.6,14.,9.),max(0.,lod-.5)).b*.55+textureLod(u_n,w.yxz/vec3(1.1,6.,4.),lod).r*.45;
    float rim=1.-smoothstep(.2,.8,s), sheet=clamp((s-.06-(.62-fib)*mix(.25,1.5,rim)-(1.-n.r)*.12)*1.5,0.,1.); sheet*=mix(.5,.06,rim); body=mix(body,sheet,ice*(1.-.5*smoothstep(.8,1.,s))); }
  return body*b;
}
/* Rain, snow and hail below the base, extinction per km. How much comes from the measured rain rate; only the streaks are made up. Snow drifts in soft veils. */
float rain(vec3 km,vec4 v,float lod){
  if(v.g<.02||km.z>u_base+1.2) return 0.;
  float snow=clamp(1.-2.*v.b,0.,1.), st=textureLod(u_n,vec3(km.xy/5.+km.z*mix(.02,.12,snow),.37+km.z/60.),max(0.,lod-.3)).r-.55;
  return v.g*v.g*FALLMAX*clamp(1.+st*mix(2.6,1.2,snow),.1,2.)*(1.-smoothstep(u_base,u_base+1.2,km.z));
}
/* The real ground. u_gs turns box units into half widths of the ground's own square; u_gmax is its highest point in box units, 0 when there is none. */
uniform sampler2D u_h0,u_h1; uniform vec3 u_gs; uniform float u_gmax;
float ground(vec2 w){ if(u_gmax<=0.) return 0.; vec2 g=w*u_gs.x+u_gs.yz; float m=max(abs(g.x),abs(g.y)), f=smoothstep(3.6,3.95,m), h=0.; if(f<1.) h=textureLod(u_h0,g/8.+.5,0.).r*(1.-f); if(f>0.) h+=textureLod(u_h1,g/36.+.5,0.).r*f*(1.-smoothstep(15.,17.8,m)); return h*u_z/u_top; }
/* How far along a line of sight the ground is. Huge when it is not met. */
float meet(vec3 e,vec3 d){ float flat0=d.z<-1e-4?-e.z/d.z:1e9; if(u_gmax<=0.) return flat0; float t=0.; if(e.z>u_gmax){ if(d.z>=0.) return 1e9; t=(e.z-u_gmax)/-d.z; } float t0=t;
  for(int i=0;i<110&&t<24.;i++){ vec3 p=e+d*t; float gap=p.z-ground(p.xy); if(gap<0.){ float a=t0,b=t; for(int k=0;k<6;k++){ float m=(a+b)*.5; vec3 c=e+d*m; if(c.z<ground(c.xy)) b=m; else a=m; } return b; } if(d.z>0.&&p.z>u_gmax) return 1e9; t0=t; t+=max(gap*.55,.0025+.006*t); }
  return flat0; }
const float SC=7.5; /* extinction per km */ const float SG=3.4; /* the same for light that scatters its way through */ const float LK=.06;
`;

/** Tileable noise: R billowed low frequency, G fine billows, B and A soft values for warping. */
export const NOISE = `in vec2 q; out vec4 o; uniform float u_w;
vec3 h3(vec3 p){ uvec3 v=uvec3(ivec3(p)+7)*uvec3(1664525u,1013904223u,374761393u); v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; v^=v>>16u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; return vec3(v&0xffffu)/65535.; }
float worley(vec3 p,float f){ p*=f; vec3 i=floor(p),r=p-i; float m=9.; for(int z=-1;z<=1;z++)for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec3 c=vec3(x,y,z),d=c+h3(mod(i+c,f))-r; m=min(m,dot(d,d)); } return 1.-clamp(sqrt(m),0.,1.); }
float grad(vec3 p,float f){ p*=f; vec3 i=floor(p),r=p-i,u=r*r*r*(r*(r*6.-15.)+10.); float s=0.; for(int k=0;k<8;k++){ vec3 c=vec3(k&1,(k>>1)&1,k>>2),g=h3(mod(i+c,f))*2.-1.,w=mix(1.-u,u,c); s+=w.x*w.y*w.z*dot(g,r-c); } return s; }
void main(){ vec3 p=vec3(q*.5+.5,u_w);
  float per=grad(p,4.)+.5*grad(p,8.)+.25*grad(p,16.), w1=worley(p,4.)*.6+worley(p,8.)*.27+worley(p,16.)*.13, w2=worley(p,6.)*.52+worley(p,12.)*.3+worley(p,24.)*.18;
  o=vec4(clamp(w1*1.15+per*.45-.08,0.,1.),clamp(w2*1.3-.12,0.,1.),clamp(per*.8+.5,0.,1.),clamp(grad(p+.31,5.)*.9+.5,0.,1.)); }`;

/** Echo to cloud envelope. Radar misses small droplets, so the envelope reaches a little past the echo, more so aloft. */
export const ENVELOPE = `in vec2 q; out vec4 o; uniform highp sampler3D u_v,u_n; uniform sampler2D u_fall; uniform float u_w,u_half,u_top,u_base,u_lo,u_span,u_fz;
void main(){ vec3 c=vec3(q*.5+.5,u_w); float km=u_w*u_top, ice=smoothstep(6.5,10.5,km), r=mix(1.1,2.6,ice); vec3 e=vec3(r/(2.*u_half),r/(2.*u_half),mix(.35,.7,ice)/u_top);
  float s=0.,w=0.,m=0.; for(int z=-1;z<=1;z++)for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec3 d=vec3(x,y,z); float g=exp(-.55*dot(d,d)),v=texture(u_v,c+d*e).r; s+=v*g; w+=g; m=max(m,v); }
  /* A storm bigger than the box would end in flat walls; let it break up raggedly instead */
  vec2 a4=q*q*q*q; float n=textureLod(u_n,vec3(q*max(u_half/21.,.9),km/16.),0.).r, edge=smoothstep(0.,.2,1.-pow(a4.x+a4.y,.25)+(n-.55)*.3)*smoothstep(0.,.02,1.-max(abs(q.x),abs(q.y)));
  /* The anvil is thin ice that echoes weakly. Up there much less counts as cloud, and a wide look around smooths the steps between beams */
  float v0=mix(s/w,m,.4); if(ice>0.){ float a=0.,aw=0.; for(int k=0;k<16;k++){ float h=float(k)*2.39996, q1=sqrt((float(k)+.5)/16.); vec3 d=vec3(cos(h)*q1,sin(h)*q1,(float(k&3)-1.5)*.5); float g=exp(-1.4*q1*q1); a+=texture(u_v,c+d*vec3(5./(2.*u_half),5./(2.*u_half),.9/u_top)).r*g; aw+=g; } v0=mix(v0,mix(s/w,a/aw,.6),ice); }
  float lo=max(.02,u_lo-.13*ice), env=smoothstep(lo,lo+u_span*mix(1.,.62,ice),v0)*edge*smoothstep(1.,.96,u_w);
  /* What falls. Above the lowest beam it is what was measured at that height, so rain that dries up on its way down ends in the air. Below, the rain rate near the ground holds */
  vec4 f=texture(u_fall,c.xy); float beam=f.b*8., dbz=min(texture(u_v,c).r*90.-10.,53.), mm=dbz<15.?0.:pow(pow(10.,dbz*.1)/300.,.714), dim=mix(f.r*f.r*8.,.337*pow(mm,.63),smoothstep(beam,beam+.6,km));
  float snow=smoothstep(u_fz-.35,u_fz+.15,km), hail=smoothstep(.1,.5,f.g)*(1.-snow); dim*=mix(1.,4.,snow); /* snow hides far more than the same amount of rain */
  o=vec4(env,sqrt(clamp(dim*edge/8.,0.,1.)),.5+.5*hail-.5*snow,f.a); }`;

/** Light reaching each point: R from the sun or moon, G from the sky overhead. Stored as exp(-depth * LK). */
export const LIGHT = `in vec2 q; out vec4 o; uniform float u_w;` + COMMON + `
float ext(vec3 p){ vec3 c=tc(p); if(any(lessThan(c,vec3(0.)))||any(greaterThan(c,vec3(1.)))) return 0.; vec3 k=kmOf(p); vec4 v=C(c); return cloud(k,v.r,2.7,false)*SG*1.5+rain(k,v,1.); }
void main(){ vec3 p=vec3(q,u_w*u_z), h=(mix(vec3(-1.,-1.,0.),vec3(1.,1.,u_z),step(vec3(0.),u_lb))-p)/(u_lb+mix(vec3(-1e-6),vec3(1e-6),step(vec3(0.),u_lb)));
  float t1=min(min(h.x,min(h.y,h.z)),45.), a=0., x0=0.; const int N=30;
  for(int i=0;i<N;i++){ float f=float(i+1)/float(N), x=t1*f*f; a+=ext(p+u_lb*mix(x0,x,.5))*(x-x0); x0=x; }
  float up=0., du=(u_z-p.z)/10.; for(int i=0;i<10;i++) up+=ext(p+vec3(0,0,du*(float(i)+.5)))*(u_top*(1.-u_w)/10.);
  o=vec4(exp(-a*LK),exp(-up*LK),0.,1.); }`;

const SKY = `
uniform vec3 u_l,u_s,u_lc,u_zen,u_hor,u_amb,u_gnd; uniform float u_exp,u_night;
vec3 sky(vec3 d){ float h=max(d.z,0.), c=max(dot(d,u_s),0.); vec2 fd=normalize(d.xy+1e-5),fs=normalize(u_s.xy+1e-5); float dusk=(1.-smoothstep(.1,.42,abs(u_s.z+.02)))*(1.-smoothstep(.06,.16,-u_s.z)), toward=dot(fd,fs)*.5+.5;
  vec3 hor=mix(u_hor,mix(vec3(.23,.2,.27),vec3(.82,.42,.17),toward*toward),dusk*.8), k=mix(hor,u_zen,1.-exp(-h*mix(3.6,4.6,dusk)));
  float low=exp(-h*5.)*(1.-smoothstep(.12,.55,abs(u_s.z))); k+=u_lc*(pow(c,6.)*.035*low+pow(c,48.)*.07+pow(c,900.)*1.2)*(1.-u_night); return k; }
vec3 tone(vec3 c){ c*=u_exp; c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14); return pow(clamp(c,0.,1.),vec3(1./2.2)); }`;

/** Sky, haze and ground, with the storm's shadow on the ground. */
export const BACKDROP = `in vec2 q; out vec4 o; uniform sampler2D u_p0,u_p1,u_p2; uniform vec3 u_eye,u_r,u_u,u_f; uniform vec2 u_tan; uniform vec2 u_size; uniform float u_mix; /* the previous scan, while its shadow fades out */` + COMMON + SKY + `
float shade(bool old,vec3 g){ float tau=0., t1=min(u_top/u_l.z,3.2*u_half), x0=0.; for(int i=0;i<36;i++){ float x=t1*float(i+1)/36.; vec3 p=g+u_lb*(x+x0)*.5, k=tc(p); if(all(greaterThan(k,vec3(0.)))&&all(lessThan(k,vec3(1.)))){ vec3 z=kmOf(p); vec4 v=old?textureLod(u_c0,k,0.):C(k); tau+=(cloud(z,v.r,3.7,false)*SG*.5+rain(z,v,1.))*(x-x0); } x0=x; } return mix(.03,1.,exp(-tau*.35)); }
float h1(vec2 p){ uvec2 v=uvec2(ivec2(p)+32768)*uvec2(1597334677u,3812015801u); uint n=(v.x^v.y)*1597334677u; return float(n>>16)/65535.; }
void main(){ vec3 d=normalize(u_f+q.x*u_tan.x*u_r+q.y*u_tan.y*u_u), c=sky(d); 
  float t=meet(u_eye,d); if(t<1e8){ vec2 w=(u_eye+d*t).xy; float gz=ground(w); vec2 km=w*u_half; /* worked out, not measured from neighbours: those may lie on the next ridge */ float pa=t*u_half*2.*u_tan.y/u_size.y, px=pa/max(.06,-d.z+.03), pm=sqrt(pa*px); /* a pixel's footprint: across, along the view, and between */
    /* Decorative farmland on a half-mile grid; it fades out before it can shimmer */
    vec2 cell=floor(km/.805), fw=vec2(px*.7)+1e-6; float f=h1(cell), fade=1.-smoothstep(.12,.7,px);
    /* Roads never get thinner than a pixel, only fainter, or they turn into crawling dashes */
    vec2 m=.5-abs(fract(km/1.609)-.5), rw=max(vec2(.016),fw/1.609), rd=(1.-smoothstep(rw*.4,rw*1.3,m))*min(vec2(1.),.02/rw); float road=max(rd.x,rd.y)*fade;
    /* Two scales at unrelated sizes and angles, so the texture never shows as a repeating tile */
    float lg=log2(max(px,1e-4)/.7), lm=log2(max(px,1e-4)/.14); vec2 k2=mat2(.8,.6,-.6,.8)*km, k3=mat2(.47,-.88,.88,.47)*km;
    float big=textureLod(u_n,vec3(km/46.,.3),max(0.,lg)).b*.6+textureLod(u_n,vec3(k2/171.,.7),max(0.,lg-1.9)).b*.4, mid=mix(.55,textureLod(u_n,vec3(k3/9.,.6),max(1.,lm)).r*.6+textureLod(u_n,vec3(k2/23.,.15),max(0.,lm-1.3)).r*.4,1.-smoothstep(.4,2.5,px));
    vec3 a=mix(vec3(.050,.075,.026),vec3(.115,.098,.052),clamp(mix(.4,f,.55*fade)+(big-.5)*.9,0.,1.)); a*=.72+.5*mid; a=mix(a,vec3(.16,.14,.11),road*.5);
    vec3 nm=vec3(0.,0.,1.); float hill=1.;
    if(u_gmax>0.){ vec2 g=w*u_gs.x+u_gs.yz; float r=max(abs(g.x),abs(g.y)), l=log2(max(pm*u_gs.x/u_half,1e-6)); /* the footprint in half widths */
      vec4 p2=textureLod(u_p2,g/36.+.5,max(0.,l+log2(1536./36.))), p1=textureLod(u_p1,g/8.+.5,max(0.,l+log2(1536./8.))), p0=textureLod(u_p0,g/2.6+.5,max(0.,l+log2(2048./2.6)));
      vec4 p=p2; p.a*=1.-smoothstep(14.,17.5,r); p=mix(p,p1,p1.a*(1.-smoothstep(3.4,3.9,r))); p=mix(p,p0,p0.a*(1.-smoothstep(1.1,1.27,r)));
      /* Closer than the photo can show, a little made-up roughness keeps it from looking smeared */
      float near=1.-smoothstep(.04,.4,pm), rough=textureLod(u_n,vec3(km/1.7,.2),max(0.,log2(max(pm,1e-5)/.027))).g*.4+textureLod(u_n,vec3(k2/.61,.8),max(0.,log2(max(pm,1e-5)/.0095))).r*.35+textureLod(u_n,vec3(k3/.17,.4),max(0.,log2(max(pm,1e-5)/.0027))).g*.25; vec3 photo=pow(p.rgb,vec3(1.15))*.72*mix(vec3(1.),mix(vec3(.5,.56,.42),vec3(1.4,1.36,1.3),smoothstep(.2,.8,rough)),near);
      a=mix(a,photo,p.a);
      float e=max(px*1.5/u_half,.012/u_gs.x), up=u_top/u_z/(2.*e*u_half); nm=normalize(vec3((ground(w-vec2(e,0.))-ground(w+vec2(e,0.)))*up,(ground(w-vec2(0.,e))-ground(w+vec2(0.,e)))*up,1.));
      if(u_l.z>.01){ float s=.25; for(int i=0;i<16;i++){ vec3 c=vec3(w,gz)+u_lb*s; if(c.z>u_gmax) break; hill=min(hill,1.-smoothstep(-.02,.12,(ground(c.xy)-c.z)*u_top/u_z)); s*=1.45; } } }
    float sh=1.; vec2 wc=w*.5+.5; if(u_l.z>.01){ sh=shade(false,vec3(w,gz)); if(u_mix<1.) sh=mix(shade(true,vec3(w,gz)),sh,u_mix); }
    float open=1.; if(all(lessThan(abs(w),vec2(1.)))){ float o1=C(vec3(wc,.4)).r; if(u_mix<1.) o1=mix(textureLod(u_c0,vec3(wc,.4),0.).r,o1,u_mix); open=1.-.6*o1; }
    vec3 lit=a*(u_lc*max(dot(nm,u_l),0.)*sh*hill*1.1+u_amb*1.25*open*(.55+.45*nm.z)), far=sky(normalize(vec3(d.xy,.015)));
    c=mix(far,lit,exp(-t*.075)); }
  o=vec4(tone(c)+(h1(gl_FragCoord.xy)-.5)/255.,1.); }`;

/** The storm itself. Premultiplied linear light, averaged over many jittered passes when the view is still. */
export const MARCH = `in vec2 q; layout(location=0) out vec4 o; layout(location=1) out float o_t; uniform float u_pix; uniform vec3 u_eye,u_r,u_u,u_f; uniform vec2 u_tan,u_px; uniform highp sampler3D u_li,u_li0; uniform float u_seed,u_dt; uniform int u_steps,u_nf; uniform vec4 u_fl[16];` + COMMON + SKY + `
vec2 L(vec3 k){ if(u_mv.z>=1.) return textureLod(u_li,k,0.).rg; return mix(textureLod(u_li0,k-vec3(u_mv.xy*u_mv.z,0.),0.).rg,textureLod(u_li,k+vec3(u_mv.xy*(1.-u_mv.z),0.),0.).rg,u_mv.z); }
float hg(float c,float g){ float k=g*g; return (1.-k)/pow(1.+k-2.*g*c,1.5); }
vec3 bolts(vec3 p){ float s=0.; vec3 k=kmOf(p); for(int i=0;i<u_nf;i++){ vec3 d=k-kmOf(u_fl[i].xyz); float r=dot(d,d); s+=u_fl[i].w*(exp(-r/9.)*2.4+exp(-sqrt(r)/5.)*.55); } return vec3(.74,.8,1.)*.75*s/(1.+.8*s); } /* a cluster of flashes glows, it never burns out to white */
void main(){ vec2 qq=q+u_px; vec3 d=normalize(u_f+qq.x*u_tan.x*u_r+qq.y*u_tan.y*u_u), a0=(vec3(-1.,-1.,0.)-u_eye)/d, a1=(vec3(1.,1.,u_z)-u_eye)/d, lo=min(a0,a1), hi=max(a0,a1);
  float t0=max(max(lo.x,lo.y),max(lo.z,0.)), t1=min(hi.x,min(hi.y,hi.z)); float cd=dot(d.xy,u_cut.xy), ce=u_cut.z-dot(u_eye.xy,u_cut.xy); if(u_cut.w>0.){ if(cd>0.) t0=max(t0,ce/cd); else if(cd<0.) t1=min(t1,ce/cd); }
  o=vec4(0.); o_t=0.; if(t1<=t0) return; if(u_gmax>0.){ t1=min(t1,meet(u_eye,d)); if(t1<=t0) return; }
  float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+u_seed*.61803399), kpb=length(vec3(d.xy*u_half,d.z*u_top/u_z)), dt=u_dt/kpb, t=t0+dt*j, T=1., tw=0., aw=0.; vec3 acc=vec3(0.);
  float cs=dot(d,u_l), ph0=mix(hg(cs,.72),hg(cs,-.25),.45), ph1=mix(hg(cs,.4),hg(cs,-.12),.5);
  for(int i=0;i<u_steps&&t<t1;i++){ vec3 p=u_eye+d*t, k=tc(p), km=kmOf(p); vec4 v=C(k); float lod=clamp(log2(t*kpb*u_pix/.11),0.,4.), den=cloud(km,v.r,lod,true), rn=rain(km,v,lod), ex=den*SC+rn;
    if(ex>.002){ vec2 li=vec2(L(tc(p+u_lb*1.3)).r,L(k).g); /* the first kilometre is looked at closely below */ float tau=-log(max(li.r,.004))/LK, up=-log(max(li.g,.004))/LK, near=0.;
      /* Three short looks towards the light, with full detail, carve the individual turrets */
      if(den>0.){ for(int s=0;s<3;s++){ float r=s==0?.13:s==1?.4:1.; vec3 p2=p+u_lb*r, k2=kmOf(p2); near+=cloud(k2,C(tc(p2)).r,lod+1.2+float(s)*.4,s<2)*(s==0?.25:s==1?.4:.65); } near*=SG; }
      float tt=tau*.5+near*1.6, pw=1.-.5*exp(-ex*.5-near*.9);
      float sun=(ph0*exp(-tt)+.5*ph1*exp(-tt*.3)+.17*exp(-tt*.09))*pw;
      float hgt=km.z/u_top, ao=.1+.9*exp(-up*.06); ao*=mix(.5,1.,smoothstep(u_base-.3,u_base+4.,km.z))*(1.-.35*clamp(near*.25,0.,1.));
      vec3 c=u_lc*sun*mix(.25,.36,u_night)+mix(u_hor,u_amb,.8)*ao*(.52+.6*u_night)+u_gnd*(1.-hgt)*exp(-max(km.z-u_base,0.)*.5)*.35;
      /* The more water hangs in the column, the less light gets through to its base */
      float wet=smoothstep(.05,.8,v.a)*(1.-smoothstep(u_base,u_base+2.8,km.z)); c*=1.-.5*wet;
      vec3 rc=(u_hor*.3+u_amb*.1)*mix(.5,1.,exp(-up*.03))+u_lc*(.05*exp(-tau*.12)+.03*hg(cs,.75)*exp(-tau*.5)); /* rain: grey, mostly back-lit by the horizon */
      rc*=1.-.3*wet; float white=v.b<.5?1.-2.*v.b:(2.*v.b-1.)*.7; rc=mix(rc,(u_hor*.5+u_amb*.35)*exp(-up*.03)+u_lc*(.12*exp(-tau*.12)),white); /* snow and hail scatter light, rain mostly lets it through */
      vec3 col=mix(rc,c,den*SC/ex); if(u_nf>0) col+=bolts(p)*mix(.12,1.,den*SC/ex);
      float ds=dt*(den>.25?.36:den>0.?.5:.8), tr=exp(-ex*ds*kpb), w=T*(1.-tr); acc+=w*col; tw+=w*t; aw+=w; T*=tr; if(T<.012){ T=0.; break; } t+=ds; }
    else t+=dt*(v.r<.01&&v.g<.02?2.:v.r<.01?1.:.5); }
  float al=1.-T; if(al<.002) return; if(aw>0.){ float hz=exp(-tw/aw*.03); acc=mix(sky(normalize(vec3(d.xy,max(d.z,.02))))*al,acc,hz); o_t=tw/aw; } o=vec4(acc,al); }`;

/** Light of one flash on cloud, rain and ground, at low resolution. It is kept apart from the storm, so a flash costs next to nothing and never disturbs the settled picture. */
export const GLOW = `in vec2 q; layout(location=0) out vec4 o; layout(location=1) out float o_t; uniform vec3 u_eye,u_r,u_u,u_f; uniform vec2 u_tan; uniform int u_np; uniform vec4 u_pt[4];` + COMMON + `
float lit(vec3 k){ float s=0.; for(int i=0;i<u_np;i++){ vec3 d=k-u_pt[i].xyz; float r=dot(d,d); s+=u_pt[i].w*(exp(-r/7.)*1.1+exp(-sqrt(r)/4.2)*.5); } return s; }
void main(){ vec3 d=normalize(u_f+q.x*u_tan.x*u_r+q.y*u_tan.y*u_u), a0=(vec3(-1.,-1.,0.)-u_eye)/d, a1=(vec3(1.,1.,u_z)-u_eye)/d, lo=min(a0,a1), hi=max(a0,a1);
  float t0=max(max(lo.x,lo.y),max(lo.z,0.)), t1=min(hi.x,min(hi.y,hi.z)), cd=dot(d.xy,u_cut.xy), ce=u_cut.z-dot(u_eye.xy,u_cut.xy), T=1., s=0.; if(u_cut.w>0.){ if(cd>0.) t0=max(t0,ce/cd); else if(cd<0.) t1=min(t1,ce/cd); }
  float tg=meet(u_eye,d); t1=min(t1,tg); if(t1>t0){ float kpb=length(vec3(d.xy*u_half,d.z*u_top/u_z)), dt=(t1-t0)/110., t=t0+dt*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    for(int i=0;i<110;i++,t+=dt){ vec3 p=u_eye+d*t, km=kmOf(p); vec4 v=C(tc(p)); float c=cloud(km,v.r,1.8,true)*SG, r=rain(km,v,2.), ex=c+r; if(ex<.002) continue; /* Light bounces its way out of a cloud, so it reaches the eye from deeper than the cloud can be seen into */ float tr=exp(-ex*.22*dt*kpb); s+=T*(1.-tr)*lit(km)*mix(.3,1.,c/ex); T*=tr; if(T<.02) break; } }
  if(tg<1e8) s+=T*.4*lit(kmOf(u_eye+d*tg));
  o=vec4(s,s,s,1.); o_t=0.; }`;
/** Lays that light over the finished picture. Drawn as a screen, so bright cloud gets brighter but never burns out. */
export const FLARE = `in vec2 q; out vec4 o; uniform sampler2D u_t; uniform float u_k;
void main(){ vec2 p=q*.5+.5, e=1.2/vec2(textureSize(u_t,0)); float s=texture(u_t,p).r*.36; for(int i=0;i<4;i++) s+=texture(u_t,p+e*vec2(float(i&1)*2.-1.,float(i>>1)*2.-1.)).r*.16; o=vec4(1.-exp(-s*u_k*vec3(.78,.86,1.15)),0.); }`;
/** The channel itself, dimmed by the cloud and rain in front of each point. */
export const SPARK_V = `layout(location=0) in vec3 a; layout(location=1) in vec3 b; layout(location=2) in vec3 s; uniform mat4 u_m; uniform vec2 u_size; uniform float u_ppk; uniform vec3 u_eye; out float w; out float v_l;` + COMMON + `
void main(){ vec4 A=u_m*vec4(a,1.), B=u_m*vec4(b,1.), P=s.z>.5?B:A; vec3 g=s.z>.5?b:a, e=vec3(g.xy,g.z*u_z); w=s.x; v_l=0.; gl_Position=vec4(2.,2.,2.,1.);
  if(A.w<.03||B.w<.03||(u_cut.w>0.&&dot(e.xy,u_cut.xy)<u_cut.z)||e.z<ground(e.xy)) return;
  vec3 d=e-u_eye; float len=length(d), T=0.; d/=len; vec3 a0=(vec3(-1.,-1.,0.)-u_eye)/d, a1=(vec3(1.,1.,u_z)-u_eye)/d, lo=min(a0,a1); float t0=clamp(max(max(lo.x,lo.y),lo.z),0.,len), cd=dot(d.xy,u_cut.xy); if(u_cut.w>0.&&cd>0.) t0=max(t0,min(len,(u_cut.z-dot(u_eye.xy,u_cut.xy))/cd));
  float dt=(len-t0)/48., kpb=length(vec3(d.xy*u_half,d.z*u_top/u_z)); for(int i=0;i<48;i++){ vec3 p=u_eye+d*(t0+dt*(float(i)+.5)), km=kmOf(p); vec4 v=C(tc(p)); T+=cloud(km,v.r,2.5,false)*SG*.7+rain(km,v,2.)*.3; }
  /* Cloud really hides the channel. Some of it is let through, or most flashes could not be told from a glow */ v_l=mix(.42,1.,exp(-T*dt*kpb))*mix(.4,1.,s.y);
  vec2 x=(B.xy/B.w-A.xy/A.w)*u_size, n=dot(x,x)>1e-6?normalize(x):vec2(1.,0.); float r=clamp(.045*u_ppk/P.w,u_size.y/480.,u_size.y/160.)*mix(.55,1.,s.y)*5.;
  gl_Position=vec4(P.xy+(vec2(-n.y,n.x)*s.x*r+n*(s.z-.5)*r*.2)*P.w*2./u_size,0.,P.w); }`;
export const SPARK = `in float w; in float v_l; out vec4 o; uniform float u_k; void main(){ float x=abs(w), core=1.-smoothstep(.12,.3,x), halo=pow(1.-x,2.5)*.5; o=vec4((vec3(1.)*core+vec3(.55,.66,1.)*halo)*min(1.,v_l*u_k),0.); }`;

/** Folds the newest jittered sample into the running average. While the camera moves, the average is first carried along with the cloud:
 *  each pixel knows how far away its cloud is, so it can look up where that cloud was one picture earlier. Anything the new sample contradicts is pulled back to it. */
export const RESOLVE = `in vec2 q; layout(location=0) out vec4 o; layout(location=1) out float o_t; uniform sampler2D u_a,u_b,u_at,u_bt; uniform mat4 u_was; uniform vec3 u_eye,u_r,u_u,u_f; uniform vec2 u_tan; uniform float u_new,u_far; uniform bool u_moved,u_free;
/* Catmull-Rom lookup: a plain bilinear one would blur the average a little more with every picture */
vec4 crisp(vec2 uv){ vec2 n=vec2(textureSize(u_b,0)), p=uv*n, c=floor(p-.5)+.5, f=p-c, w0=f*(-.5+f*(1.-.5*f)), w1=1.+f*f*(-2.5+1.5*f), w2=f*(.5+f*(2.-1.5*f)), w3=f*f*(-.5+.5*f), w=w1+w2, a=(c-1.)/n, b=(c+w2/w)/n, d=(c+2.)/n;
  vec4 r=texture(u_b,b)*w.x*w.y+texture(u_b,vec2(b.x,a.y))*w.x*w0.y+texture(u_b,vec2(b.x,d.y))*w.x*w3.y+texture(u_b,vec2(a.x,b.y))*w0.x*w.y+texture(u_b,vec2(d.x,b.y))*w3.x*w.y; return max(r/(w.x*w.y+w.x*(w0.y+w3.y)+w.y*(w0.x+w3.x)),0.); }
void main(){ ivec2 i=ivec2(gl_FragCoord.xy), top=textureSize(u_a,0)-1; vec4 c=texelFetch(u_a,i,0); float t=texelFetch(u_at,i,0).r; vec2 uv=q*.5+.5;
  if(u_new>=1.){ o=c; o_t=t; return; }
  if(!u_moved){ o=mix(texture(u_b,uv),c,u_new); o_t=t>0.?t:texture(u_bt,uv).r; return; }
  vec4 m=vec4(0.),s=vec4(0.); float near=0.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ ivec2 k=clamp(i+ivec2(x,y),ivec2(0),top); vec4 v=texelFetch(u_a,k,0); m+=v; s+=v*v; float z=texelFetch(u_at,k,0).r; if(z>0.&&(near==0.||z<near)) near=z; }
  m/=9.; s=sqrt(max(s/9.-m*m,0.)); o_t=t; if(t<=0.) t=near>0.?near:u_far;
  vec4 w=u_was*vec4(u_eye+normalize(u_f+q.x*u_tan.x*u_r+q.y*u_tan.y*u_u)*t,1.); vec2 p=w.xy/w.w; if(w.w<=0.||any(greaterThan(abs(p),vec2(1.)))){ o=c; return; }
  vec4 h=crisp(p*.5+.5); o=mix(u_free?h:clamp(h,m-s*1.5,m+s*1.5),c,u_new); }`;

/** Map lines laid over the hills, and hidden behind them. */
export const LINE = `in vec3 position; uniform mat4 projectionMatrix; uniform vec3 u_eye; out float v;` + COMMON + `
void main(){ vec3 p=vec3(position.xy,position.z*u_z+ground(position.xy)); v=1.; if(u_gmax>0.){ vec3 d=p-u_eye; float l=length(d); for(int i=1;i<48;i++){ float f=1.-float(i*i)/2304.; if((1.-f)*l<.03) continue; vec3 c=u_eye+d*f; if(c.z<ground(c.xy)){ v=0.; break; } } } gl_Position=projectionMatrix*vec4(p.xy,p.z/u_z,1.); }`;
export const COMPOSITE = `in vec2 q; out vec4 o; uniform sampler2D u_t; uniform bool u_hdr;` + SKY + `
void main(){ vec4 c=texture(u_t,q*.5+.5); if(c.a<.002) discard; o=u_hdr?vec4(tone(c.rgb/c.a)*c.a,c.a):c; }`;

export interface Light { /** Direction to the light that shades the cloud, x east, y north, z up. */ dir: V3; sun: V3; color: V3; zenith: V3; horizon: V3; ambient: V3; ground: V3; exposure: number; night: number; moon: boolean }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t, mix3 = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const ease = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const direction = (az: number, el: number): V3 => { const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180; return [Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)]; };

/** Sun colour from air mass, and sky colours keyed on how high the sun is. After dusk a dim stand-in moon takes over. */
export function lightFor({ az, el }: { az: number; el: number }): Light {
  const e = Math.max(el, -0.5), air = 1 / (Math.sin((e * Math.PI) / 180) + 0.50572 * Math.pow(e + 6.07995, -1.6364)), k = Math.min(air, 24);
  const sunUp = ease(-4.5, 1.5, el), moonUp = 1 - ease(-9, -5, el), day = ease(-2, 14, el), dusk = ease(-9, -1, el);
  // Rayleigh and haze optical depths for red, green and blue; the haze share is capped so a low sun stays warm, not black
  const sun: V3 = [3.3 * Math.exp(-0.03 * k), 3.3 * Math.exp(-0.085 * k), 3.3 * Math.exp(-0.19 * k)];
  const moon = el < -5, color = moon ? ([0.066, 0.084, 0.125].map((c) => c * moonUp) as V3) : (sun.map((c) => c * sunUp) as V3);
  const zenith = mix3(mix3([0.006, 0.009, 0.02], [0.07, 0.1, 0.2], dusk), [0.07, 0.19, 0.52], day), horizon = mix3(mix3([0.014, 0.019, 0.034], [0.5, 0.3, 0.22], dusk), [0.42, 0.56, 0.74], day);
  const ambient = mix3(mix3([0.014, 0.019, 0.034], [0.13, 0.14, 0.22], dusk), [0.22, 0.31, 0.48], day), ground = mix3([0.004, 0.005, 0.006], [0.15, 0.15, 0.1], day);
  // The cloud shader needs a light a little above the horizon to have a finite path
  return { dir: moon ? direction(165, 48) : direction(az, Math.max(el, 1.2)), sun: direction(az, el), color, zenith, horizon, ambient, ground, exposure: lerp(lerp(2.6, 1.2, dusk), 0.62, day), night: 1 - sunUp, moon };
}
