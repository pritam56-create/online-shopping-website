const {
  getRazorpayConfig,
  getStore,
  sanitizePaymentForClient,
  sendJson,
} = require('./_lib');

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const cfg = getRazorpayConfig();
  const store = getStore();
  const url = new URL(req.url, 'http://localhost');
  const statusFilter = (url.searchParams.get('status') || '').toUpperCase();
  const dateFilter = url.searchParams.get('date') || '';

  let list = store.payments.map(sanitizePaymentForClient);
  if (statusFilter && statusFilter !== 'ALL') {
    list = list.filter((p) => p.payment_status === statusFilter);
  }
  if (dateFilter) {
    list = list.filter((p) => (p.created_at || '').startsWith(dateFilter));
  }

  return sendJson(res, 200, {
    configured: cfg.configured,
    isTestMode: cfg.isTestMode,
    payments: list,
    orders: store.orders.map((o) => ({
      order_id: o.order_id,
      order_status: o.order_status,
      payment_status: o.payment_status,
      razorpay_order_id: o.razorpay_order_id,
      razorpay_payment_id: o.razorpay_payment_id,
      payment_method: o.payment_method,
      customer: o.customer,
      summary: o.summary,
      payment_date: o.payment_date,
      created_at: o.created_at,
    })),
  });
};
