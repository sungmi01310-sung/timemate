# STEP 9 커뮤니티 · 스터디 · 성장 챌린지 — 구현 정리와 학습 노트

학원에서 배운 계층 구조(controller → service → repository, module, domain/dto·response)를 그대로 쓰고,
"동시에 여러 사람이 누를 때"와 "실패했을 때"를 어떻게 막았는지 위주로 정리한다.

## 1. 구조 한눈에

```
backend/src
├─ controller/community/   post · comment · reaction · group · challenge · report   (HTTP 입구, 권한 가드)
├─ service/community/      위 6개 서비스 + community-cache(Redis) + community.events + community-image.storage
├─ repository/community/   Prisma 쿼리 (트랜잭션·행 잠금·Raw SQL 증감은 여기)
├─ gateway/community/      CommunityGateway — 이벤트를 방에 "전달만"
└─ domain/dto · response   요청 검증(class-validator) · 응답 모양(Swagger)

frontend/src
├─ app/(public)/community/...     목록·상세 (비회원 열람)
├─ app/(service)/community/...    글쓰기·수정·모임/챌린지 만들기 (로그인 필요)
├─ app/(service)/my/posts         내 활동 (MyActivity 컴포넌트)
├─ components/community/          화면 컴포넌트
└─ lib/community/                 타입 · API · 소켓 훅
```

## 2. 핵심 개념 7가지

### ① 작성자는 언제나 JWT 에서
`@CurrentMember()` 로 받은 회원 id 만 쓴다. body 에 `authorId` 를 넣으면 ValidationPipe(`forbidNonWhitelisted`)가 400 으로 막는다.
"클라이언트가 보낸 사용자 ID 를 믿지 않는다"를 코드 한 줄이 아니라 **구조**로 지키는 방법이다.

### ② 좋아요 — 복합 UNIQUE + 원자적 증감
- `UNIQUE(memberId, postId)` 때문에 같은 사람이 두 번 눌러도 행은 1개. 두 번째 INSERT 의 P2002 오류는 "이미 눌렀음"으로 보고 성공 처리(멱등).
- 카운터는 `UPDATE tbl_post SET likeCount = likeCount + 1` (Raw SQL). 읽고 +1 해서 쓰면 동시에 8명이 누를 때 숫자가 틀어진다.
- Prisma `update` 를 안 쓰는 이유: `@updatedAt` 이 바뀌어 글이 "수정됨"으로 보이기 때문.

### ③ 모임 정원 — 행 잠금 (`SELECT … FOR UPDATE`)
```
트랜잭션 시작
  SELECT id FROM tbl_study_group WHERE id = ? FOR UPDATE   ← 같은 모임의 다른 신청은 여기서 대기
  승인 인원 COUNT  →  정원 이상이면 409
  참여 저장
커밋 (잠금 해제)
```
Redis 락이 아니라 **MySQL 이 원본**이므로 DB 잠금으로 해결했다. 10명이 동시에 신청해도 남은 자리 수만큼만 성공한다(e2e 로 확인).

### ④ 챌린지 하루 1회 — 서버 날짜 + UNIQUE
- 클라이언트는 날짜를 보내지 않는다(보내면 400). 서버가 KST 오늘을 정한다.
- 먼저 "오늘 했는지" 조회해서 친절히 안내하고, 동시 요청은 `UNIQUE(participantId, checkInDate)` 위반(P2002)을 409 로 바꿔 막는다.
- 진행률(`인증 수 / 목표 × 100`, 내림, 최대 100)도 서버가 계산한다. 화면은 받은 숫자를 그리기만 한다.

### ⑤ Redis 는 "있으면 빠르게, 없어도 동작" (fail-open)
| 용도 | 키 | Redis 가 죽으면 |
|---|---|---|
| 조회수 24시간 중복 방지 | `view:post:{id}:{viewer}` (SET NX) | 조회수만 조금 더 올라갈 수 있음 |
| 인기 글·태그 캐시 5분 | `cache:community:*` | MySQL 에서 바로 계산 |
| 작성 빈도 제한 | `rate:community:*` | 제한 없이 작성 가능 |

채팅의 RedisService 는 반대로 fail-closed(503)인데, 커뮤니티 읽기까지 멈추면 안 되므로 별도 `CommunityCacheService` 에서 `try/catch` 로 감쌌다.
신고의 "하루 10건" 제한은 악용 방지가 중요해서 Redis 가 아니라 **MySQL COUNT** 로 했다.

### ⑥ 실시간은 "저장 후 알림"
```
REST 요청 → Service 가 MySQL 저장(커밋) 성공 → CommunityEvents.emit → CommunityGateway → 해당 방에만 전송
```
- 실패한 요청은 emit 자체가 없다 → 저장 안 된 댓글이 남의 화면에 뜨지 않는다.
- Gateway 에는 DB 로직이 없다(방 입장 전 "볼 수 있는 글인지"만 서비스에 물어봄).
- 채팅과 같은 소켓 연결을 재사용한다. 그래서 비회원은 실시간 없이 REST 로만 본다.
- 내가 쓴 댓글은 REST 응답과 소켓 이벤트로 두 번 온다 → 댓글 id 로 한 번만 반영(목록·댓글 수 모두).

### ⑦ Optimistic Update 와 되돌리기
좋아요를 누르면 화면을 먼저 바꾸고, API 가 실패하면 이전 값으로 되돌린 뒤 오류를 알린다. 성공하면 **서버가 준 likeCount** 로 덮어쓴다.
반대로 글·댓글 작성, 모임 신청, 챌린지 인증, 신고는 "성공 응답을 받은 뒤에만" 화면을 바꾼다 (실패를 성공처럼 보이지 않기).

