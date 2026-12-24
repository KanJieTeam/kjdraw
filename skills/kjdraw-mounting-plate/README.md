# Mounting plate review

English | [简体中文](README.zh-CN.md)

This [Skill](SKILL.md) guides an agent through one reviewed edit at a time. The host calls `registerPlateAgent(sdk)` before opening a full `KJAgentToolSession` on a millimeter drawing. Give the agent only `cad_read_drawing`, `cad_read_plate` and `cad_propose_plate`. Keep the reviewer identity and approval controls in the host.

## Try the synthetic example

Use the [five operations](assets/operations.json) in order. Read the drawing and plate A1 again before each proposal, then review and approve that proposal separately.

| Request | Expected evidence |
| --- | --- |
| Create A1 at 200 × 120 mm with two rows and three columns | Six numbered Ø10 holes, dimensions and a schedule |
| Move hole 2 to (110, 28) | The circle, label and two coordinate cells change |
| Set the width to 250 mm | Hole 2 stays at (110, 28) |
| Set row 3 to (205, 21) | Hole 3 moves to the row coordinates |
| Set holes 1 and 4 to Ø14 | Four Ø10 holes and two Ø14 holes |

Reject a proposal and check that the revision stays unchanged. If someone edits the drawing before approval, read the new revision and request another preview. Save as KJD to retain the plate relationships.

Run `npm run check:skill -- skills/kjdraw-mounting-plate` from the repository root. It calls SDK tools directly, including two edits with the repository's WASM artifact, and makes zero model requests. For the separate billable DeepSeek check, see the host instructions in `docs/engineering-agent.md`. The sample is synthetic and covered by Apache-2.0.
