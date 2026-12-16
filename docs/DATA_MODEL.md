# 햄찌법원 데이터 모델 (DATA_MODEL)

> 기준: `docs/PRD.md` v1.3, `docs/ARCHITECTURE.md` v0.3 · 버전 v0.2 (2026-10-19)
> 데모(DEC-009~011) 때문에 바뀌는 컬럼은 **(데모)**로 표시했다. 마이그레이션 `20261020162716_demo_quota_followup.sql`에 반영했다(실제 DB 적용 검증 전) — 3절 끝 "데모 마이그레이션" 참고.
> DB: Supabase Postgres + pgvector (확정, DEC-004). 모든 테이블에 `created_at`, `updated_at`(timestamptz)이 있다고 보고 표에서는 생략한다.

## 1. PII 태그
| 태그 | 의미 | 처리 규칙 |
|---|---|---|
| `[PII]` | 직접 식별정보(이름·연락처·이메일·등록번호 등) | 암호화 저장, 로그·프롬프트 금지, 접근 감사 |
| `[PII-S]` | 민감정보 가능(건강·범죄경력 등, 개인정보보호법 제23조) 또는 그것이 섞일 수 있는 사건 원문 | 별도 동의 후 저장, 암호화, 원본 접근은 본인 + 감사 |
| `[PII-M]` | 마스킹·비식별 처리된 파생 텍스트 (재식별 위험 잔존) | 공개 전 간접식별 점검(F-011 AC2) |
| `[PUB]` | 공공 데이터(판례·법령), 비실명 처리된 원문 | 비식별 재검사 후 저장 |
| `[GATE]` | Phase 2 `[게이트]` 기능 전용 테이블 | F-013 승인 전 쓰기 금지 |

## 2. 법령·판례 (공공 데이터, Phase 1)
### `court_cases` — 판례 `[PUB]`
| 필드 | 타입 | 설명 |
|---|---|---|
| id | uuid PK | |
| case_no | text | 사건번호 (예: 2023다12345) |
| court | text | 법원명 |
| decided_at | date | 선고일 |
| case_name | text | 사건명 |
| case_type | text | 민사/형사/가사/행정 등 |
| holding_summary | text | 판결요지(원천 제공분) |
| full_text | text | 판례 전문 `[PUB]` — 비실명이지만 잔여 식별정보 재검사 대상 |
| source | text | 예: `law_open_api` |
| source_id | text | 원천 시스템 ID |
| source_url | text | 원문 링크 |
| collected_at | timestamptz | 수집일 |
| content_hash | text | 변경 감지 |
| deid_check | enum(`pending`,`passed`,`flagged`) | 비식별 재검사 상태 — `passed`만 노출·검색 (`pending`·`flagged` 제외). RLS가 강제하며, RLS를 우회하는 서버(service_role) 검색은 쿼리에서 직접 거른다 |

인덱스: `unique(source, source_id)`, `unique(case_no, court)`, `(decided_at)`, `(case_type)`.

### `case_chunks` — 검색 단위
| 필드 | 타입 | 설명 |
|---|---|---|
| id | uuid PK | |
| case_id | uuid FK → court_cases | |
| section | enum(`holding`,`order`,`reasoning`,`facts`) | 판결 구성 부분 |
| ord | int | 순서 |
| text | text | 청크 본문 `[PUB]` |
| tsv | tsvector | 키워드 검색 (형태소 분석 방식: OQ-ARC-04) |
| embedding | vector(N) | N = OQ-ARC-03 |

인덱스: `GIN(tsv)`, `HNSW(embedding)`, `(case_id, ord)`.

### `statutes` — 법령 조문 (버전별 1행)
| 필드 | 타입 | 설명 |
|---|---|---|
| id | uuid PK | |
| law_id | text | 원천 법령 ID |
| law_name | text | 법령명 |
| article_no | text | 조문 번호 (예: 제347조) |
| article_title | text | 조문 제목 |
| body | text | 조문 본문 `[PUB]` |
| effective_from | date | 시행일 |
| effective_to | date null | 다음 버전의 시행일(이 날부터 효력 없음), 현행이면 null |
| source_url | text | |
| version | text | 원천 개정 식별자 |

인덱스: `unique(law_id, article_no, effective_from)`, `(law_name, article_no)`, 현행 조회용 부분 인덱스 `where effective_to is null`.
F-004: 판결 당시 법령 = `effective_from ≤ decided_at < effective_to`, 현행 = `effective_to is null`.

