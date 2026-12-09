# GitHub 项目搜索收集器（GitHub Pages 站点）

- `index.html`：GitHub 项目搜索/收集工具，浏览器直连 GitHub 官方接口；接口不可达时自动改用站内收录库离线检索
- `digest.html`：每日收录库查看器，读取 `data/visible.json`（失败时回退 `data/projects.json`）
- `data/projects.json`：每日定时任务更新的收录全量快照（含隐藏/已删条目，供脚本与统计使用）
- `data/visible.json`：只含可见条目的精简快照（约 1MB），前端专用
- `data/classic.json`：经典高星库；`hello.json`：HelloGitHub 月刊参考库
- `.nojekyll`：确保 GitHub Pages 原样提供全部文件

启用 GitHub Pages 后，访问 `https://<用户名>.github.io/<仓库名>/`。

## 数据更新链路（2026-12 起）

GitHub 仓库自带的 `schedule` 已关闭（排队常拖到 4–8 小时），改由外部定时任务在每天
09:00 / 11:00（Asia/Shanghai）用 `workflow_dispatch` 触发 `.github/workflows/daily-update.yml`。
数据全部由该工作流产生，失败时不再伪装成功（三次 push 失败会让 job 变红）。

## 2026-12-09 变更

1. 时间统一按北京时间写入（`updated_at`、`crawl_date`、`last_check` 原来是 UTC，页面显示差 8 小时）。
2. `star_history.json` 只保留可见条目的曲线，点数上限 180 → 60；被删/隐藏条目的历史一并清理（2.6MB → 1.3MB）。
3. 新增 `data/visible.json`（约 1MB），前端不再下载含隐藏条目的全量数据。
4. `sw.js` 改为 v4：install 只缓存页面骨架，数据走 stale-while-revalidate，不再每次访问重下 6MB。
5. 经典库关键词改为每天轮换 5 个（5 天一轮），搜索请求从 25 降到 5。
6. 黑名单补充 `portable-x64` / `mod menu` / `melonloader` / `colorbot` 等刷量农场特征词。
7. 页面修复：HelloGitHub 条目不再判活跃度（原来全判「停滞」）、许可证「未知」筛选失效、
   语言缺省显示「多语言」、离线「创建时间」误用入库时间。
