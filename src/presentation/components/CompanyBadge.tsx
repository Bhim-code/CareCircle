import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import type { UserCompany } from '../../domain/entities/AuthUser';
import { radius, spacing, type Palette } from '../theme/theme';
import { useStyles } from '../providers/ThemeProvider';
import { AppText } from './AppText';

/** Height and width of the logo, in points. */
const LOGO_SIZE = 36;

/**
 * The company's small logo with its name, for the top of the home screen. With no logo, or when
 * the logo cannot be loaded (its link may have just expired), the name is shown alone.
 */
export function CompanyBadge({ company }: { company: UserCompany }) {
  const styles = useStyles(createStyles);
  const [failed, setFailed] = useState(false);

  // A fresh link (from the next look at /me) deserves a new try.
  useEffect(() => setFailed(false), [company.logoUri]);

  const showLogo = company.logoUri !== null && !failed;

  return (
    <View style={styles.row} accessible accessibilityLabel={`Your company: ${company.name}`}>
      {showLogo ? (
        <Image
          source={{ uri: company.logoUri ?? undefined }}
          style={styles.logo}
          resizeMode="contain"
          accessible={false}
          onError={() => setFailed(true)}
        />
      ) : null}
      <AppText variant="label" style={styles.name} numberOfLines={2}>
        {company.name}
      </AppText>
    </View>
  );
}

const createStyles = (colors: Palette) => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  logo: { width: LOGO_SIZE, height: LOGO_SIZE, borderRadius: radius.field, backgroundColor: colors.white },
  name: { flex: 1 },
});
