import { InternalServerErrorException } from '@nestjs/common';
import { normalizePayloadObject } from '../../../common/utils/laravel-validation.util';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface SendMessagePayload {
  recipient_id: string | null;
  conversation_id: string | null;
  content: string;
}

/**
 * Preserves Laravel `ChatController::sendMessage` validation & P5-Q5 quirk:
 * - Requires either `recipient_id` (UUID) or `conversation_id` (UUID)
 * - Requires non-empty string `content` (matching TrimStrings + ConvertEmptyStringsToNull)
 * - Caught inside `try/catch` and returned as HTTP 500 `Lỗi server: ...`
 */
export function parseSendMessagePayload(body: unknown): SendMessagePayload {
  const input = normalizePayloadObject(body);

  const rawRecipient =
    typeof input.recipient_id === 'string' && input.recipient_id.trim().length > 0
      ? input.recipient_id.trim()
      : null;
  const rawConversation =
    typeof input.conversation_id === 'string' && input.conversation_id.trim().length > 0
      ? input.conversation_id.trim()
      : null;

  if (!rawRecipient && !rawConversation) {
    throw new InternalServerErrorException({
      success: false,
      message: 'Lỗi server: The recipient id field is required when conversation id is not present.',
    });
  }

  if (rawRecipient && !UUID_REGEX.test(rawRecipient)) {
    throw new InternalServerErrorException({
      success: false,
      message: 'Lỗi server: The recipient id field must be a valid UUID.',
    });
  }

  if (rawConversation && !UUID_REGEX.test(rawConversation)) {
    throw new InternalServerErrorException({
      success: false,
      message: 'Lỗi server: The conversation id field must be a valid UUID.',
    });
  }

  if (typeof input.content !== 'string' || input.content.trim().length === 0) {
    throw new InternalServerErrorException({
      success: false,
      message: 'Lỗi server: The content field is required.',
    });
  }

  return {
    recipient_id: rawRecipient,
    conversation_id: rawConversation,
    content: input.content.trim(),
  };
}
