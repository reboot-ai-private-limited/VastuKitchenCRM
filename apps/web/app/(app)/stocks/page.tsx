import { redirect } from 'next/navigation';

/** Stocks moved into Inventory; old links and bookmarks land on its product list. */
export default function StocksPage() {
  redirect('/inventory/products');
}
