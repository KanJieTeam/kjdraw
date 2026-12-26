# 平面几何精度对照

## 一次完成本组验收

在仓库根目录运行以下命令。带 `--lab` 时还会执行相邻目录中的原始 13 例，只在已知且可信的实验目录下使用该选项。

```sh
node tests/precision-oracle/verify.mjs
```

脚本依次检查所列 SDK 几何模块的 JS 和声明产物、Rust 格式与编译、调试版和发布版测试、重建的 WASM、精度专项和 SDK 回归，以及五条执行路径的高精度对照。Cargo 使用临时目录中的独立 target，按锁文件离线构建 `kjcore` 和 `kjcore-wasm`。重建结果必须与 `web/public/kjcore/kjcore.wasm` 字节相同，Node 和浏览器各自计算实际加载镜像的 SHA-256。整个流程不会更新仓库内的生成文件。

需要已安装的项目依赖、Rust 工具链及其 `wasm32-unknown-unknown` 目标、Cargo 依赖缓存、Chrome 或 Chromium，以及能导入 `ezdxf` 的 Python 环境。SDK 编辑回归会调用 `ezdxf`。跳过测试、后端缺失、拒绝原因不一致和产物不一致都会使验收失败。

进度写入标准错误，成功后标准输出为 JSON。五条路径的统计相同，`oracle.operations` 只列一次，每一项是单条路径的计数。预期拒绝按错误名单列在 `oracle.rejected`。省略 `--lab` 时不执行外部脚本，`large46` 为 `null`。仓库内的 13 个同输入案例仍会在五条路径上验证。

统一验收还在同样的五条路径上运行单零半径圆专项。结果单列在 `pointCircles`，不会增加 `oracle` 的计数。两轮使用的 WASM 都必须与验收开始时读取的镜像一致。

## 单项检查

只运行合成对照时，Python 只依赖标准库。Windows 默认调用 `python`，其他系统使用 `python3`，可用 `KJDRAW_PYTHON` 指定解释器路径。

```sh
node tests/precision-oracle/run.mjs
node tests/precision-oracle/run.mjs --native --json
node tests/precision-oracle/run.mjs --native --browser
node tests/precision-oracle/run.mjs --point-circles --native --browser --json
node --test tests/precision-oracle/registered-line-circle.mjs
node tests/precision-oracle/benchmark.mjs --json
python -B tests/precision-oracle/oracle.py
```

默认分别调用 SDK 的 JS 实现和直接实例化的 WASM 适配器。`--native` 额外动态加载 `tests/precision-native.mjs`，调用 `runNative(cases)`。各端接收同序、独立复制的 `{op, args, options}` 数组。样本数来自 `synthetic.py` 的 `cases()`，新增合成样本应使用唯一 ID 和有限的 binary64 输入。

`registered-line-circle.mjs` 在每个线圆用例前注册真实 WASM，结束时注销。逐例核对原始导出的调用次数，并检查预期的四次错误返回，防止后端未注册时误跑 JS。

`--browser` 用 Playwright 在本机无头 Chrome 中重跑 JS 和 WASM。默认使用 Windows 标准安装路径，可用 `KJDRAW_CHROME_PATH` 指向其他 Chrome 或 Chromium 可执行文件。浏览器离线运行，只允许读取测试列出的 SDK 模块和指定 WASM。结果分别列在 `browser-js` 和 `browser-wasm` 下。

Node 和浏览器都直接传递原始容差对象。驱动不预先构造 `KJTolerance`，以便检查只给出单个字段时的默认值和无效字段的拒绝原因。专项测试另行覆盖已构造的 `KJTolerance` 实例。

原生验证使用独立的临时 Cargo 目录，只构建 `kjcore` 的 `precision_oracle` 示例。样本包含原始 13 例、固定种子的格网变换和混合尺度对照。混合尺度组为每个坐标分量与半径独立选择指数，覆盖次正规数、大坐标相减、相对容差达到 1 以及不同参数域。

驱动按解析值独立核对原始 13 例的输入、容差和期望结果。紧容差下的行列式为 1，线线交点位于两条线段的中点。八个线圆案例检查整数根和对应参数。三个圆圆案例检查外离、外切和长度为 1 的弦。即使保留原 ID，改变半径或遗漏紧容差也会在调用各后端前失败。

`wide-` 系列对照包含 72 个方向判定和 168 个相交案例。方向组移动一个最小次正规单位，验证面积阈值与相对阈值两侧的符号。求交组覆盖线线坐标或参数的半个最小单位、线圆和圆圆的近切与消去。驱动检查这些求交案例的点数，避免空结果或拒绝被当作构造测试。

