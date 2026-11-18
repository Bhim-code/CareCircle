import { Image } from 'expo-image';
import React, { useState } from 'react';
import { LOGO_ASPECT } from '../../application/loadingDots';
import { View } from 'react-native';
import { useBranding } from '../providers/BrandingProvider';
import { useTheme } from '../providers/ThemeProvider';

/** The white plate behind the logo on the dark look, in points. */
const PLATE_PADDING = 10;
const PLATE_RADIUS = 14;

const BUILT_IN = require('../../../assets/images/carecircle-logo.png');

interface BrandLogoProps {
  /** Width in points. The height follows the logo's shape. */
  width: number;
  /** Hide the image from screen readers (the screen already says what it is). */
  decorative?: boolean;
}

/**
 * The CareCircle logo. Shows the server's logo (kept on the phone's disk by expo-image) and the
 * logo built into the app while that is not available: on the first start, with no network, or
 * if the server's image cannot be loaded.
 */
export function BrandLogo({ width, decorative = false }: BrandLogoProps) {
  const { logoUri } = useBranding();
  const { scheme, colors } = useTheme();
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const remote = logoUri !== null && logoUri !== failedUri ? logoUri : null;

  // The logo is dark lettering on a clear background, so on the dark look it sits on a white plate.
  const plate = scheme === 'dark' ? PLATE_PADDING : 0;
  const image = (
    <Image
      source={remote ? { uri: remote } : BUILT_IN}
      placeholder={BUILT_IN}
      placeholderContentFit="contain"
      cachePolicy="disk"
      contentFit="contain"
      transition={remote ? 150 : 0}
      onError={() => {
        if (remote) setFailedUri(remote);
      }}
      style={{ width: width - plate * 2, aspectRatio: LOGO_ASPECT }}
      accessible={!decorative}
      accessibilityLabel={decorative ? undefined : 'CareCircle'}
      accessibilityElementsHidden={decorative}
      importantForAccessibility={decorative ? 'no-hide-descendants' : 'auto'}
    />
  );
  if (plate === 0) return image;
  return <View style={{ backgroundColor: colors.white, borderRadius: PLATE_RADIUS, padding: plate }}>{image}</View>;
}
