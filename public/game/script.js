(() => {
  "use strict";

  const wrap = document.getElementById("gameWrap");
  const scoreEl = document.getElementById("score");
  const bestEl = document.getElementById("best");
  const levelEl = document.getElementById("level");
  const upgradeLine = document.getElementById("upgradeLine");
  const overlay = document.getElementById("overlay");
  const overlayInner = document.getElementById("overlayInner");

  const safeStorage = (() => {
    try {
      const storage = window.localStorage;
      const testKey = "__szh_storage_test__";
      storage.setItem(testKey, "1");
      storage.removeItem(testKey);
      return storage;
    } catch (error) {
      console.warn("Game storage is unavailable; progress is session-only.", error);
      const memory = new Map();
      return {
        getItem: (key) => memory.get(key) ?? null,
        setItem: (key, value) => memory.set(key, String(value)),
        removeItem: (key) => memory.delete(key),
        get length() { return memory.size; },
        key: (index) => Array.from(memory.keys())[index] ?? null,
      };
    }
  })();

  // Three.js setup
  const scene = new THREE.Scene();
  // РћСЃРІРѕР±РѕР¶РґР°РµРј РїР°РјСЏС‚СЊ РІРёРґРµРѕРєР°СЂС‚С‹ РїСЂРё СѓРґР°Р»РµРЅРёРё РѕР±СЉРµРєС‚РѕРІ (РІСЂР°РіРё, РїСѓР»Рё, С‡Р°СЃС‚РёС†С‹)
  const rawRemove = scene.remove.bind(scene);
  scene.remove = (...objects) => {
    objects.forEach((o) => o && o.traverse((part) => {
      if (part.geometry) part.geometry.dispose();
      [].concat(part.material || []).forEach((material) => {
        if (part.isSprite && material.map) material.map.dispose();
        material.dispose();
      });
    }));
    return rawRemove(...objects);
  };
  scene.fog = new THREE.Fog(0x0a1226, 30, 400);
  const stageAnimations = [];
  let activeStage = "winter";
  let planetSceneObjects = [];
  let planetGround = null;

  function clearStageAnimations() {
    for (const animation of stageAnimations) {
      if (animation.object.userData.stageDecoration) continue;
      if (animation.object.parent) animation.object.parent.remove(animation.object);
    }
    stageAnimations.length = 0;
  }

  function addFloatingStageMarker(x, y, z, color, scale = 1) {
    const group = new THREE.Group();
    const stoneMaterial = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.38,
      metalness: 0.56,
      roughness: 0.32,
    });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.78 * scale, 1), stoneMaterial);
    core.scale.y = 1.45;
    group.add(core);
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(1.18 * scale, 0.035 * scale, 8, 48),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.76 }),
    );
    halo.rotation.x = Math.PI / 2.4;
    group.add(halo);
    const orbit = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const shard = new THREE.Mesh(new THREE.TetrahedronGeometry(0.16 * scale, 0), stoneMaterial);
      const angle = (i / 4) * Math.PI * 2;
      shard.position.set(Math.cos(angle) * 1.55 * scale, Math.sin(angle) * 0.3 * scale, Math.sin(angle) * 1.55 * scale);
      orbit.add(shard);
    }
    group.add(orbit);
    group.position.set(x, y, z);
    group.userData.stageDecoration = true;
    scene.add(group);
    registerStageAnimation(group, { halo, orbit, rotationSpeed: 0 });
    return group;
  }

  function animateStageDecorations(now = performance.now()) {
    for (const animation of stageAnimations) {
      if (!animation.object.parent || !animation.object.visible) continue;
      const t = now / 1000 + animation.phase;
      animation.object.position.y = animation.baseY + Math.sin(t * (animation.bobSpeed || 1.15)) * (animation.bobAmount || 0.22);
      if (animation.baseX !== undefined) {
        animation.object.position.x = animation.baseX + Math.sin(t * (animation.driftSpeed || 0.24)) * (animation.drift || 0);
      }
      animation.object.rotation.y = animation.baseRotationY + t * (animation.rotationSpeed || 0.28);
      if (animation.halo) {
        animation.halo.rotation.z = t * 0.35;
        if (animation.halo.material) animation.halo.material.opacity = 0.58 + (Math.sin(t * 1.8) + 1) * 0.1;
      }
      if (animation.orbit) {
        animation.orbit.rotation.y = -t * 0.9;
        animation.orbit.rotation.x = Math.sin(t * 0.6) * 0.16;
      }
      if (animation.pulseMaterials) {
        const pulse = 0.72 + (Math.sin(t * (animation.pulseSpeed || 1.8)) + 1) * 0.14;
        for (const material of animation.pulseMaterials) material.emissiveIntensity = pulse;
      }
      if (animation.spinParts) {
        for (let i = 0; i < animation.spinParts.length; i++) {
          animation.spinParts[i].rotation.y = t * (i % 2 ? -0.24 : 0.34);
        }
      }
    }
  }

  function registerStageAnimation(object, options = {}) {
    stageAnimations.push({ object, phase: Math.random() * Math.PI * 2, baseY: object.position.y, baseX: object.position.x, baseRotationY: object.rotation.y, bobAmount: 0.22, bobSpeed: 1.15, rotationSpeed: 0.28, ...options });
    return object;
  }

  let playerLight;
  let rimLight;
  let ambient;
  let hemi;
  const stageAmbientRef = { current: null };
  const stageHemiRef = { current: null };

  function applyLevelAtmosphere(currentLevel) {
    if (currentLevel < 1 || !playerLight || !rimLight || !ambient || !hemi) return;
    const levelColor = activeStage === "space" ? 0x85baff : activeStage === "planet" ? 0xddeeff : activeStage === "field" ? 0xe8d88a : activeStage === "city" ? 0xff44cc : 0x91edff;
    playerLight.color.setHex(levelColor);
    rimLight.color.setHex(activeStage === "city" ? 0xff44cc : activeStage === "field" ? 0xe8d88a : activeStage === "planet" ? 0x88ccff : activeStage === "space" ? 0x9d80ff : 0x79dfff);
    rimLight.intensity = 0.55 + Math.min(0.45, currentLevel * 0.006);
    if (stageAmbientRef.current !== null) ambient.intensity = stageAmbientRef.current * (1 + Math.min(0.24, currentLevel * 0.003));
    if (stageHemiRef.current !== null) hemi.intensity = stageHemiRef.current * (1 + Math.min(0.12, currentLevel * 0.0015));
    document.body.dataset.levelTier = String(Math.floor((currentLevel - 1) / 5) % 4);
  }

  function showLevelPulse(currentLevel) {
    let pulse = levelPulseRef.current;
    if (!pulse) {
      pulse = document.createElement("div");
      pulse.id = "levelPulse";
      pulse.setAttribute("aria-live", "polite");
      pulse.setAttribute("role", "status");
      document.body.appendChild(pulse);
      levelPulseRef.current = pulse;
    }
    const chapter = activeStage === "space" ? "РљРћРЎРњРР§Р•РЎРљРР™ РЎР•РљРўРћР " : activeStage === "planet" ? "Р—РРњРќРЇРЇ Р”Р•Р Р•Р’РќРЇ" : activeStage === "field" ? "Р—РћР›РћРўРћР• РџРћР›Р•" : activeStage === "city" ? "РќР•РћРќ-РЎРРўР" : "РЎР’РРў-РҐРћР›Р›РћРЈ";
    pulse.innerHTML = `<span>${chapter}</span><strong>РЈР РћР’Р•РќР¬ ${currentLevel}</strong><i>вњ¦ в”Ѓв”Ѓв”Ѓ вњ¦</i>`;
    pulse.classList.remove("level-pulse-show");
    void pulse.offsetWidth;
    pulse.classList.add("level-pulse-show");
  }

  function setActiveStage(stage) {
    clearStageAnimations();
    activeStage = stage;
    document.body.dataset.gameStage = stage;
    applyLevelAtmosphere(level);
  }
  document.body.dataset.gameStage = activeStage;
  window.__qa = {
    getStageState: () => ({ stage: activeStage, decorations: stageAnimations.length }),
    setStage: (stage) => {
      if (stage === "winter") resetGame();
      else if (stage === "space") enterSpaceMode();
      else if (stage === "planet") enterPlanetMode();
      else if (stage === "city") enterCityMode();
      else throw new Error(`Unknown stage: ${stage}`);
      return { stage: activeStage, decorations: stageAnimations.length };
    },
    finishCinematic: (stage) => finishCinematic(stage),
    animateStageDecorations,
  };
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
  // РћРіСЂР°РЅРёС‡РёРІР°РµРј РЅР°РіСЂСѓР·РєСѓ РЅР° GPU: РЅР° Retina/DPR=2 Р±СЂР°СѓР·РµСЂ РёРЅР°С‡Рµ СЂРёСЃСѓРµС‚ РІ 4 СЂР°Р·Р° Р±РѕР»СЊС€Рµ РїРёРєСЃРµР»РµР№.
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true }); // РїСЂРѕР·СЂР°С‡РЅС‹Р№: РїРѕР·Р°РґРё РІРёРґРµРЅ 2D-С„РѕРЅ
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.shadowMap.enabled = false;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // r128: РЅРёРєР°РєРѕРіРѕ color management / tone mapping РЅРµ РЅСѓР¶РЅРѕ вЂ” РѕСЂРёРіРёРЅР°Р»СЊРЅС‹Р№ СЏСЂРєРёР№ РІРёРґ РёРіСЂС‹
  // Р—Р°С‰РёС‚Р° РѕС‚ В«Р±РµР»РѕРіРѕ СЌРєСЂР°РЅР°В»: РµСЃР»Рё GPU С‚РµСЂСЏРµС‚ РєРѕРЅС‚РµРєСЃС‚ (РїРµСЂРµРіСЂСѓР·), РїСЂРѕР±СѓРµРј РІРѕСЃСЃС‚Р°РЅРѕРІРёС‚СЊ
  renderer.domElement.addEventListener("webglcontextlost", (e) => { e.preventDefault(); console.warn("WebGL context lost вЂ” РІРѕСЃСЃС‚Р°РЅРѕРІР»РµРЅРёРµ..."); });
  renderer.domElement.addEventListener("webglcontextrestored", () => { console.warn("WebGL context restored"); });
  wrap.appendChild(renderer.domElement);

  let W = window.innerWidth,
    H = window.innerHeight;
  const levelPulseRef = { current: null };
  const SCALE = 0.045;
  function screenToWorldX(sx) {
    return (sx - W / 2) * SCALE;
  }
  function screenToWorldY(sy) {
    return (H / 2 - sy) * SCALE;
  }
  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    renderer.setSize(W, H);
    camera.aspect = W / H;
    const cameraZ = (H * SCALE) / (2 * Math.tan((60 * Math.PI) / 180 / 2));
    try { baseCameraZ = cameraZ; } catch (e) {}
    const camAngle = (25 * Math.PI) / 180;
    try { if (!cinematic) { camera.position.set(0, Math.sin(camAngle) * cameraZ, Math.cos(camAngle) * cameraZ); camera.lookAt(0, 0, 0); } } catch (e) { camera.position.set(0, Math.sin(camAngle) * cameraZ, Math.cos(camAngle) * cameraZ); camera.lookAt(0, 0, 0); }
    camera.updateProjectionMatrix();
  }
  window.addEventListener("resize", resize);
  resize();

  // Lights
  const winterAmbient = 0.35;
  const winterHemi = 0.4;
  stageAmbientRef.current = winterAmbient;
  stageHemiRef.current = winterHemi;
  ambient = new THREE.AmbientLight(0x667799, winterAmbient);
  scene.add(ambient);
  hemi = new THREE.HemisphereLight(0x88aaff, 0x221100, winterHemi);
  scene.add(hemi);
  const dir = new THREE.DirectionalLight(0xffaa66, 1.1);
  dir.position.set(8, 14, 10);
  dir.castShadow = true;
  dir.shadow.mapSize.set(2048, 2048);
  dir.shadow.camera.near = 0.5;
  dir.shadow.camera.far = 80;
  dir.shadow.bias = -0.0005;
  scene.add(dir);
  playerLight = new THREE.PointLight(0x88ccff, 1.2, 8);
  scene.add(playerLight);
  rimLight = new THREE.PointLight(0xff5533, 0.6, 20);
  rimLight.position.set(0, 5, -10);
  scene.add(rimLight);

  // Stars background
  const starGeo = new THREE.BufferGeometry();
  const starVerts = [];
  for (let i = 0; i < 600; i++) {
    starVerts.push((Math.random() - 0.5) * 200, Math.random() * 80 + 5, (Math.random() - 0.5) * 200);
  }
  starGeo.setAttribute("position", new THREE.Float32BufferAttribute(starVerts, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.25, transparent: true, opacity: 0.8 }));
  scene.add(stars);
  const starMaterial = stars.material;
  let citySignalLights = [];
  let planetWindMaterials = [];

  // Sky dome
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(150, 32, 32),
    new THREE.MeshBasicMaterial({ color: 0x0a1430, side: THREE.BackSide }),
  );
  scene.add(sky);

  // Moon
  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(8, 32, 32),
    new THREE.MeshStandardMaterial({ color: 0xfff5cc, emissive: 0xfff5cc, emissiveIntensity: 1.2, roughness: 0.6 }),
  );
  moon.position.set(40, 50, -80);
  scene.add(moon);
  // moon glow
  const moonLight = new THREE.PointLight(0xfff5cc, 1.5, 120);
  moonLight.position.copy(moon.position);
  scene.add(moonLight);

  // Ground (realistic terrain)
  const groundGeo = new THREE.PlaneGeometry(300, 300, 80, 80);
  const pos = groundGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = (Math.sin(x * 0.08) * Math.cos(y * 0.07) * 0.4) + (Math.random() - 0.5) * 0.15;
    pos.setZ(i, z);
  }
  // Р±РµР· vertex colors вЂ” СѓР±РёСЂР°РµС‚ В«С†РІРµС‚РЅС‹Рµ РєСЂСѓР¶РєРёВ» РЅР° Р·РµРјР»Рµ, РѕСЃС‚Р°С‘С‚СЃСЏ С‡РёСЃС‚Р°СЏ С‚РµРєСЃС‚СѓСЂР°
  groundGeo.computeVertexNormals();
  const groundTex = (() => {
    const c = document.createElement("canvas");
    c.width = 512; c.height = 512;
    const cx = c.getContext("2d");
    cx.fillStyle = "#3a2a18";
    cx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 4000; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const r = Math.random() * 2 + 0.5;
      const shade = 40 + Math.random() * 40;
      cx.fillStyle = "rgb(" + shade + "," + (shade * 0.65 | 0) + "," + (shade * 0.35 | 0) + ")";
      cx.beginPath();
      cx.arc(x, y, r, 0, Math.PI * 2);
      cx.fill();
    }
    for (let i = 0; i < 1500; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      cx.strokeStyle = "rgba(40,80,20,0.6)";
      cx.lineWidth = 1;
      cx.beginPath();
      cx.moveTo(x, y);
      cx.lineTo(x + (Math.random() - 0.5) * 4, y - 4 - Math.random() * 4);
      cx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(8, 8);
    return tex;
  })();
  const ground = new THREE.Mesh(
    groundGeo,
    new THREE.MeshStandardMaterial({ color: 0xdde8f5, roughness: 0.98, metalness: 0.0 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -(H / 2) * SCALE - 0.6;
  ground.receiveShadow = true;
  scene.add(ground);
  ground.userData.decor = true;

  // Distant 3D scenery: mountains + forest
const mountainMat = new THREE.MeshStandardMaterial({ color: 0x2a2a4a, roughness: 0.9, metalness: 0.05 });
for (let i = 0; i < 6; i++) {
  const mw = 30 + Math.random() * 25;
  const mh = 18 + Math.random() * 22;
  const mtn = new THREE.Mesh(new THREE.ConeGeometry(mw, mh, 6), mountainMat);
  mtn.position.set((Math.random() - 0.5) * 120, ground.position.y + mh / 2 - 1, -150 - Math.random() * 60);
  mtn.rotation.y = Math.random() * Math.PI;
  scene.add(mtn);
  // snow cap
  const cap = new THREE.Mesh(new THREE.ConeGeometry(mw * 0.35, mh * 0.25, 6), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }));
  cap.position.set(mtn.position.x, mtn.position.y + mh * 0.42, mtn.position.z);
  scene.add(cap);
  // РїРѕРјРµС‡Р°РµРј РєР°Рє С„РѕРЅРѕРІС‹Р№ РґРµРєРѕСЂ: СЃРєСЂС‹РІР°РµС‚СЃСЏ РЅР° РєРѕСЃРјРѕСЃРµ/РїР»Р°РЅРµС‚Рµ/РІ РіРѕСЂРѕРґРµ, РёРЅР°С‡Рµ Р·Р°РєСЂС‹РІР°РµС‚ Р·Р°РјРѕРє Рё РјРѕРЅСѓРјРµРЅС‚С‹
  mtn.userData.backgroundDecor = true;
  cap.userData.backgroundDecor = true;
}
// forest wall: many low-poly trees in distance
const forestMat = new THREE.MeshStandardMaterial({ color: 0x14401f, roughness: 0.9 });
const trunkMatF = new THREE.MeshStandardMaterial({ color: 0x2a1a0a, roughness: 0.95 });
for (let i = 0; i < 260; i++) {
  const fx = (Math.random() - 0.5) * 260;
  const fz = -90 - Math.random() * 120;
  const h = 3 + Math.random() * 5;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.25, h, 6), trunkMatF);
  trunk.position.set(fx, ground.position.y + h / 2, fz);
  scene.add(trunk);
  const crown = new THREE.Mesh(new THREE.ConeGeometry(1.6 + Math.random() * 1.4, h * 1.3, 7), forestMat);
  crown.position.set(fx, ground.position.y + h + h * 0.5, fz);
  scene.add(crown);
  trunk.userData.backgroundDecor = true;
  crown.userData.backgroundDecor = true;
}
// distant bushes & stones in the far background
for (let i = 0; i < 40; i++) {
  const bx = (Math.random() - 0.5) * 240;
  const bz = -120 - Math.random() * 90;
  const bush = new THREE.Mesh(
    new THREE.SphereGeometry(0.9 + Math.random() * 0.7, 8, 6),
    new THREE.MeshStandardMaterial({ color: 0x1a3314, roughness: 0.9 }),
  );
  bush.scale.y = 0.7;
  bush.position.set(bx, ground.position.y + 0.4, bz);
  bush.castShadow = true;
  scene.add(bush);
  bush.userData.backgroundDecor = true;
}
for (let i = 0; i < 30; i++) {
  const rx = (Math.random() - 0.5) * 240;
  const rz = -120 - Math.random() * 90;
  const rock = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.5 + Math.random() * 0.8, 0),
    new THREE.MeshStandardMaterial({ color: 0x4a4a55, roughness: 0.95, metalness: 0.05 }),
  );
  rock.position.set(rx, ground.position.y + 0.2, rz);
  rock.castShadow = true;
  scene.add(rock);
  rock.userData.backgroundDecor = true;
}

// Р РђР—Р‘РРўР«Р• РЎРђРќР РЎРђРќРўР« РЅР° С„РѕРЅРµ (Р»РµСЂ: СЃР°РЅРё СЂР°Р·Р±РёР»РёСЃСЊ вЂ” РѕС‚СЃСЋРґР° Р·Р»С‹Рµ РЎР°РЅС‚С‹)
(function makeCrashedSleigh() {
  const g = new THREE.Group();
  const sledMat = new THREE.MeshStandardMaterial({ color: 0x6a1a1a, roughness: 0.75, metalness: 0.2 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xb8a030, metalness: 0.8, roughness: 0.4 });
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xeef4ff, roughness: 0.95 });
  // РєРѕСЂРїСѓСЃ вЂ” Р»РµР¶РёС‚ РЅР° Р±РѕРєСѓ, РЅР°РєР»РѕРЅС‘РЅ
  const hull = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.7, 1.1), sledMat);
  hull.rotation.set(0.4, 0.5, 1.2);
  hull.position.y = 0.4; hull.castShadow = true; g.add(hull);
  // РѕС‚Р»РѕРјР°РЅРЅС‹Рµ РїРѕР»РѕР·СЊСЏ СЂСЏРґРѕРј
  for (const rz of [-0.8, 0.9]) {
    const runner = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.05, 8, 20, Math.PI * 0.7), goldMat);
    runner.rotation.set(Math.PI / 2, 0, 0.4);
    runner.position.set(rz, 0.12, 0.6); g.add(runner);
  }
  // СЂР°Р·Р±СЂРѕСЃР°РЅРЅС‹Рµ РїРѕРґР°СЂРєРё
  const giftMats = [0x2a7a2a, 0x22448a, 0x8a2244];
  for (let i = 0; i < 5; i++) {
    const gift = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.25, 0.28), new THREE.MeshStandardMaterial({ color: giftMats[i % 3], roughness: 0.6 }));
    gift.position.set((Math.random() - 0.5) * 3.5, 0.15, (Math.random() - 0.5) * 2.5);
    gift.rotation.set(Math.random() * 2, Math.random() * 2, Math.random() * 2);
    gift.castShadow = true; g.add(gift);
  }
  // СЂРѕРі РѕРґРЅРѕРіРѕ РѕР»РµРЅСЏ С‚РѕСЂС‡РёС‚
  const antler = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.5, 5), new THREE.MeshStandardMaterial({ color: 0x5a3a18, roughness: 0.9 }));
  antler.position.set(1.4, 0.35, -0.4); antler.rotation.z = -0.7; g.add(antler);
  // РЅР°РјРµС‚С‘РЅРЅС‹Р№ СЃРЅРµРі СЃРІРµСЂС…Сѓ
  const snowCap = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 8), snowMat);
  snowCap.scale.set(2.4, 0.3, 1.1); snowCap.position.y = 0.75; g.add(snowCap);
  g.position.set(-18, ground.position.y, -34);
  g.rotation.y = 0.35;
  scene.add(g);
  g.userData.decor = true;
})();

// Environment: road + Winter houses
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(20, 300),
    new THREE.MeshStandardMaterial({ color: 0xcfd8e8, roughness: 0.85, metalness: 0.05 }),
  );
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, ground.position.y + 0.02, -20);
  road.receiveShadow = true;
  scene.add(road);
  // road lines
  for (let i = -120; i <= 120; i += 12) {
    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(0.8, 4),
      new THREE.MeshStandardMaterial({ color: 0xffffcc, emissive: 0xffffcc, emissiveIntensity: 0.3 }),
    );
    line.rotation.x = -Math.PI / 2;
    line.position.set(0, ground.position.y + 0.03, i);
    scene.add(line);
  }
  function makeCanvasTexture(draw) {
    const c = document.createElement("canvas");
    c.width = 256; c.height = 256;
    const cx = c.getContext("2d");
    draw(cx, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }
  function makeWallTexture(base) {
    return makeCanvasTexture((cx, s) => {
      cx.fillStyle = base;
      cx.fillRect(0, 0, s, s);
      const bw = 48, bh = 24;
      for (let y = 0; y < s; y += bh) {
        const off = (Math.floor(y / bh) % 2) * (bw / 2);
        for (let x = -bw; x < s + bw; x += bw) {
          const bx = x + off;
          cx.fillStyle = "rgba(30,20,10,0.55)";
          cx.fillRect(bx, y, bw, bh);
          const shade = 0.75 + Math.random() * 0.4;
          const r = parseInt(base.slice(1, 3), 16);
          const g = parseInt(base.slice(3, 5), 16);
          const b = parseInt(base.slice(5, 7), 16);
          cx.fillStyle = "rgb(" + Math.min(255, (r * shade) | 0) + "," + Math.min(255, (g * shade) | 0) + "," + Math.min(255, (b * shade) | 0) + ")";
          cx.fillRect(bx + 2, y + 2, bw - 4, bh - 4);
          cx.fillStyle = "rgba(255,255,255,0.06)";
          cx.fillRect(bx + 2, y + 2, bw - 4, 3);
        }
      }
    });
  }
  function makeRoofTexture() {
    return makeCanvasTexture((cx, s) => {
      cx.fillStyle = "#4a2a1a";
      cx.fillRect(0, 0, s, s);
      const tw = 32, th = 16;
      for (let y = 0; y < s; y += th) {
        const off = (Math.floor(y / th) % 2) * (tw / 2);
        for (let x = -tw; x < s + tw; x += tw) {
          const tx = x + off;
          cx.fillStyle = "rgba(0,0,0,0.4)";
          cx.fillRect(tx, y, tw, th);
          const shade = 0.8 + Math.random() * 0.4;
          cx.fillStyle = "rgb(" + ((110 * shade) | 0) + "," + ((60 * shade) | 0) + "," + ((40 * shade) | 0) + ")";
          cx.fillRect(tx + 2, y + 2, tw - 4, th - 4);
        }
      }
    });
  }

  function makeHouse(x, z) {
    const g = new THREE.Group();
    const wallColor = Math.random() > 0.5 ? "#ccaa88" : "#88aacc";
    const wallTex = makeWallTexture(wallColor);
    const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.85, metalness: 0.05 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(8, 6, 6), wallMat);
    body.position.y = 3;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    const roofTex = makeRoofTexture();
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(6, 3, 4),
      new THREE.MeshStandardMaterial({ map: roofTex, roughness: 0.9, metalness: 0.05 }),
    );
    roof.position.y = 7.5;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    g.add(roof);
    const snowRoof = new THREE.Mesh(
      new THREE.ConeGeometry(6.12, 2.72, 4),
      new THREE.MeshStandardMaterial({ color: 0xf1f8ff, roughness: 0.94, metalness: 0.02 }),
    );
    snowRoof.position.set(0, 8.06, -0.02);
    snowRoof.rotation.y = Math.PI / 4;
    snowRoof.castShadow = true;
    g.add(snowRoof);
    const chimney = new THREE.Mesh(
      new THREE.BoxGeometry(0.8, 2.2, 0.8),
      new THREE.MeshStandardMaterial({ color: 0x6a3a2a, roughness: 0.9 }),
    );
    chimney.position.set(2, 8.2, -1);
    chimney.castShadow = true;
    g.add(chimney);
    const door = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 2.5),
      new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 0.7 }),
    );
    door.position.set(0, 1.25, 3.01);
    g.add(door);
    const handle = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0xccaa44, metalness: 0.8, roughness: 0.3 }),
    );
    handle.position.set(0.55, 1.2, 3.05);
    g.add(handle);
    function makeWindow(px, py) {
      const grp = new THREE.Group();
      const glass = new THREE.Mesh(
        new THREE.PlaneGeometry(1.2, 1.2),
        new THREE.MeshStandardMaterial({ color: 0xffaa44, emissive: 0xff6600, emissiveIntensity: 0.9, transparent: true, opacity: 0.9 }),
      );
      grp.add(glass);
      const frameMat = new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 0.7 });
      const fh = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.12, 0.05), frameMat);
      fh.position.y = 0.62;
      grp.add(fh);
      const fh2 = fh.clone(); fh2.position.y = -0.62; grp.add(fh2);
      const fv = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.35, 0.05), frameMat);
      fv.position.x = 0.62; grp.add(fv);
      const fv2 = fv.clone(); fv2.position.x = -0.62; grp.add(fv2);
      grp.position.set(px, py, 3.02);
      return grp;
    }
    const frontWindows = [makeWindow(2.5, 3.5), makeWindow(-2.5, 3.5)];
    frontWindows.forEach((windowGroup) => {
      g.add(windowGroup);
      const crossbar = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.07, 0.06), new THREE.MeshStandardMaterial({ color: 0xffe4ad, emissive: 0xff9c38, emissiveIntensity: 0.36 }));
      crossbar.position.set(windowGroup.position.x, windowGroup.position.y, windowGroup.position.z + 0.035);
      g.add(crossbar);
    });
    const pump = new THREE.Mesh(
      new THREE.SphereGeometry(0.6, 12, 12),
      new THREE.MeshStandardMaterial({ color: 0xe8f0fa, emissive: 0x66aaff, emissiveIntensity: 0.25, roughness: 0.6 }),
    );
    pump.scale.set(1, 0.85, 1);
    pump.position.set(3.5, 0.5, 4);
    pump.castShadow = true;
    g.add(pump);
    const chimneySnow = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.5, 0.15, 8), new THREE.MeshStandardMaterial({ color: 0xeaf6ff, roughness: 0.88 }));
    chimneySnow.position.set(2, 9.3, -1);
    g.add(chimneySnow);
g.traverse((o) => {
  if (o.isMesh && o.material) {
    const m = o.material;
    if (m.transparent === undefined) m.transparent = false;
    m._origOpacity = m.opacity !== undefined ? m.opacity : 1;
    m._origTransparent = m.transparent;
    m._origColor = m.color ? m.color.clone() : null;
    m._origEmissive = m.emissive ? m.emissive.clone() : null;
  }
});
g.position.set(x, ground.position.y + 0.0, z);
scene.add(g);
g.userData.decor = true;
return g;
  }
