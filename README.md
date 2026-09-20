# Backoffice Web

Frontend del backoffice de administradores/moderadores (React + Vite + TypeScript).
Cubre la parte FRONT de [E.5 H2] Inicio de sesión como Administrador
([#158](https://github.com/tds-gx-2s2026/udesa-x/issues/158)): login,
navegación según rol y logout.

## Cómo levantarlo localmente

```bash
npm install
cp .env.example .env   # ajustá VITE_API_BASE_URL si identity-service corre en otro puerto
npm run dev
```

Requiere `identity-service` corriendo (ver su propio README) y expone el login
en `/login`. Como #202 (API Gateway) todavía no está resuelto, el frontend le
pega directo a `identity-service` — cuando el Gateway exista, alcanza con
cambiar `VITE_API_BASE_URL`.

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
