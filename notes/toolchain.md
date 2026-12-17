# 도구 점검 — 2026-12-18 KST

환경: CompanyMac · macOS 27.0.1 (26A434) · Apple Silicon arm64. 범위: 도구 설치·검증과 README 한 줄. 게임 코드 없음.

## 1. WebStorm — 설치 및 익명 체험 활성

- JetBrains 최신 정식 릴리스 API `products/releases?code=WS&latest=true&type=release`가 2026.3.2 / 263.9005.87을 반환했다. 공식 Apple Silicon DMG `WebStorm-2026.3.2-aarch64.dmg`에서 설치했다.
- `shasum -a 256 WebStorm.dmg`: `93a2fc5762bbcdac839e83ef9bd5fd7d7a21d3ee203dccea6576509c6bbdbcb2`로 공급사 SHA-256과 일치. `codesign --verify --deep --strict /Applications/WebStorm.app` 성공. `spctl --assess --type execute -v /Applications/WebStorm.app`: `accepted`, `source=Notarized Developer ID`.
- 설치판의 상태 표시줄에서 `Trial`을 확인했다. 새 사용자 익명 체험의 기간은 [공식 문서](https://www.jetbrains.com/help/webstorm/register.html)상 30일이다. 카드 입력, 계정 로그인, 유료 전환은 하지 않았다. IDE 사용자 계약만 동의했고, 선택형 사용 통계는 `Don't Send`로 두었다.
- IDE 로그: `~/Library/Logs/JetBrains/WebStorm2026.3/idea.log`.

## 2. 프로젝트 — 로컬 Git 및 IDE 설정

- `git init` 후 `open -g -a /Applications/WebStorm.app ~/project/games/g004-cloud9-booth`로 열었다. IDE에 `g004-cloud9-booth, Opened as project.`가 표시됐다. 이 프로젝트만 신뢰했고 상위 `games` 폴더는 일괄 신뢰하지 않았다.
- Save All 후 생성된 `.idea/.gitignore`, `g004-cloud9-booth.iml`, `modules.xml`, `vcs.xml`을 검사해 커밋 대상으로 지정했다. `.idea/workspace.xml`은 `git check-ignore .idea/workspace.xml`로 제외 확인. Git 원격은 없다.

## 3. Junie CLI — 설치 완료, 계정 생성 화면에서 중단

- [공식 설치](https://junie.jetbrains.com/install.sh) 스크립트를 받아 `bash -n` 후 실행했다. `~/.local/bin/junie --version`: `Junie version: 26.12.2 (4327.4)`. `junie --help`에서 비대화형 `--task`와 프로젝트 옵션이 표시됐다.
- `junie` 대화형 실행에서 선택형 통계는 거절했다. CLI가 발급한 OAuth URL을 Aside에서 열고 사용자가 지정한 기존 Google 세션을 선택했다. JetBrains가 인계받은 뒤 창 제목 `JetBrains Account`, 본문 `Log in to JetBrains`, `Country and birthday`, `This helps us meet local data protection laws and age requirements.`, `Country`, `DD`, `Mon`, `YYYY`, 비활성 `Continue`를 표시했다. 계정 생성에 필요한 값을 입력하거나 제출하지 않았다. 비밀번호·패스키·별도 인증 코드 입력은 하지 않았다.
- 이 Mac에서 로그인 완료, `README.md` 수정 시험, 잔여량 표시는 확인하지 못했다. [Lite 문서](https://junie.jetbrains.com/docs/junie-lite.html)는 카드가 필요 없는 기본 무료 모델이며 구체적인 할당량을 공개하지 않는다고 명시한다. [헤드리스 문서](https://junie.jetbrains.com/docs/junie-headless.html)는 API 키 인증에 Lite가 포함되지 않는다고 명시한다. 브라우저 로그인 후 로컬 재사용 경로는 이번에는 검증하지 못했다.
- 로그: `~/.hermes/cache/scratch/g004-junie.98aW9B/install.log`, `~/.junie/logs/log-2026-12-18_065839-pid-9596.log`. 인증 URL, 토큰과 로그인 자료는 이 저장소에 기록하지 않았다.

## 4. WebStorm Air + Codex — 기존 ChatGPT 구독으로 과제 통과

- 기존 `codex --version`: `codex-cli 0.177.3`. `codex login status`: `Logged in using ChatGPT`. WebStorm의 Air `Agents`에서 로컬 `@agentclientprotocol/codex-acp@2.16.1`을 설치했다. IDE 로그에는 `Marked agent as installed`, `LocalEelDescriptor`, `sourceAgent=codex`, `proxy=own`이 확인됐다.
- 새 로컬 Codex 세션에서 `AI Provider: ChatGPT Prolite`와 지정 계정을 확인했다. `Sign In to JetBrains Account`나 API 키 경로는 선택하지 않았다.
- Air 채팅에서 기존 README에 `Air Codex smoke test passed.` 한 줄만 추가하도록 요청했다. 실제 파일이 기존 제목과 그 한 줄만 포함하는지 독립적으로 검사했다. JetBrains AI 과금 경로, 원격 실행, 게임 코드 수정은 사용하지 않았다. 로그는 위 WebStorm `idea.log`에 있다.
- [Air IDE 안내](https://www.jetbrains.com/air/ides/)의 로컬 방식과 달리 [Air CLI 안내](https://www.jetbrains.com/help/air/cli-about.html)의 CLI는 요청을 JetBrains AI 구독에 청구하는 프록시다. 요청의 무료 범위를 보장하지 못해 그 경로는 설치·연결하지 않았다. IDE 내 기존 ChatGPT 구독을 그대로 쓰는 Air 세션을 공식 CLI로 호출하는 방법은 확인하지 못했다. 별도 `codex exec`는 Air가 아니며 이번에는 실행하지 않았다.
