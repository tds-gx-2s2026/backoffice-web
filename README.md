# Backoffice Web

Frontend del backoffice de administradores/moderadores (React + Vite + TypeScript).
Cubre la parte FRONT de [E.5 H2] Inicio de sesión como Administrador
([#158](https://github.com/tds-gx-2s2026/udesa-x/issues/158)): login,
navegación según rol y logout.

## Cómo levantarlo localmente

```bash
npm install
cp .env.example .env   # VITE_GATEWAY_URL = entrada pública del Gateway
npm run dev
```

Requiere el **API Gateway** corriendo (`udesa-x/api-gateway`, puerto 8088 por
defecto) y, detrás suyo, `identity-service` (ver sus propios READMEs). El login
queda en `/login`.

Dos pasos que hay que hacer una vez o el ingreso falla:

- **Habilitar el origen del Backoffice en el Gateway**: `CORS_ORIGINS=http://localhost:8082`
  en el `.env` del Gateway. El Gateway rechaza *todo* origen que no esté en esa
  lista, así que sin esto el login falla como si el servidor estuviera caído.
- **Reiniciar Vite** al tocar cualquier variable `VITE_*`: se inlinean en el
  bundle en build time, no se leen en runtime.

## Testing

```bash
npm run test    # vitest (unit + component)
npx tsc -b      # type-check
npm run lint    # oxlint
```

## Decisiones de esta historia

- **Sesión en memoria, no en `localStorage`**: el access/refresh token viven
  solo en el estado de React (`AuthContext`). Se pierden al recargar la
  página, pero evita exponerlos a robo vía XSS. `POST /auth/refresh` no setea
  cookies `httpOnly` (no fue pedido en ningún CA), así que no hay una opción
  más segura disponible hoy sin cambiar el backend.
- **Rol leído decodificando el JWT en el cliente** (`src/auth/jwt.ts`), sin
  verificar la firma: es solo para decidir qué mostrar en la navegación. La
  autorización real la sigue haciendo el backend en cada request.
- **Navegación por rol**: implementación mínima a modo de ejemplo (un ítem de
  nav solo visible para `SUPERADMIN`), ya que las pantallas de moderación/
  administración todavía no están especificadas en otras historias.

## Exportar usuarios (#57/#170)

En el dashboard, un `SUPERADMIN` ve la sección **Exportar usuarios**: filtra por email
o handle (texto parcial) y por estado (activos, suspendidos o ambos) y descarga
`usuarios.csv`. Las cuentas eliminadas nunca se incluyen.

- La sección no se muestra a `MODERATOR` (CA.2). La autorización real la hacen el
  Gateway e Identity: si el rol cambió después del login, el `403` se explica en
  pantalla.
- La descarga pasa por `fetch` con el Bearer en memoria y se guarda con un
  `Blob`: un link directo no podría mandar el token.
- Contrato: `GET <base>/api/identity/admin/users/export?q=&status=`
  (identity-service#50 y udesa-x#230).

## Gateway (#202)

Todo el tráfico sale por una sola base: el Gateway expone su contrato bajo
`/api` y el Backoffice le agrega `/identity` una única vez, así que el login
administrativo termina en `POST <base>/api/identity/auth/admin/login`.

- **`VITE_GATEWAY_URL`** es la entrada pública y tiene que terminar en `/api`
  (`http://localhost:8088/api` en local, el origen público del entorno en un
  deploy). Tiene prioridad sobre `VITE_API_BASE_URL`.
- **No hay default.** Si no está configurada ninguna de las dos variables, el
  build falla. Es a propósito: un bundle sin configurar no debe elegir por su
  cuenta pegarle directo a Identity y saltearse el Gateway.
- **Una base inválida se rechaza**, no se cae al modo directo. La validación
  corre en build time (`vite.config.ts`, con lo cual también en CI) y otra vez
  en runtime como red de seguridad.
- **`VITE_API_BASE_URL` sigue existiendo como opción explícita** para pegarle
  directo a `identity-service` en desarrollo: hay que quitar
  `VITE_GATEWAY_URL` y configurarla a mano.
- **CORS**: habilitar el origen del Backoffice (`http://localhost:8082` en
  local) en `CORS_ORIGINS` del Gateway.
- **Nunca** poner `JWT_SECRET` ni `INTERNAL_API_KEY` en variables `VITE_*`:
  todo lo que lleve ese prefijo viaja en el bundle.
