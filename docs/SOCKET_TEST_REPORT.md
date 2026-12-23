# TIMEMATE 실시간 통신 테스트 보고서 (STEP 14)

측정일: 2026-12-23 · 환경: Windows 11, Intel Core Ultra 5 225H(14 논리코어), RAM 16GB, Node v26.13.0, MySQL 8(Docker), Redis 7.4(Docker)

## 1. 테스트 환경 (격리)

| 항목 | 값 |
|---|---|
| DB | `timemate_test` (개발 DB `timemate` 와 분리, `prisma migrate deploy` 로 13개 마이그레이션 적용) |
| Redis | 테스트 전용 컨테이너 `timemate-redis-test` (`127.0.0.1:6381`, 영속화 없음) |
| 서버 | 빌드된 `dist/main.js` 를 **별도 프로세스 2대**(4002·4003, 재시작·토큰 만료 시험용 4004)로 실행, Redis adapter 접두어 `timemate-e2e:socket.io` |
| 클라이언트 | 실제 `socket.io-client@4.8.4` (backend devDependency), websocket 전송, 쿠키 헤더 인증 |
| 외부 서비스 | 사용하지 않음 |
| 사용자 | 매 실행마다 새 회원 A(제공자)·B(신청자)·C(제3자) 가입 → 재능 등록 → 예약 신청으로 채팅방 생성 |

## 2. 실행 방법

```bash
# 1회 준비 (이미 되어 있으면 생략)
docker run -d --name timemate-redis-test -p 127.0.0.1:6381:6379 redis:7.4-alpine
#   timemate_test DB 생성 후: DATABASE_URL=<…/timemate_test> npx prisma migrate deploy

cd backend
npm run build
npx vitest run                                               # 단위 테스트
npx vitest run --config vitest.config.e2e.ts test/socket     # 실시간 E2E (약 65초)
node test/socket/load-test.ts                                # 부하 측정 (약 2분)
```

E2E 는 Redis 장애 시험을 위해 `docker stop/start timemate-redis-test` 를 실행한다 (테스트 컨테이너만).

## 3. 결과 요약

| 구분 | 결과 |
|---|---|
| 백엔드 단위 테스트 (vitest) | **179 / 179 통과** (STEP 13 168 → STEP 14 신규: 전송 오류 코드·충돌·Redis 대체 제한, PresenceService, 로그 오류 설명) |
| 실시간 E2E `test/socket/realtime.e2e-spec.ts` | **27 / 27 통과** — 테스트 코드 수정 후 완료된 3회 모두 통과 (첫 실행 1건 실패는 테스트 코드의 잘못된 API 경로 → 수정, PC 절전으로 중단된 1회는 결과에서 제외) |
| 부하 측정 | 3회 실행, 10/50/100 연결 모두 실패·누락·중복 0 → [SOCKET_PERFORMANCE_REPORT.md](SOCKET_PERFORMANCE_REPORT.md) |
| 백엔드 tsc · oxlint | 오류 0 · 경고 0 |
| 프론트 tsc · eslint (store·chat) | 통과 |
| 서버 로그 민감정보 검사 | E2E 서버 3대 로그에서 메시지 본문 0건, JWT(`eyJ…`) 0건, `accessToken=` 0건 |

### 회귀 (개발 서버 4000 / 프론트 3100, STEP 14 빌드)

| 스크립트 | 결과 | 비고 |
|---|---|---|
| step7-e2e (채팅 API·소켓) | 55 / 0 | 1001자 기대값을 `VALIDATION` → `MESSAGE_TOO_LONG` 으로 갱신 (의도한 변경) |
| step7-browser (채팅 화면) | 50 / 0 | 오프라인 표시 문구("인터넷 연결 없음"), 자동 재전송 반영 (의도한 변경) |
| step9-socket (커뮤니티 실시간) | 51 / 0 | |
| step11-e2e (알림) | 112 / 0 | |
| step12-e2e (API·DB 연동) | 80 / 0 | |
| step13-e2e (소셜 로그인) | 56 / 0 | 더미 Client ID 시험 인스턴스 4001 포함 |
| step13-fe | 34 / 0 | |
| auth-e2e (인증) | 52 / 0 | |

## 4. E2E 시나리오 (27건)

