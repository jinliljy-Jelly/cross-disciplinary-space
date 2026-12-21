# 团队协作指南

本指南面向通过 GitHub 共同开发本项目的队友。开始前建议先阅读 [README.md](README.md) 与 [agent.md](agent.md) 了解项目架构。

## 环境准备

1. Node.js 22.12+（推荐 24）。Windows PowerShell 下请使用 `npm.cmd` 代替 `npm`。
2. 克隆仓库：

   ```bash
   git clone https://github.com/jinliljy-Jelly/cross-disciplinary-space.git
   cd cross-disciplinary-space
   npm install
   ```

3. 复制 `.env.example` 为 `.env`，按需填入 `AI_API_KEY`、`AI_BASE_URL`、`AI_MODEL`、`TRIPO_API_KEY` 等服务端密钥。
   **密钥只能放在服务端 `.env`，严禁使用 `VITE_` 前缀**（会被打包进前端产物）。

## 本地开发

```bash
npm run dev:main   # main 分支：前端 5174，后端 3001
npm run dev:v1     # scene-v1 分支：5175 / 3002（需检出对应 worktree）
npm run dev:v2     # scene-v2 分支：5176 / 3003
```

没有 worktree 的队友直接用 `npm run dev` + `npm run server` 即可。

## 分支与提交

- 分支命名：`feat/xxx`（新功能）、`fix/xxx`（修复）、`docs/xxx`（文档）。
- 小步提交，按文件分组暂存，提交信息用一句话说清意图。
- 提交前必须本地通过基线验证：

  ```bash
  npm test
  npm run build
  ```

## Pull Request 流程

1. 从最新 `main` 拉出功能分支，开发并自测通过。
2. push 到 GitHub，在网页上向 `main` 发起 PR，写清楚改动内容与验证方式。
3. CI（`.github/workflows/deploy.yml`）会自动运行测试与演示构建，需通过。
4. 至少一位队友 review 通过后合并。合并到 `main` 会自动发布 GitHub Pages 离线演示。

## 约定

- AI 请求等在线能力在 PR 里只改逻辑，不要提交任何密钥或 `.env`。
- 涉及消耗真实模型额度的 live 脚本不纳入默认验收。
- 开工前先 `git status` 核对工作区，避免混入无关改动。
