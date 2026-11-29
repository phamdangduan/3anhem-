import {
  InternalServerErrorException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Logger } from '@nestjs/common';
import * as fs from 'fs';
import { Long } from 'mongodb';
import * as path from 'path';
import { CounterService } from '../../src/modules/counter/counter.service';
import {
  parseCreatePostPayload,
  parseStoreCommentPayload,
  parseSyncSocialProfilePayload,
  parseUpdateSocialProfilePayload,
} from '../../src/modules/social/dto/social.dto';
import { serializeTag } from '../../src/modules/social/schemas/tag.schema';
import {
  buildLaravelPaginator,
  serializeHydratedPost,
} from '../../src/modules/social/social-serializer.helper';

describe('Phase 5 Wave 5.3 Social Module Unit Tests', () => {
  describe('Laravel Validation & P5-Q5 Error Contract', () => {
    it('validates onboarding syncSocialProfile returning HTTP 422 errors object matching SocialRequest', () => {
      const ok = parseSyncSocialProfilePayload({
        username: 'viet_traveler',
        bio: 'Thích khám phá Việt Nam',
        displayName: 'Dân Du Lịch',
        avatarUrl: 'https://cdn.example.com/avt.jpg',
      });
      expect(ok).toEqual({
        username: 'viet_traveler',
        bio: 'Thích khám phá Việt Nam',
        displayName: 'Dân Du Lịch',
        avatarUrl: 'https://cdn.example.com/avt.jpg',
        websiteUrl: null,
      });

      const emptyErr = (() => {
        try {
          parseSyncSocialProfilePayload({ username: '   ', bio: 'a'.repeat(161) });
        } catch (err) {
          expect(err).toBeInstanceOf(UnprocessableEntityException);
          return (err as UnprocessableEntityException).getResponse() as Record<string, any>;
        }
        throw new Error('Expected 422');
      })();
      expect(emptyErr.errors.username).toEqual(['Vui lòng nhập tên người dùng.']);
      expect(emptyErr.errors.bio).toEqual(['Giới thiệu không được vượt quá 160 ký tự.']);

      const spaceErr = (() => {
        try {
          parseSyncSocialProfilePayload({ username: 'has space' });
        } catch (err) {
          expect(err).toBeInstanceOf(UnprocessableEntityException);
          return (err as UnprocessableEntityException).getResponse() as Record<string, any>;
        }
        throw new Error('Expected 422');
      })();
      expect(spaceErr.errors.username).toContain('Tên người dùng không được chứa khoảng trắng.');
    });

    it('preserves P5-Q5 Laravel quirk on POST /api/social/posts and storeComment (HTTP 500 & media drops width/height)', () => {
      const parsedPost = parseCreatePostPayload({
        content: '  Check in Đà Lạt  ',
        media: [{ url: 'https://cdn.example.com/p.jpg', type: 'image', width: 1200, height: 800 }],
        tags: ['DaNang', '  Travel  '],
        location_id: '1',
        visibility: 'public',
      });
      expect(parsedPost.content).toBe('Check in Đà Lạt');
      expect(parsedPost.media).toEqual([{ url: 'https://cdn.example.com/p.jpg', type: 'image' }]);
      expect((parsedPost.media[0] as any).width).toBeUndefined();
      expect((parsedPost.media[0] as any).height).toBeUndefined();
      expect(parsedPost.location_id).toBe(1);

      expect(() =>
        parseCreatePostPayload({ media: [{ url: 'not-a-url' }] }),
      ).toThrow(InternalServerErrorException);

      expect(() => parseStoreCommentPayload({ content: '   ' })).toThrow(
        InternalServerErrorException,
      );
      expect(() =>
        parseStoreCommentPayload({ content: 'Nice', service_id: 'invalid-uuid' }),
      ).toThrow(InternalServerErrorException);

      expect(
        parseUpdateSocialProfilePayload({ display_name: 'New Name', username: 'new_handle' }),
      ).toMatchObject({
        hasDisplayName: true,
        display_name: 'New Name',
        hasUsername: true,
        username: 'new_handle',
      });
    });
  });

  describe('BigInt SafeInt Guard & Social Serializers', () => {
    it('serializes safe BSON Long Tag IDs as numbers and > MAX_SAFE_INTEGER as exact strings', () => {
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      try {
        const counterService = new CounterService({} as any, {} as any);
        const safeTag = serializeTag(
          {
            id: Long.fromNumber(42),
            name: 'danang',
            display_name: 'DaNang',
            type: 'category',
            created_at: new Date('2026-11-28T10:00:00.000Z'),
          },
          (v) => counterService.serializeBigIntId(v),
        );
        expect(safeTag.id).toBe(42);
        expect(typeof safeTag.id).toBe('number');

        const unsafeId = Long.fromString('9007199254740993');
        const hugeTag = serializeTag(
          {
            id: unsafeId,
            name: 'bigtag',
            display_name: 'BigTag',
            type: 'category',
            created_at: new Date('2026-11-28T10:00:00.000Z'),
          },
          (v) => counterService.serializeBigIntId(v),
        );
        expect(hugeTag.id).toBe('9007199254740993');
        expect(typeof hugeTag.id).toBe('string');
      } finally {
        warnSpy.mockRestore();
      }
    });

    it('hydrates Post relations, is_liked (0|1), sorted media order, and Laravel Paginator', () => {
      const counterService = new CounterService({} as any, {} as any);
      const tagId = Long.fromNumber(7);
      const post = serializeHydratedPost(
        {
          id: 'post-1',
          user_id: 'author-1',
          content: 'Hello Social',
          location_id: 2,
          service_id: 'svc-1',
          visibility: 'public',
          likes_count: 3,
          comments_count: 1,
          tag_ids: [tagId],
          media: [
            { id: 'm-2', url: '/images/b.jpg', type: 'image', order: 1, created_at: new Date() },
            { id: 'm-1', url: 'https://cdn.example.com/a.jpg', type: 'image', order: 0, created_at: new Date() },
          ],
          created_at: new Date('2026-11-28T10:00:00.000Z'),
          updated_at: new Date('2026-11-28T10:00:00.000Z'),
        },
        {
          userMap: new Map([['author-1', { id: 'author-1', display_name: 'Author', avatar_url: '/images/av.jpg' }]]),
          profileMap: new Map([['author-1', { id: 'sp-1', user_id: 'author-1', username: 'author_vn', followers_count: 5 }]]),
          tagMap: new Map([['7', { id: tagId, name: 'dalat', display_name: 'DaLat', type: 'category' }]]),
          locationMap: new Map([[2, { id: 2, name: 'Đà Lạt', slug: 'da-lat', image_url: '/images/dl.jpg' }]]),
          serviceMap: new Map([['svc-1', { id: 'svc-1', name: 'Tour DL', slug: 'tour-dl', type: 'tour', status: 'active', base_price: 500000, media: [] }]]),
          likedPostIds: new Set(['post-1']),
          followingUserIds: new Set(['author-1']),
          includeLikedAndFollowing: true,
        },
        'https://api.stb.local',
        (v) => counterService.serializeBigIntId(v),
      );

      expect(post.is_liked).toBe(1);
      expect(post.author.is_following).toBe(true);
      expect(post.author.social_profile.username).toBe('author_vn');
      expect(post.media.map((m: any) => m.order)).toEqual([0, 1]);
      expect(post.media[1].url).toBe('https://api.stb.local/images/b.jpg');
      expect(post.tags[0].id).toBe(7);
      expect(post.location.name).toBe('Đà Lạt');

      const pag = buildLaravelPaginator([], 0, 1, 10, '/api/social/posts');
      expect(pag.last_page).toBe(1);
      expect(pag.from).toBeNull();
      expect(pag.to).toBeNull();
    });
  });

  describe('Wave 5.3 Architectural, No-Circular & No-Activity Guards', () => {
    it('enforces DAG boundaries, zero forwardRef(), zero Activity collection schema, and zero external I/O in SocialModule', () => {
      const srcRoot = path.resolve(__dirname, '../../src');
      const files = (fs.readdirSync(srcRoot, { recursive: true }) as string[])
        .filter((rel) => rel.endsWith('.ts'))
        .map((rel) => ({ rel: rel.replace(/\\/g, '/'), fullPath: path.join(srcRoot, rel) }));

      for (const { rel, fullPath } of files) {
        const content = fs.readFileSync(fullPath, 'utf8');
        expect(content).not.toMatch(/\bforwardRef\s*\(/);
        expect(content).not.toMatch(/collection:\s*'activities'/);

        if (rel.startsWith('modules/auth/') || rel.startsWith('modules/service/') || rel.startsWith('modules/catalog/')) {
          expect(content).not.toMatch(/\bSocialModule\b|modules\/social/);
        }
        if (rel.startsWith('modules/social/')) {
          expect(content).not.toMatch(/\b(nodemailer|sendMail|fetch\(|axios|generativelanguage|new Pusher)\b/);
        }
      }
    });
  });
});
