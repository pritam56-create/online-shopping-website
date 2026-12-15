const {
  getRazorpayConfig,
  computeOrderSummary,
  getStore,
  saveStore,
  razorpayRequest,
  readJsonBody,
  sendJson,
} = require('./_lib');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  try {
    const cfg = getRazorpayConfig();
    if (!cfg.configured) {
      return sendJson(res, 503, {
        error: 'Razorpay Test Mode keys are not configured on the server.',
        code: 'RAZORPAY_NOT_CONFIGURED',
        requiredEnv: ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET'],
      });
    }

    const body = await readJsonBody(req);
    const { items, couponCode, customer, userId } = body;

    if (!customer || !customer.name || !customer.email || !customer.phone || !customer.address) {
      return sendJson(res, 400, {
        error: 'Please fill in your name, email, phone number, and delivery address.',
      });
    }

    // Recompute authoritative order totals server-side from catalog.json
    const summary = computeOrderSummary(items, couponCode);
    const store = getStore();
    const orderId = `ORD-${store.nextOrderSeq++}`;
    const receipt = `${orderId}-${Date.now().toString().slice(-5)}`;

    // Create actual Razorpay order via official API
    const rzpOrder = await razorpayRequest('POST', '/v1/orders', {
      amount: summary.amountPaise,
      currency: summary.currency,
      receipt,
      notes: {
        order_id: orderId,
        customer_email: String(customer.email).slice(0, 100),
      },
    });

    const now = new Date().toISOString();
    const orderRecord = {
      order_id: orderId,
      user_id: userId || 'guest',
      customer: {
        name: String(customer.name).trim().slice(0, 120),
        email: String(customer.email).trim().slice(0, 160),
        phone: String(customer.phone).trim().slice(0, 20),
        address: String(customer.address).trim().slice(0, 300),
      },
      summary,
      razorpay_order_id: rzpOrder.id,
      order_status: 'PENDING',
      payment_status: 'PENDING',
      razorpay_payment_id: null,
      payment_method: null,
      payment_date: null,
      created_at: now,
      updated_at: now,
    };

    store.orders.unshift(orderRecord);
    saveStore(store);

    return sendJson(res, 200, {
      orderId,
      razorpayOrderId: rzpOrder.id,
      amount: rzpOrder.amount,
      currency: rzpOrder.currency,
      keyId: cfg.keyId, // Publishable Test Key ID ONLY (never the secret)
      isTestMode: cfg.isTestMode,
      summary,
    });
  } catch (err) {
    return sendJson(res, 500, { error: err.message || 'Unable to create Razorpay order.' });
  }
};
