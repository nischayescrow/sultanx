import { Controller, Get, HttpCode, HttpStatus, Query } from '@nestjs/common';
import { RequirePermission } from '@/common/access/access.decorators';
import { AuditQueryService } from './audit-query.service';

@RequirePermission('audit')
@Controller('admin/audit')
export class AuditController {
  constructor(private readonly auditQuery: AuditQueryService) {}

  @Get('search')
  @HttpCode(HttpStatus.OK)
  search(
    @Query('actor') actor?: string,
    @Query('target') target?: string,
    @Query('route') route?: string,
    @Query('outcome') outcome?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('module') module?: string,
    @Query('limit') limit?: number,
    @Query('page') page?: number,
  ) {
    return this.auditQuery.search(
      { actor, target, route, outcome, from, to, module },
      limit,
      page,
    );
  }

  @Get('export')
  @HttpCode(HttpStatus.OK)
  export(
    @Query('actor') actor?: string,
    @Query('target') target?: string,
    @Query('route') route?: string,
    @Query('outcome') outcome?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('module') module?: string,
  ) {
    return this.auditQuery.export({
      actor,
      target,
      route,
      outcome,
      from,
      to,
      module,
    });
  }
}
