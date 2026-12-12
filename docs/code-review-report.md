# 代码审查报告

审查基于整理后的目录，只记录可能造成运行错误、数据错误或安全问题的缺陷。本次没有改这些缺陷。

没有发现会直接崩溃、写坏整库或未登录就能调用模型的问题。下面按优先级列出已核对过的条目。

## 优先级

- **P0**：可复现的崩溃、写坏数据，或未授权访问。本次没有。
- **P1**：特定操作顺序下会写错数据，或会话、来源校验不完整。
- **P2**：边界情况，不一定马上碰到。
- **待确认**：代码行为清楚，但是否在当前浏览器或部署里真的触发，还缺运行证据。

## 前端

### P1 收尾确认和进行中的对话叠在一起，迟到的回复会写进已经关闭的决策

位置：[`frontend/src/app/App.jsx`](../frontend/src/app/App.jsx) 的 `runTurn`（约 254–263 行）和 `send`（约 334–348 行）；[`frontend/src/state/reducer.js`](../frontend/src/state/reducer.js) 的 `CONFIRM_WRAP_UP`（约 1068–1089 行）和 `APPLY_TURN`（约 1171–1225 行）；[`frontend/src/decision/DecisionWrapUp.jsx`](../frontend/src/decision/DecisionWrapUp.jsx) 确认按钮（约 126–130 行）。

触发：决策纪要还是草稿，右侧对话仍可发送。先发出一条对话，在回复回来之前按「确认收尾」或「设为待回看」。确认按钮不看当前是否有请求在飞，`send` 也不会拦住 `CONFIRM_WRAP_UP`。

影响：确认会把修订号加一，并按「还没有这条回复」的内容收尾。飞着的那次请求对不上修订号，`runTurn` 会用已经关闭的工作区再请求一次。第二次的修订号对得上，`APPLY_TURN` 先把助手回复、来源和对照表提案写进工作区，然后才看到收尾状态已经不是草稿并返回这份已经改过的数据。关闭后的决策和节点快照会不一致，账号保存也会把这份数据写入服务端。

### P1 记忆编辑还在飞的时候导入简历，编辑被丢掉，界面仍提示成功

位置：[`frontend/src/pages/MemoryEvolution.jsx`](../frontend/src/pages/MemoryEvolution.jsx) 的 `change`（约 144 行）、`submit`（约 155–192 行）和文末的 `ResumeImport`（约 291 行）；[`frontend/src/state/reducer.js`](../frontend/src/state/reducer.js) 的 `UPDATE_MEMORY_PROFILE`（约 53–56 行）。

触发：提交一条 AI 记忆修改后，在返回前通过简历导入写入新记忆。重置、导入说明和编辑框在 `busy` 时会禁用，简历导入没有禁用。

影响：导入使用当时的修订号并把它加一。返回后的编辑仍带着提交那一刻的修订号。修订号不一致时 reducer 直接返回原状态。指令框会被清空，并弹出「记忆已更新」。简历条目留着，这次要添加、替换或删除的记忆没有写上。

### P1 决策回合失败后先切分支再重试，重试会作用到切过去的那条分支

位置：[`frontend/src/app/App.jsx`](../frontend/src/app/App.jsx) 的 `cardTurn.onRetry`（约 370–380 行）；[`frontend/src/state/workspace.js`](../frontend/src/state/workspace.js) 的 `activateBranchFromNode`（约 53–89 行）。

触发：填空、选择或确认这类非对话回合失败。失败后决策图仍可点。先「切至此分支」或打开暂存草稿，再按「重试生成」。切分支不改修订号，失败回合只按修订号判断是不是当前这次，所以失败卡片会留在新分支上。

影响：重试用的是恢复出来的工作区，以及失败那次的动作和参数。下一张卡、事实批次或选择确认会记到这条被恢复的分支上。

### P2 切分支时，上一条分支的建议会留在新分支上

