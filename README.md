<div align="center">
<img src="./frontend/src/assets/whichway-symbol.png" width="96" height="96" alt="问径 Logo"/>

# 问径 · WhichWay

面向升学、求职、转行等长期决策的个人工作空间。
</div>

小径 AI 通过对话帮你梳理目标和约束，检索公开资料，比较候选方案。你确认的选择和依据会保存在决策演进树中，方便回看或探索其他分支。

## 快速开始

准备 Node.js 24 和 npm。以下命令均从项目根目录执行。

**1. 配置模型**

首次运行时，将 `.env.example` 复制为 `.env`。已有配置请跳过复制。

```powershell
Copy-Item .env.example .env
```

在 `.env` 中填写兼容 OpenAI Chat Completions 的服务地址 `WHICHWAY_AI_BASE_URL`、模型名 `WHICHWAY_AI_MODEL` 和密钥 `WHICHWAY_AI_API_KEY`。如需公开检索，按[检索配置](docs/开发/统一检索.md)填写任一渠道的密钥。

**2. 启动后端**

```sh
cd server
npm ci
npm run dev
```

**3. 另开终端启动前端**

```sh
cd frontend
npm ci
npm run dev -- --port 5173 --strictPort
```

保持两个服务运行，打开 [本地应用](http://127.0.0.1:5173/)。未配置模型时，登录后仍可查看只读示例。

[产品说明](docs/产品/产品说明.md) · [开发说明](docs/开发/开发说明.md) · [部署指南](docs/开发/账号部署.md) · [MIT 许可证](LICENSE)
