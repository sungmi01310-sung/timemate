"use client";

import { useParams } from "next/navigation";
import { FileQuestion, Lock } from "lucide-react";
import { Button, EmptyState, ErrorState, Spinner } from "@/components/common";
import { getTalentDetail } from "@/lib/api/talents";
import { useAsync } from "@/lib/useAsync";
import { TalentForm } from "./TalentForm";

/** 재능 수정 — 서버가 isOwner=true 로 응답한 경우에만 폼을 연다 (최종 권한 검사는 PATCH API 의 403) */
export function EditTalentPage() {
  const { id } = useParams<{ id: string }>();
  const detail = useAsync(() => getTalentDetail(id), [id]);

  let content;
  if (detail.loading) {
    content = (
      <div className="flex justify-center py-24 text-fg-muted">
        <Spinner size={28} label="재능 정보를 불러오는 중" />
      </div>
    );
  } else if (detail.error) {
    content = <ErrorState title="재능 정보를 불러오지 못했어요" onRetry={detail.reload} />;
  } else if (!detail.data) {
    content = <EmptyState icon={<FileQuestion size={24} />} title="존재하지 않는 재능이에요" action={<Button href="/my/talents">내 재능으로</Button>} />;
  } else if (!detail.data.isOwner) {
    content = <EmptyState icon={<Lock size={24} />} title="본인이 등록한 재능만 수정할 수 있어요" action={<Button href={`/talents/${id}`}>재능 상세로</Button>} />;
  } else if (detail.data.status !== "ACTIVE") {
    content = <EmptyState icon={<Lock size={24} />} title="비활성화된 재능은 수정할 수 없어요" action={<Button href="/my/talents">내 재능으로</Button>} />;
  } else {
    return (
      <div className="page-container">
        <TalentForm initial={detail.data} />
      </div>
    );
  }
  return (
    <div className="page-container">
      <div className="rounded-lg border border-divider bg-surface">{content}</div>
    </div>
  );
}
