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

function hideSummaryMetaLines() {
  ['city-visit-dates', 'city-companions', 'city-highlights'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = '';
    el.style.display = 'none';
  });
}

function splitCompanions(raw) {
  if (!raw) return [];
  return String(raw)
    .split(/[\/／・,、|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function createCompactPhotoGrid(photos, fallbackAlt, thumbHeight = 72, minWidth = 96) {
  const grid = document.createElement('div');
  grid.style.display = 'grid';
  grid.style.gridTemplateColumns = `repeat(auto-fill, minmax(${minWidth}px, 1fr))`;
  grid.style.gap = '8px';

  (photos || []).forEach((p) => {
    const card = document.createElement('div');
    card.className = 'photo-card';
    card.style.margin = '0';
    card.style.cursor = 'pointer';
    card.style.overflow = 'hidden';
    card.style.borderRadius = '8px';

    const img = document.createElement('img');
    img.src = p.url;
    img.alt = p.caption || fallbackAlt || '';
    img.loading = 'lazy';
    img.style.width = '100%';
    img.style.height = `${thumbHeight}px`;
    img.style.objectFit = 'cover';
    img.style.display = 'block';
    card.appendChild(img);

    if (p.caption) {
      const cap = document.createElement('div');
      cap.className = 'photo-caption';
      cap.textContent = p.caption;
      cap.style.fontSize = '11px';
      cap.style.padding = '3px 6px';
      cap.style.whiteSpace = 'nowrap';
      cap.style.overflow = 'hidden';
      cap.style.textOverflow = 'ellipsis';
      card.appendChild(cap);
    }

    card.onclick = () => lightbox.open(p.url, p.caption || '');
    grid.appendChild(card);
  });

  return grid;
}

function renderPhotos(photos) {
  const grid = document.getElementById('city-photos');
  if (!grid) return;
  grid.innerHTML = '';

  if (!(photos || []).length) return;
  const compact = createCompactPhotoGrid(photos, '', 92, 120);
  grid.replaceWith(compact);
  compact.id = 'city-photos';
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
      const imgsWrap = createCompactPhotoGrid(photos, s.name, 72, 96);
      imgsWrap.className = 'panel-spot-photos';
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
  list.style.gap = '8px';

  visits.forEach((v, idx) => {
    const details = document.createElement('details');
    details.style.borderRadius = '12px';
    details.style.border = '1px solid rgba(148, 163, 184, 0.22)';
    details.style.background = 'rgba(15, 23, 42, 0.45)';
    details.style.overflow = 'hidden';

    const start = formatDateLabel(v.visit_start);
    const end = formatDateLabel(v.visit_end);
    const dateRange = end && end !== start ? `${start} 〜 ${end}` : start || '日付未設定';

    const companions = splitCompanions(v.companions);
    const vPhotos = Array.isArray(v.photos) ? v.photos : [];

    const summary = document.createElement('summary');
    summary.style.listStyle = 'none';
    summary.style.cursor = 'pointer';
    summary.style.padding = '11px 14px';
    summary.style.display = 'flex';
    summary.style.alignItems = 'center';
    summary.style.gap = '10px';
    summary.style.flexWrap = 'wrap';

    const badge = document.createElement('span');
    badge.textContent = `#${idx + 1}`;
    badge.style.fontSize = '12px';
    badge.style.padding = '2px 8px';
    badge.style.borderRadius = '999px';
    badge.style.background = 'rgba(79, 119, 93, 0.28)';
    badge.style.border = '1px solid rgba(79, 119, 93, 0.6)';

    const dateEl = document.createElement('strong');
    dateEl.textContent = dateRange;
    dateEl.style.fontSize = '14px';

    summary.appendChild(badge);
    summary.appendChild(dateEl);

    if (companions.length) {
      const chipWrap = document.createElement('span');
      chipWrap.style.display = 'inline-flex';
      chipWrap.style.gap = '5px';
      chipWrap.style.flexWrap = 'wrap';
      companions.forEach((name) => {
        const chip = document.createElement('span');
        chip.textContent = name;
        chip.style.fontSize = '11px';
        chip.style.padding = '2px 8px';
        chip.style.borderRadius = '999px';
        chip.style.background = 'rgba(148, 163, 184, 0.14)';
        chip.style.color = '#cbd5e1';
        chipWrap.appendChild(chip);
      });
      summary.appendChild(chipWrap);
    }

    if (vPhotos.length) {
      const countEl = document.createElement('span');
      countEl.textContent = `${vPhotos.length}枚`;
      countEl.style.marginLeft = 'auto';
      countEl.style.fontSize = '11px';
      countEl.style.color = '#94a3b8';
      summary.appendChild(countEl);
    }

    details.appendChild(summary);

    const body = document.createElement('div');
    body.style.padding = '10px 14px 14px';
    body.style.borderTop = '1px solid rgba(148, 163, 184, 0.14)';

    if (companions.length) {
      const compRow = document.createElement('div');
      compRow.style.display = 'flex';
      compRow.style.alignItems = 'center';
      compRow.style.gap = '6px';
      compRow.style.flexWrap = 'wrap';

      const label = document.createElement('span');
      label.textContent = '同行者';
      label.style.fontSize = '11px';
      label.style.color = '#94a3b8';
      compRow.appendChild(label);

      companions.forEach((name) => {
        const tag = document.createElement('span');
        tag.textContent = name;
        tag.style.fontSize = '12px';
        tag.style.padding = '2px 9px';
        tag.style.borderRadius = '6px';
        tag.style.background = 'rgba(79, 119, 93, 0.18)';
        tag.style.border = '1px solid rgba(79, 119, 93, 0.35)';
        compRow.appendChild(tag);
      });
      body.appendChild(compRow);
    }

    if (v.summary) {
      const p = document.createElement('p');
      p.className = 'meta-item';
      p.style.margin = '8px 0 0';
      p.textContent = v.summary;
      body.appendChild(p);
    }

    if (vPhotos.length) {
      const grid = createCompactPhotoGrid(vPhotos, city.city_name, 72, 96);
      grid.style.marginTop = '10px';
      body.appendChild(grid);
    }

    details.appendChild(body);
    list.appendChild(details);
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

  hideSummaryMetaLines();
  document.getElementById('city-summary').textContent = latestVisit?.summary || city.summary || '';

  renderVisitTimeline(city, visits);
  renderSpots(city.spots || []);
  renderPhotos(city.photos || []);
}

init();