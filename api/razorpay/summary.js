const { computeOrderSummary, getRazorpayConfig, readJsonBody, sendJson } = require('./_lib');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  try {
    const cfg = getRazorpayConfig();
    const body = await readJsonBody(req);
    const summary = computeOrderSummary(body.items, body.couponCode);
    return sendJson(res, 200, {
      configured: cfg.configured,
      isTestMode: cfg.isTestMode,
      summary,
    });
  } catch (err) {
    return sendJson(res, 400, { error: err.message || 'Invalid cart.' });
  }
};
