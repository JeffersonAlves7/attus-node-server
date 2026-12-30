import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Request } from 'express';
import { PrismaService } from './prisma/prisma.service';

export interface AccessRequest extends Request {
  stockIds: number[] | null;
}

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AccessRequest>();
    const key = process.env.ATTUS_INTERNAL_KEY;
    const identity = request.get('X-Attus-Identity') ?? '';
    const signature = request.get('X-Attus-Signature') ?? '';
    if (!key || !/^\d+:\d+$/.test(identity) || !/^[a-f0-9]{64}$/.test(signature)) {
      throw new UnauthorizedException();
    }
    const [id, timestamp] = identity.split(':').map(Number);
    const expected = createHmac('sha256', key)
      .update(`${identity}:${request.method}:${request.originalUrl}`)
      .digest();
    if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647 ||
        Math.abs(Date.now() / 1000 - timestamp) > 60 ||
        !timingSafeEqual(expected, Buffer.from(signature, 'hex'))) {
      throw new UnauthorizedException();
    }

    const user = await this.prisma.user.findUnique({
      where: { ID: id },
      select: {
        active: true, group_ID: true, scoped: true,
        stocks: { select: { stock_ID: true } },
        sectors: { select: { controller_ID: true } },
      },
    });
    if (!user?.active || !user.group_ID) throw new ForbiddenException();
    const group = await this.prisma.permissionGroups.findUnique({
      where: { ID: user.group_ID }, select: { role_code: true },
    });
    if (!group) throw new ForbiddenException();
    const admin = group.role_code === 'admin';
    const restricted = !admin && (user.scoped || group.role_code !== null);
    request.stockIds = restricted ? user.stocks.map((stock) => stock.stock_ID) : null;

    const path = request.path.replace(/\/+$/, '').toLowerCase();
    if (path === '/giro/update') {
      if (!admin) throw new ForbiddenException();
      return true;
    }
    const stock = request.params.stock;
    const sector = path === '/products/notselled' ? 'Relatorios'
      : path.startsWith('/product/') ? 'Produtos' : 'Estoques';
    if (restricted && (sector === 'Relatorios' || !request.stockIds?.length)) {
      throw new ForbiddenException();
    }
    if (stock !== undefined) {
      const stockId = Number(stock);
      if (!/^[1-9]\d*$/.test(stock) || !Number.isSafeInteger(stockId) || stockId > 2147483647 ||
          (restricted && !request.stockIds?.includes(stockId))) {
        throw new ForbiddenException();
      }
      const exists = await this.prisma.stocks.findUnique({ where: { ID: stockId } });
      if (!exists) throw new ForbiddenException();
    }
    if (!admin) {
      const controller = await this.prisma.controllers.findFirst({
        where: { name: sector }, select: { ID: true },
      });
      if (!controller || (restricted && !user.sectors.some(s => s.controller_ID === controller.ID))) {
        throw new ForbiddenException();
      }
      const permission = await this.prisma.permissions.findFirst({
        where: { group_ID: user.group_ID, controller_ID: controller.ID, read: true },
      });
      if (!permission) throw new ForbiddenException();
    }
    return true;
  }
}
