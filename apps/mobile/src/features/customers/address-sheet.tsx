import { useState } from 'react';
import { View } from 'react-native';
import { DEFAULT_COUNTRY, type CustomerDto } from '@vastu/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { CountryField } from '@/components/ui/country-field';
import { FormField } from '@/components/ui/form-field';
import { Text } from '@/components/ui/text';
import { colors, space } from '@/constants/theme';
import { useUpdateCustomerDetails } from './use-customers';

/** Where the customer is. Their billing address is separate and edited on the web. */
export function AddressSheet({ customer, onClose }: { customer: CustomerDto; onClose: () => void }) {
  const save = useUpdateCustomerDetails(customer.id);
  const [country, setCountry] = useState(customer.country ?? DEFAULT_COUNTRY);
  const [city, setCity] = useState(customer.city ?? '');
  const [address, setAddress] = useState(customer.address ?? '');
  const [error, setError] = useState<string | null>(null);

  return (
    <BottomSheet
      visible
      onClose={onClose}
      title="Customer address"
      subtitle="The billing address for GST is separate"
      footer={
        <Button
          title="Save"
          size="lg"
          loading={save.isPending}
          onPress={() => {
            setError(null);
            save.mutate(
              { country, city: city.trim() || null, address: address.trim() || null },
              { onSuccess: onClose, onError: (e) => setError(e.message) },
            );
          }}
          fullWidth
        />
      }
    >
      <View style={{ gap: space[3] }}>
        <CountryField value={country} onChange={setCountry} />
        <FormField label="City" value={city} onChangeText={setCity} maxLength={120} />
        <FormField label="Address" value={address} onChangeText={setAddress} maxLength={500} />
        {error ? (
          <Text variant="caption" color={colors.destructive}>
            {error}
          </Text>
        ) : null}
      </View>
    </BottomSheet>
  );
}
