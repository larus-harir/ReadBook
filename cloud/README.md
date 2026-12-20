# 개인 동기화 서버

## 최초 연결

Cloudflare Free 계정에서 Workers·D1을 사용할 수 있어야 한다. 인증 정보는 자신의 PC에서만 입력한다. 이 절차는 새 readbook D1과 readbook-studio Worker를 생성한다. 동명의 기존 리소스가 있으면 실행 전 이름을 변경한다. 유료 전환이나 결제 정보 입력은 필요하지 않은 구성이다. 가입 화면에서 결제 요청이 나오면 진행하지 않는다.

1. Node 24에서 저장소 루트를 열고 아래 명령을 순서대로 실행한다. 본인의 무료 계정과 전용 workers.dev 하위 도메인을 선택한다.

```sh
npm ci --ignore-scripts
npx wrangler login
npm run setup:cloud
```

2. 출력된 **https://…workers.dev** 주소를 PC에서 연다. 설정 → 기기 동기화에 그 주소와 private/connection.txt 속 연결 키를 넣는다. 태블릿에도 같은 값을 입력한다. 키는 서재 전체 읽기·변경 권한이다. 파일을 암호 관리자에 보관하고 채팅과 Git에 공유하지 않는다.
3. 태블릿에서 임시 책에 선과 메모를 추가한다. 저장됨과 동기화 완료를 확인한 뒤 PC 설정에서 지금 동기화를 누른다. PC에서 교정하고 태블릿에서 다시 동기화한다. 이 왕복에 성공한 후 실제 기록을 옮긴다.

처음 배포할 때 인증 키가 등록되기 전 API는 모든 요청을 거부한다. 스크립트는 같은 이름의 DB가 있으면 중단한다. 중간 실패로 이미 DB가 만들어졌다면 `npx wrangler d1 list`에서 ID를 확인하고 해당 값을 READBOOK_DB_ID 환경 변수로 지정해 `npm run deploy`를 실행한다. 연결 키 등록 실패 시 `npx wrangler secret put READBOOK_KEYS --config wrangler.remote.json` 입력란에 owner를 키로 하는 JSON 객체를 넣는다. 값은 기존 개인 연결 키 또는 새로 생성한 32바이트 이상의 난수 문자열이다. 키를 유출했다면 즉시 교체한다. 로컬 서재는 연결 키의 지문과 주소에 묶여 있으므로 키 변경 전 반드시 백업하고 새 브라우저 프로필에서 연결한 뒤 복구한다.

## 업데이트

READBOOK_DB_ID를 최초 생성한 D1 UUID로 지정한 뒤 npm run deploy로 갱신한다. 실수로 다른 사용자의 서버를 덮어쓰지 않도록 계정과 Worker 이름을 먼저 확인한다. 설치 스크립트는 요금제나 R2를 변경하지 않는다.

GitHub Actions에서 배포하려면 .github/workflows/check.yml이 활성화되어 있어야 한다. GitHub 저장소 Actions variables에 READBOOK_DB_ID, CLOUDFLARE_ACCOUNT_ID, READBOOK_DEPLOY=true를 넣고 Actions secret CLOUDFLARE_API_TOKEN에 해당 계정 Workers Scripts 편집 및 D1 편집으로 제한한 배포 토큰을 등록한다. 개인 서재 연결 키는 CI에 넣지 않는다. main 푸시 시 테스트와 개발 APK 빌드를 마친 후 배포한다. Cloudflare 권한이 없는 경우 배포 단계를 끈다. gh-pages는 별도 정적 미리보기다. 같은 GitHub 사용자 사이트끼리 브라우저 저장소를 공유하므로 이 주소에서는 연결 키 입력을 막았다. 테스트 자료만 사용한다.

## 동기화 사양과 제한

