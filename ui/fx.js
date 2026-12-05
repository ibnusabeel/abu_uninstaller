// ui/fx.js — three.js stage effects (ES module, loaded by ui/index.html as
//   <script type="module" src="fx.js"></script>)
//
// PUBLIC CONTRACT — the only thing the app layer may rely on:
//
//   window.AbuFX = {
//     available: boolean,                  // three.js imported AND a WebGL context exists
//     ambient: {
//       mount(canvas, opts),               // canvas already in the DOM, sized by CSS; opts { reducedMotion }
//       setMode(mode),                     // "idle" | "scan" | "focus" | "hidden"
//       destroy()
//     },
//     shred: {
//       start(canvas, opts),               // opts { reducedMotion }; re-startable after stop()
//       setProgress(p),                    // 0..1 erase wave, left -> right
//       setPass(i),                        // 0 green | 1 cyan | 2 ice
//       stop()
//     }
//   };
//
// Every entry point is defensive: anything that throws inside three/WebGL is
// swallowed, the canvas is left blank/transparent, and "available" flips false
// so the caller keeps its CSS/2D fallback. No console error storm, ever.
//
// Design notes:
//  * transparent clear (alpha:true) — the stage/overlay surface shows through;
//  * device-pixel-ratio capped at 1.5 (WebView2 on integrated GPUs);
//  * no allocations in the render loop — geometry is built once, per-frame
//    work is uniform updates + a handful of quaternion/rotation writes;
//  * no examples/ addons, no post-processing, no network, no textures.

const DPR_CAP = 1.5;
const THREE_URL = "./vendor/three.module.min.js";

const noop = function () {};

// A blank object with the full API shape, so callers never need to null-check.
function deadAmbient() {
  return { mount: noop, setMode: noop, destroy: noop };
}
function deadShred() {
  return { start: noop, setProgress: noop, setPass: noop, stop: noop };
}

function canUseWebGL() {
  try {
    const c = document.createElement("canvas");
    const gl =
      c.getContext("webgl2", { alpha: true, antialias: true, failIfMajorPerformanceCaveat: false }) ||
      c.getContext("webgl", { alpha: true, antialias: true, failIfMajorPerformanceCaveat: false });
    if (!gl) return false;
    // Release the probe context immediately — the real one is created later.
    const lose = gl.getExtension("WEBGL_lose_context");
    if (lose) lose.loseContext();
    return true;
  } catch (_) {
    return false;
  }
}