### `case_statute_refs` — 판례가 인용한 법령
| 필드 | 타입 | 설명 |
|---|---|---|
| case_id | uuid FK | |
| statute_id | uuid FK null | 매칭 성공 시 |
| raw_ref | text | 판결문 표기 원문 (매칭 실패도 보존) |

PK `(case_id, raw_ref)`, 인덱스 `(statute_id)`.

### `ingest_runs` — 수집 이력 (9.3)
`id, source, started_at, finished_at, fetched, inserted, updated, failed, status(enum: running/ok/partial/failed), error_summary`

## 3. 사용자·분석 (Phase 1)
### `profiles`
| 필드 | 타입 | 설명 |
|---|---|---|
| id | uuid PK = 인증 사용자 ID | 이메일 등은 인증 시스템에 `[PII]` |
| role | enum(`user`,`lawyer`,`admin`) | 기본 `user`. `lawyer`는 F-010 승인 시에만 |
| display_name | text null | `[PII]` |

### `inquiries` — 사용자 문제 입력 (F-001, F-002, F-007)
| 필드 | 타입 | 설명 |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK null | 로그인 사용자. 비로그인이면 null (DEC-005) |
| anon_session_id | uuid null | 비로그인 질문(하루 `ANON_QUESTION_LIMIT`회, DEC-010·024·055) 추적용 익명 세션(쿠키). 로그인 시 user_id로 이관 |
| parent_inquiry_id | uuid FK null | **(데모)** 이어 묻기의 앞선 inquiry. 같은 소유자만, 분석 완료된 것만 (F-002 AC3, DEC-011) |
| masked_text | text | 마스킹본 `[PII-M]` — 저장·LLM 전달되는 유일한 입력 텍스트. **원문 컬럼은 두지 않는다** (DEC-006) |
| pii_findings | jsonb | `{ findings: [{type, count}], confirmedAt }` — 탐지 유형·개수와 사용자 마스킹 확인 시각만 (값 저장 금지) |
| sensitive_consent_at | timestamptz null | 민감정보 별도 동의(F-007 AC2) |
| structured | jsonb | `{facts[], inferred[], to_confirm[], issues[], case_type}` `[PII-M]` |
| user_edited | bool | F-002 AC1 수정 여부 |
| saved | bool | 로그인 사용자가 "내 기록에 남기기"로 보낸 질문 (DEC-039, 기본 false). 마이페이지 목록에만 쓴다 — 보유 기간은 그대로. 내 세션에서 빼면(DEC-073) false로 돌아간다 |
| session_title | text null | `[PII-S]` 내 세션에 보이는 이름 (DEC-073, 1~60자 check). 사용자가 바꾼 이름의 마스킹본(scanInput). 마이그레이션 `20261126194918_inquiry_session_title.sql` |
| materials | jsonb | `[PII-M]` 질문에 붙인 자료 사진의 판독 정리 `[{kind, summary, details[], gaps[]}]` (F-017, DEC-058, 기본 `[]`). 서버가 저장 전에 다시 가린 것만 — **사진·판독 원문은 저장하지 않는다**. 30개·40,000바이트까지(체크 제약, `20261124210000_inquiry_materials.sql`). 보유·삭제는 질문 행과 같다 |
| status | enum(`draft`,`need_info`,`analyzed`,`failed`) | |
| analysis_started_at | timestamptz null | 분석 잠금 (DEC-065, `20261126070613_analysis_lock.sql`). 분석 라우트가 조건부 update로 잡고(비었거나 320초보다 오래된 때만), 실패하면 비운다. 이미 잡혀 있으면 analyze는 `409 INVALID_STATE {reason: in_progress}` |
| expires_at | timestamptz | 보유 기간 = OQ-DM-03 |

인덱스: `(user_id, created_at desc)`, `(anon_session_id)`, `(expires_at)`, `(user_id, created_at desc) where saved`(DEC-039).
제약: `user_id`와 `anon_session_id` 중 하나는 반드시 존재. 같은 `anon_session_id`의 분석 완료 inquiry는 3건까지, 이어 묻기 포함 (DEC-010, 서버에서 검사).
원문 저장이 나중에 필요해지면: 새 결정(DEC) + 별도 동의 + 암호화 컬럼 추가 마이그레이션으로만 도입한다 (DEC-006).

