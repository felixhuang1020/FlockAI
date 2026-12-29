# 依赖许可证与第三方材料审查（M7）

> 审查日期：2026-12-28，基于 `bun.lock` 锁定的实际安装树（Bun 1.4.5 隔离链接布局）。本文件是工程审计记录，不构成法律意见；正式开源许可证选择仍需维护者确认（见文末）。

## 1. 直接依赖

各工作区 `package.json`（不含 `workspace:*` 内部包）共 31 个非内部依赖，版本与 `package.json` 声明的许可证如下：

| 包名                           | 安装版本 | 声明许可证        |
| ------------------------------ | -------- | ----------------- |
| `@ai-sdk/openai`               | 4.0.145  | Apache-2.0        |
| `@better-auth/drizzle-adapter` | 1.7.32   | MIT               |
| `@biomejs/biome`               | 2.6.12   | MIT OR Apache-2.0 |
| `@hono/bun`                    | 1.0.3    | MIT               |
| `@playwright/test`             | 1.66.1   | Apache-2.0        |
| `@tailwindcss/postcss`         | 4.3.5    | MIT               |
| `@tanstack/react-query`        | 5.109.0  | MIT               |
| `@types/bun`                   | 1.4.5    | MIT               |
| `@types/node`                  | 24.10.1  | MIT               |
| `@types/react`                 | 19.3.4   | MIT               |
| `@types/react-dom`             | 19.3.0   | MIT               |
| `ai`                           | 7.1.21   | Apache-2.0        |
| `better-auth`                  | 1.7.32   | MIT               |
| `bullmq`                       | 6.9.3    | MIT               |
| `class-variance-authority`     | 0.7.1    | Apache-2.0        |
| `clsx`                         | 2.1.1    | MIT               |
| `drizzle-kit`                  | 0.31.11  | MIT               |
| `drizzle-orm`                  | 0.45.4   | Apache-2.0        |
| `hono`                         | 5.0.6    | MIT               |
| `ioredis`                      | 6.2.0    | MIT               |
| `next`                         | 16.5.3   | MIT               |
| `radix-ui`                     | 1.10.1   | MIT               |
| `react`                        | 19.3.1   | MIT               |
| `react-dom`                    | 19.3.1   | MIT               |
| `react-markdown`               | 10.1.0   | MIT               |
| `tailwind-merge`               | 3.7.3    | MIT               |
| `tailwindcss`                  | 4.3.5    | MIT               |
| `typescript`                   | 5.9.3    | Apache-2.0        |
| `zod`                          | 4.6.7    | MIT               |
| `zustand`                      | 5.1.1    | MIT               |

全部为 MIT、Apache-2.0 或许可证表达式 `MIT OR Apache-2.0`（Biome，可按 MIT 使用），与拟采用的 Apache-2.0 项目许可证兼容。

## 2. 传递依赖扫描

对安装树 `.bun` 下已解析的唯一 `name@version` 包做许可证字段统计（共扫描到 428 个唯一条目，其中 17 条因包未填 `license` 字段或别名占位记录显示为 `UNKNOWN`，未发现标识为 GPL/AGPL/SSPL/专有许可的包）：

