// Lantern Ferry v0.2.0 — 3D river-ferry puzzle (Three.js 0.160.0,
// pinned CDN import map, no build step). The sim lives in physics.js
// (pure, deterministic); this file is scene, UI, juice and sound.
// One verb: pole the ferry one cell. Discrete taps only. No oracle:
// current chevrons, passengers and oil show where things ARE.
import * as THREE from 'three';
import {
  VERSION, LEVELS, CLOAKS, levelById, startRun, createRun, act, solve,
  rankFor, aboardCount, deliveredCount, currentAt,
} from './physics.js';

const $ = (id) => document.getElementById(id);
const CELL = 1.6;
const PALETTE = {
  tealDeep: 0x0d2e33, teal: 0x14505a, tealSoft: 0x2a7a84, tealPale: 0x4d9aa4,
  amber: 0xe8a33d, amberBright: 0xffc766, plum: 0x3a2440, plumDeep: 0x241630,
  cream: 0xf3e6c8, timber: 0x5a4230, timberDark: 0x3d2c20, rust: 0xc8543c,
  reed: 0x4a6e4a, grass: 0x3d5c3a, sand: 0xd9bd8a, rock: 0x6e6258, foam: 0xe8f0e4,
};

// ---------------------------------------------------------------- state
const store = {
  get(k, d) { try { const v = localStorage.getItem('lantern-ferry-' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('lantern-ferry-' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const params = new URLSearchParams(location.search);
const state = {
  screen: 'menu', // menu | playing | paused | complete | gameover (+ overlays)
  overlay: null,  // how | settings | null (over menu)
  levelId: 1,
  run: null,
  demo: null,     // {run, path, idx, timer} behind the menu
  animating: false,
  unlocked: params.has('unlock') ? LEVELS.length : Math.max(1, store.get('unlocked', 1)),
  best: store.get('best', {}),
  muted: store.get('muted', false),
  settings: Object.assign(
    { shake: true, flash: true, music: true, text: false, contrast: false },
    store.get('settings', {})),
  feedback: {},   // audit counters per event type
  trauma: 0,
  boardOffsetX: 3.3, // menu framing: river sits right of the panel
};
function bumpFeedback(type) { state.feedback[type] = (state.feedback[type] || 0) + 1; }

// ---------------------------------------------------------------- audio
let audioCtx = null;
let masterGain = null;
let musicTimer = null;
let musicStep = 0;
function ensureAudio() {
  if (audioCtx) { if (audioCtx.state === 'suspended') audioCtx.resume(); return; }
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = state.muted ? 0 : 0.9;
    masterGain.connect(audioCtx.destination);
  } catch { audioCtx = null; }
}
function tone(freq, dur, { type = 'sine', gain = 0.16, slide = null, delay = 0 } = {}) {
  if (!audioCtx || state.muted) return;
  const t = audioCtx.currentTime + delay;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = type; osc.frequency.setValueAtTime(freq, t);
  if (slide) osc.frequency.exponentialRampToValueAtTime(slide, t + dur);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g); g.connect(masterGain);
  osc.start(t); osc.stop(t + dur + 0.02);
}
function noiseBurst(dur, gain, freq) {
  if (!audioCtx || state.muted) return;
  const t = audioCtx.currentTime;
  const len = Math.max(1, Math.floor(audioCtx.sampleRate * dur));
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = audioCtx.createBufferSource(); src.buffer = buf;
  const filter = audioCtx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = freq;
  const g = audioCtx.createGain(); g.gain.value = gain;
  src.connect(filter); filter.connect(g); g.connect(masterGain);
  src.start(t);
}
const sfx = {
  pole() { noiseBurst(0.22, 0.14, 900); tone(196, 0.18, { type: 'triangle', gain: 0.07, slide: 147 }); },
  drift() { noiseBurst(0.3, 0.1, 600); tone(262, 0.24, { type: 'sine', gain: 0.06, slide: 330 }); },
  denied() { tone(110, 0.16, { type: 'square', gain: 0.06, slide: 82 }); noiseBurst(0.08, 0.08, 400); },
  boarded() { tone(523, 0.14, { gain: 0.1 }); tone(659, 0.18, { gain: 0.1, delay: 0.09 }); },
  delivered() { [523, 659, 784].forEach((f, i) => tone(f, 0.22, { gain: 0.11, delay: i * 0.1 })); },
  oil() { tone(392, 0.16, { type: 'triangle', gain: 0.1 }); tone(587, 0.24, { gain: 0.1, delay: 0.1 }); },
  hover() { tone(880, 0.05, { gain: 0.025 }); },
  press() { tone(440, 0.08, { type: 'triangle', gain: 0.07 }); },
  win() { [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, 0.34, { gain: 0.12, delay: i * 0.13 })); },
  lose() { [330, 262, 196, 147].forEach((f, i) => tone(f, 0.36, { type: 'triangle', gain: 0.11, delay: i * 0.16 })); },
};
// Generative river music: slow pentatonic plucks over a low drone note,
// lifts a fifth once half the passengers are ashore.
const SCALE = [220, 262, 294, 330, 392, 440, 523];
function musicTick() {
  if (!audioCtx || state.muted || !state.settings.music) return;
  if (state.screen !== 'playing' && state.screen !== 'menu') return;
  musicStep++;
  const lift = state.run && deliveredCount(state.run) > 0 ? 1.5 : 1;
  if (musicStep % 4 === 0) tone(110 * lift, 1.6, { type: 'triangle', gain: 0.045 });
  const note = SCALE[(musicStep * 3 + Math.floor(musicStep / 4)) % SCALE.length];
  tone(note * lift, 0.7, { type: 'triangle', gain: 0.05 });
  if (musicStep % 8 === 6) tone(note * 2 * lift, 0.5, { gain: 0.025 });
}
function startMusic() {
  if (musicTimer) return;
  musicTimer = setInterval(musicTick, 620);
}

// ---------------------------------------------------------------- three
const wrap = $('canvas-wrap');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.35;
wrap.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x4a2c50, 30, 68);
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120);
const camBase = new THREE.Vector3(0, 11.5, 11);
camera.position.copy(camBase);

const hemi = new THREE.HemisphereLight(0xb08ec8, 0x1a4a52, 1.35);
scene.add(hemi);
const duskSun = new THREE.DirectionalLight(0xffb36b, 2.1);
duskSun.position.set(-9, 10, -6);
duskSun.castShadow = true;
duskSun.shadow.mapSize.set(2048, 2048);
duskSun.shadow.camera.left = -12; duskSun.shadow.camera.right = 12;
duskSun.shadow.camera.top = 12; duskSun.shadow.camera.bottom = -12;
scene.add(duskSun);
const rim = new THREE.DirectionalLight(0x8ab4e0, 0.7);
rim.position.set(8, 6, 9);
scene.add(rim);

