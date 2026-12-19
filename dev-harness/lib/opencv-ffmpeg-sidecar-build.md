# OpenCV and FFmpeg sources for Ruyi Full

This archive records the source materials for the Windows x64 OpenCV headless wheel and the FFmpeg video-I/O plugin shipped in the SR7 ordinary Full candidate. The exact wheel, cv2.pyd, plugin DLL and upstream commits are identified in `opencv-ffmpeg-sidecar-inputs.json`.

## Rebuild this source archive

Keep `build-opencv-ffmpeg-sidecar.py`, `opencv-ffmpeg-sidecar-inputs.json` and this file in the same directory. From that directory, run the following command with Python 3.11 or later and a new output directory.

```console
python build-opencv-ffmpeg-sidecar.py --cache source-cache --output-dir rebuilt --fetch
```

For an offline rebuild, retain the populated cache and omit `--fetch`. The cache follows the relative paths in the JSON input list. The builder verifies the exact length and SHA-256 of each upstream input. It uses stored ZIP entries, fixed timestamps, Unix file modes and a fixed ordering. It prints the SHA-256 of the ZIP and of `SOURCE-MANIFEST.json`. The manifest binds every other archive member, including the builder, this guide, the input list and extracted notices.

## Wheel and plugin

The Windows ABI3 wheel is `opencv-python-headless` 5.0.0.93. Its PyPI source distribution, including the OpenCV source tree, packaging code, third-party notices and build metadata, is under `wheel/`. Its Windows workflow is taken from opencv-python commit `b83046cda41133f1bf2e73e99dba16a1248f103a`. The wheel repository's OpenCV gitlink is `40738fb16ceddb5fb3fea747585f7ce6abb0605b`. For a source build, unpack the sdist, use the Windows workflow for the build environment and set `ENABLE_HEADLESS=1` with contrib disabled before running `python -m pip wheel . --verbose` in the sdist root.

The FFmpeg plugin uses a separate upstream build. The published x64 DLL is in OpenCV's third-party repository at commit `06dc20cad65dc7fcf784f70c95d46750520889a7`. Its corresponding source commit is `664c0098dcb47b361f20c1d6a518653c23f5f2b5`. The full OpenCV tree for that build, commit `a0a660fcb1e58a295e6caa6aee64ed4d369b0181`, is under `opencv/`. The upstream plugin builds OpenCV core, imgproc and videoio. The `archives/` directory contains the FFmpeg n7.1, libvpx v1.16.0, AOM v3.14.1 and OpenCV source subsets published with the plugin.

The source repository's Dockerfile, shell scripts, MinGW toolchain files, OpenH264 wrapper, Windows resource script and upstream license are under `recipe/`. The upstream entry sequence is in `build_update.sh` and `ffmpeg/build_via_docker.sh`. The Docker entry, source setup, build flags and plugin linking steps are recorded alongside them. Upstream scripts use Git and some perform checkouts, commits or downloads. Consult them inside a separate build directory. Set up the OpenCV tree at the gitlink above, and use the upstream paths in `ffmpeg/download_src.sh` and `ffmpeg/make_mingw.sh` for the codec trees.

The third-party source repository publishes a 32-byte empty XZ stream under the OpenH264 header archive name. This archive preserves that upstream object. The separate `headers/codec/api/wels/` directory contains the four actual API headers at Cisco OpenH264 v2.5.0, with Cisco's license in `headers/LICENSE`. The runtime probe loaded the shipped plugin for VP8, VP9 and AV1. Its H.264 encoder requested the separate OpenH264 2.5.0 x64 DLL, which was absent in the tested Full payload. The plugin's Windows runtime-loading wrapper is under `recipe/ffmpeg/openh264_wrapper/`. For the header-only preparation path, populate the OpenH264 source tree's `codec/api/wels/` with the supplied headers before running the upstream build steps.

## Embedded fonts

The shipped `cv2.pyd` contains the complete compressed WenQuanYi Micro Hei font and both Rubik fonts. Their byte offsets and source paths are recorded in the input list. OpenCV's imgproc CMake recipe downloads WenQuanYi separately during the wheel build. The pinned `fonts/wenquanyi/` directory supplies the exact input, its upstream README and license. For an offline wheel build, set `OPENCV_UNIFONT_URL` to a directory URL ending in a slash that serves these bytes. The wheel sdist and the plugin's complete OpenCV source tree already carry `Rubik.ttf.gz`, `Rubik-Italic.ttf.gz` and `Rubik_OFL.txt` under `modules/imgproc/fonts/`. A complete embedded-font byte match was observed for the wheel's `cv2.pyd`; the three compressed sequences were absent from the shipped FFmpeg plugin DLL.

## Notices and evidence scope

The wheel reports Intel IPP and IPP IW 2026.0.0. OpenCV’s pinned IPPICV CMake recipe obtains the vendor’s precompiled Windows package. The original wheel notice refers to IPP 2021 Update 10. The three original 2026 texts under `notices/intel-ipp-2026/` supply the EULA, third-party notice and exact package identification from the matching vendor archive. The input list pins that archive and each selected member. The builder reads the vendor package as a notice source and includes only those three documents. The FFmpeg plugin build recipe explicitly turns IPP off. The public inputs provide no corresponding source for Intel’s proprietary static libraries.

The original source archives retain their embedded notices. Frequently needed top-level licenses and patent notices are also available under `notices/`. OpenCV's upstream plugin license and README are in `recipe/` and the wheel sdist includes its third-party license collection.

Archive reproducibility covers the source delivery ZIP. Reconstructing the original compiler environment and reproducing the shipped DLL bytes remain open. The upstream recipes use a base image tag and package installs that leave the original image digest, compiler package revisions and exact static runtime inputs unresolved. The input list identifies the binary observations independently of those remaining questions. Overall redistribution review and coverage of other Python distributions are separate release work.
