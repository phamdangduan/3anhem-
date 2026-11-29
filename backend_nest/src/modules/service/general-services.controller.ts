import { Controller, Get, Param, Query } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator';
import { ServiceSearchDto } from './dto/service.dto';
import { ServiceService } from './service.service';

@Controller('general/get/services')
export class GeneralServicesController {
  constructor(private readonly serviceService: ServiceService) {}

  @Public()
  @Get()
  async index(@Query() dto: ServiceSearchDto): Promise<Record<string, any>> {
    const data = await this.serviceService.searchPublic(dto);
    return {
      success: true,
      message: 'Lấy danh sách dịch vụ thành công',
      data,
    };
  }

  // Static path declared before `detail/:slug` for unambiguous routing
  @Public()
  @Get('latest')
  async latest(@Query('limit') limit?: string): Promise<Record<string, any>> {
    const data = await this.serviceService.getPublicLatest(limit);
    return {
      success: true,
      data,
    };
  }

  @Public()
  @Get('detail/:slug')
  async detail(@Param('slug') slug: string): Promise<Record<string, any>> {
    const data = await this.serviceService.getPublicDetailBySlug(slug);
    return {
      success: true,
      data,
    };
  }
}
