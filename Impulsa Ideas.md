# Impulsa Ideas

Sitio web y backend Node.js para Impulsa Ideas, con órdenes MongoDB y pagos mediante Mercado Pago Checkout Pro.

## Ejecutar localmente

Requiere Node.js 18 o superior y una instancia de MongoDB accesible. Esta versión está deliberadamente configurada **solo para producción**: requiere configuración productiva completa y no permite sandbox, por lo que no debe ejecutarse contra credenciales o datos de prueba.

```bash
npm install
cp .env.example .env
# Completa .env con las variables de producción sin guardarlas en Git.
npm start
```

No subas `.env` ni credenciales a GitHub. `.gitignore` excluye `.env` y `node_modules/`.
El generador PDF del formulario se sirve desde `vendor/html2pdf.bundle.min.js`, incluido directamente en el repositorio para no depender de que `node_modules` esté disponible como ruta pública en Render.

## Configuración

- `APP_ENV=production`, `NODE_ENV=production`, `MP_ENVIRONMENT=production`: obligatorios; el servidor se niega a arrancar en sandbox o staging.
- `MP_ACCESS_TOKEN`: Access Token privado del vendedor, copiado desde el selector **Producción** de la aplicación en Mercado Pago. El prefijo `APP_USR-` no acredita el ambiente: tokens de prueba también pueden tener ese prefijo.
- `MP_WEBHOOK_SECRET`: secreto de firma del webhook de producción.
- `MONGODB_URI`: URI de MongoDB Atlas.
- `FRONTEND_BASE_URL=https://prod-impulsa-ideas.onrender.com`: origen de retorno, sin `/formulario.html` ni barra final.
- `MP_WEBHOOK_URL=https://prod-impulsa-ideas.onrender.com/webhooks/mercadopago`: URL del webhook productivo.
- `PAYMENT_GATE_TEST_BYPASS=false`: el bypass de pruebas se rechaza.
- `RESEND_API_KEY`: clave privada de Resend (configúrala únicamente como variable secreta en Render).
- `RESEND_FROM_EMAIL`: remitente autorizado de un dominio verificado en Resend, por ejemplo `Impulsa Ideas <contacto@impulsaideas.cl>`.

El backend entrega únicamente el `init_point` de producción y valida que sea una URL HTTPS de Checkout Pro de Mercado Pago Chile; no lee ni entrega `sandbox_init_point`. El webhook consulta el pago con la API y exige `live_mode === true` antes de actualizar/desbloquear la orden. Eso no permite al código probar de dónde se copió el token vendedor: confirma manualmente el selector **Producción** en Mercado Pago y usa un comprador real. `/health` informa configuración y presencia de secretos, no su procedencia.

## Rutas principales

- `GET /health`: estado resumido del servicio.
- `POST /api/checkout/:producto`: crea una preferencia de Checkout Pro; en producción puede iniciar un checkout real, no lo uses como prueba técnica.
- `GET /api/orders/:externalReference/status`: consulta autorización de una orden.
- `POST /webhooks/mercadopago`: recibe notificaciones firmadas y confirma el estado del pago.
- `POST /api/formulario/enviar`: valida que la orden esté pagada y desbloqueada y envía el PDF a `contacto@impulsaideas.cl`.
- `POST /api/ebook/enviar`: valida la solicitud gratuita, envía el PDF del ebook al correo ingresado y notifica a `contacto@impulsaideas.cl` con nombre, correo y etapa de la idea.

El navegador llama a `/api/...` en el mismo origen. El dominio público debe servir tanto las páginas como el backend, o tener un proxy de `/api/*` hacia el backend. El formulario del ebook envía los datos del solicitante a Resend para entregar el ebook y, tras una entrega exitosa, genera un segundo correo interno de aviso a `contacto@impulsaideas.cl`.

Tras confirmar el pago, `/formulario.html` genera un PDF con el diseño visible del formulario y lo envía mediante la API HTTPS de Resend. El servidor revisa de nuevo el pago antes de aceptar el envío. Para que funcione, configura `RESEND_API_KEY` y `RESEND_FROM_EMAIL` en Render y verifica el dominio/remitente en Resend; hasta entonces, `/health` mostrará `email_configured: false` y el envío responderá que no está configurado. El usuario también podrá descargar una copia del PDF después del envío. Este flujo ya no envía el formulario por WhatsApp.

## Páginas incluidas

- `/` — portada.
- `/formulario.html` — formulario de planes, protegido por verificación backend.
- `/fondos-concursables/` y `/formulario-fondos.html` — landing y formulario de Fondos.
- `/impulsa-contenido/` y `/gracias-contenido.html` — landing y destino de Contenido.
- `/ebook/las-7-preguntas-antes-de-lanzar-tu-idea.pdf` — ebook.

Los kits de Contenido generan un cobro individual por checkout; no se configuraron suscripciones automáticas. El endpoint del ebook requiere que `RESEND_API_KEY` y `RESEND_FROM_EMAIL` estén configurados en Render y que Resend acepte el remitente.

## Publicación

Los cambios de esta copia son locales hasta que se suban al repositorio y Render despliegue la versión. Tras desplegar, valida `GET /health`: debe informar `mode: production`, `database_connected: true` y `payment_gate_mode: webhook_required`. No se ha creado una preferencia ni realizado un pago real para verificar el cambio.
