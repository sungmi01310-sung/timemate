"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BadgeCheck, ImagePlus, X } from "lucide-react";
import { Button, ConfirmModal, Input, Select, Tabs, Textarea, UploadProgress } from "@/components/common";
import { FormAlert } from "@/components/auth/AuthUI";
import { ApiError } from "@/lib/api/client";
import { createPost, deletePendingImage, getReviewableTrades, updatePost, uploadPostImage } from "@/lib/api/community";
import { useAsync } from "@/lib/useAsync";
import { useImageUpload } from "@/lib/useImageUpload";
import { cx } from "@/lib/format";
import {
  POST_CATEGORIES,
  POST_LIMITS,
  TAG_PATTERN,
  normalizeTag,
  type PostCategory,
  type PostEdit,
  type PostImage,
  type PostInput,
} from "@/lib/community/types";
import { toast } from "@/store/toastStore";

type Errors = Partial<Record<"title" | "content" | "tags" | "trade", string>>;

function validate(f: PostInput): Errors {
  const e: Errors = {};
  const t = f.title.trim().length;
  const c = f.content.trim().length;
  if (t < POST_LIMITS.titleMin || t > POST_LIMITS.titleMax) e.title = `제목은 ${POST_LIMITS.titleMin}~${POST_LIMITS.titleMax}자로 입력해 주세요.`;
  if (c < POST_LIMITS.contentMin || c > POST_LIMITS.contentMax) e.content = `본문은 ${POST_LIMITS.contentMin}~${POST_LIMITS.contentMax.toLocaleString()}자로 입력해 주세요.`;
  return e;
}

/**
 * 글쓰기 · 수정 폼
 * - 중복 제출 방지: 요청 중에는 버튼 비활성화 + ref 가드
 * - 이탈 안내: 작성 중 새로고침·창 닫기·다른 링크 이동 시 확인
 * - 미리보기: 실제 상세 화면과 같은 방식(텍스트로만)으로 보여준다
 */
