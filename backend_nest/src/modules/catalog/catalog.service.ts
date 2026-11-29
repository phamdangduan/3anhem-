import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import * as fs from 'fs';
import { Connection, Model } from 'mongoose';
import * as path from 'path';
import {
  escapeRegExp,
  parseQueryBoolean,
  slugify,
} from '../../common/utils/string.util';
import { MongoTransactionRunner } from '../../database/mongo-transaction.runner';
import { CounterService } from '../counter/counter.service';
import { CategoryDto } from './dto/category.dto';
import { LocationDto } from './dto/location.dto';
import {
  Category,
  CategoryDocument,
  serializeCategory,
} from './schemas/category.schema';
import {
  Location,
  LocationDocument,
  serializeLocation,
} from './schemas/location.schema';

@Injectable()
export class CatalogService {
  private readonly appUrl: string;
  private readonly uploadRoot: string;

  constructor(
    @InjectModel(Category.name) private readonly categoryModel: Model<CategoryDocument>,
    @InjectModel(Location.name) private readonly locationModel: Model<LocationDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly transactionRunner: MongoTransactionRunner,
    private readonly counterService: CounterService,
    private readonly configService: ConfigService,
  ) {
    this.appUrl = this.configService.get<string>('APP_URL', '');
    this.uploadRoot = path.resolve(
      this.configService.get<string>('UPLOAD_ROOT', path.resolve(process.cwd(), 'storage/uploads')),
    );
  }

  // ==================== CATEGORIES ====================

  async listCategories(query: {
    page?: string;
    per_page?: string;
    search?: string;
    all?: string;
  }): Promise<Record<string, any>> {
    const filter: Record<string, any> = {};
    if (query.search && query.search.trim()) {
      filter.name = { $regex: escapeRegExp(query.search.trim()), $options: 'i' };
    }

    const wantsAll =
      query.all !== undefined && query.all !== '0' && query.all.toLowerCase() !== 'false';

    if (wantsAll) {
      const items = await this.categoryModel.find(filter).sort({ name: 1 }).lean();
      return {
        success: true,
        data: items.map((c) => serializeCategory(c, this.appUrl)),
      };
    }

    const page = Math.max(1, Number(query.page ?? 1) || 1);
    const perPage = Math.min(100, Math.max(1, Number(query.per_page ?? 8) || 8));

    const [total, items] = await Promise.all([
      this.categoryModel.countDocuments(filter),
      this.categoryModel
        .find(filter)
        .sort({ name: 1 })
        .skip((page - 1) * perPage)
        .limit(perPage)
        .lean(),
    ]);

    return {
      success: true,
      data: items.map((c) => serializeCategory(c, this.appUrl)),
      meta: {
        current_page: page,
        last_page: Math.max(1, Math.ceil(total / perPage)),
        per_page: perPage,
        total,
      },
    };
  }

