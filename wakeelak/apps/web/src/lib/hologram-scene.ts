/**
 * The 3D hologram: a plasma sphere in a particle shell with orbiting rings, over a neon grid.
 * Ported from the owner's standalone page to the self-hosted `three` package, without its controls and sound.
 * Loaded only in the browser (see components/Hologram.tsx).
 */
import * as T from "three";
import { HOLO_THEMES, type HoloTheme } from "./backdrop";

const HEAD = `
uniform float uT,uPx; uniform vec2 uPulse[4];
uniform vec3 uP,uS,uTh,uMidC,uEdge,uCore;
float hash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
 mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){return noise(p)*.55+noise(p*2.1+3.)*.29+noise(p*4.3+7.)*.16;}
float wave(float d,float speed,float width){float w=0.;for(int i=0;i<4;i++){float a=uPulse[i].x;float x=(d-a*speed)/width;w+=uPulse[i].y*exp(-x*x)*exp(-a*1.5);}return w;}
`;
const DOT = `float d=length(gl_PointCoord-.5)*2.;float g=pow(max(1.-d,0.),1.8);`;

export type Scene = {
  /** Canvas size in CSS pixels, where the sphere's centre goes, and pixels per world unit */
  resize(width: number, height: number, cx: number, cy: number, unit: number): void;
  /** Advances by `dt` seconds (0 draws a still frame) and draws. */
  render(dt: number, rotX: number, rotY: number): void;
  pulse(): void;
  dispose(): void;
};

