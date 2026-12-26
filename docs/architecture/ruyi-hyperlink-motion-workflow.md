# 如意动作制作手册

**中文** · [English](ruyi-hyperlink-motion-workflow_EN.md)

适用于 HyperLink 2.0.0 与 Motion Engine 2.0.0。先在固定的项目目录中打开工作台，启用 Toolbox，允许当前会话使用 `toolbox-kimodo`。在会话的 HyperLink 项目面板中打开动作库。从已有动作带入预检，或直接描述任务。用量方案可以选“只试库存”“最多新生成一条”，也可以自定。

## 给如意 Agent 的一段话

> 先查 HyperLink 的运动能力和本机 Kimodo 模型。给这个角色做一段两秒的行走动作，朝角色前方两米，起点和终点的水平误差分别不能超过十厘米。从已核验的同骨架动作中选，找不到合适的再生成一轮，最多两条。只预览首选，告诉我选中它的原因和没通过的项目。我确认前不写游戏工程。

如果没有给出坐标系、角色朝向或空间尺寸，先确认这些要求或给出缺失项。不能用猜测的数值放行动作。对演出动作还应说明意图，如“疲惫、脚步拖沓但抬手准确”，把有意的滑行、夸张和非对称动作标清。

## 一次预检能决定什么

1. 先调用 `hyperlink`，传 `{"action":"capabilities","query":"motion"}`。检查本机 `kimodo_info` 和允许调用的工具。模型、骨架、可用编辑器和目标角色可能不同。
2. 在 `action=brief` 指定任务、尺寸、时间和预算。`prompt` 是可选的顶层英文动作描述。预检只读，返回 `briefId`、缺项、匹配动作、估计工作量，以及当前可提议的单步操作。
3. 只有得到相应操作的授权以后，才用同一组件执行 `next.tool`，逐字保留 `next.arguments` 和其中的 `rlinkBrief`。传 `brief.returnNext=true` 可以在本步回执中直接收到下一步提案。它不替你执行下一步。
4. 返回 `pending` 时用给定任务号查状态。中断后，在同一项目、会话与组件中用 `{"action":"brief","brief":{"id":"此前返回的完整 briefId","returnNext":true}}` 恢复。第一次提交前的只读草案有 15 分钟有效期。首步提交后按已登记的槽位续查，不重复扣次数。遇到不确定的提交、失效文件或破损预算记录，先查原任务。
5. `ready` 表示已有与所选主件匹配的预览。继续核对 `preview.full`、片段范围、实际接触和目标角色回读。播放预览不会自动选入轨道或导入工程。超过八秒时要继续检查后面的片段。

| 返回状态 | 应采取的动作 |
|---|---|
| `blocked` | 补全场景或处理冲突，先不要生成 |
| `audition` | 在 CPU 上检查真实主件，最多 12 条候选和 1 条独立参考 |
| `generate` | 核对设备、候选数、步数和预算，再提交本轮 |
| `repair` | 检查失败原因、目标关节和原帧窗，只修可修范围，修后全片复评 |
| `review` | 只给通过检查的首选出预览 |
| `compare` | 请求带 `showAll` 时逐版出预览，未达标的标为草稿，不影响验收结论 |
| `resume` | 用状态查询恢复，避免重复提交 |
| `stop` | 预算耗尽、证据不足、意图冲突或不再改善，说明情况并保留证据 |
| `ready` | 看成片。目标角色及工程仍需单独授权、回读和确认 |

## 复杂动作先规划关键姿态

带道具、家具、车辆、对手，要换支撑，或者有强重音的动作，生成前先列出全部关键姿态。只有首尾两个姿态，做不出能用的动画。能用一句话说清的普通动作不用这一步，直接走预检。

1. 先用 `motion_guide {"actions":["动作简述"]}` 取配方。它返回可改的配方和全部配方的索引，挑合适的按场景修改。配方带 `example` 时，用 `motion_guide {"example":"该名称"}` 取整份 `motion_keyframe` 请求来改。没有合适的就自己写：每个姿态的帧号、名字、由什么承重、手在接触什么，中间的姿态也要写。
2. 调用 `motion_plan`。它只读、立即返回，不建任务，也不计入预算。按 `gaps` 补姿态，直到 `ready` 为 `true`。
3. 用 `motion_guide` 读 `read` 点名的主题，最多三个。
4. 用一张短表给用户看姿态：帧、姿态、支撑、手。
5. 按 `method.use` 继续：

| `method.use` | 做法 |
|---|---|
| `text` | 走本手册的 `action=brief` |
| `keys` | `motion_keyframe` 摆出姿态，用 `kimodo_review` 逐个核对。需要更自然的过渡时，再交给 `kimodo_generate` |
| `hybrid` | 同上，核对后把返回的 `result.keys.fewerPins`（较早的引擎没有，就用 `result.keys.pins`）和 `result.keys.segments` 交给 `kimodo_generate`，每段补一句英文 |

`motion_keyframe` 的产物是 30 fps 的完整主件，可以像拼接结果一样预检、拼接、出预览、选入轨道和导入。`effector_targets` 未通过时，面板会提示“存在未满足的末端目标”，动作仍可查看。它默认不生成 Blender 和 UE 文件，准备导入的那一次再设 `blender:true` 或 `unreal:true`。旧版引擎没有这三个工具时，说明和提示中不会出现这一步。

回执另有两项检查：`limb_reach` 表示手或脚差 0.02 米以上够不到位，`body_clearance` 只在请求写了 `obstacles` 时出现，表示身体穿过了给出的盒子。未通过时与 `effector_targets` 一样照常交付，版本行、原因和面板分别标出 `reach_unmet`（“手或脚够不到位”）和 `clearance_unmet`（“身体穿过障碍物”）。拼接和循环漏掉多项要求时也一样：原因、说明和面板全部列出，版本行的 `delivery` 取第一项。有漏项的动作，以及带有当前版本不认识的设置的动作，都不会被自动挑选或用于重建；用户用 `refs` 点名时照常可用，说明里会写清楚漏了什么。动作集因某个任务失败而停下时（`retry_blocked`）也会写。整条修改过的动作（修复、时间映射、局部重做）会继续带着来源的漏项，直到某次修改用同一要求复查并通过；剪出一段或拼接成的是新动作，不沿用。

看不到预览时，把 `result.keys.body` 逐行对照想要的动作。每个关键姿态一行，写明身体、手脚和重心的位置。给出 `obstacles` 后，`result.keys.clearance` 列出穿过的部位、深度和帧段。姿态写 `move` 为 `walk` 或 `turn` 时，引擎自动安排落脚，`result.keys.steps` 列出每一步的帧号。

