const tokenKey = 'zerooneAdminToken';
const userKey = 'zerooneAdminUser';
const activityKey = 'zerooneAdminLastActivity';
const idleTimeout = 3 * 60 * 60 * 1000;
const activityEvents = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchmove'];

export function saveAdminSession(token, user) {
  window.localStorage.setItem(activityKey, String(Date.now()));
  window.localStorage.setItem(userKey, JSON.stringify(user));
  window.localStorage.setItem(tokenKey, token);
}

export function clearAdminSession() {
  window.localStorage.removeItem(tokenKey);
  window.localStorage.removeItem(userKey);
  window.localStorage.removeItem(activityKey);
}

function lastActivity() {
  return Number(window.localStorage.getItem(activityKey)) || null;
}

export function getActiveAdminToken() {
  const token = window.localStorage.getItem(tokenKey);
  const last = lastActivity();
  if (token && last !== null && Date.now() - last >= idleTimeout) {
    clearAdminSession();
    return null;
  }
  return token;
}

export function watchAdminSession(onLogout, onSessionChange) {
  let timeout;

  function checkSession() {
    window.clearTimeout(timeout);
    if (!getActiveAdminToken()) {
      onLogout();
      return false;
    }

    const now = Date.now();
    const last = lastActivity();
    if (last === null) window.localStorage.setItem(activityKey, String(now));
    timeout = window.setTimeout(checkSession, (last ?? now) + idleTimeout - now);
    return true;
  }

  function recordActivity(event) {
    const now = Date.now();
    if (['pointermove', 'wheel', 'touchmove'].includes(event.type) && now - lastActivity() < 1000) return;
    if (!checkSession()) return;
    window.localStorage.setItem(activityKey, String(now));
    window.clearTimeout(timeout);
    timeout = window.setTimeout(checkSession, idleTimeout);
  }

  function handleStorage(event) {
    if (event.key !== activityKey && event.key !== tokenKey && event.key !== null) return;
    if (checkSession() && event.key === tokenKey) onSessionChange();
  }

  if (!checkSession()) return undefined;
  activityEvents.forEach(event => window.addEventListener(event, recordActivity, { capture: true, passive: true }));
  window.addEventListener('focus', checkSession);
  window.addEventListener('pageshow', checkSession);
  document.addEventListener('visibilitychange', checkSession);
  window.addEventListener('storage', handleStorage);

  return () => {
    window.clearTimeout(timeout);
    activityEvents.forEach(event => window.removeEventListener(event, recordActivity, true));
    window.removeEventListener('focus', checkSession);
    window.removeEventListener('pageshow', checkSession);
    document.removeEventListener('visibilitychange', checkSession);
    window.removeEventListener('storage', handleStorage);
  };
}
