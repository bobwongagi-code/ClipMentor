# ClipMentor

开工读 [当前交接](HANDOFF.MD)，在 main 检出目录运行 `npm run main:check`。推送目标固定为 `rootify`（`git@github.com:bobwongagi-code/ClipMentor.git`，SSH），禁止向 `origin` 推送，禁止 `git push --force`；只做快进推送，推后再运行同一检查。清理前验证独有内容可以恢复，保留在用依赖。

## 用户页面铁律

用户应能看懂结论、原因和下一步。验收实际页面及其响应。原始审核材料留给维护侧。

启动本地服务、自动验证或隔离复验时禁止自动弹出浏览器窗口。启动 Vite 显式传 `--no-open`，禁用 `--open false`。需要用户亲自审片、确认或手动验收时，只在最终需要用户操作时打开一次页面（Vite 显式传 `--open`），或直接提供 URL。

交接以使用者实际拿到的版本和结果为准。更新工作台或派发任务要按本次授权，核对运行进程的提交和冻结规则。
