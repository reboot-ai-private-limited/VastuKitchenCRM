import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeTimer } from './active-time';

test('hidden time and idle time are excluded, a partial final interval is flushed once', () => {
  const reports: number[] = [];
  const clock = activeTimer(0, false, (seconds) => reports.push(seconds));
  clock(10000, 'tick');
  clock(15000, 'activity');
  for (let t = 25000; t <= 95000; t += 10000) clock(t, 'tick');
  clock(98000, 'activity');
  clock(101500, 'pause');
  clock(101501, 'pause');
  clock(130000, 'tick');
  assert.deepEqual(reports, [10, 10, 10, 10, 10, 10, 3]);
});
