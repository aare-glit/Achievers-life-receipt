const { AMOUNT_KOBO, CURRENCY, APP_TAG, secret, makeReference, paystack } = require('./_lib');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
  if (!secret()) return res.status(500).json({ message: 'Payments are not configured yet.' });

  const email = String((req.body && req.body.email) || '').trim().toLowerCase();
  if (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return res.status(400).json({ message: 'Enter a valid email address.' });
  }

  try {
    const reference = makeReference();
    // Amount and currency are fixed HERE on the server. The browser cannot change them.
    const r = await paystack('/transaction/initialize', {
      method: 'POST',
      body: JSON.stringify({
        email,
        amount: AMOUNT_KOBO,
        currency: CURRENCY,
        reference,
        metadata: { app: APP_TAG },
      }),
    });
    if (!r.ok || !r.body.status || !r.body.data) {
      return res.status(502).json({ message: 'Could not start checkout. Please try again.' });
    }
    return res.status(200).json({
      reference,
      access_code: r.body.data.access_code,
      authorization_url: r.body.data.authorization_url,
    });
  } catch (e) {
    return res.status(502).json({ message: 'Payment service did not respond. Please try again.' });
  }
};