// 客户端 IP：反向代理部署时以 X-Forwarded-For 首值为准，直连时取 socket 地址。
// 服务端只监听回环地址，正式环境的真实 IP 依赖代理传递该头（见 docs/开发/账号部署.md）。
export function clientIp(req) {
  const forwarded = String(req?.headers?.["x-forwarded-for"] || "")
    .split(",")[0]
    .trim();
  const raw = forwarded || req?.socket?.remoteAddress || "";
  const normalized = raw.replace(/^::ffff:/i, "").trim();
  return normalized ? normalized.slice(0, 45) : null;
}
