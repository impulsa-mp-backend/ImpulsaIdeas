// Backend y frontend Impulsa Ideas + Mercado Pago Checkout Pro; solo producción.
// Requiere Node.js 18+.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');

// Carga variables locales desde .env. Las variables del sistema/Render tienen prioridad.
try {
  const envFile = fs.readFileSync(path.join(__dirname, '.env'), 'utf8');
  for (const line of envFile.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (match && process.env[match[1]] === undefined) {
      process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
} catch (err) {
  if (err.code !== 'ENOENT') throw err;
}

const { createCheckoutPreference } = require('./services/mercadopago');
const { handleMercadoPagoWebhook } = require('./routes/mercadopagoWebhook');
const { handleFormSubmission } = require('./routes/formSubmission');
const { handleEbookSubmission } = require('./routes/ebookSubmission');
const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const explicitFrontendBaseUrl = (process.env.FRONTEND_BASE_URL || '').trim();
const FRONTEND_BASE_URL = (explicitFrontendBaseUrl || process.env.PUBLIC_BASE_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const MONGODB_URI = (process.env.MONGODB_URI || '').trim();
const APP_ENV = (process.env.APP_ENV || '').trim().toLowerCase();
const NODE_ENV = (process.env.NODE_ENV || '').trim().toLowerCase();
const MP_ENVIRONMENT = (process.env.MP_ENVIRONMENT || '').trim().toLowerCase();
const testGateRequested = (process.env.PAYMENT_GATE_TEST_BYPASS || '').trim().toLowerCase() === 'true';
const Order = require('./models/Order');

if (MP_ENVIRONMENT !== 'production') {
  console.error('Refusing to start: esta versión solo admite MP_ENVIRONMENT=production; el modo sandbox está deshabilitado.');
  process.exit(1);
}
if (APP_ENV !== 'production' || NODE_ENV !== 'production') {
  console.error('Refusing to start: APP_ENV y NODE_ENV deben ser production.');
  process.exit(1);
}
if (testGateRequested) {
  console.error('Refusing to start: PAYMENT_GATE_TEST_BYPASS no está permitido en la versión productiva.');
  process.exit(1);
}

const configuredToken = (process.env.MP_ACCESS_TOKEN || '').trim();
const configuredWebhookUrl = (process.env.MP_WEBHOOK_URL || '').trim();
const configuredWebhookSecret = (process.env.MP_WEBHOOK_SECRET || '').trim();
const emailConfigured = Boolean(
  (process.env.RESEND_API_KEY || '').trim() &&
  (process.env.RESEND_FROM_EMAIL || '').trim()
);
function isHttpsOrigin(value, expectedHostname) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && parsed.hostname === expectedHostname &&
      parsed.pathname === '/' && !parsed.search && !parsed.hash;
  } catch { return false; }
}
function isAllowedFrontendBaseUrl(value) {
  return isHttpsOrigin(value, 'prod-impulsa-ideas.onrender.com') ||
    isHttpsOrigin(value, 'impulsaideas.cl');
}
function isMercadoPagoWebhookUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && parsed.pathname === '/webhooks/mercadopago' && !parsed.search && !parsed.hash;
  } catch { return false; }
}
if (MP_ENVIRONMENT === 'production' && (
  APP_ENV !== 'production' || NODE_ENV !== 'production' || !configuredToken || !MONGODB_URI ||
  !configuredToken.startsWith('APP_USR-') ||
  !configuredWebhookSecret || !process.env.MP_WEBHOOK_URL || !isMercadoPagoWebhookUrl(configuredWebhookUrl) ||
  !explicitFrontendBaseUrl || !isAllowedFrontendBaseUrl(explicitFrontendBaseUrl) || testGateRequested
)) {
  console.error('Production config incomplete: require APP_ENV/NODE_ENV=production, MP_ENVIRONMENT=production, a valid Access Token copied from Mercado Pago Production credentials, MONGODB_URI, MP_WEBHOOK_SECRET, explicit HTTPS MP_WEBHOOK_URL ending /webhooks/mercadopago, FRONTEND_BASE_URL=https://impulsaideas.cl or https://prod-impulsa-ideas.onrender.com, and test bypass off.');
  process.exit(1);
}
if (configuredToken && !configuredToken.startsWith('TEST-') && !configuredToken.startsWith('APP_USR-')) {
  console.error('ERROR: formato de MP_ACCESS_TOKEN no reconocido.');
  process.exit(1);
}

