<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\MoodleCourseService as MoodleCourses;
use App\Services\MoodleEnrolmentService as MoodleEnrolments;
use App\Services\MoodleIntegrationService as Moodle;
use App\Services\MoodleProgressService as MoodleProgress;
use App\Services\MoodleReportingService as MoodleReporting;
use App\Services\MoodleStatusService as MoodleStatus;

/**
 * Moodle integration foundation (/api/lms/moodle*, Stage L1). Every route is Super Admin only (auth:super_admin, plus
 * csrf on changes). Moodle tokens are write-only: responses carry whether one is stored and its last 4 characters.
 */
final class MoodleController
{
    public function show(Request $request): void
    {
        ApiResponse::success(Moodle::publicView(), 'Moodle integration retrieved successfully.');
    }

    public function saveConnection(Request $request): void
    {
        ApiResponse::success(Moodle::saveConnection($request), 'Moodle connection saved.');
    }

    public function test(Request $request): void
    {
        $r = Moodle::testConnection($request);
        ApiResponse::success($r, $r['ok'] ? 'Connected to Moodle.' : 'The Moodle connection test did not pass.');
    }

    public function saveCapability(Request $request): void
    {
        ApiResponse::success(Moodle::saveCapability($request, (string) $request->params['capability']), 'Moodle capability saved.');
    }

    public function testCapability(Request $request): void
    {
        $r = Moodle::testCapability($request, (string) $request->params['capability']);
        ApiResponse::success($r, $r['ok'] ? 'Capability test passed.' : 'The capability test did not pass.');
    }

    // Stage L3 — Moodle Analytics (read-only aggregate reporting). Super Admin only, like every route above.

    public function reporting(Request $request): void
    {
        ApiResponse::success(MoodleReporting::view(), 'Moodle reporting retrieved successfully.');
    }

    public function saveReporting(Request $request): void
    {
        ApiResponse::success(MoodleReporting::saveReports($request), 'Moodle reporting reports saved.');
    }

    public function syncReporting(Request $request): void
    {
        $r = MoodleReporting::sync($request);
        ApiResponse::success($r, $r['ok'] ? 'Moodle reporting synchronised.' : ($r['started'] ? 'The Moodle sync did not succeed.' : 'The Moodle sync was not started.'));
    }

    // Stage L4 — Moodle courses: catalogue, mapping, read-only enrolment inspection. Super Admin only, like every
    // route above; nothing here enrols, unenrols or changes an enrolment.

    public function courses(Request $request): void
    {
        ApiResponse::success(MoodleCourses::view(), 'Moodle courses retrieved successfully.');
    }

    public function catalogue(Request $request): void
    {
        ApiResponse::success(MoodleCourses::catalogue($request), 'Moodle course catalogue retrieved successfully.');
    }

    public function refreshCatalogue(Request $request): void
    {
        $r = MoodleCourses::refreshCatalogue($request);
        ApiResponse::success($r, $r['ok'] ? 'Moodle course catalogue refreshed.' : ($r['started'] ? 'The catalogue refresh did not succeed.' : 'The catalogue refresh was not started.'));
    }

    public function lookupCourse(Request $request): void
    {
        ApiResponse::success(MoodleCourses::lookup($request), 'Moodle course checked.');
    }

    public function createMapping(Request $request): void
    {
        ApiResponse::success(MoodleCourses::createMapping($request), 'Course mapping created.', 201);
    }

    public function updateMapping(Request $request): void
    {
        ApiResponse::success(MoodleCourses::updateMapping($request, (string) $request->params['id']), 'Course mapping saved.');
    }

    public function saveInspection(Request $request): void
    {
        ApiResponse::success(MoodleCourses::saveInspection($request), 'Enrolment inspection settings saved.');
    }

    public function inspect(Request $request): void
    {
        $r = MoodleCourses::inspect($request);
        ApiResponse::success($r, 'Enrolment inspected: ' . $r['status'] . '.');
    }

    // Stage L5 — controlled enrolment execution (MoodleEnrolmentService). Ownership is recorded only there.

    public function enrolments(Request $request): void
    {
        ApiResponse::success(MoodleEnrolments::view($request), 'Moodle enrolment operations retrieved successfully.');
    }

    public function saveEnrolmentSettings(Request $request): void
    {
        ApiResponse::success(MoodleEnrolments::saveSettings($request), 'Moodle enrolment settings saved.');
    }

    public function prepareEnrolment(Request $request): void
    {
        $r = MoodleEnrolments::prepare($request);
        ApiResponse::success($r, $r['created'] ? 'Enrolment request prepared. Nothing was sent to Moodle.' : 'This enrolment request already exists (same operation ID).', $r['created'] ? 201 : 200);
    }

    public function validateEnrolment(Request $request): void
    {
        $r = MoodleEnrolments::validate($request, (string) $request->params['id']);
        ApiResponse::success($r, $r['request']['state'] === 'ready' ? 'Every check passed.' : 'Blocked: ' . (string) $r['request']['message']);
    }

    public function executeEnrolment(Request $request): void
    {
        $r = MoodleEnrolments::execute($request, (string) $request->params['id']);
        ApiResponse::success($r, match ($r['outcome']) {
            'succeeded' => 'Enrolled in Moodle.',
            'failed' => 'Moodle refused the enrolment; nothing was applied.',
            default => 'The outcome is uncertain. Reconcile it before anything else.',
        });
    }

    public function reconcileEnrolment(Request $request): void
    {
        $r = MoodleEnrolments::reconcile($request, (string) $request->params['id']);
        ApiResponse::success($r, 'Reconciliation: ' . str_replace('_', ' ', $r['outcome']) . '.');
    }

    // Stage L6 — Moodle learner progress (MoodleProgressService). Read-only towards Moodle; Super Admin only.

    /** Stage L7: GET /api/lms/moodle/status — integration readiness, blockers, monitoring and audit (read-only). */
    public function status(Request $request): void
    {
        ApiResponse::success(MoodleStatus::view(), 'Moodle integration status retrieved successfully.');
    }

    public function progress(Request $request): void
    {
        ApiResponse::success(MoodleProgress::view($request), 'Moodle learner progress retrieved successfully.');
    }

    public function syncProgress(Request $request): void
    {
        $r = MoodleProgress::sync($request);
        ApiResponse::success($r, match ($r['status']) {
            'succeeded' => 'Moodle progress synchronised.',
            'partial' => 'Moodle progress partly synchronised.',
            default => 'The Moodle progress sync did not succeed.',
        });
    }

    public function saveProgressSettings(Request $request): void
    {
        ApiResponse::success(MoodleProgress::saveSettings($request), 'Moodle progress retention saved.');
    }

    public function createProgressLink(Request $request): void
    {
        ApiResponse::success(MoodleProgress::createLink($request), 'Learner linked to a Moodle user ID. It is verified at the next sync.', 201);
    }

    public function deleteProgressLink(Request $request): void
    {
        ApiResponse::success(MoodleProgress::deleteLink($request, (string) $request->params['id']), 'Learner link removed.');
    }
}
