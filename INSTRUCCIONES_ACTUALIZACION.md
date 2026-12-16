# Impulsa Ideas — actualización del sitio

## Cambios incluidos

- Se reemplazó `index.html` por la versión recibida y se añadieron las landings de Fondos y Contenido, el PDF del ebook y las páginas nuevas.
- Los diez botones de compra crean una preferencia de Mercado Pago Checkout Pro en el backend. Los importes y nombres se determinan en el servidor.
- Fondos y Contenido esperan la confirmación del webhook antes de mostrar su formulario/página de agradecimiento. El formulario original de planes permanece protegido.
- El modo de Mercado Pago sigue en `sandbox` por defecto. No se cambió Render ni se publicaron cambios.
- Los kits de Contenido ejecutan un cobro único por cada checkout; no se crearon suscripciones automáticas.

## Variables de entorno

Configura en Render con valores propios, sin incluirlos en Git:

- `MP_ACCESS_TOKEN`: Access Token de prueba mientras `MP_ENVIRONMENT=sandbox`.
- `MP_ENVIRONMENT=sandbox` para validar el flujo de prueba.
- `FRONTEND_BASE_URL=https://impulsaideas.cl` (o el dominio HTTPS que sirva este backend).
- `MP_WEBHOOK_URL=https://impulsa-mp-backend.onrender.com/webhooks/mercadopago`.
- `MP_WEBHOOK_SECRET`: firma secreta del webhook configurado en Mercado Pago.
- `MONGODB_URI`: conexión de MongoDB Atlas.

El backend rechaza la creación de preferencias si la URL de retorno o la URL de notificación no usan HTTPS. Las páginas de retorno se crean con la dirección de `FRONTEND_BASE_URL`.
El código usa `https://impulsa-mp-backend.onrender.com/webhooks/mercadopago` como webhook predeterminado en modo producción. La plantilla mantiene `MP_ENVIRONMENT=sandbox`; definir la URL no activa cobros reales.

## Pendiente antes de publicar

- `FORM_ENDPOINT` de `formulario-fondos.html` sigue vacío; las respuestas aún no se envían al correo ni a un servicio externo.
- `EBOOK_FORM_ACTION` de `index.html` sigue vacío; el registro del ebook todavía no queda almacenado ni envía el PDF por correo automáticamente.
- Probar el webhook y los diez productos en sandbox con MongoDB y credenciales de prueba válidas.
- No cambiar a producción hasta cargar credenciales y secreto de webhook de producción en Render y hacer una prueba controlada.
