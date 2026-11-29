import {
  addFieldError,
  LaravelFieldErrors,
  normalizePayloadObject,
  throwLaravelValidationError,
  validateNullableString,
} from '../../../common/utils/laravel-validation.util';
import { COUPON_TYPES, CouponType } from '../../coupon/schemas/coupon.schema';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface CreateN8nCouponPayload {
  code: string;
  type: CouponType;
  discount_value: number;
  min_order_amount: number;
  usage_limit: number | null;
  per_user_limit: number | null;
  valid_from: Date | null;
  valid_until: Date | null;
}

export interface CreateAutomationLogPayload {
  user_id: string | null;
  email: string;
  display_name: string;
  campaign_type: string;
  service_name: string | null;
  status: string;
  metadata: Record<string, any> | any[] | null;
}

function parseOptionalDate(raw: unknown, field: string, errors: LaravelFieldErrors): Date | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const d = raw instanceof Date ? raw : new Date(String(raw));
  if (Number.isNaN(d.getTime())) {
    addFieldError(errors, field, `Trường ${field} phải là ngày hợp lệ.`);
    return null;
  }
  return d;
}

export function parseCreateN8nCouponPayload(body: unknown): CreateN8nCouponPayload {
  const input = normalizePayloadObject(body);
  const errors: LaravelFieldErrors = {};

  let code = '';
  if (typeof input.code !== 'string' || input.code.trim().length === 0) {
    addFieldError(errors, 'code', 'The code field is required.');
  } else {
    code = input.code.trim();
    if (code.length > 50) {
      addFieldError(errors, 'code', 'The code field must not be greater than 50 characters.');
    }
  }

  let type: CouponType = 'percent';
  const rawType = typeof input.type === 'string' ? input.type.trim() : '';
  if (!rawType) {
    addFieldError(errors, 'type', 'The type field is required.');
  } else if (!COUPON_TYPES.includes(rawType as CouponType)) {
    addFieldError(errors, 'type', 'The selected type is invalid.');
  } else {
    type = rawType as CouponType;
  }

  let discount_value = 0;
  if (input.discount_value === undefined || input.discount_value === null || input.discount_value === '') {
    addFieldError(errors, 'discount_value', 'The discount value field is required.');
  } else {
    const num = Number(input.discount_value);
    if (Number.isNaN(num) || num < 0) {
      addFieldError(errors, 'discount_value', 'The discount value must be at least 0.');
    } else {
      discount_value = num;
    }
  }

  let min_order_amount = 0;
  if (
    input.min_order_amount !== undefined &&
    input.min_order_amount !== null &&
    input.min_order_amount !== ''
  ) {
    const num = Number(input.min_order_amount);
    if (Number.isNaN(num) || num < 0) {
      addFieldError(errors, 'min_order_amount', 'The min order amount must be at least 0.');
    } else {
      min_order_amount = num;
    }
  }

  let usage_limit: number | null = null;
  if (input.usage_limit !== undefined && input.usage_limit !== null && input.usage_limit !== '') {
    const num = Number(input.usage_limit);
    if (!Number.isInteger(num) || num < 1) {
      addFieldError(errors, 'usage_limit', 'The usage limit must be at least 1.');
    } else {
      usage_limit = num;
    }
  }

  let per_user_limit: number | null = null;
  if (
    input.per_user_limit !== undefined &&
    input.per_user_limit !== null &&
    input.per_user_limit !== ''
  ) {
    const num = Number(input.per_user_limit);
    if (!Number.isInteger(num) || num < 1) {
      addFieldError(errors, 'per_user_limit', 'The per user limit must be at least 1.');
    } else {
      per_user_limit = num;
    }
  }

  const valid_from = parseOptionalDate(input.valid_from, 'valid_from', errors);
  const valid_until = parseOptionalDate(input.valid_until, 'valid_until', errors);
  if (valid_from && valid_until && valid_until.getTime() < valid_from.getTime()) {
    addFieldError(
      errors,
      'valid_until',
      'The valid until field must be a date after or equal to valid from.',
    );
  }

  if (Object.keys(errors).length > 0) {
    throwLaravelValidationError(errors, 'Dữ liệu không hợp lệ.');
  }

  return {
    code,
    type,
    discount_value,
    min_order_amount,
    usage_limit,
    per_user_limit,
    valid_from,
    valid_until,
  };
}

export function parseCreateAutomationLogPayload(body: unknown): CreateAutomationLogPayload {
  const input = normalizePayloadObject(body);
  const errors: LaravelFieldErrors = {};

  let user_id: string | null = null;
  if (input.user_id !== undefined && input.user_id !== null && input.user_id !== '') {
    if (typeof input.user_id !== 'string' || !UUID_REGEX.test(input.user_id.trim())) {
      addFieldError(errors, 'user_id', 'The user id field must be a valid UUID.');
    } else {
      user_id = input.user_id.trim();
    }
  }

  let email = '';
  if (typeof input.email !== 'string' || input.email.trim().length === 0) {
    addFieldError(errors, 'email', 'The email field is required.');
  } else if (!EMAIL_REGEX.test(input.email.trim())) {
    addFieldError(errors, 'email', 'The email field must be a valid email address.');
  } else {
    email = input.email.trim();
  }

  let display_name = '';
  if (typeof input.display_name !== 'string' || input.display_name.trim().length === 0) {
    addFieldError(errors, 'display_name', 'The display name field is required.');
  } else {
    display_name = input.display_name.trim();
  }

  let campaign_type = '';
  if (typeof input.campaign_type !== 'string' || input.campaign_type.trim().length === 0) {
    addFieldError(errors, 'campaign_type', 'The campaign type field is required.');
  } else {
    campaign_type = input.campaign_type.trim();
  }

  const service_name = validateNullableString(input.service_name, 'service_name', errors, {
    max: 500,
    label: 'dịch vụ',
  });

  const statusVal = validateNullableString(input.status, 'status', errors, {
    max: 100,
    label: 'trạng thái',
  });

  let metadata: Record<string, any> | any[] | null = null;
  if (input.metadata !== undefined && input.metadata !== null) {
    if (typeof input.metadata !== 'object') {
      addFieldError(errors, 'metadata', 'The metadata field must be an array or object.');
    } else {
      metadata = input.metadata;
    }
  }

  if (Object.keys(errors).length > 0) {
    throwLaravelValidationError(errors, 'Dữ liệu không hợp lệ.');
  }

  return {
    user_id,
    email,
    display_name,
    campaign_type,
    service_name,
    status: statusVal || 'success',
    metadata,
  };
}