const houses = [];
for (let i = 0; i < 6; i++) {
  houses.push(makeHouse(-8, -60 + i * 22));
  houses.push(makeHouse(8, -60 + i * 22));
}

  // Trees to fill background
  function makeTree(x, z) {
    const g = new THREE.Group();
    const scale = 0.82 + Math.random() * 0.45;
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.4, 3, 8),
      new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 0.9 }),
    );
    trunk.position.y = 1.5;
    trunk.castShadow = true;
    g.add(trunk);
    const leaves = new THREE.Mesh(
      new THREE.ConeGeometry(2.2, 4, 8),
      new THREE.MeshStandardMaterial({ color: 0x0f2030, roughness: 0.8 }),
    );
    leaves.position.y = 4.5;
    leaves.castShadow = true;
    g.add(leaves);
    const leaves2 = leaves.clone();
    leaves2.position.y = 6;
    leaves2.scale.set(0.7, 0.7, 0.7);
    g.add(leaves2);
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xeaf6ff, roughness: 0.86 });
    for (let tier = 0; tier < 3; tier++) {
      const radius = 1.9 - tier * 0.48;
      const snow = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.88, 0.45, 8), snowMat);
      snow.position.y = 2.55 + tier * 1.28;
      snow.castShadow = true;
      g.add(snow);
    }
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.34, 0), new THREE.MeshStandardMaterial({ color: 0xffdc82, emissive: 0xffaa36, emissiveIntensity: 1.2, metalness: 0.45, roughness: 0.28 }));
    star.position.y = 8.0;
    g.add(star);
    g.scale.setScalar(scale);
    g.position.set(x, ground.position.y, z);
    scene.add(g);
    g.userData.decor = true;
    g.userData.christmasTree = true;
    g.userData.swayPhase = Math.random() * Math.PI * 2;
    return g;
  }
  for (let i = 0; i < 12; i++) {
     makeTree(-12, -80 + i * 14);
     makeTree(12, -80 + i * 14);
  }

  // РќРѕРІРѕРіРѕРґРЅРёРµ РіРёСЂР»СЏРЅРґС‹: Р»С‘РіРєРёРµ emissive-РѕРіРѕРЅСЊРєРё РЅР° РµР»СЏС… (РѕРґРёРЅ РѕР±С‰РёР№ РјР°С‚РµСЂРёР°Р» РЅР° С†РІРµС‚).
  const garlandMats = [0xff334d, 0xffd166, 0x52e3a4, 0x74c7ff].map((color) =>
    new THREE.MeshBasicMaterial({ color, transparent: true }),
  );
  const garlandBulbGeo = new THREE.SphereGeometry(0.11, 6, 5);
  const garlandTrees = [];
  for (const object of scene.children) {
    if (object.userData && object.userData.christmasTree) garlandTrees.push(object);
  }
  garlandTrees.forEach((tree, treeIndex) => {
    if (treeIndex % 2) return;
    for (let tier = 0; tier < 3; tier++) {
      const radius = 1.7 - tier * 0.42;
      for (let bulb = 0; bulb < 7; bulb++) {
        const angle = (bulb / 7) * Math.PI * 2 + tier * 0.55;
        const light = new THREE.Mesh(garlandBulbGeo, garlandMats[(bulb + tier) % garlandMats.length]);
        light.position.set(Math.cos(angle) * radius, 3.1 + tier * 1.1, Math.sin(angle) * radius);
        light.userData.garlandPhase = bulb * 0.8 + tier * 1.7 + treeIndex;
        tree.add(light);
      }
    }
  });

  // РќРѕРІРѕРіРѕРґРЅРёР№ РїРѕРґР°СЂРѕРє Сѓ РґРѕСЂРѕРіРё вЂ” РєРѕРјРїР°РєС‚РЅР°СЏ low-poly 3D-РјРѕРґРµР»СЊ.
  const holidayGift = new THREE.Group();
  const giftBox = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.85, 1.0), new THREE.MeshStandardMaterial({ color: 0xb51f3b, roughness: 0.42, metalness: 0.12 }));
  giftBox.position.y = 0.45;
  holidayGift.add(giftBox);
  const giftRibbonMat = new THREE.MeshStandardMaterial({ color: 0xffd166, metalness: 0.55, roughness: 0.28, emissive: 0x7a4c00, emissiveIntensity: 0.45 });
  const ribbonA = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.88, 1.04), giftRibbonMat);
  ribbonA.position.y = 0.45;
  const ribbonB = new THREE.Mesh(new THREE.BoxGeometry(1.19, 0.88, 0.16), giftRibbonMat);
  ribbonB.position.y = 0.45;
  holidayGift.add(ribbonA, ribbonB);
  const bowL = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.055, 7, 12, Math.PI * 1.65), giftRibbonMat);
  bowL.position.set(-0.13, 0.98, 0);
  bowL.rotation.z = -0.35;
  const bowR = bowL.clone();
  bowR.position.x = 0.13;
  bowR.rotation.z = Math.PI + 0.35;
  holidayGift.add(bowL, bowR);
  const giftAura = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.035, 8, 40), new THREE.MeshBasicMaterial({ color: 0xffdf91, transparent: true, opacity: 0.5 }));
  giftAura.rotation.x = Math.PI / 2;
  giftAura.position.y = 0.08;
  holidayGift.add(giftAura);
  holidayGift.userData.aura = giftAura;
  holidayGift.position.set(-4.2, ground.position.y, -10);
  holidayGift.userData.decor = true;
  scene.add(holidayGift);

  // fence along road
  for (let z = -100; z <= 100; z += 4) {
    const post = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 1.2, 0.2),
      new THREE.MeshStandardMaterial({ color: 0x5a3a2a, roughness: 0.9 }),
    );
    post.position.set(-6, ground.position.y + 0.6, z);
    scene.add(post);
    post.userData.decor = true;
    const post2 = post.clone();
    post2.position.x = 6;
    scene.add(post2);
   }

    // Street lamps along the road
    function makeLamp(x, z) {
      const g = new THREE.Group();
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.12, 6, 8),
        new THREE.MeshStandardMaterial({ color: 0x333333, metalness: 0.7, roughness: 0.4 }),
      );
      pole.position.y = 3;
      pole.castShadow = true;
      g.add(pole);
      const arm = new THREE.Mesh(
        new THREE.BoxGeometry(1.2, 0.08, 0.08),
        new THREE.MeshStandardMaterial({ color: 0x333333, metalness: 0.7, roughness: 0.4 }),
      );
      arm.position.set(x > 0 ? -0.6 : 0.6, 5.8, 0);
      g.add(arm);
      const lamp = new THREE.Mesh(
        new THREE.SphereGeometry(0.25, 12, 12),
        new THREE.MeshStandardMaterial({ color: 0xffeebb, emissive: 0xffcc66, emissiveIntensity: 1.2 }),
      );
      lamp.position.set(x > 0 ? -1.2 : 1.2, 5.8, 0);
      g.add(lamp);
      const light = new THREE.PointLight(0xffcc66, 0.8, 18);
      light.position.copy(lamp.position);
      g.add(light);
      g.position.set(x, ground.position.y, z);
      scene.add(g);
      g.userData.decor = true;
      return g;
    }
    for (let z = -90; z <= 90; z += 18) {
      makeLamp(-7.5, z);
      makeLamp(7.5, z);
    }

    // Rocks & grass tufts for terrain detail
    for (let i = 0; i < 60; i++) {
      const rx = (Math.random() - 0.5) * 60;
      const rz = (Math.random() - 0.5) * 200;
      if (Math.abs(rx) < 8) continue;
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.3 + Math.random() * 0.5, 0),
        new THREE.MeshStandardMaterial({ color: 0x555555, roughness: 0.95, metalness: 0.05 }),
      );
      rock.position.set(rx, ground.position.y + 0.15, rz);
      rock.castShadow = true;
      rock.receiveShadow = true;
      scene.add(rock);
    }
    for (let i = 0; i < 80; i++) {
      const gx = (Math.random() - 0.5) * 60;
      const gz = (Math.random() - 0.5) * 200;
      if (Math.abs(gx) < 9) continue;
      const tuft = new THREE.Mesh(
        new THREE.ConeGeometry(0.15, 0.6, 5),
        new THREE.MeshStandardMaterial({ color: 0x2a4a1a, roughness: 0.9 }),
      );
      tuft.position.set(gx, ground.position.y + 0.3, gz);
      scene.add(tuft);
    }

    // Extra vegetation: bushes, grass patches, stumps
    for (let i = 0; i < 50; i++) {
      const bx = (Math.random() - 0.5) * 70;
      const bz = (Math.random() - 0.5) * 220;
      if (Math.abs(bx) < 9) continue;
      const bush = new THREE.Mesh(
        new THREE.SphereGeometry(0.6 + Math.random() * 0.5, 8, 6),
        new THREE.MeshStandardMaterial({ color: 0x1f3a14 + (Math.random() * 0x101010 | 0), roughness: 0.9 }),
      );
      bush.scale.y = 0.7;
      bush.position.set(bx, ground.position.y + 0.35, bz);
      bush.castShadow = true;
      scene.add(bush);
    }
    for (let i = 0; i < 120; i++) {
      const gx = (Math.random() - 0.5) * 70;
      const gz = (Math.random() - 0.5) * 220;
      if (Math.abs(gx) < 9) continue;
      const blade = new THREE.Mesh(
        new THREE.PlaneGeometry(0.05, 0.5 + Math.random() * 0.4),
        new THREE.MeshStandardMaterial({ color: 0x3a6a22, side: THREE.DoubleSide, roughness: 0.9 }),
      );
      blade.position.set(gx, ground.position.y + 0.25, gz);
      blade.rotation.y = Math.random() * Math.PI;
      scene.add(blade);
    }
    for (let i = 0; i < 15; i++) {
      const sx = (Math.random() > 0.5 ? 1 : -1) * (10 + Math.random() * 20);
      const sz = (Math.random() - 0.5) * 200;
      const stump = new THREE.Mesh(
        new THREE.CylinderGeometry(0.4, 0.5, 0.6, 8),
        new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 0.95 }),
      );
      stump.position.set(sx, ground.position.y + 0.3, sz);
      scene.add(stump);
    }

    // Pumpkins
   // Pumpkins СѓР±СЂР°РЅС‹ вЂ” РЅРѕРІРѕРіРѕРґРЅСЏСЏ С‚РµРјР° (СЂР°РЅСЊС€Рµ Р±С‹Р»Рё С‚С‹РєРІС‹ Сѓ РґРѕРјР°)
   const pumpkins = [];
   function makePumpkin(x, y) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(0.9, 16, 16),
      new THREE.MeshStandardMaterial({ color: 0xff7a18, roughness: 0.7 }),
    );
    body.scale.set(1, 0.85, 1);
    body.castShadow = true;
    g.add(body);
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.15, 0.4, 8),
      new THREE.MeshStandardMaterial({ color: 0x3a8f2a }),
    );
    stem.position.y = 0.7;
    g.add(stem);
    g.position.set(screenToWorldX(x), screenToWorldY(y), 0);
    scene.add(g);
    g.userData.decor = true;
    return g;
  }

  // вЂ”вЂ” Р Р°РЅРЅРёРµ РѕР±СЉСЏРІР»РµРЅРёСЏ РёРіСЂРѕРІС‹С… С„Р»Р°РіРѕРІ (РЅСѓР¶РЅС‹ makeZombie/makeNun, РІС‹Р·С‹РІР°РµРјС‹Рј РёР· makeSleigh РЅРёР¶Рµ) вЂ”вЂ”
  let spaceMode = false;
  let planetMode = false;

  // РќРµР±РѕР»СЊС€Р°СЏ, РЅРѕ РІС‹СЂР°Р·РёС‚РµР»СЊРЅР°СЏ 3D-РјРѕРґРµР»СЊ РґРѕР±СЂРѕРіРѕ РЎР°РЅС‚С‹ РґР»СЏ СЃР°РЅРµР№.
  function makeSantaRider() {
    const santa = new THREE.Group();
    const coat = new THREE.MeshStandardMaterial({ color: 0xc51f32, roughness: 0.72 });
    const trim = new THREE.MeshStandardMaterial({ color: 0xfff5e8, roughness: 0.86 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xf0bd98, roughness: 0.7 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x33251f, roughness: 0.8 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xffd166, metalness: 0.55, roughness: 0.3 });
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.34, 16, 12), coat);
    torso.scale.set(1.05, 1.25, 0.9); torso.position.y = 0.48; torso.castShadow = true; santa.add(torso);
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.34, 0.09, 16), dark);
    belt.position.y = 0.35; santa.add(belt);
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.04), gold);
    buckle.position.set(0, 0.35, 0.3); santa.add(buckle);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), skin);
    head.position.y = 0.98; head.castShadow = true; santa.add(head);
    const beard = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), trim);
    beard.scale.set(1.05, 1.1, 0.7); beard.position.set(0, 0.82, 0.13); santa.add(beard);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x241914 });
    for (const ex of [-0.08, 0.08]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), eyeMat);
      eye.position.set(ex, 1.02, 0.215); santa.add(eye);
    }
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.38, 12), coat);
    hat.position.set(0, 1.27, 0); hat.rotation.z = -0.12; santa.add(hat);
    const brim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.045, 8, 16), trim);
    brim.rotation.x = Math.PI / 2; brim.position.y = 1.12; santa.add(brim);
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), trim);
    pom.position.set(-0.08, 1.47, 0); santa.add(pom);
    const wavingArm = new THREE.Group();
    wavingArm.position.set(0.32, 0.7, 0);
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.22, 4, 8), coat);
    sleeve.position.y = 0.08; wavingArm.add(sleeve);
    const cuff = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), trim);
    cuff.position.y = 0.24; wavingArm.add(cuff);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), skin);
    hand.position.y = 0.34; wavingArm.add(hand);
    santa.add(wavingArm);
    const otherArm = wavingArm.clone(); otherArm.position.x = -0.32; otherArm.rotation.z = 0.5; santa.add(otherArm);
    santa.userData.wavingArm = wavingArm;
    return santa;
  }

  function makeDarkSantaRider() {
    const santa = new THREE.Group();
    const coat = new THREE.MeshStandardMaterial({ color: 0x1a1212, roughness: 0.9 });
    const trim = new THREE.MeshStandardMaterial({ color: 0x4a2f2f, roughness: 0.86 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xccbbbb, roughness: 0.7 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x0d0808, roughness: 0.8 });
    const gold = new THREE.MeshStandardMaterial({ color: 0x664422, metalness: 0.55, roughness: 0.3 });
    const eyeGlow = new THREE.MeshStandardMaterial({ color: 0x66ccff, emissive: 0x3399ff, emissiveIntensity: 2.0 });

    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.34, 16, 12), coat);
    torso.scale.set(1.05, 1.25, 0.9); torso.position.y = 0.48; torso.castShadow = true; santa.add(torso);
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.34, 0.09, 16), dark);
    belt.position.y = 0.35; santa.add(belt);
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.04), gold);
    buckle.position.set(0, 0.35, 0.3); santa.add(buckle);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), skin);
    head.position.y = 0.98; head.castShadow = true; santa.add(head);
    const eyeMat = eyeGlow;
    for (const ex of [-0.08, 0.08]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), eyeMat);
      eye.position.set(ex, 1.02, 0.215); santa.add(eye);
    }
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.38, 12), coat);
    hat.position.set(0, 1.27, 0); hat.rotation.z = -0.12; santa.add(hat);
    const brim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.045, 8, 16), trim);
    brim.rotation.x = Math.PI / 2; brim.position.y = 1.12; santa.add(brim);
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), trim);
    pom.position.set(-0.08, 1.47, 0); santa.add(pom);
    const wavingArm = new THREE.Group();
    wavingArm.position.set(0.32, 0.7, 0);
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.22, 4, 8), coat);
    sleeve.position.y = 0.08; wavingArm.add(sleeve);
    const cuff = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), trim);
    cuff.position.y = 0.24; wavingArm.add(cuff);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), skin);
    hand.position.y = 0.34; wavingArm.add(hand);
    santa.add(wavingArm);
    const otherArm = wavingArm.clone(); otherArm.position.x = -0.32; otherArm.rotation.z = 0.5; santa.add(otherArm);
    santa.userData.wavingArm = wavingArm;
    return santa;
  }

  // РЎР°РЅРё РЎР°РЅС‚С‹ СЃ РѕР»РµРЅСЏРјРё (РІРјРµСЃС‚Рѕ Р»РµС‚СѓС‡РёС… РјС‹С€РµР№ вЂ” РЅРѕРІРѕРіРѕРґРЅСЏСЏ С‚РµРјР°)
  const bats = [];
  function makeBat(isEvilSanta) {
    const g = new THREE.Group();
    const sledMat = new THREE.MeshStandardMaterial({ color: 0x8a2424, roughness: 0.55, metalness: 0.25 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xffd700, metalness: 0.9, roughness: 0.3, emissive: 0x664400, emissiveIntensity: 0.3 });
    const deerMat = new THREE.MeshStandardMaterial({ color: 0x8a5a2a, roughness: 0.85 });
    const deerDarkMat = new THREE.MeshStandardMaterial({ color: 0x5a3a18, roughness: 0.85 });
    const giftMat = new THREE.MeshStandardMaterial({ color: 0x2a7a2a, roughness: 0.6 });
    const giftRibbonMat = new THREE.MeshStandardMaterial({ color: 0xdd2222, roughness: 0.5 });

    // РєРѕСЂРїСѓСЃ СЃР°РЅРµР№: РёР·РѕРіРЅСѓС‚С‹Р№ РєРѕРІС€
    const sledBody = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.45, 0.7), sledMat);
    sledBody.position.y = 0.25; g.add(sledBody);
    // Р·Р°РґРЅСЏСЏ СЃРїРёРЅРєР° РІС‹С€Рµ
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.6, 0.7), sledMat);
    back.position.set(-0.62, 0.6, 0); g.add(back);
    // Р·РѕР»РѕС‚С‹Рµ РїРѕР»РѕР·СЊСЏ
    for (const rz of [-0.3, 0.3]) {
      const runner = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.035, 8, 20, Math.PI), goldMat);
      runner.rotation.set(0, Math.PI / 2, 0); runner.position.set(0, 0.05, rz); g.add(runner);
    }
    // РјРµС€РѕРє СЃ РїРѕРґР°СЂРєР°РјРё
    const sack = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), new THREE.MeshStandardMaterial({ color: 0x9a7a4a, roughness: 0.95 }));
    sack.scale.set(1, 0.8, 0.9); sack.position.set(-0.2, 0.65, 0); g.add(sack);
    // РїР°СЂР° РїРѕРґР°СЂРєРѕРІ
    const gift = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 0.2), giftMat);
    gift.position.set(0.3, 0.6, 0); g.add(gift);
    const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.06), giftRibbonMat);
    ribbon.position.copy(gift.position); g.add(ribbon);

    // РѕР»РµРЅРё (3 С€С‚) РІРїРµСЂРµРґРё РЅР° СѓРїСЂСЏР¶РєРµ
    for (let i = 0; i < 3; i++) {
      const deer = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.35, 4, 10), deerMat);
      body.rotation.z = Math.PI / 2; body.position.y = 0.28; deer.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), deerMat);
      head.position.set(0.32, 0.4, 0); deer.add(head);
      const nose = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), new THREE.MeshStandardMaterial({ color: 0xdd2222, emissive: 0xff1111, emissiveIntensity: 1.4 }));
      nose.position.set(0.42, 0.38, 0); deer.add(nose);
      // СЂРѕРіР°
      for (const ax of [-0.05, 0.05]) {
        const antler = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.2, 5), deerDarkMat);
        antler.position.set(0.3, 0.55, ax); antler.rotation.z = -0.3; deer.add(antler);
      }
      // РЅРѕРіРё (СѓРїСЂРѕС‰С‘РЅРЅРѕ, РїРѕРґР¶Р°С‚С‹ РІ РїРѕР»С‘С‚Рµ)
      for (const lx of [-0.12, 0.12]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.22, 5), deerDarkMat);
        leg.position.set(lx, 0.08, 0); deer.add(leg);
      }
      deer.position.set(0.95 + i * 0.62, 0.12 + Math.sin(i) * 0.06, (i % 2 ? 0.18 : -0.18));
      deer.userData.legPhase = i * 1.8;
      g.add(deer);
      (g.userData.deers = g.userData.deers || []).push(deer);
    }
    // РІРѕР¶Р¶Рё
    const reinMat = new THREE.MeshStandardMaterial({ color: 0x4a2f18, roughness: 0.95 });
    for (let i = 0; i < 3; i++) {
      const rein = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.9 + i * 0.6, 4), reinMat);
      rein.rotation.z = Math.PI / 2;
      rein.position.set(0.6 + i * 0.3, 0.4, 0);
      g.add(rein);
    }
    // Р Р°Р·РјРµС‰Р°РµРј РїР°СЃСЃР°Р¶РёСЂР° РІС‹С€Рµ Р±РѕСЂС‚Р° Рё РїРѕРІРѕСЂР°С‡РёРІР°РµРј Р»РёС†РѕРј Рє РєР°РјРµСЂРµ:
    // РєР°РјРµСЂР° РІ 3D-РјРёСЂРµ РЅР°С…РѕРґРёС‚СЃСЏ РїРµСЂРµРґ СЃС†РµРЅРѕР№, РїРѕ РѕСЃРё +Z.
    const rider = isEvilSanta ? makeDarkSantaRider() : makeSantaRider();
    rider.scale.setScalar(isEvilSanta ? 0.82 : 1.08);
    rider.position.set(-0.12, isEvilSanta ? 0.95 : 0.45, 0);
    rider.rotation.y = 0;
    rider.traverse((part) => {
      if (part.isMesh) {
        part.castShadow = false;
        part.frustumCulled = false;
      }
    });
    g.add(rider);
    g.userData.rider = rider;
    g.userData.riderBaseY = rider.position.y;
    g.userData.riderArm = rider.userData.wavingArm || null;
    const seatGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.035, 8, 8),
      new THREE.MeshBasicMaterial({ color: isEvilSanta ? 0xaa55ff : 0xffdf7a, transparent: true, opacity: 0.9 }),
    );
    seatGlow.position.set(-0.12, isEvilSanta ? 1.15 : 0.7, 0);
    seatGlow.scale.set(1, 0.8, 0.45);
    g.add(seatGlow);
    g.userData.seatGlow = seatGlow;
    g.userData.isEvilSanta = isEvilSanta;
    scene.add(g);
    return {
      g,
      x: Math.random() * W,
      y: Math.random() * H * 0.35,
      vx: (Math.random() > 0.5 ? 1 : -1) * (0.5 + Math.random() * 0.7),
      phase: Math.random() * Math.PI * 2,
      flapSpeed: 0.4,
    };
  }
  const alienShips = [];
  function makeAlienShip() {
    const g = new THREE.Group();
    const ship = makeSpaceship();
    ship.scale.setScalar(0.3);
    g.add(ship);
    const alien = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 8), new THREE.MeshStandardMaterial({color:0x33ff66, emissive:0x11aa33, emissiveIntensity:0.4}));
    alien.position.set(0, 0.6, 0);
    g.add(alien);
    scene.add(g);
    g.visible = false;
    return { g, x: Math.random()*W, y: Math.random()*H*0.3, vx: (Math.random()-0.5)*0.8, phase: Math.random()*Math.PI*2 };
  }
  for (let i = 0; i < 5; i++) alienShips.push(makeAlienShip());

  // Audio
  let audioCtx = null;
  function ensureAudio() {
    if (!audioCtx) {
      try {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      } catch (e) {
        audioCtx = null;
      }
    }
    if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
  }
  function beep(freq, dur, type = "sine", vol = 0.08) {
    if (!audioCtx) return;
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
    o.connect(g).connect(audioCtx.destination);
    o.start();
    o.stop(audioCtx.currentTime + dur);
  }

  // State
  let state = "menu";
  let score = 0;
  let best = Number(safeStorage.getItem("szh_best")) || 0;
  let level = 1;
  let lives = 3;
  let player = null;
  let vapeTemplate = null;
  let shots = [];
  let enemies = [];
  let bonuses = [];
  let particles = [];
  let smoke = [];
  let spawnTimer = 0;
  let bonusTimer = 0;
   let buffUntil = 0;
   let freezeUntil = 0;
  let lastShot = 0;
  let keys = { left: false, right: false };
  let touchStartX = null;
  let touchMoved = false;
  let mouseX = null;

  const MAX_AMMO = 20;
  let ammo = MAX_AMMO;
  let reloading = false;
  let reloadUntil = 0;
  let reloadStart = 0;

  let playerName = safeStorage.getItem("szh_name") || "";
  let tgUser = null;
  try { tgUser = JSON.parse(safeStorage.getItem("szh_tg") || "null"); } catch (e) { tgUser = null; }
  if (tgUser && (!tgUser.hash || !tgUser.auth_date || !Number.isSafeInteger(tgUser.id))) tgUser = null;
  if (tgUser && (tgUser.first_name || tgUser.username)) {
    playerName = tgUser.first_name || tgUser.username || playerName;
  }
  let leaderboard = [];
  let eventConfig = null;
  // вЂ”вЂ” РџРµСЂРєРё / СЂСЋРєР·Р°Рє / СЃСѓРЅРґСѓРє / РіРѕСЂРѕРґ вЂ”вЂ”
  let _permPerks = [];
  try { _permPerks = JSON.parse(safeStorage.getItem("szh_perm_perks") || "[]"); } catch (e) { _permPerks = []; }
  let chest = null;
  let chestTakenThisRun = false; // 1 РїСЂРµРґРјРµС‚ Р·Р° Р·Р°Р±РµРі
  let perks = [];
  let extraLives = 0;
  let bulletSpread = 0;
  let scoreBoost = false;
  let cityMode = false;
  let cityCinematicDone = false;
  let cityDecor = [];
  let cityCars = [];
  let cityPedestrians = [];
  // planetGroundLift СѓРґР°Р»С‘РЅ: Р·РµРјР»СЏ РїР»Р°РЅРµС‚С‹ С‚РµРїРµСЂСЊ РЅР° СѓСЂРѕРІРЅРµ Р±Р°Р·РѕРІРѕР№ Р·РµРјР»Рё
  const killPhrases = ["Р’С‹РєСѓСЃРё!", "РўРµРїРµСЂСЊ Р±СѓРґРµС€СЊ Р·РЅР°С‚СЊ, РєР°РєРѕРІРѕ СЌС‚Рѕ вЂ” РєРѕРіРґР° С‚РµР±СЏ СЃРѕСЃСѓС‚!", "Р’С‹ СЃРєСѓСЂРёР»Рё РјРѕСЋ СЃРµРјСЊСЋ!", "РЈ РјР°РјС‹ С‚РµРїРµСЂСЊ РїРѕСЃРѕСЃРё!", "Р­С‚Рѕ Р±С‹Р» РЅРµ РєР°СЂС‚СЂРёРґР¶... Р° РµРіРѕ РіРѕР»РѕРІР°!"];
  let lastPhrase = "";
  let cinematicKind = null;
  let spaceCinematicDone = false;
  let planetCinematicDone = false;
  let slowUntil = 0;
  let cinematic = null;
  let cinematicStarted = false;
  let spaceship = null;
  let baseCameraZ = camera.position.z;

  // Player 3D
  function attachSpeech(g) {
    const speechPhrases = ["РџРѕР»СѓС‡Р°Р№С‚Рµ, С‚РІР°СЂРё!", "Р•С‰С‘ СЂР°Р·?", "Р‘РѕР»СЊС€Рµ РЅРё СЂР°Р·Сѓ!", "Р”Р° РєР°Рє РІС‹ СЃРјРµРµС‚Рµ!", "Р”Р° РІС‹ С‡С‘, СЃРµСЂСЊС‘Р·РЅРѕ?", "Р‘С‹РІР°Р»Рѕ Рё Р»СѓС‡С€Рµ", "Рђ РєР°Рє С‚РµР±Рµ С‚Р°РєРѕРµ?"];
    const speechCanvas = document.createElement("canvas");
    speechCanvas.width = 512; speechCanvas.height = 128;
    const speechCtx = speechCanvas.getContext("2d");
    const speechTex = new THREE.CanvasTexture(speechCanvas);
    const speechMat = new THREE.SpriteMaterial({ map: speechTex, transparent: true, depthTest: false });
    const speechSprite = new THREE.Sprite(speechMat);
    speechSprite.scale.set(5.5, 1.375, 1); // СѓРјРµСЂРµРЅРЅС‹Р№ СЂР°Р·РјРµСЂ, С‡РёС‚Р°РµС‚СЃСЏ РЅР° Р»СЋР±РѕРј СЂР°РєСѓСЂСЃРµ
    speechSprite.position.set(0, 3.4, 0);
    speechSprite.visible = false;
    g.add(speechSprite);
    g.userData.speech = { sprite: speechSprite, canvas: speechCanvas, ctx: speechCtx, tex: speechTex, phrases: speechPhrases, active: false, text: "", index: 0, timer: 0, nextTime: performance.now() + 2000 + Math.random() * 3000 };
  }
  // РџСЂРµРґР·Р°РіСЂСѓР·РєР° GLTF-РјРѕРґРµР»Рё РІРµР№РїР°: Рє РјРѕРјРµРЅС‚Сѓ РїРµСЂРІРѕРіРѕ Р·Р°РїСѓСЃРєР° vapeTemplate СѓР¶Рµ РіРѕС‚РѕРІ, С„РѕР»Р±СЌРє РЅРµ РјРµР»СЊРєР°РµС‚
  if (typeof THREE.GLTFLoader !== "undefined" && !vapeTemplate) {
    new THREE.GLTFLoader().load("geek_pulse.glb", (gltf) => {
      try {
        vapeTemplate = gltf.scene;
        vapeTemplate.scale.set(3.5, 3.5, 3.5);
        vapeTemplate.position.set(0, -0.2, 0);
        // РќР• РїРµСЂРµРєСЂР°С€РёРІР°РµРј РјР°С‚РµСЂРёР°Р»С‹ СЃ С‚РµРєСЃС‚СѓСЂРЅРѕР№ РєР°СЂС‚РѕР№ вЂ” РёРЅР°С‡Рµ РІРµР№Рї СЃС‚Р°РЅРѕРІРёС‚СЃСЏ РїР»РѕСЃРєРѕ-СЃРёРЅРёРј
        vapeTemplate.traverse((o) => { if (o.isMesh && o.material && !o.material.map) { if (o.material.color) o.material.color.set(0x2255aa); if (o.material.emissive) o.material.emissive.set(0x113366); } });
      } catch (e) {}
    }, undefined, () => {});
  }
  function makePlayer() {
    const g = new THREE.Group();
    scene.add(g);
    if (vapeTemplate) {
      const model = vapeTemplate.clone(true);
      model.scale.set(3.5, 3.5, 3.5);
      model.position.set(0, -0.2, 0);
      model.traverse((o) => { if (o.isMesh && o.material && !o.material.map) { if (o.material.color) o.material.color.set(0x2255aa); if (o.material.emissive) o.material.emissive.set(0x113366); } });
      g.add(model);
      g.userData.model = model;
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const pupilMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
      const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 12), eyeMat);
      const pupilL = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), pupilMat);
      eyeL.position.set(-0.35, 0.7, 1.45);
      pupilL.position.set(0, 0, 0.14);
      eyeL.add(pupilL);
      const eyeR = eyeL.clone();
      eyeR.position.x = 0.35;
      g.add(eyeL); g.add(eyeR);
      g.userData.eyes = [eyeL, eyeR];
      const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.1, 0.12), new THREE.MeshStandardMaterial({ color: 0x111111 }));
      mouth.position.set(0, 0.45, 1.55);
      g.add(mouth);
      g.userData.mouth = mouth;
      attachSpeech(g);
      return g;
    }
    // Fallback-РІРµР№Рї: РІРёРґРµРЅ РњР“РќРћР’Р•РќРќРћ, РїРѕРєР° РіСЂСѓР·РёС‚СЃСЏ GLTF-РјРѕРґРµР»СЊ (РёРЅР°С‡Рµ РјРѕРґРµР»СЊРєР° В«РїСЂРѕРїР°РґР°РµС‚В» РїСЂРё РїРµСЂРµСЃРѕР·РґР°РЅРёРё РёРіСЂРѕРєР°)
    const fbBody = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.2, 0.55), new THREE.MeshStandardMaterial({ color: 0x2255aa, metalness: 0.6, roughness: 0.35 }));
    fbBody.position.y = 0.6; fbBody.castShadow = true; g.add(fbBody);
    const fbTank = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.0, 20), new THREE.MeshPhysicalMaterial({ color: 0x99ccff, opacity: 0.7, transparent: true, roughness: 0.1 }));
    fbTank.rotation.z = Math.PI / 2; fbTank.position.y = 1.0; g.add(fbTank);
    const fbMouth = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.35, 16), new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 0.9 }));
    fbMouth.position.y = 1.85; g.add(fbMouth);
    g.userData.fallback = true;
    g.userData.fallbackParts = [fbBody, fbTank, fbMouth]; // С‡С‚РѕР±С‹ СѓРґР°Р»РёС‚СЊ Р’РЎР• С‡Р°СЃС‚Рё С„РѕР»Р±СЌРєР°, Р° РЅРµ С‚РѕР»СЊРєРѕ РѕРґРЅСѓ
    // load GLTF vape
    if (typeof THREE.GLTFLoader !== "undefined") {
      const loader = new THREE.GLTFLoader();
      loader.load("geek_pulse.glb", (gltf) => {
        // remove ALL fallback parts (С„РёРєСЃ РїСЂРѕРїР°РґР°СЋС‰РµР№ РјРѕРґРµР»Рё РІРµР№РїР° РїСЂРё РїРµСЂРµСЃРѕР·РґР°РЅРёРё)
        if (g.userData.fallback) {
          (g.userData.fallbackParts || []).forEach((p) => { try { g.remove(p); } catch (e) {} });
          g.userData.fallback = false;
        }
        const model = gltf.scene;
        // scale to fit
        model.scale.set(3.5, 3.5, 3.5);
        model.position.set(0, -0.2, 0);
        // recolor materials
        model.traverse((o) => {
          if (o.isMesh && o.material && !o.material.map) {
            if (o.material.color) o.material.color.set(0x2255aa);
            if (o.material.emissive) o.material.emissive.set(0x113366);
          }
        });
        g.add(model);
        g.userData.model = model;
        // eyes
        const eyeMat = new THREE.MeshBasicMaterial({color:0xffffff});
        const pupilMat = new THREE.MeshBasicMaterial({color:0x000000});
        const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 12), eyeMat);
        const pupilL = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), pupilMat);
        eyeL.position.set(-0.35, 0.7, 1.45);
        pupilL.position.set(0, 0, 0.14);
        eyeL.add(pupilL);
        const eyeR = eyeL.clone();
        eyeR.position.x = 0.35;
        g.add(eyeL);
        g.add(eyeR);
        g.userData.eyes = [eyeL, eyeR];
        const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.1, 0.12), new THREE.MeshStandardMaterial({color:0x111111}));
        mouth.position.set(0, 0.45, 1.55);
        g.add(mouth);
        g.userData.mouth = mouth;
        // РєСЌС€РёСЂСѓРµРј Р±Р°Р·РѕРІСѓСЋ РјРѕРґРµР»СЊ РґР»СЏ РїРѕСЃР»РµРґСѓСЋС‰РёС… РїРµСЂРµСЃРѕР·РґР°РЅРёР№
        try { vapeTemplate = model.clone(true); } catch (e) {}
        // phrases
         attachSpeech(g);
      }, undefined, (err) => {
        console.error("GLTF load error", err);
      });
    }
    return g;
  }

  // вЂ”вЂ” Р—Р›РћР™ РЎРђРќРўРђ-РљР›РђРЈРЎ в„–1: РѕР±С‹С‡РЅС‹Р№ Р·Р»РѕР№ РЎР°РЅС‚Р° СЃ РјРµС€РєРѕРј вЂ”вЂ”
  function makeZombie() {
    const g = new THREE.Group();
    const coatMat  = new THREE.MeshStandardMaterial({ color: 0xb01818, roughness: 0.85 });
    const trimMat  = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.9 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x8a1010, roughness: 0.9 });
    const skinMat  = new THREE.MeshStandardMaterial({ color: 0xe8b48a, roughness: 0.6 });
    const beardMat = new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 1.0 });
    const bootMat  = new THREE.MeshStandardMaterial({ color: 0x1a1410, roughness: 0.6, metalness: 0.1 });

    // РїСѓР·Рѕ РЎР°РЅС‚С‹
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 16), coatMat);
    belly.scale.set(1.1, 1.05, 0.95); belly.position.y = 0.85; belly.castShadow = true; g.add(belly);
    // РѕРїСѓС€РєР°-РїРѕСЏСЃ
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.46, 0.12, 20), new THREE.MeshStandardMaterial({ color: 0x18120c, roughness: 0.6 }));
    belt.position.y = 0.72; g.add(belt);
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.03), new THREE.MeshStandardMaterial({ color: 0xffcc44, metalness: 0.85, roughness: 0.3 }));
    buckle.position.set(0, 0.72, 0.44); g.add(buckle);
    // РіСЂСѓРґСЊ
    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.34, 18, 14), coatMat);
    chest.scale.set(1.1, 0.95, 0.85); chest.position.y = 1.3; chest.castShadow = true; g.add(chest);
    // РѕРїСѓС€РєР° РЅР° РіСЂСѓРґРё (РІРµСЂС‚РёРєР°Р»СЊРЅР°СЏ Р±РµР»Р°СЏ РїРѕР»РѕСЃР°)
    const placket = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.7, 0.06), trimMat);
    placket.position.set(0, 1.1, 0.38); g.add(placket);

    // РЅРѕРіРё
    function makeLegS(side) {
      const pivot = new THREE.Group(); pivot.position.set(side * 0.16, 0.42, 0);
      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.3, 4, 10), pantsMat);
      thigh.position.y = -0.2; thigh.castShadow = true; pivot.add(thigh);
      const boot = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), bootMat);
      boot.scale.set(1, 0.75, 1.55); boot.position.set(0, -0.46, 0.05); boot.castShadow = true; pivot.add(boot);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.125, 0.1, 12), trimMat);
      cuff.position.y = -0.36; pivot.add(cuff);
      g.add(pivot);
      return pivot;
    }
    makeLegS(-1); makeLegS(1);

    // СЂСѓРєРё: РїСЂР°РІР°СЏ РЅРµСЃС‘С‚ РњР•РЁРљРћРњ СЃ РїРѕРґР°СЂРєР°РјРё, Р»РµРІР°СЏ РІС‹С‚СЏРЅСѓС‚Р° РІ СѓРіСЂРѕР·Рµ
    function makeArmS(side) {
      const pivot = new THREE.Group(); pivot.position.set(side * 0.4, 1.32, 0);
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.26, 4, 10), coatMat);
      upper.position.y = -0.17; upper.castShadow = true; pivot.add(upper);
      const elbow = new THREE.Group(); elbow.position.y = -0.34; pivot.add(elbow);
      const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.22, 4, 10), coatMat);
      fore.position.y = -0.14; fore.castShadow = true; elbow.add(fore);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.09, 0.09, 10), trimMat);
      cuff.position.y = -0.26; elbow.add(cuff);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 10), skinMat);
      hand.position.y = -0.34; elbow.add(hand);
      if (side === 1) { pivot.rotation.z = -0.35; pivot.rotation.x = -0.3; elbow.rotation.x = -0.7; }
      else { pivot.rotation.z = 0.3; pivot.rotation.x = -0.9; elbow.rotation.x = -0.4; }
      g.add(pivot);
      return pivot;
    }
    const rightArm = makeArmS(1);

    // РњР•РЁРћРљ СЃ РїРѕРґР°СЂРєР°РјРё РІ РїСЂР°РІРѕР№ СЂСѓРєРµ
    const sack = new THREE.Group();
    const sackMat = new THREE.MeshStandardMaterial({ color: 0x6a4a2a, roughness: 0.95 });
    const sackBody = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 12), sackMat);
    sackBody.scale.set(1, 1.2, 1); sackBody.position.y = -0.15; sackBody.castShadow = true; sack.add(sackBody);
    const sackTie = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.025, 8, 14), new THREE.MeshStandardMaterial({ color: 0xf2d040, roughness: 0.5, metalness: 0.4 }));
    sackTie.rotation.x = Math.PI / 2; sackTie.position.y = 0.18; sack.add(sackTie);
    sack.position.set(0.1, -0.4, 0.1);
    rightArm.add(sack);

    // Р“РћР›РћР’Рђ: Р·Р»РѕРµ Р»РёС†Рѕ, РєСЂР°СЃРЅС‹Р№ РЅРѕСЃ, РЅР°С…РјСѓСЂРµРЅРЅС‹Рµ Р±СЂРѕРІРё
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 24, 20), skinMat);
    head.scale.set(0.95, 1.05, 0.95); head.position.y = 1.85; head.castShadow = true; g.add(head);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), new THREE.MeshStandardMaterial({ color: 0xd86860, roughness: 0.6 }));
    nose.position.set(0, 1.83, 0.22); g.add(nose);
    const eyeMatE = new THREE.MeshStandardMaterial({ color: 0xff2222, emissive: 0xcc0000, emissiveIntensity: 1.4 });
    for (const ex of [-0.085, 0.085]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), eyeMatE);
      eye.position.set(ex, 1.92, 0.19); g.add(eye);
    }
    // Р·Р»С‹Рµ Р±СЂРѕРІРё (РЅР°РёСЃРєРѕСЃСЊ РІРЅРёР· Рє РЅРѕСЃСѓ)
    const browMat = new THREE.MeshStandardMaterial({ color: 0xeeeeee, roughness: 1.0 });
    for (const s of [-1, 1]) {
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.025, 0.02), browMat);
      brow.position.set(s * 0.085, 1.99, 0.21); brow.rotation.z = s * -0.5; g.add(brow);
    }
    // СѓС…РјС‹Р»РєР° СЃ Р·СѓР±Р°РјРё
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.035, 0.02), new THREE.MeshStandardMaterial({ color: 0x5a1210, roughness: 0.7 }));
    mouth.position.set(0, 1.72, 0.22); g.add(mouth);
    const toothMat = new THREE.MeshStandardMaterial({ color: 0xf0e8d0, roughness: 0.4 });
    for (let i = 0; i < 4; i++) {
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.025, 0.015), toothMat);
      tooth.position.set(-0.045 + i * 0.03, 1.735, 0.225); g.add(tooth);
    }

    // Р‘РћР РћР”Рђ: РїС‹С€РЅР°СЏ, РёР· РЅРµСЃРєРѕР»СЊРєРёС… СЃС„РµСЂ
    const beard = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 14), beardMat);
    beard.scale.set(0.95, 1.15, 0.7); beard.position.set(0, 1.72, 0.1); g.add(beard);
    const beardLow = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), beardMat);
    beardLow.scale.set(1.1, 1.3, 0.6); beardLow.position.set(0, 1.55, 0.16); g.add(beardLow);
    // СѓСЃС‹
    for (const s of [-1, 1]) {
      const mus = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), beardMat);
      mus.scale.set(1.4, 0.55, 0.6); mus.position.set(s * 0.08, 1.77, 0.2); mus.rotation.z = s * 0.3; g.add(mus);
    }

    // РљРћР›РџРђРљ: РєСЂР°СЃРЅС‹Р№ СЃ Р±РµР»РѕР№ РѕРїСѓС€РєРѕР№ Рё РїРѕРјРїРѕРЅРѕРј, СЃСЉРµС…Р°Р» РЅР°Р±РѕРє
    const hat = new THREE.Group();
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.42, 18), coatMat);
    cone.position.y = 0.2; cone.castShadow = true; hat.add(cone);
    const brim = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.05, 10, 22), trimMat);
    brim.rotation.x = Math.PI / 2; hat.add(brim);
    const pompom = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), trimMat);
    pompom.position.set(0.12, 0.42, 0); hat.add(pompom);
    hat.position.set(0, 2.02, 0); hat.rotation.z = 0.22; g.add(hat);

    // Р’Р«Р РђР’РќРР’РђРќРР•: РєР°Рє Сѓ СЃС‚Р°СЂРѕР№ РјРѕРґРµР»Рё, СЃС‚СѓРїРЅРё РЅР° y в‰€ -2.0 (РєРѕРЅС‚Р°РєС‚ СЃ Р·РµРјР»С‘Р№)
    g.children.slice().forEach((c) => { c.position.y -= 1.2; });
