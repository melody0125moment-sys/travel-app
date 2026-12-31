// VOYAGE LOG 用 GAS（Apps Script）
// 変更したら Apps Script へ丸ごと貼り替えて、新しいバージョンでデプロイする。
// URLは変わらない。コード内に秘密の値は入れないこと。

const SHEET_NAMES = ['countries', 'cities', 'visits', 'photos', 'spots'];
const PHOTO_DRIVE_FOLDER_NAME = 'voyage_log_photos';
const DOGET_CACHE_KEY = 'voyage_doget_v1';
const DOGET_CACHE_TTL_SEC = 45;
const IDEMPOTENCY_CACHE_TTL_SEC = 21600; // 6時間

function getPhotoParentFolderId_() {
  const props = PropertiesService.getScriptProperties();
  return String(props.getProperty('PHOTO_PARENT_FOLDER_ID') || '').trim();
}

function formatCellValue_(val, timeZone) {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return Utilities.formatDate(val, timeZone, 'yyyy-MM-dd');
  }
  return val;
}

function getSheetData_(ss, name, timeZone = 'Asia/Tokyo') {
  const sheet = ss.getSheetByName(name);
  if (!sheet) return [];

  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  const headers = values[0].map((h) => String(h).trim());
  return values.slice(1).map((row) => {
    const obj = {};
    headers.forEach((key, idx) => {
      if (!key) return;
      obj[key] = formatCellValue_(row[idx], timeZone);
    });
    return obj;
  });
}

function jsonResponse_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function buildIdempotencyKey_(action, body) {
  const reqId = String(body.request_id || '').trim();
  if (!reqId) return '';
  if (action === 'appendPhotos') {
    const chunkIdx =
      body.chunk_index !== undefined && body.chunk_index !== null
        ? String(body.chunk_index)
        : '';
    return `idem:${action}:${reqId}:${chunkIdx}`;
  }
  return `idem:${action}:${reqId}`;
}

function getCachedIdempotencyResponse_(idemKey) {
  if (!idemKey) return null;
  try {
    return CacheService.getScriptCache().get(idemKey);
  } catch (_) {
    return null;
  }
}

function putCachedIdempotencyResponse_(idemKey, responseObj) {
  if (!idemKey) return;
  try {
    const serialized = JSON.stringify(responseObj);
    if (serialized.length < 90000) {
      CacheService.getScriptCache().put(idemKey, serialized, IDEMPOTENCY_CACHE_TTL_SEC);
    }
  } catch (_) {}
}

let cachedPhotoFolder_ = null;

function getOrCreatePhotoFolder_() {
  if (cachedPhotoFolder_) return cachedPhotoFolder_;
  const parentId = getPhotoParentFolderId_();
  const parentFolder = parentId
    ? DriveApp.getFolderById(parentId)
    : DriveApp.getRootFolder();
  const existing = parentFolder.getFoldersByName(PHOTO_DRIVE_FOLDER_NAME);
  cachedPhotoFolder_ = existing.hasNext()
    ? existing.next()
    : parentFolder.createFolder(PHOTO_DRIVE_FOLDER_NAME);
  return cachedPhotoFolder_;
}

function saveDataUrlToDrive_(dataUrl, fileName, folder) {
  const match = String(dataUrl).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return dataUrl;

  const mimeType = match[1];
  const base64Data = match[2];
  const ext = mimeType.split('/')[1]?.replace('jpeg', 'jpg') || 'jpg';
  const bytes = Utilities.base64Decode(base64Data);
  const blob = Utilities.newBlob(bytes, mimeType, `${fileName}.${ext}`);

  const targetFolder = folder || getOrCreatePhotoFolder_();
  const file = targetFolder.createFile(blob);
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (_) {}

  return `https://drive.google.com/thumbnail?id=${file.getId()}&sz=w800`;
}

function extractDriveFileId_(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url) return '';
  const patterns = [
    /[?&]id=([a-zA-Z0-9_-]{10,})/,
    /\/d\/([a-zA-Z0-9_-]{10,})/,
    /\/file\/d\/([a-zA-Z0-9_-]{10,})/
  ];
  for (const re of patterns) {
    const m = url.match(re);
    if (m && m[1]) return m[1];
  }
  return '';
}

