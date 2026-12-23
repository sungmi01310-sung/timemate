"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, BellRing, Eye, KeyRound, Link2, LogOut, MonitorSmartphone, ShieldCheck, UserRound } from "lucide-react";
import { Button, Card, ErrorState, Input, LoadingRegion, Modal, PasswordInput, Skeleton } from "@/components/common";
import { authApi, memberApi, type MemberSettings, type NotificationPreferences, type ProfileVisibility, type SettingsInput, type WithdrawalPreview } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { validatePassword, validatePasswordConfirm } from "@/lib/auth/policy";
import { cx } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { useAuthStore } from "@/store/authStore";
import { toast } from "@/store/toastStore";

const errText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

const VISIBILITY: { value: ProfileVisibility; label: string; desc: string }[] = [
  { value: "PUBLIC", label: "전체 공개", desc: "누구나 내 소개를 볼 수 있어요." },
  { value: "MEMBERS", label: "회원 공개", desc: "로그인한 회원에게만 보여요." },
  { value: "PRIVATE", label: "비공개", desc: "나만 볼 수 있어요. 재능 카드에는 닉네임만 보여요." },
];

const NOTIFY: { key: keyof NotificationPreferences; label: string; desc: string }[] = [
  { key: "booking", label: "재능 및 예약", desc: "신청·수락·거래 확정·완료 확인·취소" },
  { key: "reminder", label: "예약 리마인더", desc: "확정된 거래 시작 24시간 전·1시간 전" },
  { key: "coin", label: "Time Coin", desc: "정산 적립, 취소로 돌아온 코인" },
  { key: "chat", label: "채팅", desc: "거래 상대의 새 메시지 (보고 있는 채팅방은 제외)" },
  { key: "community", label: "커뮤니티", desc: "내 글의 댓글·답글·좋아요, 모임 참여 소식" },
  { key: "challenge", label: "챌린지", desc: "시작·종료, 오늘 인증 리마인더, 목표 달성" },
];

/**
 * 계정 설정 (STEP 10)
 * - 서버(/members/me/settings)가 원본. 실패하면 성공 문구를 띄우지 않고 이전 값으로 되돌린다.
 * - 알림 설정(STEP 11 — 6개 항목)은 서버가 알림을 만들 때 바로 적용된다. 계정 보안 알림은 끌 수 없다.
 */
export function AccountSettings() {
  const res = useAsync(() => memberApi.settings().then((r) => r.data), []);

  if (res.loading)
    return (
      <LoadingRegion label="계정 설정 불러오는 중">
        <div className="flex flex-col gap-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-36 rounded-lg" />
          ))}
        </div>
      </LoadingRegion>
    );
  if (res.error || !res.data) return <ErrorState title="계정 설정을 불러오지 못했어요" onRetry={res.reload} />;
  return <SettingsBody initial={res.data} reload={res.reload} />;
}

function Section({ id, icon, title, desc, children }: { id?: string; icon: ReactNode; title: string; desc?: string; children: ReactNode }) {
  return (
    <Card id={id} className={id ? "scroll-mt-24" : undefined}>
      <div className="mb-4 flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-point-soft text-point-strong">{icon}</span>
        <div>
          <h2 className="text-[1.125rem] font-bold tracking-tight">{title}</h2>
          {desc && <p className="mt-0.5 text-body-sm text-fg-muted">{desc}</p>}
        </div>
      </div>
      {children}
    </Card>
  );
}

function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:focus-ring disabled:opacity-50",
        checked ? "bg-point" : "bg-gray-300",
      )}
    >
      <span className={cx("inline-block size-5 rounded-full bg-white shadow transition-transform", checked ? "translate-x-5.5" : "translate-x-0.5")} />
    </button>
  );
}

