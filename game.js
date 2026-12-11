// Lantern Ferry v0.5.0 — 3D river-ferry puzzle (Three.js 0.160.0,
// pinned CDN import map, no build step). The sim lives in physics.js
// (pure, deterministic); this file is scene, UI, juice and sound.
// One verb: pole the ferry one cell. Discrete taps only. No oracle:
// current chevrons, passengers and oil show where things ARE.
import * as THREE from 'three';
import {
  VERSION, LEVELS, CLOAKS, levelById, startRun, createRun, act, solve,
  rankFor, aboardCount, deliveredCount, currentAt, cargoWeight, DIRS,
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
  boardOffsetX: 4.4, // menu framing: river sits right of the panel
  // M3 feel state (visual only, never sim): lantern flare/gutter,
  // poler dip, ferry lean, chevron pulse, HUD score counting.
  lanternFlare: 0, lanternGutter: 0, gutterTarget: 0,
  poleAnim: 0, ferryLean: 0, chevronPulse: 0,
  displayedScore: 0, scoreTarget: 0, prevScore: 0,
  prevStatus: {}, // manifest id -> status, for row-change highlight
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
  waited() { noiseBurst(0.16, 0.05, 500); tone(330, 0.22, { type: 'sine', gain: 0.035, slide: 294 }); },
  drift() { noiseBurst(0.3, 0.1, 600); tone(262, 0.24, { type: 'sine', gain: 0.06, slide: 330 }); },
  driftBlocked() { tone(87, 0.2, { type: 'triangle', gain: 0.11, slide: 65 }); noiseBurst(0.14, 0.1, 350); },
  // Denied pitch names the category: hull refusals knock low, a full
  // bench chatters, a dry lantern sputters down.
  denied(reason = '') {
    if (reason === 'bench-full') {
      tone(392, 0.09, { type: 'square', gain: 0.045 });
      tone(330, 0.12, { type: 'square', gain: 0.045, delay: 0.09 });
    } else if (reason === 'empty-oil') {
      tone(220, 0.28, { type: 'triangle', gain: 0.08, slide: 98 });
      noiseBurst(0.1, 0.06, 700);
    } else {
      tone(110, 0.16, { type: 'square', gain: 0.06, slide: 82 });
      noiseBurst(0.08, 0.08, 400);
    }
  },
  boarded() { tone(523, 0.14, { gain: 0.1 }); tone(659, 0.18, { gain: 0.1, delay: 0.09 }); },
  cargoLoaded() { noiseBurst(0.1, 0.12, 320); tone(174, 0.16, { type: 'triangle', gain: 0.09, slide: 131 }); tone(349, 0.12, { gain: 0.05, delay: 0.08 }); },
  delivered() { [523, 659, 784].forEach((f, i) => tone(f, 0.22, { gain: 0.11, delay: i * 0.1 })); },
  cargoDelivered() { [440, 587].forEach((f, i) => tone(f, 0.2, { type: 'triangle', gain: 0.1, delay: i * 0.11 })); noiseBurst(0.08, 0.06, 420); },
  oil() { tone(392, 0.16, { type: 'triangle', gain: 0.1 }); tone(587, 0.24, { gain: 0.1, delay: 0.1 }); noiseBurst(0.18, 0.05, 1400); },
  restart() { noiseBurst(0.14, 0.07, 1100); [330, 494].forEach((f, i) => tone(f, 0.2, { type: 'triangle', gain: 0.08, delay: i * 0.09 })); },
  hover() { tone(880, 0.05, { gain: 0.025 }); },
  press() { tone(440, 0.08, { type: 'triangle', gain: 0.07 }); },
  win() { [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, 0.34, { gain: 0.12, delay: i * 0.13 })); },
  lose() { [330, 262, 196, 147].forEach((f, i) => tone(f, 0.36, { type: 'triangle', gain: 0.11, delay: i * 0.16 })); },
};
// Generative river music, layered by passengers ashore (M3):
//   layer 0 — nobody ashore: low drone + sparse pentatonic pluck
//   layer 1 — first passenger ashore: a harmony fifth joins
//   layer 2 — half (or more) ashore: octave sparkle + answering pluck
//   layer 3 — everyone ashore: the full lift, brighter and busier
// Low light (<=3) or low oil (<=2) adds tension colour: the pluck
// thins out and leans on a flattened note, without nagging.
const SCALE = [220, 262, 294, 330, 392, 440, 523];
function musicState() {
  const run = state.run;
  const total = run ? run.level.passengers.length : 0;
  const delivered = run ? deliveredCount(run) : 0;
  let layer = 0;
  if (total > 0 && delivered >= total) layer = 3;
  else if (total > 0 && delivered * 2 >= total && delivered > 0) layer = 2;
  else if (delivered > 0) layer = 1;
  const tension = !!(run && state.screen === 'playing' &&
    ((run.level.budget - run.turn) <= 3 || (run.level.oil && run.oil <= 2)));
  return { layer, delivered, total, tension };
}
function musicTick() {
  if (!audioCtx || state.muted || !state.settings.music) return;
  if (!['playing', 'menu', 'complete'].includes(state.screen)) return;
  musicStep++;
  const { layer, tension } = musicState();
  const lift = [1, 1.125, 1.25, 1.5][layer];
  if (musicStep % 4 === 0) {
    tone(110 * (tension ? 0.94 : lift), 1.6, { type: 'triangle', gain: 0.045 });
    if (layer >= 1) tone(165 * lift, 1.5, { type: 'sine', gain: 0.03 });
  }
  if (tension && musicStep % 2 === 1) return; // sparser under tension
  let note = SCALE[(musicStep * 3 + Math.floor(musicStep / 4)) % SCALE.length];
  if (tension && musicStep % 4 === 2) note *= Math.pow(2, -1 / 12); // flattened colour
  tone(note * lift, 0.7, { type: 'triangle', gain: 0.05 });
  if (layer >= 1 && musicStep % 2 === 0) tone(note * 1.5 * lift, 0.55, { gain: 0.022 });
  if (layer >= 2 && musicStep % 4 === 3) tone(note * 2 * lift, 0.5, { gain: 0.028 });
  if (layer >= 3 && musicStep % 2 === 1) {
    tone(SCALE[(musicStep * 5) % SCALE.length] * lift, 0.45, { type: 'triangle', gain: 0.035, delay: 0.16 });
  }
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
renderer.toneMappingExposure = 1.5;
wrap.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x54304e, 34, 86);
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120);
const camBase = new THREE.Vector3(0, 11.5, 11);
camera.position.copy(camBase);

const hemi = new THREE.HemisphereLight(0xc4a4d8, 0x1e565e, 1.55);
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
// M5: per-cell river texture — ripple strokes + depth mottling, so the
// board reads as water, not a checkerboard. Tint varies per cell.
const tileTex = canvasTexture(256, (g, s) => {
  const grad = g.createLinearGradient(0, 0, s, s);
  grad.addColorStop(0, '#1d6a76'); grad.addColorStop(0.55, '#175a68');
  grad.addColorStop(1, '#124e5e');
  g.fillStyle = grad; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 26; i++) { // deep mottling
    g.fillStyle = `rgba(${8 + Math.random() * 20},${52 + Math.random() * 30},${64 + Math.random() * 26},0.20)`;
    g.beginPath();
    g.ellipse(Math.random() * s, Math.random() * s, 22 + Math.random() * 52, 9 + Math.random() * 18, Math.random() * 0.6 - 0.3, 0, 7);
    g.fill();
  }
  for (let i = 0; i < 90; i++) { // ripple strokes catching dusk
    const warm = Math.random() < 0.22;
    g.strokeStyle = warm
      ? `rgba(255,${170 + Math.random() * 50},110,${0.10 + Math.random() * 0.20})`
      : `rgba(${150 + Math.random() * 70},${215 + Math.random() * 30},220,${0.08 + Math.random() * 0.22})`;
    g.lineWidth = 1 + Math.random() * 2.2;
    const x = Math.random() * s; const y = Math.random() * s; const len = 16 + Math.random() * 58;
    g.beginPath(); g.moveTo(x, y);
    g.quadraticCurveTo(x + len / 2, y + Math.random() * 6 - 3, x + len, y);
    g.stroke();
  }
});
const grassTex = canvasTexture(128, (g, s) => {
  g.fillStyle = '#49683e'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 900; i++) {
    g.strokeStyle = `rgba(${52 + Math.random() * 60},${96 + Math.random() * 70},${44 + Math.random() * 34},0.55)`;
    const x = Math.random() * s; const y = Math.random() * s;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.random() * 4 - 2, y - 3 - Math.random() * 6); g.stroke();
  }
  for (let i = 0; i < 14; i++) { // dusk flowers
    g.fillStyle = ['#e8a33d', '#d97a9a', '#f3e6c8'][i % 3];
    g.beginPath(); g.arc(Math.random() * s, Math.random() * s, 1.8, 0, 7); g.fill();
  }
});
const hullTex = canvasTexture(128, (g, s) => {
  g.fillStyle = '#7a3b2e'; g.fillRect(0, 0, s, s);
  for (let r = 0; r < 4; r++) { // strakes
    g.fillStyle = `rgba(0,0,0,${0.16 + r * 0.05})`;
    g.fillRect(0, r * 32 + 28, s, 4);
    g.fillStyle = 'rgba(255,190,130,0.10)';
    g.fillRect(0, r * 32 + 2, s, 3);
  }
  for (let i = 0; i < 60; i++) {
    g.strokeStyle = `rgba(46,20,14,${0.18 + Math.random() * 0.3})`;
    g.lineWidth = 1;
    const y = Math.random() * s;
    g.beginPath(); g.moveTo(0, y); g.lineTo(s, y + Math.random() * 4 - 2); g.stroke();
  }
});
// Radial glow sprite texture (lantern halos, moon glitter).
const glowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,214,140,0.95)');
  grad.addColorStop(0.35, 'rgba(255,170,80,0.42)');
  grad.addColorStop(1, 'rgba(255,150,60,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
})();
function glowSprite(scale, opacity = 0.85) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, transparent: true, opacity,
    blending: THREE.AdditiveBlending, depthWrite: false }));
  sp.scale.setScalar(scale);
  return sp;
}

