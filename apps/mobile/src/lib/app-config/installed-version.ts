import { requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';

// Native releases may have a newer version than the embedded Expo manifest.
const manifestVersion = Constants.expoConfig?.version ?? '0';
export const APP_VERSION =
  Constants.executionEnvironment === 'storeClient'
    ? manifestVersion
    : requireOptionalNativeModule<{ nativeApplicationVersion?: string }>('ExpoApplication')
        ?.nativeApplicationVersion || manifestVersion;
