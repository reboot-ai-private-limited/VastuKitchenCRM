import { fireEvent, render, screen } from '@testing-library/react';
import type { ReceiptDto } from '@vastu/contracts';
import { expect, it, vi } from 'vitest';
import { ReceiptDialog } from './receipt-dialog';

const mutate = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/inventory', () => ({
  useMasters: () => ({ data: { items: [{ id: 'rack', fullName: 'Rack' }] } }),
  useValidateReceipt: () => ({ mutate, isPending: false }),
}));

it('starts partial receipts at zero and submits only the quantities entered', () => {
  const receipt = {
    id: 'receipt', number: 'R1', purchaseOrderNumber: 'P1',
    lines: ['A', 'B'].map((code) => ({
      id: code, label: code, code, unit: 'pcs', orderedTotal: 10, expected: 10, receivedSoFar: 0,
    })),
  } as ReceiptDto;
  render(<ReceiptDialog receipt={receipt} onClose={vi.fn()} />);
  const first = screen.getByLabelText('Received A') as HTMLInputElement;
  expect(first.value).toBe('10');
  fireEvent.change(screen.getByLabelText('Put away in'), { target: { value: 'rack' } });
  fireEvent.click(screen.getByText('Partly Receive'));
  expect(first.value).toBe('0');
  expect(screen.getByText('Confirm partial receipt').hasAttribute('disabled')).toBe(true);
  fireEvent.change(first, { target: { value: '6' } });
  expect(screen.getByText(/4 pcs pending/)).toBeDefined();
  fireEvent.click(screen.getByText('Confirm partial receipt'));
  expect(mutate.mock.calls[0]?.[0].body.lines).toEqual([
    { lineId: 'A', quantity: 6 }, { lineId: 'B', quantity: 0 },
  ]);
  fireEvent.click(screen.getByText('Receive All'));
  expect(first.value).toBe('10');
});