### `anon_sessions` (DEC-005, DEC-010)
| 필드 | 타입 | 설명 |
|---|---|---|
| id | uuid PK | 쿠키 값 |
| ip_hash | text | 남용 방지용 해시(원본 IP 저장 안 함) |
| questions_used | int | 그날(`quota_day`) 쓴 질문 수 0~3 **(데모)**. `consume_anon_question`(DB 함수)만 올린다 |
| quota_day | date null | 횟수를 센 날짜(Asia/Seoul). 날짜가 바뀌면 `consume_anon_question`이 0부터 다시 센다 (DEC-024, `20261117131253_anon_daily_quota.sql`) |
| claimed_by | uuid FK null | 로그인 후 연결된 사용자 |
| expires_at | timestamptz | 보유 기간 = OQ-DM-03 |

### `anon_usage` — 비로그인 분석 사용 기록 (DEC-010) **(데모)**
| 필드 | 타입 | 설명 |
|---|---|---|
| id | uuid PK | |
| anon_session_id | uuid FK → anon_sessions | |
| ip_hash | text null | HMAC-SHA256(IP, `ANON_IP_SALT`). 원본 IP 저장 안 함 |
| used_at | timestamptz | 분석 성공 시각 |

인덱스: `(ip_hash, used_at desc)`, `(anon_session_id)`. append-only, 서버 전용(정책 없음).
같은 `ip_hash`의 24시간 분석은 `ANON_IP_DAILY_LIMIT`(현재 100)회까지 — 쿠키 삭제 남용 방지용 느슨한 상한, 하루 `ANON_QUESTION_LIMIT`(현재 10)회 제한은 쿠키(세션) 기준 (PRD OQ-009, DEC-024·055).
DB 함수 `consume_anon_question(session, ip_hash, 세션 상한, IP 상한, 기간)` → `ok`/`session_limit`/`ip_limit`/`unknown_session`: 세션 행 잠금 + IP 해시 advisory lock으로 원자적으로 확인·증가한다. `quota_day`가 오늘(Asia/Seoul)이 아니면 0부터 센다(DEC-024). service_role만 실행.

DB 함수 `finish_demo_analysis(inquiry, anon_session|null, ip_hash, 상한…, response, outcome, model, …, citations jsonb)` **(데모, `20261021112604_finish_demo_analysis.sql`)**: inquiries 행 잠금 → 이미 `analyzed`면 `already_analyzed` → 비로그인이면 같은 트랜잭션에서 `consume_anon_question` → `analysis_results`·`result_citations` 저장 → `analyzed`. 같은 질문의 동시 요청은 한 번만 차감되고, 저장이 실패하면 차감도 되돌아간다. 반환 `{status: ok, resultId}` 또는 `already_analyzed`/`unknown_inquiry`/`not_owner`/`session_limit`/`ip_limit`/`unknown_session`. service_role만 실행.

### `followup_questions` (F-002 AC2)
`id, inquiry_id FK, ord(1~3), question text, answer_masked text [PII-M] null, answered_at`

### `analysis_results` — AI 결과 (8.3 구조)
| 필드 | 타입 | 설명 |
|---|---|---|
| id | uuid PK | |
| inquiry_id | uuid FK | |
| response | jsonb | 8.3 구조 필드 (요약·사실/미확인·쟁점·판단·법령·차이·추가 확인·다음 단계) `[PII-M]`. 데모는 API.md `DemoAnalysisResult` (DEC-011) — 판례 본문은 넣지 않고 인용 구절(60자 이내)만 |
| outcome | enum(`grounded`,`no_result_in_scope`,`ai_suggestion`) | F-006: 유사도 미달이면 `ai_suggestion` |
| model | text | 예: `claude-opus-5-5` |
| prompt_version | text | |
| tokens_in, tokens_out | int | 단위경제(11) |
| latency_ms | int | 성능(13) |
| citations_total, citations_removed | int | F-005 실패율 |

