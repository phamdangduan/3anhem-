import { InternalServerErrorException } from '@nestjs/common';
import {
  addFieldError,
  LaravelFieldErrors,
  normalizePayloadObject,
  throwLaravelValidationError,
  validateNullableString,
} from '../../../common/utils/laravel-validation.util';
import { POST_VISIBILITIES, PostVisibility } from '../schemas/post.schema';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface SyncSocialProfilePayload {
  username: string;
  bio: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  websiteUrl: string | null;
}

export interface UpdateSocialProfilePayload {
  hasDisplayName: boolean;
  display_name?: string | null;
  hasUsername: boolean;
  username?: string | null;
  hasPhone: boolean;
  phone?: string | null;
  hasAvatarUrl: boolean;
  avatar_url?: string | null;
}

export interface CreatePostMediaInput {
  url: string;
  type: string;
}

export interface CreatePostPayload {
  content: string | null;
  media: CreatePostMediaInput[];
  tags: string[];
  location_id: number | null;
  service_id: string | null;
  visibility: PostVisibility;
}

export interface StoreCommentPayload {
  content: string;
  service_id: string | null;
}

/**
 * Matches Laravel `App\Http\Requests\Tourist\SocialRequest` (returns 422 `{ success: false, message, errors }`).
 */
export function parseSyncSocialProfilePayload(body: unknown): SyncSocialProfilePayload {
  const input = normalizePayloadObject(body);
  const errors: LaravelFieldErrors = {};

  let username = '';
  const rawUsername = input.username;
  if (
    rawUsername === undefined ||
    rawUsername === null ||
    (typeof rawUsername === 'string' && rawUsername.trim().length === 0)
  ) {
    addFieldError(errors, 'username', 'Vui lòng nhập tên người dùng.');
  } else if (typeof rawUsername !== 'string') {
    addFieldError(errors, 'username', 'Tên người dùng phải là chuỗi ký tự.');
  } else {
    const trimmed = rawUsername.trim();
    if (trimmed.length < 3) {
      addFieldError(errors, 'username', 'Tên người dùng phải có ít nhất 3 ký tự.');
    }
    if (trimmed.length > 30) {
      addFieldError(errors, 'username', 'Tên người dùng không được vượt quá 30 ký tự.');
    }
    if (/\s/.test(trimmed)) {
      addFieldError(errors, 'username', 'Tên người dùng không được chứa khoảng trắng.');
    }
    username = trimmed;
  }

  const bio = validateNullableString(input.bio, 'bio', errors, {
    max: 160,
    label: 'giới thiệu',
  });
  if (errors.bio) {
    errors.bio = errors.bio.map((msg) =>
      msg.includes('160') ? 'Giới thiệu không được vượt quá 160 ký tự.' : msg,
    );
  }

  const displayName = validateNullableString(input.displayName, 'displayName', errors, {
    max: 50,
    label: 'tên hiển thị',
  });

  const avatarField = input.avatarUrl !== undefined ? input.avatarUrl : input.avatar_url;
  const avatarFieldName = input.avatarUrl !== undefined ? 'avatarUrl' : 'avatar_url';
  const avatarUrl = validateNullableString(avatarField, avatarFieldName, errors, {
    max: 2048,
    label: 'ảnh đại diện',
  });

  const websiteUrl = validateNullableString(input.websiteUrl, 'websiteUrl', errors, {
    max: 255,
    label: 'website',
  });

  if (Object.keys(errors).length > 0) {
    throwLaravelValidationError(errors, 'Dữ liệu không hợp lệ');
  }

  return {
    username,
    bio,
    displayName,
    avatarUrl,
    websiteUrl,
  };
}

/**
 * Matches Laravel `SocialController::updateProfile` `sometimes` rules.
 */
export function parseUpdateSocialProfilePayload(body: unknown): UpdateSocialProfilePayload {
  const input = normalizePayloadObject(body);
  const errors: LaravelFieldErrors = {};
  const result: UpdateSocialProfilePayload = {
    hasDisplayName: false,
    hasUsername: false,
    hasPhone: false,
    hasAvatarUrl: false,
  };

  if (Object.prototype.hasOwnProperty.call(input, 'display_name') && input.display_name !== undefined) {
    result.hasDisplayName = true;
    result.display_name = validateNullableString(input.display_name, 'display_name', errors, {
      max: 255,
      label: 'tên hiển thị',
    });
  }

  if (Object.prototype.hasOwnProperty.call(input, 'username') && input.username !== undefined) {
    result.hasUsername = true;
    result.username = validateNullableString(input.username, 'username', errors, {
      max: 50,
      label: 'tên đăng nhập',
    });
  }

  if (Object.prototype.hasOwnProperty.call(input, 'phone') && input.phone !== undefined) {
    result.hasPhone = true;
    result.phone = validateNullableString(input.phone, 'phone', errors, {
      max: 20,
      label: 'số điện thoại',
    });
  }

  if (Object.prototype.hasOwnProperty.call(input, 'avatar_url') && input.avatar_url !== undefined) {
    result.hasAvatarUrl = true;
    result.avatar_url = validateNullableString(input.avatar_url, 'avatar_url', errors, {
      max: 500,
      label: 'ảnh đại diện',
    });
  }

  if (Object.keys(errors).length > 0) {
    throw new InternalServerErrorException({
      success: false,
      message: `Lỗi cập nhật hồ sơ: ${Object.values(errors).flat()[0]}`,
    });
  }

  return result;
}

