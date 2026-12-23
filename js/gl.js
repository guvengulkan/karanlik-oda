// WebGL2 görüntü işleme hattı.
// kaynak(sRGB8, mip) -> [rötuş] -> geometri(16F, doğrusal) -> [gürültü] -> banyo -> çıktı(RGBA8)
// Geometri ve bulanık katmanlar önbellektedir; kaydırıcı oynarken yalnız son geçiş çalışır.
import { mapper, curveFn, bendFn, active, PRIM } from './model.js';
import { reduce } from './raw.js';
import { SPACES, convert, gl3, working } from './color.js';
import { DEEP, height, MAXL } from './relight.js';

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArray; precision highp sampler3D;
in vec2 o; out vec4 F; uniform vec3 LW;
float lum(vec3 c){return dot(c,LW);}
vec3 enc(vec3 c){c=max(c,0.);return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
vec3 dec(vec3 c){c=max(c,0.);return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));}
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
`;
const GEO = `
uniform vec2 R; uniform vec4 crop,g1; uniform vec3 g2; uniform ivec3 g3;
vec2 frameUV(vec2 n,float ca){
  float hd=length(R)*.5; vec2 p=(n-.5)*R/g2.x;
  p/=1.+g1.z*p.y/hd+g1.w*p.x/hd;
  p=vec2(g1.x*p.x+g1.y*p.y,-g1.y*p.x+g1.x*p.y);
  p*=(1.+g2.y*dot(p,p)/(hd*hd))*(1.+ca);
  if(g3.x==1)p.x=-p.x; if(g3.y==1)p.y=-p.y;
  p=p/R+.5;
  return g3.z==1?vec2(p.y,1.-p.x):g3.z==2?1.-p:g3.z==3?vec2(1.-p.y,p.x):p;
}
vec2 srcUV(vec2 q,float ca){return frameUV(crop.xy+q*crop.zw,ca);}
`;
const FS = {
  geo: GEO + `uniform sampler2D S; void main(){
    vec2 u=srcUV(o,0.); vec3 c=texture(S,u,-.6).rgb;
    if(g2.z!=0.){c.r=texture(S,srcUV(o,g2.z),-.6).r;c.b=texture(S,srcUV(o,-g2.z),-.6).b;}
    F=vec4(c,1);}`,
  // Rötuş: kaynağı kopyalar, çevre halkasındaki farkı içeri yayarak dikişi kapatır.
  heal: `uniform sampler2D S; uniform vec4 sp; uniform vec2 rad,box; uniform float clone; void main(){
    vec2 q=o*2.-1.; float d=length(q); if(d>1.)discard;
    vec2 u=sp.xy+q*rad; vec3 acc=vec3(0); float ws=0.;
    float lod=max(0.,log2(rad.x*box.x*.12));
    for(int i=0;i<28;i++){float a=float(i)*.2243995;vec2 r=vec2(cos(a),sin(a));
      vec3 df=textureLod(S,sp.xy+r*rad*1.06,lod).rgb-textureLod(S,sp.zw+r*rad*1.06,lod).rgb;
      vec2 e=q-r*1.06; float w=1./(dot(e,e)+.002); acc+=df*w; ws+=w;}
    vec3 c=textureLod(S,sp.zw+q*rad,0.).rgb+acc/ws*(1.-clone);
    F=vec4(max(c,0.),1.-smoothstep(.86,1.,d));}`,
  mat: `uniform sampler2D S; void main(){F=texture(S,o);}`,
  dab: `uniform vec4 ab; uniform vec3 rs; uniform vec2 asp; void main(){
    vec2 p=o*asp,a=ab.xy*asp,b=ab.zw*asp,d=b-a; float t=clamp(dot(p-a,d)/max(dot(d,d),1e-9),0.,1.);
    float m=1.-smoothstep(rs.x*(1.-rs.y),rs.x,length(p-a-d*t)); F=vec4(m);}`,
  stats: `uniform sampler2D S; void main(){vec3 c=texture(S,o).rgb; float l=log2(lum(c)+.002);
    F=vec4(l,l*l,sqrt(max(0.,min(c.r,min(c.g,c.b)))),1);}`,
  blur: `uniform sampler2D S; uniform vec2 d; uniform float sg; void main(){vec4 s=vec4(0);float w=0.;
    int n=int(ceil(sg*2.5)); for(int i=-n;i<=n;i++){float g=exp(-.5*float(i*i)/(sg*sg));s+=texture(S,o+d*float(i))*g;w+=g;} F=s/w;}`,
  // Kılavuzlu filtre katsayıları: parlak/gölge ayarında kenar halesi oluşmasını önler.
  ab: `uniform sampler2D S; void main(){vec4 s=texture(S,o); float v=max(0.,s.y-s.x*s.x),a=v/(v+.35); F=vec4(a,s.x*(1.-a),s.z,1);}`,
  nr: `uniform sampler2D S; uniform vec2 px,amt; void main(){
    vec3 c0=enc(texture(S,o).rgb); float l0=lum(c0); vec3 ch0=c0-l0; float L=0.,wl=0.; vec3 C=vec3(0); float wc=0.;
    float sl=.012+amt.x*.09, sc=.03+amt.y*.16;
    for(int y=-3;y<=3;y++)for(int x=-3;x<=3;x++){vec2 d=vec2(x,y); vec3 c=enc(texture(S,o+d*px*1.).rgb); float l=lum(c);
      float g=exp(-dot(d,d)/7.),e=(l-l0)/sl; float w=g*exp(-e*e); L+=l*w; wl+=w;
      vec3 c2=enc(texture(S,o+d*px*2.2).rgb); float m=lum(c2); vec3 k=c2-m; vec3 dk=(k-ch0)/sc; float e2=(m-l0)/.12; float v=g*exp(-dot(dk,dk)-e2*e2); C+=k*v; wc+=v;}
    F=vec4(dec(mix(l0,L/wl,min(1.,amt.x*1.6))+mix(ch0,C/wc,min(1.,amt.y*1.6))),1);}`,
  main: GEO + `
  uniform sampler2D S,AB,MID,LUT,HT,RL; uniform bool rlOn; uniform sampler2DArray BR; uniform sampler3D CUBE; uniform float cubeM,cubeN; uniform bool hcOn; uniform vec3 pL,pG,pN,pO; uniform mat3 toS,fromS;
  uniform vec4 t1,t2,t3,t4,det,vg; uniform vec2 px,wh,gr; uniform bool bw,hdr,cvt; uniform mat3 labM,labI,outM; uniform float gam,dith; uniform float scale;
  uniform float mh[8],ms[8],ml[8]; uniform vec3 gs,gm,gh; uniform float bal;
  const int N=8; uniform int nm,show,showM; uniform vec4 mA[N],mB[N],m1[N],m2[N]; uniform vec3 m3[N],m5[N],mL[N]; uniform vec4 mK[N]; uniform vec2 asp;
  float maskAt(int i,vec2 u,float y,vec3 key){
    int ty=int(mB[i].x); float m; vec2 p=u*asp;
    if(ty==1){vec2 a=mA[i].xy*asp,d=mA[i].zw*asp-a; m=1.-smoothstep(0.,1.,dot(p-a,d)/max(dot(d,d),1e-8));}
    else if(ty==2){vec2 q=p-mA[i].xy*asp; float c=cos(m3[i].z),s=sin(m3[i].z); q=vec2(c*q.x+s*q.y,-s*q.x+c*q.y)/max(mA[i].zw,1e-4);
      m=1.-smoothstep(1.-m3[i].y,1.,length(q));}
    else if(ty==5)m=1.;
    else{m=texture(BR,vec3(u,float(i))).r; if(ty==4)m=smoothstep(mA[i].x-mA[i].z,mA[i].x+.001,m)*(1.-smoothstep(mA[i].y-.001,mA[i].y+mA[i].z,m));}
    if(mL[i].y>.5){float so=mL[i].x,d=abs(mod(key.x-mK[i].x+540.,360.)-180.);
      m*=(1.-smoothstep(mK[i].y,mK[i].y+4.+so*50.,d))*smoothstep(mK[i].z-.02-so*.2,mK[i].z+.001,key.y)*(1.-smoothstep(mK[i].w-.001,mK[i].w+.02+so*.3,key.y));}
    if(mB[i].y>.5)m=1.-m; m*=mL[i].z;
    return m*smoothstep(mB[i].z-.12,mB[i].z,y+step(mB[i].z,.001))*(1.-smoothstep(mB[i].w,mB[i].w+.12,y-step(.999,mB[i].w)));
  }
  vec3 toLab(vec3 c){vec3 l=pow(max(labM*c,0.),vec3(1./3.));
    return mat3(.2104542553,1.9779984951,.0259040371,.793617785,-2.428592205,.7827717662,-.0040720468,.4505937099,-.808675766)*l;}
  vec3 fromLab(vec3 c){vec3 l=mat3(1.,1.,1.,.3963377774,-.1055613458,-.0894841775,.2158037573,-.0638541728,-1.291485548)*c; l=l*l*l;
    return labI*l;}
  const float HC[8]=float[8](29.,58.,105.,142.,195.,258.,300.,345.);
  float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
  vec3 dir(float h){h=radians(h);return vec3(0,cos(h),sin(h));}
  void main(){
    vec3 c=texture(S,o).rgb; float L0=log2(lum(c)+.002); vec4 ab=texture(AB,o); float base=ab.x*L0+ab.y;
    float yb=pow(clamp(exp2(base),0.,1.),.4545), ov=0.;
    // t1: poz kon parlak gölge  t2: sıcaklık ton doygunluk netlik  t3: doku pus canlılık -
    vec3 k0=toLab(c); vec3 key=vec3(mod(degrees(atan(k0.z,k0.y))+360.,360.),clamp(length(k0.yz)/(k0.x+.05)*2.2,0.,1.),k0.x);
    vec4 a=t1,b=t2; vec3 d=t3.xyz,tc=vec3(0); vec2 u=srcUV(o,0.);
    for(int i=0;i<nm;i++){float m=maskAt(i,u,yb,key); tc+=m5[i]*m; a+=m1[i]*m; b+=m2[i]*m; d.xy+=vec2(m3[i].x,mB2(i))*m; if(i==show)ov=m;}
    if(d.y>0.){vec3 g=sqrt(c); float t=max(.18,1.-.9*d.y*ab.z); c=max(vec3(0),(g-1.)/t+1.); c*=c;}
    else if(d.y<0.)c=mix(c,vec3(.72),-d.y*.6*(.35+.65*ab.z));
    vec3 wb=exp2(vec3(b.x*.7+b.y*.25,-b.y*.45,-b.x*.7+b.y*.25)); wb/=lum(wb); c*=wb*exp2(tc);
    float ev=a.x; if(rlOn){vec3 q=texture(RL,u).rgb; float k=max(lum(q),.004); c*=q/k; ev+=log2(k);} float y=pow(clamp(exp2(base+ev),0.,1.),.4545);
    ev+=a.w*1.9*(1.-smoothstep(0.,.62,y))+a.z*1.7*smoothstep(.38,1.,y);
    float D=L0-base; ev+=b.w*.75*D*exp(-abs(D)*.35)*(1.-.5*smoothstep(.75,1.,y));
    float Dm=clamp(L0-texture(MID,o).r,-1.2,1.2); ev+=d.x*.8*Dm;
    if(det.x>0.){vec2 r=px*max(.6,det.y*scale); float s=0.,mn=1e9,mx=-1e9;
      for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){float l=log2(lum(texture(S,o+vec2(i,j)*r).rgb)+.01); s+=l*(i==0?2.:1.)*(j==0?2.:1.)/16.; mn=min(mn,l);mx=max(mx,l);}
      float e=log2(lum(texture(S,o).rgb)+.01)-s; float k=mix(1.,smoothstep(.1,.9,mx-mn),det.z); ev+=clamp(e*det.x*1.8,-.6,.6)*k;}
    c*=exp2(ev);
    if(hdr)c=mix(c,.35+.65*(1.-exp(-max(c-.35,0.)/.65)),step(.35,c));
    else if(ev>.001){float k=1.-.4*smoothstep(0.,1.2,ev),w=max(1.-k,1e-3); c=mix(c,k+w*(1.-exp(-max(c-k,0.)/w)),step(k,c));}
    vec3 x=clamp(enc(c),0.,1.); if(hdr)x=mix(x,x*x*(3.-2.*x),.35);
    vec3 q=1.-x; x=clamp(x+wh.y*.2*q*q*q*q+wh.x*.24*x*x*x*x,0.,1.);
    x=a.y>0.?mix(x,x*x*(3.-2.*x),min(1.,a.y)):mix(x,.46+(x-.46)*.45,min(1.,-a.y));
    x=x*(1.+pN)+pL*(1.-x); x=clamp(pow(max(x,0.),pG)+pO,0.,1.);
    x=vec3(texture(LUT,vec2(x.r*.99902+.00049,.5)).r,texture(LUT,vec2(x.g*.99902+.00049,.5)).g,texture(LUT,vec2(x.b*.99902+.00049,.5)).b);
    vec3 lab=toLab(dec(x)); float C=length(lab.yz),h=degrees(atan(lab.z,lab.y)); h=mod(h+360.,360.);
    float dh=0.,ds=0.,dl=0.;
    for(int i=0;i<8;i++){float p=HC[(i+7)%8],n=HC[(i+1)%8],m=HC[i];
      float e=mod(h-m+540.,360.)-180., w=e<0.?1.+e/mod(m-p+360.,360.):1.-e/mod(n-m+360.,360.);
      w=smoothstep(0.,1.,w); dh+=mh[i]*w; ds+=ms[i]*w; dl+=ml[i]*w;}
    float cw=smoothstep(.01,.07,C);
    if(hcOn){float hx=(h/360.)*.99609+.00195; vec4 v=texture(HT,vec2(hx,.25))*2.-1.,v2=texture(HT,vec2(clamp(lab.x,0.,1.)*.99609+.00195,.75))*2.-1.; float v3=texture(HT,vec2(clamp(C/.32,0.,1.)*.99609+.00195,.75)).g*2.-1.;
      dh+=v.r*1.6*1.; ds+=v.g*(1.+step(0.,v.g)); dl+=v.b*1.2; C*=max(0.,1.+v2.r*(1.+step(0.,v2.r)))*max(0.,1.+v3*(1.+step(0.,v3)));}
    float nC=C*max(0.,1.+ds)*max(0.,1.+b.z)*(1.+d.z*(1.-smoothstep(.02,.22,C))*(1.-.35*smoothstep(35.,0.,abs(h-52.))));
    lab.x*=1.+dl*cw*(bw?.7:.4); h=radians(h+dh*32.*cw); if(bw)nC=0.;
    lab.yz=nC*vec2(cos(h),sin(h));
    float s0=1.-smoothstep(.1,.62+bal*.3,lab.x),h0=smoothstep(.5+bal*.3,1.,lab.x),m0=max(0.,1.-s0-h0);
    float room=smoothstep(0.,.18,lab.x)*(1.-.7*smoothstep(.85,1.,lab.x));
    lab+=(dir(gs.x)*gs.y*s0+dir(gm.x)*gm.y*m0+dir(gh.x)*gh.y*h0)*.13*room; lab.x+=(gs.z*s0+gm.z*m0+gh.z*h0)*.16;
    c=clamp(fromLab(lab),0.,1.);
    if(vg.x!=0.){vec2 v=(o-.5)*2.; float r=length(v)/1.41421; float f=smoothstep(vg.y*.9-vg.z*.45,vg.y*.9+vg.z*.55+.02,r);
      c=vg.x<0.?c*exp2(vg.x*2.6*f):mix(c,vec3(1),vg.x*.85*f);}
    x=enc(c);
    if(cubeM>0.){vec3 q=clamp(enc(toS*dec(x)),0.,1.); vec3 l=texture(CUBE,q*(cubeN-1.)/cubeN+.5/cubeN).rgb; x=mix(x,clamp(enc(fromS*dec(l)),0.,1.),cubeM);}
    if(gr.x>0.){vec2 p=o/px/scale/(1.+gr.y*3.); float n=vn(p)+vn(p*1.9+17.)*.6-.8; float l=lum(x); x+=n*gr.x*.26*(.25+3.*l*(1.-l));}
    if(cvt){c=clamp(outM*dec(clamp(x,0.,1.)),0.,1.); x=gam>0.?pow(c,vec3(1./gam)):enc(c);}
    x+=(hash(gl_FragCoord.xy)-.5)*dith;
    if(show>=0){ov=clamp(ov,0.,1.); x=showM==2?vec3(ov):showM==1?mix(vec3(lum(x)*.45+.12),x,ov):mix(x,vec3(.95,.12,.1),ov*.55);}
    F=vec4(clamp(x,0.,1.),1);}`,
  // Sanal ışıklar: S = yüzey yönü (rg) ve derinlik (b). Çıktı, kaynak karenin her noktası için ışık çarpanıdır.
  rl: `uniform sampler2D S; uniform vec2 asp; uniform int nl; uniform float amb; uniform vec4 lA[${MAXL}],lB[${MAXL}]; uniform vec3 lC[${MAXL}]; const float Q=${DEEP};
  void main(){
    vec4 g=texture(S,o); vec2 xy=g.rg*2.-1.; float z2=1.-dot(xy,xy); vec3 n=normalize(vec3(xy,sqrt(max(z2,.02)))); vec3 P=vec3(o*asp,g.b*Q), acc=vec3(exp2(amb)); float solid=smoothstep(.008,.045,g.b);
    if(solid>0.)for(int i=0;i<nl;i++){ vec3 v=lA[i].xyz-P; float d=length(v); vec3 l=v/max(d,1e-3); float w=lB[i].y, nd=max(0.,(dot(n,l)+w)/(1.+w)); nd*=mix(1.,nd,.35);
      float r2=lA[i].w*lA[i].w, at=r2/(r2+d*d); at*=at; float k=lB[i].x*nd*at*solid; if(k<.002)continue;
      if(lB[i].z>0.){ float oc=0., j=hash(gl_FragCoord.xy+float(i)*17.); const int N=30;
        for(int s=0;s<N;s++){ float t=(float(s)+.4+.6*j)/float(N); t*=t; t=.012+t*.97; vec3 p=P+v*t; vec2 q=p.xy/asp; if(any(lessThan(q,vec2(0)))||any(greaterThan(q,vec2(1))))break;
          float df=textureLod(S,q,0.).b*Q-p.z, b=.008+.03*t, pn=.012+.09*w*t; oc=max(oc,smoothstep(b,b+pn,df)*(1.-smoothstep(.2,.32,df))*(1.-.45*t)); if(oc>.98)break; }
        k*=1.-oc*lB[i].z; }
      acc+=lC[i]*k; }
    F=vec4(acc,1);}`,
  // Gölge kumlanmasını giderir; derinliğin değiştiği kenarı aşmaz. Kenardaki geçiş şeridi ne öne ne arkaya aittir: ışığını arkadan alır, yoksa konunun çevresinde hale olur.
  rlb: `uniform sampler2D S,G; uniform vec2 px; void main(){ float d0=texture(G,o).b, lo=d0, hi=d0;
    for(int i=0;i<16;i++){float t=float(i)*.7854, r=i<8?3.5:7.; float d=texture(G,o+vec2(cos(t),sin(t))*r*px).b; lo=min(lo,d); hi=max(hi,d);}
    float gap=hi-lo; float ed=smoothstep(.05,.1,gap); if(ed>0.&&(d0-lo)/gap<.86)d0=mix(d0,lo,ed);
    vec3 a=vec3(0); float w=0.; float st=1.+ed*1.1;
    for(int y=-3;y<=3;y++)for(int x=-3;x<=3;x++){vec2 u=o+vec2(x,y)*px*st; float e=(texture(G,u).b-d0)/.02,k=exp(-float(x*x+y*y)/7.-e*e)+1e-7; a+=texture(S,u).rgb*k; w+=k;} F=vec4(a/w,1);}`,
  copy: `uniform sampler2D S; void main(){F=texture(S,o);}`,
  screen: `uniform sampler2D S,B; uniform vec4 rect; uniform vec2 res; uniform vec3 bg; uniform float split; uniform ivec2 zone; uniform float t; void main(){
    vec2 p=vec2(gl_FragCoord.x,res.y-gl_FragCoord.y),u=(p-rect.xy)/rect.zw;
    if(any(lessThan(u,vec2(0)))||any(greaterThan(u,vec2(1)))){F=vec4(bg,1);return;}
    vec3 c=p.x<split*res.x?texture(B,u).rgb:texture(S,u).rgb;
    if(zone.x>=0){float y=lum(c); int z=min(10,int(y*11.)); c=z==zone.x?mix(vec3(y),vec3(1.,.36,.62),.78):vec3(y*.55+.1);}
    if(zone.y==1){float mx=max(c.r,max(c.g,c.b)); if(mx>=.996)c=vec3(1.,.15,.1); else if(mx<=.006)c=vec3(.15,.4,1.);}
    F=vec4(c,1);}`,
};
// Pus gidermenin maske payı m1..m3'e sığmadığı için ayrı dizi.
FS.main = FS.main.replace('float maskAt(', 'uniform float m4[N]; float mB2(int i){return m4[i];}\n  float maskAt(');
// Eklenen düzelticiler: önceki sonucun üstünde çalışır, maskeyi yine özgün kareden hesaplar.
FS.node = FS.main.slice(0, FS.main.indexOf('  void main(){')) + `
  uniform sampler2D P; uniform vec4 n1; uniform vec3 n2; uniform bool last;
  void main(){
    vec3 x=texelFetch(P,ivec2(gl_FragCoord.xy),0).rgb, x0=x; float yb=0.; vec3 key=vec3(0); vec2 u=srcUV(o,0.); int mi=int(n2.z);
    if(mi>=0||show>=0){vec3 c=texture(S,o).rgb; vec4 ab=texture(AB,o); yb=pow(clamp(exp2(ab.x*log2(lum(c)+.002)+ab.y),0.,1.),.4545); vec3 k0=toLab(c); key=vec3(mod(degrees(atan(k0.z,k0.y))+360.,360.),clamp(length(k0.yz)/(k0.x+.05)*2.2,0.,1.),k0.x);}
    if(n2.y>0.){
      vec3 c=dec(x), wb=exp2(vec3(n1.z*.7+n1.w*.25,-n1.w*.45,-n1.z*.7+n1.w*.25)); wb/=lum(wb); c*=wb*exp2(n1.x);
      if(n1.x>0.||n1.z!=0.||n1.w!=0.)c=mix(c,.8+.2*(1.-exp(-max(c-.8,0.)/.2)),step(.8,c)*smoothstep(0.,.05,abs(n1.x)+abs(n1.z)+abs(n1.w)));
      x=clamp(enc(c),0.,1.); x=n1.y>0.?mix(x,x*x*(3.-2.*x),n1.y):mix(x,.46+(x-.46)*.45,-n1.y);
      x=x*(1.+pN)+pL*(1.-x); x=clamp(pow(max(x,0.),pG)+pO,0.,1.);
      x=vec3(texture(LUT,vec2(x.r*.99902+.00049,.5)).r,texture(LUT,vec2(x.g*.99902+.00049,.5)).g,texture(LUT,vec2(x.b*.99902+.00049,.5)).b);
      if(hcOn||n2.x!=0.){vec3 lab=toLab(dec(x)); float C=length(lab.yz),h=mod(degrees(atan(lab.z,lab.y))+360.,360.),cw=smoothstep(.01,.07,C),nC=C*(1.+n2.x);
        if(hcOn){vec4 v=texture(HT,vec2(h/360.*.99609+.00195,.25))*2.-1.; float a=texture(HT,vec2(clamp(lab.x,0.,1.)*.99609+.00195,.75)).r*2.-1.,b=texture(HT,vec2(clamp(C/.32,0.,1.)*.99609+.00195,.75)).g*2.-1.;
          nC*=max(0.,1.+v.g*(1.+step(0.,v.g)))*max(0.,1.+a*(1.+step(0.,a)))*max(0.,1.+b*(1.+step(0.,b))); lab.x*=1.+v.b*1.2*cw*.4; h+=v.r*1.6*32.*cw;}
        h=radians(h); x=clamp(enc(max(fromLab(vec3(lab.x,nC*cos(h),nC*sin(h))),0.)),0.,1.);}
      x=mix(x0,x,n2.y*(mi>=0?maskAt(mi,u,yb,key):1.));
    }
    if(last){
      if(cvt){vec3 c=clamp(outM*dec(clamp(x,0.,1.)),0.,1.); x=gam>0.?pow(c,vec3(1./gam)):enc(c);}
      x+=(hash(gl_FragCoord.xy)-.5)*dith;
      if(show>=0){float ov=clamp(maskAt(show,u,yb,key),0.,1.); x=showM==2?vec3(ov):showM==1?mix(vec3(lum(x)*.45+.12),x,ov):mix(x,vec3(.95,.12,.1),ov*.55);}
    }
    F=vec4(clamp(x,0.,1.),1);}`;
// Yapay zekâ maskesinin kenarı: önce daralt ya da genişlet, sonra yumuşat (değerler uzun kenarın on binde 2'ü).
function soften({ w, h, data }, fe, ed) {
  const blur = (a, r) => { const box = (s, n, m, st, up) => { const o = new Float32Array(s.length), k = 2 * r + 1; for (let j = 0; j < m; j++) { const at = i => s[j * up + Math.max(0, Math.min(n - 1, i)) * st]; let q = 0; for (let i = -r; i <= r; i++) q += at(i); for (let i = 0; i < n; i++) { o[j * up + i * st] = q / k; q += at(i + r + 1) - at(i - r); } } return o; }; for (let i = 0; i < 2; i++) a = box(box(a, w, h, 1, w), h, w, w, 1); return a; };
  let a = Float32Array.from(data, v => v / 255); const u = Math.max(w, h) * .0002, px = v => Math.max(1, Math.round(Math.abs(v) * u));
  if (ed) { const c = ed > 0 ? .12 : .88; a = blur(a, px(ed)).map(v => Math.max(0, Math.min(1, (v - c) * 5 + .5))); } if (fe) a = blur(a, px(fe));
  return { w, h, data: Uint8Array.from(a, v => v * 255 + .5) };
}
const VS = `#version 300 es
uniform vec4 quad,oR; out vec2 o; void main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1); o=oR.z>0.?oR.xy+p*oR.zw:p; vec2 q=quad.z>0.?quad.xy+p*quad.zw:p; gl_Position=vec4(q*2.-1.,0,1);}`;

export class Engine {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('webgl2');
    this.init();
  }
  init() {
    const gl = this.gl;
    this.float = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    this.deep = !!gl.getExtension('EXT_color_buffer_float'); this.lutFine = !!gl.getExtension('OES_texture_float_linear');
    this.max = Math.min(8192, gl.getParameter(gl.MAX_TEXTURE_SIZE));
    this.progs = {}; this.sets = {}; this.vao = gl.createVertexArray();
    this.memo = { c: new Map(), h: new Map() }; this.cubes = new Map(); this.one = null;
    this.noCube = this.cubeTex({ n: 2, data: new Float32Array(24) });
    this.noBrush = this.brushTex(1, 1);
  }
  prog(n) {
    if (this.progs[n]) return this.progs[n];
    const gl = this.gl, p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, HEAD + FS[n]]]) {
      const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(n + ': ' + gl.getShaderInfoLog(sh));
      gl.attachShader(p, sh);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(n + ': ' + gl.getProgramInfoLog(p));
    const u = {}, c = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
    for (let i = 0; i < c; i++) { const a = gl.getActiveUniform(p, i), k = a.name.replace('[0]', ''); u[k] = [gl.getUniformLocation(p, a.name), a.type]; }
    return this.progs[n] = { p, u };
  }
  // Bir geçiş çizer. un: uniform değerleri; doku = {tex}
  pass(name, target, un = {}, quad) {
    const gl = this.gl, { p, u } = this.prog(name);
    gl.useProgram(p); gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    gl.viewport(0, 0, target ? target.w : this.canvas.width, target ? target.h : this.canvas.height);
    let unit = 0; if (u.LW && !un.LW) gl.uniform3fv(u.LW[0], working('srgb').LW);
    for (const k in un) {
      if (!u[k] || k === 'oR') continue;
      const [l, t] = u[k], v = un[k];
      if (t === gl.SAMPLER_2D || t === gl.SAMPLER_2D_ARRAY || t === gl.SAMPLER_3D) {
        gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(t === gl.SAMPLER_2D ? gl.TEXTURE_2D : t === gl.SAMPLER_3D ? gl.TEXTURE_3D : gl.TEXTURE_2D_ARRAY, v.tex || v); gl.uniform1i(l, unit++);
      } else if (t === gl.FLOAT) Array.isArray(v) ? gl.uniform1fv(l, v) : gl.uniform1f(l, v);
      else if (t === gl.FLOAT_VEC2) gl.uniform2fv(l, v); else if (t === gl.FLOAT_VEC3) gl.uniform3fv(l, v);
      else if (t === gl.FLOAT_VEC4) gl.uniform4fv(l, v); else if (t === gl.FLOAT_MAT3) gl.uniformMatrix3fv(l, false, v); else if (t === gl.INT_VEC2) gl.uniform2iv(l, v);
      else if (t === gl.INT_VEC3) gl.uniform3iv(l, v); else gl.uniform1i(l, +v);
    }
    if (u.quad) gl.uniform4fv(u.quad[0], quad || [0, 0, 0, 0]);
    if (u.oR) gl.uniform4fv(u.oR[0], un.oR || [0, 0, 0, 0]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  target(w, h, fmt = 'f') {
    const gl = this.gl, tex = gl.createTexture(), fbo = gl.createFramebuffer();
    const mip = fmt === 's' || fmt === 'h', f = fmt === 'd' ? gl.RGBA32F : (fmt === 'f' || fmt === 'h') && this.float ? gl.RGBA16F : fmt === 's' ? gl.SRGB8_ALPHA8 : gl.RGBA8;
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, mip ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, f, w, h);
    if (fmt === 'd') { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); } else this.params(mip);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo, w, h };
  }
  params(mip) {
    const gl = this.gl, T = gl.TEXTURE_2D;
    gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(T, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(T, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  free(t) { if (t) { this.gl.deleteTexture(t.tex); this.gl.deleteFramebuffer(t.fbo); } }
  get(set, name, w, h, fmt) {
    const t = set.t[name]; if (t && t.w === w && t.h === h) return t;
    this.free(t); return set.t[name] = this.target(w, h, fmt);
  }
  freeSet(n) { const s = this.sets[n]; if (s) { Object.values(s.t).forEach(t => this.free(t)); delete this.sets[n]; } }

  source(img, w, h) {
    const gl = this.gl, tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(w, h))) + 1, gl.SRGB8_ALPHA8, w, h);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D); this.params(true);
    return { tex, w, h, id: Math.random(), healKey: '[]', layers: [] };
  }
  // hdr=false: TIFF gibi bitmiş görüntü; RAW ton eğrisi uygulanmaz.
  // RAW: 16 bit doğrusal veri, 1.0 üstündeki parlak alan payıyla birlikte yarım duyarlıklı dokuya yüklenir.
  sourceLinear(raw, gain, hdr = true, max = this.max) {
    if (!this.float) throw new Error('Bu ekran kartı 16 bit işlemeyi desteklemiyor.');
    const gl = this.gl, { data, w, h, ch } = reduce(raw, max), tex = gl.createTexture(), lut = new Uint16Array(65536), f = new Float32Array(1), u = new Uint32Array(f.buffer);
    for (let i = 1; i < 65536; i++) { f[0] = Math.min(65000, i / 65535 * gain); const e = (u[0] >>> 23) - 112, m = u[0] & 0x7fffff; lut[i] = e > 0 ? ((e << 10) + ((m + 0x1000) >>> 13)) : e > -11 ? ((m | 0x800000) >>> (14 - e)) : 0; }
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(w, h))) + 1, gl.RGBA16F, w, h);
    const R = 256, b = new Uint16Array(w * Math.min(R, h) * 4).fill(0x3c00), g1 = ch > 1 ? 1 : 0, b1 = ch > 2 ? 2 : 0;
    for (let y = 0; y < h; y += R) { const n = Math.min(R, h - y); for (let i = 0, k = y * w * ch, e = w * n * 4; i < e; i += 4, k += ch) { b[i] = lut[data[k]]; b[i + 1] = lut[data[k + g1]]; b[i + 2] = lut[data[k + b1]]; } gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, w, n, gl.RGBA, gl.HALF_FLOAT, b); }
    gl.generateMipmap(gl.TEXTURE_2D); this.params(true);
    return { tex, w, h, id: Math.random(), healKey: '[]', layers: [], hdr, half: true, space: 'rec2020' };
  }
  freeSource(s) {
    if (!s) return; const gl = this.gl; gl.deleteTexture(s.tex); this.free(s.heal); if (s.rl) { gl.deleteTexture(s.rl.g); this.free(s.rl.a); this.free(s.rl.b); }
    if (s.brush) { gl.deleteTexture(s.brush.tex); gl.deleteFramebuffer(s.brush.fbo); }
  }
  healed(s, spots) {
    const key = JSON.stringify(spots); if (!spots.length) return s;
    if (key === s.healKey) return s.heal;
    const gl = this.gl, long = Math.max(s.w, s.h);
    s.heal ||= this.target(s.w, s.h, s.half ? 'h' : 's');
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    this.pass('copy', s.heal, { S: s });
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    for (const p of spots) {
      const rx = p.r * long / s.w, ry = p.r * long / s.h;
      this.pass('heal', s.heal, { S: s, sp: [p.x, p.y, p.sx, p.sy], rad: [rx, ry], box: [s.w, s.h], clone: p.clone ? 1 : 0 }, [p.x - rx, p.y - ry, rx * 2, ry * 2]);
    }
    gl.disable(gl.BLEND); gl.bindTexture(gl.TEXTURE_2D, s.heal.tex); gl.generateMipmap(gl.TEXTURE_2D);
    s.healKey = key; return s.heal;
  }
  // Işık haritası kaynak karenin koordinatlarında durur; kırpma ve dışa aktarma boyutu onu değiştirmez.
  relit(s, rl) {
    const geo = s.mats?.geo; if (!rl || !geo || !this.float) return null; const on = rl.lights.filter(l => !l.off && l.pow > 0).slice(0, MAXL); if (!on.length && !rl.amb) return null; const gl = this.gl;
    if (s.rl && s.rl.geo !== geo) { gl.deleteTexture(s.rl.g); this.free(s.rl.a); this.free(s.rl.b); s.rl = null; }
    if (!s.rl) { const g = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, g); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, geo.w, geo.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, geo.data); this.params(false); s.rl = { geo, g, a: this.target(geo.w, geo.h), b: this.target(geo.w, geo.h), key: '' }; }
    const R = s.rl, key = JSON.stringify([rl.amb, on]); if (R.key === key) return R.b; R.key = key;
    const long = Math.max(s.w, s.h), asp = [s.w / long, s.h / long], fill = f => { const v = on.map(f); return Array.from({ length: MAXL }, (_, i) => v[i] || v[0].map(() => 0)).flat(); };
    const col = l => { const t = l.temp / 100, a = l.hue * Math.PI / 180, c = [104, 224, 344].map((q, i) => 2 ** ([.9, 0, -1.1][i] * t + Math.cos(a - (q - 104) * Math.PI / 180) * l.hs / 100 * 1.6)), m = .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; return c.map(v => v / m); };
    const un = { S: R.g, asp, nl: on.length, amb: rl.amb }; if (on.length) Object.assign(un, { lA: fill(l => [l.x * asp[0], l.y * asp[1], height(l.z), .12 + l.reach / 100 * 1.1]), lB: fill(l => [l.pow / 100 * 5, .02 + l.soft / 100 * .75, l.shade / 100, 0]), lC: fill(col) });
    this.pass('rl', R.a, un); this.pass('rlb', R.b, { S: R.a, G: R.g, px: [1 / geo.w, 1 / geo.h] }); return R.b;
  }
  // Işık haritasının parlaklığı (kurulumların gücünü ölçerek ayarlamak için).
  litLum(s, rl) { const t = this.relit(s, rl); if (!t) return null; const gl = this.gl, a = new Float32Array(t.w * t.h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.readPixels(0, 0, t.w, t.h, gl.RGBA, gl.FLOAT, a); const o = new Float32Array(t.w * t.h); for (let i = 0; i < o.length; i++) o[i] = .2126 * a[i * 4] + .7152 * a[i * 4 + 1] + .0722 * a[i * 4 + 2]; return o; }
  brushTex(w, h) {
    const gl = this.gl, tex = gl.createTexture(), T = gl.TEXTURE_2D_ARRAY;
    gl.bindTexture(T, tex); gl.texStorage3D(T, 1, gl.R8, w, h, 8);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(T, k, v);
    return { tex, w, h, fbo: gl.createFramebuffer() };
  }
  // Fırça katmanları: yalnız yeni eklenen parçaları çizer, geri alma olursa baştan kurar.
  brushes(s, masks) {
    if (!masks.some(m => m.type === 'brush' || m.type === 'ai')) return this.noBrush;
    const gl = this.gl, long = Math.max(s.w, s.h), k = Math.min(1, 1600 / long);
    const b = s.brush ||= this.brushTex(Math.max(1, Math.round(s.w * k)), Math.max(1, Math.round(s.h * k)));
    masks.forEach((m, i) => {
      if (m.type !== 'brush' && m.type !== 'ai') return; const mat = m.type === 'ai' && s.mats?.[m.mat];
      const now = m.strokes.map(x => [x.id, x.pts.length]), old = s.layers[i];
      const kid = m.id + (m.mat || '') + ',' + (m.fe || 0) + ',' + (m.ed || 0), ext = old && old.id === kid && old.mat === mat && old.st.length <= now.length && old.st.every((x, j) => x[0] === now[j][0] && (x[1] === now[j][1] || (j === old.st.length - 1 && x[1] < now[j][1])));
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, b.tex, 0, i);
      if (!ext) { gl.viewport(0, 0, b.w, b.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); if (mat) { const t = this.grey(m.fe || m.ed ? soften(mat, m.fe || 0, m.ed || 0) : mat); this.pass('mat', b, { S: t }); gl.deleteTexture(t); } }
      gl.enable(gl.BLEND);
      m.strokes.forEach((st, j) => {
        const from = ext ? (old.st[j] ? old.st[j][1] : 0) : 0; if (from >= st.pts.length) return;
        if (st.erase) { gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_COLOR); } else { gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE); }
        const rx = st.r * long / s.w, ry = st.r * long / s.h;
        for (let q = Math.max(0, from - 2); q < st.pts.length; q += 2) {
          if (q === 0 && st.pts.length > 2 && from === 0) continue;
          const e = [st.pts[q], st.pts[q + 1]], a = q ? [st.pts[q - 2], st.pts[q - 1]] : e;
          if (from && q < from) continue;
          const x0 = Math.min(a[0], e[0]) - rx, y0 = Math.min(a[1], e[1]) - ry, w = Math.abs(a[0] - e[0]) + 2 * rx, h = Math.abs(a[1] - e[1]) + 2 * ry;
          this.pass('dab', b, { ab: [(a[0] - x0) / w, (a[1] - y0) / h, (e[0] - x0) / w, (e[1] - y0) / h], rs: [st.r, st.soft, 0], asp: [w * s.w / long, h * s.h / long] }, [x0, y0, w, h]);
        }
      });
      gl.blendEquation(gl.FUNC_ADD); gl.disable(gl.BLEND);
      s.layers[i] = { id: kid, mat, st: now };
    });
    return b;
  }
  grey({ w, h, data }) { const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, data); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); this.params(false); return t; }
  // 3B LUT: n³ adet RGB (kırmızı en hızlı değişen).
  cubeTex({ n, data }) {
    const gl = this.gl, t = gl.createTexture(), T = gl.TEXTURE_3D, d = new Float32Array(n ** 3 * 4); for (let i = 0; i < n ** 3; i++) { d.set(data.subarray(i * 3, i * 3 + 3), i * 4); d[i * 4 + 3] = 1; }
    gl.bindTexture(T, t); gl.texImage3D(T, 0, gl.RGBA16F, n, n, n, 0, gl.RGBA, gl.FLOAT, d); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(T, k, gl.LINEAR); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(T, k, gl.CLAMP_TO_EDGE); return { tex: t, n };
  }
  addCube(id, cube) { this.cubes.set(id, this.cubeTex(cube)); }
  bends(hc) {
    const key = JSON.stringify(hc), [ht, old] = this.keep('h', key); if (old) return ht; const gl = this.gl, f = [bendFn(hc.hh, 1), bendFn(hc.hs, 1), bendFn(hc.hl, 1), bendFn(hc.ls), bendFn(hc.ss)], d = new Float32Array(2048);
    for (let i = 0; i < 256; i++) { const x = i / 255; d.set([f[0](x), f[1](x), f[2](x), 1], i * 4); d.set([f[3](x), f[4](x), 0, 1], 1024 + i * 4); }
    gl.bindTexture(gl.TEXTURE_2D, ht); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 256, 2, 0, gl.RGBA, gl.FLOAT, d); this.params(false); return ht;
  }
  // Renk ayarlarını .cube tablosuna döker; yalnız her pikselde aynı olan ayarlar girer (maske, netlik, gren girmez).
  toCube(e, n = 33) {
    const gl = this.gl, w = n * n, t = gl.createTexture(), a = gl.createTexture(), d = new Float32Array(w * n * 4), dec = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
    for (let b = 0, i = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++, i += 4) d.set([dec(r / (n - 1)), dec(g / (n - 1)), dec(b / (n - 1)), 1], i);
    gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, n, 0, gl.RGBA, gl.FLOAT, d); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    gl.bindTexture(gl.TEXTURE_2D, a); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 1, 1, 0, gl.RGBA, gl.FLOAT, new Float32Array([1, 0, 0, 1])); this.params(false);
    const flat = { ...active(e), rl: null, masks: [], tex: 0, cla: 0, deh: 0, vig: 0, grain: 0, sharp: 0, nrl: 0, nrc: 0, spots: [], crop: { x: 0, y: 0, w: 1, h: 1 }, ang: 0, rot: 0, fx: false, fy: false, pv: 0, ph: 0, dist: 0, ca: 0 }, s = { w, h: n, layers: [] }, out = this.target(w, n, 'd');
    const un = { ...this.uniforms(s, flat, mapper(flat, w, n), { w, h: n, show: -1, showM: 0, cs: 'srgb' }), S: t, AB: a, MID: a, dith: 0 }, ns = this.live({ ...flat, nodes: (flat.nodes || []).filter(x => !x.mask) }), tmp = [this.target(w, n, 'd'), this.target(w, n, 'd'), this.target(w, n, 'd')];
    if (ns.length) { this.pass('main', tmp[2], un); this.tail(ns, flat, un, tmp[2], i => tmp[i % 2], out); } else this.pass('main', out, un); tmp.forEach(x => this.free(x));
    const f = new Float32Array(w * n * 4), o = new Float32Array(n ** 3 * 3); gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo); gl.readPixels(0, 0, w, n, gl.RGBA, gl.FLOAT, f); for (let i = 0; i < n ** 3; i++) o.set(f.subarray(i * 4, i * 4 + 3), i * 3);
    this.free(out); gl.deleteTexture(t); gl.deleteTexture(a); return { n, data: o };
  }
  // Her düzelticinin kendi eğri dokusu olur; en eskisi yeniden kullanılır.
  keep(kind, key) { const m = this.memo[kind]; let t = m.get(key); if (t) { m.delete(key); m.set(key, t); return [t, true]; } if (m.size >= 20) { const k = m.keys().next().value; t = m.get(k); m.delete(k); } else t = this.gl.createTexture(); m.set(key, t); return [t, false]; }
  // Düzeltici geçişleri. first: ana geçişin çıktısı (kodlanmış, çalışma uzayında); final(): son hedef.
  tail(list, e, un, first, mid, last, oR) {
    const q = v => v / 100, ch = (a, f) => [1, 2, 3].map(i => f(a[0] + a[i])); let P = first;
    list.forEach((n, i) => { const end = i === list.length - 1, t = end ? last : mid(i), hc = n.hc || {}; this.pass('node', t, { ...un, ...(oR ? { oR } : {}), P, last: end, n1: [n.exp, q(n.con), q(n.temp), q(n.tint)], n2: [q(n.sat), q(n.op), n.mask ? e.masks.findIndex(m => m.id === n.mask) : -1], LUT: this.curves(n.curve), HT: this.bends(hc), hcOn: Object.values(hc).some(p => p.length), pL: ch(n.prim.lift, v => v), pG: ch(n.prim.gamma, v => 2 ** -v), pN: ch(n.prim.gain, v => v), pO: ch(n.prim.off, v => v) }); P = t; }); return P;
  }
  // Kapalı, güçsüz ya da maskesi silinmiş düzeltici atlanır.
  live(e) { return (e.nodes || []).filter(n => !n.off && n.op > 0 && (!n.mask || e.masks.some((m, i) => i < 8 && m.id === n.mask && !m.off))).slice(0, 12); }
  curves(c) {
    const key = JSON.stringify(c), [lut, old] = this.keep('c', key); if (old) return lut;
    const gl = this.gl, m = curveFn(c.m), f = [curveFn(c.r), curveFn(c.g), curveFn(c.b)], d = new Float32Array(4096);
    for (let i = 0; i < 1024; i++) { const v = m(i / 1023); for (let k = 0; k < 3; k++) d[i * 4 + k] = f[k](v); d[i * 4 + 3] = 1; }
    gl.bindTexture(gl.TEXTURE_2D, lut); gl.texImage2D(gl.TEXTURE_2D, 0, this.lutFine ? gl.RGBA32F : gl.RGBA16F, 1024, 1, 0, gl.RGBA, gl.FLOAT, d); this.params(false);
    return lut;
  }
  uniforms(s, e, map, { w, h, show, showM, cs }) {
    const q = v => v / 100, M = e.masks.slice(0, 8), long = Math.max(s.w, s.h);
    const fl = f => { const r = M.flatMap(f), n = M.length ? r.length / M.length : 1; while (r.length < 8 * n) r.push(0); return r; };
    const ws = s.space || 'srgb', wk = working(ws), G = this.geo(map, e), px = [1 / w, 1 / h], scale = Math.max(w / map.w, 1e-3), hc = e.hc || {}, P = e.prim || PRIM(), cube = e.lut?.id && e.lut.mix ? this.cubes.get(e.lut.id) : null;
    const ch = (a, f) => [1, 2, 3].map(i => f(a[0] + a[i])), tint = c => { const [h, s] = c || [0, 0], a = h * Math.PI / 180; return [104, 224, 344].map(t => Math.cos(a - t * Math.PI / 180) * s / 100 * .55); };
    const lit = this.relit(s, e.rl), br = this.brushes(s, M), lut = this.curves(e.curve);
    const un = {
      LUT: lut, RL: lit || lut, rlOn: !!lit, BR: br, HT: this.bends(hc), hcOn: Object.values(hc).some(p => p.length), CUBE: cube || this.noCube, cubeM: cube ? q(e.lut.mix) : 0, cubeN: cube?.n || 2, toS: gl3(convert(ws, 'srgb')), fromS: gl3(convert('srgb', ws)),
      pL: ch(P.lift, v => v), pG: ch(P.gamma, v => 2 ** -v), pN: ch(P.gain, v => v), pO: ch(P.off, v => v), ...G, px, scale, bw: e.bw, hdr: !!s.hdr, ...wk, cvt: ws !== cs, outM: gl3(convert(ws, cs)), gam: SPACES[cs].gam,
      t1: [e.exp, q(e.con), q(e.hi), q(e.sh)], t2: [q(e.temp), q(e.tint), q(e.sat), q(e.cla)], t3: [q(e.tex), q(e.deh), q(e.vib), 0],
      wh: [q(e.wh), q(e.bl)], det: [q(e.sharp), e.srad, q(e.smask), 0], vg: [q(e.vig), q(e.vmid), q(e.vfea), 0], gr: [q(e.grain), q(e.gsize)],
      mh: e.mix.h.map(q), ms: e.mix.s.map(q), ml: e.mix.l.map(q),
      gs: [e.grade.s[0], q(e.grade.s[1]), q(e.grade.s[2])], gm: [e.grade.m[0], q(e.grade.m[1]), q(e.grade.m[2])], gh: [e.grade.h[0], q(e.grade.h[1]), q(e.grade.h[2])], bal: -q(e.grade.bal),
      nm: M.length, show, showM, asp: [s.w / long, s.h / long],
    };
    if (M.length) Object.assign(un, {
      mA: fl(m => m.type === 'linear' ? [m.x0, m.y0, m.x1, m.y1] : m.type === 'radial' ? [m.x, m.y, m.rx, m.ry] : [q(m.d0 ?? 0), q(m.d1 ?? 100), q(m.ds ?? 15), 0]),
      mB: fl(m => [m.mat === 'depth' ? 4 : { linear: 1, radial: 2, brush: 3, ai: 3, key: 5 }[m.type], +m.inv, q(m.lo), q(m.hi2)]),
      m1: fl(m => [m.exp, q(m.con), q(m.hi), q(m.sh)]), m2: fl(m => [q(m.temp), q(m.tint), q(m.sat), q(m.cla)]),
      m3: fl(m => [q(m.tex), q(m.fea ?? 50), m.a || 0]), m4: fl(m => [q(m.deh)]), m5: fl(m => tint(m.col)), mK: fl(m => m.key ? [m.key.h, m.key.w, q(m.key.s0), q(m.key.s1)] : [0, 0, 0, 0]), mL: fl(m => [q(m.key?.so ?? 0), +!!m.key, m.off ? 0 : q(m.op ?? 100)]),
    });
    return un;
  }
  geo(map, e) { return { R: [map.Rw, map.Rh], crop: [map.c.x, map.c.y, map.c.w, map.c.h], g1: [map.co, map.si, map.pv, map.ph], g2: [map.zoom, map.di, e.ca / 100 * .004], g3: [+e.fx, +e.fy, e.rot] }; }
  render(s, e, { w, h, set: sn, full = false, show = -1, showM = 0, cs = 'srgb', strip = null }) {
    e = active(e);
    const S = this.sets[sn] ||= { t: {} }, map = mapper(e, s.w, s.h, full), src = this.healed(s, e.spots), ws = s.space || 'srgb', wk = working(ws);
    const G = this.geo(map, e);
    const key = JSON.stringify([s.id, G, w, h, e.spots]);
    if (S.key !== key) {
      this.pass('geo', this.get(S, 'T', w, h), { S: src, ...G });
      const fit = n => { const k = Math.min(1, n / Math.max(w, h)); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; };
      const [lw, lh] = fit(384), [mw, mh] = fit(1000), sg = Math.max(lw, lh) * .02;
      const a = this.get(S, 'a', lw, lh), b = this.get(S, 'b', lw, lh), ab = this.get(S, 'ab', lw, lh);
      const bl = (x, y, sig) => { this.pass('blur', y, { S: x, d: [1 / x.w, 0], sg: sig }); this.pass('blur', x, { S: y, d: [0, 1 / x.h], sg: sig }); };
      this.pass('geo', a, { S: src, ...G }); this.pass('stats', b, { S: a, LW: wk.LW }); bl(b, a, sg);
      this.pass('ab', ab, { S: b }); bl(ab, a, sg * .6);
      const m = this.get(S, 'm', mw, mh), n = this.get(S, 'n', mw, mh);
      this.pass('geo', n, { S: src, ...G }); this.pass('stats', m, { S: n, LW: wk.LW }); bl(m, n, Math.max(.6, Math.max(mw, mh) * .0022));
      S.key = key; S.nr = '';
    }
    let T = S.t.T; const px = [1 / w, 1 / h];
    if (e.nrl || e.nrc) {
      const k = e.nrl + ',' + e.nrc, N = this.get(S, 'N', w, h);
      if (S.nr !== k) { this.pass('nr', N, { S: T, LW: wk.LW, px, amt: [e.nrl / 100, e.nrc / 100] }); S.nr = k; }
      T = N;
    }
    const un = { S: T, AB: S.t.ab, MID: S.t.m, ...this.uniforms(s, e, map, { w, h, show, showM, cs }), dith: strip ? 1 / 65535 : 1 / 255 };
    const ns = this.live(e), raw = ns.length ? { cvt: false, dith: 0, show: -1 } : {};
    if (strip) { // 16 bit dışa aktarma: 32 bit kayan noktalı şeritler hâlinde
      const gl = this.gl;
      for (let y = 0; y < h; y += 256) {
        const n = Math.min(256, h - y), t = this.get(S, 'd', w, n, 'd'), oR = [0, y / h, 1, n / h]; this.pass('main', t, { ...un, ...raw, oR }); const z = ns.length ? this.tail(ns, e, un, t, i => this.get(S, i % 2 ? 'd2' : 'd1', w, n, 'd'), this.get(S, 'dz', w, n, 'd'), oR) : t;
        const f = new Float32Array(w * n * 4), o = new Uint16Array(w * n * 3); gl.bindFramebuffer(gl.FRAMEBUFFER, z.fbo); gl.readPixels(0, 0, w, n, gl.RGBA, gl.FLOAT, f);
        for (let i = 0, k = 0; i < f.length; i += 4) { o[k++] = f[i] * 65535 + .5; o[k++] = f[i + 1] * 65535 + .5; o[k++] = f[i + 2] * 65535 + .5; } strip(o, n);
      } return null;
    }
    const out = this.get(S, 'out', w, h, 'b'); if (!ns.length) { this.pass('main', out, un); return out; }
    const first = this.get(S, 'p0', w, h); this.pass('main', first, { ...un, ...raw }); this.tail(ns, e, un, first, i => this.get(S, i % 2 ? 'p2' : 'p1', w, h), out);
    return out;
  }
  read(t, x = 0, y = 0, w = t.w, h = t.h) {
    const gl = this.gl, d = new Uint8Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, d); return d;
  }
  histogram(out, max = 300) {
    const k = Math.min(1, max / Math.max(out.w, out.h)), S = this.sets.hist ||= { t: {} };
    const t = this.get(S, 'h', Math.max(1, Math.round(out.w * k)), Math.max(1, Math.round(out.h * k)), 'b');
    this.pass('copy', t, { S: out }); const d = this.read(t); d.w = t.w; d.h = t.h; return d;
  }
  toCanvas(out) {
    const c = document.createElement('canvas'); c.width = out.w; c.height = out.h; const x = c.getContext('2d');
    for (let y = 0; y < out.h; y += 512) { const h = Math.min(512, out.h - y); x.putImageData(new ImageData(new Uint8ClampedArray(this.read(out, 0, y, out.w, h).buffer), out.w, h), 0, y); }
    return c;
  }
  present(out, before, un) { this.pass('screen', null, { S: out, B: before || out, res: [this.canvas.width, this.canvas.height], ...un }); }
}
