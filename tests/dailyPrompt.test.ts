import assert from 'node:assert/strict';
import test from 'node:test';
import { DAILY_PROMPTS, getDailyPrompt, getUtcDayId } from '../src/utils/dailyPrompt';

test('the same friend chat receives the same daily prompt', () => {
  const firstView = getDailyPrompt('alice_bob', '2026-12-25');
  const secondView = getDailyPrompt('alice_bob', '2026-12-25');

  assert.deepEqual(firstView, secondView);
  assert.ok(DAILY_PROMPTS.some((prompt) => prompt.id === firstView.id));
});

test('daily prompt date uses a consistent UTC calendar day', () => {
  assert.equal(getUtcDayId(new Date('2026-12-25T23:59:59.000Z')), '2026-12-25');
  assert.equal(getUtcDayId(new Date('2026-12-26T00:00:00.000Z')), '2026-12-26');
});
