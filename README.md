# 회원제 가계부

회원이 가입을 신청하면 관리자가 승인·거절하고, 승인된 회원은 자기 전용 월별 가계부를 쓰는 웹서비스입니다.

- 배포 주소: http://s.jedutools.io:40240
- 테스트 계정: LMS 제출란 참고

## 서비스 소개
- 사용자: 일반 회원(`USER`), 관리자(`ADMIN`)
- 핵심 흐름: 가입 신청 → 관리자 승인 → 로그인 → 월 선택 → 수입·고정지출·일일 지출 기록 → 월 마감
- 달력에 날짜별 수입(파랑)·고정지출(보라)·일일 지출(빨강)이 표시되고, 위쪽에 월 합계(총수입, 고정지출, 일일 지출, 남은 돈)가 나옵니다.
- 구현하지 않은 것: 비밀번호 변경, 거절·취소된 회원의 재승인, 카테고리·통계 그래프, 내역 삭제 대신 비활성화(내역은 실제 삭제)

## 업무 규칙과 상태
| 구분 | 내용 |
|---|---|
| 회원 상태 | PENDING → APPROVED 또는 REJECTED (관리자만), APPROVED → REJECTED (승인 취소) |
| 로그인 | 승인된 회원만 가능, 세션은 2시간 유지 |
| 승인 취소 | 상태 변경, 해당 회원의 세션 삭제, 처리 기록 저장을 한 트랜잭션으로 처리 |
| 접근 권한 | 본인 내역만 조회·수정·삭제, 관리자는 가계부 접근 불가 |
| 월 마감 | 마감한 달은 등록·수정·삭제·고정지출 가져오기 불가, 본인이 해제 가능 |
| 고정지출 가져오기 | 지난달 고정지출을 이번 달로 복사. 이번 달에 이미 있거나 지난달에 없으면 거절, 전체 성공 또는 전체 취소 |
| 중복 방지 | 요청 ID로 같은 저장 요청이 두 번 와도 한 번만 저장 |
| 비밀번호 | scrypt 해시로 저장 |

## API
| 메서드 | 경로 | 권한 | 설명 |
|---|---|---|---|
| POST | /api/signup | 공개 | 가입 신청(PENDING) |
| POST | /api/login | 공개 | 로그인(승인된 회원만) |
| POST | /api/logout | 로그인 | 세션 삭제 |
| GET | /api/admin/users | 관리자 | 회원 신청 목록 |
| POST | /api/admin/users/:id/review | 관리자 | `APPROVED`, `REJECTED`, `REVOKED` 처리 |
| GET | /api/months/:YYYY-MM | 회원 | 해당 월 내역과 마감 여부 |
| POST | /api/entries | 회원 | 내역 등록 |
| PUT | /api/entries/:id | 본인 | 내역 수정 |
| DELETE | /api/entries/:id | 본인 | 내역 삭제 |
| POST | /api/months/:YYYY-MM/copy-fixed | 회원 | 지난달 고정지출 가져오기 |
| POST | /api/months/:YYYY-MM/close | 회원 | 월 마감 |
| DELETE | /api/months/:YYYY-MM/close | 회원 | 월 마감 해제 |

## 사용 기술
Node.js 24, Express 5, SQLite(`node:sqlite`), 일반 HTML·CSS·JavaScript

## 설치와 실행
Node.js 24.x가 필요합니다.

    npm install
    npm start

접속 주소는 `http://localhost:3000`입니다.

## 환경변수
| 이름 | 설명 | 기본값 |
|---|---|---|
| `PORT` | 서버 포트 | 3000 |
| `ADMIN_PASSWORD` | 관리자 `admin`을 처음 만들 때 쓰는 비밀번호(8자 이상). 관리자가 이미 있으면 무시됨 | 없음 |
| `SEED_PASSWORD` | 예시 데이터 생성용 공통 비밀번호(8자 이상) | 없음 |

## DB 초기화와 예시 데이터
DB 파일은 `data/ledger.sqlite`이며, 서버를 처음 실행하면 테이블이 자동으로 만들어집니다. 저장소에는 관리자 `manager1`, 회원 `alice`·`bob`과 2026년 11~12월 예시 내역이 든 DB가 포함되어 있습니다.

- 예시 데이터 다시 만들기: 서버를 끄고 `data/` 폴더를 삭제한 뒤 실행합니다.

      SEED_PASSWORD='원하는비밀번호' npm run seed

  Windows PowerShell: `$env:SEED_PASSWORD='원하는비밀번호'; npm run seed`
- 빈 DB로 시작: `data/` 폴더를 삭제하고 `ADMIN_PASSWORD='비밀번호' npm start`를 실행하면 관리자 `admin`이 생성됩니다.

## 테스트
    npm test

`app.test.js`가 다음을 확인합니다.
- 승인 전 회원의 로그인 거절(403)
- 같은 저장 요청의 중복 방지(409)
- 다른 회원의 내역 접근 차단(404)
- 고정지출 가져오기 도중 오류가 나면 전체 롤백(500, 일부만 저장되지 않음)
- 마감한 달의 내역 삭제 거절(409)

## JCloud 배포
Ubuntu 24.04 서버에서 Node.js 24를 설치하고 저장소를 받아 `npm install` 후 `pm2`로 실행했습니다. 서버 내부 3000번 포트가 공인 40240번 포트로 연결되어 있습니다.

## 파일 구성
| 파일 | 역할 |
|---|---|
| `app.js` | API, 업무 규칙, DB |
| `server.js` | 서버 실행 |
| `seed.js` | 예시 데이터 생성 |
| `app.test.js` | 자동화 테스트 |
| `public/` | 화면(`index.html`, `app.js`) |
