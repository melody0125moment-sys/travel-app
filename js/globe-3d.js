const THREE = window.THREE;
const OrbitControls = window.OrbitControls;
const CSS2DRenderer = window.CSS2DRenderer;
const CSS2DObject = window.CSS2DObject;

const GLOBE_RADIUS = 100;
const CITY_EXPAND_DISTANCE = 250;
const CACHE_NAME = 'voyage-globe-assets-v1';

const ASSETS = {
  earth: [
    'https://cdn.jsdelivr.net/npm/three-globe/example/img/earth-blue-marble.jpg',
    'https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg'
  ],
  bump: [
    'https://cdn.jsdelivr.net/npm/three-globe/example/img/earth-topology.png',
    'https://unpkg.com/three-globe/example/img/earth-topology.png'
  ],
  geo: [
    'https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json',
    'https://unpkg.com/world-atlas@2/countries-110m.json'
  ]
};

const dnEn = typeof Intl?.DisplayNames === 'function' ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
const dnJa = typeof Intl?.DisplayNames === 'function' ? new Intl.DisplayNames(['ja'], { type: 'region' }) : null;
const normName = (s) => String(s || '').trim().toLowerCase().replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9faf]+/g, ' ').trim();

const ISO_NUMERIC_TO_ALPHA2 = {
  '004': 'AF', '008': 'AL', '010': 'AQ', '012': 'DZ', '020': 'AD', '024': 'AO', '031': 'AZ', '032': 'AR',
  '036': 'AU', '040': 'AT', '044': 'BS', '048': 'BH', '050': 'BD', '051': 'AM', '056': 'BE', '060': 'BM',
  '064': 'BT', '068': 'BO', '070': 'BA', '072': 'BW', '076': 'BR', '084': 'BZ', '090': 'SB', '096': 'BN',
  '100': 'BG', '104': 'MM', '108': 'BI', '112': 'BY', '116': 'KH', '120': 'CM', '124': 'CA', '140': 'CF',
  '144': 'LK', '148': 'TD', '152': 'CL', '156': 'CN', '158': 'TW', '170': 'CO', '174': 'KM', '178': 'CG',
  '180': 'CD', '184': 'CK', '188': 'CR', '191': 'HR', '192': 'CU', '196': 'CY', '203': 'CZ', '204': 'BJ',
  '208': 'DK', '214': 'DO', '218': 'EC', '222': 'SV', '226': 'GQ', '231': 'ET', '232': 'ER', '233': 'EE',
  '242': 'FJ', '246': 'FI', '250': 'FR', '260': 'TF', '262': 'DJ', '266': 'GA', '268': 'GE', '270': 'GM',
  '275': 'PS', '276': 'DE', '288': 'GH', '300': 'GR', '304': 'GL', '308': 'GD', '316': 'GU', '320': 'GT',
  '324': 'GN', '328': 'GY', '332': 'HT', '340': 'HN', '344': 'HK', '348': 'HU', '352': 'IS', '356': 'IN',
  '360': 'ID', '364': 'IR', '368': 'IQ', '372': 'IE', '376': 'IL', '380': 'IT', '384': 'CI', '388': 'JM',
  '392': 'JP', '398': 'KZ', '400': 'JO', '404': 'KE', '408': 'KP', '410': 'KR', '414': 'KW', '417': 'KG',
  '418': 'LA', '422': 'LB', '426': 'LS', '428': 'LV', '430': 'LR', '434': 'LY', '440': 'LT', '442': 'LU',
  '450': 'MG', '454': 'MW', '458': 'MY', '462': 'MV', '466': 'ML', '478': 'MR', '480': 'MU', '484': 'MX',
  '496': 'MN', '498': 'MD', '499': 'ME', '504': 'MA', '508': 'MZ', '512': 'OM', '516': 'NA', '524': 'NP',
  '528': 'NL', '540': 'NC', '548': 'VU', '554': 'NZ', '558': 'NI', '562': 'NE', '566': 'NG', '578': 'NO',
  '586': 'PK', '591': 'PA', '598': 'PG', '600': 'PY', '604': 'PE', '608': 'PH', '616': 'PL', '620': 'PT',
  '624': 'GW', '630': 'PR', '634': 'QA', '642': 'RO', '643': 'RU', '646': 'RW', '682': 'SA', '686': 'SN',
  '688': 'RS', '694': 'SL', '702': 'SG', '703': 'SK', '704': 'VN', '705': 'SI', '706': 'SO', '710': 'ZA',
  '716': 'ZW', '724': 'ES', '728': 'SS', '729': 'SD', '740': 'SR', '748': 'SZ', '752': 'SE', '756': 'CH',
  '760': 'SY', '762': 'TJ', '764': 'TH', '768': 'TG', '780': 'TT', '784': 'AE', '788': 'TN', '792': 'TR',
  '795': 'TM', '800': 'UG', '804': 'UA', '807': 'MK', '818': 'EG', '826': 'GB', '834': 'TZ', '840': 'US',
  '854': 'BF', '858': 'UY', '860': 'UZ', '862': 'VE', '887': 'YE', '894': 'ZM'
};

