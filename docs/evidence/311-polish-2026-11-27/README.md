# Polish visual final del backoffice — 27/11/2026 (udesa-x#311)

Cada imagen muestra a la izquierda el **antes** (`main`) y a la derecha el **después** (esta rama). Las capturas son a 1366×768 con la API del Gateway mockeada, así se pueden forzar datos, vacío y error 500 sin tocar producción.

| Pantalla | Qué cambia |
|---|---|
| [Login](login.jpg) | Favicon y título de pestaña; aviso cuando la sesión venció. |
| [Inicio](dashboard.jpg) | Carga y error homogéneos con Reintentar. |
| [Usuarios](usuarios.jpg) y [con error](usuarios-error.jpg) | Banner de error en español con Reintentar alineado; foco visible. |
| [Denuncias vacías](reportes-vacio.jpg) | Estado vacío con el mismo estilo que el resto. |
| [Feedback](feedback.jpg) | Tabla y estados alineados con usuarios. |
| [Auditoría con error](auditoria-error.jpg) | Mensaje legible en lugar del texto crudo del backend. |
| [404](404.jpg) | Se muestra dentro del shell, con la navegación disponible. |
| [Sin permisos](sin-permisos.jpg) (nueva) | 403: «No tenés permisos para ver esta sección». |
