import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadFile } from './downloadFile';

describe('downloadFile', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('descarga el blob con el nombre pedido y libera la URL temporal', () => {
    const createObjectURL = vi.fn().mockReturnValue('blob:temporal');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const blob = new Blob(['x']);

    downloadFile(blob, 'usuarios.csv');

    expect(createObjectURL).toHaveBeenCalledWith(blob);
    const anchor = click.mock.instances[0] as unknown as HTMLAnchorElement;
    expect(anchor.download).toBe('usuarios.csv');
    expect(anchor.getAttribute('href')).toBe('blob:temporal');
    expect(anchor.isConnected).toBe(false);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:temporal');
  });
});
