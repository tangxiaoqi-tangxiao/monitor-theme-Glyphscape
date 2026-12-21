# 模拟服务（仅本地演示）

这个目录和主题源码分开：它是**浏览器内运行的 Komari 公开接口模拟器**，只用于 `npm run demo` 预览主题，不会参与 `npm run build`，也不会打进 `theme.zip`。

## 文件

| 文件 | 作用 |
|---|---|
| `komari-api.js` | 拦截同源 `/api/public`、`/api/me`、`POST /api/rpc2`，模拟 `common:getNodes`、`common:getNodesLatestStatus`、`common:getRecords`，生成 30 个节点及历史负载 / Ping 记录 |
| `demo-tools.js` | 演示辅助：URL 参数 `?theme=dark`、`?config={"notice":"…"}`、`?reset`，以及 `?click=` / `?type=` 操作步骤 |

主题的 `vite.config.ts` 只在 `--mode demo`（`npm run demo`）时把这两个脚本注入开发页面。正常连接真实 Komari 使用 `KOMARI_ORIGIN=https://monitor.example.com npm run dev`，不会加载本目录。

## 运行

```bash
npm run demo          # http://localhost:5173/
```

`?config` 支持修改主题设置，例如：

```text
/?config={"show_ping":false,"notice":"维护通知"}
```

它只是开发预览工具，不复刻 Komari 的权限、私有站点、真实流量账本等全部行为；验证这些功能请连接真实 Komari。
