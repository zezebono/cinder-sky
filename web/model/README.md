# Cinder Sky 기체 편집

게임은 [웹용 기체 파일](../public/models/)을 바로 읽는다. 기체 외형을 편집하려면 아래 명령으로 Blender 원본을 로컬에서 만든다. 입력 메시와 4K 텍스처가 저장소에 들어 있어 Godot나 별도의 모델 다운로드가 필요 없다.

| 기체 | 입력 메시 | 생성되는 Blender 파일 | 메시 오브젝트 | 웹 삼각형 |
|---|---|---|---:|---:|
| F-22 | [f22.dat](base/f22.dat) | `F22.blend` | 43 | 251,522 |
| Su-57 | [su.dat](base/su.dat) | `Su57.blend` | 46 | 245,154 |

## 재생성과 검증

프로젝트 최상위 폴더에서 실행한다. Blender 4.5.9 LTS와 Python 3.12, Pillow 12.3.0으로 검증했다. `blender`가 경로에 없으면 실행 파일의 절대 경로를 사용한다.

**빌드하면 같은 이름의 Blender 원본과 웹용 GLB 파일을 덮어쓴다.** 수동으로 편집한 모델은 먼저 별도 이름으로 저장한다.

```sh
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python web/model/build.py
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python web/model/check.py
```

- `build.py`는 `web/model/`에 두 개의 편집 파일을 저장하고 `web/public/models/`에 `f22.glb`, `su57.glb`를 내보낸다. 한 기종만 생성하려면 첫 명령의 끝에 `-- f22` 또는 `-- su57`을 붙인다.
- `check.py`는 두 기체를 모두 다시 열어 동체와 캐노피의 정점, UV, 접촉 음영, 내장 텍스처를 GLB와 비교한다.
- 생성된 `.blend`에는 작업 환경의 로컬 경로가 들어갈 수 있다. 공개할 변경 사항은 생성 코드, 입력 메시와 웹용 파일에 반영한다.

### 빠른 로딩용 파일 갱신

GLB를 변경한 뒤 아래 명령을 실행한다. `uv`가 없으면 Pillow를 설치한 Python 환경에서 `python3 web/model/pack.py`를 실행해도 된다.

```sh
uv run web/model/pack.py
```

`pack.py`는 두 GLB에서 4K 원본 텍스처를 꺼내고, 텍스처 해상도만 줄인 GLB를 gzip으로 압축해 `f22.bin`, `su57.bin`을 만든다. 정점과 인덱스 데이터가 그대로인지 검사한다. 브라우저는 압축 파일을 먼저 읽고 비행이 가능해지면 4K 재질로 교체한다. 모형을 바꿀 때 GLB와 압축 파일, 텍스처를 함께 갱신한다.

## 편집할 부분

- **외피와 가동면**은 `build.py`와 `base/`에서 시작한다. 동체는 사각형 격자다. 좌우 가동면 8개는 중립 자세로 분리해 두고 게임에서 움직인다. 기수 방향은 Blender의 +Y, 웹의 −Z다.
- **캐노피와 내부 구조**는 `build.py`와 `sculpt.py`에서 만든다. 후자는 외부에서 보이는 좌석과 조종사, 후미 금속 장식과 표면의 접촉 음영도 생성한다.
- **도장**은 `finish.py`가 `web/public/models/`에서 읽는다. `*-paint.jpg`는 색상, `*-finish.png`는 녹색 채널에 거칠기와 파란색 채널에 금속성, `*-slope.png`는 노멀 맵이다. `web/model/maps/`에 같은 이름의 파일이 있으면 그 파일을 먼저 읽는다.
- **Blender에서 직접 내보낼 때**는 glTF 2.0의 GLB 형식에서 +Y Up, Normals, UVs, Materials를 켜고 Vertex Colors를 Active로 지정한다. 메시와 재질 이름은 기체 손상 및 가동면 제어에 사용하므로 유지한다.

### 선택 작업

도장을 새로 그릴 때는 NumPy, OpenCV, Pillow를 준비하고 `python3 web/model/livery.py`를 실행한다. 결과는 `web/model/maps/`에 저장된다. 스텐실 글꼴은 macOS의 DIN Alternate Bold를 사용했다. F-22 꼬리의 CINDER SKY 표기만 다시 그리려면 `python3 web/model/livery.py f22`로 F-22 도장 전체를 새로 만든다. 다른 환경에서는 `CINDER_SKY_FONT`에 사용할 굵은 TrueType 글꼴 경로를 지정한다. 이 변수가 비어 있으면 기존 `RAINLINE_FONT` 설정을 사용한다. 저장소에는 글꼴 파일이 포함되지 않는다.

캐노피를 바꿨다면 [fragments.py](fragments.py)의 명령으로 유리 파편을 다시 만들 수 있다. 이 작업에만 외부 제작 도구 [Physika 0.2.0](https://github.com/voyager-so/physika)이 필요하다. [fragments.js](../public/src/fragments.js)에는 각 기체의 캐노피에서 잘라낸 파편 10개의 삼각형 좌표가 들어 있다.

## 입력 메시 형식

`base/`에는 이 프로젝트의 초기 외형에서 추출한 기체별 표면 13개가 들어 있다. 각 파일은 다음 레코드를 끝까지 이어 붙인 리틀 엔디언 바이너리다.

1. 이름의 바이트 수(uint32), UTF-8 이름
2. 정점 수, 인덱스 수, 색상 수(각 uint32)
3. 정점 위치와 노멀(각각 정점당 float32 3개)
4. 삼각형 인덱스(int32), 선택적 정점 색상(색상당 float32 4개)