if (typeof spaceMode !== "undefined" && spaceMode) {
  const jet = new THREE.Mesh(new THREE.BoxGeometry(0.45,0.8,0.25), new THREE.MeshStandardMaterial({color:0x888888, metalness:0.8, roughness:0.3}));
  jet.position.set(0,-0.3,-0.65); g.add(jet);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.12,0.35,8), new THREE.MeshBasicMaterial({color:0x66ccff}));
  flame.position.set(0,-0.85,-0.65); flame.rotation.x=Math.PI; g.add(flame);
  g.traverse((o) => { if (o.isMesh && o.material && o.material.color && !(o.material.emissive && o.material.emissive.r > 0.5)) o.material.color.set(0xffffff); });
}
g.scale.setScalar(1.15);
scene.add(g);
return g;
  }
  // вЂ”вЂ” Р—Р›РћР™ РЎРђРќРўРђ-РљР›РђРЈРЎ в„–2: РўС‘РјРЅС‹Р№ РЎР°РЅС‚Р°-Р‘РѕСЃСЃ СЃ Р»РµРґСЏРЅС‹Рј РїРѕСЃРѕС…РѕРј вЂ”вЂ”
  function makeNun() {
    const g = new THREE.Group();
    const robeMat  = new THREE.MeshStandardMaterial({ color: 0x1a2a4a, roughness: 0.8, metalness: 0.1 });
    const trimMat  = new THREE.MeshStandardMaterial({ color: 0xd8e8ff, roughness: 0.85 });
    const skinMatN = new THREE.MeshStandardMaterial({ color: 0xd8b490, roughness: 0.6 });
    const iceMat   = new THREE.MeshStandardMaterial({ color: 0x9fd8ff, emissive: 0x4a9fe8, emissiveIntensity: 0.9, roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.9 });

    // РґР»РёРЅРЅР°СЏ С€СѓР±Р°-РєРѕР»РѕРєРѕР»
    const robe = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.66, 1.2, 20), robeMat);
    robe.position.y = 0.6; robe.castShadow = true; g.add(robe);
    // РѕРїСѓС€РєР° РІРЅРёР·Сѓ
    const hem = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.05, 10, 24), trimMat);
    hem.rotation.x = Math.PI / 2; hem.position.y = 0.05; g.add(hem);
    // С‚РѕСЂСЃ
    const torsoN = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.44, 6, 16), robeMat);
    torsoN.scale.set(1.2, 1, 0.85); torsoN.position.y = 1.5; torsoN.castShadow = true; g.add(torsoN);
    // СЃРµСЂРµР±СЂСЏРЅС‹Р№ РїРѕСЏСЃ
    const beltN = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.35, 0.1, 18), new THREE.MeshStandardMaterial({ color: 0x8898b8, metalness: 0.8, roughness: 0.3 }));
    beltN.position.y = 1.22; g.add(beltN);

    // СЂСѓРєРё: Р»РµРІР°СЏ РґРµСЂР¶РёС‚ Р»РµРґСЏРЅРѕР№ РїРѕСЃРѕС…, РїСЂР°РІР°СЏ С‚РІРѕСЂРёС‚ Р·Р°РєР»РёРЅР°РЅРёРµ
    function makeArmN(side) {
      const pivot = new THREE.Group(); pivot.position.set(side * 0.36, 1.62, 0);
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.26, 4, 10), robeMat);
      upper.position.y = -0.17; upper.castShadow = true; pivot.add(upper);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.1, 10), trimMat);
      cuff.position.y = -0.32; pivot.add(cuff);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 10), skinMatN);
      hand.position.y = -0.4; pivot.add(hand);
      if (side === -1) { pivot.rotation.z = 0.35; pivot.rotation.x = -0.2; }
      else { pivot.rotation.z = -0.5; pivot.rotation.x = -1.1; } // РїСЂР°РІР°СЏ РїРѕРґРЅСЏС‚Р° вЂ” РєРѕР»РґСѓРµС‚
      g.add(pivot);
      return pivot;
    }
    const leftArm = makeArmN(-1);
    makeArmN(1);

    // Р›Р•Р”РЇРќРћР™ РџРћРЎРћРҐ РІ Р»РµРІРѕР№ СЂСѓРєРµ: С‚С‘РјРЅРѕРµ РґСЂРµРІРєРѕ, РєСЂРёСЃС‚Р°Р»Р» СЃРІРµСЂС…Сѓ, СЃРІРµС‚РёС‚СЃСЏ
    const staff = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 1.9, 10), new THREE.MeshStandardMaterial({ color: 0x2a1a30, roughness: 0.85 }));
    shaft.castShadow = true; staff.add(shaft);
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), iceMat);
    crystal.position.y = 1.05; crystal.castShadow = true; staff.add(crystal);
    const crystalGlow = new THREE.PointLight(0x66b8ff, 0.9, 6);
    crystalGlow.position.y = 1.05; staff.add(crystalGlow);
    // Р»РµРґСЏРЅС‹Рµ С€РёРїС‹ Сѓ РЅР°РІРµСЂС€РёСЏ
    for (let i = 0; i < 4; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.16, 6), iceMat);
      const a = i * Math.PI / 2;
      spike.position.set(Math.cos(a) * 0.09, 0.9, Math.sin(a) * 0.09);
      spike.rotation.z = -Math.cos(a) * 0.7; spike.rotation.x = Math.sin(a) * 0.7;
      staff.add(spike);
    }
    staff.position.set(-0.08, -0.55, 0.12);
    staff.rotation.z = 0.1;
    leftArm.add(staff);

    // Р“РћР›РћР’Рђ: Р·Р»РѕРµ Р»РёС†Рѕ СЃ Р»РµРґСЏРЅС‹РјРё РіР»Р°Р·Р°РјРё
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 24, 20), skinMatN);
    head.scale.set(0.92, 1.08, 0.95); head.position.y = 1.98; head.castShadow = true; g.add(head);
    const noseN = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.1, 8), skinMatN);
    noseN.rotation.x = Math.PI / 2; noseN.position.set(0, 1.96, 0.2); g.add(noseN);
    // Р»РµРґСЏРЅС‹Рµ РіР»Р°Р·Р°-РѕРіРЅРё
    const eyeMatN = new THREE.MeshStandardMaterial({ color: 0x66ccff, emissive: 0x3399ff, emissiveIntensity: 1.8 });
    for (const ex of [-0.08, 0.08]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.033, 10, 8), eyeMatN);
      eye.position.set(ex, 2.04, 0.18); g.add(eye);
    }
    // Р·Р»С‹Рµ Р±СЂРѕРІРё
    const browMatN = new THREE.MeshStandardMaterial({ color: 0xe8ecf5, roughness: 1.0 });
    for (const s of [-1, 1]) {
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.022, 0.02), browMatN);
      brow.position.set(s * 0.08, 2.11, 0.2); brow.rotation.z = s * -0.55; g.add(brow);
    }
    // Р±РѕСЂРѕРґР° РёРЅРµСЏ
    const beardN = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 12), trimMat);
    beardN.scale.set(0.9, 1.1, 0.65); beardN.position.set(0, 1.86, 0.1); g.add(beardN);
    const beardLowN = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), trimMat);
    beardLowN.scale.set(1.1, 1.25, 0.6); beardLowN.position.set(0, 1.7, 0.15); g.add(beardLowN);

    // РљРћР›РџРђРљ: С‚С‘РјРЅРѕ-СЃРёРЅРёР№ СЃ Р»РµРґСЏРЅРѕР№ РѕРїСѓС€РєРѕР№
    const hatN = new THREE.Group();
    const coneN = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.4, 18), robeMat);
    coneN.position.y = 0.18; coneN.castShadow = true; hatN.add(coneN);
    const brimN = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.045, 10, 22), trimMat);
    brimN.rotation.x = Math.PI / 2; hatN.add(brimN);
    const iciclePom = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), iceMat);
    iciclePom.position.set(0.1, 0.4, 0); hatN.add(iciclePom);
    hatN.position.set(0, 2.14, 0); hatN.rotation.z = -0.2; g.add(hatN);

    // Р»РµРґСЏРЅС‹Рµ РѕСЃРєРѕР»РєРё, РєСЂСѓР¶Р°С‰РёРµ РІРѕРєСЂСѓРі (Р°СѓСЂР° Р±РѕСЃСЃР°)
    for (let i = 0; i < 5; i++) {
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.045, 0), iceMat);
      const a = i / 5 * Math.PI * 2;
      shard.position.set(Math.cos(a) * 0.55, 1.3 + Math.sin(a * 2) * 0.3, Math.sin(a) * 0.55);
      g.add(shard);
    }
