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

function formatDateLabel(raw) {
  if (!raw) return '';
  const str = String(raw).trim();
  if (/^\d{4}-\d{2}(-\d{2})?$/.test(str)) return str;

  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return str;

  // SheetsのDateシリアライズはUTC基準でズレることがあるためJST(+9h)で補正
  const jst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const yyyy = jst.getUTCFullYear();
  const mm = String(jst.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(jst.getUTCDate()).padStart(2, '0');

  if (dd === '01' && str.includes('T')) {
    return `${yyyy}-${mm}`;
  }
  return `${yyyy}-${mm}-${dd}`;
}

function getSortedVisits(city) {
  const visits = Array.isArray(city.visits) ? [...city.visits] : [];
  visits.sort((a, b) => {
    const ka = formatDateLabel(a?.visit_start || a?.taken_at || '');
    const kb = formatDateLabel(b?.visit_start || b?.taken_at || '');
    return ka.localeCompare(kb);
  });
  return visits;
}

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

function renderVisitTimeline(city, visits) {
  const summaryEl = document.getElementById('city-summary');
  const anchorParent = summaryEl?.parentElement || document.querySelector('.add-card');
  if (!anchorParent) return;

  let wrap = document.getElementById('city-visit-timeline');
  if (!wrap) {
    wrap = document.createElement('section');
    wrap.id = 'city-visit-timeline';
    wrap.style.marginTop = '20px';
    if (summaryEl && summaryEl.nextSibling) {
      anchorParent.insertBefore(wrap, summaryEl.nextSibling);
    } else {
      anchorParent.appendChild(wrap);
    }
  }

  wrap.innerHTML = '';

  const heading = document.createElement('h3');
  heading.className = 'section-title';
  heading.textContent = `VISIT TIMELINE (${visits.length}回)`;
  wrap.appendChild(heading);

  if (!visits.length) {
    const empty = document.createElement('p');
    empty.className = 'meta-item';
    empty.textContent = '訪問履歴はまだ登録されていません。';
    wrap.appendChild(empty);
    return;
  }

  const list = document.createElement('div');
  list.style.display = 'flex';
  list.style.flexDirection = 'column';
  list.style.gap = '12px';

  visits.forEach((v, idx) => {
    const card = document.createElement('article');
    card.style.padding = '14px 16px';
    card.style.borderRadius = '12px';
    card.style.border = '1px solid rgba(148, 163, 184, 0.22)';
    card.style.background = 'rgba(15, 23, 42, 0.45)';

    const start = formatDateLabel(v.visit_start);
    const end = formatDateLabel(v.visit_end);
    const dateRange = end && end !== start ? `${start} 〜 ${end}` : start || '日付未設定';

    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.alignItems = 'center';
    header.style.gap = '8px';
    header.style.marginBottom = '6px';
    header.innerHTML = `
      <span style="font-size:12px;padding:2px 8px;border-radius:999px;background:rgba(79,119,93,0.28);border:1px solid rgba(79,119,93,0.6);">#${idx + 1}</span>
      <strong style="font-size:14px;">${dateRange}</strong>
    `;
    card.appendChild(header);

    const metaLines = [
      v.companions ? `同行: ${v.companions}` : '',
      v.highlights ? `ハイライト: ${v.highlights}` : '',
      v.summary || ''
    ].filter(Boolean);

    metaLines.forEach((text) => {
      const p = document.createElement('p');
      p.className = 'meta-item';
      p.style.margin = '4px 0';
      p.textContent = text;
      card.appendChild(p);
    });

    const vPhotos = Array.isArray(v.photos) ? v.photos : [];
    if (vPhotos.length) {
      const grid = document.createElement('div');
      grid.className = 'photo-grid';
      grid.style.marginTop = '10px';
      vPhotos.forEach((p) => {
        const pCard = document.createElement('div');
        pCard.className = 'photo-card';
        pCard.innerHTML = `
          <img src="${p.url}" alt="${p.caption || city.city_name}" loading="lazy" />
          <div class="photo-caption">${p.caption || ''}</div>
        `;
        pCard.onclick = () => lightbox.open(p.url, p.caption || '');
        grid.appendChild(pCard);
      });
      card.appendChild(grid);
    }

    list.appendChild(card);
  });

  wrap.appendChild(list);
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

  const visits = getSortedVisits(city);
  const visitCount = visits.length > 0 ? visits.length : Number(city.visit_count) || 0;
  const latestVisit = visits[visits.length - 1];

  const country = (travelData.countries || []).find((c) => c.country_code === city.country_code);
  document.title = `${city.city_name} - Voyage Log`;
  document.getElementById('city-country-badge').textContent = country
    ? `${country.country_name} / ${country.country_name_en || ''}`
    : city.country_code;
  document.getElementById('city-name').textContent = city.city_name;
  document.getElementById('city-sub-en').textContent =
    `${city.city_name_en || ''}${country?.country_name_en ? `, ${country.country_name_en}` : ''}`;
  document.getElementById('city-coords').textContent = `${Number(city.lat).toFixed(4)}° N, ${Number(city.lng).toFixed(4)}° E`;
  document.getElementById('city-visits').textContent = `${visitCount}回`;
  document.getElementById('city-photo-count').textContent = `${(city.photos || []).length}枚`;

  const datesText = visits.length
    ? visits
        .map((v) => {
          const s = formatDateLabel(v.visit_start);
          const e = formatDateLabel(v.visit_end);
          return e && e !== s ? `${s}〜${e}` : s;
        })
        .filter(Boolean)
        .join(', ')
    : city.visit_dates || '-';

  document.getElementById('city-visit-dates').textContent = `訪問時期: ${datesText}`;
  document.getElementById('city-companions').textContent =
    (latestVisit?.companions || city.companions) ? `同行: ${latestVisit?.companions || city.companions}` : '';
  document.getElementById('city-highlights').textContent =
    (latestVisit?.highlights || city.highlights) ? `ハイライト: ${latestVisit?.highlights || city.highlights}` : '';
  document.getElementById('city-summary').textContent = latestVisit?.summary || city.summary || '';

  renderVisitTimeline(city, visits);
  renderSpots(city.spots || []);
  renderPhotos(city.photos || []);
}

init();