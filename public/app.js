import { initHoverFill } from './hover-fill.js';
import { initDotGrid } from './dot-grid.js';

const state = {
  config: null,
  authenticated: false,
  autoPoll: true,
  items: [],
  lastExpiredAt: null,
  checkedAt: null,
  isFetching: false,
  pollTimer: null,
  tickTimer: null,
  toastTimer: null
};

const el = {
  siteTitle: document.getElementById('site-title'),
  statusBadge: document.getElementById('status-badge'),
  statusText: document.getElementById('status-text'),
  cursorCoords: document.getElementById('cursor-coords'),
  liveClock: document.getElementById('live-clock'),
  logoutBtn: document.getElementById('logout-btn'),
  demoBanner: document.getElementById('demo-banner'),
  loginView: document.getElementById('login-view'),
  loginForm: document.getElementById('login-form'),
  pinInput: document.getElementById('pin-input'),
  togglePinBtn: document.getElementById('toggle-pin-btn'),
  rememberCheckbox: document.getElementById('remember-checkbox'),
  loginError: document.getElementById('login-error'),
  loginSubmit: document.getElementById('login-submit'),
  dashboardView: document.getElementById('dashboard-view'),
  lastChecked: document.getElementById('last-checked'),
  autoPollMobile: document.getElementById('auto-poll-mobile'),
  autoPollDesktop: document.getElementById('auto-poll-desktop'),
  autoPollState: document.getElementById('auto-poll-state'),
  refreshBtns: [
    document.getElementById('refresh-btn-mobile'),
    document.getElementById('refresh-btn-desktop')
  ].filter(Boolean),
  refreshGlyphs: Array.from(document.querySelectorAll('.refresh-glyph')),
  errorBanner: document.getElementById('error-banner'),
  codesList: document.getElementById('codes-list'),
  emptyState: document.getElementById('empty-state'),
  lastExpiredNote: document.getElementById('last-expired-note'),
  toast: document.getElementById('toast')
};

function updateStatusPill(hasError = false) {
  let cls = 'status-tag';
  let label = 'minh khang';

  if (hasError) {
    cls += ' status-tag--error';
    label = 'lỗi';
  } else if (state.config?.demoMode) {
    label = 'demo';
  } else {
    cls += ' status-tag--live';
    label = 'minh khang';
  }

  el.statusBadge.className = cls;
  el.statusText.textContent = label;
}

function showToast(message) {
  clearTimeout(state.toastTimer);
  el.toast.textContent = message;
  el.toast.classList.add('visible');
  state.toastTimer = setTimeout(() => {
    el.toast.classList.remove('visible');
  }, 1600);
}

function formatClock(dateLike) {
  if (!dateLike) return '--:--:--';
  return new Date(dateLike).toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
}

function formatCountdown(msRemaining) {
  const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatRelativeAgo(isoStr) {
  const diffMs = Math.max(0, Date.now() - Date.parse(isoStr));
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'vừa xong';
  if (mins < 60) return `${mins} phút trước`;
  return `${Math.floor(mins / 60)} giờ trước`;
}

async function copyText(text, successMsg) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    document.body.removeChild(area);
    showToast(successMsg);
  }
}

function badgeMeta(type) {
  if (type === 'temp_access') {
    return { label: 'TRUY CẬP TẠM THỜI', cls: 'type-tag--temp' };
  }
  if (type === 'household_update') {
    return { label: 'HỘ GIA ĐÌNH', cls: 'type-tag--household' };
  }
  return { label: 'MÃ ĐĂNG NHẬP', cls: 'type-tag--signin' };
}

function getActiveItems() {
  const now = Date.now();
  return state.items.filter((item) => Date.parse(item.expiresAt) > now);
}

