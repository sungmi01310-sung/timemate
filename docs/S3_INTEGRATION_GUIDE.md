# S3_INTEGRATION_GUIDE — 파일 업로드 (AWS S3) 연동 가이드

> STEP 16. 코드는 S3 연동까지 구현되어 있지만, **실제 AWS 계정·버킷에는 아직 연결하지 않았다.**
> 지금 개발 환경은 로컬 드라이버(`STORAGE_DRIVER=local`)로 동작하고, S3 SDK 경로는 S3 호환 테스트 컨테이너(SeaweedFS)로 검증했다.
> 실제 S3를 쓰려면 이 문서 4~8장의 AWS 설정을 먼저 해야 한다.

## 1. 구조 한눈에 보기

```
브라우저 ──① POST /api/uploads/presigned-url ──▶ API 서버 (FileAsset PENDING 생성, 5분짜리 업로드 주소 발급)
   │
   ├──② multipart POST (파일) ───────────────────▶ S3  staging/{purpose}/{uuid}   ← 파일은 API 서버를 거치지 않음
   │
   └──③ POST /api/uploads/{id}/complete ─────────▶ API 서버
                                                     · staging 객체를 읽어 sharp 로 실제 이미지인지 검사
                                                     · EXIF 제거·크기 조정 후 WEBP 로 다시 인코딩
                                                     · 최종 키 {prefix}/{yyyy}/{mm}/{uuid}.webp 에 저장 (IfNoneMatch)
                                                     · VERIFIED 로 바꾸고 staging 삭제
   ④ 사용처 API 에 fileId 만 보낸다 (프로필·재능·게시글·모임·챌린지·채팅)
```

- DB에는 **고정 경로 `/api/files/{publicId}`** 만 저장한다. 임시 서명 URL(Presigned URL)은 저장하지 않는다.
- 공개 이미지(프로필·재능·커뮤니티): `GET /api/files/{id}` → S3 드라이버면 5분짜리 서명 GET 주소로 302 이동.
- 채팅 이미지(비공개): `GET /api/uploads/{id}` 가 **채팅방 참여자에게만** 5분짜리 주소를 준다. 프론트는 메모리에만 잠깐 캐시한다.
- 오브젝트 키에 사용자가 올린 파일명을 쓰지 않는다 (UUID만 사용). 원본 파일명은 DB에 표시용으로만 남긴다.

## 2. 용도별 정책 (`backend/src/config/upload.constants.ts`)

| purpose | 최대 용량 | 긴 변 최대 | 저장 경로(prefix) | 공개 |
|---|---|---|---|---|
| PROFILE | 5MB | 1024px | `profiles/` | 공개 |
| TALENT | 5MB | 1920px | `talents/` | 공개 |
| COMMUNITY | 5MB | 1920px | `community/` | 공개 |
| GROUP | 5MB | 1920px | `groups/` | 공개 |
| CHALLENGE | 5MB | 1920px | `challenges/` | 공개 |
| CHAT | 10MB | 2048px | `chats/` | **비공개** (참여자만) |

- 허용 형식: JPEG·PNG·WEBP. 확장자·Content-Type·실제 파일 내용(sharp 디코딩)을 모두 확인한다.
- 크기 한도: 한 변 8000px, 4천만 픽셀 이하, 한 변 16px 이상.
- 남용 방지: 회원당 대기(PENDING) 20개, 10분에 30번 발급.

## 3. 핵심 코드

| 파일 | 하는 일 |
|---|---|
| `service/upload/s3-storage.driver.ts` | Presigned POST 발급(`content-length-range`·Content-Type 고정), Head/Get/Put/Delete, 서명 GET 주소. SDK 재시도 3회, 연결 3초·요청 10초 제한(`throwOnRequestTimeout`), 오류를 일시/영구로 분류 |
| `service/upload/local-storage.driver.ts` | 개발용. 같은 인터페이스를 HMAC 서명 토큰으로 구현 (`backend/storage/`, 정적 `/uploads` 밖) |
| `service/upload/image-processor.ts` | sharp 검사·재인코딩 (EXIF 제거) |
| `service/upload/upload.service.ts` | 발급·완료·조회·삭제·사용처 연결(claim)·정리 |
| `service/upload/upload-cleanup.service.ts` | 10분마다: 만료된 PENDING·멈춘 UPLOADED → FAILED, 24시간 지난 미사용 VERIFIED → 실제 참조가 없을 때만 DELETED, 객체 삭제 |
| `service/upload/media-storage.service.ts` | 기존 multipart 업로드 경로도 같은 검사·저장을 거치게 하는 어댑터 |

**왜 PUT 서명 URL이 아니라 Presigned POST 인가?** PUT 서명 URL은 업로드 크기를 제한할 수 없다. POST 정책의 `content-length-range` 는 S3가 직접 크기를 거절한다.

## 4. S3 버킷 만들기 (콘솔)

