// Shared helpers for the payment API. The secret key stays on the server only.
const crypto = require('crypto');

const AMOUNT_KOBO = 50000; // ₦500
const CURRENCY = 'NGN';
const APP_TAG = 'achievers-life-receipt-2026';

function secret() {
  const k = process.env.PAYSTACK_SECRET_KEY;
  if (!k || !/^sk_(test|live)_/.test(k)) return null;
  return k;
}

// Reference format: LR-<random>-<signature>. The signature proves WE created it.
function sign(rand) {
  return crypto.createHmac('sha256', secret()).update(rand).digest('hex').slice(0, 16);
}
function makeReference() {
  const rand = crypto.randomBytes(10).toString('hex');
  return `LR-${rand}-${sign(rand)}`;
}
function isOurReference(ref) {
  if (typeof ref !== 'string' || !/^LR-[a-f0-9]{20}-[a-f0-9]{16}$/.test(ref)) return false;
  const [, rand, sig] = ref.split('-');
  const expected = sign(rand);
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

async function paystack(path, options = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await fetch('https://api.paystack.co' + path, {
      ...options,
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${secret()}`, 'Content-Type': 'application/json' },
    });
    const body = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, body };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { AMOUNT_KOBO, CURRENCY, APP_TAG, secret, makeReference, isOurReference, paystack };