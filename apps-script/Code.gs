/**
 * Backend form đăng ký học – Google Apps Script + Google Sheet.
 *
 * Bảo vệ phía server (không tin bất kỳ dữ liệu nào từ trình duyệt):
 *  - Validate lại toàn bộ trường (độ dài, ký tự, SĐT di động VN, năm sinh).
 *  - Chặn trùng tuyệt đối theo khóa "SĐT|tên bé đã bỏ dấu", kiểm tra trong
 *    LockService để 2 request đồng thời không lọt cùng lúc.
 *  - Honeypot, giới hạn kích thước payload.
 *  - Rate limit: theo SĐT và giới hạn tổng số đăng ký / khung thời gian
 *    (Apps Script không cung cấp IP người gửi).
 *  - Google reCAPTCHA v2 (bật khi có RECAPTCHA_SECRET trong Script Properties).
 *  - Chống "CSV/Formula injection": giá trị bắt đầu bằng = + - @ được vô hiệu hóa.
 *
 * Apps Script luôn trả HTTP 200, nên kết quả nằm trong JSON: { status: ... }
 *   created | duplicate | rate_limited | invalid | error
 */

var CONFIG = {
  SHEET_NAME: 'DangKy',
  PHONE_COOLDOWN_SEC: 60,       // 1 SĐT chỉ được gửi 1 lần / 60s (kể cả khi lỗi)
  GLOBAL_WINDOW_SEC: 600,       // khung 10 phút
  GLOBAL_MAX_PER_WINDOW: 30,    // tối đa 30 đăng ký mới / 10 phút cho toàn site
  MAX_BODY_BYTES: 4096,
  NOTIFY_EMAIL: ''              // điền email để nhận thông báo khi có đăng ký mới (để trống = tắt)
  // reCAPTCHA secret đặt trong Script Properties: RECAPTCHA_SECRET (không ghi vào code)
};

var HEADERS = ['Thời gian', 'Họ tên bé', 'Năm sinh', 'Họ tên phụ huynh', 'SĐT', 'Ghi chú', 'Khóa trùng', 'Trạng thái'];
var KEY_COL = 7;   // cột "Khóa trùng"
var PHONE_RE = /^0(3|5|7|8|9)\d{8}$/;
// Chữ cái tiếng Việt + khoảng trắng + ' . -  (Apps Script V8 chưa chắc hỗ trợ \p{L} nên liệt kê dải Unicode)
var NAME_RE = /^[A-Za-z\u00C0-\u024F\u1E00-\u1EFF][A-Za-z\u00C0-\u024F\u1E00-\u1EFF\s'.\-]{1,59}$/;

/** Chạy 1 lần từ trình soạn thảo để tạo sheet + định dạng cột. */
function setup() {
  var sheet = getSheet_();
  sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
  sheet.setFrozenRows(1);
  sheet.getRange('E:E').setNumberFormat('@');   // giữ số 0 đầu SĐT
  sheet.getRange('G:G').setNumberFormat('@');
  sheet.hideColumns(KEY_COL);
}

function doGet() {
  return json_({ status: 'ok', service: 'register' });
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) || '';
    if (!raw || raw.length > CONFIG.MAX_BODY_BYTES) return json_({ status: 'invalid' });

    var body;
    try { body = JSON.parse(raw); } catch (err) { return json_({ status: 'invalid' }); }
    if (!body || typeof body !== 'object') return json_({ status: 'invalid' });

    // Honeypot: trả "created" giả để bot không biết bị chặn
    if (str_(body.website) !== '') return json_({ status: 'created' });

    var data = {
      child_name: cleanName_(body.child_name),
      birth_year: str_(body.birth_year),
      parent_name: cleanName_(body.parent_name),
      phone: normalizePhone_(body.phone),
      note: str_(body.note).replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').slice(0, 300)
    };

    var errors = validate_(data);
    if (errors.length) return json_({ status: 'invalid', fields: errors });

    var cache = CacheService.getScriptCache();

    // Rate limit theo SĐT
    var phoneKey = 'p:' + data.phone;
    if (cache.get(phoneKey)) return json_({ status: 'rate_limited' });

    // Captcha (nếu đã cấu hình secret)
    var secret = (PropertiesService.getScriptProperties().getProperty('RECAPTCHA_SECRET') || '').trim();
    if (secret) {
      var reason = verifyRecaptcha_(secret, str_(body.captcha));
      if (reason) return json_({ status: 'invalid', fields: ['captcha'], reason: reason });
    }
    cache.put(phoneKey, '1', CONFIG.PHONE_COOLDOWN_SEC);

    var dupKey = data.phone + '|' + nameKey_(data.child_name);

    var lock = LockService.getScriptLock();
    if (!lock.tryLock(10000)) return json_({ status: 'error' });
    try {
      var sheet = getSheet_();

      // Chặn trùng: tìm khóa chính xác trong cột "Khóa trùng"
      var found = sheet.getRange(1, KEY_COL, Math.max(sheet.getLastRow(), 1), 1)
        .createTextFinder(dupKey).matchEntireCell(true).matchCase(true).findNext();
      if (found) return json_({ status: 'duplicate' });

      // Rate limit tổng
      var bucket = 'g:' + Math.floor(Date.now() / 1000 / CONFIG.GLOBAL_WINDOW_SEC);
      var count = Number(cache.get(bucket) || 0);
      if (count >= CONFIG.GLOBAL_MAX_PER_WINDOW) return json_({ status: 'rate_limited' });
      cache.put(bucket, String(count + 1), CONFIG.GLOBAL_WINDOW_SEC);

      sheet.appendRow([
        new Date(),
        safe_(data.child_name),
        data.birth_year,
        safe_(data.parent_name),
        data.phone,
        safe_(data.note),
        dupKey,
        'Mới'
      ]);
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }

    notify_(data);
    return json_({ status: 'created' });
  } catch (err) {
    console.error(err);
    return json_({ status: 'error' });
  }
}

