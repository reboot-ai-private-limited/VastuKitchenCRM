import { DEFAULT_PRICE_LISTS } from '@vastu/contracts';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PriceListsEditor } from './price-lists-editor';

afterEach(() => {
  vi.unstubAllGlobals();
});
const mutate = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/price-lists', () => ({
  usePriceLists: () => ({ data: { lists: [DEFAULT_PRICE_LISTS[0]], choices: [] } }),
  useSavePriceList: () => ({ mutate }),
}));
vi.mock('@/lib/api/countries', () => ({ useCountries: () => ({ data: [] }) }));

it('edits only selected rates and keeps the two board adjustments separate', () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  mutate.mockImplementation((_payload, options) => options.onSuccess());
  render(<PriceListsEditor />);
  fireEvent.click(screen.getByText('Edit rates'));
  expect(screen.queryByLabelText('Name')).toBeNull();
  const price = screen.getByRole('spinbutton', { name: /Toilet cubicle with SS/ });
  fireEvent.change(price, { target: { value: '23000' } });
  const extra = screen.getByRole('spinbutton', { name: /18 mm board.*Urinal/ });
  fireEvent.change(extra, { target: { value: '-500' } });
  fireEvent.click(screen.getByText('Save'));
  const { id, ...body } = structuredClone(DEFAULT_PRICE_LISTS[0]!);
  body.items[0]!.rate = 23000;
  body.adjustments[1]!.amount = -500;
  expect(mutate.mock.calls[0]?.[0]).toEqual({ id, body });
  fireEvent.click(screen.getByText('Manage'));
  expect(screen.getByLabelText('Name')).toBeDefined();
});
