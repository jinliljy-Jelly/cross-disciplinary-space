/**
 * 设备协议与状态机测试
 *
 * 覆盖设计文档里几条必须成立的约束：
 *   1. 点击分区不能串状态（录音时误触待机按钮必须无效）
 *   2. 录音软锁（同场不能两台同时录音）
 *   3. 事件幂等（设备重连重发不能重复触发）
 *   4. 待机表情按时长分级
 *   5. 草稿分页不切坏中文
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { DeviceRegistry } from "../server/devices/registry";
import { MockDevice, createMockPair } from "../server/devices/mock";
import {
  resolveTap,
  idleEmotionFor,
  isSleepyPhase,
  TAP_REGIONS,
  RECORD,
  RECORD_MAX_BYTES,
  SCREEN,
} from "../src/devices/protocol";
import { paginate, LINE_CHARS, PAGE_LINES } from "../server/devices/routes";

// ───────────────────────── 点击分区 ─────────────────────────

test("待机态两个按钮分别触发录音与 agent，且互不重叠", () => {
  // 左按钮中心
  assert.equal(resolveTap("idle", 80, 195), "record.start");
  // 右按钮中心
  assert.equal(resolveTap("idle", 230, 195), "agent.request");
  // 两按钮之间的缝隙不属于任何按钮
  assert.equal(resolveTap("idle", 160, 195), null);
});

test("点击分区按状态分派，不会跨状态误触发", () => {
  // 待机的"说话"按钮与录音的"结束"按钮在物理上重叠（都在屏幕底部），
  // 这是有意的：同一块区域在两种状态下含义不同。分派保证不会同时生效。
  assert.equal(resolveTap("idle", 80, 195), "record.start");
  assert.equal(resolveTap("recording", 80, 195), "record.end");
  assert.notEqual(resolveTap("idle", 80, 195), resolveTap("recording", 80, 195));

  // 录音态下，待机专属的 agent 按钮（x=164~308）不该在录音态生效
  assert.equal(resolveTap("recording", 300, 195), null);

  // 草稿态的翻页区只在草稿态有效
  assert.equal(resolveTap("idle", 280, 15), null);
  assert.equal(resolveTap("draft", 280, 15), "draft.nextPage");
});

test("已知风险：待机与草稿的按钮位置几乎重合，但语义不同", () => {
  // 这条不是"通过即安全"，而是把设计里的隐患固化成测试，
  // 一旦有人调整分区能立刻看到影响面。
  //
  // 待机右按钮 = "让 agent 生成"   x=164~308, y=178~215
  // 草稿右按钮 = "确认发送"         x=170~300, y=180~220
  //
  // 学生在待机态连点两下右侧，第二下会落在草稿态的"发送"上。
  // 缓解措施（固件侧）：进入草稿态后，右侧按钮在未翻页/未停留
  // 一定时间前不响应；或加 300ms 的按下确认动画。
  const idleRight = resolveTap("idle", 230, 200);
  const draftRight = resolveTap("draft", 230, 200);
  assert.equal(idleRight, "agent.request");
  assert.equal(draftRight, "draft.send");
  assert.notEqual(idleRight, draftRight, "同一物理位置在不同状态下含义不同，需靠固件防连点");

  // 左按钮同理：待机="说话"，草稿="修改"
  assert.equal(resolveTap("idle", 80, 200), "record.start");
  assert.equal(resolveTap("draft", 80, 200), "draft.edit");
});

test("草稿态的三个区域各自命中", () => {
  assert.equal(resolveTap("draft", 80, 200), "draft.edit");
  assert.equal(resolveTap("draft", 230, 200), "draft.send");
  assert.equal(resolveTap("draft", 280, 15), "draft.nextPage");
});

test("所有分区都在屏幕范围内且与脸部不冲突", () => {
  for (const r of TAP_REGIONS) {
    assert.ok(r.x >= 0 && r.y >= 0, `${r.name} 起点越界`);
    assert.ok(r.x + r.w <= SCREEN.width, `${r.name} 右边越界`);
    assert.ok(r.y + r.h <= SCREEN.height, `${r.name} 下边越界`);
  }
  // 嘴巴最大张开时占到 y=171，待机按钮必须从 178 之后开始
  const idleButtons = TAP_REGIONS.filter((r) => r.mode === "idle");
  for (const b of idleButtons) assert.ok(b.y > 171, `${b.name} 会压到嘴巴`);
});

// ───────────────────────── 录音软锁 ─────────────────────────

test("录音软锁：A 录音时 B 拿不到锁", () => {
  const reg = new DeviceRegistry();
  const [a, b] = createMockPair(reg);

  assert.equal(a.tapButton("speak"), true);
  assert.equal(reg.recordingOwner(), "stu-a");

  // B 尝试开始录音：直接调 acquireLock 应失败
  assert.equal(reg.acquireLock("stu-b"), false);
  assert.equal(reg.recordingOwner(), "stu-a");

  // A 结束后 B 才能拿
  a.tapButton("stop");
  assert.equal(reg.recordingOwner(), null);
  assert.equal(reg.acquireLock("stu-b"), true);
  assert.equal(reg.recordingOwner(), "stu-b");
});

test("重复事件按 eventId 幂等丢弃", () => {
  const reg = new DeviceRegistry();
  reg.register({ id: "stu-a", baseUrl: "http://a", memberId: "chen" });
  const e = { eventId: "same-id", event: "draft.send" as const, deviceId: "stu-a" };
  assert.equal(reg.receive(e), true, "第一次应接受");
  assert.equal(reg.receive(e), false, "重复的应丢弃");
});

test("未注册设备的事件被拒绝", () => {
  const reg = new DeviceRegistry();
  const accepted = reg.receive({ eventId: "x", event: "record.start", deviceId: "ghost" });
  assert.equal(accepted, false);
});

test("离线设备的锁会被清理释放", () => {
  const reg = new DeviceRegistry();
  reg.register({ id: "stu-a", baseUrl: "http://a", memberId: "chen" });
  reg.acquireLock("stu-a");
  assert.equal(reg.recordingOwner(), "stu-a");

  // 把 lastSeenAt 推到很久以前，再 sweep
  const rec = reg.get("stu-a")!;
  assert.ok(rec);
  const raw = (reg as unknown as { devices: Map<string, { lastSeenAt: number }> }).devices;
  raw.get("stu-a")!.lastSeenAt = Date.now() - 60_000;
  reg.sweep();

  assert.equal(reg.get("stu-a")!.online, false);
  assert.equal(reg.recordingOwner(), null, "离线后应释放锁");
});

// ───────────────────────── 待机表情分级 ─────────────────────────

test("待机表情随无交互时长分级，90 秒后犯困", () => {
  assert.equal(idleEmotionFor(0), "neutral");
  assert.equal(idleEmotionFor(29_999), "neutral");
  assert.equal(idleEmotionFor(30_000), "doubt");
  assert.equal(idleEmotionFor(89_999), "doubt");
  assert.equal(idleEmotionFor(90_000), "sleepy");

  assert.equal(isSleepyPhase(89_999), false);
  assert.equal(isSleepyPhase(90_000), true);
});

// ───────────────────────── 草稿分页 ─────────────────────────

test("短文本不分页", () => {
  const pages = paginate("建议用舵机带动耳朵。");
  assert.equal(pages.length, 1);
  assert.equal(pages[0], "建议用舵机带动耳朵。");
});

test("长文本分页且每页不超过容量", () => {
  const long = "讨论".repeat(200); // 400 字
  const pages = paginate(long);
  assert.ok(pages.length > 1, "应当分页");
  for (const p of pages) {
    assert.ok(p.length <= LINE_CHARS * PAGE_LINES, `单页超长: ${p.length}`);
  }
  // 内容不丢字（去掉换行影响后比对）
  assert.equal(pages.join("").length, long.length);
});

test("分页优先在标点处断开", () => {
  // 构造刚好超过一页、且在断点附近有句号的文本
  const unit = "这是第一句话。"; // 7 字
  const text = unit.repeat(20); // 140 字，超过 108
  const pages = paginate(text);
  assert.ok(pages.length >= 2);
  // 第一页应该以句号结尾，而不是把词切断
  assert.ok(pages[0].endsWith("。"), `第一页结尾是: ${pages[0].slice(-3)}`);
});

// ───────────────────────── 录音规格 ─────────────────────────

test("录音规格与固件一致，最大体积在路由限制内", () => {
  assert.equal(RECORD.sampleRate, 16000);
  assert.equal(RECORD.channels, 1);
  assert.equal(RECORD.bitsPerSample, 16);
  assert.equal(RECORD.maxMs, 15000);
  assert.equal(RECORD.warnMs, 10000);

  // 15 秒 16kHz 单声道 16bit ≈ 480KB，必须大于全局 200KB 限制
  assert.ok(RECORD_MAX_BYTES > 200_000, "15 秒录音应超过全局 bodyLimit，需要专用路由");
  assert.ok(RECORD_MAX_BYTES < 600_000, "体积估算不应离谱");
});

// ───────────────────────── Mock 设备 ─────────────────────────

test("mock 设备的心跳让离线设备恢复在线", () => {
  const reg = new DeviceRegistry();
  const d = new MockDevice({ id: "stu-a", memberId: "chen", registry: reg });
  const raw = (reg as unknown as { devices: Map<string, { lastSeenAt: number; online: boolean }> }).devices;
  raw.get("stu-a")!.lastSeenAt = Date.now() - 60_000;
  reg.sweep();
  assert.equal(reg.get("stu-a")!.online, false);

  reg.heartbeat(d.id);
  assert.equal(reg.get("stu-a")!.online, true);
});

test("mock 设备按下说话会进入录音态", () => {
  const reg = new DeviceRegistry();
  const [a] = createMockPair(reg);
  a.tapButton("speak");
  assert.equal(a.mode, "recording");
  assert.equal(reg.get("stu-a")!.recording, true);
});

test("mock 设备点 agent 按钮进入草稿态并置为疑惑表情", () => {
  const reg = new DeviceRegistry();
  const [a] = createMockPair(reg);
  a.tapButton("agent");
  assert.equal(a.mode, "draft");
  assert.equal(reg.get("stu-a")!.emotion, "doubt");
});
