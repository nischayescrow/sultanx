import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  HttpCode,
  HttpStatus,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  CreateInventoryTrxnDto,
  UpdateInventoryTrxnDto,
} from './dto/inventory-transaction.dto';
import { InventoryTransactionService } from './inventory-transaction.service';

@Controller('reward-trxn')
export class InventoryTransactionController {
  constructor(
    private readonly inventoryTrxnService: InventoryTransactionService,
  ) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.inventoryTrxnService.findById(id.trim());
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body() createInventoryTrxnDto: CreateInventoryTrxnDto,
    @Req() req: Request,
  ) {
    if (req.user.id) {
      createInventoryTrxnDto.user_id = req.user.id;
    }

    return this.inventoryTrxnService.create(createInventoryTrxnDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateInventoryTrxnDto: UpdateInventoryTrxnDto,
  ) {
    return this.inventoryTrxnService.updateById(id, updateInventoryTrxnDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.inventoryTrxnService.deleteById(id.trim());
  }
}
