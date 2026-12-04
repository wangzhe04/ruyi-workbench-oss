# SR7 普通 Full 与 Slim 候选（2026-12-04）

两包均使用冻结源码 `29de2513057aef996fb0d6db8dafbeb2e22b63fd` 和 Windows x64 运行时。候选包内显示版本为 `3.0.1`。

## 离线包与验收范围

| Windows x64 离线包 | 字节数 | 文件数 | SHA-256 |
| --- | ---: | ---: | --- |
| Slim | 254,887,390 | 985 | `1b862b9edb710d98753395a3ab3a52b784afdba581bfd4515d0d397180a66776` |
| 普通 Full | 1,171,595,027 | 18,670 | `cb45c17fcf5e2da7ae5086accc395df476f143356a3b8e354c541a8605996b36` |

两个 ZIP 均逐件解压核对，605 个 Gemma 文件及应用、Node 和语义运行时在两包中逐字节相同。两包分别完成 55 项旧版升级、冷重启、备份恢复与回退检查，以及 10 个体验用例的 16 次最终执行。覆盖代理发送、同目录协作、批量记忆与线程操作、模型协议切换及可折叠的本轮变更。[验收总表](acceptance.json) · [Slim 包清单](slim/package.json) · [普通 Full 包清单](full/binding.json) · [共享文件比对](verification/shared-runtime.json) · [Slim 用例](slim/journeys/package-journeys.json) · [Full 用例](full/journeys/package-journeys.json)

两包的实际 Gemma 都通过冷启、重启、移除权重后的关键词降级以及恢复权重后的改述检索。本轮在真实应用服务和模型子进程上拦截并探测对外连接，Windows 宿主保持联网。Full 并发首轮出现状态接口超时和模型冷却，换至 C 盘独立数据目录并错开负载后，同包原生服务与模型均通过。首次超时的具体原因仍未确定。Full 首轮 Chrome 的首页排序检查曾读到空列表，随后完整重跑 Chrome 的 6 个用例，全部通过。[Slim 模型实测](slim/semantic.json) · [Full 首次观测](full/initial-run.json) · [Full 模型实测](full/offline-model.json) · [Full 浏览器首轮与复验](full/journeys/package-journeys.json)

普通 Full 的 ACC 离线安装、重复安装、配置保留和媒体验收通过。加密数据根中的两个独立遮盖试验均保留原图，提供方每次仅收到一张处理后的 PNG，选区内 7,680 个像素全黑，选区外 53,760 个像素原样保留。验收后重新对照 ZIP，安装目录的 18,670 个文件全部匹配。[ACC 实测](full/acc-install.json) · [媒体清单](full/media-verification.json) · [实包媒体验收](full/full-media-qualification.json) · [遮盖和回传](full/full-media-explicit-region.json) · [安装目录复核](full/post-test-tree.json)

整仓快通道首轮暴露了一处恢复测试时序问题。测试现等待真实的启动状态回调，再断言失败记录得到保留且只启动一次。该修正只涉及测试。最后一轮使用与离线包一致的产品树。[整仓回归与首轮记录](verification/regression.json)

## 重建源码附件

从冻结提交的仓库根运行以下命令。首次运行从清单列出的上游地址下载 37 个对象，同时核对长度和 SHA-256。缓存齐全后可以去掉 `--fetch` 离线重建。

```powershell
python dev-harness/lib/build-opencv-ffmpeg-sidecar.py --cache .cache/media-sources --output-dir .cache/ordinary-full --fetch
```

将生成的目录传给正式打包入口的 `-MediaSourcesRoot`，输入已验的 ACC 目录和 Gemma 配置目录。

```powershell
.\ruyi-workbench\tools\package-offline.ps1 -IncludeAcc -Variant full -MediaSourcesRoot .cache/ordinary-full -AccOfflineSource $acc -Gemma2Profile $gemma
```

源码附件共 185,666,470 字节，SHA-256 为 `ac32408f35c66791b53407c75e3b51f04842afa47c41ef17f8a2edd122e491e7`。已有缓存、从零联网下载和从成品提取构建器后离线重建，三份 ZIP 逐字节一致。覆盖更新沿用安装目录中和实际附件配套的清单，普通 Full 的新构建只接受新版。真实校验器对缺件、同名同大小的错误内容及旧版试制附件均返回失败。[复算记录](source/ordinary-full-source-reproduction.json) · [逐件复算](source/independent-source-readback.json) · [错误输入验收](verification/negative-source-validation.json)

## 包内组件与上游版本

| 包内组件 | 对应的来源和实测结果 |
| --- | --- |
| `opencv-python-headless` 5.0.0.93 | wheel 和 PyPI 发布文件摘要一致。扩展使用 OpenCV `40738fb1`，Windows wheel 配方来自 `b83046cd`。二进制中定位到文泉驿和两款 Rubik 字体的完整压缩字节，附件带有对应材料和许可证。|
| `opencv_videoio_ffmpeg500_64.dll` | 匹配上游二进制提交 `06dc20ca`，插件源码提交 `664c0098`，使用的 OpenCV 源码版本为 `a0a660fc`。实际插件写入并读回了 VP8、VP9、AV1 三种视频。|
| FFmpeg、libvpx、AOM | 分别对应 `n7.1`、`v1.16.0`、`v3.14.1`。三份代码归档中的常规文件与上游 Git 对象逐件匹配。|
| OpenH264 与 Intel IPP | 插件采用 OpenH264 2.5.0 的接口，实包没有可供其动态加载的 Cisco 编码 DLL。wheel 的构建信息报告 Intel IPP/IW 2026.0.0，附件包含所查供应商版本的声明、条款和包标识。|

微软编译器与 MinGW 的版本观察分别来自 wheel 扩展和独立 FFmpeg 插件。上游未提供此次能验证的原始 CI 环境、链接清单或相同 DLL 的重编译证明。验收范围为候选离线包及其源码附件。公开分发资格另行评审。[二进制与源码对应证据](source/opencv-ffmpeg-binary-source-correspondence.json) · [随包扩展的构建信息](source/opencv-build-information.txt)
