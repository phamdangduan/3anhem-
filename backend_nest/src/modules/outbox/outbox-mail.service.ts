import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { OutboxEvent } from './schemas/outbox-event.schema';

export const MAIL_TRANSPORT = Symbol('MAIL_TRANSPORT');

export interface MailSendOptions {
  from: string;
  to: string;
  subject: string;
  html?: string;
  text?: string;
}

export interface MailTransport {
  sendMail(mailOptions: MailSendOptions): Promise<Record<string, any>>;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHttpUrl(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw) return '#';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return raw;
    }
  } catch {
    // Fall back safely on relative/malformed URLs
  }
  return '#';
}

/**
 * Render HTML & plain-text bodies matching Laravel `resources/views/emails/upsell_invitation.blade.php`.
 * Preserves Phase 3 payload fields (`userName`, `serviceName`, `targetRoom`, `upgradeUrl`).
 */
export function renderUpsellInvitationEmail(
  payload: Record<string, any>,
  appName: string,
): { html: string; text: string } {
  const userName = String(payload.userName ?? 'Quý khách');
  const serviceName = String(payload.serviceName ?? 'Dịch vụ du lịch');
  const targetRoom = String(payload.targetRoom ?? 'Phòng nâng cấp');
  const safeUpgradeUrl = sanitizeHttpUrl(payload.upgradeUrl);
  const resolvedAppName = appName || 'Social Travel Booking';

  const html = [
    '<div style="font-family: Arial, sans-serif; color: #1f2937; line-height: 1.6; max-width: 600px; margin: 0 auto;">',
    `  <h1>Chào ${escapeHtml(userName)},</h1>`,
    `  <p>Cảm ơn bạn đã tin tưởng đặt dịch vụ <strong>${escapeHtml(serviceName)}</strong> trên hệ thống của chúng tôi!</p>`,
    '  <p>Dựa trên đơn hàng của bạn, chúng tôi nhận thấy bạn đủ điều kiện tham gia chương trình <strong>Nâng cấp Đặc biệt</strong> từ nhà cung cấp.</p>',
    '  <h3>Ưu đãi dành riêng cho bạn:</h3>',
    '  <ul>',
    `    <li><strong>Nâng cấp phòng:</strong> Từ phòng tiêu chuẩn lên phòng <strong>${escapeHtml(targetRoom)}</strong> sang trọng hơn.</li>`,
    '    <li><strong>Quà tặng kèm:</strong> Bạn có thể nhận thêm các voucher giảm giá cho các dịch vụ đi kèm (xe đưa đón, tour tham quan...) nếu có trong chương trình.</li>',
    '  </ul>',
    '  <p>Đừng bỏ lỡ cơ hội tận hưởng chuyến đi trọn vẹn hơn với mức giá ưu đãi nhất!</p>',
    `  <p style="margin: 24px 0;"><a href="${escapeHtml(safeUpgradeUrl)}" style="display: inline-block; background-color: #2563eb; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: bold;">Xem chi tiết &amp; Nâng cấp ngay</a></p>`,
    '  <p>Nếu bạn có bất kỳ thắc mắc nào, vui lòng liên hệ với bộ phận hỗ trợ của chúng tôi.</p>',
    `  <p>Trân trọng,<br />Đội ngũ ${escapeHtml(resolvedAppName)}</p>`,
    '</div>',
  ].join('\n');

  const text = [
    `Chào ${userName},`,
    '',
    `Cảm ơn bạn đã tin tưởng đặt dịch vụ ${serviceName} trên hệ thống của chúng tôi!`,
    'Dựa trên đơn hàng của bạn, chúng tôi nhận thấy bạn đủ điều kiện tham gia chương trình Nâng cấp Đặc biệt từ nhà cung cấp.',
    '',
    'Ưu đãi dành riêng cho bạn:',
    `- Nâng cấp phòng: Từ phòng tiêu chuẩn lên phòng ${targetRoom} sang trọng hơn.`,
    '- Quà tặng kèm: Bạn có thể nhận thêm các voucher giảm giá cho các dịch vụ đi kèm (xe đưa đón, tour tham quan...) nếu có trong chương trình.',
    '',
    'Đừng bỏ lỡ cơ hội tận hưởng chuyến đi trọn vẹn hơn với mức giá ưu đãi nhất!',
    `Xem chi tiết & Nâng cấp ngay: ${safeUpgradeUrl}`,
    '',
    'Nếu bạn có bất kỳ thắc mắc nào, vui lòng liên hệ với bộ phận hỗ trợ của chúng tôi.',
    '',
    'Trân trọng,',
    `Đội ngũ ${resolvedAppName}`,
  ].join('\n');

  return { html, text };
}

