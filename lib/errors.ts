export class RelayError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function errorPayload(err: unknown): { status: number; body: { ok: false; error: string; message: string } } {
  if (err instanceof RelayError) {
    return { status: err.status, body: { ok: false, error: err.code, message: err.message } };
  }
  console.error(err);
  return { status: 500, body: { ok: false, error: "server_error", message: "Cerebro hit an unexpected error. Try again in a moment." } };
}
