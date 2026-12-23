# TIMEMATE 인증 구조 (STEP 13 기준)

이메일 로그인(STEP 4~)에 카카오·네이버·Google 소셜 로그인을 더한 전체 구조입니다.
외부 통합 인증 서비스(Firebase Auth, Supabase Auth, Clerk 등)는 쓰지 않습니다. 인증의 최종 결과는 항상 **TIMEMATE 백엔드가 발급하는 JWT(HttpOnly 쿠키)** 하나입니다.

## 1. 한눈에 보기

```
브라우저(3100)                     백엔드 NestJS(4000)                         외부
──────────────                     ───────────────────                         ────
[카카오로 시작하기] ──이동──▶ GET /api/auth/kakao
                                   ├ state·binding 생성 → Redis(10분, 1회용)
                                   └ 302 ─────────────────────────────▶ 카카오 동의 화면
                                                                          │
                     ◀──────── 302 GET /api/auth/kakao/callback?code&state ◀┘
                                   ├ state GETDEL + binding 쿠키 비교
                                   ├ code → 토큰 교환 → 프로필 조회 (서버↔공급자)
                                   ├ 연결된 계정 있음 → JWT 쿠키 발급 → 302 /next
                                   └ 처음 보는 계정 → Redis 가입대기(15분) → 302 /signup/social
/signup/social ─fetch─▶ GET  /api/auth/social/pending   (티켓 = HttpOnly 쿠키)
               ─fetch─▶ POST /api/auth/social/signup    → 회원·소셜계정·지갑·초기코인 (1 트랜잭션) → JWT 쿠키
/welcome (관심 분야·보유 재능)
```

브라우저 주소창(URL)에 JWT·외부 Access Token·Refresh Token·공급자 회원 ID가 실리는 일은 없습니다. URL에 실리는 것은 공급자가 정한 `code`·`state`(1회용)와 오류 코드뿐입니다.

## 2. 왜 Passport 소셜 Strategy 대신 서버 측 OAuth 구현인가

| 검토 항목 | 판단 |
|---|---|
| `passport-kakao`, `passport-naver` | 수년째 유지보수 중단, 현재 Nest 12/ESM·TypeScript 타입과 맞지 않음 → 설치하지 않음 |
| `passport-oauth2`(공통) | state 저장이 **세션(express-session)** 기반. TIMEMATE는 세션을 쓰지 않음(JWT + Redis) → 세션 미들웨어를 새로 들여야 함 |
| `passport-google-oauth20` | PKCE·nonce·ID Token 검증을 직접 통제하기 어려움 |
| 직접 구현 | Node 내장 `fetch`·`crypto`만 사용. **새 라이브러리 0개**. state(Redis 1회용)·PKCE·nonce·ID Token 서명 검증을 코드로 확인 가능 |

이메일 로그인(`LocalStrategy`)과 토큰 검증(`JwtStrategy`)은 기존 Passport 전략을 그대로 씁니다. 소셜 로그인도 마지막에는 같은 `AuthService.login()`으로 JWT를 발급하므로, 이후의 Guard·Socket.IO 인증·Refresh Rotation은 전부 공통입니다.

## 3. 파일 구성 (학습자용 설명)

| 계층 | 파일 | 하는 일 |
|---|---|---|
| **Controller** | `controller/auth/social-auth.controller.ts` | HTTP 입·출구. 시작(302), 콜백(302), 가입대기 조회·가입·연결·취소, 계정 목록·해제. 쿠키를 심고 지우는 일은 여기서만 한다. 비즈니스 판단은 하지 않는다 |
| **Service** | `service/auth/social/social-auth.service.ts` | 흐름의 두뇌. state 발급·소비, 콜백 분기(로그인/가입/연결/오류), 신규 가입 트랜잭션, 연결·해제 정책(마지막 수단 보호), 요청 제한 |
| **Provider 클라이언트** (Strategy 역할) | `service/auth/social/social-providers.ts` | 공급자별 차이를 감춘다: 인증 주소 만들기, code→토큰 교환, 프로필 조회, **인증된 이메일만** 골라내기. 8초 타임아웃, 토큰은 로그에 남기지 않음 |
| ID Token 검증 | `service/auth/social/google-id-token.verifier.ts` | Google 공개키(JWKS) 캐시, RS256 서명·iss·aud·azp·exp·nonce 검증 |
| **Guard** | `JwtAuthGuard`, `OptionalJwtAuthGuard` (기존) | 계정 목록·해제·link-pending은 로그인 필수. 시작 주소는 선택(연결 모드일 때 누가 연결하는지 알아야 함) |
| JWT Strategy | `module/auth/strategy/jwt.strategy.ts` | 쿠키(또는 Bearer)의 JWT 검증 + Redis 블랙리스트 확인. STEP 13에서 `provider`(현재 로그인 방식)를 함께 꺼냄 |
| Repository | `repository/member/member.repository.ts` | `findBySocial`, `createSocialMember`, `listAuthAccounts` |
| Redis | `service/redis/redis.service.ts` | `setJson`·`getJson`·`takeJson(GETDEL)`·`deleteKey` 추가 |
| DTO | `domain/dto/social.dto.ts` | 시작 쿼리(mode·next·remember), 가입 입력(닉네임·약관), 공급자 경로값 검증 |
| 설정 | `config/social.constants.ts` | 공급자 목록, TTL, 쿠키 이름, 오류 코드 |

