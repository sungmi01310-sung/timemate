# 소셜 로그인 설정 가이드 (STEP 13)

카카오·네이버·Google 로그인을 실제로 켜려면 각 개발자센터에서 앱을 만들고, 발급받은 값을 `backend/.env`에 넣어야 합니다.
값이 없는 공급자는 **버튼이 비활성("설정 전")으로 표시**되고, 시작 주소로 들어와도 `/login?social_error=not_configured`로 돌려보냅니다. 가짜 로그인은 없습니다.

> 비밀값(Client Secret)은 `backend/.env`에만 둡니다. `.env`는 Git에 올라가지 않습니다. 프론트엔드에는 어떤 공급자 값도 넣지 않습니다.

---

## 1. Callback(Redirect) URL

OAuth 콜백은 **백엔드**가 받습니다. 프론트(3100) 주소가 아닙니다.

| 공급자 | 개발 (로컬) | 운영 (예시 — 실제 도메인으로 교체) |
|---|---|---|
| 카카오 | `http://localhost:4000/api/auth/kakao/callback` | `https://api.<도메인>/api/auth/kakao/callback` |
| 네이버 | `http://localhost:4000/api/auth/naver/callback` | `https://api.<도메인>/api/auth/naver/callback` |
| Google | `http://localhost:4000/api/auth/google/callback` | `https://api.<도메인>/api/auth/google/callback` |

- 개발자센터에 등록한 주소와 `.env`의 `*_CALLBACK_URL`이 **글자 하나까지 같아야** 합니다 (끝 `/`, `http`/`https`, 포트 포함).
- 운영에서는 `COOKIE_SECURE=true`, `WEB_ORIGIN=https://<프론트 도메인>`도 함께 바꿉니다.
- 개발용과 운영용 주소를 둘 다 등록해 두거나, 공급자에 따라 앱을 따로 만드는 것을 권장합니다.

## 2. 환경 변수 (`backend/.env`)

```env
KAKAO_CLIENT_ID=          # 카카오 REST API 키
KAKAO_CLIENT_SECRET=      # 카카오 보안 > Client Secret (사용 설정 시에만, 권장)
KAKAO_CALLBACK_URL=http://localhost:4000/api/auth/kakao/callback

NAVER_CLIENT_ID=
NAVER_CLIENT_SECRET=      # 네이버는 필수
NAVER_CALLBACK_URL=http://localhost:4000/api/auth/naver/callback

GOOGLE_CLIENT_ID=         # xxxx.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=
GOOGLE_CALLBACK_URL=http://localhost:4000/api/auth/google/callback
```

값을 넣은 뒤 백엔드를 재시작하면 `GET /api/auth/social/providers`가 해당 공급자를 `true`로 돌려주고, 로그인 버튼이 켜집니다.

---

## 3. 카카오 (Kakao Developers)

1. https://developers.kakao.com → 내 애플리케이션 → **애플리케이션 추가하기** (앱 이름: TIMEMATE)
2. **앱 키** → `REST API 키`를 `KAKAO_CLIENT_ID`에 넣습니다.
3. **카카오 로그인** → 활성화 설정 **ON**
4. **카카오 로그인 > Redirect URI** → 1장의 카카오 주소 등록
5. **플랫폼 > Web** → 사이트 도메인 `http://localhost:3100` (운영 시 프론트 도메인 추가)
6. **동의항목**
   - 닉네임: 필수 또는 선택 동의 (가입 화면 닉네임 추천값으로만 사용)
   - 카카오계정(이메일): 선택 동의. 이메일은 **비즈 앱 전환 후**에만 받을 수 있습니다. 받지 못해도 가입은 됩니다(이메일 없이 가입).
   - 서버는 `is_email_valid`와 `is_email_verified`가 모두 참일 때만 이메일을 사용합니다.
7. **보안 > Client Secret** → 코드 생성 후 **사용함**으로 바꾸고 `KAKAO_CLIENT_SECRET`에 넣습니다 (권장).

