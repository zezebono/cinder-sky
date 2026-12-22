# Cinder Sky Studio

## 브라우저 라이브러리 정기 업데이트

프로젝트 루트에서 `python3 web/qa/libraries.py`로 Three.js와 Jolt Physics의 설치 파일을 검증하고 npm 최신 안정판과 비교한다. 네트워크가 없으면 `--offline`으로 설치 파일만 확인한다. 다른 외부 모듈이 추가되면 `libraries.py`의 파일 목록과 `libraries.json`의 버전 및 검증값을 함께 갱신한다.

[FireyJS](https://github.com/maxliebscher/FireyJS)는 공식 저장소의 버전을 확인하고 애프터버너 패치와 설치 파일을 검증한다. `--stage`는 FireyJS의 새 버전을 알리기만 한다. 업데이트할 때는 안정판의 커밋을 확인하고 별도 사본에서 `git apply`로 [F-22 노즐 패치](firey-exhaust.patch)를 적용한다. `src/fire.js`와 해당 모듈이 가져오는 파일을 `vendor/firey/`에 두고 원본 `LICENSE`를 `LICENSE.txt`로 보존한다. `libraries.json`에 출처와 버전, 설치 경로 기준 `digest()`의 패치 전후 값 및 패치 파일의 SHA-256을 기록한다. 0.2.0의 Three.js 지원 범위는 `>=0.185.1 <0.188`이므로 r188 이상에서는 양 기종의 R04 가속을 WebGPU와 WebGL 2에서 꼭 확인한다.

애프터버너 패치에는 F-22의 납작한 단면과 두 기종의 비행용 샘플 수, 계산 범위 조정이 들어 있다. 업데이트 후 `node --test web/alpine/check_afterburner.mjs`로 기종별 단면과 가속 해제를 확인한다. R04에서 0.27초에 가속을 시작하고 8초에 해제한다. 첫 가속 시 멈춤과 10초 시점의 잔광을 확인한다. 1080p 근접 촬영은 일반 추적 시점보다 화염이 차지하는 면적이 크므로 따로 측정한다.

공중 화염은 FireyJS의 `acquireFlow`와 `palettes.flame`을 공유한다. 업데이트 시 `node --test web/alpine/check_airfire.mjs web/alpine/check_afterburner.mjs web/alpine/check_netFlight.mjs`로 폭발 소멸, 엔진별 화염, 기체 복구, 대전 중계를 검사한다. [공중 피격 촬영 도구](airfire.cjs)는 로컬 R10에서 실제 기체 표면에 맞춘 기총 두 발과 동체 직격을 모의 패킷으로 재생한다. 피격 시점은 0.50초, 0.65초, 3.00초다. 촬영용 변경은 로컬 브라우저에만 적용한다.

```sh
node web/qa/airfire.cjs http://127.0.0.1:8080/ "$TMPDIR/f3-stills" stills
node web/qa/airfire.cjs http://127.0.0.1:8080/ "$TMPDIR/f3-gl" stills both gl
node web/qa/airfire.cjs http://127.0.0.1:8080/ "$TMPDIR/f3-bench" bench
```

같은 로컬 서버에서 `film`은 6초간 초당 30장, `slow`는 직격 전후 48개 시뮬레이션 프레임을 모두 저장한다. 두 빌드의 JSON에서 `samples`가 같은지 확인한다. 각 모드는 출력 폴더를 분리하고 성능은 촬영과 독립적으로 측정한다.

### 지상 화재 비교

[지상 추락 촬영 도구](groundfire.cjs)는 R08의 기체 조작, 충돌, 잔해 추적 카메라를 그대로 사용한다. 아래 명령은 리플레이 2.1초부터 11.1초까지 두 기종을 측정한다. 첫 지면 충돌은 2.6초에 일어난다. 서버 포트와 출력 폴더는 빌드별로 다르게 지정한다.

```sh
node web/qa/groundfire.cjs http://127.0.0.1:8080/ "$TMPDIR/f4-film" film both auto 126 540 2
node web/qa/groundfire.cjs http://127.0.0.1:8080/ "$TMPDIR/f4-bench" bench both auto 126 540
node web/qa/groundfire.cjs http://127.0.0.1:8080/ "$TMPDIR/f4-gl" stills both gl 180 480 60
```

각 빌드의 `groundHit`, `samples`, `fires`를 비교해 충돌 위치, 시점과 잔해 움직임이 같은지 확인한다. `bench`는 프레임을 저장하지 않는다. 실행 중 다른 촬영과 성능 검사는 중지한다. `frameMs`는 브라우저가 전달한 프레임 사이의 실측 간격이다. 충돌 직후의 긴 프레임을 포함한 전체 결과와 측정 시작 4초 이후의 잔해 화재 구간을 구분한다.

1. `python3 web/qa/libraries.py --stage "$TMPDIR/cinder-sky-$(date +%s)"`로 새 버전을 별도 경로에 준비한다. 공식 압축 파일의 SHA-512, 이름과 버전을 확인하고 필요한 파일만 읽는다. 업데이트가 없으면 폴더를 만들지 않는다. 로컬 파일이 기록과 달라졌다면 변경 내용을 먼저 확인한다.
2. 별도 작업 사본에서 후보의 `vendor/` 파일을 `web/public/vendor/`에 병합하고 `libraries.json`을 `web/qa/`에 넣는다. Three.js의 로더, 유틸리티, WebGPU, TSL 및 노드 모듈은 한 버전으로 맞춘다. 모듈 구성이 달라지면 배포 허용 목록도 검토한다. Jolt는 WASM 내장 단일 스레드 버전을 유지하고 `src/fall.js`의 버전 설명도 맞춘다.
3. `--offline` 검사와 아래의 기존 버전 대비 화면·성능 검사, 양 기종의 WebGPU 및 WebGL 2 검사, [로컬 매칭 검사](../../README.md)를 진행한다. 편차가 큰 장면은 두 버전을 번갈아 같은 조건으로 재측정한다. 문제를 해결하기 위해 검사 허용치를 높이지 않는다.
4. 검증한 변경만 원본에 반영하고, 검증 빌드와 배포할 버전이 일치하는지 대조한다. 다른 작업이 섞여 있거나 회귀가 확인되면 정상 배포본을 유지하고 차이를 보고한다. 배포 후에는 공개 버전과 실제 동작을 확인한다.

[스튜디오에서 급선회 보기](https://rainline-jeju.rainline-lab.workers.dev/?studio&replay=R05&t=4.25) · [콕핏 교전](https://rainline-jeju.rainline-lab.workers.dev/?studio&replay=R09) · [Su-57 재질](https://rainline-jeju.rainline-lab.workers.dev/?studio&replay=R05&jet=su57&pass=material)

## 같은 장면에서 확인하기

장면과 기종을 선택해 재생하고 원하는 순간에 정지한다. 슬라이더에 포커스를 둔 채 방향키로 한 번에 1/60초씩 옮긴다. 이전 시점으로 돌아가면 물리와 렌더러를 새로 준비한 다음 처음부터 계산하므로 몇 초가 걸릴 수 있다. 정지 상태의 주소를 복사하면 기종, 시각, 시드, 조명, 검사 모드와 HUD 선택을 전달할 수 있다. 같은 빌드에서 사용한다.

| 장면 | 확인할 내용 |
|---|---|
| R01 · 노을 | 기체 실루엣, 캐노피 반사 |
| R02 · 구름 | 2초, 4.65초, 7초의 가시거리 변화 |
| R03 · 호수 | 저공 시차와 지형 경계 |
| R04 · 가속 | 추력과 노즐 화염 |
| R05 · 급선회 | 플랩과 기체 표면, 카메라 관성 |
| R06 · 코브라 | 두 번의 입력과 지속 당김, 루프 진입 |
| R07 · 플레어 | 미사일, 유인체, 공중 폭발 |
| R08 · 지상 충돌 | 기총 피격과 구조 파손, 잔해와 순간 정지 |
| R09 · 콕핏 | 계기와 HUD, 표적 위치와 플레어 |
| R10 · 온라인 재현 | 상대 기체 보간과 미사일 궤적 |

와이어로 메시를 확인하고 클레이로 볼륨을 본다. 재질은 중립 조명에서 표면을 비교한다. 최종 화면에서 배경, 효과와 선택한 HUD를 확인한다. 기본 HUD는 R09와 R10에서만 켜진다. 검사할 기체나 잔해가 사라지면 최종 장면을 표시한다. **원본 크기**는 도구를 숨긴 새 창을 연다.

**기록 저장**은 선택한 테스트 장면의 초기 상태, 입력, 현재 시점까지의 카메라 경로, 사건, 사운드 발생 신호와 모의 네트워크 기록을 JSON으로 저장한다. 재생할 때는 `src/scenarios.js`에 정의된 입력을 사용한다. 실전 플레이나 음성은 녹화하지 않는다. R10은 다른 조종사를 로컬에서 시뮬레이션하며 패킷 전달에 편도 3틱(50ms)을 적용한다. 실제 초대와 연결 종료는 별도 대전 검사로 확인한다.

## 브라우저 조명 비교

기술 검토와 측정의 기준은 브라우저다. [노을 G0](https://rainline-jeju.rainline-lab.workers.dev/?studio&replay=R01&lighting=0)와 [노을 G5](https://rainline-jeju.rainline-lab.workers.dev/?studio&replay=R01&lighting=5)를 비교하거나 스튜디오 상단의 조명 처리 단계를 바꾼다. 전환 시 화면을 다시 불러와 같은 시각에서 최종 화면으로 돌아온다. 게임 주소에도 `lighting=0`부터 `lighting=5`까지 지정할 수 있다. 각 단계는 앞 단계의 효과를 포함한다.

| 단계 | 적용 내용 | 확인 장면 |
|---|---|---|
| G0 | 기존 기본 조명 | 같은 장면의 대조군 |
| G1 | 근거리 깊이로 계산한 GTAO와 태양 방향 접촉 그림자 | R05 날개 접합부와 R09 계기 테두리 |
| G2 | 지형 화면의 색과 거리를 이용한 캐노피와 기체 반사 | R03 호수 저공 비행 |
| G3 | 주변 표면에서 한 번 반사된 간접광과 폭발 조명 | R09 계기 주변과 R08 충돌 직후 |
| G4 | 기체 주변에서 화면 밖 지형과 수면을 향해 광선 추적 | R01 노을과 R03 저공 선회 |
| G5 | 지형 반사를 128×64로 계산해 이전 위치와 대조하며 256×128로 복원 | R03 재생 중 반사 떨림과 밝은 잔상 |

WebGPU의 기본값은 G5이고 WebGL 2에서는 G3까지 지원한다. `?gpu=gl&studio&replay=R05`로 대체 경로를 검사한다. G4와 G5는 전체 장면의 광선을 추적하지 않는다. 외부 기체를 그릴 때만 지형 반사용 계산을 실행한다. G5에서 HUD와 주 화면은 원래 렌더 해상도를 유지한다. 정지 화면이나 시점 이동 시 누적 기록을 초기화하므로 시간에 따른 변화는 재생과 5초 측정에서 확인한다.

같은 빌드의 두 단계를 비교할 때 아래 캡처 명령에 각각 `--lighting 0`과 `--lighting 5`를 더한다. 보고서에서 **겹쳐 보기**를 누르면 슬라이더 왼쪽에 이전 화면, 오른쪽에 현재 화면이 표시된다.

## 변경 전후 검수

프로젝트 루트에서 Node.js 24.15 이상과 Chrome, `playwright-core`를 사용한다. 별도 설치된 모듈이 없으면 이 프로젝트의 기존 Python Playwright 환경을 찾는다. 로컬 게임은 [배포 안내](../../README.md)의 로컬 검증 절차로 8787 포트에 띄운다. 아래 예시는 공개 버전을 기준으로 수정된 로컬 빌드를 검사한다. 실행마다 빈 결과 폴더를 지정한다.

```sh
node --test web/alpine/check_*.mjs web/qa/check.cjs
node web/qa/check_studio.cjs http://127.0.0.1:8787/
node web/qa/capture.cjs --url https://rainline-jeju.rainline-lab.workers.dev/ --scenes all --size 1280x720 --repeat 2 --bench 5 --out results/base
node web/qa/capture.cjs --url http://127.0.0.1:8787/ --scenes all --size 1280x720 --bench 5 --baseline results/base --out results/change
node web/qa/capture.cjs --url http://127.0.0.1:8787/ --scenes R05,R08,R09 --jet su57 --passes all --repeat 2 --out results/finish
node web/qa/capture.cjs --help
```

1. 구현 담당자는 작업 범위에 해당하는 장면만 먼저 선택한다. 예를 들어 구름은 `--scenes R02 --times 2,4.65,7`로 검사한다. 기본값은 6개 장면이다. `--bench-only --bench 5`로 이미지 없이 성능만 측정할 수 있다.
2. 평가 담당자는 결과 폴더의 `index.html`에서 화면과 측정값을 확인한다. `results.json`에서 입력, 카메라, 피격과 신호 시점을 대조한다. 픽셀 한 채널의 차이가 12/255를 넘는 영역이 전체의 1%를 초과하거나 사건, 비행 상태, 카메라가 바뀌면 검사가 실패한다. 의도한 시각 변화도 검토한 뒤에만 기준을 바꾼다.
3. 성능은 장면을 0초부터 최종 화면으로 실행해 예열 후 브라우저 프레임 간격을 측정한다. P50, P95, P99 중 하나라도 15% 넘게 늘면서 증가량이 1ms를 넘는지 검사한다. 50ms 초과 횟수는 별도로 확인한다. 같은 기기, 해상도와 렌더러에서 측정하고 다른 무거운 작업은 중지한다. 수치는 화면 갱신 주기의 영향을 받는다.
4. 평가 담당자는 발견한 문제마다 장면, 시각, 기종과 근거를 남긴다. 소리와 조작감은 실제 게임에서 확인한다. 수정 후 같은 조건으로 재검사한다. 보고서와 원본 기록은 배포 대상에서 제외한다.