if (typeof spaceMode !== "undefined" && spaceMode) {
  const jet = new THREE.Mesh(new THREE.BoxGeometry(0.4,0.7,0.2), new THREE.MeshStandardMaterial({color:0x888888, metalness:0.8, roughness:0.3}));
  jet.position.set(0,-0.2,-0.6); g.add(jet);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.1,0.3,8), new THREE.MeshBasicMaterial({color:0x66ccff}));
  flame.position.set(0,-0.7,-0.6); flame.rotation.x=Math.PI; g.add(flame);
  g.traverse((o) => { if (o.isMesh && o.material && o.material.color && !(o.material.emissive && o.material.emissive.r > 0.5)) o.material.color.set(0xffffff); });
}
g.scale.setScalar(1.15);
scene.add(g);
return g;
  }
  function makeTextSprite(text) {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 128;
    const cx = c.getContext("2d");
    cx.fillStyle = "rgba(0,0,0,0.65)";
    cx.fillRect(0, 0, 512, 128);
    cx.font = "bold 48px sans-serif";
    cx.fillStyle = "#fff";
    cx.textAlign = "center";
    cx.textBaseline = "middle";
    cx.shadowColor = "rgba(0,0,0,0.8)";
    cx.shadowBlur = 6;
    cx.fillText(text, 256, 64);
    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(3.2, 0.8, 1);
    return sp;
  }

  function initPumpkins() {
    // РўС‹РєРІС‹ Сѓ РґРѕРјРѕРІ СѓР±СЂР°РЅС‹ вЂ” СЌС‚Рѕ РЅРѕРІРѕРіРѕРґРЅСЏСЏ С‚РµРјР° (Р±С‹Р»Рѕ РҐСЌР»Р»РѕСѓРёРЅ)
    pumpkins.forEach((p) => scene.remove(p));
    pumpkins.length = 0;
  }
  initPumpkins();

  // snowflake texture for frozen enemies (РѕР±СЉСЏРІР»РµРЅ Р”Рћ initSnowfall, С‚.Рє. С‚Р°Рј РѕРЅ РёСЃРїРѕР»СЊР·СѓРµС‚СЃСЏ)
  const snowflakeTexture = (() => {
    const c = document.createElement("canvas");
    c.width = 64; c.height = 64;
    const cx = c.getContext("2d");
    cx.strokeStyle = "#ffffff";
    cx.lineWidth = 4;
    cx.lineCap = "round";
    cx.shadowColor = "#99ddff";
    cx.shadowBlur = 6;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      cx.beginPath();
      cx.moveTo(32, 32);
      cx.lineTo(32 + Math.cos(a) * 26, 32 + Math.sin(a) * 26);
      cx.stroke();
      const bx = 32 + Math.cos(a) * 15;
      const by = 32 + Math.sin(a) * 15;
      for (let s = -1; s <= 1; s += 2) {
        const ba = a + s * 0.55;
        cx.beginPath();
        cx.moveTo(bx, by);
        cx.lineTo(bx + Math.cos(ba) * 9, by + Math.sin(ba) * 9);
        cx.stroke();
      }
    }
    return new THREE.CanvasTexture(c);
  })();

  // вЂ”вЂ” РЎРќР•Р“РћРџРђР”: РїРѕР»Рµ СЃРЅРµР¶РёРЅРѕРє РїРѕ РІСЃРµРјСѓ СЌРєСЂР°РЅСѓ вЂ”вЂ”
  const snowflakes = [];
  (function initSnowfall() {
    const worldW = W * SCALE + 12;
    const worldH = (H * SCALE) / 2 + 2;
    for (let i = 0; i < 220; i++) {
      const s = rand(0.06, 0.16);
      const f = new THREE.Sprite(new THREE.SpriteMaterial({
        map: snowflakeTexture,
        transparent: true,
        depthWrite: false,
        opacity: rand(0.55, 0.95),
      }));
      f.scale.set(s, s, 1);
      f.position.set(
        (Math.random() - 0.5) * worldW,
        (Math.random() - 0.5) * worldH * 2,
        rand(-3, 2),
      );
      f.userData = {
        baseX: f.position.x,
        fallSpeed: rand(0.006, 0.022),
        sway: rand(0.15, 0.5),
        swaySpeed: rand(1200, 3500),
        phase: rand(0, Math.PI * 2),
        spin: rand(-0.02, 0.02),
      };
      scene.add(f);
      snowflakes.push(f);
    }
  })();
  (function enrichWinter() {
    const gY = ground.position.y;

    // РЎРќР•Р“РћР’РРљР РІРґРѕР»СЊ РґРѕСЂРѕРіРё
    function makeSnowman(x, z, scale) {
      const grp = new THREE.Group();
      const snowMat = new THREE.MeshStandardMaterial({ color: 0xf5f9ff, roughness: 0.85 });
      const bottom = new THREE.Mesh(new THREE.SphereGeometry(0.55, 18, 14), snowMat);
      bottom.position.y = 0.5; bottom.castShadow = true; grp.add(bottom);
      const mid = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 12), snowMat);
      mid.position.y = 1.22; mid.castShadow = true; grp.add(mid);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 12), snowMat);
      head.position.y = 1.8; head.castShadow = true; grp.add(head);
      // РјРѕСЂРєРѕРІРєР°
      const carrot = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 8), new THREE.MeshStandardMaterial({ color: 0xff7a18, roughness: 0.6 }));
      carrot.rotation.x = Math.PI / 2; carrot.position.set(0, 1.8, 0.32); grp.add(carrot);
      // РіР»Р°Р·РєРё-СѓРіРѕР»СЊРєРё
      const eyeMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.4 });
      for (const ex of [-0.09, 0.09]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), eyeMat);
        eye.position.set(ex, 1.88, 0.24); grp.add(eye);
      }
      // РІРµРґСЂРѕ РЅР° РіРѕР»РѕРІРµ
      const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.28, 12, 1, true), new THREE.MeshStandardMaterial({ color: 0x8a3a3a, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide }));
      bucket.position.y = 2.1; bucket.rotation.z = 0.25; grp.add(bucket);
      // С€Р°СЂС„
      const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.055, 8, 18), new THREE.MeshStandardMaterial({ color: 0xcc2233, roughness: 0.8 }));
      scarf.rotation.x = Math.PI / 2; scarf.position.y = 1.6; grp.add(scarf);
      // РІРµС‚РєРё-СЂСѓРєРё
      const twigMat = new THREE.MeshStandardMaterial({ color: 0x4a3020, roughness: 0.95 });
      for (const s of [-1, 1]) {
        const twig = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.035, 0.7, 5), twigMat);
        twig.rotation.z = s * (Math.PI / 2 - 0.25); twig.position.set(s * 0.55, 1.3, 0); grp.add(twig);
      }
      grp.position.set(x, gY, z);
      grp.rotation.y = Math.random() * Math.PI * 2;
      scene.add(grp);
    }
    makeSnowman(-11, -30, 1);
    makeSnowman(11, -55, 1);
    makeSnowman(-10.5, -85, 1);
    makeSnowman(10.5, -110, 1);
    makeSnowman(-11.5, -135, 1);

    // РЃР›РљР РІ СЃРЅРµРіСѓ РІРґРѕР»СЊ РґРѕСЂРѕРіРё (РІРјРµСЃС‚Рѕ РјС‘СЂС‚РІС‹С… РґРµСЂРµРІСЊРµРІ)
    const xmasTrunkMat = new THREE.MeshStandardMaterial({ color: 0x3a2414, roughness: 0.95 });
    const xmasNeedleMat = new THREE.MeshStandardMaterial({ color: 0x14522a, roughness: 0.85 });
    const xmasSnowMat = new THREE.MeshStandardMaterial({ color: 0xeef4ff, roughness: 0.9 });
    for (let i = 0; i < 10; i++) {
      const dx = (Math.random() > 0.5 ? 1 : -1) * (13 + Math.random() * 14);
      const dz = -80 + (i / 10) * 160 + (Math.random() - 0.5) * 10;
      const dt = new THREE.Group();
      const th = 1.2;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.22, th, 7), xmasTrunkMat);
      trunk.position.y = th / 2; trunk.castShadow = true; dt.add(trunk);
      for (let c = 0; c < 3; c++) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(1.5 - c * 0.35, 1.6, 8), xmasNeedleMat);
        cone.position.y = th + 0.6 + c * 0.9; cone.castShadow = true; dt.add(cone);
        const snowCap = new THREE.Mesh(new THREE.ConeGeometry((1.5 - c * 0.35) * 0.75, 0.4, 8), xmasSnowMat);
        snowCap.position.y = th + 1.1 + c * 0.9; dt.add(snowCap);
      }
      // РіРёСЂР»СЏРЅРґР°-РѕРіРѕРЅСЊРєРё
      const bulbMat = new THREE.MeshStandardMaterial({ color: 0xffcc44, emissive: 0xffaa22, emissiveIntensity: 1.4 });
      const bulbMat2 = new THREE.MeshStandardMaterial({ color: 0x44aaff, emissive: 0x2288ff, emissiveIntensity: 1.4 });
      for (let b = 0; b < 6; b++) {
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 6), b % 2 ? bulbMat : bulbMat2);
        const a = b / 6 * Math.PI * 2;
        bulb.position.set(Math.cos(a) * 1.0, th + 1.0 + (b % 3) * 0.55, Math.sin(a) * 1.0);
        dt.add(bulb);
      }
      dt.position.set(dx, gY, dz);
      scene.add(dt);
    }

    // РЎРЅРµР¶РЅС‹Рµ РєРѕРјСЊСЏ Рё Р»СЊРґРёРЅРєРё (РІРјРµСЃС‚Рѕ С‡РµСЂРµРїРѕРІ)
    const snowPileMat = new THREE.MeshStandardMaterial({ color: 0xe8f0fa, roughness: 0.92 });
    const iceMat = new THREE.MeshStandardMaterial({ color: 0xaad8ee, roughness: 0.15, metalness: 0.15, transparent: true, opacity: 0.85 });
    for (let i = 0; i < 14; i++) {
      const sx = (Math.random() - 0.5) * 50;
      if (Math.abs(sx) < 7) continue;
      const sz = (Math.random() - 0.5) * 160;
      const pile = new THREE.Mesh(new THREE.SphereGeometry(0.3 + Math.random() * 0.35, 10, 8), snowPileMat);
      pile.scale.set(1, 0.6, 1);
      pile.position.set(sx, gY + 0.12, sz);
      scene.add(pile);
    }
    for (let i = 0; i < 8; i++) {
      const sx = (Math.random() - 0.5) * 50;
      if (Math.abs(sx) < 7) continue;
      const sz = (Math.random() - 0.5) * 160;
      const shard = new THREE.Mesh(new THREE.TetrahedronGeometry(0.25 + Math.random() * 0.3, 0), iceMat);
      shard.position.set(sx, gY + 0.15, sz);
      shard.rotation.set(Math.random(), Math.random(), Math.random());
      scene.add(shard);
    }

    // РЎСѓРіСЂРѕР±С‹-РІР°Р»СѓРЅС‹ Сѓ РґРѕСЂРѕРіРё (РІРјРµСЃС‚Рѕ РєР°РјРµРЅРЅС‹С… Р±СѓР»С‹Р¶РЅРёРєРѕРІ)
    const driftMat = new THREE.MeshStandardMaterial({ color: 0xe4edf8, roughness: 0.96 });
    for (let i = 0; i < 14; i++) {
      const bx = (Math.random() > 0.5 ? 1 : -1) * (10 + Math.random() * 18);
      const bz = -80 + Math.random() * 160;
      const bs = 0.7 + Math.random() * 1.3;
      const drift = new THREE.Mesh(new THREE.DodecahedronGeometry(bs, 0), driftMat);
      drift.scale.set(1.2, 0.5 + Math.random() * 0.25, 1.1);
      drift.rotation.set(Math.random() * 0.3, Math.random() * Math.PI, Math.random() * 0.3);
      drift.position.set(bx, gY + bs * 0.22, bz);
      drift.castShadow = true;
      scene.add(drift);
    }

    // РџРѕР»РѕСЃС‹ РјРѕСЂРѕР·РЅРѕР№ РґС‹РјРєРё Сѓ Р·РµРјР»Рё (РґРІРёР¶СѓС‰РёРµСЃСЏ)
    const groundFogStrips = [];
    const fogMat = new THREE.MeshBasicMaterial({ color: 0xcfe4ff, transparent: true, opacity: 0.08, depthWrite: false });
    for (let i = 0; i < 10; i++) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(30 + Math.random() * 20, 3), fogMat.clone());
      strip.position.set((Math.random() - 0.5) * 40, gY + 0.5 + i * 0.18, -20 - i * 12);
      strip.userData = {
        vx: (Math.random() * 0.5 + 0.2) * (Math.random() > 0.5 ? 1 : -1),
        baseX: strip.position.x,
        baseY: strip.position.y,
        phase: Math.random() * Math.PI * 2,
        baseOpacity: 0.05 + Math.random() * 0.05,
      };
      strip.userData.backgroundDecor = true; // СЃРєСЂС‹РІР°РµС‚СЃСЏ РІ РєРѕСЃРјРѕСЃРµ/РЅР° РїР»Р°РЅРµС‚Рµ
      scene.add(strip);
      groundFogStrips.push(strip);
    }
    window.__groundFogStrips = groundFogStrips;
  })();
  scene.children.slice().forEach((o) => { if (o.userData && o.userData.isShip) scene.remove(o); if (o.children) o.children.slice().forEach((c) => { if (c.userData && c.userData.isShip) o.remove(c); }); });
  if (typeof alienShips !== "undefined") alienShips.forEach((a) => scene.remove(a.g));
  const groundDecor = scene.children.filter((o) => o !== stars && o !== sky && o !== moon && !(o.isLight));
  // Р¤РѕРЅС‹ С‚РµРїРµСЂСЊ 2D (backgrounds.js): 3D-РґРµРєРѕСЂР°С†РёРё СѓР±РёСЂР°РµРј РёР· СЃС†РµРЅС‹, СЃРЅРµРіРѕРїР°Рґ РѕСЃС‚Р°РІР»СЏРµРј
  scene.remove(sky, moon);
  for (let i = groundDecor.length - 1; i >= 0; i--) {
    if (!snowflakes.includes(groundDecor[i])) scene.remove(groundDecor.splice(i, 1)[0]);
  }

  function rand(a, b) {
    return a + Math.random() * (b - a);
  }
  function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  }

  function makeSnowflakeSprite() {
    const mat = new THREE.SpriteMaterial({ map: snowflakeTexture, transparent: true, depthTest: false, opacity: 0.95 });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(0.7, 0.7, 1);
    return sp;
  }

  function setFrozenVisual(e, frozen) {
    if (!e || !e.mesh) return;
    if (frozen) {
      e.mesh.traverse((o) => {
        if (o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (!m._frozenSaved) {
              m._frozenSaved = {
                color: m.color ? m.color.getHex() : 0xffffff,
                emissive: m.emissive ? m.emissive.getHex() : 0,
                emissiveIntensity: m.emissiveIntensity || 0,
                opacity: m.opacity,
                transparent: m.transparent,
              };
            }
            if (m.color) m.color.setHex(0x66ccff);
            if (m.emissive) {
              m.emissive.setHex(0x3399ff);
              m.emissiveIntensity = 0.7;
            }
          }
        }
      });
      if (!e.snowflakes) {
        const group = new THREE.Group();
        for (let i = 0; i < 6; i++) {
          const sf = makeSnowflakeSprite();
          const a = (i / 6) * Math.PI * 2;
          sf.position.set(Math.cos(a) * 1.4, 1.2 + (i % 2) * 0.4, Math.sin(a) * 1.4);
          group.add(sf);
        }
        e.mesh.add(group);
        e.snowflakes = group;
      }
      e.snowflakes.visible = true;
    } else {
      e.mesh.traverse((o) => {
        if (o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (m._frozenSaved) {
              if (m.color) m.color.setHex(m._frozenSaved.color);
              if (m.emissive) {
                m.emissive.setHex(m._frozenSaved.emissive);
                m.emissiveIntensity = m._frozenSaved.emissiveIntensity;
              }
              m.opacity = m._frozenSaved.opacity;
              m.transparent = m._frozenSaved.transparent;
              delete m._frozenSaved;
            }
          }
        }
      });
      if (e.snowflakes) e.snowflakes.visible = false;
    }
  }

  function removeEnemy(e) {
    scene.remove(e.mesh);
    if (e.label) scene.remove(e.label);
    // Р“РµРѕРјРµС‚СЂРёСЏ СЃР»РёР·РЅРµР№ СЃРѕР·РґР°С‘С‚СЃСЏ Р·Р°РЅРѕРІРѕ РЅР° РєР°Р¶РґРѕРј СЃРїР°РІРЅРµ. РћСЃРІРѕР±РѕР¶РґР°РµРј РµС‘ СЃСЂР°Р·Сѓ,
    // РёРЅР°С‡Рµ РїСЂРё РґРѕР»РіРѕР№ РёРіСЂРµ GPU-РїР°РјСЏС‚СЊ РїРѕСЃС‚РµРїРµРЅРЅРѕ Р·Р°РєР°РЅС‡РёРІР°РµС‚СЃСЏ Рё СЌРєСЂР°РЅ РїСЂРѕРїР°РґР°РµС‚.
    if (e.type === "slime" && e.mesh) {
      e.mesh.traverse((part) => {
        if (part.geometry) part.geometry.dispose();
        if (part.material) {
          const materials = Array.isArray(part.material) ? part.material : [part.material];
          materials.forEach((material) => material.dispose());
        }
      });
    }
  }

  function resetGame() {
    // remove old meshes and stop any previous intro/transition playback
    endCutsceneVideo(true);
    if (introShop.length) {
      introShop.forEach((object) => scene.remove(object));
      introShop = [];
    }
    introCinematic = null;
    shots.forEach((s) => scene.remove(s.mesh));
    enemies.forEach(removeEnemy);
    bonuses.forEach((b) => scene.remove(b.mesh));
    particles.forEach((p) => scene.remove(p.mesh));
    smoke.forEach((s) => scene.remove(s.mesh));
    shots = [];
    enemies = [];
    bonuses = [];
    particles = [];
    smoke = [];
    score = 0;
    level = 1;
    try { _permPerks = JSON.parse(safeStorage.getItem("szh_perm_perks") || "[]"); } catch (e) { _permPerks = []; }
    perks = _permPerks.slice(0, 3);
    extraLives = perks.includes("lives") ? 1 : 0;
    bulletSpread = perks.includes("bullets") ? 1 : 0;
    scoreBoost = perks.includes("score");
    lives = 3 + extraLives;
    chestTakenThisRun = false;
    chest = null;
    player = { x: W / 2, y: H - 90, w: 60, h: 46, speed: 7, mesh: makePlayer() };
    spawnTimer = 0;
    bonusTimer = 3000;
     buffUntil = 0;
     freezeUntil = 0;
    ammo = MAX_AMMO;
    reloading = false;
    reloadUntil = 0;
    scoreEl.textContent = 0;
    levelEl.textContent = 1;
    upgradeLine.textContent = "РЈР»СѓС‡С€РµРЅРёСЏ: РЅРµС‚";
     // reset world
     setActiveStage("planet");
     applyLevelAtmosphere(1);
     cityMode = false;
     spaceMode = false;
     planetMode = false;
     spaceCinematicDone = false;
     planetCinematicDone = false;
     cinematic = null;
     cinematicKind = null;
     cinematicStarted = false;
     slowUntil = 0;
     buffUntil = 0;
     freezeUntil = 0;
     // Р’РђР–РќРћ: РІРѕР·РІСЂР°С‰Р°РµРј РІРёРґРёРјРѕСЃС‚СЊ Р’РЎР•Рњ РЅР°Р·РµРјРЅС‹Рј РѕР±СЉРµРєС‚Р°Рј (groundDecor),
     // Р° РЅРµ С‚РѕР»СЊРєРѕ С‚РµРј, Сѓ РєРѕРіРѕ РµСЃС‚СЊ userData.decor вЂ” РёРЅР°С‡Рµ РїРѕСЃР»Рµ РєРѕСЃРјРѕСЃР°
     // РЅР°РІСЃРµРіРґР° РїСЂРѕРїР°РґР°СЋС‚ РіРѕСЂС‹, Р»РµСЃ, РєР°РјРЅРё Рё РІР°Р»СѓРЅС‹ (Р±Р°Рі В«РёСЃС‡РµР·Р°СЋС‰РµРіРѕ С„РѕРЅР°В»)
     cityDecor.forEach((object) => {
       if (object.geometry) object.geometry.dispose();
       if (object.material) {
         const materials = Array.isArray(object.material) ? object.material : [object.material];
         materials.forEach((material) => material.dispose());
       }
     });
     scene.children.slice().forEach((o) => { if (o.userData && o.userData.cityDecor) scene.remove(o); });
     cityDecor = []; cityCars = []; cityPedestrians = []; cityMode = false;
     citySignalLights = [];
     starMaterial.color.set(0xffffff);
     stars.material.opacity = 0.8;
     stars.material.size = 0.25;
     stageAmbientRef.current = 0.35;
     stageHemiRef.current = 0.4;
     ambient.intensity = stageAmbientRef.current;
     hemi.intensity = stageHemiRef.current;
     planetWindMaterials = [];
     cityCinematicDone = false;
     groundDecor.forEach((o) => { o.visible = true; });
     scene.children.forEach((o) => { if (o.userData && o.userData.decor) o.visible = true; });
     scene.children.forEach((o) => { if (o.userData && o.userData.backgroundDecor) o.visible = true; });
     // РІРѕСЃСЃС‚Р°РЅР°РІР»РёРІР°РµРј РѕСЃРІРµС‰РµРЅРёРµ Рё Р°С‚РјРѕСЃС„РµСЂСѓ РЅРѕС‡РЅРѕРіРѕ РҐСЌР»Р»РѕСѓРёРЅР°
     ambient.intensity = stageAmbientRef.current = 0.35;
     ambient.color.set(0x667799);
     playerLight.color.set(0x88ccff);
     rimLight.color.set(0xff5533);
     rimLight.intensity = 0.6;
     document.body.dataset.levelTier = "0";
     hemi.intensity = stageHemiRef.current = 0.4;
     dir.color.set(0xffaa66);
     dir.intensity = 1.1;
     stars.material.opacity = 0.8;
     stars.material.size = 0.25;
     moonLight.position.copy(moon.position);
     scene.children.slice().forEach((o) => { if (o.userData && o.userData.planetDecor) scene.remove(o); });
     scene.children.slice().forEach((o) => { if (o.userData && o.userData.spaceDecor) scene.remove(o); });
     moon.material.color.set(0xfff5cc);
     moon.material.emissive.set(0xfff5cc);
     moon.material.emissiveIntensity = 1.2;
     moon.scale.setScalar(1);
     moon.position.set(40, 50, -80);
      camera.position.set(0, Math.sin((25 * Math.PI) / 180) * baseCameraZ, Math.cos((25 * Math.PI) / 180) * baseCameraZ);
      camera.lookAt(0, 0, 0);
     sky.material.color.set(0x0a0a2a);
     scene.fog.color.set(0x050510);
     scene.fog.near = 30;
     scene.fog.far = 400;
  }
  function spawnEnemy() {
    try {
    const sl = planetMode ? Math.max(1, level - 19) : level;
    let type, r, mesh, label, speed;
    if (planetMode) {
      type = "slime";
      r = 24;
      mesh = makeSlime();
      label = makeTextSprite("РЎР»РёР·СЊ");
      speed = Math.max(2.0, 2.2 + (sl - 1) * 0.12);
    } else if (spaceMode) {
      if (Math.random() < 0.35) {
        type = "meteor";
        r = 20;
        mesh = makeMeteorite();
        label = makeTextSprite("РњРµС‚РµРѕСЂРёС‚");
        speed = Math.max(2.4, 2.6 + (sl - 1) * 0.12);
      } else {
        const isNun = Math.random() < 0.35;
        type = isNun ? "nun" : "zombie";
        r = isNun ? 22 : 28;
        mesh = isNun ? makeNun() : makeZombie();
        label = makeTextSprite(isNun ? "РўС‘РјРЅС‹Р№ РЎР°РЅС‚Р°" : "Р—Р»РѕР№ РЎР°РЅС‚Р°");
        speed = Math.max(2.2, (isNun ? 2.8 : 2.2) + (sl - 1) * 0.12);
      }
    } else {
      const isNun = Math.random() < 0.35 + level * 0.02;
      type = isNun ? "nun" : "zombie";
      r = isNun ? 22 : 28;
      mesh = isNun ? makeNun() : makeZombie();
      label = makeTextSprite(isNun ? "РўС‘РјРЅС‹Р№ РЎР°РЅС‚Р°" : "Р—Р»РѕР№ РЎР°РЅС‚Р°");
      // РћРґРёРЅР°РєРѕРІР°СЏ СЃРєРѕСЂРѕСЃС‚СЊ РЅР° РІСЃРµС… СѓСЂРѕРІРЅСЏС…: РїРѕРІС‹С€РµРЅРЅР°СЏ Р±Р°Р·Р° + СЂРѕСЃС‚ СЃ СѓСЂРѕРІРЅРµРј
      speed = Math.max(1.8, (isNun ? 2.6 : 1.8) + (level - 1) * 0.12);
    }
    scene.add(label);
    // Р—Р»С‹Рµ РЎР°РЅС‚С‹ РєСЂСѓРїРЅРµРµ вЂ” СЂР°РЅСЊС€Рµ С‚РµСЂСЏР»РёСЃСЊ РЅР° С„РѕРЅРµ РјРµС‚РµРѕСЂРёС‚Р°/СЃР»РёР·Рё
    if (type === "zombie") mesh.scale.setScalar(1.5);
    if (type === "nun") mesh.scale.setScalar(1.35);
    enemies.push({
      x: rand(r + 20, W - r - 20),
      y: -r - 10,
      r,
      type,
      speed,
      hp: 1,
      wobble: rand(0, Math.PI * 2),
      mesh,
      label,
    });
    } catch (e) { console.error(e); }
  }

   function spawnBonus() {
     const roll = Math.random();
     let kind = "buff";
     if (roll < 0.2) kind = "dynamite";
     else if (roll < 0.4) kind = "freeze";
     let mesh, name, flavor = null;
     if (kind === "dynamite") {
       kind = "dynamite";
       name = "Р”РёРЅР°РјРёС‚";
       const g = new THREE.Group();
       const body = new THREE.Mesh(
         new THREE.CylinderGeometry(0.35, 0.35, 1.0, 16),
         new THREE.MeshStandardMaterial({ color: 0xcc2222, roughness: 0.6, metalness: 0.2 }),
       );
       body.castShadow = true;
       g.add(body);
       const fuse = new THREE.Mesh(
         new THREE.CylinderGeometry(0.06, 0.06, 0.4, 8),
         new THREE.MeshStandardMaterial({ color: 0xffcc33, emissive: 0xff6600, emissiveIntensity: 0.8 }),
       );
       fuse.position.y = 0.7;
       g.add(fuse);
       mesh = g;
     } else if (kind === "freeze") {
       name = "Р—Р°РјРѕСЂРѕР·РєР°";
       const g = new THREE.Group();
       const core = new THREE.Mesh(
         new THREE.SphereGeometry(0.5, 16, 16),
         new THREE.MeshStandardMaterial({ color: 0x66ccff, emissive: 0x3399ff, emissiveIntensity: 0.9, roughness: 0.2, transparent: true, opacity: 0.85 }),
       );
       core.castShadow = true;
       g.add(core);
       for (let i = 0; i < 6; i++) {
         const shard = new THREE.Mesh(
           new THREE.ConeGeometry(0.08, 0.4, 6),
           new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x99ddff, emissiveIntensity: 0.6 }),
         );
         const a = (i / 6) * Math.PI * 2;
         shard.position.set(Math.cos(a) * 0.55, 0, Math.sin(a) * 0.55);
         shard.rotation.z = Math.PI / 2;
         shard.rotation.y = a;
         g.add(shard);
       }
       mesh = g;
     } else {
       kind = "buff";
       const flavors = ["strawberry", "kiwi", "orange"];
       const names = { strawberry: "РљР»СѓР±РЅРёРєР°", kiwi: "РљРёРІРё", orange: "РњР°РЅРґР°СЂРёРЅ" };
       flavor = flavors[Math.floor(Math.random() * flavors.length)];
       name = names[flavor];
        mesh = new THREE.Group();
        const _buffColor = flavorColorHex(flavor);
        // Р¤РѕР»Р±СЌРє-Р±Р°РЅРѕС‡РєР° СЃСЂР°Р·Сѓ: Р±РѕРЅСѓСЃ РЅРµ РґРѕР»Р¶РµРЅ Р±С‹С‚СЊ РЅРµРІРёРґРёРјС‹Рј, РїРѕРєР° РіСЂСѓР·РёС‚СЃСЏ GLB
        const _fallbackCan = new THREE.Mesh(
          new THREE.CylinderGeometry(0.3, 0.3, 0.8, 16),
          new THREE.MeshStandardMaterial({ color: _buffColor, emissive: _buffColor, emissiveIntensity: 0.6, roughness: 0.35, metalness: 0.3 }),
        );
        _fallbackCan.castShadow = true;
        mesh.add(_fallbackCan);
        if (buffCanTemplate) {
          // РјРѕРґРµР»СЊ СѓР¶Рµ Р·Р°РіСЂСѓР¶РµРЅР° вЂ” РїРѕРєР°Р·С‹РІР°РµРј СЃСЂР°Р·Сѓ (С„РёРєСЃ РїСЂРѕРїР°РґР°СЋС‰РµРіРѕ СѓСЃРёР»РµРЅРЅРѕРіРѕ РїР°СЂР°)
          const _bm = buffCanTemplate.clone(true);
          _bm.scale.set(0.3, 0.3, 0.3);
          _bm.traverse((o) => { if (o.isMesh && o.material && o.material.emissiveIntensity !== undefined) o.material.emissiveIntensity = 0.9; });
          mesh.remove(_fallbackCan);
          mesh.add(_bm);
        } else if (typeof THREE.GLTFLoader !== "undefined") {
          const _bloader = new THREE.GLTFLoader();
          // РµСЃР»Рё GLB РЅРµ Р·Р°РіСЂСѓР·РёС‚СЃСЏ (РЅРµС‚ С„Р°Р№Р»Р°/РѕС€РёР±РєР°) вЂ” fallback-Р±Р°РЅРєР° РћРЎРўРђРЃРўРЎРЇ РІРёРґРёРјРѕР№
          _bloader.load("buff_can.glb", (gltf) => {
            // РєСЌС€РёСЂСѓРµРј РґР»СЏ СЃР»РµРґСѓСЋС‰РёС… СЃРїР°РІРЅРѕРІ
            if (!buffCanTemplate) { try { buffCanTemplate = gltf.scene; } catch (e) {} }
            const _bm = gltf.scene;
            _bm.scale.set(0.3, 0.3, 0.3);
            _bm.traverse((o) => { if (o.isMesh && o.material) { if (o.material.emissiveIntensity !== undefined) o.material.emissiveIntensity = 0.9; } });
            mesh.remove(_fallbackCan);
            mesh.add(_bm);
          }, undefined, () => { /* РѕС€РёР±РєР° Р·Р°РіСЂСѓР·РєРё вЂ” fallback РѕСЃС‚Р°С‘С‚СЃСЏ */ });
        }
        mesh.castShadow = true;
     }
     scene.add(mesh);
     bonuses.push({
       x: rand(30, W - 30),
       y: -20,
       r: 16,
       kind,
       flavor,
       name,
       // РЎРєРѕСЂРѕСЃС‚СЊ РїР°РґРµРЅРёСЏ Р±РѕРЅСѓСЃР° СЂР°СЃС‚С‘С‚ СЃ СѓСЂРѕРІРЅРµРј вЂ” РЅР° СЂР°РЅРЅРёС… СѓСЂРѕРІРЅСЏС… РЅРµ РїРѕР»Р·С‘С‚
       speed: 2.2 + Math.min(1.2, Math.floor(level / 5) * 0.2),
       spin: 0,
       mesh,
     });
   }

  function flavorColorHex(f) {
    return f === "strawberry" ? 0xff4d6d : f === "kiwi" ? 0x7bc950 : 0xffb347;
  }
  function flavorColor(f) {
    return f === "strawberry" ? "#ff4d6d" : f === "kiwi" ? "#7bc950" : "#ffb347";
  }

  function startReload() {
    if (reloading || ammo === MAX_AMMO) return;
    reloading = true;
    reloadStart = performance.now();
    reloadUntil = reloadStart + 1300;
    beep(260, 0.08, "square", 0.05);
  }

  function fire() {
    if (state !== "playing") return;
    if (cinematic) return; // РІРѕ РІСЂРµРјСЏ РєРёРЅРѕ РЅРµ СЃС‚СЂРµР»СЏРµРј (Рё РЅРµ СѓРґР°Р»СЏРµРј РєРѕСЂР°Р±Р»СЊ РёР· РєР°РґСЂР°!)
    if (introCinematic) return; // Рё РІРѕ РІСЂРµРјСЏ РІСЃС‚СѓРїРёС‚РµР»СЊРЅРѕР№ РєР°С‚-СЃС†РµРЅС‹
    if (reloading) return;
    if (ammo <= 0) {
      startReload();
      return;
    }
    const now = performance.now();
    if (now - lastShot < 180) return;
    lastShot = now;
    ammo--;
    const radius = now < buffUntil ? 30 : 16;
    const makeShot = (vx) => {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.35, 12, 12),
        new THREE.MeshStandardMaterial({
          color: 0xddeeff,
          emissive: 0x88ccff,
          emissiveIntensity: 0.9,
          transparent: true,
          opacity: 0.9,
        }),
      );
      mesh.castShadow = true;
      scene.add(mesh);
      shots.push({ x: player.x, y: player.y - 26, r: radius, vy: -10, vx, life: 1, mesh });
    };
    makeShot(0);
    makeShot(-0.7);
    makeShot(0.7);
    if (bulletSpread) { makeShot(-1.4); makeShot(1.4); }
    // muzzle smoke
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 8, 8),
        new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false }),
      );
      scene.add(m);
      smoke.push({
        x: player.x + rand(-6, 6),
        y: player.y - 28,
        vx: rand(-0.6, 0.6),
        vy: rand(-2, -0.5),
        life: 1,
        r: rand(4, 9),
        mesh: m,
      });
    }
    beep(560, 0.05, "triangle", 0.05);
    ensureAudio();
    if (ammo === 0) startReload();
  }

  let buffCanTemplate = null;
  // РїСЂРµРґР·Р°РіСЂСѓР·РєР° Р±РѕРЅР°РЅРєРё СѓР»СѓС‡С€РµРЅРёСЏ вЂ” РёРЅР°С‡Рµ РЅР° РїРµСЂРІРѕРј СѓСЂРѕРІРЅРµ РјРѕРґРµР»СЊ РµС‰С‘ РЅРµ РіРѕС‚РѕРІР° Рё РїР°СЂ В«РїСЂРѕРїР°РґР°РµС‚В»
  if (typeof THREE.GLTFLoader !== "undefined") {
    new THREE.GLTFLoader().load("buff_can.glb", (gltf) => {
      try { buffCanTemplate = gltf.scene; } catch (e) {}
    }, undefined, () => { /* РѕС€РёР±РєР° вЂ” РѕСЃС‚Р°РЅРµС‚СЃСЏ fallback-Р±Р°РЅРєСѓ */ });
  }

  function addParticles(x, y, colorHex, n = 14) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = rand(1, 4.5);
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.12, 8, 8),
        new THREE.MeshStandardMaterial({
          color: colorHex,
          emissive: colorHex,
          emissiveIntensity: 0.6,
          transparent: true,
          opacity: 1,
        }),
      );
      scene.add(m);
      particles.push({
        x,
        y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life: 1,
        color: colorHex,
        r: rand(2, 5),
        mesh: m,
      });
    }
  }

  async function fetchLeaderboard() {
    try {
      let url = "/game/leaderboard";
      if (tgUser && tgUser.id) url += "?viewer=" + encodeURIComponent(tgUser.id);
      const headers = {};
      const token = getSupabaseAccessToken();
      if (token) headers["Authorization"] = "Bearer " + token;
      const r = await fetch(url, { cache: "no-store", headers });
      const j = await r.json();
      leaderboard = Array.isArray(j.scores) ? j.scores : [];
    } catch (e) {
      leaderboard = [];
    }
    renderLeaderboard();
  }
  async function submitScore() {
    if (score > best) {
      best = score;
      safeStorage.setItem("szh_best", best);
      bestEl.textContent = best;
    }
    if (!tgUser || score <= 0) {
      renderLeaderboard();
      return;
    }
    try {
      const r = await fetch("/game/leaderboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          score,
          telegram: tgUser,
        }),
      });
      const j = await r.json();
      if (Array.isArray(j.scores)) leaderboard = j.scores;
    } catch (e) {}
    renderLeaderboard();
  }

  bestEl.textContent = best;

  function update(dt) {
    if (state !== "playing") return;
    const frameScale = Math.min(2, Math.max(0, dt / (1000 / 60)));
    if (cinematic) {
      if (cutsceneVideoMode) return;
      finishCinematic(cinematicKind);
      return;
    }

    if (reloading && performance.now() >= reloadUntil) {
      reloading = false;
      ammo = MAX_AMMO;
      beep(440, 0.1, "triangle", 0.06);
    }

    if (introCinematic) {
      // РІРѕ РІСЂРµРјСЏ РІСЃС‚СѓРїРёС‚РµР»СЊРЅРѕР№ РєР°С‚-СЃС†РµРЅС‹ РёРіСЂРѕРє РЅРµ РґРІРёРіР°РµС‚СЃСЏ СЃР°Рј вЂ” РЅРѕ spawnTimer РёРґС‘С‚, РІСЂР°РіРё РЅРµ СЃРїР°РІРЅСЏС‚СЃСЏ РїРѕРєР°
      spawnTimer = Math.max(spawnTimer, 800);
    }

    if (keys.left) player.x -= player.speed * frameScale;
    if (keys.right) player.x += player.speed * frameScale;
    if (mouseX !== null && !introCinematic) player.x += (mouseX - player.x) * (1 - Math.pow(0.78, frameScale));
    player.x = clamp(player.x, player.w / 2 + 10, W - player.w / 2 - 10);

    for (let i = shots.length - 1; i >= 0; i--) {
      const s = shots[i];
      s.x += s.vx * frameScale;
      s.y += s.vy * frameScale;
      s.vy -= 0.02 * frameScale;
      s.life -= 0.006 * frameScale;
      s.mesh.position.set(screenToWorldX(s.x), screenToWorldY(s.y), 0);
      s.mesh.scale.setScalar(Math.max(0.1, s.life));
      if (s.y < -60 || s.life <= 0) {
        scene.remove(s.mesh);
        shots.splice(i, 1);
      }
    }

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      const freezeActive = freezeUntil > 0 && performance.now() < freezeUntil;
      const hasFrozen = enemies.some((e) => e.frozen);
      if (freezeActive && hasFrozen) {
        spawnTimer = 200;
      } else if (enemies.length >= (planetMode ? 8 : 14)) {
        // РЎР»РёР·РЅРё СЃРѕСЃС‚РѕСЏС‚ РёР· РЅРµСЃРєРѕР»СЊРєРёС… РјРµС€РµР№: РѕРіСЂР°РЅРёС‡РёРІР°РµРј РёС… С‡РёСЃР»Рѕ, С‡С‚РѕР±С‹ РЅРµ С‚РµСЂСЏС‚СЊ WebGL-РєРѕРЅС‚РµРєСЃС‚ РЅР° СЃР»Р°Р±С‹С… СѓСЃС‚СЂРѕР№СЃС‚РІР°С….
        spawnTimer = 500;
      } else {
        spawnEnemy();
        spawnTimer = Math.max(420, 1100 - (planetMode ? Math.max(1, level - 19) : level) * 30);
      }
    }
    bonusTimer -= dt;
    if (bonusTimer <= 0) {
      spawnBonus();
      bonusTimer = rand(4500, 7500);
    }

      if (freezeUntil > 0 && performance.now() >= freezeUntil) {
        for (const e of enemies) if (e.frozen) { e.frozen = false; setFrozenVisual(e, false); }
        freezeUntil = 0;
      }
     const nowTime = performance.now();
     for (let i = enemies.length - 1; i >= 0; i--) {
       const e = enemies[i];
       if (!e.frozen) {
         let _sp = e.speed; if (spaceMode && !planetMode && performance.now() < slowUntil) _sp *= 0.5; e.y += _sp * frameScale;
         e.x += Math.sin(performance.now() / 600 + e.wobble) * 0.4 * frameScale;
       }
       e.mesh.position.set(screenToWorldX(e.x), screenToWorldY(e.y), 0);
       // РїРѕР·РёС†РёСЏ РІСЂР°РіР°
       if (e.label) e.label.position.set(screenToWorldX(e.x), screenToWorldY(e.y) + (e.type === "nun" ? 3.0 : e.type === "slime" ? 1.8 : 2.6), 0);
       if (e.frozen && e.snowflakes) {
         e.snowflakes.rotation.y += 0.06;
         e.snowflakes.rotation.x = Math.sin(performance.now() / 500 + e.wobble) * 0.25;
       }
      // wobble rotation
      e.mesh.rotation.y = Math.sin(performance.now() / 500 + e.wobble) * 0.2;
      let hit = false;
      for (let j = shots.length - 1; j >= 0; j--) {
        const s = shots[j];
        const dx = s.x - e.x,
          dy = s.y - e.y;
        if (dx * dx + dy * dy < (s.r + e.r) * (s.r + e.r)) {
          enemies.splice(i, 1);
          shots.splice(j, 1);
          removeEnemy(e);
          scene.remove(s.mesh);
           const gained = e.type === "nun" ? 25 : e.type === "meteor" ? 15 : e.type === "slime" ? 12 : (scoreBoost ? 20 : 10);
           score += gained;
          scoreEl.textContent = score;
          addParticles(e.x, e.y, e.type === "nun" ? 0xc77dff : 0x7bc950, 20);
           beep(e.type === "nun" ? 740 : 440, 0.1, "square", 0.06);
           if (e.frozen && !enemies.some((x) => x.frozen)) freezeUntil = 0;
          const newLevel = 1 + Math.floor(score / 180);
          if (newLevel !== level) {
            level = newLevel;
            levelEl.textContent = level;
            applyLevelAtmosphere(level);
            showLevelPulse(level);
            beep(920, 0.18, "triangle", 0.09);
            checkStageTransition();
             if (level >= 35 && !chest && !chestTakenThisRun) spawnChest();
          }
          hit = true;
          break;
        }
      }
      if (hit) continue;
      if (cityMode) {
        for (let j = cityPedestrians.length - 1; j >= 0; j--) {
          const p = cityPedestrians[j];
          if (!p.alive) continue;
          for (let k = shots.length - 1; k >= 0; k--) {
            const s = shots[k];
            const sWX = screenToWorldX(s.x), sWY = screenToWorldY(s.y);
            const dxw = sWX - p.mesh.position.x;
            const dyw = sWY - (p.mesh.position.y + 1.0);
            if (dxw * dxw + dyw * dyw < 2.2) {
              p.alive = false;
              scene.remove(p.mesh);
              shots.splice(k, 1);
              scene.remove(s.mesh);
              score = Math.max(0, score - 5);
              scoreEl.textContent = score;
              showKillPhrase(s.x, s.y);
              break;
            }
          }
        }
      }
      if (e.y + e.r >= H - 70) {
        enemies.splice(i, 1);
        removeEnemy(e);
         lives -= (perks.includes("score") ? 2 : 1);
         if (e.frozen && !enemies.some((x) => x.frozen)) freezeUntil = 0;
        addParticles(e.x, H - 70, 0xff4d4d, 24);
        beep(160, 0.3, "sawtooth", 0.12);
        if (lives <= 0) gameOver();
      }
    }

    for (let i = bonuses.length - 1; i >= 0; i--) {
      const b = bonuses[i];
      b.y += b.speed * frameScale;
      const dtSec = dt / 1000; // dt РІ СЃРµРєСѓРЅРґР°С… вЂ” СЃС‚Р°Р±РёР»СЊРЅР°СЏ СЃРєРѕСЂРѕСЃС‚СЊ РЅР° Р»СЋР±РѕРј FPS
      // Р’СЂР°С‰РµРЅРёРµ РєР°Рє РІ РёРіСЂР°С…: РїРѕР»РЅС‹Р№ РѕР±РѕСЂРѕС‚ 360В° РІРѕРєСЂСѓРі РІРµСЂС‚РёРєР°Р»СЊРЅРѕР№ РѕСЃРё РјРёСЂР° (Y)
      // РџРѕР»РЅС‹Р№ РѕР±РѕСЂРѕС‚ Р·Р° ~4.2 СЃРµРє (2*PI/1.5), С‚РѕР»СЊРєРѕ РІРѕРєСЂСѓРі Y вЂ” РєР°Рє РїРёРєР°РїС‹ РІ UE5/Mario
      b.spin += dtSec;
      b.mesh.position.set(screenToWorldX(b.x), screenToWorldY(b.y), 0);
      b.mesh.rotation.set(0, 0, 0); // СЃР±СЂРѕСЃ РЅР°РєР»РѕРЅРѕРІ
      b.mesh.rotation.y = (b.spin * 1.5) % (Math.PI * 2); // С‡РёСЃС‚С‹Р№ Yaw: 360В° РІРѕРєСЂСѓРі РІРµСЂС‚РёРєР°Р»Рё
      const px = player.x,
        py = player.y;
       if (Math.abs(b.x - px) < player.w / 2 + b.r && Math.abs(b.y - py) < player.h / 2 + b.r) {
         bonuses.splice(i, 1);
         scene.remove(b.mesh);
         if (b.kind === "dynamite") {
           let gained = 0;
           for (let j = enemies.length - 1; j >= 0; j--) {
             const e = enemies[j];
             if (e.y >= 0 && e.y <= H) {
               gained += e.type === "nun" ? 25 : 10;
               addParticles(e.x, e.y, 0xffaa00, 28);
               try { removeEnemy(e); } catch (err) {}
               enemies.splice(j, 1);
             }
           }
            score += gained;
            if (!enemies.some((x) => x.frozen)) freezeUntil = 0;
           scoreEl.textContent = score;
           const newLevel = 1 + Math.floor(score / 180);
           if (newLevel !== level) {
             level = newLevel;
             levelEl.textContent = level;
             applyLevelAtmosphere(level);
             showLevelPulse(level);
             beep(920, 0.18, "triangle", 0.09);
             checkStageTransition();
             if (level >= 35 && !chest && !chestTakenThisRun) spawnChest();
           }
           addParticles(b.x, b.y, 0xff6600, 45);
           beep(120, 0.4, "sawtooth", 0.15);
           upgradeLine.textContent = "Р‘РѕРЅСѓСЃ: Р”РёРЅР°РјРёС‚! рџ’Ґ";
         } else if (b.kind === "freeze") {
           freezeUntil = performance.now() + 15000;
           for (let j = enemies.length - 1; j >= 0; j--) {
             const e = enemies[j];
              if (e.y >= 0 && e.y <= H) {
                e.frozen = true;
                setFrozenVisual(e, true);
                addParticles(e.x, e.y, 0x66ccff, 18);
              }
           }
           addParticles(b.x, b.y, 0x66ccff, 35);
           beep(880, 0.2, "sine", 0.1);
           upgradeLine.textContent = "Р‘РѕРЅСѓСЃ: Р—Р°РјРѕСЂРѕР·РєР°! вќ„пёЏ";
         } else {
           buffUntil = performance.now() + 6000;
           if (spaceMode && !planetMode) { slowUntil = performance.now() + 20000; upgradeLine.textContent = "РЈР»СѓС‡С€РµРЅРёСЏ: Р·Р°РјРµРґР»РµРЅРёРµ РІСЂР°РіРѕРІ 20СЃ"; }
           upgradeLine.textContent = `РЈР»СѓС‡С€РµРЅРёСЏ: РЈСЃРёР»РµРЅРЅС‹Р№ РїР°СЂ (${b.name}) вЂ” РїР»РѕС‰Р°РґСЊ +100%`;
           addParticles(b.x, b.y, flavorColorHex(b.flavor), 22);
           beep(680, 0.14, "triangle", 0.09);
         }
         continue;
       }
      if (b.y > H + 20) {
        scene.remove(b.mesh);
        bonuses.splice(i, 1);
      }
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * frameScale;
      p.y += p.vy * frameScale;
      p.vy += 0.08 * frameScale;
      p.life -= 0.022 * frameScale;
      p.mesh.position.set(screenToWorldX(p.x), screenToWorldY(p.y), 0);
      p.mesh.material.opacity = p.life;
      if (p.life <= 0) {
        scene.remove(p.mesh);
        particles.splice(i, 1);
      }
    }
    for (let i = smoke.length - 1; i >= 0; i--) {
      const s = smoke[i];
      s.x += s.vx * frameScale;
      s.y += s.vy * frameScale;
      s.vy -= 0.02 * frameScale;
      s.life -= 0.025 * frameScale;
      s.r += 0.15 * frameScale;
      s.mesh.position.set(screenToWorldX(s.x), screenToWorldY(s.y), 0);
      s.mesh.scale.setScalar(Math.max(0.1, s.life));
      s.mesh.material.opacity = s.life * 0.5;
      if (s.life <= 0) {
        scene.remove(s.mesh);
        smoke.splice(i, 1);
      }
    }

     if (cityMode) updateCity(frameScale);
    // РґРІРёР¶СѓС‰РёР№СЃСЏ С‚СѓРјР°РЅ Сѓ Р·РµРјР»Рё (С‚РѕР»СЊРєРѕ РЅР° РЅР°С‡Р°Р»СЊРЅС‹С… СѓСЂРѕРІРЅСЏС… вЂ” РїРѕР»РѕСЃС‹ СЃРєСЂС‹С‚С‹ РІ РєРѕСЃРјРѕСЃРµ/РЅР° РїР»Р°РЅРµС‚Рµ РІРјРµСЃС‚Рµ СЃ decor)
    if (window.__groundFogStrips) {
      const nowF = performance.now();
      for (const strip of window.__groundFogStrips) {
        strip.visible = activeStage === "winter";
        if (!strip.visible) continue;
        const u = strip.userData;
        // РґСЂРµР№С„ РїРѕ X СЃ РїР»Р°РІРЅС‹Рј РІРѕР·РІСЂР°С‚РѕРј-РіСѓР»СЏРЅРёРµРј РІРѕРєСЂСѓРі Р±Р°Р·РѕРІРѕР№ РїРѕР·РёС†РёРё
        strip.position.x = u.baseX + Math.sin(nowF / 4000 + u.phase) * 6 + Math.sin(nowF / 1700 + u.phase * 2) * 1.5;
        // РєРѕР»С‹С…Р°РЅРёРµ РїР»РѕС‚РЅРѕСЃС‚Рё (С‚СѓРјР°РЅ В«РґС‹С€РёС‚В»)
        strip.material.opacity = u.baseOpacity * (0.7 + 0.3 * Math.sin(nowF / 2500 + u.phase * 3));
        // Р»С‘РіРєРѕРµ РІРµСЂС‚РёРєР°Р»СЊРЅРѕРµ РїР°СЂРµРЅРёРµ
        strip.position.y = u.baseY + Math.sin(nowF / 3000 + u.phase) * 0.08;
        strip.rotation.z = Math.sin(nowF / 5000 + u.phase) * 0.03;
      }
    }

    // РЎР°РЅРё РЎР°РЅС‚С‹ вЂ” РїР»Р°РІРЅС‹Р№ РїРѕР»С‘С‚: РїРѕРєР°С‡РёРІР°РЅРёРµ, РєСЂРµРЅ РІ РїРѕРІРѕСЂРѕС‚Рµ, РѕР»РµРЅРё В«РїРµСЂРµР±РёСЂР°СЋС‚В» РЅРѕРіР°РјРё
    for (const b of bats) {
      b.x += b.vx * frameScale;
      if (b.x < -40) b.x = W + 40;
      if (b.x > W + 40) b.x = -40;
      const now = performance.now();
      const wy = b.y + Math.sin(now / 900 + b.phase) * 8;
      b.g.position.set(screenToWorldX(b.x), screenToWorldY(wy), 0.5);
      // РќРµ СЂР°Р·РІРѕСЂР°С‡РёРІР°РµРј СѓРїСЂСЏР¶РєСѓ РѕС‚ РєР°РјРµСЂС‹: РёРЅР°С‡Рµ РїР°СЃСЃР°Р¶РёСЂС‹ СЃРєСЂС‹РІР°СЋС‚СЃСЏ Р·Р° Р±РѕСЂС‚РѕРј.
      // Р”Р»СЏ РїРѕР»С‘С‚Р° РІР»РµРІРѕ РёСЃРїРѕР»СЊР·СѓРµРј РѕС‚СЂР°Р¶РµРЅРёРµ РїРѕ X, СЃРѕС…СЂР°РЅСЏСЏ Р»РёС†Р° Рє Р·СЂРёС‚РµР»СЋ.
      b.g.rotation.set(
        Math.sin(now / 1100 + b.phase) * 0.025,
        0,
        (b.vx > 0 ? -0.035 : 0.035) + Math.sin(now / 700 + b.phase) * 0.025,
      );
      b.g.scale.x = b.vx > 0 ? 1 : -1;
      // Р’СЃР°РґРЅРёРєРё РїРѕРєР°С‡РёРІР°СЋС‚СЃСЏ РІРјРµСЃС‚Рµ СЃ СЃР°РЅСЏРјРё; РґРѕР±СЂС‹Р№ РЎР°РЅС‚Р° РїСЂРёРІРµС‚СЃС‚РІРµРЅРЅРѕ РјР°С€РµС‚.
      const rider = b.g.userData.rider;
      if (rider) {
        rider.position.y = b.g.userData.riderBaseY + Math.sin(now / 240 + b.phase) * 0.045;
        rider.rotation.z = Math.sin(now / 260 + b.phase) * 0.035;
        const wavingArm = b.g.userData.riderArm;
        if (wavingArm) wavingArm.rotation.z = -0.55 + Math.sin(now / 190 + b.phase) * 0.32;
      }
      const seatGlow = b.g.userData.seatGlow;
      if (seatGlow) seatGlow.material.opacity = 0.55 + 0.4 * Math.sin(now / 180 + b.phase);
      for (const sparkle of b.g.userData.trail || []) {
        const pulse = 0.7 + 0.3 * Math.sin(now / 130 + sparkle.userData.phase + b.phase);
        sparkle.scale.setScalar(pulse);
        sparkle.rotation.y += 0.035;
        sparkle.material.opacity = 0.4 + pulse * 0.5;
      }
      // РѕР»РµРЅРё СЃРµРјРµРЅСЏС‚ РЅРѕРіР°РјРё
      if (b.g.userData.deers) {
        for (const d of b.g.userData.deers) {
          const lp = d.userData.legPhase || 0;
          d.rotation.x = Math.sin(now / 160 + lp) * 0.18;
          d.position.y = 0.12 + Math.sin(now / 200 + lp) * 0.03;
        }
      }
    }

    // вЂ”вЂ” РЎРќР•Р“РћРџРђР”: РїР°РґР°СЋС‰РёРµ СЃРЅРµР¶РёРЅРєРё СЃ РґСЂРµР№С„РѕРј Рё РІСЂР°С‰РµРЅРёРµРј вЂ”вЂ”
    {
      const nowS = performance.now();
      const camH = (H * SCALE) / 2 + 2;
      const winterVisible = activeStage === "winter";
      for (const f of snowflakes) {
        f.visible = winterVisible;
        if (!winterVisible) continue;
        const u = f.userData;
        f.position.y -= u.fallSpeed * frameScale;
        f.position.x = Math.sin(nowS / u.swaySpeed + u.phase) * u.sway + u.baseX;
        f.rotation.y += u.spin;
        f.position.z = Math.max(-3, Math.min(2, f.position.z + Math.sin(nowS / 850 + u.phase) * 0.0015));
        if (f.position.y < -camH) {
          f.position.y = camH + Math.random() * 3;
          u.baseX = (Math.random() - 0.5) * (W * SCALE + 10);
        }
      }
      // РџР»Р°РІРЅРѕРµ РјРµСЂС†Р°РЅРёРµ РіРёСЂР»СЏРЅРґ Р±РµР· РЅРѕРІС‹С… РёСЃС‚РѕС‡РЅРёРєРѕРІ СЃРІРµС‚Р° Рё С‚СЏР¶С‘Р»С‹С… РїРѕСЃС‚СЌС„С„РµРєС‚РѕРІ.
      for (const tree of garlandTrees) {
        if (!winterVisible) continue;
        for (const bulb of tree.children) {
          if (bulb.userData && bulb.userData.garlandPhase !== undefined) {
            const wave = 0.55 + 0.45 * Math.sin(nowS / 320 + bulb.userData.garlandPhase);
            bulb.scale.setScalar(0.72 + wave * 0.5);
            bulb.material.opacity = 0.72 + wave * 0.28;
          }
        }
      }
      holidayGift.visible = winterVisible;
      if (winterVisible) {
        holidayGift.rotation.y = Math.sin(nowS / 1600) * 0.12;
        holidayGift.position.y = ground.position.y + 0.08 + Math.sin(nowS / 500) * 0.07;
        holidayGift.userData.aura.rotation.z = nowS / 1500;
        holidayGift.userData.aura.material.opacity = 0.3 + (Math.sin(nowS / 420) + 1) * 0.2;
      }
      garlandTrees.forEach((tree) => {
        tree.visible = winterVisible;
        tree.rotation.z = Math.sin(nowS / 1400 + tree.userData.swayPhase) * 0.035;
        const treeStar = tree.children.find((child) => child.geometry && child.geometry.type === "OctahedronGeometry");
        if (treeStar) treeStar.rotation.y = nowS / 900;
      });
      if (activeStage !== "winter") animateStageDecorations(nowS);
    }

