import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { AccessGuard } from './access.guard';
import { PrismaService } from './prisma/prisma.service';

describe('AccessGuard', () => {
  const original = process.env.ATTUS_INTERNAL_KEY;
  const key = 'test-only';
  const user = {
    active: true, group_ID: 12, scoped: true,
    sectors: [{ controller_ID: 6 }], stocks: [{ stock_ID: 37 }],
  };
  const prisma = {
    user: { findUnique: jest.fn() },
    permissionGroups: { findUnique: jest.fn() },
    stocks: { findUnique: jest.fn() },
    controllers: { findFirst: jest.fn() },
    permissions: { findFirst: jest.fn() },
  };
  const guard = new AccessGuard(prisma as unknown as PrismaService);
  beforeEach(() => {
    process.env.ATTUS_INTERNAL_KEY = key;
    prisma.user.findUnique.mockResolvedValue(user);
    prisma.permissionGroups.findUnique.mockResolvedValue({ role_code: 'logistics' });
    prisma.stocks.findUnique.mockResolvedValue({ ID: 37 });
    prisma.controllers.findFirst.mockResolvedValue({ ID: 6 });
    prisma.permissions.findFirst.mockResolvedValue({ read: true });
  });
  afterAll(() => {
    if (original === undefined) delete process.env.ATTUS_INTERNAL_KEY;
    else process.env.ATTUS_INTERNAL_KEY = original;
  });

  function request(path: string, signedPath = path, age = 0) {
    const identity = '42:' + (Math.floor(Date.now() / 1000) - age);
    const signature = createHmac('sha256', key)
      .update(identity + ':GET:' + signedPath).digest('hex');
    const req = {
      path, method: 'GET', originalUrl: path, stockIds: null,
      params: { stock: path.match(/^\/products\/(\d+)$/)?.[1] },
      get: (header: string) => header === 'X-Attus-Identity' ? identity : signature,
    };
    const context = { switchToHttp: () => ({ getRequest: () => req }) };
    return { req, result: guard.canActivate(context as unknown as ExecutionContext) };
  }

  it('limits the aggregate to assigned stocks and accepts the assigned stock', async () => {
    const { req, result } = request('/products');
    await expect(result).resolves.toBe(true);
    expect(req.stockIds).toEqual([37]);
    await expect(request('/products/37').result).resolves.toBe(true);
  });
  it('rejects other stocks, global reports and manual updates', async () => {
    for (const route of ['/products/38', '/products/notselled', '/giro/update']) {
      await expect(request(route).result).rejects.toThrow(ForbiddenException);
    }
  });
  it('rejects expired or altered requests', async () => {
    await expect(request('/products/38', '/products/37').result).rejects.toThrow(UnauthorizedException);
    await expect(request('/products', '/products', 90).result).rejects.toThrow(UnauthorizedException);
  });
  it('checks the current user and group permissions', async () => {
    prisma.user.findUnique.mockResolvedValueOnce({ ...user, active: false });
    await expect(request('/products').result).rejects.toThrow(ForbiddenException);
    prisma.permissions.findFirst.mockResolvedValueOnce(null);
    await expect(request('/products').result).rejects.toThrow(ForbiddenException);
    prisma.user.findUnique.mockResolvedValueOnce({ ...user, sectors: [] });
    await expect(request('/products').result).rejects.toThrow(ForbiddenException);
  });
});
