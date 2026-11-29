import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import * as crypto from 'crypto';
import * as fs from 'fs';
import { ClientSession, Connection, Model } from 'mongoose';
import * as path from 'path';
import { v4 as uuidv4 } from 'uuid';
import {
  escapeRegExp,
  resolveMediaUrl,
  slugify,
  toIsoTimestamp,
} from '../../common/utils/string.util';
import { MongoTransactionRunner } from '../../database/mongo-transaction.runner';
import { User, UserDocument } from '../auth/schemas/user.schema';
import { Category, CategoryDocument } from '../catalog/schemas/category.schema';
import { Location, LocationDocument } from '../catalog/schemas/location.schema';
import { OutboxService } from '../outbox/outbox.service';
import { ProviderProfile, ProviderProfileDocument } from '../profile/schemas/provider-profile.schema';
import { SystemConfigService } from '../system-config/system-config.service';
import {
  BatchAvailabilityDto,
  CreateRoomTypeDto,
  CreateScheduleDto,
  UpdateRoomTypeDto,
  UpdateScheduleDto,
} from './dto/schedule-room-availability.dto';
import {
  AdminCreateServiceDto,
  AdminUpdateServiceDto,
  ModerateServiceDto,
  ProviderCreateServiceDto,
  ProviderUpdateServiceDto,
  ServiceSearchDto,
  UpdateAmenitiesDto,
  UpdateServiceStatusDto,
} from './dto/service.dto';
import {
  HotelRoomType,
  HotelRoomTypeDocument,
  serializeRoomType,
} from './schemas/hotel-room-type.schema';
import {
  serializeAvailability,
  ServiceAvailability,
  ServiceAvailabilityDocument,
} from './schemas/service-availability.schema';
import {
  extractServiceAppends,
  serializeServiceMedia,
  Service,
  ServiceDocument,
  ServiceMediaEmbed,
  ServiceScheduleEmbed,
  ServiceType,
} from './schemas/service.schema';

@Injectable()
export class ServiceService {
  private readonly appUrl: string;
  private readonly uploadRoot: string;

  constructor(
    @InjectModel(Service.name) private readonly serviceModel: Model<ServiceDocument>,
    @InjectModel(HotelRoomType.name) private readonly roomTypeModel: Model<HotelRoomTypeDocument>,
    @InjectModel(ServiceAvailability.name)
    private readonly availabilityModel: Model<ServiceAvailabilityDocument>,
    @InjectModel(ProviderProfile.name)
    private readonly providerProfileModel: Model<ProviderProfileDocument>,
    @InjectModel(Category.name) private readonly categoryModel: Model<CategoryDocument>,
    @InjectModel(Location.name) private readonly locationModel: Model<LocationDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly transactionRunner: MongoTransactionRunner,
    private readonly outboxService: OutboxService,
    private readonly systemConfigService: SystemConfigService,
    private readonly configService: ConfigService,
  ) {
    this.appUrl = this.configService.get<string>('APP_URL', '');
    this.uploadRoot = path.resolve(
      this.configService.get<string>('UPLOAD_ROOT', path.resolve(process.cwd(), 'storage/uploads')),
    );
  }

  // ==================== PUBLIC / GENERAL ====================

  async searchPublic(dto: ServiceSearchDto): Promise<Record<string, any>[]> {
    if (
      dto.price_min !== undefined &&
      dto.price_max !== undefined &&
      dto.price_max <= dto.price_min
    ) {
      throw new BadRequestException({
        success: false,
        message: 'Giá tối đa phải lớn hơn giá tối thiểu.',
      });
    }

    if (dto.location_id !== undefined) {
      const locExists = await this.locationModel.exists({ id: dto.location_id });
      if (!locExists) {
        throw new BadRequestException({
          success: false,
          message: 'Địa điểm bạn chọn không tồn tại.',
        });
      }
    }

    const filter: Record<string, any> = { status: 'active', deleted_at: null };
    if (dto.keyword) {
      const escaped = escapeRegExp(dto.keyword.trim());
      filter.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { description: { $regex: escaped, $options: 'i' } },
      ];
    }
    if (dto.location_id !== undefined) filter.location_id = dto.location_id;
    if (dto.category_id !== undefined) filter.category_id = dto.category_id;
    if (dto.price_min !== undefined || dto.price_max !== undefined) {
      filter.base_price = {};
      if (dto.price_min !== undefined) filter.base_price.$gte = dto.price_min;
      if (dto.price_max !== undefined) filter.base_price.$lte = dto.price_max;
    }

    const limit = dto.limit ?? 20;
    const docs = await this.serviceModel
      .find(filter)
      .sort({ created_at: -1 })
      .limit(limit)
      .lean();

