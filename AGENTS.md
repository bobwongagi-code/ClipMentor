# ClipMentor 主线工作规则

适用于 ClipMentor 仓库。开工先读 [HANDOFF.MD](HANDOFF.MD) 的当前交接。GitHub 主线是 `bobwongagi-code/ClipMentor` 的 `main`。本机通过 `rootify` 连接该仓库，`origin` 指向 OpenChatCut 上游。

## 开工前对齐

1. 用 `git worktree list --porcelain` 找到实际检出 `main` 的目录。日常修改和工作台从这个目录进行。需要隔离验证或并行修改时才创建临时 worktree。
2. 核对工作树状态和远端地址，运行 `git fetch rootify`。用 `git rev-list --left-right --count main...rootify/main` 查看两边差异。两边一致即可开始。本地仅落后时，在工作树干净的前提下用 `git merge --ff-only rootify/main` 更新。本地领先或两边分叉时，先核对两边独有提交和本地改动，再确定整合方式。保留全部现有工作，推送只用快进更新。

## 修改完成后归入 main

1. 对已授权的修改运行适用的回归，检查差异，只提交本次范围内的文件。涉及交接时，在实际使用结果的下游入口验收，例如重新打开后的工作台状态或独审实际收到的图文。若在临时分支开发，将验证通过的提交合入 `main`。只读、方案、暂停和待验收任务按用户约定停在对应阶段。
2. 推送前刷新 `rootify`，确认远端可快进，再用 `git push rootify main:main` 推送。推送后用 `git ls-remote --heads rootify refs/heads/main` 回读真实远端提交，与本地 `main` 核对，并检查适用的 CI。GitHub 默认只保留 `main`。确需远端审阅分支时，按约定在审阅结束后收尾。
3. 清理前确认分支无活动审阅或 worktree 依赖。用提交祖先关系，或已合入提交的完整文件快照，确认改动进入 `main`。归档需要保留的原提交、未提交文件和本地资料，并在隔离目录实际恢复校验。保留共用 `.git` 和仍被进程引用的依赖。只解除旧目录的分支占用时，让它停在同一个提交的 detached HEAD，并核对文件与索引。

## 更新工作台前确认加载版本

本地与 GitHub 对齐后，按授权更新工作台。启动、接续或验收生产任务前，从启动日志或运行记录核对实际进程的代码提交、工作目录及有效规则版本。运行版本与本次主线要求一致后才派发。旧任务接续沿用其冻结规则，规则升级另行确认。进程版本无法核实时，先保留任务状态并排查启动来源。重启、切换服务和实跑按照当次授权执行。