// player mesh
    if (!introCinematic) {
      player.mesh.position.set(screenToWorldX(player.x), screenToWorldY(player.y), 0);
      player.mesh.scale.setScalar(spaceMode ? 0.6 : 1);
    }
// РІРёР·СѓР°Р»СЊРЅС‹Р№ РѕСЂРµРѕР» СѓСЃРёР»РµРЅРЅРѕРіРѕ РїР°СЂР° (С‡С‚РѕР±С‹ РёРіСЂРѕРє РІРёРґРµР» Р°РєС‚РёРІРЅС‹Р№ Р±Р°С„С„, Р° РЅРµ С‚РѕР»СЊРєРѕ С†РёС„СЂСѓ РІ HUD)
{
  let aura = player.mesh.userData.buffAura;
  if (buffUntil > performance.now()) {
    if (!aura || !aura.parent) {
      aura = new THREE.Mesh(
        new THREE.SphereGeometry(2.4, 18, 14),
        new THREE.MeshBasicMaterial({ color: 0x66ffcc, transparent: true, opacity: 0.14, side: THREE.BackSide, depthWrite: false }),
      );
      player.mesh.add(aura);
      player.mesh.userData.buffAura = aura;
    }
    aura.visible = true;
    const pulse = 1 + Math.sin(performance.now() / 180) * 0.08;
    aura.scale.setScalar(pulse);
    aura.material.opacity = 0.12 + Math.sin(performance.now() / 250) * 0.05;
  } else if (aura) aura.visible = false;
}
  const _sp = player.mesh.userData.speech;
  if (player.mesh.userData.mouth && (!_sp || !_sp.active)) player.mesh.userData.mouth.scale.set(1, 0.2, 1);
  if (_sp) {
    const _now = performance.now();
    if (!_sp.active && _now >= _sp.nextTime) { _sp.active = true; _sp.text = _sp.phrases[Math.floor(Math.random() * _sp.phrases.length)]; _sp.index = 0; _sp.timer = _now; _sp.sprite.visible = true; if (player.mesh.userData.mouth) player.mesh.userData.mouth.scale.set(1, 1, 1); }
    if (_sp.active) {
      const _el = _now - _sp.timer;
      const _chars = Math.min(_sp.text.length, Math.floor(_el / 45));
      if (player.mesh.userData.mouth) player.mesh.userData.mouth.scale.set(1, 0.3 + Math.abs(Math.sin(_now * 0.015)) * 0.9, 1);
      if (_chars !== _sp.index) {
        _sp.index = _chars;
        const _ctx = _sp.ctx;
        _ctx.clearRect(0, 0, _sp.canvas.width, _sp.canvas.height);
        _ctx.fillStyle = "rgba(0,0,0,0.65)";
        _ctx.fillRect(0, 0, _sp.canvas.width, _sp.canvas.height);
        _ctx.font = "bold 36px sans-serif";
        _ctx.fillStyle = "#fff";
        _ctx.textAlign = "center";
        _ctx.textBaseline = "middle";
        _ctx.fillText(_sp.text.substring(0, _sp.index), _sp.canvas.width / 2, _sp.canvas.height / 2);
        _sp.tex.needsUpdate = true;
      }
      if (_sp.index >= _sp.text.length && _el > _sp.text.length * 45 + 2200) { _sp.active = false; _sp.sprite.visible = false; _sp.nextTime = _now + 3500 + Math.random() * 4000; if (player.mesh.userData.mouth) player.mesh.userData.mouth.scale.set(1, 0.2, 1); }
    }
  }

  if (player.mesh.userData.eyes) {
    const et = performance.now() / 1000;
    const eyes = player.mesh.userData.eyes;
    eyes[0].position.x = -0.35 + Math.sin(et * 2) * 0.03;
    eyes[0].position.y = 0.7 + Math.cos(et * 1.5) * 0.02;
    eyes[1].position.x = 0.35 + Math.sin(et * 2 + 1) * 0.03;
    eyes[1].position.y = 0.7 + Math.cos(et * 1.5 + 1) * 0.02;
  }

playerLight.position.set(screenToWorldX(player.x), screenToWorldY(player.y), 2);

