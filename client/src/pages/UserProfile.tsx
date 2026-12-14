import React, { useState, useEffect } from 'react';
import {
  User,
  Shield,
  Key,
  Mail,
  Phone,
  IdCard,
  School,
  Layers,
  CheckCircle2,
  Lock,
  RotateCcw,
  Save,
  Clock,
  Wifi,
  Calendar,
  CalendarDays,
  ArrowRight,
  GraduationCap,
  Briefcase,
  MapPin,
  HeartPulse,
  History,
  BookOpen,
  AlertCircle
} from 'lucide-react';
import {
  Tabs,
  Card,
  Group,
  Stack,
  TextInput,
  PasswordInput,
  Textarea,
  Button,
  Badge,
  Text,
  Title,
  Paper,
  SimpleGrid,
  Divider,
  LoadingOverlay,
  List,
  ThemeIcon,
  Alert,
  Table
} from '@mantine/core';
import { useForm, isNotEmpty, isEmail, matchesField } from '@mantine/form';
import { api, setAuthSession, getAuthToken } from '../api/client';
import { useToast } from '../ui';
import { PageContainer } from '../ui/mantine';
import {
  isUserSectionHead,
  isUserClassTeacher,
  isUserAdmin,
  getRoleDisplayLabel,
  cleanStaffDisplayName
} from '../utils/authUtils';
import { getColomboCivilDate } from '../utils/dateUtils';
import { SCHOOL_PROFILE } from '../config/schoolConfig';

interface UserProfileProps {
  user: any;
  onUpdateUser?: (updated: any) => void;
  onNavigate?: (tab: string) => void;
}

const ACTIVITY_META: Record<string, { label: string; color: string }> = {
  USER_LOGIN: { label: 'Signed In', color: 'green' },
  USER_LOGOUT: { label: 'Signed Out', color: 'gray' },
  USER_PROFILE_UPDATE: { label: 'Profile Updated', color: 'blue' },
  USER_EMAIL_CHANGE: { label: 'Email Changed', color: 'indigo' },
  PASSWORD_CHANGE: { label: 'Password Changed', color: 'teal' },
  REGISTRATION_VERIFIED: { label: 'Account Verified', color: 'emerald' },
  ADMIN_PASSWORD_RESET: { label: 'Admin Password Reset', color: 'orange' }
};

function formatMetaTimestamp(ts?: string | null, fallback: string = 'Not recorded'): string {
  if (!ts) return fallback;
  const raw = String(ts).trim();
  if (!raw) return fallback;
  const isoCandidate = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)
    ? `${raw.replace(' ', 'T')}Z`
    : raw;
  const parsed = new Date(isoCandidate);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleString('en-US', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
}

function formatCivilDateDisplay(dateStr?: string | null, fallback: string = 'Not set'): string {
  if (!dateStr) return fallback;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr).trim());
  if (!match) return String(dateStr);
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(dt.getTime())) return String(dateStr);
  return dt.toLocaleDateString('en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });
}

function extractProfileFormValues(userObj: any) {
  const sp = userObj?.staff_profile || {};
  return {
    full_name: cleanStaffDisplayName(userObj?.full_name) || '',
    phone_number: sp.phone_number || '',
    designation: sp.designation || '',
    qualifications: sp.qualifications || '',
    joined_date: sp.joined_date || '',
    date_of_birth: sp.date_of_birth || '',
    address: sp.address || '',
    emergency_contact_name: sp.emergency_contact_name || '',
    emergency_contact_phone: sp.emergency_contact_phone || '',
    description: sp.description || ''
  };
}

function validateOptionalPhone(val: string): string | null {
  if (!val || !val.trim()) return null;
  const digits = val.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) {
    return 'Phone number must contain 7–15 digits';
  }
  return null;
}

