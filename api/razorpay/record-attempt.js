const {
  getStore,
  saveStore,
  sanitizePaymentForClient,
  readJsonBody,
  sendJson,
} = require('./_lib');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  try {
    const body = await readJsonBody(req);
    const {
      order_id: orderId,
      razorpay_order_id: rzpOrderId,
      razorpay_payment_id: rzpPaymentId,
      status,
      failure_reason: failureReason,
      payment_method: paymentMethod,
    } = body;

    const allowed = new Set(['FAILED', 'CANCELLED', 'PENDING']);
    const normalizedStatus = allowed.has(String(status || '').toUpperCase())
      ? String(status).toUpperCase()
      : 'FAILED';

    const store = getStore();
    const order =
      store.orders.find((o) => o.razorpay_order_id === rzpOrderId) ||
      store.orders.find((o) => o.order_id === orderId);

    // Never downgrade an already confirmed order
    if (order && order.order_status === 'CONFIRMED') {
      return sendJson(res, 200, { recorded: false, reason: 'Order already confirmed.' });
    }

    // Deduplicate by payment ID if provided
    if (rzpPaymentId && store.payments.some((p) => p.razorpay_payment_id === rzpPaymentId)) {
      return sendJson(res, 200, { recorded: false, duplicate: true });
    }

    const now = new Date().toISOString();
    const rec = {
      payment_id: store.nextPaymentSeq++,
      order_id: order ? order.order_id : orderId || 'UNKNOWN',
      user_id: order ? order.user_id : 'guest',
      customer_name: order?.customer?.name || 'Guest Customer',
      customer_email: order?.customer?.email || '',
      customer_phone: order?.customer?.phone || '',
      razorpay_order_id: rzpOrderId || '',
      razorpay_payment_id: rzpPaymentId || null,
      razorpay_signature: null,
      payment_method: paymentMethod || 'unknown',
      transaction_amount: order?.summary?.total || 0,
      currency: 'INR',
      payment_status: normalizedStatus,
      failure_reason: failureReason ? String(failureReason).slice(0, 250) : null,
      payment_date: now,
      created_at: now,
      updated_at: now,
    };

    store.payments.unshift(rec);
    if (order) {
      order.payment_status = normalizedStatus;
      order.updated_at = now;
    }
    saveStore(store);

    return sendJson(res, 200, {
      recorded: true,
      payment: sanitizePaymentForClient(rec),
    });
  } catch (err) {
    return sendJson(res, 500, { error: err.message || 'Could not record payment attempt.' });
  }
};