位置：[`frontend/src/state/workspace.js`](../frontend/src/state/workspace.js) 的 `activateBranchFromNode`（约 53–89 行）。对照 [`frontend/src/state/live-turn.js`](../frontend/src/state/live-turn.js) 的 `replayQuestionNode`（约 318–320 行），后者会清空 `choiceAdvice`、`clozeAdvice` 和 `guidancePending`。

触发：当前分支上已经有选择建议或填空建议，再激活另一条分支。决策快照不包含这些字段，恢复时又是 `{ ...当前工作区, ...快照 }`，旧字段不会被盖掉。

影响：各分支默认的检查点问题文案相同。如果恢复出来的分支正停在这个问题上，界面会把上一条分支的推荐当成当前建议。

## 后端

### P1 退出登录只作废当前选中的那枚会话 cookie

位置：[`server/src/accounts/local-accounts.js`](../server/src/accounts/local-accounts.js) 的 `cookieToken`（约 129–131 行）、`sessionHeader`（约 150–155 行）、`issueSession`（约 157–159 行）和退出处理（约 290–292 行）。

触发：同一主机上同时存在 `__Host-whichway_session` 和 `whichway_session`。安全请求（按 `Origin` 是否为 `https://`，或 `X-Forwarded-Proto`）写前一个名字，非安全请求写后一个。退出时只删除 `cookieToken` 选中的那一枚，响应里也只过期这一个名字。

影响：另一次登录留下的会话仍在库里，下一次请求会用另一枚 cookie 继续通过鉴权。只在 `http://127.0.0.1` 上使用时只会写 `whichway_session`，这条路径不会出现。

### P1 同源判断比较的是请求里的 Host，没有限定本机来源

位置：[`server/src/accounts/local-accounts.js`](../server/src/accounts/local-accounts.js) 的 `isSameOrigin`（约 110–117 行），由 [`server/src/server.js`](../server/src/server.js)（约 50–55 行）和账号路由使用。

触发：服务监听在 `127.0.0.1`。若某个公网名字被解析到这台机器的本机地址，浏览器会带着那个名字的 `Origin` 和 `Host` 访问。两边的 host 相同，检查通过。

影响：该页面可以注册、打开体验会话，并调用 `/orchestrate`、文档和简历接口。这些接口使用的是服务端的模型密钥和知乎凭证。它拿不到发给 `127.0.0.1` 这个名字的 cookie。

待确认：当前浏览器的私有网络预检是否会拦住这种访问。代码本身没有把 `Origin` 限制为 `127.0.0.1` 或 `localhost`。

`OPTIONS /orchestrate` 不会绕过会话检查。`GET /orchestrate/health` 不在这道检查里，响应只有 `{ status: "ok", protocol: 2 }`。

### P2 请求体超过上限或中途停住时，连接不会被关掉

位置：[`server/src/http/body.js`](../server/src/http/body.js) 的 `readBody`（约 3–21 行）；[`server/src/server.js`](../server/src/server.js)（约 68–70 行）把 `server.timeout` 设为 `0`。

触发：客户端发送超过 `limit` 的正文，或先送一段就停住且不关闭连接。

影响：超过上限时 Promise 会拒绝，接口可以返回 413，但没有销毁 socket，后续字节仍会被读入。`headersTimeout`（340 秒）高于 `requestTimeout`（330 秒）。客户端自己断开时，Promise 会因连接重置而拒绝。

待确认：正文已经开始读取、且 `headersTimeout` 更大时，Node 24 的 `requestTimeout` 会不会中止这次读取。

## 核对过、未列入的部分

文档与简历解析没有发现路径穿越或把密钥写入日志。DOCX 解压有未压缩大小上限。研究接口和编排回合选择里，没有看到修订号对不上仍落库、或明显未处理的拒绝。前端首页、只读求职示例（取舍图和对比表）以及专家页在本地打开后可以渲染。
