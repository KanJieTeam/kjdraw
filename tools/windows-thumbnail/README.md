# KJDraw 的 Windows DXF 缩略图处理器

这是独立的 Windows x64 COM 组件，使用 .NET Framework 4.x 和系统 GDI。它读取资源管理器提供的流，直接绘制文件中的几何，返回 32 位 RGB DIB。组件无需启动 KJDraw，也不会访问外部参照、读取字体或发起网络请求。

## 本地构建和自测

在项目根目录执行以下 PowerShell 命令。

```powershell
& .\tools\windows-thumbnail\build.ps1
```

输出位于 `tools/windows-thumbnail/bin/`。可供部署的构建产物是 `KJDraw.Thumbnail.dll`。构建与测试均不会写入注册表，不会更改文件关联。

`ThumbnailSelfTest.exe` 使用 Windows 的 `SHCreateMemStream` 构造合成 DXF，通过 COM 接口的方法表调用初始化和渲染。它检查重复初始化、无效尺寸、位图尺寸、DIB 位深及实际图形像素，并释放每个句柄。5 种几何各测试 64、256、2048 像素请求，另有 5 个错误、隐藏或纸空间输入。此测试没有覆盖 Explorer 的实际 COM 激活、缩略图缓存及卸载流程。

## 可选部署约定

如需在受控 Windows x64 环境集成，安装程序需完成以下操作。

1. 将程序集部署到受保护的固定安装目录，并按部署政策签名。使用 64 位 .NET Framework 对应的 RegAsm 或等效安装逻辑为程序集注册 COM 类，确保程序集可由 CLR 定位。类的 CLSID 为 `{60D76E10-703E-4083-9362-B81847CE487D}`。
2. 记录目标文件类型原有的缩略图处理器配置，避免覆盖用户已有的 CAD 组件。将 `HKCR\.dxf\ShellEx\{E357FCCD-A995-4576-B01F-234630154E96}` 的默认字符串设置为上述 CLSID，保留默认打开程序及 Windows 的进程隔离。
3. 在有授权的测试机上用合成 DXF 验证资源管理器大图标、不同尺寸和文件更新后的缓存刷新。卸载时仅在该项仍指向本组件时恢复原值，随后注销组件。

## 支持范围

- 文本 DXF 模型空间的直线、圆、圆弧、点、带凸度的轻量多段线。跳过隐藏实体、关闭与冻结图层、纸空间和其他实体。圆弧按角度采样。按所有可用图元的范围等比居中，统一使用深色线条。
- 输入限制为 16 MiB，最多 20 万条渲染线段，返回位图边长至多 1024 像素。无有效几何或超出限制时返回错误，由系统使用其他显示方式。
- 未展开块、外部参照、三维坐标变换、填充、尺寸与文字。未支持 DWG、二进制 DXF 或 KJD。该组件仅提供文件缩略图，不提供预览窗格交互。

参考微软文档 [Thumbnail Handlers](https://learn.microsoft.com/en-us/windows/win32/shell/thumbnail-providers)、[Initialize](https://learn.microsoft.com/en-us/windows/win32/api/propsys/nf-propsys-iinitializewithstream-initialize) 和 [GetThumbnail](https://learn.microsoft.com/en-us/windows/win32/api/thumbcache/nf-thumbcache-ithumbnailprovider-getthumbnail)。
