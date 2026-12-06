# 08. Google Play 배포 (Android 앱)

햄찌법원 Android 앱은 **Capacitor 앱**이다(DEC-048, 2026-11-20). 앱 화면(`mobile/`)과 규칙 판독기(`lib/reader`)·검증된 예시 답변 45건을 앱 안에 넣어, **인터넷이 없어도** 질문을 읽고 절차·확인할 것을 정리한다. 인터넷이 되면 웹과 **같은 API**(`https://hamzzi-courthouse.vercel.app/api/v1`)로 AI 답변·판례 법령 검색·광장·사건 진행·전문 에이전트·자료 첨부·Google 로그인을 쓴다(DEC-049, 1.2.0부터).

처음에는 배포 사이트를 그대로 띄우는 TWA(`twa/`)로 만들었다(2026-11-17, PR #1). TWA 프로젝트는 지우지 않고 남겨 두지만 스토어에는 Capacitor 앱을 올린다. 둘은 같은 패키지 이름을 쓰므로 **둘 중 하나만** 올린다.

> 정책 내용은 2026-11-17에 Google 도움말에서 확인했다. Play 정책은 자주 바뀌므로 제출 직전에 각 절의 출처 링크를 다시 확인한다.
> iOS(App Store)·두 스토어 공통 준비물·진행 번호(P14~P30)는 `docs/reports/2026-11-19_앱_제작_스토어_등록_보고서.md`.

## 1. 방식과 이유

| 방식 | 판단 |
|---|---|
| **Capacitor (앱 화면을 앱 안에 넣음)** — 채택 (DEC-048) | 인터넷 없이 열리고, 규칙 판독기·예시 답변이 기기 안에서 돈다(비용 0). 사용자가 다른 프로젝트(Minimal PT)에서 쓰는 방식이고, 같은 코드로 iOS 앱도 만든다. 웹(Next.js) 전체를 내보내는 것이 아니라, 서버가 필요 없는 앱 전용 화면(`mobile/`)을 따로 만들어 저장소의 순수 규칙(`lib/reader`·`lib/procedure`·`lib/pii`)을 그대로 쓴다 |
| TWA (Bubblewrap, `twa/`) | 처음 방식. 웹을 그대로 띄우므로 웹 배포가 곧 앱 업데이트지만 인터넷이 없으면 열리지 않고, Apple은 웹을 감싼 앱을 받지 않는다(4.2). 남겨 두되 올리지 않는다 |
| 웹 전체를 WebView로 띄우기 | 쓰지 않는다. 쿠키·스트리밍을 따로 맞춰야 하고 오프라인에서 쓸 수 없다 |

**앱 = 앱 안에 묶인 화면·자료 + 웹 서버 API.** 서버 쪽(분석·AI·검색·횟수·예산·DB)은 웹 배포로 바로 바뀌고, 앱 안에 묶인 것(화면·판독 규칙·절차 문안·예시 답변·소개 문안 등)은 새 AAB를 올려야 바뀐다 — 어느 쪽인지는 `pnpm app:changed`가 알려 준다(3.4).

**웹에는 있고 앱에는 아직 없는 것 (2026-12-03 기준)**: 검색 '물어보기' AI 답·법령 쉬운 설명·해외 법령(DEC-074·076), 리서치 거르기·보관함·조문 비교(DEC-075), 리뉴얼(베타) 화면(DEC-077), 내 세션 목록(DEC-056·073), 문서 작성 편집기·AI 대리 작성·내보내기(앱은 작성 요령과 공식 서식 링크), 답변의 '먼저 보는 요약' 스트리밍(DEC-064 — 앱은 완성된 답을 한 번에 받는다), 관리자 모드. 앱의 '소개' 화면은 웹과 같은 문안이라 이 기능들도 적혀 있다.

## 2. 저장소 구성

| 파일 | 역할 |
|---|---|
| `lib/reader/` | 오프라인 판독기 (README에 순서·정확도·하지 않는 것) |
| `mobile/src/` | 앱 화면 (React + Vite). 질문 정리 · 예시 답변 · 앱 정보 |
| `mobile/vite.config.ts` | 앱 화면 빌드 → `mobile/dist/` (`@/` = 저장소 루트) |
| `mobile/capacitor.config.ts` | 앱 이름 "햄찌법원", 패키지 `app.vercel.hamzzi_courthouse.twa`(사용자 확정), `webDir: dist` |
| `mobile/android/` · `mobile/ios/` | Capacitor 8이 만든 네이티브 프로젝트 (minSdk 24, targetSdk 36 / iOS 번들 ID `app.vercel.hamzzi-courthouse`) |
| `mobile/app-version.json` | **앱 버전의 한 곳** (3.3절) |
| `mobile/release.mjs` · `mobile/CHANGELOG.md` | 버전 검사·올리기·빌드 도구(`pnpm app:version`·`app:bump`·`app:sync`·`app:apk`)와 앱 버전 기록 |
| `scripts/make_mobile_assets.py` | 앱 아이콘·시작 화면(햄찌 얼굴, 크림 바탕)을 Android·iOS에 만든다 |
| `twa/store/` | 스토어 등록용 아이콘(512×512)과 그래픽 이미지 초안(1024×500) — Capacitor 앱에도 그대로 쓴다 |
| `twa/` 나머지 · `public/.well-known/assetlinks.json` | 처음 방식(TWA). Capacitor 앱은 assetlinks가 필요 없다 |

`mobile/.gitignore`가 빌드 결과(`dist/`·`out/`)와 **서명 키(`*.jks`·`*.keystore`·`keystore.properties`)를 커밋에서 막는다.** 키와 비밀번호는 저장소·채팅·이슈 어디에도 올리지 않는다.

## 3. 로컬 빌드

필요한 것: Node·pnpm(저장소와 같음), JDK 17 이상(이 컴퓨터는 Temurin 21), Android SDK(`%LOCALAPPDATA%\Android\Sdk`, platform 36). Gradle과 라이브러리는 처음 빌드할 때 자동으로 내려받는다. iOS는 macOS + Xcode가 있어야 빌드된다(보고서 P25).

```bash
pnpm app:apk
```

(`mobile/release.mjs apk`: 앱 화면 빌드(vite) → `cap sync`(Android·iOS에 복사) → 버전 다시 반영·검사 → `mobile/android`에서 `gradlew assembleDebug bundleRelease` → `mobile/out/`에 버전 이름 붙여 복사.)

| 결과물 | 경로 | 쓰임 |
|---|---|---|
| 디버그 APK | `mobile/out/hamzzi-court-app-<버전>-vc<번호>-debug.apk` | 내 폰·에뮬레이터에 직접 설치해 보기(`adb install -r <파일>`). 디버그 키로 서명돼 있어 Play에는 못 올린다 |
| 릴리스 AAB(서명 전) | `mobile/out/hamzzi-court-app-<버전>-vc<번호>-unsigned.aab` | 아래 업로드 키로 서명한 뒤 Play Console에 올린다 |

화면만 빠르게 보려면 `pnpm app:dev`(http://localhost:5190, 브라우저)로 연다.

### 3.1 업로드 키 만들기 (사용자가 직접, 한 번)

```bash
keytool -genkeypair -v -keystore mobile/upload-keystore.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
```

- 비밀번호는 keytool이 물어볼 때 직접 입력한다. `mobile/upload-keystore.jks`는 `mobile/.gitignore`에 걸려 커밋되지 않는다. (TWA 때 이미 `twa/upload-keystore.jks`를 만들었다면 그 파일을 그대로 써도 된다 — 업로드 키는 앱마다 하나면 된다.)
- 키 파일과 비밀번호를 **저장소 밖 두 곳 이상에 백업**한다(비밀번호 관리자 등). 잃어버리면 Play Console에서 업로드 키 재설정을 요청해야 한다.
- 업로드 키 지문(SHA-256) 보기: `keytool -list -v -keystore mobile/upload-keystore.jks -alias upload`

### 3.2 업로드용 AAB 서명

**자동(권장)**: `mobile/keystore.properties.example`을 `mobile/keystore.properties`로 복사해 비밀번호를 채우면 `pnpm app:apk`가 업로드 키로 서명한 `…-upload.aab`를 바로 만든다(`android/app/build.gradle`의 `signingConfigs.upload`). 이 파일과 키는 `mobile/.gitignore`가 커밋을 막는다.

**손으로**: 파일이 없으면 `…-unsigned.aab`가 나온다. 그때는

```bash
jarsigner -keystore mobile/upload-keystore.jks mobile/out/hamzzi-court-app-1.2.0-vc3-unsigned.aab upload
```

서명한 파일 이름에서 `-unsigned`를 지워 두면 헷갈리지 않는다.

### 3.3 업데이트와 버전 관리

**먼저 판단: 앱을 다시 올려야 하나?**

| 바뀐 것 | 할 일 | 앱 버전 |
|---|---|---|
| 서버 쪽(API 라우트·AI 지시문·검색·횟수·예산·DB) | main 푸시 → Vercel 배포. 앱의 온라인 기능에 바로 반영된다 | 그대로 |
| 앱에 묶이는 파일(`pnpm app:changed`가 고르는 것: `mobile/src`·`lib/reader`·`lib/procedure`·`lib/pii`·`lib/demo/examples.json`·`lib/about`·`lib/guide`·`lib/assistants` 아카이브·`lib/matters/presets.json`·`lib/ai/models.ts` 등) | 아래 순서로 새 AAB를 만들어 올린다 | 올림 |
| 앱 이름·아이콘·시작 화면, minSdk/targetSdk, Play 정책 대응(예: 매년 targetSdk 상향) | 아래 순서 | 올림 |

**버전 규칙** — 기준은 `mobile/app-version.json` 한 곳이다.
- `versionCode`(정수, Play·App Store가 보는 번호): 올릴 때마다 **1씩 증가**. 한 번 올린 번호는 (테스트 트랙에서 지웠어도) 다시 쓸 수 없다. TWA 첫 빌드가 1을 썼으므로 Capacitor 앱은 2부터다.
- `versionName`(보이는 이름, `x.y.z`): `patch` = 문구·낱말·아이콘 같은 작은 수정, `minor` = 화면·기능 추가, `major` = 구조 변경.
- `android/app/build.gradle`(versionCode·versionName), `ios/App/App.xcodeproj/project.pbxproj`(CURRENT_PROJECT_VERSION·MARKETING_VERSION·번들 ID), `mobile/package.json`은 스크립트가 맞춰 준다. 손으로 따로 고치지 않는다.

**순서**

```bash
pnpm app:version
```
1. 현재 버전과 Android·iOS 프로젝트가 같은지 본다.
```bash
pnpm app:bump patch "판독 낱말 보강"
```
2. 버전을 올린다. 세 곳이 같이 바뀌고 `mobile/CHANGELOG.md` 맨 위에 기록이 생긴다.
```bash
pnpm app:apk
```
3. 빌드한다. 버전이 어긋나면 멈춘다. 결과는 `mobile/out/`에 버전 이름이 붙어 복사된다(`out/`은 커밋 안 됨).
4. 디버그 APK를 기기에 설치해 **비행기 모드에서도** 열리고 판독되는지 본다.
5. 3.2대로 AAB에 서명하고 Play Console(내부 테스트 → 위 트랙)에 올린다. **출시 노트**에 CHANGELOG 내용을 적는다.
6. 올린 뒤 커밋하고 태그를 단다: `git tag app-v1.1.1` (태그 = 스토어에 올라간 버전 기록).

판독 규칙을 고쳤다면 3번 전에 `pnpm reader:score`(무료 로컬 채점)로 정확도가 떨어지지 않았는지 본다(`lib/reader/README.md`).

아이콘 그림을 바꾸려면 `python -X utf8 scripts/make_app_icons.py`(웹·스토어 아이콘) 뒤 `python -X utf8 scripts/make_mobile_assets.py`(앱 아이콘·시작 화면)를 실행한다. `npx cap add`로 네이티브 프로젝트를 새로 만든 뒤에도 다시 실행한다.

**네이티브 플러그인**(`@capacitor/app`·`browser`·`keyboard`)은 루트 `package.json`에 설치하고 **`mobile/package.json`의 `dependencies`에도 같은 버전으로 적는다** — Capacitor CLI는 앱 폴더의 package.json만 보고 플러그인을 등록한다. 빠지면 `cap sync`가 "Found 0 Capacitor plugins"를 내고, 앱에서 뒤로 가기 키·Google 로그인 돌아오기가 "plugin is not implemented"로 멈춘다(2026-12-03 실제로 겪음). `pnpm app:apk` 출력에서 "Found 3 Capacitor plugins"를 확인한다.

### 3.4 웹 배포(main 푸시)와 앱 업데이트

웹을 빌드·커밋·푸시하면 Vercel이 웹을 배포한다. 앱은 그 서버를 부르므로 **서버 쪽 변경은 앱에도 바로 적용되고, 앱에 묶인 파일이 바뀐 경우에만 새 앱을 올린다.**

| 단계 | 하는 일 | 도구 |
|---|---|---|
| ① 판단 | 마지막 앱 출시(`app-v*` 태그) 뒤 바뀐 파일 중 앱에 묶이는 것을 뽑는다. 없으면 웹 배포로 끝 | `pnpm app:changed` (main 푸시마다 GitHub Actions `App` 작업 요약에도 적힌다) |
| ② 버전·빌드 | `pnpm app:bump patch "내용"` → `pnpm app:apk` → 디버그 APK로 기기 확인 | 3.3 |
| ③ 올리기 | `git tag app-v1.2.1 && git push origin app-v1.2.1` → Actions `App`이 APK·AAB를 산출물로 만들고, 비밀값이 있으면 서명한 AAB를 Play **내부 테스트에 초안**으로 올린다. 출시 버튼은 사람이 Play Console에서 누른다 | `.github/workflows/app.yml` |
| ④ 안내 | Play에 올라간 뒤 `public/app-status.json`의 `latestVersionCode`·`latestVersionName`을 올려 웹을 배포하면, 옛 앱에 "새 버전이 있어요"가 뜬다 | `mobile/src/update.ts` |

**API를 바꿀 때 지킬 것** — 사용자 기기에는 옛 앱이 오래 남는다.
- 응답 필드는 **더하기만** 하고 지우거나 이름·형식을 바꾸지 않는다. 요청에 새 필수 값을 넣지 않는다(선택 값으로).
- 꼭 깨야 하면: 새 앱을 먼저 올려 출시 → 그 versionCode로 `public/app-status.json`의 `minVersionCode`를 올려 웹 배포(옛 앱에 "업데이트가 필요해요") → 그 뒤에 서버를 바꾼다.
- `/app-login`·`/auth/app-session`처럼 앱이 부르는 경로가 새로 생기면 **웹 배포가 앱 출시보다 먼저**다. 1.2.0의 Google 로그인은 이 브랜치가 main에 병합·배포돼야 동작한다.

**GitHub 비밀값** (Settings → Secrets → Actions, 사용자가 직접): `ANDROID_KEYSTORE_BASE64`(업로드 키 파일을 base64로), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_PASSWORD`, `PLAY_SERVICE_ACCOUNT_JSON`(Play Console → 설정 → API 액세스에서 만든 서비스 계정 키, '출시 관리' 권한). 없으면 Actions는 서명 전 AAB만 만든다. 첫 AAB는 Play Console에 **손으로** 올려야 API 업로드가 열린다.

**하지 않는 것**: 앱 화면을 원격으로 바꿔 끼우는 OTA(라이브 업데이트)는 쓰지 않는다 — 심사받은 앱과 다른 화면이 돌게 되고 서버·서명 관리가 늘어난다. 묶인 자료(예시 답변 등)를 서버에서 받아 오게 바꾸는 것은 필요해지면 따로 검토한다.

## 4. Play Console 개발자 계정 (사용자가 직접)

- 등록비 **미화 25달러, 한 번만** 낸다. 개인 계정은 **법적 이름과 같은 정부 발급 신분증·신용카드**로 본인 확인을 할 수 있고, 게시 전에 **Play Console 모바일 앱으로 Android 기기 접근을 확인**해야 한다. ([Play Console 가입 도움말](https://support.google.com/googleplay/android-developer/answer/6112435?hl=en))
- 개인 계정 이름·주소 일부가 스토어에 개발자 정보로 공개될 수 있다. 공개하고 싶지 않으면 조직 계정(사업자 정보 필요)을 검토한다.

## 5. 앱 만들기 · 앱 서명

1. Play Console → **앱 만들기**: 기본 언어 한국어, 앱 이름 "햄찌법원", 앱(게임 아님), 무료.
2. **Play App Signing**을 쓴다(새 앱은 기본). Google이 실제 배포용 **앱 서명 키**를 보관하고, 우리는 3.1의 **업로드 키**로 서명한 AAB만 올린다.
3. 첫 AAB를 내부 테스트 트랙에 올린다.

Capacitor 앱은 웹 사이트를 띄우지 않으므로 **사이트 연결(Digital Asset Links)이 필요 없다.** `public/.well-known/assetlinks.json`의 지문을 채울 일(이전 P16)은 없어졌다. 파일은 그대로 두어도 해가 없다.

## 6. 스토어 등록 정보

| 항목 | 내용 (초안) |
|---|---|
| 앱 이름 (30자) | 햄찌법원 (이름의 '법원' 때문에 정부 앱으로 오해받을 수 있어 "햄찌법원 - 무료 법률 상담"도 검토) |
| 간단한 설명 (80자) | 법령·판례를 찾아 근거와 함께 답하는 무료 AI 법률 상담 · 인터넷 없이도 절차 정리 |
| 앱 아이콘 | `twa/store/play-icon-512.png` (512×512 PNG) |
| 그래픽 이미지 | `twa/store/feature-graphic-1024x500.png` (초안, 바꿔도 됨) |
| 휴대전화 스크린샷 | 2~8장 — 기기·에뮬레이터에서 캡처(법정 홈, 예시 답변, 판례·법령, 절차·서식, 광장, 전문 에이전트). 2026-12-03 에뮬레이터 화면이 `My_Claude_Projetcs/hz_temp/w-*.png`에 있다(초안용). 개인정보가 보이지 않는 질문·가상 사건으로 찍는다 |
| 카테고리 | 도서/참고자료 또는 교육 (선택) |
| 연락처 이메일 | 사용자가 정한다(공개됨) |
| 개인정보처리방침 URL | `https://hamzzi-courthouse.vercel.app/privacy` |
| 계정 삭제 URL (데이터 보안 섹션) | `https://hamzzi-courthouse.vercel.app/privacy#delete` |

자세한 설명 초안 (단정 표현·승률 표현 없이, CLAUDE.md 절대 규칙 2):

```
햄찌법원은 일상에서 겪는 법률 문제를 문장으로 적으면, 법제처의 법령·판례를 먼저 찾아 근거와 함께 정리해 주는 무료 법률 상담 앱이에요. 요금·구독·광고가 없어요.

· AI 답변: 질문에서 이름·연락처를 가린 뒤 법령·판례를 찾아 답해요. 답변 단계(Light·Pro·Pro Max)와 여러 쟁점을 깊게 보는 DeepSearch를 고를 수 있어요.
· 판례·법령 찾기: 법제처 국가법령정보센터의 판례·법령·해석례·자치법규·행정규칙을 바로 찾아요.
· 절차와 서식: 분야를 고르면 보통 거치는 절차 순서와 준비할 것, 공식 기관 서식을 보여 드려요.
· 사건 진행: 로그인하면 내 사건의 자료·사실 흐름·쟁점을 한곳에 정리해요.
· 자료 붙이기: 대화 캡처·계약서·영수증 사진을 읽어 질문과 함께 정리해요(동의한 경우에만).
· 인터넷 없이도: 규칙 판독과 미리 확인해 둔 예시 답변은 기기 안에서 열려요.

꼭 알아 두세요
· AI가 만든 정보예요. 결과를 예측하거나 누가 옳은지 판단하지 않아요. 중요한 결정은 변호사 등 전문가와 확인하세요.
· 햄찌법원은 정부·법원·법제처와 관련이 없는 개인 서비스예요.
· 법령·판례 출처: 법제처 국가법령정보센터 (https://www.law.go.kr), 국가법령정보 공동활용 Open API (https://open.law.go.kr)
```

## 7. 앱 콘텐츠 (정책 신고)

### 7.1 개인정보처리방침
- URL은 `/privacy`. Play는 방침에 **개발자 정보와 개인정보 문의처**가 있기를 요구한다. 지금 방침 5절은 "정식 출시 전에 적을 예정"이므로 **제출 전에 책임자·연락처를 채운다**(사용자 결정·법무 검토 항목 — 코드에서 임의로 채우지 않는다).
- 4절의 "계정 정보의 보관 기간과 처리 기한은 법무 검토 후 정해요"도 제출 전에 정한다(OQ-DM-03).

### 7.2 데이터 보안 섹션 (1.2.0 기준 제안 — 제출 전 법무 확인)
근거: 웹 `/privacy`, `docs/DATA_MODEL.md`, `mobile/src/api.ts`. 1.2.0부터 앱이 서버 API를 부르므로 1.1.0의 "수집하지 않음"은 더는 맞지 않는다.

| Play 데이터 유형 | 수집 | 공유 | 목적 | 근거 |
|---|---|---|---|---|
| 개인 정보 · 이름, 이메일 주소, 사용자 ID | 예 (선택 — Google 로그인 때만) | 아니요 | 계정 관리 | Supabase Auth가 Google 계정 식별값·이메일·이름·프로필 사진 주소를 저장 |
| 앱 활동 · 기타 사용자 생성 콘텐츠 | 예 | 아니요 | 앱 기능 | 질문은 가린 문장만 30일 보관, 광장 글·댓글(가린 본문), 사건 진행 자료(로그인, DEC-053) |
| 앱 활동 · 앱 상호작용 | 예 | 아니요 | 앱 기능·사기 방지 | 하루 질문 횟수(익명 세션·IP 해시), 답변 의견 |
| 사진 및 동영상 · 사진 / 파일 및 문서 | 예 (선택, **일시적 처리**) | 아니요 | 앱 기능 | 자료 첨부·서류 분석은 동의한 요청에서만 판독 1회에 보내고 저장하지 않는다(F-015·F-017) |
| 기기 또는 기타 ID | 예 | 아니요 | 앱 기능·사기 방지 | 익명 세션 쿠키(`hz_anon`) |
| 위치·연락처·금융 정보·건강(별도 항목) | 아니요 | — | — | 받지 않는다. 사용자가 글에 건강·범죄경력을 적을 수 있어 민감정보 동의 절차를 둔다 — 신고 항목에 넣을지 법무 확인 |

- **법무 확인할 두 곳**(legal-reviewer 2026-12-03): ① 위치를 "아니요"로 적었지만 하루 횟수 때문에 IP 해시를 저장한다 — Play가 IP에서 나온 대략 위치를 위치 항목으로 보는지 확인한다. ② "질문은 가린 문장만 30일 보관"은 `/privacy` 4절과 맞지만, 로그인 사용자의 '기록 남기기'(DEC-039, `inquiries.saved`) 보관 기간은 방침에 따로 적혀 있지 않다 — 방침과 표를 맞춘 뒤 신고한다.
- **공유**: 처리 위탁(Vercel·Supabase·Anthropic·Resend)은 Play 정의상 '서비스 제공업체에 전송'이라 공유가 아니다. 광고·분석 SDK 없음.
- **전송 중 암호화**: 예(HTTPS만, `allowMixedContent: false`).
- **삭제 요청**: 예 — 앱 '내 정보 → 내 기록 삭제'(로그인하면 계정 기록 삭제 요청), 웹 `/privacy#delete`. Google 로그인으로 계정을 만들 수 있으므로 **앱 안과 웹 양쪽에 계정 삭제 요청 경로가 있어야 한다**([계정 삭제 요건](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en)). 지금 계정 기록은 '요청 접수 → 운영자 처리'라, 처리 기한과 "계정 자체를 지우는지"를 방침에 분명히 적어야 한다(사용자 결정).

### 7.3 그 밖의 신고
- **광고**: 없음.
- **앱 액세스**: 로그인 없이 대부분 쓸 수 있다(하루 질문 10회). 사건 진행·광장 씨앗은 Google 로그인이 필요하다. 심사 안내 칸에 "로그인 없이 질문·예시 답변·판례 검색·절차 안내를 쓸 수 있음. 사건 진행은 로그인 기능이며 로그인 전에는 '가상 사건으로 둘러보기'로 같은 화면을 볼 수 있음"이라고 적는다. 심사용 계정이 필요하다고 하면 사용자가 테스트용 Google 계정을 따로 만든다.
- **타겟층**: 만 18세 이상만 선택한다(어린이 대상이 아님 → 가족 정책 대상 아님).
- **콘텐츠 등급**: IARC 설문 작성. 카테고리는 참고·뉴스·교육. **사용자끼리 소통(광장 글·댓글)이 있다**고 답한다 — 광장은 개인정보를 가리고 글 신고 기능이 있다. 절차 안내에 범죄 피해(성범죄·가정폭력 등) 신고 절차가 글로 나오므로 설문에서 묻는다면 그대로 답한다.
- **정부 정보 앱 요건**: 정부와 관련 없는 앱이 정부 정보를 전하면 **설명·스토어 페이지에 정보 출처를 보이게 적고, 정부를 대표하지 않음을 분명히** 해야 한다. 6절 설명 초안에 둘 다 넣었다. ([정부 정보 앱 요건](https://support.google.com/googleplay/android-developer/answer/9514050?hl=en))
- **생성형 AI 콘텐츠 정책**: 1.2.0부터 앱이 AI 답변을 만든다(Claude, 서버 경유). 요건대로 ① AI 답변마다 `AI_NOTICE`를 보이고 ② **앱 안에서 AI 답변의 문제를 알릴 수 있다** — 일반 답변·전문 에이전트 답변 아래 '도움이 됐나요? · 아니요 · 문제 알리기'(웹과 같은 `POST /results/{id}/feedback`) ③ 법률 무관 요청·반복 남용은 서버가 막는다(DEC-072). ([AI 생성 콘텐츠 정책](https://support.google.com/googleplay/android-developer/answer/14094294?hl=en))
- **사용자 제작 콘텐츠(UGC) 정책**: 광장에 글 신고(`/community/posts/{id}/report`)와 운영자 숨김이 있다. 이용약관에 금지 콘텐츠가 적혀 있는지 제출 전에 확인한다.

## 8. 법률 정보 앱 주의점

- 판독 결과에는 `READER_NOTICE`("규칙으로 정리한 안내 · AI 생성 아님"), AI 답변·예시 답변에는 `AI_NOTICE`("AI 생성 · 무료 법률 상담")가 붙는다. **스토어 설명·스크린샷 문구에도 같은 원칙**을 지킨다.
- 스토어 문구·스크린샷에 "반드시", "무조건", "100%", 승소·처벌 가능성, 승률 같은 표현을 쓰지 않는다(CLAUDE.md 절대 규칙 2).
- 전면 무료(DEC-055) — 스토어에 과금·구독·광고·인앱 결제를 적지 않고 '무료' 앱으로 등록한다. 변호사 연결은 폐기됐다(DEC-058).
- 아이콘·그래픽에 법원·정부 상징(태극 문양, 법원 로고 등)을 넣지 않는다(정부 사칭 오해 방지).

## 9. 신규 개인 계정의 비공개 테스트 요건

**2023-11-13 이후 만든 개인 개발자 계정**은 프로덕션 출시 신청 전에 **테스터 12명 이상이 14일 이상 연속으로 참여(옵트인)한 비공개 테스트**를 거쳐야 한다. 조직 계정과 그 전에 만든 개인 계정은 해당하지 않는다. ([앱 테스트 요건 도움말](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en))

- 중간에 옵트아웃했다가 다시 들어온 테스터는 다시 14일을 채워야 한다.
- 테스터는 Google 계정 이메일 목록이나 Google 그룹으로 초대하고, 초대 링크로 옵트인한 뒤 Play에서 앱을 설치한다.
- 14일 동안 테스터가 실제로 앱을 써 보고 의견을 남기게 한다. 프로덕션 신청 때 테스트 내용을 묻는 질문에 답해야 한다.
- 테스터의 AI 질문도 하루 횟수·주간 예산($80)을 쓴다. 테스트 기간에 예산이 모자라면 무료 모드로 바뀐다(정상 동작).

## 10. 출시 순서

0. **웹 먼저** — 앱 1.2.0이 부르는 `/app-login`·`/auth/app-session`·`/app-status.json`이 있는 이 브랜치를 main에 병합해 Vercel 배포를 마친다(3.4).
1. **내부 테스트** — 서명한 AAB를 올리고 나(와 소수)만 설치. Google 로그인(바깥 브라우저 → 앱으로 돌아옴)·AI 질문 1건·사진 첨부·광장 글쓰기·내 기록 삭제를 실제 기기에서 확인하고, **비행기 모드**에서 규칙 판독·예시 답변이 열리는지 본다. AI 질문은 과금되므로 한두 건만 한다(절대 규칙 8).
2. **비공개 테스트** — 테스터 12명 이상, 14일 이상 연속(9절). 이 기간에 7절 신고·6절 등록 정보를 모두 채운다. 테스터가 "분야를 잘못 읽었다"고 한 질문은 직접 다시 쓴 문장으로 `lib/reader/dev-cases.ts`에 더해 고친다(원문은 저장소에 올리지 않는다).
3. **프로덕션 액세스 신청** — Play Console 대시보드에서 신청하고 질문지에 답한다. 심사를 기다린다.
4. **프로덕션 출시** — 단계적 출시(예: 일부 비율부터)로 시작할 수 있다. 출시 뒤 `git tag app-v1.2.0`, `public/app-status.json`의 latest를 맞춘다.

## 11. 사용자가 직접 할 일 체크리스트

- [ ] 이 브랜치(앱 로그인·업데이트 안내 포함)를 main에 병합해 웹 배포 (10절 0번)
- [ ] Play Console 개발자 계정 등록(25달러, 신분증·카드 본인 확인, Android 기기 확인)
- [ ] 업로드 키 만들기(3.1) + 저장소 밖 백업 + `mobile/keystore.properties` 채우기(3.2)
- [ ] `pnpm app:apk`로 `…-upload.aab` 만들기 → 디버그 APK를 내 폰에 설치해 보기(비행기 모드 포함)
- [ ] 내부 테스트에 AAB 업로드(첫 업로드는 손으로)
- [ ] 개인정보처리방침에 책임자·연락처, 계정 기록 삭제 처리 기한 추가(7.1·7.2)
- [ ] 데이터 보안(7.2 표)·콘텐츠 등급·타겟층·광고·앱 액세스 신고(7.3) — 법무 확인
- [ ] 스크린샷 2~8장, 연락처 이메일, 카테고리, 설명 확정(6절)
- [ ] (선택) GitHub 비밀값 4개 등록 → 태그로 자동 빌드·내부 테스트 초안 업로드(3.4)
- [ ] 테스터 12명 모집 → 14일 연속 비공개 테스트(9절) → 프로덕션 신청
