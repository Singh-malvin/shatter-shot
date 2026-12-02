/**
 * Network configuration for Shatter Shot.
 *
 * GitHub Pages hosts only the static client, so `serverUrl` defaults to empty
 * (offline / Bot Practice mode). Set `VITE_SERVER_URL` at build time or pass
 * `?server=wss://...` in the query string to connect to a multiplayer server.
 */

export interface NetworkConfig {
  serverUrl: string | null;
  offlineOnly: boolean;
}

export function getNetworkConfig(): NetworkConfig {
  const params = new URLSearchParams(window.location.search);
  const queryOverride = params.get('server')?.trim();
  const envUrl = (import.meta.env.VITE_SERVER_URL as string | undefined)?.trim();

  const resolved = queryOverride || envUrl || null;
  return {
    serverUrl: resolved,
    offlineOnly: resolved === null,
  };
}
