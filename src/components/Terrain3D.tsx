import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GRID, inside, loadTerrain, riskGrid, toUV, WIDTH_KM, type Terrain } from '../lib/terrain';
import { bandOf, BANDS } from '../lib/risk';
import { useApp } from '../lib/store';

export type Shade = 'risk' | 'height' | 'slope';
type Props = { shade?: Shade; offsetH?: number; relief?: number; hero?: boolean; onPick?: (id: string) => void; selected?: string };

const VERT = `
attribute float risk; attribute float slopeDeg;
varying float vH; varying float vRisk; varying float vSlope; varying vec3 vN; varying vec2 vUv2; varying float vDist;
uniform float relief;
void main(){
  vH = position.y; vRisk = risk; vSlope = slopeDeg; vUv2 = uv;
  vec3 p = position; p.y *= relief;
  vN = normalize(vec3(normal.x * relief, normal.y, normal.z * relief));
  vec4 mv = modelViewMatrix * vec4(p, 1.0); vDist = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = `
precision highp float;
varying float vH; varying float vRisk; varying float vSlope; varying vec3 vN; varying vec2 vUv2; varying float vDist;
uniform int shade; uniform float span; uniform float kmPerUnit; uniform float hasRisk; uniform float edge; uniform float fine; uniform vec3 fogColor;
vec3 ramp(float s){
  vec3 low = vec3(.60,.83,.75), mod_ = vec3(.95,.79,.38), hi = vec3(.93,.53,.27), ex = vec3(.83,.25,.28);
  vec3 c = mix(vec3(.90,.95,.92), low, smoothstep(6.,36.,s));
  c = mix(c, mod_, smoothstep(37.,44.,s)); c = mix(c, hi, smoothstep(62.,68.,s)); return mix(c, ex, smoothstep(82.,88.,s));
}
void main(){
  float h = clamp(vH / span, 0., 1.);
  vec3 base;
  if (shade == 0 && hasRisk > .5) base = ramp(vRisk);
  else if (shade == 2) base = mix(vec3(.93,.96,.93), vec3(.69,.38,.22), smoothstep(2.,38.,vSlope));
  else base = mix(vec3(.70,.87,.79), mix(vec3(.95,.92,.78), vec3(.72,.50,.36), smoothstep(.55,1.,h)), smoothstep(.1,.6,h));
  vec3 n = normalize(vN);
  float light = .60 + .52 * max(dot(n, normalize(vec3(-.55,.62,-.45))), 0.);
  vec3 col = base * light;
  float metres = vH * kmPerUnit * 1000.;
  float d = fwidth(metres / 100.);
  float minor = 1. - smoothstep(0., 1.4, abs(fract(metres / 100. - .5) - .5) / max(d, 1e-5));
  float d5 = fwidth(metres / 500.);
  float major = 1. - smoothstep(0., 1.8, abs(fract(metres / 500. - .5) - .5) / max(d5, 1e-5));
  minor *= 1. - smoothstep(.12, .4, d); major *= 1. - smoothstep(.3, .9, d5);
  col = mix(col, vec3(.05,.33,.28), clamp(minor * fine * 2.2 + major * .5, 0., .75));
  vec2 e = min(vUv2, 1. - vUv2);
  float a = smoothstep(0., edge, min(e.x, e.y));
  col = mix(col, fogColor, smoothstep(9., 19., vDist) * .8);
  gl_FragColor = vec4(col, a);
}`;

const SIZE = 10;
const KM = WIDTH_KM / SIZE;

export function webglOk() {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}

export default function Terrain3D({ shade = 'risk', offsetH = 0, relief = 2.6, hero = false, onPick, selected }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const [terrain, setTerrain] = useState<Terrain | null>(null);
  const [error, setError] = useState(() => (webglOk() ? '' : 'This browser cannot draw 3D graphics. The flat map shows the same stations.'));
  const [retry, setRetry] = useState(0);
  const stations = useApp((s) => s.stations); const readings = useApp((s) => s.readings); const assessments = useApp((s) => s.assessments);
  const api = useRef<{ mat: THREE.ShaderMaterial; geo: THREE.BufferGeometry; markers: THREE.Group; draw: () => void } | null>(null);
  const pick = useRef(onPick); pick.current = onPick;
  const local = useMemo(() => stations.filter((s) => s.enabled && inside(s)), [stations]);

  useEffect(() => {
    if (error && !retry) return;
    let on = true;
    loadTerrain().then((t) => { if (on) { setTerrain(t); setError(''); } }).catch(() => on && setError('The terrain tiles did not load. Check your connection and try again.'));
    return () => { on = false; };
  }, [retry]); // eslint-disable-line

  useEffect(() => {
    const el = host.current;
    if (!el || !terrain) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const small = innerWidth < 760;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: !small, alpha: true, powerPreference: 'low-power' }); } catch { setError('This browser cannot draw 3D graphics. The flat map shows the same stations.'); return; }
    renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 1.75));
    renderer.setClearColor(0, 0);
    el.append(renderer.domElement);
    renderer.domElement.setAttribute('aria-hidden', 'true');
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(38, 1, 0.1, 60);
    if (hero) cam.position.set(1.6, 4.1, 7.4); else cam.position.set(0, 6.6, 8.6);

    const step = small ? 2 : 1; const n = Math.floor((GRID - 1) / step) + 1;
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, n - 1, n - 1); geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position; const sl = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const k = y * step * GRID + x * step;
      pos.setY(y * n + x, terrain.heights[k] / 1000 / KM); sl[y * n + x] = terrain.slopes[k];
    }
    geo.computeVertexNormals();
    geo.setAttribute('slopeDeg', new THREE.BufferAttribute(sl, 1));
    geo.setAttribute('risk', new THREE.BufferAttribute(new Float32Array(n * n), 1));
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, uniforms: {
      shade: { value: 0 }, relief: { value: relief }, span: { value: terrain.max / 1000 / KM }, kmPerUnit: { value: KM }, hasRisk: { value: 0 }, edge: { value: hero ? 0.2 : 0.05 }, fine: { value: hero ? 0 : 0.12 }, fogColor: { value: new THREE.Color('#eaf4f1') } } });
    scene.add(new THREE.Mesh(geo, mat));
    const markers = new THREE.Group(); scene.add(markers);

    const ctl = new OrbitControls(cam, renderer.domElement);
    ctl.target.set(hero ? 0.6 : 0, 0.5, hero ? 0.6 : 0.4); ctl.enableDamping = !still; ctl.enablePan = !hero; ctl.enableZoom = !hero;
    ctl.minDistance = 3; ctl.maxDistance = 14; ctl.maxPolarAngle = 1.38; ctl.autoRotate = hero && !still; ctl.autoRotateSpeed = 0.35;
    if (hero) { ctl.enabled = false; renderer.domElement.style.pointerEvents = 'none'; } else renderer.domElement.style.touchAction = 'none';

    let raf = 0; let visible = true; let dirty = true; let last = 0;
    const v = new THREE.Vector3();
    const paint = (now: number) => {
      raf = 0;
      if (!visible || document.hidden) return;
      if (!hero || now - last > 30) { // the backdrop runs at about 30 frames a second
        last = now;
        const moved = ctl.update();
        if (moved || dirty || ctl.autoRotate) {
          dirty = false;
          renderer.render(scene, cam);
          const w = el.clientWidth; const h = el.clientHeight;
          for (const m of markers.children) {
            const tag = m.userData.tag as HTMLElement | undefined; if (!tag) continue;
            v.copy(m.position); v.y += m.userData.top; v.project(cam);
            const show = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
            tag.style.visibility = show ? 'visible' : 'hidden';
            tag.style.transform = `translate(-50%,-100%) translate(${(v.x * 0.5 + 0.5) * w}px,${(-v.y * 0.5 + 0.5) * h}px)`;
          }
        }
      }
      if (!still || !hero) queue();
    };
    const queue = () => { if (!raf) raf = requestAnimationFrame(paint); };
    const draw = () => { dirty = true; queue(); };
    const size = () => { const w = el.clientWidth || 1; const h = el.clientHeight || 1; renderer.setSize(w, h); cam.aspect = w / h; cam.fov = w / h < 0.9 ? (hero ? 52 : 74) : 38; if (hero) cam.setViewOffset(w, h, w > 900 ? -w * 0.1 : 0, w > 900 ? 0 : h * 0.2, w, h); cam.updateProjectionMatrix(); draw(); };
    const ro = new ResizeObserver(size); ro.observe(el);
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) draw(); }); io.observe(el);
    const wake = () => draw(); document.addEventListener('visibilitychange', wake);
    api.current = { mat, geo, markers, draw }; size();
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', wake);
      ctl.dispose(); markers.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
      geo.dispose(); mat.dispose(); renderer.dispose(); renderer.domElement.remove(); api.current = null;
    };
  }, [terrain, hero]); // eslint-disable-line

  // Repaint the ground when readings, time or shading change.
  useEffect(() => {
    const a = api.current; if (!a || !terrain) return;
    a.mat.uniforms.shade.value = shade === 'risk' ? 0 : shade === 'height' ? 1 : 2;
    a.mat.uniforms.relief.value = relief;
    const g = riskGrid(terrain, stations, readings, offsetH);
    a.mat.uniforms.hasRisk.value = g ? 1 : 0;
    if (g) {
      const attr = a.geo.attributes.risk as THREE.BufferAttribute; const n = Math.sqrt(attr.count); const step = Math.round((GRID - 1) / (n - 1)) || 1;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) attr.setX(y * n + x, g[y * step * GRID + x * step]);
      attr.needsUpdate = true;
    }
    a.draw();
  }, [terrain, shade, offsetH, relief, stations, readings, hero]);

  // Station posts: the height of each post is its risk score.
  useEffect(() => {
    const a = api.current; const box = labels.current; if (!a || !terrain || !box) return;
    for (const m of [...a.markers.children]) { m.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } }); a.markers.remove(m); }
    box.replaceChildren();
    const at = Date.now() + offsetH * 3600e3;
    for (const s of local) {
      const as = assessments[s.id]; let score: number | null = null;
      if (as) { let i = 0; while (i + 1 < as.t.length && as.t[i + 1] <= at) i++; score = as.scores[i]; }
      const { u, v } = toUV(s.lat, s.lon); const gx = Math.round(u * (GRID - 1)); const gy = Math.round(v * (GRID - 1));
      const g = new THREE.Group(); const h = 0.22 + (score ?? 0) / 90;
      g.position.set((u - 0.5) * SIZE, (terrain.heights[gy * GRID + gx] / 1000 / KM) * relief, (v - 0.5) * SIZE);
      const color = new THREE.Color(score == null ? '#7d948e' : BANDS[bandOf(score)].color);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, h, 8), new THREE.MeshBasicMaterial({ color }));
      post.position.y = h / 2; const ball = new THREE.Mesh(new THREE.SphereGeometry(selected === s.id ? 0.1 : 0.068, 20, 14), new THREE.MeshBasicMaterial({ color })); ball.position.y = h;
      g.add(post, ball); g.userData.top = h + 0.12;
      const tag = document.createElement(hero ? 'span' : 'button');
      tag.className = `pin-tag${selected === s.id ? ' on' : ''}`; 
      const name = document.createElement('span'); name.textContent = s.name; const val = document.createElement('b'); val.textContent = score == null ? 'No reading' : String(score);
      tag.append(name, val);
      if (!hero) tag.addEventListener('click', () => pick.current?.(s.id));
      box.append(tag); g.userData.tag = tag; a.markers.add(g);
    }
    a.draw();
  }, [terrain, local, assessments, offsetH, relief, selected, hero]);

  return (
    <div className={`terrain${hero ? ' is-hero' : ''}`} role={hero ? undefined : 'group'} aria-label={hero ? undefined : '3D terrain of the Nilgiris'}>
      <div ref={host} className="terrain-canvas" />
      <div ref={labels} className="terrain-labels" aria-hidden={hero || undefined} />
      {!terrain && !error && !hero && <div className="terrain-note"><span className="contour-loader" aria-hidden="true" /><p>Loading real elevation for the Nilgiris</p></div>}
      {error && !hero && <div className="terrain-note"><p>{error}</p><button className="btn" onClick={() => setRetry((n) => n + 1)}>Try again</button><a className="btn ghost" href="#/map">Open the map</a></div>}
    </div>
  );
}
