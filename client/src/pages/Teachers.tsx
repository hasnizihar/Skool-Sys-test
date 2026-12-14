import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Users,
  UserPlus,
  Upload,
  Search,
  Edit2,
  Shield,
  Layers,
  School,
  RefreshCw,
  UserCheck,
  Eye,
  KeyRound,
  Copy,
  Check,
  AlertTriangle,
  Phone,
  BookOpen,
  History
} from 'lucide-react';
import {
  Modal,
  TextInput,
  PasswordInput,
  Textarea,
  Select,
  MultiSelect,
  Badge,
  Alert,
  Paper,
  Button,
  Stack,
  Group,
  Text,
  ActionIcon,
  Tooltip,
  Divider,
  SimpleGrid
} from '@mantine/core';
import { useForm, isNotEmpty, isEmail } from '@mantine/form';
import { api } from '../api/client';
import { isUserAdmin, isUserSuperAdmin, getRoleDisplayLabel, cleanStaffDisplayName } from '../utils/authUtils';
import { useToast } from '../ui/useToast';
import { ConfirmModal } from '../ui/mantine';
import './teachers.css';

interface StaffProps {
  user: any;
  onNavigate?: (tab: string) => void;
}

export const Teachers: React.FC<StaffProps> = ({ user }) => {
  const { showSuccess, showError } = useToast();
  const isAdmin = isUserAdmin(user);
  const isSuperAdmin = isUserSuperAdmin(user);

  // Data states
  const [staffList, setStaffList] = useState<any[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [sections, setSections] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filter & Search states
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [sectionFilter, setSectionFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Modal states
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showViewModal, setShowViewModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [selectedStaff, setSelectedStaff] = useState<any | null>(null);

  // Assignment states for Add/Edit
  const [addClassIds, setAddClassIds] = useState<string[]>([]);
  const [addSectionIds, setAddSectionIds] = useState<string[]>([]);
  const [editClassIds, setEditClassIds] = useState<string[]>([]);
  const [editSectionIds, setEditSectionIds] = useState<string[]>([]);

  // One-Time Temp Password Modal
  const [tempPasswordModal, setTempPasswordModal] = useState<{
    fullName: string;
    email: string;
    temporaryPassword: string;
  } | null>(null);
  const [copiedTempPass, setCopiedTempPass] = useState(false);
  const [resetTargetStaff, setResetTargetStaff] = useState<any | null>(null);
  const [resetLoading, setResetLoading] = useState(false);

  // Form states powered by @mantine/form
  const addStaffForm = useForm({
    mode: 'uncontrolled',
    initialValues: {
      full_name: '',
      staff_id: '',
      email: '',
      phone_number: '',
      description: '',
      role: 'teacher',
      password: ''
    },
    validate: {
      full_name: isNotEmpty('Full name is required'),
      staff_id: isNotEmpty('Staff ID is required'),
      email: isEmail('Valid email address is required')
    }
  });

  const editStaffForm = useForm({
    mode: 'uncontrolled',
    initialValues: {
      full_name: '',
      staff_id: '',
      email: '',
      phone_number: '',
      description: '',
      role: 'teacher',
      account_status: 'verified'
    },
    validate: {
      full_name: isNotEmpty('Full name is required'),
      staff_id: isNotEmpty('Staff ID is required'),
      email: isEmail('Valid email address is required')
    }
  });

  // CSV Import State
  const [csvFileContent, setCsvFileContent] = useState<string>('');
  const [fileName, setFileName] = useState<string>('');
  const [importPreview, setImportPreview] = useState<any | null>(null);
  const [importing, setImporting] = useState(false);

  // Load Directory & Structure Data
  const loadStaffData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [staffRes, classesRes, sectionsRes] = await Promise.all([
        api.getStaff(),
        api.getClasses().catch(() => ({ classes: [] })),
        api.getSections().catch(() => ({ sections: [] }))
      ]);
      setStaffList(staffRes.staff || staffRes.teachers || []);
      setClasses(classesRes.classes || []);
      setSections(sectionsRes.sections || []);
    } catch (err: any) {
      console.error('Failed to load staff directory:', err);
      setError(err.message || 'Unable to load staff directory.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadStaffData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadStaffData]);

  // Governance helper
  const canEditTargetStaff = (staff: any): boolean => {
    if (!staff || !isAdmin) return false;
    if (staff.role === 'admin' && !isSuperAdmin && Number(staff.id) !== Number(user?.id)) {
      return false;
    }
    return true;
  };

  // Filtered List
  const filteredStaff = useMemo(() => {
    return staffList.filter((s) => {
      if (roleFilter !== 'all' && s.role !== roleFilter) {
        return false;
      }

      if (statusFilter === 'verified' && (s.account_status !== 'verified' || !s.is_active)) {
        return false;
      }
      if (statusFilter === 'suspended' && s.account_status !== 'suspended' && s.is_active) {
        return false;
      }

      if (sectionFilter !== 'all') {
        const sId = Number(sectionFilter);
        const headsSection = (s.assigned_sections || []).some((sec: any) => Number(sec.id) === sId);
        const teachesSectionClass = (s.assigned_classes || []).some((cls: any) => Number(cls.section_id) === sId);
        if (!headsSection && !teachesSectionClass) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesName = (s.full_name || '').toLowerCase().includes(q);
        const matchesStaffId = (s.staff_id || s.username || '').toLowerCase().includes(q);
        const matchesEmail = (s.email || '').toLowerCase().includes(q);
        const matchesPhone = (s.phone_number || '').toLowerCase().includes(q);
        return matchesName || matchesStaffId || matchesEmail || matchesPhone;
      }

      return true;
    });
  }, [staffList, roleFilter, sectionFilter, statusFilter, searchQuery]);

  // KPI Metrics (Verified Active Staff, Administration, Sectional Heads, Teachers)
  const metrics = useMemo(() => {
    const active = staffList.filter((s) => s.account_status === 'verified' && s.is_active).length;
    const adminCount = staffList.filter((s) => s.role === 'admin').length;
    const sectionHeadCount = staffList.filter((s) => s.role === 'section_head').length;
    const teachingCount = staffList.filter((s) => s.role === 'teacher').length;
    return { active, adminCount, sectionHeadCount, teachingCount };
  }, [staffList]);

  // Handle Add Staff Member
  const handleAddStaff = addStaffForm.onSubmit(async (values) => {
    try {
      const payload: any = {
        full_name: values.full_name.trim(),
        staff_id: values.staff_id.trim().toUpperCase(),
        email: values.email.trim().toLowerCase(),
        phone_number: values.phone_number.trim() || undefined,
        description: values.description.trim() || undefined,
        role: values.role,
        password: values.password || undefined,
        classIds: values.role === 'teacher' ? addClassIds.map(Number) : undefined,
        sectionIds: values.role === 'section_head' ? addSectionIds.map(Number) : undefined
      };
      const res = await api.createStaff(payload);
      setShowAddModal(false);
      addStaffForm.reset();
      setAddClassIds([]);
      setAddSectionIds([]);
      await loadStaffData();

      if (res.temporaryPassword) {
        setCopiedTempPass(false);
        setTempPasswordModal({
          fullName: payload.full_name,
          email: payload.email,
          temporaryPassword: res.temporaryPassword
        });
      } else {
        showSuccess(`Staff member "${payload.full_name}" added to directory.`);
      }
    } catch (err: any) {
      showError(err.message || 'Failed to create staff record.');
    }
  });

  // Open View Modal
  const openViewModal = (staff: any) => {
    setSelectedStaff(staff);
    setShowViewModal(true);
  };

  // Open Edit Modal
  const openEditModal = (staff: any) => {
    setSelectedStaff(staff);
    editStaffForm.setValues({
      full_name: staff.full_name || '',
      staff_id: staff.staff_id || (staff.username || '').toUpperCase(),
      email: staff.email || '',
      phone_number: staff.phone_number || '',
      description: staff.description || '',
      role: staff.role || 'teacher',
      account_status: staff.account_status || (staff.is_active ? 'verified' : 'suspended')
    });
    setEditClassIds((staff.assigned_classes || []).map((c: any) => String(c.id)));
    setEditSectionIds((staff.assigned_sections || []).map((s: any) => String(s.id)));
    setShowEditModal(true);
  };

  // Handle Edit Staff Member + Dynamic Assignments
  const handleEditStaff = editStaffForm.onSubmit(async (values) => {
    if (!selectedStaff) return;
    try {
      const payload: any = {
        full_name: values.full_name.trim(),
        staff_id: values.staff_id.trim().toUpperCase(),
        email: values.email.trim().toLowerCase(),
        phone_number: values.phone_number.trim() || null,
        description: values.description.trim() || null,
        role: values.role,
        account_status: values.account_status
      };

      // Sync classIds & sectionIds according to role while preserving existing subject allocations
      if (values.role === 'teacher') {
        payload.classIds = editClassIds.map(Number);
        if ((selectedStaff.assigned_sections || []).length > 0) {
          payload.sectionIds = [];
        }
      } else if (values.role === 'section_head') {
        payload.sectionIds = editSectionIds.map(Number);
        payload.classIds = editClassIds.map(Number);
      }

      await api.updateStaff(selectedStaff.id, payload);
      showSuccess(`Staff profile and assignments for "${payload.full_name}" updated.`);
      setShowEditModal(false);
      setSelectedStaff(null);
      await loadStaffData();
    } catch (err: any) {
      showError(err.message || 'Failed to update staff record.');
    }
  });

  // Trigger One-Time Temp Password Reset
  const handleResetStaffPassword = (staff: any) => {
    setResetTargetStaff(staff);
  };

  const confirmResetStaffPassword = async () => {
    if (!resetTargetStaff) return;
    const displayName = cleanStaffDisplayName(resetTargetStaff.full_name);
    try {
      setResetLoading(true);
      const res = await api.resetStaffPassword(resetTargetStaff.id);
      setCopiedTempPass(false);
      setTempPasswordModal({
        fullName: displayName,
        email: resetTargetStaff.email,
        temporaryPassword: res.temporaryPassword
      });
      setResetTargetStaff(null);
    } catch (err: any) {
      showError(err.message || 'Failed to issue temporary password.');
    } finally {
      setResetLoading(false);
    }
  };

  const handleCopyTempPassword = async () => {
    if (!tempPasswordModal) return;
    try {
      await navigator.clipboard.writeText(tempPasswordModal.temporaryPassword);
      setCopiedTempPass(true);
      showSuccess('Temporary password copied to clipboard.');
    } catch {
      showError('Copy failed — please select and copy manually.');
    }
  };

  // Handle CSV File Selection
  const handleCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = async (evt) => {
      const text = evt.target?.result as string;
      setCsvFileContent(text);
      try {
        const preview = await api.importStaffCsv({ csvData: text, mode: 'preview' });
        setImportPreview(preview);
      } catch (err: any) {
        showError(err.message || 'Failed to parse CSV preview.');
      }
    };
    reader.readAsText(file);
  };

  const handleCommitImport = async () => {
    if (!csvFileContent) return;
    try {
      setImporting(true);
      const res = await api.importStaffCsv({ csvData: csvFileContent, mode: 'commit' });
      showSuccess(res.message || `Imported ${res.importedCount} staff member(s) for verification.`);
      setShowImportModal(false);
      setCsvFileContent('');
      setFileName('');
      setImportPreview(null);
      loadStaffData();
    } catch (err: any) {
      showError(err.message || 'Failed to import CSV staff.');
    } finally {
      setImporting(false);
    }
  };

  const watchedAddRole = addStaffForm.useWatchValue('role');
  const watchedEditRole = editStaffForm.useWatchValue('role');

  if (error) {
    return (
      <div className="teachers-page">
        <div className="teachers-error-card">
          <p>{error}</p>
          <button onClick={loadStaffData} className="btn btn-primary btn-sm">
            Retry Loading Directory
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="teachers-page">
      {/* Header */}
      <header className="teachers-header">
        <div>
          <h1 className="teachers-title">Central Staff Directory</h1>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Single source of truth for verified school staff profiles, roles, and class or section assignments.
          </p>
        </div>

        {isAdmin && (
          <div className="teachers-header-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowImportModal(true)}
            >
              <Upload size={16} />
              Import Staff CSV
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setAddClassIds([]);
                setAddSectionIds([]);
                setShowAddModal(true);
              }}
            >
              <UserPlus size={16} />
              Add Verified Staff
            </button>
          </div>
        )}
      </header>

      {/* KPI Cards Bar */}
      <div className="teachers-kpi-grid">
        <div className="teachers-kpi-card">
          <div className="teachers-kpi-icon blue">
            <UserCheck size={22} />
          </div>
          <div className="teachers-kpi-info">
            <span className="teachers-kpi-value">{metrics.active}</span>
            <span className="teachers-kpi-label">Active Staff</span>
          </div>
        </div>

        <div className="teachers-kpi-card">
          <div className="teachers-kpi-icon purple">
            <Shield size={22} />
          </div>
          <div className="teachers-kpi-info">
            <span className="teachers-kpi-value">{metrics.adminCount}</span>
            <span className="teachers-kpi-label">Administration</span>
          </div>
        </div>

        <div className="teachers-kpi-card">
          <div className="teachers-kpi-icon green">
            <Layers size={22} />
          </div>
          <div className="teachers-kpi-info">
            <span className="teachers-kpi-value">{metrics.sectionHeadCount}</span>
            <span className="teachers-kpi-label">Sectional Heads</span>
          </div>
        </div>

        <div className="teachers-kpi-card">
          <div className="teachers-kpi-icon amber">
            <School size={22} />
          </div>
          <div className="teachers-kpi-info">
            <span className="teachers-kpi-value">{metrics.teachingCount}</span>
            <span className="teachers-kpi-label">Teachers</span>
          </div>
        </div>
      </div>

      {/* Controls Bar: Search, Role Pills, Section & Status Filters */}
      <div className="teachers-controls" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
        <div className="teachers-search-wrapper" style={{ flex: '1 1 260px' }}>
          <Search size={16} className="teachers-search-icon" />
          <input
            type="text"
            className="teachers-search-input"
            placeholder="Search by full name, Staff ID, email, or phone..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <Select
          size="xs"
          w={190}
          value={sectionFilter}
          onChange={(val) => setSectionFilter(val || 'all')}
          data={[
            { value: 'all', label: 'All Sections' },
            ...sections.map((s) => ({ value: String(s.id), label: s.name }))
          ]}
          aria-label="Filter by assigned section"
        />

        <Select
          size="xs"
          w={150}
          value={statusFilter}
          onChange={(val) => setStatusFilter(val || 'all')}
          data={[
            { value: 'all', label: 'All Statuses' },
            { value: 'verified', label: 'Verified Active' },
            { value: 'suspended', label: 'Suspended' }
          ]}
          aria-label="Filter by account status"
        />

        <div className="teachers-filter-tabs">
          <button
            type="button"
            className={`teachers-filter-pill ${roleFilter === 'all' ? 'active' : ''}`}
            onClick={() => setRoleFilter('all')}
          >
            All Staff
          </button>
          <button
            type="button"
            className={`teachers-filter-pill ${roleFilter === 'admin' ? 'active' : ''}`}
            onClick={() => setRoleFilter('admin')}
          >
            Administration
          </button>
          <button
            type="button"
            className={`teachers-filter-pill ${roleFilter === 'section_head' ? 'active' : ''}`}
            onClick={() => setRoleFilter('section_head')}
          >
            Sectional Heads
          </button>
          <button
            type="button"
            className={`teachers-filter-pill ${roleFilter === 'teacher' ? 'active' : ''}`}
            onClick={() => setRoleFilter('teacher')}
          >
            Teachers
          </button>
        </div>
      </div>

      {/* Directory Table */}
      <div className="teachers-table-card">
        {loading ? (
          <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>
            <RefreshCw size={24} className="spin" style={{ marginBottom: '0.5rem' }} />
            <p>Loading verified staff records...</p>
          </div>
        ) : filteredStaff.length === 0 ? (
          <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>
            <Users size={36} style={{ marginBottom: '0.75rem', opacity: 0.5 }} />
            <p style={{ fontWeight: 600 }}>No verified staff members match your filters.</p>
            <p style={{ fontSize: '0.8125rem' }}>
              Newly registered staff appear here automatically after verification in User Role Management.
            </p>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="teachers-table">
              <thead>
                <tr>
                  <th>Staff Member</th>
                  <th>Staff ID & Contact</th>
                  <th>Role</th>
                  <th>Assigned Access</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredStaff.map((staff) => {
                  const isSuspended = staff.account_status === 'suspended' || !staff.is_active;
                  const canManage = canEditTargetStaff(staff);
                  const displayName = cleanStaffDisplayName(staff.full_name);
                  const assignedSections = staff.assigned_sections || [];
                  const assignedClasses = staff.assigned_classes || [];
                  const assignedSubjects = staff.assigned_subjects || [];
                  const visibleClasses = assignedClasses.slice(0, 5);
                  const hiddenClasses = assignedClasses.slice(5);

                  return (
                    <tr key={staff.id}>
                      <td>
                        <div className="teacher-profile-cell">
                          <div className="teacher-name-box">
                            <span className="teacher-full-name">{displayName}</span>
                            <span className="teacher-username-tag">{staff.email}</span>
                            {staff.description && (
                              <Text size="xs" c="dimmed" lineClamp={1} style={{ maxWidth: 280 }}>
                                {staff.description}
                              </Text>
                            )}
                          </div>
                        </div>
                      </td>

                      <td>
                        <Stack gap={2}>
                          <div>
                            <code>{staff.staff_id || (staff.username || '').toUpperCase()}</code>
                          </div>
                          {staff.phone_number && (
                            <Text size="xs" c="dimmed" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                              <Phone size={11} /> {staff.phone_number}
                            </Text>
                          )}
                        </Stack>
                      </td>

                      <td>
                        {staff.role === 'admin' ? (
                          <span className="role-badge admin">
                            <Shield size={12} aria-hidden="true" />
                            Admin
                          </span>
                        ) : staff.role === 'section_head' ? (
                          <span className="role-badge section_head">
                            <Layers size={12} aria-hidden="true" />
                            Sectional Head
                          </span>
                        ) : (
                          <span className="role-badge class_teacher">
                            <School size={12} aria-hidden="true" />
                            Teacher
                          </span>
                        )}
                      </td>

                      <td>
                        <Group gap={4} wrap="wrap" style={{ minWidth: 220, maxWidth: 340 }}>
                          {assignedSections.map((sec: any) => (
                            <Badge key={`sec-${sec.id}`} size="xs" color="teal" variant="light">
                              {sec.name}
                            </Badge>
                          ))}
                          {visibleClasses.map((cls: any) => (
                            <Badge key={`cls-${cls.id}`} size="xs" color="blue" variant="light">
                              {cls.name}
                            </Badge>
                          ))}
                          {hiddenClasses.length > 0 && (
                            <Tooltip
                              label={hiddenClasses.map((c: any) => c.name).join(', ')}
                              multiline
                              maw={240}
                            >
                              <Badge size="xs" color="blue" variant="outline" style={{ cursor: 'default' }}>
                                +{hiddenClasses.length} more
                              </Badge>
                            </Tooltip>
                          )}
                          {assignedSubjects.length > 0 && (
                            <Tooltip
                              label={assignedSubjects
                                .map((sub: any) => `${sub.class_name}: ${sub.subject_name}`)
                                .join(' • ')}
                              multiline
                              maw={280}
                            >
                              <Badge size="xs" color="gray" variant="outline" style={{ cursor: 'default' }}>
                                +{assignedSubjects.length} Subject{assignedSubjects.length === 1 ? '' : 's'}
                              </Badge>
                            </Tooltip>
                          )}
                          {assignedSections.length === 0 &&
                            assignedClasses.length === 0 &&
                            assignedSubjects.length === 0 && (
                              <Text size="xs" c="dimmed" fs="italic">
                                {staff.role === 'admin' ? 'School-wide Access' : 'No access assigned'}
                              </Text>
                            )}
                        </Group>
                      </td>

                      <td>
                        <span className={`status-badge ${!isSuspended ? 'active' : 'inactive'}`}>
                          <span
                            style={{
                              width: 6,
                              height: 6,
                              borderRadius: '50%',
                              background: !isSuspended ? '#10b981' : '#ef4444'
                            }}
                          />
                          {!isSuspended ? 'Verified' : 'Suspended'}
                        </span>
                      </td>

                      <td style={{ textAlign: 'right' }}>
                        <Group gap={6} justify="flex-end" wrap="nowrap">
                          <Tooltip label="View Full Profile & Assignment History">
                            <ActionIcon variant="subtle" color="gray" onClick={() => openViewModal(staff)}>
                              <Eye size={16} />
                            </ActionIcon>
                          </Tooltip>
                          {isAdmin && (
                            <>
                              <Tooltip label={canManage ? 'Edit Staff Info & Assignments' : 'Super Admin required to modify another Admin'}>
                                <ActionIcon
                                  variant="subtle"
                                  color="blue"
                                  disabled={!canManage}
                                  onClick={() => openEditModal(staff)}
                                >
                                  <Edit2 size={15} />
                                </ActionIcon>
                              </Tooltip>
                              <Tooltip label={canManage ? 'Issue One-Time Temporary Password' : 'Super Admin required'}>
                                <ActionIcon
                                  variant="subtle"
                                  color="amber"
                                  disabled={!canManage}
                                  onClick={() => handleResetStaffPassword(staff)}
                                >
                                  <KeyRound size={15} />
                                </ActionIcon>
                              </Tooltip>
                            </>
                          )}
                        </Group>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL 1: VIEW COMPLETE STAFF PROFILE */}
      <Modal
        opened={showViewModal && !!selectedStaff}
        onClose={() => setShowViewModal(false)}
        title={<Text fw={700}>Staff Profile & Access Record</Text>}
        size="lg"
        centered
      >
        {selectedStaff && (
          <Stack gap="md">
            <Paper withBorder p="md" radius="md">
              <Group justify="space-between" align="flex-start">
                <div>
                  <Text fw={700} size="lg">{cleanStaffDisplayName(selectedStaff.full_name)}</Text>
                  <Text size="sm" c="dimmed">{selectedStaff.email}</Text>
                </div>
                <Group gap="xs">
                  <Badge color={selectedStaff.role === 'admin' ? 'indigo' : selectedStaff.role === 'section_head' ? 'teal' : 'blue'}>
                    {getRoleDisplayLabel(selectedStaff.role)}
                  </Badge>
                  <Badge color={selectedStaff.account_status === 'verified' && selectedStaff.is_active ? 'green' : 'red'} variant="dot">
                    {selectedStaff.account_status === 'verified' && selectedStaff.is_active ? 'Verified' : 'Suspended'}
                  </Badge>
                </Group>
              </Group>

              <Divider my="sm" />

              <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
                <div>
                  <Text size="xs" c="dimmed">Staff ID</Text>
                  <Text size="sm" fw={600}>{selectedStaff.staff_id || selectedStaff.username}</Text>
                </div>
                <div>
                  <Text size="xs" c="dimmed">Phone Number</Text>
                  <Text size="sm">{selectedStaff.phone_number || '—'}</Text>
                </div>
                <div>
                  <Text size="xs" c="dimmed">Designation</Text>
                  <Text size="sm">{selectedStaff.designation || '—'}</Text>
                </div>
                <div>
                  <Text size="xs" c="dimmed">Qualifications</Text>
                  <Text size="sm">{selectedStaff.qualifications || '—'}</Text>
                </div>
                <div>
                  <Text size="xs" c="dimmed">Joined School</Text>
                  <Text size="sm">{selectedStaff.joined_date || '—'}</Text>
                </div>
                <div>
                  <Text size="xs" c="dimmed">Date of Birth</Text>
                  <Text size="sm">{selectedStaff.date_of_birth || '—'}</Text>
                </div>
                <div>
                  <Text size="xs" c="dimmed">Account Created</Text>
                  <Text size="sm">{selectedStaff.created_at ? new Date(selectedStaff.created_at).toLocaleString() : '—'}</Text>
                </div>
                <div>
                  <Text size="xs" c="dimmed">Last Login</Text>
                  <Text size="sm">{selectedStaff.last_login_at ? new Date(selectedStaff.last_login_at).toLocaleString() : 'Never'}</Text>
                </div>
                <div>
                  <Text size="xs" c="dimmed">Password Changed</Text>
                  <Text size="sm">{selectedStaff.password_changed_at ? new Date(selectedStaff.password_changed_at).toLocaleString() : 'Initial'}</Text>
                </div>
                <div>
                  <Text size="xs" c="dimmed">Email Updated</Text>
                  <Text size="sm">{selectedStaff.email_updated_at ? new Date(selectedStaff.email_updated_at).toLocaleString() : 'Unchanged'}</Text>
                </div>
                <div>
                  <Text size="xs" c="dimmed">Profile Updated</Text>
                  <Text size="sm">{selectedStaff.profile_updated_at ? new Date(selectedStaff.profile_updated_at).toLocaleString() : '—'}</Text>
                </div>
                <div>
                  <Text size="xs" c="dimmed">Emergency Contact</Text>
                  <Text size="sm">
                    {selectedStaff.emergency_contact_name || selectedStaff.emergency_contact_phone
                      ? `${selectedStaff.emergency_contact_name || 'Contact'} (${selectedStaff.emergency_contact_phone || '—'})`
                      : '—'}
                  </Text>
                </div>
              </SimpleGrid>

              {selectedStaff.address && (
                <div style={{ marginTop: 12 }}>
                  <Text size="xs" c="dimmed">Residential Address</Text>
                  <Text size="sm">{selectedStaff.address}</Text>
                </div>
              )}

              {selectedStaff.description && (
                <div style={{ marginTop: 12 }}>
                  <Text size="xs" c="dimmed">Description / Responsibilities</Text>
                  <Text size="sm">{selectedStaff.description}</Text>
                </div>
              )}
            </Paper>

            <Paper withBorder p="md" radius="md">
              <Text size="sm" fw={700} mb="xs">Assigned School Access</Text>
              {(selectedStaff.assigned_sections || []).length > 0 && (
                <div style={{ marginBottom: 8 }}>
                  <Text size="xs" c="dimmed" mb={4}>Assigned Sections</Text>
                  <Group gap={6}>
                    {selectedStaff.assigned_sections.map((sec: any) => (
                      <Badge key={sec.id} color="teal" variant="light">{sec.name}</Badge>
                    ))}
                  </Group>
                </div>
              )}
              {(selectedStaff.assigned_classes || []).length > 0 && (
                <div style={{ marginBottom: 8 }}>
                  <Text size="xs" c="dimmed" mb={4}>Assigned Classes</Text>
                  <Group gap={6}>
                    {selectedStaff.assigned_classes.map((cls: any) => (
                      <Badge key={cls.id} color="blue" variant="light">
                        {cls.name}{cls.is_primary_class_teacher ? ' (Primary)' : ''}
                      </Badge>
                    ))}
                  </Group>
                </div>
              )}
              {(selectedStaff.assigned_subjects || []).length > 0 && (
                <div>
                  <Text size="xs" c="dimmed" mb={4}>Subject Allocations (Preserved)</Text>
                  <Group gap={6}>
                    {selectedStaff.assigned_subjects.map((sub: any) => (
                      <Badge key={sub.assignment_id} color="gray" variant="outline" leftSection={<BookOpen size={11} />}>
                        {sub.class_name}: {sub.subject_name}
                      </Badge>
                    ))}
                  </Group>
                </div>
              )}
              {(selectedStaff.assigned_sections || []).length === 0 &&
                (selectedStaff.assigned_classes || []).length === 0 &&
                (selectedStaff.assigned_subjects || []).length === 0 && (
                  <Text size="xs" c="dimmed">No specific class or section allocations.</Text>
                )}
            </Paper>

            {(selectedStaff.assignment_history || []).length > 0 && (
              <Paper withBorder p="md" radius="md">
                <Group gap={6} mb="xs">
                  <History size={15} />
                  <Text size="sm" fw={700}>Assignment History</Text>
                </Group>
                <Stack gap={6} mah={160} style={{ overflowY: 'auto' }}>
                  {selectedStaff.assignment_history.map((h: any) => (
                    <Group key={h.id} justify="space-between" fz="xs">
                      <Text size="xs">
                        <strong>{h.action.replace('_', ' ')}</strong>: {h.target_label}
                        {h.changed_by_name ? ` (by ${h.changed_by_name})` : ''}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {h.created_at ? new Date(h.created_at).toLocaleDateString() : ''}
                      </Text>
                    </Group>
                  ))}
                </Stack>
              </Paper>
            )}

            <Group justify="flex-end">
              <Button variant="default" onClick={() => setShowViewModal(false)}>Close</Button>
              {canEditTargetStaff(selectedStaff) && (
                <Button
                  color="refinedBlue"
                  leftSection={<Edit2 size={14} />}
                  onClick={() => {
                    const target = selectedStaff;
                    setShowViewModal(false);
                    openEditModal(target);
                  }}
                >
                  Edit Profile & Access
                </Button>
              )}
            </Group>
          </Stack>
        )}
      </Modal>

      {/* MODAL 2: ADD VERIFIED STAFF MEMBER */}
      <Modal
        opened={showAddModal}
        onClose={() => setShowAddModal(false)}
        title={
          <Group gap="xs">
            <UserPlus size={18} color="var(--primary, #2563eb)" />
            <Text fw={650} size="md">Add Verified Staff Member</Text>
          </Group>
        }
        size="lg"
        radius="md"
        centered
      >
        <form onSubmit={handleAddStaff}>
          <Stack gap="sm">
            <Group grow>
              <TextInput
                label="Full Name"
                required
                placeholder="e.g. M. I. Mohamed Rifas"
                key={addStaffForm.key('full_name')}
                {...addStaffForm.getInputProps('full_name')}
              />
              <TextInput
                label="Staff ID"
                required
                placeholder="e.g. STF-104"
                key={addStaffForm.key('staff_id')}
                {...addStaffForm.getInputProps('staff_id')}
              />
            </Group>

            <Group grow>
              <TextInput
                label="Login Email Address"
                required
                type="email"
                placeholder="e.g. rifas@kcc.lk"
                key={addStaffForm.key('email')}
                {...addStaffForm.getInputProps('email')}
              />
              <TextInput
                label="Phone Number"
                placeholder="+94 77 000 0000"
                key={addStaffForm.key('phone_number')}
                {...addStaffForm.getInputProps('phone_number')}
              />
            </Group>

            <Select
              label="System Role"
              required
              data={[
                { value: 'teacher', label: 'Teacher' },
                { value: 'section_head', label: 'Sectional Head' },
                ...(isSuperAdmin ? [{ value: 'admin', label: 'Admin (Principal)' }] : [])
              ]}
              key={addStaffForm.key('role')}
              {...addStaffForm.getInputProps('role')}
            />

            {watchedAddRole === 'teacher' && (
              <MultiSelect
                label="Assign Classes"
                placeholder="Select classes..."
                searchable
                value={addClassIds}
                onChange={setAddClassIds}
                data={classes.map((c) => ({
                  value: String(c.id),
                  label: `${c.name} (Grade ${c.grade})`
                }))}
              />
            )}

            {watchedAddRole === 'section_head' && (
              <MultiSelect
                label="Assign School Sections"
                placeholder="Select school sections..."
                searchable
                value={addSectionIds}
                onChange={setAddSectionIds}
                data={sections.map((s) => ({
                  value: String(s.id),
                  label: s.name
                }))}
              />
            )}

            <Textarea
              label="Description / Responsibilities"
              placeholder="Role responsibilities or teaching notes..."
              minRows={2}
              key={addStaffForm.key('description')}
              {...addStaffForm.getInputProps('description')}
            />

            <PasswordInput
              label="Initial Password (Leave blank to generate one-time temporary password)"
              placeholder="Leave blank to auto-generate secure temporary password"
              key={addStaffForm.key('password')}
              {...addStaffForm.getInputProps('password')}
            />

            <Group justify="flex-end" gap="sm" mt="md">
              <Button variant="default" onClick={() => setShowAddModal(false)}>
                Cancel
              </Button>
              <Button type="submit" color="refinedBlue" loading={addStaffForm.submitting}>
                Save Verified Staff
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>

      {/* MODAL 3: EDIT STAFF RECORD & DYNAMIC ACCESS */}
      <Modal
        opened={showEditModal && !!selectedStaff}
        onClose={() => setShowEditModal(false)}
        title={
          <Group gap="xs">
            <Edit2 size={18} color="var(--primary, #2563eb)" />
            <Text fw={650} size="md">Edit Staff Information & Assignments</Text>
          </Group>
        }
        size="lg"
        radius="md"
        centered
      >
        <form onSubmit={handleEditStaff}>
          <Stack gap="sm">
            <Group grow>
              <TextInput
                label="Full Name"
                required
                key={editStaffForm.key('full_name')}
                {...editStaffForm.getInputProps('full_name')}
              />
              <TextInput
                label="Staff ID"
                required
                key={editStaffForm.key('staff_id')}
                {...editStaffForm.getInputProps('staff_id')}
              />
            </Group>

            <Group grow>
              <TextInput
                label="Login Email Address"
                required
                type="email"
                key={editStaffForm.key('email')}
                {...editStaffForm.getInputProps('email')}
              />
              <TextInput
                label="Phone Number"
                key={editStaffForm.key('phone_number')}
                {...editStaffForm.getInputProps('phone_number')}
              />
            </Group>

            <Group grow>
              <Select
                label="System Role"
                required
                disabled={selectedStaff?.id === user?.id || (selectedStaff?.role === 'admin' && !isSuperAdmin)}
                data={[
                  { value: 'teacher', label: 'Teacher' },
                  { value: 'section_head', label: 'Sectional Head' },
                  ...(isSuperAdmin || selectedStaff?.role === 'admin'
                    ? [{ value: 'admin', label: 'Admin (Principal)' }]
                    : [])
                ]}
                key={editStaffForm.key('role')}
                {...editStaffForm.getInputProps('role')}
              />

              <Select
                label="Account Status"
                required
                disabled={selectedStaff?.id === user?.id || (selectedStaff?.role === 'admin' && !isSuperAdmin)}
                data={[
                  { value: 'verified', label: 'Verified (Active)' },
                  { value: 'suspended', label: 'Suspended (Blocked)' }
                ]}
                key={editStaffForm.key('account_status')}
                {...editStaffForm.getInputProps('account_status')}
              />
            </Group>

            {watchedEditRole === 'teacher' && (
              <MultiSelect
                label="Assigned Classes (One or multiple)"
                description="Changes automatically sync with the Class Directory"
                placeholder="Select classes..."
                searchable
                value={editClassIds}
                onChange={setEditClassIds}
                data={classes.map((c) => ({
                  value: String(c.id),
                  label: `${c.name} — Grade ${c.grade}${c.section_name ? ` (${c.section_name})` : ''}`
                }))}
              />
            )}

            {watchedEditRole === 'section_head' && (
              <>
                <MultiSelect
                  label="Assigned School Sections (One or multiple)"
                  description="Sectional Head monitoring access"
                  placeholder="Select sections..."
                  searchable
                  value={editSectionIds}
                  onChange={setEditSectionIds}
                  data={sections.map((s) => ({
                    value: String(s.id),
                    label: s.name
                  }))}
                />
                <MultiSelect
                  label="Additional Homeroom Classes (Optional)"
                  description="Preserve homeroom responsibilities if this Sectional Head also teaches classes"
                  placeholder="Optional homeroom classes..."
                  searchable
                  value={editClassIds}
                  onChange={setEditClassIds}
                  data={classes.map((c) => ({
                    value: String(c.id),
                    label: `${c.name} — Grade ${c.grade}`
                  }))}
                />
              </>
            )}

            <Textarea
              label="Description / Responsibilities"
              minRows={2}
              key={editStaffForm.key('description')}
              {...editStaffForm.getInputProps('description')}
            />

            <Group justify="space-between" mt="md">
              <Button
                type="button"
                variant="light"
                color="amber"
                leftSection={<KeyRound size={14} />}
                onClick={() => selectedStaff && handleResetStaffPassword(selectedStaff)}
              >
                Reset Temp Password
              </Button>
              <Group gap="sm">
                <Button variant="default" onClick={() => setShowEditModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" color="refinedBlue" loading={editStaffForm.submitting}>
                  Save Changes
                </Button>
              </Group>
            </Group>
          </Stack>
        </form>
      </Modal>

      {/* MODAL 4: ONE-TIME TEMPORARY PASSWORD */}
      <Modal
        opened={Boolean(tempPasswordModal)}
        onClose={() => setTempPasswordModal(null)}
        title={
          <Group gap="xs">
            <KeyRound size={18} color="#1e40af" />
            <Text fw={700}>One-Time Temporary Password</Text>
          </Group>
        }
        size="md"
        centered
      >
        {tempPasswordModal && (
          <Stack gap="md">
            <Alert icon={<AlertTriangle size={16} />} color="amber" variant="light">
              <Text size="xs">
                This temporary credential is displayed <strong>only once</strong> and is not stored in plaintext. Share it securely with <strong>{tempPasswordModal.fullName}</strong> ({tempPasswordModal.email}). They will be forced to set a new password upon next sign-in.
              </Text>
            </Alert>
            <Paper withBorder p="md" radius="md" bg="var(--mantine-color-gray-0)">
              <Group justify="space-between" align="center">
                <code style={{ fontSize: '1.15rem', fontWeight: 700, letterSpacing: '0.06em' }}>
                  {tempPasswordModal.temporaryPassword}
                </code>
                <Button
                  size="xs"
                  variant={copiedTempPass ? 'filled' : 'light'}
                  color={copiedTempPass ? 'statusGreen' : 'refinedBlue'}
                  leftSection={copiedTempPass ? <Check size={14} /> : <Copy size={14} />}
                  onClick={handleCopyTempPassword}
                >
                  {copiedTempPass ? 'Copied' : 'Copy'}
                </Button>
              </Group>
            </Paper>
            <Group justify="flex-end">
              <Button onClick={() => setTempPasswordModal(null)} color="refinedBlue">
                Done
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>

      {/* MODAL 5: BULK CSV IMPORT */}
      {showImportModal && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 640 }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Upload size={18} color="var(--primary)" />
                <h2 className="modal-title">Bulk Staff Import & Onboarding</h2>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-icon"
                onClick={() => setShowImportModal(false)}
              >
                &times;
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                  Upload a CSV file containing staff metadata. Imported staff enter Pending Verification for access assignment.
                </p>
                <a
                  href="/api/admin/staff/template"
                  download="kcc_staff_template.csv"
                  className="btn btn-secondary btn-sm"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  Download CSV Template
                </a>
              </div>

              <div
                style={{
                  border: '2px dashed var(--border-color)',
                  borderRadius: 8,
                  padding: '2rem 1rem',
                  textAlign: 'center',
                  background: 'var(--bg-card)'
                }}
              >
                <input
                  type="file"
                  id="staffCsvUpload"
                  accept=".csv"
                  style={{ display: 'none' }}
                  onChange={handleCsvFile}
                />
                <label
                  htmlFor="staffCsvUpload"
                  style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}
                >
                  <Upload size={28} color="var(--primary)" />
                  <span style={{ fontSize: '0.875rem', fontWeight: 600 }}>
                    {fileName ? fileName : 'Choose CSV file to upload'}
                  </span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    Columns: full_name, staff_id, email, phone_number, role, description
                  </span>
                </label>
              </div>

              {importPreview && (
                <div style={{ marginTop: '0.5rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                    <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>Validation Preview</span>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      Total: {importPreview.totalRows} &bull; Valid: {importPreview.validCount} &bull; Duplicates: {importPreview.duplicateCount} &bull; Invalid: {importPreview.invalidCount}
                    </span>
                  </div>

                  <div style={{ maxHeight: 200, overflowY: 'auto', border: '1px solid var(--border-color)', borderRadius: 6 }}>
                    <table className="teachers-table" style={{ fontSize: '0.8rem' }}>
                      <thead>
                        <tr>
                          <th>Row</th>
                          <th>Full Name</th>
                          <th>Staff ID</th>
                          <th>Email</th>
                          <th>Role</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {importPreview.preview?.map((row: any, idx: number) => (
                          <tr key={idx}>
                            <td>{row.rowNumber}</td>
                            <td>{row.full_name}</td>
                            <td><code>{row.staff_id}</code></td>
                            <td>{row.email}</td>
                            <td>{row.role}</td>
                            <td>
                              {row.status === 'valid' ? (
                                <span style={{ color: '#059669', fontWeight: 600 }}>Valid</span>
                              ) : (
                                <span style={{ color: '#dc2626', fontWeight: 600 }} title={row.error}>
                                  {row.error || row.status}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowImportModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!importPreview || importPreview.validCount === 0 || importing}
                onClick={handleCommitImport}
              >
                {importing ? 'Importing...' : `Import ${importPreview?.validCount || 0} Staff`}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        opened={Boolean(resetTargetStaff)}
        onClose={() => setResetTargetStaff(null)}
        onConfirm={confirmResetStaffPassword}
        title="Generate Temporary Password"
        message={
          resetTargetStaff
            ? `Generate a one-time temporary password for "${cleanStaffDisplayName(resetTargetStaff.full_name)}" (${resetTargetStaff.email})? Their active sessions will be invalidated immediately and they must change it on next login.`
            : ''
        }
        confirmLabel="Generate Password"
        confirmColor="statusAmber"
        loading={resetLoading}
        icon={<KeyRound size={18} color="#d97706" />}
      />
    </div>
  );
};

export const StaffDirectory = Teachers;
