# Backoffice Web

[![Cobertura de lines](https://github.com/tds-gx-2s2026/backoffice-web/raw/badges/coverage.svg)](https://github.com/tds-gx-2s2026/backoffice-web/actions/workflows/ci.yml)

Frontend del backoffice de administradores y moderadores (React + Vite + TypeScript):
login con navegación según rol ([#158](https://github.com/tds-gx-2s2026/udesa-x/issues/158)),
búsqueda y detalle de usuarios, bloqueo, denuncias, auditoría, exportación a CSV, feedback
y alta de administradores. Cada pantalla tiene su sección abajo.

Las reglas para trabajar en el repo están en [AGENTS.md](AGENTS.md).

## Pantalla Usuarios

`/usuarios` es el buscador de cuentas de
[E.5 H4](https://github.com/tds-gx-2s2026/udesa-x/issues/53) (#161), para
`MODERATOR` y `SUPERADMIN`. Busca en forma parcial por email o handle, o
exacta por ID (sin texto lista todo), muestra los resultados en páginas de 20
con fecha de registro y última conexión
([E.5 H9](https://github.com/tds-gx-2s2026/udesa-x/issues/58): fecha y hora del
último login; "Nunca" si la cuenta no inició sesión, o "—" si Identity no manda
el dato) y, al elegir una
cuenta, abre su detalle: estado, fecha de registro, seguidores y posts. Si
social o post no responden, ese contador dice "No disponible". Desde el
detalle se bloquea o reactiva la cuenta (#54). Contrato y decisiones en la
[spec de #53](https://github.com/tds-gx-2s2026/udesa-x/blob/main/docs/specs/53-buscador-de-usuarios.md).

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
npm run test           # vitest (unit + component)
npm run test:coverage  # lo mismo + gate de cobertura del 85%
npx tsc -b             # type-check
npm run lint           # oxlint
```

### Cobertura y CI

`npm run test:coverage` mide la cobertura de `src` con Vitest (v8), sin los tests,
su soporte ni `main.tsx`, y falla por debajo del **85%** en statements, branches,
functions o lines (`vite.config.ts`). El workflow `.github/workflows/ci.yml` corre
ese mismo comando en cada Pull Request y en cada push a `main`.

El badge del principio de este README muestra el porcentaje de lines de `main`:
el mismo número que el gate acaba de controlar. Lo publica el job
`Coverage badge` en la rama `badges` en cada push a `main` que pasa el gate, con
`GITHUB_TOKEN` y permiso de escritura sólo en ese job. Los PRs no lo actualizan
(udesa-x#220). El script que lo publica tiene tests
(`.github/scripts/coverage-badge.test.sh`) que corren en cada PR.

### E2E del golden path (udesa-x#205)

`e2e/golden-path.e2e.ts` abre un Chromium real con Playwright contra el entorno
desplegado (por defecto `https://tds-group-2.tds-linar.udesa.edu.ar`) y recorre:

1. Sin sesión, `/` y `/administradores` mandan al login.
2. Un usuario común (rol `USER`) recibe 403 y no entra.
3. Un SUPERADMIN entra, ve su rol, abre la gestión de administradores (lectura
   real contra Identity), descarga el CSV de usuarios y verifica sus columnas,
   cierra sesión y comprueba que el token anterior ya no sirve (401).

`e2e/admin-block.e2e.ts` cubre el bloqueo por admin (udesa-x#54): una cuenta
víctima abre sesión, un admin la encuentra con el buscador de `/usuarios`,
comprueba que su última conexión refleja ese login
(udesa-x#58), que el detalle muestra fecha de registro, seguidores y posts
(udesa-x#53), la bloquea con motivo, y se
verifica que su access token pasa a 401, que el refresh y un login nuevo
responden 403, y que la cuenta se puede reactivar. Usa una cuenta `USER`
dedicada (`E2E_VICTIM_*`, con el email verificado) y la deja activa antes y
después de correr.

`e2e/user-reports.e2e.ts` cubre la gestión de denuncias (udesa-x#56): un usuario
denuncia a otro por API, un admin resuelve el caso desde `/denuncias` y se
verifica que ya no figura entre los pendientes. Usa dos cuentas `USER`
dedicadas, con el email verificado: `E2E_REPORTER_IDENTIFIER/PASSWORD` (denuncia)
y `E2E_REPORTED_IDENTIFIER/PASSWORD` (es denunciada). Una misma pareja sólo puede
denunciar una vez cada 24 h: si ya lo hizo, el test se saltea y hay que volver a
correrlo al día siguiente. También se saltea si falta alguna variable.

`e2e/feedback-inbox.e2e.ts` cubre la bandeja de feedback (udesa-x#61): la
cuenta `E2E_USER_*` manda un reporte por API (`POST /api/identity/users/me/feedback`,
#16) con un texto único y el admin, desde `/feedback`, lo marca como leído
(sigue en la bandeja) y como resuelto (sale de la bandeja y aparece en
"Resueltos"). Cada corrida deja un reporte resuelto en la base, porque el
feedback no se borra. #16 admite dos reportes por hora por cuenta: si ya se
usaron, el test se saltea.

`e2e/audit-log.e2e.ts` cubre el log de auditoría (udesa-x#55): el admin
bloquea y reactiva por API a la cuenta víctima con un motivo único, y se
verifica en `/auditoria` que las dos filas más recientes son esa reactivación y
ese bloqueo, con el motivo y el email del admin. Acá `E2E_ADMIN_*` tiene que
ser `SUPERADMIN`. Deja la cuenta víctima activa antes y después de correr, pero
cada corrida suma dos registros al log, que es inmutable. Si otro admin actúa
en el entorno mientras corre, sus registros pueden quedar arriba y el test
falla: alcanza con repetirlo.

El golden path sólo lee datos: no crea ni modifica cuentas, así que se puede
repetir sin limpieza. Las credenciales llegan por variables de entorno y **nunca se
commitean**; un escenario sin sus variables se saltea en vez de fallar.

```bash
npx playwright install chromium   # una sola vez
E2E_ADMIN_IDENTIFIER=... E2E_ADMIN_PASSWORD=... \
E2E_USER_IDENTIFIER=... E2E_USER_PASSWORD=... \
E2E_VICTIM_IDENTIFIER=... E2E_VICTIM_PASSWORD=... \
E2E_REPORTER_IDENTIFIER=... E2E_REPORTER_PASSWORD=... \
E2E_REPORTED_IDENTIFIER=... E2E_REPORTED_PASSWORD=... \
npm run e2e
# Otro entorno: E2E_BASE_URL=http://localhost:8082 npm run e2e
```

**Cuándo se corre:** a mano antes de cada release o demo, contra la versión
desplegada (`/version.txt` dice el commit). No corre en cada PR (#185): depende
del entorno y de cuentas reales. Ante un fallo, Playwright guarda trace,
screenshot y video en `test-results/` y un reporte en `playwright-report/`
(`npx playwright show-report`).

## Decisiones de esta historia

- **Sesión en memoria, no en `localStorage`**: el access/refresh token viven
  solo en el estado de React (`AuthContext`). Se pierden al recargar la
  página, pero evita exponerlos a robo vía XSS. `POST /auth/refresh` no setea
  cookies `httpOnly` (no fue pedido en ningún CA), así que no hay una opción
  más segura disponible hoy sin cambiar el backend.
- **Rol leído decodificando el JWT en el cliente** (`src/auth/jwt.ts`), sin
  verificar la firma: es solo para decidir qué mostrar en la navegación. La
  autorización real la sigue haciendo el backend en cada request.
- **Renovación automática de la sesión**: un minuto antes de que venza el
  access token (con tokens de 60 s o menos, a la mitad de su vida; nunca antes
  de 5 s, y cada 60 s si el backend no manda un `expiresIn` válido, para no
  entrar en loop) se pide un par nuevo a `POST /auth/refresh` (el backend rota el
  refresh token, así que hay un solo pedido en vuelo a la vez). Si el servidor
  lo rechaza (401/400 → "expirada", 403 → "suspendida") la sesión termina y el
  login avisa el motivo; sin red o con un 5xx la sesión se conserva y se
  reintenta en 30 s. Las pantallas nuevas deben pedir datos con `authFetch`
  (de `useAuth`), que ante un 401 renueva una vez y reintenta una vez.
- **Navegación por rol**: `/usuarios` (bloqueo de usuarios) y `/denuncias`
  están disponibles para cualquier sesión de administrador, y `/administradores`
  y `/auditoria` solo para `SUPERADMIN`, tanto en la navegación como en la ruta
  (`ProtectedRoute`). El backend vuelve a validar el rol en cada pedido.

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

## Bloqueo de usuarios (#54/#165)

En el dashboard, `MODERATOR` y `SUPERADMIN` ven el acceso a **Bloqueo de usuarios**
(`/usuarios`):

1. **Búsqueda exacta** por ID, email o handle. No es el buscador de #53.
2. **Bloquear** con motivo obligatorio (CA.1): el botón queda deshabilitado
   mientras el motivo esté vacío o sea solo espacios, con el mismo máximo de 500
   caracteres que el backend. Pide confirmación antes de enviar.
3. **Reactivar** una cuenta bloqueada, también con confirmación.

- **La matriz de permisos no se replica en el cliente.** Quién puede actuar
  sobre quién lo decide Identity (#162); la pantalla muestra el `403` con el
  motivo que devuelve el backend. Así no hay dos lugares que mantener.
- **Los textos libres se decodifican al mostrarlos.** Identity guarda motivo y
  nombre con las entidades HTML escapadas; React ya escapa al renderizar, así
  que sin decodificar se vería `&amp;` literal.
- Contrato: `GET <base>/api/identity/admin/users/lookup?q=` y
  `POST <base>/api/identity/admin/users/{id}/suspend|reactivate`
  (identity-service#48 y udesa-x#227).

## Denuncias (#56/#166)

`MODERATOR` y `SUPERADMIN` ven **Denuncias** (`/denuncias`) en la navegación. La
pantalla lista los **casos**: cada cuenta denunciada con sus denuncias pendientes,
ordenados por cantidad de denunciantes distintos y de a 20 por página
("Anterior / Siguiente"). Cada caso muestra el handle y el nombre, el estado de la
cuenta ("En revisión" si llegó al umbral de #133), cuántos denunciantes tiene, el
desglose de motivos y la fecha de la última denuncia. Spec:
`udesa-x/docs/specs/56-gestion-de-denuncias.md`.

1. **Ver denuncias** expande el caso: cada denuncia con su denunciante, motivo y
   fecha, y **Descartar denuncia** para las infundadas (no toca la cuenta).
2. **Resolver caso** cierra todas las denuncias pendientes, con confirmación. Si
   la cuenta estaba en revisión, Social le pide a Identity que la reactive.
3. **Suspender cuenta** abre la confirmación con motivo obligatorio (máx. 500),
   precargado con los motivos del caso. Suspende en Identity y después resuelve
   el caso; si la suspensión falla, el caso queda abierto.

- **Los usuarios se hidratan desde Identity** con `lookup` (el de `/usuarios`):
  los denunciados al cargar la página y los denunciantes recién al expandir. Si
  una cuenta no se puede traer, el caso muestra el id y "Cuenta no disponible", y
  se puede descartar o resolver igual.
- **Lo que se oculta no es autorización.** Los casos contra el admin logueado se
  muestran sin acciones, y "Suspender cuenta" solo aparece donde Identity lo
  permitiría (`MODERATOR` sobre `USER`; `SUPERADMIN` sobre `USER` y `MODERATOR`,
  `src/utils/canSuspend.ts`). Social e Identity vuelven a validar y su `403` se
  muestra en pantalla.
- **Necesita las rutas de social en el Gateway**: `GET <base>/api/social/admin/reports/cases?page=`,
  `POST <base>/api/social/admin/reports/{id}/dismiss` y
  `POST <base>/api/social/admin/reports/cases/{userId}/resolve`. Sin ellas la
  pantalla muestra el error del Gateway.

## Feedback y reportes de error (#61/#178)

`MODERATOR` y `SUPERADMIN` ven **Feedback** (`/feedback`) en la navegación. La
pantalla es la bandeja de los reportes que los usuarios mandan desde Ajustes en
la app (#16, guardados en identity-service), del más nuevo al más viejo y de a
20 por página. Cada reporte muestra el estado, el texto, el usuario (handle e
ID), el dispositivo (iOS/Android y versión de la app, la metadata que define
#16) y la fecha de envío.

1. **Marcar como leído** pasa un reporte `Nuevo` a `Leído`: sigue en la bandeja,
   sin el borde de "nuevo".
2. **Marcar como resuelto** lo saca de la bandeja principal. No se borra: se
   consulta en el filtro **Resueltos** (o **Todos**). Un resuelto no se reabre.

- **Identity ya devuelve el autor** (handle y estado de la cuenta), así que no
  hay lookups extra. Si la cuenta se bloqueó o se eliminó el reporte se
  conserva (CA.3) y muestra el estado; de una cuenta eliminada solo queda el ID.
- Si otro administrador ya lo resolvió, Identity responde `409`: la pantalla
  avisa y recarga.
- Si se cambia de filtro o página mientras se marca/resuelve un reporte, al
  terminar se recarga la selección vigente. La respuesta de la acción anterior
  no puede mezclar un resuelto dentro de la bandeja ni restaurar una lista vieja.
- **Necesita las rutas del Gateway** `GET <base>/api/identity/admin/feedback?status=OPEN|RESOLVED|ALL&page=`,
  `POST <base>/api/identity/admin/feedback/{id}/read` y
  `POST <base>/api/identity/admin/feedback/{id}/resolve`.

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

## Creación de administradores (#50)

Contrato y decisiones en la spec de identity-service
(`docs/specs/50-creacion-de-administradores.md`).

- **`/administradores`** (solo `SUPERADMIN`, link desde el inicio): alta de
  moderadores y superadmins, y listado con el estado de cada uno. Al crear un
  admin o regenerar su contraseña, la temporal se muestra **una sola vez** para
  copiarla y pasársela. Vence a las 24 h; si venció, el botón "Generar nueva
  contraseña" emite otra.
- **Primer ingreso**: con la contraseña temporal, el login responde
  `PASSWORD_CHANGE_REQUIRED` y la misma pantalla pide la contraseña nueva. Al
  guardarla (`POST /auth/admin/first-password`) el admin queda logueado.
- El rol se chequea en el front solo para la navegación: el Gateway y Identity
  vuelven a validar que el actor sea `SUPERADMIN`.

## Auditoría (#55/#167)

Contrato y decisiones en la spec de identity-service
(`docs/specs/55-logs-de-auditoria.md`).

- **`/auditoria`** (solo `SUPERADMIN`, link "Auditoría" en la navegación): las
  acciones administrativas registradas (bloqueo, reactivación, alta de
  administrador, nueva contraseña temporal y exportación), de la más reciente a
  la más antigua, en páginas de 20 con "Anterior" y "Siguiente". Cada fila
  muestra fecha y hora local, email del admin, acción, cuenta afectada (handle
  actual si la cuenta sigue existiendo, más su ID) y detalle.
- **Solo lectura**: la pantalla no ofrece ninguna acción sobre los registros.
  El Gateway publica solo el `GET` e Identity rechaza cualquier cambio en la
  tabla.
- Un código de acción que el Backoffice todavía no conoce se muestra tal cual,
  así una acción nueva no rompe la pantalla.
- El motivo de un bloqueo llega con las entidades HTML escapadas y se decodifica
  para mostrarlo como texto, igual que en Bloqueo de usuarios. El detalle de las
  demás acciones se muestra tal cual llega.
- Si falla la carga de una página, se muestra el error sin los datos de la
  página anterior y "Reintentar" vuelve a pedir la página que falló. No se
  ofrece con `401`, `403` ni con el Gateway mal configurado, donde reintentar no
  lo resuelve.
- Contrato: `GET <base>/api/identity/admin/audit-logs?page=N` (udesa-x#168).

## Deploy (#219)

Cada merge a `main` de este repo, una vez que CI pasa, construye el bundle y lo
sube a S3 detrás de CloudFront (`.github/workflows/deploy.yml`). Si CI falla, no
se despliega. Rollback: Actions → Deploy → Run
workflow con el SHA completo del commit a redesplegar.

- **El bucket `tds-group-2-frontend` es exclusivo del Backoffice.** El deploy
  usa `aws s3 sync --delete`, así que **cualquier archivo que no sea parte del
  build se borra en el próximo deploy**. No guardar nada más ahí: las imágenes
  de usuarios y posts van a `tds-group-2-assets`.
- La versión publicada se puede ver en `<url pública>/version.txt`.
