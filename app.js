const THREE = window.THREE;
const OrbitControls = window.OrbitControls;
const CSS2DRenderer = window.CSS2DRenderer;
const CSS2DObject = window.CSS2DObject;
const STORAGE_KEY = 'voyage_log_custom_data_v1';

let travelData = { countries: [], cities: [] };

const container = document.getElementById('globe-container');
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

const GLOBE_RADIUS = 100;

const fallbackSphere = new THREE.Mesh(
  new THREE.SphereGeometry(GLOBE_RADIUS, 64, 64),
  new THREE.MeshStandardMaterial({ color: 0x0b3b6e, roughness: 0.75 })
);
globeGroup.add(fallbackSphere);

function buildStarfield() {
  const count = 1600;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const r = 560 + Math.random() * 480;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi);
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({ color: 0xe2e8f0, size: 1.5, transparent: true, opacity: 0.7 });
  scene.add(new THREE.Points(geo, mat));
}
buildStarfield();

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

  return {
    lat: sumLat / largestRing.length,
    lng: sumLng / largestRing.length,
    areaScore: maxLen
  };
}

const countryLabels = [];
const countryLabelGroup = new THREE.Group();
globeGroup.add(countryLabelGroup);

function clearCountryLabels() {
  while (countryLabelGroup.children.length) {
    countryLabelGroup.remove(countryLabelGroup.children[0]);
  }
  countryLabels.length = 0;
}

function buildCountryLabels(countriesGeo) {
  clearCountryLabels();
  if (!window.topojson || !countriesGeo?.features) return;

  const visitedCodes = new Set([
    ...(travelData.countries || []).map((c) => c.country_code),
    ...(travelData.cities || []).map((c) => c.country_code)
  ]);

  const nameAlias = {
    'United States of America': 'United States',
    'United Kingdom': 'United Kingdom',
    'South Korea': 'South Korea',
    'Dem. Rep. Korea': 'North Korea',
    Japan: 'Japan',
    Thailand: 'Thailand',
    Philippines: 'Philippines',
    France: 'France'
  };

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

    const displayName = nameAlias[rawName] || rawName;
    const isVisited =
      visitedNameSet.has(rawName.toLowerCase()) ||
      visitedNameSet.has(displayName.toLowerCase()) ||
      (rawName === 'Japan' && visitedCodes.has('JP')) ||
      (rawName === 'Thailand' && visitedCodes.has('TH')) ||
      (rawName === 'Philippines' && visitedCodes.has('PH')) ||
      (rawName === 'France' && visitedCodes.has('FR'));

    const el = document.createElement('div');
    el.className = `country-label ${isVisited ? 'is-visited' : ''}`;
    el.textContent = displayName;

    const obj = new CSS2DObject(el);
    obj.position.copy(latLngToVector3(center.lat, center.lng, GLOBE_RADIUS + 2.4));
    obj.userData = { areaScore: center.areaScore, isVisited };

    countryLabelGroup.add(obj);
    countryLabels.push(obj);
  });
}

function updateCountryLabels() {
  const dist = camera.position.length();
  const camDir = camera.position.clone().normalize();

  countryLabels.forEach((obj) => {
    const worldPos = obj.getWorldPosition(new THREE.Vector3()).normalize();
    const facingFront = worldPos.dot(camDir) > 0.25;
    const showByZoom = dist < 220;
    obj.visible = facingFront && showByZoom;
  });
}

async function buildEarth() {
  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('anonymous');
  const loadTex = (url) =>
    new Promise((resolve, reject) => loader.load(url, resolve, undefined, reject));

  const colorUrl = 'https://cdn.jsdelivr.net/npm/three-globe/example/img/earth-blue-marble.jpg';
  const bumpUrl = 'https://cdn.jsdelivr.net/npm/three-globe/example/img/earth-topology.png';

  let earthTex = null;
  let bumpTex = null;
  try {
    earthTex = await loadTex(colorUrl);
    earthTex.colorSpace = THREE.SRGBColorSpace;
    earthTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  } catch (err) {
    console.warn('衛星テクスチャ取得失敗:', err);
  }
  try {
    bumpTex = await loadTex(bumpUrl);
  } catch (err) {
    console.warn('バンプテクスチャ取得失敗:', err);
  }

  if (earthTex) {
    fallbackSphere.material = new THREE.MeshStandardMaterial({
      map: earthTex,
      bumpMap: bumpTex,
      bumpScale: bumpTex ? 1.1 : 0,
      roughness: 0.72,
      metalness: 0.04
    });
    fallbackSphere.material.needsUpdate = true;
  }

  const atmosphere = new THREE.Mesh(
    new THREE.SphereGeometry(GLOBE_RADIUS + 4.2, 64, 64),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.13,
      side: THREE.BackSide
    })
  );
  globeGroup.add(atmosphere);

  try {
    const res = await fetch('https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json');
    if (!res.ok) throw new Error(`TopoJSON HTTP ${res.status}`);
    const world = await res.json();
    const countriesGeo = topojson.feature(world, world.objects.countries);
    buildCountryLabels(countriesGeo);
  } catch (err) {
    console.warn('国名ラベル用 TopoJSON 取得失敗:', err);
  }
}

