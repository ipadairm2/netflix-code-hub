const DEFAULT_EXPIRY_MINUTES = 15;

export function decodeHtmlEntities(str = '') {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

export function detectLanguage(subject = '', plainBody = '') {
  const text = `${subject} ${plainBody}`;
  if (
    /[ăâđêôơưàáạảãèéẹẻẽìíịỉĩòóọỏõùúụủũỳýỵỷỹ]/i.test(text) ||
    /đăng nhập|hộ gia đình|phút/i.test(text)
  ) {
    return 'vi';
  }
  return 'en';
}

export function extractRequesterInfo(plainBody = '') {
  const viMatch = plainBody.match(/Do\s+([^\n]+?)\s+yêu cầu từ\s+([^\n]+?)(?:\s+vào ngày|\s*$)/i);
  if (viMatch) {
    return `${viMatch[1].trim()} · ${viMatch[2].trim()}`;
  }
  const enMatch = plainBody.match(/Requested by\s+([^\n]+?)\s+from\s+([^\n]+?)(?:\s+on\s|\s*$)/i);
  if (enMatch) {
    return `${enMatch[1].trim()} · ${enMatch[2].trim()}`;
  }
  return null;
}

export function extractExpiryMinutes(plainBody = '') {
  const match = plainBody.match(
    /(?:hết hạn sau|expire[sd]?\s+(?:in|after))\s+(\d{1,2})\s*(?:phút|minutes?)/i
  );
  if (match && match[1]) {
    const mins = parseInt(match[1], 10);
    if (mins >= 1 && mins <= 60) {
      return mins;
    }
  }
  return DEFAULT_EXPIRY_MINUTES;
}

export function extractSignInCode(plainBody = '', htmlBody = '') {
  const phraseRegex =
    /(?:nhập mã này để đăng nhập|enter this code to sign in)[\s\S]{0,160}?(\d(?:\s*\d){3})/i;

  const phraseMatch = plainBody.match(phraseRegex);
  if (phraseMatch && phraseMatch[1]) {
    const digits = phraseMatch[1].replace(/\s+/g, '');
    if (/^\d{4}$/.test(digits)) {
      return digits;
    }
  }

  for (const line of plainBody.split('\n')) {
    const trimmed = line.trim();
    if (/^\d(?:\s+\d){3}$/.test(trimmed) || /^\d{4}$/.test(trimmed)) {
      return trimmed.replace(/\s+/g, '');
    }
  }

  if (htmlBody) {
    const stripped = htmlBody
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<[^>]+>/g, '\n')
      .replace(/&nbsp;/gi, ' ');
    const htmlMatch = stripped.match(phraseRegex);
    if (htmlMatch && htmlMatch[1]) {
      const digits = htmlMatch[1].replace(/\s+/g, '');
      if (/^\d{4}$/.test(digits)) {
        return digits;
      }
    }
  }

  return null;
}

function extractNetflixActionUrl(htmlBody, plainBody, regex) {
  const match = (htmlBody || '').match(regex) || (plainBody || '').match(regex);
  if (!match || !match[0]) {
    return null;
  }
  return decodeHtmlEntities(match[0]);
}

