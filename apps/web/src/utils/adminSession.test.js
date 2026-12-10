import { clearAdminSession, getActiveAdminToken, saveAdminSession, watchAdminSession } from './adminSession';

const threeHours = 3 * 60 * 60 * 1000;
const activityKey = 'zerooneAdminLastActivity';
let stopWatching;

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-12-10T01:00:00Z'));
  saveAdminSession('admin-token', { name: 'Admin' });
});

afterEach(() => {
  stopWatching?.();
  stopWatching = undefined;
  clearAdminSession();
  jest.useRealTimers();
});

test('logs out after three idle hours and clears the saved session', () => {
  const logout = jest.fn();
  stopWatching = watchAdminSession(logout);

  jest.advanceTimersByTime(threeHours - 1);
  expect(logout).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);
  expect(logout).toHaveBeenCalledTimes(1);
  expect(getActiveAdminToken()).toBeNull();
  expect(localStorage.getItem('zerooneAdminUser')).toBeNull();
  expect(localStorage.getItem(activityKey)).toBeNull();
});

test('admin input and activity recorded by another tab extend the idle deadline', () => {
  const logout = jest.fn();
  stopWatching = watchAdminSession(logout);

  jest.advanceTimersByTime(threeHours - 1);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
  jest.advanceTimersByTime(threeHours - 1);
  expect(logout).not.toHaveBeenCalled();

  localStorage.setItem(activityKey, String(Date.now()));
  window.dispatchEvent(new StorageEvent('storage', { key: activityKey }));
  jest.advanceTimersByTime(threeHours - 1);
  expect(logout).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);
  expect(logout).toHaveBeenCalledTimes(1);
});

test('rejects an expired session on return even when the browser suspended its timer', () => {
  jest.setSystemTime(Date.now() + threeHours);

  expect(getActiveAdminToken()).toBeNull();
});
