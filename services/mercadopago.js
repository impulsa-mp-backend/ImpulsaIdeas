const crypto = require('node:crypto');
const Order = require('../models/Order');

const PLANS = Object.freeze({
  primer: { name: 'Primer Impulso', amount: 49900, returnPath: '/formulario.html' },
  marca: { name: 'Impulso Marca', amount: 97900, returnPath: '/formulario.html' },
  total: { name: 'Impulso Total', amount: 119900, returnPath: '/formulario.html' },
  fondos: { name: 'Impulso Fondos', amount: 69900, returnPath: '/formulario-fondos.html' },
  'contenido-arranque': { name: 'Kit Arranque · Impulsa Contenido', amount: 67900, returnPath: '/gracias-contenido.html?producto=arranque' },
  'contenido-crecimiento': { name: 'Kit Crecimiento · Impulsa Contenido', amount: 129000, returnPath: '/gracias-contenido.html?producto=crecimiento' },
  'contenido-total': { name: 'Kit Total · Impulsa Contenido', amount: 219000, returnPath: '/gracias-contenido.html?producto=total' },
  video: { name: 'Video que explica tu negocio', amount: 49900, returnPath: '/gracias-contenido.html?producto=video' },
  historia: { name: 'Historia animada con personaje', amount: 49900, returnPath: '/gracias-contenido.html?producto=historia' },
  anuncios: { name: 'Pack de 8 anuncios para redes', amount: 119900, returnPath: '/gracias-contenido.html?producto=anuncios' },
});
const MP_ENVIRONMENT = (process.env.MP_ENVIRONMENT || 'sandbox').trim().toLowerCase();
const verboseSandboxLogs = MP_ENVIRONMENT === 'sandbox' && process.env.MP_DIAGNOSTICS === 'true';
const DEFAULT_PRODUCTION_WEBHOOK_URL = 'https://prod-impulsa-ideas.onrender.com/webhooks/mercadopago';

function urlHost(value) {
  try { return new URL(value).host; } catch { return null; }
}

function requireAccessToken() {
  const token = (process.env.MP_ACCESS_TOKEN || '').trim();
  if (!token) {
    const error = new Error('Falta configurar MP_ACCESS_TOKEN.');
    error.statusCode = 503;
    throw error;
  }
  if (!token.startsWith('TEST-') && !token.startsWith('APP_USR-')) {
    const error = new Error('El formato de MP_ACCESS_TOKEN no es válido.');
    error.statusCode = 503;
    throw error;
  }
  if (MP_ENVIRONMENT === 'production' && token.startsWith('TEST-')) {
    const error = new Error('La producción requiere el Access Token de producción de Mercado Pago.');
    error.statusCode = 503;
    throw error;
  }
  return token;
}