/**
 * Matches Laravel `PostController::store` validation & P5-Q5 quirk:
 * - Validation failures inside `try/catch` throw HTTP 500 `'Lỗi khi đăng bài: ...'`
 * - Preserves `url` + `type` only for `media[]` (ignoring `width`/`height` persistence per Laravel)
 */
export function parseCreatePostPayload(body: unknown): CreatePostPayload {
  const input = normalizePayloadObject(body);

  let content: string | null = null;
  if (input.content !== undefined && input.content !== null) {
    if (typeof input.content !== 'string') {
      throw new InternalServerErrorException({
        success: false,
        message: 'Lỗi khi đăng bài: content phải là chuỗi.',
      });
    }
    const trimmed = input.content.trim();
    content = trimmed.length > 0 ? trimmed : null;
  }

  const media: CreatePostMediaInput[] = [];
  if (input.media !== undefined && input.media !== null) {
    if (!Array.isArray(input.media)) {
      throw new InternalServerErrorException({
        success: false,
        message: 'Lỗi khi đăng bài: media phải là một mảng.',
      });
    }
    for (const rawItem of input.media) {
      if (typeof rawItem !== 'object' || rawItem === null) {
        throw new InternalServerErrorException({
          success: false,
          message: 'Lỗi khi đăng bài: media item không hợp lệ.',
        });
      }
      const item = rawItem as Record<string, any>;
      const urlStr = typeof item.url === 'string' ? item.url.trim() : '';
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(urlStr);
      } catch {
        throw new InternalServerErrorException({
          success: false,
          message: 'Lỗi khi đăng bài: The media url field must be a valid URL.',
        });
      }
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        throw new InternalServerErrorException({
          success: false,
          message: 'Lỗi khi đăng bài: The media url field must be a valid URL.',
        });
      }

      if (item.width !== undefined && item.width !== null && !Number.isInteger(Number(item.width))) {
        throw new InternalServerErrorException({
          success: false,
          message: 'Lỗi khi đăng bài: media.width must be an integer.',
        });
      }
      if (
        item.height !== undefined &&
        item.height !== null &&
        !Number.isInteger(Number(item.height))
      ) {
        throw new InternalServerErrorException({
          success: false,
          message: 'Lỗi khi đăng bài: media.height must be an integer.',
        });
      }

      const mediaType =
        typeof item.type === 'string' && item.type.trim().length > 0 ? item.type.trim() : 'image';
      media.push({ url: urlStr, type: mediaType });
    }
  }

  const tags: string[] = [];
  if (input.tags !== undefined && input.tags !== null) {
    if (!Array.isArray(input.tags)) {
      throw new InternalServerErrorException({
        success: false,
        message: 'Lỗi khi đăng bài: tags phải là một mảng.',
      });
    }
    for (const rawTag of input.tags) {
      const cleaned = String(rawTag ?? '').trim();
      if (cleaned.length > 0) {
        tags.push(cleaned);
      }
    }
  }

  let location_id: number | null = null;
  if (input.location_id !== undefined && input.location_id !== null && input.location_id !== '') {
    const strLoc = String(input.location_id).trim();
    if (!/^-?\d+$/.test(strLoc)) {
      throw new InternalServerErrorException({
        success: false,
        message: 'Lỗi khi đăng bài: location_id phải là số nguyên.',
      });
    }
    location_id = Number(strLoc);
  }

  let service_id: string | null = null;
  if (input.service_id !== undefined && input.service_id !== null && input.service_id !== '') {
    if (typeof input.service_id !== 'string' || !UUID_REGEX.test(input.service_id.trim())) {
      throw new InternalServerErrorException({
        success: false,
        message: 'Lỗi khi đăng bài: service_id phải là UUID hợp lệ.',
      });
    }
    service_id = input.service_id.trim();
  }

  let visibility: PostVisibility = 'public';
  if (input.visibility !== undefined && input.visibility !== null && input.visibility !== '') {
    const rawVis = String(input.visibility).trim();
    if (!POST_VISIBILITIES.includes(rawVis as PostVisibility)) {
      throw new InternalServerErrorException({
        success: false,
        message: 'Lỗi khi đăng bài: visibility không hợp lệ.',
      });
    }
    visibility = rawVis as PostVisibility;
  }

  return {
    content,
    media,
    tags,
    location_id,
    service_id,
    visibility,
  };
}

/**
 * Matches Laravel `InteractionController::storeComment` validation & P5-Q5 quirk:
 * `$request->validate(['content' => 'required|string', 'service_id' => 'nullable|uuid'])`
 * wrapped in `try/catch` returning HTTP 500 `'Lỗi khi lưu bình luận: ...'`.
 */
export function parseStoreCommentPayload(body: unknown): StoreCommentPayload {
  const input = normalizePayloadObject(body);
  const rawContent = input.content;

  if (
    rawContent === undefined ||
    rawContent === null ||
    typeof rawContent !== 'string' ||
    rawContent.trim().length === 0
  ) {
    throw new InternalServerErrorException({
      success: false,
      message: 'Lỗi khi lưu bình luận: The content field is required.',
    });
  }

  let service_id: string | null = null;
  if (input.service_id !== undefined && input.service_id !== null && input.service_id !== '') {
    if (typeof input.service_id !== 'string' || !UUID_REGEX.test(input.service_id.trim())) {
      throw new InternalServerErrorException({
        success: false,
        message: 'Lỗi khi lưu bình luận: The service_id field must be a valid UUID.',
      });
    }
    service_id = input.service_id.trim();
  }

  return {
    content: rawContent.trim(),
    service_id,
  };
}