## 4. 네이버 (NAVER Developers)

1. https://developers.naver.com → Application → **애플리케이션 등록**
2. 사용 API: **네이버 로그인**
3. 제공 정보: **회원이름 또는 별명**만 선택해도 됩니다. 이메일은 받더라도 서버가 사용하지 않습니다 (아래 참고).
4. 환경 추가: **PC 웹** → 서비스 URL `http://localhost:3100`, Callback URL은 1장의 네이버 주소
5. `Client ID`, `Client Secret`을 `.env`에 넣습니다.
6. 개발 중인 앱은 **멤버 관리**에 등록한 네이버 아이디로만 로그인할 수 있습니다. 실제 서비스 전 **검수 요청**이 필요합니다.

> 네이버 프로필의 이메일은 "인증된 이메일인지"를 응답으로 알 수 없어서, TIMEMATE는 네이버 이메일을 저장하거나 계정 연결 판단에 쓰지 않습니다.

## 5. Google (Google Cloud Console)

1. https://console.cloud.google.com → 프로젝트 만들기
2. **API 및 서비스 > OAuth 동의 화면**: 사용자 유형 *외부*, 앱 이름·지원 이메일 입력, 범위는 `openid`, `email`, `profile`만 추가. 테스트 단계에서는 **테스트 사용자**에 로그인할 Google 계정을 추가합니다.
3. **사용자 인증 정보 > 사용자 인증 정보 만들기 > OAuth 클라이언트 ID**
   - 애플리케이션 유형: **웹 애플리케이션**
   - 승인된 리디렉션 URI: 1장의 Google 주소
   - (승인된 JavaScript 원본은 필요 없습니다 — 프론트에서 Google SDK를 쓰지 않음)
4. `클라이언트 ID`, `클라이언트 보안 비밀번호`를 `.env`에 넣습니다.
5. 서버는 Authorization Code + **PKCE(S256)** + **nonce**를 쓰고, ID Token 서명을 Google 공개키로 직접 검증합니다. `email_verified=true`일 때만 이메일을 사용합니다.

---

## 6. 로컬 테스트 순서

1. Docker: `timemate-mysql`(3308), `timemate-redis`(6380) 실행 확인
2. `backend/.env`에 위 값 입력 → `npm run build && npm run start:prod` (또는 `node --env-file=.env dist/main`)
3. `curl http://localhost:4000/api/auth/social/providers` → 넣은 공급자가 `true`인지 확인
4. 프론트 http://localhost:3100/login → 버튼이 켜졌는지 확인 → 클릭
5. 처음 로그인하는 소셜 계정이면 `/signup/social`에서 닉네임·약관 동의 → 가입 → `/welcome`(관심 분야·보유 재능)
6. 마이페이지 > 설정 > **로그인 수단 · 소셜 계정 연결**에서 연결/해제 확인

### 자주 나는 오류

| 화면 안내 / 증상 | 원인 |
|---|---|
| 공급자 화면에서 `redirect_uri mismatch` / KOE006 | 개발자센터 Redirect URI와 `*_CALLBACK_URL` 불일치 |
| "로그인 요청이 만료되었거나 올바르지 않아요" (`state`) | 10분 넘게 머무름, 같은 콜백 새로고침(재사용), 다른 브라우저에서 콜백 열기, 쿠키 차단 |
| "…에서 인증 정보를 받아오지 못했어요" (`provider`) | Client Secret 오류, 코드 만료, 공급자 응답 지연(8초 초과) |
| "취소했거나 필수 항목에 동의하지 않았어요" (`cancelled`) | 사용자가 동의 화면에서 취소/거부 |
| 네이버 로그인 시 "등록되지 않은 사용자" | 개발 중 앱 — 멤버 관리에 아이디 추가 필요 |
| Google `access_denied` | 동의 화면이 테스트 모드이고 테스트 사용자에 없음 |