// house transparency when player is behind
const pwx = screenToWorldX(player.x);
for (const h of houses) {
  const hx = h.position.x;
  const hz = h.position.z;
  const dx = Math.abs(hx - pwx);
  const occludes = hz > 0 && dx < 6.5;
  h.traverse((o) => {
    if (o.isMesh && o.material) {
      const m = o.material;
      if (occludes) {
        m.transparent = true;
        m.opacity = 0.3;
        if (m.color) m.color.setHex(0x7798ad);
        if (m.emissive) m.emissive.setHex(0x365568);
      } else {
        m.transparent = m._origTransparent;
        m.opacity = m._origOpacity;
        if (m.color && m._origColor) m.color.copy(m._origColor);
        if (m.emissive && m._origEmissive) m.emissive.copy(m._origEmissive);
      }
    }
  });
}

     // buff/freeze timer display
     const nowT = performance.now();
     if (nowT < freezeUntil) {
       const rem = Math.ceil((freezeUntil - nowT) / 1000);
       upgradeLine.textContent = `Р—Р°РјРѕСЂРѕР·РєР°: ${rem}СЃ вќ„пёЏ`;
     } else if (nowT < buffUntil) {
       const rem = Math.ceil((buffUntil - nowT) / 1000);
       upgradeLine.textContent = `РЈР»СѓС‡С€РµРЅРёСЏ: РЈСЃРёР»РµРЅРЅС‹Р№ РїР°СЂ (${rem}СЃ)`;
     } else {
       upgradeLine.textContent = "РЈР»СѓС‡С€РµРЅРёСЏ: РЅРµС‚";
     }
  }

  // ================= РЎРЈРќР”РЈРљ РЈР›РЈР§РЁР•РќРР™ (35+ СѓСЂРѕРІРµРЅСЊ) =================
  function makeChest() {
    // Р РµР°Р»РёСЃС‚РёС‡РЅС‹Р№ СЃСѓРЅРґСѓРє: РґРµСЂРµРІСЏРЅРЅС‹Р№ РєРѕСЂРїСѓСЃ СЃ РјРµС‚Р°Р»Р»РёС‡РµСЃРєРѕР№ РѕРєРѕРІРєРѕР№, РїРѕР»СѓРєСЂСѓРіР»Р°СЏ РєСЂС‹С€РєР°,
    // РїРµС‚Р»Рё, Р·Р°РјРѕРє СЃ РєР»СЋС‡РµРІРѕР№ СЃРєРІР°Р¶РёРЅРѕР№, Р·РѕР»РѕС‚РѕРµ СЃРІРµС‡РµРЅРёРµ РёР· С‰РµР»Рё
    const g = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x6a4423, roughness: 0.8, metalness: 0.05 });
    const woodDarkMat = new THREE.MeshStandardMaterial({ color: 0x54341a, roughness: 0.85, metalness: 0.05 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x8a8a92, metalness: 0.9, roughness: 0.3 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xffd700, metalness: 1.0, roughness: 0.25, emissive: 0xaa8800, emissiveIntensity: 0.35 });

    // РєРѕСЂРїСѓСЃ: РґРµСЂРµРІСЏРЅРЅС‹Р№ Р±РѕРєСЃ РёР· РґРѕСЃРѕРє
    const bodyBox = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.85, 1.0), woodMat);
    bodyBox.position.y = 0.43; bodyBox.castShadow = true; bodyBox.receiveShadow = true; g.add(bodyBox);
    // РґРѕСЃРєРё: С‚РѕРЅРєРёРµ С‚С‘РјРЅС‹Рµ РїРѕР»РѕСЃС‹ РЅР° РєРѕСЂРїСѓСЃРµ
    for (let i = 0; i < 3; i++) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.03, 1.02), woodDarkMat);
      plank.position.y = 0.15 + i * 0.28; g.add(plank);
    }
    // РѕРєРѕРІРєР°: РјРµС‚Р°Р»Р»РёС‡РµСЃРєРёРµ СѓРіРѕР»РєРё РїРѕ РІРµСЂС‚РёРєР°Р»СЊРЅС‹Рј СЂС‘Р±СЂР°Рј Рё РЅРёР·/РІРµСЂС…
    const bandMat = metalMat;
    for (const sx of [-0.81, 0.81]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.9, 1.04), bandMat);
      band.position.set(sx, 0.44, 0); g.add(band);
    }
    const bandTop = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.08, 1.04), bandMat);
    bandTop.position.y = 0.86; g.add(bandTop);
    const bandBottom = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.08, 1.04), bandMat);
    bandBottom.position.y = 0.02; g.add(bandBottom);

    // РџРћР›РЈРљР РЈР“Р›РђРЇ РљР Р«РЁРљРђ: РїРѕР»СѓРєСЂСѓРі РІС‹РґР°РІР»РµРЅ РІРґРѕР»СЊ Z вЂ” СЂРѕРІРЅР°СЏ СЃРёРјРјРµС‚СЂРёС‡РЅР°СЏ С„РѕСЂРјР°
    const lidShape = new THREE.Shape();
    lidShape.absarc(0, 0, 0.8, 0, Math.PI, false);
    lidShape.closePath();
    const lid = new THREE.Mesh(new THREE.ExtrudeGeometry(lidShape, { depth: 1.0, bevelEnabled: false }), woodMat);
    lid.position.set(0, 0.85, -0.5); lid.castShadow = true; g.add(lid);
    // РѕРєРѕРІРєР° РєСЂС‹С€РєРё вЂ” РґРІР° РјРµС‚Р°Р»Р»РёС‡РµСЃРєРёС… РїРѕР»СѓРєРѕР»СЊС†Р° РІ РїР»РѕСЃРєРѕСЃС‚Рё СЃРµС‡РµРЅРёСЏ
    for (const lz of [-0.45, 0.45]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.045, 8, 24, Math.PI), bandMat);
      ring.position.set(0, 0.85, lz); g.add(ring);
    }

    // РџР•РўР›Р СЃР·Р°РґРё
    for (const hz of [-0.35, 0.35]) {
      const hinge = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.18), bandMat);
      hinge.position.set(0, 0.78, hz); g.add(hinge);
    }
    // Р—РђРњРћРљ: Р·РѕР»РѕС‚Р°СЏ РїР»Р°СЃС‚РёРЅР° СЃРїРµСЂРµРґРё СЃ РєР»СЋС‡РµРІРѕР№ СЃРєРІР°Р¶РёРЅРѕР№
    const lockPlate = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.36, 0.06), goldMat);
    lockPlate.position.set(0, 0.82, 0.53); g.add(lockPlate);
    const keyhole = new THREE.Mesh(new THREE.CircleGeometry(0.05, 12), new THREE.MeshStandardMaterial({ color: 0x1a1208, roughness: 0.9 }));
    keyhole.position.set(0, 0.84, 0.565); g.add(keyhole);
    const keyholeTail = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.09, 0.01), new THREE.MeshStandardMaterial({ color: 0x1a1208, roughness: 0.9 }));
    keyholeTail.position.set(0, 0.79, 0.565); g.add(keyholeTail);

    // СЃРІРµС‡РµРЅРёРµ РёР·-РїРѕРґ РєСЂС‹С€РєРё (С‰РµР»СЊ РјРµР¶РґСѓ РєСЂС‹С€РєРѕР№ Рё РєРѕСЂРїСѓСЃРѕРј)
    const glow = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 0.9),
      new THREE.MeshStandardMaterial({ color: 0xffd700, emissive: 0xffd700, emissiveIntensity: 2.0 }));
    glow.position.y = 0.92; g.add(glow);
    // Р·РѕР»РѕС‚С‹Рµ Р»СѓС‡Рё-С‡Р°СЃС‚РёС†С‹ РЅР°Рґ СЃСѓРЅРґСѓРєРѕРј
    const sparkle = new THREE.Mesh(new THREE.OctahedronGeometry(0.09), goldMat);
    sparkle.position.y = 1.95; g.add(sparkle);
    g.userData.chestSparkle = sparkle;
    return g;
  }
  function spawnChest() {
    const g = makeChest();
    const glow = g.userData.chestSparkle;
    g.position.set(0, screenToWorldY(H / 2) + 4, 2);
    scene.add(g);
    chest = { mesh: g, glow };
    chestTakenThisRun = true; // РѕРґРёРЅ СЃСѓРЅРґСѓРє Р·Р° Р·Р°Р±РµРі
    state = "chest"; // РџРђРЈР—Рђ
    showChestChoice();
    beep(700, 0.3, "triangle", 0.1);
  }

  function showChestChoice() {
    overlay.classList.remove("hidden");
    overlayInner.innerHTML = "";
    const h1 = document.createElement("h1");
    h1.textContent = "рџЋЃ РЎСѓРЅРґСѓРє СѓР»СѓС‡С€РµРЅРёР№!";
    overlayInner.appendChild(h1);
    const p = document.createElement("p");
    p.textContent = "Р’С‹Р±РµСЂРё РћР”РРќ РїСЂРµРґРјРµС‚ вЂ” РѕРЅ Р±СѓРґРµС‚ СЂР°Р±РѕС‚Р°С‚СЊ РќРђР’РЎР•Р“Р”Рђ:";
    overlayInner.appendChild(p);
    const allOptions = [
      { key: "lives", title: "вќ¤пёЏ 4 Р¶РёР·РЅРё РЅР°РІСЃРµРіРґР°", desc: "Р‘Р°Р·РѕРІРѕРµ Р·РґРѕСЂРѕРІСЊРµ СѓРІРµР»РёС‡РµРЅРѕ РґРѕ 4" },
      { key: "bullets", title: "рџ”« +2 РїСѓР»Рё Рє Р·Р°Р»РїСѓ", desc: "Р’С‹СЃС‚СЂРµР» СЂР°СЃСЃС‹РїР°РµС‚СЃСЏ РЅР° 5 РїСѓР»СЊ РІРјРµСЃС‚Рѕ 3" },
      { key: "score", title: "рџ’° 20 РѕС‡РєРѕРІ Р·Р° РјРѕРЅСЃС‚СЂР°", desc: "РќРћ: РјРѕРЅСЃС‚СЂС‹ РѕС‚РЅРёРјР°СЋС‚ СЃСЂР°Р·Сѓ 2 Р¶РёР·РЅРё!" },
    ];
    // РІ СЃСѓРЅРґСѓРєРµ С‚РѕР»СЊРєРѕ РїСЂРµРґРјРµС‚С‹, РєРѕС‚РѕСЂС‹С… РµС‰С‘ РќР•Рў РІ СЂСЋРєР·Р°РєРµ вЂ” РїСЂРѕС€Р»С‹Рµ РёСЃС‡РµР·Р°СЋС‚ РЅР°РІСЃРµРіРґР°
    const options = allOptions.filter((o) => !_permPerks.includes(o.key));
    if (!options.length) {
      const all = document.createElement("p");
      all.textContent = "Р’СЃРµ РїСЂРµРґРјРµС‚С‹ СѓР¶Рµ СЃРѕР±СЂР°РЅС‹! рџЋ‰";
      all.style.color = "#ffd700";
      overlayInner.appendChild(all);
      const btn = document.createElement("button");
      btn.textContent = "РџСЂРѕРґРѕР»Р¶РёС‚СЊ";
      btn.onclick = (e) => {
        e.stopPropagation();
        if (chest) { scene.remove(chest.mesh); chest = null; }
        overlay.classList.add("hidden");
        overlayInner.innerHTML = "";
        state = "playing";
      };
      overlayInner.appendChild(btn);
      return;
    }
    for (const o of options) {
      const btn = document.createElement("button");
      btn.textContent = o.title;
      btn.style.cssText = "display:block;width:100%;margin:8px 0;padding:12px;border-radius:10px;border:2px solid #ff7a18;background:#1a1a2a;color:#fff;font-weight:700;cursor:pointer;font-size:16px;";
      const desc = document.createElement("div");
      desc.textContent = o.desc;
      desc.style.cssText = "font-size:12px;color:#999;font-weight:400;margin-top:4px;";
      btn.appendChild(desc);
      btn.onclick = (e) => {
        e.stopPropagation();
        chooseChestPerk(o.key);
      };
      overlayInner.appendChild(btn);
    }
  }

  function chooseChestPerk(key) {
    let perms = [];
    try { perms = JSON.parse(safeStorage.getItem("szh_perm_perks") || "[]"); } catch (e) {}
    if (!perms.includes(key)) perms.push(key); // С‚РѕР»СЊРєРѕ 1 РїСЂРµРґРјРµС‚ Р·Р° СЂР°Р·
    safeStorage.setItem("szh_perm_perks", JSON.stringify(perms));
    _permPerks = perms;
    perks = perms.slice(0, 3);
    extraLives = perks.includes("lives") ? 1 : 0;
    bulletSpread = perks.includes("bullets") ? 1 : 0;
    scoreBoost = perks.includes("score");
    if (key === "lives") lives = 3 + extraLives;
    if (chest) { scene.remove(chest.mesh); chest = null; }
    overlay.classList.add("hidden");
    overlayInner.innerHTML = "";
    state = "playing";
    upgradeLine.textContent = "Р СЋРєР·Р°Рє: " + perks.length + "/3 вЂ” " + key;
    beep(880, 0.2, "triangle", 0.1);
  }

  // ================= РЈР РћР’Р•РќР¬: Р—РћР›РћРўРћР• РџРћР›Р• =================
  function enterFieldMode() {
    setActiveStage("field");
    stageAmbientRef.current = 0.6;
    stageHemiRef.current = 0.5;
    applyLevelAtmosphere(level);
    cityMode = true;
    groundDecor.forEach((o) => { o.visible = false; });
    scene.children.forEach((o) => { if (o.userData && o.userData.backgroundDecor) o.visible = false; });
    scene.children.forEach((o) => { if (o.userData && (o.userData.planetDecor || o.userData.spaceDecor)) o.visible = false; });
    if (player && player.mesh) scene.remove(player.mesh);
    player.mesh = makePlayer();
    player.mesh.visible = true;
    player.mesh.scale.setScalar(1);
    spaceMode = false;
    scene.fog.color.set(0x3a2e10);
    scene.fog.near = 60;
    scene.fog.far = 380;
    sky.material.color.set(0x8b7d4a);
    ambient.intensity = stageAmbientRef.current = 0.6;
    ambient.color.set(0xe8d88a);
    hemi.intensity = stageHemiRef.current = 0.5;
    dir.color.set(0xf5e78a);
    dir.intensity = 0.8;
    upgradeLine.textContent = "Р—РѕР»РѕС‚РѕРµ РїРѕР»Рµ: РїСѓС‚СЊ Рє Р·Р°РјРєСѓ! рџЊѕ";

    // Р—РµРјР»СЏ: Р·РѕР»РѕС‚РѕРµ РїС€РµРЅРёС‡РЅРѕРµ РїРѕР»Рµ
    // РґРµРєРѕСЂР°С†РёРё РЅР°СЂРёСЃРѕРІР°РЅС‹ РІ backgrounds.js
  }

  function makePedestrian(shirtColor) {
    // Р РµР°Р»РёСЃС‚РёС‡РЅС‹Р№ РїСЂРѕС…РѕР¶РёР№: С€Р°СЂРЅРёСЂРЅС‹Рµ РєРѕРЅРµС‡РЅРѕСЃС‚Рё, РіРѕР»РѕРІР° СЃ Р»РёС†РѕРј, РєСѓСЂС‚РєР° Рё С€С‚Р°РЅС‹
    const g = new THREE.Group();
    const skin = new THREE.MeshStandardMaterial({ color: 0xeecfae, roughness: 0.55 });
    const shirt = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.45, 6, 16), new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.85 }));
    shirt.scale.set(1.15, 1, 0.8); shirt.position.y = 1.15; shirt.castShadow = true; g.add(shirt);
    // РєСѓСЂС‚РєР° вЂ” РЅРёР¶РЅСЏСЏ С‡Р°СЃС‚СЊ С‚РѕСЂСЃР°, С‡СѓС‚СЊ С€РёСЂРµ
    const jacket = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.24, 0.35, 14), new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.9 }));
    jacket.position.y = 0.95; jacket.castShadow = true; g.add(jacket);
    const pants = new THREE.MeshStandardMaterial({ color: 0x2a3040, roughness: 0.95 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: 0x14110e, roughness: 0.6 });
    for (const lx of [-0.11, 0.11]) {
      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.3, 4, 10), pants);
      thigh.position.set(lx, 0.62, 0); thigh.castShadow = true; g.add(thigh);
      const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.3, 4, 10), pants);
      shin.position.set(lx, 0.25, 0); g.add(shin);
      const shoe = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), shoeMat);
      shoe.scale.set(1, 0.55, 1.5); shoe.position.set(lx, 0.04, 0.04); g.add(shoe);
    }
    for (const ax of [-0.27, 0.27]) {
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.42, 4, 10), new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.85 }));
      arm.position.set(ax, 1.1, 0); arm.rotation.z = ax > 0 ? -0.12 : 0.12; arm.castShadow = true; g.add(arm);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), skin);
      hand.position.set(ax * 1.12, 0.82, 0); g.add(hand);
    }
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.09, 10), skin);
    neck.position.y = 1.49; g.add(neck);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 24, 20), skin);
    head.scale.set(0.92, 1.1, 0.98); head.position.y = 1.68; head.castShadow = true; g.add(head);
    // РІРѕР»РѕСЃС‹: РїРѕР»СѓСЃС„РµСЂР° + РєРѕСЂРѕС‚РєР°СЏ С‡С‘Р»РєР°
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2e2018, roughness: 0.95 }));
    hair.position.y = 1.72; hair.scale.set(1.02, 1, 1.02); g.add(hair);
    const fringe = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 8, 0, Math.PI, Math.PI * 0.25, Math.PI * 0.3), new THREE.MeshStandardMaterial({ color: 0x2e2018, roughness: 0.95 }));
    fringe.position.y = 1.7; fringe.rotation.z = Math.PI; g.add(fringe);
    // РЅРѕСЃ, РіР»Р°Р·Р° СЃ Р±Р»РёРєРѕРј, СЂРѕС‚
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.06, 8), skin);
    nose.rotation.x = Math.PI / 2; nose.position.set(0, 1.67, 0.185); g.add(nose);
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x241a12, roughness: 0.3 });
    for (const ex of [-0.07, 0.07]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), eyeMat);
      eye.position.set(ex, 1.72, 0.16); g.add(eye);
    }
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.014, 0.02), new THREE.MeshStandardMaterial({ color: 0x9a5a4a, roughness: 0.6 }));
    mouth.position.set(0, 1.61, 0.17); g.add(mouth);
    return g;
  }

  function updateCity(frameScale) {
    for (const c of cityCars) {
      c.mesh.position.z += c.dir * c.speed * frameScale;
      c.mesh.position.x = (c.dir > 0 ? -4.5 : 4.5) + Math.sin(performance.now() / 740 + c.mesh.position.z * 0.025) * 0.32;
      c.mesh.rotation.z = Math.sin(performance.now() / 420 + c.mesh.position.z * 0.04) * 0.018;
      const headlightPulse = 0.8 + (Math.sin(performance.now() / 120 + c.mesh.position.z) + 1) * 0.35;
      c.mesh.children.forEach((part) => {
        if (part.material && part.material.emissive && part.material.color.getHex() === 0xffffcc) {
          part.material.emissiveIntensity = headlightPulse;
        }
      });
      if (c.mesh.position.z > 100) c.mesh.position.z = -160;
      if (c.mesh.position.z < -160) c.mesh.position.z = 100;
    }
    for (const signal of citySignalLights) {
      const pulse = 0.48 + (Math.sin(performance.now() / 280 + signal.phase) + 1) * 0.26;
      for (const windowMesh of signal.windows) {
        windowMesh.material.opacity = pulse;
        windowMesh.scale.y = 0.96 + pulse * 0.08;
      }
    }
    for (const p of cityPedestrians) {
      if (!p.alive) continue;
      p.x += p.vx * frameScale;
      p.z += p.vz * frameScale;
      if (Math.abs(p.x) > 15) p.vx *= -1;
      if (p.z > 30 || p.z < -100) p.vz *= -1;
      p.mesh.position.set(p.x, ground.position.y + 0.1 + Math.max(0, Math.sin(performance.now() / 125 + p.phase) * 0.045), p.z);
      p.mesh.rotation.y = Math.atan2(p.vx, p.vz);
      p.mesh.rotation.z = Math.sin(performance.now() / 250 + p.phase) * 0.025;
    }
  }

  function showKillPhrase(x, y) {
    let phrase = killPhrases[Math.floor(Math.random() * killPhrases.length)];
    while (phrase === lastPhrase && killPhrases.length > 1) phrase = killPhrases[Math.floor(Math.random() * killPhrases.length)];
    lastPhrase = phrase;
    const c = document.createElement("canvas");
    c.width = 1024; c.height = 128;
    const cx = c.getContext("2d");
    cx.fillStyle = "rgba(0,0,0,0.75)";
    cx.fillRect(0, 0, 1024, 128);
    cx.font = "bold 44px sans-serif";
    cx.fillStyle = "#ff4455";
    cx.textAlign = "center";
    cx.textBaseline = "middle";
    cx.fillText(phrase, 512, 64);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false }));
    sp.scale.set(9, 1.15, 1);
    sp.position.set(screenToWorldX(x), screenToWorldY(y), 3);
    scene.add(sp);
    setTimeout(() => scene.remove(sp), 2500);
    beep(200, 0.25, "sawtooth", 0.12);
  }

  function gameOver() {
    if (state === "gameover") return;
    state = "gameover";
    keys.left = false;
    keys.right = false;
    mouseX = null;
    submitScore();
    overlay.classList.remove("hidden");
    overlayInner.innerHTML = "";
    const h1 = document.createElement("h1");
    h1.textContent = "РРіСЂР° РѕРєРѕРЅС‡РµРЅР°";
    overlayInner.appendChild(h1);
    const p = document.createElement("p");
    p.textContent = `Р’Р°С€ СЃС‡С‘С‚: ${score}. Р РµРєРѕСЂРґ: ${best}.`;
    overlayInner.appendChild(p);
    const btn = document.createElement("button");
    btn.textContent = "РРіСЂР°С‚СЊ СЃРЅРѕРІР°";
    btn.onclick = (e) => {
      e.stopPropagation();
      startGame();
    };
    overlayInner.appendChild(btn);
    const lbTitle = document.createElement("h3");
    lbTitle.textContent = "РўР°Р±Р»РёС†Р° СЂРµРєРѕСЂРґРѕРІ";
    lbTitle.style.color = "#ff7a18";
    overlayInner.appendChild(lbTitle);
    const lb = document.createElement("div");
    lb.id = "leaderboard";
    overlayInner.appendChild(lb);
    renderLeaderboard();
  }

  function makeMeteorite() {
    // Р РµР°Р»РёСЃС‚РёС‡РЅС‹Р№ РјРµС‚РµРѕСЂРёС‚: РЅРµСЂРѕРІРЅС‹Р№ РѕРїР»Р°РІР»РµРЅРЅС‹Р№ РєР°РјРµРЅСЊ, РєСЂР°С‚РµСЂС‹, С‚Р»РµСЋС‰РёРµ С‚СЂРµС‰РёРЅС‹
    const g = new THREE.Group();
    const rock = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.95, 2),
      new THREE.MeshStandardMaterial({ color: 0x4a3a30, roughness: 0.95, metalness: 0.05, flatShading: true })
    );
    // РЅРµСЂРѕРІРЅРѕСЃС‚СЊ: СЃР»СѓС‡Р°Р№РЅС‹Рµ СЃРјРµС‰РµРЅРёСЏ РІРµСЂС€РёРЅ (РѕР±С‚РµРєР°РµРјС‹Р№ РЅРµСЂРѕРІРЅС‹Р№ РєР°РјРµРЅСЊ)
    const pos = rock.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const n = 1 + (Math.sin(i * 12.9898) * 0.5 + 0.5) * 0.28;
      pos.setXYZ(i, pos.getX(i) * n, pos.getY(i) * n * 0.85, pos.getZ(i) * n);
    }
    pos.needsUpdate = true;
    rock.geometry.computeVertexNormals();
    rock.castShadow = true;
    g.add(rock);
    // РєСЂР°С‚РµСЂС‹ (С‚С‘РјРЅС‹Рµ РІРґР°РІР»РµРЅРЅРѕСЃС‚Рё)
    const craterMat = new THREE.MeshStandardMaterial({ color: 0x2e241d, roughness: 1.0 });
    for (let i = 0; i < 4; i++) {
      const a = i * 1.7, el = 0.5 + (i % 2) * 0.6;
      const crater = new THREE.Mesh(new THREE.SphereGeometry(0.16 + (i % 2) * 0.08, 10, 8), craterMat);
      crater.position.set(Math.cos(a) * 0.8 * el, Math.sin(el * 2) * 0.5, Math.sin(a) * 0.8 * el);
      crater.scale.set(1, 0.35, 1);
      g.add(crater);
    }
    // С‚Р»РµСЋС‰РёРµ С‚СЂРµС‰РёРЅС‹: РјР°Р»РµРЅСЊРєРёРµ СЃРІРµС‚СЏС‰РёРµСЃСЏ РїРѕР»РѕСЃС‹ РЅР° РїРѕРІРµСЂС…РЅРѕСЃС‚Рё
    const lavaMat = new THREE.MeshStandardMaterial({ color: 0xff5a00, emissive: 0xff4400, emissiveIntensity: 2.2, roughness: 0.7 });
    for (let i = 0; i < 5; i++) {
      const a = i * 1.25;
      const crack = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.35 + Math.random() * 0.25, 3, 6), lavaMat);
      crack.position.set(Math.cos(a) * 0.75, (Math.random() - 0.5) * 0.7, Math.sin(a) * 0.75);
      crack.rotation.set(Math.random() * 2, a, Math.random() * 2);
      g.add(crack);
    }
    // Р¶Р°СЂ-РѕСЂРµРѕР» РІРѕРєСЂСѓРі (СЃР»Р°Р±РѕРµ СЃРІРµС‡РµРЅРёРµ, Р° РЅРµ С€Р°СЂ)
    const glow = new THREE.Mesh(new THREE.SphereGeometry(1.35, 16, 16), new THREE.MeshBasicMaterial({ color: 0xff5500, transparent: true, opacity: 0.10, side: THREE.BackSide }));
    g.add(glow);
    scene.add(g);
    return g;
  }
  function makeSlime() {
    // Р РµР°Р»РёСЃС‚РёС‡РЅР°СЏ СЃР»РёР·СЊ: РїРѕР»СѓРїСЂРѕР·СЂР°С‡РЅРѕРµ Р¶РµР»РµРѕР±СЂР°Р·РЅРѕРµ С‚РµР»Рѕ СЃ РІРЅСѓС‚СЂРµРЅРЅРёРј СЏРґСЂРѕРј,
    // РєР°РїР»Рё РїРѕ РєСЂР°СЋ, РІР»Р°Р¶РЅС‹Р№ Р±Р»РµСЃРє, РіР»Р°Р·Р° РІРЅСѓС‚СЂРё С‚РµР»Р°
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x2fbf62, emissive: 0x0d5c2a, emissiveIntensity: 0.45,
      roughness: 0.08, metalness: 0.0, transparent: true, opacity: 0.72,
    });
    const blob = new THREE.Mesh(new THREE.SphereGeometry(0.92, 16, 12), bodyMat);
    blob.scale.set(1, 0.68, 1); blob.castShadow = true; g.add(blob);
    // В«РїСѓР·РёРєРѕВ» вЂ” СѓРїСЂРѕС‰С‘РЅРЅР°СЏ РЅРёР¶РЅСЏСЏ С‡Р°СЃС‚СЊ, С‡С‚РѕР±С‹ СЃРёРґРµР»Рѕ РЅР° Р·РµРјР»Рµ
    const baseBlob = new THREE.Mesh(new THREE.SphereGeometry(0.85, 14, 10), bodyMat);
    baseBlob.scale.set(1.05, 0.35, 1.05); baseBlob.position.y = -0.35; g.add(baseBlob);
    // РІРЅСѓС‚СЂРµРЅРЅРµРµ СЏРґСЂРѕ (РєР°Рє Сѓ СЂРµР°Р»СЊРЅРѕР№ СЃР»РёР·Рё СЃ В«СЃРµСЂРґС†РµРјВ»)
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.35, 12, 10), new THREE.MeshStandardMaterial({ color: 0x8affaa, emissive: 0x44cc66, emissiveIntensity: 1.4, transparent: true, opacity: 0.5, roughness: 0.2 }));
    core.position.y = 0.05; core.scale.set(1, 0.75, 1); g.add(core);
    // РіР»Р°Р·Р°: Р±РµР»РєРё + Р·СЂР°С‡РєРё, С‡СѓС‚СЊ СѓС‚РѕРїР»РµРЅС‹
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf5fff5, roughness: 0.25 });
    const pupilMat = new THREE.MeshStandardMaterial({ color: 0x0a2412, roughness: 0.2 });
    for (const ex of [-0.26, 0.26]) {
      const white = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), whiteMat);
      white.position.set(ex, 0.14, 0.68); g.add(white);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), pupilMat);
      pupil.position.set(ex, 0.14, 0.79); g.add(pupil);
      const shine = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      shine.position.set(ex + 0.03, 0.2, 0.83); g.add(shine);
    }
    // РјР°Р»РµРЅСЊРєРёРµ Р±СѓРіРѕСЂРєРё-Р±Р»РёРєРё РЅР° РїРѕРІРµСЂС…РЅРѕСЃС‚Рё
    const dripMat = bodyMat;
    for (let i = 0; i < 3; i++) {
      const a = i * 2.2;
      const drip = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), dripMat);
      drip.position.set(Math.cos(a) * 0.8, -0.45, Math.sin(a) * 0.8);
      drip.scale.set(1, 0.6, 1); g.add(drip);
    }
    scene.add(g);
    return g;
  }
  function makeSpaceship() {
    // Р РµР°Р»РёСЃС‚РёС‡РЅС‹Р№ С€Р°С‚С‚Р»: РѕР±С‚РµРєР°РµРјС‹Р№ С„СЋР·РµР»СЏР¶, РєР°Р±РёРЅР° СЃРѕ СЃС‚РµРєР»РѕРј, СЃС‚СЂРµР»РѕРІРёРґРЅС‹Рµ РєСЂС‹Р»СЊСЏ,
    // РґРІРёРіР°С‚РµР»Рё-РіРѕРЅРґРѕР»С‹, С€Р°СЃСЃРё, Р·Р°РєР»С‘РїРѕС‡РЅС‹Рµ РїР°РЅРµР»Рё
    const g = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({ color: 0xcfd3d8, metalness: 0.85, roughness: 0.32 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x2b2f36, metalness: 0.7, roughness: 0.45 });
    const accentMat = new THREE.MeshStandardMaterial({ color: 0xff7a18, metalness: 0.4, roughness: 0.4, emissive: 0xff3d00, emissiveIntensity: 0.25 });
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x88ccff, metalness: 0.1, roughness: 0.05, transparent: true, opacity: 0.55, clearcoat: 1.0 });

    // С„СЋР·РµР»СЏР¶: РІС‹С‚СЏРЅСѓС‚РѕРµ РІРµСЂРµС‚РµРЅРѕ
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.75, 3.0, 8, 24), hullMat);
    body.rotation.x = Math.PI / 2; body.scale.set(1, 1, 0.72); body.castShadow = true; g.add(body);
    // Р±СЂСЋС…Рѕ/РїР°РЅРµР»СЊ вЂ” С‚С‘РјРЅР°СЏ РЅРёР¶РЅСЏСЏ С‡Р°СЃС‚СЊ
    const belly = new THREE.Mesh(new THREE.CapsuleGeometry(0.7, 2.8, 6, 16), darkMat);
    belly.rotation.x = Math.PI / 2; belly.scale.set(1, 1, 0.5); belly.position.y = -0.28; g.add(belly);
    // РєР°Р±РёРЅР° СЃРѕ СЃС‚РµРєР»РѕРј (СЃРїРµСЂРµРґРё, +Z)
    const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.52, 20, 16, 0, Math.PI * 2, 0, Math.PI / 2), glassMat);
    cockpit.rotation.x = Math.PI / 2; cockpit.position.set(0, 0.25, 1.35); cockpit.scale.set(1, 1, 1.3); g.add(cockpit);
    const cockpitRim = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.06, 10, 24), darkMat);
    cockpitRim.position.set(0, 0.22, 1.5); cockpitRim.rotation.x = Math.PI / 2 + 0.5; g.add(cockpitRim);
    // РЅРѕСЃРѕРІРѕР№ РєРѕРЅСѓСЃ СЃ Р°РЅС‚РµРЅРЅРѕР№
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.5, 20), accentMat);
    nose.rotation.x = -Math.PI / 2; nose.position.z = 2.5; nose.castShadow = true; g.add(nose);
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.01, 0.5, 6), darkMat);
    antenna.position.set(0, 0.45, 2.2); antenna.rotation.x = -0.5; g.add(antenna);

    // СЃС‚СЂРµР»РѕРІРёРґРЅС‹Рµ РєСЂС‹Р»СЊСЏ (СЃРєРѕС€РµРЅРЅС‹Рµ Р±РѕРєСЃС‹, Р·Р°РєСЂРµРїР»РµРЅС‹ РїРѕРґ СѓРіР»РѕРј)
    function makeWing(side) {
      const pivot = new THREE.Group(); pivot.position.set(side * 0.7, 0, -0.3);
      const shape = new THREE.Shape();
      shape.moveTo(0, 0.55); shape.lineTo(side * 1.5, -0.55); shape.lineTo(side * 1.5, -0.85); shape.lineTo(0, -0.35); shape.closePath();
      const wing = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.09, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.04, bevelSegments: 2 }), hullMat);
      wing.rotation.x = -Math.PI / 2 + 0.08; wing.castShadow = true; pivot.add(wing);
      // Р·Р°РєРѕРЅС†РѕРІРєР°-РѕРіРѕРЅС‘Рє
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshStandardMaterial({ color: 0xff3333, emissive: 0xff2222, emissiveIntensity: 1.5 }));
      tip.position.set(side * 1.45, 0.1, -0.95); pivot.add(tip);
      g.add(pivot);
      return pivot;
    }
    makeWing(-1); makeWing(1);
    // РІРµСЂС‚РёРєР°Р»СЊРЅС‹Р№ РєРёР»СЊ
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0); finShape.lineTo(-0.75, 0); finShape.lineTo(-0.85, 0.85); finShape.lineTo(-0.45, 0.85); finShape.closePath();
    const fin = new THREE.Mesh(new THREE.ExtrudeGeometry(finShape, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.03, bevelSegments: 2 }), accentMat);
    fin.rotation.y = Math.PI / 2; fin.position.set(0.035, 0.35, -1.15); fin.castShadow = true; g.add(fin);

    // РґРІРёРіР°С‚РµР»Рё: РґРІРµ РіРѕРЅРґРѕР»С‹ РїРѕРґ РєСЂС‹Р»СЊСЏРјРё + С†РµРЅС‚СЂР°Р»СЊРЅС‹Р№ Р±Р»РѕРє, СЃРѕРїР»Р° СЃ РІРЅСѓС‚СЂРµРЅРЅРёРј СЃРІРµС‡РµРЅРёРµРј
    const glowInnerMat = new THREE.MeshBasicMaterial({ color: 0x99ddff });
    function makeEngine(x) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 1.3, 16), darkMat);
      pod.rotation.x = Math.PI / 2; pod.position.set(x, -0.25, -1.55); pod.castShadow = true; g.add(pod);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.05, 8, 20), hullMat);
      ring.position.set(x, -0.25, -2.2); g.add(ring);
      const inner = new THREE.Mesh(new THREE.CircleGeometry(0.27, 16), glowInnerMat);
      inner.position.set(x, -0.25, -2.2); g.add(inner);
      const eng = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.9, 12), new THREE.MeshBasicMaterial({ color: 0xff8833, transparent: true, opacity: 0.85 }));
      eng.rotation.x = -Math.PI / 2; eng.position.set(x, -0.25, -2.65); g.add(eng);
      return eng;
    }
    const engL = makeEngine(-0.95), engR = makeEngine(0.95);
    g.userData.engines = [engL, engR];
    // С€Р°СЃСЃРё: С‚СЂРё РѕРїРѕСЂС‹
    const gearMat = darkMat;
    for (const gp of [[-0.55, -0.5, 1.1], [0.55, -0.5, 1.1], [0, -0.5, -1.4]]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.45, 8), gearMat);
      strut.position.set(gp[0], gp[1], gp[2]); g.add(strut);
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.09, 12), gearMat);
      wheel.rotation.z = Math.PI / 2; wheel.position.set(gp[0], gp[1] - 0.24, gp[2]); g.add(wheel);
    }
    g.rotation.x = -Math.PI / 2;
    g.userData.isShip = true;
    scene.add(g);
    return g;
  }
function enterSpaceMode() {
    setActiveStage("space");
    if (spaceCinematicDone && level >= 20 && !planetCinematicDone) {
      if (player && player.mesh) scene.remove(player.mesh);
      const shuttle = makeSpaceship();
      shuttle.scale.setScalar(0.85);
      shuttle.userData.shipFor = "planet";
      spaceship = shuttle;
      player.mesh = makePlayer();
      player.mesh.visible = true;
      player.mesh.position.set(0, 1.4, -8);
      cinematicStarted = true;
      startCinematic("planet");
      return;
    }
    stageAmbientRef.current = 0.15;
    stageHemiRef.current = 0.05;
    applyLevelAtmosphere(level);
    spaceMode = true;
    groundDecor.forEach((o) => { o.visible = false; });
    scene.children.forEach((o) => { if (o.userData && o.userData.backgroundDecor) o.visible = false; });
    scene.children.forEach((o) => { if (o.userData && (o.userData.cityDecor || o.userData.planetDecor)) o.visible = false; });
    if (player && player.mesh) scene.remove(player.mesh);
    const _ship = makeSpaceship(); _ship.scale.setScalar(0.6); player.mesh = _ship; attachSpeech(player.mesh);
    scene.fog.color.set(0x05001a);
    scene.fog.near = 80;
    scene.fog.far = 420;
    sky.material.color.set(0x0a0020);
    starMaterial.color.set(0x99bbff);
    stars.material.opacity = 1.0;
    stars.material.size = 0.35;
    ambient.intensity = stageAmbientRef.current = 0.15;
    ambient.color.set(0x334488);
    hemi.intensity = stageHemiRef.current = 0.05;
    dir.color.set(0xffffff);
    dir.intensity = 0.7;
    upgradeLine.textContent = "РљРѕСЃРјРѕСЃ: РїР»Р°РЅРµС‚С‹, Р°СЃС‚РµСЂРѕРёРґС‹ Рё Р·РІС‘Р·РґС‹! рџљЂ";

    // РґРµРєРѕСЂР°С†РёРё РЅР°СЂРёСЃРѕРІР°РЅС‹ РІ backgrounds.js
  }

