# 问径 WhichWay 开发指南

## 项目与产品约定

问径帮助用户分阶段完成升学、求职等长期决策。小径 AI 通过对话整理决策卡，协助比较方案和核实依据。

- 关键选择和证据建议由用户确认后写入正式记录。已确认节点保持只读，调整选择时创建平行分支。
- 升学和求职示例为只读内容，查看示例不应调用模型。
- README 保持简短，只介绍产品和快速启动。详细设计、协议及部署说明放在 `docs/`。按任务查阅相关文档即可。

## 按任务定位代码

- **页面和状态**：`frontend/src/` 使用 React 19、Vite 和 Tailwind CSS。对话结果合并、来源保存与证据采纳见 `state/live-turn.js`。
- **后端和存储**：`server/src/server.js` 是 Node.js HTTP 入口，路由在 `routes/`，账号与 SQLite 存储在 `accounts/`。涉及数据结构时检查已有工作空间能否正常读取。
- **AI 编排**：从 `server/src/orchestration/index.js` 查看触发条件，`turns.js` 负责模型调用，`instructions.js` 管理提示词，`complete-turn.js` 校验并整理结果。改动请求或响应时，同步核对 `server/src/model/schema.js`、前端消费逻辑和 [编排协议](docs/开发/编排协议.md)。
- **公开检索**：主动查证与 Mastra Agent 自主调用共用 `server/src/research/index.js`。知乎站内搜索、全网搜索和问题展开均使用知乎开放平台。改动检索时覆盖两条入口，保留来源 ID 校验，区分查阅资料和实际引用。详见 [知乎检索](docs/开发/知乎检索.md)。
- **共享定义**：文档、记忆和简历相关定义在 `shared/`。改动时检查前后端调用方。

## 开发与验证

使用 Node.js 24。前后端各有独立的依赖和锁文件，首次安装分别在 `frontend/` 和 `server/` 执行 `npm ci`。启动步骤见 [README](README.md)。默认前端端口为 5173，后端为 8787。

根据改动范围在对应目录运行 `npm test` 和 `npm run lint`。前端改动另运行 `npm run build`。只验证检索模块时，可在根目录执行 `node --test server/src/research/research.test.js`。

开始前查看 `git status --short`，保留用户已有改动。根目录 `.env`、`server/local-data/` 和 `文件中转站/` 仅供本地使用，不提交。配置示例使用占位值，避免在日志和回复中暴露密钥或用户资料。

## 完成汇报

尽量简短地说明完成了什么、验证结果和仍需用户注意的问题。除非用户要求或排查问题确有需要，避免展开技术细节、代码片段和逐文件改动清单。
