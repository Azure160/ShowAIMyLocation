# ShowAIMyLocation

向自己的 AI 助手临时共享位置。无需注册，无需地图密钥。

> [!WARNING]
> 本项目完全采用 Vibe Coding 方式开发，代码、测试和文档由 AI 生成。未经独立安全审计。位置属于敏感信息，使用或部署前请自行审查源码、依赖、权限与配置，先用模拟位置测试，并自行承担风险。请只共享自己的位置。详见 [MIT 许可及免责条款](LICENSE)。

## 开发

使用 Node.js 24，执行 `npm ci`、`npm run check`、`npm test`、`npm run dev`。默认监听本机 3000 端口。共享仅存于进程内，重启将结束全部共享。
