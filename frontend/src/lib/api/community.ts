/**
 * 커뮤니티 API — NestJS PostController (STEP 9)
 *
 *   GET    /api/community/posts                     목록·검색 (비회원 가능)
 *   GET    /api/community/posts/:id                 상세 (비회원 가능, 404 없음 / 410 삭제됨)
 *   GET    /api/community/posts/:id/related         관련 글
 *   GET    /api/community/posts/:id/edit            수정 화면용 (작성자만)
 *   POST   /api/community/posts                     작성      PATCH/DELETE /api/community/posts/:id
 *   POST   /api/community/images                    이미지 업로드 (multipart, image)
 *   DELETE /api/community/images/:id                첨부 전 이미지 삭제
 *   GET    /api/community/posts/reviewable-trades   후기 쓸 수 있는 내 완료 거래
 *   GET    /api/community/me/posts                  내가 쓴 글
 *
 * mock 을 쓰지 않는다. 작성자 id 는 보내지 않는다(서버가 로그인 쿠키로 결정).
 */
import { apiFetch, type ApiResponse } from "./client";
import { uploadFile, type UploadOptions } from "./upload";
import { toFeedQueryString, type FeedQuery } from "@/lib/community/query";
import type {
  Comment,
  CommentPage,
  CommunityPopular,
  MyComment,
  Page,
  PostDetail,
  PostEdit,
  PostImage,
  PostInput,
  PostSummary,
  ReviewableTrade,
} from "@/lib/community/types";

const get = async <T>(path: string) => (await apiFetch<ApiResponse<T>>(path)).data;
const send = async <T>(method: string, path: string, body?: unknown) =>
  (await apiFetch<ApiResponse<T>>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })).data;

export const getPosts = (q: FeedQuery, pageSize = 10) => {
  const qs = toFeedQueryString(q);
  return get<Page<PostSummary>>(`/community/posts?${qs}${qs ? "&" : ""}pageSize=${pageSize}`);
};

export const getPost = (id: number) => get<PostDetail>(`/community/posts/${id}`);
export const getPostForEdit = (id: number) => get<PostEdit>(`/community/posts/${id}/edit`);
export const getRelatedPosts = (id: number) => get<PostSummary[]>(`/community/posts/${id}/related`);

export const createPost = (input: PostInput) => send<PostDetail>("POST", "/community/posts", input);
export const updatePost = (id: number, input: Partial<PostInput>) => send<PostDetail>("PATCH", `/community/posts/${id}`, input);
export const deletePost = (id: number) => send<{ id: number }>("DELETE", `/community/posts/${id}`);

/** 게시글·모임·챌린지 이미지 — 저장소에 직접 올린 뒤(uploadFile) 첨부 대기 이미지로 등록한다 */
export async function uploadPostImage(file: File, purpose: "COMMUNITY" | "GROUP" | "CHALLENGE" = "COMMUNITY", opts?: UploadOptions) {
  const uploaded = await uploadFile(purpose, file, opts);
  return (await apiFetch<ApiResponse<PostImage>>("/community/images", { method: "POST", body: JSON.stringify({ fileId: uploaded.id }) })).data;
}
export const deletePendingImage = (id: number) => send<{ id: number }>("DELETE", `/community/images/${id}`);

export const getReviewableTrades = async () => (await get<{ items: ReviewableTrade[] }>("/community/posts/reviewable-trades")).items;
export const getMyPosts = (page = 1, pageSize = 10) => get<Page<PostSummary>>(`/community/me/posts?page=${page}&pageSize=${pageSize}`);

/* ── 9-2 좋아요 · 북마크 · 댓글 · 인기 ── */

export const setPostLike = (id: number, like: boolean) => send<{ liked: boolean; likeCount: number }>(like ? "PUT" : "DELETE", `/community/posts/${id}/like`);
export const setBookmark = (id: number, on: boolean) => send<{ bookmarked: boolean }>(on ? "PUT" : "DELETE", `/community/posts/${id}/bookmark`);
export const setCommentLike = (id: number, like: boolean) => send<{ liked: boolean; likeCount: number }>(like ? "PUT" : "DELETE", `/community/comments/${id}/like`);

export const getComments = (postId: number, page = 1) => get<CommentPage>(`/community/posts/${postId}/comments?page=${page}`);
export const createComment = (postId: number, content: string, parentId?: number) =>
  send<Comment>("POST", `/community/posts/${postId}/comments`, parentId ? { content, parentId } : { content });
export const updateComment = (id: number, content: string) => send<Comment>("PATCH", `/community/comments/${id}`, { content });
export const deleteComment = (id: number) => send<{ id: number }>("DELETE", `/community/comments/${id}`);

export const getPopular = () => get<CommunityPopular>("/community/popular");
export const getMyBookmarks = (page = 1, pageSize = 10) => get<Page<PostSummary>>(`/community/me/bookmarks?page=${page}&pageSize=${pageSize}`);
export const getMyComments = (page = 1, pageSize = 10) => get<Page<MyComment>>(`/community/me/comments?page=${page}&pageSize=${pageSize}`);

// ── 신고 (접수만 — 처리 기능은 관리자 권한이 준비된 뒤) ──
export type ReportReason = "SPAM" | "INAPPROPRIATE" | "ABUSE" | "PRIVACY" | "FALSE_INFO" | "OTHER";
export const REPORT_REASONS: { value: ReportReason; label: string }[] = [
  { value: "SPAM", label: "스팸·광고" },
  { value: "INAPPROPRIATE", label: "부적절한 내용" },
  { value: "ABUSE", label: "욕설·비방" },
  { value: "PRIVACY", label: "개인정보 노출" },
  { value: "FALSE_INFO", label: "허위 정보" },
  { value: "OTHER", label: "기타" },
];
export const createReport = (input: { targetType: "POST" | "COMMENT"; targetId: number; reason: ReportReason; description?: string }) =>
  send<{ id: number; status: string }>("POST", "/community/reports", input);

/** 재능 상세 "후기" — 완료 거래 인증 후기만 */
export const getTalentReviews = (talentId: number, page = 1, pageSize = 5) => get<Page<PostSummary>>(`/community/talents/${talentId}/reviews?page=${page}&pageSize=${pageSize}`);
