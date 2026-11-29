import * as crypto from 'crypto';

export const GEMINI_BOT_USER_ID = '00000000-0000-0000-0000-000000000000';

export const GEMINI_BOT_FALLBACK_PROFILE = {
  id: GEMINI_BOT_USER_ID,
  display_name: 'Trợ lý ảo Gemini',
  avatar_url: null,
  provider_profile: null,
} as const;

export const GEMINI_WELCOME_MESSAGE =
  "Xin chào! Tôi là Trợ lý ảo Gemini AI. Tôi có thể giúp gì cho bạn hôm nay?\n\nBạn có thể hỏi tôi về:\n- Gợi ý lịch trình du lịch (Ví dụ: 'Lập lịch trình đi Đà Lạt 3 ngày 2 đêm')\n- Tìm kiếm tour & phòng khách sạn giá tốt trên hệ thống\n- Kiểm tra thông tin các đơn đặt phòng của bạn (Ví dụ: 'Xem đơn hàng của tôi')";

export function normalizeConversationUsers(
  userA: string,
  userB: string,
): { user_one: string; user_two: string } {
  return userA < userB
    ? { user_one: userA, user_two: userB }
    : { user_one: userB, user_two: userA };
}

export function deterministicUuidFromKey(namespace: string, key: string): string {
  const hash = crypto.createHash('sha256').update(`${namespace}:${key}`).digest();
  // Format bytes as RFC 4122 UUID v4 layout for idempotent Outbox consumer IDs
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function formatVnThousandsComma(amount: number): string {
  const rounded = Math.round(Number(amount || 0));
  return String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatVnThousandsDot(amount: number): string {
  const rounded = Math.round(Number(amount || 0));
  return String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatDateDdMmYyyy(dateStr: string | Date | null | undefined): string | null {
  if (!dateStr) return null;
  if (typeof dateStr === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateStr)) {
    const [yyyy, mm, dd] = dateStr.slice(0, 10).split('-');
    return `${dd}/${mm}/${yyyy}`;
  }
  const d = dateStr instanceof Date ? dateStr : new Date(String(dateStr));
  if (Number.isNaN(d.getTime())) return null;
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}
