export const ADMIN_SCENE_SCRIPT = `
async function loadThree() {
  const urls = [
    'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js',
    'https://unpkg.com/three@0.170.0/build/three.module.js'
  ];
  for (const u of urls) {
    try { return await import(u); } catch {}
  }
  throw new Error('Failed to load Three.js');
}

function makeCanvas(w, h, paint) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (ctx) paint(ctx, w, h);
  return c;
}

function createCottonPaperMap(THREE) {
  const c = makeCanvas(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#fffaf0';
    ctx.fillRect(0, 0, w, h);
    let seed = 29;
    const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < 6200; i++) {
      const x = rand() * w;
      const y = rand() * h;
      ctx.strokeStyle = 'rgba(90,67,35,' + (rand() * 0.13) + ')';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + rand() * 3.1, y + rand() * 1.6);
      ctx.stroke();
    }
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  t.anisotropy = 2;
  return t;
}

function createLabelMat(THREE, text, bg, fg, ratio = 5.2, emissiveHex = null, emissiveInt = 0.35) {
  const c = makeCanvas(768, Math.round(768 / ratio), (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = fg;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 3;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.globalAlpha = 1;
    let fs = h * 0.52;
    ctx.font = 'bold ' + fs + 'px "Noto Serif SC", "Microsoft YaHei", sans-serif';
    fs *= Math.min(1, (w * 0.88) / Math.max(1, ctx.measureText(text).width));
    ctx.font = 'bold ' + fs + 'px "Noto Serif SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = fg;
    ctx.fillText(text, w / 2, h * 0.53);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.85, side: THREE.DoubleSide });
  if (emissiveHex) {
    mat.emissive = new THREE.Color(emissiveHex);
    mat.emissiveMap = t;
    mat.emissiveIntensity = emissiveInt;
  }
  return mat;
}

function createPlaceholderArt(THREE, title, accentHex) {
  const c = makeCanvas(256, 256, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 256, 256);
    g.addColorStop(0, '#192231');
    g.addColorStop(1, '#2D2129');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 4;
    ctx.strokeRect(18, 18, 220, 220);
    ctx.fillStyle = accentHex;
    ctx.globalAlpha = 0.2;
    ctx.beginPath();
    ctx.arc(128, 108, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.font = 'bold 21px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(title, 128, 190);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function createRadialGlowTex(THREE, stops) {
  const c = makeCanvas(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
    for (const [p, col] of stops) g.addColorStop(p, col);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

async function mountPaperCraftAdmin(host, callbacks) {
  const THREE = await loadThree();
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(host.clientWidth || window.innerWidth, host.clientHeight || window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const fogColors = {
    day: new THREE.Color('#E6D9BE'),
    night: new THREE.Color('#0F182A'),
    darkroom: new THREE.Color('#1B0D12')
  };
  scene.fog = new THREE.FogExp2(fogColors.night.getHex(), 0.014);

  const camera = new THREE.PerspectiveCamera(
    36,
    (host.clientWidth || window.innerWidth) / Math.max(1, host.clientHeight || window.innerHeight),
    0.1,
    180
  );
  const texLoader = new THREE.TextureLoader();
  texLoader.setCrossOrigin('anonymous');

  // Shared Paper Stock & Geometry Helpers (mirrors PaperCraft die-cut craftsmanship)
  const cottonMap = createCottonPaperMap(THREE);
  const stockCache = new Map();
  const stock = (hex, rough = 0.93, metal = 0.02) => {
    const k = hex + ':' + rough + ':' + metal;
    if (!stockCache.has(k)) {
      stockCache.set(k, new THREE.MeshStandardMaterial({
        color: hex,
        map: cottonMap,
        roughness: rough,
        metalness: metal,
        flatShading: true
      }));
    }
    return stockCache.get(k);
  };
  const glowMat = (hex, intensity = 0.85) =>
    new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: intensity, roughness: 0.3, flatShading: true });

  const C = {
    cream: '#FFF1D3',
    oat: '#DFC89F',
    red: '#CB4937',
    wine: '#873D37',
    teal: '#347B75',
    dark: '#253E42',
    gold: '#C79851',
    mint: '#B1F7D9',
    iron: '#293E40',
    patina: '#345852',
    bronze: '#8C623D'
  };

  const cream = stock(C.cream);
  const oat = stock(C.oat);
  const red = stock(C.red);
  const wine = stock(C.wine);
  const teal = stock(C.teal);
  const dark = stock(C.dark);
  const gold = stock(C.gold, 0.45, 0.55);
  const brass = new THREE.MeshStandardMaterial({ color: '#D4AF6A', roughness: 0.3, metalness: 0.72, flatShading: true });
  const copper = new THREE.MeshStandardMaterial({ color: '#C07B52', roughness: 0.34, metalness: 0.68, flatShading: true });
  const iron = stock(C.iron, 0.6, 0.45);
  const patina = stock(C.patina, 0.68, 0.25);
  const bronze = stock(C.bronze, 0.5, 0.55);

  function addMesh(parent, geo, mat, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  function box(parent, w, h, d, mat, x = 0, y = 0, z = 0) {
    return addMesh(parent, new THREE.BoxGeometry(w, h, d), mat, x, y, z);
  }
  function cyl(parent, rt, rb, h, mat, x = 0, y = 0, z = 0, seg = 12) {
    return addMesh(parent, new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z);
  }
  function disk(parent, r, d, mat, x = 0, y = 0, z = 0, seg = 16) {
    const m = cyl(parent, r, r, d, mat, x, y, z, seg);
    m.rotation.x = Math.PI / 2;
    return m;
  }
  function loop(parent, r, tube, mat, x = 0, y = 0, z = 0, seg = 32) {
    return addMesh(parent, new THREE.TorusGeometry(r, tube, 8, seg), mat, x, y, z);
  }
  function plane(parent, w, h, mat, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }
  function beam(parent, a, b, r, mat) {
    const dir = b.clone().sub(a);
    const len = dir.length();
    const m = addMesh(parent, new THREE.CylinderGeometry(r, r, len, 7), mat);
    m.position.copy(a).addScaledVector(dir, 0.5);
    m.quaternion.setFromUnitVectors(V(0, 1, 0), dir.normalize());
    return m;
  }
  function bend(parent, pts, r, mat, seg = 28) {
    const curve = new THREE.CatmullRomCurve3(pts);
    return addMesh(parent, new THREE.TubeGeometry(curve, seg, r, 7, false), mat);
  }
  // Die-cut rounded extruded casework with subtle rolled paper bevel
  function casework(parent, w, h, d, r, mat, x = 0, y = 0, z = 0) {
    const s = new THREE.Shape();
    const l = -w / 2;
    const b = -h / 2;
    const rr = Math.min(r, w * 0.45, h * 0.45);
    s.moveTo(l + rr, b);
    s.lineTo(-l - rr, b);
    s.quadraticCurveTo(-l, b, -l, b + rr);
    s.lineTo(-l, -b - rr);
    s.quadraticCurveTo(-l, -b, -l - rr, -b);
    s.lineTo(l + rr, -b);
    s.quadraticCurveTo(l, -b, l, -b - rr);
    s.lineTo(l, b + rr);
    s.quadraticCurveTo(l, b, l + rr, b);
    const g = new THREE.ExtrudeGeometry(s, {
      depth: d,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.015,
      bevelThickness: 0.015,
      curveSegments: 4
    });
    g.center();
    return addMesh(parent, g, mat, x, y, z);
  }
  function foldTris(parent, mat, verts) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    const uv = [];
    for (let i = 0; i < verts.length; i += 9) uv.push(0, 0, 1, 0, 0.5, 1);
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return addMesh(parent, g, mat);
  }
  function addRivets(parent, w, h, x, y, z) {
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      disk(parent, 0.032, 0.02, brass, x + sx * w / 2, y + sy * h / 2, z, 8);
    }
  }

  // ATMOSPHERIC SHADER SKY DOME (smooth zenith-to-horizon + Milky Way stars + Darkroom veil)
  const starCanvas = makeCanvas(2048, 1024, (ctx, w, h) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    let s = 7127;
    const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < 4200; i++) {
      const x = rnd() * w;
      const y = Math.acos(2 * rnd() - 1) * h / Math.PI;
      const bright = rnd() ** 4;
      const rad = 0.45 + 0.95 * bright;
      const tint = i % 7 === 0 ? '255,225,185' : i % 11 === 0 ? '195,222,255' : '232,242,255';
      const a = 0.25 + 0.72 * bright;
      const grd = ctx.createRadialGradient(x, y, 0, x, y, rad * 2.1);
      grd.addColorStop(0, 'rgba(' + tint + ',' + a + ')');
      grd.addColorStop(1, 'rgba(' + tint + ',0)');
      ctx.fillStyle = grd;
      ctx.beginPath();
      ctx.arc(x, y, rad * 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  const starTex = new THREE.CanvasTexture(starCanvas);
  starTex.wrapS = THREE.RepeatWrapping;

  const skyUniforms = {
    zenith: { value: new THREE.Color('#081022') },
    haze: { value: new THREE.Color('#1A2A48') },
    glowTint: { value: new THREE.Color('#D4AF6A') },
    starVis: { value: 1.0 },
    spin: { value: 0.0 },
    starMap: { value: starTex }
  };
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(95, 32, 20),
    new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      toneMapped: false,
      vertexShader: 'varying vec3 vRay; void main(){ vRay = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: \`
        varying vec3 vRay;
        uniform vec3 zenith, haze, glowTint;
        uniform float starVis, spin;
        uniform sampler2D starMap;
        const float PI = 3.14159265;
        void main() {
          vec3 rd = normalize(vRay);
          float h = rd.y + 0.12;
          float horizon = exp(-4.2 * abs(h));
          vec3 col = mix(zenith, haze, clamp(horizon * 0.92 + smoothstep(0.35, -0.35, rd.y) * 0.35, 0.0, 1.0));
          col += glowTint * exp(-10.0 * abs(h - 0.03)) * 0.16;
          if (starVis > 0.01) {
            float c = cos(spin), s = sin(spin);
            vec3 vr = vec3(rd.x * c - rd.z * s, rd.y, rd.x * s + rd.z * c);
            vec2 uv = vec2(atan(vr.z, vr.x) / (2.0 * PI) + 0.5, asin(clamp(vr.y, -1.0, 1.0)) / PI + 0.5);
            vec3 st = texture2D(starMap, uv).rgb;
            float band = exp(-36.0 * pow(dot(vr, normalize(vec3(0.42, 0.65, -0.63))), 2.0));
            col += (st * 0.9 + band * vec3(0.035, 0.052, 0.085)) * starVis * smoothstep(-0.08, 0.16, h);
          }
          gl_FragColor = vec4(col, 1.0);
        }
      \`
    })
  );
  scene.add(skyDome);

  // Lights
  const hemi = new THREE.HemisphereLight('#B8D4F8', '#523F33', 0.62);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight('#FFE9C2', 1.45);
  keyLight.position.set(10, 15, 9);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 42;
  keyLight.shadow.camera.left = -8.5;
  keyLight.shadow.camera.right = 8.5;
  keyLight.shadow.camera.top = 8.5;
  keyLight.shadow.camera.bottom = -8.5;
  keyLight.shadow.bias = -0.0006;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#6CA6D9', 0.48);
  rimLight.position.set(-11, 7, -9);
  scene.add(rimLight);

  // Celestial Moon & Sun
  const moonMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.95, 2), new THREE.MeshBasicMaterial({ color: '#FFF3CF' }));
  moonMesh.position.set(-14, 14, -22);
  scene.add(moonMesh);

  const sunMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1.15, 2), new THREE.MeshBasicMaterial({ color: '#FFE39D' }));
  sunMesh.position.set(14, 15, -20);
  scene.add(sunMesh);

  // FLOATING ISLAND ROOT
  const world = new THREE.Group();
  scene.add(world);

  // =========================================================================
  // 1. 9-STRATA SCULPTED ORIGAMI ISLAND CLIFF + DECK + STEPPING STONES + FENCES
  // =========================================================================
  const terrain = new THREE.Group();
  world.add(terrain);

  // Smooth 56-segment parchment deck + gold bevel lip + luminous teal/mint perimeter rim
  cyl(terrain, 4.46, 4.5, 0.18, stock('#EEDEB9'), 0, -0.09, 0, 56);
  cyl(terrain, 4.48, 4.44, 0.08, gold, 0, -0.215, 0, 56);
  const rimBeadA = loop(terrain, 4.48, 0.022, teal, 0, -0.125, 0, 56);
  rimBeadA.rotation.x = Math.PI / 2;
  const rimBeadB = loop(terrain, 4.46, 0.022, brass, 0, -0.205, 0, 56);
  rimBeadB.rotation.x = Math.PI / 2;
  const deckGlowRim = loop(terrain, 4.35, 0.017, glowMat('#A1F3D7', 0.62), 0, 0.003, 0, 56);
  deckGlowRim.rotation.x = Math.PI / 2;

  // 9 staggered folded geological strata with dark-ink fold seams
  const segN = 19;
  const rs = [4.44, 4.41, 4.25, 4.14, 3.74, 3.58, 2.52, 2.30, 1.28, 0.12];
  const ys = [-0.25, -0.35, -0.59, -0.71, -1.30, -1.42, -1.94, -2.04, -2.35, -2.82];
  const strataHex = ['#D6B58F', '#B68569', '#DFAC82', '#A47D65', '#789487', '#758B7D', '#B49474', '#737E71', '#646E67'];
  const rings = rs.map((r, j) =>
    Array.from({ length: segN }, (_, i) => {
      const a = (i / segN) * Math.PI * 2 + (j % 2) * 0.082;
      const noise = Math.sin(i * 12.7 + j * 1.77);
      const rr = r + noise * (j === 0 ? 0.005 : 0.13);
      return V(Math.sin(a) * rr, ys[j] + (j === 0 ? 0 : noise * 0.12), Math.cos(a) * rr);
    })
  );
  const seamMat = new THREE.LineBasicMaterial({ color: '#533F3A', transparent: true, opacity: 0.22 });
  for (let j = 0; j < rings.length - 1; j++) {
    const pts = [];
    const edges = [];
    for (let i = 0; i < segN; i++) {
      const k = (i + 1) % segN;
      const a = rings[j][i], b = rings[j][k], c = rings[j + 1][k], d = rings[j + 1][i];
      pts.push(a.x, a.y, a.z, d.x, d.y, d.z, b.x, b.y, b.z, b.x, b.y, b.z, d.x, d.y, d.z, c.x, c.y, c.z);
      edges.push(a.x, a.y, a.z, b.x, b.y, b.z, b.x, b.y, b.z, d.x, d.y, d.z);
    }
    const sm = stock(strataHex[j]).clone();
    sm.side = THREE.DoubleSide;
    foldTris(terrain, sm, pts);
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.Float32BufferAttribute(edges, 3));
    terrain.add(new THREE.LineSegments(eg, seamMat));
  }

  // Secondary floating rock islets around lower cliff
  const floatShards = [];
  for (const [x, y, z, s] of [[-5.1, -1.65, 1.85, 0.55], [4.9, -2.05, -1.35, 0.42], [2.4, -2.45, 3.6, 0.34]]) {
    const sg = new THREE.Group();
    sg.position.set(x, y, z);
    cyl(sg, s, s * 0.65, s * 0.45, stock('#D6B58F'), 0, 0, 0, 7);
    const bot = new THREE.Mesh(new THREE.ConeGeometry(s * 0.65, s * 1.15, 7), stock('#737E71'));
    bot.rotation.x = Math.PI;
    bot.position.y = -s * 0.8;
    sg.add(bot);
    sg.userData = { baseY: y, phase: x + z };
    world.add(sg);
    floatShards.push(sg);
  }

  // Baked Soft Contact Shadows stamped on deck under every structure
  const contactTex = createRadialGlowTex(THREE, [
    [0, 'rgba(42,34,36,0.38)'],
    [1, 'rgba(42,34,36,0)']
  ]);
  const contactMat = new THREE.MeshBasicMaterial({
    map: contactTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1
  });
  for (const [x, z, w, h] of [
    [-1.05, -0.82, 3.6, 2.35],
    [2.18, -1.15, 2.15, 2.15],
    [2.35, 1.25, 1.35, 1.25],
    [-1.65, 2.62, 2.85, 1.35],
    [-3.32, 0.95, 1.05, 1.05],
    [0.52, 0.52, 1.55, 1.55]
  ]) {
    const sh = plane(terrain, w, h, contactMat, x, 0.015, z);
    sh.rotation.x = -Math.PI / 2;
  }

  // Curved Die-Cut Stepping Stone Pathways connecting all landmarks
  const stoneMats = ['#CFB998', '#D8C9A9', '#C6B49D', '#DAC7AC'].map((hex) => stock(hex));
  const pathCurves = [
    [V(-0.1, 0, 3.65), V(0.15, 0, 2.35), V(0.42, 0, 1.35), V(-0.65, 0, 0.45)],
    [V(0.45, 0, 1.3), V(1.25, 0, 1.15), V(2.05, 0, 1.15)],
    [V(0.55, 0, 0.45), V(1.35, 0, -0.25), V(1.95, 0, -0.8)],
    [V(-0.08, 0, 2.55), V(-0.78, 0, 2.38), V(-1.45, 0, 2.15)]
  ];
  for (const pts of pathCurves) {
    const curve = new THREE.CatmullRomCurve3(pts);
    const count = Math.ceil(curve.getLength() / 0.36);
    for (let i = 0; i < count; i++) {
      const u = (i + 0.48) / count;
      const pos = curve.getPointAt(u);
      const tan = curve.getTangentAt(u);
      const st = casework(terrain, 0.38 + 0.045 * Math.sin(i * 7), 0.22, 0.032, 0.075, stoneMats[i % 4], pos.x, 0.017, pos.z);
      st.rotation.order = 'YXZ';
      st.rotation.set(-Math.PI / 2, Math.atan2(tan.x, tan.z) + 0.1 * Math.sin(i * 3), 0, 'YXZ');
    }
  }

  // Segmented Wooden-and-Brass Rope Fence Runs around perimeter
  const fenceWood = stock('#956744');
  const fenceRope = stock('#C8AD80');
  for (const start of [-2.55, -1.22, 0.88, 2.28]) {
    let prev = null;
    for (let i = 0; i < 4; i++) {
      const a = start + i * 0.155;
      const x = 4.08 * Math.sin(a);
      const z = 4.08 * Math.cos(a);
      const h = 0.32 + 0.03 * Math.sin(i * 7 + start);
      const post = cyl(terrain, 0.06, 0.074, h, fenceWood, x, h / 2, z, 7);
      post.rotation.y = i * 0.33;
      cyl(terrain, 0.064, 0.067, 0.036, brass, x, h - 0.068, z, 7);
      const top = V(x, h - 0.068, z);
      if (prev) {
        const mid = prev.clone().lerp(top, 0.5);
        mid.y -= 0.075;
        const sag = new THREE.QuadraticBezierCurve3(prev, mid, top);
        addMesh(terrain, new THREE.TubeGeometry(sag, 8, 0.012, 5, false), fenceRope);
      }
      prev = top;
    }
  }

  // Folded Origami Grass Tufts & Hanging Cliff Vines (organic scale & texture)
  const leafGeo = new THREE.BufferGeometry();
  leafGeo.setAttribute('position', new THREE.Float32BufferAttribute([
    0,0,0, -0.48,0.45,0, 0,0.49,0.21, 0,0.49,0.21, -0.48,0.45,0, 0,1,0,
    0,0,0, 0,0.49,0.21, 0.48,0.51,0, 0.48,0.51,0, 0,0.49,0.21, 0,1,0
  ], 3));
  leafGeo.computeVertexNormals();
  const greens = ['#397969', '#648B6F', '#8BA068'].map((h) => { const m = stock(h).clone(); m.side = THREE.DoubleSide; return m; });
  const petalMats = ['#E4A06D', '#CB5B49', '#F3D49D'].map((h) => { const m = stock(h).clone(); m.side = THREE.DoubleSide; return m; });
  function addLeaf(x, y, z, w, h, ang, lean, mat) {
    const b = addMesh(terrain, leafGeo, mat, x, y, z);
    b.scale.set(w, h, w);
    b.rotation.order = 'YXZ';
    b.rotation.set(0, ang, lean, 'YXZ');
  }
  [[-3.55, 1.35], [-2.75, 2.55], [2.75, 2.35], [3.55, 0.85], [1.95, -2.55], [-2.85, -2.15]].forEach(([x, z], j) => {
    for (let i = 0; i < 8; i++) {
      const a = i * 2.4 + j;
      addLeaf(x + 0.14 * Math.cos(a), 0.008, z + 0.14 * Math.sin(a), 0.13, 0.18 + 0.07 * Math.cos(i), a, 0.55 + 0.2 * Math.sin(i), greens[i % 3]);
    }
    const stemTop = V(x + 0.05, 0.24, z);
    beam(terrain, V(x, 0, z), stemTop, 0.013, greens[0]);
    for (let k = 0; k < 5; k++) addLeaf(stemTop.x, stemTop.y, stemTop.z, 0.08, 0.09, k * 1.257, 0.95, petalMats[j % 3]);
  });
  for (const a of [-1.52, -0.78, 0.72, 1.35, 2.18]) {
    let prev = V(4.42 * Math.sin(a), -0.14, 4.42 * Math.cos(a));
    for (const [i, [y, r]] of [[-0.38, 4.44], [-0.58, 4.36], [-0.86, 4.24], [-1.14, 4.05], [-1.40, 3.84]].entries()) {
      const ang = a + 0.035 * Math.sin(i * 1.7 + a);
      const pt = V(r * Math.sin(ang), y, r * Math.cos(ang));
      beam(terrain, prev, pt, 0.018, greens[0]);
      addLeaf(pt.x, y, pt.z, 0.11, 0.19, ang, (i % 2 ? 1 : -1) * 2.1, greens[i % 3]);
      prev = pt;
    }
  }

  // Foremost Cliff-Face Brass Telemetry Porthole Hatch (with 8 rivets & glowing status ring!)
  const hatch = new THREE.Group();
  hatch.position.set(-0.18, -1.04, 4.06);
  hatch.rotation.x = -0.17;
  disk(hatch, 0.56, 0.13, brass, 0, 0, 0, 36);
  disk(hatch, 0.49, 0.13, dark, 0, 0, 0.072, 36);
  const hatchRingMat = glowMat('#4CC9B0', 0.9);
  loop(hatch, 0.45, 0.032, hatchRingMat, 0, 0, 0.145, 32);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    disk(hatch, 0.03, 0.022, cream, 0.52 * Math.cos(a), 0.52 * Math.sin(a), 0.082, 8);
  }
  const hatchRotor = new THREE.Group();
  hatchRotor.position.z = 0.14;
  for (let i = 0; i < 4; i++) {
    const blade = box(hatchRotor, 0.46, 0.06, 0.03, brass, 0, 0, 0);
    blade.rotation.z = (i * Math.PI) / 4;
  }
  disk(hatchRotor, 0.1, 0.05, red, 0, 0, 0.02, 12);
  hatch.add(hatchRotor);
  terrain.add(hatch);

  // =========================================================================
  // INTERACTIVE LANDMARKS REGISTRY
  // =========================================================================
  const pickables = [];
  const landmarks = {};
  function registerLandmark(key, label, group) {
    group.userData.target = key;
    group.userData.label = label;
    group.userData.baseY = group.position.y;
    group.traverse((obj) => {
      obj.userData.target = key;
      obj.userData.label = label;
      if (obj.isMesh && !obj.userData.noPick) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        pickables.push(obj);
      }
    });
    landmarks[key] = group;
    world.add(group);
  }

  // =========================================================================
  // 2. RUNABLE IMAGE DARKROOM PRESS & LIVE 3D ARTIST EASEL (studio)
  // =========================================================================
  const studioGroup = new THREE.Group();
  studioGroup.position.set(-1.05, 0.02, -0.82);
  studioGroup.rotation.y = 0.18;

  // Heavy iron feet + die-cut beveled Wine & Terracotta Cabinet + Cream overhanging roof
  for (const fx of [-0.82, 0.82]) box(studioGroup, 0.36, 0.16, 0.78, dark, fx, 0.08, 0);
  casework(studioGroup, 2.38, 3.12, 1.08, 0.14, wine, 0, 1.72, 0);
  casework(studioGroup, 2.34, 3.06, 0.16, 0.12, red, 0, 1.74, 0.56);
  casework(studioGroup, 2.48, 0.15, 1.24, 0.06, cream, 0, 3.34, 0.02);
  // Sloped studio gable accent + brass exhaust chimney
  casework(studioGroup, 1.9, 0.12, 0.92, 0.05, oat, 0, 3.46, 0.02);
  cyl(studioGroup, 0.14, 0.18, 0.55, iron, 0.72, 3.72, -0.18, 10);
  cyl(studioGroup, 0.22, 0.14, 0.12, brass, 0.72, 4.02, -0.18, 10);

  // Backlit Marquee Sign ("RUNABLE · AI 显影工坊")
  casework(studioGroup, 2.16, 0.42, 0.09, 0.04, cream, 0, 2.98, 0.69);
  const marqueeMat = createLabelMat(THREE, 'RUNABLE · AI 显影工坊', C.cream, C.wine, 5.8, '#FFE5AD', 0.42);
  plane(studioGroup, 2.04, 0.32, marqueeMat, 0, 2.98, 0.752);
  addRivets(studioGroup, 2.1, 0.36, 0, 2.98, 0.74);

  // Recessed Brass-Framed Illuminated Print Showcase + Acrylic Glass Sheen
  casework(studioGroup, 1.48, 1.76, 0.1, 0.055, brass, -0.28, 1.82, 0.68);
  box(studioGroup, 1.38, 1.66, 0.07, dark, -0.28, 1.82, 0.75);
  const showcaseTex = new THREE.CanvasTexture(makeCanvas(256, 300, (ctx, w, h) => {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#FFF5DB');
    bg.addColorStop(0.55, '#F2DDB0');
    bg.addColorStop(1, '#D5B580');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    for (let row = 0; row < 3; row++) {
      const y0 = row * (h / 3);
      const g = ctx.createLinearGradient(0, y0, 0, y0 + h / 3);
      g.addColorStop(0, 'rgba(255,250,232,0.9)');
      g.addColorStop(0.85, 'rgba(42,54,60,0.24)');
      g.addColorStop(1, 'rgba(30,42,48,0.38)');
      ctx.fillStyle = g;
      ctx.fillRect(0, y0, w, h / 3);
    }
  }));
  showcaseTex.colorSpace = THREE.SRGBColorSpace;
  const showcaseBackMat = new THREE.MeshStandardMaterial({
    map: showcaseTex,
    emissive: '#FFE4A8',
    emissiveMap: showcaseTex,
    emissiveIntensity: 0.52,
    roughness: 0.72
  });
  plane(studioGroup, 1.34, 1.62, showcaseBackMat, -0.28, 1.82, 0.79);
  box(studioGroup, 1.28, 0.032, 0.04, glowMat('#FFF0BE', 1.1), -0.28, 2.61, 0.88);
  // 2 interior shelves holding miniature film canisters & color swatches
  for (let row = 0; row < 2; row++) {
    const sy = 1.24 + row * 0.58;
    box(studioGroup, 1.34, 0.055, 0.24, cream, -0.28, sy, 0.84);
    for (let k = 0; k < 4; k++) {
      const cols = ['#F97316', '#38BDF8', '#FACC15', '#A855F7'];
      cyl(studioGroup, 0.075, 0.075, 0.24, stock(cols[(k + row) % 4]), -0.7 + k * 0.28, sy + 0.145, 0.85, 8);
      cyl(studioGroup, 0.082, 0.082, 0.03, brass, -0.7 + k * 0.28, sy + 0.27, 0.85, 8);
    }
  }
  const glassSheen = plane(
    studioGroup,
    1.38,
    1.66,
    new THREE.MeshStandardMaterial({ color: '#FFF7E6', transparent: true, opacity: 0.11, roughness: 0.1, metalness: 0.12, depthWrite: false }),
    -0.28,
    1.82,
    0.96
  );
  glassSheen.userData.noPick = true;

  // Right Control Column on Press: Brass Camera Aperture Lens + 3 Illuminated Status Buttons + Paper Output Slot
  const lensOuter = cyl(studioGroup, 0.28, 0.31, 0.18, brass, 0.76, 2.22, 0.72, 16);
  lensOuter.rotation.x = Math.PI / 2;
  const lensGlassMat = new THREE.MeshStandardMaterial({ color: '#1B2838', emissive: '#38BDF8', emissiveIntensity: 0.85, roughness: 0.12, metalness: 0.65 });
  const lensGlass = cyl(studioGroup, 0.21, 0.21, 0.2, lensGlassMat, 0.76, 2.22, 0.74, 16);
  lensGlass.rotation.x = Math.PI / 2;

  for (const [i, col] of [['#5AF0D2'], ['#FF7A59'], ['#FFD26F']].entries()) {
    casework(studioGroup, 0.16, 0.16, 0.06, 0.03, glowMat(col[0], 0.9), 0.58 + i * 0.19, 1.66, 0.7);
  }
  const signMat = createLabelMat(THREE, '23 MODELS', C.dark, C.cream, 3.8, '#FFD891', 0.25);
  plane(studioGroup, 0.56, 0.15, signMat, 0.76, 1.38, 0.69);

  // Bottom Print Dispenser Bay with emerging photo sheet
  casework(studioGroup, 1.92, 0.44, 0.12, 0.05, dark, 0, 0.52, 0.68);
  const photoOut = casework(studioGroup, 0.72, 0.52, 0.025, 0.03, cream, -0.22, 0.42, 0.88);
  photoOut.rotation.x = -1.25;

  // Rotating Spoked Brass Press Gear on Right Wall
  const gearGroup = new THREE.Group();
  gearGroup.position.set(1.25, 1.65, 0.02);
  const gRim = loop(gearGroup, 0.42, 0.055, brass, 0, 0, 0, 20);
  gRim.rotation.y = Math.PI / 2;
  cyl(gearGroup, 0.14, 0.14, 0.14, brass, 0, 0, 0, 12).rotation.z = Math.PI / 2;
  for (let i = 0; i < 6; i++) {
    const sp = box(gearGroup, 0.07, 0.82, 0.06, brass, 0, 0, 0);
    sp.rotation.x = (i * Math.PI) / 6;
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const t = box(gearGroup, 0.09, 0.11, 0.11, brass, 0, Math.cos(a) * 0.48, Math.sin(a) * 0.48);
    t.rotation.x = a;
  }
  studioGroup.add(gearGroup);

  // Additive Warm Floor Light Spill in front of Press
  const spillTex = createRadialGlowTex(THREE, [
    [0, 'rgba(255,232,175,0.75)'],
    [0.45, 'rgba(255,208,128,0.28)'],
    [1, 'rgba(255,190,104,0)']
  ]);
  const machineSpillMat = new THREE.MeshBasicMaterial({ map: spillTex, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
  const machineSpill = plane(studioGroup, 2.8, 2.1, machineSpillMat, -0.15, 0.022, 1.52);
  machineSpill.rotation.x = -Math.PI / 2;
  machineSpill.userData.noPick = true;
  const studioLight = new THREE.PointLight('#FFE0A6', 1.4, 5.8, 1.8);
  studioLight.position.set(-0.2, 1.9, 1.45);
  studioGroup.add(studioLight);

  // Sculpted A-Frame Artist Easel beside Press (displays LIVE newest generated image!)
  const easelGroup = new THREE.Group();
  easelGroup.position.set(-1.92, 0, 0.52);
  easelGroup.rotation.y = 0.36;
  beam(easelGroup, V(-0.42, 0, 0.2), V(-0.12, 1.88, 0.02), 0.036, bronze);
  beam(easelGroup, V(0.42, 0, 0.2), V(0.12, 1.88, 0.02), 0.036, bronze);
  beam(easelGroup, V(0, 0, -0.58), V(0, 1.72, 0), 0.034, bronze);
  casework(easelGroup, 1.24, 0.08, 0.2, 0.025, brass, 0, 0.72, 0.16);
  const frameWrap = new THREE.Group();
  frameWrap.position.set(0, 1.38, 0.1);
  frameWrap.rotation.x = -0.11;
  casework(frameWrap, 1.24, 1.24, 0.075, 0.045, cream, 0, 0, 0);
  casework(frameWrap, 1.12, 1.12, 0.082, 0.025, brass, 0, 0, 0.005);
  const easelArtMat = new THREE.MeshStandardMaterial({
    map: createPlaceholderArt(THREE, 'LIVE CANVAS', '#D4AF6A'),
    roughness: 0.42
  });
  plane(frameWrap, 1.04, 1.04, easelArtMat, 0, 0, 0.068);
  const scanBarMat = new THREE.MeshBasicMaterial({ color: '#5EEAD4', transparent: true, opacity: 0 });
  const scanBar = box(frameWrap, 1.12, 0.055, 0.05, scanBarMat, 0, 0, 0.09);
  scanBar.userData.noPick = true;
  easelGroup.add(frameWrap);
  studioGroup.add(easelGroup);

  registerLandmark('studio', 'Runable 显影工坊机 & 实时画架', studioGroup);

  // =========================================================================
  // 3. OAUTH 2.1 ACCOUNT POOL LIGHTHOUSE TOWER (pool)
  // =========================================================================
  const poolGroup = new THREE.Group();
  poolGroup.position.set(2.18, 0.02, -1.15);
  poolGroup.rotation.y = -0.35;

  // Stepped octagonal masonry & cream body + ribbed brass collars + gallery deck
  cyl(poolGroup, 0.96, 1.08, 0.22, iron, 0, 0.11, 0, 8);
  cyl(poolGroup, 0.88, 0.95, 0.12, brass, 0, 0.28, 0, 8);
  cyl(poolGroup, 0.72, 0.86, 1.65, cream, 0, 1.16, 0, 8);
  cyl(poolGroup, 0.78, 0.81, 0.16, teal, 0, 1.55, 0, 8);
  // Gallery platform with 8 miniature brass stanchions + handrail
  cyl(poolGroup, 0.96, 0.78, 0.14, brass, 0, 2.02, 0, 8);
  const railLoop = loop(poolGroup, 0.91, 0.02, brass, 0, 2.34, 0, 16);
  railLoop.rotation.x = Math.PI / 2;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    cyl(poolGroup, 0.022, 0.022, 0.28, iron, Math.cos(a) * 0.9, 2.2, Math.sin(a) * 0.9, 6);
  }
  // 6-mullion Illuminated Lantern Room
  const towerGlassMat = new THREE.MeshStandardMaterial({ color: '#FFE8B5', emissive: '#D4AF6A', emissiveIntensity: 0.95, transparent: true, opacity: 0.72, roughness: 0.2 });
  cyl(poolGroup, 0.56, 0.56, 0.68, towerGlassMat, 0, 2.42, 0, 6);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    cyl(poolGroup, 0.026, 0.026, 0.7, iron, Math.cos(a) * 0.57, 2.42, Math.sin(a) * 0.57, 6);
  }
  // Stepped Cupola Roof + Spinning Anemometer Finial
  cyl(poolGroup, 0.12, 0.84, 0.55, patina, 0, 3.02, 0, 8);
  cyl(poolGroup, 0.86, 0.86, 0.06, brass, 0, 2.76, 0, 8);
  cyl(poolGroup, 0.04, 0.06, 0.42, brass, 0, 3.45, 0, 8);
  const anemometer = new THREE.Group();
  anemometer.position.y = 3.62;
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const arm = box(anemometer, 0.34, 0.025, 0.025, brass, Math.cos(a) * 0.17, 0, Math.sin(a) * 0.17);
    arm.rotation.y = -a;
    addMesh(anemometer, new THREE.SphereGeometry(0.055, 8, 6), red, Math.cos(a) * 0.34, 0, Math.sin(a) * 0.34);
  }
  poolGroup.add(anemometer);

  // Orbiting Account Health Orbs
  const statusRing = new THREE.Group();
  statusRing.position.y = 2.45;
  poolGroup.add(statusRing);
  const poolLight = new THREE.PointLight('#FBD38D', 1.5, 6.8, 1.8);
  poolLight.position.set(0, 2.45, 0);
  poolGroup.add(poolLight);

  function updateAccountOrbs(accounts) {
    while (statusRing.children.length) statusRing.remove(statusRing.children[0]);
    const list = (accounts && accounts.length) ? accounts : [{ status: 'NEEDS_REAUTH' }];
    const count = Math.min(list.length, 8);
    for (let i = 0; i < count; i++) {
      const a = list[i];
      const st = a.quota?.exhausted ? 'COOLDOWN' : a.status;
      const color = st === 'HEALTHY' ? '#4CC9B0' : st === 'COOLDOWN' ? '#F59E0B' : st === 'DISABLED' ? '#64748B' : '#FB7185';
      const orb = addMesh(statusRing, new THREE.OctahedronGeometry(0.15, 0), glowMat(color, 0.95));
      const ang = (i / count) * Math.PI * 2;
      orb.position.set(Math.cos(ang) * 1.15, Math.sin(ang * 2) * 0.12, Math.sin(ang) * 1.15);
    }
  }
  updateAccountOrbs([]);
  registerLandmark('pool', 'OAuth 账号池灯塔 & 额度监控', poolGroup);

  // =========================================================================
  // 4. CREDENTIALS & OAUTH 2.1 POSTBOX (overview)
  // =========================================================================
  const overviewGroup = new THREE.Group();
  overviewGroup.position.set(2.35, 0.02, 1.25);
  overviewGroup.rotation.y = -0.68;

  cyl(overviewGroup, 0.26, 0.32, 0.14, iron, 0, 0.07, 0, 8);
  cyl(overviewGroup, 0.1, 0.13, 1.05, iron, 0, 0.64, 0, 8);
  cyl(overviewGroup, 0.16, 0.16, 0.05, brass, 0, 1.14, 0, 8);
  casework(overviewGroup, 0.78, 0.62, 0.96, 0.08, red, 0, 1.48, 0);
  const mailRoof = cyl(overviewGroup, 0.38, 0.38, 0.98, wine, 0, 1.78, 0, 12);
  mailRoof.rotation.x = Math.PI / 2;
  casework(overviewGroup, 0.64, 0.11, 0.05, 0.02, brass, 0, 1.62, 0.49);
  // Crisp Airmail Envelope peeking out of slot
  const envMat = createLabelMat(THREE, 'OAUTH 2.1', C.cream, C.teal, 1.9);
  const envMesh = casework(overviewGroup, 0.5, 0.34, 0.025, 0.02, cream, 0, 1.62, 0.62);
  envMesh.rotation.x = -1.2;
  const envTop = plane(overviewGroup, 0.44, 0.28, envMat, 0, 1.652, 0.635);
  envTop.rotation.x = -1.2;
  const mailFlag = new THREE.Group();
  mailFlag.position.set(0.43, 1.56, 0.12);
  box(mailFlag, 0.04, 0.52, 0.04, brass, 0, 0.22, 0);
  casework(mailFlag, 0.045, 0.18, 0.24, 0.02, gold, 0, 0.42, 0.1);
  overviewGroup.add(mailFlag);

  registerLandmark('overview', '接入凭据与 OAuth 邮筒', overviewGroup);

  // =========================================================================
  // 5. 3D HANGING POLAROID CACHE GALLERY LINE & ARCHIVE CRATE (system)
  // =========================================================================
  const systemGroup = new THREE.Group();
  systemGroup.position.set(-1.52, 0.02, 2.58);
  systemGroup.rotation.y = 0.34;

  for (const px of [-1.25, 1.25]) {
    cyl(systemGroup, 0.12, 0.16, 0.1, iron, px, 0.05, 0, 8);
    cyl(systemGroup, 0.042, 0.055, 1.88, brass, px, 0.98, 0, 8);
    addMesh(systemGroup, new THREE.SphereGeometry(0.08, 10, 8), gold, px, 1.95, 0);
  }
  const sagWire = new THREE.QuadraticBezierCurve3(V(-1.25, 1.84, 0), V(0, 1.66, 0), V(1.25, 1.84, 0));
  addMesh(systemGroup, new THREE.TubeGeometry(sagWire, 18, 0.013, 6, false), iron);

  const polaroidPivots = [];
  const polaroidArtMats = [];
  const pLabels = ['CACHE #1', 'CACHE #2', 'CACHE #3'];
  for (let i = 0; i < 3; i++) {
    const u = 0.2 + i * 0.3;
    const anchor = sagWire.getPointAt(u);
    const pivot = new THREE.Group();
    pivot.position.copy(anchor);
    // Tiny wooden clothespin + beveled Polaroid card
    box(pivot, 0.055, 0.13, 0.06, bronze, 0, -0.03, 0);
    casework(pivot, 0.72, 0.86, 0.032, 0.03, cream, 0, -0.49, 0);
    const artMat = new THREE.MeshStandardMaterial({
      map: createPlaceholderArt(THREE, pLabels[i], i === 0 ? '#4CC9B0' : i === 1 ? '#D4AF6A' : '#FB7185'),
      roughness: 0.45
    });
    plane(pivot, 0.62, 0.62, artMat, 0, -0.43, 0.032);
    const backPic = plane(pivot, 0.62, 0.62, artMat, 0, -0.43, -0.032);
    backPic.rotation.y = Math.PI;
    systemGroup.add(pivot);
    polaroidPivots.push(pivot);
    polaroidArtMats.push(artMat);
  }

  // Beveled Darkroom Print Crate beside clothesline
  casework(systemGroup, 0.78, 0.48, 0.62, 0.04, oat, -1.12, 0.25, -0.46);
  box(systemGroup, 0.82, 0.08, 0.66, teal, -1.12, 0.25, -0.46);
  addRivets(systemGroup, 0.7, 0.38, -1.12, 0.25, -0.14);

  registerLandmark('system', '3D 图床拍立得画廊 & 归档工具', systemGroup);

  // =========================================================================
  // 6. VICTORIAN BRASS DARKROOM STREETLAMP (lamp — with light cone & pull cord!)
  // =========================================================================
  const lampGroup = new THREE.Group();
  lampGroup.position.set(-3.32, 0.02, 0.95);
  lampGroup.rotation.y = -0.35;

  const lBase = (rt, rb, h, y, m) => cyl(lampGroup, rt, rb, h, m, 0, y, 0, 8);
  lBase(0.28, 0.32, 0.1, 0.05, iron);
  lBase(0.24, 0.27, 0.05, 0.125, brass);
  lBase(0.18, 0.23, 0.15, 0.22, patina);
  lBase(0.12, 0.16, 0.2, 0.39, iron);
  lBase(0.055, 0.08, 2.15, 1.56, patina);
  for (const ry of [0.18, 0.49, 2.52, 2.68]) lBase(0.095, 0.098, 0.025, ry, brass);
  // Curved wrought-iron scroll arm & brass bracket
  bend(lampGroup, [V(0, 2.66, 0), V(0.03, 2.98, 0), V(0.23, 3.22, 0), V(0.50, 3.24, 0), V(0.68, 3.06, 0)], 0.038, iron);
  bend(lampGroup, [V(0, 2.52, 0), V(0.21, 2.72, 0), V(0.41, 2.88, 0), V(0.43, 3.03, 0), V(0.31, 3.06, 0)], 0.022, brass);

  const lanternHead = new THREE.Group();
  lanternHead.position.set(0.68, 2.68, 0);
  cyl(lanternHead, 0.055, 0.28, 0.18, patina, 0, 0.18, 0, 6);
  cyl(lanternHead, 0.28, 0.28, 0.026, brass, 0, 0.085, 0, 6);
  cyl(lanternHead, 0.012, 0.05, 0.1, brass, 0, 0.32, 0, 6);
  const lampGlassMat = new THREE.MeshStandardMaterial({ color: '#E4D2A6', emissive: '#FFB951', emissiveIntensity: 0.75, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false, roughness: 0.35 });
  cyl(lanternHead, 0.22, 0.16, 0.35, lampGlassMat, 0, -0.1, 0, 6).userData.noPick = true;
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    beam(lanternHead, V(0.16 * Math.sin(a), -0.28, 0.16 * Math.cos(a)), V(0.23 * Math.sin(a), 0.08, 0.23 * Math.cos(a)), 0.016, iron);
  }
  cyl(lanternHead, 0.17, 0.15, 0.04, brass, 0, -0.29, 0, 6);
  const bulbMat = new THREE.MeshStandardMaterial({ color: '#FFF0C2', emissive: '#FFB447', emissiveIntensity: 2.8, roughness: 0.2 });
  addMesh(lanternHead, new THREE.SphereGeometry(0.085, 14, 10), bulbMat, 0, -0.11, 0).scale.y = 1.22;

  // Pull cord with spring animation on click
  const pullCord = new THREE.Group();
  pullCord.position.set(0.11, -0.31, 0.07);
  cyl(pullCord, 0.008, 0.008, 0.44, bronze, 0, -0.22, 0, 6);
  addMesh(pullCord, new THREE.SphereGeometry(0.048, 10, 8), brass, 0, -0.46, 0);
  lanternHead.add(pullCord);

  // Volumetric Shader Light Cone + Additive Halo Sprite + Ground Light Pool
  const lampHaloTex = createRadialGlowTex(THREE, [
    [0, 'rgba(255,227,153,0.95)'],
    [0.32, 'rgba(255,185,78,0.48)'],
    [1, 'rgba(255,162,67,0)']
  ]);
  const lampHaloMat = new THREE.SpriteMaterial({ map: lampHaloTex, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending });
  const lampHalo = new THREE.Sprite(lampHaloMat);
  lampHalo.position.set(0, -0.11, 0);
  lampHalo.scale.setScalar(1.15);
  lampHalo.userData.noPick = true;
  lanternHead.add(lampHalo);

  const coneUniforms = { strength: { value: 1.0 }, tint: { value: new THREE.Color('#FFB55C') } };
  const lightConeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: coneUniforms,
    vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'varying vec2 v; uniform float strength; uniform vec3 tint; void main(){ gl_FragColor=vec4(tint, strength * 0.115 * sin(3.14159*v.y) * (0.28 + 0.72*v.y)); }'
  });
  const lightCone = new THREE.Mesh(new THREE.ConeGeometry(1.02, 2.56, 28, 1, true), lightConeMat);
  lightCone.position.set(0.68, 1.32, 0);
  lightCone.userData.noPick = true;
  lampGroup.add(lightCone);

  const lampPoolMat = new THREE.MeshBasicMaterial({ map: lampHaloTex, transparent: true, opacity: 0.65, depthWrite: false, blending: THREE.AdditiveBlending });
  const lampPool = plane(lampGroup, 2.35, 2.25, lampPoolMat, 0.68, 0.032, 0);
  lampPool.rotation.x = -Math.PI / 2;
  lampPool.userData.noPick = true;

  const streetLight = new THREE.PointLight('#FFC36F', 3.4, 7.5, 1.8);
  streetLight.position.set(0, -0.16, 0);
  lanternHead.add(streetLight);
  lampGroup.add(lanternHead);

  registerLandmark('lamp', '维多利亚暗房街灯（点击拉绳开关）', lampGroup);

  // =========================================================================
  // 7. CENTER MCP ROUTING CRYSTAL + 8-MODEL PRISM ASTROLABE + COPPER CONDUITS
  // =========================================================================
  const coreGroup = new THREE.Group();
  coreGroup.position.set(0.52, 0.02, 0.52);
  cyl(coreGroup, 0.52, 0.66, 0.16, iron, 0, 0.08, 0, 8);
  cyl(coreGroup, 0.44, 0.52, 0.12, brass, 0, 0.22, 0, 8);
  const crystal = addMesh(coreGroup, new THREE.OctahedronGeometry(0.32, 0), glowMat('#4CC9B0', 0.95), 0, 1.08, 0);
  const haloGroup = new THREE.Group();
  haloGroup.position.y = 1.08;
  const ring = loop(haloGroup, 0.68, 0.025, brass, 0, 0, 0, 28);
  ring.rotation.x = Math.PI / 2;
  const gemCols = ['#F97316', '#FB923C', '#38BDF8', '#0EA5E9', '#FACC15', '#EAB308', '#A855F7', '#EC4899'];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    addMesh(haloGroup, new THREE.OctahedronGeometry(0.082, 0), glowMat(gemCols[i], 0.8), Math.cos(a) * 0.68, 0, Math.sin(a) * 0.68);
  }
  coreGroup.add(haloGroup);
  const coreLight = new THREE.PointLight('#4CC9B0', 1.25, 5.2, 2);
  coreLight.position.y = 1.15;
  coreGroup.add(coreLight);
  world.add(coreGroup);

  // Curved Copper Conduits & Gliding Data Packets
  const conduitDefs = [
    { pts: [V(2.18, 0.08, -1.15), V(1.45, 0.08, -0.35), V(0.52, 0.08, 0.52)], color: '#D4AF6A' },
    { pts: [V(0.52, 0.08, 0.52), V(-0.25, 0.08, 0.05), V(-1.05, 0.08, -0.45)], color: '#4CC9B0' },
    { pts: [V(-1.05, 0.08, -0.25), V(-1.55, 0.08, 1.05), V(-1.45, 0.08, 2.22)], color: '#38BDF8' },
    { pts: [V(2.35, 0.08, 1.25), V(1.45, 0.08, 0.92), V(0.52, 0.08, 0.52)], color: '#FB7185' }
  ];
  const packets = [];
  for (const cd of conduitDefs) {
    const curve = new THREE.CatmullRomCurve3(cd.pts);
    addMesh(world, new THREE.TubeGeometry(curve, 18, 0.032, 6, false), copper);
    for (let k = 0; k < 2; k++) {
      const bead = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), new THREE.MeshBasicMaterial({ color: cd.color }));
      world.add(bead);
      packets.push({ mesh: bead, curve, u: k * 0.5, speed: 0.24 + Math.random() * 0.1 });
    }
  }

  // Sculpted Paper Clouds floating outside island
  const clouds = [];
  for (let i = 0; i < 5; i++) {
    const cg = new THREE.Group();
    for (let p = 0; p < 3; p++) {
      const m = addMesh(cg, new THREE.DodecahedronGeometry(0.58 + (p === 1 ? 0.2 : 0), 0), cream, (p - 1) * 0.66, p === 1 ? 0.18 : 0, (p % 2) * 0.18);
      m.scale.set(1.22, 0.58, 0.8);
    }
    const ang = (i / 5) * Math.PI * 2;
    const rad = 11.4 + (i % 2) * 2.1;
    cg.userData = { ang, rad, y: 3.4 + (i % 3) * 1.15, speed: 0.026 + (i % 3) * 0.009 };
    scene.add(cg);
    clouds.push(cg);
  }

  // Weather Particles (Golden Dust / Snow / Rain)
  const pCount = 460;
  const pPos = new Float32Array(pCount * 3);
  const pVel = new Float32Array(pCount);
  for (let i = 0; i < pCount; i++) {
    pPos[i * 3] = (Math.random() - 0.5) * 20;
    pPos[i * 3 + 1] = Math.random() * 14 - 2;
    pPos[i * 3 + 2] = (Math.random() - 0.5) * 20;
    pVel[i] = 0.5 + Math.random() * 0.9;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  const pMat = new THREE.PointsMaterial({ color: '#FFE6A7', size: 0.12, transparent: true, opacity: 0.55 });
  const weatherPoints = new THREE.Points(pGeo, pMat);
  scene.add(weatherPoints);

  // Live Real Image Texture Loader for 3D Easel & Hanging Polaroid Frames
  const loadedTexCache = new Map();
  function applyTextureToMat(url, mat) {
    if (!url) return;
    if (loadedTexCache.has(url)) {
      mat.map = loadedTexCache.get(url);
      mat.needsUpdate = true;
      return;
    }
    texLoader.load(
      url,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        loadedTexCache.set(url, tex);
        mat.map = tex;
        mat.needsUpdate = true;
      },
      undefined,
      () => {}
    );
  }
  function setGalleryImages(urls) {
    if (!Array.isArray(urls) || urls.length === 0) return;
    applyTextureToMat(urls[0], easelArtMat);
    for (let i = 0; i < polaroidArtMats.length; i++) {
      if (urls[i]) applyTextureToMat(urls[i], polaroidArtMats[i]);
    }
  }

  // Camera Presets & Smooth Damping
  const SHOTS = {
    home:     { yaw: 0.38, pitch: 0.33, dist: 15.2, tx: 0.0,  ty: 0.68, tz: 0.0 },
    studio:   { yaw: 0.24, pitch: 0.28, dist: 7.8,  tx: -0.75, ty: 1.5,  tz: -0.15 },
    pool:     { yaw: -0.34, pitch: 0.32, dist: 8.0, tx: 2.75, ty: 1.85, tz: -0.95 },
    overview: { yaw: -0.24, pitch: 0.34, dist: 7.2, tx: 2.85, ty: 1.35, tz: 1.15 },
    system:   { yaw: 0.28, pitch: 0.28, dist: 7.4,  tx: -0.8, ty: 1.2,  tz: 2.3 }
  };

  const camState = {
    yaw: SHOTS.home.yaw,
    pitch: SHOTS.home.pitch,
    dist: SHOTS.home.dist,
    target: V(0, 0.68, 0),
    goalYaw: SHOTS.home.yaw,
    goalPitch: SHOTS.home.pitch,
    goalDist: SHOTS.home.dist,
    goalTarget: V(0, 0.68, 0)
  };

  let phase = 'night';
  let weather = 'sun';
  let lampOn = true;
  let lampBright = 1;
  let pullAge = 99;
  let busy = false;
  let hoveredTarget = null;

  function applyAtmosphere() {
    const isDay = phase === 'day';
    const isDark = phase === 'darkroom';
    scene.fog.color.copy(fogColors[phase] || fogColors.night);

    if (isDay) {
      skyUniforms.zenith.value.set('#5C8FD1');
      skyUniforms.haze.value.set('#F2E3C6');
      skyUniforms.glowTint.value.set('#FFD89B');
      skyUniforms.starVis.value = 0.0;
    } else if (isDark) {
      skyUniforms.zenith.value.set('#14080D');
      skyUniforms.haze.value.set('#38141D');
      skyUniforms.glowTint.value.set('#F43F5E');
      skyUniforms.starVis.value = 0.55;
    } else {
      skyUniforms.zenith.value.set('#070E1F');
      skyUniforms.haze.value.set('#1B2C4A');
      skyUniforms.glowTint.value.set('#D4AF6A');
      skyUniforms.starVis.value = 1.0;
    }

    hemi.intensity = isDay ? 1.08 : isDark ? 0.38 : 0.54;
    hemi.color.set(isDay ? '#FFF7E8' : isDark ? '#E16B6B' : '#96B5E8');
    keyLight.intensity = isDay ? 1.72 : isDark ? 0.55 : 0.72;
    keyLight.color.set(isDay ? '#FFF1D4' : isDark ? '#FF8B6A' : '#A6C8FA');
    keyLight.position.set(isDay ? 10 : -9, 14, isDay ? 9 : -7);

    moonMesh.visible = !isDay;
    sunMesh.visible = isDay;
    poolLight.intensity = isDay ? 0.55 : 1.75;
    studioLight.intensity = busy ? 2.6 : (isDay ? 0.65 : 1.55);
    machineSpillMat.opacity = isDay ? 0.16 : 0.58;
    lensGlassMat.emissiveIntensity = busy ? 2.2 : 0.85;

    const lampCol = isDark ? '#FF4D5E' : '#FFC36F';
    streetLight.color.set(lampCol);
    bulbMat.emissive.set(isDark ? '#E11D48' : '#FFB447');
    lampGlassMat.emissive.set(isDark ? '#E11D48' : '#FFB951');
    coneUniforms.tint.value.set(isDark ? '#F43F5E' : '#FFB55C');

    if (weather === 'snow') {
      pMat.color.set('#FFFFFF');
      pMat.size = 0.16;
      pMat.opacity = 0.86;
    } else if (weather === 'rain') {
      pMat.color.set(isDay ? '#60A5FA' : '#93C5FD');
      pMat.size = 0.11;
      pMat.opacity = 0.74;
    } else {
      pMat.color.set(isDark ? '#FB7185' : isDay ? '#FFF3C4' : '#D4AF6A');
      pMat.size = 0.1;
      pMat.opacity = isDay ? 0.32 : 0.55;
    }
  }
  applyAtmosphere();

  // Pointer Orbit + Click Raycasting
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let dragging = false;
  let downX = 0, downY = 0, lastX = 0, lastY = 0;

  const dom = renderer.domElement;
  dom.addEventListener('pointerdown', (e) => {
    dragging = true;
    downX = lastX = e.clientX;
    downY = lastY = e.clientY;
  });

  window.addEventListener('pointermove', (e) => {
    const rect = dom.getBoundingClientRect();
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    if (dragging) {
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      camState.goalYaw -= dx * 0.006;
      camState.goalPitch = Math.max(0.12, Math.min(1.12, camState.goalPitch + dy * 0.005));
      return;
    }
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(pickables, false);
    if (hits.length > 0) {
      const t = hits[0].object.userData.target;
      const lbl = hits[0].object.userData.label;
      hoveredTarget = t;
      dom.style.cursor = 'pointer';
      callbacks.onHover && callbacks.onHover({ target: t, label: lbl, x: e.clientX, y: e.clientY });
    } else if (hoveredTarget) {
      hoveredTarget = null;
      dom.style.cursor = 'grab';
      callbacks.onHover && callbacks.onHover(null);
    }
  });

  window.addEventListener('pointerup', (e) => {
    if (!dragging) return;
    dragging = false;
    if (Math.hypot(e.clientX - downX, e.clientY - downY) < 6) {
      const rect = dom.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickables, false);
      if (hits.length > 0) {
        const target = hits[0].object.userData.target;
        if (target === 'lamp') {
          lampOn = !lampOn;
          pullAge = 0;
          callbacks.onLampToggle && callbacks.onLampToggle(lampOn);
        } else {
          callbacks.onSelect && callbacks.onSelect(target);
        }
      }
    }
  });

  dom.addEventListener('wheel', (e) => {
    e.preventDefault();
    camState.goalDist = Math.max(5.5, Math.min(19.5, camState.goalDist + e.deltaY * 0.008));
  }, { passive: false });

  window.addEventListener('resize', () => {
    const w = host.clientWidth || window.innerWidth;
    const h = Math.max(1, host.clientHeight || window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  });

  // Animation Loop
  const clock = new THREE.Clock();
  let rafId = 0;
  function animate() {
    rafId = requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;

    skyUniforms.spin.value = t * 0.008;
    world.position.y = Math.sin(t * 0.85) * 0.11;
    for (const sh of floatShards) {
      sh.position.y = sh.userData.baseY + Math.sin(t * 1.3 + sh.userData.phase) * 0.14;
    }

    // Cliff Telemetry Turbine & MCP Core Crystal
    hatchRotor.rotation.z -= dt * (busy ? 4.5 : 1.1);
    crystal.position.y = 1.08 + Math.sin(t * 1.8) * 0.1;
    crystal.rotation.y += dt * (busy ? 2.6 : 0.72);
    haloGroup.rotation.y -= dt * (busy ? 1.9 : 0.45);
    haloGroup.rotation.z = Math.sin(t * 0.65) * 0.18;

    // Press Gear & Laser Scan Bar
    gearGroup.rotation.x += dt * (busy ? 5.2 : 0.85);
    scanBarMat.opacity = busy ? 0.88 : 0;
    if (busy) scanBar.position.y = Math.sin(t * 3.8) * 0.48;

    // Tower Anemometer, Account Orbs, Mail Flag
    anemometer.rotation.y += dt * 1.4;
    statusRing.rotation.y += dt * 0.62;
    mailFlag.rotation.x = Math.sin(t * 1.6) * 0.14;

    // Lamp brightness damp & springy pull-cord bounce (lantern.ts physics)
    lampBright = THREE.MathUtils.damp(lampBright, lampOn ? 1 : 0, 6.5, dt);
    pullAge += dt;
    const rel = Math.max(0, pullAge - 0.14);
    const stretch = pullAge > 2 ? 0 : pullAge < 0.14 ? (pullAge / 0.14) : Math.exp(-6.2 * rel) * Math.cos(rel * 17);
    pullCord.scale.y = 1 + 0.28 * stretch;
    pullCord.rotation.z = pullAge > 2 ? 0 : 0.18 * Math.exp(-3.6 * rel) * Math.sin(rel * 12);
    const nightBoost = phase === 'day' ? 0.45 : phase === 'darkroom' ? 1.35 : 1.0;
    streetLight.intensity = lampBright * 3.6 * nightBoost;
    coneUniforms.strength.value = lampBright * (phase === 'day' ? 0.35 : 1.0);
    lampPoolMat.opacity = lampBright * (phase === 'day' ? 0.22 : 0.7);
    lampHaloMat.opacity = lampBright * 0.52;
    bulbMat.emissiveIntensity = 0.05 + lampBright * 3.0;
    lampGlassMat.emissiveIntensity = lampBright * 0.78;

    // Hanging Polaroid Gallery sway
    for (let i = 0; i < polaroidPivots.length; i++) {
      polaroidPivots[i].rotation.x = Math.sin(t * 1.35 + i * 1.1) * 0.075;
      polaroidPivots[i].rotation.z = Math.cos(t * 0.9 + i * 0.7) * 0.025;
    }

    // Conduit Energy Packets
    const pktMul = busy ? 3.2 : 1.0;
    for (const pk of packets) {
      pk.u = (pk.u + dt * pk.speed * pktMul) % 1;
      const pt = pk.curve.getPointAt(pk.u);
      pk.mesh.position.set(pt.x, pt.y + 0.07, pt.z);
      pk.mesh.rotation.y += dt * 3.2;
    }

    // Clouds drift
    for (const c of clouds) {
      c.userData.ang += dt * c.userData.speed;
      c.position.set(Math.cos(c.userData.ang) * c.userData.rad, c.userData.y, Math.sin(c.userData.ang) * c.userData.rad);
      c.lookAt(0, c.userData.y, 0);
    }

    // Subtle hover elevation on hovered landmark
    for (const [k, g] of Object.entries(landmarks)) {
      const targetY = (g.userData.baseY || 0.02) + (hoveredTarget === k ? 0.1 : 0);
      g.position.y += (targetY - g.position.y) * Math.min(1, dt * 10);
    }

    // Weather particles
    const arr = pGeo.attributes.position.array;
    const speedMul = weather === 'rain' ? 13 : weather === 'snow' ? 1.7 : 0.3;
    for (let i = 0; i < pCount; i++) {
      arr[i * 3 + 1] -= dt * pVel[i] * speedMul;
      if (weather === 'snow') arr[i * 3] += Math.sin(t * 1.5 + i) * dt * 0.5;
      else if (weather === 'rain') arr[i * 3] -= dt * 2.2;
      if (arr[i * 3 + 1] < -3) {
        arr[i * 3 + 1] = 12;
        arr[i * 3] = (Math.random() - 0.5) * 20;
        arr[i * 3 + 2] = (Math.random() - 0.5) * 20;
      }
    }
    pGeo.attributes.position.needsUpdate = true;

    // Smooth camera damping
    const damp = Math.min(1, dt * 5.5);
    camState.yaw += (camState.goalYaw - camState.yaw) * damp;
    camState.pitch += (camState.goalPitch - camState.pitch) * damp;
    camState.dist += (camState.goalDist - camState.dist) * damp;
    camState.target.lerp(camState.goalTarget, damp);

    camera.position.set(
      camState.target.x + Math.sin(camState.yaw) * Math.cos(camState.pitch) * camState.dist,
      camState.target.y + Math.sin(camState.pitch) * camState.dist,
      camState.target.z + Math.cos(camState.yaw) * Math.cos(camState.pitch) * camState.dist
    );
    camera.lookAt(camState.target);
    renderer.render(scene, camera);
  }
  animate();

  return {
    focus(shot) {
      const s = SHOTS[shot] || SHOTS.home;
      camState.goalYaw = s.yaw;
      camState.goalPitch = s.pitch;
      camState.goalDist = s.dist;
      camState.goalTarget.set(s.tx, s.ty, s.tz);
    },
    setPhase(next) {
      phase = next === 'day' || next === 'darkroom' ? next : 'night';
      lampOn = phase !== 'day';
      applyAtmosphere();
    },
    setWeather(next) {
      weather = next;
      applyAtmosphere();
    },
    toggleLamp() {
      lampOn = !lampOn;
      pullAge = 0;
      return lampOn;
    },
    setBusy(flag) {
      busy = Boolean(flag);
      applyAtmosphere();
    },
    updateAccounts: updateAccountOrbs,
    setGalleryImages,
    dispose() {
      cancelAnimationFrame(rafId);
      renderer.dispose();
    }
  };
}
`;
