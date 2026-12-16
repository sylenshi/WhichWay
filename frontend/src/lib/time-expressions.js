const relative =
  /(?:去年|今年|明年|后年)(?:[ ]{0,2}(?:1[0-2]|0?[1-9]|十一|十二|[一二三四五六七八九十])月)?|上个月|这个月|下个月|今天|明天|后天|昨天/g;

export function timeExpressions(text) {
  return String(text || "").match(relative) || [];
}