const MAT = {
  timber: new THREE.MeshStandardMaterial({ map: timberTex, roughness: 0.9 }),
  timberDark: new THREE.MeshStandardMaterial({ color: PALETTE.timberDark, roughness: 0.95 }),
  cream: new THREE.MeshStandardMaterial({ map: weaveTex, roughness: 0.85 }),
  creamPlain: new THREE.MeshStandardMaterial({ color: PALETTE.cream, roughness: 0.85 }),
  hull: new THREE.MeshStandardMaterial({ map: hullTex, roughness: 0.78 }),
  hullTrim: new THREE.MeshStandardMaterial({ color: PALETTE.amber, roughness: 0.6 }),
  grass: new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1 }),
  sand: new THREE.MeshStandardMaterial({ color: 0xae8f5c, roughness: 1 }),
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
  moon.position.set(-15, 11.5, -40); moon.lookAt(0, 4, 0);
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

  // M5 layered backdrop: two plum ridges, a tree line, and the far-bank
  // village with lit windows — the shore the ferry serves. All behind
  // the board (z < -10), never intruding on the playfield.
  const ridgeMat = new THREE.MeshStandardMaterial({ color: 0x402a58, roughness: 1, flatShading: true });
  const ridgeMat2 = new THREE.MeshStandardMaterial({ color: 0x2c3a44, roughness: 1, flatShading: true });
  [[-24, -40, 20, 10, ridgeMat], [2, -44, 26, 12, ridgeMat], [26, -38, 18, 9, ridgeMat2],
   [-34, -30, 16, 7, ridgeMat2], [36, -28, 16, 8, ridgeMat]].forEach(([x, z, r, h, mat]) => {
    const hill = new THREE.Mesh(new THREE.ConeGeometry(r, h, 9), mat);
    hill.position.set(x, h / 2 - 1.2, z);
    hill.rotation.y = Math.random() * Math.PI;
    scene.add(hill);
  });
  // Far bank strip + village silhouettes with amber windows.
  const farBank = new THREE.Mesh(new THREE.BoxGeometry(76, 1.1, 7),
    new THREE.MeshStandardMaterial({ color: 0x2e4a34, roughness: 1 }));
  farBank.position.set(0, -0.15, -13.2);
  scene.add(farBank);
  const houseWall = new THREE.MeshStandardMaterial({ color: 0x4a3648, roughness: 1 });
  const houseWall2 = new THREE.MeshStandardMaterial({ color: 0x5a4038, roughness: 1 });
  const roofMatFar = new THREE.MeshStandardMaterial({ color: 0x33223c, roughness: 1, flatShading: true });
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0xffc766, emissive: 0xe8890c, emissiveIntensity: 2.2, roughness: 0.4 });
  for (let i = 0; i < 11; i++) {
    const hx = -30 + i * 6 + (Math.random() - 0.5) * 2.4;
    const hw = 2.6 + Math.random() * 1.8; const hh = 1.7 + Math.random() * 1.3;
    const house = new THREE.Group();
    house.position.set(hx, 0.4, -14.0 - Math.random() * 1.8);
    const walls = new THREE.Mesh(new THREE.BoxGeometry(hw, hh, 2.2), i % 2 ? houseWall : houseWall2);
    walls.position.y = hh / 2;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(hw * 0.78, 1.25, 4), roofMatFar);
    roof.position.y = hh + 0.6; roof.rotation.y = Math.PI / 4; roof.scale.z = 0.72;
    house.add(walls, roof);
    const nw = 2 + Math.floor(Math.random() * 3);
    for (let wI = 0; wI < nw; wI++) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.44), windowMat);
      win.position.set((Math.random() - 0.5) * (hw - 0.8), 0.5 + Math.random() * (hh - 0.9), 1.12);
      house.add(win);
    }
    if (i % 3 === 0) { // chimney with a wisp of lamplight glow
      const chim = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.9, 0.36), houseWall2);
      chim.position.set(hw * 0.28, hh + 0.9, 0);
      house.add(chim);
    }
    scene.add(house);
  }
  // Tree line between village and water.
  const pineMat = new THREE.MeshStandardMaterial({ color: 0x24402e, roughness: 1, flatShading: true });
  const pineMat2 = new THREE.MeshStandardMaterial({ color: 0x2e5238, roughness: 1, flatShading: true });
  for (let i = 0; i < 34; i++) {
    const tx = -36 + i * 2.15 + (Math.random() - 0.5) * 1.2;
    const th = 1.7 + Math.random() * 1.9;
    const pine = new THREE.Mesh(new THREE.ConeGeometry(0.85 + Math.random() * 0.5, th, 7),
      i % 2 ? pineMat : pineMat2);
    pine.position.set(tx, th / 2 + 0.25, -11.6 - Math.random() * 1.2);
    scene.add(pine);
  }
  // String of shore lanterns along the far bank — home lights.
  const shoreGlow = [];
  for (let i = 0; i < 9; i++) {
    const lx = -26 + i * 6.5;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.0, 6),
      new THREE.MeshStandardMaterial({ color: 0x3d2c20, roughness: 1 }));
    post.position.set(lx, 1.0, -10.7);
    scene.add(post);
    const lampBox = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.34), windowMat);
    lampBox.position.set(lx, 2.05, -10.7);
    scene.add(lampBox);
    const gl = glowSprite(2.6, 0.5);
    gl.position.copy(lampBox.position);
    scene.add(gl);
    shoreGlow.push(gl);
  }
  scene.userData.shoreGlow = shoreGlow;
  // Mist bands drifting over the far water.
  const mistMat = new THREE.MeshBasicMaterial({
    color: 0xc9a8c8, transparent: true, opacity: 0.10, depthWrite: false });
  const mists = [];
  [[0, 1.15, -10.6, 64, 1.5], [-8, 0.75, -8.8, 48, 1.0], [10, 1.5, -12.2, 56, 1.8]].forEach(([x, y, z, w, h]) => {
    const mist = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mistMat);
    mist.position.set(x, y, z);
    scene.add(mist);
    mists.push(mist);
  });
  scene.userData.mists = mists;

  const water = new THREE.Mesh(new THREE.PlaneGeometry(110, 80),
    new THREE.MeshStandardMaterial({ map: waterTex, roughness: 0.3, metalness: 0.12,
      color: 0xd4e6e2 }));
  water.rotation.x = -Math.PI / 2;
  water.position.y = -0.34;
  water.receiveShadow = true;
  scene.add(water);
  // Moon-glitter path + floating paper lanterns on the open river.
  const floaters = [];
  for (let i = 0; i < 14; i++) {
    const g = new THREE.Group();
    const side = i % 2 ? 1 : -1;
    g.position.set(side * (10.5 + Math.random() * 13), -0.22, -9 + Math.random() * 17);
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.26, 0.34, 10),
      new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xf08c1e,
        emissiveIntensity: 1.5, roughness: 0.8 }));
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.16, 10),
      new THREE.MeshStandardMaterial({ color: 0x7a3b2e, roughness: 0.9 }));
    cap.position.y = 0.45;
    g.add(cap);
    shade.position.y = 0.2;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.07, 10),
      new THREE.MeshStandardMaterial({ color: 0x5a4230, roughness: 1 }));
    base.position.y = 0.03;
    const gl = glowSprite(1.45, 0.5);
    gl.position.y = 0.28;
    g.add(base, shade, gl);
    g.userData = { phase: Math.random() * 9, drift: 0.12 + Math.random() * 0.2, x0: g.position.x };
    scene.add(g);
    floaters.push(g);
  }
  scene.userData.floaters = floaters;
  // Fireflies over the banks.
  const flyGeo = new THREE.BufferGeometry();
  const flyPos = new Float32Array(90 * 3);
  for (let i = 0; i < 90; i++) {
    flyPos[i * 3] = (Math.random() - 0.5) * 34;
    flyPos[i * 3 + 1] = 0.5 + Math.random() * 2.6;
    flyPos[i * 3 + 2] = -11 + Math.random() * 20;
  }
  flyGeo.setAttribute('position', new THREE.BufferAttribute(flyPos, 3));
  const flies = new THREE.Points(flyGeo, new THREE.PointsMaterial({
    color: 0xffd98a, size: 0.11, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(flies);
  scene.userData.flies = flies;
  // Foreground reed silhouettes framing the bottom corners.
  const fgReedMat = new THREE.MeshStandardMaterial({ color: 0x1e3a2a, roughness: 1 });
  [[-11.5, 8.6], [-10.2, 9.4], [11.5, 8.6], [10.4, 9.6], [-12.6, 7.4], [12.6, 7.2]].forEach(([x, z]) => {
    for (let i = 0; i < 7; i++) {
      const h = 1.6 + Math.random() * 1.7;
      const reed = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.045, h, 5), fgReedMat);
      reed.position.set(x + (Math.random() - 0.5) * 1.1, h / 2 - 0.3, z + (Math.random() - 0.5) * 0.7);
      reed.rotation.z = (Math.random() - 0.5) * 0.22;
      scene.add(reed);
      if (Math.random() < 0.5) {
        const head = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.42, 7),
          new THREE.MeshStandardMaterial({ color: 0x4a3220, roughness: 1 }));
        head.position.set(reed.position.x, h - 0.42, reed.position.z);
        head.rotation.z = reed.rotation.z;
        scene.add(head);
      }
    }
  });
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
  // M5 authored figure: cloak hem trim, arms, a traveller's satchel.
  const hem = new THREE.Mesh(new THREE.TorusGeometry(seated ? 0.22 : 0.235, 0.028, 6, 18), MAT.creamPlain);
  hem.rotation.x = Math.PI / 2;
  hem.position.y = 0.045;
  g.add(hem);
  [-1, 1].forEach((side) => {
    const arm = cyl(0.04, 0.05, seated ? 0.3 : 0.4, cloak, side * 0.19, seated ? 0.3 : 0.42, 0.03, 7);
    arm.rotation.z = side * 0.38;
    arm.rotation.x = seated ? -0.55 : -0.12;
    g.add(arm);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 7), MAT.skin);
    hand.position.set(side * 0.26, seated ? 0.18 : 0.24, seated ? 0.14 : 0.06);
    g.add(hand);
  });
  const satchel = box(0.17, 0.2, 0.09, MAT.timber, 0.2, seated ? 0.24 : 0.34, -0.1);
  satchel.rotation.z = 0.12;
  g.add(satchel);
  g.add(box(0.18, 0.06, 0.1, MAT.hullTrim, 0.2, (seated ? 0.24 : 0.34) + 0.09, -0.1));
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
  const gl = glowSprite(1.65, 0.6);
  lamp.add(gl);
  g.add(lamp);
  g.userData.lamp = lamp;
  return g;
}