### `result_citations` (F-005)
| 필드 | 타입 | 설명 |
|---|---|---|
| result_id | uuid FK | |
| kind | enum(`case`,`statute`) | |
| case_id / statute_id | uuid FK null | `source = db`이고 검증 성공이면 반드시 값 존재 |
| source | text check(`db`,`law_open_api_live`) | **(데모)** 검증 근거 출처. 데모는 `law_open_api_live` (DEC-009) |
| source_ref | text null | **(데모)** 실시간 조회 식별자(판례일련번호·법령 ID). `law_open_api_live`일 때 필수 |
| quote | text null | **(데모)** 답변이 인용한 원문 구절, 60자 이내 (DEC-007) |
| claimed_ref | text | LLM이 출력한 표기 |
| status | enum(`verified`,`removed`,`unverified`) | `removed`는 화면에 표시하지 않음. 데모: 출처·재조회 통과 + 구절 일치 = `verified`, 구절만 불일치 = `unverified`("확인 필요"), 출처 없음·재조회 실패 = `removed` (F-005 AC2) |
| relevance | real null | 검색 유사도 (승소 가능성과 무관 — 8.3) |

**데모 마이그레이션 (DEC-009~011, `20261020162716_demo_quota_followup.sql`, 실제 DB 적용 검증 전)**: 1회 제한용 유일 인덱스(`inquiries_anon_one_analyzed_idx`) 삭제 · `anon_usage`·`consume_anon_question` 추가 · `result_citations`의 "verified면 DB 행" 제약을 `source = 'law_open_api_live'`면 `source_ref` 필수로 완화 · `anon_sessions.questions_used` 범위를 0~3으로 · `inquiries.parent_inquiry_id` 추가(자기 참조 FK, `on delete set null`) · `result_citations`에 `source`·`source_ref`·`quote` 추가, `quote` 길이 60자 체크 · `inquiry_status`는 그대로(데모는 `need_info`를 쓰지 않음).

### `result_feedback`
`result_id FK, user_id FK null, helpful bool, comment_masked text [PII-M] null` — **(데모 운영)** 결과마다 1건(`result_feedback_result_idx` 유일, 다시 보내면 덮어씀). 소유자 확인은 서버가 한다.

## 4. 운영·통제
### `feature_gates` (F-013)
| 필드 | 타입 | 설명 |
|---|---|---|
| feature_key | text PK | 법률 게이트: `lawyer_verification`, `brief_posting`, `proposals`, `billing`, `legal_documents` · Phase 2 출시 플래그: `consult_agent`, `procedure_guide` |
| status | enum(`pending_review`,`conditional`,`approved`,`excluded`) | 기본 `pending_review` |
| conditions | jsonb | 조건부 승인 항목과 해결 여부 |
| review_ref | text | 법률 검토 기록 위치 |
| approved_by | uuid FK null | |
| approved_at | timestamptz null | |

### `gate_changes`
`id, feature_key FK, from_status, to_status, actor_id, reason, at` — 삭제·수정 불가(append-only).

### `consents` (F-007 AC2, F-009, F-012)
| 필드 | 타입 | 설명 |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK | |
| kind | enum(`sensitive_info`,`brief_posting`,`disclosure_to_lawyer`,`model_improvement`) | |
| subject_id | uuid null | 관련 inquiry/summary/proposal |
| recipient | text null | 받는 자 (F-009 AC3) |
| purpose | text | |
| items | jsonb | 제공 항목 |
| retention | text | 보유 기간 |
| granted_at / revoked_at | timestamptz | 철회 시 `revoked_at` |

### `audit_logs`
`id, actor_id, actor_role, action, target_table, target_id, at, ip_hash` — append-only, 사건 본문 저장 금지.

### `rate_limit_hits` — 레이트 리밋 카운터 **(데모 운영)**
| 필드 | 타입 | 설명 |
|---|---|---|
| bucket | text | `search`·`lookup`·`write`·`example`(예시 재생 1시간, DEC-027)·`ai_week_usd`(7일 창, 주간 유료 예산 — 실제 쓴 금액을 마이크로달러로, DEC-078 — 이전 `ai_units` 단위 차감)·`inquiry_create`(질문 초안 1시간)·`matter_company`(기업 조사 계정 하루, DEC-078) 등 (lib/auth/rate-limit.ts) |
| key_hash | text | HMAC(IP, `ANON_IP_SALT`) 등 해시만. 원본 IP 저장 안 함 |
| window_start | timestamptz | 고정 창 시작 (`date_bin`) |
| hits | int | |

PK `(bucket, key_hash, window_start)`, 인덱스 `(window_start)`. 서버 전용(정책 없음). DB 함수 `hit_rate_limit(bucket, key, 상한, 기간)` → 한 번 세고 상한 안이면 true (행 단위 upsert로 원자적). 질문 하루 횟수(DEC-010·024·055)와 별개 (DEC-017 제안).

