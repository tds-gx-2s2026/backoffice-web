import { useEffect, useState, type FormEvent } from "react";
import { adminErrorMessage } from "../utils/adminErrorMessage";
import {
  getUserDetail,
  searchUsers,
  type AdminUserDetail,
  type AdminUserPage,
  type SearchUsersParams,
} from "../api/adminUsersClient";
import { useAuth } from "../auth/useAuth";
import { AppShell } from "../components/AppShell";
import { UserAccountPanel } from "../components/UserAccountPanel";
import { STATUS_LABELS, STATUS_TONES } from "../utils/accountStatus";
import { formatShortDate } from "../utils/formatDate";

/** Mismo tope que valida Identity (largo máximo de un email). */
const MAX_QUERY_LENGTH = 320;

/**
 * Buscador y detalle de usuarios (#53/#161). La búsqueda es parcial por email o
 * handle y la hace Identity (#160); con el texto vacío lista todas las cuentas.
 * El detalle conserva las acciones de bloqueo de #54/#165.
 */
interface SearchState {
  params: SearchUsersParams;
  result: AdminUserPage | null;
  error: string | null;
}

export function UsersPage() {
  const { session, authFetch } = useAuth();
  const [query, setQuery] = useState("");
  // Lo que se pidió por última vez: la paginación usa esto, no el input.
  const [params, setParams] = useState<SearchUsersParams>({
    query: "",
    page: 0,
  });
  const [search, setSearch] = useState<SearchState | null>(null);
  const [selected, setSelected] = useState<AdminUserDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    searchUsers(authFetch, params).then(
      (page) => {
        if (active) setSearch({ params, result: page, error: null });
      },
      (caught: unknown) => {
        if (active) {
          setSearch({
            params,
            result: null,
            error: adminErrorMessage(caught, "No se encontraron cuentas."),
          });
        }
      },
    );
    return () => {
      active = false;
    };
  }, [authFetch, params]);

  // Guardia defensiva: la pantalla siempre está detrás de ProtectedRoute.
  if (!session) {
    return null;
  }

  const loading = search?.params !== params;
  const result = search?.result ?? null;

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSelected(null);
    setDetailError(null);
    setParams({ query: query.trim(), page: 0 });
  }

  function goToPage(page: number) {
    setParams((current) => ({ ...current, page }));
  }

  async function openDetail(userId: string) {
    setDetailError(null);
    try {
      setSelected(await getUserDetail(authFetch, userId));
    } catch (caught) {
      setSelected(null);
      setDetailError(
        adminErrorMessage(caught, "La cuenta ya no existe. Volvé a buscar."),
      );
    }
  }

  function handleAccountChange(account: AdminUserDetail) {
    setSelected(account);
    // La fila de la tabla refleja el estado nuevo sin volver a buscar.
    setSearch((current) => {
      if (!current?.result) return current;
      const items = current.result.items.map((item) =>
        item.id === account.id ? { ...item, status: account.status } : item,
      );
      return { ...current, result: { ...current.result, items } };
    });
  }

  const page = result?.page ?? 0;
  const totalPages = result?.totalPages ?? 0;

  return (
    <AppShell>
      <header className="page-header">
        <h1>Usuarios</h1>
        <p className="page-lead">
          Buscá cuentas de udesa-x, revisá su actividad y bloqueá o reactivá con
          motivo.
        </p>
      </header>

      <section className="card" aria-labelledby="search-title">
        <h2 id="search-title">Buscar cuentas</h2>
        <form className="form-row" onSubmit={handleSearch}>
          <label className="field field-grow">
            Email o handle
            <input
              type="search"
              value={query}
              maxLength={MAX_QUERY_LENGTH}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Todas las cuentas"
            />
          </label>
          <button
            type="submit"
            className="button button-primary"
            disabled={loading}
          >
            Buscar
          </button>
        </form>
        {search?.error && (
          <p role="alert" className="notice notice-error">
            {search.error}
          </p>
        )}
        {detailError && (
          <p role="alert" className="notice notice-error">
            {detailError}
          </p>
        )}

        {result && result.items.length === 0 && (
          <p className="muted">Ninguna cuenta coincide con la búsqueda.</p>
        )}

        {result && result.items.length > 0 && (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Handle</th>
                    <th>Email</th>
                    <th>Estado</th>
                    <th>Registro</th>
                    <th>
                      <span className="visually-hidden">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {result.items.map((item) => (
                    <tr key={item.id}>
                      <td className="mono">{item.username}</td>
                      <td className="mono">{item.email}</td>
                      <td>
                        <span
                          className={`status status-${STATUS_TONES[item.status]}`}
                        >
                          {STATUS_LABELS[item.status]}
                        </span>
                      </td>
                      <td>{formatShortDate(item.createdAt)}</td>
                      <td>
                        <button
                          type="button"
                          className="button button-ghost"
                          aria-label={`Ver detalle de ${item.username}`}
                          onClick={() => void openDetail(item.id)}
                        >
                          Ver detalle
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <nav className="pager" aria-label="Paginación">
              <button
                type="button"
                className="button button-ghost"
                onClick={() => goToPage(page - 1)}
                disabled={loading || page === 0}
              >
                Anterior
              </button>
              <p className="muted">
                Página {page + 1} de {totalPages} · {result.totalElements}{" "}
                usuarios
              </p>
              <button
                type="button"
                className="button button-ghost"
                onClick={() => goToPage(page + 1)}
                disabled={loading || page + 1 >= totalPages}
              >
                Siguiente
              </button>
            </nav>
          </>
        )}
      </section>

      {selected && (
        <UserAccountPanel
          key={selected.id}
          account={selected}
          onChange={handleAccountChange}
        />
      )}
    </AppShell>
  );
}
