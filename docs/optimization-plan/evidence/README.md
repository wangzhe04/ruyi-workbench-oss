# 证据索引 / Index of the evidence

3.2 起，原始证据不再放在主干，这里只留发布检查、程序和测试要读的文件，以及它们的记录里点名的文件。其余的都在标签 [`v3.1.0`](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence) 里，一个没删，历史也没有改写。文档里的链接已经指到那里。

As of 3.2 the main line holds only the evidence that the release check, the program or the tests read, and what those records name. Everything else is in the tag `v3.1.0`, complete and unchanged. Links in the documents point there.

要在本机拿到某一份 / to get one of them on your computer:

```bash
git fetch origin tag v3.1.0
git archive -o evidence.zip v3.1.0 docs/optimization-plan/evidence/<名字 name>
tar -xf evidence.zip -C <空文件夹 empty folder>
```

重跑旧的研究脚本（`dev-harness/semantic`、`dev-harness/bench`），请在整份旧版本里跑，它们按仓库里的位置找文件： / Run the old research scripts inside a complete checkout of that version, they look for the files at their place in the repository:

```bash
git worktree add <新文件夹 new folder> v3.1.0
```

留下的清单里，有些也点名了已移走的文件；要逐项核对整份清单，请到标签里做。 / Some of the lists that stay also name files that left; check such a list as a whole at the tag.

**以后的规矩 / From now on:** 新的原始证据放进发布附件，主干只写结论、数字和 SHA-256。`dev-harness/unit/evidence-budget.test.js` 看着总量。 / New raw evidence goes to release attachments; the main line gets the conclusion, the numbers and a SHA-256.