- 사용자 설정 중 테마를 동기화하고 펜 전용 여부는 기기별로 둔다. 한 브라우저 프로필은 한 개인 서재에 사용한다. 연결 해제는 기기의 키를 제거한다. 로컬 사본과 서버 자료는 남는다.
- Worker는 READBOOK_KEYS에 등록된 고유 키를 검사하고 서버에서 소유자를 지정한다. 클라이언트는 소유자를 선택할 수 없다. 전송은 HTTPS, 서버는 압축 JSON 보관이다. 종단간 암호화는 제공하지 않는다. 서버 관리자와 해당 기기에 접근 가능한 사람을 신뢰해야 한다.
- 기기에는 마지막으로 합의한 버전이 남는다. D1은 소유자별 버전과 70만 자 단위의 청크를 트랜잭션으로 기록한다. 조건부 쓰기 실패는 다음 연결에서 다시 병합한다. 최신 3개 스냅샷만 남기므로 장기 이력은 별도 백업해야 한다. 삭제한 정보도 과거 스냅샷에는 일시적으로 남는다.
- 전체 서재를 gzip으로 압축하고 Base64로 변환한 뒤 **16 MiB**로 제한한다. 사진이 많을 때 부하가 크며 무료 CPU 한도에 먼저 걸릴 수 있다. 실패 시 로컬을 지우지 않는다. 시범 운영에서 용량을 측정한 뒤 증분 업로드와 별도 객체 저장소를 검토한다.
- 두 기기에서 같은 페이지의 다른 필드를 수정하면 병합한다. 동일 필드 충돌 시 서버 값을 기준으로 두고 로컬 페이지를 [충돌 사본]으로 보관한다. 삭제와 수정이 겹치면 수정본을 [삭제 충돌]로 남긴다. 도서 메타데이터의 동일 필드 충돌은 서버 우선이다. 삭제는 마지막 동기화 시점 이후 바뀌지 않은 사본에 전파된다.
- 기존 버전의 파일 가져오기는 별도의 수동 병합 규칙을 따른다. 연결 전에 백업하고 전체 복원으로 기존 기록을 이전한다. 연결한 뒤에는 삭제도 전파되므로 보관용 백업을 최신 데이터에 덮어쓰지 않는다.

## 무료 사용량과 과금

Cloudflare 공식 문서의 Free 및 Standard 기준. 배포 전 대시보드에서 최신 조건을 재확인한다.

| 서비스 | 무료 범위 | 운영 결정 |
| --- | --- | --- |
| [Workers](https://developers.cloudflare.com/workers/platform/pricing/) · [제한](https://developers.cloudflare.com/workers/platform/limits/) | 동적 요청 10만/일, CPU 10ms/요청, 정적 자산 요청 무료 | 두 기기가 하루 종일 30초마다 조회하면 하루 약 5,760회에 쓰기·재시도 등을 더한다. Free 초과 시 실패 가능. Paid는 월 최소 US$5와 포함량 초과 비용 |
| [D1](https://developers.cloudflare.com/d1/platform/pricing/) · [제한](https://developers.cloudflare.com/d1/platform/limits/) | 하루 읽기 500만 행, 쓰기 10만 행, 총 5GB, DB당 500MB, 행당 2MB | 무료 한도 안에서 운영. 유료 전환 후 포함량 초과 시 읽기·쓰기·저장량에 따라 과금 |
| [R2 Standard](https://developers.cloudflare.com/r2/pricing/) | 월 10GB-month, A 100만 건, B 1천만 건 | 미사용. 활성화 시 초과분은 GB-month당 US$0.015, A 100만 건당 US$4.50, B 100만 건당 US$0.36 |

## 격리 테스트

```sh
npm run build
node cloud/test-env.mjs
npx wrangler d1 execute readbook --local --file cloud/schema.sql
npx wrangler dev --local --port 8787
# 다른 터미널에서
TEST_SYNC=1 npm test
node cloud/deploy.mjs --dry-run
```

로컬 .dev.vars만 사용한다. test-env.mjs는 기존 파일을 덮어쓰지 않는다. 실제 연결 키를 테스트 파일에 넣지 않는다.
