const Order = require('../models/Order');

const RECIPIENT = 'contacto@impulsaideas.cl';
const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const MAX_REQUEST_BYTES = 12 * 1024 * 1024;
const MAX_PDF_BYTES = 8 * 1024 * 1024;
const VALID_ORDER = /^impulsa-(primer|marca|total|fondos)-[a-f0-9-]{36}$/i;
const VALID_PLANS = new Set(['primer', 'marca', 'total', 'fondos']);

function json(res, statusCode, body) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

async function readJsonBody(req) {
  const contentType = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') throw httpError(415, 'Se esperaba contenido JSON.');

  const declaredLength = Number(req.headers['content-length'] || 0);
  if (declaredLength > MAX_REQUEST_BYTES) throw httpError(413, 'El archivo es demasiado grande.');

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_REQUEST_BYTES) throw httpError(413, 'El archivo es demasiado grande.');
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw httpError(400, 'La solicitud no contiene JSON válido.');
  }
}

function getPdfBuffer(encodedPdf) {
  if (typeof encodedPdf !== 'string' || encodedPdf.length === 0) {
    throw httpError(400, 'Falta el PDF del formulario.');
  }
  if (encodedPdf.length > Math.ceil(MAX_PDF_BYTES * 4 / 3) + 8 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encodedPdf)) {
    throw httpError(413, 'El PDF es inválido o supera el tamaño permitido.');
  }
  const pdf = Buffer.from(encodedPdf, 'base64');
  if (pdf.length < 5 || pdf.length > MAX_PDF_BYTES || pdf.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw httpError(400, 'El archivo recibido no es un PDF válido.');
  }
  return pdf;
}

function resendSettings() {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  const from = (process.env.RESEND_FROM_EMAIL || '').trim();
  return apiKey && from ? { apiKey, from } : null;
}

async function sendEmailWithPdf({ settings, orderRef, customerName, customerEmail, planName, pdf }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${settings.apiKey}`,
        'Content-Type': 'application/json',
      },
      signal: controller.signal,
      body: JSON.stringify({
        from: settings.from,
        to: [RECIPIENT],
        reply_to: customerEmail,
        subject: `Formulario Impulsa Ideas · ${orderRef}`,
        text: [
          'Se recibió un formulario de Impulsa Ideas.',
          `Cliente: ${customerName}`,
          `Correo del cliente: ${customerEmail}`,
          `Plan: ${planName}`,
          `Orden: ${orderRef}`,
          'Se adjunta el PDF con el diseño del formulario y sus respuestas.',
        ].join('\n'),
        attachments: [{
          filename: `Formulario-Impulsa-Ideas-${orderRef}.pdf`,
          content: pdf.toString('base64'),
        }],
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error('Resend rechazó el correo del formulario:', {
        httpStatus: response.status,
        providerName: result.name,
        providerMessage: result.message,
      });
      throw httpError(502, 'El proveedor de correo no aceptó el mensaje.');
    }
    return result.id || null;
  } finally {
    clearTimeout(timeout);
  }
}

async function handleFormSubmission(req, res) {
  try {
    const payload = await readJsonBody(req);
    const orderRef = typeof payload.orderRef === 'string' ? payload.orderRef.trim() : '';
    const planKey = typeof payload.planKey === 'string' ? payload.planKey.trim() : '';
    const customerName = typeof payload.customerName === 'string' ? payload.customerName.trim() : '';
    const customerEmail = typeof payload.customerEmail === 'string' ? payload.customerEmail.trim() : '';
    const answers = typeof payload.answers === 'string' ? payload.answers : '';

    if (!VALID_ORDER.test(orderRef) || !VALID_PLANS.has(planKey)) {
      return json(res, 400, { error: 'La referencia o el plan del formulario no son válidos.' });
    }
    if (!customerName || customerName.length > 120 || customerEmail.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
      return json(res, 400, { error: 'Revisa el nombre y el correo ingresados en el formulario.' });
    }
    if (!answers || answers.length > 200000) {
      return json(res, 400, { error: 'El contenido del formulario está vacío o supera el límite permitido.' });
    }

    const pdf = getPdfBuffer(payload.pdfBase64);
    if (Order.db.readyState !== 1) {
      return json(res, 503, { error: 'El servicio de órdenes no está disponible. Inténtalo más tarde.' });
    }

    const order = await Order.findOne({ externalReference: orderRef })
      .select('status fulfillmentStatus plan.key plan.name')
      .lean();
    if (!order || order.status !== 'paid' || order.fulfillmentStatus !== 'unlocked' || order.plan?.key !== planKey) {
      return json(res, 403, { error: 'No pudimos validar que esta orden esté pagada. Recarga el formulario desde tu enlace de confirmación.' });
    }

    const settings = resendSettings();
    if (!settings) {
      console.error('Faltan RESEND_API_KEY o RESEND_FROM_EMAIL; el correo del formulario no está configurado.');
      return json(res, 503, { error: 'El envío por correo aún no está configurado en el servidor. Contáctanos para completar el envío.' });
    }

    const messageId = await sendEmailWithPdf({
      settings,
      orderRef: orderRef.replace(/[^a-z0-9-]/gi, ''),
      customerName,
      customerEmail,
      planName: order.plan.name,
      pdf,
    });

    console.log('Formulario enviado por API de correo:', {
      orderRef,
      recipient: RECIPIENT,
      messageId,
      pdfBytes: pdf.length,
    });
    return json(res, 200, { sent: true, recipient: RECIPIENT });
  } catch (error) {
    console.error('No se pudo procesar el envío del formulario:', error.message);
    const statusCode = error.statusCode || 502;
    const publicMessage = statusCode === 413
      ? 'El PDF supera el tamaño permitido. Reduce las respuestas e inténtalo nuevamente.'
      : statusCode === 415 || statusCode === 400
        ? error.message
        : statusCode === 403
          ? error.message
          : 'No se pudo enviar el formulario por correo. Inténtalo nuevamente o contáctanos.';
    return json(res, statusCode, { error: publicMessage });
  }
}

module.exports = { handleFormSubmission };
