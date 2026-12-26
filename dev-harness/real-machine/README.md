# RuyiCheck：真机验收包（给发包的人）

它在一台真实的 Windows 电脑上带着人把如意走一遍，记下结果。清单和出门条件在
`docs/optimization-plan/163-3.5-real-machines-20261225.md`。它不进如意的安装包。

## 打包

    node dev-harness/real-machine/pack.cjs --version 3.5.0 --out <输出文件夹>

得到 `RuyiCheck-3.5.0.zip`。默认带打包这台电脑的 `node.exe`，也可以用 `--node <node.exe>` 指定。
录音样例由打包电脑的 Windows 中文声音朗读生成（默认约 5 分钟；`--sound-seconds 0` 不生成）。
ZIP 和 `node.exe` 不提交进 git。

## 发出去之前

U 盘上放：`RuyiCheck-<版本>.zip`、如意的 Slim 和 Full ZIP（C 电脑另带上一版 Full）。
另外要带：VC++ 安装程序和组件管理器（A）、动作引擎和显卡版语音识别（B、C），见 163 号文第 1 节“前一晚的准备”。
B 电脑的 Full 放在 `C:\Ruyi`。

## 做的人怎么做

1. 把 `RuyiCheck-<版本>.zip` 解压到桌面。如意的 ZIP 放在它旁边。
2. 双击 `开始验收.cmd`。先按 1 或 2 选语言，再选是哪台电脑。
3. 每步做完按一个键：1 对、2 不对、3 跳过。不用打字。
4. 中途关掉或重启电脑没关系：再打开一次，选“接着做”。
5. 做完后屏幕上显示整份记录和文件位置。看一遍，把那一个 `ruyi-check-*.json` 发回来。

记录在 `RuyiCheck\record\` 里。里面只有数字、是和否、固定的几个词、版本号和校验值，
以及显卡和处理器的型号。没有路径、没有文字内容、没有日志、没有截图，程序也不会上传任何东西。

## 用完

删掉 `RuyiCheck` 文件夹就行。做过长路径那几步的电脑，另删用户文件夹下的 `ruyi-check-long`。
工作文件夹里名字以“验收样例”开头的几个文件和 `验收.txt` 也可以删，B 电脑另删桌面上的“验收文件夹”。它不写注册表。
