export interface ListenAddress {
  readonly host: string;
  readonly port: number;
}

/**
 * Where `mcp --http` and `--metrics` listen: `8080` or `:8080` on every interface, or `host:port`
 * (`127.0.0.1:8080`, `[::1]:8080`).
 */
export const parseListen = (value: string): ListenAddress | undefined => {
  const match = /^(?:(\[[^\]]+\]|[^:]*):)?(\d{1,5})$/u.exec(value.trim());
  if (match === null) {
    return undefined;
  }
  const port = Number(match[2]);
  if (port < 1 || port > 65_535) {
    return undefined;
  }
  const host = match[1] ?? '';
  return { host: host === '' ? '0.0.0.0' : host.replace(/^\[(.*)\]$/u, '$1'), port };
};