function resolveCountryNameJa(feature, cachedCountries = []) {
  const rawName = String(feature?.properties?.name || '').trim();
  const norm = normName(rawName);

  const matched = cachedCountries.find(
    (c) =>
      (norm && normName(c?.country_name_en) === norm) ||
      (norm && normName(c?.country_name) === norm)
  );
  if (matched?.country_name) {
    return String(matched.country_name).trim();
  }

  const numId = String(feature?.id ?? '').padStart(3, '0');
  const alpha2 =
    String(
      feature?.properties?.['ISO3166-1-Alpha-2'] ||
      feature?.properties?.iso_a2 ||
      ISO_NUMERIC_TO_ALPHA2[numId] ||
      ''
    )
      .trim()
      .toUpperCase();

  if (alpha2 && alpha2 !== '-99' && dnJa) {
    const ja = dnJa.of(alpha2);
    if (ja && ja !== alpha2) return ja;
  }

  return rawName;
}

function hasCityVisitsForPin(city) {
  if (!city) return false;
  if (Array.isArray(city.visits)) return city.visits.length > 0;
  if (city.visit_count !== undefined && city.visit_count !== null && city.visit_count !== '') {
    return Number(city.visit_count) > 0;
  }
  return Boolean(city.visit_dates || city.companions);
}

async function fetchBlob(urls, timeoutMs = 2500) {
  const cache = typeof caches !== 'undefined' ? await caches.open(CACHE_NAME).catch(() => null) : null;
  for (const url of urls) {
    const hit = cache ? await cache.match(url).catch(() => null) : null;
    if (hit?.ok) return hit.blob();
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ac.signal, mode: 'cors', credentials: 'omit' });
      if (!res.ok) continue;
      const blob = await res.blob();
      if (cache && blob.size) cache.put(url, new Response(blob)).catch(() => {});
      return blob;
    } catch (_) {} finally { clearTimeout(t); }
  }
  return null;
}

function blobToTex(blob, loader, srgb = false) {
  return new Promise((resolve, reject) => {
    const u = URL.createObjectURL(blob);
    loader.load(
      u,
      (tex) => { URL.revokeObjectURL(u); if (srgb) tex.colorSpace = THREE.SRGBColorSpace; resolve(tex); },
      undefined,
      (e) => { URL.revokeObjectURL(u); reject(e); }
    );
  });
}

function pointInRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect = ((yi > lat) !== (yj > lat)) && (lng < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function findCountryFeatureAt(geo, lat, lng) {
  if (!geo?.features) return null;
  for (const f of geo.features) {
    const g = f?.geometry;
    if (!g) continue;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const poly of polys) {
      const outer = poly?.[0];
      if (!outer || outer.length < 3) continue;
      if (!pointInRing(lng, lat, outer)) continue;
      const inHole = poly.slice(1).some((hole) => hole?.length >= 3 && pointInRing(lng, lat, hole));
      if (!inHole) return f;
    }
  }
  return null;
}