// --- the ferry (hero) --------------------------------------------------------
const ferry = new THREE.Group();
let ferryLanternLight = null;
let ferryLanternGlass = null;
let ferryLanternLamp = null; // lamp group, scaled on refill flare
let polerGroup = null;       // M3: dip animation on every pole
let poleMesh = null;
let polerArm = null;
let aboardGroup = null;
let ferryGlow = null;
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
  // M5 hero authoring: gunwale strake, painted bow eyes (river custom —
  // the ferry must see her way home), bench cushions, rope coils.
  [-1, 1].forEach((side) => {
    ferry.add(box(1.28, 0.09, 0.07, MAT.hullTrim, 0, 0.4, side * 0.4));
    const eye = new THREE.Mesh(new THREE.CircleGeometry(0.085, 18),
      new THREE.MeshStandardMaterial({ color: 0xf3e6c8, roughness: 0.6 }));
    eye.position.set(0.52, 0.27, side * 0.405);
    if (side < 0) eye.rotation.y = Math.PI;
    ferry.add(eye);
    const pupil = new THREE.Mesh(new THREE.CircleGeometry(0.04, 14),
      new THREE.MeshStandardMaterial({ color: 0x241630, roughness: 0.6 }));
    pupil.position.set(0.55, 0.27, side * 0.412);
    if (side < 0) pupil.rotation.y = Math.PI;
    ferry.add(pupil);
  });
  [-0.3, 0.06].forEach((x, i) => {
    ferry.add(box(0.3, 0.06, 0.3,
      new THREE.MeshStandardMaterial({ color: i ? 0x8c4a6e : 0x2a7a84, roughness: 0.95 }),
      x, 0.65, 0));
  });
  const coil = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.045, 7, 18),
    new THREE.MeshStandardMaterial({ color: 0xb3945e, roughness: 1 }));
  coil.rotation.x = Math.PI / 2;
  coil.position.set(0.48, 0.47, -0.28);
  coil.castShadow = true;
  ferry.add(coil);
  ferry.add(cyl(0.09, 0.11, 0.24, MAT.timber, -0.52, 0.56, -0.3, 10)); // bucket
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
  // Scalloped canvas fringe + a string of mini lanterns under the eaves.
  [-1, 1].forEach((side) => {
    for (let i = 0; i < 7; i++) {
      const scallop = new THREE.Mesh(new THREE.SphereGeometry(0.075, 9, 7),
        i % 2 ? MAT.creamPlain : new THREE.MeshStandardMaterial({ color: 0xc8543c, roughness: 0.9 }));
      scallop.position.set(-0.56 + i * 0.175, 1.66, side * 0.45);
      scallop.scale.y = 0.72;
      ferry.add(scallop);
    }
  });
  for (let i = 0; i < 4; i++) {
    const mini = new THREE.Group();
    mini.position.set(-0.42 + i * 0.27, 1.52, 0.42);
    mini.add(cyl(0.012, 0.012, 0.12, MAT.timberDark, 0, 0.08, 0, 5));
    mini.add(box(0.09, 0.12, 0.09, MAT.lanternGlass, 0, -0.03, 0));
    ferry.add(mini);
  }
  // Lantern mast at the bow — the light the whole game is named for.
  ferry.add(cyl(0.04, 0.055, 1.5, MAT.timberDark, 0.62, 1.1, 0, 8));
  ferry.add(box(0.34, 0.05, 0.05, MAT.timberDark, 0.74, 1.82, 0));
  const lamp = new THREE.Group(); lamp.position.set(0.88, 1.58, 0);
  lamp.add(box(0.26, 0.05, 0.26, MAT.iron, 0, 0.18, 0));
  ferryLanternGlass = box(0.21, 0.3, 0.21, MAT.lanternGlass.clone(), 0, 0, 0);
  lamp.add(ferryLanternGlass);
  lamp.add(box(0.26, 0.05, 0.26, MAT.iron, 0, -0.18, 0));
  ferryLanternLamp = lamp;
  ferry.add(lamp);
  ferryLanternLight = new THREE.PointLight(PALETTE.amber, 14, 10, 1.8);
  ferryLanternLight.position.set(0.88, 1.6, 0);
  ferry.add(ferryLanternLight);
  ferryGlow = glowSprite(2.6, 0.7);
  ferryGlow.position.set(0.88, 1.58, 0);
  ferry.add(ferryGlow);
  // Stern lantern — smaller, so the bow light stays the hero.
  ferry.add(cyl(0.03, 0.04, 0.85, MAT.timberDark, -0.72, 0.85, -0.28, 7));
  ferry.add(box(0.13, 0.18, 0.13, MAT.lanternGlass, -0.72, 1.34, -0.28));
  const sternGlow = glowSprite(1.15, 0.5);
  sternGlow.position.set(-0.72, 1.34, -0.28);
  ferry.add(sternGlow);
  // The poler: silhouette at the stern, pole in the water.
  const poler = new THREE.Group(); poler.position.set(-0.52, 0.44, 0.1);
  poler.add(cyl(0.13, 0.22, 0.72, MAT.silhouette, 0, 0.36, 0, 10));
  const pHead = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 12), MAT.silhouette);
  pHead.position.y = 0.88; pHead.castShadow = true;
  poler.add(pHead);
  poler.add(cyl(0.3, 0.3, 0.04, MAT.silhouette, 0, 0.98, 0, 14));
  poler.add(cyl(0.14, 0.17, 0.18, MAT.silhouette, 0, 1.06, 0, 12));
  const pScarf = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.05, 8, 16),
    new THREE.MeshStandardMaterial({ color: 0xc8543c, roughness: 0.9 }));
  pScarf.rotation.x = Math.PI / 2;
  pScarf.position.y = 0.76;
  poler.add(pScarf);
  poler.add(box(0.3, 0.07, 0.3, MAT.hullTrim, 0, 0.34, 0)); // sash
  const pole = cyl(0.028, 0.028, 2.1, MAT.timber, -0.34, 0.35, 0.3, 8);
  pole.rotation.z = 0.42; pole.rotation.x = -0.3;
  poler.add(pole);
  const arm = cyl(0.045, 0.045, 0.55, MAT.silhouette, -0.2, 0.55, 0.16, 8);
  arm.rotation.z = 0.9; arm.rotation.x = -0.5;
  poler.add(arm);
  polerGroup = poler; poleMesh = pole; polerArm = arm;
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