function SettingsBody({ initial, reload }: { initial: MemberSettings; reload: () => void }) {
  const [s, setS] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);

  /** 설정 한 항목 저장 — 화면 먼저 바꾸고 실패하면 되돌린다 */
  const save = async (patch: SettingsInput, tag: string, okMsg: string) => {
    const before = s;
    setS({ ...s, ...patch, notificationPreferences: { ...s.notificationPreferences, ...patch.notificationPreferences } } as MemberSettings);
    setBusy(tag);
    try {
      const { data } = await memberApi.updateSettings(patch);
      setS(data);
      toast.success(okMsg);
    } catch (e) {
      setS(before);
      toast.error(errText(e, "설정을 저장하지 못했어요. 잠시 후 다시 시도해 주세요."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] leading-tight font-bold tracking-tight">계정 설정</h1>
        <p className="mt-1 text-body-sm text-fg-muted">계정 정보와 공개 범위, 로그인 기기를 관리해요.</p>
      </div>

      <BasicInfo settings={s} onSaved={(memberName) => setS({ ...s, memberName })} />

      {s.hasPassword ? (
        <PasswordSection onChanged={reload} />
      ) : (
        <Section icon={<KeyRound size={18} />} title="비밀번호" desc="소셜 계정으로 가입해 비밀번호가 없어요. 로그인은 연결한 소셜 계정으로 해 주세요.">
          <></>
        </Section>
      )}

      <Section icon={<Link2 size={18} />} title="소셜 계정 연결" desc="카카오·구글 계정 연결은 준비 중이에요. 지금은 이메일 계정으로만 로그인할 수 있어요.">
        <ul className="grid gap-2 sm:grid-cols-2">
          {["카카오", "Google"].map((p) => (
            <li key={p} className="flex items-center justify-between rounded-xl bg-gray-100 px-4 py-3">
              <span className="font-semibold">{p}</span>
              <span className="text-caption font-semibold text-fg-muted">준비 중 · 미연동</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section icon={<Eye size={18} />} title="프로필 공개 범위" desc="재능 화면에 보이는 내 소개를 누구에게 보여 줄지 정해요.">
        <fieldset>
          <legend className="sr-only">프로필 공개 범위</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {VISIBILITY.map((v) => (
              <label
                key={v.value}
                className={cx(
                  "flex cursor-pointer flex-col gap-1 rounded-lg border p-3 transition-colors has-focus-visible:focus-ring",
                  s.profileVisibility === v.value ? "border-point bg-point/10" : "border-divider hover:border-border-strong",
                )}
              >
                <span className="flex items-center gap-2 font-medium">
                  <input
                    type="radio"
                    name="visibility"
                    className="accent-(--color-point)"
                    checked={s.profileVisibility === v.value}
                    disabled={busy === "visibility"}
                    onChange={() => save({ profileVisibility: v.value }, "visibility", `공개 범위를 '${v.label}'(으)로 바꿨어요.`)}
                  />
                  {v.label}
                </span>
                <span className="text-caption text-fg-muted">{v.desc}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </Section>

      <Section id="notifications" icon={<BellRing size={18} />} title="알림 설정" desc="받고 싶은 알림을 골라 두세요.">
        <p className="mb-3 rounded-md bg-sub/10 px-3 py-2 text-body-sm text-fg-secondary">
          알림은 서비스 안의 <strong>알림 센터</strong>와 헤더 알림으로 보내 드려요. 끈 항목은 이후 새 알림이 만들어지지 않아요. (이메일·문자·푸시 알림은 아직 지원하지 않아요)
        </p>
        <ul className="divide-y divide-divider">
          {NOTIFY.map((n) => (
            <li key={n.key} className="flex items-center justify-between gap-4 py-3">
              <div>
                <p className="font-medium">{n.label}</p>
                <p className="text-caption text-fg-muted">{n.desc}</p>
              </div>
              <Switch
                label={n.label}
                checked={s.notificationPreferences[n.key]}
                disabled={busy === "notify"}
                onChange={(v) => save({ notificationPreferences: { [n.key]: v } }, "notify", "알림 설정을 저장했어요.")}
              />
            </li>
          ))}
          <li className="flex items-center justify-between gap-4 py-3">
            <div>
              <p className="font-medium">계정 보안</p>
              <p className="text-caption text-fg-muted">비밀번호 변경, 다른 기기 로그아웃 — 안전을 위해 끌 수 없어요.</p>
            </div>
            <Switch label="계정 보안 알림 (항상 받음)" checked disabled onChange={() => undefined} />
          </li>
          <li className="flex items-center justify-between gap-4 py-3">
            <div>
              <p className="font-medium">이벤트·혜택 정보 수신 (선택)</p>
              <p className="text-caption text-fg-muted">동의하면 동의 시각이 함께 기록돼요.</p>
            </div>
            <Switch
              label="이벤트·혜택 정보 수신"
              checked={s.marketingAgreed}
              disabled={busy === "marketing"}
              onChange={(v) => save({ marketingAgreed: v }, "marketing", v ? "이벤트·혜택 정보 수신에 동의했어요." : "이벤트·혜택 정보 수신 동의를 철회했어요.")}
            />
          </li>
        </ul>
      </Section>

      <SessionSection count={s.activeSessions} onChanged={reload} />
      <WithdrawSection />
    </div>
  );
}

function BasicInfo({ settings, onSaved }: { settings: MemberSettings; onSaved: (name: string) => void }) {
  const setMember = useAuthStore((st) => st.setMember);
  const [name, setName] = useState(settings.memberName);
  const [saving, setSaving] = useState(false);
  const trimmed = name.trim();
  const error = trimmed ? "" : "이름을 입력해 주세요.";
  const dirty = trimmed !== settings.memberName;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (error || !dirty) return;
    setSaving(true);
    try {
      const { data } = await memberApi.updateBasic({ memberName: trimmed });
      setMember(data);
      onSaved(data.memberName);
      toast.success("기본 정보를 저장했어요.");
    } catch (err) {
      toast.error(errText(err, "저장하지 못했어요. 잠시 후 다시 시도해 주세요."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section icon={<UserRound size={18} />} title="기본 정보" desc="닉네임·소개·사진은 프로필 관리에서 바꿀 수 있어요.">
      <form onSubmit={submit} className="grid gap-4 md:grid-cols-2">
        <Input label="이름" value={name} maxLength={50} error={dirty ? error : ""} onChange={(e) => setName(e.target.value)} />
        <Input label="이메일" value={settings.memberEmail} readOnly disabled hint="이메일 변경은 본인 인증 기능이 준비되면 열려요." />
        <div className="flex items-center justify-between gap-2 md:col-span-2">
          <p className="text-caption text-fg-muted">가입일 {settings.joinedAt.slice(0, 10).replaceAll("-", ". ")}</p>
          <Button type="submit" size="sm" loading={saving} disabled={!dirty || !!error}>
            저장
          </Button>
        </div>
      </form>
    </Section>
  );
}

function PasswordSection({ onChanged }: { onChanged: () => void }) {
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState("");

  const errors = {
    cur: cur ? "" : "현재 비밀번호를 입력해 주세요.",
    next: validatePassword(next) || (next && next === cur ? "지금 쓰는 비밀번호와 다르게 정해 주세요." : ""),
    confirm: validatePasswordConfirm(next, confirm),
  };
  const invalid = Object.values(errors).some(Boolean);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setServerError("");
    if (invalid) return;
    setSaving(true);
    try {
      await authApi.changePassword(cur, next, confirm);
      setCur("");
      setNext("");
      setConfirm("");
      setTouched(false);
      toast.success("비밀번호를 바꿨어요. 다른 기기에서는 모두 로그아웃됐어요.");
      onChanged();
    } catch (err) {
      setServerError(errText(err, "비밀번호를 바꾸지 못했어요. 잠시 후 다시 시도해 주세요."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section icon={<KeyRound size={18} />} title="비밀번호 변경" desc="바꾸면 이 기기를 뺀 다른 기기에서는 모두 로그아웃돼요.">
      <form onSubmit={submit} className="grid gap-4 md:grid-cols-3" noValidate>
        <PasswordInput label="현재 비밀번호" autoComplete="current-password" value={cur} error={touched ? errors.cur : ""} onChange={(e) => setCur(e.target.value)} />
        <PasswordInput label="새 비밀번호" autoComplete="new-password" value={next} hint="8자 이상, 영문과 숫자 포함" error={touched || next ? errors.next : ""} onChange={(e) => setNext(e.target.value)} />
        <PasswordInput label="새 비밀번호 확인" autoComplete="new-password" value={confirm} error={touched || confirm ? errors.confirm : ""} onChange={(e) => setConfirm(e.target.value)} />
        {serverError && (
          <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body-sm text-error md:col-span-3">
            {serverError}
          </p>
        )}
        <div className="flex justify-end md:col-span-3">
          <Button type="submit" size="sm" loading={saving}>
            비밀번호 바꾸기
          </Button>
        </div>
      </form>
    </Section>
  );
}

function SessionSection({ count, onChanged }: { count: number; onChanged: () => void }) {
  const router = useRouter();
  const logout = useAuthStore((st) => st.logout);
  const [busy, setBusy] = useState<"others" | "me" | null>(null);

  const logoutOthers = async () => {
    setBusy("others");
    try {
      await authApi.logoutOthers();
      toast.success("다른 기기에서 모두 로그아웃했어요.");
      onChanged();
    } catch (e) {
      toast.error(errText(e, "처리하지 못했어요. 잠시 후 다시 시도해 주세요."));
    } finally {
      setBusy(null);
    }
  };

  const logoutMe = async () => {
    setBusy("me");
    try {
      await logout();
      toast.info("로그아웃되었습니다.");
    } catch {
      toast.info("로그아웃되었습니다. (서버 응답 없음 — 이 기기의 로그인 정보만 정리했어요)");
    }
    router.push("/");
  };

  return (
    <Section icon={<MonitorSmartphone size={18} />} title="로그인 기기" desc="낯선 기기가 있다면 다른 기기에서 모두 로그아웃해 주세요.">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-body-sm">
          지금 로그인 중인 기기 <strong className="text-h3">{count}</strong>대
          <span className="ml-1 text-caption text-fg-muted">(이 기기 포함)</span>
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" leftIcon={<ShieldCheck size={16} />} loading={busy === "others"} disabled={count <= 1 || busy !== null} onClick={logoutOthers}>
            다른 기기 로그아웃
          </Button>
          <Button size="sm" variant="secondary" leftIcon={<LogOut size={16} />} loading={busy === "me"} disabled={busy !== null} onClick={logoutMe}>
            로그아웃
          </Button>
        </div>
      </div>
    </Section>
  );
}

const CONFIRM_TEXT = "탈퇴합니다";

function WithdrawSection() {
  const [open, setOpen] = useState(false);
  return (
    <Card tone="muted">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-h3">회원 탈퇴</h2>
          <p className="mt-0.5 text-body-sm text-fg-muted">탈퇴 전에 진행 중인 거래와 남은 코인을 먼저 확인해 드려요.</p>
        </div>
        <Button size="sm" variant="ghost" className="text-error" onClick={() => setOpen(true)}>
          탈퇴하기
        </Button>
      </div>
      {open && <WithdrawModal onClose={() => setOpen(false)} />}
    </Card>
  );
}

function WithdrawModal({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const clear = useAuthStore((st) => st.clear);
  const preview = useAsync(() => authApi.withdrawalPreview().then((r) => r.data), []);
  const [password, setPassword] = useState("");
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState("");

  const p: WithdrawalPreview | undefined = preview.data;
  const ready = !!p?.canWithdraw && text === CONFIRM_TEXT && (!p.requiresPassword || password.length > 0);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setSaving(true);
    setServerError("");
    try {
      await authApi.withdraw(text, p?.requiresPassword ? password : undefined);
      clear(true);
      toast.info("탈퇴가 완료되었어요. 그동안 TIMEMATE와 함께해 주셔서 고마워요.");
      router.replace("/");
    } catch (err) {
      setServerError(errText(err, "탈퇴하지 못했어요. 잠시 후 다시 시도해 주세요."));
      preview.reload(); // 그 사이 거래 상태가 바뀌었을 수 있다
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="정말 탈퇴하시겠어요?"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            취소
          </Button>
          <Button variant="danger" type="submit" form="withdraw-form" loading={saving} disabled={!ready}>
            탈퇴하기
          </Button>
        </>
      }
    >
      {preview.loading ? (
        <LoadingRegion label="탈퇴 전 확인 중">
          <Skeleton className="h-28 rounded-md" />
        </LoadingRegion>
      ) : preview.error || !p ? (
        <ErrorState title="탈퇴 가능 여부를 확인하지 못했어요" onRetry={preview.reload} />
      ) : !p.canWithdraw ? (
        <div className="flex flex-col gap-3">
          <p className="text-body-sm">아래 항목을 먼저 정리해야 탈퇴할 수 있어요. 상대방과의 약속과 코인을 지키기 위한 절차예요.</p>
          <ul className="flex flex-col gap-2">
            {p.blockers.map((b) => (
              <li key={b.code} className="flex gap-2 rounded-md bg-warning-soft px-3 py-2 text-body-sm">
                <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warning" aria-hidden />
                {b.message}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            {p.blockers.some((b) => b.code !== "OWNED_GROUPS") && (
              <Button size="sm" variant="outline" href="/my/trades">
                거래 관리로 가기
              </Button>
            )}
            {p.blockers.some((b) => b.code === "OWNED_GROUPS") && (
              <Button size="sm" variant="outline" href="/my/community?tab=owned">
                내가 만든 모임 보기
              </Button>
            )}
          </div>
        </div>
      ) : (
        <form id="withdraw-form" onSubmit={submit} className="flex flex-col gap-4">
          <ul className="flex list-disc flex-col gap-1.5 rounded-md bg-gray-50 py-3 pr-3 pl-7 text-body-sm text-fg-secondary">
            <li>
              {p.forfeitCoins > 0 ? (
                <>
                  남은 <strong className="text-error">{p.forfeitCoins} TC</strong>는 탈퇴와 함께 <strong>소멸</strong>되고 되돌릴 수 없어요.
                </>
              ) : (
                "남은 코인이 없어요."
              )}
            </li>
            <li>이메일·이름·사진·소개 같은 개인정보는 지워지고, 같은 이메일로 다시 가입할 수 있어요.</li>
            <li>상대방과의 거래·정산·채팅 기록은 상대방을 위해 남고, &lsquo;탈퇴한 회원&rsquo;으로 표시돼요.</li>
            <li>내가 쓴 글은 더 이상 보이지 않고, 내 재능은 비공개로 바뀌어요.</li>
          </ul>
          {p.requiresPassword && <PasswordInput label="비밀번호" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
          <Input label={`확인을 위해 '${CONFIRM_TEXT}'를 입력해 주세요`} value={text} placeholder={CONFIRM_TEXT} onChange={(e) => setText(e.target.value)} />
          {serverError && (
            <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body-sm text-error">
              {serverError}
            </p>
          )}
        </form>
      )}
    </Modal>
  );
}
