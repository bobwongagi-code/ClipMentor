# ClipMentor 交接

## 当前入口

- 依照 [主线工作规则](AGENTS.md) 找实际检出 `main` 的目录。GitHub 主线为 `bobwongagi-code/ClipMentor` 的 `main`，本地遥控名 `rootify`。实跑前回读进程实际提交、工作目录和有效规则。
- 工作台 **审蓝图** 绑定已保存的候选版本、实际画面和对应独立审核原文。蓝图可看与获准制作各自判断。
- 正式 JUDYDOLL 停在检查点 19，实际送审候选为修订 18（`v3-eadcc232`）。人工确认稿为 `v3-57b78e4e`。修订 17 和原始 502 保留为对照。
- Green Makes 新素材隔离首轮使用普通工作台上传和确认入口，识别 `5.77m` 播放、`8.59k` 销量及 `RM115.91k` 成交额。启动记录绑定 `71c06873`、`creator-teaching-v3`、`picture-phases-v1`，自动返修额度 0。真实首稿 `v3-95fef09f` 完成四组及双片尾，送审 19 张图。停在检查点 16。第 1、2、4 组口播与画面通过。第 3 组口播漏掉检查沾染的用途。人工重取帧 15 和 16 并核对实际送审哈希，两帧都可见杯子和唇面。原判将第 16 帧认成手背试色，这项判断有误。原稿和审核原文都保留。

### Blueprint delivery implementation and verification

| 核验方向 | 当前证据 |
| --- | --- |
| 版本和原判 | 修订 18 按实际工作台 HTTP 入口读回，旧修订返回 409。原文 8,641 字与保存原判逐字一致，停机候选可见，制作按钮仍未获授权。 |
| 原片与画面 | 修订 18 第 2 组分别显示外颊、鼻梁侧、鼻翼旁、眼下及总览。鼻翼旁只支持区域判断。人工确认稿保留登记的历史范围。两种板式逐图比对同候选已选帧和短标。 |
| 作者输入 | 同源携带已确认选择、实际画面和边界。异源从当前素材建立判断。Green Makes G3 的遮挡只支持可见位置变化和移开后可查看的表面。真实作者输入与范例读取均已零调用回放。写稿入口现已直读本组已登记的买家问题，并要求核对所选窗口的进出点。 |
| 独立审核与停机 | 修订 18 的单次隔离视觉复核定位第 1 组闭盒入点和第 3 组示范工具仍在画内，原判和观察 502 分开保留。仅表达意见可随稿，缺图或静帧不足明确待核。新请求将编号和所属组紧贴每张图发送，已保存回执继续按原版回读。返修耗尽时工作台直接显示原因和上限，审核原文仍可回读。 |
| 成本与回归 | JUDYDOLL 同样本取帧 77 次降到 52 次。修订 18 单次视觉复核送 24 张图，图片编码 1,500,148 字节。Green Makes 同稿离线对照，整份 12 图、524,224 字节，局部 G3 3 图、134,180 字节。两组测量分别记账。Green Makes 整条首轮从上传到回执 655 秒，任务建立到蓝图结构完成 545 秒。预审和独立审核各发一次。独立审核 101 秒、19 图、792,888 编码字节。分析与写稿分别产生 21 和 50 次模型往返。 |

## 维护入口

- [蓝图验收与阅片指南](docs/clipmentor-blueprint-review.md)
- [规则验收及其证据目录](CLIPMENTOR_RULE_ACCEPTANCE.md)
- [状态机回归与维护交接](CLIPMENTOR_STATE_HANDOFF.md)
- [历次交接、事故和完整验收记录](CLIPMENTOR_HANDOFF_HISTORY.md#blueprint-delivery-implementation-and-verification)

已有保存稿和原判以项目归档为准。停机先回读已保存版本与原始回执。技术恢复沿用绑定请求和操作记录。局部返修保留其他组的可见画面、已审原句及证据，也不重新判读它们。生产回归入口为 `npm run verify:clipmentor-production`，蓝图和口播审核分别使用 `npm run verify:clipmentor-blueprint` 与 `npm run verify:clipmentor-copy-review`。

## 本地证据定位

运行资料在 `/Users/wangbo5/.openchatcut/clipmentor-delivery-audit.WBus5yEv`。

- `green-makes-authorized.Iv9jIijL` 有同一修订的工作台蓝图、两份审核原文、19 帧绑定、用时、终态和写稿交接回放。
- `green-makes-occlusion.HMYIeWl2` 有原片遮挡对照、作者入口、502 正反例和同稿取帧成本。
- `r18-current-main.ulXnWnZO` 有修订 18 的现行主线 HTTP 读回。两版原片逐组比对和此前隔离视觉审核原文见 `冻结方案-实施验收/最终复验`。
