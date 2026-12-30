/* The map in 3D. It shows the same markers, exits, quests and route as the flat map, which keeps running underneath.
   A frame is only drawn when something changes, so it sits idle while you play. */
(function () {
  "use strict";
  const { state, db, set } = Store, { canvas } = Land;
  const host = document.getElementById("deep"), calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches, small = () => innerWidth <= 760;
  let hdr = false, still = 0, later = 0, develop = 0; // still: how much light the picture has gathered since the view stopped
  let gl = null, cv = null, pinBox = null, tip = null, P = null, S = null, want = "", job = 0, due = 0, seen = -1, flight = 0, glide = 0;
  const cam = { x: 0, y: 0, z: 0, dist: 600, yaw: 0, tilt: 0.9 }, FOV = 0.66, held = new Set();
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t, ease = (t) => 1 - Math.pow(1 - t, 3), smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  // --- shaders
  const TOP = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray; precision highp sampler2DShadow;
uniform mat4 uVP; uniform vec3 uEye; uniform vec4 uHaze; uniform vec4 uAim; // uAim: what you're looking at, and how far round it roofs come off
const vec3 SUN = vec3(-.37,.70,-.61);`;
  // Shared by everything that gets lit: sunlight with shadows, light from the sky, and film-like colour.
  const LIT = `
uniform mat4 uSunA, uSunB, uSkyA, uSkyB; uniform sampler2DShadow uShA, uShB, uSkA, uSkB; uniform vec4 uSh, uSkyD; uniform vec2 uShPx, uSkPx; uniform vec3 uSunD; uniform sampler2D uNoise;
const vec3 SUNC = vec3(2.62,2.20,1.62), SKYC = vec3(.54,.66,.84), EARTH = vec3(.36,.32,.25);
float pcf(sampler2DShadow s, vec3 q, float r){ float a=0.; for(int i=0;i<16;i++) a+=texture(s,vec3(q.xy+(vec2(i&3,i>>2)-1.5)*r,q.z)); return a/16.; }
float shadow(vec3 p, vec3 n){ if(uSh.w<.5) return 1.; bool one=uSkyD.w>.5;
  if(uSh.z>.5){ vec3 q=(uSunB*vec4(p+n*uSh.y*(one?1.7:2.4),1.)).xyz; vec2 e=abs(q.xy-.5); if(max(e.x,e.y)<.492) return one?texture(uShB,q):pcf(uShB,q,uShPx.y*1.15); }
  vec3 q=(uSunA*vec4(p+n*uSh.x*(one?1.5:2.),1.)).xyz; vec2 e=abs(q.xy-.5); return max(e.x,e.y)<.499?(one?texture(uShA,q):pcf(uShA,q,uShPx.x*.95)):1.; }
// Can this spot see the piece of sky this pass is looking at?
float open1(vec3 p, vec3 n){
  if(uSh.z>.5){ vec3 q=(uSkyB*vec4(p+n*uSkPx.y*1.6,1.)).xyz; vec2 e=abs(q.xy-.5); if(max(e.x,e.y)<.492) return texture(uSkB,q); }
  vec3 q=(uSkyA*vec4(p+n*uSkPx.x*1.4,1.)).xyz; vec2 e=abs(q.xy-.5); return max(e.x,e.y)<.499?texture(uSkA,q):1.; }
vec3 lin(vec3 c){ return c*(c*(c*.305306+.682171)+.0125228); }
vec3 tone(vec3 c){ c*=1.14; c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14); return pow(clamp(c,0.,1.),vec3(.4545)); }
#ifdef HDR
vec3 film(vec3 c){ return clamp(c,0.,24.); }
#define PAINT(d) tone(d)
vec3 raw(vec3 d){ vec3 y=pow(clamp(d,0.,.985),vec3(2.2)), a=2.51-2.43*y, b=.03-.59*y; return (-b+sqrt(b*b+.56*a*y))/(2.28*a); } // a colour as it should look on screen, turned back into light
#else
vec3 film(vec3 c){ return tone(c); }
#define PAINT(d) (d)
vec3 raw(vec3 d){ return d; }
#endif
vec3 heaven(vec3 d){ float s=max(dot(d,SUN),0.); return mix(vec3(.74,.77,.75),vec3(.24,.36,.52),pow(max(d.y,0.),.5))+vec3(1.,.74,.42)*(pow(s,9.)*.3+pow(s,420.)*4.); }
vec3 haze(vec3 c, vec3 p){ float d=length(p-uEye)/uHaze.w; return mix(c,uHaze.rgb,1.-exp(-d*d)); }
vec3 fall(vec3 n, vec3 gn, vec3 p){ vec3 v=normalize(uEye-p), sun=SUNC*max(dot(n,uSunD),0.)*(dot(gn,uSunD)>0.?shadow(p,gn):0.);
  if(uSkyD.w<.5) return sun+mix(EARTH,SKYC,n.y*.5+.5)+vec3(.2,.19,.175)*max(dot(n,v),0.);
  float d=max(dot(n,uSkyD.xyz),0.), warm=max(dot(uSkyD.xyz,SUN),0.); if(d>0.&&dot(gn,uSkyD.xyz)>-.02) d*=open1(p,gn);
  return sun+2.05*d*mix(SKYC*(1.12-.24*uSkyD.y),vec3(1.15,.95,.72),warm*warm*.45)+EARTH*(.62-.42*n.y)*.95+vec3(.10,.095,.088)*max(dot(n,v),0.); }
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }`;
  // The surfaces modelled in Blender, one after another: grass, fallen leaves, gravel, dirt, asphalt, concrete, rock, brick, plaster, corrugated, seamed roof, tiles, felt, planks, paint, floor tiles, bark.
  const TURF = 260;
  const SKINS = `
