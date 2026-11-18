import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { describeAuthError } from '@/application/describeAuthError';
import { readResetToken, validateNewPassword, type NewPasswordErrors } from '@/application/passwordReset';
import { AuthError } from '@/domain/errors/AuthError';
import { AppText } from '@/presentation/components/AppText';
import { Banner } from '@/presentation/components/Banner';
import { Button } from '@/presentation/components/Button';
import { Screen } from '@/presentation/components/Screen';
import { TextField } from '@/presentation/components/TextField';
import { TextLink } from '@/presentation/components/TextLink';
import { useAuth } from '@/presentation/providers/AuthProvider';
import { spacing } from '@/presentation/theme/theme';
import { useColors } from '@/presentation/providers/ThemeProvider';

/**
 * "Choose a new password", opened from the reset email (carecircle://reset-password?token=…).
 * It sits outside the signed-in and signed-out groups so the link works whoever is on the phone.
 */
export default function ResetPasswordScreen() {
  const colors = useColors();
  const router = useRouter();
  const { confirmPasswordReset } = useAuth();
  const token = readResetToken(useLocalSearchParams<{ token?: string | string[] }>().token);

  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [fieldErrors, setFieldErrors] = useState<NewPasswordErrors>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A link that is wrong, used or expired cannot work again, so the form gives way to "ask again".
  const [linkInvalid, setLinkInvalid] = useState(token === null);
  const [done, setDone] = useState(false);

  async function handleSubmit() {
    const problems = validateNewPassword(password, repeat);
    setFieldErrors(problems);
    if (problems.password || problems.repeat || token === null) return;
    setLoading(true);
    setError(null);
    try {
      await confirmPasswordReset(token, password);
      setDone(true);
    } catch (caught) {
      if (caught instanceof AuthError && caught.code === 'reset_link_invalid') setLinkInvalid(true);
      else setError(describeAuthError(caught));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Screen>
      <View style={styles.header}>
        <AppText variant="heading" color={colors.harbor}>
          CareCircle
        </AppText>
        <AppText variant="title">Choose a new password</AppText>
      </View>

      {done ? (
        <>
          <Banner tone="success">Password changed. Sign in with your new password.</Banner>
          <Button label="Go to sign in" onPress={() => router.replace('/login')} />
        </>
      ) : linkInvalid ? (
        <>
          <Banner tone="error">This link has expired or was already used. Ask for a new one.</Banner>
          <Button label="Ask for a new link" onPress={() => router.replace('/forgot-password')} />
          <View style={styles.links}>
            <TextLink label="Back to sign in" onPress={() => router.replace('/login')} />
          </View>
        </>
      ) : (
        <>
          <AppText color={colors.inkSoft}>Use at least 8 characters. You will be signed out on every phone.</AppText>
          {error ? <Banner tone="error">{error}</Banner> : null}
          <TextField
            label="New password"
            value={password}
            onChangeText={setPassword}
            error={fieldErrors.password}
            secret
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="next"
          />
          <TextField
            label="Repeat password"
            value={repeat}
            onChangeText={setRepeat}
            error={fieldErrors.repeat}
            secret
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            onSubmitEditing={handleSubmit}
            returnKeyType="go"
          />
          <Button label="Save new password" onPress={handleSubmit} loading={loading} />
          <View style={styles.links}>
            <TextLink label="Back to sign in" onPress={() => router.replace('/login')} />
          </View>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.xs, marginTop: spacing.lg, marginBottom: spacing.lg },
  links: { marginTop: spacing.lg, alignItems: 'center' },
});