/**
 * Render HTML & plain-text email for abandoned booking recovery campaigns.
 */
export function renderAbandonedBookingEmail(
  payload: Record<string, any>,
  appName: string,
): { html: string; text: string } {
  const displayName = String(payload.displayName ?? 'Quý khách');
  const serviceName = String(payload.serviceName ?? 'Dịch vụ du lịch');
  const bookingCode = String(payload.bookingCode ?? '');
  const recoveryUrl = sanitizeHttpUrl(payload.recoveryUrl);
  const resolvedAppName = appName || 'Social Travel Booking';

  const html = [
    '<div style="font-family: Arial, sans-serif; color: #1f2937; line-height: 1.6; max-width: 600px; margin: 0 auto;">',
    `  <h2>Chào ${escapeHtml(displayName)},</h2>`,
    `  <p>Đơn đặt dịch vụ <strong>${escapeHtml(serviceName)}</strong> (mã <strong>#${escapeHtml(bookingCode)}</strong>) của bạn đang chờ hoàn tất thanh toán.</p>`,
    `  <p style="margin: 24px 0;"><a href="${escapeHtml(recoveryUrl)}" style="display: inline-block; background-color: #2563eb; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: bold;">Tiếp tục thanh toán</a></p>`,
    `  <p>Trân trọng,<br />Đội ngũ ${escapeHtml(resolvedAppName)}</p>`,
    '</div>',
  ].join('\n');

  const text = [
    `Chào ${displayName},`,
    `Đơn đặt dịch vụ ${serviceName} (#${bookingCode}) đang chờ hoàn tất thanh toán.`,
    `Tiếp tục thanh toán: ${recoveryUrl}`,
    `Trân trọng, Đội ngũ ${resolvedAppName}`,
  ].join('\n');

  return { html, text };
}

/**
 * Render HTML & plain-text email for post-trip review reminder campaigns.
 */
export function renderPostTripReviewEmail(
  payload: Record<string, any>,
  appName: string,
): { html: string; text: string } {
  const displayName = String(payload.displayName ?? 'Quý khách');
  const serviceName = String(payload.serviceName ?? 'Dịch vụ du lịch');
  const bookingCode = String(payload.bookingCode ?? '');
  const reviewUrl = sanitizeHttpUrl(payload.reviewUrl);
  const resolvedAppName = appName || 'Social Travel Booking';

  const html = [
    '<div style="font-family: Arial, sans-serif; color: #1f2937; line-height: 1.6; max-width: 600px; margin: 0 auto;">',
    `  <h2>Chào ${escapeHtml(displayName)},</h2>`,
    `  <p>Cảm ơn bạn đã hoàn thành chuyến trải nghiệm <strong>${escapeHtml(serviceName)}</strong> (mã đơn <strong>#${escapeHtml(bookingCode)}</strong>).</p>`,
    '  <p>Hãy chia sẻ cảm nhận của bạn để giúp cộng đồng du lịch lựa chọn dịch vụ tốt hơn!</p>',
    `  <p style="margin: 24px 0;"><a href="${escapeHtml(reviewUrl)}" style="display: inline-block; background-color: #059669; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: bold;">Đánh giá ngay</a></p>`,
    `  <p>Trân trọng,<br />Đội ngũ ${escapeHtml(resolvedAppName)}</p>`,
    '</div>',
  ].join('\n');

  const text = [
    `Chào ${displayName},`,
    `Cảm ơn bạn đã hoàn thành dịch vụ ${serviceName} (#${bookingCode}).`,
    `Đánh giá ngay: ${reviewUrl}`,
    `Trân trọng, Đội ngũ ${resolvedAppName}`,
  ].join('\n');

  return { html, text };
}

