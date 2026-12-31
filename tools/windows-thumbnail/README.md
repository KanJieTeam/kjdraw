# KJDraw 的 Windows DXF 缩略图处理器

这是独立的 Windows x64 COM 组件，使用 .NET Framework 4.x 和系统 GDI。它读取资源管理器提供的流，直接绘制文件中的几何，返回 32 位 RGB DIB。组件无需启动 KJDraw，也不会访问外部参照、读取字体或发起网络请求。

## 获取组件

从 KJDraw 源码发行版取得整个 `tools/windows-thumbnail` 目录。npm 包不含该目录。这里提供源代码、本地构建脚本和自测程序，没有安装器或卸载器。开发者验证渲染时无需管理员权限，也无需注册 COM。

## 本地构建和自测

使用 Windows x64 和 PowerShell，确认本机有 .NET Framework 4.x 的 64 位编译器。仅安装现代 .NET SDK 不一定提供该编译器。在项目根目录运行以下命令。

```powershell
Test-Path "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& .\tools\windows-thumbnail\build.ps1
```

输出位于 `tools/windows-thumbnail/bin/`。可供部署的构建产物是 `KJDraw.Thumbnail.dll`。构建与测试均不会写入注册表，不会更改文件关联。

`ThumbnailSelfTest.exe` 使用 Windows 的 `SHCreateMemStream` 构造合成 DXF，通过 COM 接口的方法表调用初始化和渲染。它检查重复初始化、无效尺寸、位图尺寸、DIB 位深及实际图形像素，并释放每个句柄。5 种几何各测试 64、256、2048 像素请求，另有 5 个错误、隐藏或纸空间输入。此测试没有覆盖 Explorer 的实际 COM 激活、缩略图缓存及卸载流程。

首次构建会自动运行自测。若要单独复测，请把 DLL 与测试程序放在同一目录，运行以下命令。

```powershell
& .\tools\windows-thumbnail\bin\ThumbnailSelfTest.exe
if ($LASTEXITCODE -ne 0) { throw 'Windows thumbnail self-test failed' }
```

通过时输出 `PASS: COM stream and thumbnail vtables, 15 rendered DIBs, 5 rejected streams.`。自测直接实例化处理器，调用两个 COM 接口的方法表，不依赖本机的 DXF 图纸。测试成功仅说明进程内的接口和渲染通过。若只执行过上述构建和自测，清理本次生成的 DLL 和测试程序即可，不需要注销组件。

## 只读检查注册内容

在项目根目录使用 64 位 RegAsm 的 `/regfile` 选项导出文本预览。下例不写注册表。请保留 `/regfile`，不要将输出导入注册表。

```powershell
$regasm = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\RegAsm.exe'
$dll = (Resolve-Path .\tools\windows-thumbnail\bin\KJDraw.Thumbnail.dll).Path
$preview = Join-Path $env:TEMP ("KJDraw-thumbnail-{0}.txt" -f [guid]::NewGuid())
& $regasm $dll /nologo "/regfile:$preview" /codebase
if ($LASTEXITCODE -ne 0) { throw 'Registration preview failed' }
Get-Content -LiteralPath $preview
```

默认构建的程序集版本为 `0.0.0.0`，没有强名称或 Authenticode 签名。带 `/codebase` 预览时，RegAsm 会对无强名称程序集给出 RA0000 警告。请检查类名 `KJDraw.Thumbnail.DxfThumbnail` 和 CLSID，预览中的 CodeBase 指向本次构建路径。该预览仅包含 COM 类注册信息，不会添加 DXF 缩略图关联。详见 [RegAsm 参数和版本处理](https://learn.microsoft.com/en-us/dotnet/framework/tools/regasm-exe-assembly-registration-tool)。

## 可选部署约定

以下是安装程序维护者需要实现并验证的部署流程。普通开发者完成自测后即可停止。当前源码包未提供自动注册、升级、卸载或回滚工具，默认 DLL 不作为已验收的生产安装包分发。

1. 在有授权的 Windows x64 测试机上，先确认目标用户、注册范围、64 位注册表视图和写入权限。记录 `HKCR\.dxf\ShellEx\{E357FCCD-A995-4576-B01F-234630154E96}` 的实际来源、原键和默认值是否存在、值类型及内容。HKCR 是合并视图，需区分用户与计算机范围。已有其他 CAD 处理器时默认保留，只有明确选择替换时才继续。
2. 为正式程序集设置可区分的版本号，使用受控的强名称密钥和发行签名流程。强名称与发布者签名用途不同。将 DLL 安装到受保护的固定目录，记录程序集版本、校验值及路径。使用 64 位 .NET Framework RegAsm 或等效安装逻辑注册类 `{60D76E10-703E-4083-9362-B81847CE487D}`。若采用 CodeBase 方式，安装后不得随意移动 DLL。
3. 先验证目标类可以由 COM 激活，再将上述 DXF 缩略图关联的默认字符串设为该 CLSID。保留原有打开程序和 Windows 默认进程隔离。通知系统刷新文件关联，并用新文件名的合成文本 DXF 检查大图标、不同尺寸和内容更新后的缓存刷新。保留旧版本和回滚记录直至验收通过。

## 卸载和失败回滚

- 在安装失败、升级失败或用户选择卸载时，按已完成步骤逆序撤回。读取与安装时同一范围、同一视图中的关联。只有当前默认值仍指向本组件时才恢复备份。若其他程序已经接管，保留它的值。
- 若原来有默认值，恢复其原始类型和内容。若原来没有默认值，仅移除本次新增的默认值。只清理本次新建且已空的处理器子键，保留其他键、值和 `.dxf` 打开方式。
- 确认没有其他已安装版本或关联仍依赖待移除的版本后，使用原安装时相同位数的 RegAsm 对对应版本的 DLL 执行 `/unregister` 或等效卸载操作。卸载旧版本前要核对版本和路径，避免影响已接管的新版。若为升级回滚，恢复原版本的 DLL、类注册和关联，再检查能否加载。
- 注销成功并且文件不再被占用后才清理安装程序拥有的文件。失败时保留 DLL 和部署记录以便重试。通知系统刷新关联，用新合成文件复核原处理器或默认图标。缓存中残留的旧图不能作为卸载成功的证据。

资源管理器实际加载、不同账户下的关联优先级、缓存刷新、升级和卸载仍需在授权环境中验证。

## 支持范围

- 文本 DXF 模型空间的直线、圆、圆弧、点、带凸度的轻量多段线。跳过隐藏实体、关闭与冻结图层、纸空间和其他实体。圆弧按角度采样。按所有可用图元的范围等比居中，统一使用深色线条。
- 输入限制为 16 MiB，最多 20 万条渲染线段，返回位图边长至多 1024 像素。无有效几何或超出限制时返回错误，由系统使用其他显示方式。
- 未展开块、外部参照、三维坐标变换、填充、尺寸与文字。未支持 DWG、二进制 DXF 或 KJD。该组件仅提供文件缩略图，不提供预览窗格交互。

参考微软文档 [Thumbnail Handlers](https://learn.microsoft.com/en-us/windows/win32/shell/thumbnail-providers)、[Initialize](https://learn.microsoft.com/en-us/windows/win32/api/propsys/nf-propsys-iinitializewithstream-initialize) 和 [GetThumbnail](https://learn.microsoft.com/en-us/windows/win32/api/thumbcache/nf-thumbcache-ithumbnailprovider-getthumbnail)。