function collectReferencedDriveFileIds_(photosSheet, excludeRowIndices = new Set()) {
  const refs = new Set();
  if (!photosSheet || photosSheet.getLastRow() < 2) return refs;
  const lastRow = photosSheet.getLastRow();
  const urlValues = photosSheet.getRange(2, 5, lastRow - 1, 1).getValues();
  for (let i = 0; i < urlValues.length; i++) {
    const rowNum = i + 2;
    if (excludeRowIndices.has(rowNum)) continue;
    const id = extractDriveFileId_(urlValues[i][0]);
    if (id) refs.add(id);
  }
  return refs;
}

function trashDriveFilesForPhotoRows_(ss, rowIndices, extraUrls = []) {
  const photosSheet = ss.getSheetByName('photos');
  const candidateIds = new Set();
  const rowList = rowIndices && rowIndices.size > 0 ? Array.from(rowIndices) : [];

  if (photosSheet && rowList.length > 0) {
    const lastRow = photosSheet.getLastRow();
    const urlColValues =
      lastRow >= 2 ? photosSheet.getRange(2, 5, lastRow - 1, 1).getValues() : [];
    rowList.forEach((rowNum) => {
      if (rowNum < 2 || rowNum > lastRow) return;
      const url = urlColValues[rowNum - 2]?.[0];
      const id = extractDriveFileId_(url);
      if (id) candidateIds.add(id);
    });
  }

  (Array.isArray(extraUrls) ? extraUrls : []).forEach((u) => {
    const id = extractDriveFileId_(u);
    if (id) candidateIds.add(id);
  });

  if (!candidateIds.size) return 0;

  const stillReferenced = collectReferencedDriveFileIds_(photosSheet, rowIndices);
  let trashedCount = 0;
  candidateIds.forEach((fileId) => {
    if (stillReferenced.has(fileId)) return;
    try {
      DriveApp.getFileById(fileId).setTrashed(true);
      trashedCount++;
    } catch (_) {}
  });
  return trashedCount;
}

function findMatchingRowIndices_(sheet, colIndex, targetValues) {
  const matched = new Set();
  if (!sheet || !targetValues || !targetValues.size) return matched;
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol <= colIndex) return matched;
  const values = sheet.getRange(2, colIndex + 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < values.length; i++) {
    const v = String(values[i][0]).trim();
    if (targetValues.has(v)) matched.add(i + 2);
  }
  return matched;
}

function collectColumnValuesSet_(sheet, colIndex) {
  const set = new Set();
  if (!sheet) return set;
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol <= colIndex) return set;
  const values = sheet.getRange(2, colIndex + 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < values.length; i++) {
    const v = String(values[i][0] || '').trim();
    if (v) set.add(v);
  }
  return set;
}

function deleteRowIndicesDesc_(sheet, rowIndices) {
  if (!sheet || !rowIndices || !rowIndices.size) return;
  const sorted = Array.from(rowIndices).sort((a, b) => b - a);
  sorted.forEach((rowNum) => {
    if (rowNum >= 2 && rowNum <= sheet.getLastRow()) {
      sheet.deleteRow(rowNum);
    }
  });
}

function appendRowsBulk_(sheet, rows) {
  if (!sheet || !Array.isArray(rows) || !rows.length) return;
  const startRow = Math.max(sheet.getLastRow() + 1, 2);
  const cols = rows[0].length;
  sheet.getRange(startRow, 1, rows.length, cols).setValues(rows);
}

function findRowIndexByCol_(sheet, colIndex, targetValue) {
  if (!sheet || !targetValue) return -1;
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol <= colIndex) return -1;

  const values = sheet.getRange(2, colIndex + 1, lastRow - 1, 1).getValues();
  const normalizedTarget = String(targetValue).trim();
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][0]).trim() === normalizedTarget) {
      return i + 2;
    }
  }
  return -1;
}

function writeRowSafe_(sheet, rowIdx, rowValues) {
  if (!sheet || rowIdx < 2) return;
  const cols = Math.max(sheet.getLastColumn(), rowValues.length);
  const values = rowValues.slice(0, cols);
  while (values.length < cols) values.push('');
  sheet.getRange(rowIdx, 1, 1, cols).setValues([values]);
}