// ---------------------------------------------------------------------------
// AMBIENT — the stage backdrop.
// Pivot (pointer parallax) -> Root (slow spin) -> wire icosahedron, glowing
// octahedron, drifting particle shell, two elliptical orbit rings, scan plane.
// ---------------------------------------------------------------------------
function buildAmbient(THREE) {
  // Per-mode targets. Values are lerped toward, so mode changes never snap.
  const MODES = {
    idle: { speed: 1.0, rings: 1.0, op: 0.5, pulse: 0, plane: 0 },
    scan: { speed: 2.6, rings: 4.6, op: 0.8, pulse: 1, plane: 1 },
    focus: { speed: 0.4, rings: 0.45, op: 0.18, pulse: 0, plane: 0 },
    hidden: { speed: 0.0, rings: 0.0, op: 0.0, pulse: 0, plane: 0 },
  };

  const S = {
    canvas: null,
    renderer: null,
    scene: null,
    camera: null,
    pivot: null,
    root: null,
    rings: [],
    plane: null,
    planeMat: null,
    shell: null,
    ro: null,
    raf: 0,
    live: false, // mounted at all
    running: false, // rAF currently scheduled
    awake: true, // tab visible
    reduced: false,
    mode: "idle",
    hasSize: false,
    // animated scalars
    speed: 1,
    ringSpeed: 1,
    op: 0.5,
    pulse: 0,
    planeAmt: 0,
    appliedOp: -1,
    px: 0,
    py: 0, // pointer target (-1..1)
    rotX: 0,
    rotY: 0, // damped parallax rotation
    t: 0,
    last: 0,
    w: 0,
    h: 0,
    parallaxX: 0,
    parallaxY: 0,
    mats: [], // { mat, base } — master opacity is applied here
    disposes: [],
    listeners: [],
  };

  function track(...objs) {
    for (const o of objs) S.disposes.push(o);
  }

  function mat(THREEmat, base) {
    S.mats.push({ mat: THREEmat, base: base });
    track(THREEmat);
    return THREEmat;
  }

  // ---------------------------------------------------------------- geometry
  function buildScene() {
    S.scene = new THREE.Scene();
    S.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    S.camera.position.set(0, 0, 4.6);

    S.pivot = new THREE.Group();
    S.root = new THREE.Group();
    S.pivot.add(S.root);
    S.scene.add(S.pivot);

    // -- outer wireframe icosahedron (geodesic, green) ----------------------
    const icoGeo = new THREE.IcosahedronGeometry(1.15, 1);
    const wireGeo = new THREE.WireframeGeometry(icoGeo);
    const wireMat = mat(
      new THREE.LineBasicMaterial({
        color: 0x00e5a0,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      }),
      0.5
    );
    const wire = new THREE.LineSegments(wireGeo, wireMat);
    track(icoGeo, wireGeo);
    S.root.add(wire);

    // -- inner octahedron with an additive "glow" shell ---------------------
    const octGeo = new THREE.OctahedronGeometry(0.66, 0);
    const octMat = mat(
      new THREE.MeshBasicMaterial({
        color: 0x9dffdd,
        transparent: true,
        opacity: 0.3,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
      0.16
    );
    const oct = new THREE.Mesh(octGeo, octMat);
    track(octGeo);

    const octWireGeo = new THREE.EdgesGeometry(octGeo);
    const octWireMat = mat(
      new THREE.LineBasicMaterial({
        color: 0x9dffdd,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      0.85
    );
    const octWire = new THREE.LineSegments(octWireGeo, octWireMat);
    track(octWireGeo);
    S.root.add(oct, octWire);

    // -- particle shell ----------------------------------------------------
    const COUNT = 1000;
    const pos = new Float32Array(COUNT * 3);
    const size = new Float32Array(COUNT);
    const phase = new Float32Array(COUNT);
    const tint = new Float32Array(COUNT * 3);
    const cGreen = new THREE.Color(0x00e5a0);
    const cIce = new THREE.Color(0x9dffdd);
    const cCyan = new THREE.Color(0x46c8ff);
    for (let i = 0; i < COUNT; i++) {
      // uniform on a shell between r=1.6 and r=2.6
      const u = Math.random() * 2 - 1;
      const th = Math.random() * Math.PI * 2;
      const r = 1.6 + Math.random() * 1.0;
      const s = Math.sqrt(1 - u * u);
      pos[i * 3] = Math.cos(th) * s * r;
      pos[i * 3 + 1] = u * r * 0.75;
      pos[i * 3 + 2] = Math.sin(th) * s * r;
      size[i] = 0.9 + Math.random() * 1.6;
      phase[i] = Math.random();
      const pick = Math.random();
      const c = pick < 0.55 ? cGreen : pick < 0.85 ? cIce : cCyan;
      tint[i * 3] = c.r;
      tint[i * 3 + 1] = c.g;
      tint[i * 3 + 2] = c.b;
    }
    const shellGeo = new THREE.BufferGeometry();
    shellGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    shellGeo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    shellGeo.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));
    shellGeo.setAttribute("aTint", new THREE.BufferAttribute(tint, 3));

    const shellMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.8 },
        uDpr: { value: 1 },
      },
      vertexShader: [
        "attribute float aSize;",
        "attribute float aPhase;",
        "attribute vec3 aTint;",
        "uniform float uTime;",
        "uniform float uDpr;",
        "varying vec3 vTint;",
        "varying float vA;",
        "void main() {",
        "  vec3 p = position;",
        "  p.x += sin(uTime * 0.33 + aPhase * 6.2831) * 0.055;",
        "  p.y += cos(uTime * 0.27 + aPhase * 5.1234) * 0.06;",
        "  p.z += sin(uTime * 0.21 + aPhase * 3.7891) * 0.05;",
        "  vec4 mv = modelViewMatrix * vec4(p, 1.0);",
        "  gl_Position = projectionMatrix * mv;",
        "  gl_PointSize = aSize * uDpr * (150.0 / max(0.001, -mv.z));",
        "  vTint = aTint;",
        "  vA = 0.55 + 0.45 * sin(uTime * 1.4 + aPhase * 9.0);",
        "}",
      ].join("\n"),
      fragmentShader: [
        "varying vec3 vTint;",
        "varying float vA;",
        "uniform float uOpacity;",
        "void main() {",
        "  vec2 c = gl_PointCoord - 0.5;",
        "  float d = length(c);",
        "  if (d > 0.5) discard;",
        "  float a = smoothstep(0.5, 0.06, d);",
        "  gl_FragColor = vec4(vTint * (1.0 + a * 0.5), a * vA * uOpacity);",
        "}",
      ].join("\n"),
    });
    S.shellMat = shellMat;
    S.shell = new THREE.Points(shellGeo, shellMat);
    track(shellGeo, shellMat);
    S.root.add(S.shell);

    // -- two thin elliptical orbit rings -----------------------------------
    const SEG = 180;
    for (let k = 0; k < 2; k++) {
      const rp = new Float32Array(SEG * 3);
      const rad = 1.62 + k * 0.24;
      for (let i = 0; i < SEG; i++) {
        const a = (i / SEG) * Math.PI * 2;
        rp[i * 3] = Math.cos(a) * rad;
        rp[i * 3 + 1] = 0;
        rp[i * 3 + 2] = Math.sin(a) * rad;
      }
      const rg = new THREE.BufferGeometry();
      rg.setAttribute("position", new THREE.BufferAttribute(rp, 3));
      const rm = mat(
        new THREE.LineBasicMaterial({
          color: k === 0 ? 0x46c8ff : 0x00e5a0,
          transparent: true,
          opacity: k === 0 ? 0.55 : 0.4,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
        k === 0 ? 0.55 : 0.4
      );
      const ring = new THREE.LineLoop(rg, rm);
      ring.rotation.x = Math.PI / 2 - 0.38 + k * 0.62;
      ring.rotation.z = 0.22 - k * 0.5;
      ring.scale.set(1, 0.52, 1);
      track(rg);
      S.root.add(ring);
      S.rings.push(ring);
    }

    // -- thin horizontal scan plane (scan mode only) ------------------------
    const planeGeo = new THREE.PlaneGeometry(5.2, 5.2, 1, 1);
    planeGeo.rotateX(-Math.PI / 2);
    const planeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uOpacity: { value: 0 } },
      vertexShader: [
        "varying vec2 vUv;",
        "void main() {",
        "  vUv = uv;",
        "  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);",
        "}",
      ].join("\n"),
      fragmentShader: [
        "varying vec2 vUv;",
        "uniform float uOpacity;",
        "void main() {",
        "  float r = length(vUv - 0.5) * 2.0;",
        "  float a = pow(max(0.0, 1.0 - r), 3.0);",
        "  vec3 col = mix(vec3(0.27, 0.78, 1.0), vec3(0.62, 1.0, 0.87), 0.5);",
        "  gl_FragColor = vec4(col, a * uOpacity);",
        "}",
      ].join("\n"),
    });
    S.planeMat = planeMat;
    S.plane = new THREE.Mesh(planeGeo, planeMat);
    S.plane.position.y = -2.2;
    track(planeGeo, planeMat);
    S.root.add(S.plane);

    // Whole object sits slightly above centre so the stage copy can breathe.
    S.root.position.y = 0.05;
  }

  // ------------------------------------------------------------------ sizes
  function measure() {
    const cv = S.canvas;
    if (!cv) return false;
    const host = cv.parentElement || cv;
    const w = Math.max(0, Math.round(host.clientWidth || cv.clientWidth || 0));
    const h = Math.max(0, Math.round(host.clientHeight || cv.clientHeight || 0));
    if (!w || !h) {
      S.hasSize = false;
      return false;
    }
    S.hasSize = true;
    if (w === S.w && h === S.h) return true;
    S.w = w;
    S.h = h;
    S.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_CAP));
    S.renderer.setSize(w, h, false); // false: CSS owns layout size
    S.camera.aspect = w / h;
    S.camera.updateProjectionMatrix();
    const dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
    S.shellMat.uniforms.uDpr.value = dpr;
    return true;
  }

  // ------------------------------------------------------------- rendering
  function applyMasterOpacity() {
    if (S.appliedOp >= 0 && Math.abs(S.appliedOp - S.op) < 0.003) return;
    S.appliedOp = S.op;
    for (let i = 0; i < S.mats.length; i++) {
      const m = S.mats[i];
      m.mat.opacity = m.base * S.op;
    }
    S.shellMat.uniforms.uOpacity.value = 0.85 * S.op;
    if (S.planeMat) S.planeMat.uniforms.uOpacity.value = S.planeAmt * 0.55 * Math.max(S.op, 0.35);
  }

  function animate(dt) {
    // damped approach to the current mode's targets
    const k = 1 - Math.exp(-dt * 3.4);
    const T = MODES[S.mode] || MODES.idle;
    S.speed += (T.speed - S.speed) * k;
    S.ringSpeed += (T.rings - S.ringSpeed) * k;
    S.op += (T.op - S.op) * k;
    S.pulse += (T.pulse - S.pulse) * k;
    S.planeAmt += (T.plane - S.planeAmt) * k;

    S.t += dt * (0.35 + S.speed * 0.65);

    // pointer parallax, damped (never snaps)
    const pk = 1 - Math.exp(-dt * 3.0);
    S.rotY += (S.px * 0.22 - S.rotY) * pk;
    S.rotX += (-S.py * 0.15 - S.rotX) * pk;
    S.pivot.rotation.y = S.rotY;
    S.pivot.rotation.x = S.rotX;

    // slow spin + gentle drift
    S.root.rotation.y = S.t * 0.30;
    S.root.rotation.x = Math.sin(S.t * 0.17) * 0.14;

    // breathing / scan pulse
    const puls = 1 + (Math.sin(S.t * 2.6) * 0.035 + Math.sin(S.t * 1.1) * 0.015) * S.pulse;
    S.root.scale.setScalar(puls);

    // rings spin up in scan mode
    const r0 = S.rings[0];
    const r1 = S.rings[1];
    if (r0 && r1) {
      r0.rotation.z += dt * 0.25 * S.ringSpeed;
      r1.rotation.z -= dt * 0.17 * S.ringSpeed;
      r1.rotation.x += dt * 0.1 * S.ringSpeed;
    }

    // scan plane sweeps vertically through the object
    if (S.planeAmt > 0.002) {
      const phase = (S.t * 0.46) % 1;
      const tri = phase < 0.5 ? phase * 2 : 2 - phase * 2;
      S.plane.position.y = -2.1 + tri * 4.2;
      S.plane.visible = true;
    } else {
      S.plane.visible = false;
    }

    S.shellMat.uniforms.uTime.value = S.t;
    applyMasterOpacity();
  }

  function renderNow() {
    if (!S.renderer || !S.scene || !S.hasSize) return;
    try {
      S.renderer.render(S.scene, S.camera);
    } catch (_) {
      stopLoop();
    }
  }

  // Static frame used by reducedMotion (and after resize in that mode).
  function staticFrame() {
    if (!S.renderer) return;
    const T = MODES[S.mode] || MODES.idle;
    S.speed = T.speed;
    S.ringSpeed = T.rings;
    S.op = T.op;
    S.pulse = T.pulse;
    S.planeAmt = T.plane;
    if (S.planeAmt > 0.002) {
      S.plane.position.y = 0; // parked through the middle: reads as the scan plane
      S.plane.visible = true;
    }
    S.root.rotation.y = 0.6;
    S.root.rotation.x = 0.08;
    S.shellMat.uniforms.uTime.value = 1.7;
    applyMasterOpacity();
    renderNow();
  }

  function tick(now) {
    if (!S.running) return;
    S.raf = requestAnimationFrame(tick);
    const dt = S.last ? Math.min(0.05, (now - S.last) / 1000) : 0.016;
    S.last = now;
    animate(dt);
    renderNow();
  }

  function startLoop() {
    if (S.reduced || !S.live || !S.awake || S.running || S.mode === "hidden") return;
    S.running = true;
    S.last = 0;
    S.raf = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (S.raf) cancelAnimationFrame(S.raf);
    S.raf = 0;
    S.running = false;
  }

  function onPointer(e) {
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    S.px = Math.max(-1, Math.min(1, (e.clientX / w) * 2 - 1));
    S.py = Math.max(-1, Math.min(1, (e.clientY / h) * 2 - 1));
  }

  function onVisibility() {
    S.awake = document.visibilityState !== "hidden";
    if (S.awake) {
      if (S.reduced) staticFrame();
      else startLoop();
    } else {
      stopLoop();
    }
  }

  function addL(target, type, fn, opts) {
    target.addEventListener(type, fn, opts || false);
    S.listeners.push([target, type, fn, opts || false]);
  }

  // ------------------------------------------------------------------- API
  function mount(canvas, opts) {
    try {
      if (!canvas || !canvas.getContext) return;
      destroy();
      const o = opts || {};
      S.canvas = canvas;
      S.reduced = !!o.reducedMotion;
      S.mode = "idle";
      S.awake = document.visibilityState !== "hidden";

      S.renderer = new THREE.WebGLRenderer({
        canvas: canvas,
        alpha: true,
        antialias: true,
        premultipliedAlpha: false,
        powerPreference: "low-power",
        preserveDrawingBuffer: false,
      });
      S.renderer.setClearAlpha(0);
      S.renderer.setClearColor(0x000000, 0);
      S.renderer.outputColorSpace = THREE.SRGBColorSpace;

      buildScene();
      measure();
      S.live = true;

      addL(window, "pointermove", onPointer, { passive: true });
      addL(document, "visibilitychange", onVisibility);
      addL(canvas, "webglcontextlost", function (e) {
        e.preventDefault();
        stopLoop();
      });
      addL(canvas, "webglcontextrestored", function () {
        if (S.reduced) staticFrame();
        else startLoop();
      });

      if (typeof ResizeObserver === "function") {
        S.ro = new ResizeObserver(function () {
          if (measure()) {
            if (S.reduced) staticFrame();
            else if (!S.running) renderNow();
          }
        });
        S.ro.observe(canvas.parentElement || canvas);
      }

      if (S.reduced) staticFrame();
      else startLoop();
    } catch (_) {
      try {
        destroy();
      } catch (__) {}
    }
  }

  function setMode(mode) {
    try {
      if (!S.live) return;
      if (!MODES[mode]) mode = "idle";
      S.mode = mode;
      if (mode === "hidden") {
        stopLoop();
        return;
      }
      if (S.reduced) {
        staticFrame();
        return;
      }
      if (!S.awake) return; // stays dormant until the tab is visible again
      startLoop();
    } catch (_) {}
  }

  function destroy() {
    try {
      stopLoop();
      for (let i = 0; i < S.listeners.length; i++) {
        const l = S.listeners[i];
        try {
          l[0].removeEventListener(l[1], l[2], l[3]);
        } catch (_) {}
      }
      S.listeners.length = 0;
      if (S.ro) {
        try {
          S.ro.disconnect();
        } catch (_) {}
        S.ro = null;
      }
      for (let i = 0; i < S.disposes.length; i++) {
        const d = S.disposes[i];
        try {
          if (d && d.dispose) d.dispose();
        } catch (_) {}
      }
      S.disposes.length = 0;
      S.mats.length = 0;
      S.rings.length = 0;
      if (S.renderer) {
        try {
          S.renderer.dispose();
        } catch (_) {}
        try {
          S.renderer.forceContextLoss();
        } catch (_) {}
      }
      S.renderer = null;
      S.scene = null;
      S.camera = null;
      S.pivot = null;
      S.root = null;
      S.shell = null;
      S.shellMat = null;
      S.plane = null;
      S.planeMat = null;
      S.live = false;
      S.hasSize = false;
      S.w = 0;
      S.h = 0;
      S.appliedOp = -1;
      S.op = 0.5;
      S.t = 0;
      S.px = 0;
      S.py = 0;
      S.rotX = 0;
      S.rotY = 0;
    } catch (_) {}
  }

  return { mount: mount, setMode: setMode, destroy: destroy };
}