프론트엔드:

| 파일 | 하는 일 |
|---|---|
| `components/auth/SocialButtons.tsx` | 로그인·회원가입 화면의 3개 버튼. `GET /auth/social/providers`로 켜짐 여부 결정, 시작 주소로 **이동**(fetch 아님), `?social_error=` 문구 표시 후 주소창 정리 |
| `components/auth/SocialSignup.tsx` + `app/(account)/signup/social` | 신규 가입(닉네임·약관), 이메일 충돌 시 선택 화면, 로그인한 상태면 "현재 계정에 연결" |
| `components/my/SocialAccounts.tsx` | 마이페이지 > 설정. 연결 상태·연결일·현재 로그인 방식, 연결/해제 |
| `lib/api/auth.ts` | `socialApi`, `socialStartUrl`, 오류 코드 → 문구 |

## 4. 보안 장치

| 위협 | 대응 |
|---|---|
| 로그인 CSRF / 콜백 위조 | `state` = 32바이트 난수. Redis `oauth:state:{sha256(state)}` (10분). 콜백에서 **GETDEL**로 꺼내므로 재사용 불가 |
| 다른 브라우저로 콜백 주입 | 시작 시 `tm_oauth` binding 쿠키(HttpOnly, SameSite=Lax, path `/api/auth`)를 심고, 그 해시를 state 데이터와 비교 |
| 공급자 바꿔치기 | state에 저장된 공급자와 콜백 경로의 공급자가 다르면 거부 |
| 인가 코드 가로채기 | Google: PKCE S256 (`code_verifier`는 Redis에만) |
| ID Token 재사용 | Google: nonce를 state와 함께 저장 후 ID Token의 nonce와 비교 |
| 오픈 리다이렉트 | `next`는 `/`로 시작하는 내부 경로만, `//`·`/\`·`/login`·`/signup` 등 차단. Callback URL은 서버 환경변수 고정값만 사용 |
| 토큰 노출 | 외부 Access Token은 프로필 조회 직후 버림(저장 안 함). JWT는 HttpOnly 쿠키로만. URL·응답 본문·로그에 토큰 없음 |
| 이메일로 계정 탈취 | **같은 이메일이라도 자동 병합하지 않음**. 공급자가 인증한 이메일만 저장 후보(카카오 `is_email_valid && is_email_verified`, Google `email_verified`, 네이버는 사용 안 함). 기존 계정과 겹치면 "기존 계정 로그인 후 연결" 또는 "이메일 없이 새 계정" |
| 남의 소셜 계정 연결 | `(memberProvider, memberProviderId)` 복합 Unique + 서비스 검사 → 이미 다른 회원 것이면 `linked_to_other`/409 |
| 계정 잠김 | 마지막 로그인 수단 해제 금지: 회원 행 `SELECT … FOR UPDATE` 후 수단 수 확인 → 409 (동시 해제 요청도 안전) |
| 무차별 요청 | IP당 시작 30회/분, 콜백 30회/분, 소셜 가입 10회/15분 (Redis 카운터) |
| 정지·탈퇴 회원 | 소셜로 로그인 시도해도 `account_unavailable` |
| 초기 코인 중복 지급 | 지갑 원장 멱등 키 `grant:initial:{memberId}` — 가입 동시 요청 3회 중 1건만 성공 확인 |

## 5. Redis 키

| 키 | TTL | 값 | 생명주기 |
|---|---|---|---|
| `oauth:state:{sha256(state)}` | 600초 | provider, mode(login/link), memberId(연결 시), next, remember, binding 해시, PKCE verifier, nonce | 콜백에서 GETDEL |
| `oauth:signup:{sha256(ticket)}` | 900초 | provider, providerId, 인증된 email, name, nickname | 가입·연결 성공 또는 취소 시 삭제 |
| `rate:oauth-start:{ip}` 등 | 60/900초 | 카운터 | 자동 만료 |
| 기존 `refresh:*`, `blacklist:*`, `revoked-before:*` | 기존 그대로 | | |

키에는 원문 state·ticket 대신 SHA-256 해시를 써서, Redis가 노출돼도 진행 중인 흐름을 가로챌 수 없게 했습니다.

## 6. DB (Prisma)

별도 `SocialAccount` 테이블을 만들지 않고, 학원 구조에서 쓰던 **`AuthAccount`(로그인 수단 테이블)**를 그대로 확장했습니다.

```prisma
enum AuthProvider { LOCAL KAKAO NAVER GOOGLE }