/* ---------- helpers ---------- */

function getSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(CONFIG.SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(CONFIG.SHEET_NAME);
  if (sheet.getLastRow() === 0) sheet.appendRow(HEADERS);
  return sheet;
}

function str_(v) {
  return (typeof v === 'string' || typeof v === 'number') ? String(v).trim() : '';
}

function cleanName_(v) {
  return str_(v).replace(/\s+/g, ' ').slice(0, 60);
}

function normalizePhone_(v) {
  v = str_(v).replace(/[\s.\-()]/g, '');
  if (v.indexOf('+84') === 0) v = '0' + v.slice(3);
  else if (v.indexOf('84') === 0 && v.length === 11) v = '0' + v.slice(2);
  return v;
}

function nameKey_(v) {
  return cleanName_(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

function validate_(d) {
  var bad = [];
  if (!NAME_RE.test(d.child_name)) bad.push('child_name');
  if (d.birth_year !== '2020' && d.birth_year !== '2021') bad.push('birth_year');
  if (!NAME_RE.test(d.parent_name)) bad.push('parent_name');
  if (!PHONE_RE.test(d.phone)) bad.push('phone');
  return bad;
}

/** Vô hiệu hóa công thức khi mở bằng Sheets/Excel (formula injection). */
function safe_(v) {
  return /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
}

/**
 * Xác minh token với Google. Trả về '' nếu hợp lệ, ngược lại là mã lý do
 * (an toàn để trả về client, giúp chẩn đoán; không chứa secret).
 * Chi tiết cũng được ghi vào Apps Script → Lần thực thi (Executions).
 */
function verifyRecaptcha_(secret, token) {
  if (!token) return 'missing-token';
  if (token.length > 4096) return 'bad-token';
  try {
    var res = UrlFetchApp.fetch('https://www.google.com/recaptcha/api/siteverify', {
      method: 'post',
      payload: { secret: secret, response: token },
      muteHttpExceptions: true
    });
    var out = JSON.parse(res.getContentText());
    if (out.success !== true) {
      var codes = (out['error-codes'] || []).join(',') || 'unknown';
      console.warn('reCAPTCHA fail: ' + codes);
      return codes;   // VD: invalid-input-secret, invalid-input-response, timeout-or-duplicate
    }
    // Chỉ chấp nhận token sinh ra từ đúng tên miền (ALLOWED_HOSTNAME, có thể nhiều tên, cách nhau dấu phẩy)
    var allowed = (PropertiesService.getScriptProperties().getProperty('ALLOWED_HOSTNAME') || '')
      .split(',').map(normHost_).filter(String);
    var got = normHost_(out.hostname);
    if (allowed.length && allowed.indexOf(got) === -1) {
      console.warn('reCAPTCHA hostname mismatch: got "' + got + '", allowed "' + allowed.join(',') + '"');
      return 'hostname-mismatch:' + got;
    }
    return '';
  } catch (err) {
    console.error(err);
    return 'verify-error';
  }
}

/** "https://www.ABC.vn/" -> "abc.vn" */
function normHost_(h) {
  return String(h || '').trim().toLowerCase()
    .replace(/^[a-z]+:\/\//, '').replace(/[\/:].*$/, '').replace(/^www\./, '');
}

function notify_(d) {
  if (!CONFIG.NOTIFY_EMAIL) return;
  try {
    MailApp.sendEmail(CONFIG.NOTIFY_EMAIL, 'Đăng ký học mới: ' + d.child_name,
      'Bé: ' + d.child_name + ' (' + d.birth_year + ')\n' +
      'Phụ huynh: ' + d.parent_name + '\n' +
      'SĐT/Zalo: ' + d.phone + '\n' +
      'Ghi chú: ' + (d.note || '-'));
  } catch (err) {
    console.error(err);
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
