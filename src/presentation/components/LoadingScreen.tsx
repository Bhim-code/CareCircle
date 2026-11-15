import React from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { LOGO_TO_DOTS_GAP, LOADING_LABEL, logoWidth } from '../../application/loadingDots';
import { colors } from '../theme/theme';
import { BrandLogo } from './BrandLogo';
import { LoadingDots } from './LoadingDots';

/**
 * Shown while the app checks whether someone is signed in: the logo, with three pulsing dots below it.
 * It never waits for the network: the saved or built-in logo shows at once.
 */
export function LoadingScreen() {
  const { width } = useWindowDimensions();
  return (
    <View style={styles.container} accessible accessibilityRole="progressbar" accessibilityLabel={LOADING_LABEL}>
      <BrandLogo width={logoWidth(width)} decorative />
      <View style={styles.dots}>
        <LoadingDots announce={false} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  dots: { marginTop: LOGO_TO_DOTS_GAP },
});
