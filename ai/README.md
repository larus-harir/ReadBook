# ReadBook 0.5 손글씨 변환

## 어떤 방식을 쓸까

| 방식 | 입력과 처리 위치 | 적합한 경우 |
| --- | --- | --- |
| 기본 변환 | 필기 획을 Android에서 Google ML Kit 한국어 모델로 인식 | 평소 필기, 비공개 자료, 오프라인 사용. 모델 첫 다운로드는 인터넷 필요 |
| AI 정밀 변환 | 선택 범위의 펜 획을 흰 바탕에 그린 이미지와 선택적 기본 변환 결과를 개인 Cloudflare Worker를 통해 OpenAI에 전송 | 기본 변환에서 읽지 못한 문구를 다른 방식으로 판독하고 사용자가 대조할 때. 인터넷과 사용자 소유 API 계정 필요 |

AI의 한국어 인식 우위는 검증하지 않았다. 두 방식 모두 사람이 원본과 대조해야 한다. 사진 OCR, 교정·요약·비평, 전체 서재 전송은 이번 범위에서 제외했다.

## 사용 흐름

1. 노트에서 **텍스트 변환**을 누른다. 일부만 옮길 때는 먼저 **영역 선택**으로 사각형을 그린다. 형광펜과 삽입 사진을 제외한다. 선택 영역 밖으로 이어진 획은 경계에서 자른다.
2. **기본 변환**은 펜 획을 줄별로 정규화하고 유효한 시간과 간격을 반영한다. 일반 필기 순서를 유지하고 줄마다 직전 결과의 끝 20자를 참고한다. 긴 직선과 큰 도형은 휴리스틱으로 걸러내므로 제외 안내가 나오면 원본과 대조한다. 여백이 다른 두 단, 기울어진 줄, 뒤늦게 보충한 글자와 긴 밑줄은 잘못 묶일 수 있다.
3. 기존 글이 비어 있고 모든 줄의 단일 후보가 분명하게 반환되면 기본 결과를 바로 편집할 수 있다. 그 외에는 원본과 결과를 비교한다. 다른 후보가 있다면 먼저 후보를 고른 뒤 직접 교정한다. 첫 후보로 읽은 다음 줄은 이전 줄 후보를 바꿔도 자동으로 다시 인식하지 않는다.
4. **AI 정밀 변환 → 전송 전 확인**에서 실제 전송할 이미지를 살펴본다. **기본 변환 결과도 포함**을 눌렀을 때만 동일 범위의 기기 판독문이 함께 전송된다. 기기 인식이 실패해도 이미지 단독 전송이 가능하다.
5. **동의하고 전송**을 누른 후 결과의 [판독 불가] 구간과 인명, 인용 부호, 부정 표현을 확인한다. 원본을 눌러 확대할 수 있다. **옮긴 글에 저장**, **끝에 추가**, 확인을 거친 **전체 교체** 중 필요한 동작을 선택한다. 결과를 닫으면 적용하지 않은 초안은 사라진다. 전체 교체는 기존 글을 바꾸므로 필요한 교정본은 먼저 별도 백업한다. 공백·줄바꿈을 정규화해 같은 내용의 재추가를 막지만 표현이 다른 중복까지 자동 판단하지 않는다.

## 선택 사항 · 개인 중계 서버 연결

기본 변환은 아래 절차가 필요 없다. AI를 사용할 경우에만 본인 소유 계정에서 진행한다. 이 Worker는 기존 서재 동기화 API와 독립적이다. D1, R2, 서재 로그인, 동기화 배포를 요구하지 않는다.

