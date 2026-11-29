import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AuthRequestContext, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles, UserRole } from '../../common/decorators/roles.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { InternalTokenGuard } from '../auth/guards/internal-token.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CheckAvailableUpsellsDto, UpsertUpsellDto } from './dto/upsell.dto';
import { UpsellService } from './upsell.service';

@Controller()
export class UpsellsController {
  constructor(private readonly upsellService: UpsellService) {}

  // ==================== TOURIST ROUTES ====================

  @Post('upsells/check')
  @HttpCode(HttpStatus.OK)
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('tourist', 'provider', 'admin')
  async checkAvailableUpsells(@Body() dto: CheckAvailableUpsellsDto): Promise<Record<string, any>> {
    return this.upsellService.checkAvailableUpsells(dto);
  }

  @Get('user/bookings/:id/upsell-preview')
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('tourist', 'provider', 'admin')
  async getUpgradePreview(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
  ): Promise<Record<string, any>> {
    return this.upsellService.getUpgradePreview(this.requireActor(auth).userId, id);
  }

  @Post('user/bookings/:id/upgrade')
  @HttpCode(HttpStatus.OK)
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('tourist', 'provider', 'admin')
  async upgradeBooking(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
  ): Promise<Record<string, any>> {
    return this.upsellService.upgradeBooking(this.requireActor(auth).userId, id);
  }

  // ==================== PROVIDER & ADMIN ROUTES ====================

  @Get('provider/upsells')
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('provider', 'admin')
  async getProviderUpsells(@CurrentUser() auth: AuthRequestContext): Promise<Record<string, any>> {
    const actor = this.requireActor(auth);
    return this.upsellService.getProviderUpsells(actor.userId, actor.role);
  }

  @Get('provider/upsells/:id')
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('provider', 'admin')
  async getProviderUpsellById(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
  ): Promise<Record<string, any>> {
    const actor = this.requireActor(auth);
    return this.upsellService.getProviderUpsellById(actor.userId, actor.role, id);
  }

  @Post('provider/upsells')
  @HttpCode(HttpStatus.OK)
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('provider')
  async store(
    @CurrentUser() auth: AuthRequestContext,
    @Body() dto: UpsertUpsellDto,
  ): Promise<Record<string, any>> {
    return this.upsellService.upsertUpsell(this.requireActor(auth).userId, dto);
  }

  @Delete('provider/upsells/:id')
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('provider', 'admin')
  async destroy(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
  ): Promise<Record<string, any>> {
    const actor = this.requireActor(auth);
    return this.upsellService.destroyUpsell(actor.userId, actor.role, id);
  }

  @Post('provider/upsells/bookings/:bookingId/send-invitation')
  @HttpCode(HttpStatus.OK)
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('provider', 'admin')
  async sendUpsellInvitation(
    @CurrentUser() auth: AuthRequestContext,
    @Param('bookingId') bookingId: string,
  ): Promise<Record<string, any>> {
    const actor = this.requireActor(auth);
    return this.upsellService.triggerInvitationForBooking(actor.userId, actor.role, bookingId);
  }

  // ==================== INTERNAL AUTOMATION ROUTES ====================

  @Get('internal/upsells/list')
  @UseGuards(InternalTokenGuard)
  async getInternalUpsells(): Promise<Record<string, any>> {
    return this.upsellService.getInternalUpsells();
  }

  @Get('n8n/upsells/internal-list')
  @UseGuards(InternalTokenGuard)
  async getN8nInternalUpsells(): Promise<Record<string, any>> {
    return this.upsellService.getInternalUpsells();
  }

  private requireActor(auth: AuthRequestContext): { userId: string; role: UserRole } {
    const userId = auth?.user?.id;
    const role = auth?.user?.role;
    if (!userId || !role) {
      throw new ForbiddenException({
        success: false,
        message: 'Không xác định được danh tính người dùng.',
      });
    }
    return { userId, role };
  }
}
