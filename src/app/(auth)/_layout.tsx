import { Stack } from 'expo-router';
import React from 'react';
import { useColors } from '@/presentation/providers/ThemeProvider';

export const unstable_settings = { initialRouteName: 'login' };

export default function AuthLayout() {
  const colors = useColors();
  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.mist } }}
    >
      <Stack.Screen name="login" />
      <Stack.Screen name="signup" />
      <Stack.Screen name="forgot-password" />
    </Stack>
  );
}
