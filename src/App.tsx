import { BrowserRouter, MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthProvider';
import { AdminsPage } from './pages/AdminsPage';
import { AuditPage } from './pages/AuditPage';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { ReportsPage } from './pages/ReportsPage';
import { UserSuspensionPage } from './pages/UserSuspensionPage';
import { ProtectedRoute } from './routes/ProtectedRoute';

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <DashboardPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/usuarios"
        element={
          <ProtectedRoute>
            <UserSuspensionPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/denuncias"
        element={
          <ProtectedRoute>
            <ReportsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/administradores"
        element={
          <ProtectedRoute roles={['SUPERADMIN']}>
            <AdminsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/auditoria"
        element={
          <ProtectedRoute roles={['SUPERADMIN']}>
            <AuditPage />
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

/**
 * `initialPath` solo lo usan los tests (MemoryRouter con una entrada fija);
 * la app real siempre usa BrowserRouter contra la URL del navegador.
 */
export function App({ initialPath }: { initialPath?: string } = {}) {
  return (
    <AuthProvider>
      {initialPath ? (
        <MemoryRouter initialEntries={[initialPath]}>
          <AppRoutes />
        </MemoryRouter>
      ) : (
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      )}
    </AuthProvider>
  );
}

export default App;