// M3: pooled expanding ripple rings (flat torus on the water) and a
// pooled amber spark burst for lantern-tier events. Both are fixed
// pools — no per-frame allocation in the animate loop.
const RIPPLE_N = 28;
const ripples = [];
{
  const geo = new THREE.TorusGeometry(0.5, 0.022, 6, 36);
  for (let i = 0; i < RIPPLE_N; i++) {
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color: 0xe8f0e4, transparent: true, opacity: 0, depthWrite: false }));
    mesh.rotation.x = Math.PI / 2;
    mesh.visible = false;
    scene.add(mesh);
    ripples.push({ mesh, life: 0, max: 1, grow: 2.2 });
  }
}
let rippleIdx = 0;
function spawnRipple(x, z, { color = 0xe8f0e4, grow = 2.4, life = 0.9 } = {}) {
  const r = ripples[rippleIdx]; rippleIdx = (rippleIdx + 1) % RIPPLE_N;
  r.mesh.position.set(x, -0.04, z);
  r.mesh.material.color.setHex(color);
  r.mesh.scale.setScalar(0.35);
  r.mesh.visible = true;
  r.life = life; r.max = life; r.grow = grow;
}
const SPARK_N = 200;
const sparkGeo = new THREE.BufferGeometry();
const sparkPos = new Float32Array(SPARK_N * 3);
const sparkVel = new Float32Array(SPARK_N * 3);
const sparkLife = new Float32Array(SPARK_N);
sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({
  color: 0xffc766, size: 0.075, transparent: true, opacity: 0.95, depthWrite: false }));
