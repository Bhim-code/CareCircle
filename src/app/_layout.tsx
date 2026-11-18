import { DarkTheme, DefaultTheme, Stack, ThemeProvider as NavigationThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { createBrandingService, createBrandingStore, createContainer, createThemeStore } from '@/container';
import { DevToolbar } from '@/presentation/components/DevToolbar';
import { LoadingScreen } from '@/presentation/components/LoadingScreen';
import { AuthProvider, useAuth } from '@/presentation/providers/AuthProvider';
import { BrandingProvider } from '@/presentation/providers/BrandingProvider';
import { ThemeProvider, useColors, useTheme } from '@/presentation/providers/ThemeProvider';

export default function RootLayout() {
  // Build the concrete services once, here, and hand them down as interfaces.
  const [container] = useState(createContainer);
  const [brandingService] = useState(createBrandingService);
  const [brandingStore] = useState(createBrandingStore);
  const [themeStore] = useState(createThemeStore);

  return (
    <ThemeProvider store={themeStore}>
    <BrandingProvider service={brandingService} store={brandingStore}>
      <AuthProvider
        service={container.authService}
        isDemo={container.isDemo}
        demoAccounts={container.demoAccounts}
        devControls={container.devControls}
        beforeSignOut={container.beforeSignOut ?? undefined}
      >
        <ThemedStatusBar />
        <View style={styles.fill}>
          <RootNavigator />
          {/* Renders nothing in release builds. */}
          <DevToolbar />
        </View>
      </AuthProvider>
    </BrandingProvider>
    </ThemeProvider>
  );
}

/** Light status-bar icons on the dark look, dark ones on the light look. */
function ThemedStatusBar() {
  const { scheme } = useTheme();
  return <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />;
}

/** The single place that decides who may see which part of the app. */
function RootNavigator() {
  const colors = useColors();
  const { scheme } = useTheme();
  const { status } = useAuth();

  if (status === 'loading') return <LoadingScreen />;

  const signedIn = status === 'signedIn';
  // Signed in, but a supervisor has not approved the account yet.
  const pending = status === 'pending';

  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  // The navigation library paints its own backgrounds, so give it this app's colours.
  const navigationTheme = {
    ...base,
    colors: { ...base.colors, primary: colors.harbor, background: colors.mist, card: colors.paper, text: colors.ink, border: colors.line },
  };

  return (
    <NavigationThemeProvider value={navigationTheme}>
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
    </NavigationThemeProvider>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