1. 리전: `ap-northeast-2` (서울). 버킷 이름 예: `timemate-prod-uploads` (전 세계에서 고유해야 함)
2. **퍼블릭 액세스 차단: 4개 모두 켬** — 공개 이미지도 서버가 서명 주소로 넘겨 주므로 버킷을 공개할 필요가 없다
3. 객체 소유권: ACL 비활성화(버킷 소유자 적용)
4. 기본 암호화: SSE-S3 (추가 비용 없음). SSE-KMS 는 요청마다 KMS 비용이 생기므로 필요할 때만
5. 버전 관리: 선택 (켜면 삭제한 객체도 이전 버전으로 남아 저장 비용이 늘어난다)

## 5. CORS (브라우저가 S3로 직접 업로드하므로 필요)

버킷 → 권한 → CORS:

```json
[
  {
    "AllowedOrigins": ["https://www.example.com"],
    "AllowedMethods": ["POST"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3000
  }
]
```

- `AllowedOrigins` 에는 **실제 서비스 도메인만** 넣는다 (`*` 금지). 개발 중 S3로 시험하려면 `http://localhost:3100` 을 잠깐 추가했다가 지운다.
- 이미지 보기(GET)는 `<img>` 태그라 CORS가 필요 없다.

## 6. 수명 주기 규칙 (Lifecycle)

버킷 → 관리 → 수명 주기 규칙 생성:

| 규칙 | 범위 | 동작 |
|---|---|---|
| staging 정리 | 접두사 `staging/` | 객체 생성 **1일 후 만료** — 완료되지 않은 업로드가 남지 않게 (서버 정리 작업의 안전망) |
| 미완료 멀티파트 | 버킷 전체 | 7일 후 미완료 멀티파트 업로드 삭제 |

## 7. IAM 권한 (최소 권한)

애플리케이션 전용 정책 — 이 버킷의 정해진 경로만 허용한다:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "TimemateUploads",
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
      "Resource": [
        "arn:aws:s3:::timemate-prod-uploads/staging/*",
        "arn:aws:s3:::timemate-prod-uploads/profiles/*",
        "arn:aws:s3:::timemate-prod-uploads/talents/*",
        "arn:aws:s3:::timemate-prod-uploads/community/*",
        "arn:aws:s3:::timemate-prod-uploads/groups/*",
        "arn:aws:s3:::timemate-prod-uploads/challenges/*",
        "arn:aws:s3:::timemate-prod-uploads/chats/*"
      ]
    }
  ]
}
```

- `HeadObject` 는 `s3:GetObject` 권한으로 처리된다. 버킷 목록(`s3:ListBucket`)·버킷 설정 변경 권한은 주지 않는다.
- 서버가 EC2에서 돈다면 **EC2 IAM Role(인스턴스 프로파일)** 에 이 정책을 붙인다 → 액세스 키를 `.env` 에 두지 않아도 된다 (SDK 기본 자격 증명 체인이 자동으로 찾는다).
- 로컬에서 실제 S3로 시험할 때만 IAM 사용자 액세스 키를 쓰고, 키는 `.env`(커밋 안 됨)에만 둔다. **절대 GitHub·프론트 코드에 넣지 않는다.**

## 8. 환경 변수 (`backend/.env`)

| 변수 | 예시 | 설명 |
|---|---|---|
| `STORAGE_DRIVER` | `s3` | `local`(기본) 또는 `s3` |
| `AWS_REGION` | `ap-northeast-2` | 버킷 리전 |
| `AWS_S3_BUCKET` | `timemate-prod-uploads` | 버킷 이름 |
| `UPLOAD_URL_EXPIRES_IN` | `300` | 업로드 주소 유효 시간(초) |
| `UPLOAD_CLEANUP_ENABLED` | `true` | 정리 작업 (서버를 여러 대 띄우면 한 대만 `true` 권장) |
| `AWS_S3_ENDPOINT` | (비움) | S3 호환 저장소 시험용. 실제 S3면 비운다 |
| `AWS_S3_FORCE_PATH_STYLE` | `false` | S3 호환 저장소 시험용 |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | (EC2 Role이면 비움) | 로컬 시험용으로만 |

## 9. 연결 순서 (체크리스트)

1. [ ] 버킷 생성 + 퍼블릭 액세스 차단 + SSE-S3
2. [ ] CORS (서비스 도메인만)
3. [ ] 수명 주기 규칙 (`staging/` 1일)
4. [ ] IAM 정책 → EC2 Role 에 연결 (또는 로컬 시험용 사용자)
5. [ ] `.env` 에 `STORAGE_DRIVER=s3`, `AWS_REGION`, `AWS_S3_BUCKET`
6. [ ] 서버 재시작 → 로그에 `[StorageDriver] 저장소: S3` 확인
7. [ ] 프로필 이미지 1장 업로드 → S3 콘솔에서 `profiles/yyyy/mm/*.webp` 생성, `staging/` 비어 있음 확인
8. [ ] 채팅 이미지 1장 → 다른 회원이 `GET /api/uploads/{id}` 하면 403/404 인지 확인

## 10. 비용 메모

- 이 구조에서 쓰는 것은 S3 저장·요청·전송량뿐이다. 프리 티어 범위를 넘으면 과금되므로, **대량 업로드 시험은 승인 후에만** 한다.
- 기존 로컬 이미지(`/uploads/...`)는 그대로 동작한다. S3로 옮기는 마이그레이션은 하지 않았다 (필요하면 별도 승인).
