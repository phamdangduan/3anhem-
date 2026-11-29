import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { MongoTransactionRunner } from '../../database/mongo-transaction.runner';
import { CreateHolidayDto, UpdateHolidayDto } from './dto/holiday.dto';
import { UpdateSettingsBatchDto } from './dto/update-settings-batch.dto';
import {
  serializeAdminHoliday,
  serializePublicHoliday,
  SystemHoliday,
  SystemHolidayDocument,
} from './schemas/system-holiday.schema';
import {
  serializeSystemSetting,
  SystemSetting,
  SystemSettingDocument,
} from './schemas/system-setting.schema';

@Injectable()
export class SystemConfigService {
  constructor(
    @InjectModel(SystemHoliday.name)
    private readonly holidayModel: Model<SystemHolidayDocument>,
    @InjectModel(SystemSetting.name)
    private readonly settingModel: Model<SystemSettingDocument>,
    private readonly transactionRunner: MongoTransactionRunner,
  ) {}

  async listAdminHolidays(yearParam?: string): Promise<Record<string, any>[]> {
    const year = yearParam && /^\d{4}$/.test(yearParam)
      ? Number(yearParam)
      : new Date().getUTCFullYear();

    const start = `${year}-01-01`;
    const end = `${year}-12-31`;

    const docs = await this.holidayModel
      .find({ date: { $gte: start, $lte: end } })
      .sort({ date: 1 })
      .lean();

    return docs.map(serializeAdminHoliday);
  }

  async listPublicHolidays(
    startDateParam?: string,
    endDateParam?: string,
  ): Promise<Record<string, any>[]> {
    const now = new Date();
    const defaultStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
      .toISOString()
      .slice(0, 10);
    const defaultEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0))
      .toISOString()
      .slice(0, 10);

    const startDate = startDateParam?.trim() || defaultStart;
    const endDate = endDateParam?.trim() || defaultEnd;

    this.assertValidIsoDate(startDate);
    this.assertValidIsoDate(endDate);

    const docs = await this.holidayModel
      .find({ date: { $gte: startDate, $lte: endDate } })
      .sort({ date: 1 })
      .lean();

    return docs.map(serializePublicHoliday);
  }

  async createHoliday(
    dto: CreateHolidayDto,
    createdByUserId: string | null,
  ): Promise<Record<string, any>> {
    this.assertValidIsoDate(dto.date);

    const existing = await this.holidayModel.findOne({ date: dto.date }).lean();
    if (existing) {
      throw new BadRequestException({
        success: false,
        message: `Ngày lễ ${dto.date} đã tồn tại trong hệ thống.`,
      });
    }

    try {
      const created = await this.holidayModel.create({
        id: uuidv4(),
        date: dto.date,
        name: dto.name.trim(),
        type: dto.type,
        description: dto.description ?? null,
        is_block_booking: Boolean(dto.is_block_booking ?? false),
        created_by: createdByUserId,
      });

      return serializeAdminHoliday(created.toObject());
    } catch (err: any) {
      if (err?.code === 11000) {
        throw new BadRequestException({
          success: false,
          message: `Ngày lễ ${dto.date} đã tồn tại trong hệ thống.`,
        });
      }
      throw err;
    }
  }

  async updateHoliday(id: string, dto: UpdateHolidayDto): Promise<Record<string, any>> {
    const holiday = await this.holidayModel.findOne({ id });
    if (!holiday) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy ngày đặc biệt.',
      });
    }

    if (dto.date !== undefined) {
      this.assertValidIsoDate(dto.date);
      if (dto.date !== holiday.date) {
        const collision = await this.holidayModel
          .findOne({ date: dto.date, id: { $ne: id } })
          .lean();
        if (collision) {
          throw new BadRequestException({
            success: false,
            message: `Ngày lễ ${dto.date} đã tồn tại trong hệ thống.`,
          });
        }
        holiday.date = dto.date;
      }
    }

    if (dto.name !== undefined) holiday.name = dto.name.trim();
    if (dto.type !== undefined) holiday.type = dto.type;
    if (dto.description !== undefined) holiday.description = dto.description;
    if (dto.is_block_booking !== undefined) {
      holiday.is_block_booking = dto.is_block_booking;
    }

    await holiday.save();
    return serializeAdminHoliday(holiday.toObject());
  }

  async deleteHoliday(id: string): Promise<void> {
    const res = await this.holidayModel.deleteOne({ id });
    if (res.deletedCount === 0) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy ngày đặc biệt.',
      });
    }
  }

  async listSettings(): Promise<Record<string, any>[]> {
    const docs = await this.settingModel.find().sort({ key: 1 }).lean();
    return docs.map(serializeSystemSetting);
  }

  async updateSettingsBatch(
    dto: UpdateSettingsBatchDto,
    adminUserId: string | null,
  ): Promise<void> {
    const entries = this.normalizeSettingsEntries(dto.settings);
    if (entries.length === 0) {
      return;
    }

    const now = new Date();
    await this.transactionRunner.runInTransaction(async (session) => {
      for (const [key, rawVal] of entries) {
        const stringValue = rawVal === null || rawVal === undefined ? '' : String(rawVal);
        const inferredType =
          typeof rawVal === 'boolean'
            ? 'boolean'
            : typeof rawVal === 'number'
              ? 'number'
              : 'string';

        await this.settingModel.updateOne(
          { key },
          {
            $set: {
              value: stringValue,
              updated_by: adminUserId,
              updated_at: now,
            },
            $setOnInsert: {
              key,
              type: inferredType,
              description: null,
            },
          },
          { upsert: true, session },
        );
      }
    });
  }

  private normalizeSettingsEntries(
    settings: Record<string, any> | Array<{ key: string; value: any }>,
  ): Array<[string, any]> {
    if (Array.isArray(settings)) {
      const pairs: Array<[string, any]> = [];
      for (const item of settings) {
        if (!item || typeof item.key !== 'string' || !item.key.trim()) {
          throw new BadRequestException({
            success: false,
            message: 'Mỗi cấu hình phải có key hợp lệ.',
          });
        }
        pairs.push([item.key.trim(), item.value]);
      }
      return pairs;
    }

    if (settings && typeof settings === 'object') {
      return Object.entries(settings)
        .filter(([key]) => typeof key === 'string' && key.trim().length > 0)
        .map(([key, value]) => [key.trim(), value]);
    }

    throw new BadRequestException({
      success: false,
      message: 'Định dạng settings không hợp lệ.',
    });
  }

  private assertValidIsoDate(dateStr: string): void {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      throw new BadRequestException({
        success: false,
        message: `Định dạng ngày không hợp lệ (${dateStr}). Yêu cầu YYYY-MM-DD.`,
      });
    }
    const [y, m, d] = dateStr.split('-').map(Number);
    const parsed = new Date(Date.UTC(y, m - 1, d));
    if (
      parsed.getUTCFullYear() !== y ||
      parsed.getUTCMonth() + 1 !== m ||
      parsed.getUTCDate() !== d
    ) {
      throw new BadRequestException({
        success: false,
        message: `Ngày dương lịch không tồn tại: ${dateStr}.`,
      });
    }
  }
}
