import { createServer, type Server } from 'node:net';
import type { AddressInfo } from 'node:net';
import { BundledDatabase } from './bundled-database.js';
import { DiscoveryService, isValidHost, parsePorts, probePostgres } from './discovery.service.js';

/** A TCP server that answers the first packet with `reply` (or never answers when null). */
async function fakeServer(reply: Buffer | null): Promise<{ server: Server; port: number }> {
  const server = createServer((socket) => {
    socket.on('error', () => undefined);
    socket.once('data', () => {
      if (reply) socket.write(reply);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, port: (server.address() as AddressInfo).port };
}

describe('probePostgres', () => {
  const servers: Server[] = [];
  afterAll(() => servers.forEach((s) => s.close()));

  it('recognises a PostgreSQL server by its answer to SSLRequest', async () => {
    const noSsl = await fakeServer(Buffer.from('N'));
    const ssl = await fakeServer(Buffer.from('S'));
    servers.push(noSsl.server, ssl.server);
    expect(await probePostgres('127.0.0.1', noSsl.port)).toEqual({ ssl: false });
    expect(await probePostgres('127.0.0.1', ssl.port)).toEqual({ ssl: true });
  });

  it('ignores other servers, silent servers and closed ports', async () => {
    const http = await fakeServer(Buffer.from('HTTP/1.1 400 Bad Request\r\n\r\n'));
    const silent = await fakeServer(null);
    servers.push(http.server, silent.server);
    expect(await probePostgres('127.0.0.1', http.port)).toBeNull();
    expect(await probePostgres('127.0.0.1', silent.port, 150)).toBeNull();
    const closed = await fakeServer(null);
    closed.server.close();
    expect(await probePostgres('127.0.0.1', closed.port)).toBeNull();
  });

  it('labels what it finds on a custom scan', async () => {
    const pg = await fakeServer(Buffer.from('N'));
    servers.push(pg.server);
    const found = await new DiscoveryService(new BundledDatabase()).discover({ host: '127.0.0.1', ports: [pg.port] });
    expect(found).toEqual([{ host: '127.0.0.1', port: pg.port, label: 'This machine', ssl: false, bundled: false }]);
  });
});

describe('parsePorts', () => {
  it('reads single ports, lists and ranges', () => {
    expect(parsePorts('5432')).toEqual([5432]);
    expect(parsePorts('5432, 6432')).toEqual([5432, 6432]);
    expect(parsePorts('5432-5434,5433')).toEqual([5432, 5433, 5434]);
  });

  it('rejects bad input and scans that are too large', () => {
    expect(() => parsePorts('')).toThrow(/Enter a port/);
    expect(() => parsePorts('abc')).toThrow(/not a port/);
    expect(() => parsePorts('5440-5432')).toThrow(/not a valid/);
    expect(() => parsePorts('0')).toThrow(/not a valid/);
    expect(() => parsePorts('1-1000')).toThrow(/at most 256/);
  });
});

describe('isValidHost', () => {
  it('accepts host names and IP addresses only', () => {
    for (const host of ['db', 'localhost', 'host.docker.internal', '10.0.0.5', '::1', 'pg-1.example.com']) expect(isValidHost(host)).toBe(true);
    for (const host of ['', 'a b', 'http://x', 'x;rm', '-bad']) expect(isValidHost(host)).toBe(false);
  });
});
