export const REGION_BY_COUNTRY = {
  JP: 'EAST ASIA', KR: 'EAST ASIA', CN: 'EAST ASIA', TW: 'EAST ASIA',
  TH: 'SOUTHEAST ASIA', PH: 'SOUTHEAST ASIA', VN: 'SOUTHEAST ASIA', ID: 'SOUTHEAST ASIA',
  MY: 'SOUTHEAST ASIA', SG: 'SOUTHEAST ASIA', IN: 'SOUTH ASIA',
  FR: 'EUROPE', IT: 'EUROPE', ES: 'EUROPE', GB: 'EUROPE', CH: 'EUROPE', DE: 'EUROPE',
  US: 'NORTH AMERICA', CA: 'NORTH AMERICA', AU: 'OCEANIA', NZ: 'OCEANIA'
};

export const COUNTRY_NAME_EN = {
  JP: 'Japan', KR: 'South Korea', CN: 'China', TW: 'Taiwan',
  TH: 'Thailand', PH: 'Philippines', VN: 'Vietnam', ID: 'Indonesia',
  MY: 'Malaysia', SG: 'Singapore', IN: 'India',
  FR: 'France', IT: 'Italy', ES: 'Spain', GB: 'United Kingdom', CH: 'Switzerland', DE: 'Germany',
  US: 'United States', CA: 'Canada', AU: 'Australia', NZ: 'New Zealand'
};

export const COUNTRY_NAME_JA = {
  JP: '日本', KR: '韓国', CN: '中国', TW: '台湾',
  TH: 'タイ', PH: 'フィリピン', VN: 'ベトナム', ID: 'インドネシア',
  MY: 'マレーシア', SG: 'シンガポール', IN: 'インド',
  FR: 'フランス', IT: 'イタリア', ES: 'スペイン', GB: 'イギリス', CH: 'スイス', DE: 'ドイツ',
  US: 'アメリカ', CA: 'カナダ', AU: 'オーストラリア', NZ: 'ニュージーランド'
};

export const isFacilityLikeName = (name) =>
  /\b(city hall|town hall|municipality|station|airport|terminal|hospital|school|university)\b|市役所|区役所|役場|駅|空港/i.test(
    String(name || '')
  );

export const isSeaOrWaterName = (name) =>
  /\b(sea|ocean|bay|gulf|strait|channel)\b|海$|湾$|海峡$/i.test(String(name || '').trim());

export function classifyPlaceType(item) {
  const cls = item.class || '';
  const type = item.type || '';
  if (type === 'island' || type === 'archipelago' || /島|諸島|island|islands/i.test(item.display_name || '')) {
    return 'island';
  }
  return cls === 'tourism' || type === 'attraction' ? 'spot' : 'city';
}

export function resolvePlaceType(form, fd, cityName, cityNameEn) {
  const selected = String(fd.get('place_type') || 'auto').trim().toLowerCase();
  if (selected === 'island' || selected === 'city') return selected;
  if (String(form?.dataset.placeType || '').trim().toLowerCase() === 'island') return 'island';
  return /島$|諸島$|列島$|\bislands?\b|\barchipelago\b/i.test(`${cityName} ${cityNameEn}`) ? 'island' : 'city';
}