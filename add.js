const STORAGE_KEY = 'voyage_log_custom_data_v1';
const SPOT_TYPE_LABELS = {
  world_heritage: '世界遺産',
  landmark: '観光スポット',
  restaurant: 'レストラン',
  cafe: 'カフェ',
  goods: '雑貨'
};

const $ = (id) => document.getElementById(id);

const photoInput = $('photos');
const spotPhotoInput = $('spot_photos');
const previewList = $('photo-preview-list');
const statusMsg = $('status-msg');
const geocodeBtn = $('btn-geocode');
const geocodeInput = $('geocode_query');
const geocodeCandidates = $('geocode-candidates');
const spotLookupBtn = $('btn-spot-lookup');
const spotCandidates = $('spot-candidates');
const spotListEl = $('spot-list');
const addSpotBtn = $('btn-add-spot');
const recordForm = $('record-form');

let compressedPhotos = [];
let pendingSpotPhotos = [];
let spots = [];
let lastGeocodeAt = 0;
let lastSpotLookupAt = 0;

const spotCardUiState = new Map();

function getSpotUiState(spotKey) {
  if (!spotCardUiState.has(spotKey)) {
    spotCardUiState.set(spotKey, { selecting: false, selected: new Set() });
  }
  return spotCardUiState.get(spotKey);
}

function setVal(id, value) {
  const el = $(id);
  if (el) el.value = value;
}

function detectRegion(countryCode, lat, lng) {
  const cc = (countryCode || '').toUpperCase();
  const map = {
    JP: 'EAST ASIA', KR: 'EAST ASIA', CN: 'EAST ASIA', TW: 'EAST ASIA', MN: 'EAST ASIA',
    TH: 'SOUTHEAST ASIA', VN: 'SOUTHEAST ASIA', PH: 'SOUTHEAST ASIA', MY: 'SOUTHEAST ASIA',
    SG: 'SOUTHEAST ASIA', ID: 'SOUTHEAST ASIA', KH: 'SOUTHEAST ASIA', LA: 'SOUTHEAST ASIA',
    IN: 'SOUTH ASIA', NP: 'SOUTH ASIA', LK: 'SOUTH ASIA',
    AE: 'MIDDLE EAST', TR: 'MIDDLE EAST', JO: 'MIDDLE EAST', QA: 'MIDDLE EAST',
    CH: 'EUROPE', FR: 'EUROPE', DE: 'EUROPE', IT: 'EUROPE', ES: 'EUROPE', GB: 'EUROPE',
    NL: 'EUROPE', PT: 'EUROPE', AT: 'EUROPE', GR: 'EUROPE', SE: 'EUROPE', NO: 'EUROPE',
    US: 'NORTH AMERICA', CA: 'NORTH AMERICA', MX: 'NORTH AMERICA',
    BR: 'SOUTH AMERICA', AR: 'SOUTH AMERICA', PE: 'SOUTH AMERICA', CL: 'SOUTH AMERICA',
    AU: 'OCEANIA', NZ: 'OCEANIA', FJ: 'OCEANIA',
    EG: 'AFRICA', MA: 'AFRICA', KE: 'AFRICA', ZA: 'AFRICA', TZ: 'AFRICA'
  };
  if (map[cc]) return map[cc];
  if (lat < -10 && lng > 110) return 'OCEANIA';
  if (lat < 15 && lng < -30) return 'SOUTH AMERICA';
  if (lat >= 15 && lng < -30) return 'NORTH AMERICA';
  if (lat >= 35 && lng >= -15 && lng <= 45) return 'EUROPE';
  if (lat < 35 && lng >= -20 && lng <= 55) return 'AFRICA';
  return 'EAST ASIA';
}

