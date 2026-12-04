const { AMOUNT_KOBO, CURRENCY, APP_TAG, secret, isOurReference, paystack } = require('./_lib');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ verified: false, message: 'Method not allowed' });
  if (!secret()) return res.status(500).json({ verified: false, message: 'Payments are not configured yet.' });

  const reference = req.query && req.query.reference;
  // Reject anything we did not create (wrong format or bad signature).
  if (!isOurReference(reference)) {
    return res.status(400).json({ verified: false, final: true, message: 'Invalid payment reference.' });
  }

  try {
    const r = await paystack('/transaction/verify/' + encodeURIComponent(reference));
    const d = r.body && r.body.data;
    if (r.status === 404 || !d) {
      return res.status(402).json({ verified: false, message: 'No payment found for this reference yet.' });
    }
    if (!r.ok || !r.body.status) {
      return res.status(502).json({ verified: false, message: 'Could not confirm payment. Please try again.' });
    }
    if (d.status !== 'success') {
      const done = ['failed', 'abandoned', 'reversed'].includes(d.status);
      return res.status(402).json({ verified: false, final: done, message: 'Payment was not successful. You are still in Preview Mode.' });
    }
    // All four checks must pass before we say "verified".
    const ok =
      d.reference === reference &&
      d.amount === AMOUNT_KOBO &&
      d.currency === CURRENCY &&
      d.metadata && d.metadata.app === APP_TAG;
    if (!ok) {
      return res.status(402).json({ verified: false, final: true, message: 'Payment details did not match. Not unlocked.' });
    }
    return res.status(200).json({ verified: true });
  } catch (e) {
    return res.status(504).json({ verified: false, message: 'Verification timed out. You are still in Preview Mode.' });
  }
};