/* OnlineShop — Razorpay Test Mode Checkout, Animations, Admin Panel & PDF Invoice */
(function () {
  let latestSummary = null;
  let lastVerifiedOrder = null;
  let lastVerifiedPayment = null;
  let rzpConfigured = false;
  let appliedCoupon = '';

  const fmtInr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function getLocalOrders() {
    try { return JSON.parse(localStorage.getItem('onlineshop_orders') || '[]'); }
    catch (_) { return []; }
  }
  function saveLocalOrder(order, payment) {
    const list = getLocalOrders().filter((x) => x.order.order_id !== order.order_id);
    list.unshift({ order, payment });
    localStorage.setItem('onlineshop_orders', JSON.stringify(list));
  }

  async function refreshCheckoutSummary() {
    const errEl = document.getElementById('rzpCheckoutError');
    const warnEl = document.getElementById('rzpConfigWarn');
    errEl.style.display = 'none';

    try {
      const res = await fetch('/api/razorpay/summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: window.state.cart, couponCode: appliedCoupon }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not calculate order summary.');
      latestSummary = data.summary;
      rzpConfigured = !!data.configured;
      warnEl.style.display = rzpConfigured ? 'none' : 'block';
      renderSummary(data.summary);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.style.display = 'block';
    }
  }

  function renderSummary(s) {
    document.getElementById('rzpSummaryItems').innerHTML = s.items
      .map((i) => `<div class="rzp-summary-item"><span>${esc(i.title)} &times; ${i.qty}</span><strong>${fmtInr(i.lineTotal)}</strong></div>`)
      .join('');
    document.getElementById('rzpSub').textContent = fmtInr(s.subtotal);
    document.getElementById('rzpDisc').textContent = s.discount > 0 ? '-' + fmtInr(s.discount) + (s.appliedCoupon ? ` (${s.appliedCoupon})` : '') : fmtInr(0);
    document.getElementById('rzpTax').textContent = fmtInr(s.tax);
    document.getElementById('rzpDel').textContent = s.deliveryCharge === 0 ? 'FREE' : fmtInr(s.deliveryCharge);
    document.getElementById('rzpTotal').textContent = fmtInr(s.total);
    document.getElementById('rzpPayBtn').innerHTML = `<i class="fa fa-lock"></i> Pay Now ${fmtInr(s.total)}`;
  }

  window.openRazorpayCheckoutModal = async function () {
    if (!window.state.cart.length) {
      window.showToast('Your cart is empty');
      return;
    }
    window.closeCart();
    document.getElementById('rzpCheckoutBackdrop').classList.add('open');
    await refreshCheckoutSummary();
  };

  window.closeRazorpayCheckoutModal = function () {
    document.getElementById('rzpCheckoutBackdrop').classList.remove('open');
  };

  function spawnParticles() {
    const box = document.getElementById('rzpParticles');
    box.innerHTML = '';
    for (let i = 0; i < 16; i++) {
      const coin = document.createElement('div');
      coin.className = 'rzp-floating-coin';
      coin.style.left = Math.random() * 96 + '%';
      coin.style.animationDelay = Math.random() * 1.4 + 's';
      coin.style.animationDuration = (2.6 + Math.random() * 1.4) + 's';
      box.appendChild(coin);
    }
    for (let i = 0; i < 20; i++) {
      const sp = document.createElement('div');
      sp.className = 'rzp-spark';
      const angle = (Math.PI * 2 * i) / 20;
      const dist = 90 + Math.random() * 120;
      sp.style.setProperty('--tx', `${Math.cos(angle) * dist}px`);
      sp.style.setProperty('--ty', `${Math.sin(angle) * dist}px`);
      sp.style.animationDelay = (0.3 + Math.random() * 0.4) + 's';
      box.appendChild(sp);
    }
  }

  function showSuccessAnimation(order, payment) {
    lastVerifiedOrder = order;
    lastVerifiedPayment = payment;
    saveLocalOrder(order, payment);

    // Reset animations cleanly
    const stage = document.getElementById('rzpSuccessStage');
    stage.innerHTML = stage.innerHTML;
    spawnParticles();

    document.getElementById('rzpSuccessDetails').innerHTML = `
      <div class="rzp-detail-row"><span>Transaction ID</span><span>${esc(payment.razorpay_payment_id)}</span></div>
      <div class="rzp-detail-row"><span>Order ID</span><span>${esc(order.order_id)}</span></div>
      <div class="rzp-detail-row"><span>Amount Paid</span><span>${fmtInr(payment.transaction_amount)}</span></div>
      <div class="rzp-detail-row"><span>Payment Method</span><span>${esc((payment.payment_method || 'Razorpay').toUpperCase())}</span></div>
      <div class="rzp-detail-row"><span>Date &amp; Time</span><span>${esc(new Date(payment.payment_date || Date.now()).toLocaleString('en-IN'))}</span></div>
    `;
    document.getElementById('rzpSuccessOverlay').classList.add('open');
  }

  function showFailureAnimation(title, reason) {
    document.getElementById('rzpFailTitle').textContent = title;
    document.getElementById('rzpFailReason').textContent = reason || 'The transaction could not be completed. No amount was confirmed for this order.';
    document.getElementById('rzpFailOverlay').classList.add('open');
  }

  async function recordAttempt(payload) {
    try {
      await fetch('/api/razorpay/record-attempt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch (_) {}
  }

  window.startRazorpayPayment = async function (e) {
    if (e) e.preventDefault();
    const errEl = document.getElementById('rzpCheckoutError');
    const payBtn = document.getElementById('rzpPayBtn');
    errEl.style.display = 'none';

    const customer = {
      name: document.getElementById('rzpCustName').value.trim(),
      email: document.getElementById('rzpCustEmail').value.trim(),
      phone: document.getElementById('rzpCustPhone').value.trim(),
      address: document.getElementById('rzpCustAddress').value.trim(),
    };
    if (!customer.name || !customer.email || !customer.phone || !customer.address) {
      errEl.textContent = 'Please complete all customer and delivery address fields.';
      errEl.style.display = 'block';
      return;
    }

    if (typeof window.Razorpay !== 'function') {
      errEl.textContent = 'Razorpay Checkout SDK could not be loaded. Check your internet connection and reload.';
      errEl.style.display = 'block';
      return;
    }

    payBtn.disabled = true;
    payBtn.innerHTML = '<i class="fa fa-spinner fa-spin"></i> Creating Order...';

    try {
      const createRes = await fetch('/api/razorpay/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: window.state.cart,
          couponCode: appliedCoupon,
          customer,
        }),
      });
      const orderData = await createRes.json();
      if (!createRes.ok) {
        throw new Error(orderData.error || 'Could not create Razorpay order.');
      }

      const options = {
        key: orderData.keyId,
        amount: orderData.amount,
        currency: orderData.currency,
        name: 'OnlineShop.',
        description: `Order ${orderData.orderId}`,
        order_id: orderData.razorpayOrderId,
        prefill: {
          name: customer.name,
          email: customer.email,
          contact: customer.phone,
        },
        theme: { color: '#d10024' },
        modal: {
          ondismiss: function () {
            recordAttempt({
              order_id: orderData.orderId,
              razorpay_order_id: orderData.razorpayOrderId,
              status: 'CANCELLED',
              failure_reason: 'Customer cancelled the Razorpay checkout window.',
            });
            showFailureAnimation('Payment Cancelled', 'You closed the payment window before completing the transaction.');
          },
        },
        handler: async function (response) {
          try {
            const verifyRes = await fetch('/api/razorpay/verify-payment', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                order_id: orderData.orderId,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              }),
            });
            const vData = await verifyRes.json();
            if (!verifyRes.ok || !vData.verified) {
              showFailureAnimation('Payment Verification Failed', vData.error || 'Signature could not be verified.');
              return;
            }
            window.closeRazorpayCheckoutModal();
            window.state.cart = [];
            window.saveCart();
            showSuccessAnimation(vData.order, vData.payment);
          } catch (err) {
            showFailureAnimation('Verification Error', err.message || 'Network error during verification.');
          }
        },
      };

      const rzp = new window.Razorpay(options);
      rzp.on('payment.failed', function (resp) {
        const errInfo = resp.error || {};
        recordAttempt({
          order_id: orderData.orderId,
          razorpay_order_id: orderData.razorpayOrderId,
          razorpay_payment_id: errInfo.metadata?.payment_id || null,
          status: 'FAILED',
          failure_reason: errInfo.description || errInfo.reason || 'Payment declined.',
        });
        showFailureAnimation('Payment Failed', errInfo.description || 'Your payment could not be processed. Please try again.');
      });
      rzp.open();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.style.display = 'block';
    } finally {
      payBtn.disabled = false;
      if (latestSummary) {
        payBtn.innerHTML = `<i class="fa fa-lock"></i> Pay Now ${fmtInr(latestSummary.total)}`;
      }
    }
  };

  // Real PDF Invoice Generator using jsPDF
  window.downloadInvoicePdf = function (order, payment) {
    if (!window.jspdf || !window.jspdf.jsPDF) {
      window.showToast('PDF library still loading, please retry.');
      return;
    }
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();

    // Header bar
    doc.setFillColor(21, 22, 29);
    doc.rect(0, 0, 210, 32, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(22);
    doc.setFont(undefined, 'bold');
    doc.text('OnlineShop.', 14, 19);
    doc.setFontSize(10);
    doc.setFont(undefined, 'normal');
    doc.text('TAX INVOICE / PAYMENT RECEIPT', 196, 19, { align: 'right' });

    doc.setTextColor(30, 41, 59);
    doc.setFontSize(10);
    let y = 44;
    doc.setFont(undefined, 'bold');
    doc.text('Billed To:', 14, y);
    doc.text('Order & Payment Info:', 118, y);
    y += 6;
    doc.setFont(undefined, 'normal');
    const c = order.customer || {};
    doc.text(String(c.name || payment.customer_name || 'Customer'), 14, y);
    doc.text(`Order ID: ${order.order_id}`, 118, y);
    y += 5;
    doc.text(String(c.email || payment.customer_email || ''), 14, y);
    doc.text(`Payment ID: ${payment.razorpay_payment_id || '—'}`, 118, y);
    y += 5;
    doc.text(String(c.phone || payment.customer_phone || ''), 14, y);
    doc.text(`Method: ${String(payment.payment_method || 'Razorpay').toUpperCase()}`, 118, y);
    y += 5;
    doc.text(doc.splitTextToSize(String(c.address || ''), 90), 14, y);
    doc.text(`Date: ${new Date(payment.payment_date || payment.created_at || Date.now()).toLocaleString('en-IN')}`, 118, y);

    y += 18;
    // Table Header
    doc.setFillColor(241, 245, 249);
    doc.rect(14, y - 5, 182, 8, 'F');
    doc.setFont(undefined, 'bold');
    doc.text('Product', 16, y);
    doc.text('Qty', 124, y, { align: 'right' });
    doc.text('Unit Price', 158, y, { align: 'right' });
    doc.text('Total', 194, y, { align: 'right' });
    y += 8;
    doc.setFont(undefined, 'normal');

    const s = order.summary || { items: [], subtotal: payment.transaction_amount, tax: 0, deliveryCharge: 0, discount: 0, total: payment.transaction_amount };
    (s.items || []).forEach((item) => {
      doc.text(doc.splitTextToSize(String(item.title), 96), 16, y);
      doc.text(String(item.qty), 124, y, { align: 'right' });
      doc.text(`Rs. ${Number(item.unitPrice).toFixed(2)}`, 158, y, { align: 'right' });
      doc.text(`Rs. ${Number(item.lineTotal).toFixed(2)}`, 194, y, { align: 'right' });
      y += 7;
    });

    y += 6;
    doc.line(118, y, 196, y);
    y += 7;
    const sumRow = (label, val, bold) => {
      doc.setFont(undefined, bold ? 'bold' : 'normal');
      doc.text(label, 122, y);
      doc.text(val, 194, y, { align: 'right' });
      y += 6;
    };
    sumRow('Subtotal:', `Rs. ${Number(s.subtotal || 0).toFixed(2)}`);
    if (s.discount > 0) sumRow('Discount:', `-Rs. ${Number(s.discount).toFixed(2)}`);
    sumRow('Tax (GST 5%):', `Rs. ${Number(s.tax || 0).toFixed(2)}`);
    sumRow('Delivery Charges:', s.deliveryCharge === 0 ? 'FREE' : `Rs. ${Number(s.deliveryCharge || 0).toFixed(2)}`);
    sumRow('Grand Total:', `Rs. ${Number(s.total || payment.transaction_amount).toFixed(2)}`, true);

    y += 10;
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('Status: ' + String(payment.payment_status || 'SUCCESS'), 14, y);
    doc.text('Thank you for shopping with OnlineShop! This is a computer-generated invoice.', 14, y + 6);

    doc.save(`Invoice-${order.order_id}.pdf`);
  };

  // Orders & Admin Payments Modals
  window.openOrdersModal = async function () {
    document.getElementById('rzpOrdersBackdrop').classList.add('open');
    const body = document.getElementById('rzpOrdersBody');
    let rows = [];
    try {
      const res = await fetch('/api/razorpay/payments');
      const data = await res.json();
      rows = (data.orders || []).map((o) => ({
        order: o,
        payment: (data.payments || []).find((p) => p.order_id === o.order_id) || {
          razorpay_payment_id: o.razorpay_payment_id,
          payment_method: o.payment_method,
          payment_status: o.payment_status,
          transaction_amount: o.summary?.total || 0,
          payment_date: o.payment_date,
        },
      }));
    } catch (_) {}
    if (!rows.length) rows = getLocalOrders();

    if (!rows.length) {
      body.innerHTML = '<p style="text-align:center; color:#64748b; padding:32px;">No orders yet. Complete a checkout to see your orders and invoices here.</p>';
      return;
    }
    window.__ORDERS_CACHE = rows;
    body.innerHTML = `<div class="rzp-table-wrap"><table class="rzp-table">
      <thead><tr><th>Order ID</th><th>Amount</th><th>Order Status</th><th>Payment ID</th><th>Date</th><th>Invoice</th></tr></thead>
      <tbody>${rows.map((r, idx) => `
        <tr>
          <td><strong>${esc(r.order.order_id)}</strong></td>
          <td>${fmtInr(r.order.summary?.total || r.payment?.transaction_amount)}</td>
          <td><span class="rzp-badge rzp-badge-${esc(r.order.order_status)}">${esc(r.order.order_status)}</span></td>
          <td><code>${esc(r.payment?.razorpay_payment_id || '—')}</code></td>
          <td>${esc(new Date(r.order.created_at || Date.now()).toLocaleDateString('en-IN'))}</td>
          <td>${r.order.order_status === 'CONFIRMED' ? `<button class="rzp-btn-secondary" type="button" onclick="window.downloadInvoicePdf(window.__ORDERS_CACHE[${idx}].order, window.__ORDERS_CACHE[${idx}].payment)"><i class="fa fa-download"></i> PDF</button>` : '—'}</td>
        </tr>`).join('')}</tbody>
    </table></div>`;
  };

  window.openAdminPaymentsModal = async function () {
    document.getElementById('rzpAdminBackdrop').classList.add('open');
    await window.loadAdminPayments();
  };

  window.loadAdminPayments = async function () {
    const status = document.getElementById('adminPayStatus').value;
    const date = document.getElementById('adminPayDate').value;
    const body = document.getElementById('rzpAdminBody');
    try {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      if (date) params.set('date', date);
      const res = await fetch('/api/razorpay/payments?' + params.toString());
      const data = await res.json();
      const payments = data.payments || [];
      window.__ADMIN_CACHE = data;
      if (!payments.length) {
        body.innerHTML = '<p style="text-align:center; color:#64748b; padding:28px;">No payment transactions match the selected filters.</p>';
        return;
      }
      body.innerHTML = `<div class="rzp-table-wrap"><table class="rzp-table">
        <thead><tr><th>ID</th><th>Order</th><th>Customer</th><th>Razorpay ID</th><th>Method</th><th>Amount</th><th>Status</th><th>Date</th><th>Invoice</th></tr></thead>
        <tbody>${payments.map((p, i) => `
          <tr>
            <td>#${p.payment_id}</td>
            <td><strong>${esc(p.order_id)}</strong></td>
            <td>${esc(p.customer_name)}<br><small style="color:#64748b;">${esc(p.customer_email)}</small></td>
            <td><code>${esc(p.razorpay_payment_id || '—')}</code></td>
            <td>${esc(String(p.payment_method || '—').toUpperCase())}</td>
            <td>${fmtInr(p.transaction_amount)}</td>
            <td><span class="rzp-badge rzp-badge-${esc(p.payment_status)}">${esc(p.payment_status)}</span>${p.failure_reason ? `<br><small style="color:#991b1b;">${esc(p.failure_reason)}</small>` : ''}</td>
            <td>${esc(new Date(p.payment_date || p.created_at).toLocaleString('en-IN'))}</td>
            <td>${p.payment_status === 'SUCCESS' ? `<button class="rzp-btn-secondary" type="button" onclick="window.downloadAdminInvoice(${i})"><i class="fa fa-file-pdf-o"></i></button>` : '—'}</td>
          </tr>`).join('')}</tbody>
      </table></div>`;
    } catch (err) {
      body.innerHTML = `<div class="rzp-alert rzp-alert-error">${esc(err.message)}</div>`;
    }
  };

  window.downloadAdminInvoice = function (idx) {
    const data = window.__ADMIN_CACHE;
    if (!data) return;
    const p = data.payments[idx];
    const o = (data.orders || []).find((x) => x.order_id === p.order_id) || { order_id: p.order_id, customer: { name: p.customer_name, email: p.customer_email, phone: p.customer_phone } };
    window.downloadInvoicePdf(o, p);
  };

  document.addEventListener('DOMContentLoaded', () => {
    const couponBtn = document.getElementById('rzpApplyCoupon');
    if (couponBtn) {
      couponBtn.addEventListener('click', () => {
        appliedCoupon = document.getElementById('rzpCouponInput').value.trim().toUpperCase();
        refreshCheckoutSummary();
      });
    }
    const viewOrdBtn = document.getElementById('rzpViewOrderBtn');
    if (viewOrdBtn) {
      viewOrdBtn.addEventListener('click', () => {
        document.getElementById('rzpSuccessOverlay').classList.remove('open');
        window.openOrdersModal();
      });
    }
    const dlInvBtn = document.getElementById('rzpDownloadInvBtn');
    if (dlInvBtn) {
      dlInvBtn.addEventListener('click', () => {
        if (lastVerifiedOrder && lastVerifiedPayment) {
          window.downloadInvoicePdf(lastVerifiedOrder, lastVerifiedPayment);
        }
      });
    }
    const retryBtn = document.getElementById('rzpRetryBtn');
    if (retryBtn) {
      retryBtn.addEventListener('click', () => {
        document.getElementById('rzpFailOverlay').classList.remove('open');
        window.openRazorpayCheckoutModal();
      });
    }
    const backCartBtn = document.getElementById('rzpBackCartBtn');
    if (backCartBtn) {
      backCartBtn.addEventListener('click', () => {
        document.getElementById('rzpFailOverlay').classList.remove('open');
        window.closeRazorpayCheckoutModal();
        window.openCart();
      });
    }
  });
})();