// Procedural canvas textures: timber grain, canvas weave, water ripple.
function canvasTexture(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const timberTex = canvasTexture(128, (g, s) => {
  g.fillStyle = '#6b4e36'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 46; i++) {
    g.strokeStyle = `rgba(${40 + Math.random() * 40},${26 + Math.random() * 26},16,${0.25 + Math.random() * 0.4})`;
    g.lineWidth = 1 + Math.random() * 2;
    g.beginPath();
    const y = Math.random() * s;
    g.moveTo(0, y);
    g.bezierCurveTo(s * 0.3, y + Math.random() * 6 - 3, s * 0.7, y + Math.random() * 6 - 3, s, y);
    g.stroke();
  }
});
const weaveTex = canvasTexture(96, (g, s) => {
  g.fillStyle = '#f3e6c8'; g.fillRect(0, 0, s, s);
  g.strokeStyle = 'rgba(160,130,84,0.5)'; g.lineWidth = 1;
  for (let i = 0; i <= s; i += 6) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, s); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(s, i); g.stroke();
  }
  g.fillStyle = 'rgba(200,84,60,0.75)'; g.fillRect(0, s - 12, s, 5);
});
const waterTex = canvasTexture(256, (g, s) => {
  g.fillStyle = '#14505a'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 130; i++) {
    g.strokeStyle = `rgba(${120 + Math.random() * 80},${190 + Math.random() * 50},200,${0.05 + Math.random() * 0.16})`;
    g.lineWidth = 1 + Math.random() * 2;
    const x = Math.random() * s; const y = Math.random() * s; const len = 14 + Math.random() * 42;
    g.beginPath(); g.moveTo(x, y);
    g.quadraticCurveTo(x + len / 2, y + Math.random() * 5 - 2.5, x + len, y);
    g.stroke();
  }
});
waterTex.repeat.set(9, 9);

const MAT = {
  timber: new THREE.MeshStandardMaterial({ map: timberTex, roughness: 0.9 }),
  timberDark: new THREE.MeshStandardMaterial({ color: PALETTE.timberDark, roughness: 0.95 }),
  cream: new THREE.MeshStandardMaterial({ map: weaveTex, roughness: 0.85 }),
  creamPlain: new THREE.MeshStandardMaterial({ color: PALETTE.cream, roughness: 0.85 }),
  hull: new THREE.MeshStandardMaterial({ color: 0x7a3b2e, roughness: 0.8 }),
  hullTrim: new THREE.MeshStandardMaterial({ color: PALETTE.amber, roughness: 0.6 }),
  grass: new THREE.MeshStandardMaterial({ color: 0x527a48, roughness: 1 }),
  sand: new THREE.MeshStandardMaterial({ color: 0xb3945e, roughness: 1 }),
  rock: new THREE.MeshStandardMaterial({ color: 0x7d7f82, roughness: 1, flatShading: true }),
  foam: new THREE.MeshStandardMaterial({ color: PALETTE.foam, roughness: 0.6, emissive: 0x39505a, emissiveIntensity: 0.5 }),
  lanternGlass: new THREE.MeshStandardMaterial({ color: 0xffb84d, emissive: 0xe8890c, emissiveIntensity: 1.7, roughness: 0.3 }),
  iron: new THREE.MeshStandardMaterial({ color: 0x2c2c34, roughness: 0.55, metalness: 0.6 }),
  skin: new THREE.MeshStandardMaterial({ color: 0xd9a37e, roughness: 0.8 }),
  silhouette: new THREE.MeshStandardMaterial({ color: 0x2e2438, roughness: 0.9 }),
};
function cloakMat(id) {
  return new THREE.MeshStandardMaterial({ color: CLOAKS[id] || PALETTE.rust, roughness: 0.85 });
}
function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function cyl(rt, rb, h, mat, x = 0, y = 0, z = 0, seg = 12) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

