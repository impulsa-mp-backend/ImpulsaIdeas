# Impulsa Ideas — actualización de producción exclusiva

## Cambios locales incluidos

- El servidor exige APP_ENV=production, NODE_ENV=production y MP_ENVIRONMENT=production; rechaza sandbox/staging y el bypass de pruebas.
- El servicio de Mercado Pago no admite TEST- ni ofrece sandbox_init_point; solo devuelve y valida el init_point productivo HTTPS para Chile.
- El webhook registra live_mode y no actualiza ni desbloquea órdenes si el pago no es confirmado como real por la API (`live_mode === true`).
- Las plantillas `.env.example` y `.env.production.example` ya no contienen configuración de prueba y no llevan secretos reales.
- README, instrucciones de Render y guías anteriores se actualizaron para no recomendar pruebas en sandbox.

## Lo que aún debe hacer el propietario

1. Subir los cambios de esta carpeta al repositorio enlazado con Render.
2. Confirmar en Render que `APP_ENV`, `NODE_ENV` y `MP_ENVIRONMENT` valen `production`, y que `PAYMENT_GATE_TEST_BYPASS=false`.
3. Copiar a Render el token desde el selector **Producción** de la aplicación Mercado Pago. No compartirlo ni pegarlo en el repositorio. El prefijo APP_USR no demuestra su procedencia.
4. Mantener MongoDB y el secreto de webhook de producción, y verificar las URLs indicadas en `PRODUCCION_RENDER.md`.
5. Tras el despliegue, comprobar `GET /health`; no crear una preferencia en producción como prueba técnica.

El error “Una de las partes con la que intentas hacer el pago es de prueba” no puede corregirse únicamente editando código si Render conserva un token de prueba o el comprador usa una cuenta de prueba. Para un cobro real, vendedor/credenciales y comprador deben ser cuentas del ambiente real.

**Estado:** no se cambió Render ni Mercado Pago, no se hizo push/deploy y no se creó un pago o preferencia real. La cola persistente MongoDB sigue pospuesta.
