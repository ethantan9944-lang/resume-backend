import { execSync } from 'node:child_process';
import * as dns from 'node:dns';

function isBlockedPublicDns(ip: string): boolean {
  return ip === '1.1.1.1' || ip === '8.8.8.8' || ip === '8.8.4.4';
}

/** Parse `ipconfig /all` — preserves adapter order (first DNS often the active resolver). */
function getDnsFromIpconfig(): string[] {
  try {
    const out = execSync('ipconfig /all', { encoding: 'utf8', timeout: 8000 });
    const servers: string[] = [];
    const re = /DNS Servers[^\d]*(\d{1,3}(?:\.\d{1,3}){3})/gi;
    let match: RegExpExecArray | null;
    while ((match = re.exec(out)) !== null) {
      const ip = match[1];
      if (ip && ip !== '127.0.0.1' && ip !== '::1') {
        servers.push(ip);
      }
    }
    return [...new Set(servers)];
  } catch {
    return [];
  }
}

function getDnsFromPowerShell(): string[] {
  try {
    const out = execSync(
      'powershell -NoProfile -Command "Get-DnsClientServerAddress -AddressFamily IPv4 | ForEach-Object { $_.ServerAddresses } | Select-Object -Unique"',
      { encoding: 'utf8', timeout: 8000 },
    );
    return [
      ...new Set(
        out
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter((s) => s && s !== '127.0.0.1' && s !== '::1'),
      ),
    ];
  } catch {
    return [];
  }
}

function getWindowsNetworkDnsServers(): string[] {
  const ipconfigDns = getDnsFromIpconfig();
  const psDns = getDnsFromPowerShell();
  const merged = [...new Set([...ipconfigDns, ...psDns])];
  if (merged.length === 0) {
    return [];
  }
  // Prefer ipconfig order (active adapter first), append any extras from PowerShell.
  const ordered: string[] = [];
  for (const ip of ipconfigDns) {
    if (merged.includes(ip)) ordered.push(ip);
  }
  for (const ip of psDns) {
    if (!ordered.includes(ip)) ordered.push(ip);
  }
  return ordered.length > 0 ? ordered : merged;
}

/**
 * mongodb+srv:// requires SRV DNS lookups. On Windows, Node often uses 127.0.0.1
 * (a local stub) and fails with querySrv ECONNREFUSED.
 *
 * VPN/proxy setups (e.g. 198.19.x.x) may be the only working resolver while router
 * DNS (192.168.x.x) times out — use ALL adapter DNS servers in discovery order.
 *
 * MONGODB_DNS_SERVERS=a,b — custom list
 * MONGODB_DNS_OVERRIDE=1 — public resolvers (1.1.1.1, 8.8.8.8)
 */
const custom =
  process.env.MONGODB_DNS_SERVERS?.split(',')
    .map((s) => s.trim())
    .filter(Boolean) ?? [];

if (custom.length > 0) {
  dns.setServers(custom);
} else if (
  ['1', 'true', 'yes'].includes(
    (process.env.MONGODB_DNS_OVERRIDE || '').toLowerCase(),
  )
) {
  dns.setServers(['1.1.1.1', '8.8.8.8']);
} else if (process.platform === 'win32') {
  const current = dns.getServers();
  const stubOnly =
    current.length === 0 ||
    current.every((s) => s === '127.0.0.1' || s === '::1');
  if (stubOnly) {
    const networkDns = getWindowsNetworkDnsServers().filter(
      (s) => !isBlockedPublicDns(s),
    );
    if (networkDns.length > 0) {
      dns.setServers(networkDns);
    }
  }
}
