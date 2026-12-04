import { Injectable } from '@nestjs/common';
import { connect } from 'node:net';
import { BundledDatabase } from './bundled-database.js';

export interface DiscoveredServer {
  host: string;
  port: number;
  /** Bundled (Docker Compose), This machine, Docker host, or the host name. */
  label: string;
  /** The server offers TLS. */
  ssl: boolean;
  /** The bundled server, and its built-in credentials work: no password needed. */
  bundled: boolean;
}

/** SSLRequest: length 8, code 80877103. Every PostgreSQL server answers it with a single byte, S or N. */
const SSL_REQUEST = Buffer.from([0, 0, 0, 8, 0x04, 0xd2, 0x16, 0x2f]);

export const DEFAULT_PORTS = [5432, 5433, 5434, 5435, 5436, 5437, 5438, 5439, 6432, 55432];
export const MAX_SCAN_PORTS = 256;
const HOST_PATTERN = /^(?=.{1,253}$)[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$|^\[?[0-9A-Fa-f:.]+\]?$/;

/** Checks whether something that speaks the PostgreSQL protocol listens on host:port. Never sends credentials. */
export function probePostgres(host: string, port: number, timeoutMs = 400): Promise<{ ssl: boolean } | null> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    let settled = false;
    const done = (result: { ssl: boolean } | null) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeoutMs, () => done(null));
    socket.once('error', () => done(null));
    socket.once('close', () => done(null));
    socket.once('connect', () => socket.write(SSL_REQUEST));
    socket.once('data', (data) => {
      const reply = data.length === 1 ? data[0] : -1;
      done(reply === 0x53 ? { ssl: true } : reply === 0x4e ? { ssl: false } : null);
    });
  });
}

/** "5432", "5432,6432" or "5432-5440" (mixed is fine). Throws a readable message on bad input. */
export function parsePorts(spec: string): number[] {
  const ports = new Set<number>();
  for (const part of spec.split(',').map((p) => p.trim()).filter(Boolean)) {
    const match = /^(\d{1,5})(?:\s*-\s*(\d{1,5}))?$/.exec(part);
    if (!match) throw new Error(`"${part}" is not a port or a range such as 5432-5440.`);
    const from = Number(match[1]);
    const to = Number(match[2] ?? match[1]);
    if (from < 1 || to > 65535 || from > to) throw new Error(`"${part}" is not a valid port range.`);
    if (to - from + 1 + ports.size > MAX_SCAN_PORTS) throw new Error(`Scan at most ${MAX_SCAN_PORTS} ports at a time.`);
    for (let p = from; p <= to; p++) ports.add(p);
  }
  if (!ports.size) throw new Error('Enter a port or a range such as 5432-5440.');
  return [...ports];
}

export function isValidHost(host: string): boolean {
  return HOST_PATTERN.test(host);
}

/** Runs `work` over `items`, at most `limit` at a time. */
async function pool<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await work(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

/** Finds PostgreSQL servers the backend can reach, for the setup page to offer. */
@Injectable()
export class DiscoveryService {
  constructor(private readonly bundled: BundledDatabase) {}

  /** Hosts from DB_DISCOVERY_HOSTS (default: localhost), on the usual PostgreSQL ports. */
  defaultHosts(): string[] {
    const hosts = (process.env.DB_DISCOVERY_HOSTS ?? 'localhost')
      .split(',')
      .map((h) => h.trim())
      .filter((h) => h && isValidHost(h));
    if (this.bundled.host && !hosts.includes(this.bundled.host)) hosts.unshift(this.bundled.host);
    return hosts;
  }

  async discover(custom?: { host: string; ports: number[] }): Promise<DiscoveredServer[]> {
    const targets = custom
      ? custom.ports.map((port) => ({ host: custom.host, port, custom: true }))
      : this.defaultHosts().flatMap((host) => DEFAULT_PORTS.map((port) => ({ host, port, custom: false })));
    const found = (await pool(targets, 24, async (t) => ({ ...t, probe: await probePostgres(t.host, t.port) }))).filter((f) => f.probe);
    // Offer "no password needed" only when the built-in credentials really sign in.
    const bundledWorks = found.some((f) => this.bundled.matches(f.host, f.port)) && (await this.bundled.canSignIn());
    return found.map((f) => {
      const isBundled = this.bundled.matches(f.host, f.port);
      return { host: f.host, port: f.port, label: isBundled ? 'Bundled (Docker Compose)' : this.label(f.host), ssl: f.probe!.ssl, bundled: isBundled && bundledWorks };
    });
  }

  private label(host: string): string {
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return 'This machine';
    if (host === 'host.docker.internal') return 'Docker host';
    return host;
  }
}