const pinMeshes = [];
const pinGroup = new THREE.Group();
globeGroup.add(pinGroup);

function renderCityPins() {
  pinMeshes.length = 0;
  while (pinGroup.children.length) pinGroup.remove(pinGroup.children[0]);

  travelData.cities.forEach((city) => {
    const pos = latLngToVector3(city.lat, city.lng, GLOBE_RADIUS + 1.8);
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(1.9, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 })
    );
    dot.position.copy(pos);
    dot.userData = { city };

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.7, 3.8, 24),
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.95 })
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

function focusCityOnGlobe(city) {
  const targetVec = latLngToVector3(city.lat, city.lng, 1).normalize();
  const currentDist = Math.max(230, Math.min(350, camera.position.length()));
  cameraAnim = {
    startPos: camera.position.clone(),
    endPos: targetVec.multiplyScalar(currentDist),
    progress: 0
  };
}

function renderCitySpots(spots) {
  const spotsContainer = document.getElementById('city-spots');
  if (!spotsContainer) return;

  const spotLabels = {
    world_heritage: '世界遺産',
    landmark: '観光スポット',
    restaurant: 'レストラン',
    cafe: 'カフェ',
    goods: '雑貨'
  };

  spotsContainer.innerHTML = '';
  const list = Array.isArray(spots) ? spots : [];
  if (!list.length) return;

  list.forEach((s) => {
    const block = document.createElement('div');
    block.className = 'panel-spot-block';

    const title = document.createElement('div');
    title.className = 'panel-spot-title';
    title.textContent = `[${spotLabels[s.type] || s.type}] ${s.name}`;
    block.appendChild(title);

    const photos = Array.isArray(s.photos) ? s.photos : [];
    if (photos.length) {
      const imgsWrap = document.createElement('div');
      imgsWrap.className = 'panel-spot-photos';

      photos.forEach((p) => {
        const img = document.createElement('img');
        img.src = p.url;
        img.alt = p.caption || s.name;
        img.loading = 'lazy';
        imgsWrap.appendChild(img);
      });

      block.appendChild(imgsWrap);
    }

    spotsContainer.appendChild(block);
  });
}

function getCityDedupKey(city) {
  const name = (city.city_name_en || city.city_name || '').trim().toLowerCase();
  return `${city.country_code || ''}__${name}`;
}

function selectCity(city, shouldFocus = true) {
  if (shouldFocus) focusCityOnGlobe(city);
  const country = travelData.countries.find((c) => c.country_code === city.country_code);
  const countryLabel = country
    ? `${country.country_name} / ${country.country_name_en || ''}`
    : city.country_code;

  document.getElementById('city-country-badge').textContent = countryLabel;
  document.getElementById('city-name').textContent = city.city_name;
  document.getElementById('city-sub-en').textContent =
    `${city.city_name_en || ''}${country?.country_name_en ? `, ${country.country_name_en}` : ''}`;
  document.getElementById('city-coords').textContent = `${city.lat.toFixed(4)}° N, ${city.lng.toFixed(4)}° E`;
  document.getElementById('city-visits').textContent = `${city.visit_count || 1}回`;
  document.getElementById('city-photo-count').textContent = `${(city.photos || []).length}枚`;
  document.getElementById('city-visit-dates').textContent = `訪問時期: ${city.visit_dates || '-'}`;
  document.getElementById('city-companions').textContent = city.companions ? `同行: ${city.companions}` : '';
  document.getElementById('city-highlights').textContent = city.highlights ? `ハイライト: ${city.highlights}` : '';

  renderCitySpots(city.spots || []);

  document.getElementById('city-summary').textContent = city.summary || '';
  renderPhotos('city-photos', city.photos || []);

  if (country) {
    const rawCountryCities = travelData.cities.filter((c) => c.country_code === country.country_code);
    const countryCities = [];
    const seenCityKeys = new Set();

    for (const c of rawCountryCities) {
      const key = getCityDedupKey(c);
      if (seenCityKeys.has(key)) continue;
      seenCityKeys.add(key);
      countryCities.push(c);
    }

    const allPhotos = countryCities.flatMap((c) =>
      (c.photos || []).map((p) => ({ ...p, caption: `${c.city_name} - ${p.caption}` }))
    );

    document.getElementById('country-region-badge').textContent = country.region || 'WORLD';
    document.getElementById('country-name').textContent = country.country_name;
    document.getElementById('country-sub-en').textContent = country.country_name_en || '';
    document.getElementById('country-city-count').textContent = `${countryCities.length}都市`;
    document.getElementById('country-photo-count').textContent = `${allPhotos.length}枚`;
    document.getElementById('country-memo').textContent = country.memo || '';

    const tagContainer = document.getElementById('country-city-tags');
    tagContainer.innerHTML = '';
    countryCities.forEach((c) => {
      const span = document.createElement('span');
      span.className = 'city-tag';
      span.textContent = c.city_name_en ? `${c.city_name} (${c.city_name_en})` : c.city_name;
      span.onclick = () => {
        switchTab('city');
        selectCity(c);
      };
      tagContainer.appendChild(span);
    });

    renderPhotos('country-photos', allPhotos);
  }
}

