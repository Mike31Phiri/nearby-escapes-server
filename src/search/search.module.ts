import { Module } from '@nestjs/common';
import { ListingsModule } from '../listings/listings.module';
import { PrismaModule } from '../prisma/prisma.module';
import { GuestSearchController } from './controllers/guest.controller';
import { SearchService } from './search.service';

@Module({
  imports: [PrismaModule, ListingsModule],
  controllers: [GuestSearchController],
  providers: [SearchService],
  exports: [SearchService],
})
export class SearchModule {}
