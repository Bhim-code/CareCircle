import { Stack } from 'expo-router';
import React from 'react';
import { useColors } from '@/presentation/providers/ThemeProvider';

// The list and the "extra work" form sit inside the Tasks tab, so the tab bar stays visible.
export default function TasksLayout() {
  const colors = useColors();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.mist } }} />;
}
