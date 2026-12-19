export interface Transfer {
  id: string;
  number: string;
  fromLocationId: string;
  toLocationId: string;
  note: string | null;
  lines: { productId: string; variantId: string; quantity: number }[];
  byId: string | null;
  at: Date;
}
export type NewTransfer = Omit<Transfer, 'id'>;

export interface TransferRepositoryPort {
  nextNumber(prefix: string, year: number): Promise<string>;
  create(input: NewTransfer): Promise<Transfer>;
  list(page: { page: number; pageSize: number }): Promise<{ items: Transfer[]; total: number }>;
}
