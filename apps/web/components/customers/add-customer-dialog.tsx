'use client';

import { DEFAULT_COUNTRY, addCustomerBodySchema, type CustomerDto } from '@vastu/contracts';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { CountrySelect, dialFor } from '@/components/leads/country-select';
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
import { PhoneInput } from '@/components/ui/phone-input';
import { ApiError, api } from '@/lib/api/client';
import { useAddCustomer } from '@/lib/api/customers';

/** Someone who is already a customer but never came through the lead flow. */
export function AddCustomerDialog({
  open,
  onOpenChange,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** Stay where you are and take the customer (an order form), instead of opening their page. */
  onAdded?: (c: CustomerDto) => void;
}) {
  const router = useRouter();
  const add = useAddCustomer();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState(DEFAULT_COUNTRY);
  const [address, setAddress] = useState('');
  const [contactName, setContactName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [existingId, setExistingId] = useState<string | null>(null);

  function close(o: boolean) {
    if (add.isPending) return;
    if (!o) {
      setName('');
      setPhone('');
      setCity('');
      setCountry(DEFAULT_COUNTRY);
      setAddress('');
      setContactName('');
      setError(null);
      setExistingId(null);
    }
    onOpenChange(o);
  }

  async function takeExisting(id: string) {
    if (!onAdded) {
      close(false);
      router.push(`/customers/${id}`);
      return;
    }
    try {
      onAdded(await api<CustomerDto>(`/customers/${id}`));
      close(false);
    } catch (er) {
      setError(er instanceof ApiError ? er.message : 'Something went wrong. Please try again.');
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    // Inside an order form the submit must not reach it.
    e.stopPropagation();
    setError(null);
    setExistingId(null);
    const parsed = addCustomerBodySchema.safeParse({
      name,
      phone,
      ...(city.trim() ? { city } : {}),
      country,
      ...(address.trim() ? { address } : {}),
      ...(contactName.trim() ? { contactName } : {}),
    });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Check the details.');
    add.mutate(parsed.data, {
      onSuccess: (c) => {
        toast.success(`${c.name} added`);
        close(false);
        if (onAdded) onAdded(c);
        else router.push(`/customers/${c.id}`);
      },
      onError: (er) => {
        if (er instanceof ApiError && er.status === 409) {
          const id = (er.details as { existingCustomerId?: string } | undefined)
            ?.existingCustomerId;
          if (id) setExistingId(id);
        }
        setError(er instanceof ApiError ? er.message : 'Something went wrong. Please try again.');
      },
    });
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>Add a customer</DialogTitle>
            <DialogDescription>
              For someone who is already a customer. They get an account and a record, ready for
              their next project. They sign in with a WhatsApp code.
             Without a number they cannot sign in or get messages until you add one.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="cu-name">Name *</Label>
            <Input
              id="cu-name"
              autoFocus
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cu-contact">Point of contact name</Label>
            <Input
              id="cu-contact"
              value={contactName}
              maxLength={120}
              onChange={(e) => setContactName(e.target.value)}
            />
          </div>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="cu-country">Country</Label>
              <CountrySelect id="cu-country" value={country} onChange={setCountry} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cu-phone">Phone (optional)</Label>
              <PhoneInput
                key={country}
                defaultDial={dialFor(country)}
                id="cu-phone"
                value={phone}
                onChange={setPhone}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cu-city">City</Label>
              <Input
                id="cu-city"
                value={city}
                maxLength={120}
                onChange={(e) => setCity(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cu-address">Address</Label>
              <Input
                id="cu-address"
                value={address}
                maxLength={500}
                onChange={(e) => setAddress(e.target.value)}
              />
            </div>
          </div>
          {error && (
            <p role="alert" className="text-danger text-sm">
              {error}
              {existingId && (
                <>
                  {' '}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => void takeExisting(existingId)}
                  >
                    {onAdded ? 'Use this customer' : 'Open them'}
                  </button>
                </>
              )}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={add.isPending}>
              {add.isPending ? 'Adding…' : 'Add customer'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