uniform sampler2DArray uMat, uBump; vec2 gx, gy;
const vec2 SZ[17]=vec2[17](vec2(2.),vec2(2.),vec2(2.),vec2(2.),vec2(4.),vec2(3.),vec2(3.),vec2(2.08,2.04),vec2(3.),vec2(2.56),vec2(2.1),vec2(1.92,2.04),vec2(4.),vec2(1.6),vec2(2.),vec2(2.),vec2(1.));
void tread(vec2 p){ gx=dFdx(p); gy=dFdy(p); }
vec3 surf(int k, vec2 p, out vec3 b){ vec2 z=1./SZ[k]; vec3 q=vec3(p*z,float(k)); b=textureGrad(uBump,q,gx*z,gy*z).xyz; b.xy=b.xy*2.-1.; return textureGrad(uMat,q,gx*z,gy*z).rgb*2.381; }
// The same surface laid twice, turned, and swapped about in patches, so you never spot it repeating.
vec3 loose(int k, vec2 p, out vec3 b){ const mat2 R=mat2(.8,.6,-.6,.8); vec3 b1,b2; vec3 a=surf(k,p,b1); vec2 z=1./SZ[k]; vec2 p2=R*p*.79+vec2(3.7,1.9); vec3 q=vec3(p2*z,float(k)); vec2 g1=R*gx*.79*z,g2=R*gy*.79*z; b2=textureGrad(uBump,q,g1,g2).xyz; b2.xy=(b2.xy*2.-1.)*R; vec3 c=textureGrad(uMat,q,g1,g2).rgb*2.381; float w=smoothstep(.40,.60,texture(uNoise,p*.027+float(k)*.13).r+(c.g-a.g)*.12); b=mix(b1,b2,w); return mix(a,c,w); }`;
  const SRC = {
    ground: [`layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; uniform vec4 uBox; out vec3 vP; out vec3 vN; out vec2 vT;
      void main(){ vP=aP; vN=aN; vT=(aP.xz-uBox.xy)/uBox.zw; gl_Position=uVP*vec4(aP,1.); }`,
    `in vec3 vP; in vec3 vN; in vec2 vT; out vec4 o; uniform sampler2D uSkin,uOver,uNear,uKind; uniform vec4 uNearBox; uniform float uLight,uAlpha,uHoles;
      void main(){ vec4 b=texture(uSkin,vT); if(uNearBox.z>0.){ vec2 q=(vP.xz-uNearBox.xy)/uNearBox.zw; if(q.x>0.&&q.y>0.&&q.x<1.&&q.y<1.){ vec4 n=texture(uNear,q); vec2 e=smoothstep(0.,.08,q)*smoothstep(0.,.08,1.-q); float k=e.x*e.y*n.a; b.rgb=mix(b.rgb,n.rgb/max(n.a,.01),k); } }
      if(uHoles>.5&&b.a<.35) discard;
      vec3 kind=texture(uKind,vT).rgb, gn=normalize(vN), V=normalize(uEye-vP); float far=length(uEye-vP), close=1.-smoothstep(60.,420.,far);
      vec3 s=b.rgb/max(b.a,.01)*uLight; s=min(s,.54)+.17*(1.-exp(-max(s-.54,0.)*2.6)); 
      // The photo has hard black shading painted into its hillsides. Fill it from the land around it; the light here makes its own shade.
      if(uHoles<.5){ float dk=dot(textureLod(uSkin,vT,2.6).rgb,vec3(.3,.59,.11))*uLight, px=dot(s,vec3(.3,.59,.11)); vec3 round1=textureLod(uSkin,vT,7.).rgb*uLight, round2=textureLod(uSkin,vT,9.).rgb*uLight; vec3 fill=mix(round1,round2,.6); fill*=clamp(.27/max(dot(fill,vec3(.3,.59,.11)),.02),1.,2.2); s=mix(s,fill*(.8+.4*texture(uNoise,vP.xz*.11).g),max(1.-smoothstep(.06,.19,mix(dk,px,.45)),1.-smoothstep(.30,.78,px/max(dot(fill,vec3(.3,.59,.11)),.05)))*(1.-smoothstep(.1,.4,kind.r))*(1.-kind.b*.8)*.85); }
      vec3 alb=lin(s); alb=mix(vec3(dot(alb,vec3(.3,.59,.11))),alb,.78)*.5; alb.b=min(alb.b,max(alb.r,alb.g)*1.12+.02); alb*=mix(vec3(1.),vec3(.98,.86,.86),smoothstep(.0,.05,alb.g-max(alb.r,alb.b)));
      vec3 n=gn; vec4 g2=texture(uNoise,vP.xz*.047+.3); float shut=1.;
      if(uHoles<.5){ // what the photo shows is only a colour from up close: lay the real surface over it
        tread(vP.xz); float lum=dot(alb,vec3(.3,.59,.11)), hue=alb.g/max(alb.r,.002), dry=smoothstep(1.13,.94,hue), pv=kind.b*(1.-kind.r), rk=smoothstep(.2,.7,kind.g)*(1.-pv), wild=smoothstep(.40,.62,texture(uNoise,vP.xz*.021+.6).b+smoothstep(.13,.05,lum)*.25);
        float w[7]; w[0]=(1.-dry)*(1.-wild*.8); w[1]=(1.-dry)*wild*.8; w[3]=dry*(1.-smoothstep(.13,.26,lum)); w[2]=dry-w[3]; for(int i=0;i<4;i++) w[i]*=(1.-pv)*(1.-rk); w[4]=pv*(1.-smoothstep(.20,.34,lum)*.75); w[5]=pv-w[4]; w[6]=rk;
        vec3 sum=vec3(0.), bm=vec3(0.), own=vec3(0.); float tot=0.; const vec3 OWN[7]=vec3[7](vec3(0.111,0.125,0.042),vec3(0.180,0.122,0.059),vec3(0.283,0.248,0.199),vec3(0.236,0.177,0.117),vec3(0.296,0.290,0.277),vec3(0.486,0.476,0.455),vec3(0.430,0.419,0.393));
        for(int i=0;i<7;i++) if(w[i]>.03){ vec3 b, d=loose(i,vP.xz,b); float q=w[i]*(.25+b.z*1.1+.5*dot(d,vec3(.33))); q*=q*q; sum+=d*q; bm+=b*q; own+=OWN[i]*q; tot+=q; }
        sum/=tot; bm/=tot; own/=tot; alb=mix(alb,own*lum/max(dot(own,vec3(.3,.59,.11)),.01),.34)*mix(vec3(1.),sum,.92); shut=mix(1.,bm.z,.7); n=normalize(gn+vec3(bm.x,0.,bm.y)*1.15+vec3(g2.b-.5,0.,g2.a-.5)*.22*(1.-pv)*close); alb*=.84+.32*g2.r; }
      vec3 c; float wet=smoothstep(.42,.6,kind.r);
      if(uHoles>.5) c=alb*2.05*(.62+.38*gn.y); else c=alb*fall(n,gn,vP)*shut;
      if(wet>0.){ vec2 w=vP.xz, wa=mat2(.82,.57,-.57,.82)*w, wb=mat2(.34,-.94,.94,.34)*w; float gust=(.35+1.3*texture(uNoise,wb*.0021+.1).r)*(.3+.7*close); // turned and stretched differently, so the sea never repeats
        vec4 wx=texture(uNoise,wa*.0317), wy=texture(uNoise,wb*.0129+.3), wz=texture(uNoise,wa*.171+.4); vec3 wn=normalize(vec3(((wx.b-.5)*.11+(wy.b-.5)*.09)*gust+(wz.b-.5)*.11*close,1.,((wx.a-.5)*.11+(wy.a-.5)*.09)*gust+(wz.a-.5)*.11*close));
        float f=.03+.97*pow(1.-max(dot(wn,V),0.),4.5), sh=shadow(vP,gn); vec3 R=reflect(-V,wn); R.y=abs(R.y);
        vec3 body=mix(alb*fall(gn,gn,vP)*vec3(.34,.5,.52),vec3(.022,.052,.058),smoothstep(.55,.98,kind.r)*.72); vec3 sky=heaven(R); sky=min(sky,vec3(1.1))+vec3(1.,.82,.55)*pow(max(dot(R,SUN),0.),90.)*1.6*sh;
        c=mix(c*mix(.62,1.,smoothstep(.6,.44,kind.r)),mix(body,sky*.82,f),wet); }
      vec4 v=texture(uOver,vT); vec3 d=film(c); if(v.a>.004){ vec3 q=PAINT(d); d=raw(mix(q,v.rgb/v.a*(.45+.75*dot(q,vec3(.33))),v.a)); } d=haze(d,vP); o=vec4(d*uAlpha,uAlpha); }`],
    side: [`layout(location=0) in vec4 aP; out float vK; out vec3 vP; void main(){ vK=aP.w; vP=aP.xyz; gl_Position=uVP*vec4(aP.xyz,1.); }`,
      `in float vK; in vec3 vP; out vec4 o; void main(){ vec3 n=normalize(cross(dFdx(vP),dFdy(vP))); float along=vP.x+vP.z, w=texture(uNoise,vec2(along*.004,.2)).r*5.+texture(uNoise,vec2(along*.03,vP.y*.05)).r*1.6, y=vP.y*.55+w; float bands=texture(uNoise,vec2(.37,y*.045)).r, grit=texture(uNoise,vec2(along*.12,vP.y*.16)).g;
        vec3 c=mix(vec3(.115,.09,.062),vec3(.20,.165,.12),bands); c*=.7+.6*grit; c=mix(c,vec3(.05,.052,.03),smoothstep(.9,1.,vK)); c*=.5+.5*abs(n.x)*.6+.3*max(dot(n,SUN),0.)*2.; vec3 d=film(c*1.2); o=vec4(mix(uHaze.rgb,d,smoothstep(.0,.95,vK)),1.); }`],
    // aU: where on the wall (bays or metres, storeys or metres), which building, and whether it goes when the roof comes off.
    solid: [`layout(location=0) in vec3 aP; layout(location=1) in vec4 aN; layout(location=2) in vec4 aC; layout(location=3) in vec4 aU; uniform sampler2D uInfo; uniform float uLift;
      out vec3 vP; out vec3 vN; out vec2 vU; flat out vec4 vC; flat out vec4 vO;
      void main(){ int id=int(aU.z+.5); vP=aP+vec3(0.,uLift,0.); vN=aN.xyz; vU=aU.xy; vC=vec4(aC.rgb,aC.a*255.); vO=vec4(0.,-1e5,1e5,float(id));
        if(id>0){ int i=id*2; ivec2 q=ivec2(i%256,i/256); vec4 a=texelFetch(uInfo,q,0), b=texelFetch(uInfo,q+ivec2(1,0),0); float near=uAim.w>0.?1.-smoothstep(uAim.w*.72,uAim.w,length(a.xy-uAim.xz)-a.z*.6):0., t=max(b.w,b.z*near); vO.xyz=vec3(t,a.w,a.w+b.x);
          if(aU.w>.5&&t>.8){ gl_Position=vec4(2.,2.,2.,1.); return; }
          if(t>0.){ float top=a.w+mix(b.x+5.,min(b.x,b.y),t); vO.z=top; if(vP.y>top){ vU.y*=(top-a.w)/max(.1,vP.y-a.w); vP.y=top; } } }
        gl_Position=uVP*vec4(vP,1.); }`,
    `in vec3 vP; in vec3 vN; in vec2 vU; flat in vec4 vC; flat in vec4 vO; out vec4 o;
      vec3 RUST=vec3(.16,.062,.028); vec3 bmp; float hole;
      // A window set back into the wall with a room behind it. r: its opening within one bay and storey.
      vec3 pane(vec3 wall, vec3 n, vec3 I, vec3 T, vec2 u, vec4 r, float deep, inout float shine, float seed){
        vec2 c=floor(u), f=fract(u); float px=max(fwidth(u.x),fwidth(u.y)); float into=max(-dot(I,n),.12); vec2 st=vec2(dot(I,T),I.y)/into*deep/3.1, g=f+st;
        float h=h21(c+seed), h2=h21(c*1.7+seed+3.), in1=step(r.x,f.x)*step(f.x,r.z)*step(r.y,f.y)*step(f.y,r.w), in2=step(r.x,g.x)*step(g.x,r.z)*step(r.y,g.y)*step(g.y,r.w);
        vec2 e=min(g-r.xy,r.zw-g); float frame=1.-step(.020,min(e.x,e.y)), mid=max(step(abs(g.x-(r.x+r.z)*.5),.011),step(abs(g.y-(r.y+(r.w-r.y)*.72)),.009)*step(g.x,(r.x+r.z)*.5));
        // look into the room: whichever of its far wall, sides, floor or ceiling the view meets first
        vec3 d=vec3(dot(I,T),I.y,into), at=vec3(g,0.)*3.1; vec3 far1=vec3(d.x>0.?3.1:0.,d.y>0.?3.0:.08,3.6+h2*2.), q=(far1-at)/(sign(d)*max(abs(d),1e-3)); float t=min(min(q.x,q.y),q.z); vec3 w=at+d*t;
        vec3 paper=mix(vec3(.34,.30,.22),mix(vec3(.24,.30,.27),vec3(.36,.33,.31),step(.6,h2)),step(.35,h2)), room=t==q.y?(d.y<0.?vec3(.20,.135,.08)*(.8+.3*step(.5,fract(w.x*2.5))):vec3(.42,.41,.38)):paper*(w.y<1.1&&h2>.5?.62:1.); if(t==q.z&&abs(w.x-2.1)<.42&&w.y<2.05) room=vec3(.11,.075,.045);
        room*=.05+.62*exp(-w.z*.62)*(.55+.45*smoothstep(0.,.6,w.y)); 
        if(h>.72) room=mix(room,mix(vec3(.30,.27,.21),vec3(.24,.27,.29),h2)*(.8+.25*sin(g.x*95.)),step(h>.88?r.y:r.y+(r.w-r.y)*.55,g.y)*step(h>.88?0.:.16,abs(g.x-(r.x+r.z)*.5)*step(g.y,r.w))); if(h<.07) room=vec3(.17,.125,.08)*(.7+.4*step(.5,fract(g.y*9.)));
        vec3 R=reflect(I,normalize(n+(vec3(h,h2,h21(c+9.))-.5)*.03)), sky=heaven(vec3(R.x,abs(R.y),R.z)); float fr=.05+.7*pow(1.-max(-dot(I,n),0.),3.4), broke=step(h,.24)*step(.07,h)*step(.35,abs(fract(g.x*3.1+g.y*1.7+h*5.)-.5)*2.*h2+.25); vec3 glass=h<.07?room:room+sky*fr*mix(.75,.05,broke);
        vec3 wood=mix(vec3(.46,.45,.41),vec3(.17,.11,.07),step(.62,fract(seed*.37))); glass=mix(glass,wood*.8,max(frame,mid*step(.07,h))*.9); glass*=mix(.55,1.,smoothstep(0.,.16,r.w-g.y)); vec3 reveal=wall*(g.y<r.y?1.05:g.y>r.w?.32:.55); vec3 v=mix(wall,mix(reveal,glass,in2),in1); shine=0.; float fl=smoothstep(.22,.7,px); hole=mix(in1,(r.z-r.x)*(r.w-r.y)*.8,fl);
        float sill=step(r.x-.02,f.x)*step(f.x,r.z+.02)*step(r.y-.05,f.y)*step(f.y,r.y); v*=1.-.35*step(r.x,f.x)*step(f.x,r.z)*step(r.y-.13,f.y)*step(f.y,r.y-.05)*(1.-fl); v=mix(v,wall*1.12+.03,sill*(1.-fl)*.7);
        return mix(v,mix(wall,glass,(r.z-r.x)*(r.w-r.y)*.8),fl); }
      void main(){ int m=int(vC.a+.5); vec3 n=normalize(vN), c=lin(vC.rgb)*.62, I=normalize(vP-uEye); bool back=dot(n,I)>0.; float up=vP.y-vO.y, far=length(vP-uEye), close=1.-smoothstep(40.,260.,far); hole=0.; bmp=vec3(0.,0.,1.);
        vec3 gn=n, T=abs(n.y)>.9?vec3(1.,0.,0.):normalize(cross(vec3(0.,1.,0.),n)); vec2 w=abs(n.y)>.6?vP.xz:vec2(dot(vP,T),vP.y); float shine=0., glow=0., rough=1.; vec3 B=abs(n.y)>.9?vec3(0.,0.,1.):normalize(cross(n,T)); 
        vec4 big=texture(uNoise,w*.021), fine=texture(uNoise,w*.23); float streak=texture(uNoise,vec2(w.x*.16,w.y*.012)).r, dirt=smoothstep(.45,.85,big.r)*.5+smoothstep(.5,.9,streak)*.5; vec3 x;
        bool sheet=m==8||m==9; if(sheet){ T=normalize(cross(vec3(0.,1.,0.),abs(gn.y)>.97?vec3(0.,0.,1.):gn)); B=normalize(cross(gn,T)); } vec2 shift=vec2(vO.w*1.37,0.); tread(sheet?vU:w);
        if(back&&vO.w>.5&&m!=14){ gn=n=-n; x=surf(8,w,bmp); c=mix(vec3(.40,.37,.29),vec3(.20,.25,.21),step(up,1.35))*x*(.85+.3*big.r); B=vec3(0.,1.,0.); T=cross(B,n); bmp.x=-bmp.x; }
        else if(m==1){ vec2 f=fract(vU); float px=fwidth(vU.x)+fwidth(vU.y); x=surf(5,w+shift+floor(vU)*.77,bmp); c*=x*(.90+.2*h21(floor(vU)+vO.w)); c*=1.-.22*dirt; float j=(1.-smoothstep(.0,.014+px*.6,min(min(f.x,1.-f.x),min(f.y,1.-f.y))))*(1.-smoothstep(.15,.6,px)); c*=1.-.55*j; vec2 k=smoothstep(.03,.0,vec2(min(f.x,1.-f.x),min(f.y,1.-f.y)))*sign(.5-f); bmp.xy-=k*.35*(1.-smoothstep(.1,.4,px)); c=pane(c,n,I,T,vU,vec4(.24,.32,.76,.78),.24,shine,vO.w); }
        else if(m==2||m==21){ x=surf(7,w,bmp); c*=mix(vec3(dot(x,vec3(.3,.59,.11))),x,.8); c*=(.86+.3*big.r)*(1.-.24*dirt); if(m==2) c=pane(c,n,I,T,vU,vec4(.27,.30,.73,.78),.28,shine,vO.w); }
        else if(m==3||m==11){ x=surf(9,w+shift,bmp); float rust=smoothstep(.62,.86,big.g*.5+big.r*.35+streak*.3)*(m==11?.3:.55); c=c*x; c=mix(c,RUST*(.7+.8*fine.g)*(.6+.4*x.g),rust); c*=.9+.2*h21(vec2(floor(w.x/2.56),floor(w.y/2.56))+vO.w); if(m==11&&gn.y>.6) bmp.xy*=.4; shine=.22*(1.-rust); rough=1.1; }
        else if(m==8){ x=surf(10,vU+shift,bmp); float rust=smoothstep(.58,.84,big.g*.5+big.r*.35+texture(uNoise,vec2(vU.x*.16,vU.y*.02)).r*.3)*.6; c=c*x; c=mix(c,RUST*(.7+.8*fine.g)*(.6+.4*x.g),rust); c*=.84+.3*fine.r*.6+.12*h21(vec2(floor(vU.x/.42),vO.w)); shine=.3*(1.-rust); rough=1.2; }
        else if(m==4){ vec2 cell=floor(vU), f=fract(vU); float px=fwidth(vU.x), h=h21(cell+vO.w); vec3 gn2=normalize(n+(vec3(h,h21(cell*1.3+3.),h21(cell*2.1+7.))-.5)*.035), R=reflect(I,gn2); vec3 sky=heaven(vec3(R.x,abs(R.y)+.02,R.z)); sky+=.35*smoothstep(.45,.75,texture(uNoise,R.xz/(abs(R.y)+.35)*.09).r)*step(0.,R.y); sky=mix(sky,sky*vec3(.32,.33,.31),smoothstep(.12,-.05,R.y)); float fr=.30+.62*pow(1.-max(-dot(I,n),0.),2.6);
          vec3 d=vec3(dot(I,T),I.y,max(-dot(I,n),.12)), at=vec3(f*vec2(1.6,3.6),0.), q=(vec3(d.x>0.?6.:-4.,d.y>0.?3.3:0.,7.)-at)/(sign(d)*max(abs(d),1e-3)); float t=min(q.y,q.z); vec3 hit=at+d*t; vec3 inside=(t==q.y?(d.y>0.?mix(vec3(.20),vec3(.9,.86,.7),step(.8,h)*step(abs(fract(hit.z*.42)-.5),.09)):vec3(.10,.09,.075)):vec3(.12,.115,.10))*exp(-hit.z*.28)*.7; inside=mix(inside,vec3(.32,.31,.27)*(.75+.35*step(.5,fract(f.y*22.))),step(.62,h)*step(1.-fract(h*7.),f.y)*step(h,.8)); 
          vec3 g=mix(inside,sky*(c*.55+.42),fr); float bar=max(1.-smoothstep(.028,.04+px,min(f.x,1.-f.x)),1.-smoothstep(.014,.022+px,f.y)); float band=step(.86,f.y); g=mix(g,c*.30+sky*.09,band); g=mix(g,vec3(.02),step(h21(cell*3.3+vO.w),.025)); vec3 frm=vec3(.16,.165,.165)*fall(n,gn,vP); vec3 lit=mix(g,frm,bar*.9*(1.-smoothstep(.4,1.2,px))); o=vec4(haze(film(lit*(.72+.28*shadow(vP,gn))),vP),1.); return; }
        else if(m==5){ x=surf(5,w,bmp); c*=x*(.84+.3*big.r)*(1.-.26*dirt); }
        else if(m==6){ vec2 q=abs(gn.y)>.6?w:w.yx; gx=gx.yx; gy=gy.yx; if(abs(gn.y)>.6){ gx=gx.yx; gy=gy.yx; } x=surf(13,q,bmp); if(abs(gn.y)<=.6) bmp.xy=bmp.yx; c*=x*(.8+.35*texture(uNoise,vec2(w.x*.05,w.y*1.4)).g); }
        else if(m==7){ vec3 b2; x=surf(12,vP.xz+shift,bmp); vec4 z=texture(uNoise,vP.xz*.034+vO.w*.17); c*=x*(.74+.46*z.r); c=mix(c,c*vec3(.62,.74,.44),smoothstep(.62,.8,z.b)*.6); float pud=smoothstep(.70,.75,texture(uNoise,vP.xz*.019+.6+vO.w*.11).r); c*=1.-.45*pud; bmp.xy*=1.-.95*pud; shine=.13*pud; rough=1.-.8*pud; }
        else if(m==9){ gy.y=-gy.y; gx.y=-gx.y; x=surf(11,vec2(vU.x,-vU.y),bmp); bmp.y=-bmp.y; c*=mix(vec3(dot(x,vec3(.3,.59,.11))),x,.75)*(.8+.4*big.r); c=mix(c,vec3(.10,.115,.05)*x.g,smoothstep(.66,.86,big.b)*.55); rough=.85; }
        else if(m==10){ x=surf(14,w,bmp); float r=streak*.55+big.r*.55, rust=smoothstep(.66,.88,r+.12*(1.-smoothstep(0.,.1,fract(vU.y/2.3)))); c*=x; c*=1.-.28*close*max(step(fract(vU.y/2.3),.014),step(fract(vU.x/6.),.006)); c=mix(c,RUST*(.8+.9*fine.g),rust*.8); shine=.3*(1.-rust); }
        else if(m==12){ vec2 f=fract(vec2(vU.x/1.4,vU.y/2.4)); vec3 R=reflect(I,n); c=mix(vec3(.02,.024,.024),heaven(vec3(R.x,abs(R.y),R.z)),.16+.5*pow(1.-max(-dot(I,n),0.),3.)); c=mix(c,vec3(.09),max(step(f.x,.05),step(f.y,.04))); shine=-1.; }
        else if(m==13){ x=surf(14,w*.7+shift,bmp); c*=mix(vec3(1.),x,.55)*(.92+.14*big.r); c=mix(c,c*.55,smoothstep(.55,.85,streak)*.3); bmp.xy*=.5; shine=.45; }
        else if(m==14){ shine=.95; c*=.35; }
        else if(m==15){ vec2 q=vU; vec2 f=fract(vec2(q.x+q.y*.5,q.y)); float l=min(min(f.x,f.y),abs(f.x-f.y)); c*=(.88+.16*h21(floor(vec2(q.x+q.y*.5,q.y))))*(1.-.3*(1.-smoothstep(0.,.05+fwidth(q.y),l))); c*=.88+.2*big.r; }
        else if(m==16){ vec2 f=fract(vU); float ground=step(vU.y,1.); x=surf(8,w+shift,bmp); c*=x*(.86+.24*big.r)*(1.-.26*dirt); vec4 r=vec4(.31,.24,.69,.80); vec2 e=max(r.xy-f,f-r.zw); float trim=1.-smoothstep(.045,.055+fwidth(vU.x),max(e.x,e.y)); c=mix(c,c*.45+vec3(.26,.245,.205),trim*.75); c=mix(c,c*.5+vec3(.2,.19,.16),step(f.y,.05)*.8*(1.-ground)); c=mix(c,c*.6,ground*.5*step(vU.y,.96)); c=pane(c,n,I,T,vU,r,.3,shine,vO.w); }
        else if(m==17){ x=surf(14,w,bmp); c=mix(vec3(.55,.36,.03),vec3(.03),step(.5,fract((w.x+w.y)*.9)))*x; }
        else if(m==18){ vec4 b2=texture(uNoise,vP.xz*.21+vP.y*.13); x=surf(2,vP.xz+vP.y,bmp); n=normalize(n+(vec3(b2.b,b2.r,b2.a)-.5)*1.3); c*=(.5+.9*b2.g)*x; }
        else if(m==19){ glow=.9; }
        else if(m==20){ vec4 a=texture(uNoise,vP.xz*.0121+vP.y*.31), b2=texture(uNoise,vP.xz*.083); float old=smoothstep(.36,.68,a.r*.6+b2.b*.42); c*=mix(vec3(1.),vec3(.50,.63,.74),old)*(.8+.4*fine.g)*(.86+.28*b2.g); n=normalize(n+(vec3(b2.b,1.,b2.a)-vec3(.5,1.,.5))*.55*close); }
        else { x=surf(14,w,bmp); c*=mix(vec3(1.),x,.4)*(.86+.26*big.r); bmp.xy*=.5; }
        n=normalize(n+(T*bmp.x+B*bmp.y)*rough*(1.-hole)); c*=mix(1.,mix(1.,bmp.z,.62),1.-hole);
        if(vO.w>.5&&!back&&m!=7&&m!=8&&m!=9&&m!=20) c*=mix(.66,1.,smoothstep(-.4,2.4,up));
        c=mix(vec3(dot(c,vec3(.3,.59,.11))),c,.80); vec3 l=c*mix(fall(n,gn,vP),vec3(.9)+.35*fall(n,gn,vP),hole*.45)+c*glow; if(shine>0.){ vec3 R=reflect(I,n); float f=shine*(.10+.9*pow(1.-max(-dot(I,n),0.),4.)); l=mix(l,heaven(vec3(R.x,abs(R.y),R.z))*.9,f)+SUNC*pow(max(dot(R,SUN),0.),48.)*shine*.8*shadow(vP,gn); }
        vec3 d=film(l); if(vO.x>.5&&abs(gn.y)<.3) d=mix(d,raw(vec3(.95,.90,.74)),smoothstep(.16,.10,vO.z-vP.y)*vO.x*.9); o=vec4(haze(d,vP),1.); }`],
    // Indoor maps: only the walls on the far side of each room are drawn, so you always see in.
    wall: [`layout(location=0) in vec4 aP; layout(location=1) in vec2 aN; out vec3 vP; out float vK; out vec2 vN; void main(){ vP=aP.xyz; vK=aP.w; vN=aN; gl_Position=uVP*vec4(aP.xyz,1.); }`,
      `in vec3 vP; in float vK; in vec2 vN; out vec4 o; void main(){ if(dot(vN,uEye.xz-vP.xz)<0.) discard; vec3 n=normalize(vec3(vN.x,0.,vN.y)); vec2 w=vec2(dot(vP.xz,vec2(-vN.y,vN.x)),vP.y); vec4 b=texture(uNoise,w*vec2(.05,.09)), f=texture(uNoise,w*.5); float s=texture(uNoise,vec2(w.x*.3,w.y*.03)).r;
        vec3 c=mix(vec3(.115,.145,.12),vec3(.38,.36,.29),smoothstep(.40,.42,vK)); c=mix(c,vec3(.05),smoothstep(.03,.0,abs(vK-.41))*.6); c*=(.76+.4*b.r)*(.86+.24*f.g)*(1.-.3*smoothstep(.5,.85,s)); c*=.55+.5*vK; vec3 l=c*(vec3(.95,.93,.86)+SUNC*.55*max(dot(normalize(n+vec3(0.,.35,0.)),SUN*vec3(1.,1.,-1.)),0.)); vec3 d=film(l); d=mix(d,raw(vec3(.90,.87,.74)),smoothstep(.955,.98,vK)); o=vec4(haze(d,vP),1.); }`],
    // Plants and boulders. iP: where and how tall. iC: colour, then which way it faces and how wide it is.
    plant: [`layout(location=0) in vec3 aP; layout(location=1) in vec4 aN; layout(location=2) in vec3 aK; layout(location=3) in vec4 iP; layout(location=4) in vec4 iC; uniform float uStone; out vec3 vN; out vec3 vP; out vec3 vC; out vec3 vQ; out vec3 vK;
      void main(){ float a=floor(iC.w)/63.*6.2832, wide=fract(iC.w), d=length(iP.xyz-uEye), k=1.; if(uStone<.5){ k=smoothstep(5.,20.,d); if(uAim.w>0.) k*=mix(.32,1.,smoothstep(uAim.w*.1,uAim.w*.36,length(iP.xz-uAim.xz))); } mat2 r=mat2(cos(a),sin(a),-sin(a),cos(a)); vec3 p=vec3(r*aP.xz,aP.y).xzy, n=vec3(r*aN.xz,aN.y).xzy;
        float lean=fract(iC.w*7.31+iP.x)-.5; vP=iP.xyz+vec3(p.x*wide,p.y,p.z*wide)*iP.w*k; vP.xz+=vec2(lean,fract(iP.z)-.5)*.07*p.y*p.y*iP.w*(1.-uStone); vN=n; vK=aK; vQ=aP; vC=iC.rgb; gl_Position=uVP*vec4(vP,1.); }`,
      `in vec3 vN; in vec3 vP; in vec3 vC; in vec3 vQ; in vec3 vK; out vec4 o; uniform float uStone,uBark; uniform sampler2D uLeaf,uLeafN; void main(){ vec3 n=normalize(vN), c=lin(vC), I=normalize(vP-uEye), gn=n; float far=length(vP-uEye);
        if(uStone>.5){ vec3 a=abs(n); bool top=a.y>max(a.x,a.z); vec2 q=top?vP.xz:a.x>a.z?vP.zy:vP.xy; tread(q); vec3 b, x=surf(6,q*.8,b); vec4 big=texture(uNoise,vP.xz*.0173+vP.y*.021); vec3 U=top?vec3(1.,0.,0.):a.x>a.z?vec3(0.,0.,1.):vec3(1.,0.,0.), V=top?vec3(0.,0.,1.):vec3(0.,1.,0.); n=normalize(n+(U*b.x+V*b.y)*1.1); c*=x*(.74+.5*big.r)*mix(1.,b.z,.75); vec3 bm, moss=surf(0,vP.xz,bm); c=mix(c,vec3(.075,.10,.035)*moss*1.2,smoothstep(.5,.92,n.y)*smoothstep(.40,.66,big.g)*.8); o=vec4(haze(film(c*.84*fall(n,gn,vP)),vP),1.); return; }
        if(vK.x<-.5){ vec2 q=vec2(atan(vQ.z,vQ.x)*.3,vP.y); tread(q); vec3 b, x=surf(16,q,b); c=mix(vec3(.105,.078,.055)*x,mix(vec3(.55,.53,.47),vec3(.05),step(.62,texture(uNoise,vec2(vQ.x*3.,vP.y*.5)).g)),uBark)*mix(1.,b.z,.6); o=vec4(haze(film(c*fall(n,n,vP)),vP),1.); return; }
        vec4 t=vec4(texture(uLeaf,vK.yz).rgb,0.); vec3 b=texture(uLeafN,vK.yz).xyz; vec2 z=fwidth(vK.yz)*vec2(textureSize(uLeafN,0)); float lod=log2(max(1.,max(z.x,z.y))), al=b.z*(1.+lod*.20); al=(al-.45)/max(fwidth(al),.03)+.5; if(al<.06) discard;
        // which way each leaf faces, worked out from how the picture lies on the card
        vec3 px=dFdx(vP), py=dFdy(vP); vec2 ux=dFdx(vK.yz), uy=dFdy(vK.yz); vec3 T=px*uy.y-py*ux.y, B=py*ux.x-px*uy.x; float k=inversesqrt(max(max(dot(T,T),dot(B,B)),1e-20)); b.xy=(b.xy*2.-1.)*exp2(-lod*.35); n=normalize(n+(T*k*b.x-B*k*b.y)*.9+vec3(0.,.12,0.));
        vec3 leaf=pow(t.rgb,vec3(2.2))*.385; float lm=dot(leaf,vec3(.3,.59,.11)); c=mix(leaf*vec3(.94,1.06,1.08)*clamp(dot(c,vec3(.33))/.13,.55,1.5),c*(lm/.11),.42); c*=mix(.42,1.18,vK.x*vK.x*.4+vK.x*.6);
        float s=shadow(vP+gn*.25,gn), dl=dot(n,uSunD)*.62+.38, thru=pow(max(dot(I,uSunD)*.5+.5,0.),3.)*1.1; vec3 l=SUNC*max(dl,0.)*s+SUNC*vec3(.46,.58,.28)*thru*s*(.2+.36*vK.x);
        if(uSkyD.w>.5) l+=1.9*max(dot(n,uSkyD.xyz)*.6+.4,0.)*open1(vP+gn*.25,gn)*mix(SKYC,vec3(1.1,.95,.7),.12)+EARTH*.30*(.7-.3*n.y); else l+=mix(EARTH,SKYC,n.y*.5+.5)*(.3+.7*vK.x);
        o=vec4(haze(film(c*.80*l),vP),min(al,1.)); }`],
    // Tufts of grass round whatever you're looking at, standing wherever the ground is green.
    turf: [`layout(location=0) in vec3 aP; layout(location=1) in vec2 aT; uniform vec4 uBox, uPlot; uniform float uStep,uLight; uniform sampler2D uLie, uSkin, uKind; out vec3 vP; out vec3 vK; out vec3 vC;
      float ht(vec2 p){ ivec2 s=textureSize(uLie,0); vec2 q=clamp((p-uBox.xy)/uStep,vec2(0.),vec2(s)-1.001); ivec2 i=ivec2(q); vec2 f=fract(q); return mix(mix(texelFetch(uLie,i,0).r,texelFetch(uLie,i+ivec2(1,0),0).r,f.x),mix(texelFetch(uLie,i+ivec2(0,1),0).r,texelFetch(uLie,i+ivec2(1,1),0).r,f.x),f.y); }
      float hs(vec2 p){ p=fract(p*vec2(.1031,.1130)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
      void main(){ int N=${TURF}; vec2 cell=floor(uPlot.xy/uPlot.z+.5)+vec2(gl_InstanceID%N,gl_InstanceID/N)-float(N/2); float a=hs(cell+17.), b=hs(cell.yx+91.), c=hs(cell+vec2(53.,7.)); vec2 p=(cell+vec2(a,b))*uPlot.z, t=(p-uBox.xy)/uBox.zw; float d=length(p-uPlot.xy)/max(uPlot.w,.01); gl_Position=vec4(2.,2.,2.,1.); vP=vec3(0.); vK=vec3(0.); vC=vec3(0.); if(d>1.||t.x<0.||t.y<0.||t.x>1.||t.y>1.) return;
        vec4 k=textureLod(uKind,t,0.); if(max(k.r,max(k.g,k.b))>.25||k.a<.5) return; vec4 s=textureLod(uSkin,t,1.); if(s.a<.8) return; vec3 g=s.rgb*uLight; float lum=dot(g,vec3(.3,.59,.11)), green=smoothstep(1.02,1.14,g.g/max(g.r,.01))*smoothstep(.98,1.1,g.g/max(g.b,.01)); if(green<c*.75+.24) return;
        float tall=(.24+.36*b*b)*(.6+.6*green)*smoothstep(1.,.72,d), r=a*6.2832; if(uAim.w>0.) tall*=mix(.45,1.,smoothstep(0.,uAim.w*.3,length(p-uAim.xz))); vec2 q=mat2(cos(r),sin(r),-sin(r),cos(r))*aP.xz; vP=vec3(p.x+q.x*tall*1.25,ht(p)-.03+aP.y*tall,p.y+q.y*tall*1.25); vP.xz+=(vec2(c,b)-.5)*.35*aP.y*aP.y*tall; vK=vec3(aP.y,(4.+aT.x*.98+.01)/6.,1.-aT.y*.985); vC=g/max(lum,.02)*(.8+.4*c); gl_Position=uVP*vec4(vP,1.); }`,
      `in vec3 vP; in vec3 vK; in vec3 vC; out vec4 o; uniform sampler2D uLeaf,uLeafN; void main(){ float al=texture(uLeafN,vK.yz).z; vec2 z=fwidth(vK.yz)*vec2(textureSize(uLeafN,0)); al*=1.+log2(max(1.,max(z.x,z.y)))*.3; al=(al-.4)/max(fwidth(al),.03)+.5; if(al<.06) discard; vec3 I=normalize(vP-uEye), leaf=pow(texture(uLeaf,vK.yz).rgb,vec3(2.2))*.385, c=mix(vec3(dot(leaf,vec3(.3,.59,.11))),leaf,.72)*mix(vec3(1.),lin(clamp(vC*.6,0.,1.))*3.2,.6)*vec3(.150,.165,.155); float s=shadow(vP+vec3(0.,.2,0.),vec3(0.,1.,0.)), thru=pow(max(dot(I,uSunD)*.5+.5,0.),3.); vec3 l=SUNC*(.62+.5*thru)*s; if(uSkyD.w>.5) l+=1.7*max(uSkyD.y*.7+.2,0.)*open1(vP+vec3(0.,.2,0.),vec3(0.,1.,0.))*SKYC+EARTH*.3; else l+=SKYC*.85; o=vec4(haze(film(c*l*mix(.45,1.1,vK.x)),vP),min(al,1.)); }`],
    slab: [`layout(location=0) in vec3 aP; layout(location=1) in vec2 aT; uniform float uLift; out vec2 vT; out vec3 vP; void main(){ vT=aT; vP=aP+vec3(0.,uLift,0.); gl_Position=uVP*vec4(vP,1.); }`,
      `in vec2 vT; in vec3 vP; out vec4 o; uniform sampler2D uSkin; uniform float uLight; void main(){ vec4 b=texture(uSkin,vT); if(b.a<.45) discard; vec3 s=b.rgb/b.a*uLight, up=vec3(0.,1.,0.); s=min(s,.6)+.24*(1.-exp(-max(s-.6,0.)*2.2)); vec3 q=lin(s); q=mix(vec3(dot(q,vec3(.3,.59,.11))),q,.82); vec3 c=q*.52*(fall(up,up,vP)*.72+vec3(.46,.45,.42))*(.9+.2*texture(uNoise,vP.xz*.4).g); o=vec4(haze(film(c),vP),1.); }`],
    path: [`layout(location=0) in vec3 aP; layout(location=1) in vec4 aC; layout(location=2) in vec4 aT; out vec4 vC; out vec3 vT; out vec3 vP; uniform float uPx; void main(){ float d=length(aP-uEye), w=max(aC.a>.9?.2:.12, d*uPx*(aC.a>.9?4.:aC.a>.5?3.3:1.9)); vC=aC; vT=vec3(aT.xy,w); vP=aP+vec3(aT.z,0.,aT.w)*w; gl_Position=uVP*vec4(vP,1.); }`,
      `in vec4 vC; in vec3 vT; in vec3 vP; out vec4 o; uniform vec3 uFade; uniform sampler2D uDepth; void main(){ float e=abs(vT.y), s=exp2(ceil(log2(vT.z/1.25)-.001)); vec3 c=vC.rgb; float arrow=fract(vT.x/(13.*s)+e*.14-uFade.z*.3), px=fwidth(e); c=mix(c,vec3(.10,.09,.04),(1.-smoothstep(.11,.14,arrow))*step(e,.62)*step(.5,vC.a)*.86); c=mix(c,vec3(.05,.05,.035),smoothstep(.72-px,.72+px,e)*.9); float hid=step(texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).r+2e-6,gl_FragCoord.z); o=vec4(c,1.)*mix(uFade.y,uFade.x,hid)*min(1.,vC.a+.5); }`],
    dot: [`layout(location=0) in vec4 aP; layout(location=1) in vec3 aC; out vec3 vC; void main(){ vC=aC; gl_Position=uVP*vec4(aP.xyz,1.); gl_PointSize=aP.w; }`,
      `in vec3 vC; out vec4 o; void main(){ float d=length(gl_PointCoord-.5)*2.; if(d>1.) discard; o=vec4(mix(vC,vec3(.045,.047,.055),smoothstep(.66,.74,d)),1.); }`],
    // Soldiers and bosses. aK: what each part is (cloth, vest, helmet, skin, boots, gun, pouches) and which limb it moves with.
    man: [`layout(location=0) in vec3 aP; layout(location=1) in vec4 aN; layout(location=2) in vec2 aK; layout(location=3) in vec4 iP; layout(location=4) in vec4 iS; out vec3 vN; out vec3 vP; flat out int vK; flat out float vS; out vec3 vL;
      void bend(inout vec3 p, inout vec3 n, vec2 at, float a){ float c=cos(a), s=sin(a); vec2 q=p.yz-at; p.yz=at+vec2(q.x*c-q.y*s,q.x*s+q.y*c); n.yz=vec2(n.y*c-n.z*s,n.y*s+n.z*c); }
      void main(){ int limb=int(aK.y*255.+.5); vK=int(aK.x*255.+.5); vS=iS.w; vec3 p=aP, n=aN.xyz; float ph=iS.y, go=iS.z; vL=aP;
        if(limb>0&&go>0.){ float w=limb<3?ph:ph+3.1416; if(limb==2||limb==4) bend(p,n,vec2(.50,.02),max(0.,sin(w+2.2))*.95*go+.08); bend(p,n,vec2(.93,0.),-sin(w)*.52*go); } p.y+=abs(cos(ph))*.035*go; p.x+=sin(ph)*.012*go;
        float c=cos(iP.w), s=sin(iP.w); p=vec3(p.x*c+p.z*s,p.y,-p.x*s+p.z*c); n=vec3(n.x*c+n.z*s,n.y,-n.x*s+n.z*c); vN=n; vP=iP.xyz+p*iS.x; gl_Position=uVP*vec4(vP,1.); }`,
      `in vec3 vN; in vec3 vP; flat in int vK; flat in float vS; in vec3 vL; out vec4 o; uniform sampler2D uDepth; void main(){ int kind=int(vS+.01); bool faint=fract(vS)>.25; vec3 n=normalize(vN), v=normalize(uEye-vP); float hid=step(texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).r+3e-6,gl_FragCoord.z);
        vec3 mark=kind==0?vec3(.36,.60,1.):kind==3?vec3(1.,.62,.32):vec3(1.,.26,.17); float far=smoothstep(170.,300.,length(uAim.xyz-uEye)); if(hid>.5&&far<.5){ o=vec4(mark*.42,.5); return; }
        float camo=texture(uNoise,vL.xy*1.7+vL.z).r; vec3 cloth=kind<2?mix(vec3(.17,.175,.10),vec3(.25,.23,.14),step(.5,camo)):kind==2?mix(vec3(.045,.045,.05),vec3(.075,.07,.07),step(.52,camo)):mix(vec3(.22,.17,.095),vec3(.15,.13,.08),step(.5,camo));
        vec3 c=vK==0?cloth:vK==1?(kind<2?vec3(.055,.15,.44):kind==2?vec3(.17,.028,.02):vec3(.10,.085,.055)):vK==2?(kind<2?vec3(.09,.27,.78):kind==2?vec3(.03):vec3(.13,.10,.06)):vK==3?vec3(.44,.26,.17):vK==4?vec3(.028,.026,.024):vK==5?vec3(.03,.032,.034):(kind<2?vec3(.10,.17,.34):cloth*.7);
        float d=max(dot(n,SUN),0.); vec3 l=c*(SUNC*.60*d+mix(EARTH,SKYC,n.y*.5+.5)*.62)+c*.12*max(dot(n,v),0.); if(vK==2||vK==5) l+=vec3(.5)*pow(max(dot(reflect(-v,n),SUN),0.),24.); l+=mark*mark*pow(1.-max(dot(n,v),0.),3.)*.22; vec3 q=tone(l); q+=mark*far*.10; o=vec4(q,1.)*(faint?.62:1.); }`],
    ring: [`layout(location=3) in vec4 iP; layout(location=4) in vec4 iS; out vec2 vQ; flat out float vS; void main(){ vec2 q=vec2(gl_VertexID==1||gl_VertexID==2||gl_VertexID==4?1.:-1.,gl_VertexID==2||gl_VertexID==4||gl_VertexID==5?1.:-1.); vQ=q; vS=iS.w; float r=.78*iS.x; gl_Position=uVP*vec4(iP.xyz+vec3(q.x*r,.12+iS.x*.05,q.y*r),1.); }`,
      `in vec2 vQ; flat in float vS; out vec4 o; uniform sampler2D uDepth; void main(){ float d=length(vQ); if(d>1.) discard; int kind=int(vS+.01); vec3 mark=kind==0?vec3(.36,.60,1.):kind==3?vec3(1.,.62,.32):vec3(1.,.26,.17); float hid=step(texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).r+3e-6,gl_FragCoord.z), ring=smoothstep(.70,.78,d)*(1.-smoothstep(.93,1.,d)), k=mix(1.,.25,hid)*(1.-smoothstep(190.,330.,length(uAim.xyz-uEye))), a=(ring*.9+(1.-smoothstep(0.,.7,d))*.42)*k; o=vec4(mark*ring*k,a); }`],
    // The edge of a UN area. Areas a squad only comes to later are drawn broken.
    veil: [`layout(location=0) in vec4 aP; layout(location=1) in vec4 aC; uniform vec2 uHigh; out vec4 vC; out float vV; void main(){ vC=aC; vV=aP.w; gl_Position=uVP*vec4(aP.x,aP.y+.15+aP.w*uHigh.x,aP.z,1.); }`,
      `in vec4 vC; in float vV; out vec4 o; uniform vec2 uHigh; uniform sampler2D uDepth; void main(){ float hid=step(texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).r+2e-6,gl_FragCoord.z), run=abs(vC.a), px=fwidth(vV); if(vC.a<0.&&fract(run/(uHigh.x*1.1))>.55) discard; float foot=1.-smoothstep(.045+px,.045+px*2.5,vV), post=smoothstep(.5-.03,.5,abs(fract(run/(uHigh.x*.55))-.5))*.12; float a=pow(1.-vV,1.9)*(.40+post)+foot*.6; a*=mix(1.,.30,hid); o=vec4(vC.rgb*a,a*.72); }`],
    post: [`layout(location=0) in vec4 aP; layout(location=1) in vec4 aC; uniform vec3 uR; out vec4 vC; out float vE; void main(){ vC=aC; vE=aP.w; float d=length(aP.xyz-uEye); gl_Position=uVP*vec4(aP.xyz+uR*aP.w*max(.09,d*.0013),1.); }`,
      `in vec4 vC; in float vE; out vec4 o; void main(){ float dash=step(fract(vC.a/1.1),.62); vec3 c=mix(vC.rgb,vec3(.05),step(.62,abs(vE))); o=vec4(c,1.)*dash*.92; }`],
    sky: [`out vec2 vQ; void main(){ vec2 q=vec2((gl_VertexID<<1)&2,gl_VertexID&2); vQ=q*2.-1.; gl_Position=vec4(vQ,.99999,1.); }`,
      `in vec2 vQ; out vec4 o; uniform vec3 uF,uR,uU; uniform vec4 uLens; uniform float uLow; void main(){ vec3 d=normalize(uF+uR*(vQ.x-uLens.x)*uLens.z+uU*(vQ.y-uLens.y)*uLens.w); vec3 c=uHaze.rgb; float up=smoothstep(-.01,.42,d.y); vec2 q=d.xz/max(d.y+.12,.05); float cl=texture(uNoise,q*.05).r*.6+texture(uNoise,q*.13+.3).r*.4; vec3 s=film(heaven(d)*.62+vec3(.34,.32,.30)*smoothstep(.42,.75,cl)); c=mix(c,s,up*uLow); c*=1.-.3*(1.-uLow)*dot(vQ,vQ)*.4; o=vec4(c,1.); }`],
    blank: ["", `void main(){}`],
    slabHole: ["", `in vec2 vT; uniform sampler2D uSkin; void main(){ if(texture(uSkin,vT).a<.45) discard; }`],
    leafSun: ["", `in vec3 vK; uniform sampler2D uLeafN; uniform float uStone; void main(){ if(uStone<.5&&vK.x>-.5&&texture(uLeafN,vK.yz).z<.42) discard; }`],
    // How closed-in each spot is: corners, eaves and the foot of walls get less light.
    nook: [`out vec2 vQ; void main(){ vQ=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(vQ*2.-1.,0.,1.); }`,
      `in vec2 vQ; out vec4 o; uniform sampler2D uDepth; uniform vec4 uLens; uniform vec2 uZ; uniform vec3 uReach;
      vec3 at(vec2 q){ float w=uZ.y/(texture(uDepth,q).r*2.-1.+uZ.x); return vec3((q*2.-1.-uLens.xy)*uLens.zw*w,w); }
      void main(){ float z=texture(uDepth,vQ).r; if(z>=.99999){ o=vec4(1.); return; } vec2 px=1./vec2(textureSize(uDepth,0)); vec3 p=at(vQ), a=at(vQ+vec2(px.x,0.))-p, b=p-at(vQ-vec2(px.x,0.)), c=at(vQ+vec2(0.,px.y))-p, d=p-at(vQ-vec2(0.,px.y)); vec3 n=normalize(cross(abs(a.z)<abs(b.z)?a:b,abs(c.z)<abs(d.z)?c:d)); if(n.z>0.) n=-n;
        float spin=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.2832, sum=0.;
        for(int j=0;j<2;j++){ float R=j==0?uReach.x:uReach.y, r=min(R/p.z*uReach.z,.16), s=0.; for(int i=0;i<10;i++){ float f=(float(i)+.5)/10., g=spin+float(i)*2.39996+float(j); vec2 q=vQ+vec2(cos(g)/uLens.z*uLens.w,sin(g))*r*sqrt(f); vec3 v=at(q)-p; float l=dot(v,v); s+=max(dot(v,n)-.012*R-.0016*p.z,0.)/(l+.02*R*R)*R*smoothstep(R*R*2.6,R*R*.5,l); } sum+=s/10.*(j==0?1.:.85); }
        o=vec4(vec3(clamp(1.-sum*.62,0.,1.)),1.); }`],
    show: [`out vec2 vQ; void main(){ vQ=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(vQ*2.-1.,0.,1.); }`,
      `in vec2 vQ; out vec4 o; uniform sampler2D uPic,uSum,uNook,uDepth; uniform vec2 uMix; void main(){ vec3 c=texture(uPic,vQ).rgb; vec2 one=1./vec2(textureSize(uPic,0));
        if(uMix.x>0.){ vec3 s=texture(uSum,vQ).rgb, m=(texture(uSum,vQ+vec2(one.x,0.)).rgb+texture(uSum,vQ-vec2(one.x,0.)).rgb+texture(uSum,vQ+vec2(0.,one.y)).rgb+texture(uSum,vQ-vec2(0.,one.y)).rgb)*.25; s=clamp(s+(s-m)*.55*uMix.x,min(s,m)*.8,max(s,m)*1.25); c=mix(c,s,uMix.x); }
        if(uMix.y>0.){ vec2 px=1./vec2(textureSize(uNook,0)); float d=texture(uDepth,vQ).r, a=0., w=0., k=1./max(1e-7,(1.-d)*.012); for(int i=0;i<16;i++){ vec2 q=vQ+(vec2(i&3,i>>2)-1.5)*px; float e=exp(-abs(texture(uDepth,q).r-d)*k)+1e-4; a+=texture(uNook,q).r*e; w+=e; } a=mix(1.,a/w,uMix.y);
#ifdef HDR
          c*=mix(vec3(.05,.058,.085),vec3(1.),pow(a,1.8));
#else
          c*=mix(vec3(.10,.115,.16),vec3(1.),a)*.92+.08*a;
#endif
        }
#ifdef HDR
        c=tone(c);
#endif
        float l=dot(c,vec3(.3,.59,.11)); c=mix(vec3(l),c,.96); c*=mix(vec3(.95,.99,1.05),vec3(1.03,1.,.95),smoothstep(.1,.7,l)); vec2 q=vQ-.5; c*=1.-.36*pow(dot(q,q)*1.7,1.4); c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.; o=vec4(c,1.); }`],
    copy: [`out vec2 vQ; void main(){ vQ=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(vQ*2.-1.,0.,1.); }`, `in vec2 vQ; out vec4 o; uniform sampler2D uPic; void main(){ o=vec4(texture(uPic,vQ).rgb,1.); }`],
  };
  const STUDIO = [0.082, 0.088, 0.076], MIST = [0.60, 0.635, 0.63], SUN = [-0.37, 0.70, -0.61];

  // --- small WebGL helpers
  function program([vs, fs], lit = true) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, (lit ? LIT + SKINS : "") + fs]]) { const s = gl.createShader(type); gl.shaderSource(s, (hdr ? TOP.replace("\n", "\n#define HDR\n") : TOP) + "\n" + src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(p, s); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
    return { p, u };
  }
  // parts: [place, numbers, size, one per instance?]
  function mesh(parts, index, count) {
    const v = gl.createVertexArray(), bufs = []; gl.bindVertexArray(v);
    for (const [loc, data, size, each] of parts) { const b = gl.createBuffer(); bufs.push(b); gl.bindBuffer(gl.ARRAY_BUFFER, b); const d = ArrayBuffer.isView(data) ? data : new Float32Array(data), t = d instanceof Int8Array ? gl.BYTE : d instanceof Uint8Array ? gl.UNSIGNED_BYTE : gl.FLOAT; gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, t, t !== gl.FLOAT, 0, 0); if (each) gl.vertexAttribDivisor(loc, 1); }
    if (index) { const b = gl.createBuffer(); bufs.push(b); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW); }
    gl.bindVertexArray(null);
    return { v, bufs, n: count ?? (index ? index.length : parts[0][1].length / parts[0][2]), free() { gl.deleteVertexArray(v); bufs.forEach((b) => gl.deleteBuffer(b)); } };
  }
  function texture(c, mips = true, wrap = false) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !wrap);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    for (const q of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, q, wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    if (mips) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); const e = gl.getExtension("EXT_texture_filter_anisotropic"); if (e) gl.texParameterf(gl.TEXTURE_2D, e.TEXTURE_MAX_ANISOTROPY_EXT, 8); } else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    return t;
  }

  // --- turning the land into triangles
  function groundMesh(L) {
    const { nx, nz, step, h, box } = L, pos = new Float32Array(nx * nz * 3), nor = new Float32Array(nx * nz * 3), idx = new Uint32Array((nx - 1) * (nz - 1) * 6); let n = 0;
    const X = (i) => Math.min(box.x + i * step, box.x + box.w), Z = (j) => Math.min(box.z + j * step, box.z + box.d);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, dx = h[j * nx + Math.min(nx - 1, i + 1)] - h[j * nx + Math.max(0, i - 1)], dz = h[Math.min(nz - 1, j + 1) * nx + i] - h[Math.max(0, j - 1) * nx + i], l = Math.hypot(dx, 2 * step, dz);
      pos.set([X(i), h[k], Z(j)], k * 3); nor.set([-dx / l, 2 * step / l, -dz / l], k * 3);
      if (i < nx - 1 && j < nz - 1) { idx.set([k, k + nx, k + 1, k + 1, k + nx, k + nx + 1], n); n += 6; }
    }
    return mesh([[0, pos, 3], [1, nor, 3]], idx);
  }
  function sideMesh(L) { // the cut edge of the block of land
    const { nx, nz, step, h, box } = L, out = [], floor = L.blockFloor, at = (i, j) => [Math.min(box.x + i * step, box.x + box.w), h[j * nx + i], Math.min(box.z + j * step, box.z + box.d)];
    const wall = (a, b) => out.push(...a, 1, ...b, 1, a[0], floor, a[2], 0, b[0], floor, b[2], 0, a[0], floor, a[2], 0, ...b, 1);
    for (let i = 0; i < nx - 1; i++) { wall(at(i, 0), at(i + 1, 0)); wall(at(i, nz - 1), at(i + 1, nz - 1)); }
    for (let j = 0; j < nz - 1; j++) { wall(at(0, j), at(0, j + 1)); wall(at(nx - 1, j), at(nx - 1, j + 1)); }
    return mesh([[0, out, 4]]);
  }
  // Four kinds of repeating noise in one picture. Every surface gets its wear and grain from it.
  function noise() {
    const N = 256, px = new Uint8ClampedArray(N * N * 4), r = (x, y, s) => { const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); }, f = (t) => t * t * (3 - 2 * t);
    const n = (x, y, p, s) => { const u = x * p / N, v = y * p / N, i = Math.floor(u), j = Math.floor(v), a = f(u - i), b = f(v - j), q = (k, l) => r(k % p, l % p, s); return mix(mix(q(i, j), q(i + 1, j), a), mix(q(i, j + 1), q(i + 1, j + 1), a), b); };
    const sum = (x, y, o, s) => { let v = 0, w = 0, k = 1; for (const p of o) { v += n(x, y, p, s + p) * k; w += k; k *= 0.55; } return clamp((v / w - 0.5) * 1.75 + 0.5, 0, 1); };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) px.set([sum(x, y, [4, 9, 19, 41, 83], 1) * 255, sum(x, y, [32, 64, 128], 7) * 255, sum(x, y, [6, 13, 29, 61], 13) * 255, sum(x, y, [7, 15, 31, 63], 29) * 255], (y * N + x) * 4);
    const i = new ImageData(px, N, N); return texture(i, true, true);
  }
  // The table of buildings, for the graphics card to look things up in.
  function info(t, d) { if (!t) t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, d.w, d.rows, 0, gl.RGBA, gl.FLOAT, d.d); for (const q of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, q, gl.NEAREST); return t; }
  function plantMeshes(L, slug, clear) {
    const sets = Raise.plants(L, slug, small(), clear), sh = Raise.shapes(small()); L.trees = L.stones = null;
    return Object.entries(sets).map(([k, v]) => ({ n: v.pos.length / 4, stone: /rock/.test(k), bark: k === "birch" ? 1 : 0, m: mesh([[0, sh[k].p, 3], [1, sh[k].n, 3], [2, sh[k].c, 3], [3, v.pos, 4, 1], [4, v.col, 4, 1]], null, sh[k].p.length / 3) }));
  }
  function wallMesh(list, y, high) {
    if (!list.length) return null; const p = [], n = [];
    for (const [a, b, c, d, u, v] of list) { p.push(a, y, b, 0, c, y, d, 0, c, y + high, d, 1, a, y, b, 0, c, y + high, d, 1, a, y + high, b, 1); for (let i = 0; i < 6; i++) n.push(u, v); }
    return mesh([[0, p, 4], [1, n, 2]]);
  }
  // --- sun and lens: where shadows fall, and the pictures a frame is put together from
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (v) => { const l = Math.hypot(...v); return v.map((q) => q / l); };
  // Looks along the sunlight at a box of land: one matrix to draw with, one to look shadows up with.
  function sunlight(lo, hi, snap, from = SUN) {
    const SR = unit(cross(from.map((v) => -v), Math.abs(from[1]) > 0.995 ? [0, 0, 1] : [0, 1, 0])), SU = cross(SR, from.map((v) => -v)), c = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]]), ax = [SR, SU, from.map((v) => -v)], r = ax.map((a) => { const d = c.map((p) => a[0] * p[0] + a[1] * p[1] + a[2] * p[2]); return [Math.min(...d), Math.max(...d)]; });
    if (snap) for (const i of [0, 1]) { const m = (r[i][0] + r[i][1]) / 2, w = snap.half, t = 2 * w / snap.px, k = Math.round(m / t) * t; r[i] = [k - w, k + w]; }
    if (snap) r[2][0] -= 260; // things between the light and what you're looking at still cast shade
    const rows = ax.map((a, i) => { const k = 2 / (r[i][1] - r[i][0]); return [a[0] * k, a[1] * k, a[2] * k, -(r[i][0] + r[i][1]) / (r[i][1] - r[i][0])]; }), m = new Float32Array(16), t = new Float32Array(16);
    for (let j = 0; j < 4; j++) { for (let i = 0; i < 3; i++) { m[j * 4 + i] = rows[i][j]; t[j * 4 + i] = rows[i][j] * 0.5 + (j === 3 ? 0.5 : 0); } m[j * 4 + 3] = t[j * 4 + 3] = j === 3 ? 1 : 0; }
    return { m, t, wide: Math.max(r[0][1] - r[0][0], r[1][1] - r[1][0]) };
  }
  function shade(px) {
    const t = gl.createTexture(), f = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, px, px);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { t, f, px, m: null };
  }
  function plate(w, h, inner, format, type, filter) { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, inner, w, h); for (const q of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, q, filter); for (const q of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, q, gl.CLAMP_TO_EDGE); return t; }
  function darkroom(w, h) { // sized to the window; smooth-edged picture first, then its depth, then the corners
    const d = S.dark; if (d && d.w === w && d.h === h) return d; if (d) { [d.f, d.g, d.a, d.o, d.s].forEach((x) => x && gl.deleteFramebuffer(x)); [d.c, d.z].forEach((x) => gl.deleteRenderbuffer(x)); [d.pic, d.depth, d.nook, d.one, d.sum].forEach((x) => x && gl.deleteTexture(x)); }
    gl.activeTexture(gl.TEXTURE0); const n = { w, h, aw: Math.ceil(w / 2), ah: Math.ceil(h / 2) }, many = Math.min(4, gl.getParameter(gl.MAX_SAMPLES)), rb = (f, at) => { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, many, f, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, r); return r; }, to = (at, t) => gl.framebufferTexture2D(gl.FRAMEBUFFER, at, gl.TEXTURE_2D, t, 0);
    n.f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, n.f); n.c = rb(hdr ? gl.RGBA16F : gl.RGBA8, gl.COLOR_ATTACHMENT0); n.z = rb(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT);
    n.pic = plate(w, h, hdr ? gl.RGBA16F : gl.RGBA8, 0, 0, gl.LINEAR); if (hdr) { n.one = plate(w, h, gl.RGBA16F, 0, 0, gl.NEAREST); n.sum = plate(w, h, gl.RGBA16F, 0, 0, gl.LINEAR); n.o = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, n.o); to(gl.COLOR_ATTACHMENT0, n.one); n.s = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, n.s); to(gl.COLOR_ATTACHMENT0, n.sum); } n.depth = plate(w, h, gl.DEPTH_COMPONENT24, 0, 0, gl.NEAREST); n.nook = plate(n.aw, n.ah, gl.R8, 0, 0, gl.LINEAR);
    n.g = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, n.g); to(gl.COLOR_ATTACHMENT0, n.pic); to(gl.DEPTH_ATTACHMENT, n.depth);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("no room for the picture");
    n.a = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, n.a); to(gl.COLOR_ATTACHMENT0, n.nook); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return S.dark = n;
  }

  // --- surfaces and shapes made in Blender, fetched once and kept
  let kept3 = null;
  function surfaces() {
    return kept3 = kept3 || (async () => {
      const pic = (n) => Land.image("/three/" + n).catch(() => null), bin = (n) => fetch("/three/" + n).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
      const [c, n, leaf, leafN, man, kneel] = await Promise.all([pic("skin-c.jpg"), pic("skin-n.jpg"), pic("leaf-c.jpg"), pic("leaf-n.jpg"), bin("man.bin"), bin("kneel.bin")]);
      if (!c || !n || !leaf || !leafN) { kept3 = null; throw new Error("the 3D pictures didn't load"); }
      return { c, n, leaf, leafN, man, kneel };
    })();
  }
  function skins(a) {
    const px = small() ? 256 : 512, many = Math.round(a.c.height / a.c.width), stack = (img, kind) => {
      const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE11); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(px) + 1, kind, px, px, many);
      const q = canvas(px, px), g = q.getContext("2d", { willReadFrequently: true }); g.imageSmoothingQuality = "high"; for (let i = 0; i < many; i++) { g.drawImage(img, 0, i * img.width, img.width, img.width, 0, 0, px, px); gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, px, px, 1, gl.RGBA, gl.UNSIGNED_BYTE, q); }
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); const e = gl.getExtension("EXT_texture_filter_anisotropic"); if (e) gl.texParameterf(gl.TEXTURE_2D_ARRAY, e.TEXTURE_MAX_ANISOTROPY_EXT, small() ? 4 : 12); gl.activeTexture(gl.TEXTURE0); return t;
    };
    return { mat: stack(a.c, gl.SRGB8_ALPHA8), bump: stack(a.n, gl.RGBA8) };
  }
  // The height of the land as a picture, so grass can stand on it.
  function lie(L) { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, L.nx, L.nz, 0, gl.RED, gl.FLOAT, L.h); for (const q of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, q, gl.NEAREST); return t; }
  function turf() { const p = [], t = []; for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI, x = Math.cos(a) * 0.5, z = Math.sin(a) * 0.5; p.push(-x, 0, -z, x, 0, z, x, 1, z, -x, 0, -z, x, 1, z, -x, 1, -z); t.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1); } return mesh([[0, p, 3], [1, t, 2]]); }

  // --- opening and closing
  function start() {
    cv = document.createElement("canvas"); pinBox = document.createElement("div"); pinBox.className = "pins"; tip = document.createElement("div"); tip.className = "tip leaflet-tooltip deep-tip"; tip.hidden = true;
    host.replaceChildren(cv, pinBox, tip);
    gl = cv.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "low-power" });
    if (!gl) throw new Error("no 3D here");
    hdr = !!gl.getExtension("EXT_color_buffer_float") || !!gl.getExtension("EXT_color_buffer_half_float");
    P = Object.fromEntries(Object.entries(SRC).filter(([, s]) => s[0]).map(([k, s]) => [k, program(s)]));
    for (const k of ["ground", "solid", "plant"]) P[k + "Sun"] = program([SRC[k][0], SRC[k === "plant" ? "leafSun" : "blank"][1]], false);
    P.slabSun = program([SRC.slab[0], SRC.slabHole[1]], false);
    cv.addEventListener("webglcontextlost", (e) => { e.preventDefault(); if (S) { drop(); follow(); } });
    controls();
  }
  // Gives the graphics memory straight back, so nothing lingers while the game runs.
  function drop() {
    job++; want = ""; cancelAnimationFrame(due); cancelAnimationFrame(flight); cancelAnimationFrame(glide); cancelAnimationFrame(develop); cancelAnimationFrame(pulse); pulse = 0; clearTimeout(later); if (state.apart != null) set({ apart: null }); due = flight = glide = develop = still = 0; held.clear(); clearTimeout(nearSoon);
    if (gl) { const x = gl.getExtension("WEBGL_lose_context"); if (x) x.loseContext(); }
    gl = cv = P = S = null; seen = -1; pinned.clear(); host.replaceChildren(); host.classList.remove("on"); document.getElementById("map").classList.remove("under");
  }
  async function open() {
    const id = ++job, m = state.map, V = MapView.parts(), art = V.art, M = db.map[m], alive = () => id === job;
    set({ deepBusy: true });
    try {
      const was = S && S.slug === m ? { ...cam } : null, open0 = state.apart; // same map, other picture: come back to the same spot
      if (gl) { const k = want; drop(); want = k; job = id; }
      start();
      const svg = art.svg ? await V.sheet() : null;
      const art3 = await surfaces();
      const L = alive() && await Land.build({ slug: m, art, M, svg, look: state.base, small: small(), alive, drawing: (f, r, w, h) => drawing(svg, art, f, r, w, h) });
      if (!L || !alive()) return;
      L.blockFloor = L.h.reduce((a, v) => Math.min(a, v), Infinity) - Math.max(6, L.box.w * 0.012);
      if (!L.blank) await Trays.tie({ L, art, svg, small: small() }); if (!alive()) return;
      const up = Raise.build(L, m, small()), roof = L.houses.reduce((a, s) => Math.max(a, s.base + s.tall), 0);
      L.slug = m; S = { L, M, art, svg, slug: m, ground: groundMesh(L), side: L.indoor ? null : sideMesh(L), solid: up.n ? mesh([[0, up.P, 3], [1, up.N, 4], [2, up.C, 4], [3, up.U, 4]], null, up.n) : null, info: info(null, Raise.table(L, -1)), wall: wallMesh(L.walls, L.flat, 2.6), plants: L.indoor ? [] : plantMeshes(L, m, up.clear), turf: L.indoor || small() ? null : turf(L), lie: lie(L), ...skins(art3), skin: texture(L.skin), kind: texture(L.kinds), noise: noise(), leaf: texture(art3.leaf, true, true), leafN: texture(art3.leafN, true, true), sunA: shade(L.indoor ? 16 : small() ? 2048 : 4096), sunB: shade(L.indoor ? 16 : small() ? 1024 : 2048), skyA: shade(L.indoor ? 16 : small() ? 1024 : 2048), skyB: shade(L.indoor ? 16 : small() ? 1024 : 2048), top: roof + 40, stale: true, slabs: [], floor: -1, near: null, over: null, paths: null, dots: null, spots: [], ways: new Map() };
      if (L.indoor && art.floors.length) { const b = L.box, r = [[b.x, b.z], [b.x + b.w, b.z], [b.x + b.w, b.z + b.d], [b.x, b.z + b.d]]; S.whole = { r, whole: true, holes: [], base: L.flat, tall: 8, cx: b.x + b.w / 2, cz: b.z + b.d / 2, reach: Math.hypot(b.w, b.d) / 2, size: b.w * b.d, hug: { yaw: 0, x: b.x + b.w / 2, z: b.z + b.d / 2, l: b.w, w: Math.min(b.d, 34) }, stack: [{ f: -1, y: L.flat }, ...art.floors.map((_, f) => ({ f, y: L.storeys[f].length ? L.storeys[f][0].y : L.flat + f + 1 }))].sort((a, b) => a.y - b.y) }; }
      Paths.use(S); S.bar = document.createElement("div"); S.bar.className = "apart"; S.bar.hidden = true; host.append(S.bar);
      S.k = L.skin.width / L.box.w; L.skin = L.kinds = null; // on the graphics card now
      S.over = { c: canvas(L.box.w * Math.min(2.4, 1800 / Math.max(L.box.w, L.box.d)), L.box.d * Math.min(2.4, 1800 / Math.max(L.box.w, L.box.d))), t: null, sig: "" };
      size();
      const from = V.view(), all = home();
      // Carry on from where the flat map was looking, then lean back into 3D.
      const zoomed = from && from.wide < L.box.w * 0.7;
      const goal = zoomed ? { ...spot(from.at), dist: Math.max(90, from.wide * 1.05), yaw: 0, tilt: 0.86 } : all;
      Object.assign(cam, goal);
      host.classList.add("on");
      V.lift(true);
      if (was) { Object.assign(cam, was); const h = !S.whole && typeof open0 === "number" && Geo.floorRank(S.art.floors[open0] || { n: "" }, open0) >= 0 && under([cam.x, 0, cam.z]); if (can(h) && h.stack.some((q) => q.f === open0)) enter(h, open0, { still: true }); }
      follow(); if (S.whole) enter(S.whole, was && typeof open0 === "number" ? open0 : firstFloor(S.whole), { still: true });
      if (!was && !calm()) { Object.assign(cam, { tilt: 1.5, dist: goal.dist * 1.12 }); fly(goal, 1100); }
      document.getElementById("map").classList.add("under");
    } catch (e) {
      if (!alive()) return;
      console.warn("3D:", e); drop(); set({ deep: false, deepBusy: false }); window.App.say({ long: true, title: "3D didn't start", text: "This browser or graphics card can't show it. The flat map still works." });
      return;
    } finally { if (alive()) set({ deepBusy: false }); }
    if (!state.deepKnown && alive()) { set({ deepKnown: true }); window.App.say({ long: true, title: "Getting around in 3D", text: small() ? "One finger moves, two fingers turn, tilt and zoom" : "Drag to move, right-drag to turn, scroll to zoom" }); }
  }
  // Called after every change on the page: start, stop, or bring the markers up to date.
  function follow() {
    if (!state.deep || !state.ready) { if (want) { const v = S ? { at: [cam.x, cam.z], wide: cam.dist / 1.05, whole: cam.dist > home().dist * 0.8 } : null; drop(); if (state.deepBusy) set({ deepBusy: false }); MapView.parts().lift(false, v); } return; }
    const key = state.map + "|" + (state.base === "drawing" ? "d" : "p");
    if (key !== want) { want = key; open(); return; }
    if (!S) return;
    const f = state.floor == null ? -1 : state.floor;
    touched = performance.now(); if (S.apart) S.floor = f; else if (f !== S.floor) pickFloor(f);
    const v = MapView.parts().version;
    if (v !== seen) { seen = v; gather(); }
    draw();
  }

  // --- pictures of the drawing: the ground sheet, or one storey's floor plan
  async function drawing(svg, art, f, r, w, h, part, rooms) {
    const s = svg.cloneNode(true), only = f >= 0 ? art.floors[f].svg : art.base; if (!only) return null;
    s.classList.add("sheet"); s.querySelectorAll(":scope > g[id]").forEach((g) => { if (g.id !== only && g.dataset.keepWithGroup !== only) g.remove(); });
    if (f >= 0) s.querySelectorAll(":scope > path").forEach((p) => p.remove());
    const css = [...document.styleSheets].flatMap((x) => { try { return [...x.cssRules]; } catch { return []; } }).map((q) => q.cssText).filter((t) => t.startsWith(".sheet")).join("");
    const st = document.createElementNS("http://www.w3.org/2000/svg", "style"); st.textContent = css + ".sheet .danger,.sheet .danger_small,.sheet .map_border{display:none}" + (rooms ? ".sheet *{stroke:none!important}" : ""); if (rooms) s.querySelectorAll(".building, .wall, :scope > g .shadow").forEach((e) => e.remove()); s.prepend(st);
    if (part) s.setAttribute("viewBox", part.join(" "));
    s.setAttribute("width", Math.round(w)); s.setAttribute("height", Math.round(h)); s.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(s)], { type: "image/svg+xml" }));
    const i = await Land.image(url); URL.revokeObjectURL(url); return i;
  }

  // --- floors: buildings open at the chosen storey and its plan is laid inside
  async function pickFloor(f, flat) {
    let den = null;
    const s = S, L = s.L; s.floor = f; if (s.whole) return void enter(s.whole, f, { still: true });
    if (!flat && f >= 0 && Geo.floorRank(s.art.floors[f], f) < 0) { const d = denOf(f); if (d) { enter(d, f, { still: true }); den = d; } }
    if (S !== s || s.floor !== f) return;
    if (!den) towers(); clearSlabs();
    s.sunk = f >= 0 && Geo.floorRank(s.art.floors[f], f) < 0;
    if (s.lines) lay(); draw();
    if (f < 0) return;
    const rank = (i) => Geo.floorRank(s.art.floors[i], i), show = L.indoor ? s.art.floors.map((_, i) => i).filter((i) => (rank(f) > 0 ? rank(i) > 0 && rank(i) <= rank(f) : i === f)) : [f];
    await Promise.all(show.flatMap((i) => L.storeys[i].map(async (q) => {
      const r = q.r, fl = s.art.floors[i], big = Math.max(r.w, r.d), k = Math.min((small() ? 1024 : 2048) / big, 16), c = canvas(r.w * k, r.d * k);
      if (fl.tiles && !(state.base === "drawing" && fl.svg)) await Land.photo(s.art, fl.tiles, r, c, Math.max(0, Math.min(s.art.maxZoom, Math.ceil(Math.log2(k / Land.lens(s.art).s) - 0.3))));
      else if (fl.svg && s.svg) { const a = L.sheet, im = await drawing(s.svg, s.art, i, r, c.width, c.height, [(r.x - a.x) / a.k, (r.z - a.z) / a.k, r.w / a.k, r.d / a.k]); if (im) c.getContext("2d").drawImage(im, 0, 0); }
      let walls = null; // rooms on the drawing: wherever one stops, a wall stands
      if (den) { /* its walls are modelled */ } else if (fl.svg && s.svg && !(L.indoor && fl.tiles)) { const a = L.sheet, n = canvas(Math.min(1400, r.w * 6), Math.min(1400, r.w * 6) * r.d / r.w), im = await drawing(s.svg, s.art, i, r, n.width, n.height, [(r.x - a.x) / a.k, (r.z - a.z) / a.k, r.w / a.k, r.d / a.k], true); if (im) { n.getContext("2d").drawImage(im, 0, 0); walls = Land.edges(n, r, 900); } } else if (L.indoor) walls = Land.edges(c, r);
      if (S !== s || s.floor !== f || (s.apart && !isDen(s.apart.h))) return;
      const y = q.y + (den ? -0.3 : 0.12), p = [r.x, y, r.z, r.x + r.w, y, r.z, r.x + r.w, y, r.z + r.d, r.x, y, r.z, r.x + r.w, y, r.z + r.d, r.x, y, r.z + r.d];
      s.slabs.push({ y, wall: walls && wallMesh(walls, y, L.indoor ? 2.6 : 2.1), light: fl.tiles && state.base !== "drawing" ? L.light : 0.66, t: texture(c), m: mesh([[0, p, 3], [1, [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2]]) }); draw();
    })));
  }

  // --- opening a building up: its floors lift apart, and every pin rides on the floor it belongs to
  // Tunnels can run under the whole map, so they're modelled around where you're looking and built again as you move on.
  function denOf(f, x = cam.x, z = cam.z) {
    const s = S, l = s.L.storeys[f], half = small() ? 55 : 88; if (!l.length) return null; const X0 = Math.min(...l.map((q) => q.r.x)), Z0 = Math.min(...l.map((q) => q.r.z)), X1 = Math.max(...l.map((q) => q.r.x + q.r.w)), Z1 = Math.max(...l.map((q) => q.r.z + q.r.d));
    const cut = (v, lo, hi) => (hi - lo <= half * 2 ? [lo, hi] : [clamp(v - half, lo, hi - half * 2), clamp(v - half, lo, hi - half * 2) + half * 2]), [x0, x1] = cut(x, X0, X1), [z0, z1] = cut(z, Z0, Z1), was = (s.dens = s.dens || []).find((d) => d.den === f && Math.abs(d.r[0][0] - x0) < 24 && Math.abs(d.r[0][1] - z0) < 24); if (was) return was;
    const y = l.map((q) => q.y).sort((a, b) => a - b)[l.length >> 1], d = { den: f, whole: true, r: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], holes: [], base: y, tall: 4, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, reach: Math.hypot(x1 - x0, z1 - z0) / 2, size: 100, hug: { yaw: 0, x: (x0 + x1) / 2, z: (z0 + z1) / 2, l: x1 - x0, w: 34 }, stack: [{ f, y }], name: sayFloor(f) };
    const at = thingsOn(d, d.stack[0]).map((o) => o.y).sort((a, b) => a - b); if (at.length > 4) d.base = d.stack[0].y = Math.max(y, at[Math.floor(at.length * 0.3)] - 0.05); s.dens.push(d); return d;
  }
  // Moved along the tunnels: the next stretch is built first, then swapped in.
  function digOn(a) { const s = S, d = denOf(a.solo); if (!d || d === a.h || s.digging) return; if (Math.max(Math.abs(cam.x - a.h.cx), Math.abs(cam.z - a.h.cz)) < (small() ? 25 : 45)) return; s.digging = true; trayOf(d, d.stack[0]).then(() => { s.digging = false; if (S === s && s.apart === a && a.solo === d.den) enter(d, d.den, { still: true }); }); }
  const isDen = (h) => !!h && h.den !== undefined;
  // The floor you're on, if it's part of this building.
  const stood = () => (state.me && state.me.p && S && state.me.map === S.slug ? state.me.p : null); // where you are, if it's this map
  function myFloor(h) { const me = stood(); if (!me) return null; const f = Geo.floorOf(S.art, me); return isDen(h) ? (f === h.den ? f : null) : under(S.L.place(me)) === h ? f : null; }
  // From a building into the tunnels under it, or back up.
  function leave(f, to) { fold(true); set({ apart: null, floor: f === null || f < 0 ? null : f }); if (to) fly({ x: to.x, z: to.z, y: S.L.H(to.x, to.z), dist: Math.min(cam.dist, 60) }, 500); }
  const can = (h) => !!h && !h.gone && h.stack && h.stack.length > 1;
  const sayFloor = (f) => Geo.floorName(S.art, f), GAP = (h) => { const w = h.hug ? h.hug.w : 30; return w < 40 ? Math.max(7, w * 0.74 + 2.5) : 32 + (w - 40) * 0.3; };
  const riseTo = (a, i) => a.low + 0.35 + i * a.gap, lifted = (a, q) => mix(q.y, riseTo(a, a.trays.indexOf(q)), a.t);
  const under = (w) => S.whole || S.L.houses.find((h) => can(h) && Math.hypot(h.cx - w[0], h.cz - w[2]) < h.reach + 1 && Land.within(h.r, w[0], w[2])) || null;
  // Which building the view is on, or the closest one with floors to show.
  function nearestHouse() { if (S.whole) return S.whole; let best = null, far = 1e9; for (const h of S.L.houses) if (can(h)) { const d = Math.max(0, Math.hypot(h.cx - cam.x, h.cz - cam.z) - h.reach * 0.7) - Math.min(20, h.stack.length * 4); if (d < far) { far = d; best = h; } } return best; }
  const BIG = { interchange: "The mall", shoreline: "Resort" }; // the one building that is the map
  function titled(h) { if (BIG[S.slug] && !h.whole && S.L.houses.every((q) => q.size <= h.size)) return BIG[S.slug]; if (h === S.whole) return db.map[S.slug].name || "This map"; let best = null, far = 32; for (const e of pinned.values()) if (e.name === "names") { const inside = Land.within(h.r, e.w[0], e.w[2]), d = inside ? Math.hypot(e.w[0] - h.cx, e.w[2] - h.cz) / 1e4 - 1 : Math.min(...h.r.map((p) => Math.hypot(p[0] - e.w[0], p[1] - e.w[2]))); if (d < far) { far = d; best = e.mk.textContent.trim(); } } return best || "This building"; }
  function towers() { const a = S.apart, d = Raise.table(S.L, a ? -1 : S.floor); if (a) { for (let i = 8; i < d.d.length; i += 8) d.d[i + 6] = 0; const i = S.L.houses.indexOf(a.h) + 1; const q = onFloor(); if (i) d.d.set([a.h.tall, q && q.f >= 0 && !S.sunk ? q.y - a.h.base - 0.45 : -0.7, 0, 1], i * 8 + 4); } info(S.info, d); S.stale = true; }
  function clearSlabs() { S.slabs.forEach((q) => { q.m.free(); q.wall && q.wall.free(); gl.deleteTexture(q.t); }); S.slabs = []; }
  const bar = (html) => { if (!S || !S.bar) return; S.bar.hidden = !html; if (html) S.bar.innerHTML = html; };
  // What Tarkov lets you search on one floor of a building, and how high off that floor it sits.
  function thingsOn(h, q) {
    const out = [], all = (db.map[S.slug] && db.map[S.slug].boxes) || {}, guns = ((db.map[S.slug] && db.map[S.slug].guns) || []).map((g) => g.p), flat = /duffle|crate|box|bod|scav|jacket|drawer|safe/i;
    for (const [t, l] of Object.entries(all).concat([["Mounted gun", guns]])) for (const p of l) { if (Geo.floorOf(S.art, p) !== q.f) continue; const w = S.L.place(p); if (!h.whole && !(Math.hypot(h.cx - w[0], h.cz - w[2]) < h.reach + 1 && Land.within(h.r, w[0], w[2]))) continue; out.push({ t, x: w[0], z: w[2], y: p[1], up: 0 }); }
    // Floors inside one storey can sit at different heights, so the things standing around it say where the floor is.
    const low = out.filter((o) => flat.test(o.t)); for (const o of out) { const near = low.filter((c) => Math.hypot(c.x - o.x, c.z - o.z) < 13).map((c) => c.y).sort((x, y) => x - y); if (near.length > 2) o.up = o.y - near[Math.floor(near.length * 0.2)]; }
    return out;
  }
  // The map data only says roughly where a floor starts. What's lying on it says exactly.
  function settleFloors(h) {
    if (h.settled || h.whole) return; h.settled = true; let last = -1e9; const list = h.stack.map((q) => ({ q, l: thingsOn(h, q).filter((o) => /duffle|crate|box|bod|scav|jacket|drawer|safe/i.test(o.t)).map((o) => o.y).sort((a, b) => a - b) }));
    for (const { q, l } of list) { const at = l.length > 2 ? l[Math.floor(l.length * 0.12)] - 0.04 : null; if (q.f === -1) { q.loot = l.length > 4 ? at : null; last = q.y; } else if (q.f >= 0 && Geo.floorRank(S.art.floors[q.f], q.f) > 0) { if (at !== null && Math.abs(at - q.y) < 3.4) q.y = at; q.y = Math.max(q.y, last + 2.3); last = q.y; } }
  }
  // One floor of a building, built the first time it's asked for.
  function trayOf(h, q) {
    const s = S; settleFloors(h); if (!h.built) h.built = new Map(); if (!h.built.has(q.f)) h.built.set(q.f, Trays.make({ L: s.L, art: s.art, svg: s.svg, house: h, f: q.f, small: small(), things: thingsOn(h, q) }).then((t) => {
      if (!t || S !== s) return null; const plane = (r) => mesh([[0, [r.x, 0.02, r.z, r.x + r.w, 0.02, r.z, r.x + r.w, 0.02, r.z + r.d, r.x, 0.02, r.z, r.x + r.w, 0.02, r.z + r.d, r.x, 0.02, r.z + r.d], 3], [1, [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2]]), k = t.kit;
      t.y = q.y; if (q.f < 0 && !s.L.indoor) { const up = Math.max(h.base, t.high(s.L.H) + 0.07); t.y = q.loot != null && q.loot > up && q.loot < up + 1.6 ? q.loot : up; } t.m = plane(t.r); t.over = plane(t.R); t.solid = k.n ? mesh([[0, k.P.slice(0, k.n * 3), 3], [1, k.N.slice(0, k.n * 4), 4], [2, k.C.slice(0, k.n * 4), 4], [3, k.U.slice(0, k.n * 4), 4]], null, k.n) : null; t.topT = texture(t.top); t.capT = texture(t.cap); t.ledT = t.ledge && texture(t.ledge); t.top = t.cap = t.ledge = t.kit = null; h.ready = h.ready || new Map(); h.ready.set(q.f, t);
      if (t.sharper) t.sharper.then((c) => { if (S !== s || !h.ready || h.ready.get(q.f) !== t) return; const old = t.topT; t.topT = texture(c); gl.deleteTexture(old); t.sharper = null; s.stale = true; draw(); }).catch(() => {}); return t;
    }).catch((e) => { console.warn("floor", q.f, e); return null; }));
    return h.built.get(q.f);
  }
  function forget(h) { for (const q of (h.ready || new Map()).values()) { q.m.free(); q.over.free(); q.solid && q.solid.free(); gl.deleteTexture(q.topT); gl.deleteTexture(q.capT); q.ledT && gl.deleteTexture(q.ledT); } h.built = h.ready = null; }
  const inPlace = () => !!(S && S.apart && S.apart.solo !== null), onFloor = () => (inPlace() && S.apart.trays.find((q) => q.f === S.apart.solo)) || null;
  // Which floor to show first: yours, the one you've picked, or the way in.
  function firstFloor(h) { const me = stood(), w = me && S.L.place(me), has = (f) => h.stack.some((q) => q.f === f); if (w && under(w) === h) { const f = Geo.floorOf(S.art, me); if (has(f)) return f; } const f = state.floor == null ? -1 : state.floor; return has(f) ? f : has(-1) ? -1 : h.stack[0].f; }
  /* Opens a building. f: a floor, shown where it stands with everything above it taken off; null: every floor, lifted apart.
     o.to: where to look; o.still: leave the camera alone. */
  async function enter(h, f = null, o = {}) {
    const s = S; if (!s || !h) return; if (f !== null && !h.stack.some((q) => q.f === f)) f = firstFloor(h);
    if (s.apart && s.apart.h !== h) fold(true); const mine = s.unfolding = (s.unfolding || 0) + 1, slow = setTimeout(() => S === s && s.unfolding === mine && bar("<span>Opening it up</span>"), 220); s.shut = null; s.opening = h;
    const want = f === null ? h.stack : h.stack.filter((q) => q.f === f || (h === s.whole && q.f === -1 && Geo.floorRank(s.art.floors[f] || {}, f) > 0)); if (h.size > 9000 || small()) for (const q of want) { await trayOf(h, q); if (S !== s || s.unfolding !== mine) break; } else await Promise.all(want.map((q) => trayOf(h, q)));
    clearTimeout(slow); if (S !== s || s.unfolding !== mine) return; s.opening = null; const list = h.stack.map((q) => h.ready && h.ready.get(q.f)).filter(Boolean);
    if (f === null ? list.length < 2 : !list.some((q) => q.f === f)) { bar(""); h.none = (h.none || new Set()).add(f); if (isDen(h)) return pickFloor(f, true); if (s.apart) return tags(); set({ apart: null }); if (o.still && h.stack.some((q) => !h.none.has(q.f))) draw(); return o.still ? null : window.App.say({ title: "Nothing to open up here", text: f === null ? "There's a plan for only one floor of this building." : "Nobody has published a plan of this floor yet." }); }
    s.kept = (s.kept || []).filter((q) => q !== h).concat(h); while (s.kept.length > (small() ? 1 : 3)) forget(s.kept.shift());
    const was = s.apart, a = s.apart = was || { h, t: 0, name: h.name && isDen(h) ? h.name : titled(h) }; Object.assign(a, { trays: list, solo: f, on: f, gap: GAP(h) }); if (f === null || !a.low) a.low = s.L.indoor ? s.L.flat : Math.max(h.base, ...list[0].rim.map((p) => s.L.H(p[0], p[1])));
    if (!isDen(h)) clearSlabs(); s.sunk = f !== null && f >= 0 && Geo.floorRank(s.art.floors[f], f) < 0 && !s.whole; s.top0 = s.top0 || s.top; s.top = f === null ? Math.max(s.top0, a.low + a.gap * list.length + 12) : s.top0; if (a.tags) { a.tags.forEach((e) => e.remove()); a.tags = null; }
    set({ apart: f === null ? "all" : f }); towers(); s.stale = true; seen = MapView.parts().version; gather(); tags(); const q = onFloor(), y = q ? q.y + 0.9 : 0;
    if (f === null) { if (!o.still) aimAt(); glideTo(1); } else { if (!o.still) fly({ y, ...(o.to || (was && a.t < 0.5 ? {} : { x: clamp(cam.x, h.cx - h.reach, h.cx + h.reach), z: clamp(cam.z, h.cz - h.reach, h.cz + h.reach), dist: Math.min(cam.dist, reachIn(h) * 0.8), tilt: 0.95 })) }, 600); if (a.t) glideTo(0); else { dotMesh(); draw(); } if (!small()) next(h, f); }
  }
  // The floors next to the one you're on are built while you look around, so changing floor is instant.
  function next(h, f) { const s = S, i = h.stack.findIndex((q) => q.f === f), l = [h.stack[i + 1], h.stack[i - 1]].filter(Boolean); if (h.size > 9000) return; setTimeout(async () => { for (const q of l) { if (S !== s || !s.apart || s.apart.h !== h || h.ready.has(q.f)) continue; await trayOf(h, q); } if (S === s && s.apart && s.apart.h === h) { s.apart.trays = h.stack.map((q) => h.ready.get(q.f)).filter(Boolean); } }, 500); }
  function glideTo(to, then) {
    const s = S, a = s.apart, from = a.t, t0 = performance.now(), ms = calm() ? 0 : 780; cancelAnimationFrame(a.run || 0);
    const go = (now) => { if (S !== s || s.apart !== a) return; const k = ms ? clamp((now - t0) / ms, 0, 1) : 1; a.t = mix(from, to, k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2); if (!small() || k === 1) s.stale = true; dotMesh(); draw(); if (k < 1) a.run = requestAnimationFrame(go); else { a.run = 0; if (S.lines) lay(); then && then(); } };
    go(t0);
  }
  function fold(now) {
    const s = S; if (!s) return; s.unfolding = (s.unfolding || 0) + 1; s.opening = null; bar(""); if (!s.apart) return set({ apart: null });
    const strip = () => { for (const k of ["tags", "ways"]) if (s.apart[k]) { s.apart[k].forEach((e) => (e.el || e).remove()); s.apart[k] = null; } };
    const end = () => { strip(); s.apart = null; s.sunk = false; s.top = s.top0; s.floor = -2; towers(); dotMesh(); posts(); if (s.lines) lay(); };
    if (now === true) return end(); strip();
    if (s.apart.t < 0.02) { s.shut = s.apart.h; end(); set({ apart: null, floor: null }); return fly({ y: s.L.H(cam.x, cam.z) }, 300); }
    s.shut = s.apart.h; s.apart.solo = null; glideTo(0, () => { end(); set({ apart: null, floor: null }); fly({ y: S.L.H(cam.x, cam.z) }, 300); });
  }
  // Look at one floor where it stands, or at all of them lifted apart.
  function solo(f, to) { const a = S && S.apart; if (a && f !== a.solo && (isDen(a.h) || (f !== null && !a.h.stack.some((q) => q.f === f)))) return leave(f, to); if (a) enter(a.h, f, to ? { to } : {}); }
  // How close you have to be before a building opens by itself.
  const reachIn = (h) => clamp((h.hug ? h.hug.w : 30) * 1.4 + 34, 72, 112) * (small() ? 1.2 : 1);
  const outside = (h, x, z) => { if (Land.within(h.r, x, z)) return 0; let far = 1e9; h.r.forEach((p, i) => { const q = h.r[(i + 1) % h.r.length], dx = q[0] - p[0], dz = q[1] - p[1], t = clamp(((x - p[0]) * dx + (z - p[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1); far = Math.min(far, Math.hypot(p[0] + dx * t - x, p[1] + dz * t - z)); }); return far; };
  // Zoom in over a building and it opens on its own. Zoom out or move away and it closes again.
  // The building in the middle of the picture. A tall one hides the ground behind it, so its roof counts too.
  function facing() {
    const here = under([cam.x, 0, cam.z]); if (here) return { h: here }; const e = eyeOf(cam), up = e[1] - cam.y; if (up < 8) return {};
    for (let y = Math.min(48, up - 2); y > 2; y -= 1.5) { const t = y / up, p = [cam.x + (e[0] - cam.x) * t, cam.y + y, cam.z + (e[2] - cam.z) * t], h = under(p); if (h && h.base + h.tall >= p[1]) return { h, to: { x: p[0], y: p[1], z: p[2], dist: cam.dist * (1 - t) } }; }
    return {};
  }
  function nosy() {
    const s = S; if (!s || flight || s.opening) return; const a = s.apart;
    if (s.shut && (cam.dist > reachIn(s.shut) * 1.25 || outside(s.shut, cam.x, cam.z) > 4)) s.shut = null;
    if (state.me !== s.lastMe) { s.lastMe = state.me; if (a && a.solo !== null && stood()) { const f = isDen(a.h) ? Geo.floorOf(s.art, stood()) : myFloor(a.h); if (f !== null && f !== a.solo) return a.h.stack.some((q) => q.f === f) ? void enter(a.h, f, { still: true }) : leave(f); } } // a new screenshot, a floor up or down
    if (s.whole) return;
    if (a) { if (a.solo === null || a.t > 0) return; if (isDen(a.h)) return digOn(a); const off = outside(a.h, cam.x, cam.z), on = off > 0 && under([cam.x, 0, cam.z]); if (cam.dist > reachIn(a.h) * 1.3 || off > 9 || (on && on !== a.h)) { fold(true); set({ apart: null }); cam.y = s.L.H(cam.x, cam.z); follow(); } else return; }
    if (s.sunk || cam.dist > 260) return; const { h, to } = facing(); if (!h || h === s.shut) return; const f = firstFloor(h), d = reachIn(h);
    if (cam.dist > d) { if (cam.dist < d * 1.7 && !small() && !(h.built && h.built.has(f))) { clearTimeout(s.soon); s.soon = setTimeout(() => { if (S === s && !s.apart && !flight && facing().h === h) trayOf(h, h.stack.find((q) => q.f === f) || h.stack[0]); }, 350); } return; }
    const q = h.none && h.none.has(f) ? h.stack.find((e) => !h.none.has(e.f)) : { f }; if (!q) return; const far = cam.dist; if (to) Object.assign(cam, to); enter(h, q.f, to ? { to: { x: to.x, z: to.z, dist: far } } : { still: true }); // no plan of this floor: open on one that has
  }
  // Stands back far enough to see every floor, square on to the building's long side.
  function aimAt() {
    const a = S.apart, h = a.h, one = a.solo !== null && a.trays.find((q) => q.f === a.solo), list = one ? [one] : a.trays, ys = list.map((q) => riseTo(a, a.trays.indexOf(q))), g = h.hug || { yaw: 0, x: h.cx, z: h.cz };
    let yaw = g.yaw + 0.42; const alt = yaw + Math.PI, off = (v) => Math.abs(((v - cam.yaw + Math.PI) % TAU + TAU) % TAU - Math.PI); if (off(alt) < off(yaw)) yaw = alt;
    const pts = list.flatMap((q) => q.rim.filter((_, i) => i % 4 === 0).flatMap((p) => [[p[0], riseTo(a, a.trays.indexOf(q)), p[1]], [p[0], riseTo(a, a.trays.indexOf(q)) + 3, p[1]]])), c = { x: g.x, z: g.z, y: (Math.min(...ys) + Math.max(...ys)) / 2, yaw, tilt: one ? 0.95 : mix(0.56, 0.74, smooth(40, 120, g.w || 0)) }, r = room(), W = host.clientWidth, H = host.clientHeight; let lo = 14, hi = 1600;
    for (let i = 0; i < 20; i++) { const d = (lo + hi) / 2, n = lens({ ...c, dist: d }), ok = pts.every((p) => { const q = project(n, p); return q && q[0] > r.paddingTopLeft[0] + (one || W < 760 ? 10 : 150) && q[0] < W - r.paddingBottomRight[0] - 16 && q[1] > 60 && q[1] < H - 70; }); if (ok) hi = d; else lo = d; }
    fly({ ...c, dist: Math.max(20, hi) }, 900);
  }
  // The name of each floor, and what's on it, beside its tray.
  const some = (n, one, many) => (n ? `${n} ${n > 1 ? many : one}` : "");
  function tags() {
    const a = S.apart; if (!a) return; const lifted1 = a.solo === null, on = (f, name, test) => [...pinned.values()].filter((e) => e.name === name && e.in === a.h && e.f === f && (!test || test(e))).length;
    if (lifted1 && !a.tags) a.tags = a.trays.map((q) => { const b = document.createElement("button"); b.className = "storey"; b.addEventListener("click", (e) => { e.stopPropagation(); solo(q.f); }); pinBox.append(b); return b; });
    if (lifted1) a.trays.forEach((q, i) => {
      const loot = S.spots.filter((d) => d.in === a.h && d.f === q.f).length, what = [on(q.f, "me") && "You're here", some(on(q.f, "mates"), "friend", "friends"), some(on(q.f, "quests") + on(q.f, "route"), "quest spot", "quest spots"), some(on(q.f, "exits"), "exit", "exits"), some(on(q.f, "poi", (e) => /lockd/.test(e.mk.className)), "locked door", "locked doors"), some(loot, "loot spot", "loot spots")].filter(Boolean);
      const b = a.tags[i], html = `<b>${sayFloor(q.f)}</b>${what.length ? `<span>${what.slice(0, 3).join(", ")}</span>` : ""}`; if (b.innerHTML !== html) b.innerHTML = html;
    });
    if (a.ways) { a.ways.forEach((e) => e.el.remove()); a.ways = null; }
    const q = onFloor(); if (q) a.ways = q.stairs.filter((s) => s.up || s.down).map((s) => {
      const el = document.createElement("div"); el.className = "stairway"; for (const [go, f] of [["up", s.toUp], ["down", s.toDown]]) if (s[go]) { const b = document.createElement("button"); b.className = go; b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${go === "up" ? "M3 20h5v-5h5v-5h5V5h3" : "M3 5h3v5h5v5h5v5h5"}"/></svg><span>${sayFloor(f)}</span>`; b.setAttribute("aria-label", `Stairs ${go} to ${sayFloor(f)}`); b.title = `Stairs ${go} to ${sayFloor(f)}`; b.addEventListener("click", (e) => { e.stopPropagation(); const k = isDen(a.h) || !a.h.stack.some((q) => q.f === f) ? 1 : 0.6; solo(f, { x: mix(cam.x, s.x, k), z: mix(cam.z, s.z, k) }); }); el.append(b); } pinBox.append(el); return { el, p: [s.x, q.y + 1.5, s.z], s };
    });
    const plan = Paths.now(), go = plan && plan.r, takes = []; if (go && a.ways) go.hops.forEach((h, i) => { // the stairs your way uses
      const p = go.parts[i]; if (!h || p.out || p.f !== a.solo || !(p.h === a.h || (isDen(p.h || {}) && isDen(a.h)))) return; const k = h.up ? "up" : "down", at = p.pts[p.pts.length - 1], e = a.ways.filter((q) => q.s[k]).map((q) => [q, Math.hypot(q.s.x - at[0], q.s.z - at[1])]).sort((x, y) => x[1] - y[1])[0]; if (!e || e[1] > 6) return; e[0].el.classList.add("take"); e[0].el.querySelector("." + k).classList.add("on"); takes.push(e[0]);
    });
    for (const e of a.ways || []) e.el.classList.remove("near"); const w = stood() && S.L.place(stood()), mine = myFloor(a.h), btn = (k, t) => `<button type="button" data-go="${k}">${t}</button>`;
    let you = ""; if (mine !== null && a.solo !== null) { if (mine !== a.solo) you = btn("me", `You're on ${sayFloor(mine)}`); else if (plan && plan.next) you = `<span class="you">${plan.next}</span>`; else { const l = q.stairs.filter((s) => s.up || s.down).map((s) => ({ s, d: Math.hypot(s.x - w[0], s.z - w[2]) })).sort((x, y) => x.d - y.d)[0]; { const e = l && a.ways.find((q) => q.s === l.s); if (e) e.el.classList.add("near"); } you = `<span class="you">You're here${l ? `. Nearest stairs ${Math.max(1, Math.round(l.d))} m${turnTo(l.s, w)}` : ""}</span>`; } }
    const flat = S.whole && a.solo !== null; bar(`<b>${a.name}</b>${isDen(a.h) ? "" : `<span>${lifted1 ? `${a.trays.length} floors, lifted apart` : sayFloor(a.solo)}</span>`}${you}${flat ? "" : btn("shut", "Close")}`);
    S.bar.querySelectorAll("button").forEach((b) => { b.onclick = () => { if (b.dataset.go === "me") solo(mine, { x: w[0], z: w[2] }); else if (S.whole) solo(firstFloor(S.whole)); else fold(); }; });
  }
  // Which way to turn from where you were facing in your last screenshot.
  function turnTo(s, w) { const d = state.me.dir; if (!d) return ""; const f = S.L.turn(state.me.p[0] + d[0], state.me.p[2] + d[1]), a = Math.atan2(f[0] - w[0], f[1] - w[2]), b = Math.atan2(s.x - w[0], s.z - w[2]), t = Math.atan2(Math.sin(a - b), Math.cos(a - b)) * 180 / Math.PI, m = Math.abs(t); return m < 30 ? ", straight ahead" : m > 150 ? ", behind you" : t > 0 ? ", to your right" : ", to your left"; }
  function placeWays(n) {
    const a = S.apart; if (!a || !a.ways) return; const put = []; for (const e of a.ways) { const at = project(n, e.p); e.el.hidden = !at || at[0] < 20 || at[1] < 60 || at[0] > n.W - 20 || at[1] > n.H - 20; if (e.el.hidden) continue; const w = e.el.offsetWidth, h = e.el.offsetHeight, x = at[0] - w / 2, y = at[1] - h - 16, hit = put.some((q) => x < q[2] && x + w > q[0] && y < q[3] && y + h > q[1]); e.el.classList.toggle("tight", hit || cam.dist > 95); if (cam.dist > 190 || (hit && cam.dist > 95)) { e.el.hidden = true; continue; } put.push([x, y, x + w, y + h]); e.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; }
  }
  function placeTags(n) {
    placeWays(n); const a = S.apart; if (!a || !a.tags || a.solo !== null) return; const r = room(), edge = r.paddingTopLeft[0], far = n.W - r.paddingBottomRight[0], ends = a.trays.map((q) => { let lo = null, hi = null; const y = lifted(a, q); for (const p of q.rim) { const at = project(n, [p[0], y, p[1]]); if (!at) continue; if (!lo || at[0] < lo[0]) lo = at; if (!hi || at[0] > hi[0]) hi = at; } return [lo, hi]; });
    const left = Math.min(...ends.map((e) => (e[0] ? e[0][0] : 0))) - edge > 0.6 * (far - Math.max(...ends.map((e) => (e[1] ? e[1][0] : 1e5)))); let last = 1e9;
    a.trays.forEach((q, i) => { const b = a.tags[i], p = ends[i][left ? 0 : 1]; b.hidden = !p || a.t < 0.5; if (!p) return; const w = b.offsetWidth, h = b.offsetHeight, x = left ? Math.max(edge + 4, p[0] - 16 - w) : Math.min(far - w - 4, p[0] + 16), y = Math.min(p[1] - h / 2, last - h - 4); last = y; b.classList.toggle("right", !left); b.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; });
  }
  function ride(e) { // puts a pin on its floor
    const a = S.apart, q = a && e.in === a.h ? a.trays.find((t) => t.f === e.f) || a.trays.reduce((b, t) => (Math.abs(t.y - e.y0) < Math.abs(b.y - e.y0) ? t : b)) : null;
    e.hide = !!a && ((q && a.solo !== null && q.f !== a.solo) || (e.name === "names" && (S.whole || Land.within(a.h.r, e.w[0], e.w[2])))); return q ? lifted(a, q) + clamp(e.y0 - q.y, 0.15, 1.3) : e.y0;
  }
  function dotMesh() {
    if (S.dots) S.dots.free(); S.dots = null; const list = S.spots.filter((d) => { d.p[1] = ride(d); return !d.hide; }); if (!list.length) return; const k = dpr(), c = {};
    S.dots = mesh([[0, list.flatMap((d) => [...d.p, d.r * 2.1 * k]), 4], [1, list.flatMap((d) => (c[d.c] = c[d.c] || [1, 3, 5].map((i) => parseInt(d.c.slice(i, i + 2), 16) / 255))), 3]]);
  }
  function trays(n, sun) {
    const a = S.apart; if (!a) return;
    for (const q of a.trays) {
      const under = a.solo !== null && q.f !== a.solo; if (under && !(S.whole && q.f === -1 && Geo.floorRank(S.art.floors[a.solo] || {}, a.solo) > 0)) continue; const y = lifted(a, q); let u; // on a whole-building map you look down past an upper floor onto the ground
      
      if (q.solid) { u = use(sun ? "solidSun" : "solid", n); gl.uniform1f(u.uLift, y); paint(q.solid); gl.uniform1f(u.uLift, 0); }
      u = use(sun ? "slabSun" : "slab", n); const layer = (t, m, up, light) => { tex(u.uSkin, 0, t); if (u.uLight) gl.uniform1f(u.uLight, light); gl.uniform1f(u.uLift, y + up); paint(m); }; layer(q.topT, q.m, 0, q.light); layer(q.capT, q.over, q.wall - 0.02, 1); if (q.ledT) layer(q.ledT, q.over, 0.4, 1); gl.uniform1f(u.uLift, 0);
    }
  }
  // Which building with floors to show is under the pointer.
  function houseAt(x, y) {
    if (S.L.indoor || S.sunk) return null; const n = lens(), d = ray(n, x, y), e = n.e, list = S.L.houses.filter((h) => can(h) && !(S.apart && S.apart.h === h) && ((h.cx - e[0]) * d[0] + (h.cz - e[2]) * d[2] > -h.reach) && Math.abs((h.cx - e[0]) * d[2] - (h.cz - e[2]) * d[0]) / Math.max(0.01, Math.hypot(d[0], d[2])) < h.reach); if (!list.length) return null;
    const far = cam.dist * 4 + 300, step = Math.max(0.7, cam.dist * 0.006); for (let t = 0; t < far; t += step) { const p = [e[0] + d[0] * t, e[1] + d[1] * t, e[2] + d[2] * t]; if (p[1] < S.L.H(p[0], p[2])) { const h = list.find((q) => Land.within(q.r, p[0], p[2])); return h || null; } const h = list.find((q) => p[1] < q.base + q.tall && Math.hypot(q.cx - p[0], q.cz - p[2]) < q.reach && Land.within(q.r, p[0], p[2])); if (h) return h; } return null;
  }

  // --- people: UN soldiers, bosses and snipers, with the edge of each UN area standing up as a wall of light
  const BLUE = [0.36, 0.60, 1], RED = [1, 0.26, 0.17], MINE = [0.94, 0.80, 0.36];
  const free = (x, z) => { const w = S.L.walk, b = S.L.box; if (x < b.x + 2 || z < b.z + 2 || x > b.x + b.w - 2 || z > b.z + b.d - 2) return false; if (!w) return true; const i = Math.floor((x - w.x) / w.cell), j = Math.floor((z - w.z) / w.cell); return w.cost[j * w.nx + i] < 10; };
  function bodies(buf) { // the shape modelled in Blender, unpacked
    if (!buf) return null; const n = new DataView(buf).getUint32(0, true), p = new Int16Array(buf, 4, n * 3), q = new Float32Array(n * 3); for (let i = 0; i < q.length; i++) q[i] = p[i] / 10000; let o = 4 + n * 6; const nor = new Int8Array(buf.slice(o, o + n * 3)); o += n * 3; return { n, p: q, nor, k: new Uint8Array(buf.slice(o, o + n * 2)) };
  }
  function troop(b, most) { // one shape, many places: the places change every frame
    if (!b) return null; const v = gl.createVertexArray(); gl.bindVertexArray(v); for (const [loc, d, size, t] of [[0, b.p, 3, gl.FLOAT], [1, b.nor, 3, gl.BYTE], [2, b.k, 2, gl.UNSIGNED_BYTE]]) { gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, t, t !== gl.FLOAT, 0, 0); }
    const at = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, at); gl.bufferData(gl.ARRAY_BUFFER, most * 32, gl.DYNAMIC_DRAW); for (const [loc, off] of [[3, 0], [4, 16]]) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 32, off); gl.vertexAttribDivisor(loc, 1); } gl.bindVertexArray(null); return { v, at, n: b.n, d: new Float32Array(most * 8), count: 0, most };
  }
  function edgeOf(o) { // from the middle of an area to its edge, whichever way you look
    const c = [0, 1].map((i) => o.reduce((s, q) => s + q[i], 0) / o.length); return { c, far: (a) => { const d = [Math.sin(a), Math.cos(a)]; let best = 0; o.forEach((p, i) => { const q = o[(i + 1) % o.length], ex = q[0] - p[0], ez = q[1] - p[1], den = d[0] * ez - d[1] * ex; if (Math.abs(den) < 1e-9) return; const wx = p[0] - c[0], wz = p[1] - c[1], t = (wx * ez - wz * ex) / den, s = (wx * d[1] - wz * d[0]) / den; if (t > 0 && s >= 0 && s <= 1) best = Math.max(best, t); }); return best; } };
  }
  // A round to walk inside an area, keeping out of buildings. Nobody has published the real paths, only the areas.
  function beat(o, turn, k) {
    const e = edgeOf(o), stops = []; for (let i = 0; i < 8; i++) { const a = turn + i / 8 * TAU, r = e.far(a); for (const f of [k, k * 0.75, k * 1.2, k * 0.5]) { const p = [e.c[0] + Math.sin(a) * r * f, e.c[1] + Math.cos(a) * r * f]; if (free(...p)) { stops.push(p); break; } } }
    if (stops.length < 2) return null; let line = []; stops.forEach((p, i) => { const q = stops[(i + 1) % stops.length]; line = line.concat(S.L.walk ? route(p, q).slice(0, -1) : [p]); }); line.push(line[0]);
    for (let r = 0; r < 2; r++) line = line.map((p, i) => { const a = line[(i || line.length - 1) - 1], b = line[i === line.length - 1 ? 1 : i + 1]; return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4]; });
    const at = [0]; for (let i = 1; i < line.length; i++) at.push(at[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1])); return at[at.length - 1] > 20 ? { line, at, long: at[at.length - 1] } : null;
  }
  const along = (w, d) => { d = ((d % w.long) + w.long) % w.long; let a = 0, b = w.at.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (w.at[m] <= d) a = m; else b = m; } const k = (d - w.at[a]) / Math.max(0.01, w.at[b] - w.at[a]), p = w.line[a], q = w.line[b]; return [mix(p[0], q[0], k), mix(p[1], q[1], k), Math.atan2(q[0] - p[0], q[1] - p[1])]; };
  function crowd() {
    const V = MapView.parts(), shown = V.layers.un ? V.layers.un.getLayers() : [], angry = shown.some((l) => /angry/.test(l.options.className)), stand = [...pinned.values()].filter((e) => e.name === "poi" && /\b(boss|sniperscav)\b/.test(e.mk.className)), sig = [shown.length, angry, stand.map((e) => e.w[0].toFixed(0)).join()].join("|");
    const link = () => { for (const e of pinned.values()) { const k = e.l._spot && e.l._spot.un, a = k !== undefined && S.crowd.areas[k]; e.lead = (a && a.lead) || e.stand || null; if (k !== undefined) e.in = null; } };
    if (S.crowd && S.crowd.sig === sig) return link(); if (S.crowd) { S.crowd.veil && S.crowd.veil.free(); }
    const C = S.crowd = { sig, groups: [], areas: [], veil: null }, wall = { p: [], c: [] }, places = (S.M.un ? S.M.un.areas : []).filter((a) => a.p), id = {};
    if (shown.length) places.forEach((a, i) => {
      const area = C.areas[i] = {}, floor = Geo.floorOf(S.art, a.p), home = under([S.L.place(a.p)[0], 0, S.L.place(a.p)[2]]); if (!a.o) return; const o = a.o.map((q) => { const w = S.L.place([q[0], 0, q[1]]); return [w[0], w[2]]; }), e = edgeOf(o), at = S.L.place(a.p), late = a.who.every((w) => w.k === "squad"); let run = 0;
      o.forEach((p, j) => { const q = o[(j + 1) % o.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.round(l / 5)); for (let s = 0; s < n; s++) { const A = [mix(p[0], q[0], s / n), mix(p[1], q[1], s / n)], B = [mix(p[0], q[0], (s + 1) / n), mix(p[1], q[1], (s + 1) / n)], ya = S.L.H(...A), yb = S.L.H(...B), ra = run, rb = run += l / n; for (const [w, y, r, v] of [[A, ya, ra, 0], [B, yb, rb, 0], [B, yb, rb, 1], [A, ya, ra, 0], [B, yb, rb, 1], [A, ya, ra, 1]]) { wall.p.push(w[0], y, w[1], v); wall.c.push(...(angry ? RED : BLUE), late ? -r - 1 : r); } } });
      a.who.forEach((w, j) => { for (let x = 0; x < Math.min(3, w.x || 1); x++) { const n = Math.min(8, w.size[1]), turn = hash3(i * 7 + j * 3 + x, a.p[0]) * TAU, g = { k: w.k, n, kind: angry ? 1 : 0, faint: w.k === "squad" ? 0.55 : 1, men: [], id: C.groups.length }; C.groups.push(g); area.lead = area.lead || g; if (home && floor >= 0 && w.k !== "patrol" && !x) { g.in = home; g.f = floor; g.y = a.p[1]; }
        if (w.k === "patrol") { g.o = o; g.turn = turn + x * 2.1; g.reach = 0.62; area.lead = g; }
        const c = w.k === "patrol" || (w.k === "squad" && a.who.length > 1) || x ? (() => { for (const f of [0.35, 0.5, 0.2, 0.7]) for (let t = 0; t < 6; t++) { const b = turn + t, r = e.far(b) * f, p = [e.c[0] + Math.sin(b) * r, e.c[1] + Math.cos(b) * r]; if (free(...p)) return p; } return [at[0], at[2]]; })() : [at[0], at[2]];
        for (let m = 0; m < n; m++) { let p = c, face = turn; if (w.k === "guards") { for (let t = 0; t < 8; t++) { const b = turn + (m + t * 0.37) / n * TAU, r = 4.5 + hash3(m, i) * 4 + t; p = [c[0] + Math.sin(b) * r, c[1] + Math.cos(b) * r]; face = b; if (free(...p)) break; } } else if (w.k === "snipers") { p = [c[0] + (m - (n - 1) / 2) * 2.4 * Math.cos(turn), c[1] - (m - (n - 1) / 2) * 2.4 * Math.sin(turn)]; } else { const u = (m % 2 - 0.5) * 2.2, v = -Math.floor(m / 2) * 2.4; p = [c[0] + u * Math.cos(turn) + v * Math.sin(turn), c[1] - u * Math.sin(turn) + v * Math.cos(turn)]; } g.men.push({ x: p[0], z: p[1], a: face, r: hash3(m * 3.3, i + j) }); }
      } });
    });
    for (const e of stand) { const boss = /boss/.test(e.mk.className), a = hash3(e.w[0], e.w[2]) * TAU; C.groups.push(e.stand = { k: boss ? "boss" : "snipers", n: 1, kind: boss ? 2 : 3, faint: 1, y: e.y0, in: e.in, f: e.f, men: [{ x: e.w[0], z: e.w[2], a, r: 0.4 }], id: C.groups.length }); }
    if (wall.p.length) C.veil = mesh([[0, wall.p, 4], [1, wall.c, 4]]);
    if (!S.men && C.groups.length && kept3) kept3.then((a) => { if (!S || S.crowd !== C || S.men) return; S.men = { man: troop(bodies(a.man), 160), kneel: troop(bodies(a.kneel), 60) }; draw(); });
    link(); // work the walking rounds out one at a time, so nothing stutters
    const s = S, next = () => { const g = C.groups.find((q) => q.o); if (S !== s || s.crowd !== C) return; if (!g) { C.moving = C.groups.some((q) => q.way); stir(); return; } g.way = beat(g.o, g.turn, g.reach); g.o = null; setTimeout(next, 20); }; setTimeout(next, 60);
  }
  const hash3 = (a, b) => { const v = Math.sin(a * 91.7 + b * 47.3) * 43758.5453; return v - Math.floor(v); };
  // Where everyone is right now. They're drawn larger from far away, so you can always spot them.
  function muster(t) {
    const C = S.crowd, T = S.men; if (!C || !T || !T.man || !T.kneel) return 0; const A = S.apart, tall = A ? 1 : Math.max(1, cam.dist * 0.0145); T.man.count = T.kneel.count = 0;
    for (const g of C.groups) {
      const tray = A && g.in && g.in === A.h ? A.trays.find((q) => q.f === g.f) : null; g.hide = !!(tray && A.solo !== null && A.solo !== g.f); if (g.hide) continue;
      const T1 = g.k === "snipers" ? T.kneel : T.man, big = tall * (g.kind === 2 ? 1.15 : 1), mid = g.way || g.n < 2 ? null : g.men.reduce((s, q) => [s[0] + q.x / g.n, s[1] + q.z / g.n], [0, 0]), wide = mid && Math.max(1.2, ...g.men.map((q) => Math.hypot(q.x - mid[0], q.z - mid[1]))), gap = mid ? Math.max(1, tall * 0.13 * (g.n + 2) / wide) : Math.max(1, tall * 0.24); let hx = 0, hz = 0, hy = -1e9;
      g.men.forEach((m, i) => {
        if (T1.count >= T1.most) return; let x = m.x, z = m.z, a = m.a, ph = 0, go = 0;
        if (g.way) { const d = t * 1.5 + g.id * 31 - Math.floor(i / 2) * 2.6 * gap, q = along(g.way, d), side = ((i % 2) - 0.5) * 1.9 * gap; x = q[0] + Math.cos(q[2]) * side; z = q[1] - Math.sin(q[2]) * side; a = q[2]; go = 1; ph = d * 4.1 / Math.max(1, tall * 0.55) + (i % 2) * 2.6; }
        else { if (mid) { x = mid[0] + (x - mid[0]) * gap; z = mid[1] + (z - mid[1]) * gap; } a += Math.sin(t * 0.23 + m.r * 9) * 0.5; }
        const y = tray ? lifted(A, tray) + 0.03 : g.y !== undefined ? Math.max(g.y, S.L.H(x, z)) : S.L.H(x, z); T1.d.set([x, y, z, a, big, ph, go, g.kind + (g.faint < 1 ? 0.5 : 0)], T1.count++ * 8); hx += x / g.men.length; hz += z / g.men.length; hy = Math.max(hy, y);
      });
      g.at = [hx, hy + 1.95 * big, hz];
    }
    for (const q of [T.man, T.kneel]) if (q.count) { gl.bindBuffer(gl.ARRAY_BUFFER, q.at); gl.bufferSubData(gl.ARRAY_BUFFER, 0, q.d.subarray(0, q.count * 8)); }
    return T.man.count + T.kneel.count;
  }
  function people(n, D, t) {
    const C = S.crowd; if (!C) return; gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (C.veil) { const u = use("veil", n); tex(u.uDepth, 1, D.depth); gl.uniform2f(u.uHigh, clamp(cam.dist * 0.034, 3.5, 34), t); paint(C.veil); }
    if (!muster(t)) return; const T = S.men;
    for (const q of [T.man, T.kneel]) if (q.count) { const u = use("ring", n); tex(u.uDepth, 1, D.depth); gl.bindVertexArray(q.v); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, q.count); }
    gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    for (const q of [T.man, T.kneel]) if (q.count) { const u = use("man", n); tex(u.uDepth, 1, D.depth); gl.bindVertexArray(q.v); gl.drawArraysInstanced(gl.TRIANGLES, 0, q.n, q.count); }
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
  }
  /* Walking soldiers and the arrows on your route move over the finished picture, which isn't drawn again. It all stands still
     when nobody has touched the page for a minute, when the page is hidden, and in a raid while the game has the screen. */
  let pulse = 0, beatAt = 0, touched = 0, clock = 0, clockAt = 0;
  const lively = () => !!S && !calm() && !document.hidden && !busy() && performance.now() - touched < 60000 && !!((S.crowd && S.crowd.moving) || S.paths);
  function stir() { if (!pulse && lively()) { clockAt = 0; pulse = requestAnimationFrame(tick3); } }
  function tick3(now) { pulse = 0; if (!lively()) return; if (clockAt) clock += Math.min(0.1, (now - clockAt) / 1000); clockAt = now; if (now - beatAt > 31 && !due && !flight && !develop && S.dark) { beatAt = now; show(); placeLeads(S.n); } pulse = requestAnimationFrame(tick3); }
  for (const k of ["pointermove", "pointerdown", "keydown", "wheel", "focus"]) addEventListener(k, () => { touched = performance.now(); if (S) stir(); }, { passive: true });
  document.addEventListener("visibilitychange", () => { if (S) stir(); });
  function placeLeads(n) { for (const e of S.order || []) if (e.lead && e.lead.at && !e.el.hidden) { e.w = e.lead.at; const p = project(n, e.w); if (p) e.el.style.transform = `translate(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px)`; } }
  // Posts from the ground up (or down) to anything that isn't on the ground floor.
  function posts() {
    if (S.posts) S.posts.free(); S.posts = null; if (S.apart || S.L.indoor) return; const p = [], c = [];
    for (const e of S.order) { const col = e.name === "quests" || e.name === "route" ? MINE : e.name === "exits" ? [0.5, 0.88, 0.42] : null; if (!col) continue; const g = S.L.H(e.w[0], e.w[2]), y = e.y0; if (Math.abs(y - g) < 2) continue; for (const [s, v] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) { p.push(e.w[0], v ? y : g, e.w[2], s); c.push(...col, Math.abs(y - g) * v); } }
    if (p.length) S.posts = mesh([[0, p, 4], [1, c, 4]]);
  }

  // --- sharper photo around what you're looking at, fetched once you stop moving
  let nearSoon = 0;
  function sharpen() {
    clearTimeout(nearSoon);
    if (!S || S.L.plain || !S.art.tiles) return;
    nearSoon = setTimeout(async () => {
      const s = S; if (!s) return;
      const most = small() ? 1024 : 2048, span = cam.dist * 1.5, q = Land.lens(s.art), z = Math.min(s.art.maxZoom, Math.round(Math.log2(most / span / q.s))), k = q.s * 2 ** z, side = most / k;
      if (k < s.k * 1.25) { if (s.near) { gl.deleteTexture(s.near.t); s.near = null; draw(); } return; }
      const lean = side * 0.16 * Math.cos(cam.tilt), x = Math.round((cam.x - side / 2 - Math.sin(cam.yaw) * lean) / (side / 6)) * (side / 6), y = Math.round((cam.z - side / 2 - Math.cos(cam.yaw) * lean) / (side / 6)) * (side / 6), key = [z, x.toFixed(1), y.toFixed(1)].join();
      if (s.near && s.near.key === key) return;
      const c = canvas(most, most), r = { x, z: y, w: side, d: side };
      s.nearKey = key; if (!await Land.photo(s.art, s.art.tiles, r, c, z) || S !== s || s.nearKey !== key) return;
      if (s.near) gl.deleteTexture(s.near.t);
      s.near = { key, t: texture(c), r }; draw();
    }, 260);
  }

  // --- everything the flat map shows, lifted into 3D
  const pinned = new Map(), RANK = { me: 0, mates: 0, pings: 0, door: 0, route: 1, ruler: 1, drill: 1, quests: 2, exits: 3, unmk: 4, hot: 4, poi: 5, names: 6 };
  const rgb = (s) => { const m = /rgba?\(([\d.]+), ([\d.]+), ([\d.]+)/.exec(s); return m ? [m[1] / 255, m[2] / 255, m[3] / 255] : [1, 1, 1]; };
  function gather() {
    const V = MapView.parts(), L = S.L, keep = new Set(), dots = [], lines = [], fills = [];
    const back = (q) => { const [x, z] = [q.lng, -q.lat]; return [x, z]; };
    const walkIn = (grp, name) => grp.eachLayer((l) => {
      if (l instanceof window.L.Marker) pin(l, name);
      else if (l instanceof window.L.Circle || l instanceof window.L.Polygon) fills.push(l);
      else if (l instanceof window.L.CircleMarker) { const p = l._spot; if (p) { const w = L.place(p); const y = (p[1] || L.H(w[0], w[2])) + 0.6; dots.push({ l, p: [w[0], y, w[2]], y0: y, in: under(w), f: p[1] ? Geo.floorOf(S.art, p) : -1, r: l.options.radius, c: l.options.fillColor }); } }
      else if (l instanceof window.L.Polyline) lines.push(l);
    });
    function pin(l, name) {
      const o = l._spot; if (!o) return;
      const w = L.place(o.p), flat = o.p.length < 3 || (o.p[1] === 0 && name !== "quests"), y = name === "names" ? Math.max(L.H(w[0], w[2]) + 7, roofAt(w)) : flat ? L.H(w[0], w[2]) : L.blank || L.indoor ? o.p[1] : Math.max(o.p[1], L.storeys.length ? -1e9 : L.H(w[0], w[2]));
      const key = [name, o.cls, o.html, w.map((v) => v.toFixed(1))].join("|"); if (keep.has(key)) return; keep.add(key);
      let e = pinned.get(key);
      if (!e) {
        const el = document.createElement("div"), stem = !["names", "me", "mates", "ruler"].includes(name); el.className = "pin3" + (stem ? " stem" : "") + " in-" + name;
        el.innerHTML = `<div class="mk ${o.cls}">${o.html}</div>`; pinBox.append(el);
        const mk = el.firstChild; e = { el, mk, name, w: [w[0], y, w[2]], y0: y, in: name === "names" ? null : under(w), f: flat ? -1 : Geo.floorOf(S.art, o.p), rank: RANK[name] ?? 5 };
        if (name === "names") { const s = mk.querySelector("span"); s.style.top = "0"; s.style.transform = "translate(-50%,-50%)"; s.style.fontSize = clamp(parseFloat(s.style.fontSize) * 0.78, 11, 16) + "px"; }
        if (o.click) { mk.tabIndex = 0; mk.setAttribute("role", "button"); mk.setAttribute("aria-label", o.alt || mk.textContent.trim() || "Marker"); mk.addEventListener("click", (ev) => { ev.stopPropagation(); hideTip(); e.l.fire("click", { originalEvent: ev }); }); mk.addEventListener("keydown", (ev) => { if (ev.key === "Enter") mk.click(); }); }
        if (o.tip) { mk.addEventListener("pointerenter", () => showTip(e.l._spot.tip, e)); mk.addEventListener("pointerleave", hideTip); }
        const i = mk.querySelector("i"); e.label = i; e.wide = i ? i.offsetWidth + 14 : 0; if (name === "names") { const s = mk.querySelector("span"); e.wide = s.offsetWidth; e.high = s.offsetHeight; }
        pinned.set(key, e);
      }
      e.l = l; e.z = o.z || 0; if (/chosen|\bme\b/.test(o.cls)) e.rank = 0.5;
    }
    for (const [name, grp] of Object.entries(V.layers)) if (grp && grp.eachLayer && !["art", "grid", "canvas", "heat"].includes(name)) walkIn(grp, name);
    for (const [k, e] of pinned) if (!keep.has(k)) { e.el.remove(); pinned.delete(k); }
    S.order = [...pinned.values()].sort((a, b) => a.rank - b.rank || b.z - a.z);

    S.spots = dots; dotMesh(); if (S.apart) tags();

    // Lines follow the ground; the ones that tell you where to go also find a way round things.
    S.lines = lines.filter((l) => !/under/.test(l.options.className || "")).map((l) => ({ cls: l.options.className || "", col: rgb(getComputedStyle(l._path || l.getElement() || host).stroke), legs: l.options.legs, pts: l.getLatLngs().flat(3).map(back) })); lay();

    // Zones and loot heat are painted straight onto the ground.
    const heat = []; V.layers.heat && V.layers.heat.eachLayer((l) => heat.push(l));
    const sig = fills.map((l) => window.L.stamp(l) + (l.options.className || "")).join() + heat.map((l) => window.L.stamp(l)).join();
    if (sig !== S.over.sig || !S.over.t) paintOver(fills, heat, sig);
    crowd(); posts(); stir();
  }
  const roofAt = (w) => { let y = -1e9; for (const s of S.L.houses) if (Math.hypot(s.cx - w[0], s.cz - w[2]) < s.reach) y = Math.max(y, s.base + s.tall + 5); return y; };
  function route(a, b) { const k = [...a, ...b].map((v) => v.toFixed(0)).join(); let r = S.ways.get(k); if (!r) { r = Land.way(S.L.walk, a, b); S.ways.set(k, r); if (S.ways.size > 60) S.ways.delete(S.ways.keys().next().value); } return r; }
  function lay() {
    const L = S.L, strip = { p: [], c: [], t: [] };
    for (const { cls, col, legs, pts } of S.lines || []) {
      const guide = /^(route|lead)$/.test(cls);
      if (legs) { for (const [a, b] of legs) { const w = Paths.leg(a, b); if (w && w.parts.length) course(strip, w, col); else { const p = L.place(a), q = L.place(b), u = [p[0], p[2]], v = [q[0], q[2]]; ribbon(strip, L.walk ? route(u, v) : [u, v], col, 1); } } continue; }
      let line = [pts[0]]; for (let i = 1; i < pts.length; i++) line = line.concat((guide && L.walk ? route(pts[i - 1], pts[i]) : [pts[i - 1], pts[i]]).slice(1));
      ribbon(strip, line, col, guide ? 1 : 0.35);
    }
    if (S.paths) S.paths.free(); S.paths = strip.p.length ? mesh([[0, strip.p, 3], [1, strip.c, 4], [2, strip.t, 4]]) : null;
  }
  // A way that goes indoors: each part lies on its own floor, and only the floor you're looking at shows its part.
  function course(strip, w, col) {
    const a = S.apart, ys = w.parts.map((p) => {
      if (p.out) return S.sunk && a && isDen(a.h) ? null : "ground"; if (p.h.den !== undefined) { const q = a && isDen(a.h) && a.solo === p.f && onFloor(); return q ? q.y : null; }
      if (a && a.h === p.h) { if (a.solo !== null) { const q = p.f === a.solo && onFloor(); return q ? q.y : null; } const q = a.t === 1 && a.trays.find((t) => t.f === p.f); return q ? lifted(a, q) : null; }
      if (S.sunk) return null; if (S.floor >= 0) return p.f === S.floor ? (x, z) => { let y = -1e9; for (const q of S.L.storeys[p.f]) if (q.y > y && x >= q.r.x && z >= q.r.z && x <= q.r.x + q.r.w && z <= q.r.z + q.r.d) y = q.y; return (y > -1e8 ? y : p.h.stack.find((q) => q.f === p.f).y) + 0.2; } : null; // lying on the floor that's showing
      const t = (p.h.ready && p.h.ready.get(p.f)) || p.h.stack.find((q) => q.f === p.f); return t ? t.y : null;
    });
    w.parts.forEach((p, i) => {
      const y = ys[i]; if (y === null) return; if (p.out) return ribbon(strip, p.pts, col, 1);
      ribbon(strip, p.pts, col, 0.7, typeof y === "function" ? y : p.f === -1 && !p.h.whole ? (x, z) => { const m = Paths.at(p.g, x, z); return m >= 0 && p.g.t[m] === 4 ? S.L.H(x, z) : y; } : () => y);
    });
    if (a && a.solo === null && a.t === 1) w.hops.forEach((h, i) => { const p = ys[i], q = ys[i + 1]; if (!h || typeof p !== "number" || typeof q !== "number") return; const e = w.parts[i].pts[w.parts[i].pts.length - 1], f = w.parts[i + 1].pts[0]; ribbon(strip, [[...e, p], [...f, q]], col, 0.7, 1); }); // lifted apart, the stairs join the floors up
  }
  function ribbon(o, line, col, solid, level) {
    const pts = []; line.forEach((p, i) => { const q = line[i + 1]; pts.push(p); if (!q || level === 1) return; const n = Math.floor(Math.hypot(q[0] - p[0], q[1] - p[1]) / (level ? 1 : 3)); for (let k = 1; k <= n; k++) pts.push([mix(p[0], q[0], k / (n + 1)), mix(p[1], q[1], k / (n + 1))]); });
    let run = 0, last = null; const lift = level ? 0.22 : S.L.indoor ? 0.35 : 0.55;
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n = level === 1 ? [Math.cos(cam.yaw), -Math.sin(cam.yaw)] : [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; if (i) run += Math.hypot(p[0] - a[0], p[1] - a[1], level === 1 ? p[2] - a[2] : 0);
      const e = level ? [p[0], (level === 1 ? p[2] : level(p[0], p[1])) + lift, p[1]] : [p[0], Math.max(...[0, 1.2, -1.2].map((s) => S.L.H(p[0] + n[0] * s, p[1] + n[1] * s))) + lift, p[1]];
      if (last) for (const [q, s] of [[last, 1], [last, -1], [{ e, run, n }, 1], [{ e, run, n }, 1], [last, -1], [{ e, run, n }, -1]]) { o.p.push(...q.e); o.c.push(...col, solid); o.t.push(q.run, s, q.n[0] * s, q.n[1] * s); }
      last = { e, run, n };
    });
  }
  function paintOver(fills, heat, sig) {
    const { c } = S.over, box = S.L.box, k = c.width / box.w, g = c.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.globalAlpha = 1;
    if (S.L.blank) { g.strokeStyle = "rgba(200,205,180,.16)"; g.lineWidth = 1; const n = MapView.grid * k; for (let x = 0; x < c.width; x += n) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, c.height); g.stroke(); } for (let y = 0; y < c.height; y += n) { g.beginPath(); g.moveTo(0, y); g.lineTo(c.width, y); g.stroke(); } }
    for (const l of heat) { const i = l.getElement(); if (!i) continue; if (!i.complete || !i.naturalWidth) { i.addEventListener("load", () => { if (S) { S.over.sig = ""; seen = -1; follow(); } }, { once: true }); continue; } const b = l.getBounds(); g.globalAlpha = 0.85; g.drawImage(i, (b.getWest() - box.x) * k, (-b.getNorth() - box.z) * k, (b.getEast() - b.getWest()) * k, (b.getNorth() - b.getSouth()) * k); g.globalAlpha = 1; }
    for (const l of fills) {
      const s = getComputedStyle(l._path || host); g.beginPath();
      if (l instanceof window.L.Circle) { const q = l.getLatLng(); g.arc((q.lng - box.x) * k, (-q.lat - box.z) * k, l.getRadius() * k, 0, 7); } else { l.getLatLngs().flat(2).forEach((q, i) => g[i ? "lineTo" : "moveTo"]((q.lng - box.x) * k, (-q.lat - box.z) * k)); g.closePath(); }
      const un = /\bun\b/.test(l.options.className);
      if (s.fill !== "none") { g.globalAlpha = un ? 0.13 : (+s.fillOpacity || 0) * 0.9; g.fillStyle = s.fill; g.fill(); }
      if (s.stroke !== "none" && !un) { g.globalAlpha = (+s.strokeOpacity || 1) * 0.9; g.strokeStyle = s.stroke; g.lineWidth = Math.max(1.5, k * 0.9); g.setLineDash(s.strokeDasharray === "none" ? [] : s.strokeDasharray.split(/[ ,]+/).map((v) => parseFloat(v) * Math.max(0.5, k * 0.5))); g.stroke(); g.setLineDash([]); }
      g.globalAlpha = 1;
    }
    if (S.over.t) gl.deleteTexture(S.over.t); S.over.t = texture(c); S.over.sig = sig;
  }

  // --- camera
  const dpr = () => Math.min(devicePixelRatio || 1, 1.75);
  function size() { if (!cv) return; const w = host.clientWidth, h = host.clientHeight, k = dpr(); if (cv.width !== Math.round(w * k) || cv.height !== Math.round(h * k)) { cv.width = Math.round(w * k); cv.height = Math.round(h * k); } }
  const room = () => MapView.parts().room();
  function eyeOf(c) { const h = Math.cos(c.tilt) * c.dist; return [c.x + Math.sin(c.yaw) * h, c.y + Math.sin(c.tilt) * c.dist, c.z + Math.cos(c.yaw) * h]; }
  function lens(c = cam) {
    const W = host.clientWidth || 1, H = host.clientHeight || 1, r = room(), sx = (r.paddingTopLeft[0] - r.paddingBottomRight[0]) / W, sy = (r.paddingBottomRight[1] - r.paddingTopLeft[1]) / H, e = eyeOf(c), t = Math.tan(FOV / 2), as = W / H;
    if (S && c === cam) e[1] = Math.max(e[1], S.L.H(e[0], e[2]) + 1.7);
    let f = [c.x - e[0], c.y - e[1], c.z - e[2]]; const l = Math.hypot(...f); f = f.map((v) => v / l);
    const R = [Math.cos(c.yaw), 0, -Math.sin(c.yaw)], U = [R[1] * f[2] - R[2] * f[1], R[2] * f[0] - R[0] * f[2], R[0] * f[1] - R[1] * f[0]];
    const near = clamp(c.dist * 0.02, 0.4, 8), far = c.dist * 6 + 3000, a = 1 / (t * as), b = 1 / t, q = (far + near) / (near - far), d = 2 * far * near / (near - far), dot = (p) => -(p[0] * e[0] + p[1] * e[1] + p[2] * e[2]);
    const v = [[R[0], R[1], R[2], dot(R)], [U[0], U[1], U[2], dot(U)], [-f[0], -f[1], -f[2], -dot(f)]];
    const row = [v[0].map((n, i) => a * n - sx * v[2][i]), v[1].map((n, i) => b * n - sy * v[2][i]), v[2].map((n, i) => q * n + (i === 3 ? d : 0)), v[2].map((n) => -n)];
    const m = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) m[j * 4 + i] = row[i][j];
    return { m, e, f, R, U, t, as, sx, sy, W, H, row, a, b, q, d };
  }
  const project = (n, p) => { const c = n.row.map((r) => r[0] * p[0] + r[1] * p[1] + r[2] * p[2] + r[3]); return c[3] <= 0.05 ? null : [(c[0] / c[3] + 1) / 2 * n.W, (1 - c[1] / c[3]) / 2 * n.H, c[3]]; };
  function ray(n, x, y) { const a = ((2 * x / n.W - 1) - n.sx) * n.t * n.as, b = ((1 - 2 * y / n.H) - n.sy) * n.t, d = [0, 1, 2].map((i) => n.f[i] + n.R[i] * a + n.U[i] * b), l = Math.hypot(...d); return d.map((v) => v / l); }
  // Where a spot on screen meets the ground.
  function touch(x, y, level) {
    const n = lens(), d = ray(n, x, y), e = n.e;
    if (level === undefined && S.apart && (S.apart.t > 0.5 || S.apart.solo !== null) && d[1] < -0.02) for (const q of [...S.apart.trays].reverse()) { if (S.apart.solo !== null && q.f !== S.apart.solo) continue; const y2 = lifted(S.apart, q), t = (y2 - e[1]) / d[1], p = [e[0] + d[0] * t, y2, e[2] + d[2] * t]; if (t > 0 && Land.within(S.apart.h.r, p[0], p[2])) { p.tray = q; return p; } }
    if (level !== undefined) { if (d[1] > -0.02) return null; const t = (level - e[1]) / d[1]; return t > 0 && t < cam.dist * 8 ? [e[0] + d[0] * t, level, e[2] + d[2] * t] : null; }
    let t = 0, last = 0; const far = cam.dist * 6 + 500;
    for (let i = 0; i < 400 && t < far; i++) { const p = [e[0] + d[0] * t, e[1] + d[1] * t, e[2] + d[2] * t], g = p[1] - S.L.H(p[0], p[2]); if (g < 0) { let a = last, b = t; for (let k = 0; k < 14; k++) { const m = (a + b) / 2; if (e[1] + d[1] * m < S.L.H(e[0] + d[0] * m, e[2] + d[2] * m)) b = m; else a = m; } return [e[0] + d[0] * b, e[1] + d[1] * b, e[2] + d[2] * b]; } last = t; t += Math.max(0.4, g * 0.45); }
    return null;
  }
  const spot = ([x, z]) => ({ x, z, y: S.L.H(x, z) });
  function hold() { // keep the view over the map and out of the ground
    const b = S.L.box, all = Math.max(b.w, b.d);
    cam.x = clamp(cam.x, b.x, b.x + b.w); cam.z = clamp(cam.z, b.z, b.z + b.d); cam.dist = clamp(cam.dist, 9, all * 2.6); cam.tilt = clamp(cam.tilt, 0.09, 1.54);
  }
  function home() {
    const b = S.L.box, y = S.L.H(b.x + b.w / 2, b.z + b.d / 2), c = { x: b.x + b.w / 2, y, z: b.z + b.d / 2, yaw: 0, tilt: small() ? 1.05 : 0.88 }, r = room(), W = host.clientWidth, H = host.clientHeight;
    let lo = 20, hi = Math.max(b.w, b.d) * 5;
    for (let i = 0; i < 22; i++) { const d = (lo + hi) / 2, n = lens({ ...c, dist: d }), ok = [[0, 0], [1, 0], [0, 1], [1, 1]].every(([u, v]) => { const p = project(n, [b.x + b.w * u, y, b.z + b.d * v]); return p && p[0] > r.paddingTopLeft[0] - 24 && p[0] < W - r.paddingBottomRight[0] + 24 && p[1] > 4 && p[1] < H - 4; }); if (ok) hi = d; else lo = d; }
    return { ...c, dist: hi };
  }
  let bound = null;
  function fly(to, ms = 650) {
    if (flight) to = { ...bound, ...to }; // still on the way somewhere: whatever this move leaves out, that one finishes
    bound = to; cancelAnimationFrame(flight); flight = 0; if (!S) return;
    const a = { ...cam }, turn = to.yaw === undefined ? 0 : ((to.yaw - a.yaw + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI, set1 = (t) => { for (const k of ["x", "y", "z", "tilt"]) if (to[k] !== undefined) cam[k] = mix(a[k], to[k], t); if (to.dist) cam.dist = Math.exp(mix(Math.log(a.dist), Math.log(to.dist), t)); cam.yaw = a.yaw + turn * t; hold(); draw(); };
    if (calm() || !ms) return set1(1);
    const t0 = performance.now(), go = (now) => { const t = clamp((now - t0) / ms, 0, 1); set1(ease(t)); flight = t < 1 && S ? requestAnimationFrame(go) : 0; };
    flight = requestAnimationFrame(go);
  }
  function focus(points, opts = {}) {
    if (!S || !points.length) return;
    const w = points.map(S.L.place), roof = under([w[0][0], 0, w[0][2]]);
    // Everything asked for is in one building with floors: open it up instead of looking at its roof.
    if (can(roof) && !opts.out && w.every((q) => under([q[0], 0, q[2]]) === roof) && (points.some((p) => p.length > 2 && p[1] && Geo.floorOf(S.art, p) >= 0) || (S.apart && S.apart.h === roof))) { const f = Geo.floorOf(S.art, points[0]), one = points.every((p) => Geo.floorOf(S.art, p) === f), x = w.reduce((q, p) => q + p[0], 0) / w.length, z = w.reduce((q, p) => q + p[2], 0) / w.length, r = Math.max(...w.map((p) => Math.hypot(p[0] - x, p[2] - z))); return void enter(roof, one ? f : null, one ? { to: { x, z, dist: clamp(r * 3.4, 34, reachIn(roof)), tilt: clamp(cam.tilt, 0.85, 1.1) } } : {}); }
    if (S.apart) { fold(true); set({ apart: null }); }
    const xs = w.map((p) => p[0]), zs = w.map((p) => p[2]), x = (Math.min(...xs) + Math.max(...xs)) / 2, z = (Math.min(...zs) + Math.max(...zs)) / 2, r = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2;
    const known = w.map((p) => p[1]).filter((y) => y), one = points.length === 1, g = S.L.H(x, z);
    fly({ x, z, y: one && known.length ? Math.max(g, known[0]) : g, dist: clamp(r * 3.4, S.L.indoor ? 34 : 88, home().dist) * 1.5 ** (opts.out || 0), tilt: clamp(cam.tilt, 0.7, 1.05) }, opts.quick ? 450 : 750);
  }
  // Slides over to a spot that's off screen, at the same distance and angle.
  function keep(p) {
    if (!S) return;
    const w = S.L.place(p), g = S.L.H(w[0], w[2]), y = w[1] ? Math.max(g, w[1]) : g, n = lens(flight ? { ...cam, ...bound } : cam), at = project(n, [w[0], y, w[2]]);
    if (!at || !MapView.clear(at[0], at[1], n.W, n.H)) fly({ x: w[0], y, z: w[2] }, 450);
  }

  // --- one frame
  function draw() { still = 0; if (!due && S) due = requestAnimationFrame(() => { due = 0; if (S) { frame(); settle(); } }); }
  let air = [...STUDIO, 1000], low = 0; // the colour distance fades to: a dark room from above, mist when you look across
  const tex = (u, unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); if (u) gl.uniform1i(u, unit); };
  function use(k, n) {
    const p = P[k], u = p.u; gl.useProgram(p.p); if (u.uVP) gl.uniformMatrix4fv(u.uVP, false, n.m); if (u.uEye) gl.uniform3fv(u.uEye, n.e); if (u.uHaze) gl.uniform4f(u.uHaze, ...air); if (u.uAim) gl.uniform4f(u.uAim, cam.x, cam.y, cam.z, n.open);
    if (u.uNoise) gl.uniform1i(u.uNoise, 4); if (u.uLeaf) gl.uniform1i(u.uLeaf, 8); if (u.uInfo) gl.uniform1i(u.uInfo, 7);
    if (u.uMat) gl.uniform1i(u.uMat, 11); if (u.uBump) gl.uniform1i(u.uBump, 12); if (u.uLeafN) gl.uniform1i(u.uLeafN, 13);
    if (u.uSunD) gl.uniform3fv(u.uSunD, n.sun || SUN); if (u.uSkyD) gl.uniform4f(u.uSkyD, ...(n.sky || [0, 1, 0, 0]));
    if (u.uSkA) { gl.uniform1i(u.uSkA, 9); gl.uniform1i(u.uSkB, 10); if (S.skyA.m) { gl.uniformMatrix4fv(u.uSkyA, false, S.skyA.m.t); gl.uniformMatrix4fv(u.uSkyB, false, (S.skyB.m || S.skyA.m).t); gl.uniform2f(u.uSkPx, S.skyA.m.wide / S.skyA.px, (S.skyB.m || S.skyA.m).wide / S.skyB.px); } }
    if (u.uShA) { gl.uniform1i(u.uShA, 5); gl.uniform1i(u.uShB, 6); gl.uniformMatrix4fv(u.uSunA, false, S.sunA.m.t); gl.uniformMatrix4fv(u.uSunB, false, S.sunB.m.t); gl.uniform4f(u.uSh, S.sunA.m.wide / S.sunA.px, S.sunB.m.wide / S.sunB.px, S.closeUp ? 1 : 0, S.L.indoor ? 0 : 1); gl.uniform2f(u.uShPx, 1 / S.sunA.px, 1 / S.sunB.px); }
    return u;
  }
  const paint = (m, mode = gl.TRIANGLES, count) => { gl.bindVertexArray(m.v); if (count) gl.drawArraysInstanced(mode, 0, m.n, count); else gl.drawArrays(mode, 0, m.n); };
  const full = () => { gl.bindVertexArray(null); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  // Draws the land as the sun sees it, to find out what lies in shadow.
  function sunPass(map, m, n) {
    map.m = m; gl.bindFramebuffer(gl.FRAMEBUFFER, map.f); gl.viewport(0, 0, map.px, map.px); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.6, 2.5);
    const v = { ...n, m: m.m }; let u; if (!(S.sunk && S.apart)) { u = use("groundSun", v); if (u.uBox) gl.uniform4f(u.uBox, 0, 0, 1, 1); gl.bindVertexArray(S.ground.v); gl.drawElements(gl.TRIANGLES, S.ground.n, gl.UNSIGNED_INT, 0);
    if (S.solid && !(S.whole && S.apart && S.apart.solo >= 0 && Geo.floorRank(S.art.floors[S.apart.solo], S.apart.solo) < 0)) { use("solidSun", v); paint(S.solid); } } trays(v, true);
    if (!(S.sunk && S.apart)) for (const q of S.plants) { u = use("plantSun", v); gl.uniform1f(u.uStone, q.stone ? 1 : 0); paint(q.m, gl.TRIANGLES, q.n); }
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }
  // The haze has to be worked out as light, not as a screen colour.
  const rawOf = (d) => { if (!hdr) return d; const y = Math.pow(Math.min(0.985, Math.max(0, d)), 2.2), a = 2.51 - 2.43 * y, b = 0.03 - 0.59 * y; return (-b + Math.sqrt(b * b + 0.56 * a * y)) / (2.28 * a); };
  const near = (r, from, map) => sunlight([cam.x - r, cam.y - r - 30, cam.z - r], [cam.x + r, cam.y + r + 60, cam.z + r], { half: r * 1.15, px: map.px }, from);
  const whole = (from) => { const b = S.L.box; return sunlight([b.x, S.L.blockFloor, b.z], [b.x + b.w, S.top, b.z + b.d], null, from); };
  const unbind = () => { for (const i of [5, 6, 9, 10]) tex(null, i, null); }, rebind = () => { tex(null, 5, S.sunA.t); tex(null, 6, S.sunB.t); tex(null, 9, S.skyA.t); tex(null, 10, S.skyB.t); };
  function look() { // where the camera is and what it needs, before any drawing
    const n = lens(), tilt = cam.tilt; n.open = S.L.indoor ? 0 : 62 * smooth(185, 105, cam.dist) * smooth(0.26, 0.52, tilt); if (S.apart && !S.whole) n.open = Math.max(n.open, (S.apart.h.reach + 14) / 0.36 * S.apart.t);
    low = S.L.indoor ? 0 : smooth(0.62, 0.2, tilt); air = [...STUDIO.map((c, i) => rawOf(mix(c, MIST[i], low))), mix(cam.dist * 3.2 + 900, cam.dist * 1.5 + 620, low)];
    n.reach = cam.dist < 420 ? clamp(cam.dist * 0.85, 26, 300) : 0; return n;
  }
  // Draws the land, everything on it and the sky into the smooth-edged picture.
  function scene(n, D) {
    const L = S.L, b = L.box, w = cv.width, h = cv.height;
    tex(null, 4, S.noise); tex(null, 7, S.info); tex(null, 8, S.leaf); tex(null, 13, S.leafN); tex(null, 14, S.lie); gl.activeTexture(gl.TEXTURE11); gl.bindTexture(gl.TEXTURE_2D_ARRAY, S.mat); gl.activeTexture(gl.TEXTURE12); gl.bindTexture(gl.TEXTURE_2D_ARRAY, S.bump); rebind(); gl.bindFramebuffer(gl.FRAMEBUFFER, D.f); gl.viewport(0, 0, w, h);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.clearColor(air[0], air[1], air[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    let u = use("sky", n); gl.uniform3fv(u.uF, n.f); gl.uniform3fv(u.uR, n.R); gl.uniform3fv(u.uU, n.U); gl.uniform4f(u.uLens, n.sx, n.sy, 1 / n.a, 1 / n.b); gl.uniform1f(u.uLow, low); gl.depthMask(false); full(); gl.depthMask(true);
    const land = (alpha) => {
      u = use("ground", n); gl.uniform4f(u.uBox, b.x, b.z, b.w, b.d); gl.uniform1f(u.uLight, L.light); gl.uniform1f(u.uAlpha, alpha); gl.uniform1f(u.uHoles, L.indoor ? 1 : 0); tex(u.uSkin, 0, S.skin); tex(u.uOver, 1, S.over.t || S.skin); tex(u.uNear, 2, S.near ? S.near.t : S.skin); tex(u.uKind, 3, S.kind);
      gl.uniform4f(u.uNearBox, ...(S.near ? [S.near.r.x, S.near.r.z, S.near.r.w, S.near.r.d] : [0, 0, 0, 0])); gl.bindVertexArray(S.ground.v); gl.drawElements(gl.TRIANGLES, S.ground.n, gl.UNSIGNED_INT, 0);
    };
    const slabs = () => S.slabs.forEach((q) => { u = use("slab", n); tex(u.uSkin, 0, q.t); gl.uniform1f(u.uLight, q.light); paint(q.m); if (q.wall) { use("wall", n); paint(q.wall); } });
    if (S.sunk) { slabs(); trays(n); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); land(L.indoor ? 0.1 : 0.26); gl.depthMask(true); gl.disable(gl.BLEND); } else {
      if (!(S.apart && S.whole)) { land(1); if (S.wall) { use("wall", n); paint(S.wall); } } if (S.side) { use("side", n); paint(S.side); }
      if (S.solid && !(S.whole && S.apart && S.apart.solo >= 0 && Geo.floorRank(S.art.floors[S.apart.solo], S.apart.solo) < 0)) { use("solid", n); paint(S.solid); }
      slabs(); trays(n);
      gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); for (const q of S.plants) { if (q.stone) gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); u = use("plant", n); gl.uniform1f(u.uStone, q.stone ? 1 : 0); gl.uniform1f(u.uBark, q.bark); paint(q.m, gl.TRIANGLES, q.n); if (q.stone) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); }
      if (S.turf && cam.dist < 230 && n.reach) { u = use("turf", n); const R = clamp(cam.dist * 0.62, 26, 92), g = 2 * R / TURF; gl.uniform4f(u.uBox, b.x, b.z, b.w, b.d); gl.uniform4f(u.uPlot, Math.round(cam.x / g) * g, Math.round(cam.z / g) * g, g, R * smooth(230, 170, cam.dist)); gl.uniform1f(u.uLight, L.light); gl.uniform1f(u.uStep, L.step); gl.uniform1i(u.uLie, 14); tex(u.uSkin, 0, S.skin); tex(u.uKind, 3, S.kind); paint(S.turf, gl.TRIANGLES, TURF * TURF); }
      gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    }
  }
  const develops = (D, to, bits = gl.COLOR_BUFFER_BIT) => { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, D.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to); gl.blitFramebuffer(0, 0, D.w, D.h, 0, 0, D.w, D.h, bits, gl.NEAREST); };
  // The quick picture, for while things move.
  function frame() {
    if (gl.isContextLost()) return; size(); hold();
    const n = look(), L = S.L, w = cv.width, h = cv.height; S.n = n;
    unbind(); S.sunA.m = S.sunA.m || whole(SUN); S.sunB.m = S.sunB.m || S.sunA.m; S.closeUp = false;
    if (!L.indoor) {
      if (S.stale) { sunPass(S.sunA, whole(SUN), { ...n, open: 0, e: [0, 1e5, 0] }); S.stale = false; }
      if (n.reach) { sunPass(S.sunB, near(n.reach, SUN, S.sunB), n); S.closeUp = true; }
    }
    const D = darkroom(w, h); scene(n, D); develops(D, D.g); develops(D, D.g, gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
    if (!small()) { gl.bindFramebuffer(gl.FRAMEBUFFER, D.a); gl.viewport(0, 0, D.aw, D.ah); const u = use("nook", n); tex(u.uDepth, 1, D.depth); gl.uniform4f(u.uLens, n.sx, n.sy, 1 / n.a, 1 / n.b); gl.uniform2f(u.uZ, n.q, n.d); const R = clamp(cam.dist * 0.016, 0.9, 11); gl.uniform3f(u.uReach, R, R * 0.28, n.b * 0.5); full(); }
    gl.depthMask(true); show(); place(n); sharpen(); level(); nosy();
    const c = document.querySelector(".needle"); if (c) c.style.transform = `rotate(${(MapView.north() + cam.yaw * 180 / Math.PI).toFixed(1)}deg)`;
  }
  // Zoomed into a floor upstairs, the view sits at that height.
  function level() { const q = onFloor(); if (!q || flight || S.apart.t > 0) return; const y = q.y + 0.9; if (Math.abs(cam.y - y) < 0.03) { cam.y = y; return; } cam.y = mix(cam.y, y, calm() ? 1 : 0.22); draw(); }
  // Puts the picture on the page, with the lines and dots on top.
  function show() {
    if (gl.isContextLost()) return; const D = S.dark, n = S.n, k = still / Math.max(1, goal()), got = still ? smooth(0, 0.3, k) : 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, D.w, D.h); gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.BLEND);
    let u = use("show", n); tex(u.uPic, 0, D.pic); tex(u.uDepth, 1, D.depth); tex(u.uNook, 2, D.nook); tex(u.uSum, 3, still ? D.sum : D.pic); gl.uniform2f(u.uMix, got, small() ? 0 : mix(1, 0.42, got)); full();
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (S.paths) { u = use("path", n); tex(u.uDepth, 1, D.depth); gl.uniform3f(u.uFade, mix(0.34, 0.8, smooth(300, 900, cam.dist)), 0.97, clock); gl.uniform1f(u.uPx, 2 * Math.tan(FOV / 2) / n.H); paint(S.paths); } if (S.posts) { u = use("post", n); gl.uniform3fv(u.uR, n.R); paint(S.posts); } people(n, D, clock); // seen faintly through walls, clearly in the open
    gl.disable(gl.BLEND);
    if (S.dots) { use("dot", n); paint(S.dots, gl.POINTS); }
    gl.bindVertexArray(null); gl.depthMask(true);
  }

  /* Once the view stops, the picture is built up again from many: each with the sun moved a hair and light from one more
     piece of sky. Their average has soft shade, true corners and smooth edges, and then nothing is drawn until you move. */
  const busy = () => !!(state.live && state.live.raid) && !document.hasFocus(), goal = () => (small() ? 24 : busy() ? 32 : 72);
  const spread = (i, b) => { let f = 1, r = 0; for (i++; i; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r; };
  let pace = 2, wasAt = 0;
  function settle() { clearTimeout(later); cancelAnimationFrame(develop); develop = 0; if (hdr && S && !S.L.indoor && (!S.sunk || S.apart)) later = setTimeout(() => { wasAt = 0; expose(performance.now()); }, busy() ? 500 : 90); }
  function expose(now) {
    develop = 0; if (!S || due || flight || held.size || still >= goal() || document.hidden) return;
    if (wasAt) pace = busy() ? 1 : clamp(now - wasAt > 30 ? pace - 1 : now - wasAt < 19 ? pace + 1 : pace, 1, 6); wasAt = now;
    const D = S.dark; for (let i = 0; i < pace && still < goal(); i++) { gather1(D, still); still++; }
    show(); if (still < goal()) { if (busy()) later = setTimeout(() => expose(performance.now()), 60); else develop = requestAnimationFrame(expose); }
  }
  function gather1(D, i) {
    const a = spread(i, 2), b = spread(i, 3), n = look(), t = Math.sqrt(a) * 0.017, g = b * 6.2832, sx = unit(cross(SUN, [0, 1, 0])), sy = cross(sx, SUN);
    n.sun = unit(SUN.map((v, k) => v + (sx[k] * Math.cos(g) + sy[k] * Math.sin(g)) * t));
    const y = 0.07 + 0.93 * spread(i, 5), r = Math.sqrt(1 - y * y), f = spread(i, 7) * 6.2832; n.sky = [Math.cos(f) * r, y, Math.sin(f) * r, 1];
    const jx = (spread(i, 2) - 0.5) * 2 / D.w, jy = (spread(i, 3) - 0.5) * 2 / D.h; for (let j = 0; j < 4; j++) { n.m[j * 4] += jx * n.row[3][j]; n.m[j * 4 + 1] += jy * n.row[3][j]; }
    unbind(); const flat = { ...n, open: 0, e: [0, 1e5, 0] }, d = n.sky.slice(0, 3);
    if (n.reach) { sunPass(S.sunB, near(n.reach, n.sun, S.sunB), n); sunPass(S.skyB, near(n.reach, d, S.skyB), n); S.closeUp = true; } else { sunPass(S.sunA, whole(n.sun), flat); S.stale = true; S.closeUp = false; }
    sunPass(S.skyA, whole(d), flat);
    scene(n, D); develops(D, D.o); gl.bindFramebuffer(gl.FRAMEBUFFER, D.s); gl.viewport(0, 0, D.w, D.h); gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
    if (i) { gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, 1 / (i + 1)); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA); } else gl.disable(gl.BLEND);
    const u = use("copy", n); tex(u.uPic, 0, D.one); full(); gl.disable(gl.BLEND); gl.depthMask(true);
  }
  // Markers sit on top of the picture. Where they'd pile up, the less important ones step back.
  function place(n) {
    const flr = onFloor(), home = flr && S.apart.h, taken = [], pins = [], hits = (b) => taken.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]);
    for (const e of S.order || []) {
      if (e.lead && e.lead.at) { e.w = e.lead.at; e.hide = e.lead.hide; } else e.w[1] = ride(e); if (e.hide) { e.el.hidden = true; continue; }
      const at = project(n, e.w), up = e.el.classList.contains("stem") ? 26 : 0;
      if (!at || at[0] < -40 || at[1] < -20 || at[0] > n.W + 40 || at[1] > n.H + 60) { e.el.hidden = true; continue; }
      const x = at[0], y = at[1] - up;
      if (e.name === "names") { const b = [x - e.wide / 2 - 3, y - e.high / 2, x + e.wide / 2 + 3, y + e.high / 2]; if (hits(b)) { e.el.hidden = true; continue; } taken.push(b); } else {
        // Quests that land on each other become one pin with a count.
        const same = pins.find((q) => q.e.name === e.name && ["quests", "poi", "hot"].includes(e.name) && Math.hypot(q.x - x, q.y - y) < (e.name === "quests" ? 24 : 15));
        if (same) { same.more++; e.el.hidden = true; continue; }
        pins.push({ e, x, y, more: 0 });
        const tall = /\bmine\b/.test(e.mk.className); taken.push([x - 13, y - (tall ? 44 : 13), x + 13, y + 13]);
        if (e.label) { const f = /\bflip\b/.test(e.mk.className), b = f ? [x - e.wide, y - 11, x - 13, y + 11] : [x + 13, y - 11, x + e.wide, y + 11], ok = e.name === "mates" || e.name === "pings" || e.name === "door" || !hits(b); e.label.hidden = !ok; if (ok) taken.push(b); }
      }
      const at1 = home && (e.in === home || (isDen(home) && e.name !== "names")) ? (e.f === flr.f ? "this" : "other") : ""; if ((e.el.dataset.storey || "") !== at1) { if (at1) e.el.dataset.storey = at1; else delete e.el.dataset.storey; }
      e.el.hidden = false; e.el.style.transform = `translate(${x.toFixed(1)}px,${at[1].toFixed(1)}px)`; e.el.style.zIndex = 900 - Math.round(e.rank * 100) + (e.mk.matches(":hover") ? 900 : 0);
      const who = e.name === "me" ? state.me : e.name === "mates" ? e.l._spot : null;
      if (who && who.dir) { const w = S.L.turn(who.p[0] + who.dir[0] * 6, who.p[2] + who.dir[1] * 6), q = project(n, [w[0], e.w[1], w[1]]); if (q) { const r = `rotate(${(Math.atan2(q[0] - at[0], -(q[1] - at[1])) * 180 / Math.PI).toFixed(0)}deg)`; e.mk.querySelectorAll(".look,.arrow").forEach((a) => { a.style.transform = r; }); } }
    }
    placeTags(n);
    for (const q of pins) if (q.e.name === "quests") { const m = q.more ? "+" + q.more : ""; if ((q.e.mk.dataset.more || "") !== m) q.e.mk.dataset.more = m; }
  }

  // --- tooltips
  function showTip(html, e) { const n = lens(), at = project(n, e.w || e.p); if (!at || !html) return; tip.innerHTML = html; tip.hidden = false; const w = tip.offsetWidth, h = tip.offsetHeight, y = at[1] - (e.w ? 62 : 16) - h; tip.style.left = clamp(at[0] - w / 2, 6, n.W - w - 6) + "px"; tip.style.top = (y > 6 ? y : at[1] + 18) + "px"; }
  function hideTip() { if (tip) tip.hidden = true; }
  function dotAt(x, y) { if (!S || !S.spots.length) return null; const n = lens(); let best = null, far = 11; for (const d of S.spots) { const p = project(n, d.p); if (!p) continue; const l = Math.hypot(p[0] - x, p[1] - y); if (l < far) { far = l; best = d; } } return best; }

  // --- mouse, touch and keys
  function controls() {
    const live = new Map(); let mode = null, moved = 0, grab = null, two = null, over = null, peek = 0, press = 0;
    // Right-click, or hold a finger down, to point a spot out.
    const point = (at, e) => { const p = touch(...at); if (p) window.App.pointAt([p[0], p.tray ? MapView.heightOn(p[0], p[2], p.tray.f) : 0, p[2]], e.clientX, e.clientY); };
    const here = (e) => { const r = host.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const slide = (x, y) => { const p = grab && touch(x, y, grab[1]); if (p) { cam.x += grab[0] - p[0]; cam.z += grab[2] - p[2]; hold(); if (!S.apart) cam.y = mix(cam.y, S.L.H(cam.x, cam.z), 0.12); } };
    const turn = (dx, dy) => { cam.yaw -= dx * 0.0055; cam.tilt += dy * 0.0048; hold(); };
    cv.addEventListener("pointerdown", (e) => {
      if (!S) return; cancelAnimationFrame(flight); flight = 0; hideTip(); document.activeElement && document.activeElement !== document.body && document.activeElement.blur();
      cv.setPointerCapture(e.pointerId); live.set(e.pointerId, here(e)); moved = live.size > 1 ? 99 : 0;
      if (live.size === 2) { const [a, b] = [...live.values()]; two = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), a: Math.atan2(b[1] - a[1], b[0] - a[0]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; mode = "two"; return; }
      clearTimeout(press); if (e.pointerType !== "mouse") { const at = here(e); press = setTimeout(() => { if (live.size === 1 && moved <= 6) { moved = 99; point(at, e); } }, 550); }
      mode = e.button === 2 || e.button === 1 || e.ctrlKey || e.shiftKey ? "turn" : "slide"; const p = touch(...here(e)); grab = p || null; cv.classList.toggle("turning", mode === "turn"); cv.classList.toggle("sliding", mode === "slide");
    });
    cv.addEventListener("pointermove", (e) => {
      if (!S) return; const at = here(e), was = live.get(e.pointerId);
      if (!was) { if (e.pointerType === "mouse") { const d = dotAt(...at); if (d !== over) { over = d; if (d) showTip(d.l._spot.tip || (d.l.getTooltip() && d.l.getTooltip().getContent()), d); else hideTip(); cv.classList.toggle("on-dot", !!d); } clearTimeout(peek); if (!d) { cv.classList.remove("on-dot"); if (tip.dataset.house) { hideTip(); tip.dataset.house = ""; } peek = setTimeout(() => { if (!S || MapView.parts().taking() || live.size) return; const h = houseAt(...at); if (!h) return; cv.classList.add("on-dot"); tip.dataset.house = "1"; showTip(`<b>${titled(h)}</b><span>${h.stack.length} floors. Click to look inside</span>`, { w: [h.cx, h.base + h.tall, h.cz] }); }, 220); } } return; }
      live.set(e.pointerId, at); moved += Math.abs(at[0] - was[0]) + Math.abs(at[1] - was[1]);
      if (mode === "two" && live.size === 2) {
        const [a, b] = [...live.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), g = Math.atan2(b[1] - a[1], b[0] - a[0]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; let da = g - two.a; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
        cam.dist *= two.d / Math.max(20, d); cam.yaw += da; cam.tilt += (m[1] - two.m[1]) * 0.005; two = { d, a: g, m };
      } else if (mode === "turn") turn(at[0] - was[0], at[1] - was[1]);
      else if (mode === "slide" && moved > 4) slide(...at);
      hold(); draw();
    });
    const up = (e) => {
      if (!live.has(e.pointerId)) return; const at = here(e); live.delete(e.pointerId); cv.classList.remove("turning", "sliding");
      if (live.size) { mode = "slide"; grab = touch(...[...live.values()][0]); return; }
      const was = mode; mode = null; clearTimeout(press); if (e.button === 2 && e.type === "pointerup" && moved <= 6 && S) return void point(at, e);
      if (e.type === "pointercancel" || moved > 6 || was !== "slide" || !S) return;
      const d = dotAt(...at); if (d) return d.l.fire("click", { originalEvent: e, latlng: d.l.getLatLng() });
      const p = touch(...at), V = MapView.parts(); if (!V.taking()) { if (p && p.tray && S.apart.solo === null) return solo(p.tray.f, { x: p[0], z: p[2] }); if (p && p.tray) return V.tap(p[0], p[2]); const h = houseAt(...at); if (h) { hideTip(); const q = p && Land.within(h.r, p[0], p[2]) ? p : [h.cx, 0, h.cz]; return void enter(h, firstFloor(h), { to: { x: mix(h.cx, q[0], h.reach > 40 ? 1 : 0.4), z: mix(h.cz, q[2], h.reach > 40 ? 1 : 0.4), dist: reachIn(h) * 0.72, tilt: 0.95 } }); } }
      if (p) V.tap(p[0], p[2]);
    };
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    cv.addEventListener("pointerleave", () => { over = null; clearTimeout(peek); hideTip(); });
    host.oncontextmenu = (e) => e.preventDefault();
    host.onwheel = (e) => {
      if (!S || e.altKey) return; e.preventDefault(); hideTip(); cancelAnimationFrame(flight); flight = 0;
      const [x, y] = here(e), p = touch(x, y), k = Math.exp(clamp(e.deltaY * (e.deltaMode ? 30 : 1), -240, 240) * 0.0016), old = cam.dist; cam.dist *= k; hold();
      if (p) { const f = 1 - cam.dist / old; cam.x += (p[0] - cam.x) * f; cam.z += (p[2] - cam.z) * f; cam.y = S.apart ? cam.y + (p[1] - cam.y) * f * (p.tray && S.apart.solo === null ? 1 : 0) : mix(cam.y, S.L.H(cam.x, cam.z), Math.min(1, Math.abs(f) * 2)); }
      draw();
    };
    cv.addEventListener("dblclick", (e) => { const p = touch(...here(e)); if (p) fly({ x: p[0], y: p[1], z: p[2], dist: cam.dist * 0.45 }); });
  }
  const MOVE = { w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0], arrowup: [0, -1], arrowdown: [0, 1], arrowleft: [-1, 0], arrowright: [1, 0], q: "l", e: "r" };
  addEventListener("keydown", (e) => {
    const k = e.key.toLowerCase(); if (!S || !(k in MOVE) || e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
    e.preventDefault(); held.add(k); if (glide) return; cancelAnimationFrame(flight); flight = 0; let last = performance.now();
    const go = (now) => {
      if (!held.size || !S) { glide = 0; return; } const t = Math.min(0.05, (now - last) / 1000); last = now;
      for (const h of held) { const m = MOVE[h]; if (m === "l" || m === "r") cam.yaw += (m === "l" ? -1 : 1) * t * 1.5; else { const v = cam.dist * 0.7 * t, c = Math.cos(cam.yaw), s = Math.sin(cam.yaw); cam.x += (m[0] * c + m[1] * s) * v; cam.z += (-m[0] * s + m[1] * c) * v; } }
      hold(); if (!S.apart) cam.y = mix(cam.y, S.L.H(cam.x, cam.z), 0.15); draw(); glide = requestAnimationFrame(go);
    };
    glide = requestAnimationFrame(go);
  });
  addEventListener("keyup", (e) => held.delete(e.key.toLowerCase())); addEventListener("blur", () => held.clear());

  window.Deep = {
    follow, focus, keep, solo, fold, enter, storeys: () => (S && S.apart && !isDen(S.apart.h) ? S.apart.h.stack.concat(S.apart.h.below || []).map((q) => q.f) : null), mine: () => (S && S.apart ? myFloor(S.apart.h) : null), holds: (p) => !S || !S.apart || S.apart.h.whole || under(S.L.place(p)) === S.apart.h, unfold: () => S && enter(S.apart ? S.apart.h : nearestHouse()), get on() { return !!S; }, get cam() { return cam; }, get scene() { return S; }, view: (c) => { cancelAnimationFrame(flight); flight = 0; Object.assign(cam, c); hold(); draw(); }, done: () => !!S && !due && !flight && (!hdr || S.L.indoor || still >= goal()),
    zoom: (d) => S && fly({ dist: cam.dist * 0.62 ** d }, 260), fit: () => S && fly(home()), resize: () => { size(); draw(); },
    still: () => { if (S) { cancelAnimationFrame(due); due = 0; frame(); } return cv; }, north: () => S && fly({ yaw: -MapView.north() * Math.PI / 180 }, 400), stale: () => { seen = -1; },
  };
})();
