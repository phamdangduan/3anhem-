import {
  addFieldError,
  LaravelFieldErrors,
  normalizePayloadObject,
  throwLaravelValidationError,
  validateRequiredIntRange,
  validateRequiredString,
} from '../../../common/utils/laravel-validation.util';

export interface CreateBookingReviewPayload {
  booking_id: string;
  rating: number;
  content: string;
  images: string[];
}

export interface CreateServiceFeedbackPayload {
  content: string;
  rating: number;
}

export interface ReplyReviewPayload {
  reply: string;
}

export interface AdminReviewQuery {
  rating?: string;
  replied?: string;
  search?: string;
  page?: string;
  per_page?: string;
}

export function parseCreateBookingReviewPayload(body: unknown): CreateBookingReviewPayload {
  const input = normalizePayloadObject(body);
  const errors: LaravelFieldErrors = {};

  const booking_id = validateRequiredString(input.booking_id, 'booking_id', errors, {
    label: 'đơn đặt chỗ',
  });
  const rating = validateRequiredIntRange(input.rating, 'rating', errors, 1, 5, 'số sao đánh giá');
  const content = validateRequiredString(input.content, 'content', errors, {
    min: 10,
    label: 'nội dung đánh giá',
  });

  let images: string[] = [];
  if (input.images !== undefined && input.images !== null) {
    if (!Array.isArray(input.images)) {
      addFieldError(errors, 'images', 'Trường hình ảnh phải là một mảng.');
    } else {
      images = input.images
        .map((item) => (typeof item === 'string' ? item.trim() : String(item ?? '').trim()))
        .filter((item) => item.length > 0);
    }
  }

  if (Object.keys(errors).length > 0) {
    throwLaravelValidationError(errors);
  }

  return {
    booking_id,
    rating,
    content,
    images,
  };
}

export function parseCreateServiceFeedbackPayload(body: unknown): CreateServiceFeedbackPayload {
  const input = normalizePayloadObject(body);
  const errors: LaravelFieldErrors = {};

  const content = validateRequiredString(input.content, 'content', errors, {
    max: 1000,
    label: 'nội dung đánh giá',
  });
  const rating = validateRequiredIntRange(input.rating, 'rating', errors, 1, 5, 'số sao đánh giá');

  if (Object.keys(errors).length > 0) {
    throwLaravelValidationError(errors, 'Dữ liệu không hợp lệ');
  }

  return {
    content,
    rating,
  };
}

export function parseReplyReviewPayload(body: unknown): ReplyReviewPayload {
  const input = normalizePayloadObject(body);
  const errors: LaravelFieldErrors = {};

  const reply = validateRequiredString(input.reply, 'reply', errors, {
    max: 1000,
    label: 'nội dung phản hồi',
  });

  if (Object.keys(errors).length > 0) {
    throwLaravelValidationError(errors);
  }

  return { reply };
}