// --- environment (persistent): dusk sky, moon, hills, far trees, water
{
  const skyGeo = new THREE.SphereGeometry(70, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x2a1a3e) },
      mid: { value: new THREE.Color(0x6e3a5e) },
      low: { value: new THREE.Color(0xd97a4a) },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP; uniform vec3 top; uniform vec3 mid; uniform vec3 low;
      void main(){ float h = normalize(vP).y;
        vec3 c = h > 0.22 ? mix(mid, top, smoothstep(0.22, 0.75, h)) : mix(low, mid, smoothstep(-0.08, 0.22, h));
        gl_FragColor = vec4(c, 1.0); }`,
  });
  scene.add(new THREE.Mesh(skyGeo, skyMat));

  const moon = new THREE.Mesh(new THREE.CircleGeometry(2.1, 32),
    new THREE.MeshBasicMaterial({ color: 0xf7ecd2, fog: false }));
  moon.position.set(-17, 15, -34); moon.lookAt(0, 4, 0);
  scene.add(moon);
  const moonGlow = new THREE.Mesh(new THREE.CircleGeometry(3.6, 32),
    new THREE.MeshBasicMaterial({ color: 0xe8a33d, transparent: true, opacity: 0.16, fog: false }));
  moonGlow.position.copy(moon.position).z -= 0.1; moonGlow.lookAt(0, 4, 0);
  scene.add(moonGlow);

  const starGeo = new THREE.BufferGeometry();
  const starPos = [];
  for (let i = 0; i < 420; i++) {
    const a = Math.random() * Math.PI * 2;
    const e = 0.18 + Math.random() * 1.2;
    starPos.push(Math.cos(a) * Math.cos(e) * 62, Math.sin(e) * 62, Math.sin(a) * Math.cos(e) * 62 - 8);
  }
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
  scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({
    color: 0xf3e6c8, size: 0.16, transparent: true, opacity: 0.85, fog: false })));

  const hillMat = new THREE.MeshStandardMaterial({ color: 0x35244a, roughness: 1, flatShading: true });
  const hillMat2 = new THREE.MeshStandardMaterial({ color: 0x24382e, roughness: 1, flatShading: true });
  [[-20, -24, 15, 7, hillMat], [4, -28, 20, 9, hillMat], [22, -22, 14, 6, hillMat2],
   [-26, -12, 12, 5, hillMat2], [28, -10, 12, 5.5, hillMat]].forEach(([x, z, r, h, mat]) => {
    const hill = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), mat);
    hill.position.set(x, h / 2 - 0.6, z);
    hill.rotation.y = Math.random() * Math.PI;
    scene.add(hill);
  });

  const water = new THREE.Mesh(new THREE.PlaneGeometry(90, 70),
    new THREE.MeshStandardMaterial({ map: waterTex, roughness: 0.35, metalness: 0.1,
      color: 0xc4dde2 }));
  water.rotation.x = -Math.PI / 2;
  water.position.y = -0.32;
  water.receiveShadow = true;
  scene.add(water);
  scene.userData.water = water;
}

// --- figures ---------------------------------------------------------------
function makeFigure(cloakId, { seated = false, hat = true } = {}) {
  const g = new THREE.Group();
  const cloak = cloakMat(cloakId);
  const body = cyl(0.13, 0.24, seated ? 0.42 : 0.62, cloak, 0, seated ? 0.21 : 0.31, 0, 10);
  g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 12), MAT.skin);
  head.position.y = seated ? 0.56 : 0.78; head.castShadow = true;
  g.add(head);
  if (hat) {
    const brim = cyl(0.26, 0.26, 0.035, MAT.sand, 0, (seated ? 0.64 : 0.86), 0, 14);
    const crown = cyl(0.13, 0.16, 0.16, MAT.sand, 0, (seated ? 0.72 : 0.94), 0, 12);
    g.add(brim, crown);
  }
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.045, 8, 16), MAT.creamPlain);
  scarf.rotation.x = Math.PI / 2;
  scarf.position.y = seated ? 0.46 : 0.66;
  g.add(scarf);
  return g;
}
function makeLanternPost(height = 1.5) {
  const g = new THREE.Group();
  g.add(cyl(0.05, 0.07, height, MAT.timberDark, 0, height / 2, 0, 8));
  g.add(box(0.5, 0.07, 0.07, MAT.timberDark, 0.2, height - 0.04, 0));
  const lamp = new THREE.Group();
  lamp.position.set(0.42, height - 0.32, 0);
  lamp.add(box(0.24, 0.05, 0.24, MAT.iron, 0, 0.16, 0));
  lamp.add(box(0.2, 0.28, 0.2, MAT.lanternGlass, 0, 0, 0));
  lamp.add(box(0.24, 0.05, 0.24, MAT.iron, 0, -0.16, 0));
  g.add(lamp);
  g.userData.lamp = lamp;
  return g;
}

// --- the ferry (hero) --------------------------------------------------------
const ferry = new THREE.Group();
let ferryLanternLight = null;
let ferryLanternGlass = null;
let aboardGroup = null;
{
  const hull = box(1.15, 0.34, 0.78, MAT.hull, 0, 0.2, 0);
  const bow = new THREE.Mesh(new THREE.ConeGeometry(0.39, 0.62, 4), MAT.hull);
  bow.rotation.z = -Math.PI / 2; bow.rotation.y = Math.PI / 4;
  bow.scale.set(1, 1, 0.62); bow.position.set(0.86, 0.2, 0); bow.castShadow = true;
  const stern = bow.clone(); stern.rotation.z = Math.PI / 2; stern.position.x = -0.86;
  const deck = box(1.24, 0.07, 0.84, MAT.timber, 0, 0.4, 0);
  const railL = box(1.2, 0.06, 0.06, MAT.hullTrim, 0, 0.62, 0.42);
  const railR = railL.clone(); railR.position.z = -0.42;
  const bench = box(0.78, 0.07, 0.3, MAT.timber, -0.12, 0.58, 0);
  const benchLegs = box(0.7, 0.16, 0.24, MAT.timberDark, -0.12, 0.47, 0);
  ferry.add(hull, bow, stern, deck, railL, railR, bench, benchLegs);
  // Canopy: four posts + cream canvas roof with a rust stripe (weave tex).
  [[-0.5, 0.36], [-0.5, -0.36], [0.42, 0.36], [0.42, -0.36]].forEach(([x, z]) => {
    ferry.add(cyl(0.035, 0.035, 1.3, MAT.timberDark, x, 1.08, z, 8));
  });
  const roofMat = new THREE.MeshStandardMaterial({ map: weaveTex, roughness: 0.85, side: THREE.DoubleSide });
  [-1, 1].forEach((side) => {
    const slope = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.045, 0.54), roofMat);
    slope.position.set(-0.04, 1.82, side * 0.21);
    slope.rotation.x = side * 0.62;
    slope.castShadow = true;
    ferry.add(slope);
  });
  ferry.add(box(1.22, 0.07, 0.09, MAT.hullTrim, -0.04, 1.98, 0));
  // Lantern mast at the bow — the light the whole game is named for.
  ferry.add(cyl(0.04, 0.055, 1.5, MAT.timberDark, 0.62, 1.1, 0, 8));
  ferry.add(box(0.34, 0.05, 0.05, MAT.timberDark, 0.74, 1.82, 0));
  const lamp = new THREE.Group(); lamp.position.set(0.88, 1.58, 0);
  lamp.add(box(0.26, 0.05, 0.26, MAT.iron, 0, 0.18, 0));
  ferryLanternGlass = box(0.21, 0.3, 0.21, MAT.lanternGlass.clone(), 0, 0, 0);
  lamp.add(ferryLanternGlass);
  lamp.add(box(0.26, 0.05, 0.26, MAT.iron, 0, -0.18, 0));
  ferry.add(lamp);
  ferryLanternLight = new THREE.PointLight(PALETTE.amber, 14, 9, 1.8);
  ferryLanternLight.position.set(0.88, 1.6, 0);
  ferry.add(ferryLanternLight);
  // The poler: silhouette at the stern, pole in the water.
  const poler = new THREE.Group(); poler.position.set(-0.52, 0.44, 0.1);
  poler.add(cyl(0.13, 0.22, 0.72, MAT.silhouette, 0, 0.36, 0, 10));
  const pHead = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 12), MAT.silhouette);
  pHead.position.y = 0.88; pHead.castShadow = true;
  poler.add(pHead);
  poler.add(cyl(0.3, 0.3, 0.04, MAT.silhouette, 0, 0.98, 0, 14));
  poler.add(cyl(0.14, 0.17, 0.18, MAT.silhouette, 0, 1.06, 0, 12));
  const pole = cyl(0.028, 0.028, 2.1, MAT.timber, -0.34, 0.35, 0.3, 8);
  pole.rotation.z = 0.42; pole.rotation.x = -0.3;
  poler.add(pole);
  const arm = cyl(0.045, 0.045, 0.55, MAT.silhouette, -0.2, 0.55, 0.16, 8);
  arm.rotation.z = 0.9; arm.rotation.x = -0.5;
  poler.add(arm);
  ferry.add(poler);
  aboardGroup = new THREE.Group();
  ferry.add(aboardGroup);
  ferry.traverse((o) => { if (o.isMesh) o.castShadow = true; });
}
scene.add(ferry);

// Wake / splash particles (pooled points).
const WAKE_N = 240;
const wakeGeo = new THREE.BufferGeometry();
const wakePos = new Float32Array(WAKE_N * 3);
const wakeVel = new Float32Array(WAKE_N * 3);
const wakeLife = new Float32Array(WAKE_N);
wakeGeo.setAttribute('position', new THREE.BufferAttribute(wakePos, 3));
const wake = new THREE.Points(wakeGeo, new THREE.PointsMaterial({
  color: 0xcfe4da, size: 0.09, transparent: true, opacity: 0.85 }));
wake.frustumCulled = false;
scene.add(wake);
let wakeIdx = 0;
function splash(x, y, z, n = 16, spread = 0.9) {
  for (let i = 0; i < n; i++) {
    const j = wakeIdx; wakeIdx = (wakeIdx + 1) % WAKE_N;
    wakePos[j * 3] = x; wakePos[j * 3 + 1] = y; wakePos[j * 3 + 2] = z;
    wakeVel[j * 3] = (Math.random() - 0.5) * spread;
    wakeVel[j * 3 + 1] = 0.8 + Math.random() * 1.1;
    wakeVel[j * 3 + 2] = (Math.random() - 0.5) * spread;
    wakeLife[j] = 0.55 + Math.random() * 0.4;
  }
}

// --- board -------------------------------------------------------------------
let boardGroup = null;
let chevrons = [];
let passengerViews = []; // {id, group} standing figures, rebuilt per state
let cargoViews = []; // {id, group} crates ashore, rebuilt per state
let canViews = [];
function cellToWorld(level, x, y) {
  return new THREE.Vector3((x - (level.w - 1) / 2) * CELL, 0, (y - (level.h - 1) / 2) * CELL);
}
function disposeGroup(g) {
  g.traverse((o) => {
    if (o.isMesh) { o.geometry.dispose(); }
  });
}
function buildBoard(level) {
  if (boardGroup) { scene.remove(boardGroup); disposeGroup(boardGroup); }
  boardGroup = new THREE.Group();
  chevrons = []; passengerViews = []; cargoViews = []; canViews = [];
  const dockCells = new Set();
  const addDock = (c) => dockCells.add(c.x + ',' + c.y);
  addDock(level.start);
  level.passengers.forEach((p) => { addDock(p.from); addDock(p.to); });
  (level.cargo || []).forEach((c) => { addDock(c.at); addDock(c.to); });
  const bankSet = new Set(level.banks.map((c) => c.x + ',' + c.y));
  const shoalSet = new Set(level.shoals.map((c) => c.x + ',' + c.y));
  const shallowSet = new Set(level.shallows.map((c) => c.x + ',' + c.y));

  for (let y = 0; y < level.h; y++) {
    for (let x = 0; x < level.w; x++) {
      const p = cellToWorld(level, x, y);
      const k = x + ',' + y;
      if (bankSet.has(k)) {
        const bank = box(CELL * 0.99, 0.36, CELL * 0.99, MAT.grass, p.x, -0.04, p.z);
        boardGroup.add(bank);
        // reeds + a tree or two on the banks
        for (let i = 0; i < 4; i++) {
          const reed = cyl(0.015, 0.03, 0.7 + Math.random() * 0.4,
            new THREE.MeshStandardMaterial({ color: PALETTE.reed, roughness: 1 }),
            p.x + (Math.random() - 0.5) * 1.2, 0.55, p.z + (Math.random() - 0.5) * 1.2, 5);
          reed.rotation.z = (Math.random() - 0.5) * 0.24;
          boardGroup.add(reed);
        }
        if ((x + y) % 2 === 0) {
          const tree = new THREE.Group();
          tree.position.set(p.x + 0.42, 0.3, p.z - 0.42); tree.scale.setScalar(0.72);
          tree.add(cyl(0.07, 0.11, 0.8, MAT.timberDark, 0, 0.4, 0, 8));
          const crownMat = new THREE.MeshStandardMaterial({ color: 0x3d6644, roughness: 1, flatShading: true });
          const c1 = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.5, 8), crownMat);
          c1.position.y = 1.45; c1.castShadow = true;
          const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.44, 1.1, 8), crownMat);
          c2.position.y = 2.15; c2.castShadow = true;
          tree.add(c1, c2);
          boardGroup.add(tree);
        }
        continue;
      }
      // water tile with a hand-laid checker of teals
      const shade = (x + y) % 2 === 0 ? 0x1f6a78 : 0x185664;
      const tile = new THREE.Mesh(new THREE.BoxGeometry(CELL * 0.985, 0.1, CELL * 0.985),
        new THREE.MeshStandardMaterial({ color: shade, roughness: 0.32, metalness: 0.08 }));
      tile.position.set(p.x, -0.16, p.z);
      tile.receiveShadow = true;
      boardGroup.add(tile);
      if (shallowSet.has(k)) {
        const sand = cyl(0.44, 0.58, 0.09, MAT.sand, p.x, -0.1, p.z, 18);
        boardGroup.add(sand);
      }
      if (shoalSet.has(k)) {
        for (let i = 0; i < 3; i++) {
          const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.2 + Math.random() * 0.15), MAT.rock);
          rock.position.set(p.x + (Math.random() - 0.5) * 0.65, -0.02 + i * 0.04, p.z + (Math.random() - 0.5) * 0.65);
          rock.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
          rock.castShadow = true; rock.receiveShadow = true;
          boardGroup.add(rock);
        }
        const foamRing = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.028, 8, 24), MAT.foam);
        foamRing.rotation.x = Math.PI / 2;
        foamRing.position.set(p.x, -0.08, p.z);
        boardGroup.add(foamRing);
      }
      const cur = currentAt(level, x, y);
      if (cur) {
        const chev = new THREE.Group();
        const armGeo = new THREE.BoxGeometry(0.52, 0.035, 0.13);
        const a1 = new THREE.Mesh(armGeo, MAT.foam);
        a1.rotation.y = 0.72; a1.position.set(-0.1, 0, -0.17);
        const a2 = new THREE.Mesh(armGeo, MAT.foam);
        a2.rotation.y = -0.72; a2.position.set(-0.1, 0, 0.17);
        chev.add(a1, a2);
        chev.position.set(p.x, -0.07, p.z);
        chev.rotation.y = { E: Math.PI, S: Math.PI / 2, W: 0, N: -Math.PI / 2 }[cur.dir];
        chev.userData = { base: p.clone(), dir: cur.dir, phase: (x * 3 + y * 7) % 5 };
        boardGroup.add(chev);
        chevrons.push(chev);
      }
      if (dockCells.has(k)) {
        const dock = new THREE.Group();
        dock.position.copy(p);
        for (let i = 0; i < 4; i++) {
          dock.add(box(CELL * 0.94, 0.09, 0.3, MAT.timber, 0, 0.06, -0.54 + i * 0.36));
        }
        [[-0.62, -0.62], [0.62, -0.62], [-0.62, 0.62], [0.62, 0.62]].forEach(([dx, dz]) => {
          dock.add(cyl(0.06, 0.06, 0.55, MAT.timberDark, dx, -0.12, dz, 8));
        });
        boardGroup.add(dock);
      }
    }
  }
  // Destination flags + lantern posts; waiting figures rebuilt by syncViews.
  level.passengers.forEach((p) => {
    const to = cellToWorld(level, p.to.x, p.to.y);
    const flag = new THREE.Group();
    flag.position.set(to.x + 0.55, 0.1, to.z - 0.55);
    flag.add(cyl(0.035, 0.045, 1.7, MAT.timberDark, 0, 0.85, 0, 8));
    const clothShape = new THREE.Shape();
    clothShape.moveTo(0, 0); clothShape.lineTo(0.62, -0.16); clothShape.lineTo(0, -0.34); clothShape.closePath();
    const cloth = new THREE.Mesh(new THREE.ShapeGeometry(clothShape),
      new THREE.MeshStandardMaterial({ color: CLOAKS[p.id], side: THREE.DoubleSide, roughness: 0.85 }));
    cloth.position.y = 1.68; cloth.castShadow = true;
    flag.add(cloth);
    flag.userData.cloth = cloth;
    boardGroup.add(flag);
    const post = makeLanternPost(1.45);
    const from = cellToWorld(level, p.from.x, p.from.y);
    post.position.set(from.x - 0.58, 0.1, from.z - 0.58);
    boardGroup.add(post);
    const post2 = makeLanternPost(1.45);
    post2.position.set(to.x - 0.58, 0.1, to.z + 0.58);
    post2.rotation.y = Math.PI;
    boardGroup.add(post2);
  });
  // Oil cans.
  (level.cans || []).forEach((can) => {
    const p = cellToWorld(level, can.x, can.y);
    const g = new THREE.Group();
    g.position.set(p.x + 0.42, 0.1, p.z + 0.42);
    g.add(cyl(0.17, 0.19, 0.42, new THREE.MeshStandardMaterial({
      color: PALETTE.amber, roughness: 0.45, metalness: 0.35 }), 0, 0.21, 0, 14));
    g.add(cyl(0.07, 0.07, 0.12, MAT.iron, 0, 0.48, 0, 10));
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.03, 8, 18, Math.PI), MAT.iron);
    handle.position.y = 0.44; handle.castShadow = true;
    g.add(handle);
    boardGroup.add(g);
    canViews.push(g);
  });
  // Bank lanterns lighting the way home (progression in the world:
  // delivered passengers wait under them — see syncViews).
  boardGroup.position.x = state.boardOffsetX;
  scene.add(boardGroup);
  fitCamera(level);
}

// A cargo crate: timber box, cross battens, canvas lid, a painted band
// in the cargo's colour so it reads as freight, not scenery.
const CARGO_BANDS = { tea: 0x6e8c4a, 'lamp-oil': 0xe8a33d, letters: 0x8c4a6e };
function makeCrate(id) {
  const g = new THREE.Group();
  g.add(box(0.52, 0.44, 0.52, MAT.timber, 0, 0.22, 0));
  g.add(box(0.56, 0.08, 0.56, MAT.cream, 0, 0.47, 0));
  [-0.18, 0.18].forEach((o) => {
    g.add(box(0.07, 0.46, 0.54, MAT.timberDark, o, 0.22, 0));
    g.add(box(0.54, 0.46, 0.07, MAT.timberDark, 0, 0.22, o));
  });
  const band = new THREE.MeshStandardMaterial({
    color: CARGO_BANDS[id] || PALETTE.rust, roughness: 0.8 });
  g.add(box(0.54, 0.11, 0.54, band, 0, 0.3, 0));
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

function syncViews(run) {
  const level = run.level;
  // Standing figures: waiting at from-dock, delivered at to-dock.
  passengerViews.forEach((v) => boardGroup.remove(v.group));
  passengerViews = [];
  run.passengers.forEach((p, i) => {
    const def = level.passengers[i];
    if (p.status === 'aboard') return;
    const cell = p.status === 'waiting' ? def.from : def.to;
    const pos = cellToWorld(level, cell.x, cell.y);
    const fig = makeFigure(p.id);
    fig.position.set(pos.x + (p.status === 'delivered' ? -0.3 : 0.28), 0.12, pos.z + 0.3);
    fig.rotation.y = p.status === 'delivered' ? -0.5 : 0.6;
    boardGroup.add(fig);
    passengerViews.push({ id: p.id, group: fig });
  });
  // Aboard figures seated on the bench.
  aboardGroup.clear();
  let seat = 0;
  run.passengers.forEach((p) => {
    if (p.status !== 'aboard') return;
    const fig = makeFigure(p.id, { seated: true });
    fig.position.set(-0.12 + (seat - 0.5) * 0.34, 0.62, 0);
    fig.rotation.y = Math.PI / 2;
    aboardGroup.add(fig);
    seat++;
  });
  canViews.forEach((g, i) => { g.visible = !run.cans[i]; });
  // Cargo crates: waiting at their dock, delivered at their landing,
  // aboard on the foredeck where the player can see the load.
  cargoViews.forEach((v) => boardGroup.remove(v.group));
  cargoViews = [];
  run.cargo.forEach((c, i) => {
    const def = level.cargo[i];
    if (c.status === 'aboard') {
      const crate = makeCrate(c.id);
      crate.scale.setScalar(0.72);
      crate.position.set(0.4, 0.44, i === 0 ? 0.2 : -0.2);
      aboardGroup.add(crate);
      return;
    }
    const cell = c.status === 'waiting' ? def.at : def.to;
    const pos = cellToWorld(level, cell.x, cell.y);
    const crate = makeCrate(c.id);
    crate.position.set(pos.x - 0.34, 0.12, pos.z + 0.34);
    crate.rotation.y = 0.4;
    boardGroup.add(crate);
    cargoViews.push({ id: c.id, group: crate });
  });
  // Lantern dims as oil runs low.
  if (level.oil) {
    const frac = Math.max(0, run.oil / level.oil.cap);
    ferryLanternLight.intensity = 4 + 12 * frac;
    ferryLanternGlass.material.emissiveIntensity = 0.7 + 1.9 * frac;
  } else {
    ferryLanternLight.intensity = 14;
    ferryLanternGlass.material.emissiveIntensity = 2.4;
  }
}

function fitCamera(level) {
  const aspect = renderer.domElement.clientWidth / Math.max(1, renderer.domElement.clientHeight);
  const span = Math.max(level.w, level.h * 1.25);
  // Wide crossings (9–10 cells) pull back further so the west dock
  // clears the manifest card and the east dock clears the compass.
  const pull = span > 8 ? 1.92 : 1.62;
  const dist = span * pull * Math.max(1, Math.pow(1.38 / Math.max(0.35, aspect), 0.85));
  camBase.set(0, dist * 0.74, dist * 0.86);
}

// Ferry visual motion: waypoint tween through move + drift cells.
let ferryTween = null;
function ferryWorldPos(level, x, y) {
  const p = cellToWorld(level, x, y);
  p.x += state.boardOffsetX;
  p.y = 0.02;
  return p;
}
function snapFerry(run) {
  ferry.position.copy(ferryWorldPos(run.level, run.x, run.y));
  ferryTween = null;
}
function tweenFerryThrough(level, points, done) {
  if (!points.length) { if (done) done(); return; }
  ferryTween = {
    points: points.map((p) => ferryWorldPos(level, p.x, p.y)),
    idx: 0, t: 0, from: ferry.position.clone(), done,
  };
  state.animating = true;
}

// ---------------------------------------------------------------- UI
const els = {
  hud: $('hud'), manifest: $('manifest'), compass: $('compass'),
  controls: $('controls-line'), toast: $('toast'), toastText: $('toast-text'),
  intro: $('intro'), introText: $('intro-text'), pops: $('pops'),
  sr: $('sr-status'), flash: $('flash'),
};
let toastTimer = null;
function toast(text, ms = 2600) {
  els.toastText.textContent = text;
  els.toast.classList.add('show');
  els.sr.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), ms);
}
function introCard(text) {
  els.introText.textContent = text;
  els.intro.classList.add('show');
  setTimeout(() => els.intro.classList.remove('show'), 2100);
}
function pop(text, worldPos) {
  const v = worldPos.clone().project(camera);
  const el = document.createElement('div');
  el.className = 'pop';
  el.textContent = text;
  el.style.left = ((v.x * 0.5 + 0.5) * 100) + '%';
  el.style.top = ((-v.y * 0.5 + 0.5) * 100) + '%';
  els.pops.appendChild(el);
  setTimeout(() => el.remove(), 1700);
}
function flashLantern() {
  if (!state.settings.flash) return;
  els.flash.style.transition = 'none';
  els.flash.style.opacity = '1';
  requestAnimationFrame(() => {
    els.flash.style.transition = 'opacity 0.55s ease';
    els.flash.style.opacity = '0';
  });
}

function showScreen(name) {
  ['menu', 'how', 'settings', 'pause', 'complete', 'gameover'].forEach((s) => {
    $('screen-' + s).classList.toggle('open', s === name);
  });
}
function setHudVisible(v) {
  [els.hud, els.manifest, els.compass, els.controls].forEach((el) =>
    el.classList.toggle('hidden', !v));
}

function cloakCss(id) {
  return '#' + (CLOAKS[id] || PALETTE.rust).toString(16).padStart(6, '0');
}
function updateHud() {
  const run = state.run;
  if (!run) return;
  const level = run.level;
  const lightLeft = level.budget - run.turn;
  $('hud-crossing').textContent = `Crossing ${level.id} — ${level.name}`;
  const lightEl = $('hud-light');
  lightEl.textContent = '☀ ' + lightLeft;
  lightEl.classList.toggle('low', lightLeft <= 3);
  $('hud-turns').textContent = `Pole ${run.turn} / ${level.budget} · par ${level.par}`;
  $('hud-score').textContent = run.score + ' pts';
  $('hud-light-bar').style.width = Math.max(0, (lightLeft / level.budget) * 100) + '%';
  const rows = $('manifest-rows');
  rows.innerHTML = '';
  run.passengers.forEach((p, i) => {
    const def = level.passengers[i];
    const row = document.createElement('div');
    row.className = 'manifest-row' + (p.status === 'delivered' ? ' delivered' : '');
    const where = p.status === 'delivered' ? 'ashore ✓'
      : p.status === 'aboard' ? 'aboard'
        : 'waiting';
    const patience = def.patience != null && p.status !== 'delivered'
      ? ` · patience ${Math.max(0, def.patience - run.turn)}` : '';
    row.innerHTML = `<span class="cloak-dot" style="background:${cloakCss(p.id)}"></span>` +
      `<span>${def.name}</span><span class="where">${where}${patience}</span>`;
    rows.appendChild(row);
  });
  run.cargo.forEach((c, i) => {
    const def = level.cargo[i];
    const row = document.createElement('div');
    row.className = 'manifest-row cargo-row' + (c.status === 'delivered' ? ' delivered' : '');
    const where = c.status === 'delivered' ? 'landed ✓'
      : c.status === 'aboard' ? 'aboard' : 'waiting';
    row.innerHTML = '<span class="crate-dot" aria-hidden="true"></span>' +
      `<span>${def.name}</span><span class="where">${where}</span>`;
    rows.appendChild(row);
  });
  const cargoChip = $('chip-cargo');
  const hasCargo = (level.cargo || []).length > 0;
  cargoChip.textContent = hasCargo ? 'Cargo' : 'Cargo\u00a0?';
  cargoChip.classList.toggle('chip-locked', !hasCargo);
  const oilLine = $('oil-line');
  if (level.oil) {
    const pips = '●'.repeat(Math.max(0, run.oil)) + '○'.repeat(Math.max(0, level.oil.cap - run.oil));
    oilLine.innerHTML = `Lantern oil <span class="oil-pips">${pips}</span> ${run.oil}/${level.oil.cap}`;
  } else {
    oilLine.textContent = 'Lantern full — no oil worries on this crossing.';
  }
  $('hint').textContent = level.hint;
}

function refreshMenu() {
  const cards = $('crossing-cards');
  cards.innerHTML = '';
  LEVELS.forEach((level) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'crossing-card';
    const locked = level.id > state.unlocked;
    btn.disabled = locked;
    const best = state.best[level.id];
    btn.innerHTML = `<span class="num">${locked ? '?' : level.id}</span>` +
      `<span class="name">${locked ? 'Unlit' : level.name}</span>` +
      `<span class="best">${locked ? 'locked' : best ? `best ${best.score} · rank ${best.rank}` : `par ${level.par}`}</span>`;
    btn.addEventListener('click', () => { ensureAudio(); sfx.press(); startCrossing(level.id); });
    btn.addEventListener('mouseenter', () => sfx.hover());
    cards.appendChild(btn);
  });
  $('btn-mute').textContent = state.muted ? 'Sound: off' : 'Sound: on';
  $('btn-mute-hud').textContent = state.muted ? '✕' : '♪';
}

// ---------------------------------------------------------------- flow
function startDemo() {
  const level = LEVELS[0];
  buildBoard(level);
  const run = createRun(level);
  state.demo = { run, path: solve(level) || [], idx: 0, nextAt: performance.now() + 700 };
  syncViews(run);
  snapFerry(run);
}
function toMenu() {
  state.screen = 'menu';
  state.overlay = null;
  state.run = null;
  state.boardOffsetX = 3.3;
  setHudVisible(false);
  refreshMenu();
  showScreen('menu');
  startDemo();
  $('btn-play').focus();
}
function startCrossing(id) {
  const level = levelById(id);
  if (!level) return;
  ensureAudio(); startMusic();
  state.levelId = id;
  state.screen = 'playing';
  state.demo = null;
  // Wide crossings sit right of centre so the west dock and ferry
  // clear the manifest card.
  state.boardOffsetX = level.w >= 9 ? 0.85 : 0;
  state.run = startRun(id);
  buildBoard(level);
  syncViews(state.run);
  snapFerry(state.run);
  setHudVisible(true);
  showScreen(null);
  updateHud();
  introCard(`Crossing ${level.id} — ${level.name}`);
  els.sr.textContent = `Crossing ${level.id}, ${level.name}. ${level.hint}`;
}

function finishCrossing() {
  const run = state.run;
  const level = run.level;
  if (run.phase === 'won') {
    const rank = rankFor(level, run.turn);
    const prev = state.best[level.id];
    if (!prev || run.score > prev.score) {
      state.best[level.id] = { score: run.score, rank, turns: run.turn };
      store.set('best', state.best);
    }
    if (level.id >= state.unlocked && level.id < LEVELS.length) {
      state.unlocked = level.id + 1;
      store.set('unlocked', state.unlocked);
    }
    state.screen = 'complete';
    $('complete-title').textContent = level.id >= LEVELS.length
      ? 'Every crossing lit' : 'Everyone ashore';
    $('complete-rank').textContent = rank;
    $('complete-line').textContent =
      `${level.name} landed in ${run.turn} poles (par ${level.par}, budget ${level.budget}).` +
      (level.id >= LEVELS.length ? ' The whole river is lit.' : '');
    $('complete-score').textContent = `${run.score} pts · best ${state.best[level.id].score} pts`;
    $('btn-next').textContent = level.id >= LEVELS.length ? 'Back to the dock' : 'Next crossing';
    sfx.win(); flashLantern();
    bumpFeedback('win');
    setTimeout(() => { if (state.screen === 'complete') { showScreen('complete'); $('btn-next').focus(); } }, 650);
  } else if (run.phase === 'failed') {
    state.screen = 'gameover';
    const titles = {
      'last-light': 'The last light faded',
      'empty-oil': 'The lantern guttered out',
      patience: 'A passenger walked home',
    };
    $('gameover-title').textContent = titles[run.failReason] || 'The crossing is lost';
    const failEvent = run.events.find((e) => e.type === 'failed');
    $('gameover-line').textContent = (failEvent && failEvent.text ? failEvent.text + ' ' : '') +
      `${deliveredCount(run)} of ${level.passengers.length} passengers ashore in ${run.turn} poles.`;
    $('gameover-score').textContent = `${run.score} pts`;
    sfx.lose();
    bumpFeedback('lose');
    setTimeout(() => { if (state.screen === 'gameover') { showScreen('gameover'); $('btn-retry').focus(); } }, 650);
  }
}

// The one public verb, shared by compass, keys and the test hook.
function doMove(action) {
  if (state.screen !== 'playing' || !state.run) return { ok: false, reason: 'not-playing' };
  ensureAudio(); startMusic();
  const run = state.run;
  const level = run.level;
  const res = act(run, action);
  if (!res.ok) {
    bumpFeedback('denied:' + res.reason);
    sfx.denied();
    toast(res.text);
    state.trauma = Math.min(1, state.trauma + 0.22);
    // Nudge toward the refused cell and back — the refusal is visible.
    const d = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0], wait: [0, 0] }[action] || [0, 0];
    const base = ferryWorldPos(level, run.x, run.y);
    ferryTween = {
      points: [base.clone().add(new THREE.Vector3(d[0] * 0.22, 0, d[1] * 0.22)), base],
      idx: 0, t: 0, from: ferry.position.clone(), done: null, fast: true,
    };
    state.animating = true;
    return res;
  }
  const waypoints = [];
  let deliveredNow = [];
  for (const e of res.events) {
    bumpFeedback(e.type);
    if (e.type === 'moved' || e.type === 'drifted') waypoints.push(e.to);
    if (e.type === 'boarded') { sfx.boarded(); toast(`${e.name} steps aboard.`); }
    if (e.type === 'delivered') { deliveredNow.push(e); }
    if (e.type === 'oil-refilled') { sfx.oil(); toast('Lantern refilled from the oil can.'); flashLantern(); }
    if (e.type === 'cargo-loaded') { sfx.boarded(); toast(`${e.name} loaded aboard.`); }
    if (e.type === 'cargo-delivered') {
      sfx.delivered();
      toast(`${e.name} landed.`);
      pop(`${e.name} +150`, ferry.position.clone().add(new THREE.Vector3(0, 1.6, 0)));
    }
    if (e.type === 'denied') { sfx.denied(); toast(e.text); }
    if (e.type === 'drift-blocked') toast('The current pushes, but the shoal holds you fast.');
  }
  sfx.pole();
  if (res.events.some((e) => e.type === 'drifted')) setTimeout(() => sfx.drift(), 240);
  tweenFerryThrough(level, waypoints, () => {
    syncViews(run);
    if (deliveredNow.length) {
      sfx.delivered();
      state.trauma = Math.min(1, state.trauma + 0.18);
      deliveredNow.forEach((e) => {
        toast(`${e.name} is ashore.`);
        pop(`${e.name} ashore +300`, ferry.position.clone().add(new THREE.Vector3(0, 1.6, 0)));
      });
      flashLantern();
    }
    if (run.phase !== 'playing') finishCrossing();
  });
  if (!waypoints.length) { // waited in place, no drift
    syncViews(run);
    if (run.phase !== 'playing') finishCrossing();
  }
  updateHud();
  const lightLeft = level.budget - run.turn;
  if (run.phase === 'playing' && lightLeft === 3) toast('Three poles of light left.');
  if (run.phase === 'playing' && level.oil && run.oil === 2) toast('The lantern oil is low — two poles left in it.');
  return res;
}

function pauseGame() {
  if (state.screen !== 'playing') return;
  state.screen = 'paused';
  showScreen('pause');
  $('btn-resume').focus();
}
function resumeGame() {
  if (state.screen !== 'paused') return;
  state.screen = 'playing';
  showScreen(null);
}

// ---------------------------------------------------------------- input
document.querySelectorAll('.compass-btn').forEach((btn) => {
  btn.addEventListener('click', () => doMove(btn.dataset.dir));
  btn.addEventListener('mouseenter', () => sfx.hover());
});
const KEY_DIRS = {
  ArrowUp: 'N', KeyW: 'N', ArrowDown: 'S', KeyS: 'S',
  ArrowRight: 'E', KeyD: 'E', ArrowLeft: 'W', KeyA: 'W', Space: 'wait',
};
window.addEventListener('keydown', (ev) => {
  if (ev.code === 'KeyM') { toggleMute(); return; }
  if (state.screen === 'playing') {
    if (KEY_DIRS[ev.code]) { ev.preventDefault(); doMove(KEY_DIRS[ev.code]); }
    else if (ev.code === 'KeyR') startCrossing(state.levelId);
    else if (ev.code === 'Escape') pauseGame();
  } else if (state.screen === 'paused' && ev.code === 'Escape') resumeGame();
  else if (state.screen === 'menu' && (ev.code === 'Enter' || ev.code === 'Space')) {
    if (document.activeElement === document.body) { ev.preventDefault(); startCrossing(Math.min(state.unlocked, LEVELS.length)); }
  }
});
function toggleMute() {
  state.muted = !state.muted;
  store.set('muted', state.muted);
  if (masterGain) masterGain.gain.value = state.muted ? 0 : 0.9;
  refreshMenu();
}
$('btn-play').addEventListener('click', () => { sfx.press(); startCrossing(Math.min(state.unlocked, LEVELS.length)); });
$('btn-how').addEventListener('click', () => { sfx.press(); state.overlay = 'how'; showScreen('how'); $('btn-how-back').focus(); });
$('btn-how-back').addEventListener('click', () => { sfx.press(); state.overlay = null; showScreen('menu'); $('btn-play').focus(); });
$('btn-settings').addEventListener('click', () => { sfx.press(); state.overlay = 'settings'; showScreen('settings'); $('btn-settings-back').focus(); });
$('btn-settings-back').addEventListener('click', () => { sfx.press(); state.overlay = null; showScreen('menu'); $('btn-play').focus(); });
$('btn-mute').addEventListener('click', () => { ensureAudio(); toggleMute(); });
$('btn-mute-hud').addEventListener('click', () => { ensureAudio(); toggleMute(); });
$('btn-pause').addEventListener('click', pauseGame);
$('btn-resume').addEventListener('click', resumeGame);
$('btn-restart-pause').addEventListener('click', () => startCrossing(state.levelId));
$('btn-quit-pause').addEventListener('click', toMenu);
$('btn-next').addEventListener('click', () => {
  if (state.levelId >= LEVELS.length) toMenu();
  else startCrossing(state.levelId + 1);
});
$('btn-replay').addEventListener('click', () => startCrossing(state.levelId));
$('btn-menu-complete').addEventListener('click', toMenu);
$('btn-retry').addEventListener('click', () => startCrossing(state.levelId));
$('btn-menu-gameover').addEventListener('click', toMenu);
$('chip-oil').addEventListener('click', () => {
  const run = state.run;
  toast(run && run.level.oil
    ? `Lantern oil: ${run.oil} of ${run.level.oil.cap} poles. Every pole burns one; an oil can refills it once.`
    : 'Lantern oil: this crossing is short enough that the lantern stays full. Later crossings run dry.');
});
$('chip-current').addEventListener('click', () => {
  const run = state.run;
  const here = run ? currentAt(run.level, run.x, run.y) : null;
  toast(here
    ? 'You are sitting in the current — it will carry you south after your next pole.'
    : 'Current: pale chevrons carry the ferry one cell downstream after every pole.');
});
$('chip-cargo').addEventListener('click', () => {
  const level = state.run ? state.run.level : null;
  if (level && (level.cargo || []).length) {
    const names = level.cargo.map((c) => c.name).join(' and ');
    toast(`Cargo: ${names} must land too. Light tonight — a heavier load would change how the current takes the ferry.`);
  } else {
    toast('Cargo manifest — no freight on this crossing. Heavy crates change how the current takes the ferry.');
  }
});
document.querySelectorAll('.btn, .chip, .icon-btn').forEach((el) => {
  el.addEventListener('mouseenter', () => { if (audioCtx) sfx.hover(); });
});

// Settings
function applySettings() {
  const s = state.settings;
  $('set-shake').checked = s.shake;
  $('set-flash').checked = s.flash;
  $('set-music').checked = s.music;
  $('set-text').checked = s.text;
  $('set-contrast').checked = s.contrast;
  document.body.classList.toggle('large-text', s.text);
  document.body.classList.toggle('high-contrast', s.contrast);
  store.set('settings', s);
}
[['set-shake', 'shake'], ['set-flash', 'flash'], ['set-music', 'music'],
 ['set-text', 'text'], ['set-contrast', 'contrast']].forEach(([id, key]) => {
  $(id).addEventListener('change', (ev) => { state.settings[key] = ev.target.checked; applySettings(); });
});
applySettings();

// ---------------------------------------------------------------- loop
function onResize() {
  const w = window.innerWidth; const h = window.innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const level = state.run ? state.run.level : LEVELS[0];
  fitCamera(level);
}
window.addEventListener('resize', onResize);
onResize();
renderer.domElement.addEventListener('webglcontextlost', (ev) => {
  ev.preventDefault();
  toast('The river went dark for a moment — restoring…');
});

let lastTime = performance.now();
let elapsed = 0;
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  elapsed += dt;

  // Menu demo: the solver route poles itself behind the panel.
  if (state.screen === 'menu' && state.demo && !ferryTween) {
    if (now >= state.demo.nextAt) {
      state.demo.nextAt = now + 850;
      const demo = state.demo;
      if (demo.idx >= demo.path.length) {
        demo.run = createRun(LEVELS[0]);
        demo.idx = 0;
        syncViews(demo.run);
        snapFerry(demo.run);
      } else {
        const res = act(demo.run, demo.path[demo.idx++]);
        const pts = res.events.filter((e) => e.type === 'moved' || e.type === 'drifted').map((e) => e.to);
        tweenFerryThrough(LEVELS[0], pts, () => syncViews(demo.run));
      }
    }
  }

  // Ferry tween (move, then drift, as separate readable beats).
  if (ferryTween) {
    const tw = ferryTween;
    tw.t += dt / (tw.fast ? 0.13 : 0.3);
    const target = tw.points[tw.idx];
    const k = Math.min(1, tw.t);
    const ease = 1 - Math.pow(1 - k, 3);
    ferry.position.lerpVectors(tw.from, target, ease);
    ferry.position.y = 0.02 + Math.sin(k * Math.PI) * 0.05;
    const dir = target.clone().sub(tw.from);
    if (dir.lengthSq() > 0.001) {
      const targetYaw = Math.atan2(-dir.z, dir.x);
      let dy = targetYaw - ferry.rotation.y;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      ferry.rotation.y += dy * Math.min(1, dt * 7);
    }
    if (k >= 1) {
      splash(ferry.position.x, 0.05, ferry.position.z, 10, 0.8);
      tw.idx++; tw.t = 0; tw.from = ferry.position.clone();
      if (tw.idx >= tw.points.length) {
        const done = tw.done;
        ferryTween = null;
        state.animating = false;
        ferry.position.y = 0.02;
        if (done) done();
      }
    }
  }

  // Idle life: bob, rock, lantern flicker, chevron flow, water drift.
  if (!ferryTween) {
    ferry.position.y = 0.02 + Math.sin(elapsed * 1.6) * 0.03;
  }
  ferry.rotation.z = Math.sin(elapsed * 1.3) * 0.022;
  ferry.rotation.x = Math.sin(elapsed * 1.7 + 1) * 0.016;
  const flicker = 0.92 + Math.sin(elapsed * 11) * 0.05 + Math.sin(elapsed * 23 + 2) * 0.04;
  if (state.run && state.run.level.oil) {
    const frac = Math.max(0, state.run.oil / state.run.level.oil.cap);
    ferryLanternLight.intensity = (4 + 12 * frac) * flicker;
  } else {
    ferryLanternLight.intensity = 14 * flicker;
  }
  chevrons.forEach((chev) => {
    const { base, dir, phase } = chev.userData;
    const flow = ((elapsed * 0.55 + phase * 0.37) % 1 - 0.5) * 0.55;
    const d = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] }[dir];
    chev.position.set(base.x + d[0] * flow, -0.07 + Math.sin(elapsed * 2 + phase) * 0.012, base.z + d[1] * flow);
    const s = 1 - Math.abs(flow) * 0.35;
    chev.scale.set(s, 1, s);
  });
  waterTex.offset.x = (elapsed * 0.008) % 1;
  waterTex.offset.y = (elapsed * 0.003) % 1;

  // Wake particles.
  for (let j = 0; j < WAKE_N; j++) {
    if (wakeLife[j] <= 0) { wakePos[j * 3 + 1] = -5; continue; }
    wakeLife[j] -= dt;
    wakeVel[j * 3 + 1] -= 2.6 * dt;
    wakePos[j * 3] += wakeVel[j * 3] * dt;
    wakePos[j * 3 + 1] += wakeVel[j * 3 + 1] * dt;
    wakePos[j * 3 + 2] += wakeVel[j * 3 + 2] * dt;
    if (wakePos[j * 3 + 1] < -0.1) wakeLife[j] = 0;
  }
  wakeGeo.attributes.position.needsUpdate = true;

  // Board offset eases between menu framing and play framing.
  if (boardGroup) {
    const targetX = state.screen === 'menu' ? 3.3 : state.boardOffsetX;
    boardGroup.position.x += (targetX - boardGroup.position.x) * Math.min(1, dt * 3);
    if (!ferryTween && state.screen === 'menu' && state.demo) {
      const p = cellToWorld(LEVELS[0], state.demo.run.x, state.demo.run.y);
      ferry.position.x = p.x + boardGroup.position.x;
      ferry.position.z = p.z;
    }
  }

  // Trauma shake on a visual-only camera offset.
  state.trauma = Math.max(0, state.trauma - dt * 2.2);
  const shake = state.settings.shake ? state.trauma * state.trauma : 0;
  camera.position.set(
    camBase.x + (Math.random() - 0.5) * shake * 0.5,
    camBase.y + (Math.random() - 0.5) * shake * 0.35,
    camBase.z);
  camera.lookAt(state.screen === 'menu' ? 1.6 : 0, 0, 0.2);

  renderer.render(scene, camera);
}

// ---------------------------------------------------------------- boot + hook
const deepLink = parseInt(params.get('crossing'), 10);
if (deepLink && levelById(deepLink)) {
  state.unlocked = Math.max(state.unlocked, deepLink);
  startCrossing(deepLink);
} else {
  toMenu();
}
requestAnimationFrame(animate);

window.__lanternferry = {
  version: VERSION,
  levels() {
    return LEVELS.map((l) => ({ id: l.id, name: l.name, par: l.par, budget: l.budget }));
  },
  info() {
    const run = state.run;
    return {
      screen: state.screen, overlay: state.overlay, levelId: state.levelId,
      unlocked: state.unlocked, animating: state.animating,
      feedback: { ...state.feedback },
      audio: { started: !!audioCtx, muted: state.muted, music: state.settings.music },
      settings: { ...state.settings },
      run: run ? {
        turn: run.turn, phase: run.phase, failReason: run.failReason,
        x: run.x, y: run.y, oil: run.oil, score: run.score,
        par: run.level.par, budget: run.level.budget,
        deniedReason: run.deniedReason,
        aboard: aboardCount(run), delivered: deliveredCount(run),
        passengers: run.passengers.map((p) => ({ id: p.id, status: p.status })),
        cargo: run.cargo.map((c) => ({ id: c.id, status: c.status })),
      } : null,
      demo: state.demo ? { idx: state.demo.idx, phase: state.demo.run.phase } : null,
    };
  },
  state: {
    get screen() { return state.screen; },
    get levelId() { return state.levelId; },
  },
  move(action) { return doMove(action); },
  start(id) { startCrossing(id); },
  restart() { startCrossing(state.levelId); },
  menu() { toMenu(); },
  solveCurrent() {
    return state.run ? solve(state.run.level) : null;
  },
};