同一工作树中的专项回归可在 PowerShell 运行。

```powershell
node --test tests/line-circle-precision.spec.mjs tests/closest-circle-precision.spec.mjs tests/adaptive-predicates.spec.mjs tests/precision-wasm-abi.spec.mjs tests/precision-mixed-scales.spec.mjs tests/precision-exchange.spec.mjs tests/precision-filter.spec.mjs
$env:CARGO_TARGET_DIR = Join-Path $env:TEMP 'kjcore-predicate-review'
cargo test --manifest-path runtime/kjcore-rs/Cargo.toml --locked -p kjcore -p kjcore-wasm
cargo build --manifest-path runtime/kjcore-rs/Cargo.toml --locked -p kjcore-wasm --target wasm32-unknown-unknown --release
Get-FileHash "$env:CARGO_TARGET_DIR/wasm32-unknown-unknown/release/kjcore_wasm.wasm",web/public/kjcore/kjcore.wasm
$candidate = "$env:CARGO_TARGET_DIR/wasm32-unknown-unknown/release/kjcore_wasm.wasm"
node tests/precision-oracle/run.mjs --native --wasm $candidate
node tests/precision-oracle/benchmark.mjs --wasm $candidate
```

图元的二进制分解、整数平方根和根式符号判定独立于轮廓证书模块。原始 WASM 接口 `orientation_2d` 保留严格方向符号。带容差的 SDK 路径使用新增的 `orientation_2d_with_tolerance`，对照程序会检查该导出，避免误测旧二进制。

兼容旧版 v1 镜像时，适配器会验证旧方向符号是否符合容差，冲突时抛出更新提示。求交结果会检查有限坐标、可区分的交点和参数占位。仅靠返回结构无法识别旧版已合并的交点，验收时应同时部署 SDK 和新镜像。

性能脚本在计时前比较两端的完整结果，再交替采样并报告每次调用的中位微秒数。普通输入、极端指数跨度、强消去和近切分开统计。比较候选产物时要在同一环境下复跑基线，计时不参与正确性判定。

## 快速排除无交

SDK 和 Rust 先检查输入有效性。求交过滤器只能提前返回空集。方向可能退化、数值范围超限或误差界内不能分离时，交给精确计算。基准中 `miss`、`miss-contained` 和 `miss-ray` 三组专门测量明确无交的情况。

过滤器要求非零坐标差和半径的绝对值在 [10⁻⁷⁰, 10⁷⁰]。取 ε = 2⁻⁵²，两个向量的 1 范数之积为 S。计算行列式时，每项经历两次坐标差舍入、乘法舍入和最后的相减舍入。以绝对乘积和估计误差，在上述范围内误差小于 4εS。用 64ε 留出合并误差界和比较时的舍入余量。直接与几何容差比较时还保留两倍余量。

- 线线先排除退化和可能投影的近平行情况。相对容差 r ≤ 1/2 时，1/(1−r) ≤ 1+2r。设 m 为绝对和相对容差的较大值，合法线段参数一定在 [−m, 1+2m] 之内。用分子和分母各自的误差界检查是否在区间之外，射线只检查下界。
- 线圆比较方向与圆心偏移的叉积绝对值和半径乘方向长度。仅在整条支撑线确定与圆分离时返回无交。
- 圆圆在外离或内含间距严格超过距离容差及舍入余量时返回无交。接近内切、外切或同心时继续检查原有容差条件。

线线判定中，极小容差乘以行列式仍可能下溢。独立于容差的舍入余量至少为 64ε × 10⁻¹⁴⁰，覆盖这部分损失。`filter_cases.py` 的 396 组样本覆盖普通无交、退化、相交、相消、近切、参数域和范围边界。另有 `precision-filter.spec.mjs` 对下溢、拒绝原因和近切坐标作解析断言。可用 `KJCORE_PRECISION_BASELINE` 指向含 `geometry/`、`errors.js` 和 `kjcore.wasm` 的旧版快照，在同一测试中复核两版。

## 预期值

`oracle.py` 向标准输出写一个 JSON 数组。每条记录包含 `id`、`op`、`args`、`options` 和 `expected`。方向取 `-1`、`0` 或 `1`，交点结果包含 `kind`、`points`、`parametersA`、`parametersB`，无限重合时附带 `infinite: true`。拒绝结果形如 `{"error":"DegenerateDirection"}`。

Python 直接把二进制浮点输入转成 `Fraction`，按 `primitives.rs` 的容差语义判定。方向和线线使用面积阈值，方向向量的长度平方与绝对及相对容差的较大值比较。线圆用垂足计算弦长，圆圆用根轴计算弦长，圆圆负弦高平方还需同时满足距离差与虚弦半高的容差条件。