sparks.frustumCulled = false;
scene.add(sparks);
let sparkIdx = 0;
function spawnSparks(x, y, z, n = 22) {
  for (let i = 0; i < n; i++) {
    const j = sparkIdx; sparkIdx = (sparkIdx + 1) % SPARK_N;
    sparkPos[j * 3] = x; sparkPos[j * 3 + 1] = y; sparkPos[j * 3 + 2] = z;
    const a = Math.random() * Math.PI * 2;
    const r = 0.4 + Math.random() * 1.1;
    sparkVel[j * 3] = Math.cos(a) * r;
    sparkVel[j * 3 + 1] = 1.1 + Math.random() * 1.6;
    sparkVel[j * 3 + 2] = Math.sin(a) * r;
    sparkLife[j] = 0.6 + Math.random() * 0.55;
  }
}
const _stern = new THREE.Vector3();
function sternWorld() {
  _stern.set(-0.95, 0, 0.3);
  ferry.localToWorld(_stern);
  _stern.y = 0.02;
  return _stern;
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
        if ((x * 3 + y) % 3 !== 2) {
          const tree = new THREE.Group();
          tree.position.set(p.x + 0.42, 0.14, p.z - 0.42);
          tree.scale.setScalar(0.62 + ((x * 7 + y * 3) % 4) * 0.09);
          tree.add(cyl(0.07, 0.12, 0.85, MAT.timberDark, 0, 0.42, 0, 8));
          const crownMat = new THREE.MeshStandardMaterial({
            color: [0x3d6644, 0x527a48, 0x2e5238][(x + y) % 3], roughness: 1, flatShading: true });
          if ((x + y) % 2 === 0) { // pine
            const c1 = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.5, 8), crownMat);
            c1.position.y = 1.45; c1.castShadow = true;
            const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.44, 1.1, 8), crownMat);
            c2.position.y = 2.15; c2.castShadow = true;
            tree.add(c1, c2);
          } else { // round dusk canopy with plum blossom flecks
            [[0, 1.35, 0, 0.58], [0.34, 1.1, 0.14, 0.4], [-0.32, 1.16, -0.1, 0.42]].forEach(([cx, cy, cz, r]) => {
              const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), crownMat);
              blob.position.set(cx, cy, cz); blob.castShadow = true;
              tree.add(blob);
            });
            for (let i = 0; i < 6; i++) {
              const blossom = new THREE.Mesh(new THREE.SphereGeometry(0.055, 7, 6),
                new THREE.MeshStandardMaterial({ color: 0xd97a9a, roughness: 0.9 }));
              blossom.position.set((Math.random() - 0.5) * 0.9, 1.15 + Math.random() * 0.55,
                (Math.random() - 0.5) * 0.9);
              tree.add(blossom);
            }
          }
          boardGroup.add(tree);
        }
        // shoreline stones where bank meets water
        for (let i = 0; i < 3; i++) {
          const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.1 + Math.random() * 0.09), MAT.rock);
          stone.position.set(p.x + (Math.random() - 0.5) * 1.3, 0.02, p.z + 0.72);
          stone.castShadow = true;
          boardGroup.add(stone);
        }
        continue;
      }
      // M5 water: ripple-textured tile, tint drifting cell to cell so
      // the grid reads by seams and light, not a checkerboard.
      const hash = ((x * 37 + y * 91) % 7) / 6; // 0..1 deterministic
      const tint = new THREE.Color(0xb9d8d4).lerp(new THREE.Color(0x7fb4bc), hash * 0.55);
      if ((x + y) % 2 === 0) tint.multiplyScalar(1.05);
      const tile = new THREE.Mesh(new THREE.BoxGeometry(CELL * 0.99, 0.1, CELL * 0.99),
        new THREE.MeshStandardMaterial({ map: tileTex, color: tint, roughness: 0.24, metalness: 0.1, emissive: 0x0b323c, emissiveIntensity: 0.55 }));
      tile.position.set(p.x, -0.16, p.z);
      tile.receiveShadow = true;
      boardGroup.add(tile);
      if (shallowSet.has(k)) {
        const sand = cyl(0.44, 0.6, 0.1, MAT.sand, p.x, -0.12, p.z, 18);
        boardGroup.add(sand);
        const sand2 = cyl(0.3, 0.42, 0.08, MAT.sand, p.x + 0.34, -0.11, p.z - 0.3, 14);
        boardGroup.add(sand2);
        const ripple = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.02, 6, 28), MAT.foam);
        ripple.rotation.x = Math.PI / 2;
        ripple.position.set(p.x, -0.07, p.z);
        boardGroup.add(ripple);
        for (let i = 0; i < 3; i++) {
          const reed = cyl(0.014, 0.028, 0.55 + Math.random() * 0.3,
            new THREE.MeshStandardMaterial({ color: PALETTE.reed, roughness: 1 }),
            p.x - 0.4 + i * 0.14, 0.2, p.z + 0.42, 5);
          reed.rotation.z = (Math.random() - 0.5) * 0.2;
          boardGroup.add(reed);
        }
      }
      if (shoalSet.has(k)) {
        for (let i = 0; i < 3; i++) {
          const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.2 + Math.random() * 0.15), MAT.rock);
          rock.position.set(p.x + (Math.random() - 0.5) * 0.65, -0.02 + i * 0.04, p.z + (Math.random() - 0.5) * 0.65);
          rock.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
          rock.castShadow = true; rock.receiveShadow = true;
          boardGroup.add(rock);
        }
        const moss = new THREE.Mesh(new THREE.SphereGeometry(0.2, 9, 7),
          new THREE.MeshStandardMaterial({ color: 0x527a48, roughness: 1, flatShading: true }));
        moss.position.set(p.x + 0.08, 0.16, p.z - 0.05);
        moss.scale.y = 0.45;
        boardGroup.add(moss);
        const foamRing = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.03, 8, 24), MAT.foam);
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
        const echoGeo = new THREE.BoxGeometry(0.38, 0.03, 0.1);
        const e1 = new THREE.Mesh(echoGeo, MAT.foam);
        e1.rotation.y = 0.72; e1.position.set(-0.42, 0, -0.13);
        const e2 = new THREE.Mesh(echoGeo, MAT.foam);
        e2.rotation.y = -0.72; e2.position.set(-0.42, 0, 0.13);
        chev.add(e1, e2);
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
        // M5 dock dressing: mooring bollard + rope coil + barrel,
        // placed by cell hash so docks differ but never block figures.
        const dh = (x * 13 + y * 29) % 3;
        dock.add(cyl(0.07, 0.09, 0.34, MAT.iron, dh === 0 ? 0.6 : -0.6, 0.26, 0.6, 9));
        const coil2 = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.045, 7, 18),
          new THREE.MeshStandardMaterial({ color: 0xb3945e, roughness: 1 }));
        coil2.rotation.x = Math.PI / 2;
        coil2.position.set(dh === 1 ? 0.58 : -0.58, 0.14, -0.58);
        dock.add(coil2);
        if (dh === 2) {
          const barrel = cyl(0.17, 0.19, 0.42, MAT.timber, 0.58, 0.31, -0.5, 12);
          dock.add(barrel);
          dock.add(cyl(0.195, 0.195, 0.05, MAT.iron, 0.58, 0.42, -0.5, 12));
        }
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
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.035, 8, 30),
      new THREE.MeshStandardMaterial({ color: CLOAKS[p.id], emissive: CLOAKS[p.id],
        emissiveIntensity: 0.55, roughness: 0.6 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.set(to.x, 0.16, to.z);
    boardGroup.add(ring);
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
    g.add(cyl(0.185, 0.185, 0.1, MAT.lanternGlass, 0, 0.24, 0, 14));
    const canGlow = glowSprite(1.15, 0.55);
    canGlow.position.y = 0.3;
    g.add(canGlow);
    const canRing = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.028, 7, 24),
      new THREE.MeshStandardMaterial({ color: PALETTE.amber, emissive: 0xe8890c,
        emissiveIntensity: 0.8, roughness: 0.5 }));
    canRing.rotation.x = Math.PI / 2;
    canRing.position.y = 0.03;
    g.add(canRing);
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
function makeCrate(id, weight = 1) {
  const g = new THREE.Group();
  if (weight >= 2) {
    // Heavy freight: a second crate lashed on top — the load reads
    // before the manifest does.
    const top = makeCrate(id, 1);
    top.scale.setScalar(0.82);
    top.position.y = 0.52;
    top.rotation.y = 0.35;
    g.add(top);
  }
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
      const crate = makeCrate(c.id, def.weight || 1);
      crate.scale.setScalar((def.weight || 1) >= 2 ? 0.7 : 0.78);
      crate.position.set(0.52, 0.44, i === 0 ? 0.24 : -0.24);
      crate.rotation.y = i === 0 ? 0.18 : -0.14;
      aboardGroup.add(crate);
      return;
    }
    const cell = c.status === 'waiting' ? def.at : def.to;
    const pos = cellToWorld(level, cell.x, cell.y);
    const crate = makeCrate(c.id, def.weight || 1);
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
  camBase.set(0, dist * 0.67, dist * 0.92);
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
// points: [{x, y, kind}] — kind 'move' | 'drift' so the drift
// feedback bundle can fire exactly on the drift beat (M3), not on a
// guessed timer. onSegment(idx) fires as each beat begins.
function tweenFerryThrough(level, points, done, onSegment = null) {
  if (!points.length) { if (done) done(); return; }
  ferryTween = {
    points: points.map((p) => ferryWorldPos(level, p.x, p.y)),
    kinds: points.map((p) => p.kind || 'move'),
    idx: 0, t: 0, from: ferry.position.clone(), done, onSegment,
    wakeAt: 0,
  };
  state.animating = true;
  if (onSegment) onSegment(0);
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
function pop(text, worldPos, cls = '') {
  const v = worldPos.clone().project(camera);
  const el = document.createElement('div');
  el.className = 'pop' + (cls ? ' ' + cls : '');
  el.textContent = text;
  el.style.left = ((v.x * 0.5 + 0.5) * 100) + '%';
  el.style.top = ((-v.y * 0.5 + 0.5) * 100) + '%';
  els.pops.appendChild(el);
  setTimeout(() => el.remove(), 1700);
}
function flashEl(background) {
  if (!state.settings.flash) return;
  els.flash.style.background = background;
  els.flash.style.transition = 'none';
  els.flash.style.opacity = '1';
  requestAnimationFrame(() => {
    els.flash.style.transition = 'opacity 0.55s ease';
    els.flash.style.opacity = '0';
  });
}
function flashLantern() {
  flashEl('radial-gradient(ellipse at 50% 55%, rgba(255, 199, 102, 0.5), transparent 65%)');
}
function flashDenied() {
  // Rust vignette pulse for a refused pole (respects the flash setting).
  flashEl('radial-gradient(ellipse at 50% 50%, transparent 52%, rgba(200, 84, 60, 0.55) 100%)');
}
// Restart a CSS pulse animation on an element (HUD / manifest rows).
function pulseEl(el, cls = 'pulse') {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth; // restart the animation
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), 750);
}
function pulseManifestRow(id) {
  pulseEl(document.querySelector(`.manifest-row[data-id="${id}"]`), 'row-pulse');
}
// Compass pressed/denied highlight for EVERY input path — compass
// click, key tap and the test hook all light the rose (M3).
const compassTimers = {};
function pressCompass(action, kind = 'pressed') {
  const btn = document.querySelector(`.compass-btn[data-dir="${action}"]`);
  if (!btn) return;
  btn.classList.remove('pressed', 'denied-press');
  void btn.offsetWidth;
  btn.classList.add(kind === 'denied' ? 'denied-press' : 'pressed');
  clearTimeout(compassTimers[action]);
  compassTimers[action] = setTimeout(
    () => btn.classList.remove('pressed', 'denied-press'), 2400);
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
  // Animated score: count toward the target in the render loop,
  // pulse the readout when points land.
  state.scoreTarget = run.score;
  if (run.turn === 0) { state.displayedScore = run.score; state.prevScore = run.score; }
  if (run.score > state.prevScore) pulseEl($('hud-score'));
  state.prevScore = run.score;
  $('hud-score').textContent = Math.round(state.displayedScore) + ' pts';
  $('hud-light-bar').style.width = Math.max(0, (lightLeft / level.budget) * 100) + '%';
  const rows = $('manifest-rows');
  rows.innerHTML = '';
  const firstRender = Object.keys(state.prevStatus).length === 0;
  const nextStatus = {};
  run.passengers.forEach((p, i) => {
    const def = level.passengers[i];
    const patienceLeft = def.patience != null ? def.patience - run.turn : null;
    const row = document.createElement('div');
    row.dataset.id = p.id;
    row.className = 'manifest-row' + (p.status === 'delivered' ? ' delivered' : '') +
      (patienceLeft != null && patienceLeft <= 3 && p.status !== 'delivered' ? ' urgent' : '') +
      (!firstRender && state.prevStatus[p.id] && state.prevStatus[p.id] !== p.status ? ' changed' : '');
    nextStatus[p.id] = p.status;
    const where = p.status === 'delivered' ? 'ashore ✓'
      : p.status === 'aboard' ? 'aboard'
        : 'waiting';
    const patience = patienceLeft != null && p.status !== 'delivered'
      ? ` · patience ${Math.max(0, patienceLeft)}` : '';
    row.innerHTML = `<span class="cloak-dot" style="background:${cloakCss(p.id)}"></span>` +
      `<span>${def.name}</span><span class="where">${where}${patience}</span>`;
    rows.appendChild(row);
  });
  run.cargo.forEach((c, i) => {
    const def = level.cargo[i];
    const row = document.createElement('div');
    row.dataset.id = c.id;
    row.className = 'manifest-row cargo-row' + (c.status === 'delivered' ? ' delivered' : '') +
      (!firstRender && state.prevStatus[c.id] && state.prevStatus[c.id] !== c.status ? ' changed' : '');
    nextStatus[c.id] = c.status;
    const where = c.status === 'delivered' ? 'landed ✓'
      : c.status === 'aboard' ? 'aboard' : 'waiting';
    const heft = (def.weight || 1) >= 2 ? ' · heavy' : ' · light';
    row.innerHTML = '<span class="crate-dot" aria-hidden="true"></span>' +
      `<span>${def.name}${heft}</span><span class="where">${where}</span>`;
    rows.appendChild(row);
  });
  state.prevStatus = nextStatus;
  const cargoChip = $('chip-cargo');
  const load = cargoWeight(run);
  const hasCargo = (level.cargo || []).length > 0;
  cargoChip.textContent = !hasCargo ? 'Cargo · none'
    : load >= 2 ? 'Cargo · heavy' : load === 1 ? 'Cargo · light' : 'Cargo';
  cargoChip.classList.toggle('chip-heavy', load >= 2);
  cargoChip.setAttribute('aria-label', cargoChip.textContent);
  // Bench + load readout: where things ARE, never where to pole.
  const loadLine = $('load-line');
  loadLine.textContent = `Bench ${aboardCount(run)}/${level.bench}` +
    (load >= 2 ? ' · laden hull — drifts two cells, no shallows'
      : load === 1 ? ' · light load aboard' : ' · hull light');
  loadLine.classList.toggle('load-heavy', load >= 2);
  const oilLine = $('oil-line');
  if (level.oil) {
    const pips = '●'.repeat(Math.max(0, run.oil)) + '○'.repeat(Math.max(0, level.oil.cap - run.oil));
    oilLine.innerHTML = `Lantern oil <span class="oil-pips">${pips}</span> ${run.oil}/${level.oil.cap} — ${run.oil} pole${run.oil === 1 ? '' : 's'} left`;
    oilLine.classList.toggle('oil-low', run.oil <= 2);
  } else {
    oilLine.textContent = 'Lantern full — no oil worries on this crossing.';
    oilLine.classList.remove('oil-low');
  }
  $('hint').textContent = dynamicHint(run);
}