function renderCodes() {
  if (!state.authenticated) return;

  const now = Date.now();
  const active = getActiveItems();

  if (state.checkedAt && el.lastChecked) {
    el.lastChecked.textContent = formatClock(state.checkedAt);
  }

  el.codesList.innerHTML = '';

  if (active.length === 0) {
    el.emptyState.classList.remove('hidden');
    if (state.lastExpiredAt) {
      el.lastExpiredNote.textContent = `Mã gần nhất hết hạn ${formatRelativeAgo(state.lastExpiredAt)}`;
      el.lastExpiredNote.classList.remove('hidden');
    } else {
      el.lastExpiredNote.classList.add('hidden');
    }
    return;
  }

  el.emptyState.classList.add('hidden');

  active.forEach((item) => {
    const receivedMs = Date.parse(item.receivedAt);
    const expiresMs = Date.parse(item.expiresAt);
    const totalMs = Math.max(1000, expiresMs - receivedMs);
    const remainingMs = Math.max(0, expiresMs - now);
    const pct = Math.max(0, Math.min(100, (remainingMs / totalMs) * 100));
    const isDanger = remainingMs < 60_000;
    const isWarn = !isDanger && remainingMs < 180_000;

    const badge = badgeMeta(item.type);
    const card = document.createElement('article');
    card.className = 'code-card';
    card.dataset.receivedMs = String(receivedMs);
    card.dataset.expiresMs = String(expiresMs);

    const top = document.createElement('div');
    top.className = 'card-top';

    const typeTag = document.createElement('span');
    typeTag.className = `type-tag ${badge.cls}`;
    typeTag.textContent = badge.label;

    const countdownEl = document.createElement('span');
    countdownEl.className = `countdown-tag${
      isDanger ? ' countdown-tag--danger' : isWarn ? ' countdown-tag--warn' : ''
    }`;
    countdownEl.dataset.role = 'countdown';
    countdownEl.textContent = formatCountdown(remainingMs);

    top.append(typeTag, countdownEl);
    card.appendChild(top);

    const body = document.createElement('div');
    body.className = 'card-body';

    if (item.code) {
      const otpTile = document.createElement('button');
      otpTile.type = 'button';
      otpTile.className = 'otp-tile fx';
      otpTile.setAttribute('aria-label', `Sao chép mã ${item.code}`);
      otpTile.addEventListener('click', () => copyText(item.code, `ĐÃ CHÉP ${item.code}`));

      const digitsWrap = document.createElement('span');
      digitsWrap.className = 'otp-digits';
      for (const ch of String(item.code)) {
        const digit = document.createElement('span');
        digit.className = 'otp-digit';
        digit.textContent = ch;
        digitsWrap.appendChild(digit);
      }

      otpTile.appendChild(digitsWrap);
      body.appendChild(otpTile);

      const actions = document.createElement('div');
      actions.className = 'card-actions';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn btn--primary fx';
      copyBtn.dataset.variant = 'default';
      copyBtn.textContent = 'Sao chép mã';
      copyBtn.addEventListener('click', () => copyText(item.code, `ĐÃ CHÉP ${item.code}`));

      actions.appendChild(copyBtn);
      body.appendChild(actions);
    } else if (item.actionUrl) {
      const title = document.createElement('p');
      title.className = 'link-label';
      title.textContent =
        item.type === 'temp_access'
          ? 'Lấy mã truy cập tạm thời'
          : 'Xác nhận cập nhật Hộ gia đình';
      body.appendChild(title);

      if (item.requestedBy) {
        const reqMeta = document.createElement('p');
        reqMeta.className = 'meta-note';
        reqMeta.textContent = item.requestedBy;
        body.appendChild(reqMeta);
      }

      const actions = document.createElement('div');
      actions.className = 'card-actions';

      const openLink = document.createElement('a');
      openLink.className = 'btn btn--primary fx';
      openLink.dataset.variant = 'default';
      openLink.href = item.actionUrl;
      openLink.target = '_blank';
      openLink.rel = 'noopener noreferrer';
      openLink.textContent = 'Mở liên kết xác minh';

      const copyLinkBtn = document.createElement('button');
      copyLinkBtn.type = 'button';
      copyLinkBtn.className = 'btn btn--outline fx';
      copyLinkBtn.textContent = 'Sao chép link';
      copyLinkBtn.addEventListener('click', () => copyText(item.actionUrl, 'ĐÃ CHÉP LINK'));

      actions.append(openLink, copyLinkBtn);
      body.appendChild(actions);
    }

    card.appendChild(body);

    const meterRow = document.createElement('div');
    meterRow.className = 'meter-row';
    const meterTrack = document.createElement('div');
    meterTrack.className = 'meter-track';
    const meterFill = document.createElement('div');
    meterFill.className = `meter-fill${isDanger || isWarn ? ' bar-weak' : ''}`;
    meterFill.dataset.role = 'progress';
    meterFill.style.width = `${pct}%`;
    meterTrack.appendChild(meterFill);
    meterRow.appendChild(meterTrack);
    card.appendChild(meterRow);

    el.codesList.appendChild(card);
  });
}

