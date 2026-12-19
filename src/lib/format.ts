export function roundMoney(value: number): number {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

export function roundQty(value: number): number {
  return Math.round((Number(value || 0) + Number.EPSILON) * 1000) / 1000;
}

export function formatPHP(amount: number): string {
  const num = Number(amount || 0);
  const abs = Math.abs(num);
  const formatted = abs.toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return num < 0 ? `-₱${formatted}` : `₱${formatted}`;
}

export function formatQty(qty: number, unit?: string): string {
  const num = roundQty(Number(qty || 0));
  const str = Number.isInteger(num) ? String(num) : String(num);
  return unit ? `${str} ${unit}` : str;
}

export function localTodayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDateTime(str?: string | null): string {
  if (!str) return '—';
  // Stored as 'YYYY-MM-DD HH:MM:SS' in local time
  const parsed = new Date(str.replace(' ', 'T'));
  if (Number.isNaN(parsed.getTime())) return str;
  return parsed.toLocaleString('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function daysSince(str?: string | null): number | null {
  if (!str) return null;
  const parsed = new Date(str.replace(' ', 'T'));
  if (Number.isNaN(parsed.getTime())) return null;
  const diffMs = Date.now() - parsed.getTime();
  return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}
