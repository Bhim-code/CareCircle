import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { createLastClientStore } from '@/container';
import {
  RECORD_FILTERS,
  categoryLabel,
  countByFilter,
  emptyMessageFor,
  filterLabel,
  filterRecords,
  sortRecords,
  type RecordFilter,
} from '@/application/healthRecords';
import {
  ENTRY_FILTERS,
  ENTRY_PERIODS,
  KIND_HELP,
  KIND_LABEL,
  addableKinds,
  canEditEntry,
  countEntries,
  entryEmptyMessage,
  entryFilterLabel,
  filterEntries,
  periodLabel,
  sortEntries,
  type EntryFilter,
  type EntryPeriod,
} from '@/application/recordEntries';
import { hasPermission } from '@/application/permissions';
import { DOCUMENTS_UPLOAD, DOCUMENTS_VIEW, fileSummary } from '@/application/documents';
import {
  activeFilterCount,
  chooseClient,
  documentsForClient,
  filterSummary,
  groupByDay,
  initials,
} from '@/application/recordsView';
import type { Person } from '@/domain/entities/Person';
import type { EntryKind } from '@/domain/entities/RecordEntry';
import { AppText } from '@/presentation/components/AppText';
import { Banner } from '@/presentation/components/Banner';
import { Button } from '@/presentation/components/Button';
import { Card } from '@/presentation/components/Card';
import { kindAccentFor } from '@/presentation/components/EntryCard';
import { EntryRow } from '@/presentation/components/EntryRow';
import { FilterChips } from '@/presentation/components/FilterChips';
import { CATEGORY_ICON, KIND_ICON } from '@/presentation/components/icons';
import { InlineLoading } from '@/presentation/components/InlineLoading';
import { Screen } from '@/presentation/components/Screen';
import { Sheet } from '@/presentation/components/Sheet';
import { useAuth } from '@/presentation/providers/AuthProvider';
import { useDocumentList } from '@/presentation/providers/HealthRecordsProvider';
import { useEntries } from '@/presentation/providers/RecordEntriesProvider';
import { radius, spacing, touchTarget, type Palette } from '@/presentation/theme/theme';
import { useColors, useStyles } from '@/presentation/providers/ThemeProvider';

type Section = 'entries' | 'documents';

/**
 * Health records. A caregiver picks one client at the top and sees that client's records,
 * grouped by day. Filters live behind one button, and the round + button adds a record
 * for the chosen client. A patient sees the same screen without the client switcher.
 */