function tick() {
  if (el.liveClock) {
    el.liveClock.textContent = formatClock(Date.now());
  }

  if (!state.authenticated || state.items.length === 0) return;

  const now = Date.now();
  let anyExpired = false;

  el.codesList.querySelectorAll('.code-card').forEach((card) => {
    const receivedMs = Number(card.dataset.receivedMs);
    const expiresMs = Number(card.dataset.expiresMs);
    const remainingMs = expiresMs - now;

    if (remainingMs <= 0) {
      anyExpired = true;
      return;
    }

    const totalMs = Math.max(1000, expiresMs - receivedMs);
    const pct = Math.max(0, Math.min(100, (remainingMs / totalMs) * 100));
    const isDanger = remainingMs < 60_000;
    const isWarn = !isDanger && remainingMs < 180_000;

    const countdownEl = card.querySelector('[data-role="countdown"]');
    const progressEl = card.querySelector('[data-role="progress"]');

    if (countdownEl) {
      countdownEl.className = `countdown-tag${
        isDanger ? ' countdown-tag--danger' : isWarn ? ' countdown-tag--warn' : ''
      }`;
      countdownEl.textContent = formatCountdown(remainingMs);
    }
    if (progressEl) {
      progressEl.className = `meter-fill${isDanger || isWarn ? ' bar-weak' : ''}`;
      progressEl.style.width = `${pct}%`;
    }
  });

  if (anyExpired) {
    state.lastExpiredAt = new Date(now).toISOString();
    renderCodes();
    fetchCodes(false);
  }
}

async function fetchCodes(force = false) {
  if (!state.authenticated || state.isFetching) return;

  state.isFetching = true;
  el.refreshBtns.forEach((btn) => (btn.disabled = true));
  el.refreshGlyphs.forEach((g) => g.classList.add('spin'));

  try {
    const res = await fetch(`/api/codes${force ? '?force=1' : ''}`, {
      credentials: 'same-origin'
    });

    if (res.status === 401) {
      state.authenticated = false;
      showView();
      return;
    }

    const raw = await res.text();
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error(`Phản hồi không hợp lệ (HTTP ${res.status})`);
    }

    if (!res.ok || !data.ok) {
      throw new Error(data.error || `Lỗi kết nối (HTTP ${res.status})`);
    }

    el.errorBanner.classList.add('hidden');
    state.items = data.activeItems || [];
    state.lastExpiredAt = data.lastExpiredAt || null;
    state.checkedAt = data.checkedAt || new Date().toISOString();
    updateStatusPill(false);
    renderCodes();
  } catch (err) {
    el.errorBanner.textContent = err.message || 'Không thể tải mã.';
    el.errorBanner.classList.remove('hidden');
    updateStatusPill(true);
  } finally {
    state.isFetching = false;
    el.refreshBtns.forEach((btn) => (btn.disabled = false));
    el.refreshGlyphs.forEach((g) => g.classList.remove('spin'));
  }
}

function setAutoPoll(enabled) {
  state.autoPoll = Boolean(enabled);
  if (el.autoPollMobile) el.autoPollMobile.checked = state.autoPoll;
  if (el.autoPollDesktop) el.autoPollDesktop.checked = state.autoPoll;
  if (el.autoPollState) el.autoPollState.textContent = state.autoPoll ? 'BẬT' : 'TẮT';
  restartPolling();
}

function restartPolling() {
  clearInterval(state.pollTimer);
  state.pollTimer = null;

  if (!state.authenticated || !state.autoPoll) {
    return;
  }

  state.pollTimer = setInterval(() => {
    if (document.visibilityState === 'visible') {
      fetchCodes(false);
    }
  }, 10_000);
}