export const UserProfile: React.FC<UserProfileProps> = ({
  user,
  onUpdateUser,
  onNavigate
}) => {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<string | null>(() => {
    const requested = sessionStorage.getItem('skoolsys_profile_subtab');
    if (requested) {
      sessionStorage.removeItem('skoolsys_profile_subtab');
      if (['details', 'security', 'responsibilities', 'session'].includes(requested)) {
        return requested;
      }
    }
    return 'details';
  });
  const [freshUser, setFreshUser] = useState<any>(user);
  const [schoolName, setSchoolName] = useState<string>(SCHOOL_PROFILE.name);
  const [loadingFresh, setLoadingFresh] = useState<boolean>(false);
  const [savingProfile, setSavingProfile] = useState<boolean>(false);
  const [savingEmail, setSavingEmail] = useState<boolean>(false);
  const [changingPassword, setChangingPassword] = useState<boolean>(false);

  const cleanFullName =
    cleanStaffDisplayName(freshUser?.full_name) || freshUser?.username || 'Faculty Member';
  const userInitial = cleanFullName.charAt(0)?.toUpperCase() || 'U';
  const isAdmin = isUserAdmin(freshUser);
  const isSectionHead = isUserSectionHead(freshUser);
  const isClassTeacher = isUserClassTeacher(freshUser);

  const roleDisplay =
    freshUser?.role === 'super_admin'
      ? 'Super Admin (System Administrator)'
      : freshUser?.role === 'admin'
      ? 'Principal (School Administrator)'
      : freshUser?.role === 'section_head'
      ? 'Sectional Head'
      : freshUser?.role === 'teacher'
      ? 'Teacher'
      : getRoleDisplayLabel(freshUser?.role);

  const profileForm = useForm({
    mode: 'uncontrolled',
    initialValues: extractProfileFormValues(freshUser),
    validate: {
      full_name: isNotEmpty('Full name is required'),
      phone_number: validateOptionalPhone,
      emergency_contact_phone: validateOptionalPhone,
      date_of_birth: (val) => {
        if (!val || !val.trim()) return null;
        if (val > getColomboCivilDate()) return 'Date of birth cannot be in the future';
        return null;
      }
    }
  });

  const emailForm = useForm({
    mode: 'uncontrolled',
    initialValues: {
      newEmail: '',
      confirmEmail: '',
      currentPassword: ''
    },
    validate: {
      newEmail: (val) => {
        const basic = isEmail('Please enter a valid email address')(val);
        if (basic) return basic;
        if (val.trim().toLowerCase() === String(freshUser?.email || '').toLowerCase()) {
          return 'New email matches your current email address';
        }
        return null;
      },
      confirmEmail: matchesField('newEmail', 'Email addresses do not match'),
      currentPassword: isNotEmpty('Current password is required to verify email change')
    }
  });

  const passwordForm = useForm({
    mode: 'uncontrolled',
    initialValues: {
      currentPassword: '',
      newPassword: '',
      confirmPassword: ''
    },
    validate: {
      currentPassword: isNotEmpty('Current password is required'),
      newPassword: (val, values) => {
        if (!val || val.length < 8) return 'Password must be at least 8 characters long';
        if (!/[a-zA-Z]/.test(val) || !/[0-9]/.test(val)) {
          return 'Password must contain both letters and numbers';
        }
        if (values.currentPassword && val === values.currentPassword) {
          return 'New password must be different from your current password';
        }
        return null;
      },
      confirmPassword: matchesField('newPassword', 'Passwords do not match')
    }
  });

  const watchedCurrentPass = passwordForm.useWatchValue('currentPassword');
  const watchedNewPass = passwordForm.useWatchValue('newPassword');
  const watchedConfirmPass = passwordForm.useWatchValue('confirmPassword');

  const syncUserState = (updatedUser: any, nextToken?: string) => {
    setFreshUser(updatedUser);
    profileForm.setValues(extractProfileFormValues(updatedUser));
    profileForm.resetDirty();
    const tok = nextToken || getAuthToken();
    if (tok) {
      setAuthSession(tok, updatedUser);
    }
    onUpdateUser?.(updatedUser);
  };

  const profileFormRef = React.useRef(profileForm);
  const onUpdateUserRef = React.useRef(onUpdateUser);
  useEffect(() => {
    profileFormRef.current = profileForm;
    onUpdateUserRef.current = onUpdateUser;
  });

  useEffect(() => {
    let active = true;

    const handleSubTabEvent = (evt: Event) => {
      const target = (evt as CustomEvent<string>).detail;
      if (['details', 'security', 'responsibilities', 'session'].includes(target)) {
        setActiveTab(target);
      }
    };
    window.addEventListener('skoolsys:profile-tab', handleSubTabEvent);

    Promise.allSettled([api.getMe(), api.getSchoolProfile()]).then(([meResult, schoolResult]) => {
      if (!active) return;
      if (meResult.status === 'fulfilled' && meResult.value?.user) {
        const u = meResult.value.user;
        setFreshUser(u);
        profileFormRef.current.setValues(extractProfileFormValues(u));
        profileFormRef.current.resetDirty();
        onUpdateUserRef.current?.(u);
      }
      if (schoolResult.status === 'fulfilled' && schoolResult.value?.profile?.school_name_en) {
        setSchoolName(schoolResult.value.profile.school_name_en);
      }
    });

    return () => {
      active = false;
      window.removeEventListener('skoolsys:profile-tab', handleSubTabEvent);
    };
  }, []);

  const handleReloadProfile = async () => {
    try {
      setLoadingFresh(true);
      const res = await api.getMe();
      if (res?.user) {
        syncUserState(res.user);
        toast.showSuccess('Profile and meta dates refreshed.');
      }
    } catch (err: any) {
      toast.showError(err.message || 'Could not refresh profile data.');
    } finally {
      setLoadingFresh(false);
    }
  };

  const handleSaveProfile = async (values: typeof profileForm.values) => {
    try {
      setSavingProfile(true);
      const res = await api.updateMyProfile({
        full_name: values.full_name.trim(),
        phone_number: values.phone_number.trim() || null,
        designation: values.designation.trim() || null,
        qualifications: values.qualifications.trim() || null,
        joined_date: values.joined_date.trim() || null,
        date_of_birth: values.date_of_birth.trim() || null,
        address: values.address.trim() || null,
        emergency_contact_name: values.emergency_contact_name.trim() || null,
        emergency_contact_phone: values.emergency_contact_phone.trim() || null,
        description: values.description.trim() || null
      });
      if (res?.success && res?.user) {
        syncUserState(res.user, res.token);
        toast.showSuccess('Personal profile and staff metadata saved.');
      }
    } catch (err: any) {
      toast.showError(err.message || 'Failed to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangeEmail = async (values: typeof emailForm.values) => {
    try {
      setSavingEmail(true);
      const res = await api.updateMyEmail({
        newEmail: values.newEmail.trim(),
        confirmEmail: values.confirmEmail.trim(),
        currentPassword: values.currentPassword
      });
      if (res?.success && res?.user) {
        syncUserState(res.user, res.token);
        emailForm.reset();
        toast.showSuccess(res.message || 'Login email updated successfully.');
      }
    } catch (err: any) {
      toast.showError(err.message || 'Failed to update login email.');
    } finally {
      setSavingEmail(false);
    }
  };

  const handleChangePassword = async (values: typeof passwordForm.values) => {
    try {
      setChangingPassword(true);
      const res = await api.changePassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword
      });
      if (res?.success) {
        const nextUser = res.user || { ...freshUser, mustChangePassword: false };
        syncUserState(nextUser, res.token);
        passwordForm.reset();
        toast.showSuccess('Password updated successfully! Your active session has been renewed.');
      }
    } catch (err: any) {
      toast.showError(err.message || 'Failed to change password.');
    } finally {
      setChangingPassword(false);
    }
  };

  const assignedClassesList = freshUser?.assigned_classes || [];
  const assignedSectionsList = freshUser?.assigned_sections || [];
  const assignedSubjectsList = freshUser?.assigned_subjects || [];
  const assignmentHistoryList = freshUser?.assignment_history || [];
  const recentActivityList = freshUser?.recent_activity || [];

  const memberSince = formatCivilDateDisplay(freshUser?.created_at, '2026 Academic Session');

  const metaDateCards = [
    {
      label: 'Account Created',
      value: formatMetaTimestamp(freshUser?.created_at),
      sub: 'Initial registration'
    },
    {
      label: 'Account Verified',
      value: freshUser?.verified_at ? formatMetaTimestamp(freshUser.verified_at) : 'Pre-verified',
      sub: freshUser?.verified_by_name ? `By ${freshUser.verified_by_name}` : 'System record'
    },
    {
      label: 'Last Sign-In',
      value: formatMetaTimestamp(freshUser?.last_login_at, 'Active session'),
      sub: 'Colombo time (UTC+5:30)'
    },
    {
      label: 'Profile Updated',
      value: formatMetaTimestamp(freshUser?.staff_profile?.updated_at, 'Not updated yet'),
      sub: 'Contact & bio metadata'
    },
    {
      label: 'Password Changed',
      value: formatMetaTimestamp(freshUser?.password_changed_at, 'Initial credential'),
      sub: freshUser?.must_change_password ? 'Reset required' : 'User credential active'
    },
    {
      label: 'Email Updated',
      value: formatMetaTimestamp(freshUser?.email_updated_at, 'Unchanged'),
      sub: freshUser?.email || ''
    }
  ];

  const passChecks = [
    { ok: (watchedNewPass || '').length >= 8, text: 'At least 8 characters in length' },
    { ok: /[a-zA-Z]/.test(watchedNewPass || ''), text: 'Includes alphabetical letters (A–Z, a–z)' },
    { ok: /[0-9]/.test(watchedNewPass || ''), text: 'Includes at least one numeric digit (0–9)' },
    {
      ok: Boolean(watchedNewPass) && watchedNewPass !== watchedCurrentPass,
      text: 'Different from your current password'
    },
    {
      ok: Boolean(watchedNewPass) && watchedNewPass === watchedConfirmPass,
      text: 'Matches password confirmation'
    }
  ];

  return (
    <PageContainer>
      <div style={{ paddingBottom: '2.5rem' }}>
        {/* Profile Hero Banner */}
        <Paper
          withBorder
          p="xl"
          radius="md"
          mb="md"
          style={{
            background: 'linear-gradient(135deg, #1e3a8a 0%, #1e293b 100%)',
            color: '#ffffff',
            position: 'relative',
            overflow: 'hidden'
          }}
        >
          <div
            style={{
              position: 'absolute',
              right: '-30px',
              bottom: '-30px',
              opacity: 0.08,
              pointerEvents: 'none'
            }}
          >
            <School size={220} color="#ffffff" />
          </div>

          <Group align="center" gap="lg" wrap="wrap">
            <div
              style={{
                width: '76px',
                height: '76px',
                borderRadius: '50%',
                backgroundColor: 'rgba(255, 255, 255, 0.2)',
                border: '3px solid rgba(255, 255, 255, 0.4)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '2rem',
                fontWeight: 700,
                color: '#ffffff',
                boxShadow: '0 4px 12px rgba(0, 0, 0, 0.2)'
              }}
            >
              {userInitial}
            </div>

            <div style={{ flex: 1, minWidth: '220px' }}>
              <Group gap="xs" mb={4} wrap="wrap">
                <Title order={2} style={{ color: '#ffffff', margin: 0, fontWeight: 700 }}>
                  {cleanFullName}
                </Title>
                <Badge color="green" variant="filled" size="sm" leftSection={<CheckCircle2 size={12} />}>
                  {freshUser?.is_active ? 'Active Staff' : 'Inactive'}
                </Badge>
                {freshUser?.staff_profile?.designation && (
                  <Badge color="blue" variant="light" size="sm">
                    {freshUser.staff_profile.designation}
                  </Badge>
                )}
              </Group>

              <Text size="sm" style={{ color: '#cbd5e1' }} mb="xs">
                {roleDisplay} • {schoolName}
              </Text>

              <Group gap="sm" wrap="wrap">
                <Badge
                  variant="outline"
                  color="gray"
                  size="sm"
                  style={{ color: '#e2e8f0', borderColor: 'rgba(255, 255, 255, 0.3)' }}
                  leftSection={<IdCard size={12} />}
                >
                  {freshUser?.staff_profile?.staff_id || `@${freshUser?.username}`}
                </Badge>
                <Badge
                  variant="outline"
                  color="gray"
                  size="sm"
                  style={{ color: '#e2e8f0', borderColor: 'rgba(255, 255, 255, 0.3)' }}
                  leftSection={<Mail size={12} />}
                >
                  {freshUser?.email}
                </Badge>
                <Badge
                  variant="outline"
                  color="gray"
                  size="sm"
                  style={{ color: '#e2e8f0', borderColor: 'rgba(255, 255, 255, 0.3)' }}
                  leftSection={<Calendar size={12} />}
                >
                  Member since {memberSince}
                </Badge>
                {freshUser?.staff_profile?.joined_date && (
                  <Badge
                    variant="outline"
                    color="gray"
                    size="sm"
                    style={{ color: '#e2e8f0', borderColor: 'rgba(255, 255, 255, 0.3)' }}
                    leftSection={<Briefcase size={12} />}
                  >
                    Joined School: {formatCivilDateDisplay(freshUser.staff_profile.joined_date)}
                  </Badge>
                )}
              </Group>
            </div>
          </Group>
        </Paper>

        {/* Meta Dates Lifecycle Strip */}
        <Paper withBorder p="md" radius="md" mb="xl">
          <Group justify="space-between" mb="sm">
            <Group gap="xs">
              <Clock size={16} color="var(--primary)" />
              <Text fw={600} size="sm">
                Account & Staff Meta Dates
              </Text>
            </Group>
            <Button
              variant="subtle"
              size="xs"
              leftSection={<RotateCcw size={13} />}
              onClick={handleReloadProfile}
              loading={loadingFresh}
            >
              Refresh Metadata
            </Button>
          </Group>
          <SimpleGrid cols={{ base: 2, sm: 3, lg: 6 }} spacing="sm">
            {metaDateCards.map((card) => (
              <Paper
                key={card.label}
                withBorder
                p="xs"
                radius="sm"
                style={{ backgroundColor: 'var(--bg-subtle)' }}
              >
                <Text size="xs" c="dimmed" fw={600}>
                  {card.label}
                </Text>
                <Text size="xs" fw={700} mt={2} lineClamp={1} title={card.value}>
                  {card.value}
                </Text>
                <Text size="xs" c="dimmed" lineClamp={1} title={card.sub}>
                  {card.sub}
                </Text>
              </Paper>
            ))}
          </SimpleGrid>
        </Paper>

        {/* Profile Navigation Tabs */}
        <Tabs value={activeTab} onChange={setActiveTab} variant="outline" radius="md">
          <Tabs.List style={{ marginBottom: '1.5rem', backgroundColor: 'var(--bg-surface, #fff)' }}>
            <Tabs.Tab value="details" leftSection={<User size={16} />}>
              Personal & Staff Metadata
            </Tabs.Tab>
            <Tabs.Tab value="security" leftSection={<Key size={16} />}>
              Email & Password Security
            </Tabs.Tab>
            <Tabs.Tab value="responsibilities" leftSection={<Layers size={16} />}>
              Assignments & History
            </Tabs.Tab>
            <Tabs.Tab value="session" leftSection={<Shield size={16} />}>
              Session & Activity Log
            </Tabs.Tab>
          </Tabs.List>

          {/* ================================================================ */}
          {/* TAB 1: PERSONAL & STAFF METADATA                                 */}
          {/* ================================================================ */}
          <Tabs.Panel value="details">
            <Paper p="lg" radius="md" withBorder style={{ position: 'relative' }}>
              <LoadingOverlay visible={loadingFresh || savingProfile} />

              <form onSubmit={profileForm.onSubmit(handleSaveProfile)}>
                <Stack gap="lg">
                  <div>
                    <Text fw={600} size="md">
                      Staff Profile, Contacts & Institutional Dates
                    </Text>
                    <Text size="xs" c="dimmed">
                      Update your official faculty name, academic credentials, contact details, and service dates.
                      To change your login email or password, use the Email & Password Security tab.
                    </Text>
                  </div>
                  <Divider />

                  {/* Locked Institutional Identity Read-Only Card */}
                  <Paper withBorder p="md" radius="sm" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                    <Text fw={600} size="xs" c="dimmed" mb="xs">
                      Institutional Identity (Managed by School Administration)
                    </Text>
                    <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }} spacing="sm">
                      <TextInput
                        label="Staff ID"
                        value={freshUser?.staff_profile?.staff_id || freshUser?.username || '—'}
                        disabled
                        size="xs"
                        leftSection={<IdCard size={13} />}
                      />
                      <TextInput
                        label="Login Username"
                        value={`@${freshUser?.username || ''}`}
                        disabled
                        size="xs"
                        leftSection={<User size={13} />}
                      />
                      <TextInput
                        label="System Role"
                        value={roleDisplay}
                        disabled
                        size="xs"
                        leftSection={<School size={13} />}
                      />
                      <TextInput
                        label="Account Status"
                        value={freshUser?.is_active ? 'Verified • Active' : 'Inactive / Suspended'}
                        disabled
                        size="xs"
                      />
                    </SimpleGrid>
                  </Paper>

                  <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                    <TextInput
                      label="Full Faculty Name"
                      description="Official name appearing on academic registers and reports"
                      placeholder="e.g. Mr. A. L. M. Sabry"
                      required
                      leftSection={<User size={14} />}
                      key={profileForm.key('full_name')}
                      {...profileForm.getInputProps('full_name')}
                    />

                    <TextInput
                      label="Contact Phone Number"
                      description="Primary school or mobile phone number"
                      placeholder="+94 77 000 0000"
                      leftSection={<Phone size={14} />}
                      key={profileForm.key('phone_number')}
                      {...profileForm.getInputProps('phone_number')}
                    />

                    <TextInput
                      label="Designation / Service Grade"
                      description="Official post or Sri Lanka Teachers Service grade"
                      placeholder="e.g. Senior Teacher (SLTS 2-I)"
                      leftSection={<Briefcase size={14} />}
                      key={profileForm.key('designation')}
                      {...profileForm.getInputProps('designation')}
                    />

                    <TextInput
                      label="Academic & Professional Qualifications"
                      description="Degrees, diplomas, or specialized training"
                      placeholder="e.g. B.Sc. (Hons) Mathematics, PGDE"
                      leftSection={<GraduationCap size={14} />}
                      key={profileForm.key('qualifications')}
                      {...profileForm.getInputProps('qualifications')}
                    />

                    <TextInput
                      label="School Joining / Appointment Date"
                      description="Date appointed or joined this school"
                      type="date"
                      leftSection={<CalendarDays size={14} />}
                      key={profileForm.key('joined_date')}
                      {...profileForm.getInputProps('joined_date')}
                    />

                    <TextInput
                      label="Date of Birth"
                      description="Personal staff record metadata"
                      type="date"
                      leftSection={<Calendar size={14} />}
                      key={profileForm.key('date_of_birth')}
                      {...profileForm.getInputProps('date_of_birth')}
                    />

                    <TextInput
                      label="Emergency Contact Person"
                      description="Next-of-kin or emergency contact name"
                      placeholder="e.g. Spouse / Guardian Name"
                      leftSection={<HeartPulse size={14} />}
                      key={profileForm.key('emergency_contact_name')}
                      {...profileForm.getInputProps('emergency_contact_name')}
                    />

                    <TextInput
                      label="Emergency Contact Phone"
                      description="7–15 digit reachable emergency contact number"
                      placeholder="+94 71 000 0000"
                      leftSection={<Phone size={14} />}
                      key={profileForm.key('emergency_contact_phone')}
                      {...profileForm.getInputProps('emergency_contact_phone')}
                    />
                  </SimpleGrid>

                  <TextInput
                    label="Residential Address"
                    description="Current correspondence or home address"
                    placeholder="Street, town / division, district"
                    leftSection={<MapPin size={14} />}
                    key={profileForm.key('address')}
                    {...profileForm.getInputProps('address')}
                  />

                  <Textarea
                    label="Role & Responsibilities Description"
                    description="Additional notes regarding your teaching subjects, clubs, or section duties"
                    placeholder="e.g. Mathematics Teacher & Debate Society In-Charge"
                    minRows={2}
                    key={profileForm.key('description')}
                    {...profileForm.getInputProps('description')}
                  />

                  <Group justify="flex-end" mt="md">
                    <Button
                      variant="default"
                      size="sm"
                      leftSection={<RotateCcw size={14} />}
                      onClick={handleReloadProfile}
                    >
                      Reload
                    </Button>
                    <Button
                      type="submit"
                      color="blue"
                      size="sm"
                      leftSection={<Save size={16} />}
                      loading={savingProfile}
                    >
                      Save Profile & Metadata
                    </Button>
                  </Group>
                </Stack>
              </form>
            </Paper>
          </Tabs.Panel>

          {/* ================================================================ */}
          {/* TAB 2: EMAIL & PASSWORD SECURITY MANAGEMENT                      */}
          {/* ================================================================ */}
          <Tabs.Panel value="security">
            <Stack gap="lg">
              {/* Card A: Update Login Email */}
              <Paper p="lg" radius="md" withBorder style={{ position: 'relative' }}>
                <LoadingOverlay visible={savingEmail} />
                <form onSubmit={emailForm.onSubmit(handleChangeEmail)}>
                  <Stack gap="md">
                    <Group justify="space-between" wrap="wrap">
                      <div>
                        <Text fw={600} size="md">
                          Login Email & Account Identity
                        </Text>
                        <Text size="xs" c="dimmed">
                          Current login email: <strong>{freshUser?.email}</strong>
                        </Text>
                      </div>
                      <Badge color="indigo" variant="light" size="sm">
                        Last updated: {formatMetaTimestamp(freshUser?.email_updated_at, 'Never changed')}
                      </Badge>
                    </Group>
                    <Divider />

                    <Alert icon={<AlertCircle size={16} />} color="blue" variant="light">
                      <Text size="xs">
                        Changing your email updates your primary login identifier and automatically rotates your session
                        token on other devices. Password verification is required to prevent unauthorized changes.
                      </Text>
                    </Alert>

                    <SimpleGrid cols={{ base: 1, md: 3 }} spacing="md">
                      <TextInput
                        label="New Email Address"
                        placeholder="new.email@kcc.sch.lk"
                        required
                        leftSection={<Mail size={14} />}
                        key={emailForm.key('newEmail')}
                        {...emailForm.getInputProps('newEmail')}
                      />

                      <TextInput
                        label="Confirm New Email Address"
                        placeholder="Re-enter new email"
                        required
                        leftSection={<Mail size={14} />}
                        key={emailForm.key('confirmEmail')}
                        {...emailForm.getInputProps('confirmEmail')}
                      />

                      <PasswordInput
                        label="Current Password"
                        placeholder="Verify your identity"
                        required
                        leftSection={<Lock size={14} />}
                        key={emailForm.key('currentPassword')}
                        {...emailForm.getInputProps('currentPassword')}
                      />
                    </SimpleGrid>

                    <Group justify="flex-end">
                      <Button
                        type="submit"
                        color="indigo"
                        size="sm"
                        leftSection={<Mail size={16} />}
                        loading={savingEmail}
                      >
                        Update Login Email
                      </Button>
                    </Group>
                  </Stack>
                </form>
              </Paper>

              {/* Card B: Change Password */}
              <Paper p="lg" radius="md" withBorder style={{ position: 'relative' }}>
                <LoadingOverlay visible={changingPassword} />

                <form onSubmit={passwordForm.onSubmit(handleChangePassword)}>
                  <Stack gap="lg">
                    <Group justify="space-between" wrap="wrap">
                      <div>
                        <Text fw={600} size="md">
                          Change Account Password
                        </Text>
                        <Text size="xs" c="dimmed">
                          Ensure your account uses a strong password to protect confidential student registers.
                        </Text>
                      </div>
                      <Badge color="teal" variant="light" size="sm">
                        Last changed: {formatMetaTimestamp(freshUser?.password_changed_at, 'Initial credential')}
                      </Badge>
                    </Group>
                    <Divider />

                    <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                      <Stack gap="md">
                        <PasswordInput
                          label="Current Password"
                          description="Enter your existing account password"
                          placeholder="••••••••"
                          required
                          leftSection={<Lock size={14} />}
                          key={passwordForm.key('currentPassword')}
                          {...passwordForm.getInputProps('currentPassword')}
                        />

                        <PasswordInput
                          label="New Password"
                          description="Minimum 8 characters with letters and numbers"
                          placeholder="••••••••"
                          required
                          leftSection={<Key size={14} />}
                          key={passwordForm.key('newPassword')}
                          {...passwordForm.getInputProps('newPassword')}
                        />

                        <PasswordInput
                          label="Confirm New Password"
                          description="Re-type your new password to verify"
                          placeholder="••••••••"
                          required
                          leftSection={<CheckCircle2 size={14} />}
                          key={passwordForm.key('confirmPassword')}
                          {...passwordForm.getInputProps('confirmPassword')}
                        />
                      </Stack>

                      <Card withBorder padding="md" radius="sm" style={{ backgroundColor: 'var(--bg-subtle, #f8fafc)' }}>
                        <Text fw={600} size="sm" mb="xs">
                          Institutional Password Policy
                        </Text>
                        <Text size="xs" c="dimmed" mb="md">
                          Live validation against school data protection standards:
                        </Text>

                        <List spacing="xs" size="xs">
                          {passChecks.map((rule) => (
                            <List.Item
                              key={rule.text}
                              icon={
                                <ThemeIcon
                                  color={rule.ok ? 'teal' : 'gray'}
                                  variant={rule.ok ? 'filled' : 'light'}
                                  size={20}
                                  radius="xl"
                                >
                                  <CheckCircle2 size={12} />
                                </ThemeIcon>
                              }
                            >
                              <Text size="xs" fw={rule.ok ? 600 : 400} c={rule.ok ? 'teal.8' : 'dimmed'}>
                                {rule.text}
                              </Text>
                            </List.Item>
                          ))}
                        </List>

                        <Text size="xs" c="dimmed" mt="md">
                          Changing your password automatically rotates older session tokens and keeps this session signed in.
                        </Text>
                      </Card>
                    </SimpleGrid>

                    <Group justify="flex-end" mt="md">
                      <Button
                        type="submit"
                        color="blue"
                        size="sm"
                        leftSection={<Key size={16} />}
                        loading={changingPassword}
                      >
                        Update Password
                      </Button>
                    </Group>
                  </Stack>
                </form>
              </Paper>
            </Stack>
          </Tabs.Panel>

          {/* ================================================================ */}
          {/* TAB 3: ACADEMIC RESPONSIBILITIES, ASSIGNMENTS & HISTORY          */}
          {/* ================================================================ */}
          <Tabs.Panel value="responsibilities">
            <Stack gap="lg">
              {isAdmin && (
                <Card withBorder padding="md" radius="sm">
                  <Group gap="xs" mb="xs">
                    <Shield size={18} color="#2563eb" />
                    <Text fw={600} size="sm">
                      School Administration & System Ownership
                    </Text>
                    <Badge color="blue" variant="light" size="sm">
                      Full Institutional Authority
                    </Badge>
                  </Group>
                  <Text size="xs" c="dimmed" mb="md">
                    As the Principal / School Administrator, you have authority across institutional metadata, yearly calendar overrides, faculty assignments, student admissions, attendance oversight, and audit logs.
                  </Text>

                  <Group gap="xs" wrap="wrap">
                    <Button
                      variant="light"
                      size="xs"
                      color="blue"
                      rightSection={<ArrowRight size={14} />}
                      onClick={() => onNavigate?.('settings')}
                    >
                      School Settings & Calendar
                    </Button>
                    <Button
                      variant="light"
                      size="xs"
                      color="blue"
                      rightSection={<ArrowRight size={14} />}
                      onClick={() => onNavigate?.('teachers')}
                    >
                      Staff Directory
                    </Button>
                    <Button
                      variant="light"
                      size="xs"
                      color="blue"
                      rightSection={<ArrowRight size={14} />}
                      onClick={() => onNavigate?.('admin')}
                    >
                      User & Role Management
                    </Button>
                  </Group>
                </Card>
              )}

              {isSectionHead && (
                <Card withBorder padding="md" radius="sm">
                  <Group gap="xs" mb="xs">
                    <Layers size={18} color="#7c3aed" />
                    <Text fw={600} size="sm">
                      Section Head Academic Supervision
                    </Text>
                    <Badge color="grape" variant="light" size="sm">
                      Section Head
                    </Badge>
                  </Group>
                  <Text size="xs" c="dimmed" mb="md">
                    You have supervisory access to assigned school sections and the live Section Walkthrough monitoring tool.
                  </Text>

                  {assignedSectionsList.length > 0 ? (
                    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
                      {assignedSectionsList.map((sec: any) => (
                        <Paper key={sec.id} withBorder p="xs" radius="sm">
                          <Group justify="space-between" gap="xs">
                            <Text fw={600} size="xs">
                              {sec.name}
                            </Text>
                            {sec.assigned_at && (
                              <Badge size="xs" variant="light" color="grape">
                                Assigned {formatCivilDateDisplay(sec.assigned_at)}
                              </Badge>
                            )}
                          </Group>
                          <Text size="xs" c="dimmed">
                            Grades: {sec.grade_range || 'All'}
                          </Text>
                        </Paper>
                      ))}
                    </SimpleGrid>
                  ) : (
                    <Text size="xs" c="dimmed" fs="italic">
                      No specific school sections are currently assigned to your account.
                    </Text>
                  )}

                  <Group justify="flex-end" mt="sm">
                    <Button
                      variant="light"
                      size="xs"
                      color="grape"
                      rightSection={<ArrowRight size={14} />}
                      onClick={() => onNavigate?.('mobile-classroom-status')}
                    >
                      Launch Section Walkthrough
                    </Button>
                  </Group>
                </Card>
              )}

              {(isClassTeacher || assignedClassesList.length > 0) && (
                <Card withBorder padding="md" radius="sm">
                  <Group gap="xs" mb="xs">
                    <School size={18} color="#059669" />
                    <Text fw={600} size="sm">
                      Homeroom Class Teacher Responsibilities
                    </Text>
                    <Badge color="green" variant="light" size="sm">
                      Class Teacher
                    </Badge>
                  </Group>
                  <Text size="xs" c="dimmed" mb="md">
                    You are authorized to manage daily student attendance and maintain the roll-call register for your assigned homeroom classes.
                  </Text>

                  {assignedClassesList.length > 0 ? (
                    <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }} spacing="xs">
                      {assignedClassesList.map((cls: any) => (
                        <Paper key={cls.id} withBorder p="xs" radius="sm">
                          <Group justify="space-between" gap="xs">
                            <Text fw={600} size="xs">
                              {cls.name}
                            </Text>
                            {cls.is_primary_class_teacher === 1 && (
                              <Badge size="xs" color="green" variant="light">
                                Primary
                              </Badge>
                            )}
                          </Group>
                          <Text size="xs" c="dimmed">
                            Grade {cls.grade} • Section: {cls.section_name || 'Standard'}
                          </Text>
                        </Paper>
                      ))}
                    </SimpleGrid>
                  ) : (
                    <Text size="xs" c="dimmed" fs="italic">
                      No homeroom classes currently assigned. Contact Administration if this should be updated.
                    </Text>
                  )}

                  <Group justify="flex-end" mt="sm">
                    <Button
                      variant="light"
                      size="xs"
                      color="green"
                      rightSection={<ArrowRight size={14} />}
                      onClick={() => onNavigate?.('mobile-attendance')}
                    >
                      Open Mobile Roll-Call
                    </Button>
                  </Group>
                </Card>
              )}

              {assignedSubjectsList.length > 0 && (
                <Card withBorder padding="md" radius="sm">
                  <Group gap="xs" mb="xs">
                    <BookOpen size={18} color="#475569" />
                    <Text fw={600} size="sm">
                      Subject Teaching Allocations
                    </Text>
                  </Group>
                  <Group gap="xs" wrap="wrap">
                    {assignedSubjectsList.map((sub: any) => (
                      <Badge key={sub.assignment_id} color="gray" variant="outline" size="md">
                        {sub.class_name}: {sub.subject_name} ({sub.subject_code})
                      </Badge>
                    ))}
                  </Group>
                </Card>
              )}

              {/* Assignment History Timeline */}
              <Card withBorder padding="md" radius="sm">
                <Group gap="xs" mb="sm">
                  <History size={18} color="#2563eb" />
                  <Text fw={600} size="sm">
                    Role & Assignment Meta Date Timeline
                  </Text>
                </Group>
                {assignmentHistoryList.length > 0 ? (
                  <Stack gap="xs">
                    {assignmentHistoryList.map((item: any) => (
                      <Paper key={item.id} withBorder p="xs" radius="sm">
                        <Group justify="space-between" wrap="wrap">
                          <Text size="xs">
                            <strong>{String(item.action).replace(/_/g, ' ')}</strong> — {item.target_label}
                            {item.changed_by_name ? ` (updated by ${item.changed_by_name})` : ''}
                          </Text>
                          <Text size="xs" c="dimmed">
                            {formatMetaTimestamp(item.created_at)}
                          </Text>
                        </Group>
                        {item.notes && (
                          <Text size="xs" c="dimmed" mt={2}>
                            {item.notes}
                          </Text>
                        )}
                      </Paper>
                    ))}
                  </Stack>
                ) : (
                  <Text size="xs" c="dimmed">
                    No assignment changes have been recorded yet.
                  </Text>
                )}
              </Card>
            </Stack>
          </Tabs.Panel>

          {/* ================================================================ */}
          {/* TAB 4: SESSION, SYNC & PERSONAL ACTIVITY LOG                     */}
          {/* ================================================================ */}
          <Tabs.Panel value="session">
            <Stack gap="lg">
              <Paper p="lg" radius="md" withBorder>
                <Stack gap="md">
                  <div>
                    <Text fw={600} size="md">
                      Device Session & Offline Sync Status
                    </Text>
                    <Text size="xs" c="dimmed">
                      Information about your active browser session on the school network.
                    </Text>
                  </div>
                  <Divider />

                  <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                    <Card withBorder padding="md" radius="sm">
                      <Group gap="xs" mb="xs">
                        <Wifi size={16} color="#2563eb" />
                        <Text fw={600} size="xs">
                          Network Connectivity
                        </Text>
                      </Group>
                      <Text size="sm" fw={600} c={navigator.onLine ? 'green' : 'red'}>
                        {navigator.onLine ? 'Connected to School Network' : 'Working in Offline Mode'}
                      </Text>
                      <Text size="xs" c="dimmed" mt={4}>
                        {navigator.onLine
                          ? 'All profile and attendance updates synchronize directly with the school server.'
                          : 'Local attendance mutations are stored in IndexedDB and will sync upon reconnecting.'}
                      </Text>
                    </Card>

                    <Card withBorder padding="md" radius="sm">
                      <Group gap="xs" mb="xs">
                        <Clock size={16} color="#059669" />
                        <Text fw={600} size="xs">
                          Session Security Token
                        </Text>
                      </Group>
                      <Text size="sm" fw={600}>
                        Token Version: v{freshUser?.token_version || 1}
                      </Text>
                      <Text size="xs" c="dimmed" mt={4}>
                        Token version increments automatically whenever you sign out or update your email or password.
                      </Text>
                    </Card>
                  </SimpleGrid>
                </Stack>
              </Paper>

              <Paper p="lg" radius="md" withBorder>
                <Group justify="space-between" mb="sm">
                  <div>
                    <Text fw={600} size="md">
                      Recent Account & Security Activity
                    </Text>
                    <Text size="xs" c="dimmed">
                      Your latest sign-ins, profile updates, email changes, and credential changes.
                    </Text>
                  </div>
                  <Badge color="blue" variant="light" size="sm">
                    Latest {recentActivityList.length} events
                  </Badge>
                </Group>
                <Divider mb="md" />

                {recentActivityList.length > 0 ? (
                  <Table.ScrollContainer minWidth={560}>
                    <Table striped highlightOnHover verticalSpacing="xs">
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th>Date & Time</Table.Th>
                          <Table.Th>Event</Table.Th>
                          <Table.Th>Summary</Table.Th>
                          <Table.Th>IP Address</Table.Th>
                        </Table.Tr>
                      </Table.Thead>
                      <Table.Tbody>
                        {recentActivityList.map((evt: any) => {
                          const meta = ACTIVITY_META[evt.action] || { label: evt.action, color: 'gray' };
                          const summaryText =
                            evt.details?.message ||
                            (evt.details?.newEmail
                              ? `Updated login email to ${evt.details.newEmail}`
                              : evt.details?.full_name
                              ? `Saved profile (${evt.details.full_name})`
                              : 'Account event');
                          return (
                            <Table.Tr key={evt.id}>
                              <Table.Td>
                                <Text size="xs" fw={500}>
                                  {formatMetaTimestamp(evt.timestamp)}
                                </Text>
                              </Table.Td>
                              <Table.Td>
                                <Badge color={meta.color} variant="light" size="xs">
                                  {meta.label}
                                </Badge>
                              </Table.Td>
                              <Table.Td>
                                <Text size="xs" c="dimmed">
                                  {summaryText}
                                </Text>
                              </Table.Td>
                              <Table.Td>
                                <Text size="xs" c="dimmed" ff="monospace">
                                  {evt.ip_address || '—'}
                                </Text>
                              </Table.Td>
                            </Table.Tr>
                          );
                        })}
                      </Table.Tbody>
                    </Table>
                  </Table.ScrollContainer>
                ) : (
                  <Text size="xs" c="dimmed">
                    No recent account activity logged yet.
                  </Text>
                )}
              </Paper>
            </Stack>
          </Tabs.Panel>
        </Tabs>
      </div>
    </PageContainer>
  );
};

export default UserProfile;