1. [OpenAI API 키 관리](https://platform.openai.com/api-keys)에서 별도 프로젝트의 키를 준비한다. 가능하면 Responses API 호출 권한만 부여하고 [API 사용량](https://platform.openai.com/usage)과 예산 알림을 확인한다. ChatGPT 구독과 API 결제는 별도다. 비용 조건을 확인한 후에만 진행한다.
2. Node 24 환경에서 저장소 루트로 이동한다. Cloudflare 계정의 workers.dev 하위 도메인을 활성화한다. 기존에 같은 이름의 Worker가 있으면 `ai/wrangler.jsonc`의 name을 겹치지 않게 변경한다. Free 플랜의 SQLite 기반 Durable Objects를 사용한다. 유료 전환 안내가 나오면 중단하고 조건을 확인한다.

```sh
npm ci --ignore-scripts
npx wrangler login
npx wrangler deploy --config ai/wrangler.jsonc
npx wrangler secret put OPENAI_API_KEY --config ai/wrangler.jsonc
```

3. 마지막 명령의 비밀값 입력란에 API 키를 넣는다. 다음 명령으로 **별도 접속 코드**를 만든다. 화면이 공유되지 않는 개인 환경에서 실행하고 출력된 64자리 소문자 16진수 값을 안전하게 보관한다.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
npx wrangler secret put ACCESS_TOKEN --config ai/wrangler.jsonc
```

4. 두 번째 비밀값 입력란에 접속 코드를 넣는다. 둘 중 하나라도 없으면 요청을 거절한다. 앱에서 **텍스트 변환 → AI 정밀 변환 → 연결 설정**을 열고 배포 결과의 `https://이름.계정.workers.dev`와 **접속 코드**를 입력한다. 경로나 쿼리는 넣지 않는다. 저장할 때는 형식만 확인하며 첫 전송 때 서버가 인증한다.
5. 개인 내용이 없는 짧은 문장으로 먼저 시험한다. 설정을 지우려면 **연결 해제**를 선택한다. 기기 분실이나 코드 노출 시 서버의 ACCESS_TOKEN도 교체한다. API 키는 앱, README, GitHub, 명령행 인자, 대화창에 붙여넣지 않는다.

## 보안과 한도

- Worker는 단일 개인용 접속 코드로 인증한다. 코드를 가진 사람은 누구나 호출할 수 있다. 앱은 Android Keystore의 AES-GCM 키로 접속 코드를 암호화하고 서버 주소에 묶는다. WebView에는 접속 코드를 전달하지 않는다. 설정은 HTTPS workers.dev 주소만 허용하고 리디렉션을 따라가지 않는다.
- 전송 대상은 미리 본 필기 이미지와 선택한 참고문이다. 책 제목, 저자, 메모, 사진, 기존 옮긴 글, 파일 백업은 별도로 보내지 않는다. 이미지에 직접 적힌 개인정보도 외부에 전달되므로 전송 전 가려야 할 부분이 없는지 확인한다.
- Worker는 모델과 지시문을 서버에서 지정한다. OpenAI Responses 요청에 `store:false`를 지정하고 요청·응답 본문을 기록하지 않는다. 반환 응답은 `no-store`로 처리한다. 서비스 제공자의 보안·남용 방지 목적 보존까지 없어진다는 뜻은 아니다. [OpenAI 데이터 처리 정책](https://developers.openai.com/api/docs/guides/your-data)을 확인한다. 민감한 필기에는 기본 변환을 권장한다.
- Worker는 UTC 날짜, 요청 수, 마지막 예약 시각만 저장한다. 기본 일 10건, 요청 간 5초, UTC 자정 초기화다. 승인 후 응답이 실패하거나 시간 초과돼도 한도에서 차감한다. 자동 재시도는 없다. 요청 최대 1,850,000바이트, PNG 데이터 URL 최대 1,800,000자, 한 변 1,800픽셀 및 총 250만 픽셀, 참고문 3,000자, 출력 3,000토큰이다. 긴 페이지가 잘리면 응답을 폐기한다. 영역을 나눠 요청한다.
- 한도는 `ai/wrangler.jsonc`의 DAILY_LIMIT(1~100) 변경 후 해당 설정으로 재배포한다. 횟수 제한은 달러 단위 지출 상한과 다르다. 처리가 완료되면 앱에서 해당 요청의 입력·출력 토큰과 남은 요청 수를 확인할 수 있다.

## 모델 선정과 비용

이미지와 선택적 참고문을 한 요청에 담을 수 있는 OpenAI Responses API와 `gpt-5.4-mini`를 기본으로 했다. [공식 모델 메타데이터](https://github.com/openai/codex/blob/755880ef9c99bf2b3dbdaea7feb4c19f567b63a7/codex-rs/models-manager/models.json)에서 이미지·텍스트 지원을 확인했고 [공식 OpenAPI 명세](https://github.com/openai/openai-openapi/blob/62d7cac5fbb5ed2cc44ebe113812ed4b490a18a4/openapi.yaml)와 [공식 SDK의 이미지 예제](https://github.com/openai/openai-python/tree/feea9da036222246eecef6fcdd8778c57734be6b#vision)로 요청 방식을 검토했다. [Gemini 공식 SDK](https://github.com/googleapis/js-genai/blob/main/src/types.ts)도 이미지 입력을 지원하지만 공급자별 품질·비용 비교 자료가 없어 이중 연동은 보류했다. 다른 공급자를 쓰려면 Worker의 요청 생성과 응답 해석을 바꾸고 앱의 전송 동의 문구도 함께 수정해야 한다.

- ML Kit의 기기 인식은 유료 AI 호출을 발생시키지 않는다. 개인 사용량이 [Cloudflare Workers](https://developers.cloudflare.com/workers/platform/pricing/)와 [Durable Objects 무료 한도](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/durable-objects/platform/pricing.mdx) 안이라면 서버 예상 비용은 0달러다. 한도 초과 시 Free 플랜에서는 요청이 실패할 수 있다.
- API 비용은 입력 토큰 × 입력 단가 + 출력 토큰 × 출력 단가다. **시산용 가정**으로 100만 토큰당 입력 0.75달러, 출력 4.50달러에 입력 2,000토큰, 출력 500토큰이면 1회 0.00375달러, 월 300회 1.125달러다. 이미지·추론 토큰과 실제 단가에 따라 달라진다. 가격표에 직접 접근할 수 없어 현재 요금으로 확정하지 않았다. [공식 가격표](https://openai.com/api/pricing/)에서 다시 확인한다.

## 비교 검사

[Google 공식 샘플](https://github.com/googlesamples/mlkit/tree/master/android/digitalink)과 설치된 Android Digital Ink 18.1.0 API를 확인했다. [Android 13에서 실행한 합성 비교](https://github.com/larus-harir/ReadBook/actions/runs/52073061302)는 같은 모델에 기존 전체 획과 새 줄별 입력을 넣는다. 5건, 줄바꿈 포함 15자 중 기존 방식은 3건 일치 및 CER 26.7%, 새 방식은 5건 일치 및 CER 0%였다. 실제 필체나 장문 품질을 추정할 표본은 아니다. 제공된 사용자 필기와 실서비스 API 키가 없어 실제 필체 및 AI CER은 미측정이다.

```sh
npm run check
node --test ai/worker.test.mjs
npx wrangler deploy --dry-run --config ai/wrangler.jsonc
node ai/cer.mjs /private/path/results.json
```

마지막 명령은 저장소 밖에 보관한 JSON 배열에서 항목별 정답 `reference`와 선택적 비교값 `old`, `basic`, `ai`, 밀리초 단위 `msOld`, `msBasic`, `msAi`를 읽는다. 한국어 NFC 정규화 후 공백과 줄바꿈을 포함해 치환·삭제·삽입 수의 합을 정답 문자 수로 나눈다. 미측정 방식의 필드는 생략한다. 빈 문자열은 누락으로 센다. 사용자 필기와 정답 파일을 공개 저장소나 Actions에 올리지 않는다.
