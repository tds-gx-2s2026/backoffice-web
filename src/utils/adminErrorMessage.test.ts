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

  it('conserva validaciones en español de Identity que repiten el valor ingresado o un @handle', () => {
    const invalidUsername =
      'El username debe comenzar con @, tener entre 4 y 15 caracteres y usar solo letras, números o guiones bajos: @user!';
    expect(sanitizeApiErrorMessage(400, invalidUsername)).toBe(invalidUsername);

    const invalidSpacedUsername =
      'El username debe comenzar con @, tener entre 4 y 15 caracteres y usar solo letras, números o guiones bajos: @not found';
    expect(sanitizeApiErrorMessage(400, invalidSpacedUsername)).toBe(invalidSpacedUsername);

    const invalidEmail = 'El formato del email no es válido: user@invalid';
    expect(sanitizeApiErrorMessage(400, invalidEmail)).toBe(invalidEmail);

    const disallowedDomain = 'El email debe pertenecer a un dominio autorizado: internal.udesa.edu.ar';
    expect(sanitizeApiErrorMessage(400, disallowedDomain)).toBe(disallowedDomain);

    const missingField = 'El campo obligatorio no puede estar vacío: account';
    expect(sanitizeApiErrorMessage(400, missingField)).toBe(missingField);

    const typeMismatch = 'Parámetro inválido: user';
    expect(sanitizeApiErrorMessage(400, typeMismatch)).toBe(typeMismatch);

    const handleInSentence = 'La cuenta @user ya está suspendida';
    expect(sanitizeApiErrorMessage(409, handleInSentence)).toBe(handleInSentence);
  });

  it('sigue descartando mensajes en inglés aunque incluyan campo o @handle', () => {
    expect(sanitizeApiErrorMessage(400, 'email: must not be blank')).toBe(
      'Los datos enviados no son válidos. Revisá e intentá de nuevo.',
    );
    expect(sanitizeApiErrorMessage(400, 'user: must not be null')).toBe(
      'Los datos enviados no son válidos. Revisá e intentá de nuevo.',
    );
    expect(sanitizeApiErrorMessage(404, 'User @ana not found')).toBe('No se encontró el recurso solicitado.');
    expect(sanitizeApiErrorMessage(404, '@el not found')).toBe('No se encontró el recurso solicitado.');
    expect(sanitizeApiErrorMessage(400, '@user')).toBe(
      'Los datos enviados no son válidos. Revisá e intentá de nuevo.',
    );
    expect(sanitizeApiErrorMessage(400, 'confirmNewPassword: Las contraseñas no coinciden')).toBe(
      'confirmNewPassword: Las contraseñas no coinciden',
    );
  });

  it('conserva @handles y emails con mayúsculas y guion bajo, pero sigue descartando códigos internos reales', () => {
    const upperHandleConflict = 'El username ya está registrado: @JUAN_PEREZ';
    expect(sanitizeApiErrorMessage(409, upperHandleConflict)).toBe(upperHandleConflict);

    const upperEmailConflict = 'El email ya está registrado: JUAN_PEREZ@udesa.edu.ar';
    expect(sanitizeApiErrorMessage(409, upperEmailConflict)).toBe(upperEmailConflict);

    const upperHandleInSentence = 'La cuenta @JUAN_PEREZ ya está suspendida';
    expect(sanitizeApiErrorMessage(409, upperHandleInSentence)).toBe(upperHandleInSentence);

    expect(sanitizeApiErrorMessage(409, 'ERR_USERNAME_CONFLICT')).toBe(
      'La acción no se puede completar porque el estado cambió. Actualizá e intentá de nuevo.',
    );
    expect(sanitizeApiErrorMessage(409, 'ERR_CONFLICT: El usuario ya existe')).toBe(
      'La acción no se puede completar porque el estado cambió. Actualizá e intentá de nuevo.',
    );
    expect(sanitizeApiErrorMessage(500, 'El error fue ERR_INTERNAL_SERVER')).toBe(
      'El servidor no está disponible en este momento. Intentá de nuevo en unos minutos.',
    );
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
