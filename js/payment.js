/* Simple Payment System — UPI, Net Banking, Card + Confirmation Animation */
(function () {
  let selectedMethod = 'upi';
  let appliedCoupon = '';
  let lastOrder = null;

  const COUPONS = {
    SAVE10: { type: 'percent', value: 10, max: 2000, min: 500 },
    WELCOME200: { type: 'flat', value: 200, max: 200, min: 1000 },
  };

  const fmtInr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function getOrders() {
    try { return JSON.parse(localStorage.getItem('onlineshop_orders') || '[]'); }
    catch (_) { return []; }
  }
  function saveOrder(order) {
    const list = getOrders();
    list.unshift(order);
    localStorage.setItem('onlineshop_orders', JSON.stringify(list));
  }

  function calcSummary() {
    const items = window.state.cart.map((ci) => {
      const p = window.state.products.find((x) => x.id === ci.id);
      if (!p) return null;
      return { id: p.id, title: p.title, unitPrice: p.price, qty: ci.qty, lineTotal: p.price * ci.qty };
    }).filter(Boolean);

    const subtotal = items.reduce((s, i) => s + i.lineTotal, 0);
    let discount = 0;
    let couponLabel = '';
    const rule = COUPONS[appliedCoupon];
    if (rule && subtotal >= rule.min) {
      discount = rule.type === 'percent'
        ? Math.min(Math.round((subtotal * rule.value) / 100), rule.max)
        : Math.min(rule.value, subtotal);
      couponLabel = appliedCoupon;
    }
    const taxable = Math.max(0, subtotal - discount);
    const tax = Math.round(taxable * 0.05);
    const deliveryCharge = taxable >= 1999 ? 0 : 99;
    const total = taxable + tax + deliveryCharge;
    return { items, subtotal, discount, couponLabel, tax, deliveryCharge, total };
  }

  function renderSummary() {
    const s = calcSummary();
    document.getElementById('paySummaryItems').innerHTML = s.items
      .map((i) => `<div class="pay-summary-item"><span>${esc(i.title)} &times; ${i.qty}</span><strong>${fmtInr(i.lineTotal)}</strong></div>`)
      .join('');
    document.getElementById('paySub').textContent = fmtInr(s.subtotal);
    document.getElementById('payDisc').textContent = s.discount > 0 ? `-${fmtInr(s.discount)} (${s.couponLabel})` : fmtInr(0);
    document.getElementById('payTax').textContent = fmtInr(s.tax);
    document.getElementById('payDel').textContent = s.deliveryCharge === 0 ? 'FREE' : fmtInr(s.deliveryCharge);
    document.getElementById('payTotal').textContent = fmtInr(s.total);
    document.getElementById('paySubmitBtn').innerHTML = `<i class="fa fa-lock"></i> Confirm &amp; Pay ${fmtInr(s.total)}`;
  }

  window.openCheckoutModal = function () {
    if (!window.state.cart.length) {
      window.showToast('Your cart is empty');
      return;
    }
    window.closeCart();
    document.getElementById('payError').style.display = 'none';
    renderSummary();
    document.getElementById('payCheckoutBackdrop').classList.add('open');
  };

  window.closeCheckoutModal = function () {
    document.getElementById('payCheckoutBackdrop').classList.remove('open');
  };

  window.selectPayMethod = function (method) {
    selectedMethod = method;
    document.querySelectorAll('.pay-tab').forEach((el) => {
      el.classList.toggle('active', el.dataset.method === method);
    });
    document.querySelectorAll('.pay-panel').forEach((el) => {
      el.classList.toggle('active', el.id === 'payPanel-' + method);
    });
    document.getElementById('payError').style.display = 'none';
  };

  window.fillUpiSuffix = function (suffix) {
    const input = document.getElementById('payUpiId');
    const base = input.value.split('@')[0].trim() || 'yourname';
    input.value = base + suffix;
    input.focus();
  };

  function showError(msg) {
    const el = document.getElementById('payError');
    el.textContent = msg;
    el.style.display = 'block';
  }

  window.submitSimplePayment = function (e) {
    e.preventDefault();
    document.getElementById('payError').style.display = 'none';

    const name = document.getElementById('payCustName').value.trim();
    const email = document.getElementById('payCustEmail').value.trim();
    const phone = document.getElementById('payCustPhone').value.trim();
    const address = document.getElementById('payCustAddress').value.trim();
    if (!name || !email || !phone || !address) {
      showError('Please fill in your name, email, phone number, and delivery address.');
      return;
    }

    let methodLabel = '';
    if (selectedMethod === 'upi') {
      const upiId = document.getElementById('payUpiId').value.trim();
      if (!/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(upiId)) {
        showError('Please enter a valid UPI ID (for example: name@okaxis).');
        return;
      }
      methodLabel = `UPI (${upiId})`;
    } else if (selectedMethod === 'netbanking') {
      const bank = document.getElementById('payBankSelect').value;
      if (!bank) {
        showError('Please choose your bank for Net Banking.');
        return;
      }
      methodLabel = `Net Banking (${bank})`;
    } else if (selectedMethod === 'card') {
      const num = document.getElementById('payCardNum').value.replace(/\s+/g, '');
      const exp = document.getElementById('payCardExp').value.trim();
      const cvv = document.getElementById('payCardCvv').value.trim();
      const holder = document.getElementById('payCardName').value.trim();
      if (!/^\d{13,19}$/.test(num)) {
        showError('Please enter a valid 13–19 digit card number.');
        return;
      }
      if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(exp)) {
        showError('Please enter a valid expiry date in MM/YY format.');
        return;
      }
      if (!/^\d{3,4}$/.test(cvv)) {
        showError('Please enter a valid 3 or 4 digit CVV.');
        return;
      }
      if (!holder) {
        showError('Please enter the name on the card.');
        return;
      }
      // Never store raw card number or CVV — only masked last 4 digits
      methodLabel = `Card (•••• ${num.slice(-4)})`;
    }

    const btn = document.getElementById('paySubmitBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa fa-spinner fa-spin"></i> Processing...';

    setTimeout(() => {
      const summary = calcSummary();
      const now = new Date();
      const order = {
        order_id: 'ORD-' + Math.floor(100000 + Math.random() * 900000),
        txn_id: 'TXN-' + Date.now().toString(36).toUpperCase(),
        status: 'CONFIRMED',
        method: methodLabel,
        customer: { name, email, phone, address },
        summary,
        date: now.toISOString(),
      };
      lastOrder = order;
      saveOrder(order);

      // Clear cart & card inputs
      window.state.cart = [];
      window.saveCart();
      document.getElementById('payCardNum').value = '';
      document.getElementById('payCardCvv').value = '';

      btn.disabled = false;
      window.closeCheckoutModal();
      showConfirmAnimation(order);
    }, 900);
  };

  function showConfirmAnimation(order) {
    // Restart SVG animation cleanly
    const wrap = document.getElementById('payCheckWrap');
    wrap.innerHTML = `
      <div class="pay-check-ring">
        <svg class="pay-check-svg" viewBox="0 0 88 88" aria-hidden="true">
          <circle cx="44" cy="44" r="42" />
          <path d="M27 45l11 11 23-24" />
        </svg>
      </div>`;

    document.getElementById('payConfirmDetails').innerHTML = `
      <div class="pay-detail-row"><span>Order ID</span><span>${esc(order.order_id)}</span></div>
      <div class="pay-detail-row"><span>Transaction ID</span><span>${esc(order.txn_id)}</span></div>
      <div class="pay-detail-row"><span>Payment Method</span><span>${esc(order.method)}</span></div>
      <div class="pay-detail-row"><span>Amount Paid</span><span>${fmtInr(order.summary.total)}</span></div>
      <div class="pay-detail-row"><span>Date &amp; Time</span><span>${esc(new Date(order.date).toLocaleString('en-IN'))}</span></div>
    `;
    document.getElementById('payConfirmOverlay').classList.add('open');
  }

  window.downloadOrderInvoice = function (order) {
    if (!order) return;
    if (!window.jspdf || !window.jspdf.jsPDF) {
      window.showToast('PDF library still loading, please try again.');
      return;
    }
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();

    doc.setFillColor(21, 22, 29);
    doc.rect(0, 0, 210, 30, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(21);
    doc.setFont(undefined, 'bold');
    doc.text('OnlineShop.', 14, 19);
    doc.setFontSize(10);
    doc.setFont(undefined, 'normal');
    doc.text('ORDER INVOICE', 196, 19, { align: 'right' });

    doc.setTextColor(30, 41, 59);
    doc.setFontSize(10);
    let y = 42;
    doc.setFont(undefined, 'bold');
    doc.text('Customer Details:', 14, y);
    doc.text('Payment Details:', 118, y);
    y += 6;
    doc.setFont(undefined, 'normal');
    doc.text(String(order.customer.name), 14, y);
    doc.text(`Order ID: ${order.order_id}`, 118, y);
    y += 5;
    doc.text(String(order.customer.email), 14, y);
    doc.text(`Txn ID: ${order.txn_id}`, 118, y);
    y += 5;
    doc.text(String(order.customer.phone), 14, y);
    doc.text(`Method: ${order.method}`, 118, y);
    y += 5;
    doc.text(doc.splitTextToSize(String(order.customer.address), 92), 14, y);
    doc.text(`Date: ${new Date(order.date).toLocaleString('en-IN')}`, 118, y);

    y += 18;
    doc.setFillColor(241, 245, 249);
    doc.rect(14, y - 5, 182, 8, 'F');
    doc.setFont(undefined, 'bold');
    doc.text('Product', 16, y);
    doc.text('Qty', 124, y, { align: 'right' });
    doc.text('Price', 158, y, { align: 'right' });
    doc.text('Total', 194, y, { align: 'right' });
    y += 8;
    doc.setFont(undefined, 'normal');

    order.summary.items.forEach((item) => {
      doc.text(doc.splitTextToSize(String(item.title), 96), 16, y);
      doc.text(String(item.qty), 124, y, { align: 'right' });
      doc.text(`Rs. ${Number(item.unitPrice).toFixed(2)}`, 158, y, { align: 'right' });
      doc.text(`Rs. ${Number(item.lineTotal).toFixed(2)}`, 194, y, { align: 'right' });
      y += 7;
    });

    y += 6;
    doc.line(118, y, 196, y);
    y += 7;
    const row = (l, v, b) => {
      doc.setFont(undefined, b ? 'bold' : 'normal');
      doc.text(l, 122, y);
      doc.text(v, 194, y, { align: 'right' });
      y += 6;
    };
    row('Subtotal:', `Rs. ${Number(order.summary.subtotal).toFixed(2)}`);
    if (order.summary.discount > 0) row('Discount:', `-Rs. ${Number(order.summary.discount).toFixed(2)}`);
    row('Tax (GST 5%):', `Rs. ${Number(order.summary.tax).toFixed(2)}`);
    row('Delivery:', order.summary.deliveryCharge === 0 ? 'FREE' : `Rs. ${Number(order.summary.deliveryCharge).toFixed(2)}`);
    row('Total Paid:', `Rs. ${Number(order.summary.total).toFixed(2)}`, true);

    y += 10;
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('Status: CONFIRMED — Thank you for shopping with OnlineShop!', 14, y);
    doc.save(`Invoice-${order.order_id}.pdf`);
  };

  window.openOrdersModal = function () {
    const list = getOrders();
    const body = document.getElementById('payOrdersBody');
    if (!list.length) {
      body.innerHTML = '<p style="text-align:center; color:#64748b; padding:32px;">No orders yet. Add items to your cart and complete checkout to view your orders here.</p>';
    } else {
      window.__ORDERS_LIST = list;
      body.innerHTML = `<div class="pay-table-wrap"><table class="pay-table">
        <thead><tr><th>Order ID</th><th>Method</th><th>Amount</th><th>Status</th><th>Date</th><th>Invoice</th></tr></thead>
        <tbody>${list.map((o, i) => `
          <tr>
            <td><strong>${esc(o.order_id)}</strong><br><small style="color:#64748b;">${esc(o.txn_id)}</small></td>
            <td>${esc(o.method)}</td>
            <td>${fmtInr(o.summary.total)}</td>
            <td><span class="pay-badge-ok">${esc(o.status)}</span></td>
            <td>${esc(new Date(o.date).toLocaleDateString('en-IN'))}</td>
            <td><button class="pay-btn-dark" type="button" onclick="window.downloadOrderInvoice(window.__ORDERS_LIST[${i}])"><i class="fa fa-download"></i> PDF</button></td>
          </tr>`).join('')}</tbody>
      </table></div>`;
    }
    document.getElementById('payOrdersBackdrop').classList.add('open');
  };

  document.addEventListener('DOMContentLoaded', () => {
    const cardInput = document.getElementById('payCardNum');
    if (cardInput) {
      cardInput.addEventListener('input', () => {
        const digits = cardInput.value.replace(/\D/g, '').slice(0, 16);
        cardInput.value = digits.replace(/(\d{4})(?=\d)/g, '$1 ');
      });
    }
    const expInput = document.getElementById('payCardExp');
    if (expInput) {
      expInput.addEventListener('input', () => {
        const digits = expInput.value.replace(/\D/g, '').slice(0, 4);
        expInput.value = digits.length > 2 ? digits.slice(0, 2) + '/' + digits.slice(2) : digits;
      });
    }
    document.getElementById('payApplyCoupon').addEventListener('click', () => {
      appliedCoupon = document.getElementById('payCouponInput').value.trim().toUpperCase();
      renderSummary();
    });
    document.getElementById('payViewOrdersBtn').addEventListener('click', () => {
      document.getElementById('payConfirmOverlay').classList.remove('open');
      window.openOrdersModal();
    });
    document.getElementById('payDownloadBtn').addEventListener('click', () => {
      window.downloadOrderInvoice(lastOrder);
    });
    document.getElementById('payDoneBtn').addEventListener('click', () => {
      document.getElementById('payConfirmOverlay').classList.remove('open');
    });
  });
})();
