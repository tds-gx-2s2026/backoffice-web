import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GatewayConfigError } from '../api/authClient';
import { ExportUsersError, exportUsersCsv } from '../api/adminUsersClient';
import { downloadFile } from '../utils/downloadFile';
import { ExportUsersPanel } from './ExportUsersPanel';

vi.mock('../api/adminUsersClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/adminUsersClient')>()),
  exportUsersCsv: vi.fn(),
}));
vi.mock('../utils/downloadFile', () => ({ downloadFile: vi.fn() }));

const exportMock = vi.mocked(exportUsersCsv);
const downloadMock = vi.mocked(downloadFile);

describe('ExportUsersPanel', () => {
  beforeEach(() => {
    exportMock.mockReset();
    downloadMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('descarga el CSV con los filtros elegidos', async () => {
    const blob = new Blob(['"ID"\r\n'], { type: 'text/csv' });
    exportMock.mockResolvedValue(blob);
    const user = userEvent.setup();
    render(<ExportUsersPanel accessToken="access-jwt" />);

    await user.type(screen.getByLabelText(/email o handle/i), 'ana');
    await user.selectOptions(screen.getByLabelText(/estado/i), 'SUSPENDED');
    await user.click(screen.getByRole('button', { name: /descargar csv/i }));

    expect(exportMock).toHaveBeenCalledWith('access-jwt', { query: 'ana', status: 'SUSPENDED' });
    expect(downloadMock).toHaveBeenCalledWith(blob, 'usuarios.csv');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sin filtros exporta todas las cuentas activas y suspendidas', async () => {
    exportMock.mockResolvedValue(new Blob(['']));
    const user = userEvent.setup();
    render(<ExportUsersPanel accessToken="access-jwt" />);

    await user.click(screen.getByRole('button', { name: /descargar csv/i }));

    expect(exportMock).toHaveBeenCalledWith('access-jwt', { query: '', status: '' });
  });

  it('deshabilita el botón mientras genera el archivo', async () => {
    let resolve!: (blob: Blob) => void;
    exportMock.mockReturnValue(new Promise((r) => (resolve = r)));
    const user = userEvent.setup();
    render(<ExportUsersPanel accessToken="access-jwt" />);

    await user.click(screen.getByRole('button', { name: /descargar csv/i }));

    expect(screen.getByRole('button', { name: /generando/i })).toBeDisabled();
    resolve(new Blob(['']));
    expect(await screen.findByRole('button', { name: /descargar csv/i })).toBeEnabled();
  });

  it.each([
    [new ExportUsersError(403, 'x'), /solo un superadmin puede exportar/i],
    [new ExportUsersError(401, 'x'), /tu sesión expiró/i],
    [new ExportUsersError(400, 'x'), /revisá los filtros/i],
    [new ExportUsersError(503, 'x'), /no se pudo generar el csv/i],
    [new TypeError('Failed to fetch'), /no se pudo generar el csv/i],
    [new GatewayConfigError('x'), /conexión con el gateway/i],
  ])('muestra un error claro y no descarga ante %s', async (error, message) => {
    exportMock.mockRejectedValue(error);
    const user = userEvent.setup();
    render(<ExportUsersPanel accessToken="access-jwt" />);

    await user.click(screen.getByRole('button', { name: /descargar csv/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(downloadMock).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /descargar csv/i })).toBeEnabled();
  });

  it('limpia el error anterior al reintentar con éxito', async () => {
    exportMock.mockRejectedValueOnce(new ExportUsersError(503, 'x')).mockResolvedValueOnce(new Blob(['']));
    const user = userEvent.setup();
    render(<ExportUsersPanel accessToken="access-jwt" />);

    await user.click(screen.getByRole('button', { name: /descargar csv/i }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /descargar csv/i }));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(downloadMock).toHaveBeenCalledTimes(1);
  });

  it('limita el texto del filtro al máximo que acepta el backend', () => {
    render(<ExportUsersPanel accessToken="access-jwt" />);

    expect(screen.getByLabelText(/email o handle/i)).toHaveAttribute('maxLength', '320');
  });
});
