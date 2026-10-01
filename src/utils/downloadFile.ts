/**
 * Dispara la descarga de un archivo generado en memoria. La descarga pasa por
 * fetch (y no por un link directo) porque el request necesita el Bearer, que
 * vive solo en memoria.
 */
export function downloadFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    URL.revokeObjectURL(url);
  }
}
