# 前端

问径的 React 页面。产品功能见[产品说明](../docs/产品/产品说明.md)，完整启动方式见[根 README](../README.md)。

```sh
npm ci
npm run dev -- --port 5173 --strictPort
npm test
npm run build
```

开发地址是 [http://127.0.0.1:5173/](http://127.0.0.1:5173/)。`/orchestrate` 由 Vite 代理到 `127.0.0.1:8787`，因此需要同时运行后端。

两个只读示例不请求模型。「我的决策」从对话舱开始，用户确认开场草案后才写入对照表和第一张决策卡。决策、记忆和专家团保存在服务端 SQLite，使用前需要登录。

`npm run build` 的产物位于 `dist/`，当前构建会将资源内联到页面中。
