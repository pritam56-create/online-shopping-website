const {
  getRazorpayConfig,
  getStore,
  saveStore,
  razorpayRequest,
  verifyPaymentSignature,
  sanitizePaymentForClient,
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
      return sendJson(res, 503, { error: 'Razorpay Test Mode is not configured on the server.' });
    }

    const body = await readJsonBody(req);
    const {
      order_id: orderId,
      razorpay_order_id: rzpOrderId,
      razorpay_payment_id: rzpPaymentId,
      razorpay_signature: rzpSignature,
    } = body;

    if (!rzpOrderId || !rzpPaymentId || !rzpSignature) {
      return sendJson(res, 400, { error: 'Missing required Razorpay verification fields.' });
    }

    const store = getStore();

    // Idempotency guard: prevent duplicate payment records or duplicate confirmations
    const existingPayment = store.payments.find(
      (p) => p.razorpay_payment_id === rzpPaymentId && p.payment_status === 'SUCCESS'
    );
    if (existingPayment) {
      const existingOrder = store.orders.find((o) => o.order_id === existingPayment.order_id);
      return sendJson(res, 200, {
        verified: true,
        duplicate: true,
        payment: sanitizePaymentForClient(existingPayment),
        order: existingOrder || null,
      });
    }

    // 1. Verify HMAC-SHA256 signature on the backend
    const signatureValid = verifyPaymentSignature(
      rzpOrderId,
      rzpPaymentId,
      rzpSignature,
      cfg.keySecret
    );

    const order =
      store.orders.find((o) => o.razorpay_order_id === rzpOrderId) ||
      store.orders.find((o) => o.order_id === orderId);

    const now = new Date().toISOString();

    if (!signatureValid) {
      const failRec = {
        payment_id: store.nextPaymentSeq++,
        order_id: order ? order.order_id : orderId || 'UNKNOWN',
        user_id: order ? order.user_id : 'guest',
        customer_name: order?.customer?.name || 'Guest Customer',
        customer_email: order?.customer?.email || '',
        customer_phone: order?.customer?.phone || '',
        razorpay_order_id: rzpOrderId,
        razorpay_payment_id: rzpPaymentId,
        razorpay_signature: rzpSignature,
        payment_method: 'unknown',
        transaction_amount: order?.summary?.total || 0,
        currency: 'INR',
        payment_status: 'FAILED',
        failure_reason: 'Signature verification failed.',
        payment_date: now,
        created_at: now,
        updated_at: now,
      };
      store.payments.unshift(failRec);
      if (order) {
        order.payment_status = 'FAILED';
        order.updated_at = now;
      }
      saveStore(store);
      return sendJson(res, 400, {
        verified: false,
        error: 'Payment signature verification failed. Order was not confirmed.',
        payment: sanitizePaymentForClient(failRec),
      });
    }

    // 2. Fetch live payment object from Razorpay API to verify amount, order, and method
    const rzpPayment = await razorpayRequest(
      'GET',
      `/v1/payments/${encodeURIComponent(rzpPaymentId)}`
    );

    if (rzpPayment.order_id !== rzpOrderId) {
      return sendJson(res, 400, {
        verified: false,
        error: 'Payment order ID mismatch.',
      });
    }

    if (order && rzpPayment.amount !== order.summary.amountPaise) {
      return sendJson(res, 400, {
        verified: false,
        error: 'Paid amount does not match the server-calculated order amount.',
      });
    }

    const rzpStatus = String(rzpPayment.status || '').toLowerCase();
    const mappedStatus =
      rzpStatus === 'captured' || rzpStatus === 'authorized'
        ? 'SUCCESS'
        : rzpStatus === 'failed'
        ? 'FAILED'
        : 'PENDING';

    // Capture only non-sensitive payment method label (never card numbers, CVV, UPI PINs)
    const paymentMethod = rzpPayment.method || 'unknown';
    const amountInr = rzpPayment.amount ? rzpPayment.amount / 100 : order?.summary?.total || 0;

    const paymentRec = {
      payment_id: store.nextPaymentSeq++,
      order_id: order ? order.order_id : orderId || 'UNKNOWN',
      user_id: order ? order.user_id : 'guest',
      customer_name: order?.customer?.name || 'Guest Customer',
      customer_email: order?.customer?.email || rzpPayment.email || '',
      customer_phone: order?.customer?.phone || rzpPayment.contact || '',
      razorpay_order_id: rzpOrderId,
      razorpay_payment_id: rzpPaymentId,
      razorpay_signature: rzpSignature,
      payment_method: paymentMethod,
      transaction_amount: amountInr,
      currency: rzpPayment.currency || 'INR',
      payment_status: mappedStatus,
      failure_reason: rzpPayment.error_description || null,
      payment_date: now,
      created_at: now,
      updated_at: now,
    };

    store.payments.unshift(paymentRec);

    if (order && mappedStatus === 'SUCCESS') {
      order.order_status = 'CONFIRMED';
      order.payment_status = 'SUCCESS';
      order.razorpay_payment_id = rzpPaymentId;
      order.payment_method = paymentMethod;
      order.payment_date = now;
      order.updated_at = now;
    } else if (order) {
      order.payment_status = mappedStatus;
      order.updated_at = now;
    }

    saveStore(store);

    return sendJson(res, 200, {
      verified: mappedStatus === 'SUCCESS',
      payment: sanitizePaymentForClient(paymentRec),
      order: order || null,
    });
  } catch (err) {
    return sendJson(res, 500, { error: err.message || 'Payment verification failed.' });
  }
};
