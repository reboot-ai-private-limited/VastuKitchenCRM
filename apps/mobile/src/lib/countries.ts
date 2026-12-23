/** The countries phone numbers and leads can belong to: the Admin adds to them in Settings. */
import { useEffect } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { setPhoneCountries, type CountryDto } from '@vastu/contracts';
import { request } from '@/lib/api/client';

const KEY = 'countries';

/** The list from last time, so numbers read correctly with no connection. */
export async function restoreCountries(): Promise<void> {
  try {
    const saved = await AsyncStorage.getItem(KEY);
    if (saved) setPhoneCountries(JSON.parse(saved) as CountryDto[]);
  } catch {
    // The built-in countries still work.
  }
}

export async function refreshCountries(): Promise<void> {
  try {
    const list = await request<CountryDto[]>('GET', '/countries', undefined, {
      anonymous: true,
      timeoutMs: 8_000,
    });
    setPhoneCountries(list);
    await AsyncStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Offline: keep what we have.
  }
}

/** Mount once, in the root layout: fetches at launch and on return to the foreground. */
export function useCountriesBootstrap(): void {
  useEffect(() => {
    void refreshCountries();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refreshCountries();
    });
    return () => sub.remove();
  }, []);
}
