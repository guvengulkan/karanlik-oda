// WebGL2 görüntü işleme hattı.
// kaynak(sRGB8, mip) -> [rötuş] -> geometri(16F, doğrusal) -> [gürültü] -> banyo -> çıktı(RGBA8)
// Geometri ve bulanık katmanlar önbellektedir; kaydırıcı oynarken yalnız son geçiş çalışır.
import { mapper, curveFn } from './model.js';
import { reduce } from './raw.js';
import { SPACES, convert, gl3, working } from './color.js';

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArray;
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
  uniform sampler2D S,AB,MID,LUT; uniform sampler2DArray BR;
  uniform vec4 t1,t2,t3,t4,det,vg; uniform vec2 px,wh,gr; uniform bool bw,hdr,cvt; uniform mat3 labM,labI,outM; uniform float gam,dith; uniform float scale;
  uniform float mh[8],ms[8],ml[8]; uniform vec3 gs,gm,gh; uniform float bal;
  const int N=8; uniform int nm,show; uniform vec4 mA[N],mB[N],m1[N],m2[N]; uniform vec3 m3[N]; uniform vec2 asp;
  float maskAt(int i,vec2 u,float y){
    int ty=int(mB[i].x); float m; vec2 p=u*asp;
    if(ty==1){vec2 a=mA[i].xy*asp,d=mA[i].zw*asp-a; m=1.-smoothstep(0.,1.,dot(p-a,d)/max(dot(d,d),1e-8));}
    else if(ty==2){vec2 q=p-mA[i].xy*asp; float c=cos(m3[i].z),s=sin(m3[i].z); q=vec2(c*q.x+s*q.y,-s*q.x+c*q.y)/max(mA[i].zw,1e-4);
      m=1.-smoothstep(1.-m3[i].y,1.,length(q));}
    else m=texture(BR,vec3(u,float(i))).r;
    if(mB[i].y>.5)m=1.-m;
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
    vec4 a=t1,b=t2; vec3 d=t3.xyz; vec2 u=srcUV(o,0.);
    for(int i=0;i<nm;i++){float m=maskAt(i,u,yb); a+=m1[i]*m; b+=m2[i]*m; d.xy+=vec2(m3[i].x,mB2(i))*m; if(i==show)ov=m;}
    if(d.y>0.){vec3 g=sqrt(c); float t=max(.18,1.-.9*d.y*ab.z); c=max(vec3(0),(g-1.)/t+1.); c*=c;}
    else if(d.y<0.)c=mix(c,vec3(.72),-d.y*.6*(.35+.65*ab.z));
    vec3 wb=exp2(vec3(b.x*.7+b.y*.25,-b.y*.45,-b.x*.7+b.y*.25)); wb/=lum(wb); c*=wb;
    float ev=a.x, y=pow(clamp(exp2(base+ev),0.,1.),.4545);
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
    x=vec3(texture(LUT,vec2(x.r*.99902+.00049,.5)).r,texture(LUT,vec2(x.g*.99902+.00049,.5)).g,texture(LUT,vec2(x.b*.99902+.00049,.5)).b);
    vec3 lab=toLab(dec(x)); float C=length(lab.yz),h=degrees(atan(lab.z,lab.y)); h=mod(h+360.,360.);
    float dh=0.,ds=0.,dl=0.;
    for(int i=0;i<8;i++){float p=HC[(i+7)%8],n=HC[(i+1)%8],m=HC[i];
      float e=mod(h-m+540.,360.)-180., w=e<0.?1.+e/mod(m-p+360.,360.):1.-e/mod(n-m+360.,360.);
      w=smoothstep(0.,1.,w); dh+=mh[i]*w; ds+=ms[i]*w; dl+=ml[i]*w;}
    float cw=smoothstep(.01,.07,C);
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
    if(gr.x>0.){vec2 p=o/px/scale/(1.+gr.y*3.); float n=vn(p)+vn(p*1.9+17.)*.6-.8; float l=lum(x); x+=n*gr.x*.26*(.25+3.*l*(1.-l));}
    if(cvt){c=clamp(outM*dec(clamp(x,0.,1.)),0.,1.); x=gam>0.?pow(c,vec3(1./gam)):enc(c);}
    x+=(hash(gl_FragCoord.xy)-.5)*dith;
    if(show>=0)x=mix(x,vec3(.95,.12,.1),ov*.55);
    F=vec4(clamp(x,0.,1.),1);}`,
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
    this.lut = gl.createTexture(); this.lutKey = '';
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
      if (t === gl.SAMPLER_2D || t === gl.SAMPLER_2D_ARRAY) {
        gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(t === gl.SAMPLER_2D ? gl.TEXTURE_2D : gl.TEXTURE_2D_ARRAY, v.tex || v); gl.uniform1i(l, unit++);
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
    if (!s) return; const gl = this.gl; gl.deleteTexture(s.tex); this.free(s.heal);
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
  brushTex(w, h) {
    const gl = this.gl, tex = gl.createTexture(), T = gl.TEXTURE_2D_ARRAY;
    gl.bindTexture(T, tex); gl.texStorage3D(T, 1, gl.R8, w, h, 8);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(T, k, v);
    return { tex, w, h, fbo: gl.createFramebuffer() };
  }
  // Fırça katmanları: yalnız yeni eklenen parçaları çizer, geri alma olursa baştan kurar.
  brushes(s, masks) {
    if (!masks.some(m => m.type === 'brush')) return this.noBrush;
    const gl = this.gl, long = Math.max(s.w, s.h), k = Math.min(1, 1400 / long);
    const b = s.brush ||= this.brushTex(Math.max(1, Math.round(s.w * k)), Math.max(1, Math.round(s.h * k)));
    masks.forEach((m, i) => {
      if (m.type !== 'brush') return;
      const now = m.strokes.map(x => [x.id, x.pts.length]), old = s.layers[i];
      const ext = old && old.id === m.id && old.st.length <= now.length && old.st.every((x, j) => x[0] === now[j][0] && (x[1] === now[j][1] || (j === old.st.length - 1 && x[1] < now[j][1])));
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, b.tex, 0, i);
      if (!ext) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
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
      s.layers[i] = { id: m.id, st: now };
    });
    return b;
  }
  curves(c) {
    const key = JSON.stringify(c); if (key === this.lutKey) return this.lut;
    const gl = this.gl, m = curveFn(c.m), f = [curveFn(c.r), curveFn(c.g), curveFn(c.b)], d = new Float32Array(4096);
    for (let i = 0; i < 1024; i++) { const v = m(i / 1023); for (let k = 0; k < 3; k++) d[i * 4 + k] = f[k](v); d[i * 4 + 3] = 1; }
    gl.bindTexture(gl.TEXTURE_2D, this.lut); gl.texImage2D(gl.TEXTURE_2D, 0, this.lutFine ? gl.RGBA32F : gl.RGBA16F, 1024, 1, 0, gl.RGBA, gl.FLOAT, d); this.params(false);
    this.lutKey = key; return this.lut;
  }
  render(s, e, { w, h, set: sn, full = false, show = -1, cs = 'srgb', strip = null }) {
    const S = this.sets[sn] ||= { t: {} }, map = mapper(e, s.w, s.h, full), src = this.healed(s, e.spots), ws = s.space || 'srgb', wk = working(ws);
    const G = { R: [map.Rw, map.Rh], crop: [map.c.x, map.c.y, map.c.w, map.c.h], g1: [map.co, map.si, map.pv, map.ph], g2: [map.zoom, map.di, e.ca / 100 * .004], g3: [+e.fx, +e.fy, e.rot] };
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
    let T = S.t.T; const px = [1 / w, 1 / h], scale = Math.max(w / map.w, 1e-3);
    if (e.nrl || e.nrc) {
      const k = e.nrl + ',' + e.nrc, N = this.get(S, 'N', w, h);
      if (S.nr !== k) { this.pass('nr', N, { S: T, LW: wk.LW, px, amt: [e.nrl / 100, e.nrc / 100] }); S.nr = k; }
      T = N;
    }
    const q = v => v / 100, M = e.masks.slice(0, 8), long = Math.max(s.w, s.h);
    const fl = f => { const r = M.flatMap(f), n = M.length ? r.length / M.length : 1; while (r.length < 8 * n) r.push(0); return r; };
    const br = this.brushes(s, M), lut = this.curves(e.curve);
    const un = {
      S: T, AB: S.t.ab, MID: S.t.m, LUT: lut, BR: br, ...G, px, scale, bw: e.bw, hdr: !!s.hdr, ...wk, cvt: ws !== cs, outM: gl3(convert(ws, cs)), gam: SPACES[cs].gam, dith: strip ? 1 / 65535 : 1 / 255,
      t1: [e.exp, q(e.con), q(e.hi), q(e.sh)], t2: [q(e.temp), q(e.tint), q(e.sat), q(e.cla)], t3: [q(e.tex), q(e.deh), q(e.vib), 0],
      wh: [q(e.wh), q(e.bl)], det: [q(e.sharp), e.srad, q(e.smask), 0], vg: [q(e.vig), q(e.vmid), q(e.vfea), 0], gr: [q(e.grain), q(e.gsize)],
      mh: e.mix.h.map(q), ms: e.mix.s.map(q), ml: e.mix.l.map(q),
      gs: [e.grade.s[0], q(e.grade.s[1]), q(e.grade.s[2])], gm: [e.grade.m[0], q(e.grade.m[1]), q(e.grade.m[2])], gh: [e.grade.h[0], q(e.grade.h[1]), q(e.grade.h[2])], bal: -q(e.grade.bal),
      nm: M.length, show, asp: [s.w / long, s.h / long],
    };
    if (M.length) Object.assign(un, {
      mA: fl(m => m.type === 'linear' ? [m.x0, m.y0, m.x1, m.y1] : m.type === 'radial' ? [m.x, m.y, m.rx, m.ry] : [0, 0, 0, 0]),
      mB: fl(m => [{ linear: 1, radial: 2, brush: 3 }[m.type], +m.inv, q(m.lo), q(m.hi2)]),
      m1: fl(m => [m.exp, q(m.con), q(m.hi), q(m.sh)]), m2: fl(m => [q(m.temp), q(m.tint), q(m.sat), q(m.cla)]),
      m3: fl(m => [q(m.tex), q(m.fea ?? 50), m.a || 0]), m4: fl(m => [q(m.deh)]),
    });
    if (strip) { // 16 bit dışa aktarma: 32 bit kayan noktalı şeritler hâlinde
      const gl = this.gl;
      for (let y = 0; y < h; y += 256) {
        const n = Math.min(256, h - y), t = this.get(S, 'd', w, n, 'd'); this.pass('main', t, { ...un, oR: [0, y / h, 1, n / h] });
        const f = new Float32Array(w * n * 4), o = new Uint16Array(w * n * 3); gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.readPixels(0, 0, w, n, gl.RGBA, gl.FLOAT, f);
        for (let i = 0, k = 0; i < f.length; i += 4) { o[k++] = f[i] * 65535 + .5; o[k++] = f[i + 1] * 65535 + .5; o[k++] = f[i + 2] * 65535 + .5; } strip(o, n);
      } return null;
    }
    const out = this.get(S, 'out', w, h, 'b'); this.pass('main', out, un);
    return out;
  }
  read(t, x = 0, y = 0, w = t.w, h = t.h) {
    const gl = this.gl, d = new Uint8Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, d); return d;
  }
  histogram(out) {
    const k = Math.min(1, 300 / Math.max(out.w, out.h)), S = this.sets.hist ||= { t: {} };
    const t = this.get(S, 'h', Math.max(1, Math.round(out.w * k)), Math.max(1, Math.round(out.h * k)), 'b');
    this.pass('copy', t, { S: out }); return this.read(t);
  }
  toCanvas(out) {
    const c = document.createElement('canvas'); c.width = out.w; c.height = out.h; const x = c.getContext('2d');
    for (let y = 0; y < out.h; y += 512) { const h = Math.min(512, out.h - y); x.putImageData(new ImageData(new Uint8ClampedArray(this.read(out, 0, y, out.w, h).buffer), out.w, h), 0, y); }
    return c;
  }
  present(out, before, un) { this.pass('screen', null, { S: out, B: before || out, res: [this.canvas.width, this.canvas.height], ...un }); }

  // Örnek kareler: hiçbir yerden indirilmez, burada çizilir.
  sample(v, w, h) {
    FS.sample = SAMPLE; const S = this.sets.smp ||= { t: {} }, t = this.get(S, 's', w, h, 'b');
    this.pass('sample', t, { v, A: w / h }); const c = this.toCanvas(t); this.freeSet('smp'); return c;
  }
}

const SAMPLE = `uniform float v,A;
float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<7;i++){s+=a*n2(p);p=p*2.03+vec2(17.1,9.2);a*=.5;}return s;}
float ridge(float x,float k){float s=0.,a=.5,f=1.;for(int i=0;i<8;i++){s+=a*(1.-abs(2.*n2(vec2(x*f+k*7.3,k*3.1))-1.));f*=2.07;a*=.47;}return s;}
vec3 sky(vec2 p,vec2 sun){
  vec3 top=v<.5?vec3(.10,.17,.36):v<1.5?vec3(.46,.55,.62):vec3(.10,.30,.62), low=v<.5?vec3(.95,.52,.28):v<1.5?vec3(.80,.80,.76):vec3(.70,.80,.86);
  float h=clamp(p.y/.62,0.,1.); vec3 c=mix(top,low,pow(h,v<.5?2.4:1.5));
  float cl=smoothstep(.42,.78,fbm(vec2(p.x*2.2+p.y*1.4,p.y*7.+v*4.))); vec3 cc=v<.5?mix(vec3(.30,.22,.36),vec3(1.,.60,.38),h):v<1.5?vec3(.86):vec3(.97);
  c=mix(c,cc,cl*(v>1.5?.85:.6)*smoothstep(0.,.12,p.y+.05));
  float d=length((p-sun)*vec2(1,1)); vec3 sc=v<.5?vec3(1.,.72,.4):vec3(1.,.96,.88);
  return c+sc*(exp(-d*d*900.)*1.2+exp(-d*7.)*.42)*(v>1.5?.5:1.);
}
vec3 land(vec2 p,vec2 sun){
  vec3 c=sky(p,sun); vec3 haze=v<.5?vec3(.80,.46,.36):v<1.5?vec3(.76,.78,.76):vec3(.62,.74,.84);
  for(int i=0;i<6;i++){float f=float(i),z=f/5.;
    float hh=.60-.27*(1.-z)*ridge(p.x*(1.1+f*.35)+f*3.7,f+v*2.+1.)+.05*z-(1.-z)*.02+z*.02;
    float tr=i>3?(.012+.016*n2(vec2(p.x*(150.-f*14.),f)))*smoothstep(.2,.9,n2(vec2(p.x*(230.-f*20.),f+3.))):0.;
    float e=hh-tr; float m=smoothstep(e-.0009,e+.0009,p.y);
    float dep=(p.y-e); float g=fbm(vec2(p.x*26.+f*9.,p.y*46.-p.x*14.)); float g2=fbm(vec2(p.x*120.,p.y*170.+f));
    vec3 rock=v<.5?vec3(.13,.11,.17):v<1.5?vec3(.10,.15,.13):vec3(.20,.25,.16); if(i<3)rock=mix(rock,v>1.5?vec3(.42,.42,.44):rock*1.3,.7);
    rock*=.45+1.3*g*(.6+.8*g2); float sn=(v>1.5||v<.5)&&i<2?smoothstep(.52,.62,g+.35-dep*4.2):0.; rock=mix(rock,v<.5?vec3(.86,.56,.52):vec3(.95),sn*.75);
    float light=clamp(1.-abs(p.x-sun.x)*1.1,0.,1.); rock+=haze*light*.10*(1.-z)*g;
    vec3 q=mix(haze,rock,.16+.84*pow(z,.75)); q=mix(q,haze,smoothstep(0.,.16,dep)*(1.-z)*(v>.5&&v<1.5?.95:.55));
    c=mix(c,q,m);}
  return c;
}
void main(){vec2 p=vec2(o.x*A,o.y); vec2 sun=vec2(A*(v<.5?.66:v<1.5?.36:.8),v<.5?.415:.2); float wl=.665; vec3 c;
  if(p.y<wl)c=land(p,sun);
  else{float d=(p.y-wl)/(1.-wl); float k=.0016+d*.012; float w=(fbm(vec2(p.x*5./(d+.12),pow(d,.5)*62.))-.5);
    vec2 r=vec2(p.x+w*k*3.,wl-(p.y-wl)*1.18+w*k*7.); c=land(r,sun)*vec3(.70,.76,.82); c=mix(c,v<.5?vec3(.05,.08,.15):v<1.5?vec3(.28,.34,.34):vec3(.03,.16,.24),.18+.5*d*d);
    float gl=smoothstep(.62,.9,fbm(vec2(p.x*26.,d*90.)))*exp(-abs(p.x-sun.x)*(5.-3.*d)); c+=(v<.5?vec3(1.,.6,.32):vec3(.8))*gl*.55;
    float sh=.93+.05*n2(vec2(p.x*3.,2.))+.03*fbm(vec2(p.x*20.,1.)); float st=smoothstep(sh-.004,sh+.006,p.y+.035*pow(abs(o.x-.45)*2.,2.)); float g=fbm(p*vec2(60,120)); c=mix(c,vec3(.10,.09,.08)*(.3+1.7*g),st);}
  c=mix(c,vec3(lum(c)),.12)*.82+.03; c+=(hash(gl_FragCoord.xy)-.5)*.014; F=vec4(clamp(c,0.,1.),1);}`;
