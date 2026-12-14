import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setupIsolatedTestDb, teardownIsolatedTestDb, TestFixtureData } from './helpers/testDb.js';
import { startTestServer, TestServerInstance } from './helpers/testServer.js';
import { closeDatabase } from '../src/db/database.js';
import { resolveActivePeriodContext } from '../src/services/timetableService.js';

describe('Yearly School Calendar Override API & Period Context Tests', () => {
  let fixtures: TestFixtureData;
  let server: TestServerInstance;
  let adminToken: string;
  let teacherToken: string;

  let holidayId: number;
  let specialSaturdayId: number;
  let examDayIds: number[] = [];

  before(async () => {
    fixtures = setupIsolatedTestDb();
    process.env.DB_PATH = fixtures.dbPath;
    process.env.NODE_ENV = 'test';
    server = await startTestServer();

    const adminRes = await server.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: fixtures.adminUser.username,
        password: fixtures.adminUser.password
      })
    });
    adminToken = (await adminRes.json()).token;

    const teacherRes = await server.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: fixtures.classTeacher.username,
        password: fixtures.classTeacher.password
      })
    });
    teacherToken = (await teacherRes.json()).token;

    // Configure official 9-period Mon-Fri schedule so resolveActivePeriodContext() is active
    const timetablePayload = {
      periods: [
        { periodNumber: 1, name: 'Period 1', startTime: '07:50', endTime: '08:30' },
        { periodNumber: 2, name: 'Period 2', startTime: '08:30', endTime: '09:10' },
        { periodNumber: 3, name: 'Period 3', startTime: '09:10', endTime: '09:50' },
        { periodNumber: 4, name: 'Period 4', startTime: '09:50', endTime: '10:30' },
        { periodNumber: 5, name: 'Period 5', startTime: '10:50', endTime: '11:30' },
        { periodNumber: 6, name: 'Period 6', startTime: '11:30', endTime: '12:10' },
        { periodNumber: 7, name: 'Period 7', startTime: '12:10', endTime: '12:50' },
        { periodNumber: 8, name: 'Period 8', startTime: '12:50', endTime: '13:30' },
        { periodNumber: 9, name: 'Period 9', startTime: '13:30', endTime: '14:10' }
      ],
      breakAfterPeriod: 4,
      breakStartTime: '10:30',
      breakEndTime: '10:50',
      breakName: 'Interval / Recess',
      schoolDays: [1, 2, 3, 4, 5]
    };

    const ttRes = await server.request('/api/classroom-status/timetable', {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(timetablePayload)
    });
    assert.equal(ttRes.status, 200);
  });

  after(async () => {
    await server.close();
    closeDatabase();
    teardownIsolatedTestDb(fixtures.dbPath);
  });

  it('1. Authenticated staff can read calendar, while non-admins receive 403 on write operations', async () => {
    const getRes = await server.request('/api/admin/settings/calendar?year=2026', {
      headers: { Authorization: `Bearer ${teacherToken}` }
    });
    assert.equal(getRes.status, 200);
    const getData = await getRes.json();
    assert.ok(Array.isArray(getData.overrides));
    assert.ok(getData.counts && typeof getData.counts.total === 'number');

    const postRes = await server.request('/api/admin/settings/calendar', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${teacherToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        start_date: '2026-05-04',
        day_type: 'holiday',
        title: 'Unauthorized Holiday',
        is_school_day: 0
      })
    });
    assert.equal(postRes.status, 403);
  });

  it('2. Admin can create a weekday Holiday and resolveActivePeriodContext returns state=holiday', async () => {
    // 2026-05-04 is a Monday (normally active at 08:45 in Period 2)
    const beforeCtx = resolveActivePeriodContext('2026-05-04', undefined, '08:45');
    assert.equal(beforeCtx.state, 'active');
    assert.equal(beforeCtx.periodNumber, 2);

    const res = await server.request('/api/admin/settings/calendar', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        start_date: '2026-05-04',
        day_type: 'holiday',
        title: 'Vesak Observed Holiday',
        description: 'Public & Bank Holiday',
        is_school_day: 0
      })
    });
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.count, 1);
    assert.equal(data.saved.length, 1);
    holidayId = data.saved[0].id;

    // Verify GET by specific date
    const dateRes = await server.request('/api/admin/settings/calendar/date/2026-05-04', {
      headers: { Authorization: `Bearer ${teacherToken}` }
    });
    assert.equal(dateRes.status, 200);
    const dateData = await dateRes.json();
    assert.equal(dateData.override.title, 'Vesak Observed Holiday');
    assert.equal(dateData.override.is_school_day, 0);

    // Verify timetable period context now reports holiday
    const holidayCtx = resolveActivePeriodContext('2026-05-04', undefined, '08:45');
    assert.equal(holidayCtx.configured, true);
    assert.equal(holidayCtx.state, 'holiday');
    assert.equal(holidayCtx.isBreak, false);
    assert.equal(holidayCtx.calendarOverride?.dayType, 'holiday');
    assert.equal(holidayCtx.calendarOverride?.title, 'Vesak Observed Holiday');
  });

  it('3. Admin can mark a Saturday as a Special School Day using Monday timetable and resolve active periods', async () => {
    // 2026-09-12 is a Saturday (normally weekend)
    const normalSatCtx = resolveActivePeriodContext('2026-09-12', undefined, '08:45');
    assert.equal(normalSatCtx.state, 'weekend');

    const res = await server.request('/api/admin/settings/calendar', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        start_date: '2026-09-12',
        day_type: 'special_school_day',
        title: 'Special Saturday Makeup Classes',
        description: 'Runs Monday periods',
        is_school_day: 1,
        timetable_day_override: 'monday'
      })
    });
    assert.equal(res.status, 201);
    const data = await res.json();
    specialSaturdayId = data.saved[0].id;

    // Resolve Saturday at 08:45 -> active Period 2 under Monday format
    const specialSatCtx = resolveActivePeriodContext('2026-09-12', undefined, '08:45');
    assert.equal(specialSatCtx.configured, true);
    assert.equal(specialSatCtx.state, 'active');
    assert.equal(specialSatCtx.periodNumber, 2);
    assert.equal(specialSatCtx.calendarOverride?.dayType, 'special_school_day');
    assert.equal(specialSatCtx.calendarOverride?.timetableDayOverride, 'monday');
  });

  it('4. Admin can create a multi-day Exam range, filter via GET, update via PUT, and delete via DELETE', async () => {
    // 2026-08-10..2026-08-12 (Mon-Wed)
    const rangeRes = await server.request('/api/admin/settings/calendar', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        start_date: '2026-08-10',
        end_date: '2026-08-12',
        day_type: 'exam_day',
        title: 'Term 2 Examinations',
        description: 'Morning exam sessions',
        is_school_day: 1
      })
    });
    assert.equal(rangeRes.status, 201);
    const rangeData = await rangeRes.json();
    assert.equal(rangeData.count, 3);
    examDayIds = rangeData.saved.map((o: any) => o.id);

    // Filter by dayType=exam_day and month=8
    const listRes = await server.request('/api/admin/settings/calendar?year=2026&dayType=exam_day&month=8', {
      headers: { Authorization: `Bearer ${teacherToken}` }
    });
    assert.equal(listRes.status, 200);
    const listData = await listRes.json();
    assert.equal(listData.overrides.length, 3);
    assert.equal(listData.counts.holiday, 1);
    assert.equal(listData.counts.exam_day, 3);
    assert.equal(listData.counts.special_school_day, 1);

    // Teacher cannot PUT or DELETE
    const teacherPut = await server.request(`/api/admin/settings/calendar/${holidayId}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${teacherToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ title: 'Blocked Update' })
    });
    assert.equal(teacherPut.status, 403);

    const teacherDel = await server.request(`/api/admin/settings/calendar/${holidayId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${teacherToken}` }
    });
    assert.equal(teacherDel.status, 403);

    // Admin updates exam day 1
    const putRes = await server.request(`/api/admin/settings/calendar/${examDayIds[0]}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        day_type: 'exam_day',
        title: 'Term 2 Examinations (Day 1)',
        description: 'Revised schedule',
        is_school_day: 1
      })
    });
    assert.equal(putRes.status, 200);
    const putData = await putRes.json();
    assert.equal(putData.override.title, 'Term 2 Examinations (Day 1)');

    // Admin deletes the Saturday override -> reverts back to weekend
    const delSatRes = await server.request(`/api/admin/settings/calendar/${specialSaturdayId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(delSatRes.status, 200);
    const revertedSatCtx = resolveActivePeriodContext('2026-09-12', undefined, '08:45');
    assert.equal(revertedSatCtx.state, 'weekend');

    // Admin deletes weekday holiday -> reverts back to active Period 2
    const delHolRes = await server.request(`/api/admin/settings/calendar/${holidayId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(delHolRes.status, 200);
    const revertedMonCtx = resolveActivePeriodContext('2026-05-04', undefined, '08:45');
    assert.equal(revertedMonCtx.state, 'active');
    assert.equal(revertedMonCtx.periodNumber, 2);
  });

  it('5. Rejects invalid date formats, reversed ranges, missing titles, and excessive ranges with 400', async () => {
    const badDateRes = await server.request('/api/admin/settings/calendar', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        start_date: '2026-13-45',
        day_type: 'holiday',
        title: 'Invalid Date',
        is_school_day: 0
      })
    });
    assert.equal(badDateRes.status, 400);

    const reversedRangeRes = await server.request('/api/admin/settings/calendar', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        start_date: '2026-06-10',
        end_date: '2026-06-05',
        day_type: 'holiday',
        title: 'Reversed Range',
        is_school_day: 0
      })
    });
    assert.equal(reversedRangeRes.status, 400);

    const missingTitleRes = await server.request('/api/admin/settings/calendar', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        start_date: '2026-06-10',
        day_type: 'holiday',
        title: '   ',
        is_school_day: 0
      })
    });
    assert.equal(missingTitleRes.status, 400);

    const tooLongRangeRes = await server.request('/api/admin/settings/calendar', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        start_date: '2026-01-01',
        end_date: '2026-06-01',
        day_type: 'holiday',
        title: 'Too Long',
        is_school_day: 0
      })
    });
    assert.equal(tooLongRangeRes.status, 400);
  });

  it('6. System backup includes school_calendar_overrides records', async () => {
    const backupRes = await server.request('/api/admin/backup', {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(backupRes.status, 200);
    const payload = await backupRes.json();
    assert.ok(payload.data);
    assert.ok(Array.isArray(payload.data.school_calendar_overrides));
    assert.equal(payload.data.school_calendar_overrides.length, 3); // The 3 exam days created in test 4
  });
});
