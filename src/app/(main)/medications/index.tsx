import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { Medicine } from '@/domain/entities/Medicine';
import {
  addedByText,
  dosageText,
  groupByPatient,
  isMedicineActive,
  medicineDatesText,
  scheduleText,
  sortMedicines,
  validateDosage,
} from '@/application/medicines';
import { MEDICINES_MANAGE } from '@/application/permissions';
import { dayKey, formatDate, formatTime, reminderStatus, sortByTime, STATUS_LABEL } from '@/application/reminders';
import { AppText } from '@/presentation/components/AppText';
import { Banner } from '@/presentation/components/Banner';
import { Button } from '@/presentation/components/Button';
import { AccessRestricted } from '@/presentation/components/AccessRestricted';
import { Card } from '@/presentation/components/Card';
import { Screen } from '@/presentation/components/Screen';
import { StatusPill } from '@/presentation/components/StatusPill';
import { TextField } from '@/presentation/components/TextField';
import { InlineLoading } from '@/presentation/components/InlineLoading';
import { useNow } from '@/presentation/hooks/useNow';
import { usePermission } from '@/presentation/hooks/usePermission';
import { useAuth } from '@/presentation/providers/AuthProvider';
import { useMedicineList } from '@/presentation/providers/MedicinesProvider';
import { useTodaysReminders } from '@/presentation/providers/RemindersProvider';
import { radius, spacing, type Palette } from '@/presentation/theme/theme';
import { useColors, useStyles } from '@/presentation/providers/ThemeProvider';

export default function MedicationsScreen() {
  const colors = useColors();
  const styles = useStyles(createStyles);
  const now = useNow();
  const { status, policy } = useAuth();
  const canManage = usePermission(MEDICINES_MANAGE);
  // Only a patient has reminders; a caregiver manages the medicines of the patients they look after.
  const isPatient = policy?.can('reminders.manage') ?? false;

  if (status === 'loading') return <Screen>{null}</Screen>;

  return (
    <Screen>
      <AppText variant="title" style={styles.title}>
        {isPatient ? 'My Medications' : 'Medicines'}
      </AppText>
      {isPatient ? (
        <>
          <AppText color={colors.inkSoft} style={styles.date}>
            Today, {formatDate(now)}
          </AppText>
          <ReminderList />
          <MyMedicines canManage={canManage} />
        </>
      ) : canManage ? (
        <PatientsMedicines />
      ) : (
        <AccessRestricted yourRole={policy?.displayName ?? 'None'} />
      )}
    </Screen>
  );
}

function ReminderList() {
  const colors = useColors();
  const styles = useStyles(createStyles);
  const now = useNow();
  const { status, reminders, retry } = useTodaysReminders();

  if (status === 'loading') {
    return (
      <InlineLoading label="Loading your medicines…" />
    );
  }

  if (status === 'error') {
    return (
      <>
        <Banner tone="error">We could not load your medicines. Please try again.</Banner>
        <Button label="Try again" variant="secondary" onPress={retry} />
      </>
    );
  }

  if (reminders.length === 0) {
    return (
      <Card title="Nothing scheduled today">
        <AppText color={colors.inkSoft}>
          When medicines are added, today's reminders will appear here.
        </AppText>
      </Card>
    );
  }

  return (
    <>
      {sortByTime(reminders).map((reminder) => {
        const state = reminderStatus(reminder, now);
        const time = formatTime(reminder.scheduledAt);
        return (
          <Pressable
            key={reminder.id}
            accessibilityRole="button"
            accessibilityLabel={`${reminder.medicineName}, ${time}, ${STATUS_LABEL[state]}. Opens details.`}
            onPress={() => router.push(`/medications/${reminder.id}`)}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <View style={styles.rowText}>
              <AppText variant="heading">{reminder.medicineName}</AppText>
              {dosageText(reminder.dosage) ? <AppText>{dosageText(reminder.dosage)}</AppText> : null}
              <AppText color={colors.inkSoft}>{time}</AppText>
              <StatusPill status={state} />
            </View>
            <Ionicons name="chevron-forward" size={26} color={colors.inkSoft} />
          </Pressable>
        );
      })}
    </>
  );
}

/** A patient's own medicines. Only the care team adds, changes or stops them, so a patient just reads. */
function MyMedicines({ canManage }: { canManage: boolean }) {
  const colors = useColors();
  const styles = useStyles(createStyles);
  const now = useNow();
  const { status, medicines, retry } = useMedicineList();
  const today = dayKey(now);

  return (
    <View style={styles.section}>
      <AppText variant="heading" style={styles.sectionTitle}>
        My medicines
      </AppText>
      {canManage ? (
        <Button label="Add a medicine" onPress={() => router.push('/medications/add')} />
      ) : (
        <AppText color={colors.inkSoft}>Your caregiver or supervisor adds and stops your medicines.</AppText>
      )}

      {status === 'loading' ? <InlineLoading label="Loading your medicines…" /> : null}
      {status === 'error' ? (
        <>
          <Banner tone="error">We could not load your medicines. Please try again.</Banner>
          <Button label="Try again" variant="secondary" onPress={retry} />
        </>
      ) : null}
      {status === 'ready' && medicines.length === 0 ? (
        <AppText color={colors.inkSoft}>You do not have any medicines yet.</AppText>
      ) : null}

      {status === 'ready'
        ? sortMedicines(medicines, today).map((medicine) => (
            <MedicineCard key={medicine.id} medicine={medicine} today={today} canManage={canManage} />
          ))
        : null}
    </View>
  );
}

