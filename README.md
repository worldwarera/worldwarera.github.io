# World War Era

육각 타일 맵에서 가상 국가들이 겨루는 3D 실시간 전략 게임입니다. 지금은 3단계(시대, 경제, 전투, 정치, 외교, 종교, 다섯 가지 승리, 고정방)까지 되어 있습니다. 플레이: https://worldwarera.github.io/

- 실행: `index.html`을 브라우저로 엽니다.
- 개발: `npm install`, `npm test`, `npm run build` (`src/`를 합쳐 `index.html`을 다시 만듭니다)

| 파일 | 역할 |
| --- | --- |
| `src/mapgen.js` | 시드로 지형, 강, 자원, 시작 위치 생성 |
| `src/names.js` | 가상 국가와 도시 이름 생성 |
| `src/religion.js` | 종교 창시, 전파, 선교사, 종교 승리 |
| `src/diplomacy.js` | 협상, 협박, 동맹, 보호국, 식민지, 독립 |
| `src/envoy.js` | 외교와 종교 화면 |
| `src/buildings.js` | 도시 건물과 자원의 3D 모형 |
| `src/data.js` | 시대, 기술, 유닛, 건물, 정치 제도의 숫자표 |
| `src/sim.js` | 게임 규칙. 화면과 분리되어 있음 |
| `src/sync.js` | 방장이 참가자에게 보내는 상태 |
| `src/ai.js` | AI 국가. 사람과 같은 시야와 명령만 사용 |
| `src/net.js` | PeerJS 온라인. 방장 브라우저가 판정 |
| `src/flags.js` | 국기 도안(화면과 3D 공용) |
| `src/view.js`, `src/models.js`, `src/portrait.js` | 3D 화면, 모형, 유닛 그림 |
| `src/tutorial.js` | 튜토리얼 연습 게임과 단계별 안내 |
| `src/ui.js`, `src/shell.html` | 화면 단추와 글, 모양 |
| `src/main.js` | 메뉴, 대기실, 조작 |

휴대폰에서도 할 수 있습니다. 누르면 고르고, 고른 뒤 땅을 누르면 이동합니다. 두 손가락으로 확대하고 회전합니다.

로드맵: 1) 맵과 타일 (완료) 2) AI와 멀티플레이 (완료) 3) 시대 발전, 경제, 전투 (완료) 4) 공개와 밸런스 조정