export function PostForm({ initial }: { initial?: PostEdit }) {
  const router = useRouter();
  const editing = !!initial;
  const [form, setForm] = useState<PostInput>(() => ({
    category: initial?.category ?? "FREE",
    title: initial?.title ?? "",
    content: initial?.content ?? "",
    imageIds: initial?.images.map((i) => i.id) ?? [],
    tags: initial?.tags ?? [],
    tradeId: initial?.tradeId ?? null,
  }));
  const [images, setImages] = useState<PostImage[]>(initial?.images ?? []);
  const [tagDraft, setTagDraft] = useState("");
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [errors, setErrors] = useState<Errors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  // 업로드 → 서버 검사 → 첨부 대기 이미지 등록. 여러 장은 한 장씩 차례로 (진행률·취소·재시도는 useImageUpload)
  const up = useImageUpload("COMMUNITY", (file, opts) => uploadPostImage(file, "COMMUNITY", opts));
  const uploading = up.busy;
  const [submitting, setSubmitting] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const doneRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const initialIds = useRef(new Set(initial?.images.map((i) => i.id) ?? []));

  const trades = useAsync(() => (form.category === "REVIEW" ? getReviewableTrades() : Promise.resolve([])), [form.category]);

  const patch = (p: Partial<PostInput>) => {
    setForm((f) => ({ ...f, ...p }));
    setDirty(true);
  };

  // ── 이탈 안내 ──
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (doneRef.current) return;
      e.preventDefault();
    };
    // 앱 내부 링크 클릭(헤더 메뉴 등)도 가로채서 확인
    const onClick = (e: MouseEvent) => {
      if (doneRef.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as HTMLElement).closest("a");
      if (!a || a.target === "_blank" || !a.href || a.origin !== window.location.origin || a.getAttribute("href")?.startsWith("#")) return;
      e.preventDefault();
      e.stopPropagation();
      setLeaveTo(a.pathname + a.search);
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);

  // ── 이미지 ──
  const onPickImages = async (files: FileList | null) => {
    if (!files?.length) return;
    const room = POST_LIMITS.images - images.length;
    const picked = Array.from(files).slice(0, room);
    if (files.length > room) toast.info(`이미지는 최대 ${POST_LIMITS.images}장까지 첨부할 수 있어요.`);
    if (fileRef.current) fileRef.current.value = "";
    for (const file of picked) {
      // 실패·취소하면 멈춘다 — 안내와 다시 시도 버튼은 UploadProgress 에 남는다
      if (!addImage(await up.start(file))) break;
    }
  };

  const addImage = (img: PostImage | null) => {
    if (!img) return false;
    setImages((list) => [...list, img]);
    patch({});
    setForm((f) => ({ ...f, imageIds: [...f.imageIds, img.id] }));
    up.reset();
    return true;
  };

  const removeImage = (img: PostImage) => {
    setImages((list) => list.filter((i) => i.id !== img.id));
    patch({ imageIds: form.imageIds.filter((id) => id !== img.id) });
    // 아직 글에 연결되지 않은 새 이미지는 바로 서버에서 지운다 (기존 이미지는 저장할 때 서버가 정리)
    if (!initialIds.current.has(img.id)) void deletePendingImage(img.id).catch(() => undefined);
  };

  // ── 태그 ──
  const addTag = () => {
    const tag = normalizeTag(tagDraft);
    if (!tag) return;
    if (form.tags.length >= POST_LIMITS.tags) return setErrors((e) => ({ ...e, tags: `태그는 최대 ${POST_LIMITS.tags}개까지 입력할 수 있어요.` }));
    if (tag.length > POST_LIMITS.tagLength) return setErrors((e) => ({ ...e, tags: `태그는 ${POST_LIMITS.tagLength}자 이내로 입력해 주세요.` }));
    if (!TAG_PATTERN.test(tag)) return setErrors((e) => ({ ...e, tags: "태그는 한글·영문·숫자·_ 만 사용할 수 있어요." }));
    setErrors((e) => ({ ...e, tags: undefined }));
    if (!form.tags.includes(tag)) patch({ tags: [...form.tags, tag] });
    setTagDraft("");
  };

  // ── 제출 ──
  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || uploading) return;
    const errs = validate(form);
    if (form.category === "REVIEW" && form.tradeId && trades.data && !trades.data.some((t) => t.tradeId === form.tradeId)) {
      errs.trade = "선택한 거래를 찾을 수 없어요.";
    }
    setErrors(errs);
    if (Object.keys(errs).length) {
      setTab("write");
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setServerError(null);
    const body: PostInput = { ...form, title: form.title.trim(), content: form.content.trim(), tradeId: form.category === "REVIEW" ? form.tradeId : null };
    try {
      const saved = editing ? await updatePost(initial.id, body) : await createPost(body);
      doneRef.current = true;
      toast.success(editing ? "게시글을 수정했어요." : "게시글을 등록했어요.");
      router.replace(`/community/${saved.id}`);
    } catch (err) {
      // 실패하면 성공 화면으로 넘어가지 않고 입력 내용을 그대로 둔다
      setServerError(err instanceof ApiError ? err.message : "저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const tradeOptions = (trades.data ?? []).filter((t) => !t.reviewed || t.tradeId === initial?.tradeId);

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      {serverError && <FormAlert>{serverError}</FormAlert>}

      <fieldset>
        <legend className="mb-2 text-body-md font-semibold">
          카테고리 <span className="text-error">*</span>
        </legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup">
          {POST_CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={form.category === c.id}
              onClick={() => patch({ category: c.id as PostCategory })}
              className={cx(
                "flex flex-col items-start rounded-xl border px-3.5 py-3 text-left transition-colors",
                form.category === c.id ? "border-transparent bg-tab-active text-white" : "border-divider bg-surface hover:border-point",
              )}
            >
              <span className="font-semibold">{c.label}</span>
              <span className={cx("text-caption", form.category === c.id ? "text-white/80" : "text-fg-muted")}>{c.desc}</span>
            </button>
          ))}
        </div>
      </fieldset>

      {form.category === "REVIEW" && (
        <div className="rounded-xl bg-sky-tint p-4">
          <p className="mb-2 inline-flex items-center gap-1 text-body-sm font-semibold">
            <BadgeCheck size={16} className="text-success" aria-hidden />
            거래 인증 (선택)
          </p>
          {trades.loading ? (
            <p className="text-body-sm text-fg-muted">완료한 거래를 불러오는 중…</p>
          ) : tradeOptions.length ? (
            <Select
              aria-label="후기를 남길 거래"
              value={form.tradeId ? String(form.tradeId) : ""}
              onChange={(e) => patch({ tradeId: e.target.value ? Number(e.target.value) : null })}
              error={errors.trade}
              options={[
                { value: "", label: "인증 없이 작성" },
                ...tradeOptions.map((t) => ({ value: String(t.tradeId), label: `${t.talentTitle} · ${t.completedAt.slice(0, 10)}` })),
              ]}
            />
          ) : (
            <p className="text-body-sm text-fg-muted">후기를 남길 수 있는 완료된 거래가 없어요. 인증 없이 작성할 수 있어요.</p>
          )}
          <p className="mt-2 text-caption text-fg-muted">실제로 완료한 거래만 인증 표시가 붙어요. 거래 상대·일시 등은 공개되지 않아요.</p>
        </div>
      )}

      <Tabs
        ariaLabel="작성 모드"
        items={[
          { value: "write", label: "작성" },
          { value: "preview", label: "미리보기" },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === "write" ? (
        <>
          <Input
            label="제목"
            required
            value={form.title}
            maxLength={POST_LIMITS.titleMax}
            placeholder="제목을 입력해 주세요"
            error={errors.title}
            hint={`${form.title.length}/${POST_LIMITS.titleMax}`}
            onChange={(e) => patch({ title: e.target.value })}
          />
          <Textarea
            label="본문"
            required
            value={form.content}
            maxLength={POST_LIMITS.contentMax}
            showCount
            rows={12}
            placeholder="배운 점, 궁금한 점, 경험을 자유롭게 나눠 주세요. (연락처 등 개인정보는 적지 말아 주세요)"
            error={errors.content}
            onChange={(e) => patch({ content: e.target.value })}
          />

          <div>
            <p className="mb-2 text-body-md font-semibold">
              이미지 <span className="font-normal text-fg-muted">({images.length}/{POST_LIMITS.images}, JPG·PNG·WEBP 5MB 이하)</span>
            </p>
            <div className="flex flex-wrap gap-2">
              {images.map((img, i) => (
                <div key={img.id} className="relative size-24 overflow-hidden rounded-xl border border-divider bg-gray-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={img.url} alt={`첨부 이미지 ${i + 1}`} className="size-full object-cover" />
                  <button
                    type="button"
                    onClick={() => removeImage(img)}
                    aria-label={`첨부 이미지 ${i + 1} 삭제`}
                    className="absolute top-1 right-1 grid size-6 place-items-center rounded-full bg-black/60 text-white hover:bg-black/80"
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
              {images.length < POST_LIMITS.images && (
                <label className="grid size-24 cursor-pointer place-items-center rounded-xl border border-dashed border-point/40 bg-point-soft/50 text-point-strong hover:border-point has-focus-visible:ring-2 has-focus-visible:ring-point">
                  <span className="flex flex-col items-center gap-1 text-caption">
                    <ImagePlus size={20} aria-hidden />
                    {uploading ? "올리는 중…" : "추가"}
                  </span>
                  <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" onChange={(e) => void onPickImages(e.target.files)} disabled={uploading} />
                </label>
              )}
            </div>
            <UploadProgress state={up.state} onCancel={up.cancel} onRetry={() => void up.retry().then(addImage)} className="mt-2 max-w-sm" />
          </div>

          <div className="flex flex-col gap-2">
            <Input
              label="태그"
              value={tagDraft}
              maxLength={POST_LIMITS.tagLength + 1}
              placeholder={form.tags.length >= POST_LIMITS.tags ? `최대 ${POST_LIMITS.tags}개까지 입력할 수 있어요` : "태그 입력 후 Enter (예: 포토샵)"}
              disabled={form.tags.length >= POST_LIMITS.tags}
              error={errors.tags}
              hint={`${form.tags.length}/${POST_LIMITS.tags}`}
              onChange={(e) => setTagDraft(e.target.value)}
              onKeyDown={(e) => {
                if ((e.key === "Enter" || e.key === ",") && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  addTag();
                }
              }}
              rightSlot={
                <Button type="button" size="sm" variant="secondary" onClick={addTag} disabled={!tagDraft.trim()}>
                  추가
                </Button>
              }
            />
            {form.tags.length > 0 && (
              <ul className="flex flex-wrap gap-1.5">
                {form.tags.map((t) => (
                  <li key={t} className="inline-flex items-center gap-1 rounded-full bg-sub-soft py-1 pr-1 pl-3 text-body-sm text-sub-strong">
                    #{t}
                    <button type="button" onClick={() => patch({ tags: form.tags.filter((x) => x !== t) })} aria-label={`${t} 태그 삭제`} className="grid size-5 place-items-center rounded-full hover:bg-gray-200">
                      <X size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      ) : (
        <div className="rounded-2xl bg-gray-50 p-5 md:p-8" aria-label="미리보기">
          <p className="mb-2 text-caption font-bold text-point-strong">{POST_CATEGORIES.find((c) => c.id === form.category)?.label}</p>
          <h2 className="text-[clamp(1.5rem,3vw,2rem)] leading-tight font-bold tracking-tight wrap-break-word">{form.title.trim() || "제목을 입력해 주세요"}</h2>
          <div className="mt-4 text-body-lg leading-relaxed break-words whitespace-pre-wrap">{form.content.trim() || "본문을 입력해 주세요"}</div>
          {images.length > 0 && (
            <div className="mt-4 flex flex-col gap-2">
              {images.map((img) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={img.id} src={img.url} alt="" className="max-h-96 w-full rounded-md object-contain" />
              ))}
            </div>
          )}
          {form.tags.length > 0 && <p className="mt-4 text-body-sm text-fg-secondary">{form.tags.map((t) => `#${t}`).join(" ")}</p>}
        </div>
      )}

      <div className="sticky bottom-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom))] -mx-(--gutter) flex gap-2 border-t border-divider bg-surface/95 px-(--gutter) py-3 backdrop-blur lg:static lg:mx-0 lg:border-0 lg:bg-transparent lg:px-0">
        <Button type="button" variant="secondary" onClick={() => (dirty ? setLeaveTo(editing ? `/community/${initial.id}` : "/community") : router.back())} disabled={submitting}>
          취소
        </Button>
        <Button type="submit" fullWidth loading={submitting} disabled={submitting || uploading} className="lg:ml-auto lg:w-40">
          {editing ? "수정 완료" : "등록하기"}
        </Button>
      </div>

      <ConfirmModal
        open={leaveTo !== null}
        onClose={() => setLeaveTo(null)}
        onConfirm={() => {
          doneRef.current = true;
          const to = leaveTo ?? "/community";
          setLeaveTo(null);
          router.push(to);
        }}
        title="작성을 그만둘까요?"
        description="지금 나가면 작성 중인 내용이 저장되지 않아요."
        confirmText="나가기"
        cancelText="계속 작성"
        danger
      />
    </form>
  );
}
