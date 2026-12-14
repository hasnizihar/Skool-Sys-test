import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Calendar,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  Edit2,
  Trash2,
  RotateCcw,
  List,
  Grid,
  AlertTriangle
} from 'lucide-react';
import {
  Paper,
  Group,
  Stack,
  Text,
  Button,
  Badge,
  SegmentedControl,
  Select,
  TextInput,
  Textarea,
  Switch,
  Modal,
  Table,
  ActionIcon,
  Tooltip,
  LoadingOverlay,
  Alert
} from '@mantine/core';
import { useForm, isNotEmpty } from '@mantine/form';
import { api } from '../api/client';
import { useToast } from '../ui';
import { ConfirmModal, EmptyState } from '../ui/mantine';
import { getColomboCivilDate } from '../utils/dateUtils';
import './schoolCalendar.css';

export type CalendarDayType = 'holiday' | 'exam_day' | 'special_school_day' | 'other_override';

export interface CalendarOverrideRecord {
  id: number;
  calendar_date: string;
  academic_year_id: number | null;
  day_type: CalendarDayType;
  title: string;
  description: string | null;
  is_school_day: number;
  timetable_day_override: string | null;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
];

const SHORT_WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const FULL_WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const TIMETABLE_DAY_OPTIONS = [
  { value: '', label: 'Default Schedule for Weekday' },
  { value: 'monday', label: 'Follow Monday Timetable' },
  { value: 'tuesday', label: 'Follow Tuesday Timetable' },
  { value: 'wednesday', label: 'Follow Wednesday Timetable' },
  { value: 'thursday', label: 'Follow Thursday Timetable' },
  { value: 'friday', label: 'Follow Friday Timetable' },
  { value: 'saturday', label: 'Follow Saturday Timetable' },
  { value: 'sunday', label: 'Follow Sunday Timetable' }
];

const DAY_TYPE_META: Record<
  CalendarDayType,
  { label: string; shortLabel: string; mantineColor: string; defaultOpen: boolean; defaultTimetable: string }
> = {
  holiday: {
    label: 'Holiday',
    shortLabel: 'Holiday',
    mantineColor: 'red',
    defaultOpen: false,
    defaultTimetable: ''
  },
  exam_day: {
    label: 'Exam Day',
    shortLabel: 'Exam',
    mantineColor: 'violet',
    defaultOpen: true,
    defaultTimetable: ''
  },
  special_school_day: {
    label: 'Special Saturday / School Day',
    shortLabel: 'Special School',
    mantineColor: 'teal',
    defaultOpen: true,
    defaultTimetable: 'monday'
  },
  other_override: {
    label: 'Other Special Day',
    shortLabel: 'Other',
    mantineColor: 'amber',
    defaultOpen: true,
    defaultTimetable: ''
  }
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function buildIsoDate(year: number, monthIndex0: number, day: number): string {
  return `${year}-${pad2(monthIndex0 + 1)}-${pad2(day)}`;
}

function getMondayFirstOffset(year: number, monthIndex0: number): number {
  const jsDay = new Date(Date.UTC(year, monthIndex0, 1)).getUTCDay(); // 0=Sun..6=Sat
  return (jsDay + 6) % 7; // 0=Mon..6=Sun
}

function getDaysInMonth(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}

function isWeekendIsoDate(dateStr: string): boolean {
  const [y, m, d] = dateStr.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return day === 0 || day === 6;
}

function formatReadableDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });
}