    return this.hydrateServicesList(docs, { coverMediaOnly: true, includeLocation: true });
  }

  async getPublicDetailBySlug(slug: string): Promise<Record<string, any>> {
    const service = await this.serviceModel
      .findOne({ slug, status: 'active', deleted_at: null })
      .lean();

    if (!service) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy chi tiết dịch vụ',
      });
    }

    const today = new Date().toISOString().slice(0, 10);
    const [provider, location, category, roomTypes, availabilities, reviews] = await Promise.all([
      this.providerProfileModel.findOne({ id: service.provider_id }).lean(),
      service.location_id ? this.locationModel.findOne({ id: service.location_id }).lean() : null,
      service.category_id ? this.categoryModel.findOne({ id: service.category_id }).lean() : null,
      this.roomTypeModel.find({ service_id: service.id }).lean(),
      this.availabilityModel
        .find({
          service_id: service.id,
          available_date: { $gte: today },
          is_blocked: false,
        })
        .sort({ available_date: 1 })
        .lean(),
      this.readReviewsIfExists(service.id),
    ]);

    const providerUser = provider
      ? await this.userModel.findOne({ id: provider.user_id }).lean()
      : null;

    const mappedRooms = roomTypes.map(serializeRoomType);
    const appends = extractServiceAppends(service, mappedRooms);

    return {
      id: service.id,
      name: service.name,
      slug: service.slug,
      type: service.type,
      status: service.status,
      description: service.description ?? '',
      base_price: Number(service.base_price ?? 0),
      price_unit: service.price_unit,
      ...appends,
      address: service.address ?? '',
      rating_avg: Number(service.rating_avg ?? 0),
      total_reviews: reviews.length,
      total_bookings: Number(service.total_bookings ?? 0),
      amenities: service.amenities ?? [],
      includes: service.includes ?? [],
      excludes: service.excludes ?? [],
      tags: service.tags ?? [],
      media: (service.media ?? []).map((m) => serializeServiceMedia(m, this.appUrl)),
      schedules: [...(service.schedules ?? [])]
        .sort((a, b) => Number(a.day_number) - Number(b.day_number))
        .map((s) => ({
          id: s.id,
          day_number: Number(s.day_number),
          title: s.title,
          description: s.description ?? null,
          activities: s.activities ?? [],
        })),
      provider: provider
        ? {
            id: provider.id,
            business_name: provider.business_name,
            contact_phone: provider.phone ?? null,
            avatar_url: resolveMediaUrl(providerUser?.avatar_url, this.appUrl),
            user_id: provider.user_id,
          }
        : null,
      location: location
        ? { id: Number(location.id), name: location.name, slug: location.slug }
        : null,
      category: category
        ? { id: Number(category.id), name: category.name, slug: category.slug }
        : null,
      reviews,
      room_types: mappedRooms,
      availabilities: availabilities.map(serializeAvailability),
    };
  }

  async getPublicLatest(limitParam?: string): Promise<Record<string, any>[]> {
    const limit = Math.min(50, Math.max(1, Number(limitParam ?? 10) || 10));
    const docs = await this.serviceModel
      .find({ status: 'active', deleted_at: null })
      .sort({ created_at: -1 })
      .limit(limit)
      .lean();

    return this.hydrateServicesList(docs, { coverMediaOnly: true, includeLocation: true });
  }

  // ==================== N8N INTERNAL SERVICE HELPERS ====================

  async getN8nHotels(locationIdParam?: string): Promise<Record<string, any>[]> {
    const filter: Record<string, any> = { type: 'hotel', status: 'active', deleted_at: null };
    if (locationIdParam && !Number.isNaN(Number(locationIdParam))) {
      filter.location_id = Number(locationIdParam);
    }

    let docs = await this.serviceModel.find(filter).limit(20).lean();
    if (docs.length === 0) {
      docs = await this.serviceModel
        .find({ type: 'hotel', status: 'active', deleted_at: null })
        .limit(3)
        .lean();
    }

    const hydrated = await this.hydrateServicesList(docs, { includeLocation: true });
    return hydrated.map((item) => ({
      ...item,
      media: (item.media ?? []).map((m: Record<string, any>) => ({
        ...m,
        image_url: m.url,
      })),
    }));
  }

  async getN8nServices(): Promise<Record<string, any>[]> {
    let docs = await this.serviceModel
      .find({ type: 'tour', status: 'active', deleted_at: null })
      .sort({ created_at: -1 })
      .limit(3)
      .lean();

    if (docs.length === 0) {
      docs = await this.serviceModel
        .find({ type: 'tour', status: 'active', deleted_at: null })
        .limit(3)
        .lean();
    }

    const hydrated = await this.hydrateServicesList(docs, { includeLocation: true });
    return hydrated.map((item) => ({
      ...item,
      media: (item.media ?? []).map((m: Record<string, any>) => ({
        ...m,
        image_url: m.url,
      })),
    }));
  }

  // ==================== PROVIDER SERVICES ====================

  async listProviderServices(
    userId: string,
    query: { page?: string; per_page?: string; search?: string; type?: string },
  ): Promise<Record<string, any>> {
    const provider = await this.providerProfileModel.findOne({ user_id: userId }).lean();
    if (!provider) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy thông tin nhà cung cấp.',
      });
    }

    const filter: Record<string, any> = { provider_id: provider.id, deleted_at: null };
    if (query.search && query.search.trim()) {
      filter.name = { $regex: escapeRegExp(query.search.trim()), $options: 'i' };
    }
    if (query.type && query.type !== 'all') {
      filter.type = query.type;
    }

    const page = Math.max(1, Number(query.page ?? 1) || 1);
    const perPage = Math.min(100, Math.max(1, Number(query.per_page ?? 8) || 8));

    const [total, items] = await Promise.all([
      this.serviceModel.countDocuments(filter),
      this.serviceModel
        .find(filter)
        .sort({ created_at: -1 })
        .skip((page - 1) * perPage)
        .limit(perPage)
        .lean(),
    ]);

    const data = await this.hydrateServicesList(items, {
      includeLocation: true,
      includeCategory: true,
      includeRoomTypes: true,
    });

    return {
      success: true,
      data,
      meta: {
        current_page: page,
        last_page: Math.max(1, Math.ceil(total / perPage)),
        per_page: perPage,
        total,
      },
    };
  }

  async getProviderServicesWithRoomTypes(userId: string): Promise<Record<string, any>[]> {
    const provider = await this.providerProfileModel.findOne({ user_id: userId }).lean();
    if (!provider) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy nhà cung cấp.',
      });
    }

    const services = await this.serviceModel
      .find({ provider_id: provider.id, deleted_at: null })
      .sort({ created_at: -1 })
      .lean();
    const serviceIds = services.map((s) => s.id);
    const rooms =
      serviceIds.length > 0
        ? await this.roomTypeModel.find({ service_id: { $in: serviceIds } }).lean()
        : [];

    const roomMap = new Map<string, Record<string, any>[]>();
    for (const rt of rooms) {
      const list = roomMap.get(rt.service_id) ?? [];
      list.push({
        id: rt.id,
        service_id: rt.service_id,
        name: rt.name,
        base_price: Number(rt.base_price),
        capacity_adults: Number(rt.capacity_adults),
      });
      roomMap.set(rt.service_id, list);
    }

    return services.map((s) => ({
      id: s.id,
      name: s.name,
      type: s.type,
      base_price: Number(s.base_price),
      room_types: roomMap.get(s.id) ?? [],
    }));
  }

  async providerCreateService(
    userId: string,
    dto: ProviderCreateServiceDto,
  ): Promise<Record<string, any>> {
    const slug = `${slugify(dto.name)}-${crypto.randomBytes(3).toString('hex')}`;
    const serviceId = uuidv4();
    const mediaEmbeds = this.buildMediaEmbeds(dto.images ?? []);
    const detailSubdocs = this.buildDetailSubdocs(dto.type, dto);

    await this.transactionRunner.runInTransaction(async (session) => {
      const provider = await this.providerProfileModel
        .findOne({ user_id: userId })
        .session(session)
        .lean();
      if (!provider) {
        throw new ForbiddenException({
          success: false,
          message: 'Lỗi xác thực nhà cung cấp: Không tìm thấy hồ sơ nhà cung cấp.',
        });
      }

      await this.assertValidCatalogRefs(dto.category_id, dto.location_id, session);

      const doc = new this.serviceModel({
        id: serviceId,
        provider_id: provider.id,
        name: dto.name,
        slug,
        type: dto.type,
        category_id: dto.category_id ?? null,
        location_id: dto.location_id ?? null,
        base_price: dto.base_price,
        description: dto.description ?? '',
        address: dto.address ?? '',
        price_unit: dto.price_unit ?? 'per_person',
        latitude: dto.latitude ?? null,
        longitude: dto.longitude ?? null,
        status: 'pending_review',
        media: mediaEmbeds,
        schedules: [],
        ...detailSubdocs,
        deleted_at: null,
      });
      await doc.save({ session });

      if (dto.type === 'hotel') {
        await new this.roomTypeModel({
          id: uuidv4(),
          service_id: serviceId,
          name: 'Phòng Tiêu Chuẩn',
          rank: 'standard',
          description: 'Phòng tiêu chuẩn được tạo tự động từ thông tin cơ bản.',
          base_price: dto.base_price,
          inventory: 1,
          capacity_adults: 2,
          total_bedrooms: 1,
          total_bathrooms: 1,
          status: 'active',
        }).save({ session });
      } else if (dto.type === 'homestay') {
        await new this.roomTypeModel({
          id: uuidv4(),
          service_id: serviceId,
          name: 'Nguyên căn',
          rank: 'entire_property',
          description: 'Căn mặc định được tạo tự động.',
          base_price: dto.base_price,
          inventory: 1,
          capacity_adults: dto.max_guests ?? 2,
          total_bedrooms: dto.total_bedrooms ?? 1,
          total_bathrooms: dto.total_bathrooms ?? 1,
          status: 'active',
        }).save({ session });
      }

      const [hydrated] = await this.hydrateServicesList([doc.toObject()], {
        includeLocation: true,
        includeCategory: true,
        includeProvider: true,
        includeRoomTypes: true,
        session,
      });

      await this.outboxService.enqueue(session, {
        idempotency_key: `admin-svc-updated:created:${serviceId}:${uuidv4()}`,
        aggregate_type: 'service',
        aggregate_id: serviceId,
        dispatch_type: 'soketi',
        channel: 'admin.services',
        event_name: 'AdminServiceUpdated',
        payload: {
          service_id: serviceId,
          service_name: dto.name,
          service: hydrated,
          action: 'created',
          time: new Date().toISOString(),
        },
      });
    });

    const created = await this.serviceModel.findOne({ id: serviceId }).lean();
    const [data] = await this.hydrateServicesList([created!], {
      includeLocation: true,
      includeCategory: true,
      includeRoomTypes: true,
    });

    return {
      success: true,
      message: 'Đã tạo dịch vụ thành công, vui lòng chờ Admin duyệt.',
      data,
    };
  }

  async providerGetService(userId: string, serviceId: string): Promise<Record<string, any>> {
    const service = await this.getOwnedProviderService(userId, serviceId);
    const [data] = await this.hydrateServicesList([service.toObject()], {
      includeLocation: true,
      includeCategory: true,
      includeSchedules: true,
      includeRoomTypes: true,
    });
    return { success: true, data };
  }

  async providerUpdateService(
    userId: string,
    serviceId: string,
    dto: ProviderUpdateServiceDto,
  ): Promise<Record<string, any>> {
    let removedUrls: string[] = [];

    await this.transactionRunner.runInTransaction(async (session) => {
      // Reset per-attempt transient state on WiredTiger transaction retries
      removedUrls = [];

      const provider = await this.providerProfileModel
        .findOne({ user_id: userId })
        .session(session)
        .lean();
      if (!provider) {
        throw new ForbiddenException({
          success: false,
          message: 'Không tìm thấy thông tin nhà cung cấp.',
        });
      }

      await this.assertValidCatalogRefs(dto.category_id, dto.location_id, session);

      const service = await this.serviceModel
        .findOne({ id: serviceId, deleted_at: null })
        .session(session);
      if (!service) {
        throw new NotFoundException({ success: false, message: 'Không tìm thấy dịch vụ' });
      }
      if (service.provider_id !== provider.id) {
        throw new ForbiddenException({
          success: false,
          message: 'Bạn không có quyền sửa dịch vụ này.',
        });
      }

      if (dto.name !== undefined) service.name = dto.name;
      if (dto.type !== undefined) service.type = dto.type;
      if (dto.category_id !== undefined) service.category_id = dto.category_id;
      if (dto.location_id !== undefined) service.location_id = dto.location_id;
      if (dto.base_price !== undefined) service.base_price = dto.base_price;
      if (dto.description !== undefined) service.description = dto.description;
      if (dto.address !== undefined) service.address = dto.address;
      if (dto.price_unit !== undefined) service.price_unit = dto.price_unit;
      if (dto.latitude !== undefined) service.latitude = dto.latitude;
      if (dto.longitude !== undefined) service.longitude = dto.longitude;

      service.status = 'pending_review';
      this.applyDetailUpdates(service, dto);

      if (dto.images !== undefined) {
        const cleanUrls = dto.images.filter((u) => typeof u === 'string' && u.trim().length > 0);
        const oldUrls = (service.media ?? []).map((m) => m.url);
        removedUrls = oldUrls.filter((u) => !cleanUrls.includes(u));
        service.media = this.buildMediaEmbeds(cleanUrls);
      }

      await service.save({ session });

      if (service.type === 'homestay') {
        const defaultRoom = await this.roomTypeModel
          .findOne({ service_id: serviceId, name: 'Nguyên căn' })
          .session(session);
        if (defaultRoom) {
          if (dto.max_guests !== undefined && dto.max_guests !== null) {
            defaultRoom.capacity_adults = dto.max_guests;
          }
          if (dto.total_bedrooms !== undefined && dto.total_bedrooms !== null) {
            defaultRoom.total_bedrooms = dto.total_bedrooms;
          }
          if (dto.total_bathrooms !== undefined && dto.total_bathrooms !== null) {
            defaultRoom.total_bathrooms = dto.total_bathrooms;
          }
          if (dto.base_price !== undefined) {
            defaultRoom.base_price = dto.base_price;
          }
          await defaultRoom.save({ session });
        }
      }

      const [hydrated] = await this.hydrateServicesList([service.toObject()], {
        includeLocation: true,
        includeCategory: true,
        includeProvider: true,
        includeRoomTypes: true,
        session,
      });

      const opKey = uuidv4();
      await this.outboxService.enqueue(session, {
        idempotency_key: `admin-svc-updated:updated:${serviceId}:${opKey}`,
        aggregate_type: 'service',
        aggregate_id: serviceId,
        dispatch_type: 'soketi',
        channel: 'admin.services',
        event_name: 'AdminServiceUpdated',
        payload: {
          service_id: serviceId,
          service_name: service.name,
          service: hydrated,
          action: 'updated',
          time: new Date().toISOString(),
        },
      });

      await this.outboxService.enqueue(session, {
        idempotency_key: `public-svc-status:pending_review:${serviceId}:${opKey}`,
        aggregate_type: 'service',
        aggregate_id: serviceId,
        dispatch_type: 'soketi',
        channel: 'services',
        event_name: 'PublicServiceStatusUpdated',
        payload: {
          service_id: serviceId,
          status: 'pending_review',
          time: new Date().toISOString(),
        },
      });
    });

    for (const url of removedUrls) {
      await this.tryRemoveOwnedUpload(url);
    }

    const updated = await this.serviceModel.findOne({ id: serviceId }).lean();
    const [data] = await this.hydrateServicesList([updated!], {
      includeLocation: true,
      includeCategory: true,
      includeRoomTypes: true,
    });

    return {
      success: true,
      message: 'Cập nhật dịch vụ thành công, vui lòng chờ Admin duyệt lại.',
      data,
    };
  }

  async providerDeleteService(userId: string, serviceId: string): Promise<Record<string, any>> {
    let mediaUrls: string[] = [];
    let serviceName = '';

    await this.transactionRunner.runInTransaction(async (session) => {
      mediaUrls = [];
      serviceName = '';

      const provider = await this.providerProfileModel
        .findOne({ user_id: userId })
        .session(session)
        .lean();
      if (!provider) {
        throw new ForbiddenException({
          success: false,
          message: 'Không tìm thấy thông tin nhà cung cấp.',
        });
      }

      const service = await this.serviceModel
        .findOne({ id: serviceId, deleted_at: null })
        .session(session);
      if (!service) {
        throw new NotFoundException({ success: false, message: 'Không tìm thấy dịch vụ' });
      }
      if (service.provider_id !== provider.id) {
        throw new ForbiddenException({
          success: false,
          message: 'Bạn không có quyền xóa dịch vụ này.',
        });
      }

      mediaUrls = (service.media ?? []).map((m) => m.url);
      serviceName = service.name;
      service.deleted_at = new Date();
      await service.save({ session });

      const opKey = uuidv4();
      await this.outboxService.enqueue(session, {
        idempotency_key: `admin-svc-updated:deleted:${serviceId}:${opKey}`,
        aggregate_type: 'service',
        aggregate_id: serviceId,
        dispatch_type: 'soketi',
        channel: 'admin.services',
        event_name: 'AdminServiceUpdated',
        payload: {
          service_id: serviceId,
          service_name: serviceName,
          service: null,
          action: 'deleted',
          time: new Date().toISOString(),
        },
      });

      await this.outboxService.enqueue(session, {
        idempotency_key: `public-svc-status:deleted:${serviceId}:${opKey}`,
        aggregate_type: 'service',
        aggregate_id: serviceId,
        dispatch_type: 'soketi',
        channel: 'services',
        event_name: 'PublicServiceStatusUpdated',
        payload: {
          service_id: serviceId,
          status: 'deleted',
          time: new Date().toISOString(),
        },
      });
    });

    for (const url of mediaUrls) {
      await this.tryRemoveOwnedUpload(url);
    }

    return {
      success: true,
      message: 'Đã xóa dịch vụ thành công.',
    };
  }

  // ==================== SCHEDULES, AMENITIES, ROOM TYPES, AVAILABILITY ====================

  async getSchedules(userId: string, serviceId: string): Promise<Record<string, any>> {
    const service = await this.getOwnedProviderService(userId, serviceId);
    const sorted = [...(service.schedules ?? [])].sort(
      (a, b) => Number(a.day_number) - Number(b.day_number),
    );
    return { success: true, data: sorted };
  }

  async storeSchedule(
    userId: string,
    serviceId: string,
    dto: CreateScheduleDto,
  ): Promise<Record<string, any>> {
    const service = await this.getOwnedProviderService(userId, serviceId);
    const schedule: ServiceScheduleEmbed = {
      id: uuidv4(),
      day_number: dto.day_number,
      title: dto.title,
      description: dto.description ?? null,
      activities: dto.activities ?? [],
      meals: dto.meals ?? [],
      created_at: new Date(),
    };
    service.schedules = [...(service.schedules ?? []), schedule];
    service.markModified('schedules');
    await service.save();

    return { success: true, data: schedule };
  }

  async updateSchedule(
    userId: string,
    serviceId: string,
    scheduleId: string,
    dto: UpdateScheduleDto,
  ): Promise<Record<string, any>> {
    const service = await this.getOwnedProviderService(userId, serviceId);
    const schedules = [...(service.schedules ?? [])];
    const idx = schedules.findIndex((s) => s.id === scheduleId);
    if (idx === -1) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy ngày lịch trình.',
      });
    }

    const updated: ServiceScheduleEmbed = {
      ...schedules[idx],
      ...(dto.day_number !== undefined ? { day_number: dto.day_number } : {}),
      ...(dto.title !== undefined ? { title: dto.title } : {}),
      ...(dto.description !== undefined ? { description: dto.description } : {}),
      ...(dto.activities !== undefined ? { activities: dto.activities } : {}),
      ...(dto.meals !== undefined ? { meals: dto.meals } : {}),
    };
    schedules[idx] = updated;
    service.schedules = schedules;
    service.markModified('schedules');
    await service.save();

    return { success: true, data: updated };
  }

  async destroySchedule(
    userId: string,
    serviceId: string,
    scheduleId: string,
  ): Promise<Record<string, any>> {
    const service = await this.getOwnedProviderService(userId, serviceId);
    const schedules = service.schedules ?? [];
    if (!schedules.some((s) => s.id === scheduleId)) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy ngày lịch trình.',
      });
    }
    service.schedules = schedules.filter((s) => s.id !== scheduleId);
    service.markModified('schedules');
    await service.save();

    return { success: true, message: 'Đã xóa ngày trong lịch trình.' };
  }

  async updateAmenities(
    userId: string,
    serviceId: string,
    dto: UpdateAmenitiesDto,
  ): Promise<Record<string, any>> {
    const service = await this.getOwnedProviderService(userId, serviceId);

    if (dto.amenities !== undefined) service.amenities = dto.amenities;
    if (dto.includes !== undefined) service.includes = dto.includes;
    if (dto.excludes !== undefined) service.excludes = dto.excludes;
    if (dto.tags !== undefined) service.tags = dto.tags;

    await service.save();
    const [data] = await this.hydrateServicesList([service.toObject()]);
    return {
      success: true,
      message: 'Đã cập nhật tiện nghi dịch vụ.',
      data,
    };
  }

  async getRoomTypes(userId: string, serviceId: string): Promise<Record<string, any>> {
    await this.getOwnedProviderService(userId, serviceId);
    const roomTypes = await this.roomTypeModel.find({ service_id: serviceId }).lean();
    return { success: true, data: roomTypes.map(serializeRoomType) };
  }

  async storeRoomType(
    userId: string,
    serviceId: string,
    dto: CreateRoomTypeDto,
  ): Promise<Record<string, any>> {
    await this.getOwnedProviderService(userId, serviceId);
    const created = await this.roomTypeModel.create({
      id: uuidv4(),
      service_id: serviceId,
      name: dto.name,
      rank: dto.rank ?? 'standard',
      description: dto.description ?? null,
      base_price: dto.base_price,
      inventory: dto.inventory,
      capacity_adults: dto.capacity_adults,
      total_bedrooms: dto.total_bedrooms ?? 1,
      total_bathrooms: dto.total_bathrooms ?? 1,
      amenities: dto.amenities ?? [],
      images: dto.images ?? [],
      status: 'active',
    });

    return {
      success: true,
      message: 'Đã tạo loại phòng thành công.',
      data: serializeRoomType(created.toObject()),
    };
  }

  async updateRoomType(
    userId: string,
    serviceId: string,
    roomTypeId: string,
    dto: UpdateRoomTypeDto,
  ): Promise<Record<string, any>> {
    await this.getOwnedProviderService(userId, serviceId);
    const roomType = await this.roomTypeModel.findOne({ id: roomTypeId, service_id: serviceId });
    if (!roomType) {
      throw new NotFoundException({ success: false, message: 'Không tìm thấy loại phòng.' });
    }

    if (dto.name !== undefined) roomType.name = dto.name;
    if (dto.rank !== undefined) roomType.rank = dto.rank;
    if (dto.description !== undefined) roomType.description = dto.description;
    if (dto.base_price !== undefined) roomType.base_price = dto.base_price;
    if (dto.inventory !== undefined) roomType.inventory = dto.inventory;
    if (dto.capacity_adults !== undefined) roomType.capacity_adults = dto.capacity_adults;
    if (dto.total_bedrooms !== undefined && dto.total_bedrooms !== null) {
      roomType.total_bedrooms = dto.total_bedrooms;
    }
    if (dto.total_bathrooms !== undefined && dto.total_bathrooms !== null) {
      roomType.total_bathrooms = dto.total_bathrooms;
    }
    if (dto.amenities !== undefined) roomType.amenities = dto.amenities;
    if (dto.images !== undefined) roomType.images = dto.images;
    if (dto.status !== undefined) roomType.status = dto.status;

    await roomType.save();
    return {
      success: true,
      message: 'Cập nhật loại phòng thành công.',
      data: serializeRoomType(roomType.toObject()),
    };
  }

  async destroyRoomType(
    userId: string,
    serviceId: string,
    roomTypeId: string,
  ): Promise<Record<string, any>> {
    await this.getOwnedProviderService(userId, serviceId);
    const res = await this.roomTypeModel.deleteOne({ id: roomTypeId, service_id: serviceId });
    if (res.deletedCount === 0) {
      throw new NotFoundException({ success: false, message: 'Không tìm thấy loại phòng.' });
    }
    return { success: true, message: 'Đã xóa loại phòng thành công.' };
  }

  async getAvailability(
    userId: string,
    serviceId: string,
    startDateParam?: string,
    endDateParam?: string,
  ): Promise<Record<string, any>> {
    await this.getOwnedProviderService(userId, serviceId);

    const now = new Date();
    const startDate = startDateParam?.trim() || now.toISOString().slice(0, 10);
    const endDefault = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const endDate = endDateParam?.trim() || endDefault;

    this.assertValidIsoDate(startDate);
    this.assertValidIsoDate(endDate);

    const [availability, systemHolidays] = await Promise.all([
      this.availabilityModel
        .find({
          service_id: serviceId,
          available_date: { $gte: startDate, $lte: endDate },
        })
        .sort({ available_date: 1 })
        .lean(),
      this.systemConfigService.listPublicHolidays(startDate, endDate),
    ]);

    return {
      success: true,
      data: availability.map(serializeAvailability),
      system_holidays: systemHolidays,
    };
  }

  async updateAvailabilityBatch(
    userId: string,
    serviceId: string,
    dto: BatchAvailabilityDto,
  ): Promise<Record<string, any>> {
    await this.getOwnedProviderService(userId, serviceId);

    for (const d of dto.dates) {
      this.assertValidIsoDate(d);
    }

    const isBlocked = Boolean(dto.is_blocked ?? false);
    const blockReason = isBlocked ? (dto.block_reason ?? null) : null;
    const blockType = isBlocked ? (dto.block_type ?? null) : null;

    await this.transactionRunner.runInTransaction(async (session) => {
      for (const availableDate of dto.dates) {
        await this.availabilityModel.updateOne(
          { service_id: serviceId, available_date: availableDate },
          {
            $set: {
              total_slots: dto.total_slots,
              price_override: dto.price_override ?? null,
              is_blocked: isBlocked,
              block_reason: blockReason,
              block_type: blockType,
            },
            $setOnInsert: {
              id: uuidv4(),
              service_id: serviceId,
              available_date: availableDate,
              booked_slots: 0,
            },
          },
          { upsert: true, session },
        );
      }
    });

    return {
      success: true,
      message: 'Cập nhật trạng thái khả dụng thành công.',
    };
  }

  // ==================== ADMIN SERVICES & INTERNAL MODERATION ====================

  async listAdminServices(query: {
    page?: string;
    per_page?: string;
    type?: string;
    status?: string;
    search?: string;
  }): Promise<Record<string, any>> {
    const match: Record<string, any> = { deleted_at: null };
    if (query.type && query.type.trim()) match.type = query.type.trim();
    if (query.status && query.status.trim()) match.status = query.status.trim();
    if (query.search && query.search.trim()) {
      const escaped = escapeRegExp(query.search.trim());
      match.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { slug: { $regex: escaped, $options: 'i' } },
        { address: { $regex: escaped, $options: 'i' } },
      ];
    }

    const page = Math.max(1, Number(query.page ?? 1) || 1);
    const perPage = Math.min(100, Math.max(1, Number(query.per_page ?? 20) || 20));

    const [aggResult] = await this.serviceModel.aggregate([
      { $match: match },
      {
        $addFields: {
          _review_priority: { $cond: [{ $eq: ['$status', 'pending_review'] }, 0, 1] },
        },
      },
      { $sort: { _review_priority: 1, created_at: -1 } },
      {
        $facet: {
          metadata: [{ $count: 'total' }],
          items: [{ $skip: (page - 1) * perPage }, { $limit: perPage }],
        },
      },
    ]);

    const total = Number(aggResult?.metadata?.[0]?.total ?? 0);
    const items = (aggResult?.items ?? []) as Service[];
    const data = await this.hydrateServicesList(items, {
      includeProvider: true,
      includeCategory: true,
      includeLocation: true,
    });

    return {
      success: true,
      data,
      meta: {
        current_page: page,
        last_page: Math.max(1, Math.ceil(total / perPage)),
        per_page: perPage,
        total,
      },
    };
  }

  async adminGetService(id: string): Promise<Record<string, any>> {
    const service = await this.serviceModel.findOne({ id, deleted_at: null }).lean();
    if (!service) {
      throw new NotFoundException({ success: false, message: 'Không tìm thấy dịch vụ' });
    }

    const [hydrated] = await this.hydrateServicesList([service], {
      includeProvider: true,
      includeCategory: true,
      includeLocation: true,
      includeSchedules: true,
      includeRoomTypes: true,
    });
    const reviews = await this.readReviewsIfExists(id);

    return {
      success: true,
      data: {
        ...hydrated,
        reviews,
      },
    };
  }

  async adminCreateService(dto: AdminCreateServiceDto): Promise<Record<string, any>> {
    const slug = `${slugify(dto.name)}-${crypto.randomBytes(3).toString('hex')}`;
    const serviceId = uuidv4();
    const detailSubdocs = this.buildDetailSubdocs(dto.type, dto);
    let saved!: Service;

    await this.transactionRunner.runInTransaction(async (session) => {
      const providerExists = await this.providerProfileModel
        .exists({ id: dto.provider_id })
        .session(session);
      if (!providerExists) {
        throw new BadRequestException({
          success: false,
          message: 'Hồ sơ nhà cung cấp không tồn tại.',
        });
      }

      await this.assertValidCatalogRefs(dto.category_id, dto.location_id, session);

      const created = new this.serviceModel({
        id: serviceId,
        provider_id: dto.provider_id,
        name: dto.name,
        slug,
        type: dto.type,
        category_id: dto.category_id ?? null,
        location_id: dto.location_id ?? null,
        base_price: dto.base_price,
        description: dto.description ?? '',
        address: dto.address ?? '',
        price_unit: dto.price_unit ?? 'per_person',
        status: dto.status ?? 'active',
        amenities: dto.amenities ?? [],
        includes: dto.includes ?? [],
        excludes: dto.excludes ?? [],
        media: this.buildMediaEmbeds(dto.images ?? []),
        schedules: [],
        ...detailSubdocs,
        deleted_at: null,
      });
      await created.save({ session });
      saved = created.toObject();

      const [hydrated] = await this.hydrateServicesList([saved], {
        includeProvider: true,
        includeCategory: true,
        includeLocation: true,
        session,
      });

      const opKey = uuidv4();
      await this.outboxService.enqueue(session, {
        idempotency_key: `admin-svc-updated:created:${serviceId}:${opKey}`,
        aggregate_type: 'service',
        aggregate_id: serviceId,
        dispatch_type: 'soketi',
        channel: 'admin.services',
        event_name: 'AdminServiceUpdated',
        payload: {
          service_id: serviceId,
          service_name: saved.name,
          service: hydrated,
          action: 'created',
          time: new Date().toISOString(),
        },
      });

      if (saved.status === 'active') {
        await this.outboxService.enqueue(session, {
          idempotency_key: `public-svc-status:created:${serviceId}:${opKey}`,
          aggregate_type: 'service',
          aggregate_id: serviceId,
          dispatch_type: 'soketi',
          channel: 'services',
          event_name: 'PublicServiceStatusUpdated',
          payload: {
            service_id: serviceId,
            status: saved.status,
            time: new Date().toISOString(),
          },
        });
      }
    });

    const [data] = await this.hydrateServicesList([saved], {
      includeProvider: true,
      includeCategory: true,
      includeLocation: true,
    });

    return {
      success: true,
      message: 'Tạo dịch vụ thành công',
      data,
    };
  }

  async adminUpdateService(id: string, dto: AdminUpdateServiceDto): Promise<Record<string, any>> {
    let saved!: Service;

    await this.transactionRunner.runInTransaction(async (session) => {
      const service = await this.serviceModel.findOne({ id, deleted_at: null }).session(session);
      if (!service) {
        throw new NotFoundException({ success: false, message: 'Không tìm thấy dịch vụ' });
      }

      await this.assertValidCatalogRefs(dto.category_id, dto.location_id, session);

      if (dto.name !== undefined && dto.name !== service.name) {
        service.name = dto.name;
        service.slug = `${slugify(dto.name)}-${crypto.randomBytes(3).toString('hex')}`;
      }
      if (dto.type !== undefined) service.type = dto.type;
      if (dto.category_id !== undefined) service.category_id = dto.category_id;
      if (dto.location_id !== undefined) service.location_id = dto.location_id;
      if (dto.base_price !== undefined) service.base_price = dto.base_price;
      if (dto.description !== undefined) service.description = dto.description;
      if (dto.address !== undefined) service.address = dto.address;
      if (dto.price_unit !== undefined) service.price_unit = dto.price_unit;
      if (dto.status !== undefined) service.status = dto.status;
      if (dto.rejection_reason !== undefined) service.rejection_reason = dto.rejection_reason;
      if (dto.amenities !== undefined) service.amenities = dto.amenities;
      if (dto.includes !== undefined) service.includes = dto.includes;
      if (dto.excludes !== undefined) service.excludes = dto.excludes;

      this.applyDetailUpdates(service, dto);
      await service.save({ session });
      saved = service.toObject();

      const [hydrated] = await this.hydrateServicesList([saved], {
        includeProvider: true,
        includeCategory: true,
        includeLocation: true,
        session,
      });

      const opKey = uuidv4();
      await this.outboxService.enqueue(session, {
        idempotency_key: `admin-svc-updated:updated:${id}:${opKey}`,
        aggregate_type: 'service',
        aggregate_id: id,
        dispatch_type: 'soketi',
        channel: 'admin.services',
        event_name: 'AdminServiceUpdated',
        payload: {
          service_id: id,
          service_name: saved.name,
          service: hydrated,
          action: 'updated',
          time: new Date().toISOString(),
        },
      });

      if (dto.status !== undefined) {
        await this.outboxService.enqueue(session, {
          idempotency_key: `public-svc-status:updated:${id}:${opKey}`,
          aggregate_type: 'service',
          aggregate_id: id,
          dispatch_type: 'soketi',
          channel: 'services',
          event_name: 'PublicServiceStatusUpdated',
          payload: {
            service_id: id,
            status: saved.status,
            time: new Date().toISOString(),
          },
        });
      }
    });

    const [data] = await this.hydrateServicesList([saved], {
      includeProvider: true,
      includeCategory: true,
      includeLocation: true,
    });

    return {
      success: true,
      message: 'Cập nhật dịch vụ thành công',
      data,
    };
  }

  async adminDeleteService(id: string): Promise<Record<string, any>> {
    await this.transactionRunner.runInTransaction(async (session) => {
      const service = await this.serviceModel.findOne({ id, deleted_at: null }).session(session);
      if (!service) {
        throw new NotFoundException({ success: false, message: 'Không tìm thấy dịch vụ' });
      }
      service.deleted_at = new Date();
      await service.save({ session });

      const opKey = uuidv4();
      await this.outboxService.enqueue(session, {
        idempotency_key: `admin-svc-updated:deleted:${id}:${opKey}`,
        aggregate_type: 'service',
        aggregate_id: id,
        dispatch_type: 'soketi',
        channel: 'admin.services',
        event_name: 'AdminServiceUpdated',
        payload: {
          service_id: id,
          service_name: service.name,
          service: null,
          action: 'deleted',
          time: new Date().toISOString(),
        },
      });

      await this.outboxService.enqueue(session, {
        idempotency_key: `public-svc-status:deleted:${id}:${opKey}`,
        aggregate_type: 'service',
        aggregate_id: id,
        dispatch_type: 'soketi',
        channel: 'services',
        event_name: 'PublicServiceStatusUpdated',
        payload: {
          service_id: id,
          status: 'deleted',
          time: new Date().toISOString(),
        },
      });
    });

    return {
      success: true,
      message: 'Xóa dịch vụ thành công',
    };
  }

  async adminUpdateStatus(id: string, dto: UpdateServiceStatusDto): Promise<Record<string, any>> {
    let saved!: Service;

    await this.transactionRunner.runInTransaction(async (session) => {
      const service = await this.serviceModel.findOne({ id, deleted_at: null }).session(session);
      if (!service) {
        throw new NotFoundException({ success: false, message: 'Không tìm thấy dịch vụ' });
      }

      service.status = dto.status;
      if (dto.status === 'rejected') {
        service.rejection_reason = dto.rejection_reason ?? null;
      } else {
        service.rejection_reason = null;
        service.approval_note = 'Được phê duyệt bởi ADMIN';
      }
      await service.save({ session });
      saved = service.toObject();

      const provider = await this.providerProfileModel
        .findOne({ id: service.provider_id })
        .session(session)
        .lean();

      const opKey = uuidv4();
      if (provider?.user_id) {
        await this.outboxService.enqueue(session, {
          idempotency_key: `provider-svc-status:${service.id}:${opKey}`,
          aggregate_type: 'service',
          aggregate_id: service.id,
          dispatch_type: 'soketi',
          channel: `private-User.${provider.user_id}`,
          event_name: 'ProviderServiceStatusUpdated',
          payload: {
            service_id: service.id,
            service_name: service.name,
            status: service.status,
            rejection_reason: service.rejection_reason ?? null,
            approval_note: service.approval_note ?? null,
            time: new Date().toISOString(),
          },
        });
      }

      await this.outboxService.enqueue(session, {
        idempotency_key: `public-svc-status:${service.status}:${service.id}:${opKey}`,
        aggregate_type: 'service',
        aggregate_id: service.id,
        dispatch_type: 'soketi',
        channel: 'services',
        event_name: 'PublicServiceStatusUpdated',
        payload: {
          service_id: service.id,
          status: service.status,
          time: new Date().toISOString(),
        },
      });
    });

    const [data] = await this.hydrateServicesList([saved]);
    return {
      success: true,
      message: 'Cập nhật trạng thái dịch vụ thành công',
      data,
    };
  }

  async moderateServiceInternal(id: string, dto: ModerateServiceDto): Promise<Record<string, any>> {
    if (dto.decision === 'manual') {
      const exists = await this.serviceModel.exists({ id, deleted_at: null });
      if (!exists) {
        throw new NotFoundException({ success: false, message: 'Service not found' });
      }
      return { success: true, message: 'Kept as pending for manual review' };
    }

    await this.transactionRunner.runInTransaction(async (session) => {
      const service = await this.serviceModel.findOne({ id, deleted_at: null }).session(session);
      if (!service) {
        throw new NotFoundException({ success: false, message: 'Service not found' });
      }

      service.status = dto.decision === 'approve' ? 'active' : 'rejected';
      if (service.status === 'rejected') {
        service.rejection_reason = dto.reason ?? null;
      } else {
        service.rejection_reason = null;
        service.approval_note = 'Được phê duyệt tự động bởi AI';
      }
      await service.save({ session });

      const provider = await this.providerProfileModel
        .findOne({ id: service.provider_id })
        .session(session)
        .lean();

      const opKey = uuidv4();
      if (provider?.user_id) {
        await this.outboxService.enqueue(session, {
          idempotency_key: `provider-svc-status:moderate:${service.id}:${opKey}`,
          aggregate_type: 'service',
          aggregate_id: service.id,
          dispatch_type: 'soketi',
          channel: `private-User.${provider.user_id}`,
          event_name: 'ProviderServiceStatusUpdated',
          payload: {
            service_id: service.id,
            service_name: service.name,
            status: service.status,
            rejection_reason: service.rejection_reason ?? null,
            approval_note: service.approval_note ?? null,
            time: new Date().toISOString(),
          },
        });
      }

      const [hydrated] = await this.hydrateServicesList([service.toObject()], {
        includeProvider: true,
        includeCategory: true,
        includeLocation: true,
        session,
      });

      await this.outboxService.enqueue(session, {
        idempotency_key: `admin-svc-updated:moderate:${service.id}:${opKey}`,
        aggregate_type: 'service',
        aggregate_id: service.id,
        dispatch_type: 'soketi',
        channel: 'admin.services',
        event_name: 'AdminServiceUpdated',
        payload: {
          service_id: service.id,
          service_name: service.name,
          service: hydrated,
          action: 'updated',
          time: new Date().toISOString(),
        },
      });

      await this.outboxService.enqueue(session, {
        idempotency_key: `public-svc-status:moderate:${service.id}:${opKey}`,
        aggregate_type: 'service',
        aggregate_id: service.id,
        dispatch_type: 'soketi',
        channel: 'services',
        event_name: 'PublicServiceStatusUpdated',
        payload: {
          service_id: service.id,
          status: service.status,
          time: new Date().toISOString(),
        },
      });
    });

    return {
      success: true,
      message: 'Service moderated successfully',
    };
  }

  // ==================== SHARED HELPERS ====================

  async hydrateServicesList(
    docs: Service[],
    options: {
      coverMediaOnly?: boolean;
      includeProvider?: boolean;
      includeCategory?: boolean;
      includeLocation?: boolean;
      includeRoomTypes?: boolean;
      includeSchedules?: boolean;
      session?: ClientSession;
    } = {},
  ): Promise<Record<string, any>[]> {
    if (docs.length === 0) return [];

    const serviceIds = docs.map((d) => d.id);
    const providerIds = options.includeProvider
      ? Array.from(new Set(docs.map((d) => d.provider_id).filter(Boolean)))
      : [];
    const categoryIds = options.includeCategory
      ? Array.from(new Set(docs.map((d) => d.category_id).filter((v): v is number => v !== null)))
      : [];
    const locationIds = options.includeLocation
      ? Array.from(new Set(docs.map((d) => d.location_id).filter((v): v is number => v !== null)))
      : [];

    const session = options.session ?? null;
    const [providers, categories, locations, allRoomTypes] = await Promise.all([
      providerIds.length > 0
        ? this.providerProfileModel.find({ id: { $in: providerIds } }).session(session).lean()
        : Promise.resolve([]),
      categoryIds.length > 0
        ? this.categoryModel.find({ id: { $in: categoryIds } }).session(session).lean()
        : Promise.resolve([]),
      locationIds.length > 0
        ? this.locationModel.find({ id: { $in: locationIds } }).session(session).lean()
        : Promise.resolve([]),
      this.roomTypeModel.find({ service_id: { $in: serviceIds } }).session(session).lean(),
    ]);

    const providerUserIds = providers.map((p) => p.user_id).filter(Boolean);
    const providerUsers =
      providerUserIds.length > 0
        ? await this.userModel.find({ id: { $in: providerUserIds } }).session(session).lean()
        : [];

    const userMap = new Map(providerUsers.map((u) => [u.id, u]));
    const providerMap = new Map(providers.map((p) => [p.id, p]));
    const categoryMap = new Map(categories.map((c) => [Number(c.id), c]));
    const locationMap = new Map(locations.map((l) => [Number(l.id), l]));

    const roomTypeMap = new Map<string, Record<string, any>[]>();
    for (const rt of allRoomTypes) {
      const list = roomTypeMap.get(rt.service_id) ?? [];
      list.push(serializeRoomType(rt));
      roomTypeMap.set(rt.service_id, list);
    }

    return docs.map((s) => {
      const rooms = roomTypeMap.get(s.id) ?? [];
      const appends = extractServiceAppends(s, rooms);
      const rawMedia = [...(s.media ?? [])].sort(
        (a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0),
      );
      const filteredMedia = options.coverMediaOnly
        ? rawMedia.filter((m) => Boolean(m.is_cover))
        : rawMedia;

      const out: Record<string, any> = {
        id: s.id,
        provider_id: s.provider_id,
        category_id: s.category_id ?? null,
        location_id: s.location_id ?? null,
        name: s.name,
        slug: s.slug,
        type: s.type,
        status: s.status,
        description: s.description ?? '',
        rejection_reason: s.rejection_reason ?? null,
        approval_note: s.approval_note ?? null,
        base_price: Number(s.base_price ?? 0),
        price_unit: s.price_unit,
        address: s.address ?? '',
        latitude: s.latitude ?? null,
        longitude: s.longitude ?? null,
        amenities: s.amenities ?? [],
        includes: s.includes ?? [],
        excludes: s.excludes ?? [],
        tags: s.tags ?? [],
        rating_avg: Number(s.rating_avg ?? 0),
        total_bookings: Number(s.total_bookings ?? 0),
        ...appends,
        media: filteredMedia.map((m) => serializeServiceMedia(m, this.appUrl)),
        created_at: toIsoTimestamp(s.created_at),
        updated_at: toIsoTimestamp(s.updated_at),
      };

      if (options.includeSchedules) {
        out.schedules = [...(s.schedules ?? [])].sort(
          (a, b) => Number(a.day_number) - Number(b.day_number),
        );
      }

      if (options.includeRoomTypes) {
        out.room_types = rooms;
      }

      if (options.includeCategory) {
        const cat = s.category_id ? categoryMap.get(Number(s.category_id)) : null;
        out.category = cat ? { id: Number(cat.id), name: cat.name, slug: cat.slug } : null;
      }

      if (options.includeLocation) {
        const loc = s.location_id ? locationMap.get(Number(s.location_id)) : null;
        out.location = loc
          ? {
              id: Number(loc.id),
              name: loc.name,
              slug: loc.slug,
              image_url: resolveMediaUrl(loc.image_url, this.appUrl),
            }
          : null;
      }

      if (options.includeProvider) {
        const prov = providerMap.get(s.provider_id);
        const u = prov ? userMap.get(prov.user_id) : null;
        out.provider = prov
          ? {
              id: prov.id,
              user_id: prov.user_id,
              business_name: prov.business_name,
              user: u ? { id: u.id, display_name: u.display_name, email: u.email } : null,
            }
          : null;
      }

      return out;
    });
  }

  private async getOwnedProviderService(
    userId: string,
    serviceId: string,
  ): Promise<ServiceDocument> {
    const provider = await this.providerProfileModel.findOne({ user_id: userId }).lean();
    if (!provider) {
      throw new ForbiddenException({
        success: false,
        message: 'Không tìm thấy thông tin nhà cung cấp.',
      });
    }

    const service = await this.serviceModel.findOne({ id: serviceId, deleted_at: null });
    if (!service) {
      throw new NotFoundException({ success: false, message: 'Không tìm thấy dịch vụ' });
    }

    if (service.provider_id !== provider.id) {
      throw new ForbiddenException({
        success: false,
        message: 'Bạn không có quyền thao tác trên dịch vụ này.',
      });
    }

    return service;
  }

  private async assertValidCatalogRefs(
    categoryId?: number | null,
    locationId?: number | null,
    session?: ClientSession,
  ): Promise<void> {
    if (categoryId !== undefined && categoryId !== null) {
      const exists = await this.categoryModel.exists({ id: categoryId }).session(session ?? null);
      if (!exists) {
        throw new BadRequestException({ success: false, message: 'Danh mục không tồn tại.' });
      }
    }
    if (locationId !== undefined && locationId !== null) {
      const exists = await this.locationModel.exists({ id: locationId }).session(session ?? null);
      if (!exists) {
        throw new BadRequestException({ success: false, message: 'Địa điểm không tồn tại.' });
      }
    }
  }

  private buildMediaEmbeds(urls: string[]): ServiceMediaEmbed[] {
    const clean = urls.filter((u) => typeof u === 'string' && u.trim().length > 0);
    return clean.map((url, index) => ({
      id: uuidv4(),
      url: url.trim(),
      is_cover: index === 0,
      sort_order: index,
      type: 'image',
      created_at: new Date(),
    }));
  }

  private buildDetailSubdocs(
    type: ServiceType,
    dto: ProviderCreateServiceDto | AdminCreateServiceDto,
  ): Pick<Service, 'tour_detail' | 'hotel_detail' | 'homestay_detail' | 'vehicle_detail'> {
    return {
      tour_detail:
        type === 'tour'
          ? {
              duration_days: dto.duration_days ?? 1,
              duration_nights: dto.duration_nights ?? 0,
              max_guests: dto.max_guests ?? 50,
            }
          : null,
      hotel_detail:
        type === 'hotel'
          ? {
              star_rating: dto.star_rating ?? null,
              checkin_time: dto.checkin_time ?? '14:00',
              checkout_time: dto.checkout_time ?? '12:00',
            }
          : null,
      homestay_detail:
        type === 'homestay'
          ? {
              checkin_time: dto.checkin_time ?? '14:00',
              checkout_time: dto.checkout_time ?? '12:00',
            }
          : null,
      vehicle_detail:
        type === 'vehicle'
          ? {
              vehicle_type: dto.vehicle_type ?? null,
              seats: dto.seats ?? null,
              transmission: dto.transmission ?? null,
              fuel_type: dto.fuel_type ?? null,
              inventory: dto.inventory ?? 1,
            }
          : null,
    };
  }

  private applyDetailUpdates(
    service: ServiceDocument,
    dto: ProviderUpdateServiceDto | AdminUpdateServiceDto,
  ): void {
    if (service.type === 'tour') {
      const prev = service.tour_detail ?? { duration_days: 1, duration_nights: 0, max_guests: 50 };
      service.tour_detail = {
        duration_days: dto.duration_days ?? prev.duration_days,
        duration_nights: dto.duration_nights ?? prev.duration_nights,
        max_guests: dto.max_guests ?? prev.max_guests,
      };
      service.markModified('tour_detail');
    } else if (service.type === 'hotel') {
      const prev = service.hotel_detail ?? {
        star_rating: null,
        checkin_time: '14:00',
        checkout_time: '12:00',
      };
      service.hotel_detail = {
        star_rating: dto.star_rating !== undefined ? dto.star_rating : prev.star_rating,
        checkin_time: dto.checkin_time ?? prev.checkin_time,
        checkout_time: dto.checkout_time ?? prev.checkout_time,
      };
      service.markModified('hotel_detail');
    } else if (service.type === 'homestay') {
      const prev = service.homestay_detail ?? { checkin_time: '14:00', checkout_time: '12:00' };
      service.homestay_detail = {
        checkin_time: dto.checkin_time ?? prev.checkin_time,
        checkout_time: dto.checkout_time ?? prev.checkout_time,
      };
      service.markModified('homestay_detail');
    } else if (service.type === 'vehicle') {
      const prev = service.vehicle_detail ?? {
        vehicle_type: null,
        seats: null,
        transmission: null,
        fuel_type: null,
        inventory: 1,
      };
      service.vehicle_detail = {
        vehicle_type: dto.vehicle_type !== undefined ? dto.vehicle_type : prev.vehicle_type,
        seats: dto.seats !== undefined ? dto.seats : prev.seats,
        transmission: dto.transmission !== undefined ? dto.transmission : prev.transmission,
        fuel_type: dto.fuel_type !== undefined ? dto.fuel_type : prev.fuel_type,
        inventory: dto.inventory ?? prev.inventory,
      };
      service.markModified('vehicle_detail');
    }
  }

  private async readReviewsIfExists(serviceId: string): Promise<Record<string, any>[]> {
    const db = this.connection.db;
    if (!db) return [];
    const cols = await db.listCollections({ name: 'reviews' }).toArray();
    if (cols.length === 0) return [];
    const docs = await db
      .collection('reviews')
      .find({ service_id: serviceId })
      .sort({ created_at: -1 })
      .toArray();
    if (docs.length === 0) return [];

    const userIds = Array.from(
      new Set(
        docs
          .map((r) => (typeof r.user_id === 'string' ? r.user_id : ''))
          .filter((id) => id.length > 0),
      ),
    );
    const users =
      userIds.length > 0 ? await this.userModel.find({ id: { $in: userIds } }).lean() : [];
    const userMap = new Map(users.map((u) => [u.id, u]));

    return docs.map((r) => {
      const userDoc = typeof r.user_id === 'string' ? userMap.get(r.user_id) : undefined;
      const rawUser =
        r.user && typeof r.user === 'object' ? (r.user as Record<string, any>) : null;
      const hydratedUser = userDoc
        ? {
            id: userDoc.id,
            display_name: userDoc.display_name,
            avatar_url: resolveMediaUrl(userDoc.avatar_url ?? null, this.appUrl),
          }
        : rawUser
          ? {
              id: rawUser.id ?? null,
              display_name: rawUser.display_name ?? null,
              avatar_url: resolveMediaUrl(rawUser.avatar_url ?? null, this.appUrl),
            }
          : null;

      return {
        id: r.id,
        user_id: r.user_id,
        rating: Number(r.rating ?? 0),
        content: r.content ?? '',
        images: Array.isArray(r.images) ? r.images : [],
        created_at: toIsoTimestamp(r.created_at),
        user: hydratedUser,
      };
    });
  }

  private assertValidIsoDate(dateStr: string): void {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      throw new BadRequestException({
        success: false,
        message: `Định dạng ngày không hợp lệ (${dateStr}).`,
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

  private async tryRemoveOwnedUpload(url: string): Promise<void> {
    if (!url || /^https?:\/\//i.test(url) || !url.startsWith('/images/')) {
      return;
    }
    if (!fs.existsSync(this.uploadRoot)) return;
    const realRoot = fs.realpathSync(this.uploadRoot);
    const rel = url.replace(/^\/images\//, '');
    if (!rel || rel.includes('..') || rel.includes('\\')) return;
    const candidate = path.resolve(realRoot, rel);
    const baseSep = realRoot.endsWith(path.sep) ? realRoot : `${realRoot}${path.sep}`;
    if (!candidate.startsWith(baseSep) || !fs.existsSync(candidate)) return;
    const realCandidate = fs.realpathSync(candidate);
    if (!realCandidate.startsWith(baseSep)) return;
    await fs.promises.unlink(realCandidate).catch(() => undefined);
  }
}
