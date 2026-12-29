const fs = require('node:fs/promises');
const path = require('node:path');

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const LEAD_RECIPIENT = 'contacto@impulsaideas.cl';
const EBOOK_PATH = path.join(__dirname, '..', 'ebook', 'las-7-preguntas-antes-de-lanzar-tu-idea.pdf');
const EBOOK_URL = 'https://impulsaideas.cl/ebook/las-7-preguntas-antes-de-lanzar-tu-idea.pdf';
const VALID_STAGES = new Set(['Solo en mi cabeza', 'La estoy probando', 'Ya estoy vendiendo']);
const MAX_BODY_BYTES = 16 * 1024;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const RATE_LIMIT = 5;
const requestsByIp = new Map();

function json(res, statusCode, body) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

async function readJsonBody(req) {
  const contentType = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    const error = new Error('Se esperaba contenido JSON.');
    error.statusCode = 415;
    throw error;
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const error = new Error('La solicitud supera el tamaño permitido.');
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const error = new Error('La solicitud no contiene JSON válido.');
    error.statusCode = 400;
    throw error;
  }
}

function isRateLimited(req) {
  const forwarded = req.headers['x-forwarded-for'];
  const ip = (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '') ||
    req.socket?.remoteAddress || 'unknown';
  const now = Date.now();
  const current = requestsByIp.get(ip);
  if (!current || now - current.startedAt >= RATE_WINDOW_MS) {
    requestsByIp.set(ip, { startedAt: now, count: 1 });
    return false;
  }
  current.count += 1;
  return current.count > RATE_LIMIT;
}

function maskEmail(email) {
  const [localPart, domain] = email.split('@');
  return `${localPart.slice(0, 1)}***@${domain}`;
}

async function sendResendEmail(apiKey, message) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      signal: controller.signal,
      body: JSON.stringify(message),
    });
    const result = await response.json().catch(() => ({}));
    return { response, result };
  } finally {
    clearTimeout(timeout);
  }
}

async function handleEbookSubmission(req, res) {
  try {
    const payload = await readJsonBody(req);

    // Campo trampa para bots: responder éxito sin enviar correo.
    if (typeof payload.website === 'string' && payload.website.trim()) {
      return json(res, 200, { sent: true });
    }
    if (isRateLimited(req)) {
      return json(res, 429, { error: 'Has solicitado varios envíos. Espera un momento e inténtalo nuevamente.' });
    }

    const name = typeof payload.name === 'string' ? payload.name.trim() : '';
    const email = typeof payload.email === 'string' ? payload.email.trim() : '';
    const stage = typeof payload.stage === 'string' ? payload.stage.trim() : '';
    const consent = payload.consent === true;

    if (!name || name.length > 120 || email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !VALID_STAGES.has(stage) || !consent) {
      return json(res, 400, { error: 'Revisa tu nombre, correo, etapa y autorización para recibir el ebook.' });
    }

    const apiKey = (process.env.RESEND_API_KEY || '').trim();
    const from = (process.env.RESEND_FROM_EMAIL || '').trim();
    if (!apiKey || !from) {
      console.error('Falta configuración de Resend para el envío del ebook.');
      return json(res, 503, { error: 'El envío del ebook no está configurado. Inténtalo más tarde.' });
    }

    const pdf = await fs.readFile(EBOOK_PATH);
    if (pdf.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new Error('El archivo del ebook no es un PDF válido.');
    }

    const { response, result } = await sendResendEmail(apiKey, {
      from,
      to: [email],
      subject: 'Tu ebook gratis: Las 7 preguntas antes de lanzar tu idea',
      text: [
        `Hola ${name},`,
        '',
        'Gracias por solicitar el ebook gratuito de Impulsa Ideas. Te lo adjuntamos en este correo.',
        `Etapa de tu idea: ${stage}`,
        '',
        `También puedes descargarlo aquí: ${EBOOK_URL}`,
        '',
        'Recibes este mensaje porque solicitaste el ebook y aceptaste recibirlo por correo.',
        'Impulsa Ideas · contacto@impulsaideas.cl',
      ].join('\n'),
      attachments: [{
        filename: 'Las-7-preguntas-antes-de-lanzar-tu-idea.pdf',
        content: pdf.toString('base64'),
      }],
    });
    if (!response.ok) {
      console.error('Resend rechazó el envío del ebook:', {
        httpStatus: response.status,
        providerName: result.name,
        providerMessage: result.message,
      });
      return json(res, 502, { error: 'No pudimos enviar el ebook ahora. Inténtalo nuevamente más tarde.' });
    }

    let leadNotificationSent = false;
    let leadNotificationId = null;
    try {
      const notification = await sendResendEmail(apiKey, {
        from,
        to: [LEAD_RECIPIENT],
        reply_to: email,
        subject: 'Nueva descarga del ebook gratuito',
        text: [
          'Una persona solicitó el ebook gratuito de Impulsa Ideas.',
          '',
          `Nombre: ${name}`,
          `Correo: ${email}`,
          `Etapa de su idea: ${stage}`,
          'Autorizó el envío del ebook por correo: Sí',
          `Fecha y hora: ${new Date().toISOString()}`,
        ].join('\n'),
      });
      if (!notification.response.ok) {
        console.error('Resend rechazó el aviso interno de descarga del ebook:', {
          httpStatus: notification.response.status,
          providerName: notification.result.name,
          providerMessage: notification.result.message,
          recipient: LEAD_RECIPIENT,
        });
      } else {
        leadNotificationSent = true;
        leadNotificationId = notification.result.id || null;
      }
    } catch (notificationError) {
      console.error('No se pudo enviar el aviso interno de descarga del ebook:', {
        recipient: LEAD_RECIPIENT,
        message: notificationError.message,
      });
    }

    console.log('Ebook enviado por Resend:', {
      sentAt: new Date().toISOString(),
      recipient: maskEmail(email),
      messageId: result.id || null,
      leadNotificationSent,
      leadNotificationId,
    });
    return json(res, 200, { sent: true });
  } catch (error) {
    console.error('No se pudo enviar el ebook:', error.message);
    const status = error.statusCode || 502;
    return json(res, status, {
      error: status === 400 || status === 413 || status === 415
        ? error.message
        : 'No pudimos enviar el ebook ahora. Inténtalo nuevamente más tarde.',
    });
  }
}

module.exports = { handleEbookSubmission };
