import type { FilePurpose } from '@prisma/client';

/**
 * STEP 16 파일 업로드 정책
 *
 * 크기 제한은 기존 서비스 정책(재능·커뮤니티·프로필 5MB, JPG·PNG·WEBP)을 그대로 따른다.
 * 서버가 검증 후 WEBP 로 다시 저장하므로(EXIF 제거), 긴 변은 용도별 최대 크기로 줄인다(확대는 하지 않음).
 */

/** 클라이언트가 보낼 수 있는 형식 (SVG·GIF·HEIC 등은 받지 않는다) */
export const UPLOAD_ALLOWED_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;
export type UploadContentType = (typeof UPLOAD_ALLOWED_TYPES)[number];

/** Content-Type 별 허용 확장자 — 파일명 확장자가 선언한 형식과 다르면 거절 */
export const UPLOAD_EXTENSIONS: Record<UploadContentType, readonly string[]> = {
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
};

/** 원본 해상도 상한 — 이보다 크면 디코딩하지 않고 거절 (디코딩 폭탄 방지) */
export const UPLOAD_MAX_DIMENSION = 8000;
export const UPLOAD_MAX_PIXELS = 40_000_000;
/** 너무 작은 이미지 (1px 추적 이미지 등) */
export const UPLOAD_MIN_DIMENSION = 16;

export interface PurposePolicy {
  /** 업로드 최대 용량 (바이트) */
  maxBytes: number;
  /** 저장 시 긴 변 최대 픽셀 (작으면 그대로) */
  maxEdge: number;
  /** 최종 저장 경로 접두어 */
  prefix: string;
  /** 공개 이미지 여부 — false 면 권한 확인 후 짧은 서명 URL 로만 조회 */
  public: boolean;
}

const MB = 1024 * 1024;

export const PURPOSE_POLICY: Record<FilePurpose, PurposePolicy> = {
  PROFILE: {
    maxBytes: 5 * MB,
    maxEdge: 1024,
    prefix: 'profiles',
    public: true,
  },
  TALENT: { maxBytes: 5 * MB, maxEdge: 1920, prefix: 'talents', public: true },
  COMMUNITY: {
    maxBytes: 5 * MB,
    maxEdge: 1920,
    prefix: 'community',
    public: true,
  },
  GROUP: { maxBytes: 5 * MB, maxEdge: 1920, prefix: 'groups', public: true },
  CHALLENGE: {
    maxBytes: 5 * MB,
    maxEdge: 1920,
    prefix: 'challenges',
    public: true,
  },
  CHAT: { maxBytes: 10 * MB, maxEdge: 2048, prefix: 'chats', public: false },
};

/** 클라이언트 업로드용 임시 경로 접두어 — S3 Lifecycle 은 이 접두어에만 건다 */
export const STAGING_PREFIX = 'staging';

/** 업로드 URL 유효 시간 (초) — 기본 5분. 환경변수 UPLOAD_URL_EXPIRES_IN 으로 조정 (60~900) */
export const UPLOAD_URL_EXPIRES_DEFAULT = 300;
/** 비공개(채팅) 이미지 조회 URL 유효 시간 (초) */
export const DOWNLOAD_URL_EXPIRES_SECONDS = 300;

/** 회원당 아직 확정되지 않은(PENDING·UPLOADED) 업로드 개수 상한 */
export const UPLOAD_PENDING_LIMIT = 20;
/** 회원당 업로드 URL 발급 빈도 제한 */
export const UPLOAD_RATE_LIMIT = 30;
export const UPLOAD_RATE_WINDOW_SECONDS = 600;

/** 정리 작업 기준 */
export const UPLOAD_CLEANUP = {
  /** PENDING 이 만료 후 이 시간이 지나면 FAILED 로 바꾸고 임시 객체를 지운다 */
  pendingGraceMs: 10 * 60 * 1000,
  /** UPLOADED(검증 중) 상태로 이 시간 이상 멈춰 있으면 (서버 중단 등) 실패 처리 */
  stuckMs: 10 * 60 * 1000,
  /** 검증됐지만 어디에도 연결되지 않은 파일은 이 시간이 지나면 삭제 (사용 중인 파일은 대상 아님) */
  orphanMs: 24 * 60 * 60 * 1000,
  /** 한 번에 처리할 행 수 */
  batch: 100,
};

/** 파일 사용처 — FileAsset.refType */
export const FILE_REF = {
  MEMBER_PROFILE: 'MEMBER_PROFILE',
  TALENT: 'TALENT',
  POST_IMAGE: 'POST_IMAGE',
  CHAT_MESSAGE: 'CHAT_MESSAGE',
  /** 정리 작업이 실제 참조를 발견해 남겨 둔 파일 */
  IN_USE: 'IN_USE',
} as const;
export type FileRefType = (typeof FILE_REF)[keyof typeof FILE_REF];

/** 업로드 API 가 PostImage 로 바꿔 줄 수 있는 용도 (게시글·모임·챌린지는 기존 PostImage 흐름을 그대로 쓴다) */
export const POST_IMAGE_PURPOSES: readonly FilePurpose[] = [
  'COMMUNITY',
  'GROUP',
  'CHALLENGE',
];

/** DB 에 저장하는 새 파일 경로 형식 — /api/files/{publicId} (만료되는 URL 이 아니라 안정적인 식별자) */
export const FILE_PATH_PREFIX = '/api/files/';
export const FILE_PATH_REGEX = /^\/api\/files\/([0-9a-f-]{36})$/;
