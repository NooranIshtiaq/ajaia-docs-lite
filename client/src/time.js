/** SQLite datetime('now') is UTC without a zone marker; make it parseable. */
export function parseDbTime(value) {
  return new Date(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`);
}

export function timeAgo(value) {
  const seconds = Math.round((Date.now() - parseDbTime(value).getTime()) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return parseDbTime(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
