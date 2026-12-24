# EMAIL_INTEGRATION_GUIDE — 메일 발송 (AWS SES) 연동 가이드

> STEP 16. SES 발송 코드는 구현되어 있지만 **실제 AWS SES에는 아직 연결하지 않았다.**
> 개발 환경은 `MAIL_DRIVER=log` — 메일을 실제로 보내지 않고 `backend/.mail-outbox/` 에 JSON 파일로 남긴다 (개발 메일함, 커밋 안 됨).
> 운영(`NODE_ENV=production`)에서는 `MAIL_DRIVER=ses` 가 아니면 서버가 시작하지 않는다.

## 1. 보내는 메일

| 메일 | 언제 | 받는 사람 | 비고 |
|---|---|---|---|
| 이메일 인증 | 가입 직후, 마이페이지 "인증 메일 보내기" | 본인 | 30분·1회용 링크 `/verify-email?token=…` |
| 비밀번호 재설정 | 비밀번호 찾기 | 가입된 이메일 | 30분·1회용 링크. 가입 여부와 관계없이 같은 응답 |
| 보안 알림 | 비밀번호 재설정 완료 | 본인 | 모든 기기 로그아웃 안내 |
| 재능 신청 도착 | 신청 생성 | 제공자 | 거래 메일 |
| 예약 확정 | 거래 확정 | 양쪽 | 거래 메일 |
| 예약 변경(취소) | 거래 취소 | 취소하지 않은 쪽 | 거래 메일 |
| 거래 완료 | 거래 완료 | 신청자 | 거래 메일 |
| Time Coin 정산 | 거래 완료 | 제공자 | 거래 메일 |

- 비밀번호 원문, 토큰 원문, 코인 잔액 계산 결과를 메일 외의 곳(로그)에 남기지 않는다. 로그에는 템플릿 이름과 가린 주소(`te***@timemate.kr`)만 남는다.
- 사용자 입력(닉네임·재능 제목)은 HTML 이스케이프 후 넣는다 (`mail-templates.ts` `escapeHtml`).

## 2. 거래 메일은 인증된 이메일에만

- **이메일 인증을 마친 회원**에게만 거래 메일을 보낸다 (미인증이어도 서비스 이용 제한은 없다 — 마이페이지에 안내 배너만 표시).
- 알림 설정에서 거래 알림을 끈 회원(`trade=false`), 탈퇴·정지 회원에게는 보내지 않는다.

## 3. 신뢰성 설계

| 문제 | 처리 |
|---|---|
| DB 트랜잭션 안에서 외부 API 호출 | 하지 않는다. 거래 이벤트는 트랜잭션 커밋 후 → `tbl_outbox_event` 에 메일 작업으로 저장 → 워커가 발송 |
| 같은 이벤트가 두 번 발행됨 | 메일 작업 ID = sha256(원본 이벤트 ID + 받는 회원 + 템플릿) → UNIQUE 로 한 번만 저장 |
| 서버 여러 대 | 워커가 `FOR UPDATE SKIP LOCKED` 로 작업을 나눠 가짐 |
| SES 일시 오류 (스로틀링·5xx·연결 거부) | 최대 3번, 간격을 늘려 재시도 |
| 응답 유실 (시간 초과·응답 중 끊김) | **다시 보내지 않는다** — SES가 이미 보냈을 수 있어 중복 메일이 될 수 있다 (`ambiguous`) |
| 영구 오류 (주소 거절·미인증 발신자 등) | 바로 중단 |
| 처리 중 서버가 죽음 | 다시 잡은 작업은 `INTERRUPTED` 로 실패 처리 (최대 1회 발송 원칙) |
| SDK 자동 재시도 | 끈다(`maxAttempts: 1`). 재시도 판단은 `MailService` 가 한다 |

## 4. 핵심 코드