| # | 영역 | 시나리오 | 검증 |
|---|---|---|---|
| 1 | 인증 | 쿠키 없음 | `UNAUTHENTICATED` 로 연결 거절 |
| 2 | 인증 | 위조 JWT | 연결 거절 (`AUTH_EXPIRED`) |
| 3 | 인증 | 허용되지 않은 Origin / Origin 없음 | 연결 거절 |
| 4 | 인증 | 정상 쿠키 | 서버 A·B 모두 연결 |
| 5 | 권한 | 제3자 C 의 join·send·read·typing, REST 조회 | 모두 `NOT_FOUND`, REST 404 |
| 6 | 권한 | `roomId: "chat:N"`, `null` payload | `VALIDATION` |
| 7 | 전송 | A(서버 A) → B(서버 B), payload 에 `senderId: C`, `type: SYSTEM` | B 수신, C 미수신, DB 1건, senderId = A, type = TEXT, 상대에게 clientMessageId 숨김 |
| 8 | 중복 | 같은 clientMessageId 재전송 | `duplicate: true`, 같은 id, DB 1건 |
| 9 | 중복 | 같은 id 를 두 서버로 동시 5회 | DB 1건, 모든 ACK 같은 id, 신규 1건 |
| 10 | 충돌 | 같은 id, 다른 내용 | `MESSAGE_CONFLICT`(retryable false), DB 내용 변경 없음 |
| 11 | 복구 | B 연결 끊김 중 A 3건 → B 재연결 | `after` 커서로 3건 모두 순서대로, 중복 없음 |
| 12 | 읽음 | B 읽음 | A(다른 서버) `message:read` 수신, DB 저장, 과거 값은 무시·전파 없음 |
| 13 | 입력 중 | B 입력 → 연결 끊김 | A 에 true, 끊김 즉시 false |
| 14 | 접속 상태 | A 탭 2개(서버 A·B) 중 1개 닫기 → 모두 닫기 | 1개 닫아도 온라인 유지, 모두 닫으면 B 에 offline + lastSeenAt(KST), REST 도 일치 |
| 15 | 순서 | 두 서버에서 20건 동시 전송 중 커서 폴링 | 커서로 본 id 목록 = DB 목록 |
| 16 | 제한 | 10초 11번째 전송 | `RATE_LIMITED`(retryable true), 저장 안 됨 |
| 17 | 입력값 | 1001자 / 숫자 content / 64KB 페이로드 | `MESSAGE_TOO_LONG` / `VALIDATION` / 서버가 연결 종료 |
| 18 | 제한 | 연결 1개에서 70건 요청 | 10건 이상 `RATE_LIMITED` |
| 19 | 제한 | 회원 1명 연결 11개(두 서버 합산) | 11번째 거절, 하나 닫으면 다시 허용 |
| 20 | 거래 | A 가 서버 A 에서 수락 | B(서버 B) `trade:updated(booking.accepted)` + 시스템 메시지(senderId null), C 미수신 |
| 21 | 코인 | B 가 서버 B 에서 확정(코인 잠금) | B 개인 방에 `wallet:updated`(잔액 필드 없음), A 에 `trade.confirmed`, 잠금 잔액 증가는 REST 로 확인, C 미수신 |
| 22 | 알림 | 방을 보지 않는 B 에게 메시지 | `notification:new`(서버 간), DB 에 B 의 알림 1건 |
| 23 | 세션 | B 가 서버 A 에서 로그아웃 | 서버 B 의 B 소켓에 `chat:error(UNAUTHENTICATED)` 후 종료, 같은 토큰 재연결 거절 |
| 24 | 토큰 | Access 3초 서버(4004)에서 만료 후 이벤트 | `AUTH_EXPIRED` + 연결 종료 → refresh → 재연결 성공 |
| 25 | 장애 | 서버 B 강제 종료 중 A 가 2건 전송 → 서버 B 재시작 | B 재연결 후 REST 로 2건 복구 |
| 26 | 장애 | Redis 중단 | 서버 두 대 생존(health 200, redis down), MySQL 저장·ACK 정상, **같은 서버** 사용자 수신, 다른 서버 미수신(한계), 새 연결 거절(fail-closed) → Redis 재시작 후 adapter pub/sub 복구 확인, 서버 간 전달 정상화, 놓친 메시지 REST 복구 |
| 27 | 지표 | `/health/realtime` | 저장 카운터 증가, adapter 사용 중, 응답에 메시지 본문 없음 |

## 5. 완료 조건별 판정

| 조건 | 판정 | 근거 |
|---|---|---|
| JWT 쿠키 소켓 인증 (Query 미사용) | 통과 | E2E 1~4, 클라이언트 코드 |
| 사용자·채팅방 Room, 권한 | 통과 | E2E 5~7 |
| 1:1 채팅 실시간 + DB 저장 + ACK | 통과 | E2E 7, 부하 측정 DB=ACK |
| 중복 방지 (DB 제약) · 충돌 처리 | 통과 | E2E 8~10, 단위 테스트(P2002) |
| 재연결 누락 복구 | 통과 | E2E 11, 25, 26, 브라우저 step7 #17 |
| 순서 보장 | 통과 | E2E 15 |
| 읽음 | 통과 | E2E 12 |
| 접속 상태 (다중 탭·다중 서버) | 통과 | E2E 14 |
| 비정상 종료 서버의 접속 상태 정리 (sweep) | **단위 테스트만** | `presence.service.spec.ts` — 실제 프로세스 강제 종료 후 75초 대기 시나리오는 E2E 에 넣지 않음 |
| 입력 중 표시 | 통과 | E2E 13 |
| 예약·거래·코인·알림 실시간 (서버 간) | 통과 | E2E 20~22 |
| 코인은 개인 Room 에만, 잔액 숫자 미포함 | 통과 | E2E 21 |
| Redis Adapter 다중 서버 | 통과 | E2E 전반(서버 A·B), 26 |
| Redis 장애 시 서버 생존·복구 | 통과 | E2E 26 |
| 보안 제한 (크기·빈도·연결 수) | 통과 | E2E 16~19 |
| 토큰 만료·로그아웃 | 통과 | E2E 23, 24 |
| 로그 민감정보 | 통과 | 로그 검사(§3), `describeError` 단위 테스트 |
| 프론트 연결 상태 7종 | **부분** | 브라우저: connected·offline(인터넷 연결 없음)·재연결·자동 재전송 확인. `auth_failed`·`error` 화면은 단위·브라우저로 확인하지 않음 |
| 부하 10/50/100 | 통과(측정값 기록) | SOCKET_PERFORMANCE_REPORT.md |
| 로드밸런서·Nginx·sticky session | **미검증** | 배포 환경 없음. 구성 방법만 문서화 |
| 실제 운영 규모 성능 | **미검증** | 로컬 PC 측정만 |
| 모바일 네트워크 전환 | **미검증** | |

## 6. 테스트 데이터

테스트 DB(`timemate_test`)에 E2E·부하 측정용 회원·재능·예약·메시지가 실행마다 쌓인다(삭제하지 않음). 개발 DB 의 회귀 스크립트도 기존처럼 테스트 계정을 새로 만든다.
