import { Stack } from 'expo-router';
import React from 'react';
import { useColors } from '@/presentation/providers/ThemeProvider';

// The list and the detail screen sit inside the Medications tab, so the tab bar stays visible.
export default function MedicationsLayout() {
  const colors = useColors();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.mist } }} />;
}
