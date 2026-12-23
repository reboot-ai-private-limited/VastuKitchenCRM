'use client';

import { DEFAULT_COUNTRY, type CustomerDto } from '@vastu/contracts';
import { MapPin } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { CountrySelect, countryName } from '@/components/leads/country-select';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api/client';
import { useUpdateCustomerDetails } from '@/lib/api/customers';
import { useAuth } from '@/lib/auth';

/** Where the customer is. Their billing address is kept separately, under GST and billing. */
export function CustomerAddress({ customer }: { customer: CustomerDto }) {
  const role = useAuth().user?.role;
  const canEdit = role === 'ADMIN' || role === 'SALES' || role === 'OFFICE';
  const [open, setOpen] = useState(false);
  const line = [
    customer.address,
    customer.city,
    customer.country ? countryName(customer.country) : null,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <>
      <p className="text-muted-foreground text-sm">Contact: {customer.contactName ?? '—'}</p>
      <p className="text-muted-foreground flex items-center gap-1.5 text-sm">
        <MapPin className="size-3.5 shrink-0" aria-hidden />
        {line || 'No address'}
        {canEdit && (
          <Button
            variant="link"
            size="sm"
            className="h-auto px-1 py-0 text-xs"
            onClick={() => setOpen(true)}
          >
            Edit
          </Button>
        )}
        {open && <AddressDialog customer={customer} onClose={() => setOpen(false)} />}
      </p>
    </>
  );
}

function AddressDialog({ customer, onClose }: { customer: CustomerDto; onClose: () => void }) {
  const save = useUpdateCustomerDetails(customer.id);
  const [country, setCountry] = useState(customer.country ?? DEFAULT_COUNTRY);
  const [city, setCity] = useState(customer.city ?? '');
  const [address, setAddress] = useState(customer.address ?? '');
  const [contactName, setContactName] = useState(customer.contactName ?? '');

  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(
              {
                country,
                city: city.trim() || null,
                address: address.trim() || null,
                contactName: contactName.trim() || null,
              },
              {
                onSuccess: () => {
                  toast.success('Details saved');
                  onClose();
                },
                onError: (er) =>
                  toast.error(er instanceof ApiError ? er.message : 'Couldn’t save.'),
              },
            );
          }}
        >
          <DialogHeader>
            <DialogTitle>Contact and address</DialogTitle>
            <DialogDescription>
              Who to ask for and where they are. The billing address for GST is separate.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="ca-contact">Point of contact name</Label>
            <Input
              id="ca-contact"
              value={contactName}
              maxLength={120}
              onChange={(e) => setContactName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ca-country">Country</Label>
            <CountrySelect id="ca-country" value={country} onChange={setCountry} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ca-city">City</Label>
            <Input
              id="ca-city"
              value={city}
              maxLength={120}
              onChange={(e) => setCity(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ca-address">Address</Label>
            <Input
              id="ca-address"
              value={address}
              maxLength={500}
              onChange={(e) => setAddress(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
