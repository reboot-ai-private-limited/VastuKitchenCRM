import { redirect } from 'next/navigation';
import { INVENTORY_LANDING } from '@/lib/inventory-nav';

export default function InventoryIndex() {
  redirect(INVENTORY_LANDING);
}
