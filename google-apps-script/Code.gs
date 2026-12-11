/**
 * Trip Pocket — Google Drive Auto-Folder Uploader & Short Map Link Resolver
 *
 * โครงสร้างโฟลเดอร์ที่ระบบสร้างให้อัตโนมัติ (เริ่มจากปี 2026 และปีถัดไป):
 *   Trip Pocket/
 *     └── 2026/
 *           └── 2026-04_ญี่ปุ่น_โตเกียว/
 *                 ├── Photos/
 *                 └── Videos/
 *
 * วิธีติดตั้ง (ฟรี 100%):
 * 1. ไปที่ https://script.google.com แล้วกด "New project" (โปรเจกต์ใหม่)
 * 2. ลบโค้ดเดิมออกทั้งหมด แล้ววางโค้ดไฟล์นี้ลงไป
 * 3. กดปุ่ม Deploy (ทำให้ใช้งานได้) > New deployment (การทำให้ใช้งานได้รายการใหม่)
 * 4. เลือกประเภทเป็น Web app (เว็บแอป)
 *    - Execute as: Me (ตัวฉันเอง)
 *    - Who has access: Anyone (ทุกคน)
 * 5. กด Deploy > อนุญาตสิทธิ์ Google Drive > คัดลอก Web App URL ไปวางในหน้า "ตั้งค่า & Cloud" ของ Trip Pocket
 */

function doGet() {
  return jsonResponse({
    ok: true,
    service: 'Trip Pocket Google Drive Bridge',
    status: 'ready'
  });
}

function doPost(e) {
  try {
    var raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    var data = JSON.parse(raw);
    var action = data.action || '';

    if (action === 'ping') {
      var rootName = sanitizeName(data.rootFolder || 'Trip Pocket', 'Trip Pocket');
      var startYear = Number(data.startYear) || 2026;
      var root = getOrCreateSubFolder(DriveApp.getRootFolder(), rootName);
      // Ensure start year folder (2026) is ready right away
      getOrCreateSubFolder(root, String(startYear));
      return jsonResponse({
        ok: true,
        rootFolder: rootName,
        folderUrl: root.getUrl()
      });
    }

    if (action === 'uploadMedia') {
      return handleUploadMedia(data);
    }

    if (action === 'resolveMapLink') {
      return handleResolveMapLink(data.url);
    }

    return jsonResponse({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function handleUploadMedia(data) {
  var rootName = sanitizeName(data.rootFolder || 'Trip Pocket', 'Trip Pocket');
  var startYear = Number(data.startYear) || 2026;
  var visitDate = String(data.visitDate || '');
  var parsedYear = visitDate.length >= 4 ? parseInt(visitDate.slice(0, 4), 10) : new Date().getFullYear();
  var year = Math.max(startYear, isNaN(parsedYear) ? startYear : parsedYear);
  var month = visitDate.length >= 7 ? visitDate.slice(5, 7) : Utilities.formatDate(new Date(), 'Asia/Bangkok', 'MM');

  var countryPart = sanitizeName(data.country, 'World').replace(/\s+/g, '_');
  var provincePart = sanitizeName(data.province, 'Trip').replace(/\s+/g, '_');
  var placePart = sanitizeName(data.place, 'Memory').replace(/\s+/g, '_').slice(0, 28);

  var tripFolderName = year + '-' + month + '_' + countryPart + '_' + provincePart;
  var mimeType = String(data.mimeType || 'application/octet-stream');
  var isVideo = mimeType.indexOf('video/') === 0;
  var mediaSubFolderName = isVideo ? 'Videos' : 'Photos';

  // Create folder hierarchy: Root / Year (2026+) / YYYY-MM_Country_Province / Photos|Videos
  var rootFolder = getOrCreateSubFolder(DriveApp.getRootFolder(), rootName);
  var yearFolder = getOrCreateSubFolder(rootFolder, String(year));
  var tripFolder = getOrCreateSubFolder(yearFolder, tripFolderName);
  var mediaFolder = getOrCreateSubFolder(tripFolder, mediaSubFolderName);

  // Build organized filename: YYYYMMDD_Place_OriginalName
  var datePrefix = visitDate ? visitDate.replace(/-/g, '') : Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyyMMdd');
  var origName = sanitizeName(data.fileName || (isVideo ? 'video.mp4' : 'photo.jpg'), 'file');
  var finalFileName = datePrefix + '_' + placePart + '_' + origName;

  var bytes = Utilities.base64Decode(data.base64);
  var blob = Utilities.newBlob(bytes, mimeType, finalFileName);
  var file = mediaFolder.createFile(blob);

  // Allow viewing inside Trip Pocket Lightbox preview
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  var fileId = file.getId();
  var directUrl = isVideo
    ? 'https://drive.google.com/uc?export=download&id=' + fileId
    : 'https://lh3.googleusercontent.com/d/' + fileId + '=w1600';

  return jsonResponse({
    ok: true,
    fileId: fileId,
    fileName: finalFileName,
    viewUrl: file.getUrl(),
    directUrl: directUrl,
    folderPath: rootName + ' / ' + year + ' / ' + tripFolderName + ' / ' + mediaSubFolderName,
    folderUrl: tripFolder.getUrl()
  });
}

function handleResolveMapLink(shortUrl) {
  if (!shortUrl) return jsonResponse({ ok: false, error: 'Missing url' });
  try {
    var resp = UrlFetchApp.fetch(shortUrl, {
      followRedirects: false,
      muteHttpExceptions: true
    });
    var headers = resp.getHeaders();
    var loc = headers['Location'] || headers['location'] || '';
    if (loc) {
      return jsonResponse({ ok: true, expandedUrl: loc });
    }
    return jsonResponse({ ok: false, error: 'No redirect header found' });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) });
  }
}

function getOrCreateSubFolder(parentFolder, folderName) {
  var iter = parentFolder.getFoldersByName(folderName);
  if (iter.hasNext()) {
    return iter.next();
  }
  return parentFolder.createFolder(folderName);
}

function sanitizeName(str, fallback) {
  var cleaned = String(str || '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '')
    .slice(0, 60);
  return cleaned || fallback;
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