function renderPhotos(containerId, photos) {
  const grid = document.getElementById(containerId);
  grid.innerHTML = '';
  photos.forEach((p) => {
    const card = document.createElement('div');
    card.className = 'photo-card';
    card.innerHTML = `
      <img src="${p.url}" alt="${p.caption || ''}" loading="lazy" />
      <div class="photo-caption">${p.caption || ''}</div>
    `;
    grid.appendChild(card);
  });
}

function switchTab(tabName) {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.getElementById('view-city').classList.toggle('hidden', tabName !== 'city');
  document.getElementById('view-country').classList.toggle('hidden', tabName !== 'country');
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

const searchInput = document.getElementById('search-input');
const searchResults = document.getElementById('search-results');

searchInput.addEventListener('input', () => {
  const q = searchInput.value.trim().toLowerCase();
  if (!q) {
    searchResults.classList.add('hidden');
    return;
  }

  const matches = travelData.cities.filter((city) => {
    const country = travelData.countries.find((c) => c.country_code === city.country_code);
    return (
      (city.city_name || '').toLowerCase().includes(q) ||
      (city.city_name_en || '').toLowerCase().includes(q) ||
      (country?.country_name || '').toLowerCase().includes(q) ||
      (country?.country_name_en || '').toLowerCase().includes(q)
    );
  });

  const uniqueMatches = [];
  const seenCities = new Set();
  for (const city of matches) {
    const key = getCityDedupKey(city);
    if (seenCities.has(key)) continue;
    seenCities.add(key);
    uniqueMatches.push(city);
  }

  searchResults.innerHTML = '';
  uniqueMatches.forEach((city) => {
    const country = travelData.countries.find((c) => c.country_code === city.country_code);
    const li = document.createElement('li');
    const enLabel = [city.city_name_en, country?.country_name_en].filter(Boolean).join(', ');
    li.innerHTML = `<span>${city.city_name}</span><small>${enLabel}</small>`;
    li.onclick = () => {
      searchInput.value = '';
      searchResults.classList.add('hidden');
      switchTab('city');
      selectCity(city);
    };
    searchResults.appendChild(li);
  });

  searchResults.classList.toggle('hidden', uniqueMatches.length === 0);
});

const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();
renderer.domElement.addEventListener('click', (e) => {
  mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(mouse, camera);
  const hits = raycaster.intersectObjects(pinMeshes);
  if (hits.length > 0) {
    switchTab('city');
    selectCity(hits[0].object.userData.city);
  }
});

document.getElementById('btn-reset-view').addEventListener('click', () => {
  cameraAnim = {
    startPos: camera.position.clone(),
    endPos: getJapanOverviewCamPos(350),
    progress: 0
  };
});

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

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  labelRenderer.setSize(window.innerWidth, window.innerHeight);
});

function mergeSavedData(baseData) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return baseData;
    const saved = JSON.parse(raw);

    const countryMap = new Map((baseData.countries || []).map((c) => [c.country_code, { ...c }]));
    (saved.countries || []).forEach((c) => {
      const prev = countryMap.get(c.country_code) || {};
      countryMap.set(c.country_code, {
        ...prev,
        ...c,
        visits: Array.isArray(c.visits) ? c.visits : (prev.visits || [])
      });
    });

    const cityMap = new Map();
    const putCity = (c) => {
      const key = getCityDedupKey(c);
      const prev = cityMap.get(key);
      if (!prev) {
        cityMap.set(key, { ...c });
        return;
      }
      const mergedPhotos = [...(prev.photos || []), ...(c.photos || [])].filter((p, idx, arr) =>
        arr.findIndex((x) => x.url === p.url) === idx
      );
      const mergedSpots = [...(prev.spots || []), ...(c.spots || [])];
      cityMap.set(key, {
        ...prev,
        ...c,
        visit_count: Math.max(prev.visit_count || 1, c.visit_count || 1),
        photos: mergedPhotos,
        spots: mergedSpots
      });
    };

    (baseData.cities || []).forEach(putCity);
    (saved.cities || []).forEach(putCity);

    return {
      countries: Array.from(countryMap.values()),
      cities: Array.from(cityMap.values())
    };
  } catch (e) {
    return baseData;
  }
}

async function init() {
  animate();

  try {
    const res = await fetch('data.json');
    const baseData = res.ok ? await res.json() : { countries: [], cities: [] };
    travelData = mergeSavedData(baseData);
  } catch (err) {
    console.warn('data.json 読み込み失敗:', err);
  }

  renderCityPins();

  const japanCity = travelData.cities.find((c) => c.country_code === 'JP') || travelData.cities[0];
  if (japanCity) {
    selectCity(japanCity, false);
  }

  await buildEarth();
}

init();