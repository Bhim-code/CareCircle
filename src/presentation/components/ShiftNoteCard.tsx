import React from 'react';
import { StyleSheet, View } from 'react-native';
import { moodLabel, noteDayLabel, noteMarks } from '../../application/shiftNotes';
import type { ShiftNote } from '../../domain/entities/ShiftNote';
import { radius, spacing, type Palette } from '../theme/theme';
import { useColors, useStyles } from '../providers/ThemeProvider';
import { AppText } from './AppText';

/** One signed shift note: the day and shift, the mood, the words, and who signed it. */
export function ShiftNoteCard({ note }: { note: ShiftNote }) {
  const colors = useColors();
  const styles = useStyles(createStyles);
  const mood = moodLabel(note.mood);
  const marks = noteMarks(note);
  return (
    <View style={styles.card}>
      <AppText variant="heading">
        {noteDayLabel(note.day)} · {note.shift.label}
      </AppText>
      {mood ? (
        <AppText variant="caption" color={colors.inkSoft}>
          Mood: {mood}
        </AppText>
      ) : null}
      <AppText>{note.text}</AppText>
      <AppText variant="caption" color={colors.inkSoft}>
        {note.writtenBy} · signed {note.initials} · {note.signature}
      </AppText>
      {marks.length > 0 ? (
        <AppText variant="caption" color={colors.danger}>
          {marks.join(' · ')}
          {note.correctionReason ? `: ${note.correctionReason}` : ''}
        </AppText>
      ) : null}
    </View>
  );
}

const createStyles = (colors: Palette) => StyleSheet.create({
  card: {
    gap: spacing.xs,
    backgroundColor: colors.paper,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    boxShadow: colors.lift,
    padding: spacing.md,
  },
});
