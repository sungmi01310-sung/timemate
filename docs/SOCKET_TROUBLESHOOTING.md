# TIMEMATE 실시간 통신 트러블슈팅 (STEP 14)

## 1. 증상별 확인

| 증상 | 확인 | 원인·조치 |
|---|---|---|
| 채팅 헤더가 계속 "다시 연결하는 중" | 브라우저 개발자 도구 Network → WS, 백엔드 `/api/health` | 백엔드 중단·포트 차단. 서버가 살아나면 자동 재연결(최대 10초 간격) |
| "인증 실패" | `connect_error` 의 `err.data.code` | refresh 가 2회 넘게 실패(로그아웃·세션 만료). 다시 로그인 |
| "연결 오류" + 30초 뒤 재시도 | `err.data.code = RATE_LIMITED` | 회원 동시 연결 10개 초과. 안 쓰는 탭 닫기 |
| 연결이 바로 끊김 (코드 없음) | `WEB_ORIGIN` | 프론트 주소가 `WEB_ORIGIN` 목록에 없음 (Origin 검사) |
| 다른 서버 사용자에게만 메시지가 안 감 | `/api/health/realtime` → `redisAdapter.pub/sub`, `adapterPublishErrors` | Redis 장애. 저장은 정상. Redis 복구 후 자동 재연결, 놓친 메시지는 상대가 재연결·방 입장 시 REST 로 받음 |
| Redis 장애 중 새로 접속이 안 됨 | `/api/health` 의 `redis: down` | 의도된 동작(fail-closed): 로그아웃 토큰 블랙리스트를 확인할 수 없어 새 연결을 거절한다. 기존 연결은 유지 |
| 상대가 나갔는데 계속 "접속 중" | `presence:sock:{id}` ZSET (테스트 Redis 에서만 직접 조회) | 서버가 비정상 종료되면 최대 TTL 60초 + 정리 주기 15초 뒤 오프라인 처리 |
| 메시지가 "전송 실패" 인데 재전송 버튼이 없음 | 말풍선 사유 | `retryable: false` (1000자 초과·식별자 충돌·권한 없음·닫힌 방). 내용을 고쳐 새로 보내야 함 |
| 같은 메시지가 두 번 보임 | 메시지 id | 서버는 UNIQUE 로 1건만 저장한다. 화면 중복이면 클라이언트 병합 버그 → id 로 재현 |
| ACK 가 느림 | `/api/health/realtime` 의 `sendAckMs` | DB 지연. 같은 방 동시 전송은 방 잠금으로 직렬화됨 |

## 2. STEP 14 에서 겪은 문제

### 2.1 Redis adapter 가 Redis 장애 때 프로세스를 죽일 수 있음
- 현상: `@socket.io/redis-adapter` 8.3 은 `publish()` 가 거절돼도 처리하지 않는다. node-redis 6 은 연결이 끊긴 동안 명령을 거절하므로, Redis 가 멈춘 순간 emit 마다 처리되지 않은 Promise 거절이 생긴다 (Node 기본 동작: 프로세스 종료).
- 조치: `ChatIoAdapter.connectToRedis` 에서 pub 클라이언트의 `publish` 를 감싸 실패를 기록(`adapterPublishErrors`)하고 0 을 반환. 로컬 소켓 전달은 adapter 가 먼저 하므로 영향 없음.
- 검증: E2E 26 — Redis 중단 중 메시지 전송, 두 서버 health 200 유지.

### 2.2 같은 방 동시 커밋에서 커서 누락 가능성
- 현상(설계 검토에서 발견): id 는 INSERT 때 정해지고 커밋은 나중이라, `after` 커서가 늦게 커밋된 작은 id 를 건너뛸 수 있다.
- 조치: INSERT 전 방 행 `SELECT … FOR UPDATE`. 시스템 메시지 작성도 같은 잠금 사용.
- 검증: E2E 15 (두 서버 동시 20건 + 커서 폴링 = DB).

### 2.3 Pub/Sub 이 Redis DB 번호를 무시함
- 현상: 테스트 서버가 개발 Redis 의 다른 DB 번호를 써도 Pub/Sub 채널은 공유된다 → 테스트 이벤트가 개발 서버로 갈 수 있음.
- 조치: `SOCKET_ADAPTER_KEY` 로 접두어 분리 + 테스트는 별도 Redis 컨테이너(6381) 사용.

### 2.4 adapter 의 logger 필드 이름 충돌
- 현상: `IoAdapter` 에 private `logger` 가 있어 하위 클래스에서 같은 이름을 쓰면 타입 오류.
- 조치: 필드 이름을 `log` 로.

### 2.5 Prisma 오류 로그에 채팅 본문이 남을 수 있음
- 현상: Prisma 검증·요청 오류 메시지에는 호출 인자(메시지 `content`, 알림 내용의 미리보기)가 포함될 수 있다. Gateway·알림 트리거가 `e.message`/`e.stack` 을 그대로 기록하고 있었다.
- 조치: `common/util/error-log.util.ts` 의 `describeError` — Prisma 오류는 종류·코드만 기록. Gateway 와 알림 트리거에 적용.
- 검증: 단위 테스트 3건, E2E 서버 로그 검사(본문·JWT·쿠키 0건).

### 2.6 부하 측정 클라이언트가 스스로 지연을 만듦
- 현상: CPU·메모리 샘플러가 `execFileSync(powershell)` 로 1초마다 측정 클라이언트의 이벤트 루프를 막아 100연결 ACK p95 가 593ms 로 나옴(서버 측정 100ms).
- 조치: 비동기 `execFile` 로 변경 → p95 77~84ms (서버 측정과 일치).

### 2.7 1001자 메시지 오류 코드 변경으로 기존 테스트 기대값 변경
- `VALIDATION` → `MESSAGE_TOO_LONG` (재시도 불가 사유를 구분). 기존 step7 시나리오 기대값을 갱신했다. 프론트는 두 코드 모두 처리.

## 3. 운영 점검 명령

```bash
# 서버 상태
curl -s http://localhost:4000/api/health
# 실시간 지표 (관리자 쿠키 필요, 또는 REALTIME_METRICS_OPEN=true)
curl -s -b "accessToken=…" http://localhost:4000/api/health/realtime
```

로그에서 문제 요청 추적: 실패 로그의 `[connId#seq]` 로 같은 연결의 다른 로그를 찾는다. 메시지 본문·토큰은 로그에 없다.

## 4. 하지 말 것

- 디버깅을 위해 메시지 본문·쿠키·JWT 를 로그에 출력하지 않는다.
- Redis 를 비우거나(`FLUSHALL`) 개발 DB 를 초기화해 문제를 "해결"하지 않는다. 접속 상태는 TTL 로 스스로 정리된다.
- 소켓 이벤트 안에서 코인·결제 로직을 실행하지 않는다 (REST 트랜잭션 → 커밋 후 이벤트).
