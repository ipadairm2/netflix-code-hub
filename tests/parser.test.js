import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNetflixMessage, filterActiveItems } from '../src/parser.js';

const BASE_TIME = Date.parse('2026-12-05T14:00:00.000Z');

test('parses Vietnamese 4-digit sign-in code with spaces (exact screenshot format)', () => {
  const result = parseNetflixMessage({
    id: 'msg-vi-1',
    subject: 'Netflix: Mã đăng nhập của bạn',
    plainBody: [
      'Nhập mã này để đăng nhập',
      '',
      '0 6 7 5',
      '',
      'Nhập mã trên vào thiết bị của bạn để đăng nhập Netflix.',
      'Mã sẽ hết hạn sau 15 phút.'
    ].join('\n'),
    htmlBody: '',
    receivedAtMs: BASE_TIME
  });

  assert.ok(result);
  assert.equal(result.type, 'sign_in_code');
  assert.equal(result.code, '0675');
  assert.equal(result.actionUrl, null);
  assert.equal(result.language, 'vi');
  assert.equal(result.expiresInMinutes, 15);
  assert.equal(result.expiresAt, '2026-12-05T14:15:00.000Z');
});

test('parses English 4-digit sign-in code without spaces', () => {
  const result = parseNetflixMessage({
    id: 'msg-en-1',
    subject: 'Netflix: Your sign-in code',
    plainBody: 'Enter this code to sign in\n4821\nThis code will expire in 15 minutes.',
    htmlBody: '',
    receivedAtMs: BASE_TIME
  });

  assert.ok(result);
  assert.equal(result.type, 'sign_in_code');
  assert.equal(result.code, '4821');
  assert.equal(result.language, 'en');
  assert.equal(result.expiresInMinutes, 15);
});

test('parses Temporary Access Code link and unescapes HTML entities', () => {
  const result = parseNetflixMessage({
    id: 'msg-temp-1',
    subject: 'Mã truy cập tạm thời của bạn trên Netflix',
    plainBody: 'Bấm để nhận mã truy cập tạm thời. Liên kết sẽ hết hạn sau 15 phút.',
    htmlBody:
      '<a href="https://www.netflix.com/account/travel/verify?nftoken=abc123&amp;lnktrk=EMP">Nhận mã</a>',
    receivedAtMs: BASE_TIME
  });

  assert.ok(result);
  assert.equal(result.type, 'temp_access');
  assert.equal(result.code, null);
  assert.equal(
    result.actionUrl,
    'https://www.netflix.com/account/travel/verify?nftoken=abc123&lnktrk=EMP'
  );
  assert.equal(result.language, 'vi');
});

test('parses Update Netflix Household link (including /vn/ localized path)', () => {
  const result = parseNetflixMessage({
    id: 'msg-hh-1',
    subject: 'Quan trọng: Cách cập nhật Hộ gia đình Netflix của bạn',
    plainBody: 'Xác nhận yêu cầu cập nhật Hộ gia đình Netflix. Liên kết sẽ hết hạn sau 15 phút.',
    htmlBody:
      '<a href="https://www.netflix.com/vn/account/update-primary-location?nftoken=hh999&amp;g=1">Đúng, đây là tôi</a>',
    receivedAtMs: BASE_TIME
  });

  assert.ok(result);
  assert.equal(result.type, 'household_update');
  assert.equal(
    result.actionUrl,
    'https://www.netflix.com/vn/account/update-primary-location?nftoken=hh999&g=1'
  );
  assert.equal(result.language, 'vi');
});

test('blocks password reset emails for safety (VI and EN)', () => {
  const viReset = parseNetflixMessage({
    id: 'msg-reset-vi',
    subject: 'Hoàn tất yêu cầu đặt lại mật khẩu của bạn',
    plainBody: 'Nhấn vào đây để đặt lại mật khẩu Netflix của bạn: https://www.netflix.com/LoginHelp?token=xyz',
    htmlBody: '',
    receivedAtMs: BASE_TIME
  });

  const enReset = parseNetflixMessage({
    id: 'msg-reset-en',
    subject: 'Complete your password reset request',
    plainBody: 'Click below to reset your password.',
    htmlBody: '<a href="https://www.netflix.com/password?g=123">Reset Password</a>',
    receivedAtMs: BASE_TIME
  });

  assert.equal(viReset, null);
  assert.equal(enReset, null);
});

test('strictly filters out codes once 15-minute expiry passes', () => {
  const item = {
    id: 'msg-exp',
    type: 'sign_in_code',
    code: '0675',
    receivedAt: '2026-12-05T14:00:00.000Z',
    expiresAt: '2026-12-05T14:15:00.000Z'
  };

  const before = filterActiveItems([item], Date.parse('2026-12-05T14:14:59.000Z'));
  assert.equal(before.activeItems.length, 1);
  assert.equal(before.lastExpiredAt, null);

  const after = filterActiveItems([item], Date.parse('2026-12-05T14:15:00.000Z'));
  assert.equal(after.activeItems.length, 0);
  assert.equal(after.lastExpiredAt, '2026-12-05T14:15:00.000Z');
  assert.equal(after.lastExpiredType, 'sign_in_code');
});
