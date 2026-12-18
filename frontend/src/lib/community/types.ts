/**
 * 커뮤니티 API 타입 — backend/src/domain/response/community.response.ts 와 같은 모양.
 * id 는 서버 그대로 숫자로 쓴다. (변환 계층을 두지 않음)
 */
import type { CategoryId } from "@/types";

export type PostCategory = "FREE" | "TALENT" | "QUESTION" | "REVIEW";

export const POST_CATEGORIES: { id: PostCategory; label: string; desc: string }[] = [
  { id: "FREE", label: "자유", desc: "일상과 생각을 자유롭게" },
  { id: "TALENT", label: "재능 이야기", desc: "배우고 가르치며 얻은 노하우" },
  { id: "QUESTION", label: "질문", desc: "궁금한 점을 메이트에게" },
  { id: "REVIEW", label: "교환 후기", desc: "재능 교환 경험 나누기" },
];

export const postCategoryLabel = (c: PostCategory) => POST_CATEGORIES.find((x) => x.id === c)?.label ?? c;

/** 서버 정책과 같은 값 (최종 검증은 서버) */
export const POST_LIMITS = {
  titleMin: 2,
  titleMax: 100,
  contentMin: 5,
  contentMax: 10_000,
  images: 5,
  tags: 5,
  tagLength: 20,
  imageBytes: 5 * 1024 * 1024,
} as const;

export interface PostAuthor {
  id: number;
  nickname: string;
  profileImageUrl: string | null;
}

export interface VerifiedTrade {
  talentTitle: string;
  talentCategory: CategoryId;
}

export interface PostSummary {
  id: number;
  category: PostCategory;
  title: string;
  excerpt: string;
  thumbnailUrl: string | null;
  imageCount: number;
  tags: string[];
  viewCount: number;
  likeCount: number;
  commentCount: number;
  author: PostAuthor;
  verifiedTrade: VerifiedTrade | null;
  liked: boolean;
  bookmarked: boolean;
  edited: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PostImage {
  id: number;
  url: string;
}

export interface PostDetail extends PostSummary {
  content: string;
  images: PostImage[];
  isAuthor: boolean;
}

export interface PostEdit extends PostDetail {
  tradeId: number | null;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ReviewableTrade {
  tradeId: number;
  talentTitle: string;
  talentCategory: CategoryId;
  completedAt: string;
  reviewed: boolean;
}

export interface PostInput {
  category: PostCategory;
  title: string;
  content: string;
  imageIds: number[];
  tags: string[];
  tradeId: number | null;
}

/** 태그 정규화 (서버와 같은 규칙: # 제거 · 공백 제거 · 소문자) */
export const normalizeTag = (raw: string) => raw.replace(/^#+/, "").replace(/\s+/g, "").toLowerCase();
export const TAG_PATTERN = /^[0-9a-z가-힣_]+$/;

export interface Comment {
  id: number;
  parentId: number | null;
  content: string | null;
  deleted: boolean;
  author: PostAuthor | null;
  likeCount: number;
  liked: boolean;
  isAuthor: boolean;
  edited: boolean;
  createdAt: string;
}

export interface CommentThread extends Comment {
  replies: Comment[];
}

export interface CommentPage extends Page<CommentThread> {
  commentCount: number;
}

export interface MyComment {
  id: number;
  content: string;
  postId: number;
  postTitle: string;
  createdAt: string;
}

export interface CommunityPopular {
  posts: PostSummary[];
  tags: { name: string; count: number }[];
}

export const COMMENT_MAX = 1000;