DB 함수 `hit_rate_limit_weighted(bucket, key, 상한, 기간, 가중치)`는 한 번에 여러 단위를 올린다 — 처음에는 주간 유료 예산을 단계별 금액으로 세려고 만들었고(DEC-036, 마이그레이션 `20261118143933`), DEC-078부터 주간 예산은 `reserve_ai_budget`·`settle_ai_budget`(마이그레이션 `20261118210000`)으로 실제 쓴 금액만 센다 — 이 함수는 그 밖의 사이트 전체 카운터(`tryGlobalQuota`)에 쓴다.

DB 함수 `reserve_ai_budget(bucket, 기간 시작, 상한, 금액)` · `settle_ai_budget(bucket, 기간 시작, 돌려줄 금액)`은 기간 예산(DEC-040, 버킷 `ai_period_20261125`)과 DEC-078부터 주간 예산(버킷 `ai_week_usd`, 기간 시작 = 그 주 토 09:00 KST — `windowStartIso`)에 쓴다 — 창 시작을 date_bin이 아니라 서버가 넘긴 기간 시작 시각으로 고정하고, 금액 단위는 100만분의 1달러, 키는 `global`이다. 호출 전에 상한만큼 잡고 답변 뒤 실제 비용과의 차액을 돌려준다(0 아래로 내려가지 않음). service_role만 실행한다 (마이그레이션 `20261118210000_ai_period_budget.sql`).

### `procedure_labels` — AI 절차 분류 라벨 (DEC-037) **(데모)**
규칙이 절차를 정하지 못한 질문을 AI가 분류한 결과. 같은 낱말의 질문이 다시 오면 모델을 부르지 않고 이 표를 쓴다. **개인정보·질문 문장 없음**(서버가 저장 전에 숫자·개인정보 패턴을 검사).

| 컬럼 | 타입 | 설명 |
|---|---|---|
| id | uuid PK | |
| title | text | 절차 이름 (2~40자) |
| keywords | text[] | 질문에서 찾을 일반 낱말 1~5개 (이름·숫자 금지) |
| track | text null | 검증해 둔 기존 타임라인 키. `steps`와 둘 중 하나만 |
| steps | jsonb null | AI가 제안한 단계 초안 `[{label, difficulty, prepare[], cautions[]}]`. 빈 배열 = 절차 미정 |
| status | text | `pending`·`approved`·`rejected`. 모두 `pending`으로 저장되고, 승인된 것만 다른 질문에 쓰인다 |
| hits | int | 사용 횟수 (`bump_procedure_label`) |
| created_at · reviewed_at | timestamptz | |

인덱스 `(status, created_at desc)`. 서버 전용(RLS 켬, 정책 없음, service_role만). 보유 기간 없음(개인정보가 아닌 운영 데이터).

### `community_posts` · `community_comments` — 커뮤니티 (DEC-047)
| 컬럼 | 타입 | 설명 |
|---|---|---|
| id | uuid PK | |
| board (글만) | text | `free`·`opinion`·`whatif`·`story`·`tips`·`feedback` |
| post_id (댓글만) | uuid FK | 글이 지워지면 함께 삭제 |
| title (글만) · body | text | `[PII]` 개인정보를 가린 마스킹본만. 원문 저장 없음 |
| nickname | text | 표시 이름 2~12자 (개인정보 패턴이 있으면 서버가 거절) |
| user_id | uuid null | 로그인 글의 계정. `pass_hash`와 둘 중 하나만 |
| pass_hash | text null | 비로그인 글의 수정·삭제 비밀번호 scrypt 해시 |
| comment_count · report_count (글만) | int | 댓글 수(트리거 `community_comment_count`) · 신고 수(`report_community_post`, 5건이면 화면에서 가림) |
| sensitive_consent | jsonb null | 민감정보 동의 기록 `{at, categories}` — 내용은 담지 않는다 (마이그레이션 `20261120010000`) |
| created_at · updated_at | timestamptz | |

인덱스: 글 `(created_at desc)`·`(board, created_at desc)`·`(user_id)`, 댓글 `(post_id, created_at)`·`(user_id)`. 서버 전용(RLS 켬, 정책 없음). IP는 저장하지 않는다. 보유: 글쓴이가 지울 때까지(계정이 삭제되면 함께 삭제).

