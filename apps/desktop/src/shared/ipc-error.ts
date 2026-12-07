/** Electron prefixes main-process errors with the IPC channel; the host message is what the admin needs. */
export function ipcErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^Error invoking remote method ['"][^'"]+['"]: (?:Error: )?/, "");
}
