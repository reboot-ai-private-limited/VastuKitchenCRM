import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { popStepHistory, pushStepHistory } from './navigation-history';

describe('navigation step history', () => {
  it('pushes new steps in visit order', () => {
    let history = ['chat'] as const as string[];
    history = pushStepHistory(history, 'todos');
    history = pushStepHistory(history, 'docs');
    assert.deepEqual(history, ['chat', 'todos', 'docs']);
  });

  it('is a no-op when pushing the current top step', () => {
    const history = ['chat', 'todos'];
    assert.deepEqual(pushStepHistory(history, 'todos'), ['chat', 'todos']);
  });

  it('deduplicates revisited steps and moves them to the top', () => {
    const history = ['chat', 'todos', 'docs'];
    assert.deepEqual(pushStepHistory(history, 'todos'), ['chat', 'docs', 'todos']);
  });

  it('pops one step at a time and stops at the last remaining item', () => {
    let history = ['chat', 'todos', 'docs'];
    history = popStepHistory(history);
    assert.deepEqual(history, ['chat', 'todos']);
    history = popStepHistory(history);
    assert.deepEqual(history, ['chat']);
    history = popStepHistory(history);
    assert.deepEqual(history, ['chat']);
  });

  it('handles empty history safely on pop', () => {
    assert.deepEqual(popStepHistory([]), []);
  });
});
