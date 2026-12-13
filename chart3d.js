/* CliDent – the dental chart in 3D.
 * The same chart as the drawn one (clinical.js): the same findings, plans and selection, shown as a model of the mouth
 * (teeth set in pink gums) that turns with the mouse or a finger. A press on a tooth chooses it; a press on its crown
 * chooses the surface under the pointer (mesial, distal, buccal, lingual or occlusal), exactly like the drawn chart.
 * "X-ray" makes the gums clear, to see the roots, root canal fillings, implants and the teeth still growing in the bone.
 * three.js (vendor/three.min.js, MIT licence) is loaded only when the 3D chart is first opened. */
(window.DentaPlugins = window.DentaPlugins || []).push(function (C) {
  'use strict';
  const T = (x) => C.tr(x);
  const KEY = 'dentacheck.chart3d';
  let THREE = null, loading = null, failed = false, glOk = null;

  const hasWebGL = () => {
    if (glOk !== null) return glOk;
    try { const c = document.createElement('canvas'); glOk = !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'))); } catch (e) { glOk = false; }
    return glOk;
  };
  C.chart3d = {
    /** the 3D chart is shown (the user's choice on this device; 3D unless they chose the drawing) */
    on: () => !failed && hasWebGL() && (() => { try { const v = localStorage.getItem(KEY); return v ? v !== '0' : window.DENTA_CHART_VIEW !== '2d'; } catch (e) { return true; } })(),
    available: () => !failed && hasWebGL(),
    set(v) { try { localStorage.setItem(KEY, v ? '1' : '0'); } catch (e) { /* private mode */ } },
  };
  function load() {
    if (window.THREE) return Promise.resolve(window.THREE);
    if (!loading) loading = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'vendor/three.min.js'; s.async = true;
      s.onload = () => (window.THREE ? res(window.THREE) : rej(new Error('three.js')));
      s.onerror = () => rej(new Error('three.js'));
      document.head.appendChild(s);
    });
    return loading;
  }

  /* ---------------- the teeth: size (mm) and shape of each kind ---------------- */
  // W mesio-distal width, D bucco-lingual depth, H crown height, L root length, n roots
  const UP = { 1: ['incisor', 8.6, 7, 10.5, 13, 1], 2: ['incisor', 6.6, 6.2, 9, 13, 1], 3: ['canine', 7.6, 8, 10, 17, 1], 4: ['premolar', 7, 9, 8.5, 14, 2],
    5: ['premolar', 6.6, 9, 7.8, 14, 1], 6: ['molar', 10.2, 11, 7.5, 12.5, 3], 7: ['molar', 9, 11, 7, 12, 3], 8: ['molar', 8.6, 10.5, 6.5, 11, 3] };
  const LOW = { 1: ['incisor', 5.4, 5.9, 9, 12.5, 1], 2: ['incisor', 5.9, 6.2, 9.5, 13.5, 1], 3: ['canine', 7, 7.6, 11, 16, 1], 4: ['premolar', 7, 7.6, 8.5, 14, 1],
    5: ['premolar', 7.2, 8.2, 8, 14.5, 1], 6: ['molar', 11, 10.4, 7.5, 14, 2], 7: ['molar', 10.5, 10, 7, 13, 2], 8: ['molar', 10, 9.8, 7, 11, 2] };
  const PRIMARY = { 1: 1, 2: 2, 3: 3, 4: 6, 5: 7 };
  // how each kind leans (radians): forward (crown to the lips/cheek) and towards the middle
  const LEAN = { up: { incisor: 0.3, canine: 0.14, premolar: 0.05, molar: 0.0 }, low: { incisor: 0.14, canine: 0.06, premolar: -0.05, molar: -0.12 } };
  const quadrant = (t) => { const q = Math.floor(Number(t) / 10); return q > 4 ? q - 4 : q; };
  const isUpper = (t) => quadrant(t) <= 2;
  function kindOf(t) {
    const n = Number(t), d = n % 10, primary = Math.floor(n / 10) > 4, up = isUpper(t);
    const row = (up ? UP : LOW)[primary ? PRIMARY[d] : d];
    const k = primary ? 0.72 : 1;
    return { kind: row[0], W: row[1] * k, D: row[2] * k, H: row[3] * (primary ? 0.75 : 1), L: row[4] * (primary ? 0.62 : 1) * 0.78, roots: row[5], primary, up };
  }
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const sgnPow = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e);
  const anterior = (k) => k.kind === 'incisor' || k.kind === 'canine';

  /** The crown, in the tooth's own axes: +x mesial, +z buccal, +y towards the biting plane (biting edge at y = 0). */
  function crownGeometry(k) {
    const g = new THREE.SphereGeometry(1, 48, 34), p = g.attributes.position;
    const { W, D, H, kind } = k, ant = anterior(k);
    for (let i = 0; i < p.count; i++) {
      const x0 = p.getX(i), y0 = p.getY(i), z0 = p.getZ(i);
      // a rounded box (superellipsoid), then shaped by height
      const x = sgnPow(x0, 0.6), z = sgnPow(z0, 0.62), y = sgnPow(y0, ant ? 0.78 : 0.5);
      const v = (y + 1) / 2; // 0 at the neck, 1 at the biting surface
      let sx = 0.76 + 0.26 * Math.sin(Math.PI * Math.min(1, v * 0.8 + 0.15)), sz = 0.8 + 0.22 * Math.sin(Math.PI * Math.min(1, v * 0.9 + 0.1));
      if (kind === 'incisor') { sz *= 1 - 0.72 * Math.pow(v, 1.6); sx *= 0.8 + 0.24 * v; }
      if (kind === 'canine') { sz *= 1 - 0.4 * Math.pow(v, 1.5); sx *= 1 - 0.5 * smooth(0.6, 1, v) * (1 - Math.abs(z0) * 0.3); }
      if (kind === 'premolar') sx *= 1 - 0.1 * smooth(0.7, 1, v);
      // the cheek side bulges, the tongue side is flatter
      const X = x * (W / 2) * sx, Z = z * (D / 2) * sz * (z > 0 ? 1 : 0.94);
      let Y = -H + v * H;
      // cusps and grooves on the biting surface
      const top = smooth(0.7, 1, v);
      if (top > 0) {
        const nx = X / (W / 2), nz = Z / (D / 2);
        let bump = 0;
        const cusp = (cx, cz, r, h) => { bump += h * Math.exp(-((nx - cx) ** 2 + (nz - cz) ** 2) / r); };
        if (kind === 'molar') {
          cusp(0.42, 0.4, 0.11, 1); cusp(-0.42, 0.4, 0.11, 0.9); cusp(0.42, -0.42, 0.11, 1.1); cusp(-0.42, -0.42, 0.11, 0.8);
          if (!k.up) cusp(-0.05, 0.5, 0.07, 0.55);
        } else if (kind === 'premolar') { cusp(0, 0.45, 0.13, 1.1); cusp(0, -0.45, 0.13, k.up ? 1 : 0.55); }
        else if (kind === 'canine') cusp(0, 0, 0.25, 1.5);
        else { cusp(-0.55, 0, 0.1, 0.18); cusp(0, 0, 0.1, 0.22); cusp(0.55, 0, 0.1, 0.18); }
        let groove = 0;
        if (kind === 'molar') groove = 0.7 * (Math.exp(-(nz * nz) / 0.02) + Math.exp(-(nx * nx) / 0.02) * 0.7) * (1 - Math.min(1, Math.hypot(nx, nz) * 0.7));
        if (kind === 'premolar') groove = 0.6 * Math.exp(-(nz * nz) / 0.025) * (1 - Math.abs(nx) * 0.6);
        Y += top * (bump - groove) * (kind === 'molar' ? 1.1 : 0.9) - top * (ant ? (kind === 'canine' ? 0 : 0.2) : 0.9);
      }
      p.setXYZ(i, X, Y, Z);
    }
    g.computeVertexNormals();
    return g;
  }
  /** Which surface a point of the crown is on (the point in the tooth's own axes). */
  function surfaceOf(k, x, y, z) {
    const v = (y + k.H) / k.H, nx = x / (k.W / 2), nz = z / (k.D / 2);
    const ant = anterior(k);
    const r = Math.max(Math.abs(nx), Math.abs(nz));
    if (v > (ant ? 0.9 : 0.8) && (ant || r < 0.86)) return 'O';
    if (!ant && v > 0.5 && r < 0.62) return 'O'; // the bottom of the grooves between the cusps
    if (Math.abs(nx) > Math.abs(nz) * (ant ? 0.75 : 1)) return nx > 0 ? 'M' : 'D';
    return nz > 0 ? 'B' : 'L';
  }
  /** Where the roots are: [x, z] of each root top and its radius. */
  function rootLayout(k) {
    const r = Math.min(k.W, k.D);
    if (k.roots === 3) return [[k.W * 0.24, k.D * 0.22, r * 0.17], [-k.W * 0.24, k.D * 0.22, r * 0.16], [0, -k.D * 0.26, r * 0.19]];
    if (k.roots === 2 && k.kind === 'molar') return [[k.W * 0.27, 0, r * 0.2], [-k.W * 0.27, 0, r * 0.19]];
    if (k.roots === 2) return [[0, k.D * 0.2, r * 0.19], [0, -k.D * 0.2, r * 0.18]];
    return [[0, 0, r * (k.kind === 'incisor' ? 0.3 : 0.33)]];
  }
  function rootGeometry(k, [rx, rz, rad]) {
    const L = k.L * (k.roots > 1 ? 0.92 : 1), spreadTo = k.roots > 1 ? 1.45 : 1;
    const g = new THREE.CylinderGeometry(rad, rad * 0.3, L, 16, 10, false), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = (L / 2 - p.getY(i)) / L; // 0 at the neck, 1 at the tip
      const spread = 1 + t * (spreadTo - 1);
      p.setXYZ(i, rx * spread + p.getX(i) - 1.1 * t * t, -k.H + 0.8 - t * L, rz * spread + p.getZ(i));
    }
    g.computeVertexNormals();
    return { g, apex: new THREE.Vector3(rx * spreadTo - 1.1, -k.H + 0.8 - L, rz * spreadTo), top: new THREE.Vector3(rx, -k.H + 0.8, rz) };
  }

  /* ---------------- the arch: where each tooth stands ---------------- */
  function archPath(kParab) {
    // a parabola z = -k·x², measured along its length
    const pts = [];
    let s = 0, px = 0, pz = 0;
    for (let x = 0; x <= 70; x += 0.1) { const z = -kParab * x * x; s += Math.hypot(x - px, z - pz); pts.push([s, x, z]); px = x; pz = z; }
    return (len) => {
      let lo = 0, hi = pts.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m][0] < len) lo = m; else hi = m; }
      const [s0, x0, z0] = pts[lo], [s1, x1, z1] = pts[hi], f = (len - s0) / ((s1 - s0) || 1);
      const x = x0 + (x1 - x0) * f, z = z0 + (z1 - z0) * f, tl = Math.hypot(x1 - x0, z1 - z0) || 1;
      return { x, z, tx: (x1 - x0) / tl, tz: (z1 - z0) / tl };
    };
  }

  /* ---------------- the scene ---------------- */
  const COL = { enamel: '#f7f5ee', neck: '#e8d6b4', edge: '#e4e9ee', root: '#ead9bb', plan: '#f59e0b', pick: '#d4af5f', crown: '#f0cf78', veneer: '#d6e6ff',
    ghost: '#c9d2e3', implant: '#b9c0ca', canal: '#dc2626', gum: '#e27d86', gumDeep: '#b8505d' };
  const V = { // the camera: angle round (theta), angle from above (phi)
    front: { theta: 0, phi: 1.45 }, upper: { theta: 0, phi: Math.PI - 0.1, only: 'upper' }, lower: { theta: 0, phi: 0.1, only: 'lower' },
    right: { theta: -1.2, phi: 1.42 }, left: { theta: 1.2, phi: 1.42 } };
  const GAP = { closed: 1.2, open: 17 };
  const S3 = { wrap: null, canvas: null, renderer: null, scene: null, camera: null, root: null, jaws: {}, teeth: new Map(), pick: [], labels: [], gums: [],
    cam: { theta: 0, phi: 1.45, dist: 150, target: null }, goal: null, gap: GAP.closed, gapGoal: GAP.closed, only: null, open: false, xray: false,
    dirty: true, raf: 0, key: '', model: null, tip: null, t0: performance.now() };

  function makeLabel(text, on, dot) {
    const c = document.createElement('canvas'); c.width = 128; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = on ? '#d4af5f' : 'rgba(8,20,40,.78)';
    g.strokeStyle = on ? '#f6e4b4' : 'rgba(212,175,95,.5)'; g.lineWidth = 3;
    g.beginPath(); if (g.roundRect) g.roundRect(16, 10, 96, 44, 22); else g.rect(16, 10, 96, 44); g.fill(); g.stroke();
    g.fillStyle = on ? '#0b1a33' : '#f7f3ea'; g.font = '700 30px Cairo, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, dot ? 58 : 64, 34);
    if (dot) { g.fillStyle = dot; g.beginPath(); g.arc(94, 32, 7, 0, Math.PI * 2); g.fill(); }
    const tex = new THREE.CanvasTexture(c); tex.anisotropy = 4;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false }));
    s.renderOrder = 10; s.scale.set(7, 3.5, 1);
    return s;
  }
  const col = (a) => new THREE.Color(a);
  const mix = (a, b, f) => col(a).lerp(col(b), f);
  function dispose(o) {
    o.traverse((x) => {
      if (x.geometry) x.geometry.dispose();
      if (x.material) [].concat(x.material).forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); });
    });
  }
  /** A soft studio around the mouth, for the shine on the teeth, the gold and the metal. */
  function studio(renderer) {
    const pm = new THREE.PMREMGenerator(renderer), sc = new THREE.Scene();
    const g = new THREE.SphereGeometry(50, 32, 16), p = g.attributes.position, cs = [];
    for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 50, c = y > 0 ? mix('#6f7c98', '#ffffff', y) : mix('#6f7c98', '#141b2c', -y); cs.push(c.r, c.g, c.b); }
    g.setAttribute('color', new THREE.Float32BufferAttribute(cs, 3));
    sc.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
    const panel = (w, h, x, y, z, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); sc.add(m); };
    panel(40, 18, 0, 38, 26, 4); panel(18, 30, -40, 8, 14, 2); panel(18, 30, 40, 8, -10, 1.6);
    const tex = pm.fromScene(sc, 0.03).texture; pm.dispose();
    return tex;
  }

  function setup() {
    const wrap = document.createElement('div'); wrap.className = 'c3d';
    const canvas = document.createElement('canvas'); canvas.className = 'c3d-canvas';
    const bar = document.createElement('div'); bar.className = 'c3d-bar';
    const tip = document.createElement('div'); tip.className = 'c3d-tip'; tip.hidden = true; tip.dir = 'auto';
    wrap.append(canvas, bar, tip);
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: false });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    scene.environment = studio(renderer);
    const camera = new THREE.PerspectiveCamera(30, 2, 1, 1000);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8794, 0.4));
    // the lights turn with the camera, so the side being looked at is always lit
    const key = new THREE.DirectionalLight(0xfffaf0, 0.55); key.position.set(25, 45, 100); camera.add(key);
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.18); fill.position.set(-80, -30, 60); camera.add(fill);
    scene.add(camera);
    const root = new THREE.Group(); scene.add(root);
    Object.assign(S3, { wrap, canvas, renderer, scene, camera, root, tip, bar });
    S3.cam.target = new THREE.Vector3(0, 0, -15);
    controls(canvas);
    new ResizeObserver(() => { S3.dirty = true; }).observe(wrap);
  }

  function buildBar() {
    const b = (id, label, on) => `<button type="button" class="btn small${on ? ' on' : ''}" data-v="${id}">${C.esc(T(label))}</button>`;
    S3.bar.innerHTML = b('front', 'Front', !S3.only && S3.view === 'front') + b('upper', 'Upper jaw', S3.only === 'upper') + b('lower', 'Lower jaw', S3.only === 'lower')
      + b('right', "Patient's right side", S3.view === 'right') + b('left', "Patient's left side", S3.view === 'left') + b('open', 'Open mouth', S3.open)
      + b('xray', 'X-ray (roots)', S3.xray);
    S3.bar.querySelectorAll('button').forEach((x) => { x.onclick = () => view(x.dataset.v); });
  }
  function view(id) {
    if (id === 'open') { S3.open = !S3.open; S3.gapGoal = S3.open ? GAP.open : GAP.closed; }
    else if (id === 'xray') { S3.xray = !S3.xray; applyOnly(); }
    else { const v = V[id]; S3.view = id; S3.only = v.only || null; S3.goal = { theta: v.theta, phi: v.phi }; applyOnly(); }
    buildBar(); kick();
  }
  function applyOnly() {
    const shown = (up) => !S3.only || (S3.only === 'upper') === up;
    for (const [jaw, g] of Object.entries(S3.jaws)) g.visible = shown(jaw === 'upper');
    for (const o of S3.teeth.values()) o.group.visible = !o.buried || S3.xray;
    S3.gums.forEach((m) => { Object.assign(m, { opacity: S3.xray ? 0.2 : 1, transparent: S3.xray, depthWrite: !S3.xray }); m.needsUpdate = true; });
    S3.labels.forEach((l) => { l.material.map = S3.xray ? l.userData.texX : l.userData.tex; });
    placeLabels();
  }

  /* ---------------- building the mouth from the chart ---------------- */
  /** The teeth of one jaw, from the middle outwards on each side, and where along the arch each one stands. */
  function jawLayout(m, jaw) {
    const mixed = m.sets.length > 1, out = [];
    for (const side of [-1, 1]) {
      const pick = (set) => { const l = set[jaw], h = l.length / 2; return side < 0 ? l.slice(0, h).reverse() : l.slice(h); };
      let arch, under = [];
      // mixed teeth: the milk teeth in the arch with the first adult molars behind them, the adult front teeth still in the bone
      if (mixed) { const ad = pick(m.sets[0]), ch = pick(m.sets[1]); arch = [...ch, ...ad.slice(5)]; under = ad.slice(0, 5); }
      else arch = pick(m.sets[0]);
      let s = 0;
      const slots = arch.map((t, i) => {
        const k = kindOf(t), st = m.st[t], f = (st && st.flags) || new Set();
        const slot = { t, k, side, s0: s, s1: s + k.W + 0.3, c: s + k.W / 2 + 0.15, depth: k.L + (f.has('impacted') ? 5 : 0), gap: f.has('missing') && !f.has('implant'), P: anterior(k) ? 3.4 : 2.3 };
        s = slot.s1;
        if (under[i]) { const kb = kindOf(under[i]); kb.L *= 0.45; slot.under = { t: under[i], k: kb }; slot.depth = 3 + kb.H + kb.L; }
        return slot;
      });
      out.push({ side, slots, end: s });
    }
    return out;
  }
  /** The gum of one jaw: a ridge along the arch that holds the roots, scalloped round the neck of each tooth. */
  function gumGeometry(sides, place, up) {
    const ring = [], N = 40, rings = [];
    const at = (side, a) => { // the size of the teeth here (between the middles of two teeth, a blend of both)
      const sl = side.slots;
      let i = sl.findIndex((x) => a < x.s1); if (i < 0) i = sl.length - 1;
      const cur = sl[i], j = a < cur.c ? i - 1 : i + 1, nb = sl[Math.max(0, Math.min(sl.length - 1, j))];
      const w = nb === cur ? 0 : Math.abs(a - cur.c) / Math.abs(nb.c - cur.c);
      const L = (key) => cur[key] !== undefined ? cur[key] * (1 - w) + nb[key] * w : cur.k[key] * (1 - w) + nb.k[key] * w;
      const f = Math.min(1, Math.max(0, (a - cur.s0) / (cur.s1 - cur.s0)));
      return { H: L('H'), D: L('D'), depth: L('depth'), P: L('P'), f, gap: cur.gap };
    };
    const totalL = sides[0].end, totalR = sides[1].end, STEP = 0.45;
    for (let s = -totalL - 3.5; s <= totalR + 3.5 + 1e-6; s += STEP) {
      const side = s < 0 ? sides[0] : sides[1], a = Math.abs(s), e = Math.max(0, (a - side.end) / 3.5);
      const q = at(side, Math.min(a, side.end - 0.01)), b = q.D / 2;
      let m = -q.H + 0.5 + q.P * Math.pow(1 - Math.sin(Math.PI * q.f), 1.6);
      if (q.gap) m = m + ((-q.H + 2.8) - m) * Math.pow(Math.sin(Math.PI * q.f), 0.5); // a healed, flat ridge where a tooth is missing
      if (a > side.end - 0.01) m = -q.H + 0.5 + q.P;
      const bottom = -q.H - q.depth - 1.2, mid = (m + bottom) / 2, crest = q.gap ? m + 0.4 : m - 0.35;
      const prof = [[b * 0.9, m], [b + 1.25, m - 2], [b + 2, mid], [b + 1.3, bottom + 1.3], [b * 0.35, bottom], [-b * 0.35, bottom], [-b - 1.2, bottom + 1.3],
        [-b - 1.7, mid], [-b - 1.05, m - 2], [-b * 0.9, m], [-b * 0.35, crest], [b * 0.35, crest]];
      const g = Math.sqrt(Math.max(0, 1 - Math.min(1, e))), yc = -q.H - q.depth / 2;
      const curve = new THREE.CatmullRomCurve3(prof.map(([n, y]) => new THREE.Vector3(n * g, yc + (y - yc) * g, 0)), true, 'centripetal');
      const p = place(side.side, Math.min(a, side.end + 3.5));
      rings.push(curve.getSpacedPoints(N).slice(0, N).map((v) => [p.x + p.nx * v.x, (up ? -1 : 1) * v.y, p.z + p.nz * v.x, v.y]));
    }
    const pos = [], cols = [], idx = [];
    rings.forEach((r) => r.forEach(([x, y, z, ly]) => {
      pos.push(x, y, z);
      const c = mix(COL.gum, COL.gumDeep, smooth(-14, -26, ly)); cols.push(c.r, c.g, c.b);
    }));
    for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j < N; j++) {
      const a = i * N + j, b = i * N + ((j + 1) % N), c2 = (i + 1) * N + j, d = (i + 1) * N + ((j + 1) % N);
      idx.push(a, c2, b, b, c2, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    geo.setIndex(idx); geo.computeVertexNormals();
    return geo;
  }

  function build(m) {
    for (const ch of [...S3.root.children]) { S3.root.remove(ch); dispose(ch); }
    S3.teeth.clear(); S3.pick = []; S3.labels = []; S3.gums = []; S3.jaws = {};
    const sel = new Set(m.sel), child = m.sets.length === 1 && m.dent === 'child';
    for (const jaw of ['upper', 'lower']) {
      const up = jaw === 'upper', J = new THREE.Group();
      J.position.y = (up ? 1 : -1) * S3.gap / 2; S3.jaws[jaw] = J; S3.root.add(J);
      const path = archPath(child ? (up ? 0.07 : 0.082) : (up ? 0.036 : 0.043)), zShift = up ? 0 : (child ? -1.6 : -2.4);
      const place = (side, s) => {
        const at = path(s), x = side * at.x, z = at.z + zShift, tx = side * at.tx, tz = at.tz; // (tx,tz) points away from the middle
        let nx = tz, nz = -tx; if (nx * x + nz * (z + 22) < 0) { nx = -nx; nz = -nz; }
        return { x, z, tx, tz, nx, nz };
      };
      const sides = jawLayout(m, jaw), braces = [];
      // the gum
      const gm = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.35, side: THREE.DoubleSide, envMapIntensity: 0.5 });
      const gum = new THREE.Mesh(gumGeometry(sides, place, up), gm);
      gum.renderOrder = 2; S3.gums.push(gm); J.add(gum);
      for (const side of sides) for (const slot of side.slots) {
        const p = place(side.side, slot.c);
        const stand = (t, k, buried) => {
          const group = new THREE.Group();
          group.position.set(p.x, 0, p.z);
          group.rotation.y = Math.atan2(p.nx, p.nz);
          const lx = new THREE.Vector3(Math.cos(group.rotation.y), 0, -Math.sin(group.rotation.y));
          group.scale.set(lx.x * -p.tx + lx.z * -p.tz < 0 ? -1 : 1, up ? -1 : 1, 1);
          const body = new THREE.Group(); group.add(body);
          const o = toothMeshes(t, k, body, m, sel.has(t), m.CONDITIONS);
          // the tooth leans as in a real mouth, turning round its neck
          const lean = (up ? LEAN.up : LEAN.low)[k.kind];
          body.rotation.set(lean, 0, anterior(k) ? -0.05 : 0);
          if (o.impacted) { body.rotation.z += 0.35; body.rotation.x -= 0.1; }
          const neck = new THREE.Vector3(0, -k.H, 0);
          body.position.copy(neck).sub(neck.clone().applyEuler(body.rotation));
          if (o.impacted) body.position.y -= 4.5;
          if (buried) body.position.y -= slot.k.H + 3;
          o.lean = body.rotation.x; o.group = group; o.body = body; o.k = k; o.t = t; o.buried = buried; o.slot = slot;
          S3.teeth.set(t, o); J.add(group);
          const dot = o.rootMark;
          const label = makeLabel(String(t), sel.has(t), dot);
          label.userData = { up, t, tex: label.material.map, texX: dot ? makeLabel(String(t), sel.has(t)).material.map : label.material.map };
          S3.labels.push(label); J.add(label);
          if (o.bracketLocal) braces.push({ s: side.side * slot.c, o });
        };
        stand(slot.t, slot.k, false);
        if (slot.under) stand(slot.under.t, slot.under.k, true);
      }
      // the orthodontic wire through the brackets of this jaw
      J.updateMatrixWorld(true);
      braces.sort((a, b) => a.s - b.s);
      const wp = braces.map((x) => J.worldToLocal(x.o.body.localToWorld(x.o.bracketLocal.clone())));
      for (let i = 0; i + 1 < braces.length; i++) {
        if (wp[i].distanceTo(wp[i + 1]) > 14) continue;
        const planned = braces[i].o.bracketPlanned || braces[i + 1].o.bracketPlanned;
        J.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(wp[i], wp[i + 1]), 2, 0.26, 6, false),
          new THREE.MeshStandardMaterial({ color: planned ? COL.plan : '#d9dee6', metalness: 1, roughness: 0.25 })));
      }
    }
    applyOnly();
  }
  /** The tooth numbers: on the gum above each tooth when the mouth is seen from the front, outside the arch when seen from above or below. */
  function placeLabels() {
    for (const l of S3.labels) {
      const o = S3.teeth.get(l.userData.t), J = S3.jaws[o.k.up ? 'upper' : 'lower'], s = o.slot;
      J.updateMatrixWorld(true);
      const local = S3.only
        ? new THREE.Vector3(0, -o.k.H * 0.4, o.buried ? -(s.k.D / 2 + 3.6) : s.k.D / 2 + 4.6)
        : o.buried ? new THREE.Vector3(0, -s.k.H - s.depth - 4.5, 0) : new THREE.Vector3(0, -s.k.H - 4.6, s.k.D / 2 + 3.2);
      // in the tooth's place on the arch, not leaning with it
      const g = o.group;
      l.position.copy(J.worldToLocal(g.localToWorld(local)));
      l.userData.hide = o.buried && !S3.xray;
    }
  }

  function toothMeshes(t, k, body, m, selected, CONDS) {
    const ts = m.st[t] || { surfaces: {}, flags: new Set() }, f = ts.flags || new Set();
    const pl = m.planned[t] || [];
    const plSurf = new Set(pl.flatMap((x) => x.surfaces || [])), plCond = new Set(pl.flatMap((x) => x.conds || [x.cond]));
    const implant = f.has('implant'), missing = f.has('missing') && !implant;
    const wholePlan = pl.some((x) => !(x.surfaces || []).length && !(x.conds || [x.cond]).some((c) => ['rct', 'implant', 'missing', 'crown', 'braces', 'post', 'ssc', 'tempcrown', 'pulpotomy', 'bridge', 'veneer'].includes(c)));
    const o = { mats: [], wobble: f.has('mobile') && !missing, impacted: f.has('impacted') };
    // a coloured dot by the number for what is under the gum (seen with X-ray)
    o.rootMark = f.has('apical') || f.has('rct') || f.has('post') || f.has('pulpotomy') ? COL.canal : implant ? COL.implant : ['rct', 'implant', 'post', 'pulpotomy'].some((x) => plCond.has(x)) ? COL.plan : null;
    const pickable = (mesh, part) => { mesh.userData = { t, part }; S3.pick.push(mesh); return mesh; };

    // the crown: enamel shading from the neck to the edge, then each surface's finding
    const cg = crownGeometry(k), pos = cg.attributes.position, colors = new Float32Array(pos.count * 3);
    // a crown on the tooth: gold (crown, bridge), steel (children's stainless steel crown) or temporary (acrylic)
    const cap = f.has('ssc') ? 'ssc' : f.has('tempcrown') ? 'temp' : f.has('crown') || f.has('bridge') ? 'gold' : null, capped = !!cap;
    const capCol = { gold: COL.crown, ssc: '#d7dde5', temp: '#efe0b8' }[cap];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), s = surfaceOf(k, x, y, z), v = (y + k.H) / k.H;
      let c = capped ? col(capCol) : mix(COL.neck, COL.enamel, smooth(0.02, 0.55, v));
      if (!capped && anterior(k) && v > 0.82) c.lerp(col(COL.edge), smooth(0.82, 1, v) * 0.55);
      if (!capped) {
        if (ts.surfaces[s]) c = col(CONDS[ts.surfaces[s]].color);
        else if (f.has('veneer') && s === 'B') c = col(COL.veneer);
        else if (plSurf.has(s)) c = mix(COL.enamel, COL.plan, 0.75);
      }
      if (selected && m.surfs.includes(s)) c = c.lerp(col(COL.pick), 0.65);
      colors.set([c.r, c.g, c.b], i * 3);
    }
    cg.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const crownMat = cap === 'temp' ? new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0, roughness: 0.55, envMapIntensity: 0.4 })
      : capped ? new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 1, roughness: cap === 'ssc' ? 0.3 : 0.2, envMapIntensity: 1.2 })
      : new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.15, envMapIntensity: 0.6 });
    crownMat.emissive = col(wholePlan || plCond.has('missing') ? COL.plan : '#000000'); crownMat.emissiveIntensity = 0.3;
    if (missing) Object.assign(crownMat, { transparent: true, opacity: selected ? 0.4 : 0.16, depthWrite: false, vertexColors: false, color: col(selected ? COL.pick : COL.ghost), clearcoat: 0 });
    body.add(pickable(new THREE.Mesh(cg, crownMat), missing ? 'num' : 'crown'));
    if (selected) { // a gold outline round the chosen tooth
      const ring = new THREE.Mesh(crownGeometry(k), new THREE.MeshBasicMaterial({ color: COL.pick, side: THREE.BackSide }));
      ring.scale.set(1 + 1.3 / k.W, 1 + 0.6 / k.H, 1 + 1.3 / k.D); ring.position.y = 0.25; body.add(ring);
    }
    if (['crown', 'ssc', 'tempcrown', 'bridge'].some((x) => plCond.has(x)) && !capped && !missing) {
      const shell = new THREE.Mesh(crownGeometry(k), new THREE.MeshBasicMaterial({ color: COL.plan, wireframe: true, transparent: true, opacity: 0.4 }));
      shell.scale.setScalar(1.06); shell.position.y = 0.3; body.add(shell);
    }

    // the roots, or the implant (under the gum: seen with X-ray)
    // a root with something inside it (root canal filling, post) is drawn see-through, to show it
    const inside = ['rct', 'post', 'pulpotomy'].some((x) => f.has(x) || plCond.has(x));
    const rootMat = new THREE.MeshPhysicalMaterial({ color: COL.root, roughness: 0.55, transparent: missing || inside, opacity: missing ? 0.12 : inside ? 0.42 : 1, depthWrite: !missing && !inside });
    const apexes = [];
    if (implant || plCond.has('implant')) {
      const ghost = !implant;
      const mat = ghost ? new THREE.MeshBasicMaterial({ color: COL.plan, wireframe: true, transparent: true, opacity: 0.6 }) : new THREE.MeshStandardMaterial({ color: COL.implant, metalness: 1, roughness: 0.3 });
      const r = Math.min(k.W, k.D) * 0.22, L = Math.min(k.L, 12);
      const screw = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.7, L, 20, 1), mat);
      screw.position.y = -k.H + 0.4 - L / 2; body.add(ghost ? screw : pickable(screw, 'root'));
      for (let y = 1.2; y < L - 0.6; y += 1.2) {
        const thread = new THREE.Mesh(new THREE.TorusGeometry(r * (1 - (y / L) * 0.3) + 0.12, 0.2, 6, 24), mat);
        thread.rotation.x = Math.PI / 2; thread.position.y = -k.H + 0.4 - y; body.add(thread);
      }
      if (!ghost) apexes.push(new THREE.Vector3(0, -k.H - L, 0));
    }
    if (!implant) {
      for (const lay of rootLayout(k)) {
        const r = rootGeometry(k, lay);
        body.add(pickable(new THREE.Mesh(r.g, rootMat), missing ? 'num' : 'root'));
        apexes.push(r.apex);
        // the root canal filling (red), or a planned one (orange)
        if ((f.has('rct') || f.has('post') || plCond.has('rct') || plCond.has('post')) && !missing) {
          const curve = new THREE.CatmullRomCurve3([r.top.clone().setY(r.top.y + 1.5), r.top.clone().lerp(r.apex, 0.5).add(new THREE.Vector3(-0.3, 0, 0)), r.apex.clone().setY(r.apex.y + 0.6)]);
          const done = f.has('rct') || f.has('post');
          body.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.4, 8, false), new THREE.MeshStandardMaterial({ color: done ? COL.canal : COL.plan, emissive: done ? COL.canal : COL.plan, emissiveIntensity: 0.9 })));
        }
      }
    }
    // a post in the widest canal, holding the core
    if ((f.has('post') || plCond.has('post')) && !missing && !implant) {
      const lays = rootLayout(k), [rx, rz] = lays[k.roots === 3 ? 2 : 0], len = k.L * 0.55;
      const postMat = f.has('post') ? new THREE.MeshStandardMaterial({ color: '#cfd5dd', metalness: 1, roughness: 0.3 }) : new THREE.MeshBasicMaterial({ color: COL.plan, wireframe: true });
      const pst = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.45, len + 3, 12), postMat);
      pst.position.set(rx, -k.H + 2 - (len + 3) / 2, rz); body.add(pst);
    }
    // pulpotomy: the pulp chamber filled (seen with X-ray, at the neck of the tooth)
    if ((f.has('pulpotomy') || plCond.has('pulpotomy')) && !missing) {
      const ch = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshStandardMaterial({ color: f.has('pulpotomy') ? '#f8fafc' : COL.plan, emissive: f.has('pulpotomy') ? '#94a3b8' : COL.plan, emissiveIntensity: 0.3 }));
      ch.scale.set(k.W * 0.22, 1.4, k.D * 0.2); ch.position.y = -k.H - 0.6; body.add(ch);
    }
    if (f.has('apical')) apexes.forEach((a) => { const s = new THREE.Mesh(new THREE.SphereGeometry(1.7, 16, 12), new THREE.MeshStandardMaterial({ color: COL.canal, transparent: true, opacity: 0.6, emissive: COL.canal, emissiveIntensity: 0.35 })); s.position.copy(a); body.add(s); });
    if (f.has('fracture') && !missing) {
      const pts = [[-0.25, 0.9], [0.12, 0.72], [-0.1, 0.55], [0.2, 0.36]].map(([fx, fv]) => {
        const v = 1 - fv, y = -k.H + v * k.H;
        const depth = (k.D / 2) * (k.kind === 'incisor' ? 1 - 0.72 * Math.pow(v, 1.6) : k.kind === 'canine' ? 1 - 0.4 * Math.pow(v, 1.5) : 1) * (0.8 + 0.22 * Math.sin(Math.PI * Math.min(1, v * 0.9 + 0.1)));
        return new THREE.Vector3(fx * k.W * 0.35, y, depth + 0.1);
      });
      body.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.24, 6, false), new THREE.MeshBasicMaterial({ color: '#3b2a20' })));
    }
    if (plCond.has('missing') && !missing) { // planned extraction: an orange cross on the tooth
      const xm = new THREE.MeshBasicMaterial({ color: COL.plan });
      for (const a of [0.7, -0.7]) { const bar = new THREE.Mesh(new THREE.BoxGeometry(0.6, k.H * 1.2, 0.6), xm); bar.position.set(0, -k.H * 0.5, k.D / 2 + 0.5); bar.rotation.z = a; body.add(bar); }
    }
    // the bracket (the wire through the jaw is drawn after all the teeth stand)
    if ((f.has('braces') || plCond.has('braces')) && !missing) {
      const planned = !f.has('braces');
      const br = new THREE.Mesh(new THREE.BoxGeometry(Math.min(3.2, k.W * 0.45), 2.8, 1.2), new THREE.MeshStandardMaterial({ color: planned ? COL.plan : '#e3e7ee', metalness: 1, roughness: 0.25 }));
      br.position.set(0, -k.H * 0.55, k.D / 2 * (k.kind === 'incisor' ? 0.6 : 0.9) + 0.45); body.add(br);
      o.bracketLocal = br.position.clone(); o.bracketPlanned = planned;
    }
    return o;
  }

  /* ---------------- the camera, turning and picking ---------------- */
  function fit() {
    const w = S3.wrap.clientWidth || 600, h = S3.wrap.clientHeight || 420;
    const tan = Math.tan((S3.camera.fov * Math.PI) / 360);
    S3.baseDist = Math.max(70 / (2 * tan), (w < 600 ? 88 : 74) / (2 * tan * (w / h)));
    if (!S3.cam.set) { S3.cam.dist = S3.baseDist; S3.cam.set = true; }
  }
  function placeCamera() {
    const c = S3.cam, sp = Math.sin(c.phi), d = c.dist * (S3.only ? 1.22 : 1); // the whole arch, seen from above or below, needs a little more room
    S3.camera.position.set(c.target.x + d * sp * Math.sin(c.theta), c.target.y + d * Math.cos(c.phi), c.target.z + d * sp * Math.cos(c.theta));
    S3.camera.lookAt(c.target);
  }
  function kick() { S3.dirty = true; if (!S3.raf) S3.raf = requestAnimationFrame(frame); }
  function frame(now) {
    S3.raf = 0;
    if (!S3.wrap || !S3.wrap.isConnected) return;
    let busy = false;
    const w = S3.wrap.clientWidth, h = S3.wrap.clientHeight;
    if (w && h && (S3.canvas.width !== Math.round(w * S3.renderer.getPixelRatio()) || S3.canvas.height !== Math.round(h * S3.renderer.getPixelRatio()))) {
      S3.renderer.setSize(w, h, false); S3.camera.aspect = w / h; S3.camera.updateProjectionMatrix(); fit(); S3.dirty = true;
    }
    if (S3.goal) {
      const c = S3.cam, g = S3.goal, e = 0.16;
      c.theta += (g.theta - c.theta) * e; c.phi += (g.phi - c.phi) * e;
      if (Math.abs(g.theta - c.theta) + Math.abs(g.phi - c.phi) < 0.002) { c.theta = g.theta; c.phi = g.phi; S3.goal = null; }
      busy = true;
    }
    if (Math.abs(S3.gapGoal - S3.gap) > 0.02) {
      S3.gap += (S3.gapGoal - S3.gap) * 0.18;
      if (S3.jaws.upper) { S3.jaws.upper.position.y = S3.gap / 2; S3.jaws.lower.position.y = -S3.gap / 2; }
      busy = true;
    }
    let wob = false;
    const tt = (now - S3.t0) / 1000;
    for (const o of S3.teeth.values()) if (o.wobble && o.group.visible) { o.body.rotation.x = o.lean + Math.sin(tt * 7) * 0.06; wob = true; }
    if (S3.dirty || busy || wob) { placeCamera(); facing(); S3.renderer.render(S3.scene, S3.camera); S3.dirty = false; S3.drawn = S3.key; }
    S3.busy = busy;
    if (busy || wob) S3.raf = requestAnimationFrame(frame);
  }
  /** Numbers of teeth on the far side of the mouth are hidden (they would show through the near teeth). */
  function facing() {
    const cp = S3.camera.position;
    for (const l of S3.labels) {
      const g = S3.teeth.get(l.userData.t).group, a = g.rotation.y;
      const dx = cp.x - g.position.x, dz = cp.z - g.position.z, len = Math.hypot(dx, dz) || 1;
      l.visible = !l.userData.hide && (!!S3.only || (Math.sin(a) * dx + Math.cos(a) * dz) / len > -0.3);
    }
  }
  const ray = () => (S3.ray = S3.ray || new THREE.Raycaster());
  const shown = (o) => { while (o) { if (!o.visible) return false; o = o.parent; } return true; };
  function hit(ev) {
    const r = S3.canvas.getBoundingClientRect();
    const v = new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray().setFromCamera(v, S3.camera);
    const lab = ray().intersectObjects(S3.labels.filter(shown), false);
    if (lab.length) return { t: lab[0].object.userData.t, part: 'num' };
    const hits = ray().intersectObjects(S3.pick.filter((m) => shown(m) && (S3.xray || m.userData.part !== 'root')), false);
    if (!hits.length) return null;
    const h = hits[0], { t, part } = h.object.userData, o = S3.teeth.get(t);
    if (part !== 'crown') return { t, part };
    const lp = o.body.worldToLocal(h.point.clone()), surf = surfaceOf(o.k, lp.x, lp.y, lp.z);
    return { t, part: 'surf-' + surf, surf };
  }
  function tipText(t, surf) {
    const m = S3.model; if (!m) return '';
    const ts = m.st[t] || { surfaces: {}, flags: new Set() }, CONDS = m.CONDITIONS;
    const bits = [`<b>${C.esc(t)}</b>${surf ? ` · ${C.esc(T(m.SURFACES[surf]))}` : ''}`];
    Object.entries(ts.surfaces || {}).forEach(([s, c]) => bits.push(`${s}: ${C.esc(T(CONDS[c].label))}`));
    [...(ts.flags || [])].forEach((x) => CONDS[x] && bits.push(C.esc(T(CONDS[x].label))));
    (m.planned[t] || []).forEach((x) => bits.push(`<span class="c3d-plan">${C.esc(T('Planned'))}: ${C.esc(x.name)}</span>`));
    return bits.join('<br>');
  }
  function controls(cv) {
    const pts = new Map();
    let moved = 0, pinch = 0, hoverQ = null;
    cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = 0; S3.goal = null; S3.tip.hidden = true; });
    cv.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p) { // hover: what is under the pointer
        hoverQ = e; if (!S3.hoverRaf) S3.hoverRaf = requestAnimationFrame(() => {
          S3.hoverRaf = 0; const ev = hoverQ, h = hit(ev);
          cv.style.cursor = h ? 'pointer' : 'grab';
          if (!h) { S3.tip.hidden = true; return; }
          const r = S3.wrap.getBoundingClientRect();
          S3.tip.innerHTML = tipText(h.t, h.surf); S3.tip.hidden = false;
          S3.tip.style.left = `${Math.min(r.width - 200, ev.clientX - r.left + 14)}px`; S3.tip.style.top = `${ev.clientY - r.top + 14}px`;
        });
        return;
      }
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) S3.cam.dist = Math.min(S3.baseDist * 2.2, Math.max(S3.baseDist * 0.35, S3.cam.dist * (pinch / d)));
        pinch = d;
      } else {
        S3.cam.theta -= dx * 0.009;
        S3.cam.phi = Math.min(Math.PI - 0.08, Math.max(0.08, S3.cam.phi - dy * 0.009));
        if (S3.view) { S3.view = null; buildBar(); }
      }
      kick();
    });
    const up = (e) => {
      const was = pts.has(e.pointerId);
      pts.delete(e.pointerId); if (pts.size < 2) pinch = 0;
      if (!was || moved > 6 || pts.size) return;
      const h = hit(e);
      if (h) window.App.chartClick(h.t, h.part, { ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey });
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', (e) => { pts.delete(e.pointerId); pinch = 0; });
    cv.addEventListener('pointerleave', () => { if (!pts.size) S3.tip.hidden = true; });
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      S3.cam.dist = Math.min(S3.baseDist * 2.2, Math.max(S3.baseDist * 0.35, S3.cam.dist * (1 + Math.sign(e.deltaY) * 0.1)));
      kick();
    }, { passive: false });
    cv.addEventListener('dblclick', () => { S3.cam.dist = S3.baseDist; view('front'); });
  }

  /* ---------------- on the patient's chart screen ---------------- */
  /** While a service is being chosen for the chosen teeth: the teeth are drawn as they will be after it. */
  function withPreview(m) {
    const pv = m.preview;
    if (!pv || !pv.conds.length || !pv.teeth.length) return m;
    const st = { ...m.st };
    for (const t of pv.teeth) {
      const o = st[t] ? { surfaces: { ...st[t].surfaces }, flags: new Set(st[t].flags) } : { surfaces: {}, flags: new Set() };
      for (const c of pv.conds) {
        const d = m.CONDITIONS[c]; if (!d) continue;
        if (d.clear) { o.surfaces = {}; o.flags = new Set(); continue; }
        if (d.surface) { pv.surfaces.forEach((x) => { o.surfaces[x] = c; }); o.flags.delete('missing'); continue; }
        if (c === 'missing') { o.surfaces = {}; o.flags = new Set(); }
        if (['crown', 'ssc', 'tempcrown'].includes(c)) ['crown', 'ssc', 'tempcrown'].forEach((x) => o.flags.delete(x));
        if (c === 'implant') o.flags.delete('missing');
        o.flags.add(c);
      }
      st[t] = o;
    }
    return { ...m, st };
  }
  function focusOn(t, roots) {
    const o = S3.teeth.get(String(t)); if (!o) return;
    if (roots && !S3.xray) S3.xray = true;
    S3.only = null; S3.view = null;
    applyOnly();
    S3.goal = { theta: Math.max(-1.25, Math.min(1.25, o.group.rotation.y)), phi: o.k.up ? 1.66 : 1.28 };
  }
  C.chart3dRefresh = () => { const h = document.getElementById('chart3d'); if (h && THREE && S3.wrap) mount(h); };
  function mount(host) {
    if (!S3.wrap) { setup(); S3.view = 'front'; }
    if (S3.wrap.parentNode !== host) host.appendChild(S3.wrap);
    const m0 = C.chartModel && C.chartModel();
    if (!m0) return;
    const m = withPreview(m0);
    S3.model = m;
    const key = JSON.stringify([m.pid, m.dent, m.sel, m.surfs, Object.entries(m.st).map(([t, s]) => [t, s.surfaces, [...s.flags]]), m.planned]);
    if (key !== S3.key) { S3.key = key; build(m); }
    // a new preview: turn to the tooth, and show the roots when the work is in them
    const pv = m0.preview, pvKey = pv && pv.conds.length ? JSON.stringify([pv.teeth, pv.conds]) : '';
    if (pvKey && pvKey !== S3.pvKey) focusOn(pv.teeth[0], pv.conds.some((c) => ['rct', 'post', 'pulpotomy', 'implant', 'apical'].includes(c)));
    S3.pvKey = pvKey;
    buildBar(); fit(); kick();
  }
  C.HOOKS.afterRender = (C.HOOKS.afterRender || []).concat([() => {
    const host = document.getElementById('chart3d');
    if (!host) return;
    if (window.THREE) { THREE = window.THREE; mount(host); return; }
    host.classList.add('c3d-loading');
    load().then((x) => { THREE = x; host.classList.remove('c3d-loading'); const h = document.getElementById('chart3d'); if (h) mount(h); })
      .catch(() => { failed = true; C.render(); });
  }]);
  /** For tests: where tooth t (and one of its surfaces) is on the screen. */
  window.DentaChart3D = {
    /** drawn for the chart as it is now, and not turning */
    ready: () => !!(S3.wrap && S3.wrap.isConnected && S3.teeth.size && S3.drawn === S3.key && !S3.goal && !S3.busy),
    screenOf(t, surf) {
      const o = S3.teeth.get(String(t)); if (!o) return null;
      S3.scene.updateMatrixWorld(true);
      const k = o.k, local = { O: [0, -0.8, 0], B: [0, -k.H * 0.4, k.D / 2], L: [0, -k.H * 0.4, -k.D / 2], M: [k.W / 2, -k.H * 0.4, 0], D: [-k.W / 2, -k.H * 0.4, 0] }[surf || 'B'];
      const p = o.body.localToWorld(new THREE.Vector3(...local)).project(S3.camera), r = S3.canvas.getBoundingClientRect();
      return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
    },
    view,
    /** the service being chosen is shown on these teeth (before it is added) */
    previewing: () => S3.pvKey || '',
  };
});