参数域在舍入前裁剪。完全平方根按有理数处理，其余根用 `Decimal.sqrt` 的相邻值构造区间，逐次加倍精度，直到区间两端判定一致。坐标和参数各自舍入到 binary64，保留负零。

共线时，通常把两条线的定义域投影到 A 的主轴上求交。无交集时返回 `none`，单点接触时返回 `point`，有限重叠返回按 A 参数递增的两个端点。只有无界重叠才设置 `infinite: true`。共线结果沿用只给出 A 参数的约定。

近平行时，在直线、射线和线段的全部九种组合上都检查双向偏移。每个端点都按距另一方较近端点的距离计算相对尺度。两侧都满足共线容差时才投影。包含线段的投影仍以 A 的参数合并短区间，代表点可能随 A 的方向而改变。

线段参与投影且两方向的主轴不同时，在两个主轴上分别检查间隙。某个投影上的重叠不能抵消另一轴上超出容差的间隙。两个投影都通过后，仍按 A 的主轴生成结果并合并短重叠。`diagonal-gap-` 的 24 例覆盖接近 45° 时两侧都通过、仅 x 或 y 超限、x 超限而 y 重叠的情况，同时检查交换顺序。

两条射线使用共同投影轴。比较两方向在各轴上的分量乘积绝对值，选取较大者，相等时优先取 x。反向射线的有限重叠或间隙由两个起点限定，仅当两条射线各自的参数都允许时才合并为一个点。合并后保留 A 的起点。`ray-limit-` 的 96 例覆盖绝对和相对容差、正负间距、轴向和接近 45° 的方向，逐项核对两个输入次序。

两个共线定义域之间存在严格正的间隙时，分别用各自的参数原点和方向长度检查间隙。只有两侧都允许接触，才能合并为单点。若 B 在所选轴上投影为一个固定点，无法反求 B 参数，则沿用 A 的参数判定。已有正长度重叠仍按原有规则合并。`segment-gap-` 的 192 例与 `constant-gap-` 的 2 例检查这些边界。

相对参数容差沿用 `distanceFor(t)` 的定义。相对容差 r 小于 1 时，线段起点可以向外延伸 max(绝对容差, r)，终点可以向外延伸 max(绝对容差, r/(1−r))。因此在两者之间的窄区间内，反转线段可能改变是否接触。交换两个图元时，各自的参数原点不变。

若支撑直线有唯一交点，至少一侧精确参数在闭区间 [0, 1]，且所有线段参数都在该区间，双向偏移超限时就按各自定义域裁剪这个唯一交点，保留落在域内的交点及双侧参数。射线可以越过方向点，反向则仍检查起点容差。两组无界图元都须延长才能相交时，仍按近平行处理，双向偏移超限即无交。

`shallow-` 系列与 `remote-contact-` 覆盖四种交点、两种输入顺序、四种端点顺序和九种线域组合。Python 用端点有向面积判断异侧，并从 B 插值构造点。驱动另以解析值校验全部 288 组输入的点和两侧参数。

`extended-` 系列再覆盖 288 组射线和直线越过方向点的情况。背向射线先裁剪，即使其延长线参数会溢出也返回无交。正向交点坐标有限但参数溢出的情况单列为 `UnrepresentableIntersection`。

`offset-` 和 `shallow-miss-` 覆盖 256 组双向偏移与近失交。平行方向长度分别为 1 和 4 时，绝对面积容差为 ε，偏移为 ε/4 时可投影，再增加一个浮点单位即无交。浅角组另有 32 例将短线段改为直线或射线，检查正向延长后的交点、反向射线裁剪及两个参数的舍入。

正重叠长度使用局部参数间距，避免参数原点很远时把整段合并成一点。两个零半径圆在重合容差内时取中点。只有一个零半径时，若判定接触，始终取该圆的圆心。这样即使根轴垂足超出 binary64 范围，也能返回可表示的交点。

`single-zero-` 的 52 例覆盖原点、平移、最大有限数和次正规数，并交换两圆顺序。在圆心距 d 大于距离容差 ε 时，设正半径为 R，独立对照同时检查 |d−R| ≤ ε 和 |d²−R²| ≤ 2dε。外部近切受第一项限制，内部近切受第二项限制。

## 单零半径圆专项

`--point-circles` 只运行该专项。`point_circles.py` 用 Python 标准库生成 4838 组按 binary64 位模式去重的圆对。为避免依赖本机三角函数的末位舍入，斜向输入使用固定的方向系数。预期结果通过有理数比较独立求得。

