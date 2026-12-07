// Calendar months, anchored to Go-Live; clamp anniversaries at month end.
export function projectServiceDates(type, goLiveOn = '') {
  if (!goLiveOn) return { monthlyStartsOn: '', supportFrom: '', supportThrough: '' };
  if (type !== 'project') return { monthlyStartsOn: goLiveOn, supportFrom: '', supportThrough: '' };
  const [year, month, day] = goLiveOn.split('-').map(Number);
  const anniversaryMonth = new Date(Date.UTC(year, month - 1 + 3, 1));
  const anniversary = new Date(Date.UTC(anniversaryMonth.getUTCFullYear(), anniversaryMonth.getUTCMonth(), Math.min(day, new Date(Date.UTC(anniversaryMonth.getUTCFullYear(), anniversaryMonth.getUTCMonth() + 1, 0)).getUTCDate())));
  anniversary.setUTCDate(anniversary.getUTCDate() - 1);
  return { monthlyStartsOn: '', supportFrom: goLiveOn, supportThrough: anniversary.toISOString().slice(0, 10) };
}
