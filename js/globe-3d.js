const THREE = window.THREE;
const OrbitControls = window.OrbitControls;
const CSS2DRenderer = window.CSS2DRenderer;
const CSS2DObject = window.CSS2DObject;

const GLOBE_RADIUS = 100;

export function createGlobe({ container, onPinSelect, onResetClick }) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 1400);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  const labelRenderer = new CSS2DRenderer();
  labelRenderer.setSize(window.innerWidth, window.innerHeight);
  labelRenderer.domElement.style.position = 'fixed';
  labelRenderer.domElement.style.inset = '0';
  labelRenderer.domElement.style.pointerEvents = 'none';
  labelRenderer.domElement.style.zIndex = '5';
  container.appendChild(labelRenderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.rotateSpeed = 0.45;
  controls.zoomSpeed = 0.7;
  controls.enablePan = false;
  controls.minDistance = 155;
  controls.maxDistance = 540;

  scene.add(new THREE.AmbientLight(0xdbeafe, 0.95));
  const sunLight = new THREE.DirectionalLight(0xffffff, 1.7);
  sunLight.position.set(240, 150, 260);
  scene.add(sunLight);
  const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.45);
  rimLight.position.set(-220, -90, -180);
  scene.add(rimLight);

  const globeGroup = new THREE.Group();
  scene.add(globeGroup);

  const fallbackSphere = new THREE.Mesh(
    new THREE.SphereGeometry(GLOBE_RADIUS, 64, 64),
    new THREE.MeshStandardMaterial({ color: 0x0b3b6e, roughness: 0.75 })
  );
  globeGroup.add(fallbackSphere);

  const starCount = 1600;
  const starPositions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const r = 560 + Math.random() * 480;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPositions[i * 3 + 1] = r * Math.cos(phi);
    starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  scene.add(
    new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: 0xe2e8f0, size: 1.5, transparent: true, opacity: 0.7 })
    )
  );

  function latLngToVector3(lat, lng, radius = GLOBE_RADIUS) {
    const phi = (90 - lat) * (Math.PI / 180);
    const theta = (lng + 180) * (Math.PI / 180);
    return new THREE.Vector3(
      -radius * Math.sin(phi) * Math.cos(theta),
      radius * Math.cos(phi),
      radius * Math.sin(phi) * Math.sin(theta)
    );
  }

  function getJapanOverviewCamPos(dist = 350) {
    return latLngToVector3(36.2, 138.2, 1).normalize().multiplyScalar(dist);
  }
  camera.position.copy(getJapanOverviewCamPos(350));

  const countryLabelGroup = new THREE.Group();
  globeGroup.add(countryLabelGroup);
  const countryLabels = [];

  function getFeatureCenter(geometry) {
    let largestRing = [];
    let maxLen = 0;
    const inspectRings = (rings) => {
      rings.forEach((ring) => {
        if (ring.length > maxLen) {
          maxLen = ring.length;
          largestRing = ring;
        }
      });
    };
    if (geometry?.type === 'Polygon') inspectRings(geometry.coordinates);
    else if (geometry?.type === 'MultiPolygon') geometry.coordinates.forEach(inspectRings);
    if (!largestRing.length) return null;

    let sumLng = 0;
    let sumLat = 0;
    largestRing.forEach(([lng, lat]) => {
      sumLng += lng;
      sumLat += lat;
    });
    return { lat: sumLat / largestRing.length, lng: sumLng / largestRing.length };
  }

  function buildCountryLabels(countriesGeo, travelData) {
    while (countryLabelGroup.children.length) {
      countryLabelGroup.remove(countryLabelGroup.children[0]);
    }
    countryLabels.length = 0;
    if (!window.topojson || !countriesGeo?.features) return;

    const visitedCodes = new Set([
      ...(travelData.countries || []).map((c) => c.country_code),
      ...(travelData.cities || []).map((c) => c.country_code)
    ]);
    const visitedNameSet = new Set(
      (travelData.countries || []).flatMap((c) => [
        (c.country_name_en || '').toLowerCase(),
        (c.country_name || '').toLowerCase()
      ])
    );

    countriesGeo.features.forEach((feature) => {
      const rawName = feature.properties?.name;
      if (!rawName) return;
      const center = getFeatureCenter(feature.geometry);
      if (!center) return;

      const isVisited =
        visitedNameSet.has(rawName.toLowerCase()) ||
        (rawName === 'Japan' && visitedCodes.has('JP')) ||
        (rawName === 'Thailand' && visitedCodes.has('TH')) ||
        (rawName === 'Philippines' && visitedCodes.has('PH')) ||
        (rawName === 'France' && visitedCodes.has('FR'));

      const el = document.createElement('div');
      el.className = `country-label ${isVisited ? 'is-visited' : ''}`;
      el.textContent = rawName;

      const obj = new CSS2DObject(el);
      obj.position.copy(latLngToVector3(center.lat, center.lng, GLOBE_RADIUS + 2.4));
      countryLabelGroup.add(obj);
      countryLabels.push(obj);
    });
  }

  const pinGroup = new THREE.Group();
  globeGroup.add(pinGroup);
  const pinMeshes = [];

  function renderPins(cities) {
    pinMeshes.length = 0;
    while (pinGroup.children.length) pinGroup.remove(pinGroup.children[0]);

    (cities || []).forEach((city) => {
      const pos = latLngToVector3(city.lat, city.lng, GLOBE_RADIUS + 1.8);
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(1.9, 16, 16),
        new THREE.MeshBasicMaterial({ color: 0xfacc15 })
      );
      dot.position.copy(pos);
      dot.userData = { city };

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(2.7, 3.8, 24),
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.95
        })
      );
      ring.position.copy(pos);
      ring.lookAt(new THREE.Vector3(0, 0, 0));

      pinGroup.add(dot);
      pinGroup.add(ring);
      pinMeshes.push(dot);
    });
  }

  let cameraAnim = null;
  controls.addEventListener('start', () => {
    cameraAnim = null;
  });

  function focusCity(city) {
    const targetVec = latLngToVector3(city.lat, city.lng, 1).normalize();
    const currentDist = Math.max(230, Math.min(350, camera.position.length()));
    cameraAnim = {
      startPos: camera.position.clone(),
      endPos: targetVec.multiplyScalar(currentDist),
      progress: 0
    };
  }

  const raycaster = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  renderer.domElement.addEventListener('click', (e) => {
    mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(mouse, camera);
    const hits = raycaster.intersectObjects(pinMeshes);
    if (hits.length > 0 && onPinSelect) {
      onPinSelect(hits[0].object.userData.city);
    }
  });

  document.getElementById('btn-reset-view')?.addEventListener('click', () => {
    cameraAnim = {
      startPos: camera.position.clone(),
      endPos: getJapanOverviewCamPos(350),
      progress: 0
    };
    onResetClick?.();
  });

  function updateCountryLabels() {
    const dist = camera.position.length();
    const camDir = camera.position.clone().normalize();
    countryLabels.forEach((obj) => {
      const worldPos = obj.getWorldPosition(new THREE.Vector3()).normalize();
      obj.visible = worldPos.dot(camDir) > 0.25 && dist < 220;
    });
  }

  function animate() {
    requestAnimationFrame(animate);
    if (cameraAnim) {
      cameraAnim.progress = Math.min(1, cameraAnim.progress + 0.03);
      const ease = 1 - Math.pow(1 - cameraAnim.progress, 3);
      camera.position.lerpVectors(cameraAnim.startPos, cameraAnim.endPos, ease);
      if (cameraAnim.progress >= 1) cameraAnim = null;
    }
    controls.update();
    updateCountryLabels();
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
  }
  animate();

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    labelRenderer.setSize(window.innerWidth, window.innerHeight);
  });

  async function loadEarthAssets(travelData) {
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    const loadTex = (url) =>
      new Promise((resolve, reject) => loader.load(url, resolve, undefined, reject));

    try {
      const [earthTex, bumpTex] = await Promise.all([
        loadTex('https://cdn.jsdelivr.net/npm/three-globe/example/img/earth-blue-marble.jpg').catch(
          () => null
        ),
        loadTex('https://cdn.jsdelivr.net/npm/three-globe/example/img/earth-topology.png').catch(
          () => null
        )
      ]);
      if (earthTex) {
        earthTex.colorSpace = THREE.SRGBColorSpace;
        earthTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        fallbackSphere.material = new THREE.MeshStandardMaterial({
          map: earthTex,
          bumpMap: bumpTex,
          bumpScale: bumpTex ? 1.1 : 0,
          roughness: 0.72,
          metalness: 0.04
        });
        fallbackSphere.material.needsUpdate = true;
      }
    } catch (_) {}

    globeGroup.add(
      new THREE.Mesh(
        new THREE.SphereGeometry(GLOBE_RADIUS + 4.2, 64, 64),
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.13,
          side: THREE.BackSide
        })
      )
    );

    try {
      const res = await fetch('https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json');
      if (res.ok) {
        const world = await res.json();
        const countriesGeo = window.topojson.feature(world, world.objects.countries);
        buildCountryLabels(countriesGeo, travelData);
      }
    } catch (_) {}
  }

  return { renderPins, focusCity, loadEarthAssets };
}