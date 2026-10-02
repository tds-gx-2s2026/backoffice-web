import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  GatewayConfigError,
  SessionRefreshError,
  adminLogin,
  changeTemporaryPassword,
  logout as apiLogout,
  refreshTokens,
  type TokenPair,
} from '../api/authClient';
import { InvalidAccessTokenError, decodeAccessToken } from './jwt';
import { refreshDelayMs } from './refreshDelay';
import { AuthContext, type Session, type SessionEndReason } from './useAuth';

/** Sin red no se pierde la sesión: se vuelve a intentar más tarde. */
const RETRY_AFTER_FAILURE_MS = 30_000;

/**
 * 401/403 (y 400 por refresh token vacío) son el servidor diciendo que la
 * sesión no sirve más. Un 5xx no: se trata como una falla transitoria.
 */
function endsSession(error: SessionRefreshError): boolean {
  return [400, 401, 403].includes(error.status);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [endReason, setEndReason] = useState<SessionEndReason | null>(null);
  // Los refs reflejan el estado sin esperar a un render: refresh y authFetch
  // los leen desde callbacks asíncronos donde el state del closure ya es viejo.
  const sessionRef = useRef<Session | null>(null);
  const refreshAtRef = useRef(0);
  const refreshingRef = useRef<Promise<Session | null> | null>(null);

  const apply = useCallback((pair: TokenPair): Session => {
    const next: Session = {
      accessToken: pair.accessToken,
      refreshToken: pair.refreshToken,
      claims: decodeAccessToken(pair.accessToken),
    };
    sessionRef.current = next;
    refreshAtRef.current = Date.now() + refreshDelayMs(pair.expiresIn);
    setSession(next);
    return next;
  }, []);

  const end = useCallback((reason: SessionEndReason | null) => {
    sessionRef.current = null;
    setSession(null);
    setEndReason(reason);
  }, []);

  // Un solo refresh en vuelo: el backend rota el refresh token, así que un
  // segundo pedido concurrente presentaría uno ya revocado y cortaría la sesión.
  const refresh = useCallback((): Promise<Session | null> => {
    if (refreshingRef.current) {
      return refreshingRef.current;
    }
    const current = sessionRef.current;
    if (!current) {
      return Promise.resolve(null);
    }
    const attempt = (async () => {
      try {
        const pair = await refreshTokens(current.refreshToken);
        // Si en el medio hubo logout (u otro login), el par nuevo no se aplica.
        if (sessionRef.current !== current) {
          return sessionRef.current;
        }
        return apply(pair);
      } catch (caught) {
        if (sessionRef.current !== current) {
          return sessionRef.current;
        }
        if (caught instanceof SessionRefreshError && endsSession(caught)) {
          end(caught.status === 403 ? 'suspended' : 'expired');
          return null;
        }
        if (caught instanceof InvalidAccessTokenError) {
          end('expired');
          return null;
        }
        // Red caída o 5xx: la sesión queda como está.
        throw caught;
      } finally {
        refreshingRef.current = null;
      }
    })();
    refreshingRef.current = attempt;
    return attempt;
  }, [apply, end]);

  // Renovación proactiva: sin esto la pantalla seguiría mostrando el dashboard
  // con un access token vencido hasta el primer pedido al backend.
  useEffect(() => {
    if (!session) {
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = (delayMs: number) => {
      timer = setTimeout(() => {
        refresh().catch(() => {
          if (!cancelled) {
            schedule(RETRY_AFTER_FAILURE_MS);
          }
        });
      }, delayMs);
    };
    schedule(Math.max(refreshAtRef.current - Date.now(), 0));
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [session, refresh]);

  const login = useCallback(
    async (identifier: string, password: string) => {
      const pair = await adminLogin(identifier, password);
      apply(pair);
      setEndReason(null);
    },
    [apply],
  );

  const completeFirstLogin = useCallback(
    async (identifier: string, temporaryPassword: string, newPassword: string, confirm: string) => {
      const pair = await changeTemporaryPassword(identifier, temporaryPassword, newPassword, confirm);
      apply(pair);
      setEndReason(null);
    },
    [apply],
  );

  const logout = useCallback(async () => {
    const current = sessionRef.current;
    end(null);
    if (current) {
      await apiLogout(current.accessToken).catch((caught: unknown) => {
        // el logout es best-effort del lado del cliente: la sesión en memoria
        // se limpia igual aunque el backend no responda. Un error de config es
        // la excepción: no se reintenta nunca, así que al menos se registra
        // para no perder que la revocación no se llegó a pedir.
        if (caught instanceof GatewayConfigError) {
          console.error('[backoffice] logout no llegó al Gateway:', caught);
        }
      });
    }
  }, [end]);

  const authFetch = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const current = sessionRef.current;
      if (!current) {
        throw new Error('authFetch sin sesión activa');
      }
      const send = (token: string) => {
        const headers = new Headers(init.headers);
        headers.set('Authorization', `Bearer ${token}`);
        return fetch(url, { ...init, headers });
      };

      const first = await send(current.accessToken);
      if (first.status !== 401) {
        return first;
      }

      // Si otro pedido ya renovó mientras este viajaba, alcanza con reintentar.
      const renewed = sessionRef.current !== current ? sessionRef.current : await refresh();
      if (!renewed) {
        return first;
      }
      const second = await send(renewed.accessToken);
      // Un 401 recién renovado no se arregla renovando de nuevo.
      if (second.status === 401 && sessionRef.current === renewed) {
        end('expired');
      }
      return second;
    },
    [refresh, end],
  );

  const value = useMemo(
    () => ({ session, endReason, login, completeFirstLogin, logout, authFetch }),
    [session, endReason, login, completeFirstLogin, logout, authFetch],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
