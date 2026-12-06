const zhihuOrigin = "https://openapi.zhihu.com";

export function zhihuLoginConfig(env, origin, callbackPath = "/orchestrate/local/zhihu/callback") {
  const appId = env.ZHIHU_OAUTH_APP_ID?.trim();
  const appKey = env.ZHIHU_OAUTH_APP_KEY?.trim();
  const redirectUri = env.ZHIHU_OAUTH_REDIRECT_URI?.trim();
  if (!appId || !appKey || redirectUri !== origin + callbackPath) return null;
  return { appId, appKey, redirectUri };
}

export function authorizationUrl(config, state) {
  const url = new URL("/authorize", zhihuOrigin);
  url.search = new URLSearchParams({
    app_id: config.appId, redirect_uri: config.redirectUri, response_type: "code", state,
  });
  return url.href;
}

function avatarURL(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    return url.hostname.endsWith(".zhimg.com") ? url.href : null;
  } catch {
    return null;
  }
}

export async function fetchZhihuIdentity(config, code, request = fetch) {
  const signal = AbortSignal.timeout(12_000);
  const tokenResponse = await request(`${zhihuOrigin}/access_token`, {
    method: "POST",
    body: new URLSearchParams({
      app_id: config.appId, app_key: config.appKey, redirect_uri: config.redirectUri,
      grant_type: "authorization_code", code,
    }),
    redirect: "error",
    signal,
  });
  if (!tokenResponse.ok) throw new Error("token exchange failed");
  const payload = await tokenResponse.json();
  const token = payload?.access_token ?? payload?.data?.access_token ?? payload?.Data?.access_token;
  if (typeof token !== "string" || !token.trim()) throw new Error("missing access token");
  const profileResponse = await request(`${zhihuOrigin}/user`, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: "error",
    signal,
  });
  if (!profileResponse.ok) throw new Error("profile request failed");
  const profilePayload = await profileResponse.json();
  const profile = profilePayload?.data ?? profilePayload?.Data ?? profilePayload;
  const subject = typeof profile?.hash_id === "string" && profile.hash_id.trim();
  if (!subject || subject.length > 200) throw new Error("missing stable identity");
  const displayName = typeof profile.fullname === "string" ? profile.fullname.trim().slice(0, 80) : "";
  const avatarUrl = avatarURL(profile.avatar_path ?? profile.avatar_url ?? profile.AvatarUrl);
  return { subject, displayName: displayName || "知乎用户", avatarUrl };
}
