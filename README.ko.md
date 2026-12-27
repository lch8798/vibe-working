<div align="center">

# vibe-working

**AI 에이전트로 진짜 서비스를 만들고 배포해요. 에이전트가 망가뜨리지 못하게.**

[Claude Code](https://code.claude.com)용 GitHub 템플릿이에요. 무엇을 원하는지 말하면 에이전트가 기획하고, 만들고,
시험하고, PR을 열어요. 세 겹의 안전장치가 에이전트의 실수를 사용자와 데이터와 돈에서 떼어 놓아요.

[**이 템플릿 쓰기**](https://github.com/lch8798/vibe-working/generate) &nbsp;|&nbsp; [English](README.md) &nbsp;|&nbsp; [시작하기 (영어)](docs/getting-started.md)

</div>

---

에이전트는 빨라요. 그리고 가끔 자신 있게 틀려요.

- 마이그레이션을 "고친다"며 1년 치 고객 데이터가 든 열을 지우고,
- API 키를 파일에 붙여 넣은 채 커밋하고,
- 실패하는 시험을 건너뛰게 해서 빌드를 초록으로 만들고,
- 새벽 2시에 main에 바로 push해서, 아무도 보기 전에 배포돼요.

vibe-working은 "조심해 줘"라는 부탁 대신, 실수를 아직 막을 수 있는 세 곳에서 기계가 매번 돌리는 검사로 답해요.

## 들어 있는 것

| | |
| --- | --- |
| 🛡️ **모든 명령과 편집 앞의 가드** | 강제 push, main으로 push, 배포 CLI, DB 초기화, `curl ... \| sh`, `.env` 읽기는 막고 대신 할 일을 알려 줘요. git이 되살릴 수 없는 파일 지우기, 패키지 추가, 빨간 파일 고치기는 먼저 물어요. 주인이 바이패스 모드로 켜면 되살릴 수 없는 것만 물어요 |
| 🚦 **한 파일의 세 구역** | `zones.yaml`이 돈, 데이터, 권한, 운영, 키트 자체를 빨강으로 정해요. 빨강은 주인이 승인, 노랑은 AI 리뷰, 초록은 검사만 통과하면 돼요 |
| 🔒 **말로 넘어갈 수 없는 관문** | 필수 검사는 PR이 가져온 규칙이 아니라 **main의** 규칙과 도구로 판정해요. 구역 색, 프로젝트 검사, 비밀 검사, 그리고 노랑과 빨강이면 읽기 전용 도구만 가진 두 번째 에이전트의 리뷰 |
| 🌳 **변경마다 작업 공간 하나** | 이름표가 붙은 git worktree. 만들기 전에 디스크와 개수를 보고, 끝낼 때는 합치지 않은 작업을 보관한 뒤에 지워요. 에이전트 여럿이 나란히 일하고, 아무도 main에서 일하지 않아요 |
| 📋 **시험이 따라야 하는 명세** | `product/`의 기획서, 흐름, 화면과 [OpenSpec](https://github.com/Fission-AI/OpenSpec)의 동작 명세. 업무 규칙에 시험이 없거나 시나리오와 같은 이름의 시험이 없으면 추적 검사가 실패해요 |
| ✅ **"끝"은 확인한 것** | Claude가 아직 검증하지 않은 작업(커밋했든 안 했든)을 두고 멈추면 검증이 돌아요. 시험이 0개 돌았으면 실패예요 |
| 🚀 **배포는 main에서, 운영은 목록에서** | 호스팅이 병합마다 배포해요. 그 밖에 운영에 닿는 일은 `ops/actions.yaml`의 등급 붙은 작업으로만, main에서만 돌아요 |
| 🧹 **작업을 지우지 않는 디스크 정리** | 다시 만들 수 있는 폴더만 지우고, 합치지 않은 작업은 보관하고, 돈 들여 만든 결과물은 옮겨요 |
| 📱 **새 맥부터 폰까지** | 맥과 24시간 켜 둔 리눅스, WSL 호스트 설정 스크립트, 폰으로 이어 쓰는 방법 |

## 시작하기

1. [**이 템플릿 쓰기**](https://github.com/lch8798/vibe-working/generate)로 저장소를 만들어요(공개 저장소면 GitHub 무료 요금제에서 모든 보호가 돼요).
2. 받아서 그 안에서 Claude Code를 켜요.

   ```bash
   git clone https://github.com/<나>/<저장소>.git && cd <저장소>
   claude
   ```

3. **`/kickoff`**를 쳐요. 기계를 점검하고, 누가 승인할지 묻고, 스택을 고르게 돕고, 헬스 엔드포인트와 시험이 있는 앱을
   만들고, main을 보호하고, 호스팅을 연결해요. 첫 페이지가 운영에 뜨면 끝나요.

그다음은 늘 같은 순서예요.

```text
/plan-product        코드 없는 인터뷰: 누구를 위한 것인지, 무엇이 "끝"인지, 어느 길로 갈지. 고르는 건 사람이에요.
/build signup        작업 공간, 명세, 코드, 시나리오마다 시험, 검사, 두 번째 에이전트의 리뷰
/ship                커밋, push, PR. 검사를 지켜보며 실패를 고쳐요. 병합은 사람이 해요.
/deploy-check        main의 최신 커밋이 운영에 떠 있는지
```

Claude Code 2.1.341 이상, Node.js 22.20 이상, git, GitHub CLI가 필요해요. 새 맥이면 `bash machine/mac/setup.sh`가 깔아 줘요.

## 누구를 위한 것

- **코딩을 하지 않는 창업자와 메이커**: 고객 데이터로 도박하지 않고 진짜를 내보내고 싶은 사람.
- **에이전트와 일하는 개발자**: 규칙을 기억에 맡기지 않고 기계가 지키게 하고 싶은 사람.
- **작은 팀**: 개발자가 아닌 사람이 만들고, 개발자가 위험한 부분을 맡는 팀. 구역과 CODEOWNERS가 누가 무엇을 맡는지 정해요.

## 문서

문서는 영어로 되어 있어요: [시작하기](docs/getting-started.md), [동작 방식](docs/how-it-works.md), [구역](docs/zones.md),
[하루의 흐름](docs/workflow.md), [GitHub 설정](docs/github-setup.md), [배포](docs/deploy.md), [운영](docs/operations.md),
[스택 고르기](docs/stack.md), [기계와 폰](docs/machines.md), [디스크](docs/disk.md), [한계](docs/limits.md), [출처](docs/credits.md),
[변경 기록](docs/changelog.md).

에이전트는 사람이 쓰는 언어로 답해요. 기획서와 명세도 기획서의 언어로 써요(`openspec/config.yaml`).

## 라이선스

[MIT](LICENSE). [OpenSpec](https://github.com/Fission-AI/OpenSpec)을 쓰고, [gstack](https://github.com/garrytan/gstack)
등의 생각을 빌렸어요: [docs/credits.md](docs/credits.md).
