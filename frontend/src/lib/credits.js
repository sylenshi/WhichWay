// 积分内部按微积分传输（1 积分 = 1_000_000 微积分），展示时换算并去掉多余小数位。
export function formatCredits(micro) {
  if (typeof micro !== "number" || !Number.isFinite(micro)) return "0";
  return String(Number((micro / 1_000_000).toFixed(4)));
}
