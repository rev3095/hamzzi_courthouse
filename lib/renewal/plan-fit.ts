// 사건 정리판(예상 반론·대응)이 지금 쟁점과 맞는지 보는 순수 규칙. 모델을 부르지 않는다.
// 정리판은 쟁점을 번호(1부터)로 가리키는데, 정리판은 이 기기에만 있고 쟁점은 계정에 있다.
// 그래서 다른 화면(기존 사건 진행)에서 쟁점을 다시 정리하거나 지우면 같은 번호가 다른 쟁점을 가리키게 된다.
// 그때는 정리판을 쓰지 않는다 — 다른 쟁점에 붙은 대응을 보이는 것보다 보이지 않는 편이 낫다.

type IssueRef = { id: string };

/** 정리판을 받을 때의 쟁점 번호표 — 쟁점 id를 번호 순서대로 */
export const planKey = (issues: readonly IssueRef[]) => issues.map((i) => i.id);

/** 번호표의 쟁점이 지금도 같은 자리에 있는가 (뒤에 쟁점을 더한 것은 번호를 바꾸지 않는다) */
export function planFits(planFor: readonly string[], issues: readonly IssueRef[]) {
  return (
    planFor.length > 0 &&
    planFor.length <= issues.length &&
    planFor.every((id, i) => issues[i].id === id)
  );
}

/** 저장이 화면보다 조금 늦게 끝나는 만큼의 여유 */
export const LEGACY_SLACK_MS = 120_000;

/**
 * 번호표 없이 기억해 둔 옛 기록: 이 기기에서 마지막으로 만진 뒤 계정의 사건이 바뀌었으면 맞지 않는 것으로 본다.
 * 시각을 읽지 못하면 맞지 않는 것으로 본다.
 */
export function legacyPlanFits(localAt: string, updatedAt: string) {
  const local = Date.parse(localAt);
  const server = Date.parse(updatedAt);
  return Number.isFinite(local) && Number.isFinite(server) && server <= local + LEGACY_SLACK_MS;
}
