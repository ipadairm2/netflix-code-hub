/**
 * Netflix Code Hub — Google Apps Script Gmail Reader
 *
 * SETUP:
 * 1. Go to https://script.google.com/ and create a new project.
 * 2. Paste this entire file into Code.gs and save.
 * 3. Open Project Settings (gear icon) -> Script Properties -> Add script property:
 *      Property: API_SECRET
 *      Value:    <a long random secret matching APPS_SCRIPT_SECRET in your .env>
 * 4. Click Deploy -> New deployment -> Web app:
 *      - Execute as: Me (your Gmail account)
 *      - Who has access: Anyone
 * 5. Authorize Gmail read permission when prompted.
 * 6. Copy the Web App URL into APPS_SCRIPT_URL in your .env file.
 *
 * SECURITY:
 * - Only queries emails from info@account.netflix.com within the last 1 day.
 * - Explicitly ignores password reset, billing, and cancellation emails.
 * - Never returns expired codes or links (strictly enforces the email's 15-minute timeout).
 */

var DEFAULT_EXPIRY_MINUTES = 15;
var NETFLIX_SENDER_QUERY = 'from:info@account.netflix.com newer_than:1d';

function doGet(e) {
  try {
    var props = PropertiesService.getScriptProperties();
    var expectedSecret = (props.getProperty('API_SECRET') || '').trim();
    var providedSecret = ((e && e.parameter && e.parameter.token) || '').trim();

    if (!expectedSecret) {
      return jsonResponse({
        ok: false,
        error: 'API_SECRET is not configured in Script Properties.'
      });
    }

    if (!constantTimeEquals_(providedSecret, expectedSecret)) {
      return jsonResponse({
        ok: false,
        error: 'Unauthorized'
      });
    }

    var result = fetchNetflixCodes_();
    return jsonResponse(result);
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: 'Script error: ' + (err && err.message ? err.message : String(err))
    });
  }
}

/**
 * Run this manually inside the Apps Script editor (Run -> testFetch)
 * to verify Gmail authorization and inspect parsed output in Execution Log.
 */
function testFetch() {
  var result = fetchNetflixCodes_();
  Logger.log(JSON.stringify(result, null, 2));
}

function fetchNetflixCodes_() {
  var nowMs = Date.now();
  var threads = GmailApp.search(NETFLIX_SENDER_QUERY, 0, 12);
  var messages = [];

  for (var i = 0; i < threads.length; i++) {
    var threadMessages = threads[i].getMessages();
    for (var j = 0; j < threadMessages.length; j++) {
      messages.push(threadMessages[j]);
    }
  }

  // Sort newest first
  messages.sort(function (a, b) {
    return b.getDate().getTime() - a.getDate().getTime();
  });

  var activeItems = [];
  var lastExpiredAt = null;
  var lastExpiredType = null;

  for (var k = 0; k < messages.length; k++) {
    var msg = messages[k];
    var from = (msg.getFrom() || '').toLowerCase();
    if (from.indexOf('account.netflix.com') === -1) {
      continue;
    }

    var parsed = parseNetflixMessage_({
      id: msg.getId(),
      subject: msg.getSubject() || '',
      plainBody: msg.getPlainBody() || '',
      htmlBody: msg.getBody() || '',
      receivedAtMs: msg.getDate().getTime()
    });

    if (!parsed) {
      continue;
    }

    if (nowMs < parsed.expiresAtMs) {
      activeItems.push({
        id: parsed.id,
        type: parsed.type,
        subject: parsed.subject,
        code: parsed.code,
        actionUrl: parsed.actionUrl,
        requestedBy: parsed.requestedBy || null,
        receivedAt: new Date(parsed.receivedAtMs).toISOString(),
        expiresAt: new Date(parsed.expiresAtMs).toISOString(),
        expiresInMinutes: parsed.expiresInMinutes,
        language: parsed.language
      });
    } else if (!lastExpiredAt) {
      lastExpiredAt = new Date(parsed.expiresAtMs).toISOString();
      lastExpiredType = parsed.type;
    }
  }

  return {
    ok: true,
    checkedAt: new Date(nowMs).toISOString(),
    activeItems: activeItems,
    lastExpiredAt: lastExpiredAt,
    lastExpiredType: lastExpiredType
  };
}

