---
title: Canvas 拾果小游戏的手感调校
pubDate: 2026-11-16
category: 游戏开发
relatedProjects: [xiaohutao]
tags: [Canvas, TypeScript, 交互]
summary: 一颗果实、一只松鼠和一只篮子。用坐标换算、判定宽容度和短促的反馈打磨小游戏的手感。
cover: /images/demos/autumn.webp
---

在第一版小游戏里，玩家只要做一件事。等一颗果实从画面上落下来，移过去接住它。目标简单，哪里让人觉得别扭也就特别明显。有时篮子明明碰到了果子，计数还停在原地。换到手机上，手指移到中间，松鼠却跑到了左边。

## 用同一把尺子量屏幕

我把画布里的世界固定为 960 × 540。大屏把画面放大，小屏等比例缩小。碰撞判定、角色速度和粒子位置都只使用游戏里的坐标。

![茶屋前开始落下的果实](/images/demos/forest.webp)

鼠标和触摸操作通过 Pointer Events 汇合。事件里的 `clientX` 是相对视口的 CSS 像素，把它换成画布坐标需要减去左边距，再乘以缩放比例。

```ts
function pointerX(event: PointerEvent, canvas: HTMLCanvasElement) {
  const rect = canvas.getBoundingClientRect()
  const ratio = (event.clientX - rect.left) / rect.width
  return Math.max(0, Math.min(1, ratio)) * canvas.width
}
```

例如画布显示宽度是 320，手指在画布左侧往右 160 的位置，换算后的目标就是 480。这个例子很适合在调试时画一根中心线来核对。

## 移动速度和刷新率

假设松鼠每帧移动 6 个单位，60 Hz 下每秒能走 360 个单位，换成 120 Hz 就会翻倍。于是我把速度改成每秒的距离，每次更新乘以两帧间隔的秒数。

```js
const dt = Math.min((now - last) / 1000, 0.04)
last = now
const step = Math.min(Math.abs(target - x), 850 * dt)
x += Math.sign(target - x) * step
```

这里限制了最大的时间步。切到别的标签页再回来时，经过的真实时间可能很长。突然把这段时间全部算进一帧，果子会直接越过篮口。试玩版在页面隐藏时还会自动暂停，回来后可以自己决定何时继续。

## 让擦边也算接住

篮口从中心向左右各伸出大约 38 个单位，果实也有半径。把横向判定放宽到 51 后，边缘有明显接触的时刻就可以得分。纵向则只开放一小段区间，避免在松鼠还没到位时隔空吸走果子。

![第八颗果实之后的收集进度](/images/demos/harvest.webp)

一颗果实被接住时，立刻移出活动列表，计数加一，篮子短促地压扁再恢复，飞出几颗金色碎光。这几件事放在同一个更新周期，眼睛就能把动作和结果连在一起。

## 给第一局留点余地

第一颗果子固定落在正中间，让玩家看清一次完整的收集过程。之后的位置才随机，漏掉也不会扣分。收满十二颗就结束一局，试验操作时不用担心时间压力。

如果你也想试试，打开[小胡桃 · 秋日拾果记](/works/xiaohutao/)的作品页，点击「立即试玩」，也可以把单文件卡带存到电脑里。