function deleteRowsByColValue_(sheet, colIndex, targetValue) {
  if (!sheet || !targetValue) return;
  const rows = findMatchingRowIndices_(sheet, colIndex, new Set([String(targetValue).trim()]));
  deleteRowIndicesDesc_(sheet, rows);
}

function resolveCityIdsForDelete_(citiesSheet, body) {
  const ids = new Set();
  const rawCityId = String(body.city_id || '').trim();
  if (rawCityId) ids.add(rawCityId);

  const cc = String(body.country_code || '').trim().toUpperCase();
  const cityName = String(body.city_name || '').trim();
  const rawCityKey = String(body.city_key || '').trim().toLowerCase();

  if (citiesSheet && citiesSheet.getLastRow() >= 2) {
    const lastRow = citiesSheet.getLastRow();
    const lastCol = Math.max(citiesSheet.getLastColumn(), 4);
    const rows = citiesSheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
    rows.forEach((row) => {
      const id = String(row[0] || '').trim();
      const rowCc = String(row[1] || '').trim().toUpperCase();
      const rowName = String(row[2] || '').trim();
      const generatedKey = `${rowCc}__${rowName}`.toLowerCase();

      if (rawCityId && id === rawCityId) ids.add(id);
      else if (!rawCityId && cc && cityName && rowCc === cc && rowName === cityName && id) {
        ids.add(id);
      } else if (!rawCityId && rawCityKey && generatedKey === rawCityKey && id) {
        ids.add(id);
      }
    });
  }
  return ids;
}

function deletePhotosByUrls_(ss, { visitId, cityId, deletedPhotoUrls, skipDriveTrash = true }) {
  const photosSheet = ss.getSheetByName('photos');
  const urls = Array.isArray(deletedPhotoUrls)
    ? deletedPhotoUrls.map((u) => String(u || '').trim()).filter(Boolean)
    : [];
  if (!photosSheet || !urls.length || photosSheet.getLastRow() < 2) return 0;

  const targetUrls = new Set(urls);
  const targetFileIds = new Set(urls.map(extractDriveFileId_).filter(Boolean));
  const lastRow = photosSheet.getLastRow();
  const rows = photosSheet.getRange(2, 1, lastRow - 1, 5).getValues();
  const matchedRows = new Set();

  for (let i = 0; i < rows.length; i++) {
    const rowVisitId = String(rows[i][2] || '').trim();
    const rowCityId = String(rows[i][3] || '').trim();
    const rowUrl = String(rows[i][4] || '').trim();
    const rowFileId = extractDriveFileId_(rowUrl);

    const sameScope =
      (!visitId && !cityId) ||
      (visitId && rowVisitId === visitId) ||
      (!visitId && cityId && rowCityId === cityId);

    const isMatch =
      targetUrls.has(rowUrl) || (rowFileId && targetFileIds.has(rowFileId));

    if (sameScope && isMatch) {
      matchedRows.add(i + 2);
    }
  }

  if (!matchedRows.size) return 0;

  if (!skipDriveTrash) {
    trashDriveFilesForPhotoRows_(ss, matchedRows, urls);
  }
  deleteRowIndicesDesc_(photosSheet, matchedRows);
  return matchedRows.size;
}

// 先行アップロードで送った写真を、IDで消す（保存先URLは画面側で分からないため）
function deletePhotosByIds_(ss, { photoIds, skipDriveTrash = true }) {
  const photosSheet = ss.getSheetByName('photos');
  const ids = new Set(
    (Array.isArray(photoIds) ? photoIds : []).map((id) => String(id || '').trim()).filter(Boolean)
  );
  if (!photosSheet || !ids.size || photosSheet.getLastRow() < 2) return 0;
  const matchedRows = findMatchingRowIndices_(photosSheet, 0, ids);
  if (!matchedRows.size) return 0;
  if (!skipDriveTrash) {
    trashDriveFilesForPhotoRows_(ss, matchedRows, []);
  }
  deleteRowIndicesDesc_(photosSheet, matchedRows);
  return matchedRows.size;
}

