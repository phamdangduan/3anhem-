import { Controller, Get } from '@nestjs/common';
import { Public } from './common/decorators/public.decorator';

@Controller()
export class AppController {
  @Public()
  @Get('ping')
  ping(): { success: boolean; message: string } {
    return {
      success: true,
      message: 'Social Travel Booking API đang chạy!',
    };
  }
}
