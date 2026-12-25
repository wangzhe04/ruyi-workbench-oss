**English version below.**

# 扫描件识字 0.2.0

现在可以把扫描件做成**可搜索的 PDF**了。它看上去和原来一样，但里面的文字能查找、能复制。

对如意说：「把 `D:\扫描\合同.pdf` 做成可以搜索的 PDF。」

## 新的功能

- **可搜索的 PDF。** 原件不会改动。照片和图片也会变成 PDF。已经读过的文件不用再读一遍。
- **HEIC 照片可以直接读了。** HEIC 是苹果等手机常用的照片格式。照片由 Windows 自己打开。
- **只要文字的程序，可以让结果取走后就删掉。** 没有人来取的，过一小时删掉，或者在组件下次启动时删掉。

用组件管理器安装，需要如意 3.1 或更新的版本。

## 请注意

- **复制到的是程序认出来的字，可能有错，页面上看不出来。** 复制数字以后请看一眼页面。
- 副本放在组件自己的文件夹里，回答里会说明位置。
- 设了权限保护的 PDF、有一页坏掉的 PDF，不做副本。
- 原件有数字签名（证明文件没被改过的电子签名）的话，签名在副本里失效。
- 照片里附带的拍摄地点、时间和手机型号不会带进副本。照片自带的色彩设置也不带过去，颜色可能有些不同。
- 如意开着隐私保护时，不读里面藏着文字的 PDF，这种副本也一样。原件照旧能读。
- 读 HEIC 照片要有 Windows 的两个附加组件：「HEIF 图像扩展」和「HEVC 视频扩展」。新的 Windows 11 一般自带。缺少时组件会说出它们的名字。可以去微软商店安装，也可以把照片另存为 JPG。
- 它仍然不读表格的格子，也不认手写。

## 测过什么

用真正的识别程序试过。

- 第一版：办公室样子的页面，有转过来的、歪的、倒着的。1329 行文字，副本里一行也没有少。
- 最后一版：七份很不一样的原件，其中有一份 600 dpi（很清晰）的扫描图和一张 HEIC 照片。一行也没有少。A4 的页面还是 A4。
- 300 页字很密的文件，做副本和核对副本一共多用大约 27 秒。

## 没有测过

- 真的扫描件。
- 真正的 iPhone 拍的照片。
- 在 Adobe Reader 和 WPS 里打开副本。
- 缺少那两个附加组件的 Windows。缺少时的提示只用损坏的文件试过。

---

# Scan text (扫描件识字) 0.2.0

You can now turn a scan into a **searchable PDF**. It looks like the original, but you can find and copy the words in it.

Say to Ruyi: "Make a searchable PDF of `D:\Scans\contract.pdf`."

## What is new

- **Searchable PDF.** The original is not changed. Photos and pictures become a PDF too. A file that was read before is not read again.
- **HEIC photos can be read.** HEIC is a photo format that iPhones and other phones often use. Windows opens these photos itself.
- **A program that only needs the words can have the result deleted once it has fetched it.** If nobody fetches it, it is deleted after an hour, or the next time the component starts.

Install it with the component manager. Ruyi 3.1 or later is needed.

## Please note

- **What you copy is what the program recognised. It can be wrong, and the page does not show it.** After copying a figure, look at the page.
- The copy is in the component's own folder. The answer names the place.
- A PDF with protected permissions, or with a damaged page, gets no copy.
- If the original has a digital signature (an electronic proof that the file was not changed), it is not valid in the copy.
- The place, time and phone model hidden in a photo are not put into the copy. The colour settings stored in a photo are left out too, so colours can differ somewhat.
- While privacy protection is on, Ruyi does not read PDFs with hidden text, and that includes these copies. The original can be read as before.
- HEIC photos need two add-ins of Windows: "HEIF Image Extensions" and "HEVC Video Extensions". A recent Windows 11 usually has them. If they are missing, the component names them. Get them from the Microsoft Store, or save the photo as JPG.
- It still does not read the cells of tables, or handwriting.

## What was tested

Tried with the real recognition program.

- First version: pages that look like office paper, some turned, tilted or upside down. Of 1,329 lines of text, none was missing in the copy.
- Final version: seven very different originals, among them a 600 dpi (very sharp) scan and a HEIC photo. No line was missing. An A4 page stays A4.
- For 300 pages with dense text, making and checking the copy takes about 27 seconds more than only reading the text.

## Not tested

- Real scans.
- A photo from a real iPhone.
- Opening the copy in Adobe Reader or WPS.
- A Windows without the two add-ins. The message about them was only tried with damaged files.