async function createCheckoutPreference(planKey, publicBaseUrl) {
  const plan = PLANS[planKey];
  if (!plan) {
    const error = new Error('Plan no válido.');
    error.statusCode = 404;
    throw error;
  }
  if (!publicBaseUrl.startsWith('https://')) {
    const error = new Error('Configura FRONTEND_BASE_URL con una URL pública HTTPS.');
    error.statusCode = 503;
    throw error;
  }
  const webhookUrl = (process.env.MP_WEBHOOK_URL || (MP_ENVIRONMENT === 'production'
    ? DEFAULT_PRODUCTION_WEBHOOK_URL
    : `${publicBaseUrl}/webhooks/mercadopago`)).trim();
  if (!webhookUrl.startsWith('https://')) {
    const error = new Error('MP_WEBHOOK_URL debe ser una URL pública HTTPS.');
    error.statusCode = 503;
    throw error;
  }
  if (Order.db.readyState !== 1) {
    const error = new Error('MongoDB no está conectado.');
    error.statusCode = 503;
    throw error;
  }
  await Order.init();
  const token = requireAccessToken();
  const externalReference = `impulsa-${planKey}-${crypto.randomUUID()}`;
  const order = await Order.create({
    externalReference,
    plan: { key: planKey, name: plan.name, amount: plan.amount, currency: 'CLP' },
  });
  const preference = {
    items: [{ id: planKey, title: plan.name, quantity: 1, unit_price: plan.amount, currency_id: 'CLP' }],
    external_reference: externalReference,
    back_urls: {
      success: `${publicBaseUrl}${plan.returnPath}${plan.returnPath.includes('?') ? '&' : '?'}resultado=pago_exitoso&plan=${encodeURIComponent(planKey)}&order=${encodeURIComponent(externalReference)}`,
      failure: `${publicBaseUrl}${planKey.startsWith('contenido-') || ['video','historia','anuncios'].includes(planKey) ? '/impulsa-contenido/' : planKey === 'fondos' ? '/fondos-concursables/' : '/index.html#planes'}`,
      pending: `${publicBaseUrl}${planKey.startsWith('contenido-') || ['video','historia','anuncios'].includes(planKey) ? '/impulsa-contenido/' : planKey === 'fondos' ? '/fondos-concursables/' : '/index.html#planes'}`,
    },
    auto_return: 'approved',
  };
  preference.notification_url = webhookUrl;

  try {
    console.log('MP POST preference request:', {
      environment: MP_ENVIRONMENT,
      method: 'POST',
      endpoint: 'https://api.mercadopago.com/checkout/preferences',
      plan: planKey,
      amount: plan.amount,
      currency: 'CLP',
      external_reference: externalReference,
      notification_configured: Boolean(preference.notification_url),
    });
    if (verboseSandboxLogs) console.log('MP sandbox preference payload:', preference);
    const response = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify(preference),
    });
    const data = await response.json().catch(() => ({}));
    console.log('MP POST preference response:', {
      environment: MP_ENVIRONMENT,
      httpStatus: response.status,
      requestId: response.headers.get('x-request-id'),
      preferenceId: data.id,
      providerStatus: data.status,
      initPointHost: urlHost(data.init_point),
      sandboxInitPointHost: urlHost(data.sandbox_init_point),
      error: response.ok ? undefined : { code: data.error, message: data.message },
    });
    if (!response.ok) {
      console.error('Mercado Pago preference error:', response.status, data.message || data.error || 'unknown');
      await Order.deleteOne({ _id: order._id });
      const error = new Error('Mercado Pago no pudo crear la preferencia.');
      error.statusCode = 502;
      throw error;
    }
    // El entorno se configura explícitamente en Render; el valor por defecto es sandbox.
    const checkoutUrl = MP_ENVIRONMENT === 'production' ? data.init_point : data.sandbox_init_point;
    console.log('MP preference redirect selected:', {
      environment: MP_ENVIRONMENT,
      preferenceId: data.id,
      redirectHost: urlHost(checkoutUrl),
    });
    if (verboseSandboxLogs) {
      console.log('MP sandbox URLs:', {
        init_point: data.init_point,
        sandbox_init_point: data.sandbox_init_point,
        success_back_url: preference.back_urls.success,
        notification_url: preference.notification_url,
      });
    }
    if (!data.id || !checkoutUrl) {
      await Order.deleteOne({ _id: order._id });
      const expectedPoint = MP_ENVIRONMENT === 'production' ? 'init_point' : 'sandbox_init_point';
      const error = new Error(`Mercado Pago no devolvió ${expectedPoint} para el entorno ${MP_ENVIRONMENT}.`);
      error.statusCode = 502;
      throw error;
    }
    await Order.updateOne({ _id: order._id }, { $set: { 'checkout.preferenceId': String(data.id) } });
    return {
      preference_id: data.id,
      checkout_url: checkoutUrl,
      init_point: data.init_point,
      sandbox_init_point: data.sandbox_init_point,
    };
  } catch (error) {
    if (!error.statusCode) {
      await Order.deleteOne({ _id: order._id }).catch(() => {});
      error.statusCode = 502;
      error.message = 'No se pudo conectar con Mercado Pago.';
    }
    throw error;
  }
}

async function getPayment(paymentId) {
  console.log('MP GET payment request:', { paymentId });
  const response = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: `Bearer ${requireAccessToken()}` },
  });
  console.log('MP GET payment HTTP:', {
    status: response.status,
    requestId: response.headers.get('x-request-id'),
  });
  const payment = await response.json().catch(() => null);
  if (response.status === 404) {
    console.warn('MP GET payment: payment not found yet.', { paymentId });
    return null;
  }
  if (!response.ok) {
    console.error('MP GET payment error:', {
      status: response.status,
      error: payment?.error,
      message: payment?.message,
    });
    throw new Error(`Consulta de pago Mercado Pago falló: HTTP ${response.status}`);
  }
  console.log('MP GET payment result:', {
    id: payment?.id,
    status: payment?.status,
    external_reference: payment?.external_reference,
    transaction_amount: payment?.transaction_amount,
    currency_id: payment?.currency_id,
  });
  return payment;
}

module.exports = { createCheckoutPreference, getPayment, DEFAULT_PRODUCTION_WEBHOOK_URL };