`warnings` 提示身体横着走（walks sideways）或节奏太均匀（rhythm may be too even，数值见 `result.keys.rhythm`）时，即使 `passed` 为 `true` 也要修改动作。

`motion_plan` 和 `motion_guide` 在只读和计划模式下可以直接使用。这项放行只认已登记的动作组件，其他服务器提供同名工具时仍按执行权限处理。`motion_keyframe` 会提交任务，始终需要执行权限。

### 多个角色、多种车型、表演和声音

引擎带有这四个工具时，工作台把它们当作普通作业等待、记录和续查：

| 工具 | 得到什么 | 在工作台里 |
|---|---|---|
| `motion_scene` | 几个人互相接触的一场戏，每人一个主件，共用一个起点 | 动作库里每人一行，写着角色名。整场的查看文件、GLB 和预览影片挂在每个人的行上 |
| `motion_fit` | 把一套动作搬到别的车、门或椅子，一次最多 12 种 | 每种车型一行，写着车型名和这一条是否合适。有一条不合适时，工作台不会自动选用这批里的任何一条 |
| `motion_perform` | 在成品上改风格、停顿里的小动作、表情、头发或节拍 | 一个新主件，原来的不变。脚或手的接触被挪动时标为未通过 |
| `motion_listen` | 声音里的节拍、重音和停顿 | 只有报告，没有主件。把节拍交给 `motion_keyframe` 的 `tempo` |

把一场戏放上时间轴时，所有角色用同一个 `atMs`，每人一条轨道。预览整场用 `kimodo_review` 加作业里的 `scene.json`，只看一个人就用他自己的 `motion.npz`。

场景里有物件时，查看 `motion_editor_import` 结果中的 `placement`（`xMetres`、`zMetres`，Y 轴向上，与物件同一原点），把角色放到这个位置。面板显示为“角色站位”。带 `yawDegrees` 时，还要把角色绕 Y 轴转这个角度。没有 `placement` 时，角色留在原点。

导入结果和 `motion_editor_inspect` 可能带 `characterScale`，表示角色是标准骨架的几倍，面板显示为“角色比例”。动作要碰固定尺寸的物件时，把它传给 `motion_keyframe` 重新制作，坐标仍写场景里的真实米数。

验收时记住五条：数值通过不等于认可；表演好看不能掩盖功能错误；不磨平真实的发力和急停；修一处不伤好处；不因为出了新版就替换已认可的版本。

## 将约束写进请求

以下为可直接交给 `hyperlink` 的预检输入。世界坐标 Y 向上，位置和尺寸用米。帧从 0 开始，时间窗包含起始帧、不包含结束帧。每秒 30 帧，两秒的最后一帧是 59。示例尺寸仅用于演示场景。

### 走到位置

```json
{
  "action":"brief",
  "prompt":"A person walks straight ahead with relaxed arm swing.",
  "brief":{
    "activity":"walk","seconds":2,"style":"neutral","samples":2,"steps":24,
    "rootPath":[{"frame":0,"x":0,"z":0},{"frame":59,"x":0,"z":2}],
    "pathMode":"keys","pathToleranceMetres":0.10,
    "budget":{"generations":1,"candidates":2,"repairs":1,"reviews":1,"auditions":3,"frameSteps":2880},
    "returnNext":true
  }
}
```

`rootPath` 给模型路线提示。设置容差后，试镜才会按导出的实际根坐标验收。`keys` 只检查指定时刻，允许中间自然摆动。`linear` 对关键点之间每一帧都按时间做线性插值，适合移动平台或要求严格的路径。可单独提供 `criteria.trajectoryXZ` 的 `points`、`mode` 和 `toleranceMetres`。它只检查每个源帧的水平根位置。过门要加身体和道具检查。

### 箱子过门

```json
{
  "action":"brief",
  "brief":{
    "activity":"walk","purpose":"carry","seconds":2,"constrained":true,
    "space":[
      {"joint":"body","mode":"avoid","radiusMetres":0.05,"boxMin":[-0.95,0,1.75],"boxMax":[-0.23,2.1,1.95]},
      {"joint":"body","mode":"avoid","radiusMetres":0.05,"boxMin":[0.73,0,1.75],"boxMax":[1.45,2.1,1.95]}
    ],
    "criteria":{
      "grip":{"distanceMetres":0.62,"toleranceMetres":0.09,"startFrame":2,"endFrame":58},
      "carriedBox":{
        "anchor":"both-hands","sizeMetres":[0.60,0.28,0.36],"offsetMetres":[0,0,0.30],
        "startFrame":2,"endFrame":58,
        "obstacles":[
          {"boxMin":[-0.95,0,1.75],"boxMax":[-0.23,2.1,1.95]},
          {"boxMin":[0.73,0,1.75],"boxMax":[1.45,2.1,1.95]}
        ]
      }
    },
    "budget":{"generations":0,"candidates":0,"repairs":0,"reviews":1,"auditions":1}
  }
}
```

身体使用骨架体积代理，携带物使用沿腕部或双腕中点平移的世界轴对齐盒。`sizeMetres` 是完整尺寸，`offsetMetres` 沿世界坐标轴指定。检查包含关键帧间的线性运动。需要旋转箱子、用手指握住把手、考虑头发或衣物时，应在真实角色、装备和碰撞体上再次确认。

### 到点接触

```json
{
  "action":"brief",
  "brief":{
    "activity":"interaction","purpose":"reach","seconds":2,
    "scene":[{"mode":"contact","joint":"right-hand","position":[-0.21,0.87,0.01],"startFrame":23,"endFrame":28,"toleranceMetres":0.003}],
    "biomechanics":{"limits":[{"kind":"soft","metric":"upperSpineTwist","minDegrees":-12,"maxDegrees":12}]},
    "budget":{"generations":0,"candidates":0,"repairs":1,"reviews":1,"auditions":2}
  }
}
```

位置必须与参考骨架处在同一坐标系。需要固定锚点可达性检查时另给 `fixedReach`，只对确实不会移动的锚点使用。若目标超距，先换站位。关节软偏好不能抵消接触失败。示例中的 12° 是创作偏好，不是人体上限。

### 急停、跳跃与滑行

```json
{
  "action":"brief",
  "brief":{
    "activity":"stop","seconds":2.5,
    "criteria":{"startSpeedMin":1.0,"endSpeedMax":0.5,"brakingMinFraction":0.75},
    "budget":{"generations":0,"candidates":0,"repairs":0,"reviews":1,"auditions":1}
  }
}
```

