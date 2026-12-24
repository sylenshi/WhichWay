# 前端

问径的 React 页面。产品功能见[产品指南](../docs/产品指南.md)，完整启动方式见[中文 README](../README.zh-CN.md)。以下命令在 `frontend/` 中执行。

```sh
npm ci
npm run dev -- --port 5173 --strictPort
npm test
npm run lint
npm run build
```

开发地址是 [http://127.0.0.1:5173/](http://127.0.0.1:5173/)。`/orchestrate` 由 Vite 代理到 `127.0.0.1:8787`，因此需要同时运行后端。

`npm run build` 的产物位于 `dist/`，JS、CSS 和图片输出为带 hash 的独立文件，放在 `dist/assets/` 下。
