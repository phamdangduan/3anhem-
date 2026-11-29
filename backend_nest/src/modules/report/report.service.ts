import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { resolveMediaUrl, toIsoTimestamp } from '../../common/utils/string.util';
import { MongoTransactionRunner } from '../../database/mongo-transaction.runner';
import { serializeUser, User, UserDocument } from '../auth/schemas/user.schema';
import {
  ProviderProfile,
  ProviderProfileDocument,
  serializeProviderProfile,
} from '../profile/schemas/provider-profile.schema';
import { Service, ServiceDocument } from '../service/schemas/service.schema';
import { AdminReportQuery, parseResolveReportPayload } from './dto/report.dto';
import { Report, ReportDocument, serializeReport } from './schemas/report.schema';

@Injectable()
export class ReportService {
  private readonly logger = new Logger(ReportService.name);
  private readonly appUrl: string;

  constructor(
    @InjectModel(Report.name) private readonly reportModel: Model<ReportDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Service.name) private readonly serviceModel: Model<ServiceDocument>,
    @InjectModel(ProviderProfile.name)
    private readonly providerProfileModel: Model<ProviderProfileDocument>,
    private readonly transactionRunner: MongoTransactionRunner,
    private readonly configService: ConfigService,
  ) {
    this.appUrl = this.configService.get<string>('APP_URL', '');
  }

  /**
   * GET /api/admin/reports
   * Matches Laravel Admin\ReportController::index (status, type filters & pagination).
   */
  async adminList(query: AdminReportQuery): Promise<Record<string, any>> {
    const filter: Record<string, any> = {};

    const status = query.status !== undefined ? String(query.status).trim() : '';
    if (status.length > 0) {
      filter.status = status;
    }

    const type = query.type !== undefined ? String(query.type).trim() : '';
    if (type.length > 0) {
      filter.type = type;
    }

    const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
    const perPage = Math.min(
      100,
      Math.max(1, Number.parseInt(String(query.per_page ?? '20'), 10) || 20),
    );
    const skip = (page - 1) * perPage;

    const [total, items] = await Promise.all([
      this.reportModel.countDocuments(filter),
      this.reportModel
        .find(filter)
        .sort({ created_at: -1 })
        .skip(skip)
        .limit(perPage)
        .lean(),
    ]);

    const userIds = Array.from(
      new Set(
        items
          .flatMap((r) => [r.reporter_id, r.reviewed_by])
          .filter((id): id is string => Boolean(id)),
      ),
    );
    const serviceIds = Array.from(
      new Set(items.map((r) => r.service_id).filter((id): id is string => Boolean(id))),
    );

    const [users, services] = await Promise.all([
      userIds.length > 0 ? this.userModel.find({ id: { $in: userIds } }).lean() : [],
      serviceIds.length > 0
        ? this.serviceModel.find({ id: { $in: serviceIds }, deleted_at: null }).lean()
        : [],
    ]);

    const userMap = new Map(users.map((u) => [u.id, u]));
    const serviceMap = new Map(services.map((s) => [s.id, s]));

    const data = items.map((report) => {
      const reporterDoc = report.reporter_id ? userMap.get(report.reporter_id) : undefined;
      const reviewerDoc = report.reviewed_by ? userMap.get(report.reviewed_by) : undefined;
      const serviceDoc = report.service_id ? serviceMap.get(report.service_id) : undefined;

      return serializeReport({
        ...report,
        reporter: reporterDoc
          ? {
              id: reporterDoc.id,
              display_name: reporterDoc.display_name,
              email: reporterDoc.email,
            }
          : null,
        reviewer: reviewerDoc
          ? {
              id: reviewerDoc.id,
              display_name: reviewerDoc.display_name,
            }
          : null,
        service: serviceDoc
          ? {
              id: serviceDoc.id,
              name: serviceDoc.name,
              slug: serviceDoc.slug,
            }
          : null,
      });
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

  /**
   * GET /api/admin/reports/:id
   * Matches Laravel Admin\ReportController::show (reporter, reviewer, service.provider.user).
   */
  async adminShow(id: string): Promise<Record<string, any>> {
    const report = await this.reportModel.findOne({ id }).lean();
    if (!report) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy báo cáo',
      });
    }

    const [reporterDoc, reviewerDoc, serviceDoc] = await Promise.all([
      report.reporter_id ? this.userModel.findOne({ id: report.reporter_id }).lean() : null,
      report.reviewed_by ? this.userModel.findOne({ id: report.reviewed_by }).lean() : null,
      report.service_id
        ? this.serviceModel.findOne({ id: report.service_id, deleted_at: null }).lean()
        : null,
    ]);

    let hydratedService: Record<string, any> | null = null;
    if (serviceDoc) {
      const providerDoc = serviceDoc.provider_id
        ? await this.providerProfileModel.findOne({ id: serviceDoc.provider_id }).lean()
        : null;
      const providerUserDoc = providerDoc?.user_id
        ? await this.userModel.findOne({ id: providerDoc.user_id }).lean()
        : null;

      hydratedService = {
        id: serviceDoc.id,
        name: serviceDoc.name,
        slug: serviceDoc.slug,
        provider_id: serviceDoc.provider_id,
        provider: providerDoc
          ? serializeProviderProfile({
              ...providerDoc,
              user: providerUserDoc
                ? {
                    id: providerUserDoc.id,
                    display_name: providerUserDoc.display_name,
                  }
                : null,
            })
          : null,
      };
    }

    return {
      success: true,
      data: serializeReport({
        ...report,
        reporter: reporterDoc
          ? {
              ...serializeUser(reporterDoc),
              avatar_url: resolveMediaUrl(reporterDoc.avatar_url ?? null, this.appUrl),
              photoURL: resolveMediaUrl(reporterDoc.avatar_url ?? null, this.appUrl),
              created_at: toIsoTimestamp(reporterDoc.created_at),
              updated_at: toIsoTimestamp(reporterDoc.updated_at),
            }
          : null,
        reviewer: reviewerDoc
          ? {
              id: reviewerDoc.id,
              display_name: reviewerDoc.display_name,
            }
          : null,
        service: hydratedService,
      }),
    };
  }

  /**
   * PATCH /api/admin/reports/:id/resolve
   * Matches Laravel Admin\ReportController::resolve atomically inside a MongoDB transaction.
   */
  async adminResolve(
    id: string,
    adminUserId: string | null,
    body: unknown,
  ): Promise<Record<string, any>> {
    const parsed = parseResolveReportPayload(body);

    const updated = await this.transactionRunner.runInTransaction(async (session) => {
      const doc = await this.reportModel
        .findOneAndUpdate(
          { id },
          {
            $set: {
              status: parsed.status,
              resolution_note: parsed.resolution_note,
              reviewed_by: adminUserId,
              reviewed_at: new Date(),
            },
          },
          { session, returnDocument: 'after' },
        )
        .lean();

      if (!doc) {
        throw new NotFoundException({
          success: false,
          message: 'Không tìm thấy báo cáo',
        });
      }

      return doc;
    });

    this.logger.log(`Report resolved: ID ${updated.id}, Status: ${updated.status}`);

    return {
      success: true,
      message: 'Cập nhật báo cáo thành công',
      data: serializeReport(updated),
    };
  }
}
