import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export const GEMINI_HTTP_CLIENT = Symbol('GEMINI_HTTP_CLIENT');

export interface GeminiHttpResponse {
  ok: boolean;
  status: number;
  data?: any;
  text?: string;
}

export interface GeminiHttpClient {
  postJson(url: string, body: Record<string, any>, signal?: AbortSignal): Promise<GeminiHttpResponse>;
}

export class FetchGeminiHttpClient implements GeminiHttpClient {
  async postJson(
    url: string,
    body: Record<string, any>,
    signal?: AbortSignal,
  ): Promise<GeminiHttpResponse> {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    const text = await response.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return {
      ok: response.ok,
      status: response.status,
      data,
      text,
    };
  }
}

export type GeminiGenerateResult =
  | string
  | { functionCall: { name: string; args?: Record<string, any>; id?: string }; thoughtSignature?: string }
  | { error: string };

@Injectable()
export class GeminiService {
  private readonly logger = new Logger(GeminiService.name);
  private readonly baseUrl = 'https://generativelanguage.googleapis.com/v1beta/models';
  private readonly httpClient: GeminiHttpClient;

  constructor(
    private readonly configService: ConfigService,
    @Optional() @Inject(GEMINI_HTTP_CLIENT) httpClient?: GeminiHttpClient,
  ) {
    this.httpClient = httpClient ?? new FetchGeminiHttpClient();
  }

  /**
   * Calls Google Gemini `generateContent` outside MongoDB transactions with a 45s timeout,
   * preserving Laravel `App\Services\GeminiService` payload format, thinking budget, and responses.
   */
  async generateContent(
    systemInstruction: string,
    contents: Array<Record<string, any>>,
    tools?: Array<Record<string, any>> | null,
  ): Promise<GeminiGenerateResult> {
    try {
      const apiKey = String(this.configService.get<string>('GEMINI_API_KEY', '')).trim();
      const model =
        String(this.configService.get<string>('GEMINI_MODEL', '')).trim() || 'gemini-flash-latest';

      if (!apiKey) {
        this.logger.error('Gemini Service: API Key is missing.');
        return {
          error: 'Hệ thống chưa cấu hình API Key cho Gemini. Vui lòng liên hệ Admin.',
        };
      }

      const url = `${this.baseUrl}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const payload: Record<string, any> = {
        contents,
      };

      if (systemInstruction && systemInstruction.length > 0) {
        payload.systemInstruction = {
          parts: [{ text: systemInstruction }],
        };
      }

      if (tools && tools.length > 0) {
        payload.tools = [{ functionDeclarations: tools }];
        if (!model.toLowerCase().includes('flash-lite')) {
          payload.generationConfig = {
            thinkingConfig: { thinkingBudget: 0 },
          };
        }
      }

      let response = await this.httpClient.postJson(url, payload, AbortSignal.timeout(45_000));

      if (!response.ok && response.status === 400 && payload.generationConfig?.thinkingConfig) {
        const retryPayload = { ...payload };
        delete retryPayload.generationConfig;
        response = await this.httpClient.postJson(url, retryPayload, AbortSignal.timeout(45_000));
      }

      if (!response.ok) {
        this.logger.error(`Gemini API Error status=${response.status}`);
        return {
          error: 'Rất tiếc, tôi đang gặp sự cố kết nối với hệ thống AI. Vui lòng thử lại sau.',
        };
      }

      const data = response.data ?? {};
      const parts: any[] = data?.candidates?.[0]?.content?.parts ?? [];

      if (!Array.isArray(parts) || parts.length === 0) {
        const finishReason = data?.candidates?.[0]?.finishReason ?? 'unknown';
        this.logger.warn(`Gemini Response: Empty parts (finishReason=${finishReason})`);
        return {
          error: 'Tôi không thể xử lý câu hỏi này lúc này. Bạn có thể hỏi câu khác được không?',
        };
      }

      let textResult: string | null = null;
      for (const part of parts) {
        if (!part || typeof part !== 'object') continue;
        if (part.thought) {
          continue;
        }
        if (part.functionCall && typeof part.functionCall === 'object') {
          if (typeof part.thoughtSignature === 'string' && part.thoughtSignature.length > 0) {
            return { functionCall: part.functionCall, thoughtSignature: part.thoughtSignature };
          }
          return { functionCall: part.functionCall };
        }
        if (typeof part.text === 'string' && textResult === null) {
          textResult = part.text;
        }
      }

      return textResult ?? 'Tôi chưa hiểu rõ ý bạn, vui lòng nói rõ hơn nhé.';
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // Never log raw URL or API key on network exceptions
      const sanitized = message.replace(/key=[^&\s]+/gi, 'key=***');
      this.logger.error(`Gemini Service Exception: ${sanitized}`);
      return {
        error: 'Đã xảy ra lỗi hệ thống khi xử lý câu trả lời từ AI.',
      };
    }
  }
}