这里的速度取片头和片尾各五分之一的水平平均速度，制动比例取速度降幅除以初速并限制在 0 至 1 之间。初速接近零时证据不足。急停需要看制动过程和最终稳定性。跳跃可给 `apexMinMetres` 并看落地，滑行可给 `sidewaysMinFraction`，转身可给 `absTurnMinDegrees` 或有符号角度区间。滑行动作不要强制锁住正在滑的脚。楼梯分踏面指定脚部接触，单个地面高度无法覆盖所有台阶。

### 正走、倒退、原地走

约束方向时，先确认 `kimodo_info` 的 `directionalTravel`。例如倒退可以用 `activity:walk`、`criteria.forwardMaxFraction:-0.7`。如意会用倒走提示并在复评时检查实际位移。正走可给 `forwardMinFraction:0.7`。这些数值是项目容差示例，不是步态标准。自定义提示应与方向相符。

`forwardFraction` 在每个采样帧按髋部朝向取前方，累加水平位移在前方的投影，再除以水平路径长度。+1 为正走，−1 为后退，0 可能是横移，也可能是正反抵消。水平路径小于腿长的 10%、最大水平离起点距离小于腿长的 5%、朝向不可信或姿态为推测时，方向未知。原地循环不设置有向行进硬门。需要回头看、边退边转的片段按阶段分别检查。

给了路径验收容差和每帧最大位移 `limits.maxRootStepMetres` 时，如意在提交前核对任意两个检查点之间至少要走的距离。某两点相隔 2 帧、相距 30 厘米、各允许 10 厘米误差，最少还要走 10 厘米。每帧最多 4 厘米必然不够。只给引导路径而未要求验收时，不据此拦截。

### 采样帧之间也要检查

在组件上核对 `sceneSweep`、`reachSweep`、`gripSweep` 能力。两个端点通过，两个手腕在中间相交、身体穿过薄墙或目标短暂落到手臂最小可达距离以内，仍会导致失败。检查 `peakFrame + peakFraction` 或 `gripPeakFrame + gripPeakFraction`。手臂、腿部的可达性按固定骨长和肩髋直线插值检查。没有足够证据时不得认定通过。实际游戏插值和网格仍需在目标角色上确认。

### 先查脚尖，再查鞋底

四个接触通道用于估计支撑和滑动。角色踮脚、脚背绷直、急停前探、跨障碍或倒退时，脚踝与前脚掌都在地面以上，趾端仍可能穿入。使用有左右独立趾端的 SOMA 77 骨架，可把左右脚踝、趾根、趾端六个骨点到水平地面的距离作为额外验收条件。以下容差仅示范一条项目约定。

```json
{
  "action":"brief",
  "brief":{
    "activity":"walk",
    "seconds":2,
    "groundMetres":0,
    "criteria":{"maxSixPointPenetrationMetres":0.005},
    "budget":{"generations":0,"reviews":0}
  }
}
```

- 连续镜头可限定某个阶段的 `criteria`，地面高度放在整片 `brief.groundMetres`。成套动作可分别设置各项的地面和容差。缺少地面、骨架不支持，或引擎无法核验时，不消耗受控生成配额。
- 先用 `motion_analyze` 在现有主件上查 `metrics.footClearance`。未给出地面时，仍能查最低高度，穿入量为未知。报告中的 `minimumMetres` 表示世界坐标 Y，`firstPeakFrame` 是首次最低的源帧。给定地面后穿入量取地面高度减最低 Y 的非负部分。缺少左右完整端点时不将四点观测冒充六点合格。
- 找到超差帧后，先判断是支撑脚还是摆动脚。对摆动脚盲目锁脚会改变步幅。对支撑脚直接抬高根节点会让另一只脚离地，还可能使手掌脱离门把手。修后必须重测原有接触、净空、步数和角度。
- 同一条对白的两个修订都可以通过骨点检查，但换成目标鞋壳后，最早两帧仍可能只有一个版本通过。角色骨长、脚底厚度、骨骼绑定姿态和旋转插值都影响结果。应在目标引擎复测鞋底和帧间时刻，抽样不能证明连续时间无碰撞。斜坡、楼梯及移动平台需用实际接触面另验。

### 把动作钉到已批准的姿势

`criteria.pinTargets` 把候选动作的指定帧与同一工程里已批准的姿势母片对齐，用来复用已有姿势，并核对动作衔接的方向与速度。先确认引擎的 `kimodo_info` 返回 `rlink.capabilities.pinTargets === true`，且母片是 30 fps 的 `somaskel77` 主件。它是整片条件，不能放进 `phases[].criteria`；连续镜头只在整片 `criteria` 上加，单动作和动作集按各自请求处理。

