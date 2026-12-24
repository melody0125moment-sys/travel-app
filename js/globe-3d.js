const THREE = window.THREE;
const OrbitControls = window.OrbitControls;
const CSS2DRenderer = window.CSS2DRenderer;
const CSS2DObject = window.CSS2DObject;

const GLOBE_RADIUS = 100;
const CITY_EXPAND_DISTANCE = 250;

const regionNamesEn =
  typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function'
    ? new Intl.DisplayNames(['en'], { type: 'region' })
    : null;
const regionNamesJa =
  typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function'
    ? new Intl.DisplayNames(['ja'], { type: 'region' })
    : null;

function normalizeCountryName(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9faf]+/g, ' ')
    .trim();
}

export function createGlobe({ container, onPinSelect, onCountrySelect, onResetClick }) {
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

  function getJapanOverviewCamPos(dist = 390) {
    return latLngToVector3(36.2, 138.2, 1).normalize().multiplyScalar(dist);
  }
  camera.position.copy(getJapanOverviewCamPos(390));

  const countryLabelGroup = new THREE.Group();
  globeGroup.add(countryLabelGroup);
  const countryLabels = [];

  const countryOverlayGroup = new THREE.Group();
  countryOverlayGroup.visible = false;
  globeGroup.add(countryOverlayGroup);
  let visitedHighlightEnabled = false;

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

  function buildVisitedNameSet(travelData) {
    const names = new Set();
    const codes = new Set(
      [
        ...(travelData?.countries || []).map((c) => c?.country_code),
        ...(travelData?.cities || []).map((c) => c?.country_code)
      ]
        .map((code) => String(code || '').trim().toUpperCase())
        .filter(Boolean)
    );

    (travelData?.countries || []).forEach((c) => {
      [c?.country_name_en, c?.country_name, c?.country_code]
        .map(normalizeCountryName)
        .filter(Boolean)
        .forEach((n) => names.add(n));
    });

    codes.forEach((code) => {
      names.add(normalizeCountryName(code));
      if (regionNamesEn) {
        const en = normalizeCountryName(regionNamesEn.of(code));
        if (en) names.add(en);
      }
      if (regionNamesJa) {
        const ja = normalizeCountryName(regionNamesJa.of(code));
        if (ja) names.add(ja);
      }
    });

    return names;
  }

  function isVisitedCountryFeature(feature, travelData, visitedNames = null) {
    const names = visitedNames || buildVisitedNameSet(travelData);
    const rawName = normalizeCountryName(feature?.properties?.name);
    if (!rawName) return false;
    if (names.has(rawName)) return true;

    const compact = rawName.replace(/\s+/g, '');
    return names.has(compact);
  }

  function buildCountryLabels(countriesGeo, travelData) {
    while (countryLabelGroup.children.length) {
      countryLabelGroup.remove(countryLabelGroup.children[0]);
    }
    countryLabels.length = 0;
    if (!window.topojson || !countriesGeo?.features) return;

    const visitedNames = buildVisitedNameSet(travelData);

    countriesGeo.features.forEach((feature) => {
      const rawName = feature.properties?.name;
      if (!rawName) return;
      const center = getFeatureCenter(feature.geometry);
      if (!center) return;

      const isVisited = isVisitedCountryFeature(feature, travelData, visitedNames);

      const el = document.createElement('div');
      el.className = `country-label ${isVisited ? 'is-visited' : ''}`;
      el.textContent = rawName;

      const obj = new CSS2DObject(el);
      obj.position.copy(latLngToVector3(center.lat, center.lng, GLOBE_RADIUS + 2.4));
      countryLabelGroup.add(obj);
      countryLabels.push(obj);
    });
  }

  function buildCountryOverlays(countriesGeo, travelData) {
    while (countryOverlayGroup.children.length) {
      countryOverlayGroup.remove(countryOverlayGroup.children[0]);
    }
    if (!countriesGeo?.features) return;

    const visitedNames = buildVisitedNameSet(travelData);

    const fillMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const borderMat = new THREE.LineBasicMaterial({
      color: 0x6ee7b7,
      transparent: true,
      opacity: 0.85
    });

    const addPolygon = (polygonCoords) => {
      const outer = polygonCoords?.[0];
      if (!Array.isArray(outer) || outer.length < 3) return;

      const borderPts = outer.map(([lng, lat]) => latLngToVector3(lat, lng, GLOBE_RADIUS + 0.55));
      countryOverlayGroup.add(
        new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(borderPts), borderMat)
      );

      const contour = outer.map(([lng, lat]) => new THREE.Vector2(lng, lat));
      const holes = (polygonCoords.slice(1) || []).map((ring) =>
        ring.map(([lng, lat]) => new THREE.Vector2(lng, lat))
      );

      let triangles = [];
      try {
        triangles = THREE.ShapeUtils.triangulateShape(contour, holes);
      } catch (_) {
        return;
      }
      if (!triangles.length) return;

      const allPts = [...contour, ...holes.flat()];
      const positions = [];
      for (const [a, b, c] of triangles) {
        const pa = allPts[a];
        const pb = allPts[b];
        const pc = allPts[c];
        if (!pa || !pb || !pc) continue;
        const va = latLngToVector3(pa.y, pa.x, GLOBE_RADIUS + 0.35);
        const vb = latLngToVector3(pb.y, pb.x, GLOBE_RADIUS + 0.35);
        const vc = latLngToVector3(pc.y, pc.x, GLOBE_RADIUS + 0.35);
        positions.push(va.x, va.y, va.z, vb.x, vb.y, vb.z, vc.x, vc.y, vc.z);
      }
      if (!positions.length) return;

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      countryOverlayGroup.add(new THREE.Mesh(geo, fillMat));
    };

    countriesGeo.features.forEach((feature) => {
      if (!isVisitedCountryFeature(feature, travelData, visitedNames)) return;
      const geom = feature.geometry;
      if (geom?.type === 'Polygon') addPolygon(geom.coordinates);
      else if (geom?.type === 'MultiPolygon') geom.coordinates.forEach(addPolygon);
    });
  }

  function setVisitedHighlightMode(enabled) {
    visitedHighlightEnabled = Boolean(enabled);
    countryOverlayGroup.visible = visitedHighlightEnabled;
  }

  const pinGroup = new THREE.Group();
  globeGroup.add(pinGroup);
  const cityPinItems = [];
  const countryPinItems = [];
  let cachedCities = [];
  let cachedCountries = [];
  let activeCountryCode = null;
  let activeCityKey = null;

  // 検索結果用の赤オレンジ地図ピン
  const searchPinGroup = new THREE.Group();
  globeGroup.add(searchPinGroup);
  let searchPinRing = null;
  let searchPinSprite = null;
  let searchPinLabelObj = null;

  function createMapPinTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 160;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(64, 154);
    ctx.bezierCurveTo(64, 154, 24, 98, 24, 62);
    ctx.arc(64, 62, 40, Math.PI, 0, false);
    ctx.bezierCurveTo(104, 98, 64, 154, 64, 154);
    ctx.closePath();

    const grad = ctx.createLinearGradient(0, 20, 0, 154);
    grad.addColorStop(0, '#ff7a45');
    grad.addColorStop(1, '#ea431c');
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.stroke();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(64, 62, 13, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  const searchPinTexture = createMapPinTexture();

  function clearSearchPin() {
    while (searchPinGroup.children.length) {
      searchPinGroup.remove(searchPinGroup.children[0]);
    }
    searchPinRing = null;
    searchPinSprite = null;
    searchPinLabelObj = null;
  }

  function setSearchPin({ lat, lng, label = '' } = {}) {
    clearSearchPin();
    const latNum = Number(lat);
    const lngNum = Number(lng);
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return;

    const normal = latLngToVector3(latNum, lngNum, 1).normalize();
    const surfacePos = normal.clone().multiplyScalar(GLOBE_RADIUS + 1.5);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.0, 1.55, 24),
      new THREE.MeshBasicMaterial({
        color: 0xff6b3d,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85
      })
    );
    ring.position.copy(surfacePos);
    ring.lookAt(new THREE.Vector3(0, 0, 0));
    searchPinGroup.add(ring);
    searchPinRing = ring;

    if (searchPinTexture) {
      const spriteMat = new THREE.SpriteMaterial({
        map: searchPinTexture,
        transparent: true,
        depthTest: true,
        depthWrite: false
      });
      const sprite = new THREE.Sprite(spriteMat);
      sprite.center.set(0.5, 0.04);
      sprite.position.copy(surfacePos);
      sprite.scale.set(6.0, 7.5, 1);
      searchPinGroup.add(sprite);
      searchPinSprite = sprite;
    }

    if (label) {
      const el = document.createElement('div');
      el.style.pointerEvents = 'none';

      const pill = document.createElement('span');
      pill.className = 'country-label is-visited';
      pill.textContent = label;
      pill.style.display = 'inline-block';
      pill.style.background = 'rgba(234, 67, 28, 0.92)';
      pill.style.color = '#ffffff';
      pill.style.border = '1px solid rgba(255, 255, 255, 0.75)';
      pill.style.padding = '1px 7px';
      pill.style.borderRadius = '999px';
      pill.style.fontSize = '10px';
      pill.style.fontWeight = '700';
      pill.style.whiteSpace = 'nowrap';
      pill.style.transform = 'translateY(-450%)';

      el.appendChild(pill);

      const obj = new CSS2DObject(el);
      obj.position.copy(normal.clone().multiplyScalar(GLOBE_RADIUS + 8.5));
      searchPinGroup.add(obj);
      searchPinLabelObj = obj;
    }
  }

  function getCityKey(city) {
    return String(city?.city_id || `${city?.country_code || ''}:${city?.city_name_en || city?.city_name || ''}`);
  }

  function createPinVisual(lat, lng, { radius = 0.8, ringInner = 1.15, ringOuter = 1.65, color = 0xfacc15, userData }) {
    const pos = latLngToVector3(lat, lng, GLOBE_RADIUS + 1.8);
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 12, 12),
      new THREE.MeshBasicMaterial({ color })
    );
    dot.position.copy(pos);
    dot.userData = userData;

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(ringInner, ringOuter, 20),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92
      })
    );
    ring.position.copy(pos);
    ring.lookAt(new THREE.Vector3(0, 0, 0));

    pinGroup.add(dot);
    pinGroup.add(ring);
    return { dot, ring, baseRingScale: 1 };
  }

  function resolveCountryCoord(countryCode, citiesInCountry, countryMap) {
    const countryMeta = countryMap.get(countryCode);
    if (typeof countryMeta?.lat === 'number' && typeof countryMeta?.lng === 'number') {
      return { lat: countryMeta.lat, lng: countryMeta.lng };
    }

    const sum = citiesInCountry.reduce(
      (acc, city) => ({
        lat: acc.lat + Number(city.lat || 0),
        lng: acc.lng + Number(city.lng || 0)
      }),
      { lat: 0, lng: 0 }
    );

    const count = citiesInCountry.length || 1;
    return { lat: sum.lat / count, lng: sum.lng / count };
  }

  function groupCitiesByCountry(cities, countries = []) {
    const countryMap = new Map(
      (countries || [])
        .filter((c) => c?.country_code)
        .map((c) => [c.country_code, c])
    );

    const map = new Map();
    (cities || []).forEach((city) => {
      const code = city.country_code || 'UNKNOWN';
      if (!map.has(code)) {
        map.set(code, {
          country_code: code,
          cities: [],
          representative: city
        });
      }
      map.get(code).cities.push(city);
    });

    return Array.from(map.values()).map((group) => {
      const coord = resolveCountryCoord(group.country_code, group.cities, countryMap);
      return {
        ...group,
        lat: coord.lat,
        lng: coord.lng
      };
    });
  }

  function renderPins(cities, countries = []) {
    cachedCities = cities || [];
    cachedCountries = countries || cachedCountries;
    cityPinItems.length = 0;
    countryPinItems.length = 0;
    while (pinGroup.children.length) pinGroup.remove(pinGroup.children[0]);

    const countryGroups = groupCitiesByCountry(cachedCities, cachedCountries);
    countryGroups.forEach((group) => {
      const isMulti = group.cities.length > 1;
      const visual = createPinVisual(group.lat, group.lng, {
        radius: isMulti ? 0.95 : 0.75,
        ringInner: isMulti ? 1.3 : 1.05,
        ringOuter: isMulti ? 1.85 : 1.5,
        color: 0x38bdf8,
        userData: { kind: 'country', countryCode: group.country_code, city: group.representative }
      });
      countryPinItems.push({ ...visual, countryCode: group.country_code, city: group.representative });
    });

    cachedCities.forEach((city) => {
      const key = getCityKey(city);
      const visual = createPinVisual(city.lat, city.lng, {
        radius: 0.62,
        ringInner: 0.88,
        ringOuter: 1.28,
        color: 0xfacc15,
        userData: { kind: 'city', cityKey: key, city }
      });
      cityPinItems.push({ ...visual, cityKey: key, countryCode: city.country_code, city });
    });

    updatePinVisibility();
  }

  function updatePinVisibility() {
    const dist = camera.position.length();
    const expandCities = dist <= CITY_EXPAND_DISTANCE;
    const hasFocusedCountry = Boolean(activeCountryCode);

    countryPinItems.forEach((item) => {
      const show = !expandCities && !hasFocusedCountry;
      item.dot.visible = show;
      item.ring.visible = show;
    });

    cityPinItems.forEach((item) => {
      const inFocusedCountry =
        hasFocusedCountry && String(item.countryCode || '').toUpperCase() === activeCountryCode;
      const show = expandCities || inFocusedCountry;
      item.dot.visible = show;
      item.ring.visible = show;
    });
  }

  function setActiveCountry(countryCode) {
    activeCountryCode = countryCode ? String(countryCode).toUpperCase() : null;
    updatePinVisibility();
  }

  function clearActiveCity() {
    activeCityKey = null;
  }

  let cameraAnim = null;
  controls.addEventListener('start', () => {
    cameraAnim = null;
  });

  function focusCity(city) {
    if (!city) return;
    activeCountryCode = city.country_code ? String(city.country_code).toUpperCase() : null;
    activeCityKey = getCityKey(city);
    updatePinVisibility();

    const targetVec = latLngToVector3(city.lat, city.lng, 1).normalize();
    const currentDist = Math.max(200, Math.min(240, camera.position.length()));
    cameraAnim = {
      startPos: camera.position.clone(),
      endPos: targetVec.multiplyScalar(currentDist),
      progress: 0
    };
  }

  function getCountryOverviewCamPos(countryCode, dist = 390) {
    const code = String(countryCode || '').toUpperCase();
    const citiesInCountry = cachedCities.filter(
      (c) => String(c.country_code || '').toUpperCase() === code
    );
    if (!citiesInCountry.length) return getJapanOverviewCamPos(dist);
    const countryMap = new Map(
      (cachedCountries || [])
        .filter((c) => c?.country_code)
        .map((c) => [String(c.country_code).toUpperCase(), c])
    );
    const coord = resolveCountryCoord(code, citiesInCountry, countryMap);
    return latLngToVector3(coord.lat, coord.lng, 1).normalize().multiplyScalar(dist);
  }

  function focusCountry(country, { distance = 390 } = {}) {
    const code = String(country?.country_code || '').toUpperCase();
    const citiesInCountry = cachedCities.filter(
      (c) => String(c.country_code || '').toUpperCase() === code
    );
    const rep = citiesInCountry[0];
    if (!rep) return;

    activeCountryCode = code || null;
    activeCityKey = null;
    updatePinVisibility();

    const countryMap = new Map(
      (cachedCountries || [])
        .filter((c) => c?.country_code)
        .map((c) => [String(c.country_code).toUpperCase(), c])
    );
    const coord = resolveCountryCoord(code, citiesInCountry, countryMap);
    const targetVec = latLngToVector3(coord.lat, coord.lng, 1).normalize();
    cameraAnim = {
      startPos: camera.position.clone(),
      endPos: targetVec.multiplyScalar(distance),
      progress: 0
    };
  }

  const raycaster = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  renderer.domElement.addEventListener('click', (e) => {
    mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(mouse, camera);

    const visibleDots = [
      ...countryPinItems.filter((i) => i.dot.visible).map((i) => i.dot),
      ...cityPinItems.filter((i) => i.dot.visible).map((i) => i.dot)
    ];

    const hits = raycaster.intersectObjects(visibleDots);
    if (hits.length > 0) {
      const hitData = hits[0].object.userData;
      if (hitData?.kind === 'country') {
        clearSearchPin();
        const code = hitData.countryCode ? String(hitData.countryCode).toUpperCase() : null;
        activeCountryCode = code;
        activeCityKey = null;
        updatePinVisibility();

        const countryObj =
          cachedCountries.find((c) => String(c.country_code || '').toUpperCase() === code) || {
            country_code: code
          };
        focusCountry(countryObj);

        if (onCountrySelect) {
          onCountrySelect(countryObj, hitData.city);
        } else if (onPinSelect && hitData?.city) {
          onPinSelect(hitData.city);
        }
        return;
      }

      if (hitData?.city && onPinSelect) {
        clearSearchPin();
        activeCountryCode = hitData.city.country_code
          ? String(hitData.city.country_code).toUpperCase()
          : null;
        activeCityKey = hitData.kind === 'city' ? getCityKey(hitData.city) : null;
        updatePinVisibility();
        onPinSelect(hitData.city);
      }
    }
  });

  document.getElementById('btn-reset-view')?.addEventListener('click', () => {
    const prevCountryCode = activeCountryCode ? String(activeCountryCode).toUpperCase() : null;
    activeCityKey = null;
    clearSearchPin();
    setVisitedHighlightMode(false);
    const badge = document.getElementById('btn-visited-countries');
    if (badge) {
      badge.classList.remove('is-active');
      badge.setAttribute('aria-pressed', 'false');
    }
    updatePinVisibility();
    cameraAnim = {
      startPos: camera.position.clone(),
      endPos: prevCountryCode
        ? getCountryOverviewCamPos(prevCountryCode, 390)
        : getJapanOverviewCamPos(390),
      progress: 0
    };
    onResetClick?.(prevCountryCode);
  });

  function updateCountryLabels() {
    const dist = camera.position.length();
    const camDir = camera.position.clone().normalize();
    countryLabels.forEach((obj) => {
      const worldPos = obj.getWorldPosition(new THREE.Vector3()).normalize();
      obj.visible = worldPos.dot(camDir) > 0.25 && dist < 220;
    });
    if (searchPinLabelObj) {
      const worldPos = searchPinLabelObj.getWorldPosition(new THREE.Vector3()).normalize();
      searchPinLabelObj.visible = worldPos.dot(camDir) > 0.15;
    }
  }

  function animate(now = 0) {
    requestAnimationFrame(animate);
    if (cameraAnim) {
      cameraAnim.progress = Math.min(1, cameraAnim.progress + 0.03);
      const ease = 1 - Math.pow(1 - cameraAnim.progress, 3);
      camera.position.lerpVectors(cameraAnim.startPos, cameraAnim.endPos, ease);
      if (cameraAnim.progress >= 1) cameraAnim = null;
    }
    controls.update();
    updatePinVisibility();
    updateCountryLabels();

    const pulse = 1 + Math.sin(now * 0.006) * 0.22;
    cityPinItems.forEach((item) => {
      const isSelected = activeCityKey && item.cityKey === activeCityKey;
      item.ring.scale.setScalar(isSelected ? pulse : 1);
      item.ring.material.color.setHex(isSelected ? 0xfacc15 : 0xffffff);
    });
    if (searchPinRing) {
      searchPinRing.scale.setScalar(1 + Math.sin(now * 0.008) * 0.25);
    }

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
        buildCountryOverlays(countriesGeo, travelData);
      }
    } catch (_) {}
  }

  return {
    renderPins,
    focusCity,
    focusCountry,
    setActiveCountry,
    clearActiveCity,
    setSearchPin,
    clearSearchPin,
    setVisitedHighlightMode,
    loadEarthAssets
  };
}