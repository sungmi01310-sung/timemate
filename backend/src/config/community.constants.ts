import { PostCategory } from '@prisma/client';

/** STEP 9 커뮤니티 정책 값 (한 곳에서 관리) */

// 게시글
export const POST_TITLE_MIN = 2;
export const POST_TITLE_MAX = 100;
export const POST_CONTENT_MIN = 5;
export const POST_CONTENT_MAX = 10_000;
export const POST_IMAGE_MAX = 5;
export const POST_TAG_MAX = 5;
export const TAG_NAME_MAX = 20;
export const POST_PAGE_SIZE = 10;
export const POST_PAGE_SIZE_MAX = 30;

// 이미지 (재능 이미지와 같은 규칙 — 5MB, JPG/PNG/WEBP, 매직 바이트 검사)
export const COMMUNITY_IMAGE_DIR = 'community';
export const COMMUNITY_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
/** 업로드만 하고 글에 연결하지 않은 이미지는 회원당 이 개수까지만 쌓인다 */
export const COMMUNITY_PENDING_IMAGE_MAX = 20;

// Redis (실패해도 기능은 동작: fail-open)
export const POST_WRITE_LIMIT = 5; // 게시글 작성: 10분에 5개
export const POST_WRITE_WINDOW_SECONDS = 600;
export const VIEW_DEDUP_SECONDS = 24 * 60 * 60; // 같은 사람의 조회수는 24시간에 1번
export const POPULAR_CACHE_SECONDS = 300; // 인기 글·태그 캐시 5분
export const POPULAR_WINDOW_DAYS = 7;

/** 카테고리 표시 이름 (프론트와 같은 값) */
export const POST_CATEGORY_LABEL: Record<PostCategory, string> = {
  FREE: '자유',
  TALENT: '재능 이야기',
  QUESTION: '질문',
  REVIEW: '교환 후기',
};

/** 태그 정규화: 앞의 # 제거 · 공백 제거 · 소문자 */
export const normalizeTag = (raw: string) => raw.replace(/^#+/, '').replace(/\s+/g, '').toLowerCase();

// 댓글
export const COMMENT_MAX = 1000;
export const COMMENT_PAGE_SIZE = 20;
export const COMMENT_WRITE_LIMIT = 20; // 10분에 20개
export const COMMENT_WRITE_WINDOW_SECONDS = 600;
export const POPULAR_POST_COUNT = 5;
export const POPULAR_TAG_COUNT = 10;
export const POPULAR_TAG_WINDOW_DAYS = 30;

// 스터디·모임
export const GROUP_MEMBERS_MIN = 2; // 모임장 포함
export const GROUP_MEMBERS_MAX = 50;
export const GROUP_MAX_DURATION_DAYS = 365;
export const GROUP_MAX_START_AHEAD_DAYS = 180;
export const GROUP_PAGE_SIZE = 9;

// 성장 챌린지
export const CHALLENGE_MAX_DAYS = 180;
export const CHALLENGE_MAX_START_AHEAD_DAYS = 90;
export const CHALLENGE_PAGE_SIZE = 9;
export const CHECKIN_PAGE_SIZE = 20;

/** 신고: 24시간 최대 건수 */
export const REPORT_DAILY_LIMIT = 10;