- `criteria.pinTargets` 包含 `source`（工程内主件的相对 `.npz` 路径，扩展名不区分大小写，不含反斜杠、冒号、空段、`.` 或 `..`）和 1 至 16 个 `keys`。每个 key 给出 `type`（`fullbody`、`left-hand`、`right-hand`、`left-foot` 或 `right-foot`）、`sourceFrame`、`targetFrame`（均为 0 至 3599 的整数）和 `maxDistanceMetres`（0 至 10 米）。`fullbody` 必须给出 `maxRotationDegrees`（0 至 180°），其他类型不能给出。可加 `join`：`order` 为 `source_then_target` 或 `target_then_source`，`maxVelocityGapMetresPerSecond` 为 0 至 1000；`fullbody` 的 `join` 还必须给出 `maxAngularGapDegreesPerSecond`（0 至 21600），其他类型不能给出。同一个 `targetFrame` 只能放一个 `fullbody`，或互不重复的手脚类型。除这些字段外不接受额外属性（`pinTargets` 内没有 `sourceFps`）。30 fps 的要求在试镜请求顶层：带 `pinTargets` 的请求若出现顶层 `sourceFps`，必须等于 30。同一路径可同时作为钉源和风格参考（引擎按路径去重，参考在回执来源中仍排最后），但风格参考不能同时是候选。
- 如意在计划阶段、消耗任何试镜配额前，会核对该 `source` 指向本工程里已交付且非旧版的 30 fps `somaskel77` 主件（动作集逐个动作检查），把其 SHA-256 写入 `expectedSources`；找不到主件、骨架不支持或引擎工具未声明 `pinTargets` 时不提交试镜，也不消耗配额。
- 回执 `audition.pinTargets` 记录 `sourceSha256`、`frames`、`fps`、`skeleton` 和请求的 `keys`；每个 key 的 `sourceFrame` 及（有 `join` 时）源片一侧的相邻帧都必须落在 `[0, summary.frames)`（无 `join` 偏移为 0，`source_then_target` 为 -1，`target_then_source` 为 +1）。每个候选的 `metrics.pinTargets` 按 key 顺序给出一行：`status`（`passed`、`failed` 或 `inconclusive`）、`distanceMetres`、`rotationDegrees`、`velocityGapMetresPerSecond`、`angularGapDegreesPerSecond` 与 `reason`。不适用的数值和不确定项的四项数值为 `null`；不确定原因限于 `outside_clip`、`missing_neighbour`、`missing_evidence`、`estimated_source`、`unsupported_rig` 或 `unsupported_rate`：`outside_clip` 只允许在目标帧 `t` 落在 `[0, F)` 之外时出现，`missing_neighbour` 只允许在 `t` 位于 `[0, F)` 内而相邻帧落在其外时出现（`F` 为候选帧数）。`passed` 与 `failed` 要求 `0 <= t < F`，有 `join` 时还要求相邻帧（`source_then_target` 为 `t+1`，`target_then_source` 为 `t-1`）落在 `[0, F)` 内，且 `reason` 为 `null`。实测数值必须有限、非负且不是 `-0`，`rotationDegrees` 还须不超过 180；速度差与角速度差没有额外的任意上限。如意按 key 的上限重算每行结论：任一适用数值超过上限即为 `failed`，全部未超过为 `passed`。任一 key 失败时 `checks.criteria` 必须为 `failed`；任一 key 不确定时 `checks.criteria` 不能为 `passed`；这两种情况候选都不可入选。
- 候选行没有 `metrics.pinTargets` 时只接受引擎的越界豁免：`metrics` 为 `{}`、`checks` 仅含 `phases`、`eligible` 为 `false`、状态为 `failed` 或 `inconclusive`、`issues` 非空且首项为 `missing_evidence` 且没有任何 `pinTargets` issue、`issueCount >= issues.length`，且仅在有分相位时带 `phases`；未分相位时还要求 `inconclusive`、单条 issue、`issueCount` 为 1。
- 非通过项出现在 `issues` 中，`metric` 为 `pinTargets`。失败项带 `pin`（0 起算的 key 序号）、首个超限的 `quantity`（依次取 `distanceMetres`、`rotationDegrees`、`velocityGapMetresPerSecond`、`angularGapDegreesPerSecond`）、实测 `value`、对应 `limit`、动作 `review_pose_pin` 和 `frames`；`frames` 按目标帧 `t` 计算：无 `join` 为 `[t, t+1]`，`source_then_target` 为 `[t, t+2]`，`target_then_source` 为 `[t-1, t+1]`，且失败项的 `frames` 必须落在候选内（`0 <= frames[0]` 且 `frames[1] <= row.frames`）。不确定项为 `missing_evidence`，`value`、`limit` 和 `frames` 均为 `null`。每条候选只保留前三条 issue，`issueCount` 记录总数。回执中出现的 `pinTargets` issue 必须是应由失败或不确定 pin 行产生的项的子集（pin、quantity、value、limit、frames 完全一致）且不得重复；`issueCount` 不得小于 `issues.length`，也不得小于应产生的 pin issue 总数；若未截断（`issueCount === issues.length`），所有应产生的 pin issue 都必须出现。
- 姿势钉只验证指定帧之间的距离、旋转和衔接方向/速度；目标鞋底、整片接触与净空仍需按各自条件检查。换骨架、换角色或改动骨长后，应重新在目标角色上确认。

## 角度、节奏与美感

生成前还会检查角度定义的数学值域。屈曲、摆动和躯干倾斜角为 0 至 180°，肩带或骨盆左右高低角为 −90 至 90°，有符号扭转和肩髋相对偏航为 [−180°,180°)。硬要求与定义域没有交集时先停下，软偏好不作此拦截。

先确认动作类别和角色比例，再用同一骨架、同类动作中的已批准主件作为 `referenceRef`。它与 `refs` 中的候选必须不同。参考分采用姿态、动态、节奏、相位与可用支撑信号。同一硬指标等级、同一意图层级中，同时具备两项分数时，综合偏好分取原评分 65% 和参考分 35%。静止参考、推测骨架或缺少证据时，查看具体原因。分数表示相似程度，无法替观众判断表演是否自然。

- `motion_analyze` 可测量最多 40 项角度。肘膝按进入与离开关节的骨向量计算，伸直为 0°。肩髋相对偏航和局部脊柱扭转有不同的坐标定义。跨 ±180° 时用最短角距离看变化。缺测值保持为空。
- `hyperlink` 用 `action=inspect` 配合已核验的 `run` 和 `query=motion` 可读短报告。指定 `query=motion:leftKneeFlexion,upperSpineTwist` 只取指定通道，最多 8 项、查询总长度不超过 128 字符。省略 `query` 读取原报告。用完整报告检查所有失败项和被摘要省略的候选。
- `hard` 用于经确认的角色限制和玩法约束。`soft` 用于偏好。运动学意图线索有支持、较弱、证据不足和冲突四档。技术合格但所有候选都与意图明确冲突时，推荐编号为空。
- 先看整体剪影、重心、起落、接触时刻和姿势过渡，再回看峰值帧及其前后几帧。动作相似但急停没有停稳、开门时手腕位置正确却抓错把手、身体过门而道具穿过门框，都需要补充对应的检验。

这组数字来自同一套 SOMA 77 骨架的本地生成样片，每种动作一条，30 fps。列出它们便于复核量纲与动作差异。不能据此为其他角色、风格或速度设统一硬阈值。

| 样片 | 左膝最大屈曲 | 右肘最大屈曲 | 肩髋相对偏航范围 | 上脊柱局部扭转范围 |
|---|---:|---:|---:|---:|
| 待机 | 18.8° | 43.6° | 0.4° 至 8.8° | −1.3° 至 0.5° |
| 慢走 | 60.7° | 27.2° | −4.9° 至 8.7° | −2.7° 至 0.6° |
| 行走 | 71.4° | 47.2° | −13.1° 至 13.0° | −5.2° 至 1.3° |
| 跑步 | 95.9° | 136.2° | −15.7° 至 13.3° | −5.8° 至 3.4° |
| 急停 | 94.5° | 138.7° | −15.0° 至 21.3° | −6.6° 至 4.4° |
| 转身 | 73.2° | 94.1° | −1.9° 至 17.1° | −2.1° 至 2.9° |
| 跳跃 | 128.0° | 127.0° | −6.8° 至 3.7° | −3.2° 至 −0.8° |
| 滑行 | 72.2° | 120.3° | −15.7° 至 3.4° | −6.5° 至 −0.8° |