  async getCategoryBySlug(
    slug: string,
    filters: { is_popular?: string; min_rating?: string },
  ): Promise<Record<string, any>> {
    const category = await this.categoryModel.findOne({ slug }).lean();
    if (!category) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy danh mục',
      });
    }

    const services = await this.findRelatedServicesIfCollectionExists(category.id, filters);

    return {
      success: true,
      message: 'Lấy thông tin danh mục thành công',
      data: serializeCategory({ ...category, services }, this.appUrl),
    };
  }

  async createCategory(dto: CategoryDto): Promise<Record<string, any>> {
    const slug = dto.slug
      ? await this.assertUniqueCategorySlug(dto.slug)
      : await this.generateUniqueSlug(this.categoryModel, dto.name);

    const id = await this.counterService.nextInt32Id('categories');
    const created = await this.categoryModel.create({
      id,
      name: dto.name,
      slug,
      icon: dto.icon ?? 'Tag',
      icon_url: dto.icon_url ?? null,
      description: dto.description ?? null,
    });

    return {
      success: true,
      message: 'Thêm danh mục mới thành công',
      data: serializeCategory(created.toObject(), this.appUrl),
    };
  }

  async updateCategory(rawId: string, dto: CategoryDto): Promise<Record<string, any>> {
    const id = Number(rawId);
    if (!Number.isInteger(id) || id < 1) {
      throw new NotFoundException({ success: false, message: 'Không tìm thấy danh mục' });
    }

    const category = await this.categoryModel.findOne({ id });
    if (!category) {
      throw new NotFoundException({ success: false, message: 'Không tìm thấy danh mục' });
    }

    const nextSlug = dto.slug
      ? await this.assertUniqueCategorySlug(dto.slug, id)
      : await this.generateUniqueSlug(this.categoryModel, dto.name, id);

    category.name = dto.name;
    category.slug = nextSlug;
    if (dto.icon !== undefined) category.icon = dto.icon;
    if (dto.icon_url !== undefined) category.icon_url = dto.icon_url;
    if (dto.description !== undefined) category.description = dto.description;

    await category.save();
    return {
      success: true,
      message: 'Cập nhật danh mục thành công',
      data: serializeCategory(category.toObject(), this.appUrl),
    };
  }

  async deleteCategory(rawId: string): Promise<Record<string, any>> {
    const id = Number(rawId);
    if (!Number.isInteger(id) || id < 1) {
      throw new NotFoundException({ success: false, message: 'Không tìm thấy danh mục' });
    }

    const category = await this.categoryModel.findOne({ id }).lean();
    if (!category) {
      throw new NotFoundException({ success: false, message: 'Không tìm thấy danh mục' });
    }

    const inUse = await this.hasLinkedService({ category_id: id });
    if (inUse) {
      throw new BadRequestException({
        success: false,
        message: 'Không thể xóa danh mục đang có dịch vụ du lịch.',
      });
    }

    await this.categoryModel.deleteOne({ id });
    return {
      success: true,
      message: 'Xóa danh mục thành công',
    };
  }

  // ==================== LOCATIONS ====================

  async listLocations(query: {
    page?: string;
    per_page?: string;
    limit?: string;
    search?: string;
    is_popular?: string;
    root_only?: string;
    all?: string;
  }): Promise<Record<string, any>> {
    const filter: Record<string, any> = {};
    if (query.search && query.search.trim()) {
      filter.name = { $regex: escapeRegExp(query.search.trim()), $options: 'i' };
    }

    const popularFlag = parseQueryBoolean(query.is_popular);
    if (popularFlag !== undefined) {
      filter.is_popular = popularFlag;
    }

    const rootOnly = parseQueryBoolean(query.root_only);
    if (rootOnly) {
      filter.parent_id = null;
    }

    const wantsAll =
      query.all !== undefined && query.all !== '0' && query.all.toLowerCase() !== 'false';

    if (wantsAll) {
      const items = await this.locationModel.find(filter).sort({ name: 1 }).lean();
      const hydrated = await this.hydrateLocationsWithParent(items);
      return {
        success: true,
        data: hydrated,
      };
    }

    const page = Math.max(1, Number(query.page ?? 1) || 1);
    const perPage = Math.min(
      100,
      Math.max(1, Number(query.per_page ?? query.limit ?? 8) || 8),
    );

    const [total, items] = await Promise.all([
      this.locationModel.countDocuments(filter),
      this.locationModel
        .find(filter)
        .sort({ name: 1 })
        .skip((page - 1) * perPage)
        .limit(perPage)
        .lean(),
    ]);

    const hydrated = await this.hydrateLocationsWithParent(items);
    return {
      success: true,
      data: hydrated,
      meta: {
        current_page: page,
        last_page: Math.max(1, Math.ceil(total / perPage)),
        per_page: perPage,
        total,
      },
    };
  }

  async getLocationById(rawId: string): Promise<Record<string, any>> {
    const id = Number(rawId);
    if (!Number.isInteger(id) || id < 1) {
      throw new NotFoundException({ success: false, message: 'Không tìm thấy địa điểm' });
    }

    const location = await this.locationModel.findOne({ id }).lean();
    if (!location) {
      throw new NotFoundException({ success: false, message: 'Không tìm thấy địa điểm' });
    }

    const [parent, children] = await Promise.all([
      location.parent_id ? this.locationModel.findOne({ id: location.parent_id }).lean() : null,
      this.locationModel.find({ parent_id: id }).sort({ name: 1 }).lean(),
    ]);

    return {
      success: true,
      data: serializeLocation(location, {
        appUrl: this.appUrl,
        parent,
        includeParent: true,
        children,
      }),
    };
  }

  async createLocation(dto: LocationDto): Promise<Record<string, any>> {
    let parentDoc: Location | null = null;
    if (dto.parent_id !== null && dto.parent_id !== undefined) {
      parentDoc = await this.locationModel.findOne({ id: dto.parent_id }).lean();
      if (!parentDoc) {
        throw new BadRequestException({
          success: false,
          message: 'Địa điểm cha không tồn tại.',
        });
      }
    }

    const slug = dto.slug
      ? await this.assertUniqueLocationSlug(dto.slug)
      : await this.generateUniqueSlug(this.locationModel, dto.name);

    const id = await this.counterService.nextInt32Id('locations');
    const created = await this.locationModel.create({
      id,
      name: dto.name,
      slug,
      parent_id: dto.parent_id ?? null,
      image_url: dto.image_url ?? null,
      is_popular: Boolean(dto.is_popular ?? false),
      description: dto.description ?? '',
      country_code: (dto.country_code ?? 'VN').toUpperCase(),
    });

    return {
      success: true,
      message: 'Thêm địa điểm thành công',
      data: serializeLocation(created.toObject(), {
        appUrl: this.appUrl,
        parent: parentDoc,
        includeParent: true,
      }),
    };
  }

  async updateLocation(rawId: string, dto: LocationDto): Promise<Record<string, any>> {
    const id = Number(rawId);
    if (!Number.isInteger(id) || id < 1) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy địa điểm để cập nhật',
      });
    }

    const location = await this.locationModel.findOne({ id });
    if (!location) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy địa điểm để cập nhật',
      });
    }

    let parentDoc: Location | null = null;
    if (dto.parent_id !== null && dto.parent_id !== undefined) {
      if (dto.parent_id === id) {
        throw new BadRequestException({
          success: false,
          message: 'Địa điểm không thể trực thuộc chính nó.',
        });
      }
      parentDoc = await this.locationModel.findOne({ id: dto.parent_id }).lean();
      if (!parentDoc) {
        throw new BadRequestException({
          success: false,
          message: 'Địa điểm cha không tồn tại.',
        });
      }
    }

    const nextSlug = dto.slug
      ? await this.assertUniqueLocationSlug(dto.slug, id)
      : await this.generateUniqueSlug(this.locationModel, dto.name, id);

    const oldImageUrl = location.image_url;
    location.name = dto.name;
    location.slug = nextSlug;
    if (dto.parent_id !== undefined) location.parent_id = dto.parent_id;
    if (dto.image_url !== undefined) location.image_url = dto.image_url;
    if (dto.is_popular !== undefined) location.is_popular = dto.is_popular;
    if (dto.description !== undefined) location.description = dto.description;
    if (dto.country_code !== undefined) location.country_code = dto.country_code.toUpperCase();

    await location.save();

    if (dto.image_url !== undefined && dto.image_url !== oldImageUrl) {
      await this.tryRemoveOwnedUpload(oldImageUrl);
    }

    if (!parentDoc && location.parent_id) {
      parentDoc = await this.locationModel.findOne({ id: location.parent_id }).lean();
    }

    return {
      success: true,
      message: 'Cập nhật địa điểm thành công',
      data: serializeLocation(location.toObject(), {
        appUrl: this.appUrl,
        parent: parentDoc,
        includeParent: true,
      }),
    };
  }

  async deleteLocation(rawId: string): Promise<Record<string, any>> {
    const id = Number(rawId);
    if (!Number.isInteger(id) || id < 1) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy địa điểm hoặc xóa thất bại',
      });
    }

    const location = await this.locationModel.findOne({ id }).lean();
    if (!location) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy địa điểm hoặc xóa thất bại',
      });
    }

    const inUse = await this.hasLinkedService({ location_id: id });
    if (inUse) {
      throw new BadRequestException({
        success: false,
        message: 'Không thể xóa địa điểm đang có dịch vụ du lịch.',
      });
    }

    await this.transactionRunner.runInTransaction(async (session) => {
      await this.locationModel.deleteOne({ id }).session(session);
      // Match PostgreSQL ON DELETE SET NULL for locations.parent_id FK
      await this.locationModel
        .updateMany({ parent_id: id }, { $set: { parent_id: null } }, { session });
    });
    await this.tryRemoveOwnedUpload(location.image_url);

    return {
      success: true,
      message: 'Xóa địa điểm thành công',
    };
  }

  // ==================== HELPERS ====================

  private async hydrateLocationsWithParent(
    items: Location[],
  ): Promise<Record<string, any>[]> {
    const parentIds = Array.from(
      new Set(
        items
          .map((item) => item.parent_id)
          .filter((pid): pid is number => typeof pid === 'number' && pid > 0),
      ),
    );

    const parentMap = new Map<number, Location>();
    if (parentIds.length > 0) {
      const parents = await this.locationModel.find({ id: { $in: parentIds } }).lean();
      for (const p of parents) {
        parentMap.set(Number(p.id), p);
      }
    }

    return items.map((item) =>
      serializeLocation(item, {
        appUrl: this.appUrl,
        parent: item.parent_id ? (parentMap.get(Number(item.parent_id)) ?? null) : null,
        includeParent: true,
      }),
    );
  }

  private async generateUniqueSlug(
    model: Model<any>,
    sourceName: string,
    excludeId?: number,
  ): Promise<string> {
    const base = slugify(sourceName);
    let candidate = base;
    let counter = 1;

    while (true) {
      const query: Record<string, any> = { slug: candidate };
      if (excludeId !== undefined) {
        query.id = { $ne: excludeId };
      }
      const exists = await model.exists(query);
      if (!exists) {
        return candidate;
      }
      candidate = `${base}-${counter++}`;
    }
  }

  private async assertUniqueCategorySlug(rawSlug: string, excludeId?: number): Promise<string> {
    const clean = slugify(rawSlug);
    const query: Record<string, any> = { slug: clean };
    if (excludeId !== undefined) query.id = { $ne: excludeId };
    if (await this.categoryModel.exists(query)) {
      throw new BadRequestException({
        success: false,
        message: 'Slug danh mục đã tồn tại.',
      });
    }
    return clean;
  }

  private async assertUniqueLocationSlug(rawSlug: string, excludeId?: number): Promise<string> {
    const clean = slugify(rawSlug);
    const query: Record<string, any> = { slug: clean };
    if (excludeId !== undefined) query.id = { $ne: excludeId };
    if (await this.locationModel.exists(query)) {
      throw new BadRequestException({
        success: false,
        message: 'Slug địa điểm đã tồn tại.',
      });
    }
    return clean;
  }

  private async hasLinkedService(filter: Record<string, any>): Promise<boolean> {
    const db = this.connection.db;
    if (!db) return false;
    const cols = await db.listCollections({ name: 'services' }).toArray();
    if (cols.length === 0) return false;
    const doc = await db.collection('services').findOne(filter, { projection: { _id: 1 } });
    return Boolean(doc);
  }

  private async findRelatedServicesIfCollectionExists(
    categoryId: number,
    filters: { is_popular?: string; min_rating?: string },
  ): Promise<Record<string, any>[]> {
    const db = this.connection.db;
    if (!db) return [];
    const cols = await db.listCollections({ name: 'services' }).toArray();
    if (cols.length === 0) return [];

    const query: Record<string, any> = { category_id: categoryId };
    const popularFlag = parseQueryBoolean(filters.is_popular);
    if (popularFlag !== undefined) {
      query.is_popular = popularFlag;
    }
    if (filters.min_rating !== undefined && filters.min_rating !== '') {
      const minRating = Number(filters.min_rating);
      if (!Number.isNaN(minRating)) {
        query.rating_avg = { $gte: minRating };
      }
    }

    return db
      .collection('services')
      .find(query)
      .sort({ rating_avg: -1 })
      .toArray();
  }

  private async tryRemoveOwnedUpload(imageUrl: string | null | undefined): Promise<void> {
    if (!imageUrl || !imageUrl.startsWith('/images/')) {
      return;
    }
    const rel = imageUrl.replace(/^\/images\//, '');
    if (!rel || rel.includes('..') || rel.includes('\\')) {
      return;
    }
    const candidate = path.resolve(this.uploadRoot, rel);
    const baseWithSep = this.uploadRoot.endsWith(path.sep)
      ? this.uploadRoot
      : `${this.uploadRoot}${path.sep}`;
    if (!candidate.startsWith(baseWithSep)) {
      return;
    }
    await fs.promises.unlink(candidate).catch(() => undefined);
  }
}