function savePhotosBatch_(ss, { cityId, visitId, spots, photos, shouldDeleteExisting, deletedPhotoUrls = [] }) {
  const photosSheet = ss.getSheetByName('photos');
  let savedPhotoCount = 0;
  let spotPhotoCount = 0;

  if (!photosSheet) {
    return { savedPhotoCount, spotPhotoCount };
  }

  const photoList = Array.isArray(photos) ? photos : [];

  if (shouldDeleteExisting && visitId) {
    const visitRows = findMatchingRowIndices_(photosSheet, 2, new Set([visitId]));
    if (visitRows.size > 0) {
      const lastRow = photosSheet.getLastRow();
      const urlColValues =
        lastRow >= 2 ? photosSheet.getRange(2, 5, lastRow - 1, 1).getValues() : [];
      const nextUrls = new Set(
        photoList.map((p) => String(p?.url || '').trim()).filter(Boolean)
      );
      const removedRows = new Set();
      visitRows.forEach((rowNum) => {
        const existingUrl = String(urlColValues[rowNum - 2]?.[0] || '').trim();
        if (!nextUrls.has(existingUrl)) removedRows.add(rowNum);
      });
      if (removedRows.size > 0 || (Array.isArray(deletedPhotoUrls) && deletedPhotoUrls.length > 0)) {
        trashDriveFilesForPhotoRows_(ss, removedRows, deletedPhotoUrls);
      }
      deleteRowIndicesDesc_(photosSheet, visitRows);
    }
  }

  const existingPhotoIds = collectColumnValuesSet_(photosSheet, 0);
  const existingUrls = collectColumnValuesSet_(photosSheet, 4);

  const validSpotIds = new Set(
    (Array.isArray(spots) ? spots : [])
      .map((s) => String(s?.spot_id || '').trim())
      .filter(Boolean)
  );
  const usedPhotoIds = new Set();
  const photoRows = [];
  let photoFolder = null;

  if (photoList.length) {
    photoList.forEach((p, i) => {
      if (!p?.url) return;
      const rawUrl = String(p.url).trim();
      let photoId = String(p.photo_id || `photo_${visitId}_${i}`).trim();
      if (!photoId || usedPhotoIds.has(photoId)) {
        photoId = `photo_${visitId}_${Date.now()}_${i}`;
      }
      usedPhotoIds.add(photoId);

      if (existingPhotoIds.has(photoId)) {
        // 送り済みの写真は二重登録せず、スポットの紐づけとキャプションだけ追従する
        const rowIdx = findRowIndexByCol_(photosSheet, 0, photoId);
        if (rowIdx > 0) {
          const rawSpotId2 = String(p.spot_id || '').trim();
          const spotId2 = validSpotIds.has(rawSpotId2) ? rawSpotId2 : '';
          photosSheet.getRange(rowIdx, 2).setValue(spotId2);
          if (p.caption) photosSheet.getRange(rowIdx, 6).setValue(p.caption);
        }
        return;
      }
      if (!rawUrl.startsWith('data:') && existingUrls.has(rawUrl) && !shouldDeleteExisting) return;

      existingPhotoIds.add(photoId);
      if (!rawUrl.startsWith('data:')) existingUrls.add(rawUrl);

      const rawSpotId = String(p.spot_id || '').trim();
      const spotId = validSpotIds.has(rawSpotId) ? rawSpotId : '';

      let finalUrl = rawUrl;
      if (rawUrl.startsWith('data:')) {
        if (!photoFolder) photoFolder = getOrCreatePhotoFolder_();
        finalUrl = saveDataUrlToDrive_(rawUrl, `${cityId}_${photoId}`, photoFolder);
      }

      photoRows.push([
        photoId,
        spotId,
        visitId,
        cityId,
        finalUrl,
        p.caption || '',
        p.taken_at || ''
      ]);

      savedPhotoCount++;
      if (spotId) spotPhotoCount++;
    });
  }

  appendRowsBulk_(photosSheet, photoRows);
  return { savedPhotoCount, spotPhotoCount };
}

function invalidateDoGetCache_() {
  try {
    CacheService.getScriptCache().remove(DOGET_CACHE_KEY);
  } catch (_) {}
}

