const protocol = "2024-11-05";

function failure(code) {
  if (/unauthor|invalid_api_key|authfail|^40[13]$|^-401$/i.test(code)) return { error: "unauthorized" };
  if (/limit|quota|429|too_many/i.test(code)) return { error: "limited" };
  return { error: "unavailable" };
}

async function doubao(post, { query, count, host }) {
  const res = await post("https://open.feedcoopapi.com/search_api/web_search", {
    Query: query,
    SearchType: "web",
    Count: count,
    Filter: { NeedUrl: true, ...(host && { Sites: host }) },
  });
  const data = await res.json();
  if (data.ResponseMetadata?.Error) return failure(data.ResponseMetadata.Error.Code);
  return {
    items: data.Result.WebResults.filter(Boolean).map((item) => ({
      Url: item.Url,
      Title: item.Title,
      ContentText: item.Summary || item.Content,
      date: item.PublishTime,
    })),
  };
}

async function yuanbao(post, { query, count, host }) {
  const res = await post("https://api.wsa.cloud.tencent.com/SearchPro", {
    Query: query,
    Cnt: Math.ceil(count / 10) * 10,
    ...(host && { Site: host }),
  });
  const { Response: data } = await res.json();
  if (data.Error) return failure(data.Error.Code);
  const items = [];
  for (const page of data.Pages) {
    try {
      const item = typeof page === "string" ? JSON.parse(page) : page;
      items.push({ Url: item.url, Title: item.title, ContentText: item.passage || item.content, date: item.date });
    } catch {
      // 单条损坏的页面不影响其他结果。
    }
  }
  return { items };
}

// MCP 的事件流可以在结果返回后继续保持连接。
async function readRpc(res) {
  if (res.headers.get("content-type")?.includes("application/json")) return res.json();
  let buffer = "";
  for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk;
    const lines = buffer.split("\n");
    buffer = lines.pop();
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const event = JSON.parse(line.slice(5));
      if (event.id === 2 || event.error) return event;
    }
  }
  return JSON.parse(buffer.replace(/^data:/, ""));
}

async function callMcp(post, endpoint, name, args) {
  const headers = { Accept: "application/json, text/event-stream", "MCP-Protocol-Version": protocol };
  const rpc = (method, params, id) =>
    post("https://open.bigmodel.cn/api/mcp/" + endpoint + "/mcp", { jsonrpc: "2.0", method, params, id }, headers);
  const init = await rpc(
    "initialize",
    {
      protocolVersion: protocol,
      capabilities: {},
      clientInfo: { name: "whichway", version: "1.0" },
    },
    1,
  );
  const session = init.headers.get("Mcp-Session-Id");
  await init.body?.cancel();
  if (!session) return failure();
  headers["Mcp-Session-Id"] = session;
  const ready = await rpc("notifications/initialized");
  await ready.body?.cancel();
  const res = await rpc(
    "tools/call",
    {
      name,
      arguments: args,
    },
    2,
  );
  const data = await readRpc(res);
  if (data.error || data.result?.isError) return failure(data.error?.code);
  return { text: data.result.content[0].text };
}

function decodeMcp(text) {
  for (let i = 0; i < 3 && typeof text === "string"; i++) text = JSON.parse(text);
  return text;
}

async function zhipu(post, { query, host }) {
  const result = await callMcp(post, "web_search_prime", "web_search_prime", {
    search_query: query,
    content_size: "medium",
    ...(host && { search_domain_filter: host }),
  });
  if (result.error) return result;
  const rows = decodeMcp(result.text);
  return {
    items: rows.map((item) => ({
      Url: item?.link,
      Title: item?.title,
      ContentText: item?.content,
      date: item?.publish_date,
    })),
  };
}

export const providers = { doubao, yuanbao, zhipu };

function makePost(key, fetcher, signal) {
  return async function post(url, body, headers) {
    const res = await fetcher(new URL(url), {
      method: "POST",
      signal,
      redirect: "error",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + key, ...headers },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw Object.assign(new Error("Search failed"), { status: res.status });
    return res;
  };
}

export async function searchWeb(name, key, input, fetcher, signal) {
  try {
    return await providers[name](makePost(key, fetcher, signal), input);
  } catch (error) {
    return signal.aborted ? { error: "timeout" } : failure(error.status);
  }
}

// 只向固定的读取服务提交搜索返回的公开网页，拒绝无法核实出处的正文。
export function readableUrl(value) {
  try {
    const url = new URL(value);
    if (
      !["https:", "http:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.port ||
      !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(url.hostname) ||
      /\.(local|internal|localhost|lan|home|test|invalid)$/.test(url.hostname)
    )
      return null;
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/^utm_/i.test(key)) url.searchParams.delete(key);
      else if (/token|secret|signature|password|api[_-]?key|^auth$/i.test(key)) return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

export async function readWeb(key, value, fetcher, signal) {
  const url = readableUrl(value);
  if (!key || !url) return null;
  try {
    const result = await callMcp(makePost(key, fetcher, signal), "web_reader", "webReader", {
      url,
      return_format: "text",
      retain_images: false,
      with_links_summary: false,
      timeout: 5,
    });
    if (result.error) return null;
    const page = decodeMcp(result.text);
    if (readableUrl(page.url) !== url || typeof page.content !== "string") return null;
    return page.content
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  } catch {
    return null;
  }
}
