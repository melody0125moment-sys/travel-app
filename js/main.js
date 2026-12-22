import { loadTravelData, getCityDedupKey } from './travel-data.js';
import { initLightbox } from './photo-viewer.js';
import { createGlobe } from './globe-3d.js';
import { createPanel } from './side-panel.js';

let travelData = { countries: [], cities: [] };

const lightbox = initLightbox();
const panel = createPanel({
  onOpenLightbox: (url, caption) => lightbox.open(url, caption),
  cityPageBase: 'html/city.html'
});

const globe = createGlobe({
  container: document.getElementById('globe-container'),
  onPinSelect: (city) => selectCity(city, true, true),
  onResetClick: () => {
    const initialCity =
      (travelData.cities || []).find((c) => c.country_code === 'JP') || travelData.cities?.[0];
    if (initialCity) panel.render(travelData, initialCity, { highlightCity: false });
  }
});

function selectCity(city, shouldFocus = true, highlightCity = true) {
  if (shouldFocus) globe.focusCity(city);
  panel.render(travelData, city, { highlightCity });
}

function selectCountry(country) {
  const citiesInCountry = (travelData.cities || []).filter(
    (city) => city.country_code === country.country_code
  );
  const representativeCity = citiesInCountry[0];

  if (representativeCity) {
    globe.focusCity(representativeCity);
    panel.render(travelData, representativeCity, { highlightCity: false });
    return;
  }

  if (typeof globe.focusCountry === 'function') {
    globe.focusCountry(country);
  }
}

const searchInput = document.getElementById('search-input');
const searchResults = document.getElementById('search-results');

searchInput?.addEventListener('input', () => {
  const q = searchInput.value.trim().toLowerCase();
  if (!q) {
    searchResults?.classList.add('hidden');
    return;
  }

  const countryMatches = (travelData.countries || []).filter((country) => {
    const ja = (country.country_name || '').toLowerCase();
    const en = (country.country_name_en || '').toLowerCase();
    const code = (country.country_code || '').toLowerCase();
    return ja.includes(q) || en.includes(q) || code.includes(q);
  });

  searchResults.innerHTML = '';

  if (countryMatches.length > 0) {
    countryMatches.forEach((country) => {
      const li = document.createElement('li');
      const subLabel = [country.country_name_en, country.region].filter(Boolean).join(' · ');
      li.innerHTML = `<span>${country.country_name || country.country_name_en}</span><small>${subLabel}</small>`;
      li.onclick = () => {
        searchInput.value = '';
        searchResults.classList.add('hidden');
        selectCountry(country);
      };
      searchResults.appendChild(li);
    });
    searchResults.classList.remove('hidden');
    return;
  }

  const matches = (travelData.cities || []).filter((city) => {
    const country = (travelData.countries || []).find(
      (c) => c.country_code === city.country_code
    );
    return (
      (city.city_name || '').toLowerCase().includes(q) ||
      (city.city_name_en || '').toLowerCase().includes(q) ||
      (country?.country_name || '').toLowerCase().includes(q) ||
      (country?.country_name_en || '').toLowerCase().includes(q)
    );
  });

  const uniqueMatches = [];
  const seen = new Set();
  for (const city of matches) {
    const key = getCityDedupKey(city);
    if (seen.has(key)) continue;
    seen.add(key);
    uniqueMatches.push(city);
  }

  uniqueMatches.forEach((city) => {
    const country = (travelData.countries || []).find(
      (c) => c.country_code === city.country_code
    );
    const li = document.createElement('li');
    const enLabel = [city.city_name_en, country?.country_name_en].filter(Boolean).join(', ');
    li.innerHTML = `<span>${city.city_name}</span><small>${enLabel}</small>`;
    li.onclick = () => {
      searchInput.value = '';
      searchResults.classList.add('hidden');
      selectCity(city, true, true);
    };
    searchResults.appendChild(li);
  });

  searchResults.classList.toggle('hidden', uniqueMatches.length === 0);
});

async function init() {
  travelData = await loadTravelData('data.json');
  globe.renderPins(travelData.cities, travelData.countries);

  const initialCity =
    (travelData.cities || []).find((c) => c.country_code === 'JP') || travelData.cities?.[0];
  if (initialCity) {
    selectCity(initialCity, false, false);
  }

  await globe.loadEarthAssets(travelData);
}

init();