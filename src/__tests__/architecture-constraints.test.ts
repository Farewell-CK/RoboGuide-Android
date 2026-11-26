import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const srcDir = resolve(process.cwd(), 'src');

function readSrc(relPath: string): string {
  return readFileSync(resolve(srcDir, relPath), 'utf8');
}

test('DeviceDetailModal.vue removes low-level gait/joystick controls and enforces read-only posture observation', () => {
  const src = readSrc('components/DeviceDetailModal.vue');

  const forbidden = [
    'setGait',
    'sendCmd',
    '立正站立',
    '屈膝待命',
    '小跑步态',
    '高PD刹车',
    '人工遥控微调',
    'Manual Override',
    '具身步态与姿态控制',
  ];
  for (const token of forbidden) {
    assert.equal(
      src.includes(token),
      false,
      `DeviceDetailModal.vue must not contain low-level control token: ${token}`
    );
  }

  assert.ok(src.includes('上报状态 / 姿态 (只读观测)'));
  assert.ok(src.includes('分布式具身协同'));
  assert.ok(src.includes('地图画面跟随'));
  assert.ok(src.includes('让它执行任务'));
});

test('FpvVideoModal.vue removes teleop joystick button, exposes open-detail, and keeps local phone Camera2 isolated from robot nodes', () => {
  const src = readSrc('components/FpvVideoModal.vue');

  const forbidden = ['打开操作摇杆', 'open-teleop', 'setGait', 'sendCmd'];
  for (const token of forbidden) {
    assert.equal(
      src.includes(token),
      false,
      `FpvVideoModal.vue must not contain teleop token: ${token}`
    );
  }

  assert.ok(src.includes('open-detail'));
  assert.ok(src.includes('节点状态与任务'));
  assert.ok(src.includes('isLocalPhoneTarget'));
  assert.ok(src.includes('fetchLatestNodeCapture'));
});

test('App.vue, DeviceMesh.vue, EStopModal.vue, and MissionCommander.vue avoid low-level gait/teleop controls', () => {
  const appSrc = readSrc('App.vue');
  assert.equal(appSrc.includes('open-teleop'), false, 'App.vue must not bind @open-teleop');
  assert.ok(appSrc.includes('@open-detail="openDeviceDetailFromFpv"'));

  for (const file of [
    'components/DeviceMesh.vue',
    'components/EStopModal.vue',
    'components/MissionCommander.vue',
  ]) {
    const content = readSrc(file);
    for (const token of ['setGait', 'sendCmd', '打开操作摇杆', '人工遥控']) {
      assert.equal(
        content.includes(token),
        false,
        `${file} must not contain low-level control token: ${token}`
      );
    }
  }
});
