# 开发和发布约定

## 本地准备

使用 Node.js 24、npm 和 Git。需要 Android 构建时按 [Android 指南](docs/android.md)准备 JDK 21 和 SDK。仓库根目录保存版本号和锁文件。

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run e2e
```

Playwright 优先使用 `/usr/bin/chromium`，没有系统 Chromium 时先执行 `npx playwright install chromium`。Linux 缺系统库时按 Playwright 提示补齐。详见[完整验收步骤](docs/testing.md)。

| 目录       | 作用                                         |
| ---------- | -------------------------------------------- |
| `server/`  | Express 路由、内存共享服务、MCP 和部署者接口 |
| `shared/`  | 共享、位置和面板的 TypeScript 数据结构       |
| `web/`     | 用户端和管理面板，构建后随服务提供           |
| `android/` | Android 客户端、Gradle Wrapper 和单元测试    |
| `scripts/` | 构建、冒烟、压测、到期验证和 APK 签名        |
| `tests/`   | 服务、并发、MCP 协议和浏览器回归用例         |
| `deploy/`  | 反向代理配置示例                             |

## 提交改动

- 从最新的 `master` 创建短期分支。按单一目的提交，说明行为变化、兼容性和验收结果。使用 Conventional Commits，例如 `fix(android): stop reporting on revocation`。
- 修改接口或权限时，同步更新类型、权限测试、API 文档和必要的客户端逻辑。提交前运行 `git diff --check`。TypeScript、CSS、Markdown 和脚本使用仓库 Prettier 规则，Java 使用 google-java-format 的 AOSP 风格。
- 不提交真实位置、令牌、二维码、签名文件、个人设备信息、环境设置、构建目录或未经处理的日志。截图和测试应只使用模拟数据。
- 通过 Pull Request 说明变更与测试，检查 Web、Android 两个任务。涉及新数据留存或增加权限时，说明目的、到期策略及撤销行为。
- 可能影响其他部署的安全问题请按 [安全报告流程](SECURITY.md)处理。

## 发布

采用语义化版本。开发阶段按里程碑记录在 [CHANGELOG.md](CHANGELOG.md) 中，正式版本使用 `v主版本.次版本.修订号` 的附注标签。

1. 更新版本和变更记录。用 `npm version <版本> --no-git-tag-version --ignore-scripts` 同步清单与锁文件。Android 的 versionName 和 versionCode 从同一版本生成。修订号与次版本号应小于 1000。
2. 在干净检出上完成类型、单元、端到端、镜像及 Android 验收。检查源码和发行文件没有秘密，记录尚未覆盖的设备或平台。
3. 将发布提交合入 master，等待该提交检查通过。确认远端提交、版本号与待打标签的提交一致。
4. 用 `git tag -a vX.Y.Z -m 'ShowAIMyLocation vX.Y.Z'` 创建附注标签，只推送该正式标签。已发布的标签不移动或覆盖，修复时发布新版本。
5. [GitHub Actions](.github/workflows/ci.yml) 会重新检查，标签推送且 Web 和 Android 均成功时才运行发布任务。需要仓库允许 Actions 写入 Contents 和 Packages。发布任务使用仓库提供的短期令牌。APK 签名策略见 [Android 指南](docs/android.md#签名和更新)。
6. 检查 Release 中的 APK、两个平台离线镜像和校验清单。验证 GHCR 对应的完整版本、次版本与 `latest` 标签指向预期镜像。首次发布的 GHCR 包可能默认仅内部可读，若需要匿名拉取，在包设置中确认可见性并从未登录的环境验证。
