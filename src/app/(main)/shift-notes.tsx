import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { hasPermission } from '@/application/permissions';
import { MOODS, SHIFT_NOTES_WRITE } from '@/application/shiftNotes';
import { createCareLinkService, createShiftNoteService } from '@/container';
import type { LinkedPerson } from '@/domain/entities/CareLink';
import type { Mood } from '@/domain/entities/ShiftNote';
import { AppText } from '@/presentation/components/AppText';
import { Banner } from '@/presentation/components/Banner';
import { Button } from '@/presentation/components/Button';
import { Card } from '@/presentation/components/Card';
import { FilterChips } from '@/presentation/components/FilterChips';
import { InlineLoading } from '@/presentation/components/InlineLoading';
import { Screen } from '@/presentation/components/Screen';
import { ShiftNoteCard } from '@/presentation/components/ShiftNoteCard';
import { TextField } from '@/presentation/components/TextField';
import { TextLink } from '@/presentation/components/TextLink';
import { useShiftNotes } from '@/presentation/hooks/useShiftNotes';
import { useAuth } from '@/presentation/providers/AuthProvider';
import { spacing } from '@/presentation/theme/theme';
import { useColors } from '@/presentation/providers/ThemeProvider';

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

/** How the last shift went, a place to write this shift's note, and the notes of the last week. */
export default function ShiftNotesScreen() {
  const colors = useColors();
  const { user } = useAuth();
  const [careLinks] = useState(createCareLinkService);
  const [service] = useState(createShiftNoteService);
  const [patients, setPatients] = useState<readonly LinkedPerson[] | null>(null);
  const [patientId, setPatientId] = useState<string | null>(null);

  // The people this caregiver looks after: their accepted care links.
  useEffect(() => {
    if (!user) return;
    let active = true;
    careLinks
      .list(user.id)
      .then((links) => {
        if (!active) return;
        const people = links.filter((link) => link.status === 'active' && link.patient.id !== user.id).map((link) => link.patient);
        setPatients(people);
        setPatientId((current) => current ?? people[0]?.id ?? null);
      })
      .catch(() => {
        if (active) setPatients([]);
      });
    return () => {
      active = false;
    };
  }, [careLinks, user]);

  const { status, message, handover, notes, retry, saving, problem, saveError, needsSignature, save } = useShiftNotes(
    service,
    patientId,
  );
  const [shiftStart, setShiftStart] = useState<string | null>(null);
  const [mood, setMood] = useState<Mood | null>(null);
  const [text, setText] = useState('');
  const [saved, setSaved] = useState(false);

  if (!user) return null;
  const mayWrite = hasPermission(user.permissions, SHIFT_NOTES_WRITE);
  const chosenShift = shiftStart ?? handover?.currentShift.start ?? '';

  async function handleSave() {
    const ok = await save({ shiftStart: chosenShift, text, mood });
    setSaved(ok);
    if (ok) {
      setText('');
      setMood(null);
    }
  }

  return (
    <Screen>
      <View style={styles.back}>
        <TextLink label="‹ Back" onPress={goBack} />
      </View>
      <AppText variant="title" style={styles.title}>
        Shift notes
      </AppText>

      {patients === null ? <InlineLoading label="Loading…" /> : null}
      {patients !== null && patients.length === 0 ? (
        <AppText color={colors.inkSoft}>You are not looking after anyone yet. Accept an invitation in Profile first.</AppText>
      ) : null}

      {patients !== null && patients.length > 1 ? (
        <FilterChips
          accessibilityLabel="Shift notes for"
          selected={patientId}
          onSelect={(id) => {
            setPatientId(id);
            setShiftStart(null);
            setSaved(false);
          }}
          options={patients.map((p) => ({ value: p.id, label: p.name }))}
        />
      ) : null}

      {patientId !== null && status === 'loading' ? <InlineLoading label="Loading notes…" /> : null}
      {patientId !== null && status === 'error' ? (
        <>
          <Banner tone="error">{message}</Banner>
          <Button label="Try again" variant="secondary" onPress={retry} />
        </>
      ) : null}

      {status === 'ready' && handover ? (
        <>
          <Card title="Last note">
            <AppText color={colors.inkSoft}>Now: {handover.currentShift.label}.</AppText>
            {handover.lastNote ? (
              <ShiftNoteCard note={handover.lastNote} />
            ) : (
              <AppText color={colors.inkSoft}>No notes have been written for this person yet.</AppText>
            )}
          </Card>

          {mayWrite ? (
            <Card title="Write a note">
              {saved ? <Banner tone="success">Saved and signed.</Banner> : null}
              {saveError ? <Banner tone="error">{saveError}</Banner> : null}
              {needsSignature ? (
                <Button label="Set my signature" variant="secondary" onPress={() => router.push('/signature')} />
              ) : null}
              <FilterChips
                accessibilityLabel="Shift"
                selected={chosenShift}
                onSelect={setShiftStart}
                options={handover.shifts.map((s) => ({ value: s.start, label: s.label }))}
              />
              <FilterChips
                accessibilityLabel="Mood"
                selected={mood ?? ''}
                onSelect={(value) => setMood(value === '' ? null : (value as Mood))}
                options={[{ value: '', label: 'No mood' }, ...MOODS.map((m) => ({ value: m.value as string, label: m.label }))]}
              />
              <TextField
                label="How did the shift go?"
                value={text}
                onChangeText={(value) => {
                  setText(value);
                  setSaved(false);
                }}
                error={problem}
                multiline
              />
              <Button label="Save and sign" loading={saving} onPress={() => void handleSave()} />
            </Card>
          ) : null}

          <AppText variant="heading" style={styles.sectionTitle}>
            Earlier this week
          </AppText>
          {notes.length === 0 ? <AppText color={colors.inkSoft}>No notes in the last 7 days.</AppText> : null}
          {notes.map((note) => (
            <ShiftNoteCard key={note.id} note={note} />
          ))}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { marginBottom: spacing.sm },
  title: { marginBottom: spacing.sm },
  sectionTitle: { marginTop: spacing.md },
});
