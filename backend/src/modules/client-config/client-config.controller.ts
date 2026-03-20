import { Controller } from '@nestjs/common';
import { ClientConfigService } from './client-config.service';

@Controller('admin/client-config')
export class ClientConfigController {
  constructor(private readonly clientConfigService: ClientConfigService) {}
}