// The level hint teaches at first contact; once the crossing is under
// way it would go stale, so it gives way to a current-state line —
// where things ARE (aboard / ashore / waiting / oil / light), never
// where to pole. No oracle.
function dynamicHint(run) {
  const level = run.level;
  if (run.turn === 0) return level.hint;
  const names = (status) => run.passengers
    .filter((p) => p.status === status)
    .map((p) => level.passengers.find((d) => d.id === p.id).name);
  const aboard = names('aboard');
  const ashore = names('delivered');
  const waiting = names('waiting');
  const cargoAboard = run.cargo.filter((c) => c.status === 'aboard')
    .map((c) => level.cargo.find((d) => d.id === c.id).name);
  if (cargoWeight(run) >= 2 && run.phase === 'playing') {
    return 'The hull rides low under the heavy load — the current will take her two cells, and the shallows will refuse her.';
  }
  if (level.oil && run.oil <= 2 && run.phase === 'playing') {
    return `The lantern sputters — ${run.oil} pole${run.oil === 1 ? '' : 's'} of oil left in it.`;
  }
  if (ashore.length && waiting.length) {
    return `${ashore.join(' and ')} ashore. ${waiting.join(' and ')} still waiting under the dock lanterns.`;
  }
  if (aboard.length && waiting.length) {
    return `${aboard.join(' and ')} aboard; ${waiting.join(' and ')} still waiting. The bench holds ${level.bench}.`;
  }
  if (aboard.length) {
    return `${aboard.join(' and ')} aboard${cargoAboard.length ? ` with the ${cargoAboard.join(' and ').toLowerCase()}` : ''} — their dock flies their cloak colour.`;
  }
  if (ashore.length && cargoAboard.length) {
    return `Everyone ashore; the ${cargoAboard.join(' and ').toLowerCase()} still ride${cargoAboard.length === 1 ? 's' : ''} with you.`;
  }
  if (waiting.length) return `${waiting.join(' and ')} waiting under the dock lanterns.`;
  return level.hint;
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
  pendingFeedback = null;
  state.gutterTarget = 0;
  document.body.classList.remove('guttered');
  state.boardOffsetX = 4.4;
  setHudVisible(false);
  refreshMenu();
  showScreen('menu');
  startDemo();
  $('btn-play').focus();
}
// M3 pending feedback: drift bundles fire on the drift beat, arrival
// bundles (board / deliver / oil / cargo) fire when the ferry ARRIVES
// (tween done) — not instantly before it travels. If the next pole
// interrupts the tween, pending bundles flush immediately so no event
// ever goes dead or unreadable.
let pendingFeedback = null; // {drift: [fn], arrival: fn|null}
function flushPendingFeedback() {
  if (!pendingFeedback) return;
  const pending = pendingFeedback;
  pendingFeedback = null;
  pending.drift.forEach((fn) => fn());
  if (pending.arrival) pending.arrival();
}

function startCrossing(id, opts = {}) {
  const level = levelById(id);
  if (!level) return;
  ensureAudio(); startMusic();
  pendingFeedback = null; // a fresh crossing owes no old bundles
  state.levelId = id;
  state.screen = 'playing';
  state.demo = null;
  state.gutterTarget = 0;
  state.lanternGutter = 0;
  document.body.classList.remove('guttered');
  state.prevStatus = {};
  state.displayedScore = 0; state.scoreTarget = 0; state.prevScore = 0;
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
  if (opts.restart) {
    // Restart bundle: relit lantern, named in toast + sr-status.
    bumpFeedback('restart');
    sfx.restart();
    state.lanternFlare = 1;
    flashLantern();
    spawnSparks(ferry.position.x, 1.5, ferry.position.z, 26);
    spawnRipple(ferry.position.x, ferry.position.z, { color: 0xffc766, grow: 3 });
    toast('Lantern relit — crossing reset.');
  }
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
    const isFinal = level.id >= LEVELS.length;
    $('btn-next').textContent = isFinal ? 'Back to the dock' : 'Next crossing';
    // On the final crossing btn-next already says "Back to the dock" —
    // hide the duplicate menu button (M2 polish fix).
    $('btn-menu-complete').classList.toggle('hidden', isFinal);
    // Clear celebration: spark burst, amber ripples, lantern flare,
    // rank badge pops when the panel lands.
    sfx.win(); flashLantern();
    state.lanternFlare = 1;
    spawnSparks(ferry.position.x, 1.6, ferry.position.z, 46);
    spawnRipple(ferry.position.x, ferry.position.z, { color: 0xffc766, grow: 3.6, life: 1.2 });
    spawnRipple(ferry.position.x, ferry.position.z, { color: 0xe8f0e4, grow: 2.4, life: 1 });
    pulseEl($('complete-rank'), 'badge-pop');
    els.sr.textContent = `Crossing ${level.id} clear — rank ${rank}, ${run.score} points.`;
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
    // Fail gutter: the lantern dies down and the dusk closes in.
    sfx.lose();
    state.gutterTarget = 1;
    document.body.classList.add('guttered');
    spawnRipple(ferry.position.x, ferry.position.z, { color: 0xc8543c, grow: 2, life: 1.1 });
    els.sr.textContent = `${titles[run.failReason] || 'The crossing is lost'} — ${run.score} points.`;
    bumpFeedback('lose');
    setTimeout(() => { if (state.screen === 'gameover') { showScreen('gameover'); $('btn-retry').focus(); } }, 650);
  }
}

// Denied pop labels name the refusal category at a glance; the toast
// carries the full sentence. Post-action cue, never an oracle.
const DENIED_POPS = {
  shoal: 'Shoal!', bank: 'Bank!', shallows: 'Too heavy',
  'empty-oil': 'Dry lantern', 'bench-full': 'Bench full',
  'crossing-over': 'Crossing over', unknown: 'No such pole',
};
const DIR_LABELS = { N: 'north', E: 'east', S: 'south', W: 'west' };

