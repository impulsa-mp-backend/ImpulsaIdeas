# Impulsa Ideas

Sitio web y backend Node.js para Impulsa Ideas, con órdenes MongoDB y pagos mediante Mercado Pago Checkout Pro.

## Ejecutar localmente

Requiere Node.js 18 o superior y una instancia de MongoDB accesible.

```bash
npm install
cp .env.example .env
npm start
```

Completa `.env` con tus propios valores. No subas `.env` ni credenciales a GitHub. El archivo `.gitignore` excluye `.env` y `node_modules/`.

## Configuración

- `MONGODB_URI`: URI de MongoDB Atlas.
- `MP_ACCESS_TOKEN`: token del vendedor de Mercado Pago.
- `MP_WEBHOOK_SECRET`: secreto de firma del webhook.
- `MP_ENVIRONMENT`: `sandbox` por defecto; para cobros reales, `production` y token de producción.
- `FRONTEND_BASE_URL`: origen HTTPS que sirve estas páginas, por ejemplo `https://impulsaideas.cl`.
- `MP_WEBHOOK_URL`: opcional. El predeterminado en producción es `https://impulsa-mp-backend.onrender.com/webhooks/mercadopago`.

En modo producción, el servidor exige `APP_ENV=production`, `NODE_ENV=production`, MongoDB, token válido de producción, secreto del webhook y URL HTTPS de retorno. No habilites cobros reales hasta publicar y comprobar las páginas de retorno.

## Rutas principales

- `GET /health`: estado resumido del servicio.
- `POST /api/checkout/:producto`: crea una preferencia Checkout Pro.
- `GET /api/orders/:externalReference/status`: consulta autorización de una orden.
- `POST /webhooks/mercadopago`: recibe notificaciones firmadas y confirma el estado del pago.

El navegador llama a `/api/...` en el mismo origen. Por eso, el dominio público debe servir tanto las páginas como el backend, o debe tener un proxy de `/api/*` hacia el backend.

## Páginas incluidas

- `/` — portada.
- `/formulario.html` — formulario de planes, protegido por verificación backend.
- `/fondos-concursables/` y `/formulario-fondos.html` — landing y formulario de Fondos.
- `/impulsa-contenido/` y `/gracias-contenido.html` — landing y destino de Contenido.
- `/ebook/las-7-preguntas-antes-de-lanzar-tu-idea.pdf` — ebook.

Los kits de Contenido generan un cobro individual por checkout; no se configuraron suscripciones automáticas. El formulario de Fondos y el registro del ebook requieren configurar sus endpoints de envío.

## Publicación

El código está preparado localmente, pero no se ha subido a GitHub ni desplegado desde esta copia. Antes de publicar, confirma el destino de las páginas, la configuración de dominios en Render y la recepción del webhook. En la comprobación más reciente, `impulsaideas.cl` todavía no servía las páginas nuevas.