if (MONGODB_URI) {
  mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 10000 })
    .then(() => {
      console.log('MongoDB conectado.');
      return Order.init();
    })
    .catch((err) => console.error('No se pudo conectar/inicializar MongoDB:', err.message));
} else {
  console.warn('MONGODB_URI no configurada; el checkout responderá 503 hasta conectar MongoDB.');
}

function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function serveStatic(res, pathname) {
  const routes = {
    '/': 'index.html',
    '/index.html': 'index.html',
    '/formulario.html': 'formulario.html',
    '/formulario-fondos.html': 'formulario-fondos.html',
    '/gracias-contenido.html': 'gracias-contenido.html',
    '/fondos-concursables': 'fondos-concursables/index.html',
    '/fondos-concursables/': 'fondos-concursables/index.html',
    '/impulsa-contenido': 'impulsa-contenido/index.html',
    '/impulsa-contenido/': 'impulsa-contenido/index.html',
    '/ebook/las-7-preguntas-antes-de-lanzar-tu-idea.pdf': 'ebook/las-7-preguntas-antes-de-lanzar-tu-idea.pdf',
    '/favicon.png': 'favicon.png',
    '/apple-touch-icon.png': 'apple-touch-icon.png',
    '/og.jpg': 'og.jpg',
    '/vendor/html2pdf.bundle.min.js': 'node_modules/html2pdf.js/dist/html2pdf.bundle.min.js',
  };
  const relative = routes[pathname];
  if (!relative) return send(res, 404, { error: 'No encontrado.' });
  const file = path.join(ROOT, relative);
  fs.readFile(file, (err, content) => {
    if (err) return send(res, 404, { error: 'Archivo no encontrado.' });
    const ext = path.extname(file).toLowerCase();
    const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.pdf': 'application/pdf' };
    res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (req.method === 'GET' && url.pathname === '/health') {
    const databaseConnected = mongoose.connection.readyState === 1;
    const ready = databaseConnected;
    return send(res, ready ? 200 : 503, {
      ok: ready,
      mode: MP_ENVIRONMENT,
      database_connected: databaseConnected,
      token_configured: Boolean(process.env.MP_ACCESS_TOKEN),
      webhook_secret_configured: Boolean(process.env.MP_WEBHOOK_SECRET),
      email_configured: emailConfigured,
      payment_gate_mode: 'webhook_required',
    });
  }
  if (req.method === 'POST' && url.pathname === '/webhooks/mercadopago') {
    return handleMercadoPagoWebhook(req, res, url);
  }
  if (req.method === 'POST' && url.pathname === '/api/formulario/enviar') {
    return handleFormSubmission(req, res);
  }
  if (req.method === 'POST' && url.pathname === '/api/ebook/enviar') {
    return handleEbookSubmission(req, res);
  }
  const orderStatus = url.pathname.match(/^\/api\/orders\/(impulsa-[a-z-]+-[a-f0-9-]{36})\/status$/i);
  if (req.method === 'GET' && orderStatus) {
    if (mongoose.connection.readyState !== 1) return send(res, 503, { error: 'Base de datos no disponible.' });
    try {
      const order = await Order.findOne({ externalReference: orderStatus[1] })
        .select('status fulfillmentStatus plan.key')
        .lean();
      if (!order) return send(res, 404, { error: 'Orden no encontrada.' });
      return send(res, 200, {
        authorized: order.status === 'paid' && order.fulfillmentStatus === 'unlocked',
        planKey: order.plan.key,
      });
    } catch (error) {
      console.error('No se pudo consultar el estado de la orden:', error.message);
      return send(res, 500, { error: 'No se pudo verificar la orden.' });
    }
  }
  const checkout = url.pathname.match(/^\/api\/checkout\/([a-z-]+)$/);
  if (req.method === 'POST' && checkout) {
    try {
      const result = await createCheckoutPreference(checkout[1], FRONTEND_BASE_URL);
      return send(res, 201, {
        preference_id: result.preference_id,
        checkout_url: result.checkout_url,
      });
    } catch (error) {
      console.error('No se pudo crear el checkout:', error.message);
      return send(res, error.statusCode || 500, { error: error.message || 'Error al crear el checkout.' });
    }
  }
  if (req.method === 'GET') return serveStatic(res, url.pathname);
  return send(res, 405, { error: 'Método no permitido.' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Impulsa Ideas frontend: ${FRONTEND_BASE_URL}`);
  console.log(`Modo de pagos Mercado Pago: ${MP_ENVIRONMENT}.`);
});
