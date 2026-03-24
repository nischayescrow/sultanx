// import {
//   Controller,
//   Get,
//   Post,
//   Body,
//   Patch,
//   Param,
//   Delete,
//   HttpStatus,
//   HttpCode,
// } from '@nestjs/common';
// import { MatchHistoryService } from './match-history.service';
// import { CreateMatchHistoryDto } from './dto/create-match-history.dto';
// import { UpdateMatchHistoryDto } from './dto/update-match-history.dto';

// @Controller('match-history')
// export class MatchHistoryController {
//   constructor(private readonly matchHistoryService: MatchHistoryService) {}

//   @Get('find/:id')
//   @HttpCode(HttpStatus.OK)
//   findById(@Param('id') id: string) {
//     return this.matchHistoryService.findById(id.trim());
//   }

//   // @Get('room/:id')
//   // @HttpCode(HttpStatus.OK)
//   // findByUserId(@Param('id') id: string) {
//   //   return this.matchHistoryService.findByRoomId(id.trim());
//   // }

//   @Post('create')
//   @HttpCode(HttpStatus.CREATED)
//   create(@Body() createMatchHistoryDto: CreateMatchHistoryDto) {
//     return this.matchHistoryService.create(createMatchHistoryDto);
//   }

//   @Patch('update/:id')
//   @HttpCode(HttpStatus.OK)
//   updateById(
//     @Param('id') id: string,
//     @Body() updateMatchHistoryDto: UpdateMatchHistoryDto,
//   ) {
//     return this.matchHistoryService.updateById(
//       id.trim(),
//       updateMatchHistoryDto,
//     );
//   }

//   @Delete('delete/:id')
//   @HttpCode(HttpStatus.OK)
//   deleteById(@Param('id') id: string) {
//     return this.matchHistoryService.deleteById(id.trim());
//   }
// }
