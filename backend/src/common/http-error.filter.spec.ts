import { type ArgumentsHost, ConflictException, NotFoundException } from '@nestjs/common';
import { HttpErrorFilter } from './http-error.filter.js';

function host() {
  const res = { headersSent: false, status: vi.fn().mockReturnThis(), json: vi.fn() };
  const h = { switchToHttp: () => ({ getResponse: () => res }) } as unknown as ArgumentsHost;
  return { h, res };
}

describe('HttpErrorFilter', () => {
  const filter = new HttpErrorFilter();

  it('keeps the one error shape, with details and a code', () => {
    const { h, res } = host();
    filter.catch(new ConflictException({ message: 'Taken', details: [{ field: 'username', message: 'Taken' }], code: 'X' }), h);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({ statusCode: 409, error: 'Conflict', message: 'Taken', details: [{ field: 'username', message: 'Taken' }], code: 'X' });
  });

  it('maps plain exceptions', () => {
    const { h, res } = host();
    filter.catch(new NotFoundException('Event not found.'), h);
    expect(res.json).toHaveBeenCalledWith({ statusCode: 404, error: 'Not Found', message: 'Event not found.', details: [] });
  });

  it('never leaks internals on unexpected errors', () => {
    const { h, res } = host();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    filter.catch(new Error('relation "users" does not exist at /app/src/x.ts:12'), h);
    expect(res.status).toHaveBeenCalledWith(500);
    const body = res.json.mock.calls[0][0];
    expect(body.message).not.toMatch(/relation|\/app/);
  });
});