function enterPlanetMode() {
    setActiveStage("planet");
    planetSceneObjects = [];
    planetGround = null;
    stageAmbientRef.current = 0.55;
    stageHemiRef.current = 0.45;
    applyLevelAtmosphere(level);
    planetMode = true;
    groundDecor.forEach((o) => { o.visible = false; });
    scene.children.forEach((o) => { if (o.userData && o.userData.backgroundDecor) o.visible = false; });
    scene.children.forEach((o) => { if (o.userData && (o.userData.cityDecor || o.userData.spaceDecor)) o.visible = false; });
    if (player && player.mesh) scene.remove(player.mesh);
    player.mesh = makePlayer();
    player.mesh.visible = true;
    player.mesh.scale.setScalar(1);
    spaceMode = false;
    scene.fog.color.set(0x1a1a3a);
    scene.fog.near = 50;
    scene.fog.far = 360;
    sky.material.color.set(0x0f1a3a);
    ambient.intensity = stageAmbientRef.current = 0.55;
    ambient.color.set(0xddeeff);
    hemi.intensity = stageHemiRef.current = 0.45;
    dir.color.set(0xffffff);
    dir.intensity = 0.6;
    upgradeLine.textContent = "Р—РёРјРЅСЏСЏ РґРµСЂРµРІРЅСЏ: РЎР°РЅС‚С‹ Рё РїРѕРґР°СЂРєРё! вќ„пёЏ";

    // Р—РµРјР»СЏ: Р·Р°СЃРЅРµР¶РµРЅРЅРѕРµ РїРѕР»Рµ
    const snowTex = (() => {
      const c = document.createElement("canvas");
      c.width = 256; c.height = 256;
      const cx = c.getContext("2d");
      cx.fillStyle = "#e8f0ff";
      cx.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 3000; i++) {
        cx.fillStyle = "rgba(255,255,255," + (0.2 + Math.random() * 0.3) + ")";
        cx.fillRect(Math.random() * 256, Math.random() * 256, 2, 3);
      }
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(10, 10);
      return t;
    })();
    const snowGround = new THREE.Mesh(new THREE.PlaneGeometry(400, 400, 32, 32), new THREE.MeshStandardMaterial({ map: snowTex, color: 0xffffff, roughness: 0.9 }));
    snowGround.rotation.x = -Math.PI / 2;
    snowGround.position.y = ground.position.y;
    snowGround.receiveShadow = true;
    snowGround.userData.planetDecor = true;
    scene.add(snowGround);

    // Р”РѕСЂРѕР¶РєР° Рє С†РµРЅС‚СЂСѓ
    const path = new THREE.Mesh(new THREE.PlaneGeometry(12, 420), new THREE.MeshStandardMaterial({ color: 0xcfd8ec, roughness: 0.9 }));
    path.rotation.x = -Math.PI / 2;
    path.position.set(0, ground.position.y + 0.06, -40);
    path.receiveShadow = true;
    path.userData.planetDecor = true;
    scene.add(path);

    // Р•Р»РєРё (InstancedMesh)
    const treeGeo = new THREE.ConeGeometry(1, 2.5, 8);
    const treeMat = new THREE.MeshStandardMaterial({ color: 0x1a5a1a, roughness: 0.9 });
    const trees = new THREE.InstancedMesh(treeGeo, treeMat, 40);
    const tDummy = new THREE.Object3D();
    for (let i = 0; i < 40; i++) {
      const sx = (Math.random() - 0.5) * 140;
      const sz = -30 - Math.random() * 300;
      if (Math.abs(sx) < 14 && sz > -130 && sz < -50) continue;
      tDummy.position.set(sx, ground.position.y + 1.25, sz);
      tDummy.rotation.y = Math.random() * Math.PI * 2;
      const s = 0.8 + Math.random() * 0.7;
      tDummy.scale.set(s, s, s);
      tDummy.updateMatrix();
      trees.setMatrixAt(i, tDummy.matrix);
    }
    trees.userData.planetDecor = true;
    scene.add(trees);

    // Р”РѕРјР° (РєР°Рє РЅР° РєР°СЂС‚РёРЅРєРµ 2)
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x8b7355, roughness: 0.8 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x4a3a2a, roughness: 0.9 });
    const windowMat = new THREE.MeshBasicMaterial({ color: 0xffeb99 });
    const doorMat = new THREE.MeshStandardMaterial({ color: 0x5a2a1a, roughness: 0.7 });
    const houseColors = [0x8b7355, 0x9a8a6a, 0x7a6a55, 0x9a7a5a];
    for (let i = 0; i < 8; i++) {
      const h = new THREE.Group();
      const hc = houseColors[i % houseColors.length];
      const wall = new THREE.Mesh(new THREE.BoxGeometry(8, 5, 6), new THREE.MeshStandardMaterial({ color: hc, roughness: 0.8 }));
      wall.position.y = 2.5;
      wall.castShadow = true;
      h.add(wall);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(5, 4, 4), roofMat);
      roof.position.y = 5.6;
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      h.add(roof);
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2, 0.15), doorMat);
      door.position.set(0, 1.2, 3.06);
      h.add(door);
      const w1 = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), windowMat);
      w1.position.set(-2.6, 3.2, 3.06);
      h.add(w1);
      const w2 = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), windowMat);
      w2.position.set(2.6, 3.2, 3.06);
      h.add(w2);
      h.position.set((Math.random() - 0.5) * 100, ground.position.y + 0.02, -60 - i * 40);
      h.userData.planetDecor = true;
      scene.add(h);
      registerStageAnimation(h, { bobAmount: 0.05, rotationSpeed: 0.005 });
    }

    // Р•Р»РєР° СЃ СѓРєСЂР°С€РµРЅРёСЏРјРё (С†РµРЅС‚СЂ, РєР°Рє РЅР° РєР°СЂС‚РёРЅРєРµ)
    const bigTree = new THREE.Group();
    const bigTreeBody = new THREE.Mesh(new THREE.ConeGeometry(4, 10, 12), new THREE.MeshStandardMaterial({ color: 0x0f4d0f, roughness: 0.9 }));
    bigTreeBody.position.y = 5;
    bigTreeBody.castShadow = true;
    bigTree.add(bigTreeBody);
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.5, 0), new THREE.MeshBasicMaterial({ color: 0xffd700 }));
    star.position.y = 10.2;
    bigTree.add(star);
    bigTree.position.set(0, ground.position.y + 0.02, -90);
    bigTree.userData.planetDecor = true;
    scene.add(bigTree);
    registerStageAnimation(bigTree, { rotationSpeed: 0.01 });

    // РЎРЅРµРіРѕРІРёРє (РєР°Рє РЅР° РєР°СЂС‚РёРЅРєРµ 2)
    const snowman = new THREE.Group();
    const bottom = new THREE.Mesh(new THREE.SphereGeometry(1.4, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }));
    bottom.position.y = 1.4;
    bottom.castShadow = true;
    snowman.add(bottom);
    const mid = new THREE.Mesh(new THREE.SphereGeometry(1.0, 14, 10), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }));
    mid.position.y = 3.0;
    mid.castShadow = true;
    snowman.add(mid);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.6, 12, 10), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }));
    head.position.y = 4.15;
    head.castShadow = true;
    snowman.add(head);
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 0.7, 12), new THREE.MeshStandardMaterial({ color: 0x111111 }));
    hat.position.y = 4.85;
    snowman.add(hat);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.5, 6), new THREE.MeshStandardMaterial({ color: 0xffa500 }));
    nose.position.set(0.25, 4.05, 0.55);
    nose.rotation.x = -0.4;
    snowman.add(nose);
    snowman.position.set(-8, ground.position.y + 0.02, -70);
    snowman.userData.planetDecor = true;
    scene.add(snowman);
    registerStageAnimation(snowman, { bobAmount: 0.15, bobSpeed: 1.2 });

    // РџРѕРґР°СЂРѕРє (СЂРѕР·РѕРІС‹Р№, РєР°Рє РЅР° РєР°СЂС‚РёРЅРєРµ)
    const gift = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 1.2), new THREE.MeshStandardMaterial({ color: 0xff69b4, roughness: 0.4 }));
    box.position.y = 0.6;
    box.castShadow = true;
    gift.add(box);
    const ribbon = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.2, 1.3), new THREE.MeshStandardMaterial({ color: 0xffd700, roughness: 0.2 }));
    ribbon.position.y = 0.6;
    gift.add(ribbon);
    gift.position.set(0, ground.position.y + 0.02, -60);
    gift.userData.planetDecor = true;
    scene.add(gift);
    registerStageAnimation(gift, { bobAmount: 0.25, bobSpeed: 1.5 });

    // Р›СѓРЅР°
    const moon = new THREE.Mesh(new THREE.SphereGeometry(6, 20, 20), new THREE.MeshStandardMaterial({ color: 0xffeaa7, emissive: 0xffdd8a, emissiveIntensity: 0.8 }));
    moon.position.set(40, 35, -60);
    moon.userData.planetDecor = true;
    scene.add(moon);

    addFloatingStageMarker(-12, 4, -80, 0xffeb99, 1.0);
    addFloatingStageMarker(12, 4, -130, 0xffd700, 0.9);
    addFloatingStageMarker(0, 5, -200, 0xff69b4, 1.1);

  }
function enterCityMode() {
    // СѓР±РёСЂР°РµРј РґРµРєРѕСЂР°С†РёРё РїРѕР»СЏ, РёРЅР°С‡Рµ РѕРЅРё РѕСЃС‚Р°СЋС‚СЃСЏ РІРЅСѓС‚СЂРё РіРѕСЂРѕРґР°
    scene.children.slice().forEach((o) => { if (o.userData && o.userData.cityDecor) scene.remove(o); });
    cityDecor = []; cityCars = []; cityPedestrians = [];
    setActiveStage("city");
    stageAmbientRef.current = 0.45;
    stageHemiRef.current = 0.3;
    applyLevelAtmosphere(level);
    cityMode = true;
    groundDecor.forEach((o) => { o.visible = false; });
    scene.children.forEach((o) => { if (o.userData && o.userData.backgroundDecor) o.visible = false; });
    scene.children.forEach((o) => { if (o.userData && (o.userData.planetDecor || o.userData.spaceDecor)) o.visible = false; });
    if (player && player.mesh) scene.remove(player.mesh);
    player.mesh = makePlayer();
    player.mesh.visible = true;
    player.mesh.scale.setScalar(1);
    spaceMode = false;
    scene.fog.color.set(0x2a0a3a);
    scene.fog.near = 50;
    scene.fog.far = 340;
    sky.material.color.set(0x2a0a3a);
    ambient.intensity = stageAmbientRef.current = 0.45;
    ambient.color.set(0x663399);
    hemi.intensity = stageHemiRef.current = 0.3;
    dir.color.set(0xff44cc);
    dir.intensity = 0.6;
    upgradeLine.textContent = "РќРµРѕРЅ-СЃРёС‚Рё: Р±Р°С€РЅРё Рё СЂРµРєР»Р°РјРЅС‹Рµ РѕРіРЅРё! рџЏ™пёЏ";

    // РґРµРєРѕСЂР°С†РёРё РЅР°СЂРёСЃРѕРІР°РЅС‹ РІ backgrounds.js
  }


  // Р¤РёРЅР°Р»РёР·Р°С†РёСЏ РїРµСЂРµС…РѕРґРЅРѕР№ РєР°С‚-СЃС†РµРЅС‹: С‡РёСЃС‚РёРј РґРµРєРѕСЂ СЃС‚Р°СЂРѕРіРѕ РјРёСЂР° Рё РІС…РѕРґРёРј РІ РЅРѕРІС‹Р№ (РІРёРґРµРѕ)
  function finishCinematic(kind) {
    if (!new Set(["space", "planet", "field", "city"]).has(kind)) return;
    const chainToPlanet = false; // РїСЂРё РїСЂС‹Р¶РєРµ С‡РµСЂРµР· СѓСЂРѕРІРЅРё СЃСЂР°Р·Сѓ Р·Р°РїСѓСЃРєР°РµС‚СЃСЏ РїРµСЂРµР»С‘С‚
    if (kind === "planet") {
      planetSceneObjects.filter((object) => !object.userData.planetRoadDetail).forEach((object) => {
        scene.remove(object);
        object.traverse((child) => {
          if (child.geometry) child.geometry.dispose();
          if (child.material) (Array.isArray(child.material) ? child.material : [child.material]).forEach((material) => material.dispose());
        });
      });
      planetSceneObjects = planetSceneObjects.filter((object) => object.userData.planetRoadDetail);
      planetGround = null;
    }
    if (chainToPlanet) {
      scene.children.slice().forEach((object) => {
        if (object.userData && (object.userData.planetDecor || object.userData.castleDetail || object.userData.stageDecoration)) {
          scene.remove(object);
          object.traverse((child) => {
            if (child.geometry) child.geometry.dispose();
            if (child.material) (Array.isArray(child.material) ? child.material : [child.material]).forEach((material) => material.dispose());
          });
        }
      });
      scene.children.slice().forEach((object) => { if (object.userData && object.userData.spaceDecor) scene.remove(object); });
      clearStageAnimations();
      planetSceneObjects = [];
      planetGround = null;
      scene.children.slice().forEach((object) => { if (object.userData && object.userData.isShip) scene.remove(object); });
      spaceship = null;
      spaceCinematicDone = true;
      spaceMode = true;
      planetMode = false;
      cinematic = null;
      cinematicKind = null;
      cinematicStarted = true;
      startCinematic("planet");
      return;
    }
    // С‡РёСЃС‚РёРј РґРµРєРѕСЂ СЃС‚Р°СЂРѕРіРѕ РјРёСЂР° Рё Р’РЎР• РєРѕСЂР°Р±Р»Рё, РџРћРўРћРњ РІС…РѕРґРёРј РІ РЅРѕРІС‹Р№
    scene.children.slice().forEach((o) => {
      if (o.userData && (o.userData.planetDecor || o.userData.castleDetail || o.userData.stageDecoration)) {
        scene.remove(o);
        o.traverse((child) => {
          if (child.geometry) child.geometry.dispose();
          if (child.material) (Array.isArray(child.material) ? child.material : [child.material]).forEach((material) => material.dispose());
        });
      }
    });
    scene.children.slice().forEach((o) => { if (o.userData && o.userData.spaceDecor) scene.remove(o); });
    clearStageAnimations();
    planetSceneObjects = [];
    planetGround = null;
    scene.children.slice().forEach((o) => { if (o.userData && o.userData.isShip) scene.remove(o); }); // С„РёРєСЃ: СѓР±РёСЂР°РµРј СЃС‚Р°СЂС‹Р№ РєРѕСЂР°Р±Р»СЊ
    spaceship = null; // СЃС‚Р°СЂС‹Р№ РєРѕСЂР°Р±Р»СЊ Р±РѕР»СЊС€Рµ РЅРµ В«РІРёСЃРёС‚ РІ С„РѕРЅРµВ»
    if (kind === "planet") { planetCinematicDone = true; spaceCinematicDone = true; enterPlanetMode(); }
     else if (kind === "field") { enterFieldMode(); }
     else if (kind === "city") { cityCinematicDone = true; enterCityMode(); }
     else { spaceCinematicDone = true; enterSpaceMode(); }
    cinematicKind = null;
    cinematic = null;
    cinematicStarted = false;
    hideLoreCaption(); // С‚РµРєСЃС‚ РёСЃС‡РµР·Р°РµС‚ РІРјРµСЃС‚Рµ СЃ РєР°С‚-СЃС†РµРЅРѕР№
    camera.position.set(0, Math.sin((25 * Math.PI) / 180) * baseCameraZ, Math.cos((25 * Math.PI) / 180) * baseCameraZ);
    camera.lookAt(0, 0, 0);
  }

  // РџРµСЂРµС…РѕРґС‹ С‚РѕР»СЊРєРѕ РЅР° СѓСЂРѕРІРЅСЏС… 5 (РєРѕСЃРјРѕСЃ), 20 (РїРѕР»Рµ) Рё 50 (РіРѕСЂРѕРґ).
  function checkStageTransition() {
    if (cinematicStarted || cinematic) return;
    const rank = { space: 1, field: 2, city: 3 }; // СЃС‚Р°СЂС‚РѕРІР°СЏ СЃС†РµРЅР° РІ РєРѕРґРµ РЅР°Р·С‹РІР°РµС‚СЃСЏ "planet"
    const next = level >= 50 ? "city" : level >= 20 ? "planet" : level >= 5 ? "space" : null;
    if (next && rank[next === "planet" ? "field" : next] > (rank[activeStage] || 0)) startCinematic(next); // "planet" = РїРµСЂРµР»С‘С‚ РЅР° РїРѕР»Рµ
  }
  function startCinematic(kind) {
    if (!new Set(["space", "planet", "field", "city"]).has(kind)) return;
    if (cinematic) return;
    cinematicStarted = true; // СЃСЂР°Р·Сѓ, С‡С‚РѕР±С‹ РїРµСЂРµС…РѕРґ РЅРµ Р·Р°РїСѓСЃС‚РёР»СЃСЏ РґРІР°Р¶РґС‹ Р·Р° РІСЂРµРјСЏ Р·Р°С‚РµРјРЅРµРЅРёСЏ
    // вЂ”вЂ” Р—РђРўР•РњРќР•РќРР• Р­РљР РђРќРђ (РїРµСЂРµС…РѕРґ) вЂ”вЂ”
    startFadeTransition(() => {
      const started = startCinematicInner(kind);
      if (!started) {
        cinematicKind = null;
        cinematic = null;
        cinematicStarted = false;
      }
    });
  }
  function startCinematicInner(kind) {
    if (!new Set(["space", "planet", "field", "city"]).has(kind) || cinematic) return false;
    cinematicKind = kind;
    cinematic = { start: performance.now() };
    for (const e of enemies) removeEnemy(e);
    enemies = [];
    for (const b of bonuses) { scene.remove(b.mesh); if (b.label) scene.remove(b.label); }
    bonuses = [];
    for (const s of shots) { scene.remove(s.mesh); }
    shots = [];
    spawnTimer = 1200;
    bonusTimer = 5000;
    cinematicStarted = true;
    upgradeLine.textContent = kind === "planet" ? "РЈСЂРѕРІРµРЅСЊ 20: РЅРѕРІС‹Р№ РјРёСЂ! рџЄђ" : kind === "city" ? "РЈСЂРѕРІРµРЅСЊ 50: РІСЉРµР·Р¶Р°РµРј РІ РіРѕСЂРѕРґ! рџЏ™пёЏ" : "РЈСЂРѕРІРµРЅСЊ 5: Р·Р°РїСѓСЃРє! рџљЂ";
    if (!playCutsceneVideo(kind, () => finishCinematic(kind))) finishCinematic(kind);
    return true;
  }

  // ================= Р—РђРўР•РњРќР•РќРР• Р­РљР РђРќРђ (РїРµСЂРµС…РѕРґ РјРµР¶РґСѓ СЃС†РµРЅР°РјРё) =================
  let fadeEl = null;
  function startFadeTransition(midway, done, totalMs) {
    totalMs = totalMs || 900;
    if (!fadeEl) {
      fadeEl = document.createElement("div");
      fadeEl.id = "fadeOverlay";
      fadeEl.style.cssText = "position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;z-index:900;transition:opacity 0.45s ease;";
      document.body.appendChild(fadeEl);
    }
    // РїСЂРёРЅСѓРґРёС‚РµР»СЊРЅС‹Р№ reflow, С‡С‚РѕР±С‹ transition СЃСЂР°Р±РѕС‚Р°Р»
    void fadeEl.offsetWidth;
    fadeEl.style.opacity = "1";
    setTimeout(() => {
      if (typeof midway === "function") { try { midway(); } catch (e) { console.error(e); } }
      // вЂ” РґРµСЂР¶РёРј С‡СѓС‚СЊ РґРѕР»СЊС€Рµ, РїРѕС‚РѕРј РїР»Р°РІРЅРѕ РѕС‚РєСЂС‹РІР°РµРј
      setTimeout(() => {
        fadeEl.style.opacity = "0";
        if (typeof done === "function") setTimeout(done, 480);
      }, 260);
    }, totalMs);
  }

  // ================= Р›РћР -РўР•РљРЎРў Р’РќРЈРўР Р РљРђРў-РЎР¦Р•РќР« =================
  // РўРµРєСЃС‚ Р¶РёРІС‘С‚ РІРјРµСЃС‚Рµ СЃРѕ СЃС†РµРЅРѕР№: РїРѕСЏРІР»СЏРµС‚СЃСЏ СЃ РЅРµР№ Рё РёСЃС‡РµР·Р°РµС‚ РїСЂРё РµС‘ РєРѕРЅС†Рµ.
  let loreEl = null;
  function ensureLoreEl() {
    if (loreEl) return loreEl;
    loreEl = document.createElement("div");
    loreEl.id = "loreCaption";
    loreEl.style.cssText = "position:fixed;left:50%;bottom:9%;transform:translateX(-50%);max-width:900px;text-align:center;color:#fff;font-size:16px;line-height:1.7;font-weight:600;letter-spacing:0.2px;text-shadow:0 2px 10px #000,0 0 26px rgba(125,211,252,0.5);opacity:0;transition:opacity 0.5s ease;pointer-events:none;z-index:880;padding:14px 20px;background:rgba(0,0,0,0.4);border-top:1px solid rgba(125,211,252,0.35);border-bottom:1px solid rgba(125,211,252,0.35);border-radius:8px;white-space:pre-line;";
    document.body.appendChild(loreEl);
    return loreEl;
  }
  function showLoreCaption(text, ms) {
    const el = ensureLoreEl();
    el.textContent = text;
    void el.offsetWidth;
    el.style.opacity = "1";
    // РµСЃР»Рё Р·Р°РґР°РЅ ms вЂ” Р°РІС‚Рѕ-СЃРєСЂС‹С‚РёРµ (РґР»СЏ РёРіСЂРѕРІС‹С… РјРѕРјРµРЅС‚РѕРІ); РґР»СЏ РєР°С‚-СЃС†РµРЅ СЃРєСЂС‹РІР°РµС‚ hideLoreCaption()
    if (ms) {
      if (loreHideTO) clearTimeout(loreHideTO);
      loreHideTO = setTimeout(() => { el.style.opacity = "0"; }, ms);
    }
  }
  function hideLoreCaption() {
    if (!loreEl) return;
    if (loreHideTO) { clearTimeout(loreHideTO); loreHideTO = null; }
    loreEl.style.opacity = "0";
  }
  let loreHideTO = null;
  // РћС‚Р»Р°РґРѕС‡РЅС‹Рµ РїРµСЂРµС…РѕРґС‹ СЃС†РµРЅ С‡РµСЂРµР· window.__qa РґР»СЏ СЂСѓС‡РЅРѕРіРѕ/Р°РІС‚РѕРјР°С‚РёР·РёСЂРѕРІР°РЅРЅРѕРіРѕ QA.
  window.__qa = {
    enterPlanet: () => enterPlanetMode(),
    enterSpace: () => enterSpaceMode(),
    enterCity: () => enterCityMode(),
    getScore: () => score,
    getMaxScore: () => 6000,
    setScoreForTest: (nextScore) => {
      const numericScore = Number(nextScore);
      if (!Number.isFinite(numericScore) || numericScore < 0 || numericScore > 6000) {
        throw new Error("QA score must be from 0 to 6000");
      }
      score = numericScore;
      level = 1 + Math.floor(score / 180);
      levelEl.textContent = String(level);
      applyLevelAtmosphere(level);
      return { score, level };
    },
    setLevelForTest: (nextLevel) => {
      const target = Math.max(1, Math.floor(Number(nextLevel) || 1));
      if (target >= 20) enterPlanetMode();
      else if (target >= 5) enterSpaceMode();
      level = target;
      levelEl.textContent = String(target);
      state = "playing";
      overlay.classList.add("hidden");
      player.mesh.visible = true;
      player.mesh.position.set(0, ground.position.y + 1.5, 0);
      for (let i = 0; i < 3; i++) spawnEnemy();
      return { stage: activeStage, level: target };
    },
    start: () => {
      tgUser = tgUser || { id: "qa-player", first_name: "QA Player", username: "qa_player" };
      finishIntroCutscene();
      if (cutsceneVideoMode) endCutsceneVideo(true);
      startGame();
      finishIntroCutscene();
      return true;
    },
    startCinematic: (kind) => startCinematic(kind),
    getRuntimeState: () => ({
      stage: activeStage,
      state,
      level,
      score,
      decorations: stageAnimations.length,
      cityDecor: cityDecor.length,
      cityCars: cityCars.length,
      cityPedestrians: cityPedestrians.length,
      cutsceneVideoStarted,
      cutsceneVideoMode,
      cityVisibleDecor: cityDecor.filter((object) => object.parent === scene && object.visible).length,
    }),
    startSpaceCinematic: () => startCinematicInner("space"),
    getStageState: () => ({ stage: activeStage, decorations: stageAnimations.length }),
    setStage: (stage) => {
      if (stage === "winter") resetGame();
      else if (stage === "space") enterSpaceMode();
      else if (stage === "planet") enterPlanetMode();
      else if (stage === "city") enterCityMode();
      else throw new Error(`Unknown stage: ${stage}`);
      return { stage: activeStage, decorations: stageAnimations.length };
    },
    finishCinematic: (stage) => finishCinematic(stage),
    animateStageDecorations,
  };

  function startGame() {
    if (state === "playing" || state === "chest") return;
    ensureAudio();
    if (tgUser) {
      playerName = tgUser.first_name || tgUser.username || playerName || "РРіСЂРѕРє";
    } else {
      playerName = playerName || "РРіСЂРѕРє";
    }
    safeStorage.setItem("szh_name", playerName);
    if (player && player.mesh) scene.remove(player.mesh);
    resetGame();
    state = "playing";
    overlay.classList.add("hidden");
    // вЂ”вЂ” Р’РЎРўРЈРџРРўР•Р›Р¬РќРђРЇ РљРђРў-РЎР¦Р•РќРђ: РІРµР№Рї РІС‹С…РѕРґРёС‚ РёР· РјР°РіР°Р·РёРЅР° Рё Р·Р°РЅРёРјР°РµС‚ РїРѕР·РёС†РёСЋ вЂ”вЂ”
    startIntroCutscene();
  }

  // ================= Р’РЎРўРЈРџРРўР•Р›Р¬РќРђРЇ РљРђРў-РЎР¦Р•РќРђ (СЃС‚Р°СЂС‚ Р·Р°Р±РµРіР°) =================
  let introCinematic = null; // { start }
  let introShop = []; // РѕР±СЉРµРєС‚С‹ РІРёС‚СЂРёРЅ РјР°РіР°Р·РёРЅР° РґР»СЏ СѓР±РѕСЂРєРё РїРѕСЃР»Рµ РєР°С‚-СЃС†РµРЅС‹
  const INTRO_GROUND_Y = -(H / 2) * SCALE - 0.6; // СѓСЂРѕРІРµРЅСЊ Р·РµРјР»Рё РјР°РіР°Р·РёРЅР° (РѕР±С‰РёР№ РґР»СЏ setup Рё update)
  // ================= РљРђРў-РЎР¦Р•РќР« = Р’РР”Р•Рћ (MP4 РёР· /game/cutscenes) =================
  // РљР°С‚-СЃС†РµРЅС‹ СЂРµРЅРґРµСЂСЏС‚СЃСЏ РєР°Рє РІРёРґРµРѕ: РІСЃС‚СѓРїР»РµРЅРёРµ, РІР·Р»С‘С‚, РїРѕР»С‘С‚ Рє РїР»Р°РЅРµС‚Рµ, РќРµРѕРЅ-РЎРёС‚Рё.
  const CUTSCENE_VIDEOS = {
    intro: "cutscenes/cutscene_0_intro.mp4",
    space: "cutscenes/cutscene_5_launch.mp4",
    planet: "cutscenes/cutscene_20_flight.mp4",
    city: "cutscenes/cutscene_50_neon_city.mp4",
  };
  let cutsceneVideoEl = null;
  let cutsceneVideoMode = null; // "intro" | "space" | "planet" | "city" | null
  let cutsceneVideoDone = null; // callback РїРѕСЃР»Рµ РєРѕРЅС†Р° РІРёРґРµРѕ
  let cutsceneVideoStarted = false;

  function ensureCutsceneVideoEl() {
    if (cutsceneVideoEl) return cutsceneVideoEl;
    cutsceneVideoEl = document.createElement("video");
    cutsceneVideoEl.id = "cutsceneVideo";
    cutsceneVideoEl.style.cssText = "position:fixed;inset:0;width:100%;height:100%;object-fit:contain;z-index:870;background:#000;display:none;";
    cutsceneVideoEl.playsInline = true;
    cutsceneVideoEl.muted = false; // Р·РІСѓРє РІРёРґРµРѕ РєР°Рє РІ РєР°С‚-СЃС†РµРЅР°С…
    document.body.appendChild(cutsceneVideoEl);
    return cutsceneVideoEl;
  }

  function playCutsceneVideo(kind, onEnd) {
    const src = CUTSCENE_VIDEOS[kind];
    if (!src) return false;
    try {
      const el = ensureCutsceneVideoEl();
      cutsceneVideoMode = kind;
      cutsceneVideoDone = onEnd || null;
      el.muted = false;
      el.src = src;
      el.style.display = "block";
      el.onended = () => endCutsceneVideo();
      el.onerror = () => endCutsceneVideo();
      const playAttempt = el.play();
      if (playAttempt && typeof playAttempt.then === "function") {
        playAttempt.then(() => {
          if (cutsceneVideoMode === kind) cutsceneVideoStarted = true;
        }).catch((error) => {
          if (cutsceneVideoMode !== kind) return;
          console.warn("Cutscene audio was blocked; retrying muted.", error);
          el.muted = true;
          el.play().then(() => {
            if (cutsceneVideoMode === kind) cutsceneVideoStarted = true;
          }).catch(() => endCutsceneVideo());
        });
      } else {
        cutsceneVideoStarted = true;
      }
      return true;
    } catch (e) {
      cutsceneVideoDone = null;
      endCutsceneVideo(true);
      return false;
    }
  }

  function endCutsceneVideo(silent) {
    const wasPlaying = cutsceneVideoStarted;
    if (cutsceneVideoEl) {
      cutsceneVideoEl.onended = null;
      cutsceneVideoEl.onerror = null;
      try { cutsceneVideoEl.pause(); } catch (e) {}
      cutsceneVideoEl.style.display = "none";
      try { cutsceneVideoEl.removeAttribute("src"); cutsceneVideoEl.load(); } catch (e) {}
    }
    const done = cutsceneVideoDone;
    cutsceneVideoMode = null;
    cutsceneVideoDone = null;
    cutsceneVideoStarted = false;
    if (done && (!silent || wasPlaying)) done();
  }

  function startIntroCutscene() {
    if (!player || !player.mesh) return;
    introShop.forEach((object) => scene.remove(object));
    introShop = [];
    introCinematic = null;
    if (!playCutsceneVideo("intro", () => finishIntroCutscene())) finishIntroCutscene();
  }


  // Р¤РёРЅР°Р» РІСЃС‚СѓРїРёС‚РµР»СЊРЅРѕР№ РєР°С‚-СЃС†РµРЅС‹: РІРµСЂРЅСѓС‚СЊ РёРіСЂРѕРєР° РЅР° РґРѕСЂРѕРіСѓ Рё СѓР±СЂР°С‚СЊ РјР°РіР°Р·РёРЅ (РІРёРґРµРѕ)
  function finishIntroCutscene() {
    if (introShop.length) {
      introShop.forEach((o) => { try { scene.remove(o); } catch (e) {} });
      introShop = [];
    }
    if (player && player.mesh) {
      player.mesh.scale.setScalar(1);
      player.mesh.rotation.set(0, 0, 0);
      player.mesh.position.z = 0;
    }
    camera.position.set(0, Math.sin((25 * Math.PI) / 180) * baseCameraZ, Math.cos((25 * Math.PI) / 180) * baseCameraZ);
    camera.lookAt(0, 0, 0);
    introCinematic = null;
    hideLoreCaption();
  }

  // ================= Р‘Р•РЎРўРРђР РР™ / Р›РћР  (РёРєРѕРЅРєР° в„№пёЏ РІ РјРµРЅСЋ) вЂ” 3D-РІРµСЂСЃРёСЏ =================
  // 3D-РІРёС‚СЂРёРЅР°: СЃРІРѕСЏ РєР°РјРµСЂР°/СЃС†РµРЅР° РЅР° overlay-РєР°РЅРІР°СЃРµ, РјРѕРґРµР»СЊ РєСЂСѓС‚РёС‚СЃСЏ РЅР° 360В° РєР°Рє РїРёРєР°Рї-Р±РѕРЅСѓСЃ.
  let bestiaryViewer = null; // { scene, camera, renderer, current, turntable }
  const BESTIARY_ENTRIES = [
    { key: "vape", title: "Вейп (ты)", color: "#7dd3fc", make: () => {
        // реальная модель игрока (GLTF) или фолбэк
        if (vapeTemplate) return vapeTemplate.clone(true);
        const g = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.2, 0.55), new THREE.MeshStandardMaterial({ color: 0x2255aa, metalness: 0.6, roughness: 0.35 }));
        g.add(body);
        return g;
      } },
    { key: "zombie", title: "Злой Санта", color: "#ff6b6b", make: () => makeZombie() },
    { key: "nun", title: "Тёмный Санта", color: "#74c0fc", make: () => makeNun() },
    { key: "meteor", title: "Метеорит", color: "#ffa94d", make: () => makeMeteorite() },
    { key: "slime", title: "Слизь", color: "#51cf66", make: () => makeSlime() },
    { key: "pedestrian", title: "Прохожий", color: "#ff8787", make: () => makePedestrian(0xdd4444) },
    { key: "ship", title: "Корабль", color: "#99e9f2", make: () => makeSpaceship() },
    { key: "chest", title: "Сундук", color: "#ffd43b", make: () => makeChest() },
  ];
  const BESTIARY_LORE = {
    vape: "Последний живой вейп в городке Свит-Холлоу. Когда-то он был обычным клубничным подом с полки магазина, но однажды ночью призрак основателя завода вдохнул в него жизнь. Теперь он пара-дышащий герой, который стреляет ароматным паром и защищает свой магазин от нежити.",
    zombie: "Санта-Клаусы, которым не заплатили за overtime в канун Нового года. Теперь они злые: воруют подарки из витрин магазина и несут их в мешках обратно в свою пещеру на Северном полюсе. Медленные, но их много. Появляются с 1 уровня, ночью на заснеженном шоссе.",
    nun: "Тёмный Санта — самый могучий из злых Санта-Клаусов. Его ледяной посох замораживает пар, а глаза горят синим огнём. Быстрее обычных Санта и наглее: идёт по центру дороги и колдует прямо на ходу. Появляется с 1 уровня.",
    meteor: "Обломок астероида, который упал вместе с кораблём инопланетян. Горячий, злой и пахнет горелым картриджем. В космосе (с 5 уровня) метеориты летят прямо на тебя — их приносит магнитная буря.",
    slime: "Живая слизь с планеты Вейп-Прайм. Съедает всё, что пахнет фруктами. Появляется на планете (с 20 уровня) из древних раскопок рядом со Стоунхенджем.",
    pedestrian: "Обычные жители города Неон-Сити (с 50 уровня). Они ни в чём не виноваты! Если задеть их паром — теряешь очки, а они кричат всякое. Машины ездят сами по себе — у них автопилот от Sweethollow Motors.",
    ship: "Корабль инопланетян, который забрал тебя на космический уровень (5+), а на 20-м улетел в сторону планеты Вейп-Прайм. Гражданский транспорт Sweethollow Motors, модель «Пион-7».",
    chest: "Появляется на 35-м уровне. Даёт ОДИН предмет навсегда: 4 жизни, 4 пули или 20 очков за монстра (но тогда монстры бьют вдвое больнее). В рюкзак влезает до 3 предметов.",
  };

  function ensureBestiaryViewer() {
    if (bestiaryViewer) return bestiaryViewer;
    const cnv = document.createElement("canvas");
    cnv.id = "bestiaryCanvas";
    cnv.style.cssText = "width:100%;height:260px;border-radius:12px;background:#0a0a18;display:block;";
    const r = new THREE.WebGLRenderer({ canvas: cnv, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const sc = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
    cam.position.set(0, 2.2, 6);
    cam.lookAt(0, 0.8, 0);
    sc.add(new THREE.AmbientLight(0xffffff, 0.55));
    const key = new THREE.DirectionalLight(0xffffff, 1.1);
    key.position.set(3, 6, 5);
    sc.add(key);
    const rim = new THREE.PointLight(0x6699ff, 1.0, 30);
    rim.position.set(-4, 2, -4);
    sc.add(rim);
    // РїРѕРґРёСѓРј
    const podium = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.6, 0.25, 40), new THREE.MeshStandardMaterial({ color: 0x2a2a3a, metalness: 0.5, roughness: 0.4 }));
    podium.position.y = -0.12;
    sc.add(podium);
    bestiaryViewer = { renderer: r, scene: sc, camera: cam, canvas: cnv, current: null, turntable: null, raf: null };
    return bestiaryViewer;
  }

  function bestiaryShow(index) {
    const v = ensureBestiaryViewer();
    const entry = BESTIARY_ENTRIES[index];
    if (v.current) { v.scene.remove(v.current); v.current = null; }
    const model = entry.make();
    // РЅРѕСЂРјР°Р»РёР·Р°С†РёСЏ СЂР°Р·РјРµСЂР°: РІРїРёСЃС‹РІР°РµРј РјРѕРґРµР»СЊ РІ ~2 СЋРЅРёС‚Р°
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const scale = 2.2 / maxDim;
    model.scale.setScalar(scale);
    // С†РµРЅС‚СЂРёСЂСѓРµРј РїРѕ X/Z Рё СЃС‚Р°РІРёРј РќРР— РјРѕРґРµР»Рё СЂРѕРІРЅРѕ РЅР° РїРѕРґРёСѓРј (РЅРµ РїСЂРѕРІР°Р»РёРІР°РµС‚СЃСЏ)
    const box2 = new THREE.Box3().setFromObject(model);
    const center = box2.getCenter(new THREE.Vector3());
    const halfH = (box2.max.y - box2.min.y) / 2;
    model.position.x -= center.x;
    model.position.z -= center.z;
    model.position.y -= center.y - halfH; // РЅРёР· = 0 (РІРµСЂС… РїРѕРґРёСѓРјР°)
    // РѕР±С‘СЂС‚РєР°: РІСЂР°С‰Р°РµРј РµС‘, Р° РЅРµ СЃР°РјСѓ РјРѕРґРµР»СЊ вЂ” Сѓ РЅРµРєРѕС‚РѕСЂС‹С… РјРѕРґРµР»РµР№ (РєРѕСЂР°Р±Р»СЊ) Р·Р°РїРµС‡С‘РЅ
    // СЃРѕР±СЃС‚РІРµРЅРЅС‹Р№ rotation.x, Рё РІСЂР°С‰РµРЅРёРµ РїРѕ Y РґР°РІР°Р»Рѕ СЃС‚СЂР°РЅРЅС‹Р№ В«РєСѓРІС‹СЂРѕРєВ» РІРјРµСЃС‚Рѕ СЂРѕРІРЅРѕРіРѕ РѕР±РѕСЂРѕС‚Р°
    const wrap = new THREE.Group();
    wrap.add(model);
    v.scene.add(wrap);
    v.current = wrap;
    v.turntable = wrap;
    // Р»РѕСЂ Рё Р·Р°РіРѕР»РѕРІРѕРє
    document.getElementById("bestiaryTitle").innerHTML = entry.title + " <span style='color:" + entry.color + "'>в—Џ</span>";
    document.getElementById("bestiaryLore").textContent = BESTIARY_LORE[entry.key] || "";
    // РїРѕРґСЃРІРµС‚РєР° Р°РєС‚РёРІРЅРѕР№ РєРЅРѕРїРєРё
    const tabs = document.querySelectorAll(".bestiary-tab");
    tabs.forEach((b, i) => { b.style.borderColor = i === index ? entry.color : "rgba(255,255,255,0.15)"; b.style.background = i === index ? "rgba(255,122,24,0.25)" : "rgba(255,255,255,0.05)"; });
    // Р·Р°РїРѕРјРёРЅР°РµРј Р°РєС‚РёРІРЅС‹Р№ РёРЅРґРµРєСЃ РґР»СЏ РїРµСЂРµР·Р°РїСѓСЃРєР° Р°РЅРёРјР°С†РёРё
    v.activeIndex = index;
  }

  function bestiaryTick() {
    const v = bestiaryViewer;
    if (!v) return;
    const now = performance.now();
    // РєСЂСѓС‚РёС‚СЃСЏ РєР°Рє РїРёРєР°Рї-Р±РѕРЅСѓСЃ: РїРѕР»РЅС‹Р№ РѕР±РѕСЂРѕС‚ Р·Р° ~4 СЃРµРє РІРѕРєСЂСѓРі РІРµСЂС‚РёРєР°Р»Рё
    if (v.turntable) v.turntable.rotation.y = (now / 1000) * 1.5 % (Math.PI * 2);
    const cw = v.canvas.clientWidth || 300, ch = v.canvas.clientHeight || 260;
    if (v.canvas.width !== cw * v.renderer.getPixelRatio() || v.canvas.height !== ch * v.renderer.getPixelRatio()) {
      v.renderer.setSize(cw, ch, false);
      v.camera.aspect = cw / ch;
      v.camera.updateProjectionMatrix();
    }
    v.renderer.render(v.scene, v.camera);
    v.raf = requestAnimationFrame(bestiaryTick);
  }

  function stopBestiaryViewer() {
    const v = bestiaryViewer;
    if (!v) return;
    if (v.raf) cancelAnimationFrame(v.raf);
    v.raf = null;
  }

  function showBestiary() {
    stopBestiaryViewer();
    overlay.classList.remove("hidden");
    overlayInner.innerHTML = "";
    const h1 = document.createElement("h1");
    h1.textContent = "📖 Бестиарий и лор";
    h1.style.cssText = "font-size:20px;margin-bottom:0;"; // компактный заголовок (обычный h1 40px не влезает)
    overlayInner.appendChild(h1);
    // 3D-витрина
    const v = ensureBestiaryViewer();
    overlayInner.appendChild(v.canvas);
    const title = document.createElement("div");
    title.id = "bestiaryTitle";
    title.style.cssText = "font-size:16px;font-weight:700;margin-top:8px;";
    overlayInner.appendChild(title);
    const lore = document.createElement("div");
    lore.id = "bestiaryLore";
    lore.style.cssText = "font-size:13px;color:#bbb;line-height:1.45;max-width:100%;";
    overlayInner.appendChild(lore);
    // табы-персонажи
    const tabs = document.createElement("div");
    tabs.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin:10px 0;";
    const icons = { vape: "🥎", zombie: "🎅", nun: "🧙", meteor: "☄️", slime: "🟢", pedestrian: "🏙️", ship: "🚀", chest: "🧰" };
    BESTIARY_ENTRIES.forEach((e, i) => {
      const b = document.createElement("button");
      b.className = "bestiary-tab";
      b.textContent = icons[e.key] || "•";
      b.title = e.title;
      b.style.cssText = "width:40px;height:40px;font-size:19px;border-radius:10px;cursor:pointer;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.15);";
      b.onclick = (ev) => { ev.stopPropagation(); bestiaryShow(i); };
      tabs.appendChild(b);
    });
    overlayInner.appendChild(tabs);
    const btn = document.createElement("button");
    btn.textContent = "← Назад в меню";
    btn.onclick = (e) => { e.stopPropagation(); stopBestiaryViewer(); buildMenu(); };
    overlayInner.appendChild(btn);
    bestiaryShow(0);
    bestiaryTick();
  }

  function buildMenu() {
    overlay.classList.remove("hidden");
    overlayInner.innerHTML = "";
    const crest = document.createElement("div");
    crest.className = "holiday-crest";
    crest.setAttribute("aria-hidden", "true");
    crest.innerHTML = "<span class=\"crest-snow\">❄</span><span class=\"crest-present\">🎁</span><span class=\"crest-snow crest-snow-right\">❄</span>";
    overlayInner.appendChild(crest);
    const h1 = document.createElement("h1");
    h1.textContent = "Sweet Santa Hunt";
    overlayInner.appendChild(h1);
    const sub = document.createElement("p");
    sub.className = "menu-subtitle";
    sub.textContent = "НОВОГОДНИЙ 3D-ЗАБЕГ · СЕЗОН 2026";
    overlayInner.appendChild(sub);
    const seasonalNote = document.createElement("div");
    seasonalNote.className = "seasonal-note";
    seasonalNote.textContent = "🎄 Заснеженный Sweet Hollow ждёт защитника · Собирай подарки и отбейся от злых Сант";
    overlayInner.appendChild(seasonalNote);
    // —— РЮКЗАК (3 слота, предметы НАВСЕГДА) ——
    let _menuPerks = [];
    try { _menuPerks = JSON.parse(safeStorage.getItem("szh_perm_perks") || "[]"); } catch (e) {}
    const bpWrap = document.createElement("div");
    bpWrap.style.cssText = "display:flex;align-items:center;gap:10px;margin:10px 0;padding:10px;background:rgba(255,122,24,0.08);border:1px solid rgba(255,122,24,0.4);border-radius:12px;";
    const bpIcon = document.createElement("div");
    bpIcon.textContent = "🎒";
    bpIcon.style.cssText = "font-size:34px;";
    bpWrap.appendChild(bpIcon);
    const bpLabel = document.createElement("div");
    bpLabel.textContent = "Рюкзак перков:";
    bpLabel.style.cssText = "font-size:13px;color:#ccc;";
    bpWrap.appendChild(bpLabel);
    const bpSlots = document.createElement("div");
    bpSlots.style.cssText = "display:flex;gap:6px;";
  const perkIcons = { lives: "❤️", bullets: "🔫", score: "💰" };
    const perkNames = { lives: "4 жизни навсегда", bullets: "+2 пули к залпу", score: "20 очков (2 урона)" };
    for (let i = 0; i < 3; i++) {
      const slot = document.createElement("div");
      const perk = _menuPerks[i];
      slot.textContent = perk ? perkIcons[perk] : "➕";
      slot.title = perk ? perkNames[perk] : "Пустой слот — получи предмет из сундука на 35 уровне";
      slot.style.cssText = "width:34px;height:34px;display:flex;align-items:center;justify-content:center;font-size:20px;background:" + (perk ? "rgba(255,122,24,0.35)" : "rgba(255,255,255,0.06)") + ";border:1px dashed " + (perk ? "#ff7a18" : "#555") + ";border-radius:8px;";
      bpSlots.appendChild(slot);
    }
    bpWrap.appendChild(bpSlots);
    // —— ИКОНКА ИНФО (справа от рюкзака) ——
    const infoBtn = document.createElement("button");
    infoBtn.textContent = "ℹ️";
    infoBtn.title = "Бестиарий и лор игры";
    infoBtn.style.cssText = "margin-left:auto;width:44px;height:44px;font-size:22px;line-height:1;display:flex;align-items:center;justify-content:center;padding:0;background:rgba(122,162,255,0.15);border:1px solid rgba(122,162,255,0.5);border-radius:12px;cursor:pointer;flex-shrink:0;";
    infoBtn.onclick = (e) => { e.stopPropagation(); showBestiary(); };
    bpWrap.appendChild(infoBtn);
    overlayInner.appendChild(bpWrap);
    const info = document.createElement("p");
    info.textContent =
      "Стрелки/мышь — движение, пробел/клик — выстрел, R — перезарядка. Телефон: свайп — движение, тап — выстрел.";
    overlayInner.appendChild(info);
    const tgWrap = document.createElement("div");
    tgWrap.style.cssText = "width:100%;margin:8px 0;text-align:center;";
    const tgContainer = document.createElement("div");
    tgContainer.id = "tgWidgetContainer";
    tgContainer.style.cssText = "display:flex;justify-content:center;margin:6px 0;min-height:44px;";
    tgWrap.appendChild(tgContainer);
    overlayInner.appendChild(tgWrap);
    if (!tgUser) {
      loadTelegramWidget(tgWrap);
    }
    const tgHint = document.createElement("p");
    tgHint.style.cssText = "font-size:12px;color:#888;margin:4px 0;";
    tgHint.textContent = tgUser
      ? `Вы вошли как ${tgUser.first_name || tgUser.username}`
      : "Если кнопка Telegram не появилась, проверьте домен у @BotFather";
    overlayInner.appendChild(tgHint);
    if (!tgUser) {
      const manual = document.createElement("div");
      manual.style.cssText = "margin:8px 0;";
      const minput = document.createElement("input");
      minput.placeholder = "@username в Telegram";
      minput.style.cssText = "width:100%;padding:8px;border-radius:8px;border:1px solid #444;background:#111;color:#fff;";
      const mbtn = document.createElement("button");
      mbtn.textContent = "Войти вручную";
      mbtn.style.cssText = "width:100%;margin-top:6px;padding:8px;border-radius:8px;border:none;background:#ff7a18;color:#000;font-weight:700;cursor:pointer;";
      mbtn.onclick = (e) => {
        e.stopPropagation();
        const v = minput.value.trim().replace(/^@+/, "");
        if (!v) return;
        playerName = v;
        safeStorage.setItem("szh_name", playerName);
        const msg = document.createElement("p");
        msg.textContent = "Для отправки рекорда войдите через Telegram.";
        msg.style.color = "#ff7a18";
        minput.replaceWith(msg);
        mbtn.remove();
      };
      manual.appendChild(minput);
      manual.appendChild(mbtn);
      overlayInner.appendChild(manual);
    }
    {
      const btn = document.createElement("button");
      btn.textContent = "Играть";
      btn.onclick = (e) => {
        e.stopPropagation();
        startGame();
      };
      // Когда ивент закончен — вместо кнопки «Играть» показываем итоги (призы)
      if (!(eventConfig && eventConfig.enabled && eventConfig.ended)) {
        overlayInner.appendChild(btn);
      }
    }
    const lbTitle = document.createElement("h3");
    lbTitle.textContent = "Таблица рекордов";
    lbTitle.style.color = "#ff7a18";
    overlayInner.appendChild(lbTitle);
    const lb = document.createElement("div");
    lb.id = "leaderboard";
    overlayInner.appendChild(lb);
    renderLeaderboard();
    renderWinnersBlock(overlayInner);
  }

  function renderLeaderboard() {
    const lb = document.getElementById("leaderboard");
    if (!lb) return;
    if (!leaderboard.length) {
      lb.innerHTML =
        "<div style='color:#888;text-align:center;padding:12px;'>Пока нет рекордов</div>";
      return;
    }
    lb.innerHTML = leaderboard
      .map(
        (s, i) => {
          const name = escapeHtml(s.name);
          const contact = s.contact ? escapeHtml(s.contact) : null;
          const nameHtml = contact
            ? `<a href="${contact}" target="_blank" rel="noopener" onclick="if(!window.open('${contact}','_blank')){window.top.location.href='${contact}';}return false;" style="color:#7dd3fc;text-decoration:underline;cursor:pointer;">${name}</a>`
            : name;
          return `
      <div style="display:flex;justify-content:space-between;padding:4px 6px;border-bottom:1px solid rgba(255,255,255,0.08);">
        <span>${i + 1}. ${nameHtml}</span>
        <span style="color:#ff7a18;font-weight:700;">${s.score}</span>
      </div>
    `;
        },
      )
      .join("");
  }
  function renderWinnersBlock(container) {
    if (!eventConfig || !eventConfig.enabled || !eventConfig.ended) return;
    const prizes = Array.isArray(eventConfig.prizes) ? eventConfig.prizes : [];
    const winners = (leaderboard || []).slice(0, 3);
    if (!winners.length && !prizes.length) return;
    const medal = { 1: "🥇", 2: "🥈", 3: "🥉" };
    const colors = { 1: "#ffd700", 2: "#c0c0c0", 3: "#cd7f32" };
    const block = document.createElement("div");
    block.style.cssText = "width:100%;margin:10px 0;padding:12px;background:rgba(255,215,0,0.08);border:1px solid rgba(255,215,0,0.4);border-radius:12px;";
    const title = document.createElement("h3");
    title.textContent = "🏆 Итоги ивента" + (eventConfig.name ? " — " + eventConfig.name : "");
    title.style.color = "#ffd700";
    block.appendChild(title);
    for (const place of [1, 2, 3]) {
      const prize = prizes.find((p) => Number(p.place) === place);
      const winner = winners[place - 1];
      const row = document.createElement("div");
      row.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 4px;border-bottom:1px solid rgba(255,255,255,0.08);";
      const left = document.createElement("span");
      const nameHtml = winner && winner.name ? escapeHtml(winner.name) : "—";
      const prizeText = prize && prize.title ? escapeHtml(prize.title) : (prize && prize.description ? escapeHtml(prize.description) : "Приз уточняется");
      left.innerHTML = `<span style="font-size:20px;margin-right:6px;">${medal[place]}</span><b style="color:${colors[place]};">${place}-е место:</b> ${nameHtml}`;
      const right = document.createElement("span");
      right.style.cssText = "color:#7dd3fc;font-size:13px;text-align:right;max-width:55%;";
      right.textContent = prizeText;
      row.appendChild(left);
      row.appendChild(right);
      block.appendChild(row);
      if (prize && prize.description) {
        const desc = document.createElement("div");
        desc.style.cssText = "color:#999;font-size:12px;padding:0 4px 4px;";
        desc.textContent = prize.description;
        block.appendChild(desc);
      }
    }
    container.appendChild(block);
  }
