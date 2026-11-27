const DEFAULT_STATUS_MESSAGES: Record<number, string> = {
  400: 'Los datos enviados no son válidos. Revisá e intentá de nuevo.',
  401: 'Tu sesión expiró. Volvé a iniciar sesión.',
  403: 'No tenés permiso para esta acción.',
  404: 'No se encontró el recurso solicitado.',
  409: 'La acción no se puede completar porque el estado cambió. Actualizá e intentá de nuevo.',
  422: 'Los datos enviados no son válidos. Revisá e intentá de nuevo.',
  423: 'La cuenta está bloqueada temporalmente. Intentá más tarde.',
  429: 'Demasiados intentos en poco tiempo. Esperá unos minutos e intentá de nuevo.',
};

const SERVER_ERROR_MESSAGE = 'El servidor no está disponible en este momento. Intentá de nuevo en unos minutos.';
const FALLBACK_ERROR_MESSAGE = 'No se pudo completar la acción. Intentá de nuevo.';

const GENERIC_CLIENT_FALLBACKS = new Set([
  'No se pudo completar la acción',
  'No se pudo cargar el registro de auditoría',
  'No se pudo cargar la lista de administradores',
  'No se pudo crear el administrador',
  'No se pudo generar una nueva contraseña temporal',
  'No se pudo exportar',
]);

const TECHNICAL_PATTERNS: readonly RegExp[] = [
  /\[object\s+\w+\]/i,
  /\^.*\$|\\[dwsWDS]|\[[A-Za-z0-9_\\-]{2,}\]|\{\d+,\d*\}|\(\?:|\(\?=|\b(?:regex|regexp|pattern)\b/i,
  /\bat\s+[\w.$]+\s*\(|Traceback|File\s+"[^"]+",\s+line\s+\d+|Caused by:|Exception\b|\bSQLSTATE\b|\bHibernate\b|\bJDBC\b|\bPydantic\b|\bFastAPI\b|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|\b(?:TypeError|SyntaxError|ReferenceError|ValueError|KeyError)\b/i,
  /\b[A-Z]{2,}_[A-Z0-9_]{2,}\b/,
  /^[A-Z0-9_:-]{3,}$/,
  /^(?:HTTP\s*)?\d{3}\b/i,
];

const ENGLISH_TEXT_PATTERN =
  /\b(?:the|is|are|was|were|be|been|being|not|cannot|can't|couldn't|should|must|will|would|could|have|has|had|already|closed|found|invalid|expired|forbidden|unauthorized|denied|required|failed|failure|unavailable|internal|server|unprocessable|entity|missing|unknown|unexpected|occurred|wrong|please|try|again|bad\s+gateway|bad\s+request|too\s+many|permission|access\s+denied|not\s+found|not\s+allowed|value\s+error|field\s+required|input\s+should|at\s+least|at\s+most|character|characters|does\s+not|doesn't|user|account|report|conflict|method|timeout|timed\s+out|something\s+went|unable|duplicate|violation|constraint|element|request|requests|response|payload|empty|null|undefined|none|locked)\b/i;

const SPANISH_MARKER_PATTERN =
  /[áéíóúüñ¿¡]|\b(?:el|la|los|las|un|una|unos|unas|de|del|al|en|con|por|para|sin|sobre|ya|no|se|que|es|está|están|fue|fueron|son|puede|pueden|podés|tenés|hay|tu|su|este|esta|ese|esa|otro|otra|más|menos|muy|solo|sólo|como|entre|desde|hasta|pero|porque|ningún|ninguna|prohibido|prohibida|acceso|denegado|denegada|usuario|usuaria|cuenta|motivo|reintentá|intentá|volvé|existe|inválido|inválida|obligatorio|obligatoria|vencida|vencido|repetido|repetida|bloqueada|bloqueado|suspendida|suspendido|resuelto|resuelta|descartada|descartado|activo|activa|eliminado|eliminada|cerrada|cerrado)\b/i;

/** Devuelve el mensaje genérico en español correspondiente a un código HTTP. */
export function statusErrorMessage(status: number, notFoundMessage?: string): string {
  if (status === 404 && notFoundMessage) {
    return notFoundMessage;
  }
  if (status in DEFAULT_STATUS_MESSAGES) {
    return DEFAULT_STATUS_MESSAGES[status];
  }
  if (status >= 500) {
    return SERVER_ERROR_MESSAGE;
  }
  return FALLBACK_ERROR_MESSAGE;
}

const HANDLE_PATTERN = /@\S+/g;

function stripHandles(text: string): string {
  return text.replace(HANDLE_PATTERN, ' ');
}

function textForErrorChecks(text: string): string {
  // Las validaciones en español de Identity repiten el valor ingresado (o el
  // campo/parámetro) detrás de ": "; ese valor no debe contar para el idioma
  // ni para los patrones técnicos (por ejemplo un username @JUAN_PEREZ).
  const colonMatch = /:\s+/.exec(text);
  if (colonMatch && colonMatch.index > 0) {
    const prefix = stripHandles(text.slice(0, colonMatch.index));
    if (SPANISH_MARKER_PATTERN.test(prefix) && !ENGLISH_TEXT_PATTERN.test(prefix)) {
      return prefix;
    }
  }
  return stripHandles(text);
}

/**
 * Conserva mensajes legibles en español del backend y descarta textos crudos
 * en inglés, regex, stack traces, códigos internos o valores no textuales.
 */
export function extractSpanishMessage(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const text = raw.trim();
  if (!text || GENERIC_CLIENT_FALLBACKS.has(text)) {
    return null;
  }
  const checkText = textForErrorChecks(text);
  if (TECHNICAL_PATTERNS.some((pattern) => pattern.test(checkText))) {
    return null;
  }
  if (ENGLISH_TEXT_PATTERN.test(checkText)) {
    return null;
  }
  if (!SPANISH_MARKER_PATTERN.test(checkText)) {
    return null;
  }
  return text;
}

/** Normaliza cualquier error HTTP del backend a un mensaje legible en español. */
export function sanitizeApiErrorMessage(status: number, raw: unknown, notFoundMessage?: string): string {
  return extractSpanishMessage(raw) ?? statusErrorMessage(status, notFoundMessage);
}