function showView() {
  const showDash = state.authenticated;
  el.loginView.classList.toggle('hidden', showDash);
  el.dashboardView.classList.toggle('hidden', !showDash);
  el.logoutBtn.classList.toggle('hidden', !showDash || !state.config?.pinRequired);
  updateStatusPill();

  if (showDash) {
    fetchCodes(false);
    restartPolling();
  } else {
    clearInterval(state.pollTimer);
    el.pinInput.value = '';
    setTimeout(() => el.pinInput.focus(), 40);
  }
}

async function init() {
  initHoverFill();
  initDotGrid((x, y) => {
    if (el.cursorCoords) {
      el.cursorCoords.textContent = `X${String(x).padStart(4, '0')} Y${String(y).padStart(4, '0')}`;
    }
  });

  if (el.liveClock) {
    el.liveClock.textContent = formatClock(Date.now());
  }

  el.togglePinBtn.addEventListener('click', () => {
    el.pinInput.type = el.pinInput.type === 'password' ? 'text' : 'password';
    el.togglePinBtn.textContent = el.pinInput.type === 'password' ? 'HIỆN' : 'ẨN';
    el.pinInput.focus();
  });

  el.loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    el.loginError.classList.add('hidden');
    el.loginSubmit.disabled = true;

    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          pin: el.pinInput.value,
          remember: el.rememberCheckbox.checked
        })
      });
      const data = await res.json();

      if (!res.ok || !data.ok) {
        el.loginError.textContent = res.status === 401 ? 'Sai mã PIN.' : data.error;
        el.loginError.classList.remove('hidden');
        el.loginView.classList.remove('shake');
        void el.loginView.offsetWidth;
        el.loginView.classList.add('shake');
        el.pinInput.select();
        return;
      }

      state.authenticated = true;
      showView();
    } catch {
      el.loginError.textContent = 'Lỗi mạng.';
      el.loginError.classList.remove('hidden');
    } finally {
      el.loginSubmit.disabled = false;
    }
  });

  el.logoutBtn.addEventListener('click', async () => {
    await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
    state.authenticated = false;
    state.items = [];
    showView();
  });

  el.refreshBtns.forEach((btn) => btn.addEventListener('click', () => fetchCodes(true)));
  if (el.autoPollMobile) {
    el.autoPollMobile.addEventListener('change', (e) => setAutoPoll(e.target.checked));
  }
  if (el.autoPollDesktop) {
    el.autoPollDesktop.addEventListener('change', (e) => setAutoPoll(e.target.checked));
  }

  // Desktop keyboard shortcuts: R = refresh, C = copy active code/link
  document.addEventListener('keydown', (e) => {
    if (!state.authenticated || e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    const key = e.key.toLowerCase();
    if (key === 'r') {
      e.preventDefault();
      fetchCodes(true);
    } else if (key === 'c') {
      const first = getActiveItems()[0];
      if (!first) return;
      e.preventDefault();
      if (first.code) {
        copyText(first.code, `ĐÃ CHÉP ${first.code}`);
      } else if (first.actionUrl) {
        copyText(first.actionUrl, 'ĐÃ CHÉP LINK');
      }
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.authenticated) {
      fetchCodes(false);
    }
  });

  try {
    const res = await fetch('/api/config', { credentials: 'same-origin' });
    const cfg = await res.json();
    state.config = cfg;
    state.authenticated = Boolean(cfg.authenticated);

    if (cfg.siteTitle) {
      el.siteTitle.innerHTML = '';
      el.siteTitle.append(document.createTextNode(cfg.siteTitle));
      const cursor = document.createElement('span');
      cursor.className = 'cursor-block';
      cursor.setAttribute('aria-hidden', 'true');
      el.siteTitle.append(cursor);
      document.title = cfg.siteTitle;
    }
    el.demoBanner.classList.toggle('hidden', !cfg.demoMode);
    showView();
  } catch {
    updateStatusPill(true);
  }

  state.tickTimer = setInterval(tick, 1000);
}

init();
