// Manual SSH checks are independent of the slower managed-panel inventory.
export type SshConnection = { id: string; host: string; user?: string; proxy_server_id?: string; proxy_line_id?: string };
export type SshCheck = { connection: string; phase: 'checking' | 'verified'; checkedAt: number };
export const SSH_CHECK_TTL_MS = 30_000;
export function sshConnectionKey(server: SshConnection): string {
  return JSON.stringify([server.id, server.host, server.user || 'root', server.proxy_server_id || '', server.proxy_line_id || '']);
}
export function currentSshCheck(check: SshCheck | undefined, server: SshConnection, now = Date.now()): SshCheck | undefined {
  if (!check || check.connection !== sshConnectionKey(server) || now < check.checkedAt) return undefined;
  return now - check.checkedAt < SSH_CHECK_TTL_MS ? check : undefined;
}
