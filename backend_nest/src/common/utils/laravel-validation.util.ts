import { UnprocessableEntityException, ValidationError } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

export type LaravelFieldErrors = Record<string, string[]>;

function flattenValidationErrors(
  validationErrors: ValidationError[],
  prefix = '',
  acc: LaravelFieldErrors = {},
): LaravelFieldErrors {
  for (const err of validationErrors) {
    const field = prefix ? `${prefix}.${err.property}` : err.property;
    if (err.constraints) {
      for (const msg of Object.values(err.constraints)) {
        addFieldError(acc, field, msg);
      }
    }
    if (err.children && err.children.length > 0) {
      flattenValidationErrors(err.children, field, acc);
    }
  }
  return acc;
}

/**
 * Validates and transforms a plain request body against a class-validator DTO,
 * throwing HTTP 422 `{ success: false, message, errors }` matching Laravel `$request->validate(...)`
 * while bypassing global ValidationPipe (`400`) via plain `Record<string, any>` controller param typing.
 */
export async function validateDtoAsLaravel422<T extends object>(
  metatype: new () => T,
  rawBody: unknown,
): Promise<T> {
  const dto = plainToInstance(metatype, normalizePayloadObject(rawBody));
  const validationErrors = await validate(dto, {
    whitelist: true,
    forbidUnknownValues: false,
  });
  if (validationErrors.length > 0) {
    const errors = flattenValidationErrors(validationErrors);
    const flat = Object.values(errors).flat();
    throw new UnprocessableEntityException({
      success: false,
      message: flat[0] ?? 'Dữ liệu không hợp lệ.',
      errors,
    });
  }
  return dto;
}

export function addFieldError(
  errors: LaravelFieldErrors,
  field: string,
  message: string,
): void {
  if (!errors[field]) {
    errors[field] = [];
  }
  errors[field].push(message);
}

/**
 * Throws HTTP 422 matching Laravel Validator response payload:
 * `{ success: false, message, errors: { [field]: string[] } }`.
 * Preserved verbatim by `HttpExceptionFilter` because `'success' in record`.
 */
export function throwLaravelValidationError(
  errors: LaravelFieldErrors,
  message?: string,
): never {
  const firstError = Object.values(errors).flat()[0];
  throw new UnprocessableEntityException({
    success: false,
    message: message ?? firstError ?? 'Dữ liệu không hợp lệ',
    errors,
  });
}

export function normalizePayloadObject(body: unknown): Record<string, any> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return {};
  }
  return body as Record<string, any>;
}

/**
 * Matches Laravel `TrimStrings` + `ConvertEmptyStringsToNull` middleware behavior.
 */
export function normalizeLaravelString(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export function validateRequiredString(
  raw: unknown,
  field: string,
  errors: LaravelFieldErrors,
  options: { min?: number; max?: number; label?: string } = {},
): string {
  const label = options.label ?? field;
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim().length === 0)) {
    addFieldError(errors, field, `Trường ${label} là bắt buộc.`);
    return '';
  }
  if (typeof raw !== 'string') {
    addFieldError(errors, field, `Trường ${label} phải là chuỗi ký tự.`);
    return '';
  }
  const trimmed = raw.trim();
  if (options.min !== undefined && trimmed.length < options.min) {
    addFieldError(errors, field, `Trường ${label} phải có ít nhất ${options.min} ký tự.`);
  }
  if (options.max !== undefined && trimmed.length > options.max) {
    addFieldError(errors, field, `Trường ${label} không được vượt quá ${options.max} ký tự.`);
  }
  return trimmed;
}

export function validateNullableString(
  raw: unknown,
  field: string,
  errors: LaravelFieldErrors,
  options: { max?: number; label?: string } = {},
): string | null {
  const label = options.label ?? field;
  if (raw === undefined || raw === null) {
    return null;
  }
  if (typeof raw !== 'string') {
    addFieldError(errors, field, `Trường ${label} phải là chuỗi ký tự.`);
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (options.max !== undefined && trimmed.length > options.max) {
    addFieldError(errors, field, `Trường ${label} không được vượt quá ${options.max} ký tự.`);
  }
  return trimmed;
}

export function validateRequiredIntRange(
  raw: unknown,
  field: string,
  errors: LaravelFieldErrors,
  min: number,
  max: number,
  label = field,
): number {
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
    addFieldError(errors, field, `Trường ${label} là bắt buộc.`);
    return 0;
  }
  if (typeof raw === 'boolean' || (typeof raw !== 'number' && typeof raw !== 'string')) {
    addFieldError(errors, field, `Trường ${label} phải là số nguyên.`);
    return 0;
  }
  const str = String(raw).trim();
  if (!/^-?\d+$/.test(str)) {
    addFieldError(errors, field, `Trường ${label} phải là số nguyên.`);
    return 0;
  }
  const parsed = Number(str);
  if (!Number.isSafeInteger(parsed)) {
    addFieldError(errors, field, `Trường ${label} phải là số nguyên.`);
    return 0;
  }
  if (parsed < min || parsed > max) {
    addFieldError(errors, field, `Trường ${label} phải nằm trong khoảng từ ${min} đến ${max}.`);
  }
  return parsed;
}