export const SchoolCalendarManager: React.FC = () => {
  const toast = useToast();
  const todayStr = getColomboCivilDate();
  const initialYear = Number(todayStr.slice(0, 4)) || 2026;
  const initialMonth = Number(todayStr.slice(5, 7)) || 1;

  const [selectedYear, setSelectedYear] = useState<number>(initialYear);
  const [selectedMonth, setSelectedMonth] = useState<number>(initialMonth); // 1..12
  const [viewMode, setViewMode] = useState<'yearly' | 'monthly' | 'list'>('yearly');

  const [overrides, setOverrides] = useState<CalendarOverrideRecord[]>([]);
  const [counts, setCounts] = useState({
    total: 0,
    holiday: 0,
    exam_day: 0,
    special_school_day: 0,
    other_override: 0
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);

  // List view filters
  const [listSearch, setListSearch] = useState<string>('');
  const [listDayType, setListDayType] = useState<string>('all');
  const [listMonth, setListMonth] = useState<string>('all');
  const [listStatus, setListStatus] = useState<string>('all');

  // Add / Edit Modal state
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [editingRecord, setEditingRecord] = useState<CalendarOverrideRecord | null>(null);
  const [isRangeMode, setIsRangeMode] = useState<boolean>(false);
  const [deleteTarget, setDeleteTarget] = useState<CalendarOverrideRecord | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  const overrideForm = useForm({
    mode: 'controlled',
    initialValues: {
      start_date: todayStr,
      end_date: todayStr,
      day_type: 'holiday' as CalendarDayType,
      title: '',
      description: '',
      is_school_day: false,
      timetable_day_override: ''
    },
    validate: {
      start_date: isNotEmpty('Date is required'),
      end_date: (val, values) =>
        isRangeMode && val && val < values.start_date ? 'End date cannot precede start date' : null,
      title: (val) => (!val || val.trim().length < 2 ? 'Title must be at least 2 characters' : null)
    }
  });

  const loadCalendar = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.getSchoolCalendar({ year: selectedYear });
      setOverrides(res?.overrides || []);
      if (res?.counts) {
        setCounts(res.counts);
      }
    } catch (err: any) {
      toast.showError(err.message || 'Failed to load yearly school calendar.');
    } finally {
      setLoading(false);
    }
  }, [selectedYear, toast]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadCalendar();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadCalendar]);

  const overrideByDate = useMemo(() => {
    const map = new Map<string, CalendarOverrideRecord>();
    for (const item of overrides) {
      map.set(item.calendar_date, item);
    }
    return map;
  }, [overrides]);

  const filteredList = useMemo(() => {
    return overrides.filter((item) => {
      if (listDayType !== 'all' && item.day_type !== listDayType) return false;
      if (listMonth !== 'all') {
        const itemMonth = Number(item.calendar_date.slice(5, 7));
        if (itemMonth !== Number(listMonth)) return false;
      }
      if (listStatus === 'open' && item.is_school_day !== 1) return false;
      if (listStatus === 'closed' && item.is_school_day !== 0) return false;
      if (listSearch.trim()) {
        const q = listSearch.trim().toLowerCase();
        const hay = `${item.title} ${item.description || ''} ${item.calendar_date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [overrides, listDayType, listMonth, listStatus, listSearch]);

  const openModalForDate = (dateStr: string) => {
    const existing = overrideByDate.get(dateStr);
    if (existing) {
      setEditingRecord(existing);
      setIsRangeMode(false);
      overrideForm.setValues({
        start_date: existing.calendar_date,
        end_date: existing.calendar_date,
        day_type: existing.day_type,
        title: existing.title,
        description: existing.description || '',
        is_school_day: existing.is_school_day === 1,
        timetable_day_override: existing.timetable_day_override || ''
      });
    } else {
      const isWeekend = isWeekendIsoDate(dateStr);
      const defaultType: CalendarDayType = isWeekend ? 'special_school_day' : 'holiday';
      const meta = DAY_TYPE_META[defaultType];
      setEditingRecord(null);
      setIsRangeMode(false);
      overrideForm.setValues({
        start_date: dateStr,
        end_date: dateStr,
        day_type: defaultType,
        title: '',
        description: '',
        is_school_day: meta.defaultOpen,
        timetable_day_override: meta.defaultTimetable
      });
    }
    overrideForm.clearErrors();
    setModalOpen(true);
  };

  const openAddModal = () => {
    const defaultDate = `${selectedYear}-${pad2(selectedMonth)}-01`;
    openModalForDate(selectedYear === initialYear && selectedMonth === initialMonth ? todayStr : defaultDate);
  };

  const handleDayTypeChange = (nextType: string | null) => {
    if (!nextType) return;
    const typed = nextType as CalendarDayType;
    const meta = DAY_TYPE_META[typed];
    overrideForm.setFieldValue('day_type', typed);
    overrideForm.setFieldValue('is_school_day', meta.defaultOpen);
    overrideForm.setFieldValue('timetable_day_override', meta.defaultTimetable);
  };

  const handleSaveOverride = overrideForm.onSubmit(async (values) => {
    try {
      setSaving(true);
      if (editingRecord) {
        const res = await api.updateSchoolCalendarOverride(editingRecord.id, {
          calendar_date: values.start_date,
          day_type: values.day_type,
          title: values.title.trim(),
          description: values.description.trim() || null,
          is_school_day: values.is_school_day ? 1 : 0,
          timetable_day_override: values.is_school_day && values.timetable_day_override ? values.timetable_day_override : null
        });
        toast.showSuccess(res.message || 'Calendar override updated.');
      } else {
        const res = await api.saveSchoolCalendarOverride({
          start_date: values.start_date,
          end_date: isRangeMode ? values.end_date || values.start_date : values.start_date,
          day_type: values.day_type,
          title: values.title.trim(),
          description: values.description.trim() || null,
          is_school_day: values.is_school_day ? 1 : 0,
          timetable_day_override: values.is_school_day && values.timetable_day_override ? values.timetable_day_override : null
        });
        toast.showSuccess(res.message || 'Calendar override saved.');
      }
      setModalOpen(false);
      await loadCalendar();
    } catch (err: any) {
      toast.showError(err.message || 'Failed to save calendar override.');
    } finally {
      setSaving(false);
    }
  });

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      setDeleting(true);
      const res = await api.deleteSchoolCalendarOverride(deleteTarget.id);
      toast.showSuccess(res.message || 'Override removed.');
      setDeleteTarget(null);
      setModalOpen(false);
      await loadCalendar();
    } catch (err: any) {
      toast.showError(err.message || 'Failed to delete override.');
    } finally {
      setDeleting(false);
    }
  };

  const handleShiftMonth = (delta: number) => {
    let nextMonth = selectedMonth + delta;
    let nextYear = selectedYear;
    if (nextMonth < 1) {
      nextMonth = 12;
      nextYear--;
    } else if (nextMonth > 12) {
      nextMonth = 1;
      nextYear++;
    }
    setSelectedMonth(nextMonth);
    setSelectedYear(nextYear);
  };

  const getCellPresentation = (dateStr: string) => {
    const override = overrideByDate.get(dateStr);
    const isWeekend = isWeekendIsoDate(dateStr);
    const isToday = dateStr === todayStr;

    if (override) {
      const meta = DAY_TYPE_META[override.day_type];
      return {
        override,
        cssClass: `kcc-day--${override.day_type}${isToday ? ' kcc-day--today' : ''}`,
        tooltip: `${formatReadableDate(dateStr)} — ${override.title} (${meta.label}, ${
          override.is_school_day ? 'School Open' : 'School Closed'
        })`
      };
    }

    return {
      override: null,
      cssClass: `${isWeekend ? 'kcc-day--weekend' : 'kcc-day--regular'}${isToday ? ' kcc-day--today' : ''}`,
      tooltip: `${formatReadableDate(dateStr)} — ${isWeekend ? 'Regular Weekend (Closed)' : 'Regular School Day'}`
    };
  };

  const monthGridCells = useMemo(() => {
    const monthIdx = selectedMonth - 1;
    const offset = getMondayFirstOffset(selectedYear, monthIdx);
    const daysInMonth = getDaysInMonth(selectedYear, monthIdx);
    const totalCells = Math.ceil((offset + daysInMonth) / 7) * 7;

    const cells: Array<{ day: number | null; dateStr: string | null }> = [];
    for (let i = 0; i < totalCells; i++) {
      const dayNum = i - offset + 1;
      if (dayNum < 1 || dayNum > daysInMonth) {
        cells.push({ day: null, dateStr: null });
      } else {
        cells.push({ day: dayNum, dateStr: buildIsoDate(selectedYear, monthIdx, dayNum) });
      }
    }
    return cells;
  }, [selectedYear, selectedMonth]);

  return (
    <Paper p="xl" radius="md" withBorder style={{ position: 'relative' }}>
      <LoadingOverlay visible={loading} />

      <Stack gap="lg">
        {/* Top Controls Header */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '1rem',
            paddingBottom: '1rem',
            borderBottom: '1px solid var(--border-color, #e2e8f0)'
          }}
        >
          <div>
            <Text fw={700} size="md">
              Yearly School Calendar & Format Overrides
            </Text>
            <Text size="xs" c="dimmed" mt={2}>
              Configure holidays, exam days, special Saturday school days, and other exceptions that override the regular weekly format.
            </Text>
          </div>

          <Group gap="sm" wrap="wrap">
            {/* Year Selector */}
            <Group gap={4}>
              <ActionIcon
                variant="default"
                size="md"
                aria-label="Previous year"
                onClick={() => setSelectedYear((y) => y - 1)}
              >
                <ChevronLeft size={16} />
              </ActionIcon>
              <Select
                aria-label="Select calendar year"
                value={String(selectedYear)}
                onChange={(v) => v && setSelectedYear(Number(v))}
                data={[2024, 2025, 2026, 2027, 2028, 2029].map((y) => ({
                  value: String(y),
                  label: `${y}`
                }))}
                w={96}
                size="xs"
                allowDeselect={false}
              />
              <ActionIcon
                variant="default"
                size="md"
                aria-label="Next year"
                onClick={() => setSelectedYear((y) => y + 1)}
              >
                <ChevronRight size={16} />
              </ActionIcon>
            </Group>

            {/* View Switcher */}
            <SegmentedControl
              size="xs"
              value={viewMode}
              onChange={(val) => setViewMode(val as 'yearly' | 'monthly' | 'list')}
              data={[
                {
                  value: 'yearly',
                  label: (
                    <Group gap={5} wrap="nowrap">
                      <Grid size={13} />
                      <span>Yearly</span>
                    </Group>
                  )
                },
                {
                  value: 'monthly',
                  label: (
                    <Group gap={5} wrap="nowrap">
                      <Calendar size={13} />
                      <span>Monthly</span>
                    </Group>
                  )
                },
                {
                  value: 'list',
                  label: (
                    <Group gap={5} wrap="nowrap">
                      <List size={13} />
                      <span>List ({counts.total})</span>
                    </Group>
                  )
                }
              ]}
            />

            <Button size="xs" color="blue" leftSection={<Plus size={14} />} onClick={openAddModal}>
              Add Override
            </Button>
          </Group>
        </div>

        {/* Color Legend & Yearly Counts */}
        <div className="kcc-cal-legend" aria-label="Calendar day color legend">
          <span className="kcc-cal-legend-item">
            <span className="kcc-cal-dot kcc-cal-dot--regular" />
            <span>Regular School Day</span>
          </span>
          <span className="kcc-cal-legend-item">
            <span className="kcc-cal-dot kcc-cal-dot--weekend" />
            <span>Weekend</span>
          </span>
          <span className="kcc-cal-legend-item">
            <span className="kcc-cal-dot kcc-cal-dot--holiday" />
            <span>Holiday ({counts.holiday})</span>
          </span>
          <span className="kcc-cal-legend-item">
            <span className="kcc-cal-dot kcc-cal-dot--exam_day" />
            <span>Exam Day ({counts.exam_day})</span>
          </span>
          <span className="kcc-cal-legend-item">
            <span className="kcc-cal-dot kcc-cal-dot--special_school_day" />
            <span>Special Saturday / School Day ({counts.special_school_day})</span>
          </span>
          <span className="kcc-cal-legend-item">
            <span className="kcc-cal-dot kcc-cal-dot--other_override" />
            <span>Other Special Day ({counts.other_override})</span>
          </span>
        </div>

        {/* ================================================================ */}
        {/* VIEW 1: YEARLY 12-MONTH OVERVIEW                                 */}
        {/* ================================================================ */}
        {viewMode === 'yearly' && (
          <div className="kcc-cal-year-grid">
            {MONTH_NAMES.map((monthName, monthIdx) => {
              const offset = getMondayFirstOffset(selectedYear, monthIdx);
              const daysInMonth = getDaysInMonth(selectedYear, monthIdx);
              const monthOverridesCount = overrides.filter(
                (o) => Number(o.calendar_date.slice(5, 7)) === monthIdx + 1
              ).length;

              return (
                <div key={monthName} className="kcc-cal-mini-month">
                  <div className="kcc-cal-mini-header">
                    <button
                      type="button"
                      className="kcc-cal-mini-title-btn"
                      onClick={() => {
                        setSelectedMonth(monthIdx + 1);
                        setViewMode('monthly');
                      }}
                      title={`Open ${monthName} ${selectedYear} monthly view`}
                    >
                      {monthName}
                    </button>
                    {monthOverridesCount > 0 && (
                      <Badge size="xs" variant="light" color="blue">
                        {monthOverridesCount}
                      </Badge>
                    )}
                  </div>

                  <div className="kcc-cal-mini-weekdays">
                    {SHORT_WEEKDAYS.map((wd, idx) => (
                      <div key={idx} className="kcc-cal-mini-weekday">
                        {wd}
                      </div>
                    ))}
                  </div>

                  <div className="kcc-cal-mini-days">
                    {Array.from({ length: offset }).map((_, emptyIdx) => (
                      <div key={`e-${emptyIdx}`} className="kcc-cal-mini-cell kcc-cal-mini-cell--empty" />
                    ))}
                    {Array.from({ length: daysInMonth }).map((_, dIdx) => {
                      const dayNum = dIdx + 1;
                      const dateStr = buildIsoDate(selectedYear, monthIdx, dayNum);
                      const pres = getCellPresentation(dateStr);
                      return (
                        <Tooltip key={dateStr} label={pres.tooltip} withArrow openDelay={200}>
                          <button
                            type="button"
                            className={`kcc-cal-mini-cell ${pres.cssClass}`}
                            onClick={() => openModalForDate(dateStr)}
                            aria-label={pres.tooltip}
                          >
                            {dayNum}
                          </button>
                        </Tooltip>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ================================================================ */}
        {/* VIEW 2: MONTHLY CALENDAR VIEW                                    */}
        {/* ================================================================ */}
        {viewMode === 'monthly' && (
          <Stack gap="md">
            <Group justify="space-between" align="center" wrap="wrap">
              <Group gap="xs">
                <ActionIcon variant="default" onClick={() => handleShiftMonth(-1)} aria-label="Previous month">
                  <ChevronLeft size={16} />
                </ActionIcon>
                <Text fw={700} size="lg" miw={170} ta="center">
                  {MONTH_NAMES[selectedMonth - 1]} {selectedYear}
                </Text>
                <ActionIcon variant="default" onClick={() => handleShiftMonth(1)} aria-label="Next month">
                  <ChevronRight size={16} />
                </ActionIcon>
              </Group>

              <Group gap="xs">
                <Button
                  size="xs"
                  variant="default"
                  onClick={() => {
                    setSelectedYear(initialYear);
                    setSelectedMonth(initialMonth);
                  }}
                >
                  Today
                </Button>
                <Button size="xs" variant="light" onClick={() => setViewMode('yearly')}>
                  Back to {selectedYear} Overview
                </Button>
              </Group>
            </Group>

            <div className="kcc-cal-month-grid">
              {FULL_WEEKDAYS.map((wd) => (
                <div key={wd} className="kcc-cal-month-weekday">
                  {wd}
                </div>
              ))}

              {monthGridCells.map((cell, idx) => {
                if (!cell.dateStr || cell.day === null) {
                  return (
                    <div
                      key={`blank-${idx}`}
                      className="kcc-cal-month-cell kcc-cal-month-cell--outside kcc-day--weekend"
                    />
                  );
                }
                const pres = getCellPresentation(cell.dateStr);
                const ov = pres.override;
                const isWeekend = isWeekendIsoDate(cell.dateStr);

                return (
                  <button
                    key={cell.dateStr}
                    type="button"
                    className={`kcc-cal-month-cell ${pres.cssClass}`}
                    onClick={() => openModalForDate(cell.dateStr!)}
                  >
                    <div className="kcc-cal-month-cell-top">
                      <span className="kcc-cal-month-daynum">{cell.day}</span>
                      {ov ? (
                        <Badge size="xs" variant="filled" color={DAY_TYPE_META[ov.day_type].mantineColor}>
                          {DAY_TYPE_META[ov.day_type].shortLabel}
                        </Badge>
                      ) : (
                        <Text size="10px" c="dimmed" fw={600}>
                          {isWeekend ? 'Weekend' : 'Regular'}
                        </Text>
                      )}
                    </div>

                    {ov ? (
                      <div>
                        <div className="kcc-cal-month-title">{ov.title}</div>
                        <div className="kcc-cal-month-meta">
                          {ov.is_school_day ? 'Open' : 'Closed'}
                          {ov.is_school_day && ov.timetable_day_override
                            ? ` • ${ov.timetable_day_override.slice(0, 3).toUpperCase()} Sched`
                            : ''}
                        </div>
                      </div>
                    ) : (
                      <div className="kcc-cal-month-meta" style={{ opacity: 0.55 }}>
                        Click to override
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </Stack>
        )}

        {/* ================================================================ */}
        {/* VIEW 3: FILTERABLE LIST VIEW                                     */}
        {/* ================================================================ */}
        {viewMode === 'list' && (
          <Stack gap="md">
            <Group gap="sm" wrap="wrap" align="flex-end">
              <TextInput
                placeholder="Search title, notes, or YYYY-MM-DD..."
                leftSection={<Search size={14} />}
                value={listSearch}
                onChange={(e) => setListSearch(e.currentTarget.value)}
                style={{ flex: '1 1 220px' }}
                size="xs"
              />
              <Select
                label="Category"
                size="xs"
                value={listDayType}
                onChange={(v) => setListDayType(v || 'all')}
                data={[
                  { value: 'all', label: 'All Categories' },
                  { value: 'holiday', label: 'Holiday' },
                  { value: 'exam_day', label: 'Exam Day' },
                  { value: 'special_school_day', label: 'Special Saturday / School Day' },
                  { value: 'other_override', label: 'Other Special Day' }
                ]}
                w={210}
                allowDeselect={false}
              />
              <Select
                label="Month"
                size="xs"
                value={listMonth}
                onChange={(v) => setListMonth(v || 'all')}
                data={[
                  { value: 'all', label: 'All Months' },
                  ...MONTH_NAMES.map((name, idx) => ({
                    value: String(idx + 1),
                    label: name
                  }))
                ]}
                w={150}
                allowDeselect={false}
              />
              <Select
                label="School Status"
                size="xs"
                value={listStatus}
                onChange={(v) => setListStatus(v || 'all')}
                data={[
                  { value: 'all', label: 'All Statuses' },
                  { value: 'open', label: 'School Open' },
                  { value: 'closed', label: 'School Closed' }
                ]}
                w={140}
                allowDeselect={false}
              />
              {(listSearch || listDayType !== 'all' || listMonth !== 'all' || listStatus !== 'all') && (
                <Button
                  size="xs"
                  variant="subtle"
                  color="gray"
                  leftSection={<RotateCcw size={13} />}
                  onClick={() => {
                    setListSearch('');
                    setListDayType('all');
                    setListMonth('all');
                    setListStatus('all');
                  }}
                >
                  Clear
                </Button>
              )}
            </Group>

            {filteredList.length === 0 ? (
              <EmptyState
                icon={<CalendarDays size={36} />}
                title={`No calendar overrides for ${selectedYear}`}
                description={
                  overrides.length === 0
                    ? 'All days currently follow the regular Monday–Friday school schedule. Click "Add Override" to add holidays, exam days, or special Saturday classes.'
                    : 'No calendar entries match your active filters.'
                }
                action={
                  <Button
                    leftSection={<Plus size={16} />}
                    size="sm"
                    onClick={() => openAddModal()}
                  >
                    Add Calendar Override
                  </Button>
                }
              />
            ) : (
              <Table.ScrollContainer minWidth={680}>
                <Table highlightOnHover verticalSpacing="sm" horizontalSpacing="md" withTableBorder>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Date</Table.Th>
                      <Table.Th>Category</Table.Th>
                      <Table.Th>Title & Details</Table.Th>
                      <Table.Th>Effective Format</Table.Th>
                      <Table.Th style={{ textAlign: 'right' }}>Actions</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {filteredList.map((item) => {
                      const meta = DAY_TYPE_META[item.day_type];
                      return (
                        <Table.Tr key={item.id}>
                          <Table.Td style={{ whiteSpace: 'nowrap' }}>
                            <Text fw={700} size="sm">
                              {item.calendar_date}
                            </Text>
                            <Text size="xs" c="dimmed">
                              {formatReadableDate(item.calendar_date)}
                            </Text>
                          </Table.Td>
                          <Table.Td>
                            <Badge color={meta.mantineColor} variant="light">
                              {meta.label}
                            </Badge>
                          </Table.Td>
                          <Table.Td>
                            <Text fw={600} size="sm">
                              {item.title}
                            </Text>
                            {item.description && (
                              <Text size="xs" c="dimmed" lineClamp={2}>
                                {item.description}
                              </Text>
                            )}
                          </Table.Td>
                          <Table.Td>
                            <Group gap={6}>
                              <Badge
                                size="xs"
                                variant="dot"
                                color={item.is_school_day ? 'teal' : 'red'}
                              >
                                {item.is_school_day ? 'School Open' : 'School Closed'}
                              </Badge>
                              {item.is_school_day === 1 && item.timetable_day_override && (
                                <Badge size="xs" variant="outline" color="gray">
                                  Follows {item.timetable_day_override}
                                </Badge>
                              )}
                            </Group>
                          </Table.Td>
                          <Table.Td>
                            <Group gap={6} justify="flex-end">
                              <Tooltip label="Edit override">
                                <ActionIcon
                                  variant="light"
                                  color="blue"
                                  onClick={() => openModalForDate(item.calendar_date)}
                                  aria-label={`Edit ${item.title}`}
                                >
                                  <Edit2 size={14} />
                                </ActionIcon>
                              </Tooltip>
                              <Tooltip label="Remove override (revert to regular format)">
                                <ActionIcon
                                  variant="light"
                                  color="red"
                                  onClick={() => setDeleteTarget(item)}
                                  aria-label={`Delete ${item.title}`}
                                >
                                  <Trash2 size={14} />
                                </ActionIcon>
                              </Tooltip>
                            </Group>
                          </Table.Td>
                        </Table.Tr>
                      );
                    })}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
            )}
          </Stack>
        )}
      </Stack>

      {/* ================================================================ */}
      {/* ADD / EDIT CALENDAR OVERRIDE MODAL                               */}
      {/* ================================================================ */}
      <Modal
        opened={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          <Group gap="xs">
            <CalendarDays size={18} color="#2563eb" />
            <Text fw={700} size="md">
              {editingRecord ? `Edit Override — ${editingRecord.calendar_date}` : 'Add School Calendar Override'}
            </Text>
          </Group>
        }
        size="md"
        centered
      >
        <form onSubmit={handleSaveOverride}>
          <Stack gap="sm">
            {!editingRecord && (
              <Switch
                label="Apply to a multi-day date range (e.g., Term Vacation or Exam Week)"
                checked={isRangeMode}
                onChange={(e) => setIsRangeMode(e.currentTarget.checked)}
                size="xs"
              />
            )}

            <Group grow>
              <TextInput
                label={isRangeMode ? 'Start Date' : 'Date'}
                type="date"
                required
                disabled={Boolean(editingRecord)}
                {...overrideForm.getInputProps('start_date')}
              />
              {isRangeMode && !editingRecord && (
                <TextInput
                  label="End Date"
                  type="date"
                  required
                  min={overrideForm.values.start_date}
                  {...overrideForm.getInputProps('end_date')}
                />
              )}
            </Group>

            <Select
              label="Day Category"
              required
              value={overrideForm.values.day_type}
              onChange={handleDayTypeChange}
              data={[
                { value: 'holiday', label: 'Holiday (School Closed)' },
                { value: 'exam_day', label: 'Exam Day' },
                { value: 'special_school_day', label: 'Special Saturday / Weekend School Day' },
                { value: 'other_override', label: 'Other Special Day Override' }
              ]}
              allowDeselect={false}
            />

            <TextInput
              label="Event / Override Title"
              required
              placeholder="e.g., Thai Pongal Holiday, Term 2 Exam, Saturday Makeup Classes"
              {...overrideForm.getInputProps('title')}
            />

            <Textarea
              label="Description / Notes (Optional)"
              rows={2}
              placeholder="Any schedule notes, exam grade scope, or administrative remarks..."
              {...overrideForm.getInputProps('description')}
            />

            <Paper withBorder p="sm" radius="md" bg="var(--bg-subtle, #f8fafc)">
              <Stack gap="xs">
                <Switch
                  label="School Open on this date (Active classes, attendance & classroom monitoring)"
                  checked={overrideForm.values.is_school_day}
                  onChange={(e) => overrideForm.setFieldValue('is_school_day', e.currentTarget.checked)}
                />

                {overrideForm.values.is_school_day && (
                  <Select
                    label="Bell Timetable Format to Follow"
                    description="Useful when a Special Saturday follows Monday's or Friday's period timings"
                    data={TIMETABLE_DAY_OPTIONS}
                    value={overrideForm.values.timetable_day_override}
                    onChange={(val) => overrideForm.setFieldValue('timetable_day_override', val || '')}
                    allowDeselect={false}
                  />
                )}

                {!overrideForm.values.is_school_day && (
                  <Alert color="red" variant="light" p="xs">
                    <Text size="xs">
                      School will be marked as closed for live period tracking on this date.
                    </Text>
                  </Alert>
                )}
              </Stack>
            </Paper>

            <Group justify="space-between" mt="sm">
              {editingRecord ? (
                <Button
                  type="button"
                  variant="light"
                  color="red"
                  leftSection={<Trash2 size={14} />}
                  onClick={() => setDeleteTarget(editingRecord)}
                >
                  Revert to Regular
                </Button>
              ) : (
                <div />
              )}

              <Group gap="xs">
                <Button type="button" variant="default" onClick={() => setModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" color="blue" loading={saving}>
                  {editingRecord ? 'Update Override' : isRangeMode ? 'Save Date Range' : 'Save Override'}
                </Button>
              </Group>
            </Group>
          </Stack>
        </form>
      </Modal>

      <ConfirmModal
        opened={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Revert Date to Regular Format"
        message={
          deleteTarget
            ? `Remove "${deleteTarget.title}" on ${deleteTarget.calendar_date}? That date will return to the standard Monday–Friday / Weekend schedule.`
            : ''
        }
        confirmLabel="Remove Override"
        confirmColor="statusRed"
        loading={deleting}
        icon={<AlertTriangle size={18} color="#d97706" />}
      />
    </Paper>
  );
};

export default SchoolCalendarManager;
