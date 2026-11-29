import { Body, Controller, Get, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { AuthRequestContext, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { validateDtoAsLaravel422 } from '../../common/utils/laravel-validation.util';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CouponService } from './coupon.service';
import { ApplyCouponDto } from './dto/coupon.dto';

@Controller()
export class CouponsController {
  constructor(private readonly couponService: CouponService) {}

  @Public()
  @Get('general/get/coupons')
  async index(): Promise<Record<string, any>> {
    return this.couponService.listPublicActive();
  }

  @Get('coupons')
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('tourist', 'provider', 'admin')
  async myCoupons(@CurrentUser() auth: AuthRequestContext): Promise<Record<string, any>> {
    return this.couponService.myCoupons(auth?.user?.id ?? null);
  }

  @Post('coupons/apply')
  @HttpCode(HttpStatus.OK)
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('tourist', 'provider', 'admin')
  async apply(
    @CurrentUser() auth: AuthRequestContext,
    @Body() body: Record<string, any>,
  ): Promise<Record<string, any>> {
    const dto = await validateDtoAsLaravel422(ApplyCouponDto, body);
    return this.couponService.applyPreview(auth?.user?.id ?? null, dto);
  }
}