async function fetchNominatim(query, lang, limit = 5) {
  const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&accept-language=${encodeURIComponent(lang)}&limit=${limit}&q=${encodeURIComponent(query)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function reverseNominatim(lat, lon, lang) {
  const url = `https://nominatim.openstreetmap.org/reverse?format=json&addressdetails=1&zoom=10&accept-language=${encodeURIComponent(lang)}&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function applyGeocodeItem(item, enItem, fallbackQuery) {
  const jaAddr = item.address || {};
  const enAddr = (enItem && enItem.address) || {};
  const enName = (enItem && enItem.name) || '';

  const jaCity = jaAddr.city || jaAddr.town || jaAddr.village || jaAddr.municipality || item.name || fallbackQuery;
  const enCity = enAddr.city || enAddr.town || enAddr.village || enAddr.municipality || enName || jaCity;
  const jaCountry = jaAddr.country || '';
  const enCountry = enAddr.country || '';
  const cc = (jaAddr.country_code || enAddr.country_code || 'XX').toUpperCase().slice(0, 2);
  const lat = Number(item.lat);
  const lng = Number(item.lon);

  setVal('country_code', cc);
  setVal('region', detectRegion(cc, lat, lng));
  setVal('country_name', jaCountry);
  setVal('country_name_en', enCountry);
  setVal('city_name', jaCity);
  setVal('city_name_en', enCity);
  setVal('lat', Number.isFinite(lat) ? lat.toFixed(4) : '');
  setVal('lng', Number.isFinite(lng) ? lng.toFixed(4) : '');
}

if (geocodeBtn && geocodeInput && geocodeCandidates) {
  geocodeBtn.addEventListener('click', async () => {
    const q = geocodeInput.value.trim();
    if (!q) return;

    const now = Date.now();
    if (now - lastGeocodeAt < 1100) {
      geocodeCandidates.innerHTML = '<span class="meta-item">少し待ってから再検索してください</span>';
      return;
    }
    lastGeocodeAt = now;
    geocodeCandidates.innerHTML = '<span class="meta-item">検索中...</span>';

    try {
      const [jaList, enList] = await Promise.all([
        fetchNominatim(q, 'ja', 5),
        fetchNominatim(q, 'en', 5)
      ]);

      geocodeCandidates.innerHTML = '';
      if (!jaList.length && !enList.length) {
        geocodeCandidates.innerHTML = '<span class="meta-item">見つかりませんでした</span>';
        return;
      }

      const baseList = jaList.length ? jaList : enList;
      const uniqueList = [];

      for (let i = 0; i < baseList.length; i++) {
        const item = baseList[i];
        const shortLabel = item.display_name
          .split(',')
          .slice(0, 3)
          .map((s) => s.trim())
          .join(', ');

        const isNearDuplicate = uniqueList.some((prev) => {
          const dLat = Math.abs(Number(prev.lat) - Number(item.lat));
          const dLng = Math.abs(Number(prev.lon) - Number(item.lon));
          return prev._shortLabel === shortLabel || (dLat < 0.15 && dLng < 0.15);
        });
        if (isNearDuplicate) continue;

        let enItem = enList[i] || enList[0] || item;
        if (item.osm_id !== enItem.osm_id) {
          try {
            enItem = await reverseNominatim(item.lat, item.lon, 'en');
          } catch (_) {}
        }

        uniqueList.push({ ...item, _shortLabel: shortLabel, _enItem: enItem });
        if (uniqueList.length >= 4) break;
      }

      uniqueList.forEach((item) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'city-tag';
        const kind = item.addresstype || item.type || '';
        btn.textContent = kind ? `${item._shortLabel} (${kind})` : item._shortLabel;
        btn.onclick = () => applyGeocodeItem(item, item._enItem, q);
        geocodeCandidates.appendChild(btn);
      });
    } catch (_) {
      geocodeCandidates.innerHTML = '<span class="meta-item">検索に失敗しました</span>';
    }
  });
}

if (spotLookupBtn && spotCandidates) {
  spotLookupBtn.addEventListener('click', async () => {
    const spotType = $('spot_type')?.value || 'landmark';
    const rawName = $('spot_name')?.value.trim() || '';
    const cityHint = $('city_name')?.value.trim() || geocodeInput?.value.trim() || '';
    const query = rawName || cityHint;
    if (!query) return;

    const now = Date.now();
    if (now - lastSpotLookupAt < 1100) {
      spotCandidates.innerHTML = '<span class="meta-item">少し待ってから再検索してください</span>';
      return;
    }
    lastSpotLookupAt = now;
    spotCandidates.innerHTML = '<span class="meta-item">候補検索中...</span>';

    try {
      const candidates = [];

      if (spotType === 'restaurant' || spotType === 'cafe' || spotType === 'goods') {
        const q = rawName && cityHint ? `${rawName} ${cityHint}` : query;
        const list = await fetchNominatim(q, 'ja', 6);
        list.forEach((item) => {
          const label = item.name || item.display_name.split(',')[0];
          const desc = item.type || item.class || '';
          if (label) candidates.push({ label, desc, type: spotType });
        });
      }

      if (spotType === 'world_heritage' || spotType === 'landmark' || candidates.length === 0) {
        const url = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(query)}&language=ja&uselang=ja&limit=6&format=json&origin=*`;
        const res = await fetch(url);
        const data = await res.json();
        (data.search || []).forEach((r) => {
          let inferredType = spotType;
          if (r.description?.includes('世界遺産')) inferredType = 'world_heritage';
          else if (r.description?.includes('カフェ')) inferredType = 'cafe';
          else if (r.description?.includes('レストラン') || r.description?.includes('飲食店')) inferredType = 'restaurant';
          candidates.push({ label: r.label, desc: r.description || '', type: inferredType });
        });
      }

      const seen = new Set();
      const uniqueCandidates = candidates.filter((c) => {
        const key = `${c.label}__${c.type}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

      spotCandidates.innerHTML = '';
      if (!uniqueCandidates.length) {
        spotCandidates.innerHTML = '<span class="meta-item">候補なし（そのまま追加できます）</span>';
        return;
      }

      uniqueCandidates.slice(0, 6).forEach((c) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'city-tag';
        btn.textContent = c.desc ? `${c.label}（${c.desc}）` : c.label;
        btn.onclick = () => {
          setVal('spot_name', c.label);
          setVal('spot_type', c.type);
        };
        spotCandidates.appendChild(btn);
      });
    } catch (_) {
      spotCandidates.innerHTML = '<span class="meta-item">候補検索に失敗しました</span>';
    }
  });
}

async function compressImageToDataUrl(file, maxEdge = 1600, quality = 0.82) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

  const img = await new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = dataUrl;
  });

  let { width: w, height: h } = img;
  if (w > maxEdge || h > maxEdge) {
    if (w > h) {
      h = Math.round((h * maxEdge) / w);
      w = maxEdge;
    } else {
      w = Math.round((w * maxEdge) / h);
      h = maxEdge;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(img, 0, 0, w, h);

  const webpUrl = canvas.toDataURL('image/webp', quality);
  const approxKB = Math.round((webpUrl.length * 3) / 4 / 1024);
  return {
    url: webpUrl,
    caption: file.name.replace(/\.[^.]+$/, ''),
    origKB: Math.round(file.size / 1024),
    newKB: approxKB
  };
}

if (spotPhotoInput) {
  spotPhotoInput.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    pendingSpotPhotos = [];
    for (const file of files) {
      const item = await compressImageToDataUrl(file, 1200, 0.8);
      pendingSpotPhotos.push({ url: item.url, caption: item.caption });
    }
  });
}

function renderSpots() {
  if (!spotListEl) return;
  spotListEl.innerHTML = '';

  spots.forEach((s, i) => {
    const spotKey = `${i}_${s.name}`;
    const ui = getSpotUiState(spotKey);
    const photos = Array.isArray(s.photos) ? s.photos : [];
    const selectedCount = Array.from(ui.selected).filter((idx) => idx >= 0 && idx < photos.length).length;

    const card = document.createElement('div');
    card.className = 'spot-entry-card';

    const head = document.createElement('div');
    head.className = 'spot-entry-head';

    const title = document.createElement('span');
    title.innerHTML = `<strong>[${SPOT_TYPE_LABELS[s.type] || s.type}]</strong> ${s.name}（写真 ${photos.length}枚）`;

    const actions = document.createElement('div');
    actions.className = 'spot-actions';

    if (ui.selecting) {
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn-mini';
      cancelBtn.textContent = 'キャンセル';
      cancelBtn.onclick = () => {
        ui.selecting = false;
        ui.selected.clear();
        renderSpots();
      };
      actions.appendChild(cancelBtn);

      if (selectedCount > 0) {
        const deleteSelectedBtn = document.createElement('button');
        deleteSelectedBtn.type = 'button';
        deleteSelectedBtn.className = 'btn-mini is-active';
        deleteSelectedBtn.textContent = `選択写真を削除(${selectedCount})`;
        deleteSelectedBtn.onclick = () => {
          const nextPhotos = photos.filter((_, pIdx) => !ui.selected.has(pIdx));
          spots[i] = { ...s, photos: nextPhotos };
          ui.selected.clear();
          ui.selecting = false;
          renderSpots();
        };
        actions.appendChild(deleteSelectedBtn);
      }
    } else {
      const addPhotoBtn = document.createElement('button');
      addPhotoBtn.type = 'button';
      addPhotoBtn.className = 'btn-mini';
      addPhotoBtn.textContent = '写真を追加';
      addPhotoBtn.onclick = () => {
        const picker = document.createElement('input');
        picker.type = 'file';
        picker.accept = 'image/*';
        picker.multiple = true;
        picker.onchange = async (e) => {
          const files = Array.from(e.target.files || []);
          const nextPhotos = [...photos];
          for (const file of files) {
            const item = await compressImageToDataUrl(file, 1200, 0.8);
            nextPhotos.push({ url: item.url, caption: item.caption });
          }
          spots[i] = { ...s, photos: nextPhotos };
          renderSpots();
        };
        picker.click();
      };

      const selectPhotoBtn = document.createElement('button');
      selectPhotoBtn.type = 'button';
      selectPhotoBtn.className = 'btn-mini';
      selectPhotoBtn.textContent = '写真を選択して削除';
      selectPhotoBtn.disabled = photos.length === 0;
      selectPhotoBtn.onclick = () => {
        ui.selecting = true;
        ui.selected.clear();
        renderSpots();
      };

      const deleteSpotBtn = document.createElement('button');
      deleteSpotBtn.type = 'button';
      deleteSpotBtn.className = 'btn-mini is-danger';
      deleteSpotBtn.textContent = 'スポットを削除';
      deleteSpotBtn.onclick = () => {
        spots.splice(i, 1);
        spotCardUiState.clear();
        renderSpots();
      };

      actions.appendChild(addPhotoBtn);
      actions.appendChild(selectPhotoBtn);
      actions.appendChild(deleteSpotBtn);
    }

    head.appendChild(title);
    head.appendChild(actions);
    card.appendChild(head);

    if (photos.length) {
      const thumbsWrap = document.createElement('div');
      thumbsWrap.className = 'spot-photos-mini';

      photos.forEach((p, pIdx) => {
        const thumb = document.createElement('div');
        const isSel = ui.selected.has(pIdx);
        thumb.className = `spot-photo-thumb ${isSel ? 'is-selected' : ''}`;

        const img = document.createElement('img');
        img.src = p.url;
        img.alt = p.caption || '';
        thumb.appendChild(img);

        if (ui.selecting) {
          const check = document.createElement('span');
          check.className = 'spot-photo-check';
          check.textContent = isSel ? '✓' : '';
          thumb.appendChild(check);

          thumb.onclick = () => {
            if (ui.selected.has(pIdx)) ui.selected.delete(pIdx);
            else ui.selected.add(pIdx);
            renderSpots();
          };
        }

        thumbsWrap.appendChild(thumb);
      });

      card.appendChild(thumbsWrap);
    }

    spotListEl.appendChild(card);
  });
}

if (addSpotBtn) {
  addSpotBtn.addEventListener('click', () => {
    const name = $('spot_name')?.value.trim() || '';
    const type = $('spot_type')?.value || 'landmark';
    if (!name) return;

    spots.push({
      type,
      name,
      photos: [...pendingSpotPhotos]
    });

    setVal('spot_name', '');
    if (spotPhotoInput) spotPhotoInput.value = '';
    pendingSpotPhotos = [];
    renderSpots();
  });
}

function formatDateRangeJp(startStr, endStr) {
  const fmt = (s) => {
    if (!s) return '';
    const [y, m, d] = s.split('-');
    return `${Number(y)}年${Number(m)}月${Number(d)}日`;
  };
  const a = fmt(startStr);
  const b = fmt(endStr);
  if (a && b) return a === b ? a : `${a}〜${b}`;
  return a || b || '';
}

if (photoInput && previewList) {
  photoInput.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    compressedPhotos = [];
    previewList.innerHTML = '';

    for (const file of files) {
      const item = await compressImageToDataUrl(file);
      compressedPhotos.push({ url: item.url, caption: item.caption });

      const div = document.createElement('div');
      div.className = 'preview-item';
      div.innerHTML = `
        <img src="${item.url}" alt="${item.caption}" />
        <div>${item.caption}</div>
        <div>${item.origKB}KB → ${item.newKB}KB</div>
      `;
      previewList.appendChild(div);
    }
  });
}

if (recordForm) {
  recordForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);

    const pendingSpot = $('spot_name')?.value.trim() || '';
    const pendingType = $('spot_type')?.value || 'landmark';
    const finalSpots = pendingSpot
      ? [...spots, { type: pendingType, name: pendingSpot, photos: [...pendingSpotPhotos] }]
      : [...spots];

    const countryCode = (fd.get('country_code') || 'JP').toString().trim().toUpperCase();
    const cityName = (fd.get('city_name') || '').toString().trim();
    const cityNameEn = (fd.get('city_name_en') || '').toString().trim();
    const cityKey = `${countryCode}_${(cityNameEn || cityName).toLowerCase().replace(/\s+/g, '_')}`;

    const visitStart = (fd.get('visit_start') || '').toString();
    const visitEnd = (fd.get('visit_end') || '').toString();
    if (!visitStart || !visitEnd) {
      if (statusMsg) statusMsg.textContent = '訪問開始日と訪問終了日（年・月・日）を選択してください。';
      return;
    }
    const visitRangeText = formatDateRangeJp(visitStart, visitEnd);

    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{"countries":[],"cities":[],"visits":[]}');
    saved.visits = saved.visits || [];

    const visitEntry = {
      visit_id: `visit_${Date.now()}`,
      city_key: cityKey,
      country_code: countryCode,
      city_name: cityName,
      city_name_en: cityNameEn,
      lat: parseFloat(fd.get('lat')),
      lng: parseFloat(fd.get('lng')),
      visit_start: visitStart,
      visit_end: visitEnd,
      visit_dates: visitRangeText,
      companions: (fd.get('companions') || '').toString().trim(),
      highlights: (fd.get('highlights') || '').toString().trim(),
      spots: finalSpots,
      summary: (fd.get('summary') || '').toString().trim(),
      photos: compressedPhotos
    };
    saved.visits.push(visitEntry);

    const countryObj = {
      country_code: countryCode,
      country_name: (fd.get('country_name') || '').toString().trim(),
      country_name_en: (fd.get('country_name_en') || '').toString().trim(),
      region: (fd.get('region') || 'EAST ASIA').toString(),
      memo: (fd.get('country_memo') || '').toString().trim()
    };

    const sameCityVisits = saved.visits.filter((v) => v.city_key === cityKey);
    const spotPhotos = sameCityVisits.flatMap((v) =>
      (v.spots || []).flatMap((s) =>
        (s.photos || []).map((p) => ({ ...p, caption: `${s.name} - ${p.caption || ''}` }))
      )
    );
    const allPhotos = [...sameCityVisits.flatMap((v) => v.photos || []), ...spotPhotos];
    const allSpots = sameCityVisits.flatMap((v) => v.spots || []);

    const cityObj = {
      city_id: cityKey,
      country_code: countryCode,
      city_name: cityName,
      city_name_en: cityNameEn,
      lat: visitEntry.lat,
      lng: visitEntry.lng,
      visit_count: sameCityVisits.length,
      visit_dates: sameCityVisits.map((v) => v.visit_dates).filter(Boolean).join(' / '),
      companions: visitEntry.companions,
      highlights: visitEntry.highlights,
      spots: allSpots,
      summary: visitEntry.summary,
      photos: allPhotos
    };

    const cIdx = saved.countries.findIndex((c) => c.country_code === countryCode);
    if (cIdx >= 0) saved.countries[cIdx] = countryObj;
    else saved.countries.push(countryObj);

    const vIdx = saved.cities.findIndex((c) => c.city_id === cityKey);
    if (vIdx >= 0) saved.cities[vIdx] = cityObj;
    else saved.cities.push(cityObj);

    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));

    if (statusMsg) {
      statusMsg.textContent = `保存しました（この都市の訪問回数：${sameCityVisits.length}回）。地球儀へ戻ります。`;
    }
    setTimeout(() => {
      window.location.href = 'index.html';
    }, 700);
  });
}

function initDateSelectPair(prefix, defaultDateStr) {
  const yearEl = $('visit_' + prefix + '_year');
  const monthEl = $('visit_' + prefix + '_month');
  const dayEl = $('visit_' + prefix + '_day');
  const hiddenEl = $('visit_' + prefix);
  if (!yearEl || !monthEl || !dayEl || !hiddenEl) return;

  const nowYear = new Date().getFullYear();
  const startYear = nowYear + 1;
  const endYear = 1990;

  yearEl.innerHTML = '<option value="">--</option>';
  for (let y = startYear; y >= endYear; y--) {
    yearEl.add(new Option(String(y), String(y)));
  }

  monthEl.innerHTML = '<option value="">--</option>';
  for (let m = 1; m <= 12; m++) {
    const val = String(m).padStart(2, '0');
    monthEl.add(new Option(String(m), val));
  }

  const rebuildDays = (keepDay) => {
    const y = Number(yearEl.value);
    const m = Number(monthEl.value);
    const maxDay = y && m ? new Date(y, m, 0).getDate() : 31;
    dayEl.innerHTML = '<option value="">--</option>';
    for (let d = 1; d <= maxDay; d++) {
      const val = String(d).padStart(2, '0');
      dayEl.add(new Option(String(d), val));
    }
    if (keepDay && Number(keepDay) <= maxDay) {
      dayEl.value = keepDay;
    }
  };
  rebuildDays('');

  const syncHidden = () => {
    if (yearEl.value && monthEl.value && dayEl.value) {
      hiddenEl.value = `${yearEl.value}-${monthEl.value}-${dayEl.value}`;
    } else {
      hiddenEl.value = '';
    }
  };

  yearEl.addEventListener('change', () => {
    rebuildDays(dayEl.value);
    syncHidden();
  });
  monthEl.addEventListener('change', () => {
    rebuildDays(dayEl.value);
    syncHidden();
  });
  dayEl.addEventListener('change', syncHidden);

  if (defaultDateStr && /^\d{4}-\d{2}-\d{2}$/.test(defaultDateStr)) {
    const [y, m, d] = defaultDateStr.split('-');
    yearEl.value = y;
    monthEl.value = m;
    rebuildDays(d);
    hiddenEl.value = defaultDateStr;
  }
}

const todayStr = new Date().toISOString().slice(0, 10);
initDateSelectPair('start', todayStr);
initDateSelectPair('end', todayStr);