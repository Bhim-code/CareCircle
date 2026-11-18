import { Stack } from 'expo-router';
import React from 'react';
import { useColors } from '@/presentation/providers/ThemeProvider';

// The list and the add/edit form sit inside the Records tab, so the tab bar stays visible.
export default function RecordsLayout() {
  const colors = useColors();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.mist } }} />;
}
