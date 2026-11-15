import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { createBrandingService, createBrandingStore, createContainer } from '@/container';
import { DevToolbar } from '@/presentation/components/DevToolbar';
import { LoadingScreen } from '@/presentation/components/LoadingScreen';
import { AuthProvider, useAuth } from '@/presentation/providers/AuthProvider';
import { BrandingProvider } from '@/presentation/providers/BrandingProvider';
import { colors } from '@/presentation/theme/theme';

export default function RootLayout() {
  // Build the concrete services once, here, and hand them down as interfaces.
  const [container] = useState(createContainer);
  const [brandingService] = useState(createBrandingService);
  const [brandingStore] = useState(createBrandingStore);

  return (
    <BrandingProvider service={brandingService} store={brandingStore}>
      <AuthProvider
        service={container.authService}
        isDemo={container.isDemo}
        demoAccounts={container.demoAccounts}
        devControls={container.devControls}
        beforeSignOut={container.beforeSignOut ?? undefined}
      >
        <StatusBar style="dark" />
        <View style={styles.fill}>
          <RootNavigator />
          {/* Renders nothing in release builds. */}
          <DevToolbar />
        </View>
      </AuthProvider>
    </BrandingProvider>
  );
}

/** The single place that decides who may see which part of the app. */
function RootNavigator() {
  const { status } = useAuth();

  if (status === 'loading') return <LoadingScreen />;

  const signedIn = status === 'signedIn';
  // Signed in, but a supervisor has not approved the account yet.
  const pending = status === 'pending';

  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.mist } }}
    >
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(main)" />
      </Stack.Protected>
      <Stack.Protected guard={pending}>
        <Stack.Screen name="(pending)" />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn && !pending}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      {/* Opened from the reset email, so it works whether or not someone is signed in. */}
      <Stack.Screen name="reset-password" />
    </Stack>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
