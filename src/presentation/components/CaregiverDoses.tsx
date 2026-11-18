import React, { useMemo, useState } from 'react';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { dosesFor, patientsOf } from '../../application/caregiverDoses';
import { REFUSAL_REASON_MAX, canRecordAgain, canRecordNow, validateRefusal } from '../../application/doseRecording';
import { formatTime, reminderStatus } from '../../application/reminders';
import type { PatientDose } from '../../domain/entities/PatientDose';
import type { CaregiverDosesStatus } from '../hooks/useCaregiverDoses';
import { radius, spacing, type Palette } from '../theme/theme';
import { useColors, useStyles } from '../providers/ThemeProvider';
import { AppText } from './AppText';
import { Banner } from './Banner';
import { Button } from './Button';
import { FilterChips } from './FilterChips';
import { StatusPill } from './StatusPill';
import { TextField } from './TextField';
import { TextLink } from './TextLink';
import { InlineLoading } from './InlineLoading';

interface Props {
  status: CaregiverDosesStatus;
  doses: readonly PatientDose[];
  message: string;
  retry: () => void;
  now: Date;
  /** Present only when the caregiver may record doses ("medicines.give"). */
  recording?: {
    busyId: string | null;
    error: string;
    needsSignature: boolean;
    give: (doseId: string) => Promise<boolean>;
    refuse: (doseId: string, reason: string) => Promise<boolean>;
    clearError: () => void;
  };
}

/** Today's doses for the people a caregiver looks after. With permission, a caregiver records a dose as given or refused. */
export function CaregiverDoses({ status, doses, message, retry, now, recording }: Props) {
  const colors = useColors();
  const styles = useStyles(createStyles);
  const [picked, setPicked] = useState<string>('all');
  const [refusing, setRefusing] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [reasonProblem, setReasonProblem] = useState('');
  const patients = useMemo(() => patientsOf(doses), [doses]);
  // A patient who is no longer in the list (a new day, a removed link) falls back to everyone.
  const patientId = patients.some((p) => p.id === picked) ? picked : null;
  const shown = useMemo(() => dosesFor(doses, patientId), [doses, patientId]);

  return (
    <View style={styles.wrapper}>
      <AppText variant="heading" style={styles.title}>
        Today's doses
      </AppText>

      {status === 'loading' ? (
        <InlineLoading label="Loading…" />
      ) : null}

      {status === 'error' ? (
        <>
          <Banner tone="error">{message}</Banner>
          <Button label="Try again" variant="secondary" onPress={retry} />
        </>
      ) : null}

      {status === 'ready' && doses.length === 0 ? (
        <AppText color={colors.inkSoft}>No doses today for the people you care for.</AppText>
      ) : null}

      {status === 'ready' && patients.length > 1 ? (
        <FilterChips
          accessibilityLabel="Show doses for"
          selected={patientId ?? 'all'}
          onSelect={setPicked}
          options={[{ value: 'all', label: 'Everyone' }, ...patients.map((p) => ({ value: p.id, label: p.name }))]}
        />
      ) : null}

      {status === 'ready' && recording?.error ? (
        <>
          <Banner tone="error">{recording.error}</Banner>
          {recording.needsSignature ? (
            <Button label="Set my signature" variant="secondary" onPress={() => router.push('/signature')} />
          ) : null}
        </>
      ) : null}

      {status === 'ready'
        ? shown.map((dose) => {
            const state = reminderStatus(dose, now);
            const open = recording && canRecordAgain(dose) && !dose.skipped;
            const early = !canRecordNow(dose, now);
            const busy = recording?.busyId === dose.id;
            return (
              <View key={dose.id} style={[styles.row, state === 'missed' ? styles.missed : null]}>
                <View style={styles.top}>
                  <View style={styles.text}>
                    <AppText variant="heading">{dose.patientName}</AppText>
                    <AppText>{dose.medicineName}</AppText>
                    <AppText variant="caption" color={colors.inkSoft}>
                      {formatTime(dose.scheduledAt)}
                    </AppText>
                  </View>
                  <StatusPill status={state} />
                </View>
                {open && refusing !== dose.id ? (
                  <View style={styles.actions}>
                    <View style={styles.action}>
                      <Button
                        label="Gave it"
                        loading={busy}
                        disabled={early || recording.busyId !== null}
                        onPress={() => void recording.give(dose.id)}
                      />
                    </View>
                    <View style={styles.action}>
                      <Button
                        label="Refused"
                        variant="danger"
                        disabled={early || recording.busyId !== null}
                        onPress={() => {
                          recording.clearError();
                          setReason('');
                          setReasonProblem('');
                          setRefusing(dose.id);
                        }}
                      />
                    </View>
                  </View>
                ) : null}
                {open && early ? (
                  <AppText variant="caption" color={colors.inkSoft}>
                    You can record this dose from an hour before it is due.
                  </AppText>
                ) : null}
                {open && refusing === dose.id ? (
                  <View style={styles.refuse}>
                    <TextField
                      label="Why was it refused?"
                      value={reason}
                      onChangeText={setReason}
                      error={reasonProblem}
                      maxLength={REFUSAL_REASON_MAX}
                      multiline
                    />
                    <Button
                      label="Save as refused"
                      variant="danger"
                      loading={busy}
                      onPress={() => {
                        const problem = validateRefusal(reason);
                        setReasonProblem(problem);
                        if (problem) return;
                        void recording.refuse(dose.id, reason).then((ok) => {
                          if (ok) setRefusing(null);
                        });
                      }}
                    />
                    <TextLink label="Cancel" onPress={() => setRefusing(null)} />
                  </View>
                ) : null}
              </View>
            );
          })
        : null}
    </View>
  );
}

const createStyles = (colors: Palette) => StyleSheet.create({
  wrapper: { marginTop: spacing.lg, gap: spacing.sm },
  title: { marginBottom: spacing.xs },
  row: {
    gap: spacing.md,
    backgroundColor: colors.paper,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
  },
  // A missed dose has a red edge as well as the word "Missed", so it stands out.
  missed: { borderColor: colors.danger, borderWidth: 2 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  actions: { flexDirection: 'row', gap: spacing.sm },
  action: { flex: 1 },
  refuse: { gap: spacing.sm },
  text: { flex: 1, minWidth: 0, gap: spacing.xs },
});
