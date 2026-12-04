import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { removeUnavailableConversation } from './assistant-conversation-cache';

describe('removeUnavailableConversation', () => {
  it('removes only the unavailable chat from the cached list', () => {
    const client = new QueryClient();
    client.setQueryData(['assistant', 'conversations'], { items: [{ id: 'deleted' }, { id: 'kept' }], nextCursor: null });
    removeUnavailableConversation(client, 'deleted');
    expect(client.getQueryData(['assistant', 'conversations'])).toEqual({ items: [{ id: 'kept' }], nextCursor: null });
  });
});
