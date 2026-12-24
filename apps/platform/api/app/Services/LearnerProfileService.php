<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;

/**
 * The signed-in learner's profile (GET / PUT /api/learner/profile, PUT /api/learner/profile/photo).
 * Reads the student record; a learner may change only their own contact details and photo —
 * name, e-mail, student number, status, source and notes stay staff-managed (Student Management).
 * Password changes use the existing /api/auth/change-password.
 */
final class LearnerProfileService
{
    private const GENDER_IN = ['Male' => 'male', 'Female' => 'female', 'Other' => 'other', 'Prefer not to say' => 'undisclosed'];

    /** GET /api/learner/profile */
    public static function show(Request $request): array
    {
        $s = LearnerPortalService::student($request);
        $sid = (int) $s['id'];
        $agg = DB::first(
            "SELECT COUNT(*) AS enrolled, COALESCE(SUM(e.status = 'completed'), 0) AS completed
               FROM enrollments e WHERE e.student_id = ? AND e.status <> 'cancelled'",
            [$sid],
        ) ?? [];
        $logins = array_map(static fn ($l) => [
            'id' => sprintf('ACT-%06d', (int) $l['id']),
            'title' => $l['action'] === 'auth.login' ? 'Signed in' : 'Password changed',
            'device' => LearnerPortalService::device((string) $l['user_agent']),
            'location' => '',
            'detail' => LearnerPortalService::device((string) $l['user_agent']),
            'at' => AuthService::iso((string) $l['created_at']),
        ], DB::all("SELECT id, action, user_agent, created_at FROM user_activity_logs
                     WHERE user_id = ? AND action IN ('auth.login', 'auth.password_changed', 'auth.password_change_forced')
                     ORDER BY created_at DESC, id DESC LIMIT 5", [(int) $s['user_id']]));
        $activity = self::activity($s);
        return [
            'name' => $s['full_name'],
            'studentId' => $s['student_code'],
            'email' => (string) ($s['email'] ?: $s['account_email']),
            'photo' => TeamService::photoUrl($s),
            'memberSince' => AuthService::iso($s['created_at']),
            'status' => $s['status'],
            'phone' => (string) ($s['phone'] ?? ''),
            'dateOfBirth' => (string) ($s['date_of_birth'] ?? ''),
            'gender' => array_search($s['gender'] ?? 'undisclosed', self::GENDER_IN, true) ?: 'Prefer not to say',
            'country' => (string) ($s['country'] ?? ''),
            'city' => (string) ($s['city'] ?? ''),
            'address' => (string) ($s['address'] ?? ''),
            // Certificates and learning hours are LMS data (no provider contract yet): a local certificate
            // number is not issuance, and staff-recorded progress cannot estimate study time.
            'summary' => [
                'enrolled' => (int) ($agg['enrolled'] ?? 0),
                'completed' => (int) ($agg['completed'] ?? 0),
            ],
            'logins' => $logins,
            'courseActivity' => $activity,
        ];
    }

    /** The learner's latest course events (learner-safe, from LearnerPortalService). */
    private static function activity(array $s): array
    {
        $rows = [];
        foreach (LearnerPortalService::activityRows($s, 20, 0)['items'] as $a) {
            if (in_array($a['kind'], ['enrolled', 'activated', 'certificate'], true)) {
                $rows[] = ['id' => $a['id'], 'title' => $a['title'], 'detail' => $a['detail'], 'at' => $a['at']];
            }
            if (count($rows) === 3) {
                break;
            }
        }
        return $rows;
    }

    /** PUT /api/learner/profile {phone, dateOfBirth, gender, country, city, address} */
    public static function update(Request $request): array
    {
        $s = LearnerPortalService::student($request);
        $in = [
            'phone' => trim($request->str('phone')), 'dateOfBirth' => trim($request->str('dateOfBirth')), 'gender' => $request->str('gender'),
            'country' => trim($request->str('country')), 'city' => trim($request->str('city')), 'address' => trim($request->str('address')),
        ];
        $e = [];
        $digits = preg_replace('/\D/', '', $in['phone']);
        if ($in['phone'] === '') {
            $e['phone'] = 'Phone number is required.';
        } elseif (!preg_match('/^\+?[\d\s()-]+$/', $in['phone']) || strlen($digits) < 10 || strlen($digits) > 15) {
            $e['phone'] = 'Enter a valid phone number, e.g. +92 300 1234567.';
        }
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $in['dateOfBirth']) || !checkdate((int) substr($in['dateOfBirth'], 5, 2), (int) substr($in['dateOfBirth'], 8, 2), (int) substr($in['dateOfBirth'], 0, 4))) {
            $e['dateOfBirth'] = $in['dateOfBirth'] === '' ? 'Date of birth is required.' : 'Enter a valid date.';
        } elseif ($in['dateOfBirth'] > date('Y-m-d', strtotime('-16 years')) ) {
            $e['dateOfBirth'] = 'You must be at least 16 years old.';
        } elseif ($in['dateOfBirth'] < '1920-01-01') {
            $e['dateOfBirth'] = 'Enter a valid date.';
        }
        if (!isset(self::GENDER_IN[$in['gender']])) {
            $e['gender'] = 'Choose an option.';
        }
        foreach (['country' => [80, 'Country'], 'city' => [80, 'City'], 'address' => [255, 'Address']] as $k => [$max, $label]) {
            if ($in[$k] === '') {
                $e[$k] = "{$label} is required.";
            } elseif (mb_strlen($in[$k]) > $max) {
                $e[$k] = "Keep the " . strtolower($label) . " under {$max} characters.";
            }
        }
        if ($e) {
            throw HttpException::validation($e, (string) array_values($e)[0]);
        }
        $sets = ['phone' => $in['phone'], 'date_of_birth' => $in['dateOfBirth'], 'gender' => self::GENDER_IN[$in['gender']],
            'country' => $in['country'], 'city' => $in['city'], 'address' => $in['address']];
        $changed = array_keys(array_filter($sets, static fn ($v, $k) => (string) ($s[$k] ?? '') !== (string) $v, ARRAY_FILTER_USE_BOTH));
        if ($changed) {
            DB::transaction(function () use ($request, $s, $sets, $changed): void {
                DB::query('UPDATE students SET ' . implode(', ', array_map(static fn ($c) => "{$c} = ?", array_keys($sets))) . ' WHERE id = ?', [...array_values($sets), (int) $s['id']]);
                ActivityLogger::log($request, 'students.profile_updated', "{$s['student_code']} updated their contact details (" . implode(', ', $changed) . ')',
                    (int) $s['id'], ['fields' => $changed, 'by' => 'learner'], null, 'student');
            });
        }
        return self::show($request);
    }

