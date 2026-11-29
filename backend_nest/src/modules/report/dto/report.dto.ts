import {
  addFieldError,
  LaravelFieldErrors,
  normalizePayloadObject,
  throwLaravelValidationError,
  validateNullableString,
  validateRequiredString,
} from '../../../common/utils/laravel-validation.util';

export const REPORT_RESOLVE_STATUSES = ['resolved', 'dismissed'] as const;
export type ReportResolveStatus = (typeof REPORT_RESOLVE_STATUSES)[number];

export interface ResolveReportPayload {
  status: ReportResolveStatus;
  resolution_note: string | null;
}

export interface AdminReportQuery {
  status?: string;
  type?: string;
  page?: string;
  per_page?: string;
}

export function parseResolveReportPayload(body: unknown): ResolveReportPayload {
  const input = normalizePayloadObject(body);
  const errors: LaravelFieldErrors = {};

  const rawStatus = validateRequiredString(input.status, 'status', errors, {
    label: 'trạng thái xử lý',
  });
  if (
    rawStatus &&
    !REPORT_RESOLVE_STATUSES.includes(rawStatus as ReportResolveStatus)
  ) {
    addFieldError(
      errors,
      'status',
      'Trạng thái xử lý chỉ chấp nhận resolved hoặc dismissed.',
    );
  }

  const resolution_note = validateNullableString(input.resolution_note, 'resolution_note', errors, {
    max: 1000,
    label: 'ghi chú xử lý',
  });

  if (Object.keys(errors).length > 0) {
    throwLaravelValidationError(errors, 'Dữ liệu không hợp lệ');
  }

  return {
    status: rawStatus as ReportResolveStatus,
    resolution_note,
  };
}