- MIT：352
- Apache-2.0：27
- UNKNOWN（`package.json` 未填 `license` 字段，或扫描别名条目）：17
- ISC：14
- BSD-3-Clause：4、0BSD：2、BSD-2-Clause：1
- BlueOak-1.0.0：2、CC0-1.0：2、CC-BY-4.0：1、`(AFL-2.1 OR BSD-3-Clause)`：1、`MIT OR Apache-2.0`：2
- MPL-2.0：2 —— 确认为 `lightningcss@1.33.0` 及 `lightningcss-darwin-arm64@1.33.0`，仅由 Tailwind CSS v4 / PostCSS **构建阶段**使用的原生 CSS 转换器（MPL-2.0 为文件级弱传染许可，未修改其源码）。`lightningcss` 不进入 standalone 运行产物。
- LGPL-3.0-or-later：1 —— 确认为 `@img/sharp-libvips-darwin-arm64@1.3.5`（对应 Linux 构建为 `sharp-libvips-linux-*`），通过 Next.js 可选图像优化依赖 `sharp` 引入。项目代码**未使用 `next/image`**（附件预览使用会话授权的 `<img>` 标签）：`next.config.ts` 已配置 `images: { unoptimized: true }`，`docker/Dockerfile.web` 在构建阶段显式清理 standalone 目录中的 `sharp`/`@img` 目录和链接。已在实际构建并运行中的 `web` 容器内用 `find` 复查确认 `/app` 下不存在 `sharp` 或 `@img` 目录/链接，因此自托管运行镜像**不分发 libvips/LGPL 二进制**；源码依赖目录中该可选包仍存在于开发环境磁盘上，不会被复制进生产 Web 镜像。

## 3. 容器基础镜像与外部服务

| 组件       | 版本 / 镜像           | 上游许可说明                                                                                                              |
| ---------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Bun 运行时 | `oven/bun:1.4.5`      | MIT（Bun 主体 MIT，内嵌 Zig/JSC 等组件各自许可见上游）                                                                    |
| PostgreSQL | `postgres:18.7`       | PostgreSQL License（类 MIT 宽松许可）                                                                                     |
| Redis      | `redis:7.4.9-alpine`  | Redis 7.4 采用 RSALv2 与 SSPLv1 双许可（AGPLv3 选项自 Redis 8 才加入；当前 Compose 运行未修改的官方镜像，部署者直接使用） |
| RustFS     | `rustfs/rustfs:1.1.0` | **Apache-2.0**（已通过本地镜像 OCI label `license: Apache-2.0` 实测确认，宽松开源许可）                                   |
| Caddy      | `caddy:2.10.2-alpine` | Apache-2.0                                                                                                                |

说明：RustFS 采用 Apache-2.0，符合宽松开源分发要求（这也是维护者用其替代闭源方向 MinIO 的核心原因）。Redis 7.4 为 RSALv2/SSPLv1 双许可源码可用模式：FlockAI 未修改 Redis、不分发其修改版，仅作为独立服务进程通过 Redis 协议通信。若计划提供第三方托管 Redis 服务，需按 RSALv2 限制单独评估。

## 4. 前端组件、图标与参考材料

- `apps/web/src/components/ui/` 下的 shadcn/ui 基础组件按 MIT 许可使用，目录内已保留原始 `LICENSE` 文件；禁止删除该文件。
- 项目图标（`apps/web/src/components/icons.tsx`）为项目内联原创 SVG 图形；FlockAI 名称、Logo 与产品文案为项目原创。
- 字体使用系统字体栈（`Lato` 若用户系统装有则使用，回退 `-apple-system`、`PingFang SC` 等），未打包、分发任何字体二进制。
- `docs/UI-NOTES.md` 与 `/tmp/teamily-ref/` 是开发期对第三方产品的界面观察记录，**不属于开源发布资产，不得提交进 Git 或打包进镜像**（`docker/.dockerignore` 已排除 `docs/UI-NOTES.md`）。产品视觉与代码为原创实现。

## 5. 待维护者确认的发布事项

- AGENTS.md 与 README 当前写的是“拟采用 Apache-2.0”，按 AGENTS.md 第 5/15 节约定，正式 `LICENSE` 文件需维护者确认开源许可证后再创建入库；在此之前仓库不构成对外授权。
- Redis 7.4 为 RSALv2/SSPLv1 许可而非 Apache/MIT（RustFS 与 Caddy 均为 Apache-2.0）。如维护者希望基础设施全部为 OSI 定义下的开源许可证，可在后续里程碑评估 Valkey（BSD-3-Clause）替代 Redis 7.4；本次不擅自更换缓存/队列实现，仅如实披露。
