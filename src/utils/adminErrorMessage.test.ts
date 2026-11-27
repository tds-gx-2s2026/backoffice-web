import { describe, expect, it, vi } from 'vitest';
import { AdminApiError } from '../api/apiError';
import { GatewayConfigError } from '../api/authClient';
import { adminErrorMessage, isRetryableError } from './adminErrorMessage';
import { sanitizeApiErrorMessage } from './readableApiError';

describe('adminErrorMessage', () => {
  it('conserva mensajes legibles en español enviados por el backend', () => {
    expect(adminErrorMessage(new AdminApiError(400, 'Búsqueda de usuarios inválida'))).toBe(
      'Búsqueda de usuarios inválida',
    );
    expect(adminErrorMessage(new AdminApiError(409, 'Ya existe una cuenta con ese email'))).toBe(
      'Ya existe una cuenta con ese email',
    );
    expect(adminErrorMessage(new AdminApiError(503, 'Servicio de identidad no disponible'))).toBe(
      'Servicio de identidad no disponible',
    );
    expect(adminErrorMessage(new AdminApiError(403, 'No podés actuar sobre esta cuenta'))).toBe(
      'No tenés permiso para esta acción. No podés actuar sobre esta cuenta',
    );
  });

  it('nunca expone texto crudo en inglés y lo traduce según el status', () => {
    expect(adminErrorMessage(new AdminApiError(400, 'Invalid request payload'))).toBe(
      'Los datos enviados no son válidos. Revisá e intentá de nuevo.',
    );
    expect(adminErrorMessage(new AdminApiError(403, 'Forbidden'))).toBe(
      'No tenés permiso para esta acción.',
    );
    expect(adminErrorMessage(new AdminApiError(409, 'Report already closed'))).toBe(
      'La acción no se puede completar porque el estado cambió. Actualizá e intentá de nuevo.',
    );
    expect(adminErrorMessage(new AdminApiError(422, 'Input should be a valid string'))).toBe(
      'Los datos enviados no son válidos. Revisá e intentá de nuevo.',
    );
    expect(adminErrorMessage(new AdminApiError(429, 'Too many requests'))).toBe(
      'Demasiados intentos en poco tiempo. Esperá unos minutos e intentá de nuevo.',
    );
    expect(adminErrorMessage(new AdminApiError(500, 'Internal Server Error'))).toBe(
      'El servidor no está disponible en este momento. Intentá de nuevo en unos minutos.',
    );
  });

  it('oculta regex, detalles técnicos de 422, stack traces y códigos internos', () => {
    expect(adminErrorMessage(new AdminApiError(400, 'El campo debe cumplir ^[A-Za-z0-9_]{3,14}$'))).toBe(
      'Los datos enviados no son válidos. Revisá e intentá de nuevo.',
    );
    expect(adminErrorMessage(new AdminApiError(422, '[object Object]'))).toBe(
      'Los datos enviados no son válidos. Revisá e intentá de nuevo.',
    );
    expect(
      adminErrorMessage(
        new AdminApiError(500, 'NullPointerException at com.udesa.AdminService.suspend(AdminService.java:42)'),
      ),
    ).toBe('El servidor no está disponible en este momento. Intentá de nuevo en unos minutos.');
    expect(adminErrorMessage(new AdminApiError(500, 'Traceback (most recent call last): File "app.py", line 12'))).toBe(
      'El servidor no está disponible en este momento. Intentá de nuevo en unos minutos.',
    );
    expect(adminErrorMessage(new AdminApiError(500, 'ERR_DATABASE_TIMEOUT'))).toBe(
      'El servidor no está disponible en este momento. Intentá de nuevo en unos minutos.',
    );
    expect(adminErrorMessage(new AdminApiError(403, 'No se pudo completar la acción'))).toBe(
      'No tenés permiso para esta acción.',
    );
  });

  it('maneja 401, 404, errores de configuración del Gateway y fallas de red', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(adminErrorMessage(new AdminApiError(401, 'Invalid token'))).toBe(
      'Tu sesión expiró. Volvé a iniciar sesión.',
    );
    expect(adminErrorMessage(new AdminApiError(404, 'Not found'), 'El caso ya no existe.')).toBe(
      'El caso ya no existe.',
    );
    expect(adminErrorMessage(new GatewayConfigError('bad config'))).toMatch(/mal configurado/i);
    expect(adminErrorMessage(new TypeError('Failed to fetch'))).toBe(
      'No se pudo conectar con el servidor. Intentá de nuevo.',
    );

    consoleError.mockRestore();
  });

  it('sanitizeApiErrorMessage descarta arrays u objetos de FastAPI 422 y textos vacíos o desconocidos', () => {
    expect(
      sanitizeApiErrorMessage(422, [{ type: 'value_error', loc: ['body', 'reason'], msg: 'Field required' }]),
    ).toBe('Los datos enviados no son válidos. Revisá e intentá de nuevo.');
    expect(sanitizeApiErrorMessage(404, 'Not found', 'Cuenta inexistente.')).toBe('Cuenta inexistente.');
    expect(sanitizeApiErrorMessage(400, '   ')).toBe(
      'Los datos enviados no son válidos. Revisá e intentá de nuevo.',
    );
    expect(sanitizeApiErrorMessage(400, 'Blabla xyz')).toBe(
      'Los datos enviados no son válidos. Revisá e intentá de nuevo.',
    );
    expect(sanitizeApiErrorMessage(423, null)).toBe('La cuenta está bloqueada temporalmente. Intentá más tarde.');
    expect(sanitizeApiErrorMessage(418, undefined)).toBe('No se pudo completar la acción. Intentá de nuevo.');
  });
});

describe('isRetryableError', () => {
  it('no permite reintentar en 401, 403 ni errores de configuración', () => {
    expect(isRetryableError(new AdminApiError(401, 'x'))).toBe(false);
    expect(isRetryableError(new AdminApiError(403, 'x'))).toBe(false);
    expect(isRetryableError(new GatewayConfigError('x'))).toBe(false);
  });

  it('permite reintentar en fallas transitorias de red o 5xx', () => {
    expect(isRetryableError(new AdminApiError(503, 'x'))).toBe(true);
    expect(isRetryableError(new TypeError('Failed to fetch'))).toBe(true);
  });
});