/** The medicines of every patient a caregiver looks after, with the buttons to add, change and stop them. */
function PatientsMedicines() {
  const colors = useColors();
  const styles = useStyles(createStyles);
  const now = useNow();
  const { status, medicines, people, retry } = useMedicineList();
  const today = dayKey(now);
  const groups = groupByPatient(medicines, people, today);

  return (
    <View style={styles.section}>
      <Button label="Add a medicine" onPress={() => router.push('/medications/add')} />

      {status === 'loading' ? <InlineLoading label="Loading the medicines…" /> : null}
      {status === 'error' ? (
        <>
          <Banner tone="error">We could not load the medicines. Please try again.</Banner>
          <Button label="Try again" variant="secondary" onPress={retry} />
        </>
      ) : null}
      {status === 'ready' && groups.length === 0 ? (
        <AppText color={colors.inkSoft}>No medicines have been added for your patients yet.</AppText>
      ) : null}

      {status === 'ready'
        ? groups.map((group) => (
            <View key={group.patientId} style={styles.group}>
              <AppText variant="heading" accessibilityRole="header">
                {group.name}
              </AppText>
              {group.medicines.map((medicine) => (
                <MedicineCard key={medicine.id} medicine={medicine} today={today} canManage />
              ))}
            </View>
          ))
        : null}
    </View>
  );
}

interface MedicineCardProps {
  medicine: Medicine;
  today: string;
  /** Shows the buttons to change the dosage and to stop the medicine. */
  canManage: boolean;
}

function MedicineCard({ medicine, today, canManage }: MedicineCardProps) {
  const colors = useColors();
  const styles = useStyles(createStyles);
  const { stop, changeDosage } = useMedicineList();
  const active = isMedicineActive(medicine, today);
  const [confirming, setConfirming] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [editing, setEditing] = useState(false);
  const [dosageDraft, setDosageDraft] = useState('');
  const [dosageError, setDosageError] = useState<string | null>(null);
  const [savingDosage, setSavingDosage] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function handleStop() {
    setStopping(true);
    setFailure(null);
    const result = await stop(medicine.id);
    setStopping(false);
    setConfirming(false);
    if (!result.ok) setFailure(result.message);
  }

  function startEditing() {
    setDosageDraft(medicine.dosage ?? '');
    setDosageError(null);
    setFailure(null);
    setEditing(true);
  }

  async function handleSaveDosage() {
    const check = validateDosage(dosageDraft);
    if (!check.ok) {
      setDosageError(check.error);
      return;
    }
    setSavingDosage(true);
    setFailure(null);
    const result = await changeDosage(medicine.id, check.dosage);
    setSavingDosage(false);
    if (result.ok) setEditing(false);
    else setFailure(result.message);
  }

  const dosage = dosageText(medicine.dosage);
  const addedBy = addedByText(medicine);

  return (
    <View style={[styles.medicine, !active && styles.inactive]}>
      <AppText variant="heading">{medicine.name}</AppText>
      {dosage ? <AppText>{dosage}</AppText> : null}
      <AppText>{scheduleText(medicine.times)}</AppText>
      <AppText color={colors.inkSoft}>{medicineDatesText(medicine, today)}</AppText>
      {addedBy ? <AppText color={colors.inkSoft}>{addedBy}</AppText> : null}

      {failure ? <Banner tone="error">{failure}</Banner> : null}

      {canManage && active ? (
        editing ? (
          <View style={styles.confirm}>
            <TextField
              label="Dosage"
              value={dosageDraft}
              onChangeText={(text) => {
                setDosageDraft(text);
                setDosageError(null);
              }}
              error={dosageError ?? undefined}
              placeholder="For example: 500 mg, 1 tablet with food"
            />
            <Button label="Save dosage" loading={savingDosage} onPress={handleSaveDosage} />
            <Button label="Cancel" variant="secondary" onPress={() => setEditing(false)} />
          </View>
        ) : confirming ? (
          <View style={styles.confirm}>
            <AppText variant="label">Stop {medicine.name}? You will no longer get reminders for it.</AppText>
            <Button label="Yes, stop it" variant="danger" loading={stopping} onPress={handleStop} />
            <Button label="Keep it" variant="secondary" onPress={() => setConfirming(false)} />
          </View>
        ) : (
          <View style={styles.confirm}>
            <Button label="Change dosage" variant="secondary" onPress={startEditing} />
            <Button label={`Stop ${medicine.name}`} variant="secondary" onPress={() => setConfirming(true)} />
          </View>
        )
      ) : null}
    </View>
  );
}

const createStyles = (colors: Palette) => StyleSheet.create({
  section: { marginTop: spacing.xl, gap: spacing.md },
  sectionTitle: { marginBottom: spacing.xs },
  group: { gap: spacing.md, marginTop: spacing.md },
  medicine: {
    backgroundColor: colors.paper,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    boxShadow: colors.lift,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  inactive: { opacity: 0.7 },
  confirm: { gap: spacing.sm },
  title: { marginTop: spacing.sm, marginBottom: spacing.xs },
  date: { marginBottom: spacing.lg },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.paper,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    boxShadow: colors.lift,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  pressed: { backgroundColor: colors.tint },
  rowText: { flex: 1, gap: spacing.xs },
});
