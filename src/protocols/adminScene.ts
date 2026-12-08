export const ADMIN_SCENE_SCRIPT = `
async function loadThree() {
  const urls = [
    'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js',
    'https://unpkg.com/three@0.170.0/build/three.module.js'
  ];
  for (const u of urls) {
    try {
      return await import(u);
    } catch {}
  }
  throw new Error('Failed to load Three.js');
}

function createPaperTexture(THREE, baseHex, grain = 16) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 128, 128);
  const img = ctx.getImageData(0, 0, 128, 128);
  const d = img.data;
  let seed = baseHex.split('').reduce((a, ch) => a * 31 + ch.charCodeAt(0), 17) >>> 0;
  for (let i = 0; i < d.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const delta = ((seed & 255) / 255 - 0.5) * grain;
    d[i] = Math.max(0, Math.min(255, d[i] + delta));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + delta));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + delta));
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPlaceholderArtTexture(THREE, title, accentHex) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 256, 256);
  g.addColorStop(0, '#1B2232');
  g.addColorStop(1, '#2D242E');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, 220, 220);
  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.arc(128, 108, 42, 0, Math.PI * 2);
  ctx.globalAlpha = 0.25;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(title, 128, 188);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

async function mountPaperCraftAdmin(host, callbacks) {
  const THREE = await loadThree();
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(host.clientWidth || window.innerWidth, host.clientHeight || window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const bgColors = {
    day: new THREE.Color('#E8DEC8'),
    night: new THREE.Color('#101829'),
    darkroom: new THREE.Color('#1A0E12')
  };
  scene.background = bgColors.night.clone();
  scene.fog = new THREE.FogExp2(bgColors.night.getHex(), 0.021);

  const camera = new THREE.PerspectiveCamera(40, (host.clientWidth || window.innerWidth) / Math.max(1, host.clientHeight || window.innerHeight), 0.1, 140);
  const texLoader = new THREE.TextureLoader();
  texLoader.setCrossOrigin('anonymous');

  // Tactile Paper & Brass Materials
  const paperMat = (hex, rough = 0.88, metal = 0.02, extra = {}) =>
    new THREE.MeshStandardMaterial({
      map: createPaperTexture(THREE, hex, 18),
      roughness: rough,
      metalness: metal,
      flatShading: true,
      ...extra
    });

  const brassMat = new THREE.MeshStandardMaterial({ color: '#D4AF6A', roughness: 0.32, metalness: 0.74, flatShading: true });
  const copperMat = new THREE.MeshStandardMaterial({ color: '#C07B52', roughness: 0.36, metalness: 0.7, flatShading: true });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: '#242934', roughness: 0.52, metalness: 0.52, flatShading: true });
  const terracottaMat = paperMat('#C84B31', 0.84, 0.03);
  const creamMat = paperMat('#F5EFE2', 0.9, 0.01);
  const warmWoodMat = paperMat('#C9AE84', 0.88, 0.02);
  const jadeMat = paperMat('#2F8F83', 0.82, 0.05);
  const slateMat = paperMat('#364156', 0.84, 0.08);
  const cliffMat = paperMat('#AC9275', 0.94, 0.01);
  const cliffDeepMat = paperMat('#7B6652', 0.95, 0.01);
  const floorTileMat = paperMat('#DDD3C0', 0.9, 0.02);

  // Lights
  const hemi = new THREE.HemisphereLight('#DCEBFF', '#5B493A', 0.65);
  scene.add(hemi);

  const sunLight = new THREE.DirectionalLight('#FFF1D4', 1.4);
  sunLight.position.set(11, 16, 10);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 48;
  sunLight.shadow.camera.left = -12;
  sunLight.shadow.camera.right = 12;
  sunLight.shadow.camera.top = 12;
  sunLight.shadow.camera.bottom = -12;
  sunLight.shadow.bias = -0.0008;
  scene.add(sunLight);

  const rimLight = new THREE.DirectionalLight('#6CA6D9', 0.45);
  rimLight.position.set(-12, 8, -10);
  scene.add(rimLight);

  // Sky Celestial & Stars
  const moonMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1.15, 1), new THREE.MeshBasicMaterial({ color: '#FFF2CE' }));
  moonMesh.position.set(-14, 14, -18);
  scene.add(moonMesh);

  const sunMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4, 1), new THREE.MeshBasicMaterial({ color: '#FFE29E' }));
  sunMesh.position.set(14, 15, -16);
  scene.add(sunMesh);

  const starGeo = new THREE.BufferGeometry();
  const starCount = 420;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const r = 34 + Math.random() * 28;
    const th = Math.random() * Math.PI * 2;
    const ph = Math.random() * Math.PI * 0.62;
    starPos[i * 3] = r * Math.sin(ph) * Math.cos(th);
    starPos[i * 3 + 1] = 4 + r * Math.cos(ph);
    starPos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({ color: '#FFF5D6', size: 0.24, transparent: true, opacity: 0.9 });
  const stars = new THREE.Points(starGeo, starMat);
  scene.add(stars);

  // Floating Atelier Island Root
  const islandRoot = new THREE.Group();
  scene.add(islandRoot);

  // Faceted Floating Cliff + Studio Terrace Platform
  const rockTop = new THREE.Mesh(new THREE.CylinderGeometry(6.1, 4.5, 1.35, 10), cliffMat);
  rockTop.position.y = -0.78;
  rockTop.receiveShadow = true;
  rockTop.castShadow = true;
  islandRoot.add(rockTop);

  const rockBottom = new THREE.Mesh(new THREE.ConeGeometry(4.55, 3.85, 10), cliffDeepMat);
  rockBottom.rotation.x = Math.PI;
  rockBottom.position.y = -3.32;
  rockBottom.castShadow = true;
  islandRoot.add(rockBottom);

  const brassRim = new THREE.Mesh(new THREE.TorusGeometry(5.95, 0.08, 6, 30), brassMat);
  brassRim.rotation.x = Math.PI / 2;
  brassRim.position.y = 0.08;
  islandRoot.add(brassRim);

  const shardA = new THREE.Mesh(new THREE.OctahedronGeometry(0.72, 0), cliffMat);
  shardA.position.set(-5.9, -1.9, 2.0);
  shardA.scale.set(1.1, 0.65, 0.9);
  islandRoot.add(shardA);

  const shardB = new THREE.Mesh(new THREE.OctahedronGeometry(0.5, 0), cliffDeepMat);
  shardB.position.set(5.7, -2.3, -1.4);
  shardB.scale.set(0.9, 0.6, 1.1);
  islandRoot.add(shardB);

  const terrace = new THREE.Mesh(new THREE.CylinderGeometry(6.0, 5.85, 0.34, 10), floorTileMat);
  terrace.position.y = 0.04;
  terrace.receiveShadow = true;
  islandRoot.add(terrace);

  const studioDeck = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.55, 0.14, 10), warmWoodMat);
  studioDeck.position.set(0, 0.24, 0);
  studioDeck.receiveShadow = true;
  islandRoot.add(studioDeck);

  // Interactive Landmarks Registry
  const pickables = [];
  const landmarks = {};
  function registerLandmark(key, label, group) {
    group.userData.target = key;
    group.userData.label = label;
    group.traverse((obj) => {
      obj.userData.target = key;
      obj.userData.label = label;
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        pickables.push(obj);
      }
    });
    landmarks[key] = group;
    islandRoot.add(group);
  }

  // CENTERPIECE: Floating MCP Routing Crystal + 8-Model Prism Astrolabe Halo
  const coreGroup = new THREE.Group();
  coreGroup.position.set(0.15, 0.32, -0.35);

  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.92, 0.42, 8), slateMat);
  plinth.position.y = 0.21;
  coreGroup.add(plinth);

  const crystalMat = new THREE.MeshStandardMaterial({
    color: '#4CC9B0',
    emissive: '#2F8F83',
    emissiveIntensity: 0.9,
    roughness: 0.18,
    metalness: 0.2,
    flatShading: true
  });
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), crystalMat);
  crystal.position.y = 1.45;
  coreGroup.add(crystal);

  // 8-Model Color-Prism Astrolabe Ring (FLUX / GPT-Image / Nano Banana / Seedream)
  const haloGroup = new THREE.Group();
  haloGroup.position.y = 1.45;
  const astrolabeRing = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.035, 6, 28), brassMat);
  astrolabeRing.rotation.x = Math.PI / 2;
  haloGroup.add(astrolabeRing);
  const modelGemColors = ['#F97316', '#FB923C', '#38BDF8', '#0EA5E9', '#FACC15', '#EAB308', '#A855F7', '#EC4899'];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const gem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.11, 0),
      new THREE.MeshStandardMaterial({ color: modelGemColors[i], emissive: modelGemColors[i], emissiveIntensity: 0.7, flatShading: true })
    );
    gem.position.set(Math.cos(a) * 0.95, 0, Math.sin(a) * 0.95);
    haloGroup.add(gem);
  }
  coreGroup.add(haloGroup);

  const coreLight = new THREE.PointLight('#4CC9B0', 1.4, 6.5);
  coreLight.position.y = 1.6;
  coreGroup.add(coreLight);
  islandRoot.add(coreGroup);

  // 1) STUDIO LANDMARK: Runable Darkroom Image Press + Live 3D Artist Easel (Left)
  const studioGroup = new THREE.Group();
  studioGroup.position.set(-2.25, 0.32, -0.75);
  studioGroup.rotation.y = 0.42;

  const machBody = new THREE.Mesh(new THREE.BoxGeometry(2.05, 2.45, 1.45), creamMat);
  machBody.position.y = 1.22;
  studioGroup.add(machBody);

  const machHeader = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.4, 1.6), terracottaMat);
  machHeader.position.y = 2.55;
  studioGroup.add(machHeader);

  const machRoof = new THREE.Mesh(new THREE.ConeGeometry(1.58, 0.85, 4), terracottaMat);
  machRoof.rotation.y = Math.PI / 4;
  machRoof.position.y = 3.18;
  studioGroup.add(machRoof);

  // Brass Lens Aperture mounted on press front
  const lensOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.62, 0.28, 12), brassMat);
  lensOuter.rotation.x = Math.PI / 2;
  lensOuter.position.set(0, 1.68, 0.76);
  studioGroup.add(lensOuter);
  const lensGlassMat = new THREE.MeshStandardMaterial({
    color: '#1E293B',
    emissive: '#38BDF8',
    emissiveIntensity: 0.75,
    roughness: 0.12,
    metalness: 0.6
  });
  const lensGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.32, 12), lensGlassMat);
  lensGlass.rotation.x = Math.PI / 2;
  lensGlass.position.set(0, 1.68, 0.78);
  studioGroup.add(lensGlass);

  // Paper Dispenser Slot
  const tray = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.24, 0.42), darkMetalMat);
  tray.position.set(0, 0.56, 0.8);
  studioGroup.add(tray);

  // Rotating Brass Press Gear
  const gearGroup = new THREE.Group();
  gearGroup.position.set(1.08, 1.42, 0);
  const gearHub = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 12), brassMat);
  gearHub.rotation.z = Math.PI / 2;
  gearGroup.add(gearHub);
  for (let i = 0; i < 8; i++) {
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.16), brassMat);
    const a = (i / 8) * Math.PI * 2;
    tooth.position.set(0, Math.cos(a) * 0.46, Math.sin(a) * 0.46);
    gearGroup.add(tooth);
  }
  studioGroup.add(gearGroup);

  // Live 3D Artist Easel beside Press (displays newest real generated image!)
  const easelGroup = new THREE.Group();
  easelGroup.position.set(-1.55, 0, 1.15);
  easelGroup.rotation.y = 0.28;
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.9, 0.08), warmWoodMat);
  legL.position.set(-0.42, 0.9, 0.12);
  legL.rotation.z = -0.14;
  const legR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.9, 0.08), warmWoodMat);
  legR.position.set(0.42, 0.9, 0.12);
  legR.rotation.z = 0.14;
  const legBack = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.8, 0.08), warmWoodMat);
  legBack.position.set(0, 0.86, -0.35);
  legBack.rotation.x = 0.32;
  const easelShelf = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.09, 0.22), brassMat);
  easelShelf.position.set(0, 0.72, 0.18);
  const canvasFrame = new THREE.Mesh(new THREE.BoxGeometry(1.32, 1.32, 0.09), creamMat);
  canvasFrame.position.set(0, 1.42, 0.1);
  canvasFrame.rotation.x = -0.12;
  const easelArtMat = new THREE.MeshStandardMaterial({
    map: createPlaceholderArtTexture(THREE, 'STUDIO', '#D4AF6A'),
    roughness: 0.45,
    metalness: 0.05
  });
  const easelArt = new THREE.Mesh(new THREE.PlaneGeometry(1.16, 1.16), easelArtMat);
  easelArt.position.set(0, 1.42, 0.16);
  easelArt.rotation.x = -0.12;

  // Cyan-gold laser scan bar that sweeps across easel while generating!
  const scanBarMat = new THREE.MeshBasicMaterial({ color: '#5EEAD4', transparent: true, opacity: 0 });
  const scanBar = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.06, 0.06), scanBarMat);
  scanBar.position.set(0, 1.42, 0.2);
  scanBar.rotation.x = -0.12;
  easelGroup.add(legL, legR, legBack, easelShelf, canvasFrame, easelArt, scanBar);
  studioGroup.add(easelGroup);

  const studioGlow = new THREE.PointLight('#5EEAD4', 1.2, 6.5);
  studioGlow.position.set(0, 1.7, 1.4);
  studioGroup.add(studioGlow);

  registerLandmark('studio', 'Runable 显影工坊机 & 实时画架', studioGroup);

  // 2) POOL LANDMARK: OAuth 2.1 Account Lighthouse Tower (Back Right)
  const poolGroup = new THREE.Group();
  poolGroup.position.set(2.45, 0.32, -1.35);
  poolGroup.rotation.y = -0.35;

  const towerBase = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 1.12, 2.25, 6), creamMat);
  towerBase.position.y = 1.12;
  poolGroup.add(towerBase);

  const towerBand = new THREE.Mesh(new THREE.CylinderGeometry(0.96, 0.96, 0.24, 6), jadeMat);
  towerBand.position.y = 1.9;
  poolGroup.add(towerBand);

  const towerLantern = new THREE.Mesh(
    new THREE.CylinderGeometry(0.62, 0.62, 0.72, 6),
    new THREE.MeshStandardMaterial({ color: '#FFE6A7', emissive: '#D4AF6A', emissiveIntensity: 0.9, roughness: 0.2 })
  );
  towerLantern.position.y = 2.6;
  poolGroup.add(towerLantern);

  const towerCap = new THREE.Mesh(new THREE.ConeGeometry(1.0, 0.95, 6), slateMat);
  towerCap.position.y = 3.4;
  poolGroup.add(towerCap);

  const statusRing = new THREE.Group();
  statusRing.position.y = 2.6;
  poolGroup.add(statusRing);

  const poolLight = new THREE.PointLight('#FBD38D', 1.4, 7.5);
  poolLight.position.set(0, 2.65, 0);
  poolGroup.add(poolLight);

  function updateAccountOrbs(accounts) {
    while (statusRing.children.length) statusRing.remove(statusRing.children[0]);
    const list = (accounts && accounts.length) ? accounts : [{ status: 'NEEDS_REAUTH' }];
    const count = Math.min(list.length, 8);
    for (let i = 0; i < count; i++) {
      const st = list[i].status;
      const color = st === 'HEALTHY' ? '#4CC9B0' : st === 'COOLDOWN' ? '#F59E0B' : st === 'DISABLED' ? '#64748B' : '#FB7185';
      const orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.19, 0),
        new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.88, flatShading: true })
      );
      const ang = (i / count) * Math.PI * 2;
      orb.position.set(Math.cos(ang) * 1.25, Math.sin(ang * 2) * 0.14, Math.sin(ang) * 1.25);
      statusRing.add(orb);
    }
  }
  updateAccountOrbs([]);
  registerLandmark('pool', 'OAuth 账号池灯塔', poolGroup);

  // 3) OVERVIEW LANDMARK: Credentials & OAuth Postbox (Front Right)
  const overviewGroup = new THREE.Group();
  overviewGroup.position.set(2.55, 0.32, 1.55);
  overviewGroup.rotation.y = -0.62;

  const postPole = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.35, 0.22), darkMetalMat);
  postPole.position.y = 0.67;
  overviewGroup.add(postPole);

  const postBox = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.72, 1.1), terracottaMat);
  postBox.position.y = 1.55;
  overviewGroup.add(postBox);

  const postTop = new THREE.Mesh(new THREE.CylinderGeometry(0.43, 0.43, 1.1, 8), terracottaMat);
  postTop.rotation.x = Math.PI / 2;
  postTop.position.y = 1.9;
  overviewGroup.add(postTop);

  const mailLetter = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.08, 0.44), creamMat);
  mailLetter.position.set(0, 1.65, 0.56);
  mailLetter.rotation.x = 0.16;
  overviewGroup.add(mailLetter);

  const mailFlag = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.55, 0.26), brassMat);
  mailFlag.position.set(0.48, 1.92, 0.15);
  overviewGroup.add(mailFlag);

  registerLandmark('overview', '接入凭据与 OAuth 邮筒', overviewGroup);

  // 4) SYSTEM LANDMARK: 3D Hanging Polaroid Cache Gallery Line & Archive Crate (Front Left)
  const systemGroup = new THREE.Group();
  systemGroup.position.set(-1.6, 0.32, 2.55);
  systemGroup.rotation.y = 0.18;

  const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 2.05, 6), brassMat);
  postL.position.set(-1.35, 1.02, 0);
  const postR = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 2.05, 6), brassMat);
  postR.position.set(1.35, 1.02, 0);
  const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 2.72, 6), darkMetalMat);
  wire.rotation.z = Math.PI / 2;
  wire.position.set(0, 1.92, 0);
  systemGroup.add(postL, postR, wire);

  const polaroidPivots = [];
  const polaroidArtMats = [];
  const placeholders = ['IMG #1', 'IMG #2', 'IMG #3'];
  for (let i = 0; i < 3; i++) {
    const pivot = new THREE.Group();
    pivot.position.set((i - 1) * 0.88, 1.92, 0);
    const clip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.08), brassMat);
    clip.position.y = -0.04;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.92, 0.04), creamMat);
    frame.position.y = -0.52;
    const artMat = new THREE.MeshStandardMaterial({
      map: createPlaceholderArtTexture(THREE, placeholders[i], i === 0 ? '#4CC9B0' : i === 1 ? '#D4AF6A' : '#FB7185'),
      roughness: 0.48
    });
    const frontPic = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.66), artMat);
    frontPic.position.set(0, -0.45, 0.025);
    const backPic = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.66), artMat);
    backPic.position.set(0, -0.45, -0.025);
    backPic.rotation.y = Math.PI;
    pivot.add(clip, frame, frontPic, backPic);
    systemGroup.add(pivot);
    polaroidPivots.push(pivot);
    polaroidArtMats.push(artMat);
  }

  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.56, 0.72), warmWoodMat);
  crate.position.set(-1.35, 0.28, -0.55);
  systemGroup.add(crate);

  registerLandmark('system', '3D 图床画廊晾衣绳 & 归档工具', systemGroup);

  // 5) LAMP LANDMARK: Interactive Darkroom Safelight / Streetlamp (Center-Front)
  const lampGroup = new THREE.Group();
  lampGroup.position.set(0.75, 0.32, 1.9);

  const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 2.6, 6), darkMetalMat);
  lampStem.position.y = 1.3;
  const lampArm = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.08, 0.08), darkMetalMat);
  lampArm.position.set(-0.26, 2.52, 0);
  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: '#FFF2CC',
    emissive: '#FFCC66',
    emissiveIntensity: 1.7,
    roughness: 0.25
  });
  const lampShade = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.44, 6), lampBulbMat);
  lampShade.position.set(-0.5, 2.3, 0);
  const streetLight = new THREE.PointLight('#FFD27D', 2.4, 10.5);
  streetLight.position.set(-0.5, 2.08, 0);
  lampGroup.add(lampStem, lampArm, lampShade, streetLight);
  registerLandmark('lamp', '暗房安全灯 / 街灯（点击开关）', lampGroup);

  // BRASS ROUTING CONDUITS + STREAMING DATA PACKETS (Pool -> Core -> Studio -> Gallery)
  const routeDefs = [
    { from: new THREE.Vector3(2.45, 0.36, -1.35), to: new THREE.Vector3(0.15, 0.36, -0.35), color: '#D4AF6A' },
    { from: new THREE.Vector3(0.15, 0.36, -0.35), to: new THREE.Vector3(-2.25, 0.36, -0.75), color: '#4CC9B0' },
    { from: new THREE.Vector3(-2.25, 0.36, -0.75), to: new THREE.Vector3(-1.6, 0.36, 2.55), color: '#38BDF8' },
    { from: new THREE.Vector3(2.55, 0.36, 1.55), to: new THREE.Vector3(0.15, 0.36, -0.35), color: '#FB7185' }
  ];
  const packets = [];
  for (const r of routeDefs) {
    const dir = new THREE.Vector3().subVectors(r.to, r.from);
    const len = dir.length();
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, len, 6), copperMat);
    pipe.position.copy(r.from).addScaledVector(dir, 0.5);
    pipe.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    islandRoot.add(pipe);

    for (let p = 0; p < 2; p++) {
      const bead = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.1, 0),
        new THREE.MeshBasicMaterial({ color: r.color })
      );
      islandRoot.add(bead);
      packets.push({ mesh: bead, from: r.from, to: r.to, u: p * 0.5, speed: 0.28 + Math.random() * 0.12 });
    }
  }

  // Origami Clouds slowly orbiting
  const clouds = [];
  for (let i = 0; i < 5; i++) {
    const cg = new THREE.Group();
    for (let p = 0; p < 3; p++) {
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.65 + (p === 1 ? 0.22 : 0), 0), creamMat);
      m.position.set((p - 1) * 0.72, p === 1 ? 0.2 : 0, (p % 2) * 0.2);
      m.scale.set(1.2, 0.62, 0.82);
      cg.add(m);
    }
    const ang = (i / 5) * Math.PI * 2;
    const rad = 12.2 + (i % 2) * 2.1;
    cg.userData = { ang, rad, y: 3.8 + (i % 3) * 1.3, speed: 0.032 + (i % 3) * 0.01 };
    scene.add(cg);
    clouds.push(cg);
  }

  // Weather Particles (Golden Sparks / Snow / Rain)
  const pCount = 460;
  const pPos = new Float32Array(pCount * 3);
  const pVel = new Float32Array(pCount);
  for (let i = 0; i < pCount; i++) {
    pPos[i * 3] = (Math.random() - 0.5) * 24;
    pPos[i * 3 + 1] = Math.random() * 16 - 2;
    pPos[i * 3 + 2] = (Math.random() - 0.5) * 24;
    pVel[i] = 0.5 + Math.random() * 0.9;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  const pMat = new THREE.PointsMaterial({ color: '#FFE6A7', size: 0.14, transparent: true, opacity: 0.6 });
  const weatherPoints = new THREE.Points(pGeo, pMat);
  scene.add(weatherPoints);

  // Live Gallery Texture Loader (updates 3D Easel & 3D Hanging Polaroids with REAL cached images!)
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

  // Camera Presets
  const SHOTS = {
    home:     { yaw: 0.52, pitch: 0.43, dist: 15.0, tx: 0.0,  ty: 1.35, tz: 0.0 },
    studio:   { yaw: 0.42, pitch: 0.34, dist: 9.2,  tx: -1.6, ty: 1.65, tz: -0.2 },
    pool:     { yaw: -0.35, pitch: 0.36, dist: 9.4, tx: 3.1,  ty: 2.0,  tz: -1.1 },
    overview: { yaw: -0.22, pitch: 0.38, dist: 8.4, tx: 3.1,  ty: 1.5,  tz: 1.35 },
    system:   { yaw: 0.22, pitch: 0.32, dist: 8.6,  tx: -0.8, ty: 1.45, tz: 2.2 }
  };

  const camState = {
    yaw: SHOTS.home.yaw,
    pitch: SHOTS.home.pitch,
    dist: SHOTS.home.dist,
    target: new THREE.Vector3(0, 1.35, 0),
    goalYaw: SHOTS.home.yaw,
    goalPitch: SHOTS.home.pitch,
    goalDist: SHOTS.home.dist,
    goalTarget: new THREE.Vector3(0, 1.35, 0)
  };

  let phase = 'night';
  let weather = 'sun';
  let lampOn = true;
  let busy = false;
  let hoveredTarget = null;

  function applyAtmosphere() {
    const isDay = phase === 'day';
    const isDarkroom = phase === 'darkroom';
    const bg = bgColors[phase] || bgColors.night;
    scene.background = bg;
    scene.fog.color.copy(bg);

    hemi.intensity = isDay ? 1.05 : isDarkroom ? 0.38 : 0.48;
    hemi.color.set(isDay ? '#FFF7E8' : isDarkroom ? '#E16B6B' : '#8AAAE5');
    sunLight.intensity = isDay ? 1.65 : isDarkroom ? 0.52 : 0.68;
    sunLight.color.set(isDay ? '#FFF1D4' : isDarkroom ? '#FF8B6A' : '#9CC0F5');
    sunLight.position.set(isDay ? 11 : -10, 15, isDay ? 10 : -8);

    moonMesh.visible = !isDay;
    sunMesh.visible = isDay;
    stars.visible = !isDay;

    streetLight.color.set(isDarkroom ? '#FF4D4D' : '#FFD27D');
    lampBulbMat.emissive.set(isDarkroom ? '#E11D48' : '#FFCC66');
    streetLight.intensity = lampOn ? (isDarkroom ? 4.2 : isDay ? 1.0 : 3.2) : 0;
    lampBulbMat.emissiveIntensity = lampOn ? 1.9 : 0.08;
    poolLight.intensity = isDay ? 0.6 : 1.7;
    studioGlow.intensity = busy ? 2.8 : (isDay ? 0.6 : 1.45);
    lensGlassMat.emissiveIntensity = busy ? 2.1 : 0.75;

    if (weather === 'snow') {
      pMat.color.set('#FFFFFF');
      pMat.size = 0.17;
      pMat.opacity = 0.85;
    } else if (weather === 'rain') {
      pMat.color.set(isDay ? '#60A5FA' : '#93C5FD');
      pMat.size = 0.12;
      pMat.opacity = 0.72;
    } else {
      pMat.color.set(isDarkroom ? '#FB7185' : isDay ? '#FFF3C4' : '#D4AF6A');
      pMat.size = 0.11;
      pMat.opacity = isDay ? 0.35 : 0.55;
    }
  }
  applyAtmosphere();

  // Pointer Orbit + Click Raycasting
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let dragging = false;
  let downX = 0;
  let downY = 0;
  let lastX = 0;
  let lastY = 0;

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
      camState.goalPitch = Math.max(0.14, Math.min(1.15, camState.goalPitch + dy * 0.005));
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
          applyAtmosphere();
          callbacks.onLampToggle && callbacks.onLampToggle(lampOn);
        } else {
          callbacks.onSelect && callbacks.onSelect(target);
        }
      }
    }
  });

  dom.addEventListener('wheel', (e) => {
    e.preventDefault();
    camState.goalDist = Math.max(6.2, Math.min(21, camState.goalDist + e.deltaY * 0.008));
  }, { passive: false });

  window.addEventListener('resize', () => {
    const w = host.clientWidth || window.innerWidth;
    const h = Math.max(1, host.clientHeight || window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  });

  const clock = new THREE.Clock();
  let rafId = 0;
  function animate() {
    rafId = requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;

    islandRoot.position.y = Math.sin(t * 0.85) * 0.13;
    shardA.position.y = -1.9 + Math.sin(t * 1.4 + 1.1) * 0.18;
    shardB.position.y = -2.3 + Math.cos(t * 1.2) * 0.16;

    // Central MCP Crystal & 8-Model Prism Halo
    crystal.position.y = 1.45 + Math.sin(t * 1.8) * 0.12;
    crystal.rotation.y += dt * (busy ? 2.4 : 0.7);
    haloGroup.rotation.y -= dt * (busy ? 1.8 : 0.42);
    haloGroup.rotation.z = Math.sin(t * 0.65) * 0.18;

    // Runable Press Gear & Laser Scanline during generation
    gearGroup.rotation.x += dt * (busy ? 5.2 : 0.85);
    scanBarMat.opacity = busy ? 0.88 : 0;
    if (busy) {
      scanBar.position.y = 1.42 + Math.sin(t * 3.8) * 0.56;
    }

    // Account Pool Orbs & Mail Flag
    statusRing.rotation.y += dt * 0.6;
    mailFlag.rotation.x = Math.sin(t * 1.6) * 0.15;

    // Hanging Polaroid Gallery sway gently in the breeze
    for (let i = 0; i < polaroidPivots.length; i++) {
      polaroidPivots[i].rotation.x = Math.sin(t * 1.35 + i * 1.1) * 0.08;
      polaroidPivots[i].rotation.z = Math.cos(t * 0.9 + i * 0.7) * 0.03;
    }

    // Conduit Energy Packets flowing between modules
    const pktMul = busy ? 3.0 : 1.0;
    for (const pk of packets) {
      pk.u = (pk.u + dt * pk.speed * pktMul) % 1;
      pk.mesh.position.lerpVectors(pk.from, pk.to, pk.u);
      pk.mesh.position.y += 0.1 + Math.sin(pk.u * Math.PI) * 0.06;
      pk.mesh.rotation.y += dt * 3;
    }

    // Clouds drift
    for (const c of clouds) {
      c.userData.ang += dt * c.userData.speed;
      c.position.set(Math.cos(c.userData.ang) * c.userData.rad, c.userData.y, Math.sin(c.userData.ang) * c.userData.rad);
      c.lookAt(0, c.userData.y, 0);
    }

    // Hover highlight lift
    for (const [k, g] of Object.entries(landmarks)) {
      const targetY = hoveredTarget === k ? 0.48 : 0.32;
      g.position.y += (targetY - g.position.y) * Math.min(1, dt * 10);
    }

    // Weather particles
    const arr = pGeo.attributes.position.array;
    const speedMul = weather === 'rain' ? 14 : weather === 'snow' ? 1.8 : 0.35;
    for (let i = 0; i < pCount; i++) {
      arr[i * 3 + 1] -= dt * pVel[i] * speedMul;
      if (weather === 'snow') arr[i * 3] += Math.sin(t * 1.5 + i) * dt * 0.55;
      else if (weather === 'rain') arr[i * 3] -= dt * 2.4;
      if (arr[i * 3 + 1] < -3) {
        arr[i * 3 + 1] = 14;
        arr[i * 3] = (Math.random() - 0.5) * 24;
        arr[i * 3 + 2] = (Math.random() - 0.5) * 24;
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
      applyAtmosphere();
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
