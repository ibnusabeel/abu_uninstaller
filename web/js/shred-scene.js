/* Three-pass overwrite lattice for #shred.
   three.js r170, no external assets. Static frame under reduced motion. */
import * as THREE from "../vendor/three.module.min.js";

const canvas = document.getElementById("shredCanvas");
const stage = canvas ? canvas.closest(".shred-stage") : null;
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

let pending = reduce ? 3 : 0;
let applyProgress = function () {};

const api = {
  ready: false,
  setProgress: function (p) {
    const v = Math.max(0, Math.min(3, Number(p) || 0));
    pending = v;
    applyProgress(v);
  }
};
window.AbuShred = api;

if (!canvas) {
  api.ready = true;
} else {
  try {
    init();
  } catch (err) {
    console.warn("shred scene unavailable:", err);
    api.ready = true;
    if (stage) stage.classList.remove("has-webgl");
  }
}

function init() {
  const renderer = new THREE.WebGLRenderer({
    canvas: canvas,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance"
  });
  renderer.setClearAlpha(0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 60);
  camera.position.set(4.6, 3.6, 7.4);
  camera.lookAt(0, 0, 0);

  const group = new THREE.Group();
  scene.add(group);

  const N = 8;
  const COUNT = N * N * N;
  const base = new THREE.BoxGeometry(0.26, 0.26, 0.26);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute("position", base.attributes.position);
  geo.setAttribute("normal", base.attributes.normal);
  geo.instanceCount = COUNT;

  const aGrid = new Float32Array(COUNT * 3);
  const aSeed = new Float32Array(COUNT);
  let k = 0;
  for (let z = 0; z < N; z++) {
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        aGrid[k * 3] = x;
        aGrid[k * 3 + 1] = y;
        aGrid[k * 3 + 2] = z;
        aSeed[k] = Math.random();
        k++;
      }
    }
  }

  geo.setAttribute("aGrid", new THREE.InstancedBufferAttribute(aGrid, 3));
  geo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(aSeed, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 4);

  const uniforms = { uProgress: { value: pending } };

  const mat = new THREE.ShaderMaterial({
    uniforms: uniforms,
    vertexShader: `
      uniform float uProgress;
      attribute vec3 aGrid;
      attribute float aSeed;
      varying vec3 vNormal;
      varying vec3 vView;
      varying vec3 vColor;
      varying float vFlash;

      vec3 palette(float p, float s) {
        if (p < 0.5) return vec3(0.075, 0.115, 0.10);
        if (p < 1.5) return vec3(0.010, 0.024, 0.020);
        if (p < 2.5) return vec3(0.82, 0.96, 0.90);
        return mix(vec3(0.0, 0.93, 0.66), vec3(0.30, 0.80, 1.0), fract(s * 7.13));
      }

      void main() {
        float pass = floor(uProgress);
        float frac = fract(uProgress);

        float stagger = aGrid.z * 0.075 + aSeed * 0.2;
        float t = clamp((frac - stagger) * 1.9, 0.0, 1.0);
        t = t * t * (3.0 - 2.0 * t);

        float fromP = min(pass, 3.0);
        float toP = min(pass + 1.0, 3.0);
        vColor = mix(palette(fromP, aSeed), palette(toP, aSeed), t);
        vFlash = sin(t * 3.14159265) * 0.75;

        vec3 center = (aGrid - vec3(3.5)) * 0.335;
        center += vec3(
          sin(aSeed * 31.0),
          cos(aSeed * 17.0),
          sin(aSeed * 47.0)
        ) * 0.012;

        float pop = 1.0 + sin(t * 3.14159265) * 0.22;
        vec3 local = position * pop;
        vec3 p = center + local;

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying vec3 vNormal;
      varying vec3 vView;
      varying vec3 vColor;
      varying float vFlash;

      void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(vView);
        float face = clamp(dot(n, normalize(vec3(-0.35, 0.85, 0.55))), 0.0, 1.0);
        vec3 col = vColor * (0.55 + 0.55 * face);
        float rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.2);
        col += vec3(0.0, 0.9, 0.63) * rim * 0.35;
        col += vec3(0.55, 1.0, 0.88) * vFlash * 0.5;
        gl_FragColor = vec4(col, 1.0);
      }
    `
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  group.add(mesh);
  group.rotation.y = 0.55;

  function resize() {
    if (!stage) return;
    const w = stage.clientWidth || 1;
    const h = stage.clientHeight || 1;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (!running) renderOnce();
  }

  function renderOnce() {
    renderer.render(scene, camera);
  }

  let running = false;
  let t = 0;
  let last = performance.now();

  function frame(now) {
    if (!running) return;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    t += dt;
    group.rotation.y = 0.55 + t * 0.075;
    group.rotation.x = Math.sin(t * 0.22) * 0.045;
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  function start() {
    if (running || reduce) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
  }

  applyProgress = function (v) {
    uniforms.uProgress.value = v;
    if (!running) renderOnce();
  };

  const io = "IntersectionObserver" in window
    ? new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) start();
          else stop();
        });
      }, { threshold: 0 })
    : null;

  if (io && stage) io.observe(stage);

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) stop();
    else if (!io || (stage && stage.getBoundingClientRect().bottom > 0)) start();
  });

  if ("ResizeObserver" in window && stage) {
    new ResizeObserver(resize).observe(stage);
  } else {
    window.addEventListener("resize", resize);
  }

  resize();
  uniforms.uProgress.value = reduce ? 3 : pending;
  renderOnce();

  api.ready = true;
  if (stage) stage.classList.add("has-webgl");
  window.dispatchEvent(new CustomEvent("abu:shred-ready"));

  if (reduce) {
    stop();
  } else {
    start();
  }
}