## 3. 하지 않은 것 (의도적으로)

- Time Coin 지급·차감 없음 (WalletModule·TradeService 를 import 하지 않음)
- 신고 처리·조회 API 없음 — 관리자 권한 검증이 생긴 뒤에. 신고 수로 자동 삭제도 하지 않음
- 모임 그룹 채팅 없음 (1:1 거래 채팅은 그대로)
- Elasticsearch, 새 실시간 라이브러리, 전체 마이페이지·캘린더·알림센터, 배포
- 별점·Review 모델 — 재능 상세 "후기"는 거래 인증된 교환 후기 글로 대신한다 (재능 헤더의 "후기 없음" 평점 표시는 STEP 6 그대로)

## 4. 테스트 시나리오 40개와 확인 방법

`e2e` = `step9-e2e.sh` (API 167개), `sock` = `step9-socket.mjs` (실시간·신고·후기 51개),
`br1/br2/br3` = 브라우저(Chrome DevTools Protocol) 46 / 41 / 35개, `unit` = Vitest 115개

| # | 시나리오 | 확인 |
|---|---|---|
| 1 | 비회원이 피드·상세를 볼 수 있다 | br1, br2 C4 |
| 2 | 비회원 글쓰기 → 로그인으로 이동 | br1 |
| 3 | 글 작성 → 상세로 이동, 작성자는 JWT 회원 | e2e, br1 |
| 4 | 등록 버튼 연타 → 1건만 저장 | br1, br2 G2·C2 |
| 5 | 작성 중 이탈 → 확인 모달 | br1 |
| 6 | 제목·본문·댓글의 HTML/스크립트는 글자로만 표시 | e2e, br1, br3 |
| 7 | 본인 글만 수정·삭제 (남은 403) | e2e, sock |
| 8 | 수정해도 다른 사람의 좋아요로 "수정됨"이 생기지 않음 | e2e (updatedAt 불변) |
| 9 | 삭제된 글 410 / 없는 글 404 안내 | e2e, br1 |
| 10 | 조회수 24시간 중복 방지, 작성자 본인 조회 제외 | e2e |
| 11 | 검색(제목·본문·닉네임·태그) + URL 반영 + debounce | e2e, br1 |
| 12 | 카테고리·기간·태그 필터, 새로고침 후 유지 | br1 |
| 13 | 정렬 최신·인기·댓글순 | e2e |
| 14 | 좋아요 동시 8건 → 1행, 카운트 = 실제 행 수 | e2e |
| 15 | 좋아요 실패 시 화면 되돌림 | br1 |
| 16 | 북마크는 본인만 조회 | e2e |
| 17 | 댓글·답글(1단계), 삭제된 부모는 자리 유지 | e2e, br1, unit |
| 18 | 댓글 작성 빈도 제한 429 | e2e, unit |
| 19 | 인기 글 캐시 저장·무효화, Redis 없이도 계산 | e2e, unit |
| 20 | 교환 후기: 완료 거래 참여자만 인증, 거래 id 비노출, 중복 409 | e2e, sock |
| 21 | 재능 상세 "후기"에 인증 후기만 표시 | sock, br3 R7 |
| 22 | 모임 만들기 날짜·정원 검증 | e2e, br2 G2 |
| 23 | 모임 10명 동시 신청 → 정원만큼만 성공 | e2e |
| 24 | 승인제: 신청 한마디는 모임장만, 수락·거절 | e2e, br2 G3 |
| 25 | 나가기·재참여, 거절된 신청 재신청 409 | e2e, br2 |
| 26 | 모집 마감·종료, 마감 후 신청 불가 | e2e, br2 |
| 27 | 챌린지 만들기: 목표 ≤ 기간 일수, 과거 시작 400 | e2e, br2 C2, unit |
| 28 | 챌린지 인증: 하루 1회(동시 5건 → 1건), 날짜 위조 400 | e2e, br2 C3, unit |
| 29 | 기간 밖 인증 400, 진행률 서버 계산 | e2e, unit |
| 30 | 그만두기·재참여 시 기록 유지 | e2e, br2 C3 |
| 31 | 실시간 댓글: 같은 글을 보는 사람에게만, 저장 후에만 | sock, br3 R1 |
| 32 | 실시간 수정·삭제·좋아요·글 삭제 반영 | sock, br3 R2·R4 |
| 33 | 실패한 요청(400·403)은 이벤트 없음 | sock, unit |
| 34 | 모임·챌린지 이벤트는 관련 회원 user 방에만 | sock, br3 R5 |
| 35 | 비회원·다른 Origin 소켓 거절, 소켓으로 저장 불가 | sock |
| 36 | 신고: 본인 글 400, 중복 409, 하루 10건 429, 자동 삭제 없음 | sock, br3 R3 |
| 37 | 신고 처리·조회 API 없음 | sock |
| 38 | 내 활동 탭(글·댓글·북마크·모임·챌린지), URL 유지 | br3 R6 |
| 39 | 반응형: 데스크톱 3단 / 태블릿 / 모바일 가로 넘침 없음 | br1, br2, br3 |
| 40 | 커뮤니티 활동으로 Time Coin 변화 없음, STEP 6·7·8 회귀 통과 | e2e, sock, br2, 회귀 |

회귀: STEP 6 API 107 · 브라우저 34, STEP 7 API 55 · 브라우저 50, STEP 8 API 83 · 브라우저 32 — 모두 통과.
