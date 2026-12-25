const JP_PREFECTURES = [
  ['01', '北海道', 'hokkaido', 43.0642, 141.3469],
  ['02', '青森県', 'aomori', 40.8244, 140.74],
  ['03', '岩手県', 'iwate', 39.7036, 141.1527],
  ['04', '宮城県', 'miyagi', 38.2688, 140.8721],
  ['05', '秋田県', 'akita', 39.7186, 140.1024],
  ['06', '山形県', 'yamagata', 38.2404, 140.3633],
  ['07', '福島県', 'fukushima', 37.7503, 140.4676],
  ['08', '茨城県', 'ibaraki', 36.3418, 140.4468],
  ['09', '栃木県', 'tochigi', 36.5658, 139.8836],
  ['10', '群馬県', 'gunma', 36.3911, 139.0608],
  ['11', '埼玉県', 'saitama', 35.8569, 139.6489],
  ['12', '千葉県', 'chiba', 35.6051, 140.1233],
  ['13', '東京都', 'tokyo', 35.6895, 139.6917],
  ['14', '神奈川県', 'kanagawa', 35.4478, 139.6425],
  ['15', '新潟県', 'niigata', 37.9026, 139.0232],
  ['16', '富山県', 'toyama', 36.6953, 137.2113],
  ['17', '石川県', 'ishikawa', 36.5944, 136.6256],
  ['18', '福井県', 'fukui', 36.0652, 136.2216],
  ['19', '山梨県', 'yamanashi', 35.6642, 138.5684],
  ['20', '長野県', 'nagano', 36.6513, 138.181],
  ['21', '岐阜県', 'gifu', 35.3912, 136.7223],
  ['22', '静岡県', 'shizuoka', 34.9769, 138.3831],
  ['23', '愛知県', 'aichi', 35.1802, 136.9066],
  ['24', '三重県', 'mie', 34.7303, 136.5086],
  ['25', '滋賀県', 'shiga', 35.0045, 135.8686],
  ['26', '京都府', 'kyoto', 35.0116, 135.7681],
  ['27', '大阪府', 'osaka', 34.6863, 135.52],
  ['28', '兵庫県', 'hyogo', 34.6913, 135.183],
  ['29', '奈良県', 'nara', 34.6851, 135.8048],
  ['30', '和歌山県', 'wakayama', 34.226, 135.1675],
  ['31', '鳥取県', 'tottori', 35.5039, 134.2377],
  ['32', '島根県', 'shimane', 35.4723, 133.0505],
  ['33', '岡山県', 'okayama', 34.6618, 133.9344],
  ['34', '広島県', 'hiroshima', 34.3966, 132.4596],
  ['35', '山口県', 'yamaguchi', 34.1861, 131.4706],
  ['36', '徳島県', 'tokushima', 34.0658, 134.5593],
  ['37', '香川県', 'kagawa', 34.3401, 134.0434],
  ['38', '愛媛県', 'ehime', 33.8416, 132.7657],
  ['39', '高知県', 'kochi', 33.5597, 133.5311],
  ['40', '福岡県', 'fukuoka', 33.6064, 130.4183],
  ['41', '佐賀県', 'saga', 33.2494, 130.2988],
  ['42', '長崎県', 'nagasaki', 32.7448, 129.8737],
  ['43', '熊本県', 'kumamoto', 32.7898, 130.7417],
  ['44', '大分県', 'oita', 33.2382, 131.6126],
  ['45', '宮崎県', 'miyazaki', 31.9111, 131.4239],
  ['46', '鹿児島県', 'kagoshima', 31.5602, 130.5581],
  ['47', '沖縄県', 'okinawa', 26.2124, 127.6809]
];

const SUFFIX_RE = /(都|道|府|県)$/;

export function findJpPrefectureMatches(query) {
  const raw = String(query || '').trim();
  if (!raw) return [];

  const lower = raw.toLowerCase().replace(/\s*prefecture$/i, '').trim();
  const baseJa = raw.replace(/(都|道|府|県)$/, '');

  return JP_PREFECTURES
    .filter(([code, name, romaji]) => {
      const baseName = name.replace(/(都|道|府|県)$/, '');
      return (
        code === raw ||
        name === raw ||
        baseName === raw ||
        baseName === baseJa ||
        (lower.length >= 2 && romaji.startsWith(lower))
      );
    })
    .map(([, name, , lat, lng]) => ({
      isExternal: true,
      category: 'place',
      label: name,
      subLabel: '日本 · 都道府県 · 未訪問',
      placeType: 'state',
      isAdminRegion: true,
      addresstype: 'state',
      type: 'administrative',
      featureCode: 'ADM1',
      population: 1000000,
      state: name,
      lat,
      lng,
      country_code: 'JP',
      country_name: '日本'
    }));
}