| 파일 | 하는 일 |
|---|---|
| `service/mail/mail.driver.ts` | `LogMailDriver`(개발 메일함), `SesMailDriver`(SESv2 `SendEmail`, 오류 분류) |
| `service/mail/mail.service.ts` | 재시도 정책, 백그라운드 발송 |
| `service/mail/mail-queue.service.ts` | Outbox 기반 메일 작업 큐 (3초마다) |
| `service/mail/trade-mail.listener.ts` | 거래 이벤트 → 메일 작업 |
| `service/mail/mail-templates.ts` | 제목·HTML·텍스트 본문 |
| `service/auth/auth.service.ts` | 인증 메일·비밀번호 재설정·보안 알림 |

이메일 인증 토큰: 32바이트 난수(base64url 43자). Redis 에 **sha256 해시만** 저장(`email-verify:{hash}`, 30분). 확인 시 GETDEL 로 꺼내므로 한 번만 쓸 수 있다. 새 토큰을 받으면 이전 토큰은 무효. 재발송은 60초에 1번, 1시간 5번.

## 5. AWS SES 설정

1. 리전 `ap-northeast-2` 에서 SES 콘솔 열기
2. **자격 증명(Identity) 생성** — 도메인 권장 (예: `example.com`)
   - DKIM: Easy DKIM 켜고, 안내되는 CNAME 3개를 DNS에 추가
   - SPF/DMARC: DNS에 `_dmarc` TXT 추가 (`v=DMARC1; p=none; rua=mailto:...` 부터 시작)
   - (선택) 사용자 지정 MAIL FROM 도메인
3. **샌드박스 해제 요청** — 처음에는 샌드박스라 인증된 주소로만 보낼 수 있다. "프로덕션 액세스 요청"에 용도(가입 인증·거래 안내), 반송·수신 거부 처리 방법을 적어 제출
4. (권장) 구성 세트(Configuration Set) 만들기 → 반송(Bounce)·수신 거부(Complaint) 이벤트를 SNS 등으로 받기
   - 지금 코드는 반송 이벤트를 받아 처리하지 않는다. 운영 전 별도 작업 필요 (EXTERNAL_API_STATUS 참고)
5. IAM 정책 (최소 권한):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["ses:SendEmail"],
      "Resource": "*",
      "Condition": { "StringEquals": { "ses:FromAddress": "no-reply@example.com" } }
    }
  ]
}
```

EC2에서 돌면 S3와 같은 **EC2 IAM Role** 에 붙인다.

## 6. 환경 변수

| 변수 | 예시 | 설명 |
|---|---|---|
| `MAIL_DRIVER` | `ses` | `log`(개발 기본) 또는 `ses` |
| `AWS_SES_REGION` | `ap-northeast-2` | |
| `AWS_SES_FROM_EMAIL` | `no-reply@example.com` | SES에서 인증한 주소·도메인 |
| `AWS_SES_CONFIGURATION_SET` | (선택) | 반송·수신 거부 이벤트용 |
| `EMAIL_TOKEN_EXPIRES_IN` | `1800` | 인증 링크 유효 시간(초) |
| `MAIL_WORKER_ENABLED` | `true` | 메일 작업 워커 |
| `WEB_ORIGIN` | `https://www.example.com` | 메일 속 링크 주소 |

## 7. 연결 순서 (체크리스트)

1. [ ] SES 도메인 인증 + DKIM
2. [ ] 샌드박스 해제 승인
3. [ ] IAM 정책 → EC2 Role
4. [ ] `.env`: `MAIL_DRIVER=ses`, `AWS_SES_FROM_EMAIL`, `WEB_ORIGIN`
5. [ ] 본인 주소로 가입 → 인증 메일 수신 → 링크 → "이메일 인증이 완료되었어요"
6. [ ] 비밀번호 찾기 → 재설정 메일 수신
7. [ ] **대량 발송 시험은 하지 않는다** (비용·발신 평판). 필요하면 SES 메일박스 시뮬레이터(`success@simulator.amazonses.com`) 사용

## 8. 개발 메일함 보기

```
backend/.mail-outbox/{시각}-dev-{uuid}.json   # { to, subject, html, text, template }
```

인증 링크는 `text` 안의 `/verify-email?token=…` 을 브라우저에서 열면 된다.
