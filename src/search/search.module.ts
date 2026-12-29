import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { GuestSearchController } from './controllers/guest.controller';
import { SearchService } from './search.service';

@Module({
  imports: [PrismaModule],
  controllers: [GuestSearchController],
  providers: [SearchService],
  exports: [SearchService],
})
export class SearchModule {}