export function createGlobe({ container, onPinSelect, onCountrySelect, onResetClick }) {
  const getViewportRect = () => {
    const rect = container.getBoundingClientRect();
    return {
      left: rect.left || 0,
      top: rect.top || 0,
      width: Math.max(1, Math.round(rect.width || window.innerWidth)),
      height: Math.max(1, Math.round(rect.height || window.innerHeight))
    };
  };

  const scene = new THREE.Scene();
  const initialVp = getViewportRect();
  const camera = new THREE.PerspectiveCamera(42, initialVp.width / initialVp.height, 0.1, 1400);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(initialVp.width, initialVp.height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  Object.assign(renderer.domElement.style, { width: '100%', height: '100%', display: 'block' });
  container.appendChild(renderer.domElement);

  const labelRenderer = new CSS2DRenderer();
  labelRenderer.setSize(initialVp.width, initialVp.height);
  Object.assign(labelRenderer.domElement.style, {
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
    pointerEvents: 'none',
    zIndex: '5'
  });
  container.appendChild(labelRenderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  Object.assign(controls, {
    enableDamping: true,
    dampingFactor: 0.12,
    rotateSpeed: 0.45,
    zoomSpeed: 0.7,
    enablePan: false,
    minDistance: 155,
    maxDistance: 540
  });

  scene.add(new THREE.AmbientLight(0xdbeafe, 0.95));
  const sun = new THREE.DirectionalLight(0xffffff, 1.7); sun.position.set(240, 150, 260); scene.add(sun);
  const rim = new THREE.DirectionalLight(0x38bdf8, 0.45); rim.position.set(-220, -90, -180); scene.add(rim);

  const globeGroup = new THREE.Group(); scene.add(globeGroup);
  const earthMesh = new THREE.Mesh(
    new THREE.SphereGeometry(GLOBE_RADIUS, 64, 64),
    new THREE.MeshStandardMaterial({ color: 0x0b3b6e, roughness: 0.75 })
  );
  earthMesh.renderOrder = 0;
  globeGroup.add(earthMesh);
  globeGroup.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(GLOBE_RADIUS + 4.2, 48, 48),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.13, side: THREE.BackSide })
    )
  );

  const starPos = new Float32Array(1600 * 3);
  for (let i = 0; i < 1600; i++) {
    const r = 560 + Math.random() * 480, th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
    starPos[i * 3] = r * Math.sin(ph) * Math.cos(th);
    starPos[i * 3 + 1] = r * Math.cos(ph);
    starPos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xe2e8f0, size: 1.5, transparent: true, opacity: 0.7 })));

  const latLngToVec = (lat, lng, r = GLOBE_RADIUS) => {
    const phi = (90 - lat) * Math.PI / 180, theta = (lng + 180) * Math.PI / 180;
    return new THREE.Vector3(-r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta));
  };
  const vecToLatLng = (vec) => {
    const n = vec.clone().normalize();
    const lat = 90 - (Math.acos(THREE.MathUtils.clamp(n.y, -1, 1)) * 180) / Math.PI;
    let lng = (Math.atan2(n.z, -n.x) * 180) / Math.PI - 180;
    if (lng < -180) lng += 360;
    if (lng > 180) lng -= 360;
    return { lat, lng };
  };
  const japanCam = (dist = 300) => latLngToVec(36.2, 138.2, 1).normalize().multiplyScalar(dist);
  camera.position.copy(japanCam(300));

  const labelGroup = new THREE.Group(), overlayGroup = new THREE.Group(), pinGroup = new THREE.Group(), searchGroup = new THREE.Group();
  overlayGroup.visible = false;
  overlayGroup.renderOrder = 2;
  globeGroup.add(labelGroup, overlayGroup, pinGroup, searchGroup);

  const countryLabels = [], cityPins = [], countryPins = [];
  let cachedCities = [], cachedCountries = [], activeCountryCode = null, activeCityKey = null, cameraAnim = null, countryFocus = true;
  let cachedGeo = null;
  let visitedHighlightEnabled = false;
  let searchRing = null, searchLabel = null;

  const getVisitedNames = (data) => {
    const set = new Set();
    const codes = new Set(
      [...(data?.countries || []), ...(data?.cities || [])]
        .map((x) => String(x?.country_code || '').toUpperCase())
        .filter(Boolean)
    );
    (data?.countries || []).forEach((c) =>
      [c?.country_name_en, c?.country_name, c?.country_code]
        .map(normName)
        .filter(Boolean)
        .forEach((n) => set.add(n))
    );
    codes.forEach((code) => {
      set.add(normName(code));
      [dnEn?.of(code), dnJa?.of(code)]
        .map(normName)
        .filter(Boolean)
        .forEach((n) => set.add(n));
    });
    return set;
  };

  const isVisitedFeature = (f, names) => {
    const n = normName(f?.properties?.name);
    if (!n) return false;
    const compact = n.replace(/\s+/g, '');
    if (names.has(n) || names.has(compact)) return true;
    for (const target of names) {
      if (target.length >= 4 && (n.startsWith(target) || target.startsWith(n))) return true;
    }
    return false;
  };

  const featureCenter = (g) => {
    let ring = [];
    const pick = (rings) => rings.forEach((r) => { if (r.length > ring.length) ring = r; });
    if (g?.type === 'Polygon') pick(g.coordinates); else if (g?.type === 'MultiPolygon') g.coordinates.forEach(pick);
    if (!ring.length) return null;
    const sum = ring.reduce((a, [lng, lat]) => ({ lat: a.lat + lat, lng: a.lng + lng }), { lat: 0, lng: 0 });
    return { lat: sum.lat / ring.length, lng: sum.lng / ring.length };
  };

  function buildGeoLayers(geo, data) {
    labelGroup.clear();
    overlayGroup.clear();
    countryLabels.length = 0;
    if (!geo?.features) return;

    const names = getVisitedNames(data);
    const fillMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const lineMat = new THREE.LineBasicMaterial({
      color: 0x6ee7b7,
      transparent: true,
      opacity: 0.85
    });

    const pushSubdividedTri = (pos, a2, b2, c2, depth = 0) => {
      const span = Math.max(
        Math.abs(a2.x - b2.x), Math.abs(a2.y - b2.y),
        Math.abs(b2.x - c2.x), Math.abs(b2.y - c2.y),
        Math.abs(c2.x - a2.x), Math.abs(c2.y - a2.y)
      );
      if (depth < 3 && span > 8) {
        const ab = new THREE.Vector2((a2.x + b2.x) * 0.5, (a2.y + b2.y) * 0.5);
        const bc = new THREE.Vector2((b2.x + c2.x) * 0.5, (b2.y + c2.y) * 0.5);
        const ca = new THREE.Vector2((c2.x + a2.x) * 0.5, (c2.y + a2.y) * 0.5);
        pushSubdividedTri(pos, a2, ab, ca, depth + 1);
        pushSubdividedTri(pos, b2, bc, ab, depth + 1);
        pushSubdividedTri(pos, c2, ca, bc, depth + 1);
        pushSubdividedTri(pos, ab, bc, ca, depth + 1);
        return;
      }
      [a2, b2, c2].forEach((p) => {
        const v = latLngToVec(p.y, p.x, GLOBE_RADIUS + 0.65);
        pos.push(v.x, v.y, v.z);
      });
    };

    geo.features.forEach((f) => {
      const visited = isVisitedFeature(f, names);
      const c = featureCenter(f.geometry);
      if (f.properties?.name && c) {
        const el = document.createElement('div');
        el.className = `country-label ${visited ? 'is-visited' : ''}`;
        el.textContent = resolveCountryNameJa(f, data?.countries || []);
        const obj = new CSS2DObject(el);
        obj.position.copy(latLngToVec(c.lat, c.lng, GLOBE_RADIUS + 2.4));
        labelGroup.add(obj);
        countryLabels.push(obj);
      }
      if (!visited) return;

      const polys =
        f.geometry?.type === 'Polygon'
          ? [f.geometry.coordinates]
          : f.geometry?.type === 'MultiPolygon'
            ? f.geometry.coordinates
            : [];

      polys.forEach((poly) => {
        const outer = poly?.[0];
        if (!outer || outer.length < 3) return;
        const line = new THREE.LineLoop(
          new THREE.BufferGeometry().setFromPoints(
            outer.map(([lng, lat]) => latLngToVec(lat, lng, GLOBE_RADIUS + 0.95))
          ),
          lineMat
        );
        line.renderOrder = 3;
        overlayGroup.add(line);
        try {
          const contour = outer.map(([lng, lat]) => new THREE.Vector2(lng, lat));
          const holes = poly.slice(1).map((r) => r.map(([lng, lat]) => new THREE.Vector2(lng, lat)));
          const tris = THREE.ShapeUtils.triangulateShape(contour, holes);
          const pts = [...contour, ...holes.flat()];
          const pos = [];
          for (const [a, b, cIdx] of tris) {
            const [pa, pb, pc] = [pts[a], pts[b], pts[cIdx]];
            if (!pa || !pb || !pc) continue;
            pushSubdividedTri(pos, pa, pb, pc, 0);
          }
          if (pos.length) {
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
            const mesh = new THREE.Mesh(g, fillMat);
            mesh.renderOrder = 2;
            overlayGroup.add(mesh);
          }
        } catch (_) {}
      });
    });
  }

  const pinTex = (() => {
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 160;
    const ctx = cv.getContext('2d'); if (!ctx) return null;
    ctx.beginPath(); ctx.moveTo(64, 154); ctx.bezierCurveTo(64, 154, 24, 98, 24, 62); ctx.arc(64, 62, 40, Math.PI, 0); ctx.bezierCurveTo(104, 98, 64, 154, 64, 154);
    const g = ctx.createLinearGradient(0, 20, 0, 154); g.addColorStop(0, '#ff7a45'); g.addColorStop(1, '#ea431c');
    ctx.fillStyle = g; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,.92)'; ctx.stroke();
    ctx.beginPath(); ctx.arc(64, 62, 13, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();

  const clearSearchPin = () => { searchGroup.clear(); searchRing = null; searchLabel = null; };
  const setSearchPin = ({ lat, lng, label = '' } = {}) => {
    clearSearchPin();
    const [la, lo] = [Number(lat), Number(lng)];
    if (!Number.isFinite(la) || !Number.isFinite(lo)) return;
    const n = latLngToVec(la, lo, 1).normalize(), pos = n.clone().multiplyScalar(GLOBE_RADIUS + 1.5);
    searchRing = new THREE.Mesh(
      new THREE.RingGeometry(1, 1.55, 24),
      new THREE.MeshBasicMaterial({ color: 0xff6b3d, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    searchRing.position.copy(pos); searchRing.lookAt(0, 0, 0); searchGroup.add(searchRing);
    if (pinTex) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: pinTex, transparent: true, depthWrite: false }));
      sp.center.set(0.5, 0.04); sp.position.copy(pos); sp.scale.set(6, 7.5, 1); searchGroup.add(sp);
    }
    if (label) {
      const el = document.createElement('div');
      el.style.pointerEvents = 'none';
      const vp = getViewportRect();
      const isMobile = window.matchMedia('(max-width: 768px)').matches || vp.height > vp.width;
      const pill = Object.assign(document.createElement('span'), {
        className: 'country-label is-visited',
        textContent: label
      });
      Object.assign(pill.style, {
        display: 'inline-block',
        background: 'rgba(234,67,28,.92)',
        color: '#fff',
        border: '1px solid rgba(255,255,255,.75)',
        padding: '1px 7px',
        borderRadius: '999px',
        fontSize: '10px',
        fontWeight: '700',
        whiteSpace: 'nowrap',
        transform: isMobile ? 'translateY(-280%)' : 'translateY(-135%)'
      });
      el.appendChild(pill);
      searchLabel = new CSS2DObject(el);
      searchLabel.position.copy(n.clone().multiplyScalar(GLOBE_RADIUS + (isMobile ? 5.6 : 4.2)));
      searchGroup.add(searchLabel);
    }
  };

  const cityKey = (c) => String(c?.city_id || `${c?.country_code || ''}:${c?.city_name_en || c?.city_name || ''}`);
  const resolveCountryCoord = (code, list, metaMap) => {
    const m = metaMap.get(code);
    if (typeof m?.lat === 'number' && typeof m?.lng === 'number') return { lat: m.lat, lng: m.lng };
    const sum = list.reduce((a, c) => ({ lat: a.lat + Number(c.lat || 0), lng: a.lng + Number(c.lng || 0) }), { lat: 0, lng: 0 });
    return { lat: sum.lat / (list.length || 1), lng: sum.lng / (list.length || 1) };
  };

  function createPin(lat, lng, r, ri, ro, color, userData) {
    const pos = latLngToVec(lat, lng, GLOBE_RADIUS + 1.8);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 12), new THREE.MeshBasicMaterial({ color }));
    dot.position.copy(pos);
    dot.userData = userData;

    const hitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(Math.max(r * 2.0, 1.8), 10, 10),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hitMesh.position.copy(pos);
    hitMesh.userData = userData;

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(ri, ro, 20),
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.92 })
    );
    ring.position.copy(pos);
    ring.lookAt(0, 0, 0);
    pinGroup.add(dot, hitMesh, ring);
    return { dot, hitMesh, ring };
  }

  const updatePinVisibility = () => {
    const expand = camera.position.length() <= CITY_EXPAND_DISTANCE, focused = Boolean(activeCountryCode);
    countryPins.forEach((p) => {
      // 国を選んだときも、他の国の青ピンは残す（選んだ国だけ都市単位の黄色ピン）
      const v =
        !expand &&
        (!focused || String(p.countryCode || '').toUpperCase() !== activeCountryCode);
      p.dot.visible = p.ring.visible = p.hitMesh.visible = v;
    });
    cityPins.forEach((p) => {
      const v = expand || (focused && String(p.countryCode || '').toUpperCase() === activeCountryCode);
      p.dot.visible = p.ring.visible = p.hitMesh.visible = v;
    });
  };

  function renderPins(cities, countries = []) {
    const rawCities = Array.isArray(cities) ? cities : [];
    const hasExplicitVisitInfo = rawCities.some(
      (c) => Array.isArray(c?.visits) || (c?.visit_count !== undefined && c?.visit_count !== null && c?.visit_count !== '')
    );
    cachedCities = hasExplicitVisitInfo
      ? rawCities.filter((c) => hasCityVisitsForPin(c) && Number.isFinite(Number(c?.lat)) && Number.isFinite(Number(c?.lng)))
      : rawCities.filter((c) => Number.isFinite(Number(c?.lat)) && Number.isFinite(Number(c?.lng)));
    cachedCountries = countries || cachedCountries;
    cityPins.length = 0; countryPins.length = 0; pinGroup.clear();
    const metaMap = new Map(cachedCountries.filter((c) => c?.country_code).map((c) => [String(c.country_code).toUpperCase(), c]));
    const groups = new Map();
    cachedCities.forEach((city) => {
      const code = city.country_code || 'UNKNOWN';
      if (!groups.has(code)) groups.set(code, { code, cities: [], rep: city });
      groups.get(code).cities.push(city);
    });
    groups.forEach((g) => {
      const coord = resolveCountryCoord(g.code, g.cities, metaMap), multi = g.cities.length > 1;
      countryPins.push({ ...createPin(coord.lat, coord.lng, multi ? 0.95 : 0.75, multi ? 1.3 : 1.05, multi ? 1.85 : 1.5, 0x38bdf8, { kind: 'country', countryCode: g.code, city: g.rep }), countryCode: g.code, city: g.rep });
    });
    cachedCities.forEach((city) => {
      const k = cityKey(city);
      cityPins.push({ ...createPin(city.lat, city.lng, 0.62, 0.88, 1.28, 0xfacc15, { kind: 'city', cityKey: k, city }), cityKey: k, countryCode: city.country_code, city });
    });
    updatePinVisibility();

    if (cachedGeo) {
      buildGeoLayers(cachedGeo, { countries: cachedCountries, cities: cachedCities });
      overlayGroup.visible = visitedHighlightEnabled;
    }
  }

  const setActiveCountry = (code) => { activeCountryCode = code ? String(code).toUpperCase() : null; updatePinVisibility(); };
  const clearActiveCity = () => { activeCityKey = null; };
  controls.addEventListener('start', () => { cameraAnim = null; });

  const focusCity = (city) => {
    if (!city) return;
    countryFocus = false;
    setActiveCountry(city.country_code);
    activeCityKey = cityKey(city);
    const { width, height } = getViewportRect();
    const isMobile = window.matchMedia('(max-width: 768px)').matches || height > width;
    const minDist = isMobile ? 158 : 200;
    const maxDist = isMobile ? 178 : 240;
    const currentDist = camera.position.length();
    const targetDist = isMobile
      ? Math.max(minDist, Math.min(maxDist, currentDist * 0.85))
      : Math.max(minDist, Math.min(maxDist, currentDist));
    cameraAnim = {
      startPos: camera.position.clone(),
      endPos: latLngToVec(city.lat, city.lng, 1).normalize().multiplyScalar(targetDist),
      progress: 0
    };
  };

  const focusCountry = (country, { distance = 300, zoomIn = false } = {}) => {
    const code = String(country?.country_code || '').toUpperCase();
    const list = cachedCities.filter((c) => String(c.country_code || '').toUpperCase() === code);
    if (!list.length) return;
    countryFocus = true;
    setActiveCountry(code); activeCityKey = null;
    const metaMap = new Map(cachedCountries.filter((c) => c?.country_code).map((c) => [String(c.country_code).toUpperCase(), c]));
    const coord = resolveCountryCoord(code, list, metaMap);
    const { width, height } = getViewportRect();
    // 青ピンを押したときは、都市ピンに分かれるのに合わせてズームインする
    // （今の距離より近づける。近づきすぎないよう下限を置く）
    const currentDist = camera.position.length();
    const finalDist = zoomIn
      ? Math.min(currentDist * 0.9, Math.max(210, Math.min(290, currentDist * 0.72)))
      : height > width
        ? Math.max(distance, 420)
        : distance;
    cameraAnim = { startPos: camera.position.clone(), endPos: latLngToVec(coord.lat, coord.lng, 1).normalize().multiplyScalar(finalDist), progress: 0 };
  };

  const raycaster = new THREE.Raycaster(), mouse = new THREE.Vector2(), projVec = new THREE.Vector3();
  let pointerDownPos = null;

  renderer.domElement.addEventListener('pointerdown', (e) => {
    pointerDownPos = { x: e.clientX, y: e.clientY };
  });

  renderer.domElement.addEventListener('click', (e) => {
    if (pointerDownPos && Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 8) {
      pointerDownPos = null;
      return;
    }
    pointerDownPos = null;

    const vp = getViewportRect();
    const clickX = e.clientX - vp.left;
    const clickY = e.clientY - vp.top;
    mouse.set((clickX / vp.width) * 2 - 1, -(clickY / vp.height) * 2 + 1);
    raycaster.setFromCamera(mouse, camera);

    const visiblePins = [...countryPins, ...cityPins].filter((p) => p.hitMesh.visible);
    let hit = raycaster.intersectObjects(visiblePins.map((p) => p.hitMesh))[0]?.object?.userData;

    if (!hit && visiblePins.length) {
      const isMobile = window.matchMedia('(max-width: 768px)').matches || vp.height > vp.width;
      const thresholdPx = isMobile ? 22 : 14;
      const camDir = camera.position.clone().normalize();
      let bestDist = thresholdPx;
      let bestPin = null;

      for (const p of visiblePins) {
        projVec.copy(p.dot.position);
        const worldDir = projVec.clone().normalize();
        if (worldDir.dot(camDir) < 0.05) continue;
        projVec.project(camera);
        const sx = (projVec.x * 0.5 + 0.5) * vp.width;
        const sy = (-projVec.y * 0.5 + 0.5) * vp.height;
        const d = Math.hypot(sx - clickX, sy - clickY);
        if (d <= bestDist) {
          bestDist = d;
          bestPin = p;
        }
      }
      hit = bestPin?.dot?.userData || null;
    }

    if (hit) {
      clearSearchPin();
      if (hit.kind === 'country') {
        const code = hit.countryCode ? String(hit.countryCode).toUpperCase() : null;
        const countryObj = cachedCountries.find((c) => String(c.country_code || '').toUpperCase() === code) || { country_code: code };
        focusCountry(countryObj, { zoomIn: true }); (onCountrySelect ? onCountrySelect(countryObj, hit.city, { zoomIn: true }) : onPinSelect?.(hit.city));
      } else if (hit.city) {
        setActiveCountry(hit.city.country_code); activeCityKey = hit.kind === 'city' ? cityKey(hit.city) : null; onPinSelect?.(hit.city);
      }
      return;
    }

    // 未登録エリアをクリックしたときもオレンジピンを建てる
    const earthHit = raycaster.intersectObject(earthMesh, false)[0];
    if (!earthHit?.point) return;

    const localPoint = globeGroup.worldToLocal(earthHit.point.clone());
    const { lat, lng } = vecToLatLng(localPoint);
    const feature = findCountryFeatureAt(cachedGeo, lat, lng);
    const featureNameEn = String(feature?.properties?.name || '').trim();
    const featureNameJa = feature ? resolveCountryNameJa(feature, cachedCountries) : '';
    const center = feature?.geometry ? featureCenter(feature.geometry) : null;
    const pinLat = center?.lat ?? lat;
    const pinLng = center?.lng ?? lng;
    const label = featureNameJa || featureNameEn || `${lat.toFixed(1)}, ${lng.toFixed(1)}`;

    activeCityKey = null;
    setSearchPin({ lat: pinLat, lng: pinLng, label });

    if (featureNameEn && onCountrySelect) {
      const matchedCountry = cachedCountries.find(
        (c) => normName(c?.country_name_en) === normName(featureNameEn) || normName(c?.country_name) === normName(featureNameJa)
      );
      onCountrySelect(
        matchedCountry || {
          country_code: '',
          country_name: featureNameJa || featureNameEn,
          country_name_en: featureNameEn,
          lat: pinLat,
          lng: pinLng,
          isUnvisited: true
        },
        null
      );
    }
  });

  document.getElementById('btn-reset-view')?.addEventListener('click', () => {
    const prev = activeCountryCode; activeCityKey = null; clearSearchPin();
    visitedHighlightEnabled = false;
    overlayGroup.visible = false;
    const badge = document.getElementById('btn-visited-countries'); badge?.classList.remove('is-active'); badge?.setAttribute('aria-pressed', 'false');
    updatePinVisibility();
    const list = cachedCities.filter((c) => String(c.country_code || '').toUpperCase() === prev);
    const metaMap = new Map(cachedCountries.filter((c) => c?.country_code).map((c) => [String(c.country_code).toUpperCase(), c]));
    const coord = prev && list.length ? resolveCountryCoord(prev, list, metaMap) : null;
    const endPos = coord ? latLngToVec(coord.lat, coord.lng, 1).normalize().multiplyScalar(300) : japanCam(300);
    cameraAnim = { startPos: camera.position.clone(), endPos, progress: 0 };
    onResetClick?.(prev);
  });

  const syncViewport = () => {
    const vp = getViewportRect();
    camera.aspect = vp.width / vp.height;
    camera.updateProjectionMatrix();
    renderer.setSize(vp.width, vp.height, false);
    labelRenderer.setSize(vp.width, vp.height);
  };

  const tmpPos = new THREE.Vector3(), tmpDir = new THREE.Vector3();
  const animate = (now = 0) => {
    requestAnimationFrame(animate);
    if (cameraAnim) {
      cameraAnim.progress = Math.min(1, cameraAnim.progress + 0.03);
      camera.position.lerpVectors(cameraAnim.startPos, cameraAnim.endPos, 1 - Math.pow(1 - cameraAnim.progress, 3));
      if (cameraAnim.progress >= 1) cameraAnim = null;
    }
    controls.update(); updatePinVisibility();
    const dist = camera.position.length(); tmpDir.copy(camera.position).normalize();
    countryLabels.forEach((o) => { o.visible = o.getWorldPosition(tmpPos).normalize().dot(tmpDir) > 0.25 && dist < 220; });
    if (searchLabel) searchLabel.visible = searchLabel.getWorldPosition(tmpPos).normalize().dot(tmpDir) > 0.15;
    const pulse = 1 + Math.sin(now * 0.006) * 0.22;
    cityPins.forEach((p) => { const sel = (activeCityKey && p.cityKey === activeCityKey) || (countryFocus && activeCountryCode && String(p.countryCode || '').toUpperCase() === activeCountryCode); p.ring.scale.setScalar(sel ? pulse : 1); p.ring.material.color.setHex(sel ? 0xfacc15 : 0xffffff); });
    if (searchRing) searchRing.scale.setScalar(1 + Math.sin(now * 0.008) * 0.25);
    renderer.render(scene, camera); labelRenderer.render(scene, camera);
  };
  syncViewport();
  animate();

  window.addEventListener('resize', syncViewport);

  async function loadEarthAssets(data) {
    const loader = new THREE.TextureLoader();
    const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());

    const earthP = fetchBlob(ASSETS.earth, 2500)
      .then((b) => b && blobToTex(b, loader, true))
      .then((t) => {
        if (!t) return;
        t.anisotropy = maxAniso;
        earthMesh.material = new THREE.MeshStandardMaterial({ map: t, roughness: 0.72, metalness: 0.04 });
      })
      .catch(() => {});

    const bumpP = fetchBlob(ASSETS.bump, 2500)
      .then((b) => b && blobToTex(b, loader, false))
      .then((t) => {
        if (!t || !earthMesh.material?.map) return;
        earthMesh.material.bumpMap = t;
        earthMesh.material.bumpScale = 1.1;
        earthMesh.material.needsUpdate = true;
      })
      .catch(() => {});

    const geoP = fetchBlob(ASSETS.geo, 3000)
      .then((b) => b?.text())
      .then((txt) => {
        if (!txt || !window.topojson) return;
        const world = JSON.parse(txt);
        const geo = window.topojson.feature(world, world.objects.countries);
        cachedGeo = geo;
        const sourceData =
          cachedCountries.length || cachedCities.length
            ? { countries: cachedCountries, cities: cachedCities }
            : data;
        buildGeoLayers(geo, sourceData);
        overlayGroup.visible = visitedHighlightEnabled;
      })
      .catch(() => {});

    await Promise.allSettled([earthP, bumpP, geoP]);
  }

  return {
    renderPins,
    focusCity,
    focusCountry,
    setActiveCountry,
    clearActiveCity,
    setSearchPin,
    clearSearchPin,
    setVisitedHighlightMode: (v) => {
      visitedHighlightEnabled = Boolean(v);
      if (visitedHighlightEnabled && cachedGeo) {
        buildGeoLayers(cachedGeo, { countries: cachedCountries, cities: cachedCities });
      }
      overlayGroup.visible = visitedHighlightEnabled;
    },
    loadEarthAssets
  };
}