/** Aviso de error consistente entre pantallas, con botón de reintento cuando corresponde. */
export function LoadErrorBanner({
  message,
  retryable = false,
  loading = false,
  onRetry,
}: {
  message: string;
  retryable?: boolean;
  loading?: boolean;
  onRetry?: () => void;
}) {
  return (
    <div className="notice notice-error notice-action">
      <p role="alert">{message}</p>
      {retryable && onRetry && (
        <button type="button" className="button button-ghost button-small" onClick={onRetry} disabled={loading}>
          Reintentar
        </button>
      )}
    </div>
  );
}