export function createScene(canvas: HTMLCanvasElement, theme: HoloTheme): Scene {
  // the shaders write the colors as they are on screen
  T.ColorManagement.enabled = false;
  const r = new T.WebGLRenderer({ canvas, antialias: true });
  r.outputColorSpace = T.LinearSRGBColorSpace;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(42, 1, .1, 100), world = new T.Group();
  scene.add(world);
  const c = HOLO_THEMES[theme];
  const color = (hex: string) => ({ value: new T.Color(hex) });
  const pulses = [0, 1, 2, 3].map(() => ({ age: 99, power: 0 }));
  const U = {
    uT: { value: 0 }, uPx: { value: 1 }, uPulse: { value: pulses.map(() => new T.Vector2(99, 0)) },
    uP: color(c.p), uS: color(c.s), uTh: color(c.t), uMidC: color(c.mid), uEdge: color(c.edge), uCore: color(c.core),
  };
  const mat = (vs: string, fs: string, own: Record<string, T.IUniform> = {}, o: T.ShaderMaterialParameters = {}) => new T.ShaderMaterial({
    uniforms: { ...U, ...own }, vertexShader: HEAD + vs, fragmentShader: HEAD + fs,
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, ...o,
  });

  // Backdrop, centred on the core
  const centre = { value: new T.Vector2(0, 0) }, aspect = { value: 1 };
  const back = new T.Mesh(new T.PlaneGeometry(2, 2), mat(
    `varying vec2 v;void main(){v=position.xy;gl_Position=vec4(position.xy,.9999,1.);}`,
    `varying vec2 v;uniform vec2 uC;uniform float uA;void main(){vec2 q=v-uC;q.x*=uA;float d=length(q);
     vec3 c=mix(uMidC,uEdge,smoothstep(0.,1.35,d));c+=uP*exp(-d*d*7.)*.13;
     c+=(hash(vec3(gl_FragCoord.xy,1.))-.5)/160.;gl_FragColor=vec4(c,1.);}`,
    { uC: centre, uA: aspect }, { transparent: false, blending: T.NoBlending, depthTest: false }));
  back.frustumCulled = false; back.renderOrder = -10; scene.add(back);

  // Plasma sphere
  const core = new T.Mesh(new T.SphereGeometry(1, 96, 64), mat(
    `varying vec3 vN,vV,vO;void main(){vO=position;
     float n=fbm(position*2.2+uT*.35)-.5;
     vec3 p=position*(1.+n*.05+wave(0.,1.,.16)*.12);
     vec4 m=modelViewMatrix*vec4(p,1.);vN=normalize(normalMatrix*normal);vV=normalize(-m.xyz);gl_Position=projectionMatrix*m;}`,
    `varying vec3 vN,vV,vO;void main(){float f=max(dot(normalize(vN),normalize(vV)),0.);
     vec3 q=vO*2.1+vec3(0.,uT*.22,uT*.1);float w=fbm(q+fbm(q*1.4-uT*.18)*1.9);
     float vein=pow(1.-abs(w*2.-1.),9.);float rim=pow(1.-f,2.6);
     vec3 c=mix(uEdge,uCore,.25+w*.75)*(.35+.6*w);
     c+=mix(uP,uS,smoothstep(.3,.7,fbm(vO*1.6-uT*.12)))*vein*.55*mix(1.,.38,smoothstep(.72,.98,f));
     c+=uP*rim*1.25;
     vec3 h=normalize(vec3(-.45,.65,.62));c+=vec3(1.)*pow(max(dot(normalize(vN),h),0.),26.)*.42;
     c+=uP*wave(0.,1.,.25)*.35;gl_FragColor=vec4(c,1.);}`, {}, { transparent: false, blending: T.NoBlending, depthWrite: true, side: T.FrontSide }));
  world.add(core);

  // Particle shell
  const N = 3000, pos = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const y = 1 - 2 * (i + .5) / N, q = Math.sqrt(1 - y * y), a = i * 2.399963;
    pos.set([Math.cos(a) * q, y, Math.sin(a) * q], i * 3); seed[i] = Math.random();
  }
  const pg = new T.BufferGeometry();
  pg.setAttribute("position", new T.BufferAttribute(pos, 3)); pg.setAttribute("seed", new T.BufferAttribute(seed, 1));
  const shell = new T.Points(pg, mat(
    `attribute float seed;varying float vA;varying vec3 vC;void main(){
     float n=fbm(position*2.4+uT*.25);float w=wave(1.35,2.6,.3);
     float r=1.32+(n-.5)*.34+w*(.35+seed*.75);
     vec4 m=modelViewMatrix*vec4(position*r,1.);gl_Position=projectionMatrix*m;
     vA=smoothstep(.3,.75,n)*(.45+.4*seed)+w*.5;vC=mix(uP,uS,smoothstep(.35,.65,n+(seed-.5)*.3));
     gl_PointSize=uPx*(.018+seed*.022)/-m.z;}`,
    `varying float vA;varying vec3 vC;void main(){${DOT}gl_FragColor=vec4(vC*g*vA*1.5,1.);}`));
  shell.frustumCulled = false; world.add(shell);

  // Orbits: a fine tube with a comet running round it, and a soft glow
  const rings = ([[1.95, U.uP, 1.05, [1.22, .24], 1], [2.3, U.uS, -.72, [1.05, .95], 2], [2.65, U.uTh, .52, [1.12, -.95], 1]] as const).map(([R, col, v, tilt, heads], i) => {
    const g = new T.Group(), own = { uCol: col, uH: { value: i * 2.1 }, uN: { value: heads } };
    g.rotation.set(tilt[0], tilt[1], 0, "YXZ");
    const comet = `uniform vec3 uCol;uniform float uH,uN;varying vec2 vP;
      float tail(){float a=atan(vP.y,vP.x);float k=fract((uH-a*${v > 0 ? "1." : "-1."})/6.2831853*uN);return pow(1.-k,5.);}`;
    const vs = `varying vec2 vP;void main(){vP=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
    g.add(new T.Mesh(new T.TorusGeometry(R, .011, 8, 220), mat(vs,
      comet + `void main(){float t=tail();gl_FragColor=vec4(uCol*(.42+t*1.2)+vec3(t*t*.7),1.);}`, own)));
    g.add(new T.Mesh(new T.RingGeometry(R - .2, R + .2, 220, 1), mat(vs,
      comet + `void main(){float d=abs(length(vP)-${R.toFixed(2)})/.2;float t=tail();
      gl_FragColor=vec4(uCol*pow(max(1.-d,0.),3.)*(.13+t*.75+wave(${R.toFixed(2)},2.6,.4)*.8),1.);}`, own)));
    const comets: T.Points[] = [];
    for (let h = 0; h < heads; h++) {
      const pt = new T.Points(new T.BufferGeometry().setAttribute("position", new T.BufferAttribute(new Float32Array(3), 3)), mat(
        `void main(){vec4 m=modelViewMatrix*vec4(0.,0.,0.,1.);gl_Position=projectionMatrix*m;gl_PointSize=uPx*.36/-m.z;}`,
        `uniform vec3 uCol;void main(){${DOT}gl_FragColor=vec4(uCol*g*g*1.3+vec3(pow(g,7.)*2.),1.);}`, own));
      pt.frustumCulled = false; g.add(pt); comets.push(pt);
    }
    world.add(g);
    return { R, v, own, comets };
  });

  // Outer dial of tick marks
  const tk: number[] = [];
  for (let i = 0; i < 180; i++) {
    const a = i / 180 * Math.PI * 2, b = i % 15 ? 3.03 : 3.12, x = Math.cos(a), y = Math.sin(a);
    if (i % 45 < 38) tk.push(x * 2.98, y * 2.98, 0, x * b, y * b, 0);
  }
  const dial = new T.LineSegments(new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(tk, 3)), mat(
    `void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    `void main(){gl_FragColor=vec4(uP*(.42+wave(3.,2.6,.5)),1.);}`));
  const dialTilt = new T.Group(); dialTilt.rotation.x = 1.4; dialTilt.add(dial); world.add(dialTilt);

  // Shockwave facing the viewer
  scene.add(new T.Mesh(new T.PlaneGeometry(12, 12), mat(
    `varying vec2 v;void main(){v=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    `varying vec2 v;void main(){float d=length(v);if(d<.95)discard;float w=wave(d-.95,2.6,.05)+wave(d-.95,2.6,.35)*.22;
     float halo=exp(-(d-.95)*3.4)*.26;
     gl_FragColor=vec4((mix(uP,uS,smoothstep(1.,4.,d))*w*.9+uP*halo)*smoothstep(6.,4.,d),1.);}`)));

  // Floor grid that ripples with each pulse
  const floor = new T.Mesh(new T.PlaneGeometry(40, 40), mat(
    `varying vec2 v;void main(){v=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    `varying vec2 v;void main(){vec2 g=v*1.5+vec2(0.,uT*.25);vec2 w=fwidth(g);vec2 l=1.-smoothstep(vec2(0.),w*1.4,abs(fract(g-.5)-.5));
     float line=max(l.x,l.y)*(1.-smoothstep(.25,.9,max(w.x,w.y)));float d=length(v);float f=exp(-d*.24);
     gl_FragColor=vec4(uP*(line*f*(.42+wave(d,4.,.5)*2.6)+exp(-d*d*.35)*.16),1.);}`));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -2.75; scene.add(floor);

  // Stars
  const sp: number[] = [], ss: number[] = [];
  for (let i = 0; i < 420; i++) { sp.push((Math.random() - .5) * 34, Math.random() * 24, -4 - Math.random() * 20); ss.push(Math.random()); }
  const sg = new T.BufferGeometry();
  sg.setAttribute("position", new T.Float32BufferAttribute(sp, 3)); sg.setAttribute("seed", new T.Float32BufferAttribute(ss, 1));
  const stars = new T.Points(sg, mat(
    `attribute float seed;varying float vA;void main(){vec3 p=position;p.y=mod(p.y+uT*(.1+seed*.25),24.)-11.;
     vec4 m=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*m;vA=.25+.6*seed*(.6+.4*sin(uT*2.+seed*40.));gl_PointSize=uPx*(.05+seed*.07)/-m.z;}`,
    `varying float vA;void main(){${DOT}gl_FragColor=vec4(mix(uP,vec3(1.),.35)*g*vA,1.);}`));
  stars.frustumCulled = false; scene.add(stars);

  const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
  let phase = 4, surge = 0, next = 0;

  return {
    resize(width, height, cx, cy, unit) {
      const tan = Math.tan(cam.fov * Math.PI / 360);
      r.setPixelRatio(ratio); r.setSize(width, height, false);
      cam.aspect = width / height; cam.position.set(0, 0, height / 2 / tan / unit);
      cam.setViewOffset(width, height, width / 2 - cx, height / 2 - cy, width, height);
      centre.value.set((2 * cx) / width - 1, 1 - (2 * cy) / height); aspect.value = width / height;
      U.uPx.value = height * ratio / 2 / tan;
    },
    render(dt, rotX, rotY) {
      const step = dt * (1 + surge);
      surge *= Math.exp(-dt * 2.4);
      for (const p of pulses) p.age += dt;
      phase += step * .8;
      U.uT.value = phase;
      pulses.forEach((p, i) => U.uPulse.value[i].set(p.age, p.power));
      for (const g of rings) {
        g.own.uH.value = (g.own.uH.value + step * Math.abs(g.v)) % (Math.PI * 2);
        g.comets.forEach((p, i) => {
          const a = Math.sign(g.v) * (g.own.uH.value + i * Math.PI * 2 / g.comets.length);
          p.position.set(Math.cos(a) * g.R, Math.sin(a) * g.R, 0);
        });
      }
      core.rotation.y += step * .12; shell.rotation.y -= step * .16; shell.rotation.x += step * .03; dial.rotation.z -= step * .1;
      world.rotation.set(rotX, rotY, 0);
      r.render(scene, cam);
    },
    pulse() {
      Object.assign(pulses[next], { age: 0, power: 1 });
      next = (next + 1) % 4;
      surge = Math.min(4, surge + 1.4);
    },
    dispose() {
      scene.traverse((o) => {
        const m = o as T.Mesh;
        m.geometry?.dispose();
        (m.material as T.Material | undefined)?.dispose();
      });
      r.dispose();
      r.forceContextLoss();
    },
  };
}
