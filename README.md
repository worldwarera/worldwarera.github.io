# World War Era

육각 타일 맵에서 가상 국가들이 겨루는 3D 실시간 전략 게임입니다. 지금은 2단계(AI 국가와 멀티플레이)까지 되어 있습니다. 플레이: https://worldwarera.github.io/

- 실행: `index.html`을 브라우저로 엽니다.
- 개발: `npm install`, `npm test`, `npm run build` (`src/`를 합쳐 `index.html`을 다시 만듭니다)

| 파일 | 역할 |
| --- | --- |
| `src/mapgen.js` | 시드로 지형, 강, 자원, 시작 위치 생성 |
| `src/names.js` | 가상 국가와 도시 이름 생성 |
| `src/sim.js` | 게임 규칙(이동, 시야, 도시, 생산). 화면과 분리되어 있음 |
| `src/ai.js` | AI 국가. 사람과 같은 시야와 명령만 사용 |
| `src/net.js` | PeerJS 온라인. 방장 브라우저가 판정 |
| `src/flags.js` | 국기 도안(화면과 3D 공용) |
| `src/view.js` | 3D 화면 |
| `src/main.js` | 조작과 화면 정보 |

로드맵: 1) 맵과 타일 (완료) 2) AI와 멀티플레이 (완료) 3) 시대 발전, 경제, 전투 4) 공개와 밸런스 조정