function doGet() {
  try {
    const cache = CacheService.getScriptCache();
    const cached = cache.get(DOGET_CACHE_KEY);
    if (cached) {
      return ContentService.createTextOutput(cached).setMimeType(ContentService.MimeType.JSON);
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const timeZone = ss.getSpreadsheetTimeZone() || 'Asia/Tokyo';

    const countries = getSheetData_(ss, 'countries', timeZone);
    const cities = getSheetData_(ss, 'cities', timeZone).map((c) => ({
      ...c,
      lat: Number(c.lat) || 0,
      lng: Number(c.lng) || 0
    }));
    const visits = getSheetData_(ss, 'visits', timeZone);
    const photos = getSheetData_(ss, 'photos', timeZone);
    const spots = getSheetData_(ss, 'spots', timeZone);

    const payload = JSON.stringify({
      ok: true,
      countries,
      cities,
      visits,
      photos,
      spots
    });

    if (payload.length < 95000) {
      cache.put(DOGET_CACHE_KEY, payload, DOGET_CACHE_TTL_SEC);
    }

    return ContentService.createTextOutput(payload).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
  } catch (lockErr) {
    return jsonResponse_({ ok: false, error: `Lock timeout: ${lockErr}` });
  }

  try {
    let body = {};
    try {
      body = JSON.parse(e?.postData?.contents || '{}');
    } catch (_) {
      return jsonResponse_({ ok: false, error: 'Invalid JSON payload' });
    }

    const action = String(body.action || '').trim();
    if (!action) {
      return jsonResponse_({ ok: false, error: 'Missing action' });
    }

    const idemKey = buildIdempotencyKey_(action, body);
    const cachedResponse = getCachedIdempotencyResponse_(idemKey);
    if (cachedResponse) {
      return ContentService.createTextOutput(cachedResponse).setMimeType(
        ContentService.MimeType.JSON
      );
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const skipDriveTrash = body.skip_drive_trash !== false; // 既定でシート削除を優先して高速化

    if (action === 'deleteVisit') {
      const visitId = String(body.visit_id || '').trim();
      let cityId = String(body.city_id || '').trim();
      let trashedCount = 0;
      let deletedCity = false;

      if (visitId) {
        const visitsSheet = ss.getSheetByName('visits');
        if (!cityId && visitsSheet && visitsSheet.getLastRow() >= 2) {
          const visitRows = visitsSheet.getRange(2, 1, visitsSheet.getLastRow() - 1, 2).getValues();
          for (let i = 0; i < visitRows.length; i++) {
            if (String(visitRows[i][0] || '').trim() === visitId) {
              cityId = String(visitRows[i][1] || '').trim();
              break;
            }
          }
        }

        const photosSheet = ss.getSheetByName('photos');
        const photoRows = findMatchingRowIndices_(photosSheet, 2, new Set([visitId]));
        if (!skipDriveTrash) {
          trashedCount = trashDriveFilesForPhotoRows_(ss, photoRows, body.deleted_photo_urls);
        }
        deleteRowIndicesDesc_(photosSheet, photoRows);
        deleteRowsByColValue_(ss.getSheetByName('spots'), 1, visitId);
        deleteRowsByColValue_(visitsSheet, 0, visitId);
      }

      if (cityId) {
        const visitsSheet = ss.getSheetByName('visits');
        const remaining = findMatchingRowIndices_(visitsSheet, 1, new Set([cityId]));
        if (remaining.size === 0) {
          const citiesSheet = ss.getSheetByName('cities');
          const cityRows = findMatchingRowIndices_(citiesSheet, 0, new Set([cityId]));
          if (cityRows.size > 0) {
            deleteRowIndicesDesc_(citiesSheet, cityRows);
            deletedCity = true;
          }
        }
      }

      invalidateDoGetCache_();
      const resObj = {
        ok: true,
        action,
        visit_id: visitId,
        city_id: cityId,
        deleted_city: deletedCity,
        trashed_photos: trashedCount,
        drive_trash_deferred: skipDriveTrash
      };
      putCachedIdempotencyResponse_(idemKey, resObj);
      return jsonResponse_(resObj);
    }

    if (action === 'deleteCity') {
      const citiesSheet = ss.getSheetByName('cities');
      const cityIds = resolveCityIdsForDelete_(citiesSheet, body);
      let trashedCount = 0;
      let deletedCitiesCount = 0;
      if (cityIds.size) {
        const visitsSheet = ss.getSheetByName('visits');
        const visitIds = new Set();
        if (visitsSheet && visitsSheet.getLastRow() >= 2) {
          const rows = visitsSheet.getRange(2, 1, visitsSheet.getLastRow() - 1, 2).getValues();
          rows.forEach(([vId, cId]) => {
            if (cityIds.has(String(cId).trim()) && vId) visitIds.add(String(vId).trim());
          });
        }
        const photosSheet = ss.getSheetByName('photos');
        const photoRowSet = new Set([
          ...findMatchingRowIndices_(photosSheet, 2, visitIds),
          ...findMatchingRowIndices_(photosSheet, 3, cityIds)
        ]);
        if (!skipDriveTrash) {
          trashedCount = trashDriveFilesForPhotoRows_(ss, photoRowSet, body.deleted_photo_urls);
        }
        deleteRowIndicesDesc_(photosSheet, photoRowSet);

        const spotsSheet = ss.getSheetByName('spots');
        const spotRowSet = new Set([
          ...findMatchingRowIndices_(spotsSheet, 1, visitIds),
          ...findMatchingRowIndices_(spotsSheet, 2, cityIds)
        ]);
        deleteRowIndicesDesc_(spotsSheet, spotRowSet);

        const visitRowSet = findMatchingRowIndices_(visitsSheet, 1, visitIds);
        deleteRowIndicesDesc_(visitsSheet, visitRowSet);

        const cityRowSet = findMatchingRowIndices_(citiesSheet, 0, cityIds);
        deletedCitiesCount = cityRowSet.size;
        deleteRowIndicesDesc_(citiesSheet, cityRowSet);
      }
      invalidateDoGetCache_();
      const resObj = {
        ok: true,
        action,
        city_id: Array.from(cityIds)[0] || String(body.city_id || '').trim(),
        deleted_cities: deletedCitiesCount,
        trashed_photos: trashedCount,
        drive_trash_deferred: skipDriveTrash
      };
      putCachedIdempotencyResponse_(idemKey, resObj);
      return jsonResponse_(resObj);
    }

    if (action === 'deletePhotosByIds') {
      const deletedCount = deletePhotosByIds_(ss, {
        photoIds: body.photo_ids,
        skipDriveTrash: body.skip_drive_trash !== false
      });
      invalidateDoGetCache_();
      const resObj = { ok: true, action, deleted_photos: deletedCount };
      putCachedIdempotencyResponse_(idemKey, resObj);
      return jsonResponse_(resObj);
    }

    const isEdit =
      Boolean(body.is_edit) || action === 'updateCity' || action === 'updateVisit';
    const skipDelete = Boolean(body.skip_delete);

    if (action === 'appendPhotos') {
      const cityId = String(body.city_id || body.city?.city_id || '').trim();
      const visitId = String(body.visit_id || body.visit?.visit_id || '').trim();
      if (!cityId || !visitId) {
        return jsonResponse_({
          ok: false,
          error: 'appendPhotos requires city_id and visit_id'
        });
      }

      if (Array.isArray(body.deleted_photo_urls) && body.deleted_photo_urls.length) {
        deletePhotosByUrls_(ss, {
          visitId,
          cityId,
          deletedPhotoUrls: body.deleted_photo_urls,
          skipDriveTrash: body.skip_drive_trash !== false
        });
      }

      const { savedPhotoCount, spotPhotoCount } = savePhotosBatch_(ss, {
        cityId,
        visitId,
        spots: body.spots,
        photos: body.photos,
        shouldDeleteExisting: false
      });

      invalidateDoGetCache_();
      const resObj = {
        ok: true,
        action,
        city_id: cityId,
        visit_id: visitId,
        savedPhotoCount,
        spotPhotoCount
      };
      putCachedIdempotencyResponse_(idemKey, resObj);
      return jsonResponse_(resObj);
    }

    // 1. country
    if (body.country?.country_code) {
      const sheet = ss.getSheetByName('countries');
      if (sheet) {
        const countryRow = [
          body.country.country_code,
          body.country.country_name || '',
          body.country.country_name_en || '',
          body.country.region || 'WORLD',
          body.country.memo || '',
          body.country.lat ?? '',
          body.country.lng ?? ''
        ];
        const rowIdx = findRowIndexByCol_(sheet, 0, body.country.country_code);
        if (rowIdx > 0) {
          if (isEdit) writeRowSafe_(sheet, rowIdx, countryRow);
        } else {
          sheet.appendRow(countryRow);
        }
      }
    }

    // 2. city
    const cityId = String(body.city?.city_id || `city_${Date.now()}`).trim();
    if (body.city?.city_name) {
      const sheet = ss.getSheetByName('cities');
      if (sheet) {
        const cityRow = [
          cityId,
          body.city.country_code || '',
          body.city.city_name,
          body.city.city_name_en || '',
          body.city.lat ?? '',
          body.city.lng ?? '',
          body.city.place_type || 'city',
          body.city.state || '',
          body.city.state_en || ''
        ];
        const rowIdx = findRowIndexByCol_(sheet, 0, cityId);
        if (rowIdx > 0) {
          if (isEdit) writeRowSafe_(sheet, rowIdx, cityRow);
        } else {
          sheet.appendRow(cityRow);
        }
      }
    }

    // 3. visit
    const visitId = String(body.visit?.visit_id || `visit_${Date.now()}`).trim();
    let visitAlreadyExisted = false;
    if (body.visit) {
      const sheet = ss.getSheetByName('visits');
      if (sheet) {
        const visitRow = [
          visitId,
          cityId,
          body.city?.country_code || body.visit.country_code || '',
          body.visit.visit_start || '',
          body.visit.visit_end || '',
          body.visit.companions || '',
          body.visit.highlights || '',
          body.visit.summary || ''
        ];
        const rowIdx = findRowIndexByCol_(sheet, 0, visitId);
        if (rowIdx > 0) {
          visitAlreadyExisted = true;
          writeRowSafe_(sheet, rowIdx, visitRow);
        } else {
          sheet.appendRow(visitRow);
        }
      }
    }

    // 4. spots
    const spotsSheet = ss.getSheetByName('spots');
    if (spotsSheet) {
      if ((isEdit || visitAlreadyExisted) && !skipDelete && visitId) {
        deleteRowsByColValue_(spotsSheet, 1, visitId);
      }
      if (Array.isArray(body.spots) && body.spots.length) {
        const existingSpotIds = collectColumnValuesSet_(spotsSheet, 0);
        const spotRows = [];
        body.spots
          .filter((s) => s?.name)
          .forEach((s, i) => {
            const spotId = String(s.spot_id || `spot_${Date.now()}_${i}`).trim();
            if (existingSpotIds.has(spotId)) return;
            existingSpotIds.add(spotId);
            spotRows.push([
              spotId,
              visitId,
              cityId,
              s.type || 'landmark',
              s.name,
              s.memo || ''
            ]);
          });
        appendRowsBulk_(spotsSheet, spotRows);
      }
    }

    // 5. photos
    if (isEdit && !skipDelete && Array.isArray(body.deleted_photo_urls) && body.deleted_photo_urls.length) {
      deletePhotosByUrls_(ss, {
        visitId,
        cityId,
        deletedPhotoUrls: body.deleted_photo_urls,
        skipDriveTrash
      });
    }

    const hasIncomingPhotos = Array.isArray(body.photos) && body.photos.length > 0;
    const { savedPhotoCount, spotPhotoCount } = savePhotosBatch_(ss, {
      cityId,
      visitId,
      spots: body.spots,
      photos: body.photos,
      shouldDeleteExisting: isEdit && !skipDelete && hasIncomingPhotos,
      deletedPhotoUrls: body.deleted_photo_urls
    });

    invalidateDoGetCache_();

    const resObj = {
      ok: true,
      action,
      is_edit: isEdit,
      city_id: cityId,
      visit_id: visitId,
      savedPhotoCount,
      spotPhotoCount
    };
    putCachedIdempotencyResponse_(idemKey, resObj);
    return jsonResponse_(resObj);
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function testDrivePhotoFolder() {
  const folder = getOrCreatePhotoFolder_();
  Logger.log('folderId=' + folder.getId());
}
