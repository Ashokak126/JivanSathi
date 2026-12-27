import assert from 'node:assert/strict';
import test from 'node:test';
import { DAILY_PROMPTS, getDailyPrompt, getUtcDayId } from '../src/utils/dailyPrompt';
import { doSyncChoicesMatch, isMessageVisibleTo, isSnapOpenable } from '../src/utils/chatFeatures';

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

test('delete for me hides a message only for the selected account', () => {
  const message = { hiddenFor: ['alice'] };
  assert.equal(isMessageVisibleTo(message, 'alice'), false);
  assert.equal(isMessageVisibleTo(message, 'bob'), true);
});

test('snap availability checks recipient, one-view state and expiry', () => {
  const snap = { recipientId: 'bob', mediaUrl: 'https://media.example/snap', expiresAt: { toMillis: () => 2000 }, openedAt: null };
  assert.equal(isSnapOpenable(snap, 'bob', 1000), true);
  assert.equal(isSnapOpenable(snap, 'alice', 1000), false);
  assert.equal(isSnapOpenable(snap, 'bob', 2000), false);
  assert.equal(isSnapOpenable({ ...snap, openedAt: {} }, 'bob', 1000), false);
});

test('Sathi Sync only reports a match for identical private picks', () => {
  assert.equal(doSyncChoicesMatch('Sunset walk', 'Sunset walk'), true);
  assert.equal(doSyncChoicesMatch('Sunset walk', 'Movie night'), false);
});
