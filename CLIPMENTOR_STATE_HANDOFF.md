# ClipMentor 状态机接手说明

当前接手点见 [HANDOFF.MD](HANDOFF.MD)。原双仓专项的验收基线为后端 `749930f`、前端 `7c9c1dc`。[Windows 修复 PR](https://github.com/bobwongagi-code/ClipMentor/pull/19)

状态转换、历史原判和恢复限制见[专项验收记录](docs/clipmentor-state-machines.md)。当次变更的回归入口是 `npm run verify:affected`。工作台网页使用[现行 CI](.github/workflows/clipmentor-web.yml) 中的服务端和浏览器联调步骤。
