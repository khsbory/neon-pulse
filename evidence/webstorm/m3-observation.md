# M3 WebStorm 관찰 (2026-12-18 KST)

`refresh`의 `ProMotion` 반환을 확인한 뒤 WebStorm에서 `m3-engine-probe.cjs`를 Node.js로 디버그했다. 픽스처는 저장소의 `engine.js`를 직접 불러온다. 엔진 판정 반환 직후 픽스처 6행의 `debugger;`에서 실제로 멈췄다. 엔진 소스 내부에 거터 중단점을 설정한 것은 아니다.

- `m3-breakpoint-location.png`: 멈춘 6행과 엔진 호출부.
- `m3-breakpoint-console.png`: 일시정지 중 WebStorm Debugger Console에서 `JSON.stringify({lastFeedback,score,combo})` 평가. 시드 `M3-WebStorm`, 첫 비미끼 표적에서 `type=hit`, `targetId=0`, `lane=2`, `timestamp=2309`, `timingErrorMs=30`, `scoreDelta=142`, `score=142`, `combo=1`.
- WebStorm 자체 CPU 기록은 **미검증**. `Current File`의 `Run → Run with Profiler`는 비활성이고 하위 항목은 `Nothing here`였다. 이후 `M3 Engine V8` Node 구성을 만들고 대상 파일까지 확인했지만 WebStorm의 CPU 기록 체크박스는 검증하지 못했다.
- 별도 참고: 실제 엔진 픽스처를 Node `--cpu-prof`로 실행해 `m3-engine.cpuprofile`을 생성했다. 2,539개 샘플 중 `input` 2,296, `createTargets` 84, `snapshot` 65. WebStorm에서는 원시 JSON으로만 열었고, 수치는 별도로 파싱했다. IDE Performance 기록을 대체하거나 브라우저 프레임 수치로 해석하지 않는다.