### `seed_ledger` — 씨앗 장부 (DEC-047)
`id, user_id, kind(post·comment·revoke·redeem·adjust), amount, ref_id(글·댓글), earned_day(한국 날짜), created_at`. 잔액은 합계다. 유니크 `(user_id, kind, ref_id)` — 같은 글에 두 번 주거나 두 번 회수하지 않는다. DB 함수 `award_seeds(사용자, 종류, 대상, 양, 하루 상한)`·`revoke_seeds(사용자, 대상)`·`seed_summary(사용자)`는 service_role만 실행한다. `redeem`(할인 사용)은 `billing` 게이트 승인 전까지 쓰지 않는다. 서버 전용(RLS 켬, 정책 없음). 마이그레이션 `20261119230000_community_seeds.sql`.

### `matters` — 사건 진행 (DEC-053, F-016)
| 컬럼 | 타입 | 설명 |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK | 로그인 계정. 계정이 삭제되면 함께 삭제 |
| title | text | `[PII-S]` 사용자가 붙인 사건 이름 (80자 이하). 비워 만들면 "새 사건"이고 자동 정리(DEC-073)가 지은 이름으로 바뀐다 |
| data | jsonb | `[PII-S]` 사건 자료: 서류에서 읽은 사실·당사자 이름·관계·요구·조항, 쟁점, 노트(조사·메모). 600KB 이하. **이름은 가리지 않는다**(본인 사건 정리, DEC-006의 예외). 연락처·등록번호·계좌·주소 꼴은 서버가 저장 전에 가리고, 서류 사진은 담지 않는다. `auto`(DEC-073: 법 분야·AI 한 줄 요약·자료 지문)·`titleAuto`(이름을 비워 만든 사건)는 선택 키라 마이그레이션이 없다 |
| created_at · updated_at | timestamptz | |

인덱스 `(user_id, updated_at desc)`. 서버 전용(RLS 켬, 정책 없음) — 모든 질의에 `user_id`를 건다(lib/matters/store.ts). 보유: 사용자가 지울 때까지(계정이 삭제되면 함께 삭제). 마이그레이션 `20261124180000_matters.sql`.

### `deletion_requests` (9.2)
`id, user_id, requested_at, completed_at, scope jsonb, status(enum: received/processing/completed)`

## 5. Phase 2 `[GATE]`
| 테이블 | 핵심 필드 | PII | F-ID |
|---|---|---|---|
| `agent_turns` | inquiry_id, ord, role(`agent`/`user`), content_masked, decision(`agree`/`disagree`/null) | `[PII-M]` | F-008 |
| `case_summaries` | inquiry_id, body(사실관계·쟁점·희망 업무·근거 판례 id), user_confirmed_at, version | `[PII-S]` | F-008, F-009 |
| `public_briefs` | summary_id, title, field, region_level, amount_range, stage, indirect_risk_check(`passed`/`needs_edit`), status(`draft`/`posted`/`closed`) | `[PII-M]` | F-011 |
| `lawyer_profiles` | user_id, name `[PII]`, registration_no `[PII]`, office, fields[], public_fee_note | `[PII]` | F-010, F-012 |
| `lawyer_verifications` | lawyer_id, method, evidence_ref, status(`pending`/`approved`/`rejected`/`revoked`), decided_by, decided_at | `[PII]` | F-010 |
| `proposals` | brief_id, lawyer_id, message, fee_note, status(`proposed`/`selected`/`in_consultation`/`closed`/`declined`) | — | F-012 |
| `disclosures` | proposal_id, consent_id, items jsonb, disclosed_at | 기록만 | F-012 AC2 |
| `procedure_templates` | case_type, version, steps jsonb(`label`, `duration_min/max`, `unit`, `difficulty`: `self`/`depends`/`expert`, `source`) | `[PUB]` | F-014 |

`procedure_templates`는 계산 모듈의 입력이다. 단계 기간·난이도 값과 출처를 누가 작성·검수할지는 OQ-DM-09.

`public_briefs`는 `case_summaries`와 **별도 테이블**로 두고, 변호사 역할에는 `public_briefs`만 열린다. 상세 내용은 `disclosures`로 허용된 항목만 제공된다.

### `generated_results` — 검색으로 만든 AI 결과 (DEC-076) **(데모)**
판례·법령 검색 '물어보기' AI 답과 법령 쉬운 설명을 같은 검색어·같은 법령이면 다시 쓰고, 새 내용이 오면 덧붙인다. **요청자 정보 없음**(계정·세션·IP 해시를 담지 않는다). 사용자 결정(2026-11-27): 사이트를 이용하면 이 저장에 동의한 것으로 보고, 이용약관·개인정보처리방침·개발자 연락처 화면에 적는다.