model Member {
  memberEmail String?  @unique   // 소셜 가입은 이메일이 없을 수 있음 (MySQL UNIQUE는 NULL 중복 허용)
  socials     AuthAccount[]
}

model AuthAccount {
  memberId          Int
  memberProvider    AuthProvider
  memberProviderId  String?      // 공급자 회원 고유 ID (LOCAL은 null)
  memberPassword    String?      // LOCAL만
  linkedAt          DateTime @default(now())
  @@unique([memberProvider, memberProviderId])
}
```

- 마이그레이션 `20261223183500_step13_social_login`: 컬럼 추가·enum 확장·NULL 허용·Unique 추가만, **삭제 없음**. 기존 896개 계정의 `linkedAt`은 회원 가입일로 채움.
- 적용은 `prisma migrate deploy`만 사용(지갑 CHECK 제약 보존 — `db push` 금지).

## 7. JWT와 세션

- Access Token(쿠키 `accessToken`, path `/`)·Refresh Token(쿠키 `refreshToken`, path `/api/auth`) 모두 HttpOnly, SameSite=Lax, 운영은 Secure.
- claims에 `provider`(LOCAL·KAKAO·NAVER·GOOGLE)를 넣어 "지금 로그인한 방식"을 보여 주고, Refresh Rotation 뒤에도 유지됩니다.
- 로그아웃·비밀번호 변경·다른 기기 로그아웃은 기존 Redis 블랙리스트/`revoked-before` 그대로 적용됩니다.

## 8. 계정 연결 정책

| 상황 | 결과 |
|---|---|
| 처음 보는 소셜 계정, 이메일 없음/겹치지 않음 | 가입 화면 → 닉네임·약관 → 새 회원 |
| 처음 보는 소셜 계정, 같은 이메일의 회원 있음 | 자동 병합 X. ① 기존 계정 로그인 → "이 계정에 연결" ② 이메일 없이 새 계정 |
| 로그인한 상태에서 설정 > 연결하기 | 공급자 인증 후 지금 회원에 연결 (`mode=link`, state에 memberId 저장) |
| 이미 내 계정에 연결된 소셜 | 멱등 처리 |
| 다른 회원에 연결된 소셜 계정 | 거부 (`linked_to_other`) |
| 같은 공급자의 다른 계정을 하나 더 | 거부 (`provider_already_linked`) — 공급자당 1개 |
| 해제 | 남은 로그인 수단(비밀번호 + 연결된 소셜)이 2개 이상일 때만 |

## 9. API

| 메서드 | 경로 | 인증 | 설명 |
|---|---|---|---|
| GET | `/api/auth/social/providers` | - | 공급자별 설정 여부 |
| GET | `/api/auth/{kakao\|naver\|google}` | 선택 | 시작(302). `mode=login\|link`, `next`, `remember=0\|1` |
| GET | `/api/auth/{p}/callback` | - | 공급자 콜백(302) — Swagger에서는 숨김 |
| GET | `/api/auth/social/pending` | 티켓 쿠키 | 가입 대기 정보(마스킹된 이메일, 이메일 충돌 여부) |
| POST | `/api/auth/social/signup` | 티켓 쿠키 | 닉네임·약관 → 가입 + 로그인 쿠키 |
| POST | `/api/auth/social/link-pending` | JWT | 가입 대기 소셜 계정을 지금 계정에 연결 |
| DELETE | `/api/auth/social/pending` | 티켓 쿠키 | 가입 취소 |
| GET | `/api/auth/social-accounts` | JWT | 로그인 수단 목록·현재 방식 |
| DELETE | `/api/auth/social-accounts/{p}` | JWT | 연결 해제 (마지막 수단이면 409) |
| 기존 | `/api/auth/login·refresh·logout·me` | | 변경 없음 |