    /** PUT /api/learner/profile/photo {photo: data URL | null} */
    public static function photo(Request $request): array
    {
        $s = LearnerPortalService::student($request);
        $photo = $request->input('photo');
        if ($photo === null || $photo === '') {
            $stored = null;
        } elseif (is_string($photo) && preg_match('/^data:image\/(png|jpe?g|webp);base64,/', $photo)) {
            if (strlen($photo) > 2_800_000) {
                throw HttpException::validation(['photo' => 'That image is too large — keep it under 2 MB.'], 'That image is too large — keep it under 2 MB.');
            }
            $stored = PhotoStorage::storeDataUrl($photo);
        } else {
            throw HttpException::validation(['photo' => 'Use a PNG, JPG or WebP image.'], 'Use a PNG, JPG or WebP image.');
        }
        $old = $s['profile_photo'];
        DB::transaction(function () use ($request, $s, $stored): void {
            DB::query('UPDATE students SET profile_photo = ? WHERE id = ?', [$stored, (int) $s['id']]);
            ActivityLogger::log($request, 'students.profile_updated', "{$s['student_code']} " . ($stored ? 'changed' : 'removed') . ' their photo',
                (int) $s['id'], ['fields' => ['photo'], 'by' => 'learner'], null, 'student');
        });
        if ($old && $old !== $stored) {
            PhotoStorage::delete((string) $old);
        }
        return ['photo' => TeamService::photoUrl(['profile_photo' => $stored])];
    }
}