export default function HealthRecordsScreen() {
  const colors = useColors();
  const styles = useStyles(createStyles);
  const { user, policy } = useAuth();
  const entries = useEntries();
  const documents = useDocumentList();
  const [lastClient] = useState(createLastClientStore);
  const [section, setSection] = useState<Section>('entries');
  const [people, setPeople] = useState<readonly Person[]>([]);
  const [clientId, setClientId] = useState<string | null>(null);
  const [entryFilter, setEntryFilter] = useState<EntryFilter>('all');
  const [documentFilter, setDocumentFilter] = useState<RecordFilter>('all');
  const [sheet, setSheet] = useState<'client' | 'filter' | 'add' | null>(null);

  const canSeeEntries = Boolean(policy?.can('entries.view'));
  const canSeeDocuments = Boolean(user && hasPermission(user.permissions, DOCUMENTS_VIEW));
  const loadClients = canSeeEntries ? entries.clients : documents.clients;
  const { setPatientId } = entries;

  // The clients this person looks after, and the one the screen opens on.
  useEffect(() => {
    let active = true;
    void Promise.all([loadClients(), lastClient.load()]).then(([found, saved]) => {
      if (!active) return;
      // A patient may be "their own client"; the switcher is only for people who look after others.
      const others = found.filter((person) => person.id !== user?.id);
      setPeople(others);
      const chosen = chooseClient(others, saved);
      setClientId(chosen);
      setPatientId(chosen);
    });
    return () => {
      active = false;
    };
  }, [loadClients, lastClient, setPatientId, user?.id]);

  if (!user || !policy) return null;

  const kinds = addableKinds(user.permissions);
  const canUpload = hasPermission(user.permissions, DOCUMENTS_UPLOAD);
  const showDocuments = canSeeDocuments && (section === 'documents' || !canSeeEntries);
  const client = people.find((person) => person.id === clientId) ?? null;
  const switchable = people.length > 1;

  const typeActive = showDocuments ? documentFilter !== 'all' : entryFilter !== 'all';
  const periodActive = !showDocuments && entries.period !== 'all';
  const filtersOn = activeFilterCount(typeActive, periodActive);
  const summary = filterSummary(
    typeActive ? (showDocuments ? filterLabel(documentFilter) : entryFilterLabel(entryFilter)) : null,
    periodActive ? periodLabel(entries.period) : null,
  );

  function pickClient(id: string) {
    setClientId(id);
    setPatientId(id);
    void lastClient.save(id);
    setSheet(null);
  }

  function clearFilters() {
    setEntryFilter('all');
    setDocumentFilter('all');
    entries.setPeriod('all');
  }

  const addTarget = client ? { patientId: client.id } : {};

  return (
    <Screen
      floating={
        kinds.length > 0 || canUpload ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={client ? `Add a record for ${client.name}` : 'Add a record'}
            onPress={() => setSheet('add')}
            style={({ pressed }) => [styles.fab, pressed && styles.fabPressed]}
          >
            <Ionicons name="add" size={30} color={colors.onHarbor} accessible={false} />
          </Pressable>
        ) : null
      }
    >
      <AppText variant="title" style={styles.title}>
        {policy.can('reminders.manage') ? 'My health records' : 'Health records'}
      </AppText>

      <View style={styles.topRow}>
        {client ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={switchable ? `Records for ${client.name}. Change client.` : `Records for ${client.name}`}
            onPress={() => setSheet('client')}
            disabled={!switchable}
            style={({ pressed }) => [styles.clientPill, pressed && styles.pillPressed]}
          >
            <View style={styles.avatar}>
              <AppText variant="caption" color={colors.harbor} style={styles.avatarText}>
                {initials(client.name)}
              </AppText>
            </View>
            <AppText variant="label" color={colors.harbor} numberOfLines={1} style={styles.clientName}>
              {client.name}
            </AppText>
            {switchable ? <Ionicons name="chevron-down" size={18} color={colors.harbor} accessible={false} /> : null}
          </Pressable>
        ) : (
          <View style={styles.spacer} />
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={filtersOn > 0 ? `Filter, ${filtersOn} on` : 'Filter'}
          onPress={() => setSheet('filter')}
          style={({ pressed }) => [styles.filterButton, filtersOn > 0 && styles.filterOn, pressed && styles.pillPressed]}
        >
          <Ionicons name="options-outline" size={18} color={filtersOn > 0 ? colors.onHarbor : colors.harbor} accessible={false} />
          <AppText variant="label" color={filtersOn > 0 ? colors.onHarbor : colors.harbor}>
            {filtersOn > 0 ? `Filter ${filtersOn}` : 'Filter'}
          </AppText>
        </Pressable>
      </View>

      {canSeeEntries && canSeeDocuments ? (
        <View accessibilityRole="tablist" style={styles.segment}>
          {(['entries', 'documents'] as const).map((value) => {
            const selected = section === value;
            return (
              <Pressable
                key={value}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => setSection(value)}
                style={[styles.segmentPart, selected && styles.segmentOn]}
              >
                <AppText variant="label" color={selected ? colors.onHarbor : colors.harbor}>
                  {value === 'entries' ? 'Records' : 'Documents'}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {summary ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Showing ${summary}. Clear filters.`}
          onPress={clearFilters}
          style={styles.activeChip}
        >
          <AppText variant="caption" color={colors.harbor} style={styles.activeText}>
            {summary}
          </AppText>
          <Ionicons name="close" size={16} color={colors.harbor} accessible={false} />
        </Pressable>
      ) : null}

      {canSeeEntries && !showDocuments ? <EntriesList filter={entryFilter} /> : null}
      {showDocuments ? <DocumentsList filter={documentFilter} clientId={clientId} /> : null}

      <Sheet visible={sheet === 'client'} title="Your clients" onClose={() => setSheet(null)}>
        {people.map((person) => {
          const selected = person.id === clientId;
          return (
            <Pressable
              key={person.id}
              accessibilityRole="radio"
              accessibilityState={{ selected, checked: selected }}
              onPress={() => pickClient(person.id)}
              style={({ pressed }) => [styles.clientRow, pressed && styles.pillPressed]}
            >
              <View style={styles.avatarLarge}>
                <AppText variant="label" color={colors.harbor}>
                  {initials(person.name)}
                </AppText>
              </View>
              <AppText variant="label" style={styles.clientRowName}>
                {person.name}
              </AppText>
              {selected ? <Ionicons name="checkmark" size={22} color={colors.harbor} accessible={false} /> : null}
            </Pressable>
          );
        })}
      </Sheet>

      <Sheet
        visible={sheet === 'filter'}
        title={showDocuments ? 'Filter documents' : 'Filter records'}
        onClose={() => setSheet(null)}
      >
        {showDocuments ? (
          <DocumentFilterChoices selected={documentFilter} onSelect={setDocumentFilter} clientId={clientId} />
        ) : (
          <>
            <AppText variant="label" style={styles.sheetLabel}>
              Type
            </AppText>
            <EntryFilterChoices selected={entryFilter} onSelect={setEntryFilter} />
            <AppText variant="label" style={styles.sheetLabel}>
              Period
            </AppText>
            <FilterChips<EntryPeriod>
              accessibilityLabel="Show records from"
              selected={entries.period}
              onSelect={entries.setPeriod}
              options={ENTRY_PERIODS.map((value) => ({ value, label: periodLabel(value) }))}
            />
          </>
        )}
        <View style={styles.sheetButtons}>
          <View style={styles.flex}>
            <Button label="Clear" variant="secondary" onPress={clearFilters} />
          </View>
          <View style={styles.flex}>
            <Button label="Done" onPress={() => setSheet(null)} />
          </View>
        </View>
      </Sheet>

      <Sheet
        visible={sheet === 'add'}
        title={client ? `New record for ${client.name}` : 'New record'}
        subtitle="Choose what to add"
        onClose={() => setSheet(null)}
      >
        <View style={styles.tiles}>
          {kinds.map((kind) => (
            <AddTile
              key={kind}
              kind={kind}
              onPress={() => {
                setSheet(null);
                router.push({ pathname: '/records/entry', params: { kind, ...addTarget } });
              }}
            />
          ))}
        </View>
        {canUpload ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add a document or photo"
            onPress={() => {
              setSheet(null);
              router.push({ pathname: '/records/document-add', params: addTarget });
            }}
            style={({ pressed }) => [styles.documentTile, pressed && styles.pillPressed]}
          >
            <Ionicons name="cloud-upload-outline" size={22} color={colors.harbor} accessible={false} />
            <AppText variant="label" color={colors.harbor}>
              Add a document or photo
            </AppText>
          </Pressable>
        ) : null}
      </Sheet>
    </Screen>
  );
}

/** One big tile in the Add panel: the type's icon, name and a short hint. */
function AddTile({ kind, onPress }: { kind: EntryKind; onPress: () => void }) {
  const colors = useColors();
  const styles = useStyles(createStyles);
  const look = kindAccentFor(colors)[kind];
  const name = KIND_LABEL[kind].replace(' record', '');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Add ${name.toLowerCase()} record. ${KIND_HELP[kind]}`}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, pressed && styles.pillPressed]}
    >
      <View style={[styles.tileIcon, { backgroundColor: look.tint }]}>
        <Ionicons name={KIND_ICON[kind]} size={24} color={look.text} accessible={false} />
      </View>
      <AppText variant="label">{name}</AppText>
    </Pressable>
  );
}

function EntryFilterChoices({ selected, onSelect }: { selected: EntryFilter; onSelect: (value: EntryFilter) => void }) {
  const { entries } = useEntries();
  const counts = useMemo(() => countEntries(entries), [entries]);
  return (
    <FilterChips
      accessibilityLabel="Filter by type of record"
      selected={selected}
      onSelect={onSelect}
      options={ENTRY_FILTERS.map((value) => ({ value, label: entryFilterLabel(value), count: counts[value] }))}
    />
  );
}

function DocumentFilterChoices({
  selected,
  onSelect,
  clientId,
}: {
  selected: RecordFilter;
  onSelect: (value: RecordFilter) => void;
  clientId: string | null;
}) {
  const styles = useStyles(createStyles);
  const { records } = useDocumentList();
  const counts = useMemo(() => countByFilter(documentsForClient(records, clientId)), [records, clientId]);
  return (
    <>
      <AppText variant="label" style={styles.sheetLabel}>
        Kind of document
      </AppText>
      <FilterChips
        accessibilityLabel="Filter by kind of document"
        selected={selected}
        onSelect={onSelect}
        options={RECORD_FILTERS.map((value) => ({ value, label: filterLabel(value), count: counts[value] }))}
      />
    </>
  );
}

function DayHeading({ label }: { label: string }) {
  const colors = useColors();
  const styles = useStyles(createStyles);
  return (
    <AppText variant="caption" color={colors.inkSoft} accessibilityRole="header" style={styles.dayHeading}>
      {label.toUpperCase()}
    </AppText>
  );
}

/** The written records of the chosen client, newest first, under a heading for each day. */
function EntriesList({ filter }: { filter: EntryFilter }) {
  const colors = useColors();
  const { user } = useAuth();
  const { status, entries, retry, period } = useEntries();
  const groups = useMemo(
    () => groupByDay(sortEntries(filterEntries(entries, filter)), (entry) => entry.occurredAt, new Date()),
    [entries, filter],
  );

  if (!user) return null;
  if (status === 'loading') return <InlineLoading label="Loading records…" />;
  if (status === 'error') {
    return (
      <>
        <Banner tone="error">We could not load the records. Please try again.</Banner>
        <Button label="Try again" variant="secondary" onPress={retry} />
      </>
    );
  }
  if (groups.length === 0) {
    return (
      <Card title="Nothing here yet">
        <AppText color={colors.inkSoft}>
          {entries.length === 0 && period !== 'all'
            ? 'No records in this time. Choose a longer period.'
            : entryEmptyMessage(filter, entries.length)}
        </AppText>
      </Card>
    );
  }

  return (
    <>
      {groups.map((group) => (
        <View key={group.key}>
          <DayHeading label={group.label} />
          {group.items.map((entry) => (
            <EntryRow
              key={entry.id}
              entry={entry}
              onEdit={
                canEditEntry(user.permissions, user.id, entry)
                  ? () => router.push({ pathname: '/records/entry', params: { kind: entry.kind, id: entry.id } })
                  : undefined
              }
            />
          ))}
        </View>
      ))}
    </>
  );
}

/** The documents of the chosen client, newest first, under a heading for each day. */
function DocumentsList({ filter, clientId }: { filter: RecordFilter; clientId: string | null }) {
  const colors = useColors();
  const styles = useStyles(createStyles);
  const { status, records, retry } = useDocumentList();
  const mine = useMemo(() => documentsForClient(records, clientId), [records, clientId]);
  const groups = useMemo(
    () => groupByDay(sortRecords(filterRecords(mine, filter)), (record) => record.recordedOn, new Date()),
    [mine, filter],
  );

  if (status === 'loading') return <InlineLoading label="Loading documents…" />;
  if (status === 'error') {
    return (
      <>
        <Banner tone="error">We could not load the documents. Please try again.</Banner>
        <Button label="Try again" variant="secondary" onPress={retry} />
      </>
    );
  }

  return (
    <>
      {groups.length === 0 ? (
        <Card title={filter === 'all' ? 'Nothing here yet' : filterLabel(filter)}>
          <AppText color={colors.inkSoft}>{emptyMessageFor(filter, mine.length)}</AppText>
        </Card>
      ) : (
        groups.map((group) => (
          <View key={group.key}>
            <DayHeading label={group.label} />
            {group.items.map((record) => (
              <Pressable
                key={record.id}
                accessibilityRole="button"
                accessibilityLabel={`${record.title}, ${categoryLabel(record.category)}. Opens the document.`}
                onPress={() => router.push({ pathname: '/records/document', params: { id: record.id } })}
                style={({ pressed }) => [styles.docRow, pressed && styles.pillPressed]}
              >
                <View style={styles.docIcon}>
                  <Ionicons name={CATEGORY_ICON[record.category]} size={20} color={colors.harbor} accessible={false} />
                </View>
                <View style={styles.docText}>
                  <AppText variant="label" numberOfLines={1}>
                    {record.title}
                  </AppText>
                  <AppText variant="caption" color={colors.inkSoft} numberOfLines={1}>
                    {categoryLabel(record.category)} · {fileSummary(record)}
                  </AppText>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.inkSoft} accessible={false} />
              </Pressable>
            ))}
          </View>
        ))
      )}
      <AppText variant="caption" color={colors.inkSoft} style={styles.note}>
        Only you and the people you have approved can see these.
      </AppText>
    </>
  );
}

const createStyles = (colors: Palette) => StyleSheet.create({
  title: { marginTop: spacing.sm, marginBottom: spacing.md },
  flex: { flex: 1 },
  spacer: { flex: 1 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  clientPill: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingLeft: spacing.xs + 2,
    paddingRight: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.tint,
  },
  clientName: { flexShrink: 1 },
  pillPressed: { opacity: 0.75 },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    backgroundColor: colors.paper,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontWeight: '700' },
  filterButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.harbor,
    backgroundColor: colors.paper,
  },
  filterOn: { backgroundColor: colors.harbor },
  segment: {
    flexDirection: 'row',
    borderWidth: 2,
    borderColor: colors.harbor,
    borderRadius: radius.pill,
    overflow: 'hidden',
    marginBottom: spacing.md,
  },
  segmentPart: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.paper },
  segmentOn: { backgroundColor: colors.harbor },
  activeChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.paper,
    marginBottom: spacing.sm,
  },
  activeText: { fontWeight: '700' },
  dayHeading: { fontWeight: '700', letterSpacing: 0.8, marginTop: spacing.md, marginBottom: spacing.sm },
  fab: {
    width: 60,
    height: 60,
    borderRadius: radius.pill,
    backgroundColor: colors.harbor,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0px 6px 16px rgba(8, 20, 26, 0.25)',
  },
  fabPressed: { backgroundColor: colors.harborPressed },
  sheetLabel: { marginTop: spacing.sm, marginBottom: spacing.sm },
  sheetButtons: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.md, marginBottom: spacing.sm },
  clientRow: {
    minHeight: touchTarget + 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
  },
  avatarLarge: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.tint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clientRowName: { flex: 1 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  tile: {
    flexBasis: '46%',
    flexGrow: 1,
    minHeight: 112,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.tile,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.paper,
  },
  tileIcon: { width: 48, height: 48, borderRadius: radius.button, alignItems: 'center', justifyContent: 'center' },
  documentTile: {
    minHeight: touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
    borderRadius: radius.button,
    borderWidth: 2,
    borderColor: colors.harbor,
  },
  docRow: {
    minHeight: touchTarget + 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.paper,
    borderRadius: radius.button,
    borderWidth: 1,
    borderColor: colors.hairline,
    marginBottom: spacing.sm,
  },
  docIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.field,
    backgroundColor: colors.tint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  docText: { flex: 1, minWidth: 0 },
  note: { marginTop: spacing.sm, marginBottom: spacing.lg, textAlign: 'center' },
});