function parseNetflixMessage_(input) {
  var subject = input.subject || '';
  var plainBody = (input.plainBody || '').replace(/\r\n/g, '\n');
  var htmlBody = input.htmlBody || '';
  var combinedLower = (subject + '\n' + plainBody).toLowerCase();

  // Safety blocklist: check SUBJECT only (real Household/Sign-In emails contain a
  // footer disclaimer saying "consider changing your password" / "thay đổi mật khẩu").
  var blockedSubjectPatterns = [
    /reset your password/i,
    /đặt lại mật khẩu/i,
    /password was changed/i,
    /mật khẩu.*đã được thay đổi/i,
    /update your payment/i,
    /cập nhật.*thanh toán/i
  ];
  for (var b = 0; b < blockedSubjectPatterns.length; b++) {
    if (blockedSubjectPatterns[b].test(subject)) {
      return null;
    }
  }

  var language = detectLanguage_(subject, plainBody);
  var expiresInMinutes = extractExpiryMinutes_(plainBody) || DEFAULT_EXPIRY_MINUTES;
  var expiresAtMs = input.receivedAtMs + expiresInMinutes * 60 * 1000;
  var requestedBy = extractRequesterInfo_(plainBody);

  // 1. Check for 4-digit sign-in code
  var isSignInEmail =
    /mã đăng nhập|sign[\s-]?in code|login code|nhập mã này để đăng nhập|enter this code to sign in/i.test(combinedLower);

  if (isSignInEmail) {
    var code = extractSignInCode_(plainBody, htmlBody);
    if (code) {
      return {
        id: input.id,
        type: 'sign_in_code',
        subject: subject,
        code: code,
        actionUrl: null,
        receivedAtMs: input.receivedAtMs,
        expiresAtMs: expiresAtMs,
        expiresInMinutes: expiresInMinutes,
        language: language
      };
    }
  }

  // 2. Check for Temporary Access Code link (travel / extra device, supports /vn/ locale prefixes)
  var tempAccessUrl = extractNetflixActionUrl_(
    htmlBody,
    plainBody,
    /https?:\/\/(?:www\.)?netflix\.com(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/account\/travel\/verify\?[^\s"'<>]+/i
  );
  if (tempAccessUrl) {
    return {
      id: input.id,
      type: 'temp_access',
      subject: subject,
      code: null,
      actionUrl: tempAccessUrl,
      requestedBy: requestedBy,
      receivedAtMs: input.receivedAtMs,
      expiresAtMs: expiresAtMs,
      expiresInMinutes: expiresInMinutes,
      language: language
    };
  }

  // 3. Check for Update Netflix Household link (supports /vn/ locale prefixes)
  var householdUrl = extractNetflixActionUrl_(
    htmlBody,
    plainBody,
    /https?:\/\/(?:www\.)?netflix\.com(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/account\/(?:update|set)-primary-location\?[^\s"'<>]+/i
  );
  if (householdUrl) {
    return {
      id: input.id,
      type: 'household_update',
      subject: subject,
      code: null,
      actionUrl: householdUrl,
      requestedBy: requestedBy,
      receivedAtMs: input.receivedAtMs,
      expiresAtMs: expiresAtMs,
      expiresInMinutes: expiresInMinutes,
      language: language
    };
  }

  // 4. Fallback for other household/access nftoken verification links
  var isHouseholdOrAccess =
    /hộ gia đình|household|truy cập tạm thời|temporary access|xác nhận|confirm/i.test(combinedLower);
  if (isHouseholdOrAccess) {
    var genericUrl = extractNetflixActionUrl_(
      htmlBody,
      plainBody,
      /https?:\/\/(?:www\.)?netflix\.com(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/account\/[^\s"'<>]*nftoken=[^\s"'<>]+/i
    );
    if (genericUrl && !/\/(?:password|loginhelp|cancel|billing)/i.test(genericUrl)) {
      return {
        id: input.id,
        type: /truy cập tạm thời|temporary access|travel/i.test(combinedLower + ' ' + genericUrl)
          ? 'temp_access'
          : 'household_update',
        subject: subject,
        code: null,
        actionUrl: genericUrl,
        requestedBy: requestedBy,
        receivedAtMs: input.receivedAtMs,
        expiresAtMs: expiresAtMs,
        expiresInMinutes: expiresInMinutes,
        language: language
      };
    }
  }

  return null;
}

function extractSignInCode_(plainBody, htmlBody) {
  // Strategy A: Code directly following the prompt phrase (handles "0 6 7 5" or "0675")
  var phraseRegex = /(?:nhập mã này để đăng nhập|enter this code to sign in)[\s\S]{0,160}?(\d(?:\s*\d){3})/i;
  var phraseMatch = plainBody.match(phraseRegex);
  if (phraseMatch && phraseMatch[1]) {
    var digitsA = phraseMatch[1].replace(/\s+/g, '');
    if (/^\d{4}$/.test(digitsA)) {
      return digitsA;
    }
  }

  // Strategy B: Standalone line with 4 digits (with or without spaces between them)
  var lines = plainBody.split('\n');
  for (var i = 0; i < lines.length; i++) {
    var trimmed = lines[i].trim();
    if (/^\d(?:\s+\d){3}$/.test(trimmed) || /^\d{4}$/.test(trimmed)) {
      return trimmed.replace(/\s+/g, '');
    }
  }

  // Strategy C: Strip HTML tags and search near the prompt phrase
  if (htmlBody) {
    var stripped = htmlBody
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<[^>]+>/g, '\n')
      .replace(/&nbsp;/gi, ' ');
    var htmlMatch = stripped.match(phraseRegex);
    if (htmlMatch && htmlMatch[1]) {
      var digitsC = htmlMatch[1].replace(/\s+/g, '');
      if (/^\d{4}$/.test(digitsC)) {
        return digitsC;
      }
    }
  }

  return null;
}

function extractNetflixActionUrl_(htmlBody, plainBody, regex) {
  var match = (htmlBody || '').match(regex) || (plainBody || '').match(regex);
  if (!match || !match[0]) {
    return null;
  }
  return decodeHtmlEntities_(match[0]);
}

function decodeHtmlEntities_(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function extractRequesterInfo_(plainBody) {
  // Matches e.g. "Do QT yêu cầu từ Philips - Smart TV vào ngày ..." or "Requested by QT from Philips - Smart TV on ..."
  var viMatch = plainBody.match(/Do\s+([^\n]+?)\s+yêu cầu từ\s+([^\n]+?)(?:\s+vào ngày|\s*$)/i);
  if (viMatch) {
    return viMatch[1].trim() + ' · ' + viMatch[2].trim();
  }
  var enMatch = plainBody.match(/Requested by\s+([^\n]+?)\s+from\s+([^\n]+?)(?:\s+on\s|\s*$)/i);
  if (enMatch) {
    return enMatch[1].trim() + ' · ' + enMatch[2].trim();
  }
  return null;
}

function extractExpiryMinutes_(plainBody) {
  // Matches "hết hạn sau 15 phút" or "expire in 15 minutes" / "expires after 15 minutes"
  var match = plainBody.match(/(?:hết hạn sau|expire[sd]?\s+(?:in|after))\s+(\d{1,2})\s*(?:phút|minutes?)/i);
  if (match && match[1]) {
    var mins = parseInt(match[1], 10);
    if (mins >= 1 && mins <= 60) {
      return mins;
    }
  }
  return DEFAULT_EXPIRY_MINUTES;
}

function detectLanguage_(subject, plainBody) {
  var text = subject + ' ' + plainBody;
  if (/[ăâđêôơưàáạảãèéẹẻẽìíịỉĩòóọỏõùúụủũỳýỵỷỹ]/i.test(text) || /đăng nhập|hộ gia đình|phút/i.test(text)) {
    return 'vi';
  }
  return 'en';
}

function constantTimeEquals_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  if (a.length !== b.length) {
    return false;
  }
  var diff = 0;
  for (var i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
