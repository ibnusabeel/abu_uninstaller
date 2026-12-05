/* Residue core — procedural shard field for the hero.
   three.js r170, no external assets. Fails soft to the CSS rings. */
import * as THREE from "../vendor/three.module.min.js";

const canvas = document.getElementById("heroCanvas");
const stage = canvas ? canvas.closest(".hero-stage") : null;
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

let scanRequested = false;
let setExplode = function () {};

const api = {
  ready: false,
  scan: function () { scanRequested = true; },
  setExplode: function (v) { setExplode(v); }
};
window.AbuHero = api;

function announce(webgl) {
  api.ready = true;
  if (stage) stage.classList.toggle("has-webgl", !!webgl);
  window.dispatchEvent(new CustomEvent("abu:hero-ready", { detail: { webgl: !!webgl } }));
}

if (!canvas) {
  announce(false);
} else {
  try {
    init();
  } catch (err) {
    console.warn("hero scene unavailable:", err);
    announce(false);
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
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 80);
  camera.position.set(0, 0, 8);

  const group = new THREE.Group();
  group.scale.setScalar(0.93);
  group.position.y = 0.02;
  scene.add(group);

  const GLSL_COMMON = `
    vec3 qrot(vec4 q, vec3 v) {
      return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
    }
    vec3 axisRot(vec3 v, vec3 axis, float a) {
      float c = cos(a), s = sin(a);
      return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
    }
  `;

  /* ---------- shard field ---------- */
  const COUNT = 1080;
  const base = new THREE.BoxGeometry(1, 1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute("position", base.attributes.position);
  geo.setAttribute("normal", base.attributes.normal);
  geo.instanceCount = COUNT;

  const aPos = new Float32Array(COUNT * 3);
  const aQuat = new Float32Array(COUNT * 4);
  const aScale = new Float32Array(COUNT * 3);
  const aSeed = new Float32Array(COUNT);

  const q = new THREE.Quaternion();
  const axis = new THREE.Vector3();
  const dir = new THREE.Vector3();

  for (let i = 0; i < COUNT; i++) {
    const t = (i + 0.5) / COUNT;
    const phi = Math.acos(1 - 2 * t);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;

    dir.set(
      Math.sin(phi) * Math.cos(theta),
      Math.cos(phi),
      Math.sin(phi) * Math.sin(theta)
    );

    const outer = i % 9 === 0;
    const radius = outer ? 3.0 + Math.random() * 0.75 : 2.02 + Math.random() * 0.62;

    aPos[i * 3] = dir.x * radius;
    aPos[i * 3 + 1] = dir.y * radius;
    aPos[i * 3 + 2] = dir.z * radius;

    axis.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
    q.setFromAxisAngle(axis, Math.random() * Math.PI * 2);
    aQuat[i * 4] = q.x;
    aQuat[i * 4 + 1] = q.y;
    aQuat[i * 4 + 2] = q.z;
    aQuat[i * 4 + 3] = q.w;

    const slim = outer ? 0.5 : 1;
    aScale[i * 3] = (0.035 + Math.random() * 0.075) * slim;
    aScale[i * 3 + 1] = (0.018 + Math.random() * 0.05) * slim;
    aScale[i * 3 + 2] = (0.10 + Math.random() * 0.24) * slim;

    aSeed[i] = Math.random();
  }

  geo.setAttribute("aPos", new THREE.InstancedBufferAttribute(aPos, 3));
  geo.setAttribute("aQuat", new THREE.InstancedBufferAttribute(aQuat, 4));
  geo.setAttribute("aScale", new THREE.InstancedBufferAttribute(aScale, 3));
  geo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(aSeed, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 5);

  const uniforms = {
    uTime: { value: 0 },
    uReveal: { value: reduce ? 1 : 0 },
    uScan: { value: -1 },
    uExplode: { value: 0 }
  };

  const shardMat = new THREE.ShaderMaterial({
    uniforms: uniforms,
    vertexShader: GLSL_COMMON + `
      uniform float uTime;
      uniform float uReveal;
      uniform float uScan;
      uniform float uExplode;
      attribute vec3 aPos;
      attribute vec4 aQuat;
      attribute vec3 aScale;
      attribute float aSeed;
      varying vec3 vNormal;
      varying vec3 vView;
      varying float vGlow;
      varying float vSeed;

      void main() {
        float k = clamp(uReveal * 1.55 - aSeed * 0.5, 0.0, 1.0);
        k = k * k * (3.0 - 2.0 * k);

        vec3 p = aPos * mix(1.52, 1.0, k);
        p *= 1.0 + uExplode * (0.2 + aSeed * 0.3);

        float drift = 0.018 * mix(1.0, 0.2, k);
        p += vec3(
          sin(uTime * 0.42 + aSeed * 6.28),
          cos(uTime * 0.34 + aSeed * 4.13),
          sin(uTime * 0.29 + aSeed * 2.7)
        ) * drift;

        float spin = (1.0 - k) * (1.4 + aSeed * 3.0) + uTime * 0.05;
        vec3 ax = normalize(vec3(sin(aSeed * 12.3), cos(aSeed * 7.7), sin(aSeed * 4.9) + 0.6));
        float grow = smoothstep(0.0, 0.3, k);

        vec3 local = qrot(aQuat, position * aScale);
        local = axisRot(local, ax, spin);
        p += local * grow;

        float scanPos = clamp(uScan, 0.0, 1.0);
        float band = exp(-abs(p.y - mix(-3.3, 3.3, scanPos)) * 2.8);
        float scanOn = smoothstep(0.0, 0.08, uScan) * (1.0 - smoothstep(0.9, 1.0, uScan));
        vGlow = band * scanOn;
        p += normalize(p + vec3(0.0001)) * vGlow * 0.13;

        vec3 n = qrot(aQuat, normal);
        n = axisRot(n, ax, spin);

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vNormal = normalize(normalMatrix * n);
        vView = -mv.xyz;
        vSeed = aSeed;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying vec3 vNormal;
      varying vec3 vView;
      varying float vGlow;
      varying float vSeed;

      void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(vView);
        float rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.4);
        float face = clamp(dot(n, normalize(vec3(0.35, 0.9, 0.5))), 0.0, 1.0);
        vec3 green = vec3(0.0, 0.90, 0.63);
        vec3 base = vec3(0.022, 0.065, 0.052) + vec3(0.015, 0.075, 0.058) * face;
        vec3 col = base + green * rim * 0.95;
        col += green * 0.3 * smoothstep(0.72, 1.0, vSeed) * rim;
        col += vec3(0.27, 0.78, 1.0) * vGlow * 1.6;
        gl_FragColor = vec4(col, 1.0);
      }
    `
  });

  const shards = new THREE.Mesh(geo, shardMat);
  shards.frustumCulled = false;
  group.add(shards);

  /* ---------- inner core ---------- */
  const coreUniforms = { uTime: { value: 0 }, uPulse: { value: 0 } };
  const core = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.02, 4),
    new THREE.ShaderMaterial({
      uniforms: coreUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vec3 n = normalize(vN);
          vec3 v = normalize(vV);
          float f = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.1);
          float veins = 0.5 + 0.5 * sin(n.x * 9.0 + n.y * 7.0 + n.z * 5.0);
          vec3 col = vec3(0.0, 0.9, 0.63) * f * 1.15;
          col += vec3(0.27, 0.78, 1.0) * pow(veins, 6.0) * f * 0.7;
          gl_FragColor = vec4(col, f * 0.6);
        }
      `
    })
  );
  group.add(core);

  const wire = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.42, 1),
    new THREE.MeshBasicMaterial({
      color: 0x0b7d5c,
      wireframe: true,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  group.add(wire);

  /* ---------- rings ---------- */
  const rings = [];
  function addRing(radius, color, opacity, tiltX, tiltZ) {
    const m = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 0.0035, 3, 220),
      new THREE.MeshBasicMaterial({
        color: color,
        transparent: true,
        opacity: opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    m.rotation.x = tiltX;
    m.rotation.z = tiltZ;
    group.add(m);
    rings.push(m);
    return m;
  }
  addRing(2.42, 0x00e5a0, 0.38, 1.32, 0.18);
  addRing(2.78, 0x46c8ff, 0.22, 1.15, -0.45);
  addRing(2.12, 0x00e5a0, 0.2, 1.48, 0.6);

  /* ---------- dust ---------- */
  const dustGeo = new THREE.BufferGeometry();
  const dustCount = 520;
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    const r = 2.7 + Math.random() * 1.3;
    const th = Math.random() * Math.PI * 2;
    const ph = Math.acos(2 * Math.random() - 1);
    dustPos[i * 3] = Math.sin(ph) * Math.cos(th) * r;
    dustPos[i * 3 + 1] = Math.cos(ph) * r * 0.8;
    dustPos[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * r;
  }
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(
    dustGeo,
    new THREE.PointsMaterial({
      color: 0x46c8ff,
      size: 0.019,
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true
    })
  );
  group.add(dust);

  /* ---------- glow sprite ---------- */
  function glowTexture() {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext("2d");
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(150,255,222,0.9)");
    g.addColorStop(0.28, "rgba(0,229,160,0.34)");
    g.addColorStop(1, "rgba(0,229,160,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture(),
      color: 0x00e5a0,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  glow.scale.set(5.2, 5.2, 1);
  glow.position.z = -1.4;
  group.add(glow);

  /* ---------- sizing ---------- */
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

  /* ---------- interaction ---------- */
  const pointer = { x: 0, y: 0 };
  let rotX = 0;
  let rotY = 0;
  let spin = 0.4;

  if (!reduce) {
    window.addEventListener("pointermove", function (e) {
      if (!stage) return;
      const r = stage.getBoundingClientRect();
      pointer.x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
      pointer.y = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
    }, { passive: true });
  }

  /* ---------- clock ---------- */
  let running = false;
  let t = 0;
  let last = performance.now();
  let scanStart = -1;

  function frame(now) {
    if (!running) return;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    t += dt;

    const revealTarget = reduce ? 1 : Math.min(1, Math.max(0, (t - 0.15) / 2.3));
    uniforms.uReveal.value = revealTarget;
    uniforms.uTime.value = t;
    coreUniforms.uTime.value = t;

    if (scanRequested) {
      scanStart = t;
      scanRequested = false;
    }
    if (scanStart >= 0) {
      const p = (t - scanStart) / 2.5;
      uniforms.uScan.value = p > 1 ? -1 : p;
      if (p > 1) scanStart = -1;
    }

    if (!reduce) {
      rotY += (pointer.x * 0.34 - rotY) * Math.min(1, dt * 4);
      rotX += (-pointer.y * 0.2 - rotX) * Math.min(1, dt * 4);
      spin += dt * 0.06;
      group.rotation.x = rotX;
      group.rotation.y = spin + rotY;
      group.rotation.z = Math.sin(t * 0.12) * 0.03;

      rings[0].rotation.z += dt * 0.03;
      rings[1].rotation.z -= dt * 0.022;
      rings[2].rotation.z += dt * 0.05;
      wire.rotation.y -= dt * 0.06;
      wire.rotation.x += dt * 0.015;
      dust.rotation.y += dt * 0.015;
      glow.material.opacity = 0.55 + Math.sin(t * 0.8) * 0.06;
      core.scale.setScalar(1 + Math.sin(t * 1.1) * 0.012);
    }

    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  function start() {
    if (running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
  }

  setExplode = function (v) {
    uniforms.uExplode.value = Math.max(0, Math.min(1.5, Number(v) || 0));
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
  uniforms.uReveal.value = reduce ? 1 : 0;
  renderOnce();

  if (reduce) {
    setExplode(0);
  } else {
    start();
  }

  announce(true);
  window.addEventListener("resize", function () {
    if (!running) renderOnce();
  });
}
