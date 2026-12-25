import { STAY_GAP_DAYS, countCityVisits } from './travel-data.js';
import {
  VISIT_HELP_TEXT, applyBadgeSpacing, ensureCityActionBar, ensureVisitLabel,
  formatStateLabelEn, getSortedCityVisits, hideStatCards, isUnvisitedPlace,
  renderTimelineSection, setPhotosSectionVisible, setVisitHelpMessage
} from './side-panel-common.js';

const CITY_NAME_EN_FALLBACK = {
  '東京都': 'Tokyo',
  '京都府': 'Kyoto',
  '大阪府': 'Osaka',
  '北海道': 'Hokkaido',
  '福岡県': 'Fukuoka',
  '沖縄県': 'Okinawa',
  '愛知県': 'Aichi',
  '兵庫県': 'Hyogo',
  '宮城県': 'Miyagi',
  '広島県': 'Hiroshima'
};

function resolveCityNameEn(city) {
  const raw = String(city?.city_name_en || '').trim();
  if (raw && !/[一-龥ぁ-んァ-ン]/.test(raw)) return raw;
  const key = String(city?.city_name || '').trim();
  return CITY_NAME_EN_FALLBACK[key] || raw;
}

function hideVisitedPlacesHeading() {
  const panel = document.querySelector('.detail-panel');
  if (!panel) return;
  panel.querySelectorAll('h1, h2, h3, h4, .section-title').forEach((el) => {
    const text = (el.textContent || '').trim();
    if (/VISITED\s*PLACES/i.test(text)) {
      el.style.display = 'none';
    }
  });
}

export function renderCityPanel({ travelData, country, city, buildCityDetailUrl, buildAddPlaceUrl, buildVisitDetailUrl, onBackToCountry }) {
  const badgeEl = document.getElementById('country-region-badge');
  const subEnEl = document.getElementById('country-sub-en');
  const memoEl = document.getElementById('country-memo');
  const actionBar = ensureCityActionBar();
  const visitBadge = ensureVisitLabel();

  hideStatCards();
  applyBadgeSpacing(badgeEl);

  const unvisited = isUnvisitedPlace(city);
  const visitCount = unvisited ? 0 : countCityVisits(city, STAY_GAP_DAYS);
  const countryLabel = country.country_name || country.country_code;
  const countryLabelEn = country.country_name_en || country.country_code;
  const stateLabelEn = formatStateLabelEn(city);

  if (badgeEl) badgeEl.textContent = [country.region || 'WORLD', countryLabelEn, stateLabelEn].filter(Boolean).join(' / ');
  document.getElementById('country-name').textContent = city.city_name;
  if (subEnEl) {
    const cityEn = resolveCityNameEn(city);
    subEnEl.textContent = cityEn;
    subEnEl.style.display = cityEn ? '' : 'none';
  }

  if (actionBar) {
    actionBar.style.display = 'flex';
    const backBtn = document.getElementById('btn-back-to-country');
    if (backBtn) {
      backBtn.textContent = `${countryLabel}を見る`;
      backBtn.onclick = () => onBackToCountry(travelData, city);
    }
  }

  if (visitBadge) {
    visitBadge.style.display = 'inline-flex';
    visitBadge.textContent = unvisited ? '未訪問' : `${visitCount || 1}回`;
  }
  setVisitHelpMessage(!unvisited, VISIT_HELP_TEXT);
  if (memoEl) { memoEl.textContent = ''; memoEl.style.display = 'none'; }

  const listEl = document.getElementById('country-city-list');
  if (listEl) listEl.style.display = 'none';
  setPhotosSectionVisible(false);

  renderTimelineSection({
    titleText: unvisited ? 'PLACE INFO' : 'VISIT TIMELINE',
    visits: unvisited ? [] : getSortedCityVisits(city),
    showCityName: false,
    buildVisitUrl: unvisited ? null : buildVisitDetailUrl,
    detailUrl: unvisited ? '' : buildCityDetailUrl(city),
    detailLabel: '詳細を見る →',
    addUrl: buildAddPlaceUrl(city, country),
    addLabel: '+ 記録を追加',
    emptyText: 'まだ訪問記録はありません。上のボタンから追加できます。',
    placement: 'before-photos',
    visible: true
  });

  requestAnimationFrame(hideVisitedPlacesHeading);
}