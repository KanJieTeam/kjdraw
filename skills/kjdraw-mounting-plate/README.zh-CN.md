# 安装板审阅

[English](README.md) | 简体中文

[本技能](SKILL.md)让智能体每轮提出一项可审阅的修改。宿主先调用 `registerPlateAgent(sdk)`，再为毫米图纸创建完整模式的 `KJAgentToolSession`。仅向智能体提供 `cad_read_drawing`、`cad_read_plate` 和 `cad_propose_plate`。审阅人身份和审批按钮由宿主管理。

## 用合成数据走完五轮

按顺序使用[五条操作样例](assets/operations.json)。每轮先重新读取图纸和安装板 A1，再生成预览，分别审批。

| 请求 | 预期结果 |
| --- | --- |
| 新建 200 × 120 毫米的 A1，布置两行三列孔 | 六个编号的 Ø10 孔、尺寸和坐标表 |
| 把 2 号孔移至 (110, 28) | 只改圆、编号和两个坐标单元格 |
| 将板宽改为 250 毫米 | 2 号孔保持在 (110, 28) |
| 在表格中将第 3 行坐标改成 (205, 21) | 3 号孔同步移动 |
| 将 1、4 号孔的直径改为 14 毫米 | 数量表显示四个 Ø10、两个 Ø14 |

拒绝提案后，图纸版本应保持不变。审批前图纸发生变更时，需重新读取并预览。保存为 KJD 可保留参数和关联关系。

从仓库根目录运行 `npm run check:skill -- skills/kjdraw-mounting-plate`。该测试直接调用 SDK 工具，其中两次编辑启用仓库中的 WASM，全程不请求模型。真实 DeepSeek 验收需单独启动，会产生模型费用，操作方法见仓库的 `docs/engineering-agent.md`。合成样例按 Apache-2.0 协议提供。
