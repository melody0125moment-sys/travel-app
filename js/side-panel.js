import { getCityDedupKey, getUniqueCountryCities } from './travel-data.js';

export function createPanel({ onOpenLightbox, cityPageBase = 'html/city.html' } = {}) {
  function renderPhotos(containerId, photos) {
    const grid = document.getElementById(containerId);
    if (!grid) return;
    grid.innerHTML = '';

    (photos || []).forEach((p) => {
      const card = document.createElement('div');
      card.className = 'photo-card';
      card.innerHTML = `
        <img src="${p.url}" alt="${p.caption || ''}" loading="lazy" />
        <div class="photo-caption">${p.caption || ''}</div>
      `;
      card.onclick = () => onOpenLightbox?.(p.url, p.caption || '');
      grid.appendChild(card);
    });
  }

  function buildCityDetailUrl(city) {
    const params = new URLSearchParams();
    if (city.city_id) params.set('id', city.city_id);
    params.set('key', getCityDedupKey(city));
    return `${cityPageBase}?${params.toString()}`;
  }

  function renderCityMenu(countryCities, activeCity) {
    const listEl = document.getElementById('country-city-list');
    if (!listEl) return;
    listEl.innerHTML = '';

    const activeKey = activeCity ? getCityDedupKey(activeCity) : '';
    countryCities.forEach((c) => {
      const li = document.createElement('li');
      const link = document.createElement('a');
      link.href = buildCityDetailUrl(c);
      link.className = `city-menu-item ${getCityDedupKey(c) === activeKey ? 'is-active' : ''}`;

      const nameSpan = document.createElement('span');
      nameSpan.textContent = c.city_name;

      const subSpan = document.createElement('span');
      subSpan.className = 'city-menu-sub';
      subSpan.textContent = c.city_name_en || `${c.visit_count || 1}回`;

      link.appendChild(nameSpan);
      link.appendChild(subSpan);
      li.appendChild(link);
      listEl.appendChild(li);
    });
  }

  function render(travelData, city, { highlightCity = false } = {}) {
    const country = (travelData.countries || []).find(
      (c) => c.country_code === city.country_code
    ) || {
      country_code: city.country_code,
      country_name: city.country_code,
      country_name_en: '',
      region: 'WORLD',
      memo: ''
    };

    const countryCities = getUniqueCountryCities(travelData, country.country_code);
    const countryPhotos = countryCities.flatMap((c) =>
      (c.photos || []).map((p) => ({ ...p, caption: `${c.city_name} - ${p.caption || ''}` }))
    );

    document.getElementById('country-region-badge').textContent = country.region || 'WORLD';
    document.getElementById('country-name').textContent = country.country_name;
    document.getElementById('country-sub-en').textContent = country.country_name_en || '';
    document.getElementById('country-city-count').textContent = `${countryCities.length}都市`;
    document.getElementById('country-photo-count').textContent = `${countryPhotos.length}枚`;
    document.getElementById('country-memo').textContent = country.memo || '';

    renderCityMenu(countryCities, highlightCity ? city : null);
    renderPhotos('country-photos', countryPhotos);
  }

  return { render };
}