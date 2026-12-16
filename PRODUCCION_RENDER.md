# Mercado Pago — producción exclusiva en Render

**Estado de esta copia:** código actualizado localmente para aceptar únicamente producción. No se subió a GitHub, no se desplegó, ni se modificaron las variables de Render o Mercado Pago. No se crearon preferencias ni pagos reales.

## Variables del servicio productivo

En Render → servicio `prod-impulsa-ideas` → **Environment**, configura:

```text
APP_ENV=production
NODE_ENV=production
MP_ENVIRONMENT=production
MP_ACCESS_TOKEN=<token copiado desde el selector Producción de Mercado Pago>
MP_WEBHOOK_SECRET=<secreto del webhook de producción>
MONGODB_URI=<URI de MongoDB Atlas de producción>
FRONTEND_BASE_URL=https://prod-impulsa-ideas.onrender.com
MP_WEBHOOK_URL=https://prod-impulsa-ideas.onrender.com/webhooks/mercadopago
PAYMENT_GATE_TEST_BYPASS=false
MP_DIAGNOSTICS=false
```

No pegues aquí ni en GitHub tus secretos. El código exige ambos marcadores de entorno `production`, rechaza sandbox/staging y no admite `PAYMENT_GATE_TEST_BYPASS`. `FRONTEND_BASE_URL` es solo el origen, sin `/formulario.html` ni barra final.

## Qué se cambió en el código local

- El backend ya no tiene rama ni fallback de sandbox: crea la preferencia y selecciona únicamente `data.init_point`.
- La URL de Checkout se valida como HTTPS y host productivo `www.mercadopago.cl`; cualquier URL ausente, sandbox u otro host se rechaza.
- El webhook consulta el pago con la API y solo procesa/desbloquea si Mercado Pago devuelve `live_mode: true`.
- El estado de la orden solo se autoriza como pagado/desbloqueado; se eliminó el bypass de pruebas.

## La causa del mensaje de participantes mezclados

El mensaje “Una de las partes con la que intentas hacer el pago es de prueba” significa que se está mezclando una cuenta/credencial de prueba con una real. El modo del backend por sí solo no cambia el secreto privado ya guardado en Render. Copia el Access Token desde **Producción** en la misma aplicación de Mercado Pago y úsalo con un comprador real; no uses usuario ni tarjeta de prueba. Un token de prueba también puede comenzar con `APP_USR`, así que el prefijo no demuestra su origen. No compartas el token conmigo ni lo agregues a archivos versionados.

## Despliegue y comprobación segura

1. Sube estos cambios al repositorio que Render despliega y espera el deploy del servicio `prod-impulsa-ideas`.
2. Confirma en Render las variables de arriba y reemplaza `MP_ACCESS_TOKEN` por el copiado desde el selector **Producción**.
3. Confirma que el webhook registrado en Mercado Pago usa exactamente `https://prod-impulsa-ideas.onrender.com/webhooks/mercadopago` y que su secreto corresponde a esa configuración.
4. Abre `https://prod-impulsa-ideas.onrender.com/health`. Debe mostrar `mode: production`, `database_connected: true` y `payment_gate_mode: webhook_required`. Esto confirma el modo/presencia de configuración, **no** el origen del token.
5. No llames a `POST /api/checkout/*` como prueba técnica: crea una preferencia productiva y podría conducir a un cobro real. Genera un checkout nuevo después de reemplazar credenciales; las preferencias anteriores no se convierten a producción.

## Referencias oficiales

- [Credenciales de Mercado Pago](https://www.mercadopago.com/developers/es/docs/subscriptions/additional-content/your-integrations/credentials)
- [Error de usuarios de prueba y reales](https://www.mercadopago.com.co/developers/es/docs/checkout-api-payments/error-messages/card-token-creation-errors)
- [Respuesta de pago y campo `live_mode`](https://www.mercadopago.com.mx/developers/en/docs/resources/localization/crossborder-integration)

El webhook conserva los reintentos en memoria; la cola persistente en MongoDB no está implementada, tal como se decidió anteriormente.