// The one public verb, shared by compass, keys and the test hook.
// M3 feedback tiers, every event within ~100ms of its beat:
//   immediate — pole / waited / denied bundles fire on the tap
//   drift beat — current carry / drift-blocked fire as drift begins
//   arrival — board / cargo / oil / deliver fire when the ferry lands
function doMove(action) {
  if (state.screen !== 'playing' || !state.run) return { ok: false, reason: 'not-playing' };
  ensureAudio(); startMusic();
  // A new tap interrupts the last tween: flush its pending bundles
  // first so arrival feedback is never swallowed.
  flushPendingFeedback();
  if (state.screen !== 'playing' || !state.run) return { ok: false, reason: 'not-playing' };
  const run = state.run;
  const level = run.level;
  const res = act(run, action);

  if (!res.ok) {
    // Denied bundle, per reason: named toast, rust vignette pulse,
    // compass denied shake, category pop, nudge, splash at the hull.
    bumpFeedback('denied:' + res.reason);
    sfx.denied(res.reason);
    toast(res.text);
    flashDenied();
    pressCompass(action, 'denied');
    pop(DENIED_POPS[res.reason] || 'Refused',
      ferry.position.clone().add(new THREE.Vector3(0, 1.7, 0)), 'pop-denied');
    state.trauma = Math.min(1, state.trauma + 0.22);
    const d = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0], wait: [0, 0] }[action] || [0, 0];
    splash(ferry.position.x + d[0] * 0.8, 0.05, ferry.position.z + d[1] * 0.8, 12, 0.7);
    spawnRipple(ferry.position.x, ferry.position.z, { color: 0xc8543c, grow: 1.8, life: 0.7 });
    // Nudge toward the refused cell and back — the refusal is visible.
    const base = ferryWorldPos(level, run.x, run.y);
    ferryTween = {
      points: [base.clone().add(new THREE.Vector3(d[0] * 0.22, 0, d[1] * 0.22)), base],
      kinds: ['move', 'move'],
      idx: 0, t: 0, from: ferry.position.clone(), done: null, fast: true, wakeAt: 0,
    };
    state.animating = true;
    return res;
  }

  const waypoints = [];
  const arrivalEvents = [];
  const driftEvents = [];
  let driftBlocked = null;
  for (const e of res.events) {
    bumpFeedback(e.type); // moved / waited / drifted / boarded / ...
    if (e.type === 'moved') waypoints.push({ x: e.to.x, y: e.to.y, kind: 'move' });
    if (e.type === 'drifted') { waypoints.push({ x: e.to.x, y: e.to.y, kind: 'drift' }); driftEvents.push(e); }
    if (['boarded', 'delivered', 'cargo-loaded', 'cargo-delivered', 'oil-refilled'].includes(e.type)) {
      arrivalEvents.push(e);
    }
    if (e.type === 'denied') arrivalEvents.push(e); // bench-full, on arrival
    if (e.type === 'drift-blocked') driftBlocked = e;
  }

  // --- immediate bundle: the pole (or the wait) answers at once ---
  pressCompass(action);
  pulseEl($('hud-light'));
  if (action === 'wait') {
    sfx.waited();
    spawnRipple(ferry.position.x, ferry.position.z, { grow: 1.7, life: 0.8 });
    splash(ferry.position.x, 0.04, ferry.position.z, 6, 0.5);
    pop('wait', ferry.position.clone().add(new THREE.Vector3(0, 1.5, 0)), 'pop-quiet');
  } else {
    bumpFeedback('pole');
    sfx.pole();
    state.poleAnim = 1;    // poler + pole dip
    state.ferryLean = 0.055; // hull leans into the stroke
    const stern = sternWorld();
    splash(stern.x, 0.05, stern.z, 16, 0.95);
    spawnRipple(stern.x, stern.z, { grow: 2.2 });
    spawnRipple(ferry.position.x, ferry.position.z, { grow: 1.6, life: 0.7 });
  }

  // --- drift bundles, fired on the drift beat by the tween ---
  const driftFns = driftEvents.map((e) => () => {
    bumpFeedback('drift');
    sfx.drift();
    state.chevronPulse = 1;
    splash(ferry.position.x, 0.05, ferry.position.z, 18, 1.1);
    spawnRipple(ferry.position.x, ferry.position.z, { color: 0x4d9aa4, grow: 2.8 });
    pop(`carried ${DIR_LABELS[e.dir]}`, ferry.position.clone().add(new THREE.Vector3(0, 1.6, 0)), 'pop-drift');
    toast(`The current carries you ${DIR_LABELS[e.dir]}.`);
  });

  // --- arrival bundle: fires when the ferry lands (tween done) ---
  const arrivalFn = () => {
    syncViews(run);
    updateHud();
    const messages = [];
    let popLift = 1.6;
    const popAt = (text, cls) => {
      pop(text, ferry.position.clone().add(new THREE.Vector3(0, popLift, 0)), cls);
      popLift += 0.42;
    };
    for (const e of arrivalEvents) {
      if (e.type === 'boarded') {
        sfx.boarded();
        spawnSparks(ferry.position.x, 1.1, ferry.position.z, 20);
        spawnRipple(ferry.position.x, ferry.position.z, { color: 0xffc766, grow: 2.2 });
        popAt(`${e.name} aboard`);
        pulseManifestRow(e.id);
        messages.push(`${e.name} steps aboard.`);
      } else if (e.type === 'delivered') {
        sfx.delivered();
        state.trauma = Math.min(1, state.trauma + 0.18);
        flashLantern();
        state.lanternFlare = Math.max(state.lanternFlare, 0.7);
        spawnSparks(ferry.position.x, 1.5, ferry.position.z, 34);
        spawnRipple(ferry.position.x, ferry.position.z, { color: 0xffc766, grow: 3 });
        popAt(`${e.name} ashore +300`);
        pulseManifestRow(e.id);
        messages.push(`${e.name} is ashore.`);
      } else if (e.type === 'cargo-loaded') {
        sfx.cargoLoaded();
        splash(ferry.position.x, 0.05, ferry.position.z, 10, 0.7);
        spawnSparks(ferry.position.x, 0.9, ferry.position.z, 10);
        popAt(`${e.name} loaded`, 'pop-cargo');
        pulseManifestRow(e.id);
        messages.push(`${e.name} loaded aboard.`);
      } else if (e.type === 'cargo-delivered') {
        sfx.cargoDelivered();
        flashLantern();
        spawnSparks(ferry.position.x, 1.2, ferry.position.z, 24);
        spawnRipple(ferry.position.x, ferry.position.z, { color: 0xffc766, grow: 2.6 });
        popAt(`${e.name} landed +150`, 'pop-cargo');
        pulseManifestRow(e.id);
        messages.push(`${e.name} landed.`);
      } else if (e.type === 'oil-refilled') {
        sfx.oil();
        flashLantern();
        state.lanternFlare = 1; // refill flare, decays in the loop
        spawnSparks(ferry.position.x, 1.6, ferry.position.z, 30);
        spawnRipple(ferry.position.x, ferry.position.z, { color: 0xffc766, grow: 2.6 });
        popAt(`+oil — lantern full (${e.oil})`);
        pulseEl($('oil-line'), 'refill-pulse');
        messages.push('Lantern refilled from the oil can.');
      } else if (e.type === 'denied') { // bench-full at the dock
        bumpFeedback('denied:' + (e.reason || 'bench-full'));
        sfx.denied(e.reason);
        flashDenied();
        popAt(DENIED_POPS[e.reason] || 'Refused', 'pop-denied');
        if (e.id) pulseManifestRow(e.id);
        messages.push(e.text);
      }
    }
    if (driftBlocked) {
      bumpFeedback('drift-blocked-bundle');
      sfx.driftBlocked();
      state.trauma = Math.min(1, state.trauma + 0.12);
      const d = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] }[driftBlocked.dir] || [0, 0];
      splash(ferry.position.x + d[0] * 0.85, 0.06, ferry.position.z + d[1] * 0.85, 18, 0.9);
      spawnRipple(ferry.position.x, ferry.position.z, { color: 0xc8543c, grow: 2 });
      popAt('held fast', 'pop-denied');
      messages.push('The current pushes, but the shoal holds you fast.');
    }
    // Low light / low oil warnings ride the arrival, never clobber it.
    const lightLeft = level.budget - run.turn;
    if (run.phase === 'playing' && lightLeft === 3) messages.push('Three poles of light left.');
    if (run.phase === 'playing' && level.oil && run.oil === 2) {
      messages.push('The lantern oil is low — two poles left in it.');
    }
    if (messages.length) toast(messages.join(' '), messages.length > 1 ? 3400 : 2600);
    if (run.phase !== 'playing') finishCrossing();
  };

  updateHud();
  if (!waypoints.length) {
    // Waited in place with no drift: arrival is now.
    driftFns.forEach((fn) => fn());
    arrivalFn();
  } else {
    pendingFeedback = { drift: [...driftFns], arrival: arrivalFn };
    let driftIdx = 0;
    tweenFerryThrough(level, waypoints, () => {
      if (pendingFeedback && pendingFeedback.arrival === arrivalFn) pendingFeedback = null;
      arrivalFn();
    }, (segIdx) => {
      if (waypoints[segIdx].kind !== 'drift') return;
      const fn = driftFns[driftIdx++];
      if (!fn) return;
      if (pendingFeedback) {
        pendingFeedback.drift = pendingFeedback.drift.filter((f) => f !== fn);
      }
      fn();
    });
  }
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
    else if (ev.code === 'KeyR') startCrossing(state.levelId, { restart: true });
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
$('btn-restart-pause').addEventListener('click', () => startCrossing(state.levelId, { restart: true }));
$('btn-quit-pause').addEventListener('click', toMenu);
$('btn-next').addEventListener('click', () => {
  if (state.levelId >= LEVELS.length) toMenu();
  else startCrossing(state.levelId + 1);
});
$('btn-replay').addEventListener('click', () => startCrossing(state.levelId, { restart: true }));
$('btn-menu-complete').addEventListener('click', toMenu);
$('btn-retry').addEventListener('click', () => startCrossing(state.levelId, { restart: true }));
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
  const laden = state.run && cargoWeight(state.run) >= 2;
  toast(here
    ? `You are sitting in the current — it will carry you ${DIRS[here.dir].label}${laden ? ' two cells, laden as she is' : ''} after your next pole.`
    : `Current: pale chevrons carry the ferry ${laden ? 'two cells (laden hull)' : 'one cell'} downstream after every pole.`);
});
$('chip-cargo').addEventListener('click', () => {
  const level = state.run ? state.run.level : null;
  if (level && (level.cargo || []).length) {
    const names = level.cargo.map((c) =>
      `${c.name} (${(c.weight || 1) >= 2 ? 'heavy' : 'light'})`).join(' and ');
    toast(`Cargo: ${names} must land too. A laden hull (heavy aboard) drifts two cells in current and cannot cross the sandy shallows.`);
  } else {
    toast('Cargo manifest — no freight on this crossing. Heavy crates, when they come, change how the current takes the ferry.');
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
    // Wake trail while under way: periodic stern splash + ripple.
    if (!tw.fast) {
      tw.wakeAt -= dt;
      if (tw.wakeAt <= 0) {
        tw.wakeAt = 0.09;
        const stern = sternWorld();
        splash(stern.x, 0.04, stern.z, 4, 0.55);
        if (Math.random() < 0.45) spawnRipple(stern.x, stern.z, { grow: 1.5, life: 0.7 });
      }
    }
    if (k >= 1) {
      splash(ferry.position.x, 0.05, ferry.position.z, 10, 0.8);
      spawnRipple(ferry.position.x, ferry.position.z, { grow: 1.9, life: 0.8 });
      tw.idx++; tw.t = 0; tw.from = ferry.position.clone();
      if (tw.idx >= tw.points.length) {
        const done = tw.done;
        ferryTween = null;
        state.animating = false;
        ferry.position.y = 0.02;
        if (done) done();
      } else if (tw.onSegment) {
        tw.onSegment(tw.idx); // drift beat begins exactly here
      }
    }
  }

  // Idle life: bob, rock, lantern flicker, chevron flow, water drift.
  if (!ferryTween) {
    ferry.position.y = 0.02 + Math.sin(elapsed * 1.6) * 0.03;
  }
  // Poler dip + hull lean from the last stroke (M3 pole bundle).
  state.poleAnim = Math.max(0, state.poleAnim - dt * 2.6);
  const dip = Math.sin((1 - state.poleAnim) * Math.PI) * (state.poleAnim > 0 ? 1 : 0);
  if (polerGroup) {
    polerGroup.position.y = 0.44 - dip * 0.07;
    polerGroup.rotation.z = -dip * 0.16;
  }
  if (poleMesh) poleMesh.rotation.z = 0.42 + dip * 0.34;
  if (polerArm) polerArm.rotation.z = 0.9 + dip * 0.3;
  state.ferryLean = Math.max(0, state.ferryLean - dt * 0.16);
  ferry.rotation.z = Math.sin(elapsed * 1.3) * 0.022 + state.ferryLean * Math.sin(elapsed * 9);
  ferry.rotation.x = Math.sin(elapsed * 1.7 + 1) * 0.016 - dip * 0.03;
  // Lantern states: oil dimming, low-oil sputter, refill flare,
  // fail gutter (M3).
  state.lanternFlare = Math.max(0, state.lanternFlare - dt * 1.5);
  state.lanternGutter += (state.gutterTarget - state.lanternGutter) * Math.min(1, dt * 1.6);
  let flicker = 0.92 + Math.sin(elapsed * 11) * 0.05 + Math.sin(elapsed * 23 + 2) * 0.04;
  const oilLow = state.run && state.run.level.oil && state.run.oil <= 2 &&
    state.screen === 'playing';
  if (oilLow) {
    // Sputter: the flame catches, drops, catches again.
    flicker *= (Math.sin(elapsed * 31) > 0.55 ? 0.42 : 1) *
      (0.78 + 0.22 * Math.sin(elapsed * 47));
  }
  const gutterMul = 1 - state.lanternGutter * 0.94;
  let baseIntensity = 14;
  let baseEmissive = 2.4;
  if (state.run && state.run.level.oil) {
    const frac = Math.max(0, state.run.oil / state.run.level.oil.cap);
    baseIntensity = 4 + 12 * frac;
    baseEmissive = 0.7 + 1.9 * frac;
  }
  ferryLanternLight.intensity =
    (baseIntensity * flicker + state.lanternFlare * 20) * gutterMul;
  ferryLanternGlass.material.emissiveIntensity =
    (baseEmissive * flicker + state.lanternFlare * 2.2) * gutterMul;
  if (ferryLanternLamp) {
    ferryLanternLamp.scale.setScalar(1 + state.lanternFlare * 0.28);
  }
  chevrons.forEach((chev) => {
    const { base, dir, phase } = chev.userData;
    const flow = ((elapsed * 0.55 + phase * 0.37) % 1 - 0.5) * 0.55;
    const d = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] }[dir];
    chev.position.set(base.x + d[0] * flow, -0.07 + Math.sin(elapsed * 2 + phase) * 0.012, base.z + d[1] * flow);
    const s = (1 - Math.abs(flow) * 0.35) * (1 + state.chevronPulse * 0.3);
    chev.scale.set(s, 1, s);
  });
  state.chevronPulse = Math.max(0, state.chevronPulse - dt * 2.4);
  waterTex.offset.x = (elapsed * 0.008) % 1;
  waterTex.offset.y = (elapsed * 0.003) % 1;
  tileTex.offset.x = (elapsed * 0.006) % 1;
  tileTex.offset.y = (elapsed * 0.0025) % 1;
  // M5 ambient life: floating lanterns bob/drift, mist slides,
  // fireflies wander, shore lanterns breathe.
  for (const g of scene.userData.floaters || []) {
    g.position.y = -0.22 + Math.sin(elapsed * 1.3 + g.userData.phase) * 0.045;
    g.position.x = g.userData.x0 + Math.sin(elapsed * g.userData.drift + g.userData.phase) * 0.8;
    g.rotation.y = Math.sin(elapsed * 0.4 + g.userData.phase) * 0.3;
  }
  (scene.userData.mists || []).forEach((m, i) => {
    m.position.x = Math.sin(elapsed * 0.05 + i * 2.1) * 3.2 + (i - 1) * 8;
  });
  if (scene.userData.flies) {
    scene.userData.flies.position.y = Math.sin(elapsed * 0.7) * 0.22;
    scene.userData.flies.position.x = Math.sin(elapsed * 0.23) * 0.9;
    scene.userData.flies.material.opacity = 0.62 + Math.sin(elapsed * 2.3) * 0.28;
  }
  (scene.userData.shoreGlow || []).forEach((gl, i) => {
    gl.material.opacity = 0.42 + Math.sin(elapsed * 2.6 + i * 1.7) * 0.12;
  });
  if (ferryGlow) {
    const gs = 2.5 * (0.55 + 0.45 * Math.min(1.4, ferryLanternLight.intensity / 14));
    ferryGlow.scale.setScalar(gs);
    ferryGlow.material.opacity = 0.34 + 0.4 * Math.min(1, ferryLanternLight.intensity / 16);
  }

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

  // Amber sparks + ripple rings (pooled, M3).
  for (let j = 0; j < SPARK_N; j++) {
    if (sparkLife[j] <= 0) { sparkPos[j * 3 + 1] = -5; continue; }
    sparkLife[j] -= dt;
    sparkVel[j * 3 + 1] -= 2.1 * dt;
    sparkPos[j * 3] += sparkVel[j * 3] * dt;
    sparkPos[j * 3 + 1] += sparkVel[j * 3 + 1] * dt;
    sparkPos[j * 3 + 2] += sparkVel[j * 3 + 2] * dt;
    if (sparkPos[j * 3 + 1] < -0.1) sparkLife[j] = 0;
  }
  sparkGeo.attributes.position.needsUpdate = true;
  for (const r of ripples) {
    if (r.life <= 0) { r.mesh.visible = false; continue; }
    r.life -= dt;
    const k = 1 - Math.max(0, r.life) / r.max;
    r.mesh.scale.setScalar(0.35 + k * r.grow);
    r.mesh.material.opacity = 0.75 * (1 - k);
    r.mesh.visible = r.life > 0;
  }

  // HUD score counts toward its target.
  if (state.displayedScore !== state.scoreTarget) {
    const diff = state.scoreTarget - state.displayedScore;
    const step = Math.sign(diff) * Math.max(1, Math.abs(diff) * dt * 5);
    state.displayedScore = Math.abs(step) >= Math.abs(diff)
      ? state.scoreTarget : state.displayedScore + step;
    $('hud-score').textContent = Math.round(state.displayedScore) + ' pts';
  }

  // Board offset eases between menu framing and play framing.
  if (boardGroup) {
    const targetX = state.screen === 'menu' ? 4.4 : state.boardOffsetX;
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
  camera.lookAt(state.screen === 'menu' ? 2.3 : 0, 0.1, -0.7);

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
      audio: {
        started: !!audioCtx, muted: state.muted, music: state.settings.music,
        ...musicState(), // layer 0-3, delivered, total, tension
      },
      settings: { ...state.settings },
      run: run ? {
        turn: run.turn, phase: run.phase, failReason: run.failReason,
        x: run.x, y: run.y, oil: run.oil, score: run.score,
        par: run.level.par, budget: run.level.budget,
        deniedReason: run.deniedReason,
        aboard: aboardCount(run), delivered: deliveredCount(run),
        passengers: run.passengers.map((p) => ({ id: p.id, status: p.status })),
        cargo: run.cargo.map((c) => ({ id: c.id, status: c.status })),
        cargoWeight: cargoWeight(run), bench: run.level.bench,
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
  restart() { startCrossing(state.levelId, { restart: true }); },
  menu() { toMenu(); },
  solveCurrent() {
    return state.run ? solve(state.run.level) : null;
  },
};