| 컬럼 | 타입 | 설명 |
|---|---|---|
| id | uuid PK | |
| kind | text | `search`(검색 화면 한눈에 답) · `research`(리서치 브리프) · `law_easy`(법령 쉬운 설명) |
| key | text | `{focus}:{정규화한 검색어}`(서버가 `scanInput`으로 개인정보 꼴이 없음을 확인한 것만) 또는 공백 없는 법령 이름. 1~160자 |
| payload | jsonb | 결과 (`SearchAnswer` 또는 쉬운 설명). 64KB 이하. 판례는 일련번호·사건번호·사건명·법원·선고일·주소만 — 전문 없음(DEC-007) |
| prompt_version | text | 만든 지시문 판 |
| hits | int | 다시 쓴 횟수 (`bump_generated_result`) |
| created_at · updated_at | timestamptz | |

`unique (kind, key)`, 인덱스 `(kind, updated_at desc)`. 서버 전용(RLS 켬, 정책 없음, service_role만 — 마이그레이션 `20261127120000_generated_results.sql`). 보유 기간 없음(개인정보가 아닌 공개 자료 정리 — 7절). 저장·읽기가 실패해도 검색·답은 그대로 간다.

## 6. 접근 권한 (RLS 요약)
구현: 사용자 테이블은 **읽기 정책만** 두고 쓰기는 서버(service_role)가 한다. 관리자 판별은 `public.is_admin()`(profiles.role). `profiles`도 쓰기 권한을 회수해 role 자가 변경을 막는다. `gate_changes`·`audit_logs`는 트리거로 수정·삭제·TRUNCATE를 막고, 회원 삭제를 막지 않도록 `actor_id`에 외래키를 두지 않는다(탈퇴 후 가명 uuid로 남음). `feature_gates`는 7개 키를 `pending_review`로 시드한다. `expires_at`은 DEC-018 제안값(30일)으로 채운다(7절).

| 테이블 | user | lawyer(승인) | admin |
|---|---|---|---|
| court_cases, case_chunks, statutes | 읽기 | 읽기 | 읽기·쓰기(수집기 서비스 계정) |
| inquiries, followup_questions, analysis_results | 본인 행 (비로그인은 같은 `anon_session_id`만, 서버 경유) | ✗ | 감사 기록 남기고 제한 열람 |
| anon_sessions, anon_usage, rate_limit_hits | 서버 전용 | ✗ | 읽기 |
| generated_results (DEC-076) | 서버 전용 (요청자 정보 없음) | ✗ | 서버 전용 |
| matters | 서버 전용 (API가 로그인 계정의 행만 읽고 쓴다) | ✗ | ✗ (운영자도 내용을 열람하지 않는다) |
| community_posts, community_comments, seed_ledger | 서버 전용 (공개 글은 API가 계정 ID·해시를 빼고 내보낸다) | ✗ | 관리자 모드 삭제 |
| consents, deletion_requests | 본인 행 | ✗ | 처리용 읽기 |
| case_summaries, agent_turns | 본인 행 | ✗ | 제한 열람 |
| public_briefs | 본인 행 | `status='posted'` 행 읽기 | 읽기 |
| proposals | 본인 사건 제안 읽기·선택 | 본인 제안 쓰기 | 읽기 |
| disclosures에 연결된 항목 | 본인 | 해당 제안 항목만 | 감사 |
| feature_gates, gate_changes | ✗ | ✗ | 읽기·변경(감사) |
| audit_logs | ✗ | ✗ | 읽기만 |

## 7. 보유·파기
**데모 운영 (DEC-018 제안값, 마이그레이션 `20261101032339_demo_ops_retention.sql`)**

