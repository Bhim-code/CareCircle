import { router } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { INITIALS_MAX } from '@/application/signature';
import { createSignatureService } from '@/container';
import { AppText } from '@/presentation/components/AppText';
import { Banner } from '@/presentation/components/Banner';
import { Button } from '@/presentation/components/Button';
import { Card } from '@/presentation/components/Card';
import { InlineLoading } from '@/presentation/components/InlineLoading';
import { Screen } from '@/presentation/components/Screen';
import { TextField } from '@/presentation/components/TextField';
import { TextLink } from '@/presentation/components/TextLink';
import { useSignature } from '@/presentation/hooks/useSignature';
import { useAuth } from '@/presentation/providers/AuthProvider';
import { spacing } from '@/presentation/theme/theme';
import { useColors } from '@/presentation/providers/ThemeProvider';

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/profile');
}

/** The initials and signature that sign every dose a caregiver records. They can be set once. */
export default function SignatureScreen() {
  const colors = useColors();
  const { user } = useAuth();
  const [service] = useState(createSignatureService);
  const { status, current, saving, problems, message, retry, save } = useSignature(service, Boolean(user));
  const [initials, setInitials] = useState('');
  const [signature, setSignature] = useState('');
  const [saved, setSaved] = useState(false);

  if (!user) return null;

  const locked = current?.locked === true;
  // The server suggests initials from the name; start the form with them.
  const shownInitials = initials !== '' ? initials : (current?.initials ?? '');

  async function handleSave() {
    const ok = await save({ initials: shownInitials, signature });
    setSaved(ok);
  }

  return (
    <Screen>
      <View style={styles.back}>
        <TextLink label="‹ Back" onPress={goBack} />
      </View>
      <AppText variant="title" style={styles.title}>
        My signature
      </AppText>
      <AppText color={colors.inkSoft} style={styles.intro}>
        Every dose you record is signed with your initials and signature, so the care team can see who did it.
      </AppText>

      {status === 'loading' ? <InlineLoading label="Loading…" /> : null}

      {status === 'error' ? (
        <>
          <Banner tone="error">We could not load your signature. Please try again.</Banner>
          <Button label="Try again" variant="secondary" onPress={retry} />
        </>
      ) : null}

      {status === 'ready' && locked ? (
        <Card title="Your signature">
          <AppText variant="caption" color={colors.inkSoft}>
            Initials
          </AppText>
          <AppText variant="heading">{current?.initials}</AppText>
          <AppText variant="caption" color={colors.inkSoft}>
            Signature
          </AppText>
          <AppText variant="heading">{current?.signature}</AppText>
          <AppText color={colors.inkSoft}>It is set. Ask your supervisor if it needs to change.</AppText>
        </Card>
      ) : null}

      {status === 'ready' && !locked ? (
        <>
          <AppText color={colors.inkSoft}>You can set these once. After that only your supervisor can change them.</AppText>
          {saved ? <Banner tone="success">Saved.</Banner> : null}
          {message ? <Banner tone="error">{message}</Banner> : null}
          <TextField
            label="Initials"
            value={shownInitials}
            onChangeText={(text) => setInitials(text.slice(0, INITIALS_MAX))}
            error={problems.initials}
            autoCapitalize="characters"
            maxLength={INITIALS_MAX}
          />
          <TextField
            label="Signature"
            value={signature}
            onChangeText={setSignature}
            error={problems.signature}
            autoCapitalize="words"
          />
          <Button label="Save my signature" loading={saving} onPress={() => void handleSave()} />
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { marginBottom: spacing.sm },
  title: { marginBottom: spacing.xs },
  intro: { marginBottom: spacing.md },
});