| 名字 / Name | 文件 / Files | 大小 / Size | 留在主干 / Here | git 编号 / Object at `v3.1.0` |
|---|---:|---:|---:|---|
| [3.1-closeout-20261102](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/3.1-closeout-20261102) | 146 | 13.3 MB |  | `febaddeee984` |
| [3.1-closeout-20261102.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/3.1-closeout-20261102.json) | 1 | 0.1 MB |  | `b23ef0422873` |
| [3.1-closeout-validation-20261102](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/3.1-closeout-validation-20261102) | 10 | 0.2 MB |  | `f4a388205b28` |
| [3.1-resume-20261026](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/3.1-resume-20261026) | 415 | 2.5 MB |  | `53c33c318bc0` |
| [3.1-resume-20261026.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/3.1-resume-20261026.json) | 1 | 0.3 MB |  | `889cb8aede0d` |
| [acceptance-631-20261115](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/acceptance-631-20261115) | 49 | 7.7 MB |  | `7e195018025e` |
| [acceptance-fast-final-20261115](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/acceptance-fast-final-20261115) | 16 | 0.6 MB |  | `65ac768bab4d` |
| [acceptance-fast-final-20261115.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/acceptance-fast-final-20261115.json) | 1 | 18 KB |  | `849222d0b1df` |
| [acceptance-flaky-20261115](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/acceptance-flaky-20261115) | 41 | 38 KB |  | `c6782fd95caa` |
| [acceptance-flaky-20261115.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/acceptance-flaky-20261115.json) | 1 | 33 KB |  | `0ec74c90320d` |
| [acceptance-flaky-final-20261115](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/acceptance-flaky-final-20261115) | 8 | 9 KB |  | `c77617c8868c` |
| [acceptance-flaky-final-20261115.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/acceptance-flaky-final-20261115.json) | 1 | 7 KB |  | `87a9a36abcdd` |
| [acceptance-flaky-postfix-20261115](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/acceptance-flaky-postfix-20261115) | 9 | 16 KB |  | `930c6e126630` |
| [acceptance-flaky-postfix-20261115.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/acceptance-flaky-postfix-20261115.json) | 1 | 7 KB |  | `4f23d543951a` |
| [acceptance-followup-20261115](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/acceptance-followup-20261115) | 41 | 0.5 MB |  | `23553930db30` |
| [acceptance-followup-20261115.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/acceptance-followup-20261115.json) | 1 | 24 KB |  | `b2f95d1de8ea` |
| [acceptance-round2-20261115](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/acceptance-round2-20261115) | 43 | 31 KB | 1 | `470a6fa03aa3` |
| [acceptance-round2-20261115-verdicts.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/acceptance-round2-20261115-verdicts.json) | 1 | 3 KB |  | `641e9fcdacfb` |
| [acceptance-round2-20261115.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/acceptance-round2-20261115.json) | 1 | 34 KB |  | `a7c4dcd52bb6` |
| [active-development-checkpoint-20261030](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/active-development-checkpoint-20261030) | 57 | 3.8 MB |  | `5e2144304801` |
| [active-development-checkpoint-20261030-review-addendum.json.gz](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/active-development-checkpoint-20261030-review-addendum.json.gz) | 1 | 0 KB |  | `e08a509421b5` |
| [active-development-checkpoint-20261030-review-original.json.gz](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/active-development-checkpoint-20261030-review-original.json.gz) | 1 | 1 KB |  | `ce017969ce80` |
| [active-development-checkpoint-20261030-review.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/active-development-checkpoint-20261030-review.json) | 1 | 2 KB |  | `1d23cfc0dc96` |
| [active-development-checkpoint-20261030.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/active-development-checkpoint-20261030.json) | 1 | 30 KB |  | `b592d21166c2` |
| [anthropic-cache-first-unit-red-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/anthropic-cache-first-unit-red-20261113.json) | 1 | 1 KB |  | `d11525013bc3` |
| [anthropic-cache-layers-comparison-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/anthropic-cache-layers-comparison-20261113.json) | 1 | 2 KB |  | `e95f7fa0b3f4` |
| [anthropic-cache-layers-credential-scan-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/anthropic-cache-layers-credential-scan-20261113.json) | 1 | 0 KB |  | `03c5e942e441` |
| [anthropic-cache-layers-e2e-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/anthropic-cache-layers-e2e-20261113.json) | 1 | 1 KB |  | `bdb3add6a830` |
| [anthropic-cache-layers-fast-first-red-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/anthropic-cache-layers-fast-first-red-20261113.json) | 1 | 1 KB |  | `a4ebb755bc31` |
| [anthropic-cache-layers-first-reds-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/anthropic-cache-layers-first-reds-20261113.json) | 1 | 6 KB |  | `6e98a2a9954a` |
| [anthropic-cache-layers-legacy-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/anthropic-cache-layers-legacy-20261113.json) | 1 | 0 KB |  | `d116fdcdddaa` |
| [anthropic-cache-layers-review-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/anthropic-cache-layers-review-20261113.json) | 1 | 2 KB |  | `cbcb7d640dd4` |
| [anthropic-cache-layers-static-final-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/anthropic-cache-layers-static-final-20261113.json) | 1 | 16 KB |  | `feeb6bee3ffd` |
| [anthropic-cache-layers-validation-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/anthropic-cache-layers-validation-20261113.json) | 1 | 21 KB |  | `3c1d61cf4b10` |
| [anthropic-cache-probe-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/anthropic-cache-probe-20261113.json) | 1 | 1 KB |  | `b0e3dbe0fc0f` |
| [anthropic-cache-review-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/anthropic-cache-review-20261113.json) | 1 | 2 KB |  | `82f0ee31237a` |
| [anthropic-cache-static-final-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/anthropic-cache-static-final-20261113.json) | 1 | 16 KB |  | `a18a234f84b5` |
| [anthropic-cache-validation-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/anthropic-cache-validation-20261113.json) | 1 | 3 KB |  | `701ebe625506` |
| [audio-policy-send-fix.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/audio-policy-send-fix.json) | 1 | 4 KB |  | `fa7b4f02c57d` |
| [c2-human-decisions-r5-20261101](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/c2-human-decisions-r5-20261101) | 649 | 12.5 MB |  | `153d5a4431a7` |
| [c2-human-decisions-r5-20261101.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/c2-human-decisions-r5-20261101.json) | 1 | 0.6 MB |  | `baaf18360187` |
| [c2-main-final-checks-20261101](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/c2-main-final-checks-20261101) | 23 | 40 KB |  | `ed8098ae2290` |
| [c2-main-final-checks-20261101.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/c2-main-final-checks-20261101.json) | 1 | 21 KB |  | `74abe21e9d53` |
| [deepseek-native-cache-chat-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/deepseek-native-cache-chat-20261113.json) | 1 | 7 KB |  | `0cacf1fd446f` |
| [deepseek-native-cache-comparison-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/deepseek-native-cache-comparison-20261113.json) | 1 | 2 KB |  | `5eaaa6f8f804` |
| [deepseek-native-cache-responses-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/deepseek-native-cache-responses-20261113.json) | 1 | 7 KB |  | `8304cc4333b7` |
| [experience-gates-baseline-20261118.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/experience-gates-baseline-20261118.json) | 1 | 68 KB |  | `81202b5f8a4e` |
| [kill-own-tree-r1b-full-unit-recheck.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/kill-own-tree-r1b-full-unit-recheck.json) | 1 | 2 KB |  | `2eeba7b189f6` |
| [kill-own-tree-r1b-investigation.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/kill-own-tree-r1b-investigation.json) | 1 | 3 KB |  | `b94df6752f86` |
| [m3-activation-20261028.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-activation-20261028.json) | 1 | 17 KB |  | `aa080bf928c5` |
| [m3-alias-seven-20261026](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m3-alias-seven-20261026) | 220 | 9.2 MB |  | `454e9fdaea2b` |
| [m3-alias-seven-20261026.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-alias-seven-20261026.json) | 1 | 0.3 MB |  | `34cb04381b73` |
| [m3-attachment-primitives-20261104.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-attachment-primitives-20261104.json) | 1 | 2 KB |  | `d4ff0b84508a` |
| [m3-boot-root-preference-20261028.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-boot-root-preference-20261028.json) | 1 | 13 KB |  | `4ac0b17eabb2` |
| [m3-bound-directory-20261030](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m3-bound-directory-20261030) | 99 | 0.4 MB |  | `255a13182c32` |
| [m3-bound-directory-20261030-review.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-bound-directory-20261030-review.json) | 1 | 2 KB |  | `045e4bca8da7` |
| [m3-bound-directory-20261030.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-bound-directory-20261030.json) | 1 | 74 KB |  | `2af95cc0ef72` |
| [m3-cold-preserved-snapshot-20261103](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m3-cold-preserved-snapshot-20261103) | 72 | 0.3 MB |  | `ba2917edbfe2` |
| [m3-cold-preserved-snapshot-20261103.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-cold-preserved-snapshot-20261103.json) | 1 | 17 KB |  | `4600521e5c3b` |
| [m3-completed-claim-ui-20261028.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-completed-claim-ui-20261028.json) | 1 | 15 KB |  | `4177129ac7f5` |
| [m3-completed-intent-20261029](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m3-completed-intent-20261029) | 189 | 5.3 MB |  | `a469e7ce5b7f` |
| [m3-completed-intent-20261029.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-completed-intent-20261029.json) | 1 | 0.2 MB |  | `195718ac7dc1` |
| [m3-desktop-lifetime-20261101](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m3-desktop-lifetime-20261101) | 172 | 6.9 MB |  | `d1636eebb1ae` |
| [m3-desktop-lifetime-20261101.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-desktop-lifetime-20261101.json) | 1 | 0.1 MB |  | `135247f8197c` |
| [m3-host-m4-stage-20261027](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m3-host-m4-stage-20261027) | 515 | 8.2 MB | 1 | `9b72b0a0034a` |
| [m3-host-m4-stage-20261027.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-host-m4-stage-20261027.json) | 1 | 0.8 MB |  | `6e52120449e1` |
| [m3-k2-fault-verified-20261026](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m3-k2-fault-verified-20261026) | 423 | 7.6 MB |  | `0a0d4e3f5f7e` |
| [m3-k2-fault-verified-20261026.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-k2-fault-verified-20261026.json) | 1 | 0.4 MB |  | `c251f7d0320d` |
| [m3-k3-upload-20261026](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m3-k3-upload-20261026) | 417 | 6.6 MB |  | `56bb78f66b39` |
| [m3-k3-upload-20261026.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-k3-upload-20261026.json) | 1 | 0.4 MB |  | `1bb5b4fc8dca` |
| [m3-m4-built-fault-20261026](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m3-m4-built-fault-20261026) | 381 | 10.1 MB |  | `bb5a41ca62ec` |
| [m3-m4-built-fault-20261026.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-m4-built-fault-20261026.json) | 1 | 0.4 MB |  | `028429582017` |
| [m3-m4-native-actual-20261026](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m3-m4-native-actual-20261026) | 259 | 1.1 MB |  | `c92376d8ceee` |
| [m3-m4-native-actual-20261026.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-m4-native-actual-20261026.json) | 1 | 0.3 MB |  | `ebec2b1c98e6` |
| [m3-main-final-checks-20261101](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m3-main-final-checks-20261101) | 16 | 16 KB |  | `e35ea16f6e35` |
| [m3-main-final-checks-20261101.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-main-final-checks-20261101.json) | 1 | 10 KB |  | `f1c1cd6bddaa` |
| [m3-migration-preserved-source-20261104.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-migration-preserved-source-20261104.json) | 1 | 5 KB |  | `48f396d26a02` |
| [m3-native-path-20261026](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m3-native-path-20261026) | 468 | 3.4 MB |  | `a185161f6ead` |
| [m3-native-path-20261026.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-native-path-20261026.json) | 1 | 0.2 MB |  | `32e537aa8696` |
| [m3-native-rehearsal-preserved-20261103](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m3-native-rehearsal-preserved-20261103) | 52 | 0.2 MB |  | `cef3ef4d3460` |
| [m3-native-rehearsal-preserved-20261103.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-native-rehearsal-preserved-20261103.json) | 1 | 30 KB |  | `f5209ccc96a4` |
| [m3-package-download-20261028.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-package-download-20261028.json) | 1 | 14 KB |  | `6a3a3f92bdd9` |
| [m3-preserved-snapshot-20261103](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m3-preserved-snapshot-20261103) | 37 | 86 KB |  | `9bbe9d5dc28c` |
| [m3-preserved-snapshot-20261103.integration.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-preserved-snapshot-20261103.integration.json) | 1 | 11 KB |  | `34f615e3d345` |
| [m3-preserved-snapshot-20261103.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-preserved-snapshot-20261103.json) | 1 | 13 KB |  | `58cc2ef68ecf` |
| [m3-production-maintenance-20261028.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-production-maintenance-20261028.json) | 1 | 30 KB |  | `2ac92f78a92d` |
| [m3-production-restore-20261028.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-production-restore-20261028.json) | 1 | 16 KB |  | `265d80730868` |
| [m3-production-upload-20261027.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-production-upload-20261027.json) | 1 | 20 KB |  | `4f0d3bd9320b` |
| [m3-read-built-supervisor-20261027](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m3-read-built-supervisor-20261027) | 267 | 7.5 MB |  | `c29473ffc4ad` |
| [m3-read-built-supervisor-20261027.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-read-built-supervisor-20261027.json) | 1 | 0.3 MB |  | `3c2b8eae5c09` |
| [m3-scope-normal-20261026](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m3-scope-normal-20261026) | 236 | 5.9 MB |  | `55270a528e37` |
| [m3-scope-normal-20261026.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-scope-normal-20261026.json) | 1 | 0.2 MB |  | `464cd88d6168` |
| [m3-serve-m4-source-tools-20261027](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m3-serve-m4-source-tools-20261027) | 394 | 3.3 MB |  | `d0c88694b198` |
| [m3-serve-m4-source-tools-20261027.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-serve-m4-source-tools-20261027.json) | 1 | 0.5 MB |  | `67534f0cc0ff` |
| [m3-seven-http-stage-20261027](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m3-seven-http-stage-20261027) | 271 | 11.7 MB |  | `0192c2667cbc` |
| [m3-seven-http-stage-20261027.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-seven-http-stage-20261027.json) | 1 | 0.4 MB |  | `8181cc3a37a9` |
| [m3-source-browser-20261029](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m3-source-browser-20261029) | 63 | 0.9 MB |  | `c4fe77eaf28c` |
| [m3-source-browser-20261029.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-source-browser-20261029.json) | 1 | 68 KB |  | `d252b81a01db` |
| [m3-t1-m4-family-20261026](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m3-t1-m4-family-20261026) | 236 | 0.6 MB |  | `a2ad38c38add` |
| [m3-t1-m4-family-20261026.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-t1-m4-family-20261026.json) | 1 | 0.2 MB |  | `bc6c6d36c998` |
| [m3-two-actual-m4-20261027](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m3-two-actual-m4-20261027) | 437 | 5.1 MB |  | `4648c1538ca3` |
| [m3-two-actual-m4-20261027.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-two-actual-m4-20261027.json) | 1 | 0.5 MB |  | `1471f754376d` |
| [m4-diagnostic-census-m3-upload-20261027](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m4-diagnostic-census-m3-upload-20261027) | 543 | 12.6 MB |  | `9e52e0297371` |
| [m4-diagnostic-census-m3-upload-20261027.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m4-diagnostic-census-m3-upload-20261027.json) | 1 | 1.0 MB |  | `cdeccf95610b` |
| [m4-final-batch-20261030](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m4-final-batch-20261030) | 395 | 1.9 MB |  | `83b5b6ca131c` |
| [m4-final-batch-20261030.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m4-final-batch-20261030.json) | 1 | 0.2 MB |  | `791e2fe4be1b` |
| [m4-final-main-checks-20261030](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m4-final-main-checks-20261030) | 7 | 3 KB |  | `8d1662e0c332` |
| [m4-final-main-checks-20261030.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m4-final-main-checks-20261030.json) | 1 | 5 KB |  | `1e737f974c18` |
| [m4-image-scope-r6-20261030](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m4-image-scope-r6-20261030) | 303 | 1.2 MB |  | `e265b919c8a9` |
| [m4-image-scope-r6-20261030.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m4-image-scope-r6-20261030.json) | 1 | 0.1 MB |  | `5080cfa56e14` |
| [m4-image-source-batch-20261029](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m4-image-source-batch-20261029) | 336 | 13.3 MB |  | `addda0b2d4ee` |
| [m4-image-source-batch-20261029-review.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m4-image-source-batch-20261029-review.json) | 1 | 13 KB |  | `6c3f5379e924` |
| [m4-image-source-batch-20261029.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m4-image-source-batch-20261029.json) | 1 | 0.2 MB |  | `ba3f3d0c3659` |
| [m4-linear-r1-committed-b2-source-20261030.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m4-linear-r1-committed-b2-source-20261030.json) | 1 | 64 KB |  | `142862903e18` |
| [m4-linear-support-r1-20261030](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m4-linear-support-r1-20261030) | 204 | 1.2 MB |  | `13b276519241` |
| [m4-linear-support-r1-20261030.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m4-linear-support-r1-20261030.json) | 1 | 0.1 MB |  | `cd6be35789d5` |
| [m4-local-closeout-20261111.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m4-local-closeout-20261111.json) | 1 | 33 KB |  | `cf36e8fe8157` |
| [m4-m6-command-line-20261112](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m4-m6-command-line-20261112) | 15 | 0.6 MB |  | `df55cfeb6933` |
| [m4-m6-command-line-handoff-20261112.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m4-m6-command-line-handoff-20261112.json) | 1 | 0.4 MB |  | `5e508d2244e3` |
| [m4-m6-command-line-handoff-review-20261112.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m4-m6-command-line-handoff-review-20261112.json) | 1 | 11 KB |  | `fdc9f94c3169` |
| [m4-m6-handoff-docs-review-20261112.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m4-m6-handoff-docs-review-20261112.json) | 1 | 11 KB |  | `1961c23dada2` |
| [m4-native-image-and-ocr-20261111.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m4-native-image-and-ocr-20261111.json) | 1 | 8 KB |  | `ab10cdac1e9c` |
| [m4-source-technical-closure-20261029](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m4-source-technical-closure-20261029) | 268 | 5.6 MB |  | `d14ae6f7eeaa` |
| [m4-source-technical-closure-20261029-review.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m4-source-technical-closure-20261029-review.json) | 1 | 9 KB |  | `97049f976cd5` |
| [m4-source-technical-closure-20261029.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m4-source-technical-closure-20261029.json) | 1 | 0.4 MB | 1 | `72329ab7fd89` |
| [m5-b1-delivery-list-archive.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m5-b1-delivery-list-archive.json) | 1 | 20 KB |  | `f34fecab3e87` |
| [m5-b1-delivery-management-ui.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m5-b1-delivery-management-ui.json) | 1 | 74 KB |  | `0932f9a633bb` |
| [m5-bot-progress-20261030-PROTOCOL.md](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m5-bot-progress-20261030-PROTOCOL.md) | 1 | 4 KB |  | `79f32f782e52` |
| [m5-bot-progress-20261030-REPORT.md](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m5-bot-progress-20261030-REPORT.md) | 1 | 9 KB |  | `708533dd029b` |
| [m5-bot-progress-20261030.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m5-bot-progress-20261030.json) | 1 | 21 KB |  | `8c8576300a60` |
| [m5-bot-progress-r1-20261030-REPORT.md](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m5-bot-progress-r1-20261030-REPORT.md) | 1 | 7 KB |  | `a428312383c3` |
| [m5-bot-progress-r1-20261030.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m5-bot-progress-r1-20261030.json) | 1 | 20 KB |  | `f12817f53ed6` |
| [m5-bot-progress-r6-delivery-20261030](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m5-bot-progress-r6-delivery-20261030) | 318 | 2.0 MB |  | `4721337df780` |
| [m5-bot-progress-r6-delivery-20261030-REVIEW.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m5-bot-progress-r6-delivery-20261030-REVIEW.json) | 1 | 7 KB |  | `fada931d788d` |
| [m5-bot-progress-r6-delivery-20261030.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m5-bot-progress-r6-delivery-20261030.json) | 1 | 0.1 MB |  | `08657383b1bf` |
| [m5-cold-contracts-and-package-qualification-20261111.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m5-cold-contracts-and-package-qualification-20261111.json) | 1 | 47 KB |  | `84b0ba67bb3a` |
| [m5-retention-20261030](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m5-retention-20261030) | 201 | 0.7 MB |  | `1977c3030a88` |
| [m5-retention-20261030-review.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m5-retention-20261030-review.json) | 1 | 3 KB |  | `6b1d9c568283` |
| [m5-retention-20261030.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m5-retention-20261030.json) | 1 | 94 KB |  | `b3a85f45043c` |
| [m5-retry-20261026](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m5-retry-20261026) | 1,240 | 18.5 MB |  | `780d9c146d00` |
| [m5-retry-20261026.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m5-retry-20261026.json) | 1 | 0.7 MB |  | `b009434629e5` |
| [m5-sealed-combination-and-media-timing-20261111.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m5-sealed-combination-and-media-timing-20261111.json) | 1 | 45 KB |  | `3cf72ee4f5bf` |
| [m5-workflow-20261030](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/m5-workflow-20261030) | 457 | 3.4 MB |  | `9ed3f94481e3` |
| [m5-workflow-20261030-review.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m5-workflow-20261030-review.json) | 1 | 4 KB |  | `d63edba5ae3f` |
| [m5-workflow-20261030.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m5-workflow-20261030.json) | 1 | 0.2 MB |  | `61cbdf457d7f` |
| [media-m4-final-review.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/media-m4-final-review.json) | 1 | 15 KB |  | `eb4555b60740` |
| [media-m4-offline-artifacts.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/media-m4-offline-artifacts.json) | 1 | 17 KB |  | `e49242b8d257` |
| [native-recovery-followup-20261115](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/native-recovery-followup-20261115) | 72 | 0.2 MB |  | `3bf92244bc1d` |
| [package-acceptance-20261116](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/package-acceptance-20261116) | 130 | 17.0 MB | 1 | `c3a5176235a4` |
| [privacy-aux-journals-and-fires.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-aux-journals-and-fires.json) | 1 | 0.1 MB | 1 | `7c96dd750417` |
| [privacy-cooperative-preparation.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-cooperative-preparation.json) | 1 | 12 KB |  | `fd7c169fee4a` |
| [privacy-final-storage-wiring.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-final-storage-wiring.json) | 1 | 50 KB |  | `cea92d07d5d9` |
| [privacy-index-backup-and-key-lifecycle.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-index-backup-and-key-lifecycle.json) | 1 | 20 KB |  | `84dddcdbeea8` |
| [privacy-m1-cli-claude.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m1-cli-claude.json) | 1 | 0.2 MB |  | `f1e0bd8a6584` |
| [privacy-m1-cli-filesystem.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m1-cli-filesystem.json) | 1 | 0.2 MB | 1 | `159cec9314d6` |
| [privacy-m1-cli-lpac.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m1-cli-lpac.json) | 1 | 0.5 MB | 1 | `5082e524118e` |
| [privacy-m1-cli.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m1-cli.json) | 1 | 32 KB | 1 | `754670ed6f01` |
| [privacy-m1-media.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m1-media.json) | 1 | 13 KB | 1 | `98f034beeaba` |
| [privacy-m2-bot-disclosure.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m2-bot-disclosure.json) | 1 | 11 KB |  | `3cace4d37d82` |
| [privacy-m2-clipboard-copy.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m2-clipboard-copy.json) | 1 | 26 KB | 1 | `bed1d6d3ed37` |
| [privacy-m2-disclosure-contract.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m2-disclosure-contract.json) | 1 | 36 KB |  | `358384c3369c` |
| [privacy-m2-independent-mcp-8a.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m2-independent-mcp-8a.json) | 1 | 35 KB |  | `e145fd1134cd` |
| [privacy-m2-independent-mcp-8b.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m2-independent-mcp-8b.json) | 1 | 14 KB |  | `1770db68e0be` |
| [privacy-m2-managed-mcp.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m2-managed-mcp.json) | 1 | 21 KB |  | `856101a95a8e` |
| [privacy-m2-mermaid-export.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m2-mermaid-export.json) | 1 | 11 KB |  | `dbb70b57ec51` |
| [privacy-m2-model-boundary.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m2-model-boundary.json) | 1 | 4 KB |  | `4ec5e952f2a8` |
| [privacy-m2-p0-closure.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m2-p0-closure.json) | 1 | 91 KB |  | `35410fd7192e` |
| [privacy-m2-public-network.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m2-public-network.json) | 1 | 5 KB |  | `52ecb1dcf52c` |
| [privacy-m2-text-export.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m2-text-export.json) | 1 | 24 KB | 1 | `449ad825210c` |
| [privacy-m2-tool-encoding.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m2-tool-encoding.json) | 1 | 11 KB |  | `89f3fd1a013c` |
| [privacy-m3-1-storage-baseline.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m3-1-storage-baseline.json) | 1 | 8 KB |  | `d179a9f3a58a` |
| [privacy-m3-3-cold-maintenance.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m3-3-cold-maintenance.json) | 1 | 0.1 MB |  | `977888b90183` |
| [privacy-m3-3-foundation.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m3-3-foundation.json) | 1 | 12 KB |  | `4524e4bbd27e` |
| [privacy-m3-3-native-and-codecs.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m3-3-native-and-codecs.json) | 1 | 35 KB |  | `652875497eee` |
| [privacy-m3-3-portable-auxiliary.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m3-3-portable-auxiliary.json) | 1 | 29 KB |  | `77c33179f486` |
| [privacy-m3-3-single-writer-and-root.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m3-3-single-writer-and-root.json) | 1 | 54 KB |  | `30063df9e926` |
| [privacy-m3-3-snapshot-maintenance-ui.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m3-3-snapshot-maintenance-ui.json) | 1 | 73 KB |  | `2dae10f033af` |
| [privacy-m3-3-storage-catalog-research.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m3-3-storage-catalog-research.json) | 1 | 19 KB |  | `3d36186d2a79` |
| [privacy-m3-4-fulltext-core.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m3-4-fulltext-core.json) | 1 | 30 KB |  | `cac86b9fe7c3` |
| [privacy-migration-scheduler-storage.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-migration-scheduler-storage.json) | 1 | 27 KB | 1 | `e0e28cc78236` |
| [privacy-old-session-and-memory-storage.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-old-session-and-memory-storage.json) | 1 | 26 KB |  | `f7c3d251af4f` |
| [privacy-personal-workflows-and-visits.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-personal-workflows-and-visits.json) | 1 | 5 KB |  | `82504215b405` |
| [privacy-resume-regression-gates.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-resume-regression-gates.json) | 1 | 8 KB |  | `e06c7f25d041` |
| [privacy-snapshots-caches-and-indexes.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-snapshots-caches-and-indexes.json) | 1 | 14 KB |  | `84592bedbb0d` |
| [privacy-storage-chunks-and-journals.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-storage-chunks-and-journals.json) | 1 | 15 KB |  | `2dae4008dd1e` |
| [privacy-storage-consumers-shutdown.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-storage-consumers-shutdown.json) | 1 | 12 KB |  | `573927c1682d` |
| [production-restore-flaky-followup-20261115](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/production-restore-flaky-followup-20261115) | 11 | 52 KB |  | `647a51626fbc` |
| [provider-loop-cache-20261113-r1.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/provider-loop-cache-20261113-r1.json) | 1 | 4 KB |  | `f4d13badda18` |
| [provider-loop-cache-20261113-r2.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/provider-loop-cache-20261113-r2.json) | 1 | 5 KB |  | `f59be1dc8e02` |
| [provider-loop-cache-20261113-r3.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/provider-loop-cache-20261113-r3.json) | 1 | 6 KB |  | `3b953c20a415` |
| [provider-loop-cache-stream-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/provider-loop-cache-stream-20261113.json) | 1 | 2 KB |  | `94dcd18b8021` |
| [qq-official-reuse-assessment.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/qq-official-reuse-assessment.json) | 1 | 20 KB |  | `7506819ed625` |
| [release149-local-20261118.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/release149-local-20261118.json) | 1 | 22 KB |  | `bf91f54b41e7` |
| [release150-local-20261118.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/release150-local-20261118.json) | 1 | 36 KB |  | `b37c177f92bb` |
| [release151-preview2-20261118.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/release151-preview2-20261118.json) | 1 | 4 KB |  | `75621d27f8e0` |
| [release152-preview3-20261118.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/release152-preview3-20261118.json) | 1 | 2 KB |  | `f1d75742c602` |
| [semantic-retrieval-20261116](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116) | 5,820 | 212.5 MB | 1206 | `1a72258a57fc` |
| [sonnet-agent-cost-after-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/sonnet-agent-cost-after-20261113.json) | 1 | 7 KB |  | `fe03a2c8e943` |
| [sonnet-agent-cost-before-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/sonnet-agent-cost-before-20261113.json) | 1 | 7 KB |  | `1f51b5d2fb88` |
| [sonnet-agent-cost-chat-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/sonnet-agent-cost-chat-20261113.json) | 1 | 6 KB |  | `ec9c9f71f424` |
| [sonnet-agent-cost-comparison-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/sonnet-agent-cost-comparison-20261113.json) | 1 | 2 KB |  | `38dfcd4af462` |
| [sonnet-agent-cost-responses-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/sonnet-agent-cost-responses-20261113.json) | 1 | 7 KB |  | `27c1bd446f50` |
| [sonnet-cache-layers-after-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/sonnet-cache-layers-after-20261113.json) | 1 | 19 KB |  | `8451db145d6c` |
| [sonnet-cache-layers-before-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/sonnet-cache-layers-before-20261113.json) | 1 | 18 KB |  | `df85d584e08a` |
| [sonnet-cache-layers-final-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/sonnet-cache-layers-final-20261113.json) | 1 | 20 KB |  | `7c06df0d8735` |
| [sonnet-cache-layers-first-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/sonnet-cache-layers-first-20261113.json) | 1 | 19 KB |  | `2f1fb1e00e0f` |
| [sonnet-cache-layers-high-final-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/sonnet-cache-layers-high-final-20261113.json) | 1 | 57 KB |  | `11a251180cca` |
| [sonnet-cache-layers-thinking-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/sonnet-cache-layers-thinking-20261113.json) | 1 | 55 KB |  | `db0a8cc55883` |
| [source-handoff-20261025.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/source-handoff-20261025.json) | 1 | 2 KB |  | `b4837529862e` |
| [source-handoff-20261025.zip](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/source-handoff-20261025.zip) | 1 | 17.9 MB |  | `072b184b41f8` |
| [steward-31-local-evaluation.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/steward-31-local-evaluation.json) | 1 | 13 KB |  | `b56790d373c1` |
| [steward-31-release-acceptance.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/steward-31-release-acceptance.json) | 1 | 22 KB |  | `74ad47b74887` |
| [turn-summary-artifacts.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/turn-summary-artifacts.json) | 1 | 7 KB |  | `20676f7999f3` |
| [ux-model-identity-and-turn-summary.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/ux-model-identity-and-turn-summary.json) | 1 | 29 KB |  | `6d63c4fa2d40` |
| [v8-native-gui-acceptance-20261102](https://github.com/wangzhe04/ruyi-workbench-oss/tree/v3.1.0/docs/optimization-plan/evidence/v8-native-gui-acceptance-20261102) | 229 | 6.4 MB |  | `8b17168cc8bb` |
| [v8-native-gui-acceptance-20261102.disk-readback.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/v8-native-gui-acceptance-20261102.disk-readback.json) | 1 | 99 KB |  | `0c061529a8a7` |
| [v8-native-gui-acceptance-20261102.integration-checks.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/v8-native-gui-acceptance-20261102.integration-checks.json) | 1 | 5 KB |  | `eb4228c34814` |
| [v8-native-gui-acceptance-20261102.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/v8-native-gui-acceptance-20261102.json) | 1 | 0.2 MB |  | `fbe0f681d91d` |
| [v8-native-gui-acceptance-20261102.pack-receipt.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/v8-native-gui-acceptance-20261102.pack-receipt.json) | 1 | 1 KB |  | `480d1ebe0309` |
| [v8-native-gui-acceptance-20261102.privacy-pins.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/v8-native-gui-acceptance-20261102.privacy-pins.json) | 1 | 47 KB |  | `d936c99e70dc` |
| [v8-native-gui-acceptance-20261102.privacy.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/v8-native-gui-acceptance-20261102.privacy.json) | 1 | 2 KB |  | `6bb656423c29` |
| [v8-native-gui-acceptance-20261102.privacy.md](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/v8-native-gui-acceptance-20261102.privacy.md) | 1 | 4 KB |  | `597ef132d90f` |
| [v8-native-gui-acceptance-20261102.selection.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/v8-native-gui-acceptance-20261102.selection.json) | 1 | 95 KB |  | `acfd03e72fa3` |
| [yotta-agent-loop-event-oracle-red-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/yotta-agent-loop-event-oracle-red-20261113.json) | 1 | 3 KB |  | `b0d2b1471a75` |
| [yotta-agent-loop-initial-qualified-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/yotta-agent-loop-initial-qualified-20261113.json) | 1 | 11 KB |  | `ffaa52da48e0` |
| [yotta-agent-loop-observer-red-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/yotta-agent-loop-observer-red-20261113.json) | 1 | 11 KB |  | `ae34a812e795` |
| [yotta-usage-alias-failed-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/yotta-usage-alias-failed-20261113.json) | 1 | 0 KB |  | `fcf529404f3e` |
| [yotta-usage-count-unavailable-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/yotta-usage-count-unavailable-20261113.json) | 1 | 2 KB |  | `358c698f8ffe` |
| [yotta-usage-deepseek-control-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/yotta-usage-deepseek-control-20261113.json) | 1 | 4 KB |  | `346a943b507e` |
| [yotta-usage-native-control-20261113.json](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/yotta-usage-native-control-20261113.json) | 1 | 4 KB |  | `1aa83e14e725` |