| 대상 | 보유 기간 | 파기 |
|---|---|---|
| `inquiries` (마스킹본) + `analysis_results`·`result_citations`·`result_feedback`·`followup_questions` | 만든 날 + 30일 (`expires_at` 기본값, 기존 행은 `created_at + 30일`로 채움) | 질문을 지우면 나머지는 연쇄 삭제 |
| `anon_sessions` | 마지막 질문의 `expires_at`까지 (트리거 `inquiries_extend_anon_expiry`) | 기한이 지나고 남은 질문이 없을 때 |
| `anon_usage` | 30일 | |
| `rate_limit_hits` | 8일 (2026-11-18, 이전 1일 — 주간 유료 상한 카운터(지금 `ai_week_usd`, DEC-078)가 창 끝까지 남게, DEC-026, 마이그레이션 `20261117160154_ai_weekly_quota_retention.sql`) | |
| `audit_logs`·`gate_changes` | 파기하지 않음 (append-only) | 보유 기간은 OQ-DM-03에 남김 |
| `consents`·`deletion_requests` | 로그인 사용자용 — Google 로그인(DEC-035) 사용자 민감정보 동의·삭제 요청. 삭제 요청 처리는 운영자 수동 | OQ-DM-03 |
| `matters` (사건 진행, DEC-053) | 사용자가 지울 때까지 | 사건 삭제·계정 삭제 시 함께 삭제. 백업 파기·보유 기한은 OQ-012 |
| `generated_results` (DEC-076) | 기한 없음 — 요청자와 연결되지 않은 공개 자료 정리 | 새 내용이 오면 덧붙여 고친다. 지울 내용은 운영자가 문의를 받아 지운다 |

- DB 함수 `purge_expired_records()`가 위 순서로 지우고 건수를 돌려주며 `audit_logs`에 `retention_purge`를 남긴다. Supabase **pg_cron** 작업 `hz-retention-purge`가 매일 03:17 UTC(12:17 KST)에 실행한다(무료 플랜 사용 가능).
- 비로그인 **내 기록 삭제**: DB 함수 `delete_anon_data(세션, ip_hash)`가 그 세션의 질문(과 연쇄 데이터)을 지우고 `audit_logs`에 `anon_data_deleted`(행위·세션 ID·시각만 — IP 해시는 남기지 않음, `20261101034525_demo_audit_no_ip.sql`)를 남긴다. `anon_sessions.questions_used`와 `anon_usage`는 남겨 **질문 횟수가 되살아나지 않는다**(남용 방지). 이 행들도 위 보유 기간이 지나면 파기된다.
- 집계 지표만 남기는 별도 테이블은 아직 없다(정식 출시 전 결정).

---
## OPEN QUESTION
| ID | 질문 | 영향 | 관련 PRD |
|---|---|---|---|
| ~~OQ-DM-01~~ | ✅ 해결: 비로그인 질문 3회(이어 묻기 포함), 이후 소셜 로그인 (DEC-005 → DEC-010) | inquiries, anon_sessions | 12 |
| ~~OQ-DM-02~~ | ✅ 해결: 마스킹본만 저장, 원문 컬럼 없음 (DEC-006) | inquiries | 9.2 |
| OQ-DM-03 | 항목별 보유 기간(입력·결과·동의 기록·감사 로그·익명 세션) — 데모는 DEC-018 제안값(질문·결과·익명 세션 30일) 적용, 감사 로그·동의 기록·로그인 사용자 기간은 미정 | 파기 배치 | 9.2, OQ-004 |
| OQ-DM-04 | 암호화 방식(DB 컬럼 암호화 vs 애플리케이션 암호화)과 키 관리 — 대상: 변호사 `[PII]` 필드, Phase 2 사건 요약서 | lawyer_profiles, case_summaries | 13 |
| OQ-DM-10 | 비로그인 사용자의 질문·결과를 로그인 후 계정으로 옮길지(이관) | anon_sessions.claimed_by | DEC-005 |
| OQ-DM-05 | 판례 전문을 저장·재게시해도 되는 범위(법제처 상업 재게시 조건) — 안 되면 요지·메타데이터·링크만 | court_cases.full_text | 9.1 |
| OQ-DM-06 | 상담 데이터를 모델 개선·평가셋에 쓸지(`consents.model_improvement`) | consents | 9.2 |
| OQ-DM-07 | 변호사 검증 방식과 보관할 증빙 범위 | lawyer_verifications | OQ-006 |
| OQ-DM-08 | 게시판 공개 필드 목록 확정(`public_briefs` 컬럼) | public_briefs | OQ-004 |
| OQ-DM-09 | 절차 템플릿의 기간·난이도 값 출처와 검수자(법률 전문가 검수 필요 여부). 데모 축소판(DEC-021)은 `lib/procedure/steps.ts` 상수로 단계·준비물·난이도만 두고 기간·비용 숫자는 없음 — 법원 안내 등 공식 기준 출처를 정하면 숫자를 붙인다 | procedure_templates | F-014, OQ-007 |
