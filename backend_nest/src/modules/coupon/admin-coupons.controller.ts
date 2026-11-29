import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthRequestContext, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { validateDtoAsLaravel422 } from '../../common/utils/laravel-validation.util';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CouponService } from './coupon.service';
import { CreateCouponDto, UpdateCouponDto } from './dto/coupon.dto';

@Controller('admin/coupons')
@UseGuards(FirebaseAuthGuard, RolesGuard)
@Roles('admin')
export class AdminCouponsController {
  constructor(private readonly couponService: CouponService) {}

  @Get()
  async index(@Query('search') search?: string): Promise<Record<string, any>> {
    return this.couponService.listAdminCoupons(search);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async store(
    @CurrentUser() auth: AuthRequestContext,
    @Body() body: Record<string, any>,
  ): Promise<Record<string, any>> {
    const dto = await validateDtoAsLaravel422(CreateCouponDto, body);
    return this.couponService.adminCreateCoupon(auth?.user?.id ?? null, dto);
  }

  @Put(':id')
  async update(
    @Param('id') id: string,
    @Body() body: Record<string, any>,
  ): Promise<Record<string, any>> {
    const dto = await validateDtoAsLaravel422(UpdateCouponDto, body);
    return this.couponService.adminUpdateCoupon(id, dto);
  }

  @Delete(':id')
  async destroy(@Param('id') id: string): Promise<Record<string, any>> {
    return this.couponService.adminDeleteCoupon(id);
  }
}