// ---------------------------------------------------------------------------
// SHRED — instanced lattice for the removal overlay (#shredCanvas, 520x220 CSS).
// A 9x9x9 grid of small boxes; setProgress erases it left-to-right with a
// burning band at the wavefront. Palette follows the secure-overwrite pass.
// ---------------------------------------------------------------------------
function buildShred(THREE) {
  const N = 9; // 9*9*9 = 729 boxes
  const PALETTE = [
    new THREE.Color(0x00e5a0), // pass 0 — green
    new THREE.Color(0x46c8ff), // pass 1 — cyan
    new THREE.Color(0xeafff7), // pass 2 — ice
  ];

  const S = {
    canvas: null,
    renderer: null,
    scene: null,
    camera: null,
    group: null,
    mesh: null,
    geo: null,
    base: null,
    mat: null,
    ro: null,
    raf: 0,
    running: false,
    awake: true,
    reduced: false,
    progress: 0,
    pass: 0,
    t: 0,
    last: 0,
    w: 0,
    h: 0,
    hasSize: false,
  };

  function measure() {
    const cv = S.canvas;
    if (!cv) return false;
    const host = cv.parentElement || cv;
    const w = Math.max(0, Math.round(cv.clientWidth || host.clientWidth || 0));
    const h = Math.max(0, Math.round(cv.clientHeight || host.clientHeight || 0));
    if (!w || !h) {
      S.hasSize = false;
      return false;
    }
    S.hasSize = true;
    if (w === S.w && h === S.h) return true;
    S.w = w;
    S.h = h;
    S.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_CAP));
    S.renderer.setSize(w, h, false);
    S.camera.aspect = w / h;
    S.camera.updateProjectionMatrix();
    return true;
  }

  function build() {
    S.scene = new THREE.Scene();
    S.camera = new THREE.PerspectiveCamera(40, 2.36, 0.1, 60);
    S.camera.position.set(0, 0.35, 4.35);
    S.camera.lookAt(0, 0, 0);

    S.group = new THREE.Group();
    S.scene.add(S.group);

    const total = N * N * N;
    const iPos = new Float32Array(total * 3);
    const iSize = new Float32Array(total * 3);
    const aX = new Float32Array(total);
    const aSeed = new Float32Array(total);

    // Wide, shallow slab so a 9^3 lattice fills a 520x220 viewport.
    const SPAN_X = 4.9;
    const SPAN_Y = 1.3;
    const SPAN_Z = 1.3;
    let i = 0;
    for (let ix = 0; ix < N; ix++) {
      for (let iy = 0; iy < N; iy++) {
        for (let iz = 0; iz < N; iz++) {
          const fx = ix / (N - 1);
          const fy = iy / (N - 1);
          const fz = iz / (N - 1);
          iPos[i * 3] = (fx - 0.5) * SPAN_X;
          iPos[i * 3 + 1] = (fy - 0.5) * SPAN_Y;
          iPos[i * 3 + 2] = (fz - 0.5) * SPAN_Z;
          const jitter = 0.82 + Math.random() * 0.34;
          iSize[i * 3] = 0.205 * jitter;
          iSize[i * 3 + 1] = 0.205 * jitter;
          iSize[i * 3 + 2] = 0.205 * jitter;
          // wave coordinate: left -> right, with a touch of organic jitter
          aX[i] = fx + (Math.random() - 0.5) * 0.05;
          aSeed[i] = Math.random();
          i++;
        }
      }
    }

    S.base = new THREE.BoxGeometry(1, 1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = S.base.index;
    geo.setAttribute("position", S.base.attributes.position);
    geo.setAttribute("normal", S.base.attributes.normal);
    geo.setAttribute("uv", S.base.attributes.uv);
    geo.setAttribute("iPos", new THREE.InstancedBufferAttribute(iPos, 3));
    geo.setAttribute("iSize", new THREE.InstancedBufferAttribute(iSize, 3));
    geo.setAttribute("aX", new THREE.InstancedBufferAttribute(aX, 1));
    geo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(aSeed, 1));
    geo.instanceCount = total;
    S.geo = geo;

    S.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uProgress: { value: 0 },
        uTime: { value: 0 },
        uColor: { value: PALETTE[0].clone() },
        uOpacity: { value: 1 },
      },
      vertexShader: [
        "attribute vec3 iPos;",
        "attribute vec3 iSize;",
        "attribute float aX;",
        "attribute float aSeed;",
        "uniform float uProgress;",
        "uniform float uTime;",
        "varying float vBurn;",
        "varying float vAlive;",
        "varying vec3 vNrm;",
        "varying float vSeed;",
        "void main() {",
        "  float d = aX - uProgress;",
        "  float alive = step(0.0, d);",
        "  float shrink = smoothstep(0.0, 0.05, d);",
        "  float burn = smoothstep(0.07, 0.0, abs(d));",
        "  float ang = aSeed * 6.2831853;",
        "  float ca = cos(ang);",
        "  float sa = sin(ang);",
        "  vec3 lp = position;",
        "  lp.xz = mat2(ca, -sa, sa, ca) * lp.xz;",
        "  vec3 p = lp * iSize * (0.12 + 0.88 * shrink);",
        "  p += iPos;",
        "  p.y += sin(uTime * 1.15 + aSeed * 23.0) * 0.011 * alive;",
        "  vBurn = burn * alive;",
        "  vAlive = alive;",
        "  vSeed = aSeed;",
        "  vNrm = normal;",
        "  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);",
        "}",
      ].join("\n"),
      fragmentShader: [
        "uniform vec3 uColor;",
        "uniform float uTime;",
        "uniform float uOpacity;",
        "varying float vBurn;",
        "varying float vAlive;",
        "varying vec3 vNrm;",
        "varying float vSeed;",
        "void main() {",
        "  if (vAlive < 0.5) discard;",
        "  float lit = 0.42 + 0.58 * clamp(dot(normalize(vNrm), normalize(vec3(-0.35, 0.65, 0.68))), 0.0, 1.0);",
        "  float shimmer = 0.86 + 0.14 * sin(uTime * 1.9 + vSeed * 41.0);",
        "  vec3 col = uColor * lit * shimmer;",
        "  col = mix(col, vec3(1.0), vBurn * 0.8);",
        "  col += uColor * vBurn * 1.3;",
        "  gl_FragColor = vec4(col, uOpacity * (0.62 + 0.38 * lit));",
        "}",
      ].join("\n"),
    });

    S.mesh = new THREE.Mesh(geo, S.mat);
    S.mesh.frustumCulled = false; // instances live outside the base geometry's bounds
    S.group.add(S.mesh);
  }

  function renderNow() {
    if (!S.renderer || !S.scene || !S.hasSize) return;
    try {
      S.renderer.render(S.scene, S.camera);
    } catch (_) {
      stopLoop();
    }
  }

  function tick(now) {
    if (!S.running) return;
    S.raf = requestAnimationFrame(tick);
    const dt = S.last ? Math.min(0.05, (now - S.last) / 1000) : 0.016;
    S.last = now;
    S.t += dt;
    // idle drift only — cheap, no allocation
    S.group.rotation.y = Math.sin(S.t * 0.32) * 0.34 + 0.05;
    S.group.rotation.x = -0.05 + Math.sin(S.t * 0.21) * 0.055;
    S.mat.uniforms.uTime.value = S.t;
    S.mat.uniforms.uProgress.value = S.progress * 1.08 - 0.04;
    renderNow();
  }

  function startLoop() {
    if (S.reduced || !S.running0 || S.awake === false) return;
    if (S.running) return;
    if (!S.renderer) return;
    S.running = true;
    S.last = 0;
    S.raf = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (S.raf) cancelAnimationFrame(S.raf);
    S.raf = 0;
    S.running = false;
  }

  function onVisibility() {
    S.awake = document.visibilityState !== "hidden";
    if (!S.awake) stopLoop();
    else if (!S.reduced) startLoop();
  }

  function start(canvas, opts) {
    try {
      if (!canvas || !canvas.getContext) return;
      stop();
      const o = opts || {};
      S.canvas = canvas;
      S.reduced = !!o.reducedMotion;
      S.awake = document.visibilityState !== "hidden";
      S.running0 = true;

      S.renderer = new THREE.WebGLRenderer({
        canvas: canvas,
        alpha: true,
        antialias: true,
        premultipliedAlpha: false,
        powerPreference: "low-power",
      });
      S.renderer.setClearAlpha(0);
      S.renderer.setClearColor(0x05060a, 0);
      S.renderer.outputColorSpace = THREE.SRGBColorSpace;

      build();
      measure();
      S.mat.uniforms.uColor.value.copy(PALETTE[S.pass] || PALETTE[0]);
      S.mat.uniforms.uProgress.value = S.progress * 1.08 - 0.04;
      S.mat.uniforms.uTime.value = S.t;

      if (typeof ResizeObserver === "function") {
        S.ro = new ResizeObserver(function () {
          if (measure() && S.reduced) renderNow();
        });
        S.ro.observe(canvas.parentElement || canvas);
      }
      if (!S._visHooked) {
        document.addEventListener("visibilitychange", onVisibility);
        S._visHooked = true;
      }

      if (S.reduced) renderNow();
      else startLoop();
    } catch (_) {
      try {
        stop();
      } catch (__) {}
    }
  }

  function setProgress(p) {
    try {
      const v = Math.max(0, Math.min(1, Number(p) || 0));
      S.progress = v;
      if (!S.mat) return;
      S.mat.uniforms.uProgress.value = v * 1.08 - 0.04;
      if (S.reduced) renderNow();
    } catch (_) {}
  }

  function setPass(i) {
    try {
      const v = i === 1 ? 1 : i === 2 ? 2 : 0;
      S.pass = v;
      if (!S.mat) return;
      S.mat.uniforms.uColor.value.copy(PALETTE[v]);
      if (S.reduced) renderNow();
    } catch (_) {}
  }

  function stop() {
    try {
      stopLoop();
      if (S.ro) {
        try {
          S.ro.disconnect();
        } catch (_) {}
        S.ro = null;
      }
      if (S._visHooked) {
        try {
          document.removeEventListener("visibilitychange", onVisibility);
        } catch (_) {}
        S._visHooked = false;
      }
      if (S.mesh && S.group) {
        try {
          S.group.remove(S.mesh);
        } catch (_) {}
      }
      if (S.geo) {
        try {
          S.geo.dispose();
        } catch (_) {}
      }
      if (S.base) {
        try {
          S.base.dispose();
        } catch (_) {}
      }
      if (S.mat) {
        try {
          S.mat.dispose();
        } catch (_) {}
      }
      if (S.renderer) {
        try {
          S.renderer.dispose();
        } catch (_) {}
      }
      S.renderer = null;
      S.scene = null;
      S.camera = null;
      S.group = null;
      S.mesh = null;
      S.geo = null;
      S.base = null;
      S.mat = null;
      S.running0 = false;
      S.hasSize = false;
      S.w = 0;
      S.h = 0;
      S.t = 0;
    } catch (_) {}
  }

  return { start: start, setProgress: setProgress, setPass: setPass, stop: stop };
}

// ---------------------------------------------------------------------------
// Bootstrap. Dynamic import so a missing/broken three build can never break
// the page: AbuFX is always assigned and "abu:fx" always fires.
// ---------------------------------------------------------------------------
let THREE = null;
let ok = false;
try {
  if (typeof window !== "undefined" && typeof document !== "undefined") {
    THREE = await import(THREE_URL);
    ok = !!(THREE && THREE.WebGLRenderer) && canUseWebGL();
  }
} catch (_) {
  THREE = null;
  ok = false;
}

let ambientApi = deadAmbient();
let shredApi = deadShred();
if (ok) {
  try {
    ambientApi = buildAmbient(THREE);
    shredApi = buildShred(THREE);
  } catch (_) {
    ok = false;
    ambientApi = deadAmbient();
    shredApi = deadShred();
  }
}

window.AbuFX = { available: ok, ambient: ambientApi, shred: shredApi };

// Readiness beacon: ui/motion.js mounts deterministically off this event
// instead of polling. It fires exactly once, success or failure.
try {
  window.dispatchEvent(new CustomEvent("abu:fx", { detail: { available: ok } }));
} catch (_) {}
