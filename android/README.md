# Galaxy Tab 테스트

Android 8 이상, 최신 Android System WebView와 Google Play 서비스가 있는 태블릿을 권장한다. APK는 Play Store 정식 출시본이 아니다.

1. 본 저장소 Releases에서 Readbook-tablet-test.apk를 받고 SHA-256을 확인한다. 설치를 요청한 앱에만 일시적으로 알 수 없는 앱 설치를 허용하고 설치 후 권한을 해제한다.
2. 앱을 열어 책을 선택한다. 펜 전용이 기본이다. 손 모양으로 종이를 이동하고 펜을 다시 선택한다. 첫 한국어 인식은 네트워크가 연결된 상태에서 진행한다. 모델 다운로드 후 비행기 모드에서 다시 확인한다.
3. 업데이트 전 설정에서 전체 백업을 받는다. 같은 패키지와 서명 키, 더 높은 versionCode로 덮어 설치한다. 앱 삭제와 데이터 초기화는 로컬 기록을 지운다. 다른 서명 경고가 뜨면 설치를 중단하고 백업을 확인한다.

## 빌드

JDK 17, Android SDK 35, Build Tools 35.0.0, Node 24를 사용한다. ANDROID_HOME을 설정한다.

```sh
npm ci --ignore-scripts
npm run build
cd android
./gradlew assembleDebug
```

- 기본 개발 빌드는 io.readbook.reader.development이며 로컬 디버그 서명이다. CI 임시 서명은 실행마다 달라질 수 있으므로 기존 앱의 업데이트용으로 쓰지 않는다.
- 태블릿 테스트 빌드는 io.readbook.reader.test다. 환경 변수 TEST_KEYSTORE(저장소 외부 PKCS12 절대 경로), TEST_KEY_PASSWORD(저장소 및 키 암호), BUILD_NUMBER(증가하는 정수)를 설정해 같은 명령을 실행한다. 별칭은 tablet이며 디버깅을 끈다. 키와 암호는 서로 분리해 안전하게 백업한다. 배포용 키를 CI 테스트에 재사용하지 않는다.
- 정식 배포의 io.readbook.reader는 별도다. assembleRelease로 서명 전 APK만 만들며 Play 배포를 활성화하지 않는다.
- 출력은 android/build/outputs/apk/ 아래다. APK에는 웹 빌드 결과만 복사한다. 개인 키, 서버 연결 키, 로컬 DB와 사용자 사진을 넣지 않는다.

## 실기기 인수 검사

비어 있는 테스트 프로필에서 설치 → 책 표지 촬영 → 비행기 모드에서 20분 필기 → 앱을 완전히 닫고 다시 열기 → Wi-Fi 복구 → PC에서 같은 획·메모·사진 확인 → 교정 → 태블릿에 반영을 점검한다. 손바닥을 먼저 댄 상태와 펜을 먼저 댄 상태에서 점·짧은 획·긴 곡선·필압 변화를 비교한다. 회전, 분할 화면, 키보드, 확대 후 첫 획의 위치도 확인한다. 두 버전의 APK가 준비되면 adb install -r 로 업데이트하고 동일한 서재가 남는지 확인한다. 이 절차는 브라우저 테스트로 대신할 수 없다.
