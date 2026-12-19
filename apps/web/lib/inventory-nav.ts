/** The tabs inside Inventory. Each phase of the build adds its tab here; the sidebar stays one item. */
export interface InventoryTab {
  href: string;
  label: string;
}

export const INVENTORY_TABS: readonly InventoryTab[] = [
  { href: '/inventory/stock', label: 'Stock' },
  { href: '/inventory/products', label: 'Products' },
  { href: '/inventory/purchase', label: 'Purchase' },
  { href: '/inventory/sales', label: 'Sales' },
  { href: '/inventory/transfers', label: 'Transfers' },
  { href: '/inventory/masters', label: 'Masters' },
];

export const INVENTORY_LANDING = INVENTORY_TABS[0]?.href ?? '/inventory/stock';