export function createNodemailerTransport(configService: ConfigService): MailTransport {
  const mailEnabled = configService.get<boolean>('MAIL_ENABLED', false);
  if (!mailEnabled) {
    // Non-network stub transport for dev/test when SMTP delivery is disabled.
    return nodemailer.createTransport({ jsonTransport: true }) as unknown as MailTransport;
  }

  const host = configService.get<string>('MAIL_HOST', '127.0.0.1');
  const port = configService.get<number>('MAIL_PORT', 2525);
  const secure = configService.get<boolean>('MAIL_SECURE', false);
  const username = configService.get<string>('MAIL_USERNAME', '');
  const password = configService.get<string>('MAIL_PASSWORD', '');

  return nodemailer.createTransport({
    host,
    port,
    secure,
    ...(username ? { auth: { user: username, pass: password } } : {}),
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 12_000,
  }) as unknown as MailTransport;
}

@Injectable()
export class OutboxMailService {
  private readonly logger = new Logger(OutboxMailService.name);
  private readonly mailTransport: MailTransport;

  constructor(
    private readonly configService: ConfigService,
    @Optional() @Inject(MAIL_TRANSPORT) mailTransport?: MailTransport,
  ) {
    this.mailTransport = mailTransport ?? createNodemailerTransport(configService);
  }

  async dispatchEmail(event: OutboxEvent): Promise<void> {
    const eventName = String(event.event_name ?? '').trim();
    const payload = event.payload ?? {};

    const to = typeof payload.to === 'string' ? payload.to.trim() : '';
    const subject = typeof payload.subject === 'string' ? payload.subject.trim() : '';
    if (!to || !subject) {
      throw new Error(
        `Invalid email outbox event ${event.id} (${eventName || 'unknown'}): missing recipient or subject.`,
      );
    }

    const fromAddress = this.configService.get<string>(
      'MAIL_FROM_ADDRESS',
      'noreply@socialtravelbooking.com',
    );
    const fromName = this.configService.get<string>('MAIL_FROM_NAME', 'Social Travel Booking');
    const from = fromName ? `"${fromName.replace(/"/g, '')}" <${fromAddress}>` : fromAddress;

    let html: string | undefined = typeof payload.html === 'string' ? payload.html : undefined;
    let text: string | undefined = typeof payload.text === 'string' ? payload.text : undefined;

    if (eventName === 'UpsellInvitationMail') {
      const rendered = renderUpsellInvitationEmail(payload, fromName);
      html = rendered.html;
      text = rendered.text;
    } else if (eventName === 'AbandonedBookingReminderMail') {
      const rendered = renderAbandonedBookingEmail(payload, fromName);
      html = rendered.html;
      text = rendered.text;
    } else if (eventName === 'PostTripReviewRequestMail') {
      const rendered = renderPostTripReviewEmail(payload, fromName);
      html = rendered.html;
      text = rendered.text;
    } else if (!html && !text) {
      throw new Error(
        `Unsupported email outbox event "${eventName || '<empty>'}" (${event.id}): missing body template or html/text payload.`,
      );
    }

    await this.mailTransport.sendMail({
      from,
      to,
      subject,
      html,
      text,
    });

    const mailEnabled = this.configService.get<boolean>('MAIL_ENABLED', false);
    this.logger.log(
      `Dispatched email event=${eventName} key=${event.idempotency_key} transport=${mailEnabled ? 'smtp' : 'stub'}`,
    );
  }
}