function escapeHtml(t) {
    return String(t).replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
    );
  }

  function getSupabaseAccessToken() {
    try {
      for (let i = 0; i < safeStorage.length; i++) {
        const k = safeStorage.key(i);
        if (k && k.startsWith("sb-") && k.endsWith("-auth-token")) {
          const v = JSON.parse(safeStorage.getItem(k));
          const token = v?.access_token || v?.currentSession?.access_token;
          if (token) return token;
        }
      }
    } catch (e) {}
    return null;
  }

  async function loadTelegramWidget(container) {
    let box = container.querySelector("#tgWidgetContainer");
    if (!box) { box = document.createElement("div"); box.id = "tgWidgetContainer"; box.style.cssText = "display:flex;justify-content:center;margin:6px 0;min-height:44px;"; container.appendChild(box); }
    box.innerHTML = "";
    let botUsername = "gameeventlove_bot";
    try {
      const response = await fetch("/game/telegram-config", { cache: "no-store" });
      const config = await response.json();
      if (response.ok && typeof config.botUsername === "string" && config.botUsername) {
        botUsername = config.botUsername;
      }
    } catch (e) {
      console.warn("Telegram login configuration unavailable", e);
    }
    window.onTelegramAuth = function (user) {
      try {
        tgUser = {
          id: user.id,
          first_name: user.first_name || null,
          last_name: user.last_name || null,
          username: user.username || null,
          photo_url: user.photo_url || null,
          auth_date: user.auth_date,
          hash: user.hash,
        };
        safeStorage.setItem("szh_tg", JSON.stringify(tgUser));
        playerName = tgUser.first_name || tgUser.username || playerName || "РРіСЂРѕРє";
        safeStorage.setItem("szh_name", playerName);
        location.reload();
      } catch (e) {
        console.warn("tg auth error", e);
      }
    };
    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-widget.js?22";
    script.async = true;
    script.setAttribute("data-telegram-login", botUsername);
    script.setAttribute("data-size", "large");
    script.setAttribute("data-userpic", "true");
    script.setAttribute("data-request-access", "write");
    script.setAttribute("data-onauth", "onTelegramAuth(user)");
    box.appendChild(script);
  }

  // Input
  window.addEventListener("keydown", (e) => {
    if (state === "chest") return;
    if (e.key === "ArrowLeft") keys.left = true;
    if (e.key === "ArrowRight") keys.right = true;
    if (e.key === "r" || e.key === "R") startReload();
    if (e.code === "Space") {
      e.preventDefault();
      if (state === "playing") fire();
      else if (state === "menu") startGame();
    }
  });
  window.addEventListener("keyup", (e) => {
    if (e.key === "ArrowLeft") keys.left = false;
    if (e.key === "ArrowRight") keys.right = false;
  });

  renderer.domElement.addEventListener("mousemove", (e) => {
    const rect = renderer.domElement.getBoundingClientRect();
    mouseX = e.clientX - rect.left;
  });
  renderer.domElement.addEventListener("mousedown", (e) => {
    ensureAudio();
    if (state === "chest") return;
    const rect = renderer.domElement.getBoundingClientRect();
    mouseX = e.clientX - rect.left;
    if (state === "playing") fire();
    else if (state === "menu") startGame();
  });

  renderer.domElement.addEventListener(
    "touchstart",
    (e) => {
      e.preventDefault();
      ensureAudio();
      const t = e.touches[0];
      const rect = renderer.domElement.getBoundingClientRect();
      touchStartX = t.clientX - rect.left;
      touchMoved = false;
      mouseX = touchStartX;
      if (state === "menu") startGame();
    },
    { passive: false },
  );
  renderer.domElement.addEventListener(
    "touchmove",
    (e) => {
      e.preventDefault();
      const t = e.touches[0];
      const rect = renderer.domElement.getBoundingClientRect();
      const x = t.clientX - rect.left;
      if (Math.abs(x - touchStartX) > 6) touchMoved = true;
      mouseX = x;
    },
    { passive: false },
  );
  renderer.domElement.addEventListener(
    "touchend",
    (e) => {
      e.preventDefault();
      // Р’С‹СЃС‚СЂРµР» вЂ” С‚РѕР»СЊРєРѕ РїРѕ С‚Р°РїСѓ (РїР°Р»РµС† РЅРµ РґРІРёРіР°Р»СЃСЏ); РґРІРёР¶РµРЅРёРµ РїР°Р»СЊС†РµРј РЅРµ СЃС‚СЂРµР»СЏРµС‚
      if (state === "playing" && !touchMoved) fire();
      touchStartX = null;
    },
    { passive: false },
  );

  bestEl.textContent = best;
  buildMenu();
  fetchLeaderboard();

  const backToSiteBtn = document.getElementById("backToSiteBtn");
  if (backToSiteBtn) {
    backToSiteBtn.addEventListener("click", async () => {
      if (state === "playing" && score > 0) {
        try { await submitScore(); } catch (e) {}
      }
      try { (window.top || window).location.href = "/"; } catch (e) { window.location.href = "/"; }
    });
  }
  const fireBtn = document.getElementById("fireBtn");
  if (fireBtn) fireBtn.remove(); // СЃС‚СЂРµР»СЊР±Р° РїРѕ СѓРґРµСЂР¶Р°РЅРёСЋ РїР°Р»СЊС†Р° вЂ” РєРЅРѕРїРєР° РЅРµ РЅСѓР¶РЅР°
  const timeChallenge = new URLSearchParams(window.location.search).get("qa") === "1";
  if (timeChallenge) {
    tgUser = { id: "qa-player", first_name: "QA Player", username: "qa_player" };
    safeStorage.setItem("szh_tg", JSON.stringify(tgUser));
    playerName = tgUser.first_name;
    buildMenu();
    window.__qa.start = () => {
      if (state === "playing") return false;
      finishIntroCutscene();
      if (cutsceneVideoMode) endCutsceneVideo(true);
      startGame();
      return true;
    };
  }
  window.__qa.getRuntimeState = () => ({
    stage: activeStage,
    state,
    level,
    score,
    decorations: stageAnimations.length,
    cityDecor: cityDecor.length,
    cityCars: cityCars.length,
    cityPedestrians: cityPedestrians.length,
    cutsceneVideoStarted,
    cutsceneVideoMode,
    cityVisibleDecor: cityDecor.filter((object) => object.parent === scene && object.visible).length,
  });

  // Lives display (HTML overlay small)
  // We'll draw lives via DOM? Keep simple: add to hud
  const livesEl = document.createElement("div");
  livesEl.id = "lives";
  document.getElementById("hud").appendChild(livesEl);
  const ammoEl = document.createElement("div");
  ammoEl.id = "ammo";
  document.getElementById("hud").appendChild(ammoEl);
  // update lives in loop
  function updateLivesUI() {
    livesEl.textContent = "вќ¤".repeat(Math.max(0, lives));
    ammoEl.textContent = reloading ? "РџРµСЂРµР·Р°СЂСЏРґРєР°..." : `РџР°С‚СЂРѕРЅС‹: ${ammo}/${MAX_AMMO}` + (perks.length ? ` | Р СЋРєР·Р°Рє: ${perks.length}/3` : "");
  }

  let lastTime = performance.now();
  let pausedByVisibility = false;
  document.addEventListener("visibilitychange", () => {
    lastTime = performance.now();
    if (document.hidden) {
      keys.left = false;
      keys.right = false;
      mouseX = null;
      pausedByVisibility = (state === "playing");
      try { if (typeof cutsceneVideoEl !== "undefined" && cutsceneVideoEl && !cutsceneVideoEl.paused) { cutsceneVideoEl._pausedByVisibility = true; cutsceneVideoEl.pause().catch(() => {}); } } catch (e) {}
      if (audioCtx && audioCtx.state === "running") audioCtx.suspend().catch(() => {});
    } else {
      try { if (typeof cutsceneVideoEl !== "undefined" && cutsceneVideoEl && cutsceneVideoEl._pausedByVisibility && cutsceneVideoMode) { cutsceneVideoEl.play().catch(() => {}); } } catch (e) {}
      try { if (typeof cutsceneVideoEl !== "undefined" && cutsceneVideoEl) cutsceneVideoEl._pausedByVisibility = false; } catch (e) {}
      if (pausedByVisibility && state === "playing" && audioCtx && audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
      pausedByVisibility = false;
    }
  });
  function loop(now) {
    const dt = now - lastTime;
    lastTime = now;
    if (document.hidden) {
      renderer.render(scene, camera);
      requestAnimationFrame(loop);
      return;
    }
    if (state === "playing" || state === "chest") {
       // Р’Рѕ РІСЂРµРјСЏ СЂРµР°Р»СЊРЅРѕ РІРѕСЃРїСЂРѕРёР·РІРѕРґРёРјРѕРіРѕ РІРёРґРµРѕ Р±РѕР№ РЅР° РїР°СѓР·Рµ.
       if (cutsceneVideoMode && cutsceneVideoStarted) {
         try { updateLivesUI(); } catch (e) {}
         renderer.render(scene, camera);
         requestAnimationFrame(loop);
         return;
       }
       try { if (state === "playing") update(dt); } catch (e) { upgradeLine.textContent = "ERR: " + e.message; console.error(e); }
       try { updateLivesUI(); } catch (e) {}
    }
    // player mesh update (position already in update; but menu no player)
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  // init pumpkins world positions after resize? reinit on first
  window.addEventListener("resize", () => {
    initPumpkins();
  });
})();