圆心距 d 不超过容差 ε 时，只检查正半径 R 是否不超过 ε。106 组样本能检出误用近切条件的情况。对 d 大于 ε 的样本，192 组恰好满足起决定作用的容差边界，1519 组仅满足近切条件中的一项。

驱动将每组输入按两种顺序传给每个后端，交替使用正零和负零半径。每条路径都应有 6208 次单点接触、3468 次无交、零次拒绝。接触必须返回零半径圆心，坐标中的精确零规范化为正零，两组参数数组均为空。

## 读报告

`matchedResults` 包含方向、无交点和其他正常返回。点数与两组参数计数只累计完全匹配的结果。`expectedRejects` 和 `matchedRejects` 单列预期拒绝与原因一致的拒绝。`rejected` 按错误名统计预期和实际次数。

`--json` 输出机器可读报告。任一返回值、次序、参数、零的符号或拒绝原因不同，驱动按 ID 列出差异并以非零状态退出。后端执行失败或返回数量不符也会失败。差异详情中的负零显示为字符串 `"-0"`，预期值原始导出保留数字 `-0.0`。

## 面积与投影的独立回归

运行 `node --test tests/precision-measure.spec.mjs`。平移到 2²⁷ 的单位正方形仍应得到有向面积 ±1。直线轮廓按二进制输入的精确面积舍入，含 bulge 的圆弧补面积仍使用三角函数。

投影点、参数和垂距分别舍入。即使参数已舍入到端点，最近点也可能位于内部。回归覆盖超长线段、次正规距离和十进制端点。JS 以调用者的容差判断退化段，Rust 的距离接口保留原有的 1e-30 平方长度门限。

## 圆弧段面积与相消

```sh
node --test tests/precision-bulged-area.spec.mjs
node tests/precision-oracle/arc-area.mjs
```

第二条命令只依赖 Node 和 Python 标准库。Python 用 170 位十进制算术、半角公式和圆心角减去正弦的级数独立计算弓形面积。分别核对 SDK 单弧和闭合多段线的返回值，包括舍入到负零的情形。固定种子样本中有 2,134 组有限结果和 20 组预期溢出拒绝，分开统计。另有 1,792 组等长反向弧，通过交换坐标轴、反射和循环移位，验证相消后只剩直边有向面积。这些是合成压力测试，不衡量实际图纸的错误率。

最小反例的弦从 `[0, 0]` 到 `[2**28, 0]`，凸度为 `2**-30`。直接计算圆心角减去正弦会得到零，正确舍入后的有向面积为 `22369621.333333332`。SDK 先按凸度绝对值合并带方向的弦长平方，再用区间求和。若用到 6,144 位仍不能确定唯一的 binary64 结果，或结果溢出，会明确拒绝。许多不同凸度需要分别计算区间，成本高于重复凸度。该检查只覆盖 JS 的有向面积，不验证弧长、半径、轮廓拓扑或文件交换。

## 弧长、圆面积与中点

```sh
node tests/precision-oracle/measure.mjs
node --test tests/precision-length-filter.spec.mjs
```

第一条命令用 Python 标准库生成 8,751 个合成样本。中点和有向角使用有理数，弦长、圆周及弓形用十进制平方根、半角公式和反正切级数。分别按 170 和 230 位精度计算，两个参照舍入不一致时测试会停止。这种交叉核对只适用于给定样本。

在二进制浮点数中，起点为 2⁻⁶⁰、终点为 2π、半径为 2⁶⁰ 的顺时针圆弧长度应为 1。直接相减会丢掉起点。SDK 先精确算出相对于二进制 2π 的余数，最后才舍入。有整圆标志时另按数学圆周计算。弧段及混合路径的精算按区间逐级提高精度，同一舍入值尚不能确定时拒绝。纯直线折线继续委托给已注册的后端，内置实现的验算见下节。

第二条命令检查长路径的[快速求长和回退条件](length-filter.md)。例如在长 2⁵³ 的线段后接弦长 1 的微弧，微小弧长增量足以改变总长的舍入。两条路径共用部分 SDK 代码。注册 WASM 后重复测量也不能当作独立参照。

## 纯直线折线

```sh
KJDRAW_PATH_ORACLE=1 node --test tests/precision-line-length.spec.mjs
```

Python 在 2⁻¹⁰⁷⁴ 的整数格上计算弦长平方，用整数平方根分别给出整条路径的下界和上界，直到两端舍入一致。2,448 组路径各跑正序和反序，包含闭合边、恰在舍入中点及略大于中点的案例。分别核对 JS、原始 WASM、WASM 适配器和注册后的 SDK。后三种调用共享 Rust 代码。此处只测试可表示的有限总长。
