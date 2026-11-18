import { router } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import {
  RECORD_FILTERS,
  categoryLabel,
  countByFilter,
  emptyMessageFor,
  filterLabel,
  filterRecords,
  formatRecordDate,
  sortRecords,
  type RecordFilter,
} from '@/application/healthRecords';
import {
  ENTRY_FILTERS,
  ENTRY_PERIODS,
  periodLabel,
  type EntryPeriod,
  KIND_HELP,
  KIND_LABEL,
  addableKinds,
  canEditEntry,
  countEntries,
  entryEmptyMessage,
  entryFilterLabel,
  filterEntries,
  sortEntries,
  type EntryFilter,
} from '@/application/recordEntries';
import { hasPermission } from '@/application/permissions';
import { DOCUMENTS_UPLOAD, DOCUMENTS_VIEW, fileSummary } from '@/application/documents';
import type { EntryKind } from '@/domain/entities/RecordEntry';
import { AppText } from '@/presentation/components/AppText';
import { Banner } from '@/presentation/components/Banner';
import { Button } from '@/presentation/components/Button';
import { Can } from '@/presentation/components/Can';
import { CATEGORY_ICON } from '@/presentation/components/icons';
import { Card } from '@/presentation/components/Card';
import { EntryCard } from '@/presentation/components/EntryCard';
import { FilterChips } from '@/presentation/components/FilterChips';
import { Screen } from '@/presentation/components/Screen';
import { InlineLoading } from '@/presentation/components/InlineLoading';
import { useAuth } from '@/presentation/providers/AuthProvider';
import { useDocumentList } from '@/presentation/providers/HealthRecordsProvider';
import { useEntries } from '@/presentation/providers/RecordEntriesProvider';
import { radius, spacing, roleAccentFor, type Palette } from '@/presentation/theme/theme';
import { useColors, useStyles } from '@/presentation/providers/ThemeProvider';

type Section = 'entries' | 'documents';

export default function HealthRecordsScreen() {
  const colors = useColors();
  const styles = useStyles(createStyles);
  const { user, policy } = useAuth();
  const [section, setSection] = useState<Section>('entries');

  // The route guard guarantees a signed-in user; this keeps TypeScript honest.
  if (!user || !policy) return null;

  const accent = roleAccentFor(colors)[user.role].foreground;
  const canSeeDocuments = hasPermission(user.permissions, DOCUMENTS_VIEW);
  const canSeeEntries = policy.can('entries.view');

  return (
    <Screen>
      <AppText variant="title" style={styles.title}>
        {policy.can('reminders.manage') ? 'My health records' : 'Health records'}
      </AppText>

      <AddRecordButtons kinds={addableKinds(user.permissions)} />

      {/* Two lists (written records and documents) only when the backend allows both; otherwise one. */}
      {canSeeEntries && canSeeDocuments ? (
        <FilterChips<Section>
          accessibilityLabel="Choose a list"
          selected={section}
          onSelect={setSection}
          options={[
            { value: 'entries', label: 'Records' },
            { value: 'documents', label: 'Documents' },
          ]}
        />
      ) : null}

      {canSeeEntries && (section === 'entries' || !canSeeDocuments) ? <EntriesList /> : null}

      {/* Only roles with the permission ever reach the part that loads documents. */}
      {canSeeDocuments && section === 'documents' ? (
        <RecordsList accent={accent} canAdd={hasPermission(user.permissions, DOCUMENTS_UPLOAD)} />
      ) : null}
    </Screen>
  );
}

/**
 * One "Add a record" button. Pressing it opens the choices, so the list stays
 * near the top of the screen. A role only sees the kinds it is allowed to write.
 */
