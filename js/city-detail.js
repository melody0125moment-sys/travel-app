import { loadTravelData, getCityDedupKey } from './travel-data.js';
import { initLightbox } from './photo-viewer.js';

const SPOT_LABELS = {
  world_heritage: '世界遺産',
  landmark: '観光スポット',
  restaurant: 'レストラン',
  cafe: 'カフェ',
  goods: '雑貨'
};

const lightbox = initLightbox();

function renderPhotos(photos) {
  const grid = document.getElementById('city-photos');
  if (!grid) return;
  grid.innerHTML = '';

  (photos || []).forEach((p) => {
    const card = document.createElement('div');
    card.className = 'photo-card';
    card.innerHTML = `
      <img src="${p.url}" alt="${p.caption || ''}" loading="lazy" />
      <div class="photo-caption">${p.caption || ''}</div>
    `;
    card.onclick = () => lightbox.open(p.url, p.caption || '');
    grid.appendChild(card);
  });
}

function renderSpots(spots) {
  const container = document.getElementById('city-spots');
  if (!container) return;
  container.innerHTML = '';

  (spots || []).forEach((s) => {
    const block = document.createElement('div');
    block.className = 'panel-spot-block';

    const title = document.createElement('div');
    title.className = 'panel-spot-title';
    title.textContent = `[${SPOT_LABELS[s.type] || s.type}] ${s.name}`;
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
        img.onclick = () => lightbox.open(p.url, p.caption || s.name);
        imgsWrap.appendChild(img);
      });
      block.appendChild(imgsWrap);
    }
    container.appendChild(block);
  });
}

async function init() {
  const travelData = await loadTravelData('../data.json');
  const params = new URLSearchParams(window.location.search);
  const idParam = params.get('id');
  const keyParam = params.get('key');

  const cities = travelData.cities || [];
  const city =
    cities.find((c) => keyParam && getCityDedupKey(c) === keyParam) ||
    cities.find((c) => idParam && c.city_id === idParam) ||
    cities[0];

  if (!city) {
    document.getElementById('city-name').textContent = '都市データが見つかりません';
    return;
  }

  const country = (travelData.countries || []).find((c) => c.country_code === city.country_code);
  document.title = `${city.city_name} - Voyage Log`;
  document.getElementById('city-country-badge').textContent = country
    ? `${country.country_name} / ${country.country_name_en || ''}`
    : city.country_code;
  document.getElementById('city-name').textContent = city.city_name;
  document.getElementById('city-sub-en').textContent =
    `${city.city_name_en || ''}${country?.country_name_en ? `, ${country.country_name_en}` : ''}`;
  document.getElementById('city-coords').textContent = `${Number(city.lat).toFixed(4)}° N, ${Number(city.lng).toFixed(4)}° E`;
  document.getElementById('city-visits').textContent = `${city.visit_count || 1}回`;
  document.getElementById('city-photo-count').textContent = `${(city.photos || []).length}枚`;
  document.getElementById('city-visit-dates').textContent = `訪問時期: ${city.visit_dates || '-'}`;
  document.getElementById('city-companions').textContent = city.companions ? `同行: ${city.companions}` : '';
  document.getElementById('city-highlights').textContent = city.highlights ? `ハイライト: ${city.highlights}` : '';
  document.getElementById('city-summary').textContent = city.summary || '';

  renderSpots(city.spots || []);
  renderPhotos(city.photos || []);
}

init();