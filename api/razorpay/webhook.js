const {
  getRazorpayConfig,
  getStore,
  saveStore,
  verifyWebhookSignature,
  readRawBody,
  sendJson,
} = require('./_lib');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  try {
    const cfg = getRazorpayConfig();
    if (!cfg.webhookSecret) {
      return sendJson(res, 503, { error: 'RAZORPAY_WEBHOOK_SECRET is not configured.' });
    }

    const rawBody = await readRawBody(req);
    const sig = req.headers['x-razorpay-signature'];

    if (!verifyWebhookSignature(rawBody, sig, cfg.webhookSecret)) {
      return sendJson(res, 400, { error: 'Invalid webhook signature.' });
    }

    const payload = JSON.parse(rawBody);
    const event = payload.event || '';
    const paymentEntity = payload?.payload?.payment?.entity || {};
    const rzpPaymentId = paymentEntity.id || null;
    const rzpOrderId = paymentEntity.order_id || null;

    const store = getStore();
    const now = new Date().toISOString();
    const order = store.orders.find((o) => o.razorpay_order_id === rzpOrderId);
    let payment = rzpPaymentId
      ? store.payments.find((p) => p.razorpay_payment_id === rzpPaymentId)
      : null;

    if (event === 'payment.captured') {
      if (payment) {
        payment.payment_status = 'SUCCESS';
        payment.payment_method = paymentEntity.method || payment.payment_method;
        payment.updated_at = now;
      } else if (rzpPaymentId) {
        payment = {
          payment_id: store.nextPaymentSeq++,
          order_id: order ? order.order_id : 'UNKNOWN',
          user_id: order ? order.user_id : 'guest',
          customer_name: order?.customer?.name || 'Guest Customer',
          customer_email: order?.customer?.email || paymentEntity.email || '',
          customer_phone: order?.customer?.phone || paymentEntity.contact || '',
          razorpay_order_id: rzpOrderId || '',
          razorpay_payment_id: rzpPaymentId,
          razorpay_signature: null,
          payment_method: paymentEntity.method || 'unknown',
          transaction_amount: paymentEntity.amount ? paymentEntity.amount / 100 : 0,
          currency: paymentEntity.currency || 'INR',
          payment_status: 'SUCCESS',
          failure_reason: null,
          payment_date: now,
          created_at: now,
          updated_at: now,
        };
        store.payments.unshift(payment);
      }
      if (order) {
        order.order_status = 'CONFIRMED';
        order.payment_status = 'SUCCESS';
        order.razorpay_payment_id = rzpPaymentId;
        order.payment_method = paymentEntity.method || order.payment_method;
        order.payment_date = order.payment_date || now;
        order.updated_at = now;
      }
    } else if (event === 'payment.failed') {
      if (payment && payment.payment_status !== 'SUCCESS') {
        payment.payment_status = 'FAILED';
        payment.failure_reason = paymentEntity.error_description || 'Payment failed';
        payment.updated_at = now;
      }
      if (order && order.order_status !== 'CONFIRMED') {
        order.payment_status = 'FAILED';
        order.updated_at = now;
      }
    } else if (event === 'refund.processed') {
      if (payment) {
        payment.payment_status = 'REFUNDED';
        payment.updated_at = now;
      }
      if (order) {
        order.payment_status = 'REFUNDED';
        order.order_status = 'REFUNDED';
        order.updated_at = now;
      }
    }

    saveStore(store);
    return sendJson(res, 200, { received: true, event });
  } catch (err) {
    return sendJson(res, 500, { error: err.message || 'Webhook processing error.' });
  }
};