解释时应先说清骨轴与参考姿态。可参阅国际生物力学学会的[踝、髋和脊柱关节坐标建议](https://pubmed.ncbi.nlm.nih.gov/11934426/)及[上肢关节坐标建议](https://pubmed.ncbi.nlm.nih.gov/15844264/)。这里的动画骨轴分解未按临床标准标定。步行时的躯干与骨盆协调会受速度影响，可参阅[步态协调研究](https://pubmed.ncbi.nlm.nih.gov/17669652/)。支撑期接触修正的背景可参阅[脚滑清理方法](https://research.cs.wisc.edu/graphics/Gallery/kovar.vol/Cleanup/)。

## 成本与复用

| 预算字段 | 默认值 | 作用 |
|---|---:|---|
| `generations` | 1 | 生成轮次 |
| `candidates` | 2 或指定的样本数 | 本流程可新生成的候选总数 |
| `repairs` | 1 | 局部修订次数 |
| `reviews` | 1 | 新预览次数 |
| `auditions` | 3 | CPU 试镜次数 |
| `frameSteps` | 随样本数、帧数和步数计算 | 生成工作量上限 |

单次工作量是样本数 × 帧数 × 扩散步数。例如 2 × 60 × 24 = 2,880。工作量无法直接换算成显存、秒数或服务商 Token。只有服务商的实际 usage 能反映该次请求的 Token 消耗，价格还取决于模型、输入输出单价和缓存命中。

预算绑定本工作区、会话、组件和这份需求。更改需求、另开会话或直接使用原始 MCP 命令时要单独核算。预算不限制账号全部调用。提交前先占用一个持久名额，网络中断、状态不明和失败也要保留这笔成本。不要通过拆单、改写提示或新建线程规避限制。

### 合并多次试片和修订的开销

用 `hyperlink` 的 `action=brief`，在 `brief` 中仅填 `{"costs":["初稿的 briefId","修订的 briefId"]}`，一次查询同一会话、项目和组件下的 1 到 12 个编号。可合并库存、成套动作、试算、局部重做和复评。按编号去重。任何一份记录不完整或不属于本会话时，整次查询报错，避免漏算。只读查询不生成、重试或预留任务，也不会返回私有提示词。

- `reserved` 汇总已占用预算，包含中途取消、失败和响应丢失时已经保留的额度。核对 `states.unresolved` 后再决定是否需要恢复。新建请求会有自己的预算，汇总不会替各个请求增加额度。
- `engine` 汇总收到的引擎计时，每项带观测次数。缺失为未知。引擎时长相加可能包括并行任务，和客户实际等待时间有差异。模型加载与复用次数仅统计实际给出批次报告的作业。
- `auditions` 统计每次候选检查，同时按文件摘要统计曾通过硬性检查、获得动作线索支持或入选推荐的唯一来源数。原片和修订成片分开计数，多次审同一份不重复增加件数。已有库存的历史生成开销只有提供当时的预检编号才能计入。
- `generation` 只把本次查询中生成的不同结果纳入分母。用全部预留帧步除以其中至少一次通过或获得动作支持的件数，零件时返回空。不同预检的约束可能不同。这组数用于追踪返工，不能当作最终验收，不能用后续宽松的条件覆盖早先的失败记录。
- `providerTokens` 保留为空。对话模型每次调用的输入、输出和缓存用量应使用服务商实际返回的记录。一次模型回复可能驱动多个本地动作，读取本地引擎用时无法准确分摊这项消耗。

## 成套制作与补缺

向如意说明每个动作的时长，明确是分开的片段还是一个连续镜头。前者用 `{"action":"capabilities","query":"actions"}` 查询成套规则。连续镜头仍需定义顺序、接触、过渡和根运动，再做拼接验收。

> 给我的角色做一套分开的待机、走路、跑步、急停和转身。急停两秒半，其他每条两秒。最多补一批五条，先交一份清单，暂不预览或导入。

```json
{
  "action": "brief",
  "brief": {
    "actions": [
      {"activity": "idle", "seconds": 2},
      {"activity": "walk", "seconds": 2},
      {"activity": "run", "seconds": 2},
      {"activity": "stop", "seconds": 2.5},
      {"activity": "turn", "seconds": 2}
    ],
    "steps": 24,
    "budget": {"generations": 1, "candidates": 5, "auditions": 10, "frameSteps": 7560},
    "returnNext": true
  }
}
```

1. 每套接受 2 至 7 个不同的标准动作，可再加跳跃或滑行。每项 1 至 10 秒，按 30 fps 向下取整。可分别指定风格、数值验收、关节偏好、循环检查、地面高度。要限定朝向、捧物、场景接触、路径或自由文字时，使用单动作流程逐项确认。转身预设只提供约 90° 的生成提示，具体转角仍需按实测验收。
2. 先查同骨架、同帧数的本地库存。自动查找最多扫描 40 条，取最多 12 条不同主件。可用 `brief.refs` 明确指定候选池。看到 `coverage.truncated` 时，先检查库中是否有更合适的素材，避免为没查到的素材付费。
3. 相同长度的动作共享试镜素材，但逐项复核。分配时先覆盖尽可能多的动作，再比较总分。同一主件不能同时充当跑步和急停。证据不足会标出待核项，不能靠标签和分数放行。
4. 只对缺项提出生成请求。同模型多项共享一次加载，各自导出独立文件。上例最坏需要生成 315 帧，共 7,560 帧步和最多 10 次试镜。若只有急停缺失，只需生成 75 帧，共 1,800 帧步。若要只查库存，把 `generations` 和 `candidates` 均改为 0。预算不够补齐时先停，不悄悄拆单。
5. `shortlist` 是候选清单，核对每项的试镜结果、引用及摘要。接下来以相应 `ref` 发起单动作审片或局部修复，另定预算和授权。单个失败项不会抹除既有成果。如果要修改已采用的走路片段，保留原始选择，先看依赖影响，再重建受影响输出，核对其他四条的关键帧与摘要。

直接使用 `kimodo_generate.promptBatch` 可以手动指定不同的英文提示。这条高级入口绕过受控简报的预算，需独立核算生成和复核开支。

## 连续镜头和分段验收

“先走两步、加速、定点急停、左转、再挥手”需要同一条时间轴。先用 `hyperlink action=capabilities query=sequence`，再用 `brief.phases`。如果是游戏状态机的独立片段，选上面的 `brief.actions`。下例只查现有素材，给出走路步数和转角要求。它没有给出急停坐标，所以只评估制动和停稳。要验收定点，另加实测的 `criteria.trajectoryXZ` 和容差。不要猜测物体位置或角色尺度。

```json
{
  "action":"brief",
  "brief":{
    "phases":[
      {"activity":"walk","seconds":2,"criteria":{"stepsMin":2,"stepsMax":2}},
      {"activity":"run","seconds":2},
      {"activity":"stop","seconds":2},
      {"activity":"turn","seconds":2,"criteria":{"turnMinDegrees":65,"turnMaxDegrees":105}},
      {"activity":"interaction","seconds":2,"gesture":"wave","hand":"right"}
    ],
    "transition":5,
    "budget":{"generations":0,"candidates":0,"repairs":0,"auditions":1,"reviews":0,"frameSteps":0},
    "returnNext":true
  }
}
```

- 每条 2 至 8 段，允许重复活动。每段 1 至 10 秒，30 fps，每段向下取整，合计最多 900 帧。过渡不扣总帧数。分段复评最多检查 24 个“片段 × 候选”组合。每个候选只重建一次。库中母片须同骨架、同长度、同帧率，已有素材可用 `refs` 锁定。
- 各段的 `criteria`、`limits`、`targets`、`scene` 和 `space` 都使用从第一帧 0 起计的绝对帧，区间含首帧、不含尾帧。跨接缝的约束放在整条上。目标在某帧，建议另设前后动作的容许区间，核对接触前后的扫掠体积和转身净空。
- `steps` 控制扩散迭代次数。落脚次数用 `stepsMin` 和 `stepsMax`，表示脚底连续两帧离地后连续两帧支撑的事件。初始站立不计。新版 `stepContext=source_2off_2on_v1` 会借用主件的相邻帧判断，按第一次接触帧归属。稀疏接触记作未知。原地垫步、拖步、滑行动画应另审，落脚数量本身不能证明向前行走。
- 手势可选 `stop-hand`、`wave`、`point`、`lower-hand`，左右手分开，未写侧别时用右手。`look-up` 不传侧别。腕位相对肩部和躯干测量，距离以臂长为单位。`handUp` 是有标定时刚性手轴的向上投影。抬头只测骨骼朝向。眼神、手指形态、表演意图、遮挡和画面美感仍须审片。
- 看 `audition.measuredRef` 和 `audition.measuredSha256` 确认实际被测母片，用 `inspect` 读取 `audition.run` 下的分段定位。单段意图或手势明显冲突就不会自动推荐。进度不足时保留原片和失败证据，优先修正对应区间。修改后再核对整条的约束、接缝和目标角色。不能挪动原定边界来掩盖急停未稳等问题。
- 一次预览最多 240 帧，默认只授权一次。10 秒完整预览需两次，30 秒需四次。已有同摘要、同窗口预览先重新验真。长片的 `coverage.pending` 给出尚未覆盖的区间，`previews` 列出已有片段。复用预览不增加渲染计数。只有全部覆盖才会进入 `ready`。此时仍需人工查看。

一次 300 帧实测中，走路落脚在第 26、51 帧，转向约 +97°。急停段首尾平均速度从 6.11 降到 1.26 m/s，末尾仍在移动。系统保留了急停冲突。把第 246–293 帧的右臂换成示停后，分别要求挥手和示停能选中不同母片，错误的左手要求不能放行。该结果只代表这对本地素材。

### 用文字描述阶段，逐版比较

固定活动说不清的阶段可加 `prompt`，写一句英文，最长 240 个字符，不换行。它替换该阶段的内置描述，手势、保持手势、风格和指定步数的提示仍会附加。开车门、低头、坐下这类动作用 `general` 或 `interaction`，`stop`、`idle` 等活动还会按自身线索复评。文字只引导生成，不是验收条件。下例请求三版并逐版出预览。

```json
{
  "action":"brief",
  "brief":{
    "phases":[
      {"activity":"walk","seconds":1.5},
      {"activity":"general","seconds":2,"prompt":"The person pulls a car door open with the left hand."},
      {"activity":"general","seconds":2,"prompt":"The person ducks, turns and sits down into the low seat."}
    ],
    "samples":3,"showAll":true,
    "budget":{"generations":1,"candidates":3,"repairs":0,"auditions":1,"reviews":3},
    "returnNext":true
  }
}
```

- 账本和计划只保存各阶段文字的摘要。按编号恢复且尚未生成时，返回 `promptRequired` 和 `promptPhases`，须重新提供逐字相同的句子。改动任一句都会得到新的 `briefId`。带文字的镜头不会自动匹配同长度库存，要复用请填 `refs`。局部修订不接受阶段文字。
- 要几版就在一个 brief 里设 `samples`。`showAll:true` 试镜一次后按版本提议 `kimodo_review`，不修复也不再生成，且不能与 `query` 同用。已有母片用 `refs` 加 `showAll:true`，生成预算设为 0，`seconds` 或 `phases` 的总长要与母片一致。
- `versions` 列出版本号、状态、`draft`、未达标阶段和预览。动作线索较弱、不足或冲突时，另附 `intent` 的状态和原因。草稿可以看，但不会成为 `candidate` 或进入 `ready`。
- 预览上限仍为 4 次，每次最多 240 帧。先让每版都有第一段，再优先补完通过检查的那一版。动作较长时，次数可能在首选看完之前就用尽。要完整看 4 版，单版不要超过 8 秒。
- `preview_incomplete` 表示首选没有看完，`versions_unseen` 表示其他版本还有没看到的部分。
- 某一版的预览失败或被取消时，`versions` 仍列出全部版本，失败的一版带 `previewFailed`，原因含 `preview_failed`。说明里会给出续看其余版本的请求：去掉失败的那一版，新建一个生成预算为 0 的 brief，`reviews` 只填原计划剩余的次数。剩余次数不够时，说明会写明还需几次，先问用户再提高。失败的恰好是通过检查的那一版时，可以用它的引用单独重试一次。已有预览不重复计费，同一批生成的版本号保持不变。
- 制作时就没达到末端目标、场景、空间或关节要求的动作，通过本次检查后仍带 `delivery`（例如 `targets_unmet`），原因和说明里也会写出。它不阻止 `ready`，导入前须告诉用户漏了什么。

### 一步与行走

从两脚站稳、其中一脚迈出、再次站稳的单次转移用 `{"activity":"step","seconds":1.8}`，仅用在连续镜头的一段。该段会固定 `stepsMin` 和 `stepsMax` 各为 1。连续走动沿用 `walk`，旧计划的打分不变。单步不需要持续交替。动作方向另用 `forwardMinFraction` 或 `forwardMaxFraction` 核对，缺少稳定面向时保留人工判断。

检查 `stepFoot`、离地和落地的绝对帧号、摆动脚离地高度与水平距离、另一侧支撑漂移。单脚向前走一步、原地提脚、双脚同跳和站在移动物体上会有不同的支撑证据。窗口截掉起落、地面不可信或支撑太少时先补证据。抬脚到顶点时，短暂低速也可能被识别为接触。若出现 `apex_contact`，保留检测到的步数和原判断，回看是否真的踩上了踏板或台阶。

## 更改一条已有动作

用 `hyperlink` 的 `action=capabilities`、`query=edits` 读取选项。先核对整条母片的来源、时长、哈希和骨架。单动作用 `seconds`，连续镜头用原来的 `phases`，`refs` 里只放一个完整的 30 fps NPZ 母片。还要保留验收时的场景、轨迹容差、接触、空间、姿势和节奏条件。不能用已回退的副本、估算姿态或未确认的裁切段作为起点。以下例子中的引用需要替换为实际库存值。

### 急停不稳时，先问是否值得变速

```javascript
{
  "action":"brief",
  "brief":{
    "refs":["<原片 ref>"],"groundMetres":0,
    "phases":[
      {"activity":"walk","seconds":2,"criteria":{"stepsMin":2,"stepsMax":2}},
      {"activity":"run","seconds":2},
      {"activity":"stop","seconds":2,"criteria":{"endSpeedMax":0.55}},
      {"activity":"turn","seconds":2,"criteria":{"turnMinDegrees":65,"turnMaxDegrees":105}},
      {"activity":"interaction","seconds":2,"gesture":"wave","hand":"right"}
    ],
    "suggestTimeMap":{"startFrame":120,"endFrame":240,"maxRootOffsetMetres":0.35},
    "budget":{"generations":0,"candidates":0,"auditions":1,"reviews":0,"repairs":0,"frameSteps":0},
    "returnNext":true
  }
}
```

这里只允许一次本机试片。要先确认一次 `motion_audition` 调用。窗口包括整段急停和急停后的恢复时间，限 5 至 240 帧，整片最多 600 帧，必须有且仅有一段急停。最多试算六条曲线。地面高度和根轨迹最大偏移都用米。偏移上限是用户对试算的限制，不能替代逐帧的碰撞、定点或手部接触要求。身边有障碍物时要分别描述这些条件。只给出根引导线时需要补充 `pathToleranceMetres`。

读取 `timeMapSuggestion`。原件的合格数、判定和推荐不变。若结果为 `unavailable`，根据原因回看其他段的冲突、地面和支撑证据、恢复时间或偏移限制。不要放宽容差。若为 `proposed`，比较 `before`、`after`、`maxRootOffsetMetres` 和 `phaseIntentStatus`。提案仅预测急停和受检条件，不保证目标角色网格、道具或镜头构图。

### 确认后才做局部变速

沿用同一 `sourceRef`，比对 `sourceSha256`，保留原条件。移除 `suggestTimeMap`，把建议中的 `timeMap` 作为新请求的 `brief.timeMap`。预算设为一次修复和至少一次试片，可另给预览额度。也可以明确手填时间点。比如 `{"startFrame":0,"endFrame":60,"keys":[{"frame":15,"sourceFrame":16},{"frame":25,"sourceFrame":27.5},{"frame":30,"sourceFrame":27.5},{"frame":45,"sourceFrame":45}]}` 中，输出 25 到 30 帧取同一源时刻。左右端点固定，内部 1 至 16 个目标帧严格递增，原片时间可停驻但不能倒放，整个插值的瞬时速率限 0 至 2 倍。

认可预检后才能提交 `motion_compose`。成功时只产生一份新的完整主件，按原条件再试整片，保留原件以供 A/B 对照。窗口外的根和本地旋转要一致，足部标记和辅助通道可能重算。若 `timeMap.status` 为 `reverted`，`trial` 只代表未采用的试算，查看 `reason` 和 `regressions`。回退副本保留诊断，不参与选片、替换或上轨。上游换片后，先重新核对支撑和时间点，不沿用旧曲线自动重建。

### 只重做某一侧手臂

```javascript
{
  "action":"brief",
  "prompt":"The person raises the right hand with the palm outward and holds it still.",
  "brief":{
    "refs":["<原片 ref>"],"seconds":10,"steps":24,"samples":1,
    "patch":{"startFrame":246,"endFrame":294,"bodyPart":"right-arm","strength":0.8,"blendFrames":10},
    "budget":{"generations":1,"candidates":1,"repairs":0,"auditions":1,"reviews":2,"frameSteps":1152},
    "returnNext":true
  }
}
```

此处只演示单动作字段。修订连续镜头时用原来的整组 `phases` 替换 `seconds`。若导演要把挥手改为示停，也要先在新预检中明确这个意图变更，保留其他段的约束。仅支持 22 和 77 关节人体骨架。英文说明与 `brief` 同级，单行不超过 420 个字符。部位可以指定躯干上下半身、头、左右臂、手或腿，选整身需要另行明确。强度为 0.01 至 1，窗口 30 至 300 帧，两侧各预留 2 到 120 帧的过渡且不得重叠。

这里只允许一次 48 帧的生成，计 48 × 24 = 1152 帧步。完成后检查 `outside_unchanged`，局部遮罩还要检查 `unselected_unchanged`。完整审片要覆盖 300 帧，核对入点、出点、手掌朝向、双脚、根轨迹及道具接触。这个流程不会把局部预算转去重抽整片。在会话内按 `brief.id` 恢复，不重复提交。编辑、审片和写入角色工程各自需要授权。

## 按对白预排动作

先在 `timeline` 查看所选版本的层号、裁切区间和时间来源。向用户核对每个动作的意图和用手习惯。只有字幕边界、转写分块边界或声音活动边界可以作为这里的计时依据。对白里的情绪和表演重音仍然需要导演判断。下面例子使用第 1 层的三段字幕，工程时间分别为 0–1200、1500–3300、4800–9000 毫秒。各索引从零起算。

```javascript
{
  "action":"suggest","track":"dialogue","revision":1,
  "suggestion":{"mode":"dialogue","cueLayer":1,"beats":[
    {"cueIndex":0,"edge":"start","action":"stop-hand","hand":"right"},
    {"cueIndex":1,"edge":"start","action":"step"},
    {"cueIndex":1,"edge":"end","action":"lower-hand","hand":"right"},
    {"cueIndex":2,"edge":"start","action":"look-up"}
  ]}
}
```

返回 270 帧的草案。举手、迈一步、放手和抬头各段从第 0、45、99、144 帧开始。这里的帧号是意图起点。还要看实测着地帧和手腕高度、方向，确认角色在正确时间做出了动作。可以指定 `wave`、`point`、`pause`，或用每拍的 `offsetMs` 补预备时间。手势默认右手。读回 `precision`、`cueRef`、`cueSha256`、`targetMs`、`sourceFrame` 和 `errorMs` 核对来源与取整误差。换过录音、裁切或移动图层后从新版本重新预排。

草案中每个 `step` 都会加上单段精确一步的条件。存在迈步时，还会把这些步数的总和作为整片落脚次数，防止后续手势段继续走动。若台词间另有走位，请在试片前编辑整片和对应分段的条件。先示停、后放下同一只手时，兼容的中间段会沿用举手提示。指定了抓握或物体接触时要优先核对目标手的位置。

可用 `startMs` 和 `endMs` 指定工程上的起止，默认从第一拍开始，到最后一个可见时间段结束。首拍前的空白作为待机占一段。每段取整后限 30 至 300 帧，共 2 至 8 段，整片最多 30 秒。若边界已被裁掉、顺序反了、间隔过短或过长，按 `beatIndex` 和 `reason` 调整选点，不自动合并或挪动原锚点。

将返回的 `brief` 原样交给 `action=brief` 可只查库存，最多给一次本机试片额度。草案本身不会改时间线、启动生成或提交媒体内容。缺少同长库存时先核对筛选条件。需要新镜头时，明确授权候选数、生成次数、帧步和审片额度，再预检一次。测出实际表演点之后才用下节的多锚点对齐确认误差。

## 把多个动作时刻对到同一段配音

台词由如意自带的[本地配音](ruyi-voice.md)生成时，每个词都带起止时间，误差通常在 20 毫秒以内，不需要字幕，也不需要转写。结果里的 `12:车门@4020-4550` 表示第 12 号对齐点（`cueIndex:12`）从 4020 到 4550 毫秒。把类型为 `audio.speech` 的引用放上时间轴，用它的层号作 `cueLayer`，再按下面第 3 步对齐，返回的 `precision` 是 `word`。只放其中一句（类型 `audio.line`）时，序号不变，时间从这一句的开头算起。手势的发力点放在词的开头，或最多提前 0.1 秒。

1. 确认 `file_read` 对工程中的音频、SRT 或 WebVTT 使用了 `hyperlinkAsset:true`。通过 `audio_transcribe` 取得的 `precision:chunk` 是解码窗口。不要把一整个窗口平均分配给几句口令。字幕边界是制作者提供的时间，仍需听音核对。
2. 先用 `hyperlink_select` 保存带层的时间线。举例来说，0 号层是主动作，1 号层是带时间的字幕，2 号是原音频，3 号是转写结果并依赖 2。用 `hyperlink` 的 `action:timeline` 确认轨道号、版本和各层的 `index`。源帧和字幕序号从 0 开始。超出预览窗口时，按 `sourceStartMs` 查原始时间。
3. 预演时传入 `action:suggest`、`track`、`revision` 和 `suggestion`。下例是两处对齐点，可增加到 24 处，支持多个动作层。正的 `offsetMs` 使动作晚于指定边界。以 30 fps 的 282 帧短片为例，五次动作混合中点或起点为 0、56、107、159、226 帧，对应字幕起点为 0、1867、3567、5300、7533 毫秒。

```js
const suggestion = {
  mode: 'anchors', cueLayer: 1, toleranceMs: 0,
  anchors: [
    {motionIndex: 0, sourceFrame: 0, cueIndex: 0, edge: 'start'},
    {motionIndex: 0, sourceFrame: 56, cueIndex: 1, edge: 'start'}
  ]
}
```

4. 每个动作层只计算一次整体平移，保留帧率、剪辑和动作速度。检查 `shifts`、各点 `errorMs` 和最大偏差 `maxErrorMs`。同一段存在矛盾时，先核实 `minimumErrorMs`，必要时拆分片段。容差是明确的验收选择，范围 0 至 1,000 毫秒，默认 0。已有手动对齐点和依赖层不会被自动挪动。
5. 确认后以同一主件的 `run/ref/digest`、同一 `track`、`expectedRevision`、`preserveLayers:true` 和原 `suggestion` 加返回的 `proposalId` 调用 `hyperlink_select`。版本或方案不一致会拒绝。复核新时间线的层起点与实际音画，原始音频与动作文件都不被重写。恢复可以显式指定 `restoreRevision`。

### 没有字幕时先听停顿

对已获准在工程内登记的短 WAV，`file_read` 加 `hyperlinkAsset:true` 可以在本机同步估计声音活动，无需转写、上传或生成新动作。支持普通 RIFF 文件里的 16 位整数 PCM，1 或 2 个声道，8 至 48 kHz，时长 0.1 至 120 秒，文件不大于 24 MiB。其他格式、时长或不支持的编码保留文件摘要，需要自行提供时间范围。不会把文件名、录音内容或每个采样点写入项目回执。

在 `media` 和 `timeline` 看到 `precision:energy` 时先检查片段数。系统用 5 毫秒小窗分别测量各声道去除直流偏置后的能量，按本段的安静与活跃程度估算阈值，忽略孤立的短点击，并合并间隔不超过 200 毫秒的活动。若没有显著起伏或活动太短，可以返回 0 段。用音频层序号代替上面的字幕层序号，就能预演 `sound_start`、`sound_pause`、`sound_end`，或指定多个动作帧进行试对齐。中间的 `gesture` 是编辑提示。

声音活动包括音乐、环境声和道具声。它不区分说话人、字词和重读。连读、低音量、混响或背景音乐都可能改变起止点。先把 `cueCount`、片段时长和实际听到的内容核对，再决定是否应用。更精确的时刻用经确认的字幕或手工标记。

## 视频参考的朝向

先检查 `facingEvidence`。缺少朝向证据的旧结果、背转正、接近侧身或遮挡片段应在原始画面与骨架预览间逐段核对，特别关注腕、踝左右是否跳变。新版参考提取会跨帧比较肩髋朝向，起始方向提示仍允许人物转身。单机位的 15 关节点是参考姿态，不能直接证明人物深度、指尖、脚底接触或角色网格避障。即使投影误差很低，也要针对目标角色重新做检查。

## 交付前

- 比较同一候选、相同源摘要、相同时间窗的预览。组合、重定向或修正后要重新检查。
- Godot 原生重读误差说明保存与载入是否准确。角色足底漂移说明接触是否保持。两项都要看。对经过授权的移动角色可单独开启 `--foot-lock`，检查是否生效、跳过或回退。跑步缺乏持续支撑时不报零漂移。
- 不把离线 UE 交付包当作已写入工程。工程授权、角色映射和只读恢复步骤见随附的 `RuyiMotion/EDITORS.md`。单目捕捉不保证深度、真实左右和遮挡时的动作精度。
- 交付报告列出素材与版本、失败及缺失证据、峰值帧、已用预算、预览范围和目标角色回读。配音对齐区分片段、字词与音素的时间精度。人工确认后再更新正式选择。