function AddRecordButtons({ kinds }: { kinds: EntryKind[] }) {
  const colors = useColors();
  const styles = useStyles(createStyles);
  const [open, setOpen] = useState(false);
  if (kinds.length === 0) return null;
  return (
    <View style={styles.addBox}>
      <Button label={open ? 'Close' : 'Add a record'} variant={open ? 'secondary' : 'primary'} onPress={() => setOpen((current) => !current)} />
      {open ? (
        <View style={styles.choices} accessibilityLabel="Kinds of record you can add">
          <AppText variant="label" style={styles.addHeading}>
            What would you like to record?
          </AppText>
          {kinds.map((kind) => (
            <Pressable
              key={kind}
              accessibilityRole="button"
              accessibilityLabel={`Add ${KIND_LABEL[kind].toLowerCase()}`}
              onPress={() => {
                setOpen(false);
                router.push({ pathname: '/records/entry', params: { kind } });
              }}
              style={({ pressed }) => [styles.addTile, pressed && styles.addTilePressed]}
            >
              <AppText variant="label" color={colors.harbor}>
                {KIND_LABEL[kind]}
              </AppText>
              <AppText variant="caption" color={colors.inkSoft}>
                {KIND_HELP[kind]}
              </AppText>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** The written records: incidents, medical, behavioural and medication notes. */
function EntriesList() {
  const colors = useColors();
  const { user, policy } = useAuth();
  const { status, entries, retry, clients, period, setPeriod, patientId, setPatientId } = useEntries();
  const [filter, setFilter] = useState<EntryFilter>('all');
  // A caregiver with several patients can look at one at a time.
  const [patients, setPatients] = useState<readonly { id: string; name: string }[]>([]);
  useEffect(() => {
    let active = true;
    void clients().then((people) => {
      if (active) setPatients(people);
    });
    return () => {
      active = false;
    };
  }, [clients]);

  const counts = useMemo(() => countEntries(entries), [entries]);
  const shown = useMemo(() => sortEntries(filterEntries(entries, filter)), [entries, filter]);

  if (!user || !policy) return null;

  if (status === 'loading') {
    return (
      <InlineLoading label="Loading records…" />
    );
  }

  if (status === 'error') {
    return (
      <>
        <Banner tone="error">We could not load the records. Please try again.</Banner>
        <Button label="Try again" variant="secondary" onPress={retry} />
      </>
    );
  }

  return (
    <>
      <FilterChips<EntryPeriod>
        accessibilityLabel="Show records from"
        selected={period}
        onSelect={setPeriod}
        options={ENTRY_PERIODS.map((value) => ({ value, label: periodLabel(value) }))}
      />
      {patients.length > 1 ? (
        <FilterChips
          accessibilityLabel="Show records for"
          selected={patientId ?? 'all'}
          onSelect={(value) => setPatientId(value === 'all' ? null : value)}
          options={[{ value: 'all', label: 'Everyone' }, ...patients.map((p) => ({ value: p.id, label: p.name }))]}
        />
      ) : null}
      {entries.length > 0 ? (
        <FilterChips
          accessibilityLabel="Filter by type of record"
          selected={filter}
          onSelect={setFilter}
          options={ENTRY_FILTERS.map((value) => ({
            value,
            label: entryFilterLabel(value),
            count: counts[value],
          }))}
        />
      ) : null}

      {shown.length === 0 ? (
        <Card title="Nothing here yet">
          <AppText color={colors.inkSoft}>
            {entries.length === 0 && period !== 'all'
              ? 'No records in this time. Choose a longer period.'
              : entryEmptyMessage(filter, entries.length)}
          </AppText>
        </Card>
      ) : (
        shown.map((entry) => (
          <EntryCard
            key={entry.id}
            entry={entry}
            onEdit={
              canEditEntry(user.permissions, user.id, entry)
                ? () => router.push({ pathname: '/records/entry', params: { kind: entry.kind, id: entry.id } })
                : undefined
            }
          />
        ))
      )}
    </>
  );
}

function RecordsList({ accent, canAdd }: { accent: string; canAdd: boolean }) {
  const colors = useColors();
  const styles = useStyles(createStyles);
  const { status, records, retry } = useDocumentList();
  const [filter, setFilter] = useState<RecordFilter>('all');

  const counts = useMemo(() => countByFilter(records), [records]);
  const shown = useMemo(() => sortRecords(filterRecords(records, filter)), [records, filter]);

  if (status === 'loading') {
    return (
      <InlineLoading label="Loading your records…" />
    );
  }

  if (status === 'error') {
    return (
      <>
        <Banner tone="error">We could not load your records. Please try again.</Banner>
        <Button label="Try again" variant="secondary" onPress={retry} />
      </>
    );
  }

  return (
    <>
      {canAdd ? <Button label="Add a document" onPress={() => router.push('/records/document-add')} /> : null}

      {/* With no records at all, a row of "(0)" choices would only be clutter. */}
      {records.length > 0 ? (
        <FilterChips
          accessibilityLabel="Filter by document type"
          selected={filter}
          onSelect={setFilter}
          options={RECORD_FILTERS.map((value) => ({
            value,
            label: filterLabel(value),
            count: counts[value],
          }))}
        />
      ) : null}

      {shown.length === 0 ? (
        <Card title={filter === 'all' ? 'Nothing here yet' : filterLabel(filter)} accent={accent}>
          <AppText color={colors.inkSoft}>{emptyMessageFor(filter, records.length)}</AppText>
        </Card>
      ) : (
        shown.map((record) => (
          <Pressable
            key={record.id}
            accessibilityRole="button"
            accessibilityLabel={`${record.title}, ${categoryLabel(record.category)}. Opens the document.`}
            onPress={() => router.push({ pathname: '/records/document', params: { id: record.id } })}
          >
            <Card title={record.title} icon={CATEGORY_ICON[record.category]} accent={accent}>
              <AppText>{categoryLabel(record.category)}</AppText>
              <AppText variant="caption" color={colors.inkSoft}>
                {formatRecordDate(record.recordedOn)} · {fileSummary(record)}
              </AppText>
            </Card>
          </Pressable>
        ))
      )}

      <AppText variant="caption" color={colors.inkSoft} style={styles.note}>
        Only you and the people you have approved can see these.
      </AppText>
    </>
  );
}

const createStyles = (colors: Palette) => StyleSheet.create({
  title: { marginTop: spacing.sm, marginBottom: spacing.lg },
  addBox: { marginBottom: spacing.lg },
  choices: { marginTop: spacing.md },
  addHeading: { marginBottom: spacing.sm },
  addTile: {
    minHeight: 56,
    backgroundColor: colors.paper,
    borderWidth: 2,
    borderColor: colors.harbor,
    borderRadius: radius.button,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.sm,
    justifyContent: 'center',
  },
  addTilePressed: { backgroundColor: colors.tint },
  note: { marginTop: spacing.sm, marginBottom: spacing.lg, textAlign: 'center' },
});
