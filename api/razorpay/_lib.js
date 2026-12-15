const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const CATALOG_PATH = path.join(ROOT_DIR, 'data', 'catalog.json');
const STORE_PATH = path.join(ROOT_DIR, 'data', 'payments-store.json');

let envLoaded = false;
function loadDotEnv() {
  if (envLoaded) return;
  envLoaded = true;
  const envFile = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envFile)) return;
  const lines = fs.readFileSync(envFile, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

function getRazorpayConfig() {
  loadDotEnv();
  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  const webhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  const isPlaceholder =
    !keyId ||
    !keySecret ||
    keyId.includes('your_key_id') ||
    keySecret.includes('your_razorpay_test_secret');
  const isTestMode = keyId.startsWith('rzp_test_');
  return {
    keyId,
    keySecret,
    webhookSecret,
    isTestMode,
    configured: !isPlaceholder,
  };
}

function loadCatalog() {
  const raw = fs.readFileSync(CATALOG_PATH, 'utf8');
  return JSON.parse(raw);
}

const COUPONS = {
  SAVE10: { type: 'percent', value: 10, maxDiscount: 2000, minSubtotal: 500 },
  WELCOME200: { type: 'flat', value: 200, maxDiscount: 200, minSubtotal: 1000 },
};

function computeOrderSummary(items, couponCode) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Cart is empty.');
  }
  const catalog = loadCatalog();
  const productMap = new Map(catalog.products.map((p) => [Number(p.id), p]));

  const lineItems = [];
  let subtotal = 0;

  for (const item of items) {
    const pid = Number(item.id);
    const qty = Math.floor(Number(item.qty));
    if (!Number.isFinite(pid) || !Number.isFinite(qty) || qty < 1 || qty > 50) {
      throw new Error('Invalid cart item quantity.');
    }
    const prod = productMap.get(pid);
    if (!prod) {
      throw new Error(`Product #${pid} not found in catalog.`);
    }
    const lineTotal = prod.price * qty;
    subtotal += lineTotal;
    lineItems.push({
      id: prod.id,
      title: prod.title,
      image: prod.image,
      unitPrice: prod.price,
      qty,
      lineTotal,
    });
  }

  let discount = 0;
  const code = String(couponCode || '').trim().toUpperCase();
  let appliedCoupon = null;
  if (code && COUPONS[code]) {
    const rule = COUPONS[code];
    if (subtotal >= rule.minSubtotal) {
      discount =
        rule.type === 'percent'
          ? Math.min(Math.round((subtotal * rule.value) / 100), rule.maxDiscount)
          : Math.min(rule.value, subtotal);
      appliedCoupon = code;
    }
  }

  const taxable = Math.max(0, subtotal - discount);
  const tax = Math.round(taxable * 0.05); // 5% GST
  const deliveryCharge = taxable >= 1999 ? 0 : 99;
  const total = taxable + tax + deliveryCharge;
  const amountPaise = Math.round(total * 100);

  return {
    items: lineItems,
    subtotal,
    discount,
    appliedCoupon,
    tax,
    deliveryCharge,
    total,
    amountPaise,
    currency: 'INR',
  };
}

function getStore() {
  if (globalThis.__RAZORPAY_STORE__) return globalThis.__RAZORPAY_STORE__;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
      globalThis.__RAZORPAY_STORE__ = parsed;
      return parsed;
    }
  } catch (_) {
    // Read-only FS (e.g., Vercel serverless)
  }
  const initial = { nextOrderSeq: 1001, nextPaymentSeq: 1, orders: [], payments: [] };
  globalThis.__RAZORPAY_STORE__ = initial;
  return initial;
}

function saveStore(store) {
  globalThis.__RAZORPAY_STORE__ = store;
  try {
    fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch (_) {
    // Ignore on read-only serverless FS
  }
}

function razorpayRequest(method, apiPath, body) {
  const cfg = getRazorpayConfig();
  if (!cfg.configured) {
    return Promise.reject(new Error('Razorpay Test API keys are not configured on the server.'));
  }
  const auth = Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64');
  const payload = body ? JSON.stringify(body) : null;

  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: 'api.razorpay.com',
        port: 443,
        path: apiPath,
        method,
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
          ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
        },
        timeout: 15000,
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          let parsed = null;
          try {
            parsed = data ? JSON.parse(data) : {};
          } catch (_) {
            parsed = { raw: data };
          }
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(parsed);
          } else {
            const desc =
              parsed?.error?.description ||
              parsed?.error?.code ||
              `Razorpay API error (${res.statusCode})`;
            reject(new Error(desc));
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('Razorpay API request timed out.'));
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function timingSafeHexEquals(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyPaymentSignature(razorpayOrderId, razorpayPaymentId, signature, secret) {
  if (!razorpayOrderId || !razorpayPaymentId || !signature || !secret) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');
  return timingSafeHexEquals(expected, signature);
}

function verifyWebhookSignature(rawBody, signature, secret) {
  if (!rawBody || !signature || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return timingSafeHexEquals(expected, signature);
}

function sanitizePaymentForClient(p) {
  return {
    payment_id: p.payment_id,
    order_id: p.order_id,
    user_id: p.user_id,
    customer_name: p.customer_name || 'Guest Customer',
    customer_email: p.customer_email || '',
    customer_phone: p.customer_phone || '',
    razorpay_order_id: p.razorpay_order_id,
    razorpay_payment_id: p.razorpay_payment_id || null,
    payment_method: p.payment_method || 'unknown',
    transaction_amount: p.transaction_amount,
    currency: p.currency || 'INR',
    payment_status: p.payment_status,
    failure_reason: p.failure_reason || null,
    payment_date: p.payment_date || null,
    created_at: p.created_at,
    updated_at: p.updated_at,
  };
}

function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1e6) {
        req.destroy(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (_) {
        reject(new Error('Invalid JSON body.'));
      }
    });
    req.on('error', reject);
  });
}

function readRawBody(req) {
  if (typeof req.body === 'string') return Promise.resolve(req.body);
  if (Buffer.isBuffer(req.body)) return Promise.resolve(req.body.toString('utf8'));
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => resolve(raw));
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, data) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(data));
}

module.exports = {
  getRazorpayConfig,
  computeOrderSummary,
  getStore,
  saveStore,
  razorpayRequest,
  verifyPaymentSignature,
  verifyWebhookSignature,
  sanitizePaymentForClient,
  readJsonBody,
  readRawBody,
  sendJson,
};
