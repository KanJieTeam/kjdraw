# Windows 文件管理器的 DXF 缩略图

这个独立组件在 Windows x64 上为当前用户提供文本 DXF 缩略图。工具默认只预览，实际安装和卸载都需要显式指定 `--apply`。已有其他 CAD 缩略图处理器时，安装会停止。工具没有强制覆盖选项，不更改 DXF 的默认打开程序。

## 构建和预览

从 KJDraw 源码发行版取得整个 `tools/windows-thumbnail` 目录。npm 包不含此目录。使用目标用户自己的 64 位 PowerShell 和普通账户，确认本机有 .NET Framework 4.x 编译器。仅安装现代 .NET SDK 不一定提供该编译器。

在项目根目录运行下列命令。检查编译器的第一条命令应返回 `True`。

```powershell
Test-Path "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& .\tools\windows-thumbnail\build.ps1
$setup = '.\tools\windows-thumbnail\bin\ThumbnailSetup.exe'
& $setup status
& $setup install
```

构建会生成安装工具、处理器 DLL 和测试程序，并自动运行两组隔离自测。构建不会注册扩展。保留整个 `bin` 目录以便验证和卸载，包括 `probe` 子目录。后面的命令沿用上面定义的 `$setup` 变量。

| 状态 | 含义 |
|---|---|
| `Absent` | 当前用户没有安装记录，未发现占用。 |
| `Installed` | 安装记录、DLL 校验值和注册内容相符。需要另行验证实际 COM 激活。 |
| `Blocked` | 已有其他处理器、相同 CLSID 或无安装记录的 DLL。请保留现状并核对来源。 |
| `Changed` | 安装后出现文件或关联变动。先检查输出，再决定是否卸载。 |

## 安装和验证

确认预览路径和用户身份后，在有授权的 Windows 测试环境执行以下命令。默认构建的程序集版本为 `0.0.0.0`，没有强名称和 Authenticode 签名。安装前请确认源码可信，正式分发前由发布方执行版本管理和签名流程。

```powershell
& $setup install --apply
if ($LASTEXITCODE -ne 0) { throw 'Thumbnail install failed' }
& $setup verify
if ($LASTEXITCODE -ne 0) { throw 'Thumbnail verification failed' }
```

工具在 `%LOCALAPPDATA%\KJDraw.DxfThumbnail` 存放 DLL 和 `installation.txt`。安装时检查当前用户的 DXF 选择、文件类型、系统文件关联及已有的 COM 类。只写入 `HKCU\Software\Classes` 下的两处配置。

- `CLSID\{60D76E10-703E-4083-9362-B81847CE487D}` 提供 x64 托管 COM 类及其 `InprocServer32` 项。CodeBase 指向安装副本。请勿移动该副本。
- `.dxf\ShellEx\{E357FCCD-A995-4576-B01F-234630154E96}` 仅在单独的测试进程成功激活 COM 类并从合成 DXF 流生成缩略图后才写入。工具随后通知 Shell 刷新文件关联。

`status` 只检查文件与注册内容。`verify` 会再调用独立的 COM 激活测试进程。成功后，请在资源管理器中使用新文件名的合成文本 DXF，切换大图标和超大图标，编辑几何后核对缓存刷新。系统设置为「始终显示图标，从不显示缩略图」时不会展示缩略图。

## 卸载、更新与故障恢复

先预览，再确认卸载。若打开了新的 PowerShell 窗口，请重新设置 `$setup`。

```powershell
$setup = '.\tools\windows-thumbnail\bin\ThumbnailSetup.exe'
& $setup uninstall
& $setup uninstall --apply
& $setup status
```

- 卸载仅移除与本次安装记录相符的值和文件。工具从不替换现有缩略图处理器，因此无须恢复被覆盖的第三方 CLSID。若后来由其他程序接管，保留该程序的关联。此时卸载后的状态可能显示 `Blocked`。
- 保留原有的空键及其他程序的项。仅清理本次新增且仍为空的子键。安装记录丢失、DLL 被替换或 COM 注册内容变更时，工具会停止破坏性操作。请核对来源，不要直接删除整个 `.dxf` 或 `CLSID` 键。
- 安装中遇到复制、注册、激活或关联失败会逆序撤回本次变更。卸载遇到注册表写入失败或 DLL 占用时会尝试恢复原有注册项。若回滚未完成或进程意外退出，请保留安装记录，运行 `status`，关闭使用该文件的预览窗口，再预览并重试卸载。
- 更新前保留原构建目录，先卸载旧版本再装新版。新版不适用时，卸载新版并用保留的旧构建重新安装。同一文件重复安装不会创建第二份注册。
- 若只执行过构建、隔离自测和预览，无须卸载。命令退出码 0 表示执行成功，1 表示操作失败，2 表示命令参数有误，3 表示状态检查发现冲突或变更。

## 离线验证与实测边界

可以单独复测，无须安装，也无需访问实际 CAD 图纸。

```powershell
& .\tools\windows-thumbnail\bin\ThumbnailSelfTest.exe
if ($LASTEXITCODE -ne 0) { throw 'COM self-test failed' }
& .\tools\windows-thumbnail\bin\SetupSelfTest.exe
if ($LASTEXITCODE -ne 0) { throw 'Setup self-test failed' }
```

- `ThumbnailSelfTest.exe` 直接实例化处理器，以 Windows 的 `SHCreateMemStream` 创建合成流并调用两个 COM 接口的方法表。检查 15 张 32 位 DIB 的尺寸和图形像素以及 5 个需拒绝的输入。
- `SetupSelfTest.exe` 使用进程内模拟注册表和独立测试目录，实际复制及移除文件。检查安装、卸载、重复执行、预览、16 个写入故障点、激活失败、文件占用、校验失败、原有处理器、并发接管及安装记录缺失。此模式不会向资源管理器发出通知。
- 本轮只运行以上两类隔离测试。未修改真实注册表或文件关联。当前用户真实安装后的 COM 激活、资源管理器加载、缩略图缓存刷新、权限策略和实际卸载仍需在授权环境中验证。

安装工具已经管理自己的注册信息。无需额外运行 RegAsm 或导入注册表文件。手动对无强名称的程序集使用 RegAsm 的 `/codebase` 可能出现 RA0000 警告，详见 [RegAsm 文档](https://learn.microsoft.com/en-us/dotnet/framework/tools/regasm-exe-assembly-registration-tool)。

## 文件范围

- 支持文本 DXF 模型空间的直线、圆、圆弧、点和带凸度的轻量多段线。跳过隐藏实体、关闭与冻结图层、纸空间和其他实体。按可用图元范围等比居中。无需启动 KJDraw，不访问外部参照、字体或网络。
- 输入限制为 16 MiB，最多 20 万条渲染线段，返回位图边长至多 1024 像素。没有可用几何或超出限制时交由系统显示其他图标。
- 未展开图块、外部参照、三维坐标变换、填充、尺寸与文字。未支持 DWG、二进制 DXF 或 KJD。组件仅提供文件缩略图，不提供预览窗格交互。

参考微软的 [Thumbnail Handlers](https://learn.microsoft.com/en-us/windows/win32/shell/thumbnail-providers)、[COM 类注册](https://learn.microsoft.com/en-us/dotnet/framework/interop/registering-assemblies-with-com)、[Initialize](https://learn.microsoft.com/en-us/windows/win32/api/propsys/nf-propsys-iinitializewithstream-initialize) 和 [GetThumbnail](https://learn.microsoft.com/en-us/windows/win32/api/thumbcache/nf-thumbcache-ithumbnailprovider-getthumbnail)。
