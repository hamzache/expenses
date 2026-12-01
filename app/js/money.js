// Amounts are stored as integer centimes (1 DH = 100 centimes).

const AMOUNT_RE = /^(\d+)(?:[.,](\d{1,2}))?$/;

export function parseAmount(text) {
  const t = String(text ?? '').trim().replace(/\s+/g, '');
  if (t === '') return { ok: false, error: 'Enter an amount' };
  const m = AMOUNT_RE.exec(t);
  if (!m) return { ok: false, error: 'Enter a valid amount, e.g. 25 or 12,50' };
  const whole = Number(m[1]);
  const cents = m[2] ? Number(m[2].padEnd(2, '0')) : 0;
  const centimes = whole * 100 + cents;
  if (!Number.isSafeInteger(centimes)) return { ok: false, error: 'Amount is too large' };
  if (centimes <= 0) return { ok: false, error: 'Amount must be more than 0' };
  return { ok: true, centimes };
}

const fmt0 = new Intl.NumberFormat('fr-MA', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const fmt2 = new Intl.NumberFormat('fr-MA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatDH(centimes) {
  const value = centimes / 100;
  const f = centimes % 100 === 0 ? fmt0 : fmt2;
  // Intl may use narrow no-break / no-break spaces and a "." group sep in some locales; normalise.
  const num = f
    .formatToParts(value)
    .map((p) => (p.type === 'group' ? ' ' : p.type === 'decimal' ? ',' : p.value))
    .join('');
  return `${num} DH`;
}
