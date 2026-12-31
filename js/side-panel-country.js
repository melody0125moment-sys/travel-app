import { STAY_GAP_DAYS, countCountryVisits, getCityDedupKey } from './travel-data.js';
import {
  VISIT_HELP_TEXT, applyBadgeSpacing, ensureCityActionBar, ensureVisitLabel,
  findSectionHeading, formatStateLabel, getPanelRoot, getSortedCountryVisits,
  hideStatCards, isIslandPlace, renderTimelineSection, setPhotosSectionVisible, setVisitHelpMessage
} from './side-panel-common.js';

function hasCityVisits(city) {
  if (!city) return false;
  if (Array.isArray(city.visits)) return city.visits.length > 0;
  if (city.visit_count !== undefined && city.visit_count !== null && city.visit_count !== '') {
    return Number(city.visit_count) > 0;
  }
  return Boolean(city.visit_dates || city.companions);
}

function setVisitedCitiesSectionVisible(visible, countryCities = []) {
  const listEl = document.getElementById('country-city-list');
  if (!listEl) return;
  const panelRoot = getPanelRoot();
  const heading = findSectionHeading(listEl);
  if (heading && visible) {
    const islandCount = countryCities.filter(isIslandPlace).length;
    const cityCount = countryCities.length - islandCount;
    const label = islandCount > 0 && cityCount > 0 ? `${cityCount}都市・${islandCount}島` : islandCount > 0 ? `${islandCount}島` : `${cityCount}都市`;
    heading.textContent = `VISITED PLACES (${label})`;
  }
  const section = listEl.closest('[data-section="cities"], .visited-cities-section');
  if (section && panelRoot && section !== panelRoot && !section.contains(document.getElementById('country-name'))) {
    section.style.display = visible ? '' : 'none';
    return;
  }
  listEl.style.display = visible ? '' : 'none';
  if (heading) heading.style.display = visible ? '' : 'none';
}

function renderCityMenu(countryCities, activeCity, { buildCityDetailUrl, onSelectCity }) {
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
    const kindLabel = isIslandPlace(c) ? '島' : '都市';
    const subParts = [c.city_name_en, formatStateLabel(c), kindLabel].filter(Boolean);
    subSpan.textContent = subParts.length ? subParts.join(' · ') : `${kindLabel} · ${c.visit_count || 1}回`;
    link.append(nameSpan, subSpan);
    if (onSelectCity) {
      link.addEventListener('click', (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        onSelectCity(c);
      });
    }
    li.appendChild(link);
    listEl.appendChild(li);
  });
}

export function renderCountryPanel({
  travelData,
  country,
  city,
  countryCities,
  highlightCity,
  isLoading = false,
  buildCityDetailUrl,
  buildAddCountryUrl,
  buildVisitDetailUrl,
  onSelectCity
}) {
  const badgeEl = document.getElementById('country-region-badge');
  const subEnEl = document.getElementById('country-sub-en');
  const memoEl = document.getElementById('country-memo');
  const actionBar = ensureCityActionBar();
  const visitBadge = ensureVisitLabel();

  hideStatCards();
  applyBadgeSpacing(badgeEl);

  if (badgeEl) badgeEl.textContent = country.region || 'WORLD';
  document.getElementById('country-name').textContent = country.country_name;
  if (subEnEl) { subEnEl.style.display = ''; subEnEl.textContent = country.country_name_en || ''; }
  if (actionBar) {
    actionBar.style.display = 'flex';
    const backBtn = document.getElementById('btn-back-to-country');
    if (backBtn) backBtn.style.display = 'none';
  }

  const countryVisitCount = countCountryVisits(travelData, country.country_code, STAY_GAP_DAYS);
  if (visitBadge) {
    visitBadge.style.display = countryVisitCount > 0 ? 'inline-flex' : 'none';
    visitBadge.textContent = countryVisitCount > 0 ? `${countryVisitCount}回` : '';
  }
  setVisitHelpMessage(countryVisitCount > 0, VISIT_HELP_TEXT);

  if (memoEl) { memoEl.textContent = ''; memoEl.style.display = 'none'; }

  // VISITED PLACES は北から順に並べる（緯度が無い都市は後ろ）
  const visibleCities = (Array.isArray(countryCities) ? countryCities : [])
    .filter(hasCityVisits)
    .slice()
    .sort((a, b) => {
      const latA = Number(a?.lat);
      const latB = Number(b?.lat);
      const hasA = Number.isFinite(latA) && a?.lat !== '' && a?.lat != null;
      const hasB = Number.isFinite(latB) && b?.lat !== '' && b?.lat != null;
      if (hasA && hasB) return latB - latA;
      if (hasA) return -1;
      if (hasB) return 1;
      return 0;
    });

  setVisitedCitiesSectionVisible(visibleCities.length > 0, visibleCities);
  setPhotosSectionVisible(false);
  renderCityMenu(visibleCities, highlightCity ? city : null, { buildCityDetailUrl, onSelectCity });
  renderTimelineSection({
    titleText: 'VISITED TIMELINES',
    visits: getSortedCountryVisits(visibleCities),
    showCityName: true,
    buildVisitUrl: buildVisitDetailUrl,
    addUrl: buildAddCountryUrl ? buildAddCountryUrl(country) : '',
    addLabel: '+ 記録を追加',
    emptyText: isLoading ? '読み込み中…' : '訪問履歴はまだ登録されていません。',
    placement: 'after-cities',
    visible: true
  });
}