export function parseNetflixMessage(input) {
  const subject = input.subject || '';
  const plainBody = (input.plainBody || '').replace(/\r\n/g, '\n');
  const htmlBody = input.htmlBody || '';
  const combinedLower = `${subject}\n${plainBody}`.toLowerCase();

  // Safety blocklist: check SUBJECT only (real Household/Sign-In emails include
  // a disclaimer saying "consider changing your password" / "thay đổi mật khẩu").
  const blockedSubjectPatterns = [
    /reset your password/i,
    /đặt lại mật khẩu/i,
    /password was changed/i,
    /mật khẩu.*đã được thay đổi/i,
    /update your payment/i,
    /cập nhật.*thanh toán/i
  ];

  for (const pattern of blockedSubjectPatterns) {
    if (pattern.test(subject)) {
      return null;
    }
  }

  const language = detectLanguage(subject, plainBody);
  const expiresInMinutes = extractExpiryMinutes(plainBody);
  const requestedBy = extractRequesterInfo(plainBody);
  const receivedAtMs = Number(input.receivedAtMs);
  const expiresAtMs = receivedAtMs + expiresInMinutes * 60 * 1000;

  const isSignInEmail =
    /mã đăng nhập|sign[\s-]?in code|login code|nhập mã này để đăng nhập|enter this code to sign in/i.test(
      combinedLower
    );

  if (isSignInEmail) {
    const code = extractSignInCode(plainBody, htmlBody);
    if (code) {
      return {
        id: input.id,
        type: 'sign_in_code',
        subject,
        code,
        actionUrl: null,
        receivedAt: new Date(receivedAtMs).toISOString(),
        expiresAt: new Date(expiresAtMs).toISOString(),
        expiresInMinutes,
        language
      };
    }
  }

  const tempAccessUrl = extractNetflixActionUrl(
    htmlBody,
    plainBody,
    /https?:\/\/(?:www\.)?netflix\.com(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/account\/travel\/verify\?[^\s"'<>]+/i
  );
  if (tempAccessUrl) {
    return {
      id: input.id,
      type: 'temp_access',
      subject,
      code: null,
      actionUrl: tempAccessUrl,
      requestedBy,
      receivedAt: new Date(receivedAtMs).toISOString(),
      expiresAt: new Date(expiresAtMs).toISOString(),
      expiresInMinutes,
      language
    };
  }

  const householdUrl = extractNetflixActionUrl(
    htmlBody,
    plainBody,
    /https?:\/\/(?:www\.)?netflix\.com(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/account\/(?:update|set)-primary-location\?[^\s"'<>]+/i
  );
  if (householdUrl) {
    return {
      id: input.id,
      type: 'household_update',
      subject,
      code: null,
      actionUrl: householdUrl,
      requestedBy,
      receivedAt: new Date(receivedAtMs).toISOString(),
      expiresAt: new Date(expiresAtMs).toISOString(),
      expiresInMinutes,
      language
    };
  }

  const isHouseholdOrAccess =
    /hộ gia đình|household|truy cập tạm thời|temporary access|xác nhận|confirm/i.test(combinedLower);

  if (isHouseholdOrAccess) {
    const genericUrl = extractNetflixActionUrl(
      htmlBody,
      plainBody,
      /https?:\/\/(?:www\.)?netflix\.com(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/account\/[^\s"'<>]*nftoken=[^\s"'<>]+/i
    );
    if (genericUrl && !/\/(?:password|loginhelp|cancel|billing)/i.test(genericUrl)) {
      return {
        id: input.id,
        type: /truy cập tạm thời|temporary access|travel/i.test(`${combinedLower} ${genericUrl}`)
          ? 'temp_access'
          : 'household_update',
        subject,
        code: null,
        actionUrl: genericUrl,
        requestedBy,
        receivedAt: new Date(receivedAtMs).toISOString(),
        expiresAt: new Date(expiresAtMs).toISOString(),
        expiresInMinutes,
        language
      };
    }
  }

  return null;
}

export function filterActiveItems(items = [], nowMs = Date.now()) {
  const activeItems = [];
  let lastExpiredAt = null;
  let lastExpiredType = null;

  for (const item of items) {
    const expiresAtMs = Date.parse(item.expiresAt);
    if (!Number.isFinite(expiresAtMs)) {
      continue;
    }

    if (nowMs < expiresAtMs) {
      activeItems.push(item);
    } else if (!lastExpiredAt || expiresAtMs > Date.parse(lastExpiredAt)) {
      lastExpiredAt = item.expiresAt;
      lastExpiredType = item.type || null;
    }
  }

  return { activeItems, lastExpiredAt, lastExpiredType };
}
